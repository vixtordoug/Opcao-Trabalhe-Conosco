/**
 * Script operacional para recriar ou redefinir um usuário administrativo de acordo com as regras de segurança do sistema.
 */
const {
    createCipheriv,
    createHmac,
    randomBytes,
    scrypt,
} = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const { mkdir, readFile, rename, unlink, writeFile } = require("node:fs/promises");
const path = require("node:path");
const readline = require("node:readline");
const { createInterface } = require("node:readline/promises");
const { promisify } = require("node:util");

const scryptAsync = promisify(scrypt);
const privateDirectory = process.env.PRIVATE_DATA_DIR
    ? path.resolve(process.env.PRIVATE_DATA_DIR)
    : path.join(__dirname, "..", "private-data");
const databasePath = path.join(privateDirectory, "candidaturas.sqlite");
const keyPath = path.join(privateDirectory, "account-data.key");

// Solicita informações comuns no terminal.
function ask(question) {
    const terminal = createInterface({ input: process.stdin, output: process.stdout });
    return terminal.question(question).finally(() => terminal.close());
}

// Recebe a senha sem exibir o conteúdo digitado.
function askHidden(question) {
    if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== "function") {
        return Promise.reject(new Error("Execute este comando em um terminal interativo para digitar a senha com segurança."));
    }

    return new Promise((resolve, reject) => {
        process.stdout.write(question);
        readline.emitKeypressEvents(process.stdin);
        process.stdin.setRawMode(true);
        process.stdin.resume();

        let value = "";
        let finished = false;
        const finish = (error) => {
            if (finished) {
                return;
            }
            finished = true;
            process.stdin.removeListener("keypress", onKeypress);
            process.stdin.setRawMode(false);
            process.stdin.pause();
            process.stdout.write("\n");
            if (error) {
                reject(error);
            } else {
                resolve(value);
            }
        };
        const onKeypress = (character, key) => {
            if (key.ctrl && key.name === "c") {
                finish(new Error("Operação cancelada."));
            } else if (key.name === "return" || key.name === "enter") {
                finish();
            } else if (key.name === "backspace") {
                value = value.slice(0, -1);
            } else if (!key.ctrl && !key.meta) {
                value += character;
            }
        };

        process.stdin.on("keypress", onKeypress);
    });
}

// Remove pontuação e espaços para padronizar o CPF antes da validação.
function normalizeCpf(value) {
    return value.replace(/[.\-\s]/g, "");
}

// Valida os dígitos verificadores do CPF.
function isValidCpf(value) {
    const cpf = normalizeCpf(value);
    if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) {
        return false;
    }

    const digits = cpf.split("").map(Number);
    for (let length = 9; length <= 10; length += 1) {
        let sum = 0;
        for (let index = 0; index < length; index += 1) {
            sum += digits[index] * (length + 1 - index);
        }
        const remainder = (sum * 10) % 11;
        const checkDigit = remainder === 10 ? 0 : remainder;
        if (digits[length] !== checkDigit) {
            return false;
        }
    }

    return true;
}

// Criptografa o CPF com AES-256-GCM para armazenamento reversível e autenticado.
function encryptCpf(cpf, key) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const encrypted = Buffer.concat([cipher.update(cpf, "utf8"), cipher.final()]);
    return JSON.stringify({
        iv: iv.toString("base64"),
        tag: cipher.getAuthTag().toString("base64"),
        value: encrypted.toString("base64"),
    });
}

// Confirma a operação, atualiza o usuário administrativo e preserva as candidaturas.
async function main() {
    const nome = (await ask("Nome completo: ")).trim();
    const cpf = normalizeCpf(await ask("CPF: "));
    if (nome.length > 150 || nome.split(/\s+/).length < 2 || !isValidCpf(cpf)) {
        throw new Error("Informe um nome completo (até 150 caracteres) e um CPF válido.");
    }

    const password = await askHidden("Nova senha (mínimo 12 caracteres; não será exibida): ");
    if (password.length < 12 || password.length > 1024) {
        throw new Error("A senha deve ter entre 12 e 1024 caracteres.");
    }
    const confirmation = await askHidden("Confirme a senha: ");
    if (password !== confirmation) {
        throw new Error("As senhas não conferem.");
    }

    await mkdir(privateDirectory, { recursive: true });
    const database = new DatabaseSync(databasePath);
    let temporaryKeyPath;
    try {
        const userCount = database.prepare("SELECT COUNT(*) AS total FROM usuarios").get().total;
        if (userCount > 1) {
            throw new Error("Há mais de um usuário no banco; a substituição foi cancelada.");
        }

        let key;
        try {
            key = await readFile(keyPath);
        } catch (error) {
            if (error.code !== "ENOENT") {
                throw error;
            }
        }
        const replaceKey = !key || key.length !== 32;
        if (replaceKey) {
            key = randomBytes(32);
            temporaryKeyPath = `${keyPath}.${process.pid}.tmp`;
            await writeFile(temporaryKeyPath, key, { flag: "wx", mode: 0o600 });
        }

        const cpfHash = createHmac("sha256", key).update(`cpf-index:${cpf}`).digest("hex");
        const salt = randomBytes(16);
        const passwordHash = await scryptAsync(password, salt, 64);
        const cpfEncrypted = encryptCpf(cpf, key);
        const answer = await ask(
            "Digite SUBSTITUIR para apagar o usuário atual e criar esta conta administradora (as candidaturas serão mantidas): ",
        );
        if (answer.trim() !== "SUBSTITUIR") {
            throw new Error("Operação cancelada; nenhum usuário foi alterado.");
        }

        database.exec("PRAGMA secure_delete = ON");
        database.exec("BEGIN IMMEDIATE");
        try {
            database.prepare("DELETE FROM usuarios").run();
            database.prepare(`
                INSERT INTO usuarios (nome, cpf_hash, cpf_encrypted, password_salt, password_hash, is_admin)
                VALUES (?, ?, ?, ?, ?, 1)
            `).run(nome, cpfHash, cpfEncrypted, salt.toString("base64"), passwordHash.toString("base64"));
            if (replaceKey) {
                await rename(temporaryKeyPath, keyPath);
                temporaryKeyPath = undefined;
            }
            database.exec("COMMIT");
        } catch (error) {
            database.exec("ROLLBACK");
            throw error;
        }

        database.exec("VACUUM");
        database.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get();
        const savedUser = database.prepare(
            "SELECT nome, is_admin FROM usuarios WHERE cpf_hash = ?",
        ).get(cpfHash);
        if (!savedUser || savedUser.nome !== nome || savedUser.is_admin !== 1) {
            throw new Error("A verificação final do cadastro falhou.");
        }
        console.log("Cadastro recriado com sucesso. A conta tem perfil de administrador.");
    } finally {
        database.close();
        if (temporaryKeyPath) {
            await unlink(temporaryKeyPath);
        }
    }
}

main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
});

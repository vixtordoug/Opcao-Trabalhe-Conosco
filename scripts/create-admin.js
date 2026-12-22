/**
 * Script de criação inicial da conta administrativa com credenciais armazenadas na área privada.
 */
const { randomBytes, scrypt } = require("node:crypto");
const { mkdir, rename, writeFile } = require("node:fs/promises");
const path = require("node:path");
const readline = require("node:readline");
const { createInterface } = require("node:readline/promises");
const { promisify } = require("node:util");

const scryptAsync = promisify(scrypt);
const privateDirectory = process.env.PRIVATE_DATA_DIR
    ? path.resolve(process.env.PRIVATE_DATA_DIR)
    : path.join(__dirname, "..", "private-data");
const credentialsPath = path.join(privateDirectory, "admin-credentials.json");

// Lê uma resposta comum do terminal e encerra a interface após a resposta.
function ask(question) {
    const terminal = createInterface({ input: process.stdin, output: process.stdout });
    return terminal.question(question).finally(() => terminal.close());
}

// Lê a senha sem ecoar os caracteres digitados no terminal.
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
                finish(new Error("Configuração cancelada."));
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

// Valida usuário/senha, deriva o hash e grava as credenciais com permissões restritas.
async function main() {
    const username = (await ask("Usuário administrativo [admin]: ")).trim() || "admin";
    if (username.length > 100) {
        throw new Error("O usuário deve ter no máximo 100 caracteres.");
    }

    const password = await askHidden("Senha (mínimo 12 caracteres; não será exibida): ");
    if (password.length < 12 || password.length > 1024) {
        throw new Error("A senha deve ter entre 12 e 1024 caracteres.");
    }

    const confirmation = await askHidden("Confirme a senha: ");
    if (password !== confirmation) {
        throw new Error("As senhas não conferem.");
    }

    const salt = randomBytes(16);
    const hash = await scryptAsync(password, salt, 64);
    await mkdir(privateDirectory, { recursive: true });

    const temporaryPath = `${credentialsPath}.${process.pid}.tmp`;
    await writeFile(temporaryPath, JSON.stringify({
        algorithm: "scrypt",
        username,
        salt: salt.toString("base64"),
        hash: hash.toString("base64"),
    }, null, 2), { encoding: "utf8", mode: 0o600 });
    await rename(temporaryPath, credentialsPath);
    console.log(`Credenciais salvas com hash em ${credentialsPath}`);
}

main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
});

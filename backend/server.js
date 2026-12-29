/**
 * Servidor HTTP Express, inicialização do SQLite, autenticação, validação, rotas públicas e rotas administrativas.
 */
// Dependências e configuração básica do servidor.
const express = require("express");
const multer = require("multer");
const { DatabaseSync } = require("node:sqlite");
const {
    createCipheriv,
    createHmac,
    randomBytes,
    randomUUID,
    scrypt,
    timingSafeEqual,
} = require("node:crypto");
const { mkdir, readFile, unlink, writeFile } = require("node:fs/promises");
const path = require("node:path");
const { promisify } = require("node:util");
const { error } = require("node:console");
const { request } = require("node:https");

const ROOT_DIR = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const PRIVATE_DIR = process.env.PRIVATE_DATA_DIR
    ? path.resolve(process.env.PRIVATE_DATA_DIR)
    : path.join(ROOT_DIR, "private-data");
const UPLOAD_DIR = path.join(PRIVATE_DIR, "curriculos");
const DATABASE_PATH = path.join(PRIVATE_DIR, "candidaturas.sqlite");
const ADMIN_CREDENTIALS_PATH = path.join(PRIVATE_DIR, "admin-credentials.json");
const DATA_ENCRYPTION_KEY_PATH = path.join(PRIVATE_DIR, "account-data.key");
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const SESSION_DURATION_SECONDS = 8 * 60 * 60;
const SESSION_SECRET = randomBytes(32);
const scryptAsync = promisify(scrypt);
const loginAttempts = new Map();
const activeAdminSessions = new Map();
const LOGIN_ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 5;
const MAX_TRACKED_LOGIN_ADDRESSES = 10000;
const MAX_ACTIVE_ADMIN_SESSIONS = 10000;
const ALLOWED_UNITS = new Set([
    "sem-preferencia",
    "supermercado-opcao-matriz",
    "mercadao-opcao",
    "supermercado-opcao-franciscanos",
    "mercadinho-opcao",
    // Identificadores legados: mantidos para compatibilidade com vagas/candidaturas antigas.
    "matriz",
    "mercadao-alto-alegria",
    "mercadao-bela-vista",
    "franciscanos",
]);
const ALLOWED_SECTORS = new Set([
    "sem-preferencia",
    "acougue",
    "frios",
    "hortifruti",
    "padaria",
    "reposição",
    "restaurante",
    "administrativo",
    "almoxarifado",
    "cpd",
    "compras",
    "controle-de-qualidade",
    "diretoria",
    "departamento-pessoal",
    "financeiro",
    "frente-de-loja",
    "gerente",
    "marketing",
    "prevencao",
    "recebimento",
    "tecnologia",
    "tesouraria",
    "vendas",
]);
const ALLOWED_MIME_TYPES = new Set([
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/octet-stream",
]);

class UploadValidationError extends Error { }

// Cria o diretório privado, abre o SQLite e prepara tabelas/índices necessários.
function createDatabase() {
    // Banco de dados: abertura do arquivo SQLite e preparação do esquema.
    const database = new DatabaseSync(DATABASE_PATH);

    database.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;
        CREATE TABLE IF NOT EXISTS candidaturas (
            id INTEGER PRIMARY KEY,
            nome TEXT NOT NULL,
            cpf TEXT NOT NULL,
            email TEXT NOT NULL,
            telefone TEXT NOT NULL,
            cidade_residencia TEXT NOT NULL,
            unidade_preferencia TEXT NOT NULL,
            setor_preferencia TEXT NOT NULL,
            resumo_profissional TEXT NOT NULL,
            arquivo_curriculo TEXT NOT NULL UNIQUE,
            consentimento_privacidade INTEGER NOT NULL CHECK (consentimento_privacidade = 1),
            criada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS vagas (
            id INTEGER PRIMARY KEY,
            descricao TEXT NOT NULL,
            cargo TEXT NOT NULL,
            unidade TEXT NOT NULL,
            setor TEXT NOT NULL,
            inicio_inscricoes TEXT NOT NULL,
            fim_inscricoes TEXT NOT NULL,
            questionario TEXT NOT NULL DEFAULT '[]',
            status TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho','publicada','encerrada')),
            criada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS entrevistas (
            id INTEGER PRIMARY KEY,
            candidatura_id INTEGER NOT NULL REFERENCES candidaturas(id) ON DELETE CASCADE,
            data TEXT NOT NULL,
            hora TEXT NOT NULL,
            unidade TEXT NOT NULL,
            observacoes TEXT DEFAULT '',
            status TEXT NOT NULL DEFAULT 'agendada' CHECK (status IN ('agendada','cancelada')),
            criada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS checklist_templates (
            id INTEGER PRIMARY KEY,
            titulo TEXT NOT NULL,
            itens TEXT NOT NULL DEFAULT '[]',
            criada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS interview_question_templates (
            id INTEGER PRIMARY KEY,
            titulo TEXT NOT NULL,
            perguntas TEXT NOT NULL DEFAULT '[]',
            criada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS logs_admin (
            id INTEGER PRIMARY KEY,
            usuario TEXT NOT NULL,
            acao TEXT NOT NULL,
            entidade TEXT NOT NULL,
            entidade_id INTEGER,
            descricao TEXT NOT NULL,
            criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS usuarios (
            id INTEGER PRIMARY KEY,
            nome TEXT NOT NULL,
            cpf_hash TEXT NOT NULL UNIQUE,
            cpf_encrypted TEXT NOT NULL,
            password_salt TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            is_admin INTEGER NOT NULL DEFAULT 0 CHECK (is_admin IN (0, 1)),
            criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
    `);

    const userColumns = database.prepare("PRAGMA table_info(usuarios)").all();
    if (!userColumns.some((column) => column.name === "is_admin")) {
        database.exec("ALTER TABLE usuarios ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0 CHECK (is_admin IN (0, 1))");
    }

    const interviewColumns = database.prepare("PRAGMA table_info(entrevistas)").all();
    if (!interviewColumns.some((column) => column.name === "status")) {
        database.exec("ALTER TABLE entrevistas ADD COLUMN status TEXT NOT NULL DEFAULT 'agendada'");
    }
    if (!interviewColumns.some((column) => column.name === "checklist_snapshot")) {
        database.exec("ALTER TABLE entrevistas ADD COLUMN checklist_snapshot TEXT NOT NULL DEFAULT '[]'");
    }
    if (!interviewColumns.some((column) => column.name === "questionario_snapshot")) {
        database.exec("ALTER TABLE entrevistas ADD COLUMN questionario_snapshot TEXT NOT NULL DEFAULT '[]'");
    }
    if (!interviewColumns.some((column) => column.name === "checklist_respostas")) {
        database.exec("ALTER TABLE entrevistas ADD COLUMN checklist_respostas TEXT NOT NULL DEFAULT '{}'");
    }
    if (!interviewColumns.some((column) => column.name === "questionario_respostas")) {
        database.exec("ALTER TABLE entrevistas ADD COLUMN questionario_respostas TEXT NOT NULL DEFAULT '{}'");
    }
    if (!interviewColumns.some((column) => column.name === "iniciado_em")) {
        database.exec("ALTER TABLE entrevistas ADD COLUMN iniciado_em TEXT");
    }
    if (!interviewColumns.some((column) => column.name === "finalizada_em")) {
        database.exec("ALTER TABLE entrevistas ADD COLUMN finalizada_em TEXT");
    }
    database.exec("CREATE INDEX IF NOT EXISTS idx_entrevistas_candidatura_status ON entrevistas(candidatura_id, status)");

    const applicationColumns = database.prepare("PRAGMA table_info(candidaturas)").all();
    if (!applicationColumns.some((column) => column.name === "vaga_id")) {
        database.exec("ALTER TABLE candidaturas ADD COLUMN vaga_id INTEGER REFERENCES vagas(id)");
    }
    if (!applicationColumns.some((column) => column.name === "status")) {
        database.exec("ALTER TABLE candidaturas ADD COLUMN status TEXT NOT NULL DEFAULT 'nao_avaliada'");
    }
    if (!applicationColumns.some((column) => column.name === "respostas_questionario")) {
        database.exec("ALTER TABLE candidaturas ADD COLUMN respostas_questionario TEXT NOT NULL DEFAULT '{}'");
    }
    if (!applicationColumns.some((column) => column.name === "motivo_rejeicao")) {
        database.exec("ALTER TABLE candidaturas ADD COLUMN motivo_rejeicao TEXT NOT NULL DEFAULT ''");
    }

    const vacancyColumns = database.prepare("PRAGMA table_info(vagas)").all();
    if (!vacancyColumns.some((column) => column.name === "checklist_template_ids")) {
        database.exec("ALTER TABLE vagas ADD COLUMN checklist_template_ids TEXT NOT NULL DEFAULT '[]'");
    }
    if (!vacancyColumns.some((column) => column.name === "interview_question_template_ids")) {
        database.exec("ALTER TABLE vagas ADD COLUMN interview_question_template_ids TEXT NOT NULL DEFAULT '[]'");
    }
    return database;
}

// Registra operações administrativas relevantes para consulta na aba Configurações > Logs.
function registerAdminLog(database, session, acao, entidade, entidadeId, descricao) {
    database.prepare(`INSERT INTO logs_admin (usuario, acao, entidade, entidade_id, descricao) VALUES (?, ?, ?, ?, ?)`)
        .run(String(session?.username || "Administrador"), acao, entidade, Number.isSafeInteger(entidadeId) ? entidadeId : null, String(descricao).slice(0, 2000));
}

// Carrega ou cria a chave persistente usada para proteger dados pessoais.
async function loadDataEncryptionKey() {
    try {
        const key = await readFile(DATA_ENCRYPTION_KEY_PATH);
        if (key.length !== 32) {
            throw new Error("A chave de proteção dos dados de usuários está inválida.");
        }
        return key;
    } catch (error) {
        if (error.code !== "ENOENT") {
            throw error;
        }
    }

    const key = randomBytes(32);
    try {
        await writeFile(DATA_ENCRYPTION_KEY_PATH, key, { flag: "wx", mode: 0o600 });
        return key;
    } catch (error) {
        if (error.code !== "EEXIST") {
            throw error;
        }
        const existingKey = await readFile(DATA_ENCRYPTION_KEY_PATH);
        if (existingKey.length !== 32) {
            throw new Error("A chave de proteção dos dados de usuários está inválida.");
        }
        return existingKey;
    }
}

// Gera um índice HMAC do CPF para buscas sem armazenar o documento em texto puro.
function hashCpf(cpf, dataEncryptionKey) {
    return createHmac("sha256", dataEncryptionKey).update(`cpf-index:${cpf}`).digest("hex");
}

// Protege o CPF com criptografia autenticada antes de persistir no banco.
function encryptCpf(cpf, dataEncryptionKey) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", dataEncryptionKey, iv);
    const encrypted = Buffer.concat([cipher.update(cpf, "utf8"), cipher.final()]);
    return JSON.stringify({
        iv: iv.toString("base64"),
        tag: cipher.getAuthTag().toString("base64"),
        value: encrypted.toString("base64"),
    });
}

// Confere a assinatura binária do arquivo para reduzir risco de extensão falsa.
function hasExpectedFileSignature(file, extension) {
    if (extension === ".pdf") {
        return file.subarray(0, 5).toString("ascii") === "%PDF-";
    }

    if (extension === ".doc") {
        return file.subarray(0, 8).equals(Buffer.from("D0CF11E0A1B11AE1", "hex"));
    }

    return extension === ".docx"
        && file[0] === 0x50
        && file[1] === 0x4b
        && [0x03, 0x05, 0x07].includes(file[2])
        && [0x04, 0x06, 0x08].includes(file[3]);
}

// Valida formato e dígitos verificadores do CPF.
function isValidCpf(value) {
    const cpf = value.replace(/[.\-\s]/g, "");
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

// Assina o conteúdo da sessão administrativa.
function signSession(payload) {
    const encodedPayload = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const signature = createHmac("sha256", SESSION_SECRET).update(encodedPayload).digest("base64url");
    return `${encodedPayload}.${signature}`;
}

// Verifica assinatura, integridade e validade temporal do token de sessão.
function verifySession(token) {
    if (typeof token !== "string") {
        return null;
    }

    const [encodedPayload, providedSignature, extra] = token.split(".");
    if (!encodedPayload || !providedSignature || extra) {
        return null;
    }

    const expectedSignature = createHmac("sha256", SESSION_SECRET)
        .update(encodedPayload)
        .digest();
    let signature;
    try {
        signature = Buffer.from(providedSignature, "base64url");
    } catch {
        return null;
    }
    if (signature.length !== expectedSignature.length || !timingSafeEqual(signature, expectedSignature)) {
        return null;
    }

    try {
        const payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
        return Number.isInteger(payload.exp) && payload.exp > Math.floor(Date.now() / 1000)
            ? payload
            : null;
    } catch {
        return null;
    }
}

// Converte o cabeçalho Cookie em um mapa simples de nome e valor.
function parseCookies(header = "") {
    return Object.fromEntries(header.split(";").flatMap((part) => {
        const separator = part.indexOf("=");
        if (separator < 0) {
            return [];
        }
        const name = part.slice(0, separator).trim();
        const value = part.slice(separator + 1).trim();
        try {
            return [[name, decodeURIComponent(value)]];
        } catch {
            return [];
        }
    }));
}

// Autenticação e autorização: valida a sessão antes de liberar rotas administrativas.
// Middleware: bloqueia rotas administrativas sem sessão autenticada válida.
function requireAdmin(request, response, next) {
    const cookies = parseCookies(request.headers.cookie);
    const session = verifySession(cookies.admin_session);
    if (!session || typeof session.sid !== "string"
        || activeAdminSessions.get(session.sid) !== session.exp) {
        response.status(401).json({ error: "Sua sessão expirou. Entre novamente." });
        return;
    }

    request.adminSession = session;
    next();
}

// Lê e limita parâmetros de pesquisa recebidos pela query string.
function getFilter(query, name, maxLength) {
    const value = query[name];
    if (typeof value !== "string") {
        return "";
    }
    const trimmed = value.trim();
    return trimmed.length <= maxLength ? trimmed : "";
}

// Confere se a data informada representa uma data real no formato ISO.
function isCalendarDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return false;
    }

    const parsedDate = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsedDate.getTime())
        && parsedDate.toISOString().slice(0, 10) === value;
}

// Define o cookie de sessão com atributos de segurança apropriados.
function setSessionCookie(response, token) {
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
    response.setHeader(
        "Set-Cookie",
        `admin_session=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_DURATION_SECONDS}${secure}`,
    );
}

// Remove arquivo temporário/enviado quando o fluxo precisa descartá-lo.
async function removeUpload(filePath) {
    if (!filePath) {
        return;
    }

    try {
        await unlink(filePath);
    } catch (error) {
        if (error.code !== "ENOENT") {
            console.error("Não foi possível remover um currículo temporário:", error);
        }
    }
}

// Normaliza e limita campos textuais recebidos nos formulários.
function getTextField(body, field, maxLength) {
    const value = body[field];
    if (typeof value !== "string") {
        return "";
    }

    const trimmed = value.trim();
    return trimmed.length <= maxLength ? trimmed : "";
}

// Inicializa dependências, banco, middleware e endpoints da aplicação.
async function startServer() {
    await mkdir(UPLOAD_DIR, { recursive: true });
    const database = createDatabase();
    const dataEncryptionKey = await loadDataEncryptionKey();
    const insertApplication = database.prepare(`
        INSERT INTO candidaturas (
            nome, cpf, email, telefone, cidade_residencia,
            unidade_preferencia, setor_preferencia, resumo_profissional,
            arquivo_curriculo, consentimento_privacidade, vaga_id, respostas_questionario, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
    `);
    let adminCredentials = null;
    try {
        adminCredentials = JSON.parse(await readFile(ADMIN_CREDENTIALS_PATH, "utf8"));
        if (adminCredentials.algorithm !== "scrypt"
            || typeof adminCredentials.username !== "string"
            || typeof adminCredentials.salt !== "string"
            || typeof adminCredentials.hash !== "string"
            || Buffer.from(adminCredentials.salt, "base64").length !== 16
            || Buffer.from(adminCredentials.hash, "base64").length !== 64) {
            throw new Error("O arquivo de credenciais administrativas está inválido.");
        }
    } catch (error) {
        if (error.code !== "ENOENT") {
            throw error;
        }
        console.warn("Painel administrativo desativado: execute npm run create-admin para configurar o acesso.");
    }

    const storage = multer.diskStorage({
        destination: UPLOAD_DIR,
        filename: (request, file, callback) => {
            callback(null, `${randomUUID()}${path.extname(file.originalname).toLowerCase()}`);
        },
    });

    const upload = multer({
        storage,
        limits: {
            fileSize: MAX_FILE_SIZE,
            files: 1,
            fields: 40,
            fieldSize: 20 * 1024,
        },
        fileFilter: (request, file, callback) => {
            const extension = path.extname(file.originalname).toLowerCase();
            const allowedExtension = [".pdf", ".doc", ".docx"].includes(extension);
            const allowedMimeType = ALLOWED_MIME_TYPES.has(file.mimetype);

            if (!allowedExtension || !allowedMimeType) {
                callback(new UploadValidationError("Envie o currículo em PDF, DOC ou DOCX."));
                return;
            }

            callback(null, true);
        },
    });

    const app = express();
    app.disable("x-powered-by");
    app.use((request, response, next) => {
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader("Referrer-Policy", "same-origin");
        response.setHeader("X-Frame-Options", "DENY");
        response.setHeader(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; "
            + "font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
        );
        next();
    });
    app.use("/api/admin", (request, response, next) => {
        response.setHeader("Cache-Control", "no-store");
        next();
    });

    app.get("/admin", (request, response) => {
        response.setHeader("Cache-Control", "no-store");
        response.sendFile(path.join(PUBLIC_DIR, "pages", "admin-login.html"));
    });
    app.get("/admin/candidaturas", (request, response) => {
        response.setHeader("Cache-Control", "no-store");
        response.sendFile(path.join(PUBLIC_DIR, "pages", "admin-candidaturas.html"));
    });

    // Rotas públicas e verificações de disponibilidade da aplicação.
    // Endpoint público simples para monitoramento de disponibilidade.
    app.get("/api/health", (request, response) => {
        response.json({ status: "ok" });
    });

    app.post("/api/admin/login", express.json({ limit: "10kb" }), async (request, response) => {
        if (!adminCredentials && database.prepare("SELECT COUNT(*) AS total FROM usuarios").get().total === 0) {
            response.status(503).json({ error: "Acesso administrativo ainda não configurado. Execute npm run create-admin." });
            return;
        }

        const address = request.ip;
        const now = Date.now();
        const previousAttempts = loginAttempts.get(address);
        if (previousAttempts && previousAttempts.expiresAt > now
            && previousAttempts.count >= MAX_LOGIN_ATTEMPTS) {
            response.status(429).json({ error: "Muitas tentativas. Aguarde 15 minutos e tente novamente." });
            return;
        }

        const username = request.body?.username;
        const password = request.body?.password;
        if (typeof username !== "string" || typeof password !== "string"
            || username.length > 100 || password.length > 1024) {
            response.status(400).json({ error: "Informe CPF ou usuário e senha." });
            return;
        }

        const cpf = username.replace(/[.\-\s]/g, "");
        const account = /^\d{11}$/.test(cpf)
            ? database.prepare(`
                SELECT nome, password_salt, password_hash, is_admin
                FROM usuarios
                WHERE cpf_hash = ?
            `).get(hashCpf(cpf, dataEncryptionKey))
            : null;
        let valid = false;
        let sessionUsername;
        if (account) {
            const storedHash = Buffer.from(account.password_hash, "base64");
            const passwordHash = await scryptAsync(
                password,
                Buffer.from(account.password_salt, "base64"),
                storedHash.length,
            );
            valid = storedHash.length === 64 && timingSafeEqual(passwordHash, storedHash);
            sessionUsername = account.nome;
        } else if (adminCredentials) {
            const salt = Buffer.from(adminCredentials.salt, "base64");
            const storedHash = Buffer.from(adminCredentials.hash, "base64");
            const passwordHash = await scryptAsync(password, salt, storedHash.length);
            valid = username === adminCredentials.username
                && storedHash.length > 0
                && timingSafeEqual(passwordHash, storedHash);
            sessionUsername = adminCredentials.username;
        }
        if (!valid) {
            const count = previousAttempts && previousAttempts.expiresAt > now
                ? previousAttempts.count + 1
                : 1;
            if (loginAttempts.size >= MAX_TRACKED_LOGIN_ADDRESSES && !loginAttempts.has(address)) {
                for (const [trackedAddress, attempts] of loginAttempts) {
                    if (attempts.expiresAt <= now) {
                        loginAttempts.delete(trackedAddress);
                    }
                }
            }
            if (loginAttempts.size < MAX_TRACKED_LOGIN_ADDRESSES || loginAttempts.has(address)) {
                loginAttempts.set(address, { count, expiresAt: now + LOGIN_ATTEMPT_WINDOW_MS });
            }
            response.status(401).json({ error: "Usuário ou senha incorretos." });
            return;
        }

        loginAttempts.delete(address);
        const nowSeconds = Math.floor(now / 1000);
        for (const [sessionId, expiresAt] of activeAdminSessions) {
            if (expiresAt <= nowSeconds) {
                activeAdminSessions.delete(sessionId);
            }
        }
        if (activeAdminSessions.size >= MAX_ACTIVE_ADMIN_SESSIONS) {
            response.status(503).json({ error: "Não foi possível iniciar outra sessão administrativa agora." });
            return;
        }

        const session = {
            username: sessionUsername,
            canManageUsers: !account || account.is_admin === 1,
            exp: nowSeconds + SESSION_DURATION_SECONDS,
            sid: randomUUID(),
        };
        activeAdminSessions.set(session.sid, session.exp);
        setSessionCookie(response, signSession(session));
        response.json({ username: sessionUsername });
    });

    // Rotas administrativas: sessão, dashboard, vagas, candidaturas, entrevistas e usuários.
    // Endpoints administrativos autenticados: sessão e operações de RH.
    app.get("/api/admin/session", requireAdmin, (request, response) => {
        response.json({
            username: request.adminSession.username,
            canManageUsers: request.adminSession.canManageUsers === true,
        });
    });

    app.post("/api/admin/logout", requireAdmin, (request, response) => {
        activeAdminSessions.delete(request.adminSession.sid);
        response.setHeader(
            "Set-Cookie",
            "admin_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0"
            + (process.env.NODE_ENV === "production" ? "; Secure" : ""),
        );
        response.status(204).end();
    });

    app.get("/api/admin/logs", requireAdmin, (request, response) => {
        if (request.adminSession.canManageUsers !== true) { response.status(403).json({ error: "Acesso restrito ao administrador." }); return; }
        const rows = database.prepare("SELECT id,usuario,acao,entidade,entidade_id,descricao,criado_em FROM logs_admin ORDER BY id DESC LIMIT 500").all();
        response.json({ logs: rows });
    });

    app.get("/api/admin/usuarios", requireAdmin, (request, response) => {
        if (request.adminSession.canManageUsers !== true) { response.status(403).json({ error: "Acesso restrito ao administrador." }); return; }
        response.json({ usuarios: database.prepare("SELECT id,nome,is_admin,criado_em FROM usuarios ORDER BY nome").all() });
    });

    app.delete("/api/admin/usuarios/:id", requireAdmin, (request, response) => {
        if (request.adminSession.canManageUsers !== true) { response.status(403).json({ error: "Acesso restrito ao administrador." }); return; }
        const id = Number(request.params.id);
        if (!Number.isSafeInteger(id) || id < 1) { response.status(400).json({ error: "Usuário inválido." }); return; }
        const target = database.prepare("SELECT id,is_admin FROM usuarios WHERE id=?").get(id);
        if (!target) { response.status(404).json({ error: "Usuário não encontrado." }); return; }
        if (target.is_admin && database.prepare("SELECT COUNT(*) AS total FROM usuarios WHERE is_admin=1").get().total <= 1) { response.status(409).json({ error: "Não é possível excluir o último administrador." }); return; }
        database.prepare("DELETE FROM usuarios WHERE id=?").run(id);
        response.json({ message: "Usuário removido." });
    });


    app.delete("/api/admin/vagas/:id", requireAdmin, (request, response) => {
        const id = Number(request.params.id)
        if (!Number.isSafeInteger(id) || id < 1) { response.status(400).json({ error: "Vagas Inválida." }); return; }
        const target = database.prepare("SELECT id, status FROM vagas WHERE id=?").get(id);
        if (!target) { response.status(404).json({ error: "Vaga não encontrada. " }); return; }
        if (target.status !== "rascunho") { response.status(409).json({ error: "Vaga não pode ser excluída. " }); return; }
        if (database.prepare("SELECT COUNT(*) AS total FROM candidaturas WHERE vaga_id=?").get(id).total > 0) { response.status(409).json({ error: "Vaga não pode ser excluída, pois contêm candidaturas. " }); return; }
        database.prepare("DELETE FROM vagas WHERE id=?").run(id);
        response.json({ message: "Vaga Excluída. " });
    });

    app.post("/api/admin/usuarios", requireAdmin, express.json({ limit: "10kb" }), async (request, response) => {
        if (request.adminSession.canManageUsers !== true) {
            response.status(403).json({ error: "Somente o administrador pode cadastrar usuários." });
            return;
        }

        const nome = getTextField(request.body, "nome", 150);
        const cpfInput = getTextField(request.body, "cpf", 20);
        const cpf = cpfInput.replace(/[.\-\s]/g, "");
        const password = request.body?.password;
        const isAdmin = request.body?.isAdmin;
        if (nome.trim().split(/\s+/).length < 2 || !isValidCpf(cpf)
            || typeof password !== "string" || password.length < 12 || password.length > 1024
            || typeof isAdmin !== "boolean") {
            response.status(400).json({
                error: "Informe o nome completo, um CPF válido, uma senha com pelo menos 12 caracteres e o perfil do usuário.",
            });
            return;
        }

        const salt = randomBytes(16);
        const passwordHash = await scryptAsync(password, salt, 64);
        const cpfHash = hashCpf(cpf, dataEncryptionKey);
        const existingUser = database.prepare("SELECT 1 FROM usuarios WHERE cpf_hash = ?").get(cpfHash);
        if (existingUser) {
            response.status(409).json({ error: "Já existe um usuário cadastrado com este CPF." });
            return;
        }

        database.prepare(`
            INSERT INTO usuarios (nome, cpf_hash, cpf_encrypted, password_salt, password_hash, is_admin)
            VALUES (?, ?, ?, ?, ?, ?)
        `).run(
            nome,
            cpfHash,
            encryptCpf(cpf, dataEncryptionKey),
            salt.toString("base64"),
            passwordHash.toString("base64"),
            isAdmin ? 1 : 0,
        );

        response.status(201).json({ message: "Usuário cadastrado com sucesso." });
    });

    app.get("/api/admin/candidaturas", requireAdmin, (request, response) => {
        const filterLimits = {
            nome: 150,
            cpf: 20,
            email: 254,
            telefone: 30,
            cidade: 100,
            unidade: 40,
            setor: 50,
            resumo: 5000,
            dataInicio: 10,
            dataFim: 10,
        };
        for (const [name, maxLength] of Object.entries(filterLimits)) {
            const value = request.query[name];
            if (value !== undefined && (typeof value !== "string" || value.length > maxLength)) {
                response.status(400).json({ error: `O filtro "${name}" é inválido ou excede o limite permitido.` });
                return;
            }
        }

        const pageValue = Number.parseInt(request.query.page, 10);
        const page = Number.isInteger(pageValue) && pageValue > 0 ? Math.min(pageValue, 100000) : 1;
        const pageSize = 25;
        const filters = {
            nome: getFilter(request.query, "nome", 150),
            cpf: getFilter(request.query, "cpf", 20).replace(/[^\d]/g, ""),
            email: getFilter(request.query, "email", 254),
            telefone: getFilter(request.query, "telefone", 30),
            cidade: getFilter(request.query, "cidade", 100),
            unidade: getFilter(request.query, "unidade", 40),
            setor: getFilter(request.query, "setor", 50),
            dataInicio: getFilter(request.query, "dataInicio", 10),
            dataFim: getFilter(request.query, "dataFim", 10),
        };
        if (filters.unidade && !ALLOWED_UNITS.has(filters.unidade)) {
            response.status(400).json({ error: "O filtro de unidade é inválido." });
            return;
        }
        if (filters.setor && !ALLOWED_SECTORS.has(filters.setor)) {
            response.status(400).json({ error: "O filtro de setor é inválido." });
            return;
        }
        if ((filters.dataInicio && !isCalendarDate(filters.dataInicio))
            || (filters.dataFim && !isCalendarDate(filters.dataFim))) {
            response.status(400).json({ error: "Informe um período com datas válidas." });
            return;
        }

        const conditions = [];
        const parameters = [];
        const searchableFields = [
            ["nome", "nome"],
            ["cpf", "cpf"],
            ["email", "email"],
            ["telefone", "telefone"],
            ["cidade", "cidade_residencia"],
            ["resumo", "resumo_profissional"],
        ];

        for (const [filterName, column] of searchableFields) {
            if (filters[filterName]) {
                conditions.push(`${column} LIKE ?`);
                parameters.push(`%${filters[filterName]}%`);
            }
        }
        if (filters.unidade) {
            conditions.push("unidade_preferencia = ?");
            parameters.push(filters.unidade);
        }
        if (filters.setor) {
            conditions.push("setor_preferencia = ?");
            parameters.push(filters.setor);
        }
        if (filters.dataInicio) {
            conditions.push("date(criada_em) >= date(?)");
            parameters.push(filters.dataInicio);
        }
        if (filters.dataFim) {
            conditions.push("date(criada_em) <= date(?)");
            parameters.push(filters.dataFim);
        }
        if (request.query.vagaId && /^\d+$/.test(request.query.vagaId)) { conditions.push("vaga_id = ?"); parameters.push(Number(request.query.vagaId)); }
        if (request.query.status && ["nao_avaliada", "aprovada", "rejeitada", "banco_talentos"].includes(request.query.status)) { conditions.push("status = ?"); parameters.push(request.query.status); }

        const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
        const total = database.prepare(
            `SELECT COUNT(*) AS total FROM candidaturas ${whereClause}`,
        ).get(...parameters).total;
        const rows = database.prepare(`
            SELECT id, nome,
                CASE WHEN length(cpf) = 11
                    THEN '***.***.' || substr(cpf, 7, 3) || '-' || substr(cpf, 10, 2)
                    ELSE '***'
                END AS cpf,
                email, telefone, cidade_residencia,
                unidade_preferencia, setor_preferencia, resumo_profissional,
                arquivo_curriculo, criada_em, vaga_id, status, respostas_questionario, motivo_rejeicao,
                (SELECT cargo FROM vagas WHERE vagas.id=candidaturas.vaga_id) AS vaga_cargo,
                (SELECT questionario FROM vagas WHERE vagas.id=candidaturas.vaga_id) AS vaga_questionario,
                (SELECT id FROM entrevistas e WHERE e.candidatura_id=candidaturas.id
                    AND e.status='agendada' AND datetime(e.data || ' ' || e.hora) > datetime('now','localtime')
                    ORDER BY datetime(e.data || ' ' || e.hora) LIMIT 1) AS entrevista_id,
                (SELECT data FROM entrevistas e WHERE e.candidatura_id=candidaturas.id
                    AND e.status='agendada' AND datetime(e.data || ' ' || e.hora) > datetime('now','localtime')
                    ORDER BY datetime(e.data || ' ' || e.hora) LIMIT 1) AS entrevista_data,
                (SELECT hora FROM entrevistas e WHERE e.candidatura_id=candidaturas.id
                    AND e.status='agendada' AND datetime(e.data || ' ' || e.hora) > datetime('now','localtime')
                    ORDER BY datetime(e.data || ' ' || e.hora) LIMIT 1) AS entrevista_hora,
                (SELECT unidade FROM entrevistas e WHERE e.candidatura_id=candidaturas.id
                    AND e.status='agendada' AND datetime(e.data || ' ' || e.hora) > datetime('now','localtime')
                    ORDER BY datetime(e.data || ' ' || e.hora) LIMIT 1) AS entrevista_unidade
            FROM candidaturas
            ${whereClause}
            ORDER BY datetime(criada_em) DESC, id DESC
            LIMIT ? OFFSET ?
        `).all(...parameters, pageSize, (page - 1) * pageSize);

        response.json({
            candidaturas: rows,
            total,
            page,
            pageSize,
            totalPages: Math.ceil(total / pageSize),
        });
    });

    //instruções para buscar e exibir currículo.
    app.get("/api/admin/candidaturas/:id/curriculo/visualizar", requireAdmin, (request, response, next) => {
        const id = Number.parseInt(request.params.id, 10);
        if (!Number.isSafeInteger(id) || id < 1) {
            response.status(400).json({ error: "Identificador de candidatura inválido. " });
            return;
        }

        const record = database.prepare(
            "SELECT arquivo_curriculo FROM candidaturas WHERE id = ?",
        ).get(id);
        if (!record) {
            response.status(404).json({ error: "Candidatura não encontrada. " });
            return;
        }

        const filename = path.basename(record.arquivo_curriculo);
        if (filename !== record.arquivo_curriculo || !/^[\da-f-]+\.(pdf|doc|docx)$/i.test(filename)) {
            response.status(500).json({ error: "O arquivo do currículo não está disponível. " });
            return;
        }

        const filePath = path.join(UPLOAD_DIR, filename)
        response.setHeader("Content-Disposition", "inline");
        response.sendFile(filePath)
    })

    app.get("/api/admin/candidaturas/:id/curriculo", requireAdmin, (request, response, next) => {
        const id = Number.parseInt(request.params.id, 10);
        if (!Number.isSafeInteger(id) || id < 1) {
            response.status(400).json({ error: "Identificador de candidatura inválido." });
            return;
        }

        const record = database.prepare(
            "SELECT arquivo_curriculo FROM candidaturas WHERE id = ?",
        ).get(id);
        if (!record) {
            response.status(404).json({ error: "Candidatura não encontrada." });
            return;
        }

        const filename = path.basename(record.arquivo_curriculo);
        if (filename !== record.arquivo_curriculo || !/^[\da-f-]+\.(pdf|doc|docx)$/i.test(filename)) {
            response.status(500).json({ error: "O arquivo do currículo não está disponível." });
            return;
        }

        response.download(path.join(UPLOAD_DIR, filename), `curriculo-${id}${path.extname(filename)}`, (error) => {
            if (error && !response.headersSent) {
                if (error.code === "ENOENT") {
                    response.status(404).json({ error: "O arquivo do currículo não foi encontrado." });
                    return;
                }
                next(error);
            }
        });
    });

    app.get("/api/vagas", (request, response) => {
        database.prepare("UPDATE vagas SET status='encerrada' WHERE status='publicada' AND date(fim_inscricoes) < date('now','localtime')").run();
        const rows = database.prepare(`SELECT id, cargo, descricao, unidade, setor, inicio_inscricoes, fim_inscricoes, questionario
            FROM vagas WHERE status = 'publicada' AND date('now','localtime') BETWEEN date(inicio_inscricoes) AND date(fim_inscricoes)
            ORDER BY datetime(criada_em) DESC`).all();
        response.json({
            vagas: rows.map((vaga) => ({
                ...vaga,
                // O gabarito nunca é enviado à área pública do candidato.
                questionario: JSON.parse(vaga.questionario || "[]").map(({ respostas_corretas, resposta_correta, ...question }) => question)
            }))
        });
    });

    app.get("/api/admin/checklists", requireAdmin, (request, response) => {
        const rows = database.prepare("SELECT id,titulo,itens,criada_em FROM checklist_templates ORDER BY criada_em DESC, id DESC").all();
        response.json({
            checklists: rows.map(row => ({
                ...row,
                vaga_checklist_template_ids: JSON.parse(row.vaga_checklist_template_ids || "[]"),
                vaga_interview_question_template_ids: JSON.parse(row.vaga_interview_question_template_ids || "[]"),
                itens: JSON.parse(row.itens || "[]"),
            })),
        });
    });

    app.post("/api/admin/checklists", requireAdmin, express.json({ limit: "100kb" }), (request, response) => {
        const b = request.body || {};
        const titulo = getTextField(b, "titulo", 150);
        const itens = Array.isArray(b.itens) ? b.itens : [];
        if (!titulo || itens.length < 1 || itens.length > 100
            || itens.some(item => !item || typeof item.descricao !== "string"
                || !item.descricao.trim() || item.descricao.trim().length > 500)) {
            response.status(400).json({ error: "Informe o título e ao menos uma descrição válida no checklist." });
            return;
        }
        const normalizedItems = itens.map(item => ({ descricao: item.descricao.trim() }));
        const result = database.prepare(
            "INSERT INTO checklist_templates (titulo,itens) VALUES (?,?)",
        ).run(titulo, JSON.stringify(normalizedItems));
        registerAdminLog(database, request.adminSession, "Cadastro", "Checklist", Number(result.lastInsertRowid), `Checklist "${titulo}" cadastrado.`);
        response.status(201).json({ id: Number(result.lastInsertRowid), message: "Checklist cadastrado." });
    });

    app.put("/api/admin/checklists/:id", requireAdmin, express.json({ limit: "100kb" }), (request, response) => {
        const id = Number(request.params.id);
        const b = request.body || {};
        const titulo = getTextField(b, "titulo", 150);
        const itens = Array.isArray(b.itens) ? b.itens : [];
        if (!Number.isSafeInteger(id) || id < 1) {
            response.status(400).json({ error: "Checklist inválido." });
            return;
        }
        if (!titulo || itens.length < 1 || itens.length > 100
            || itens.some(item => !item || typeof item.descricao !== "string"
                || !item.descricao.trim() || item.descricao.trim().length > 500)) {
            response.status(400).json({ error: "Informe o título e ao menos uma descrição válida no checklist." });
            return;
        }
        const target = database.prepare("SELECT id,titulo FROM checklist_templates WHERE id=?").get(id);
        if (!target) {
            response.status(404).json({ error: "Checklist não encontrado." });
            return;
        }
        const normalizedItems = itens.map(item => ({ descricao: item.descricao.trim() }));
        database.prepare("UPDATE checklist_templates SET titulo=?,itens=? WHERE id=?")
            .run(titulo, JSON.stringify(normalizedItems), id);
        registerAdminLog(database, request.adminSession, "Alteração", "Checklist", id, `Checklist "${target.titulo}" alterado para "${titulo}".`);
        response.json({ message: "Checklist atualizado." });
    });

    app.delete("/api/admin/checklists/:id", requireAdmin, (request, response) => {
        const id = Number(request.params.id);
        if (!Number.isSafeInteger(id) || id < 1) {
            response.status(400).json({ error: "Checklist inválido." });
            return;
        }
        const target = database.prepare("SELECT id,titulo FROM checklist_templates WHERE id=?").get(id);
        if (!target) {
            response.status(404).json({ error: "Checklist não encontrado." });
            return;
        }
        database.prepare("DELETE FROM checklist_templates WHERE id=?").run(id);
        registerAdminLog(database, request.adminSession, "Exclusão", "Checklist", id, `Checklist "${target.titulo}" excluído.`);
        response.json({ message: "Checklist excluído." });
    });

    app.get("/api/admin/questionarios-entrevista", requireAdmin, (request, response) => {
        const rows = database.prepare("SELECT id,titulo,perguntas,criada_em FROM interview_question_templates ORDER BY criada_em DESC, id DESC").all();
        response.json({
            questionarios: rows.map(row => ({
                ...row,
                perguntas: JSON.parse(row.perguntas || "[]"),
            })),
        });
    });

    app.post("/api/admin/questionarios-entrevista", requireAdmin, express.json({ limit: "100kb" }), (request, response) => {
        const b = request.body || {};
        const titulo = getTextField(b, "titulo", 150);
        const perguntas = Array.isArray(b.perguntas) ? b.perguntas : [];
        if (!titulo || perguntas.length < 1 || perguntas.length > 30
            || perguntas.some(question => !question || typeof question.pergunta !== "string"
                || !question.pergunta.trim() || question.pergunta.length > 500
                || !["discursiva", "multipla_escolha", "multipla_escolha_unica", "multipla_escolha_varias"].includes(question.tipo || "discursiva"))) {
            response.status(400).json({ error: "Informe o título e ao menos uma pergunta válida." });
            return;
        }
        const normalized = perguntas.map(question => ({
            pergunta: question.pergunta.trim(),
            tipo: question.tipo || "discursiva",
            opcoes: Array.isArray(question.opcoes) ? question.opcoes : [],
            respostas_corretas: Array.isArray(question.respostas_corretas) ? question.respostas_corretas : [],
            obrigatoria: question.obrigatoria !== false,
        }));
        const result = database.prepare("INSERT INTO interview_question_templates (titulo,perguntas) VALUES (?,?)")
            .run(titulo, JSON.stringify(normalized));
        registerAdminLog(database, request.adminSession, "Cadastro", "Questionário de entrevista", Number(result.lastInsertRowid), `Questionário "${titulo}" cadastrado.`);
        response.status(201).json({ id: Number(result.lastInsertRowid), message: "Questionário cadastrado." });
    });

    app.put("/api/admin/questionarios-entrevista/:id", requireAdmin, express.json({ limit: "100kb" }), (request, response) => {
        const id = Number(request.params.id);
        const b = request.body || {};
        const titulo = getTextField(b, "titulo", 150);
        const perguntas = Array.isArray(b.perguntas) ? b.perguntas : [];
        if (!Number.isSafeInteger(id) || id < 1) {
            response.status(400).json({ error: "Questionário inválido." });
            return;
        }
        if (!titulo || perguntas.length < 1 || perguntas.length > 30
            || perguntas.some(question => !question || typeof question.pergunta !== "string"
                || !question.pergunta.trim() || question.pergunta.length > 500
                || !["discursiva", "multipla_escolha", "multipla_escolha_unica", "multipla_escolha_varias"].includes(question.tipo || "discursiva"))) {
            response.status(400).json({ error: "Informe o título e ao menos uma pergunta válida." });
            return;
        }
        const target = database.prepare("SELECT id,titulo FROM interview_question_templates WHERE id=?").get(id);
        if (!target) {
            response.status(404).json({ error: "Questionário não encontrado." });
            return;
        }
        const normalized = perguntas.map(question => ({
            pergunta: question.pergunta.trim(),
            tipo: question.tipo || "discursiva",
            opcoes: Array.isArray(question.opcoes) ? question.opcoes : [],
            respostas_corretas: Array.isArray(question.respostas_corretas) ? question.respostas_corretas : [],
            obrigatoria: question.obrigatoria !== false,
        }));
        database.prepare("UPDATE interview_question_templates SET titulo=?,perguntas=? WHERE id=?")
            .run(titulo, JSON.stringify(normalized), id);
        registerAdminLog(database, request.adminSession, "Alteração", "Questionário de entrevista", id, `Questionário "${target.titulo}" alterado para "${titulo}".`);
        response.json({ message: "Questionário atualizado." });
    });

    app.delete("/api/admin/questionarios-entrevista/:id", requireAdmin, (request, response) => {
        const id = Number(request.params.id);
        if (!Number.isSafeInteger(id) || id < 1) {
            response.status(400).json({ error: "Questionário inválido." });
            return;
        }
        const target = database.prepare("SELECT id,titulo FROM interview_question_templates WHERE id=?").get(id);
        if (!target) {
            response.status(404).json({ error: "Questionário não encontrado." });
            return;
        }
        database.prepare("DELETE FROM interview_question_templates WHERE id=?").run(id);
        registerAdminLog(database, request.adminSession, "Exclusão", "Questionário de entrevista", id, `Questionário "${target.titulo}" excluído.`);
        response.json({ message: "Questionário excluído." });
    });

    app.get("/api/admin/dashboard", requireAdmin, (request, response) => {
        database.prepare("UPDATE vagas SET status='encerrada' WHERE status='publicada' AND date(fim_inscricoes) < date('now','localtime')").run();
        const count = (sql) => database.prepare(sql).get().total;
        const vagas = {
            publicadas: count("SELECT COUNT(*) total FROM vagas WHERE status='publicada'"),
            encerradas: count("SELECT COUNT(*) total FROM vagas WHERE status='encerrada'"),
            rascunhos: count("SELECT COUNT(*) total FROM vagas WHERE status='rascunho'")
        };
        const candidaturas = {
            recebidas: count("SELECT COUNT(*) total FROM candidaturas"),
            aprovadas: count("SELECT COUNT(*) total FROM candidaturas WHERE status='aprovada'"),
            rejeitadas: count("SELECT COUNT(*) total FROM candidaturas WHERE status='rejeitada'"),
            naoAvaliadas: count("SELECT COUNT(*) total FROM candidaturas WHERE status='nao_avaliada'"),
            bancoTalentos: count("SELECT COUNT(*) total FROM candidaturas WHERE status='banco_talentos'")
        };
        const entrevistas = database.prepare("SELECT data, COUNT(*) total FROM entrevistas WHERE data >= date('now','localtime','start of month') GROUP BY data").all();
        response.json({ vagas, candidaturas, entrevistas });
    });

    app.get("/api/admin/vagas", requireAdmin, (request, response) => {
        database.prepare("UPDATE vagas SET status='encerrada' WHERE status='publicada' AND date(fim_inscricoes) < date('now','localtime')").run();
        const rows = database.prepare(`SELECT v.*, (SELECT COUNT(*) FROM candidaturas c WHERE c.vaga_id=v.id) AS candidaturas
            FROM vagas v ORDER BY v.id DESC`).all();
        response.json({ vagas: rows.map(v => ({
            ...v,
            questionario: JSON.parse(v.questionario || "[]"),
            checklist_template_ids: JSON.parse(v.checklist_template_ids || "[]"),
            interview_question_template_ids: JSON.parse(v.interview_question_template_ids || "[]"),
        })) });
    });

    app.post("/api/admin/vagas", requireAdmin, express.json({ limit: "100kb" }), (request, response) => {
        const b = request.body || {};
        const descricao = getTextField(b, "descricao", 5000), cargo = getTextField(b, "cargo", 150);
        const unidade = getTextField(b, "unidade", 40), setor = getTextField(b, "setor", 50);
        const inicio = getTextField(b, "inicio_inscricoes", 10), fim = getTextField(b, "fim_inscricoes", 10);
        const questionario = Array.isArray(b.questionario) ? b.questionario : [];
        const checklistTemplateIds = Array.isArray(b.checklist_template_ids)
            ? [...new Set(b.checklist_template_ids.map(Number).filter(id => Number.isSafeInteger(id) && id > 0))]
            : [];
        const interviewQuestionTemplateIds = Array.isArray(b.interview_question_template_ids)
            ? [...new Set(b.interview_question_template_ids.map(Number).filter(id => Number.isSafeInteger(id) && id > 0))]
            : [];
        if (!descricao || !cargo || !ALLOWED_UNITS.has(unidade) || !ALLOWED_SECTORS.has(setor)
            || !isCalendarDate(inicio) || !isCalendarDate(fim) || fim < inicio || questionario.length > 30
            || questionario.some(q => !q || typeof q.pergunta !== "string" || !q.pergunta.trim() || q.pergunta.length > 500
                || (q.tipo && !["discursiva", "multipla_escolha", "multipla_escolha_unica", "multipla_escolha_varias"].includes(q.tipo))
                || (q.obrigatoria !== undefined && typeof q.obrigatoria !== "boolean")
                || (!["discursiva"].includes(q.tipo || "discursiva")
                    && (!Array.isArray(q.opcoes) || q.opcoes.length < 2 || q.opcoes.length > 20
                        || q.opcoes.some(option => typeof option !== "string" || !option.trim() || option.length > 200)
                        || (q.respostas_corretas !== undefined && (!Array.isArray(q.respostas_corretas)
                            || q.respostas_corretas.some(answer => typeof answer !== "string" || !q.opcoes.includes(answer))))
                        || ((q.tipo === "multipla_escolha_unica" || q.tipo === "multipla_escolha") && (q.respostas_corretas || []).length > 1))))) {
            response.status(400).json({ error: "Confira os dados da vaga, as datas e as perguntas do questionário." }); return;
        }
        if (checklistTemplateIds.some(templateId => !database.prepare("SELECT id FROM checklist_templates WHERE id=?").get(templateId))
            || interviewQuestionTemplateIds.some(templateId => !database.prepare("SELECT id FROM interview_question_templates WHERE id=?").get(templateId))) {
            response.status(400).json({ error: "Um dos modelos selecionados para entrevista não existe." });
            return;
        }
        const result = database.prepare(`INSERT INTO vagas (descricao,cargo,unidade,setor,inicio_inscricoes,fim_inscricoes,questionario,status,checklist_template_ids,interview_question_template_ids)
            VALUES (?,?,?,?,?,?,?,?,?,?)`).run(descricao, cargo, unidade, setor, inicio, fim, JSON.stringify(questionario), b.publicar ? "publicada" : "rascunho",
            JSON.stringify(checklistTemplateIds), JSON.stringify(interviewQuestionTemplateIds));
        response.status(201).json({ id: Number(result.lastInsertRowid), message: "Vaga cadastrada." });
    });

    app.put("/api/admin/vagas/:id", requireAdmin, express.json({ limit: "100kb" }), (request, response) => {
        const b = request.body || {};
        const descricao = getTextField(b, "descricao", 5000);
        const cargo = getTextField(b, "cargo", 150);
        const unidade = getTextField(b, "unidade", 40);
        const setor = getTextField(b, "setor", 50);
        const inicio = getTextField(b, "inicio_inscricoes", 10);
        const fim = getTextField(b, "fim_inscricoes", 10);
        const questionario = Array.isArray(b.questionario) ? b.questionario : [];
        const checklistTemplateIds = Array.isArray(b.checklist_template_ids)
            ? [...new Set(b.checklist_template_ids.map(Number).filter(id => Number.isSafeInteger(id) && id > 0))]
            : [];
        const interviewQuestionTemplateIds = Array.isArray(b.interview_question_template_ids)
            ? [...new Set(b.interview_question_template_ids.map(Number).filter(id => Number.isSafeInteger(id) && id > 0))]
            : [];
        if (!descricao || !cargo || !ALLOWED_UNITS.has(unidade) || !ALLOWED_SECTORS.has(setor)
            || !isCalendarDate(inicio) || !isCalendarDate(fim) || fim < inicio || questionario.length > 30
            || questionario.some(q => !q || typeof q.pergunta !== "string" || !q.pergunta.trim() || q.pergunta.length > 500
                || (q.tipo && !["discursiva", "multipla_escolha", "multipla_escolha_unica", "multipla_escolha_varias"].includes(q.tipo))
                || (q.obrigatoria !== undefined && typeof q.obrigatoria !== "boolean")
                || (!["discursiva"].includes(q.tipo || "discursiva")
                    && (!Array.isArray(q.opcoes) || q.opcoes.length < 2 || q.opcoes.length > 20
                        || q.opcoes.some(option => typeof option !== "string" || !option.trim() || option.length > 200)
                        || (q.respostas_corretas !== undefined && (!Array.isArray(q.respostas_corretas)
                            || q.respostas_corretas.some(answer => typeof answer !== "string" || !q.opcoes.includes(answer))))
                        || ((q.tipo === "multipla_escolha_unica" || q.tipo === "multipla_escolha") && (q.respostas_corretas || []).length > 1))))) {
            response.status(400).json({ error: "Confira os dados da vaga, as datas e as perguntas do questionário." }); return;
        }
        if (checklistTemplateIds.some(templateId => !database.prepare("SELECT id FROM checklist_templates WHERE id=?").get(templateId))
            || interviewQuestionTemplateIds.some(templateId => !database.prepare("SELECT id FROM interview_question_templates WHERE id=?").get(templateId))) {
            response.status(400).json({ error: "Um dos modelos selecionados para entrevista não existe." });
            return;
        }
        const id = Number(request.params.id)
        if (!Number.isSafeInteger(id) || id < 1) {
            response.status(400).json({ error: "Vaga não existe. " }); return;
        }
        const target = database.prepare("SELECT id, status FROM vagas WHERE id=?").get(id);
        if (!target) {
            response.status(404).json({ error: "Vaga inválida. " });
            return;
        }
        if (target.status !== "rascunho") {
            response.status(409).json({ error: "Vaga não pode ser alterada. " });
            return;
        }
        const status = b.publicar ? "publicada" : "rascunho";
        database.prepare("UPDATE vagas SET descricao=?, cargo=?, unidade=?, setor=?, inicio_inscricoes=?, fim_inscricoes=?, questionario=?, status=?, checklist_template_ids=?, interview_question_template_ids=? WHERE id=?")
            .run(descricao, cargo, unidade, setor, inicio, fim, JSON.stringify(questionario), status,
                JSON.stringify(checklistTemplateIds), JSON.stringify(interviewQuestionTemplateIds), id);
        response.json({ message: "Vaga atualizada." });
    })

    app.patch("/api/admin/vagas/:id/status", requireAdmin, express.json({ limit: "5kb" }), (request, response) => {
        const id = Number(request.params.id), status = request.body?.status;
        if (!Number.isSafeInteger(id) || !["publicada", "encerrada", "rascunho"].includes(status)) { response.status(400).json({ error: "Dados inválidos." }); return; }
        const result = database.prepare("UPDATE vagas SET status=? WHERE id=?").run(status, id);
        if (!result.changes) { response.status(404).json({ error: "Vaga não encontrada." }); return; }
        response.json({ message: "Status da vaga atualizado." });
    });

    app.get("/api/admin/entrevistas", requireAdmin, (request, response) => {
        const rows = database.prepare(`SELECT e.*, c.nome, v.cargo AS vaga_cargo,
            v.setor AS vaga_setor, v.unidade AS vaga_unidade,
            v.checklist_template_ids AS vaga_checklist_template_ids,
            v.interview_question_template_ids AS vaga_interview_question_template_ids
            FROM entrevistas e
            JOIN candidaturas c ON c.id=e.candidatura_id
            LEFT JOIN vagas v ON v.id=c.vaga_id
            WHERE e.status='agendada'
            ORDER BY e.data,e.hora`).all();
        response.json({
            entrevistas: rows.map(row => ({
                ...row,
                checklist_snapshot: JSON.parse(row.checklist_snapshot || "[]"),
                questionario_snapshot: JSON.parse(row.questionario_snapshot || "[]"),
                checklist_respostas: JSON.parse(row.checklist_respostas || "{}"),
                questionario_respostas: JSON.parse(row.questionario_respostas || "{}"),
            })),
        });
    });

    app.post("/api/admin/entrevistas", requireAdmin, express.json({ limit: "10kb" }), (request, response) => {
        const b = request.body || {}, candidaturaId = Number(b.candidatura_id), data = b.data, hora = b.hora, unidade = b.unidade;
        if (!Number.isSafeInteger(candidaturaId) || !isCalendarDate(data) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora || "") || !ALLOWED_UNITS.has(unidade)) { response.status(400).json({ error: "Informe candidatura, data, horário e unidade válidos." }); return; }
        if (!database.prepare("SELECT id FROM candidaturas WHERE id=?").get(candidaturaId)) { response.status(404).json({ error: "Candidatura não encontrada." }); return; }
        if (database.prepare("SELECT 1 AS invalid WHERE datetime(? || ' ' || ?) <= datetime('now','localtime')").get(data, hora)) { response.status(400).json({ error: "A data e o horário da entrevista devem estar no futuro." }); return; }
        const active = database.prepare(`SELECT id FROM entrevistas WHERE candidatura_id=? AND status='agendada'
            AND datetime(data || ' ' || hora) > datetime('now','localtime') LIMIT 1`).get(candidaturaId);
        if (active) { response.status(409).json({ error: "Esta candidatura já possui uma entrevista agendada. Altere ou cancele o agendamento existente antes de marcar outra." }); return; }
        const inserted = database.prepare("INSERT INTO entrevistas (candidatura_id,data,hora,unidade,observacoes,status) VALUES (?,?,?,?,?,'agendada')").run(candidaturaId, data, hora, unidade, String(b.observacoes || "").slice(0, 1000));
        registerAdminLog(database, request.adminSession, "Agendamento", "Entrevista", Number(inserted.lastInsertRowid), `Entrevista agendada para a candidatura #${candidaturaId}, em ${data} às ${hora}.`);
        response.status(201).json({ message: "Entrevista agendada." });
    });

    app.patch("/api/admin/entrevistas/:id", requireAdmin, express.json({ limit: "100kb" }), (request, response) => {
        const id = Number(request.params.id), b = request.body || {};
        if (!Number.isSafeInteger(id)) { response.status(400).json({ error: "Entrevista inválida." }); return; }
        const current = database.prepare("SELECT * FROM entrevistas WHERE id=?").get(id);
        if (!current) { response.status(404).json({ error: "Entrevista não encontrada." }); return; }

        if (b.action === "start" || b.action === "save" || b.action === "complete") {
            if (b.action === "start") {
                let checklistSnapshot = Array.isArray(b.checklist_snapshot) ? b.checklist_snapshot : null;
                let questionarioSnapshot = Array.isArray(b.questionario_snapshot) ? b.questionario_snapshot : null;

                if (!checklistSnapshot || !questionarioSnapshot) {
                    const candidatura = database.prepare("SELECT vaga_id FROM candidaturas WHERE id=?").get(current.candidatura_id);
                    const vacancy = candidatura?.vaga_id
                        ? database.prepare("SELECT checklist_template_ids,interview_question_template_ids FROM vagas WHERE id=?").get(candidatura.vaga_id)
                        : null;
                    const checklistIds = vacancy ? JSON.parse(vacancy.checklist_template_ids || "[]") : [];
                    const questionIds = vacancy ? JSON.parse(vacancy.interview_question_template_ids || "[]") : [];

                    checklistSnapshot = checklistIds.map(templateId => {
                        const template = database.prepare("SELECT id,titulo,itens FROM checklist_templates WHERE id=?").get(templateId);
                        if (!template) return null;
                        return {
                            id: template.id,
                            titulo: template.titulo,
                            itens: JSON.parse(template.itens || "[]").map(item => ({ descricao: item.descricao, marcado: false })),
                        };
                    }).filter(Boolean);

                    questionarioSnapshot = questionIds.map(templateId => {
                        const template = database.prepare("SELECT id,titulo,perguntas FROM interview_question_templates WHERE id=?").get(templateId);
                        if (!template) return null;
                        return {
                            id: template.id,
                            titulo: template.titulo,
                            perguntas: JSON.parse(template.perguntas || "[]"),
                        };
                    }).filter(Boolean);
                }

                database.prepare(`
                    UPDATE entrevistas
                    SET checklist_snapshot=?, questionario_snapshot=?, checklist_respostas='{}',
                        questionario_respostas='{}', iniciado_em=CURRENT_TIMESTAMP, finalizada_em=NULL
                    WHERE id=?
                `).run(JSON.stringify(checklistSnapshot), JSON.stringify(questionarioSnapshot), id);
                registerAdminLog(database, request.adminSession, "Início", "Entrevista", id, `Entrevista #${id} iniciada para a candidatura #${current.candidatura_id}.`);
                response.json({ message: "Entrevista iniciada.", iniciado: true }); return;
            }

            if (b.action === "save") {
                const checklistSnapshot = Array.isArray(b.checklist_snapshot) ? b.checklist_snapshot : [];
                const questionarioSnapshot = Array.isArray(b.questionario_snapshot) ? b.questionario_snapshot : [];
                const checklistRespostas = b.checklist_respostas && typeof b.checklist_respostas === "object"
                    ? b.checklist_respostas
                    : JSON.parse(current.checklist_respostas || "{}");
                const questionarioRespostas = b.questionario_respostas && typeof b.questionario_respostas === "object"
                    ? b.questionario_respostas
                    : JSON.parse(current.questionario_respostas || "{}");
                database.prepare(`
                    UPDATE entrevistas
                    SET checklist_snapshot=?, questionario_snapshot=?, checklist_respostas=?,
                        questionario_respostas=?
                    WHERE id=?
                `).run(JSON.stringify(checklistSnapshot), JSON.stringify(questionarioSnapshot),
                    JSON.stringify(checklistRespostas), JSON.stringify(questionarioRespostas), id);
                response.json({ message: "Andamento da entrevista salvo." }); return;
            }

            if (b.action === "complete") {
                const checklistRespostas = b.checklist_respostas && typeof b.checklist_respostas === "object" ? b.checklist_respostas : {};
                const questionarioRespostas = b.questionario_respostas && typeof b.questionario_respostas === "object" ? b.questionario_respostas : {};
                database.prepare(`
                    UPDATE entrevistas
                    SET checklist_respostas=?, questionario_respostas=?, finalizada_em=CURRENT_TIMESTAMP
                    WHERE id=?
                `).run(JSON.stringify(checklistRespostas), JSON.stringify(questionarioRespostas), id);
                registerAdminLog(database, request.adminSession, "Conclusão", "Entrevista", id, `Entrevista #${id} concluída.`);
                response.json({ message: "Entrevista concluída." }); return;
            }
        }
        if (b.status === "cancelada") {
            const justificativa = typeof b.justificativa === "string" ? b.justificativa.trim() : "";
            if (justificativa.length < 3 || justificativa.length > 2000) { response.status(400).json({ error: "Informe uma justificativa para o cancelamento (de 3 a 2.000 caracteres)." }); return; }
            if (current.status !== "agendada") { response.status(409).json({ error: "Esta entrevista já foi encerrada." }); return; }
            database.prepare("UPDATE entrevistas SET status='cancelada' WHERE id=?").run(id);
            const candidate = database.prepare("SELECT nome FROM candidaturas WHERE id=?").get(current.candidatura_id);
            registerAdminLog(database, request.adminSession, "Cancelamento", "Entrevista", id, `Entrevista da candidatura #${current.candidatura_id} (${candidate?.nome || "Candidato"}) cancelada. Justificativa: ${justificativa}`);
            response.json({ message: "Entrevista cancelada. A candidatura está liberada para novo agendamento." }); return;
        }
        const data = b.data ?? current.data, hora = b.hora ?? current.hora, unidade = b.unidade ?? current.unidade;
        if (!isCalendarDate(data) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora || "") || !ALLOWED_UNITS.has(unidade)) { response.status(400).json({ error: "Informe data, horário e unidade válidos." }); return; }
        if (database.prepare("SELECT 1 AS invalid WHERE datetime(? || ' ' || ?) <= datetime('now','localtime')").get(data, hora)) { response.status(400).json({ error: "A data e o horário da entrevista devem estar no futuro." }); return; }
        const active = database.prepare(`SELECT id FROM entrevistas WHERE candidatura_id=? AND status='agendada'
            AND datetime(data || ' ' || hora) > datetime('now','localtime') AND id<>? LIMIT 1`).get(current.candidatura_id, id);
        if (active) { response.status(409).json({ error: "Já existe outra entrevista ativa para esta candidatura." }); return; }
        database.prepare("UPDATE entrevistas SET data=?,hora=?,unidade=?,observacoes=?,status='agendada' WHERE id=?")
            .run(data, hora, unidade, String(b.observacoes ?? current.observacoes ?? "").slice(0, 1000), id);
        registerAdminLog(database, request.adminSession, "Alteração", "Entrevista", id, `Entrevista da candidatura #${current.candidatura_id} alterada para ${data} às ${hora} (${unidade}).`);
        response.json({ message: "Entrevista atualizada." });
    });

    app.patch("/api/admin/candidaturas/:id/status", requireAdmin, express.json({ limit: "5kb" }), (request, response) => {
        const status = request.body?.status, id = Number(request.params.id);
        const motivo = typeof request.body?.motivo === "string" ? request.body.motivo.trim() : "";
        if (!Number.isSafeInteger(id) || !["nao_avaliada", "aprovada", "rejeitada", "banco_talentos"].includes(status)) { response.status(400).json({ error: "Status inválido." }); return; }
        if (status === "rejeitada" && (motivo.length < 3 || motivo.length > 2000)) { response.status(400).json({ error: "Informe o motivo da rejeição (de 3 a 2.000 caracteres)." }); return; }
        const current = database.prepare("SELECT nome,status,motivo_rejeicao FROM candidaturas WHERE id=?").get(id);
        if (!current) { response.status(404).json({ error: "Candidatura não encontrada." }); return; }
        const result = status === "rejeitada"
            ? database.prepare("UPDATE candidaturas SET status=?, motivo_rejeicao=? WHERE id=?").run(status, motivo, id)
            : database.prepare("UPDATE candidaturas SET status=?, motivo_rejeicao='' WHERE id=?").run(status, id);
        if (!result.changes) { response.status(404).json({ error: "Candidatura não encontrada." }); return; }
        if (current.status !== status) {
            const statusLabels = {
                nao_avaliada: "Não avaliada",
                aprovada: "Aprovada",
                rejeitada: "Rejeitada",
                banco_talentos: "Banco de talentos",
            };
            const description = status === "rejeitada"
                ? `Candidatura #${id} (${current.nome}) alterada de "${statusLabels[current.status] || current.status}" para "Rejeitada". Motivo: ${motivo}`
                : `Candidatura #${id} (${current.nome}) alterada de "${statusLabels[current.status] || current.status}" para "${statusLabels[status]}".`;
            registerAdminLog(database, request.adminSession, "Alteração", "Candidatura", id, description);
        }
        response.json({ message: "Avaliação atualizada." });
    });

    app.post("/api/candidaturas", upload.single("arquivo"), async (request, response) => {
        const body = request.body || {};
        const fields = {
            nome: getTextField(body, "nome", 150),
            cpf: getTextField(body, "cpf", 20),
            email: getTextField(body, "email", 254).toLowerCase(),
            telefone: getTextField(body, "telefone", 30),
            cidade: getTextField(body, "cidade-residencia", 100),
            unidade: getTextField(body, "opcoes", 40) || "sem-preferencia",
            setor: getTextField(body, "sector", 50),
            resumo: getTextField(body, "resumo-profissional", 5000),
            vagaId: body.vaga_id ? Number(body.vaga_id) : null,
            respostas: typeof body.respostas_questionario === "string" ? body.respostas_questionario : "{}",
        };
        const cpf = fields.cpf.replace(/[.\-\s]/g, "");
        const missingRequiredField = [
            fields.nome,
            fields.email,
            fields.telefone,
            fields.cidade,
            fields.setor,
            fields.resumo,
        ].some((value) => !value);

        if (missingRequiredField || !isValidCpf(cpf)) {
            await removeUpload(request.file?.path);
            response.status(400).json({ error: "Preencha os campos obrigatórios e informe um CPF válido." });
            return;
        }

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email)) {
            await removeUpload(request.file?.path);
            response.status(400).json({ error: "Informe um e-mail válido." });
            return;
        }

        if (!ALLOWED_UNITS.has(fields.unidade) || !ALLOWED_SECTORS.has(fields.setor)) {
            await removeUpload(request.file?.path);
            response.status(400).json({ error: "Selecione uma unidade e um setor válidos." });
            return;
        }

        if (body.consentimento !== "on") {
            await removeUpload(request.file?.path);
            response.status(400).json({ error: "É necessário confirmar a ciência sobre o uso dos dados." });
            return;
        }

        if (!request.file) {
            response.status(400).json({ error: "Anexe seu currículo em PDF, DOC ou DOCX." });
            return;
        }

        const extension = path.extname(request.file.originalname).toLowerCase();
        const fileContents = await readFile(request.file.path);
        if (!hasExpectedFileSignature(fileContents, extension)) {
            await removeUpload(request.file.path);
            response.status(400).json({ error: "O conteúdo do arquivo não corresponde ao formato informado." });
            return;
        }

        if (body.vaga_id && (!Number.isSafeInteger(fields.vagaId) || fields.vagaId < 1)) { await removeUpload(request.file.path); response.status(400).json({ error: "Vaga selecionada inválida." }); return; }
        let answers = {};
        try { answers = JSON.parse(fields.respostas); } catch { await removeUpload(request.file.path); response.status(400).json({ error: "As respostas do questionário são inválidas." }); return; }
        if (!answers || typeof answers !== "object" || Array.isArray(answers)) { await removeUpload(request.file.path); response.status(400).json({ error: "As respostas do questionário são inválidas." }); return; }
        if (fields.vagaId !== null) {
            const vaga = database.prepare("SELECT id,questionario FROM vagas WHERE id=? AND status='publicada' AND date('now','localtime') BETWEEN date(inicio_inscricoes) AND date(fim_inscricoes)").get(fields.vagaId);
            if (!vaga) { await removeUpload(request.file.path); response.status(400).json({ error: "Esta vaga não está recebendo candidaturas." }); return; }
            const questions = JSON.parse(vaga.questionario || "[]");
            if (questions.some(q => {
                const answer = answers[q.pergunta];
                const type = q.tipo || "discursiva";
                const isMultiple = type === "multipla_escolha" || type === "multipla_escolha_unica" || type === "multipla_escolha_varias";
                const isMultiAnswer = type === "multipla_escolha_varias";
                const hasAnswer = Array.isArray(answer) ? answer.length > 0 : typeof answer === "string" && answer.trim().length > 0;
                const validType = answer === undefined
                    || (isMultiAnswer
                        ? Array.isArray(answer) && answer.length <= (q.opcoes || []).length && answer.every(item => typeof item === "string" && item.length <= 2000)
                        : typeof answer === "string" && answer.length <= 2000);
                const validChoice = !hasAnswer || !isMultiple
                    || (Array.isArray(q.opcoes) && (isMultiAnswer ? answer.every(item => q.opcoes.includes(item)) : q.opcoes.includes(answer)));
                return !validType || !validChoice || (q.obrigatoria !== false && !hasAnswer);
            })) { await removeUpload(request.file.path); response.status(400).json({ error: "Responda todas as perguntas obrigatórias com uma opção válida." }); return; }
        }
        try {
            insertApplication.run(
                fields.nome,
                cpf,
                fields.email,
                fields.telefone,
                fields.cidade,
                fields.unidade,
                fields.setor,
                fields.resumo,
                path.basename(request.file.path),
                Number.isSafeInteger(fields.vagaId) ? fields.vagaId : null,
                fields.respostas.slice(0, 20000),
                "nao_avaliada",
            );
        } catch (error) {
            await removeUpload(request.file.path);
            throw error;
        }

        response.status(201).json({ message: "Candidatura enviada com sucesso." });
    });

    app.use("/assets", express.static(path.join(PUBLIC_DIR, "assets"), { index: false }));
    app.use("/css", express.static(path.join(PUBLIC_DIR, "css"), { index: false }));
    app.use("/js", express.static(path.join(PUBLIC_DIR, "js"), { index: false }));
    app.use("/pages", express.static(path.join(PUBLIC_DIR, "pages"), { index: false }));
    app.get("/", (request, response) => {
        response.sendFile(path.join(PUBLIC_DIR, "index.html"));
    });
    app.use((request, response) => {
        response.status(404).send("Página não encontrada.");
    });

    app.use((error, request, response, next) => {
        if (response.headersSent) {
            next(error);
            return;
        }

        if (error instanceof multer.MulterError) {
            const status = error.code === "LIMIT_FILE_SIZE" ? 413 : 400;
            const message = error.code === "LIMIT_FILE_SIZE"
                ? "O currículo deve ter no máximo 5 MB."
                : "Não foi possível processar o formulário. Confira os campos e o anexo.";
            response.status(status).json({ error: message });
            return;
        }

        if (error instanceof UploadValidationError) {
            response.status(400).json({ error: error.message });
            return;
        }

        console.error("Erro ao processar a requisição:", error);
        response.status(500).json({ error: "Não foi possível enviar a candidatura. Tente novamente mais tarde." });
    });

    const port = Number(process.env.PORT || 3000);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error("A variável PORT precisa ser um número entre 1 e 65535.");
    }

    const server = // Inicialização do servidor HTTP na porta configurada pelo ambiente.
        app.listen(port, () => {
            console.log(`Servidor disponível em http://localhost:${port}`);
            console.log(`Banco SQLite: ${DATABASE_PATH}`);
        });

    for (const signal of ["SIGINT", "SIGTERM"]) {
        process.on(signal, () => {
            server.close(() => {
                database.close();
                process.exit(0);
            });
        });
    }
}

startServer().catch((error) => {
    console.error("Não foi possível iniciar o servidor:", error);
    process.exitCode = 1;
});

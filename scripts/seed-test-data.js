/**
 * Popula o banco local com registros fictícios para testar vagas, candidaturas e entrevistas.
 * Todos os dados usam identificadores [TESTE] e e-mails @teste.opcao.local para remoção segura.
 */
const { DatabaseSync } = require("node:sqlite");
const { mkdir, writeFile } = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const ROOT = path.resolve(__dirname, "..");
const PRIVATE = process.env.PRIVATE_DATA_DIR ? path.resolve(process.env.PRIVATE_DATA_DIR) : path.join(ROOT, "private-data");
const UPLOADS = path.join(PRIVATE, "curriculos");
const DB_PATH = path.join(PRIVATE, "candidaturas.sqlite");

function validCpf(seed) {
  const base = String(seed).padStart(9, "0").slice(-9).split("").map(Number);
  for (let length = 9; length <= 10; length++) {
    let sum = 0;
    for (let i = 0; i < length; i++) sum += base[i] * (length + 1 - i);
    const digit = ((sum * 10) % 11) % 10;
    base.push(digit);
  }
  return base.join("");
}

function dateOffset(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

async function main() {
  await mkdir(UPLOADS, { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS vagas (
      id INTEGER PRIMARY KEY, descricao TEXT NOT NULL, cargo TEXT NOT NULL,
      unidade TEXT NOT NULL, setor TEXT NOT NULL, inicio_inscricoes TEXT NOT NULL,
      fim_inscricoes TEXT NOT NULL, questionario TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'rascunho', criada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS candidaturas (
      id INTEGER PRIMARY KEY, nome TEXT NOT NULL, cpf TEXT NOT NULL, email TEXT NOT NULL,
      telefone TEXT NOT NULL, cidade_residencia TEXT NOT NULL, unidade_preferencia TEXT NOT NULL,
      setor_preferencia TEXT NOT NULL, resumo_profissional TEXT NOT NULL,
      arquivo_curriculo TEXT NOT NULL UNIQUE, consentimento_privacidade INTEGER NOT NULL,
      criada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, vaga_id INTEGER REFERENCES vagas(id),
      status TEXT NOT NULL DEFAULT 'nao_avaliada', respostas_questionario TEXT NOT NULL DEFAULT '{}'
    );
    CREATE TABLE IF NOT EXISTS entrevistas (
      id INTEGER PRIMARY KEY, candidatura_id INTEGER NOT NULL REFERENCES candidaturas(id) ON DELETE CASCADE,
      data TEXT NOT NULL, hora TEXT NOT NULL, unidade TEXT NOT NULL,
      observacoes TEXT DEFAULT '', criada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  // Mantém compatibilidade caso o banco tenha sido criado por uma versão anterior.
  const columns = db.prepare("PRAGMA table_info(candidaturas)").all().map(column => column.name);
  if (!columns.includes("vaga_id")) db.exec("ALTER TABLE candidaturas ADD COLUMN vaga_id INTEGER REFERENCES vagas(id)");
  if (!columns.includes("status")) db.exec("ALTER TABLE candidaturas ADD COLUMN status TEXT NOT NULL DEFAULT 'nao_avaliada'");
  if (!columns.includes("respostas_questionario")) db.exec("ALTER TABLE candidaturas ADD COLUMN respostas_questionario TEXT NOT NULL DEFAULT '{}'");

  const existing = db.prepare("SELECT COUNT(*) AS total FROM candidaturas WHERE email LIKE '%@teste.opcao.local'").get().total;
  if (existing) {
    console.log("Já existem candidaturas de teste. Execute npm run test:clean antes de recriar a massa.");
    db.close();
    return;
  }

  const questions = [
    { pergunta: "Você possui experiência com atendimento ao cliente?", tipo: "multipla_escolha", opcoes: ["Sim", "Não", "Tenho experiência informal"], obrigatoria: true },
    { pergunta: "Conte brevemente sobre sua experiência profissional.", tipo: "discursiva", opcoes: [], obrigatoria: true }
  ];
  const insertVacancy = db.prepare(`INSERT INTO vagas
    (descricao,cargo,unidade,setor,inicio_inscricoes,fim_inscricoes,questionario,status)
    VALUES (?,?,?,?,?,?,?,?)`);
  const publicVacancy = Number(insertVacancy.run(
    "[TESTE] Atuação em loja para validar o fluxo de candidatura.", " [TESTE] Operador(a) de Caixa",
    "matriz", "frente-de-loja", dateOffset(-2), dateOffset(20), JSON.stringify(questions), "publicada"
  ).lastInsertRowid);
  insertVacancy.run("[TESTE] Vaga salva sem publicação.", "[TESTE] Auxiliar Administrativo",
    "matriz", "administrativo", dateOffset(0), dateOffset(30), "[]", "rascunho");
  insertVacancy.run("[TESTE] Vaga encerrada para validar filtros.", "[TESTE] Repositor(a)",
    "mercadao-alto-alegria", "reposição", dateOffset(-30), dateOffset(-1), "[]", "encerrada");

  const pdf = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 0/Kids[]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF");
  const insertCandidate = db.prepare(`INSERT INTO candidaturas
    (nome,cpf,email,telefone,cidade_residencia,unidade_preferencia,setor_preferencia,
     resumo_profissional,arquivo_curriculo,consentimento_privacidade,vaga_id,respostas_questionario,status)
    VALUES (?,?,?,?,?,?,?,?,?,1,?,?,?)`);
  const candidates = [
    { name: "Candidato Teste - Ana", email: "ana@teste.opcao.local", status: "nao_avaliada", vacancy: publicVacancy, unit: "matriz", sector: "frente-de-loja", answers: { "Você possui experiência com atendimento ao cliente?": "Sim", "Conte brevemente sobre sua experiência profissional.": "Experiência fictícia de teste." } },
    { name: "Candidato Teste - Bruno", email: "bruno@teste.opcao.local", status: "aprovada", vacancy: publicVacancy, unit: "matriz", sector: "frente-de-loja", answers: { "Você possui experiência com atendimento ao cliente?": "Tenho experiência informal", "Conte brevemente sobre sua experiência profissional.": "Perfil fictício aprovado para validar status." } },
    { name: "Candidato Teste - Carla", email: "carla@teste.opcao.local", status: "banco_talentos", vacancy: null, unit: "sem-preferencia", sector: "sem-preferencia", answers: {} }
  ];
  const candidateIds = [];
  for (let index = 0; index < candidates.length; index++) {
    const candidate = candidates[index];
    const filename = `teste-${randomUUID()}.pdf`;
    await writeFile(path.join(UPLOADS, filename), pdf);
    const result = insertCandidate.run(
      candidate.name, validCpf(123450000 + index), candidate.email, "(88) 90000-0000",
      "Barbalha", candidate.unit, candidate.sector, "Cadastro inteiramente fictício para testes.",
      filename, candidate.vacancy, JSON.stringify(candidate.answers), candidate.status
    );
    candidateIds.push(Number(result.lastInsertRowid));
  }

  const insertInterview = db.prepare("INSERT INTO entrevistas (candidatura_id,data,hora,unidade,observacoes) VALUES (?,?,?,?,?)");
  insertInterview.run(candidateIds[0], dateOffset(1), "09:00", "matriz", "[TESTE] Entrevista para validar agenda.");
  insertInterview.run(candidateIds[1], dateOffset(3), "14:30", "matriz", "[TESTE] Segunda entrevista de demonstração.");

  console.log("Cadastros de teste criados:");
  console.log("- 3 vagas: publicada, rascunho e encerrada.");
  console.log("- 3 candidaturas: não avaliada, aprovada e banco de talentos.");
  console.log("- 2 entrevistas futuras.");
  console.log("Use npm run test:clean para remover somente esses registros.");
  db.close();
}

main().catch(error => { console.error("Falha ao criar dados de teste:", error); process.exitCode = 1; });

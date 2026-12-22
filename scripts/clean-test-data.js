/**
 * Remove exclusivamente os dados criados pelo script seed-test-data.js.
 * Não remove vagas, candidaturas, currículos ou entrevistas reais.
 */
const { DatabaseSync } = require("node:sqlite");
const { readdir, unlink } = require("node:fs/promises");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const PRIVATE = process.env.PRIVATE_DATA_DIR ? path.resolve(process.env.PRIVATE_DATA_DIR) : path.join(ROOT, "private-data");
const DB_PATH = path.join(PRIVATE, "candidaturas.sqlite");
const UPLOADS = path.join(PRIVATE, "curriculos");

async function main() {
  const db = new DatabaseSync(DB_PATH);
  const testCandidates = db.prepare("SELECT id, arquivo_curriculo FROM candidaturas WHERE email LIKE '%@teste.opcao.local'").all();
  const ids = testCandidates.map(candidate => candidate.id);
  const removeInterview = db.prepare("DELETE FROM entrevistas WHERE candidatura_id = ?");
  const removeCandidate = db.prepare("DELETE FROM candidaturas WHERE id = ?");
  ids.forEach(id => { removeInterview.run(id); removeCandidate.run(id); });

  // Remove somente vagas cujo cargo está marcado explicitamente como dado de teste.
  const result = db.prepare("DELETE FROM vagas WHERE cargo LIKE '[TESTE]%' OR cargo LIKE ' [TESTE]%'").run();
  db.close();

  for (const candidate of testCandidates) {
    const filename = candidate.arquivo_curriculo;
    if (!filename.startsWith("teste-")) continue;
    try { await unlink(path.join(UPLOADS, filename)); } catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  console.log(`Dados de teste removidos: ${ids.length} candidatura(s), ${result.changes} vaga(s) e entrevistas vinculadas.`);
}

main().catch(error => { console.error("Falha ao limpar dados de teste:", error); process.exitCode = 1; });

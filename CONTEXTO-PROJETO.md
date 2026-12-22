# Contexto de continuidade — Recrutamento Grupo Opção

> Documento de passagem de contexto para novas conversas de desenvolvimento. Leia este arquivo e `README.md` antes de alterar a arquitetura ou os contratos da aplicação.

## Objetivo e arquitetura

Sistema institucional e de recrutamento do Grupo Opção. A área pública recebe candidaturas e currículos; o painel administrativo permite gerenciar vagas, avaliar candidaturas e organizar entrevistas.

- Backend: Node.js + Express 5.
- Banco: SQLite usando `node:sqlite` (Node.js 22.13+).
- Frontend: HTML, CSS e JavaScript puro, sem framework.
- Arquivos públicos: `public/`.
- Backend: `backend/server.js`.
- Dados privados: `private-data/` (SQLite, currículos, chave criptográfica e credenciais). Nunca mover esse diretório para `public/`.

## Endereços importantes

- `/` ou `/index.html`: página institucional.
- `/pages/trabalhe-conosco.html`: formulário público de candidatura.
- `/admin`: login administrativo.
- `/admin/candidaturas`: painel de recrutamento.

## Painel administrativo

1. **Início:** indicadores de vagas e candidaturas, calendário e próximas entrevistas.
2. **Gestão de Vagas:** cadastro, publicação e encerramento de vagas; unidade, setor, período de inscrição e questionário.
3. **Candidaturas:** filtros, paginação, avaliação, respostas do questionário, currículo e agendamento de entrevista.
4. **Entrevistas:** calendário, filtros por nome, período, unidade e vaga, e lista dos agendamentos.
5. **Configuração:** gerenciamento de usuários conforme a permissão administrativa.

## Questionário de candidatura — contrato atual

Cada vaga armazena `questionario` como JSON. Formato de cada pergunta:

```json
{
  "pergunta": "Você possui experiência?",
  "tipo": "multipla_escolha",
  "opcoes": ["Sim", "Não"],
  "obrigatoria": true
}
```

Tipos aceitos:
- `discursiva`: resposta livre em textarea; `opcoes` pode ser `[]`.
- `multipla_escolha`: alternativas apresentadas como botões de rádio; exige de 2 a 20 opções não vazias.

`obrigatoria` controla se a resposta é exigida. Perguntas antigas que não tenham `tipo` continuam compatíveis e são interpretadas como `discursiva`.

As respostas enviadas são armazenadas em `candidaturas.respostas_questionario`, em JSON no formato `{ "texto da pergunta": "resposta" }`. Para múltipla escolha, a resposta deve corresponder exatamente a uma das alternativas cadastradas. O backend valida também respostas obrigatórias e opções permitidas; não confiar apenas na validação do navegador.

Fluxo:
- `public/js/admin-candidaturas.js`: constrói perguntas e alternativas no cadastro da vaga.
- `backend/server.js`: valida e persiste o JSON da vaga e valida respostas recebidas.
- `public/js/formulario.js`: desenha perguntas públicas e monta o JSON das respostas.
- `public/pages/admin-candidaturas.html`: estrutura da interface administrativa.
- `public/pages/trabalhe-conosco.html`: estrutura do formulário público.

## Vagas e preferências do formulário público

- O seletor de vagas começa com a opção vazia **Outras**. Essa opção representa candidatura sem vaga específica / banco de talentos.
- Ao selecionar uma vaga publicada que possua unidade e setor definidos (ambos diferentes de `sem-preferencia`), o formulário preenche Unidade de preferência e Setor de preferência e desabilita os dois campos.
- Ao selecionar **Outras**, os dois campos são habilitados novamente para escolha livre.
- Campos HTML `disabled` não são incluídos automaticamente em `FormData`. Por isso `formulario.js` inclui explicitamente os valores de unidade (`opcoes`) e setor (`sector`) no envio.
- O backend ainda valida os códigos de unidade e setor aceitos.

## Entrevistas — comportamento implementado

- `GET /api/admin/entrevistas` lista os agendamentos associados ao nome da candidatura e ao cargo da vaga.
- `POST /api/admin/entrevistas` cria um agendamento a partir de uma candidatura.
- Os calendários do Dashboard e da aba Entrevistas reutilizam `renderCalendar()`.
- Selecionar um dia filtra a lista correspondente; clicar novamente remove o filtro.
- Filtros de nome, data inicial/final, unidade e cargo são combinados.
- A lista é ordenada por data e horário.
- Ainda não há operações de editar, remarcar, cancelar ou alterar status de entrevistas. Não criar controles de interface para essas ações sem desenhar antes as rotas e regras de negócio.

## Massa de dados fictícios para testes

Com o servidor parado ou em execução, a partir da pasta do projeto:

```bash
npm run test:seed
```

O comando cria, se ainda não houver dados de teste:
- 3 vagas: publicada, rascunho e encerrada;
- 3 candidaturas: não avaliada, aprovada e banco de talentos;
- 2 entrevistas futuras;
- currículos PDF mínimos e fictícios.

Os registros de teste são identificados por cargos iniciados com `[TESTE]`, e-mails `@teste.opcao.local` e currículos `teste-*.pdf`. Não usar esses dados em produção.

Para remover somente a massa fictícia:

```bash
npm run test:clean
```

O comando remove candidaturas com e-mail `@teste.opcao.local`, entrevistas vinculadas, vagas marcadas `[TESTE]` e os currículos `teste-*.pdf`. Não remove registros reais. O seed não duplica registros: se encontrar candidaturas de teste existentes, orienta executar primeiro a limpeza.

## Arquivos principais

| Arquivo | Responsabilidade |
|---|---|
| `backend/server.js` | Servidor, banco, autenticação, validações e APIs |
| `public/pages/admin-candidaturas.html` | Estrutura do painel |
| `public/js/admin-candidaturas.js` | Abas, dashboard, vagas, candidaturas e entrevistas |
| `public/css/admin-recrutamento.css` | Estilos do painel |
| `public/pages/trabalhe-conosco.html` | Formulário público |
| `public/js/formulario.js` | Vagas, preferências, questionário e envio |
| `public/css/trabalhe-conosco.css` | Estilos do formulário público |
| `scripts/seed-test-data.js` | Criação da massa fictícia |
| `scripts/clean-test-data.js` | Limpeza exclusiva dos dados fictícios |
| `README.md` | Instalação, comandos e documentação geral |

## Convenções de desenvolvimento

- Preservar JavaScript puro, salvo decisão explícita de migração.
- Não renomear IDs HTML sem atualizar os seletores JavaScript.
- Não alterar contratos de API sem atualizar frontend e este documento.
- No painel, reutilizar o helper `json()` para chamadas administrativas.
- Inserir conteúdo dinâmico preferencialmente via `textContent` e APIs de DOM; evitar interpolar dados de usuários em `innerHTML`.
- Autorização deve existir no backend; esconder elementos no frontend não é controle de acesso.
- Não expor currículos, banco, chaves ou credenciais em `public/`.
- Preservar `private-data/` e `.env` ao atualizar o código.
- Manter comentários explicativos em HTML, CSS e JS e atualizar este documento a cada mudança funcional.

## Instalação, execução e validação

```bash
npm install
npm run create-admin
npm start
```

Acesso ao painel: `http://localhost:3000/admin` (login) e `http://localhost:3000/admin/candidaturas` (painel).

Verificação sintática:

```bash
node --check backend/server.js
node --check public/js/admin-candidaturas.js
node --check public/js/admin-login.js
node --check public/js/formulario.js
node --check public/js/main.js
node --check scripts/seed-test-data.js
node --check scripts/clean-test-data.js
```

## Estado desta entrega

- Questionário administrativo agora permite perguntas discursivas e de múltipla escolha com alternativas.
- Formulário público renderiza os dois tipos e envia respostas no formato pergunta → resposta.
- Backend valida tipos, quantidade e conteúdo das alternativas e respostas.
- A opção inicial do seletor de vaga é **Outras**.
- Seleção de vaga com unidade e setor definidos preenche e bloqueia as preferências; **Outras** libera os campos.
- Criados `npm run test:seed` e `npm run test:clean`.
- HTML, CSS e JS do projeto mantêm comentários de arquivo, seções e funções para orientar manutenção e continuidade.

## Próximas evoluções sugeridas

1. Testar no navegador os fluxos de cadastro/publicação, candidatura com os dois tipos de pergunta, bloqueio de preferências e agenda.
2. Decidir se entrevistas precisam de edição, remarcação, cancelamento ou status.
3. Criar testes automatizados de API para questionários, autenticação, permissões e candidaturas.

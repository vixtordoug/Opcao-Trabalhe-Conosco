# Grupo Opção — Site institucional e Recrutamento

Aplicação web do Grupo Opção com páginas institucionais, recebimento de candidaturas e painel administrativo de recrutamento e seleção. Este documento descreve a arquitetura e as regras atuais para facilitar a continuidade do desenvolvimento em outras conversas.

## 1. Tecnologias e requisitos

- **Backend:** Node.js e Express 5.
- **Runtime recomendado:** Node.js 22.13 ou superior, pois o projeto utiliza `node:sqlite`.
- **Banco de dados:** SQLite.
- **Frontend:** HTML5, CSS3 e JavaScript puro (sem framework de interface).
- **Upload:** Multer para recebimento de currículos e arquivos enviados pelos formulários.
- **Dependências:** instaladas com npm.

## 2. Instalação e execução

```bash
npm install
npm run create-admin
npm start
```

O servidor inicia em `http://localhost:3000`, salvo quando a variável `PORT` define outra porta. Para desenvolvimento com reinicialização automática:

```bash
npm run dev
```

O arquivo `.env.example` apresenta as variáveis esperadas. Configure o ambiente real sem publicar segredos no repositório.

## 3. Estrutura do projeto

```text
opcao-recrutamento/
├── backend/
│   └── server.js                 # Express, SQLite, autenticação, validações e endpoints
├── public/
│   ├── index.html                # Página institucional inicial
│   ├── pages/
│   │   ├── sobre-nos.html        # Apresentação institucional
│   │   ├── areacolab.html        # Área do colaborador
│   │   ├── trabalhe-conosco.html # Página/formulário público de candidatura
│   │   ├── admin-login.html      # Login administrativo
│   │   └── admin-candidaturas.html # Painel de recrutamento
│   ├── css/
│   │   ├── main.css              # Estilos globais
│   │   ├── design-system.css     # Tokens e componentes compartilhados
│   │   ├── admin.css             # Estilos administrativos compartilhados
│   │   ├── admin-recrutamento.css# Estilos do painel de recrutamento
│   │   ├── trabalhe-conosco.css  # Estilos da candidatura pública
│   │   └── areacolab.css         # Estilos da área do colaborador
│   ├── js/
│   │   ├── main.js               # Interações globais do site
│   │   ├── formulario.js         # Formulário público de candidatura
│   │   ├── admin-login.js        # Autenticação do painel
│   │   └── admin-candidaturas.js # Funcionalidades administrativas
│   └── assets/                   # Imagens e ícones públicos
├── scripts/
│   ├── create-admin.js           # Criação inicial do administrador
│   └── recreate-admin-user.js    # Recuperação/recriação de usuário administrativo
├── private-data/                 # Dados privados criados em execução (não publicar)
├── .env.example
├── package.json
└── README.md
```

## 4. Áreas do painel administrativo

O painel está em `/admin/candidaturas` e é composto por cinco áreas no menu superior:

1. **Início:** indicadores de vagas e candidaturas, calendário de entrevistas e próximas entrevistas.
2. **Gestão de Vagas:** cadastro de oportunidades, descrição, cargo, unidade, setor, período de inscrição e questionário.
3. **Candidaturas:** pesquisa e filtros, paginação, consulta de respostas, download de currículo, avaliação e agendamento de entrevista.
4. **Entrevistas:** calendário mensal interativo, filtros e lista de todos os agendamentos retornados pela API.
5. **Configuração:** cadastro e remoção de usuários administrativos. O item é exibido somente para usuários com permissão de gerenciamento.

### 4.1 Calendário da página Início

- O calendário apresenta a quantidade de entrevistas agendadas em cada dia.
- Os dias são botões interativos, acessíveis por teclado.
- Ao selecionar um dia, o painel lateral passa a exibir somente as entrevistas daquela data.
- Ao clicar novamente no mesmo dia, o filtro é removido e a lista volta a mostrar as próximas entrevistas.
- Os controles de mês anterior e próximo alteram o mês exibido.

### 4.2 Aba Entrevistas

A aba possui um calendário equivalente ao da página Início e uma lista com os agendamentos disponíveis.

- Selecionar um dia no calendário filtra a lista para aquela data.
- Clicar novamente no dia ou usar **Limpar seleção de dia** remove o filtro do calendário.
- Os filtros complementares são: nome do candidato, data inicial, data final, unidade e vaga/cargo.
- Os filtros são combinados: a entrevista precisa atender a todos os critérios preenchidos.
- A lista é ordenada por data e horário, em ordem crescente.
- **Atualizar entrevistas** consulta novamente a API e atualiza o calendário e a lista.
- Os filtros são aplicados no navegador sobre os registros devolvidos pela rota administrativa; não há paginação nessa lista nesta versão.

### 4.3 Agendamento de entrevistas

O agendamento é iniciado pelo botão **Marcar entrevista** em um cartão de candidatura. O formulário solicita data, horário e unidade. O navegador envia esses dados junto ao identificador da candidatura para `POST /api/admin/entrevistas`.

A tabela `entrevistas` contém, atualmente, `id`, `candidatura_id`, `data`, `hora`, `unidade`, `observacoes` e `criada_em`. A consulta administrativa combina entrevistas com candidaturas e vagas para apresentar nome e cargo.

**Limitação atual:** o painel permite consultar e criar agendamentos, mas ainda não oferece edição, cancelamento ou alteração de status de uma entrevista. Não presumir que essas operações existam na API.

## 5. Dados e endpoints relevantes

Rotas públicas principais:

- `GET /` — site institucional.
- `GET /admin` — tela de login.
- `GET /admin/candidaturas` — painel administrativo.
- `GET /api/health` — verificação de disponibilidade.
- `GET /api/vagas` — vagas públicas disponíveis.
- `POST /api/candidaturas` — envio de candidatura.

Rotas administrativas (exigem sessão válida):

- `GET /api/admin/session` — usuário e permissões da sessão.
- `GET /api/admin/dashboard` — indicadores do Dashboard.
- `GET /api/admin/vagas` e `POST /api/admin/vagas` — consulta e criação de vagas.
- `PATCH /api/admin/vagas/:id/status` — atualização do status de vaga.
- `GET /api/admin/candidaturas` — consulta paginada de candidaturas e filtros.
- `PATCH /api/admin/candidaturas/:id/status` — atualização da avaliação.
- `GET /api/admin/candidaturas/:id/curriculo` — download de currículo.
- `GET /api/admin/entrevistas` — lista todos os agendamentos, ordenados por data e horário.
- `POST /api/admin/entrevistas` — cria um agendamento.
- `/api/admin/usuarios` — gerenciamento de usuários, sujeito à permissão específica.

### Estrutura retornada por `GET /api/admin/entrevistas`

A resposta possui o formato `{ "entrevistas": [...] }`. Cada registro inclui os campos da entrevista (`id`, `candidatura_id`, `data`, `hora`, `unidade`, `observacoes`, `criada_em`) e os dados associados à candidatura/vaga (`nome`, `vaga_cargo`). O frontend utiliza esses campos para contar entrevistas no calendário, filtrar e montar os cartões.

## 6. Organização do frontend

O frontend utiliza JavaScript puro e manipulação direta do DOM. Em `admin-candidaturas.js`:

- `$()` e `$$()` são atalhos para seletores DOM.
- `json()` centraliza requisições HTTP, JSON, erros e sessão expirada.
- `state` mantém paginação, mês visível, entrevistas carregadas, datas selecionadas e permissões.
- `switchSection()` alterna as abas e aciona o carregamento necessário.
- `fetchInterviews()` é a função central de consulta dos agendamentos.
- `renderCalendar()` monta os dias e recebe callbacks para seleção, permitindo reutilização nos dois calendários.
- `renderDashboardCalendar()` e `renderInterviewsCalendar()` conectam o calendário ao filtro da respectiva aba.
- `renderUpcoming()` atualiza o resumo da página inicial.
- `renderInterviewsList()` aplica os filtros e monta a lista completa na aba Entrevistas.

Os arquivos HTML, CSS e JavaScript receberam comentários explicativos para indicar a responsabilidade dos arquivos, regiões e funções. Ao alterar a interface, mantenha os IDs usados pelo JavaScript alinhados com os elementos HTML.

## 7. Segurança e armazenamento

O banco, a chave de criptografia, as credenciais administrativas e os currículos permanecem em `private-data/`, fora da pasta pública. Por padrão, o diretório privado é `<raiz-do-projeto>/private-data`. Em produção, recomenda-se definir `PRIVATE_DATA_DIR` para um diretório persistente e não servido pelo servidor web.

- Não publique `private-data/`, `.env`, chaves ou credenciais no Git.
- Restrinja o acesso ao diretório privado ao usuário que executa o serviço.
- Faça backups consistentes e protegidos de todo o diretório privado.
- Não regenere nem substitua `account-data.key`: os dados criptografados dependem dela.

### Atualização de uma instalação existente

1. Pare o servidor e faça backup completo de `private-data/`.
2. Atualize os arquivos de código, preservando a pasta privada e o `.env` existente.
3. Execute `npm install` e inicie com `npm start`.
4. Não sobrescreva o banco, a chave de criptografia ou a pasta de currículos com arquivos do ZIP de código.

A inicialização do backend contém a criação/atualização de tabelas. Antes de modificar o esquema em produção, confira as rotinas de migração existentes no `backend/server.js` e preserve os dados atuais.

## 8. Diretrizes para continuidade do desenvolvimento

- Preservar os endpoints e os nomes de campos existentes, salvo quando uma alteração de contrato for planejada e documentada.
- Antes de criar uma tabela ou endpoint, verificar se a funcionalidade já existe no backend.
- Não colocar dados privados dentro de `public/`.
- Usar `textContent` para inserir conteúdo dinâmico de usuários sempre que possível; evitar inserir dados não confiáveis por `innerHTML`.
- Ao criar uma nova área no painel, adicionar o link no `<nav>`, a seção correspondente, o título em `switchSection()` e o carregamento de dados.
- Atualizar este README sempre que mudar rotas, regras de negócio, estrutura de dados ou comportamento visível.
- Validar alterações JavaScript com `node --check` e testar os fluxos no navegador antes de publicar.

## 9. Próximas melhorias possíveis (não implementadas)

- Editar, remarcar e cancelar entrevistas, com regras de auditoria.
- Status da entrevista (agendada, realizada, não compareceu, cancelada).
- Paginação na lista de entrevistas para bases maiores.
- Filtros de vaga/unidade fornecidos dinamicamente pelo backend, evitando listas fixas no HTML.
- Testes automatizados de API e de interface.


## Massa de dados para testes

Use os comandos abaixo na pasta do projeto:

```bash
npm run test:seed   # cria vagas, candidaturas, currículos e entrevistas fictícias
npm run test:clean  # remove apenas os registros identificados como dados de teste
```

A massa contém 3 vagas (publicada, rascunho e encerrada), 3 candidaturas (não avaliada, aprovada e banco de talentos) e 2 entrevistas futuras. Os e-mails terminam em `@teste.opcao.local`, os cargos começam com `[TESTE]` e os currículos têm prefixo `teste-`. O comando de seed não duplica a massa: execute `npm run test:clean` antes de recriá-la.

## Tipos de pergunta no questionário

No cadastro da vaga, cada pergunta pode ser **Discursiva** (texto livre) ou **Múltipla escolha** (de 2 a 20 alternativas, uma por linha). O backend valida as respostas recebidas. Perguntas antigas sem tipo são tratadas como discursivas.

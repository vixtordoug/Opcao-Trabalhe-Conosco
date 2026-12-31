/**
 * Controla o painel de recrutamento: navegação, indicadores, vagas, candidaturas, entrevistas, filtros e usuários.
 */

// Atalhos para consultar um único elemento ou uma coleção de elementos no DOM.
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
// Estado compartilhado do painel: paginação, calendários, entrevistas carregadas e permissões.
const state = {
  page: 1,
  totalPages: 0,
  month: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  interviews: [],
  selectedDashboardDate: null,
  selectedInterviewsDate: null,
  canManageUsers: false
};
const unitNames = {
  'sem-preferencia': 'Sem preferência',
  'supermercado-opcao-matriz': 'Supermercado Opção Matriz | Barbalha, Centro',
  'mercadao-opcao': 'Mercadão Opção | Barbalha, Alto da Alegria',
  'supermercado-opcao-franciscanos': 'Supermercado Opção Filial | Juazeiro do Norte, Franciscanos',
  'mercadinho-opcao': 'Mercadinho Opção | Barbalha, Bela Vista',
  // Compatibilidade com vagas e candidaturas antigas.
  matriz: 'Supermercado Opção Matriz | Barbalha, Centro',
  'mercadao-alto-alegria': 'Mercadão Opção | Barbalha, Alto da Alegria',
  'mercadao-bela-vista': 'Mercadinho Opção | Barbalha, Bela Vista',
  franciscanos: 'Supermercado Opção Filial | Juazeiro do Norte, Franciscanos'
};
const sectorNames = { acougue: 'Açougue', frios: 'Frios', hortifruti: 'Hortifruti', padaria: 'Padaria', reposição: 'Reposição', restaurante: 'Restaurante', administrativo: 'Administrativo', almoxarifado: 'Almoxarifado', cpd: 'CPD', compras: 'Compras', 'controle-de-qualidade': 'Controle de Qualidade', diretoria: 'Diretoria', 'departamento-pessoal': 'Departamento Pessoal', financeiro: 'Financeiro', 'frente-de-loja': 'Frente de Loja', gerente: 'Gerência', marketing: 'Marketing', prevencao: 'Prevenção', recebimento: 'Recebimento', tecnologia: 'Tecnologia', tesouraria: 'Tesouraria', vendas: 'Vendas' };
const statusNames = { nao_avaliada: 'Não avaliada', aprovada: 'Aprovada para Entrevistar', rejeitada: 'Rejeitada', banco_talentos: 'Banco de talentos' };
// Centraliza chamadas à API, tratamento de sessão expirada e erros HTTP.
const json = async (url, options = {}) => { const response = await fetch(url, { headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}) }, ...options }); if (response.status === 401) { location.replace('/admin'); throw new Error('Sessão expirada.'); } const data = response.status === 204 ? {} : await response.json(); if (!response.ok) throw new Error(data.error || 'Não foi possível concluir a operação.'); return data; };
// Exibe mensagens globais de sucesso ou erro no topo do painel.
// Atualiza a região de feedback global e alterna a aparência de erro.
function message(text, error = false) { window.showFeedback(text, error ? 'error' : 'success'); }
// Converte datas ISO (AAAA-MM-DD) em datas no padrão brasileiro sem deslocamento de fuso.
// Formata uma data ISO para exibição em pt-BR sem conversão UTC.
function formatDate(value) { if (!value) return '—'; const [y, m, d] = value.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('pt-BR'); }
// Alterna as áreas do painel e carrega os dados necessários para cada uma.
function switchSection(name) {
  $$('.admin-section').forEach(section => {
    section.hidden = section.id !== `section-${name}`;
    section.classList.toggle('active', !section.hidden);
  });
  $$('.admin-menu a').forEach(link => link.classList.toggle('active', link.dataset.section === name));

  const titles = {
    inicio: ['Visão geral', 'Acompanhe vagas, candidaturas e entrevistas em um só lugar.'],
    vagas: ['Gestão de Vagas', 'Crie oportunidades e acompanhe o período de inscrições.'],
    candidaturas: ['Candidaturas', 'Analise os perfis e acompanhe cada etapa do processo.'],
    entrevistas: ['Entrevistas', 'Consulte a agenda completa e acompanhe os agendamentos.'],
    configuracao: ['Configuração', 'Gerencie os acessos ao painel administrativo.']
  };
  $('#page-title').textContent = titles[name][0];
  $('#page-subtitle').textContent = titles[name][1];

  if (name === 'inicio') loadDashboard();
  if (name === 'vagas') {
    loadVacancies();
    loadInterviewModelOptions();
  }
  if (name === 'candidaturas') { loadVacancyOptions(); loadApplications(); }
  if (name === 'entrevistas') loadInterviews();
  if (name === 'configuracao') { loadUsers(); if ($('#settings-logs-panel') && !$('#settings-logs-panel').hidden) loadLogs(); }
}
$$('.admin-menu a').forEach(a => a.addEventListener('click', e => { e.preventDefault(); switchSection(a.dataset.section); history.replaceState(null, '', `#${a.dataset.section}`) }));
// Cria um cartão de indicador do Dashboard usando texto inserido de forma segura.
// Constrói um indicador visual para os totais retornados pelo Dashboard.
function metric(label, value, icon) { const el = document.createElement('article'); el.className = 'metric-card'; el.innerHTML = `<span class="metric-icon">${icon}</span><span class="metric-label"></span><strong class="metric-value"></strong>`; $('.metric-label', el).textContent = label; $('.metric-value', el).textContent = value; return el; }
// Carrega indicadores e entrevistas; os mesmos registros alimentam os dois calendários.
async function loadDashboard() {
  try {
    const data = await json('/api/admin/dashboard');
    const vacancies = $('#metrics-vagas');
    const applications = $('#metrics-candidaturas');

    vacancies.replaceChildren(
      metric('Vagas publicadas', data.vagas.publicadas, '↗'),
      metric('Vagas encerradas', data.vagas.encerradas, '✓'),
      metric('Em rascunho', data.vagas.rascunhos, '✎')
    );
    applications.replaceChildren(
      metric('Recebidas', data.candidaturas.recebidas, '▤'),
      metric('Aprovadas para Entrevistar', data.candidaturas.aprovadas, '✓'),
      metric('Rejeitadas', data.candidaturas.rejeitadas, '×'),
      metric('Não avaliadas', data.candidaturas.naoAvaliadas, '◷'),
      metric('Banco de talentos', data.candidaturas.bancoTalentos, '☆')
    );

    await fetchInterviews();
    renderDashboardCalendar();
    renderUpcoming();
  } catch (error) {
    message(error.message, true);
  }
}

// Busca todos os agendamentos existentes na API administrativa.
async function fetchInterviews() {
  const result = await json('/api/admin/entrevistas');
  state.interviews = Array.isArray(result.entrevistas) ? result.entrevistas : [];
  return state.interviews;
}

// Monta um calendário clicável. A função recebe os IDs para reutilizar a mesma lógica nas duas abas.
function renderCalendar({ gridId, monthId, selectedDate, onSelect }) {
  const grid = $(`#${gridId}`);
  if (!grid) return;

  grid.replaceChildren();
  const year = state.month.getFullYear();
  const month = state.month.getMonth();
  $(`#${monthId}`).textContent = state.month.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });

  // Cabeçalho com os dias da semana.
  ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].forEach(day => {
    const heading = document.createElement('div');
    heading.className = 'calendar-weekday';
    heading.textContent = day;
    grid.append(heading);
  });

  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const counts = {};
  state.interviews.forEach(interview => {
    counts[interview.data] = (counts[interview.data] || 0) + 1;
  });

  // Espaços antes do primeiro dia para alinhar o mês ao dia da semana correto.
  for (let index = 0; index < firstWeekday; index++) {
    const blank = document.createElement('div');
    blank.className = 'calendar-day empty';
    grid.append(blank);
  }

  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

  for (let day = 1; day <= daysInMonth; day++) {
    const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'calendar-day calendar-day-button';
    cell.setAttribute('aria-label', `${day} de ${state.month.toLocaleDateString('pt-BR', { month: 'long' })}: ${counts[key] || 0} entrevista(s)`);
    cell.setAttribute('aria-pressed', String(selectedDate === key));
    if (key === todayKey) cell.classList.add('today');
    if (selectedDate === key) cell.classList.add('selected');

    const number = document.createElement('span');
    number.textContent = day;
    cell.append(number);

    if (counts[key]) {
      const badge = document.createElement('b');
      badge.textContent = `${counts[key]} entrevista${counts[key] > 1 ? 's' : ''}`;
      cell.append(badge);
    }

    cell.addEventListener('click', () => onSelect(selectedDate === key ? null : key));
    grid.append(cell);
  }
}

// Atualiza o calendário da página inicial e reflete a data selecionada na lista resumida.
function renderDashboardCalendar() {
  renderCalendar({
    gridId: 'calendar-grid',
    monthId: 'calendar-month',
    selectedDate: state.selectedDashboardDate,
    onSelect: date => {
      state.selectedDashboardDate = date;
      renderDashboardCalendar();
      renderUpcoming();
    }
  });

  $('#dashboard-calendar-selection').textContent = state.selectedDashboardDate
    ? `Entrevistas de ${formatDate(state.selectedDashboardDate)}. Clique novamente no dia para remover o filtro.`
    : 'Exibindo as próximas entrevistas.';
}

// Mostra até seis próximos agendamentos ou todos os registros do dia escolhido no calendário.
function renderUpcoming() {
  const root = $('#upcoming-interviews');
  root.replaceChildren();
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const selected = state.selectedDashboardDate;
  const rows = state.interviews
    .filter(interview => selected ? interview.data === selected : interview.data >= todayKey)
    .sort((a, b) => a.data.localeCompare(b.data) || a.hora.localeCompare(b.hora));
  const visible = selected ? rows : rows.slice(0, 6);
  $('#upcoming-title').textContent = selected ? `Entrevistas em ${formatDate(selected)}` : 'Próximas entrevistas';

  if (!visible.length) {
    root.textContent = selected ? 'Nenhuma entrevista marcada para este dia.' : 'Nenhuma entrevista futura agendada.';
    return;
  }

  visible.forEach(interview => {
    const row = document.createElement('article');
    row.className = 'upcoming-item';

    const name = document.createElement('strong');
    name.className = 'upcoming-candidate-name';
    name.textContent = interview.nome || 'Candidato sem nome';

    const interviewHeading = document.createElement('h4');
    interviewHeading.textContent = 'Entrevista';
    const interviewDate = document.createElement('p');
    interviewDate.className = 'upcoming-detail';
    const interviewDateLabel = document.createElement('b');
    interviewDateLabel.textContent = 'Dia e Hora: ';
    interviewDate.append(interviewDateLabel, document.createTextNode(`${formatDate(interview.data)} - ${interview.hora}`));

    const interviewLocation = document.createElement('p');
    interviewLocation.className = 'upcoming-detail';
    const interviewLocationLabel = document.createElement('b');
    interviewLocationLabel.textContent = 'Local: ';
    interviewLocation.append(interviewLocationLabel, document.createTextNode(unitNames[interview.unidade] || interview.unidade || 'Não informado'));

    const vacancyHeading = document.createElement('h4');
    vacancyHeading.textContent = 'Vaga';
    const vacancyName = document.createElement('p');
    vacancyName.className = 'upcoming-detail';
    const vacancyNameLabel = document.createElement('b');
    vacancyNameLabel.textContent = 'Vaga Selecionada: ';
    vacancyName.append(vacancyNameLabel, document.createTextNode(interview.vaga_cargo || 'Candidatura Geral'));

    const vacancySector = document.createElement('p');
    vacancySector.className = 'upcoming-detail';
    const vacancySectorLabel = document.createElement('b');
    vacancySectorLabel.textContent = 'Setor: ';
    vacancySector.append(vacancySectorLabel, document.createTextNode(interview.vaga_setor ? (sectorNames[interview.vaga_setor] || interview.vaga_setor) : 'Não informado'));

    const vacancyStore = document.createElement('p');
    vacancyStore.className = 'upcoming-detail';
    const vacancyStoreLabel = document.createElement('b');
    vacancyStoreLabel.textContent = 'Loja: ';
    vacancyStore.append(vacancyStoreLabel, document.createTextNode(interview.vaga_unidade ? (unitNames[interview.vaga_unidade] || interview.vaga_unidade) : 'Não informado'));

    row.append(name, interviewHeading, interviewDate, interviewLocation, vacancyHeading, vacancyName, vacancySector, vacancyStore);
    root.append(row);
  });
}

// Renderiza a agenda completa com filtros locais, sem alterar os dados persistidos.
async function openInterviewExecution(interview) {
  const dialog = $('#interview-execution-dialog');
  const checklistRoot = $('#interview-execution-checklists');
  const questionRoot = $('#interview-execution-questions');

  try {
    const configRoot = $('#interview-model-config');
    const [{ checklists }, { questionarios }] = await Promise.all([
      json('/api/admin/checklists'),
      json('/api/admin/questionarios-entrevista'),
    ]);
    configRoot.className = 'interview-model-config';
    configRoot.replaceChildren();

    const selectedChecklistIds = interview.iniciado_em
      ? (interview.checklist_snapshot || []).map(item => item.id).filter(Boolean)
      : (interview.vaga_checklist_template_ids || []);
    const selectedQuestionIds = interview.iniciado_em
      ? (interview.questionario_snapshot || []).map(item => item.id).filter(Boolean)
      : (interview.vaga_interview_question_template_ids || []);

    const checklistFieldset = document.createElement('fieldset');
    const checklistLegend = document.createElement('legend');
    checklistLegend.textContent = 'Checklists';
    checklistFieldset.append(checklistLegend);
    checklists.forEach(checklist => {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.name = 'execution_checklist';
      input.value = String(checklist.id);
      input.checked = selectedChecklistIds.map(Number).includes(checklist.id);
      label.append(input, document.createTextNode(checklist.titulo));
      checklistFieldset.append(label);
    });
    if (!checklists.length) checklistFieldset.append(document.createTextNode('Nenhum checklist cadastrado.'));

    const questionFieldset = document.createElement('fieldset');
    const questionLegend = document.createElement('legend');
    questionLegend.textContent = 'Questionários';
    questionFieldset.append(questionLegend);
    questionarios.forEach(questionario => {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.name = 'execution_questionnaire';
      input.value = String(questionario.id);
      input.checked = selectedQuestionIds.map(Number).includes(questionario.id);
      label.append(input, document.createTextNode(questionario.titulo));
      questionFieldset.append(label);
    });
    if (!questionarios.length) questionFieldset.append(document.createTextNode('Nenhum questionário cadastrado.'));
    configRoot.append(checklistFieldset, questionFieldset);

    const buildSelectedSnapshots = () => ({
      checklistSnapshot: $$('input[name="execution_checklist"]:checked', configRoot).map(input => {
        const template = checklists.find(item => item.id === Number(input.value));
        return template ? {
          id: template.id,
          titulo: template.titulo,
          itens: template.itens.map(item => ({ descricao: item.descricao, marcado: false })),
        } : null;
      }).filter(Boolean),
      questionarioSnapshot: $$('input[name="execution_questionnaire"]:checked', configRoot).map(input => {
        const template = questionarios.find(item => item.id === Number(input.value));
        return template ? {
          id: template.id,
          titulo: template.titulo,
          perguntas: template.perguntas,
        } : null;
      }).filter(Boolean),
    });

    const applyModelSelection = async () => {
      const snapshots = buildSelectedSnapshots();
      await json(`/api/admin/entrevistas/${interview.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          action: interview.iniciado_em ? 'save' : 'start',
          checklist_snapshot: snapshots.checklistSnapshot,
          questionario_snapshot: snapshots.questionarioSnapshot,
        }),
      });
      await fetchInterviews();
      const refreshed = state.interviews.find(item => item.id === interview.id);
      if (refreshed) openInterviewExecution(refreshed);
    };

    $$('input[name="execution_checklist"], input[name="execution_questionnaire"]', configRoot)
      .forEach(input => input.addEventListener('change', applyModelSelection));

    if (!interview.iniciado_em) {
      const snapshots = buildSelectedSnapshots();
      await json(`/api/admin/entrevistas/${interview.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          action: 'start',
          checklist_snapshot: snapshots.checklistSnapshot,
          questionario_snapshot: snapshots.questionarioSnapshot,
        }),
      });
      await fetchInterviews();
      interview = state.interviews.find(item => item.id === interview.id) || interview;
    }

    $('#interview-execution-candidate').textContent =
      `${interview.nome} · ${formatDate(interview.data)} às ${interview.hora}`;
    checklistRoot.replaceChildren();
    questionRoot.replaceChildren();

    const checklistResponses = interview.checklist_respostas || {};
    const checklistSnapshots = Array.isArray(interview.checklist_snapshot)
      ? interview.checklist_snapshot
      : [];

    if (!checklistSnapshots.length) {
      const empty = document.createElement('p');
      empty.textContent = 'Nenhum checklist configurado para esta entrevista.';
      checklistRoot.append(empty);
    } else {
      checklistSnapshots.forEach((checklist, checklistIndex) => {
        const group = document.createElement('div');
        group.className = 'interview-execution-checklist';
        const heading = document.createElement('h4');
        heading.textContent = checklist.titulo;
        group.append(heading);
        (checklist.itens || []).forEach((item, itemIndex) => {
          const label = document.createElement('label');
          const checkbox = document.createElement('input');
          checkbox.type = 'checkbox';
          checkbox.dataset.checklistIndex = String(checklistIndex);
          checkbox.dataset.itemIndex = String(itemIndex);
          checkbox.checked = Boolean(checklistResponses[`${checklistIndex}:${itemIndex}`] ?? item.marcado);
          const description = document.createElement('span');
          description.textContent = item.descricao;
          label.append(checkbox, description);
          group.append(label);
        });
        checklistRoot.append(group);
      });
    }

    const questionResponses = interview.questionario_respostas || {};
    const questionSnapshots = Array.isArray(interview.questionario_snapshot)
      ? interview.questionario_snapshot
      : [];

    if (!questionSnapshots.length) {
      const empty = document.createElement('p');
      empty.textContent = 'Nenhum questionário configurado para esta entrevista.';
      questionRoot.append(empty);
    } else {
      questionSnapshots.forEach((questionario, questionnaireIndex) => {
        const heading = document.createElement('h4');
        heading.textContent = questionario.titulo;
        questionRoot.append(heading);

        (questionario.perguntas || []).forEach((question, questionIndex) => {
          const wrapper = document.createElement('div');
          wrapper.className = 'interview-execution-question';
          wrapper.dataset.questionnaireIndex = String(questionnaireIndex);
          wrapper.dataset.questionIndex = String(questionIndex);
          const prompt = document.createElement('strong');
          prompt.textContent = question.pergunta;
          wrapper.append(prompt);

          const existingAnswer = questionResponses[`${questionnaireIndex}:${questionIndex}`]
            ?? question.resposta;

          if (question.tipo === 'discursiva') {
            const textarea = document.createElement('textarea');
            textarea.rows = 3;
            textarea.maxLength = 2000;
            textarea.value = typeof existingAnswer === 'string' ? existingAnswer : '';
            textarea.dataset.answerControl = 'text';
            wrapper.append(textarea);
          } else {
            const options = document.createElement('div');
            options.className = 'question-options';
            const isMultiple = question.tipo === 'multipla_escolha_varias';
            (question.opcoes || []).forEach((option, optionIndex) => {
              const label = document.createElement('label');
              const input = document.createElement('input');
              input.type = isMultiple ? 'checkbox' : 'radio';
              input.name = `interview-answer-${questionnaireIndex}-${questionIndex}`;
              input.value = option;
              input.dataset.answerControl = isMultiple ? 'multiple' : 'single';
              if (isMultiple) {
                input.checked = Array.isArray(existingAnswer) && existingAnswer.includes(option);
              } else {
                input.checked = existingAnswer === option;
              }
              label.append(input, document.createTextNode(option));
              options.append(label);
            });
            wrapper.append(options);
          }
          questionRoot.append(wrapper);
        });
      });
    }

    dialog.dataset.interviewId = String(interview.id);
    dialog.dataset.checklistSnapshot = JSON.stringify(checklistSnapshots);
    dialog.dataset.questionarioSnapshot = JSON.stringify(questionSnapshots);
    if (typeof dialog.showModal === 'function') {
      dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  } catch (error) {
    message(error.message, true);
  }
}

function collectInterviewExecution() {
  const checklistResponses = {};
  $$('#interview-execution-checklists input[type="checkbox"]').forEach(input => {
    checklistResponses[`${input.dataset.checklistIndex}:${input.dataset.itemIndex}`] = input.checked;
  });

  const questionarioRespostas = {};
  $$('.interview-execution-question').forEach(wrapper => {
    const key = `${wrapper.dataset.questionnaireIndex}:${wrapper.dataset.questionIndex}`;
    const text = $('.interview-execution-question textarea', wrapper);
    if (text) {
      questionarioRespostas[key] = text.value.trim();
      return;
    }
    const checked = $$('input:checked', wrapper);
    const multiple = checked.length > 1 || checked[0]?.type === 'checkbox';
    if (multiple) {
      questionarioRespostas[key] = checked.map(input => input.value);
    } else if (checked.length) {
      questionarioRespostas[key] = checked[0].value;
    } else {
      questionarioRespostas[key] = '';
    }
  });

  return { checklistResponses, questionarioRespostas };
}

function renderInterviewsList() {
  const root = $('#interviews-list');
  const messageElement = $('#interviews-results-message');
  const filters = {
    name: $('#interview-filter-name').value.trim().toLocaleLowerCase('pt-BR'),
    start: $('#interview-filter-start').value,
    end: $('#interview-filter-end').value,
    unit: $('#interview-filter-unit').value,
    vacancy: $('#interview-filter-vacancy').value.trim().toLocaleLowerCase('pt-BR')
  };

  const rows = state.interviews.filter(interview => {
    const matchesDate = (!filters.start || interview.data >= filters.start) && (!filters.end || interview.data <= filters.end);
    const matchesSelectedDay = !state.selectedInterviewsDate || interview.data === state.selectedInterviewsDate;
    const matchesName = !filters.name || (interview.nome || '').toLocaleLowerCase('pt-BR').includes(filters.name);
    const matchesUnit = !filters.unit || interview.unidade === filters.unit;
    const matchesVacancy = !filters.vacancy || (interview.vaga_cargo || '').toLocaleLowerCase('pt-BR').includes(filters.vacancy);
    return matchesDate && matchesSelectedDay && matchesName && matchesUnit && matchesVacancy;
  }).sort((a, b) => a.data.localeCompare(b.data) || a.hora.localeCompare(b.hora));

  root.replaceChildren();
  $('#interviews-results-count').textContent = `${rows.length} entrevista(s)`;
  messageElement.textContent = rows.length ? '' : 'Nenhuma entrevista encontrada para os filtros selecionados.';

  rows.forEach(interview => {
    const card = document.createElement('article');
    card.className = 'interview-card';
    const header = document.createElement('div');
    header.className = 'interview-card-header';
    const candidate = document.createElement('h3');
    candidate.textContent = interview.nome;
    const date = document.createElement('strong');
    date.textContent = `${formatDate(interview.data)} · ${interview.hora}`;
    header.append(candidate, date);

    const details = document.createElement('p');
    details.textContent = `Vaga: ${interview.vaga_cargo || 'Candidatura Geral'} · Unidade: ${unitNames[interview.unidade] || interview.unidade}`;
    const id = document.createElement('small');
    id.textContent = `Entrevista #${interview.id} · Candidatura #${interview.candidatura_id}`;
    const start = document.createElement('button');
    start.type = 'button';
    start.className = 'button-secondary';
    start.textContent = interview.iniciado_em
      ? (interview.finalizada_em ? 'Ver entrevista' : 'Continuar entrevista')
      : 'Iniciar entrevista';
    start.addEventListener('click', () => openInterviewExecution(interview));
    card.append(header, details, id, start);
    root.append(card);
  });
}

// Carrega a agenda e atualiza calendário e lista na aba Entrevistas.
async function loadInterviews() {
  const status = $('#interviews-results-message');
  status.textContent = 'Carregando entrevistas...';
  try {
    await fetchInterviews();
    renderInterviewsCalendar();
    renderInterviewsList();
  } catch (error) {
    status.textContent = '';
    message(error.message, true);
  }
}

// Calendário independente visualmente, mas sincronizado com o mês corrente do Dashboard.
function renderInterviewsCalendar() {
  renderCalendar({
    gridId: 'interviews-calendar-grid',
    monthId: 'interviews-calendar-month',
    selectedDate: state.selectedInterviewsDate,
    onSelect: date => {
      state.selectedInterviewsDate = date;
      renderInterviewsCalendar();
      renderInterviewsList();
    }
  });
  $('#interviews-calendar-selection').textContent = state.selectedInterviewsDate
    ? `Filtro por dia: ${formatDate(state.selectedInterviewsDate)}.`
    : 'Todas as datas estão sendo exibidas.';
}

// Navegação dos dois calendários utiliza o mesmo mês para manter a experiência consistente.
$('#calendar-prev').addEventListener('click', () => { state.month.setMonth(state.month.getMonth() - 1); renderDashboardCalendar(); });
$('#calendar-next').addEventListener('click', () => { state.month.setMonth(state.month.getMonth() + 1); renderDashboardCalendar(); });
$('#interviews-calendar-prev').addEventListener('click', () => { state.month.setMonth(state.month.getMonth() - 1); renderInterviewsCalendar(); });
$('#interviews-calendar-next').addEventListener('click', () => { state.month.setMonth(state.month.getMonth() + 1); renderInterviewsCalendar(); });
$('#refresh-dashboard').addEventListener('click', loadDashboard);
$('#refresh-interviews').addEventListener('click', loadInterviews);
$('#clear-interview-date').addEventListener('click', () => { state.selectedInterviewsDate = null; renderInterviewsCalendar(); renderInterviewsList(); });
$('#interview-filters').addEventListener('submit', event => {
  event.preventDefault();
  renderInterviewsList();
  $('#interview-filters-dialog')?.close();
});
$('#interview-filters').addEventListener('reset', () => setTimeout(renderInterviewsList, 0));

function resetChecklistForm() {
  const form = $('#checklist-form');
  form.reset();
  delete form.dataset.editingId;
  $('#checklist-items').replaceChildren();
  addChecklistItem();
  form.hidden = true;
  $('#checklist-list-view').hidden = false;
}

function showChecklistEditor(checklist = null) {
  const form = $('#checklist-form');
  form.reset();
  delete form.dataset.editingId;
  $('#checklist-items').replaceChildren();

  if (checklist) {
    form.dataset.editingId = String(checklist.id);
    form.elements.titulo.value = checklist.titulo;
    checklist.itens.forEach(item => addChecklistItem(item.descricao));
    $('#checklist-editor-title').textContent = 'Editar checklist';
  } else {
    addChecklistItem();
    $('#checklist-editor-title').textContent = 'Novo checklist';
  }

  $('#checklist-list-view').hidden = true;
  form.hidden = false;
  form.elements.titulo.focus();
}

function addChecklistItem(description = '', root = $('#checklist-items')) {
  const row = document.createElement('div');
  row.className = 'checklist-item-row';

  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.disabled = true;
  checkbox.setAttribute('aria-label', 'Exemplo de checkbox do checklist');

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'checklist-item-description';
  input.maxLength = 500;
  input.required = true;
  input.placeholder = 'Descrição da verificação';
  input.value = description;

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'button-secondary';
  remove.textContent = 'Remover';
  remove.addEventListener('click', () => {
    row.remove();
  });

  row.append(checkbox, input, remove);
  root.append(row);
}

async function loadChecklistTemplates() {
  const root = $('#checklist-template-list');
  root.replaceChildren();

  try {
    const { checklists } = await json('/api/admin/checklists');
    if (!checklists.length) {
      root.textContent = 'Nenhum checklist cadastrado.';
      return;
    }

    checklists.forEach(checklist => {
      const card = document.createElement('article');
      card.className = 'checklist-template-card';

      const info = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = checklist.titulo;
      const count = document.createElement('small');
      count.textContent = `${checklist.itens.length} item(ns)`;
      info.append(title, count);

      const actions = document.createElement('div');
      actions.className = 'checklist-template-actions';

      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'button-secondary';
      edit.textContent = 'Editar';
      edit.addEventListener('click', () => {
        showChecklistEditor(checklist);
      });

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'button-secondary';
      remove.textContent = 'Excluir';
      remove.addEventListener('click', async () => {
        if (!confirm(`Excluir o checklist "${checklist.titulo}"?`)) return;
        try {
          await json(`/api/admin/checklists/${checklist.id}`, { method: 'DELETE' });
          resetChecklistForm();
          await loadChecklistTemplates();
          message('Checklist excluído.');
        } catch (error) {
          message(error.message, true);
        }
      });

      actions.append(edit, remove);
      card.append(info, actions);
      root.append(card);
    });
  } catch (error) {
    root.textContent = error.message;
  }
}

function resetInterviewQuestionForm() {
  const form = $('#interview-question-form');
  form.reset();
  delete form.dataset.editingId;
  $('#interview-question-list').replaceChildren();
  addQuestion({}, $('#interview-question-list'));
  form.hidden = true;
  $('#interview-question-list-view').hidden = false;
}

function showInterviewQuestionEditor(questionario = null) {
  const form = $('#interview-question-form');
  form.reset();
  delete form.dataset.editingId;
  const list = $('#interview-question-list');
  list.replaceChildren();

  if (questionario) {
    form.dataset.editingId = String(questionario.id);
    form.elements.titulo.value = questionario.titulo;
    questionario.perguntas.forEach(question => addQuestion(question, list));
    $('#interview-question-editor-title').textContent = 'Editar questionário';
  } else {
    addQuestion({}, list);
    $('#interview-question-editor-title').textContent = 'Novo questionário';
  }

  $('#interview-question-list-view').hidden = true;
  form.hidden = false;
  form.elements.titulo.focus();
}

async function loadInterviewQuestionTemplates() {
  const root = $('#interview-question-template-list');
  root.replaceChildren();

  try {
    const { questionarios } = await json('/api/admin/questionarios-entrevista');
    if (!questionarios.length) {
      root.textContent = 'Nenhum questionário cadastrado.';
      return;
    }

    questionarios.forEach(questionario => {
      const card = document.createElement('article');
      card.className = 'checklist-template-card';
      const info = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = questionario.titulo;
      const count = document.createElement('small');
      count.textContent = `${questionario.perguntas.length} pergunta(s)`;
      info.append(title, count);

      const actions = document.createElement('div');
      actions.className = 'checklist-template-actions';
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'button-secondary';
      edit.textContent = 'Editar';
      edit.addEventListener('click', () => {
        showInterviewQuestionEditor(questionario);
      });

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'button-secondary';
      remove.textContent = 'Excluir';
      remove.addEventListener('click', async () => {
        if (!confirm(`Excluir o questionário "${questionario.titulo}"?`)) return;
        try {
          await json(`/api/admin/questionarios-entrevista/${questionario.id}`, { method: 'DELETE' });
          resetInterviewQuestionForm();
          await loadInterviewQuestionTemplates();
          message('Questionário excluído.');
        } catch (error) {
          message(error.message, true);
        }
      });

      actions.append(edit, remove);
      card.append(info, actions);
      root.append(card);
    });
  } catch (error) {
    root.textContent = error.message;
  }
}

// Constrói o editor de perguntas com alternativas individuais e gabarito exclusivo do administrador.
function addQuestion(value = {}, root = $('#question-list')) {
  const question = typeof value === 'string' ? { pergunta: value } : value;
  const row = document.createElement('section');
  row.className = 'question-row question-editor';

  const heading = document.createElement('div');
  heading.className = 'question-editor-heading';
  const number = document.createElement('strong');
  number.className = 'question-number';
  const prompt = document.createElement('input');
  prompt.type = 'text';
  prompt.maxLength = 500;
  prompt.placeholder = 'Digite o enunciado da pergunta';
  prompt.value = question.pergunta || '';
  prompt.required = true;
  prompt.setAttribute('aria-label', 'Enunciado da pergunta');
  heading.append(number, prompt);

  const type = document.createElement('select');
  type.className = 'question-type';
  type.setAttribute('aria-label', 'Tipo de pergunta');
  type.add(new Option('Discursiva', 'discursiva'));
  type.add(new Option('Múltipla escolha (Resposta única)', 'multipla_escolha_unica'));
  type.add(new Option('Múltipla escolha (Várias Respostas)', 'multipla_escolha_varias'));
  type.value = question.tipo === 'multipla_escolha' ? 'multipla_escolha_unica' : (question.tipo || 'discursiva');

  const requiredLabel = document.createElement('label');
  requiredLabel.className = 'question-required';
  const requiredInput = document.createElement('input');
  requiredInput.type = 'checkbox';
  requiredInput.checked = question.obrigatoria !== false;
  requiredLabel.append(requiredInput, document.createTextNode(' Obrigatória'));

  const optionsArea = document.createElement('div');
  optionsArea.className = 'question-options-editor';
  const optionsList = document.createElement('div');
  optionsList.className = 'question-option-list';
  const addArea = document.createElement('div');
  addArea.className = 'question-add-option';
  const addButton = document.createElement('button');
  addButton.type = 'button';
  addButton.className = 'button-secondary';
  addButton.textContent = '+ Adicionar Alternativa';
  const newOption = document.createElement('input');
  newOption.type = 'text';
  newOption.maxLength = 200;
  newOption.placeholder = 'Digite uma alternativa e pressione Enter';
  newOption.hidden = true;
  const optionHelp = document.createElement('small');
  optionHelp.textContent = 'Marque a resposta correta (opcional).';
  addArea.append(addButton, newOption);
  optionsArea.append(optionsList, addArea, optionHelp);

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'button-secondary question-remove';
  remove.textContent = 'Remover pergunta';
  remove.addEventListener('click', () => { row.remove(); refreshQuestionNumbers(root); });

  const legacyCorrect = Array.isArray(question.respostas_corretas)
    ? question.respostas_corretas
    : (question.resposta_correta ? [question.resposta_correta] : []);
  const legacyOptions = Array.isArray(question.opcoes) ? question.opcoes : [];

  function renderOptions() {
    optionsList.replaceChildren();
    legacyOptions.forEach((option, index) => {
      const item = document.createElement('div');
      item.className = 'question-option-item';
      const marker = document.createElement('span');
      marker.className = 'question-option-letter';
      marker.textContent = `${String.fromCharCode(97 + index)})`;
      const correct = document.createElement('input');
      correct.type = type.value === 'multipla_escolha_varias' ? 'checkbox' : 'radio';
      correct.name = `correct-${row.dataset.questionId}`;
      correct.className = 'question-correct-answer';
      correct.checked = legacyCorrect.includes(option) || legacyCorrect.includes(index);
      correct.setAttribute('aria-label', `Marcar alternativa ${marker.textContent} como correta`);
      correct.addEventListener('change', () => {
        if (correct.type === 'radio') {
          legacyCorrect.splice(0, legacyCorrect.length, ...(correct.checked ? [option] : []));
        } else if (correct.checked && !legacyCorrect.includes(option)) {
          legacyCorrect.push(option);
        } else if (!correct.checked) {
          const position = legacyCorrect.indexOf(option);
          if (position >= 0) legacyCorrect.splice(position, 1);
        }
      });
      const text = document.createElement('span');
      text.className = 'question-option-text';
      text.textContent = option;
      const deleteOption = document.createElement('button');
      deleteOption.type = 'button';
      deleteOption.className = 'question-option-remove';
      deleteOption.textContent = 'Remover';
      deleteOption.addEventListener('click', () => {
        legacyOptions.splice(index, 1);
        legacyCorrect.splice(0, legacyCorrect.length, ...legacyCorrect.filter(answer => answer !== option && answer !== index).map(answer => typeof answer === 'number' && answer > index ? answer - 1 : answer));
        renderOptions();
      });
      item.append(marker, correct, text, deleteOption);
      optionsList.append(item);
    });
    optionHelp.hidden = legacyOptions.length === 0;
  }

  function addOption() {
    const text = newOption.value.trim();
    if (!text) { newOption.focus(); return; }
    if (legacyOptions.some(option => option.toLocaleLowerCase() === text.toLocaleLowerCase())) {
      message('Essa alternativa já foi adicionada.', true);
      newOption.focus();
      return;
    }
    if (legacyOptions.length >= 20) { message('Cada pergunta pode ter no máximo 20 alternativas.', true); return; }
    legacyOptions.push(text);
    newOption.value = '';
    newOption.hidden = true;
    addButton.hidden = false;
    renderOptions();
  }

  addButton.addEventListener('click', () => {
    addButton.hidden = true;
    newOption.hidden = false;
    newOption.focus();
  });
  newOption.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); addOption(); }
    if (event.key === 'Escape') { newOption.value = ''; newOption.hidden = true; addButton.hidden = false; }
  });
  type.addEventListener('change', () => {
    optionsArea.hidden = type.value === 'discursiva';
    renderOptions();
  });

  row.dataset.questionId = `q-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  row.append(heading, type, requiredLabel, optionsArea, remove);
  root.append(row);
  optionsArea.hidden = type.value === 'discursiva';
  renderOptions();
  refreshQuestionNumbers(root);
}

function refreshQuestionNumbers(root = document) {
  $$('.question-editor', root).forEach((row, index) => {
    const number = $('.question-number', row);
    if (number) number.textContent = `${index + 1}.`;
  });
}

function collectInterviewQuestions(root) {
  return $$('.question-editor', root).map(row => {
    const type = $('.question-type', row).value;
    const options = $$('.question-option-item', row);
    const correct = options.filter(item => $('.question-correct-answer', item).checked)
      .map(item => $('.question-option-text', item).textContent);
    return {
      pergunta: $('input[type=text]', row).value.trim(),
      tipo: type,
      opcoes: type === 'discursiva' ? [] : options.map(item => $('.question-option-text', item).textContent),
      respostas_corretas: correct,
      obrigatoria: $('.question-required input', row).checked,
    };
  });
}

$('#add-question').addEventListener('click', () => addQuestion());

// Mantém o formulário de vaga recolhido e limpa os dados quando for descartado.
function minimizeVacancyForm({ reset = true } = {}) {
  const form = $('#vacancy-form');
  const dialog = $('#vacancy-dialog');
  if (dialog?.open) dialog.close();
  $('#new-vacancy').setAttribute('aria-expanded', 'false');
  if (reset) {
    form.reset();
    $('#question-list').replaceChildren();
    $('#vacancy-form-title').textContent = 'Cadastrar nova vaga';
    delete form.dataset.editingId;
  }
}

$('#new-vacancy').setAttribute('aria-controls', 'vacancy-form');
$('#new-vacancy').setAttribute('aria-expanded', 'false');
$('#new-vacancy').addEventListener('click', () => {
  const form = $('#vacancy-form');
  const dialog = $('#vacancy-dialog');
  delete form.dataset.editingId;
  form.reset();
  $('#question-list').replaceChildren();
  loadInterviewModelOptions();
  $('#vacancy-form-title').textContent = 'Cadastrar nova vaga';
  $('#new-vacancy').setAttribute('aria-expanded', 'true');
  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }
});
$('#cancel-vacancy').addEventListener('click', () => minimizeVacancyForm());
$('#vacancy-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const fd = new FormData(form);
  const questions = collectInterviewQuestions($('#question-list'));
  const invalidChoice = questions.some(question => question.tipo !== 'discursiva' && question.opcoes.length < 2);
  if (invalidChoice) { message('Cada pergunta de múltipla escolha precisa ter pelo menos duas alternativas.', true); return; }
  const submitter = event.submitter;
  const actionButtons = [...form.querySelectorAll('button[type="submit"]')];
  actionButtons.forEach(button => { button.disabled = true; });
  try {
    const editingId = form.dataset.editingId;
    const method = editingId ? 'PUT' : 'POST';
    const url = editingId
      ? `/api/admin/vagas/${editingId}`
      : '/api/admin/vagas';

    await json(url, {
      method,
      body: JSON.stringify({
        descricao: fd.get('descricao'), cargo: fd.get('cargo'), unidade: fd.get('unidade'), setor: fd.get('setor'),
        inicio_inscricoes: fd.get('inicio_inscricoes'), fim_inscricoes: fd.get('fim_inscricoes'),
        questionario: questions,
        checklist_template_ids: $$('input[name="vacancy_checklist_template"]:checked').map(input => Number(input.value)),
        interview_question_template_ids: $$('input[name="vacancy_interview_question_template"]:checked').map(input => Number(input.value)),
        publicar: submitter?.value === 'publicar'
      })
    });
    message(
      submitter?.value === 'publicar'
        ? 'Vaga publicada com sucesso.'
        : editingId
          ? 'Vaga atualizada como rascunho.'
          : 'Vaga salva como rascunho.',
    );
    minimizeVacancyForm();
    loadVacancies();
  } catch (error) {
    message(error.message, true);
  } finally {
    actionButtons.forEach(button => { button.disabled = false; });
  }
});
// Consulta as vagas cadastradas e desenha um cartão para cada oportunidade.
async function loadVacancies() {
  try {
    const { vagas } = await json('/api/admin/vagas');
    const root = $('#vacancies-list');
    root.replaceChildren();

    if (!vagas.length) {
      root.textContent = 'Ainda não há vagas cadastradas.';
      return;
    }

    vagas.forEach(v => {
      const card = document.createElement('article');
      card.className = 'vacancy-card';

      const top = document.createElement('div');
      top.className = 'vacancy-top';

      const info = document.createElement('div');
      const title = document.createElement('h3');
      title.textContent = v.cargo;
      const desc = document.createElement('p');
      desc.textContent = v.descricao;
      const meta = document.createElement('small');
      meta.textContent = `${unitNames[v.unidade] || v.unidade} · ${sectorNames[v.setor] || v.setor} · ${v.candidaturas} candidatura(s) · Inscrições: ${formatDate(v.inicio_inscricoes)} a ${formatDate(v.fim_inscricoes)}`;
      info.append(title, desc, meta);

      const badge = document.createElement('span');
      badge.className = `status-badge ${v.status}`;
      badge.textContent = {
        publicada: 'Publicada',
        encerrada: 'Encerrada',
        rascunho: 'Rascunho',
      }[v.status];
      top.append(info, badge);

      const actions = document.createElement('div');
      actions.className = 'card-actions';

      if (v.status == 'rascunho') {
        //Botão de Excluir vagas em Rascunho
        const delRascunho = document.createElement('button');
        delRascunho.className = 'button-secondary';
        delRascunho.textContent = "Excluir"
        delRascunho.addEventListener('click', () => deleteVacancy(v.id))
        actions.append(delRascunho);

        //Botão de editar vagas em Rascunho
        const edit = document.createElement('button');
        edit.className = 'button-secondary';
        edit.textContent = "Editar"
        edit.addEventListener('click', () => editVacancy(v.id))
        actions.append(edit)
      }

      if (v.status !== 'encerrada') {
        const close = document.createElement('button');
        close.className = 'button-secondary';
        close.textContent = v.status === 'rascunho'
          ? 'Publicar'
          : 'Encerrar inscrições';
        close.addEventListener('click', () => updateVacancyStatus(
          v.id,
          v.status === 'rascunho' ? 'publicada' : 'encerrada',
        ));
        actions.append(close);
      }

      card.append(top, actions);
      root.append(card);
    });
  } catch (e) {
    message(e.message, true);
  }
}
// Envia ao backend a mudança de status de publicação de uma vaga.
async function updateVacancyStatus(id, status) { try { await json(`/api/admin/vagas/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }); loadVacancies(); message('Status da vaga atualizado.') } catch (e) { message(e.message, true) } }
//Envia ao backend a solicitação de exclusão de uma vaga em rascunho
async function deleteVacancy(id) {
  if (!confirm("Deseja continuar com a exclusão?")) { return; } try { await json(`/api/admin/vagas/${id}`, { method: 'DELETE' }); loadVacancies(); message('Vaga Excluída.') } catch (e) { message(e.message, true) }
}
//Envia ao backend a atualização de uma vaga com status "Rascunho"
async function loadInterviewModelOptions(selectedChecklistIds = [], selectedQuestionIds = []) {
  const checklistRoot = $('#vacancy-checklist-selection');
  const questionRoot = $('#vacancy-question-template-selection');
  checklistRoot.replaceChildren();
  questionRoot.replaceChildren();

  try {
    const [{ checklists }, { questionarios }] = await Promise.all([
      json('/api/admin/checklists'),
      json('/api/admin/questionarios-entrevista'),
    ]);

    checklists.forEach(checklist => {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.name = 'vacancy_checklist_template';
      input.value = String(checklist.id);
      input.checked = selectedChecklistIds.map(Number).includes(checklist.id);
      label.append(input, document.createTextNode(checklist.titulo));
      checklistRoot.append(label);
    });
    if (!checklists.length) checklistRoot.textContent = 'Nenhum checklist cadastrado.';

    questionarios.forEach(questionario => {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.name = 'vacancy_interview_question_template';
      input.value = String(questionario.id);
      input.checked = selectedQuestionIds.map(Number).includes(questionario.id);
      label.append(input, document.createTextNode(questionario.titulo));
      questionRoot.append(label);
    });
    if (!questionarios.length) questionRoot.textContent = 'Nenhum questionário cadastrado.';
    return true;
  } catch (error) {
    checklistRoot.textContent = error.message;
    questionRoot.textContent = error.message;
    return false;
  }
}

async function editVacancy(id) {
  const form = $('#vacancy-form');
  const dialog = $('#vacancy-dialog');
  form.dataset.editingId = String(id);

  $('#vacancy-form-title').textContent = 'Editar vaga';
  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }

  const { vagas } = await json('/api/admin/vagas');
  const vacancy = vagas.find(v => v.id === id);

  if (!vacancy) {
    message('Vaga não encontrada.', true);
    if (dialog?.open) dialog.close();
    return;
  }
  const descricao = form.querySelector('[name="descricao"]');
  const cargo = form.querySelector('[name="cargo"]');
  const unidade = form.querySelector('[name="unidade"]');
  const setor = form.querySelector('[name="setor"]');
  const inicio_inscricoes = form.querySelector('[name="inicio_inscricoes"]');
  const fim_inscricoes = form.querySelector('[name="fim_inscricoes"]');
  const questionList = $('#question-list');
  questionList.replaceChildren();

  descricao.value = vacancy.descricao;
  cargo.value = vacancy.cargo;
  unidade.value = vacancy.unidade;
  setor.value = vacancy.setor;
  inicio_inscricoes.value = vacancy.inicio_inscricoes;
  fim_inscricoes.value = vacancy.fim_inscricoes;
  (Array.isArray(vacancy.questionario) ? vacancy.questionario : []).forEach(question => {
    addQuestion(question);
  });
  await loadInterviewModelOptions(
    vacancy.checklist_template_ids || [],
    vacancy.interview_question_template_ids || [],
  );
}
// Atualiza as opções do filtro por vaga sem perder a seleção atual.
async function loadVacancyOptions() { try { const { vagas } = await json('/api/admin/vagas'); const select = $('#application-scope'); const current = select.value; select.replaceChildren(new Option('Todas as candidaturas', '')); vagas.forEach(v => select.add(new Option(v.cargo, v.id))); select.value = current; } catch (e) { message(e.message, true) } }
// Gera um par rótulo/valor usado na ficha resumida de uma candidatura.
function field(label, value) { const div = document.createElement('div'); div.className = 'application-field'; const l = document.createElement('span'); l.className = 'application-label'; l.textContent = label; const v = document.createElement('span'); v.textContent = value || '—'; div.append(l, v); return div }

function openRejectionDialog(app, select, statusElement) {
  const dialog = $('#rejection-dialog');
  const form = $('#rejection-form');
  const reason = $('#rejection-reason');
  dialog.dataset.candidateId = String(app.id);
  dialog.dataset.oldStatus = app.status || 'nao_avaliada';
  $('#rejection-dialog-candidate').textContent = app.nome;
  reason.value = app.motivo_rejeicao || '';

  const cancel = () => {
    select.value = app.status || 'nao_avaliada';
    if (dialog?.open) dialog.close();
  };

  $('#rejection-dialog-close').onclick = cancel;
  $('#rejection-dialog-cancel').onclick = cancel;
  dialog.oncancel = event => {
    event.preventDefault();
    cancel();
  };

  form.onsubmit = async event => {
    event.preventDefault();
    const motivo = reason.value.trim();
    if (motivo.length < 3) {
      message('Informe um motivo com pelo menos 3 caracteres.', true);
      reason.focus();
      return;
    }

    try {
      await json(`/api/admin/candidaturas/${app.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'rejeitada', motivo }),
      });
      app.status = 'rejeitada';
      app.motivo_rejeicao = motivo;
      select.value = 'rejeitada';
      statusElement.textContent = `Rejeitada: ${motivo}`;
      statusElement.className = 'status-badge rejeitada';
      dialog.close();
      message('Candidatura rejeitada.');
    } catch (error) {
      cancel();
      message(error.message, true);
    }
  };

  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }
  reason.focus();
}

function openAnswersDialog(app) {
  const dialog = $('#answers-dialog');
  if (!dialog) return;

  let data = {};
  let questions = [];
  try { data = JSON.parse(app.respostas_questionario || '{}'); } catch { }
  try { questions = JSON.parse(app.vaga_questionario || '[]'); } catch { }

  $('#answers-dialog-candidate').textContent = app.nome;
  const content = $('#answers-dialog-content');
  content.replaceChildren();

  const entries = Object.entries(data);
  if (!entries.length) {
    const empty = document.createElement('p');
    empty.className = 'answers-empty';
    empty.textContent = 'Esta candidatura não possui respostas adicionais de questionário.';
    content.append(empty);
  } else {
    entries.forEach(([prompt, answer]) => {
      const question = questions.find(item => item.pergunta === prompt);
      const choices = Array.isArray(question?.opcoes) ? question.opcoes : [];
      const correct = Array.isArray(question?.respostas_corretas)
        ? question.respostas_corretas
        : (question?.resposta_correta ? [question.resposta_correta] : []);
      const answerText = Array.isArray(answer) ? answer.join(', ') : (answer || '—');
      const correctText = correct.length
        ? correct.map(item => typeof item === 'number' ? choices[item] : item).filter(Boolean).join(', ')
        : 'Gabarito não definido';

      const item = document.createElement('article');
      item.className = 'answer-item';
      const title = document.createElement('h3');
      title.textContent = prompt;
      const candidateAnswer = document.createElement('p');
      candidateAnswer.append(document.createTextNode('Resposta do candidato: '));
      const candidateValue = document.createElement('strong');
      candidateValue.textContent = String(answerText);
      candidateAnswer.append(candidateValue);
      const correctAnswer = document.createElement('p');
      correctAnswer.append(document.createTextNode('Resposta correta: '));
      const correctValue = document.createElement('strong');
      correctValue.textContent = question?.tipo === 'discursiva'
        ? 'Não se aplica'
        : (correctText || '—');
      correctAnswer.append(correctValue);
      item.append(title, candidateAnswer, correctAnswer);
      content.append(item);
    });
  }

  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }
}

// Renderiza as informações e ações disponíveis para uma candidatura.
function applicationCard(app) {
  const card = document.createElement('article');
  card.className = 'application-card';
  card.dataset.id = app.id;
  const head = document.createElement('div'); head.className = 'application-top';
  const title = document.createElement('h3'); title.textContent = app.nome;
  const date = document.createElement('time'); date.textContent = `Recebida em ${formatDate(app.criada_em)}`;
  head.append(title, date);
  const status = document.createElement('span'); status.className = `status-badge ${app.status || 'nao_avaliada'}`;
  status.textContent = app.status === 'rejeitada' && app.motivo_rejeicao
    ? `Rejeitada: ${app.motivo_rejeicao}`
    : (statusNames[app.status] || 'Não avaliada');
  const fields = document.createElement('div'); fields.className = 'application-fields';
  fields.append(field('Vaga', app.vaga_cargo || 'Candidatura Geral'), field('E-mail', app.email), field('Telefone', app.telefone), field('Cidade', app.cidade_residencia), field('Unidade', unitNames[app.unidade_preferencia] || app.unidade_preferencia), field('Setor', sectorNames[app.setor_preferencia] || app.setor_preferencia));
  const summary = document.createElement('p'); summary.className = 'application-resume'; summary.textContent = app.resumo_profissional;
  const actions = document.createElement('div'); actions.className = 'application-actions';
  const viewResume = document.createElement('a'); viewResume.className = 'button-download'; viewResume.href = `/api/admin/candidaturas/${app.id}/curriculo/visualizar`; viewResume.textContent = 'Visualizar currículo'; viewResume.setAttribute('target', '_blank'); viewResume.setAttribute('rel', 'noopener')
  const select = document.createElement('select'); select.setAttribute('aria-label', `Status de ${app.nome}`);
  Object.entries(statusNames).forEach(([key, label]) => select.add(new Option(label, key))); select.value = app.status || 'nao_avaliada';
  select.addEventListener('change', async () => {
    if (select.value === 'rejeitada') {
      openRejectionDialog(app, select, status);
      return;
    }

    try {
      await json(`/api/admin/candidaturas/${app.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: select.value }),
      });
      app.status = select.value;
      app.motivo_rejeicao = '';
      status.textContent = statusNames[select.value];
      status.className = `status-badge ${select.value}`;
      message('Avaliação atualizada.');
    } catch (e) {
      select.value = app.status || 'nao_avaliada';
      message(e.message, true);
    }
  });
  const answers = document.createElement('button'); answers.type = 'button'; answers.className = 'button-secondary'; answers.textContent = 'Ver respostas';
  answers.addEventListener('click', () => openAnswersDialog(app));
  const interview = document.createElement('button'); interview.type = 'button'; interview.className = 'button-secondary';
  const hasActiveInterview = Boolean(app.entrevista_id);
  interview.textContent = hasActiveInterview ? 'Alterar entrevista' : 'Marcar entrevista';
  interview.addEventListener('click', () => openInterviewForm(app, hasActiveInterview ? { id: app.entrevista_id, data: app.entrevista_data, hora: app.entrevista_hora, unidade: app.entrevista_unidade } : null));
  actions.append(viewResume, select, answers, interview);
  card.append(head, status, fields, summary);
  if (hasActiveInterview) {
    const scheduled = document.createElement('div'); scheduled.className = 'application-interview-status';
    const label = document.createElement('strong'); label.textContent = 'Entrevista agendada';
    const when = document.createElement('span'); when.textContent = `${formatDate(app.entrevista_data)} às ${app.entrevista_hora} · ${unitNames[app.entrevista_unidade] || app.entrevista_unidade}`;
    scheduled.append(label, when); card.append(scheduled);
  }
  card.append(actions); return card;
}
// Exibe o formulário de agendamento dentro do cartão da candidatura selecionada.
// Abre o formulário contextual para agendar uma entrevista para a candidatura.
function openInterviewForm(app, interview = null) {
  const old = $('.interview-inline'); if (old) old.remove();
  const form = document.createElement('form'); form.className = 'interview-inline';
  form.innerHTML = `<strong>${interview ? 'Alterar entrevista' : 'Agendar entrevista'}</strong><label>Dia<input name="data" type="date" required></label><label>Horário<input name="hora" type="time" required></label><label>Unidade<select name="unidade"><option value="supermercado-opcao-matriz">Supermercado Opção Matriz | Barbalha, Centro</option><option value="mercadao-opcao">Mercadão Opção | Barbalha, Alto da Alegria</option><option value="mercadinho-opcao">Mercadinho Opção | Barbalha, Bela Vista</option><option value="supermercado-opcao-franciscanos">Supermercado Opção Filial | Juazeiro do Norte, Franciscanos</option></select></label><button type="submit">${interview ? 'Salvar alteração' : 'Confirmar agendamento'}</button><button type="button" class="button-secondary interview-cancel">${interview ? 'Cancelar entrevista' : 'Fechar'}</button><button type="button" class="button-secondary interview-close">Voltar</button>`;
  const dateInput = form.querySelector('[name=data]'); dateInput.min = new Date().toLocaleDateString('en-CA');
  if (interview) { dateInput.value = interview.data; form.querySelector('[name=hora]').value = interview.hora; form.querySelector('[name=unidade]').value = interview.unidade; }
  form.querySelector('.interview-close').addEventListener('click', () => form.remove());
  form.querySelector('.interview-cancel').addEventListener('click', () => {
    if (!interview) { form.remove(); return; }
    let cancellation = form.querySelector('.interview-cancellation');
    if (cancellation) { cancellation.remove(); return; }
    cancellation = document.createElement('div'); cancellation.className = 'interview-cancellation';
    cancellation.innerHTML = '<strong>Justificativa do cancelamento</strong><label>Descreva o motivo<textarea name="justificativa" rows="3" maxlength="2000" required placeholder="Informe por que a entrevista está sendo cancelada..."></textarea></label><div class="interview-cancellation-actions"><button type="button" class="confirm-interview-cancel">Confirmar cancelamento</button><button type="button" class="button-secondary dismiss-interview-cancel">Voltar</button></div>';
    form.append(cancellation);
    cancellation.querySelector('.dismiss-interview-cancel').addEventListener('click', () => cancellation.remove());
    cancellation.querySelector('.confirm-interview-cancel').addEventListener('click', async () => {
      const justificativa = cancellation.querySelector('[name=justificativa]').value.trim();
      if (justificativa.length < 3) { message('A justificativa é obrigatória.', true); return; }
      const confirmButton = cancellation.querySelector('.confirm-interview-cancel'); confirmButton.disabled = true;
      try { await json(`/api/admin/entrevistas/${interview.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'cancelada', justificativa }) }); message('Entrevista cancelada.'); loadApplications(); loadDashboard(); if (!$('#section-entrevistas').hidden) loadInterviews(); form.remove(); }
      catch (err) { message(err.message, true); confirmButton.disabled = false; }
    });
  });
  form.addEventListener('submit', async e => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(form));
    try { await json(interview ? `/api/admin/entrevistas/${interview.id}` : '/api/admin/entrevistas', { method: interview ? 'PATCH' : 'POST', body: JSON.stringify({ ...d, candidatura_id: app.id }) }); message(interview ? 'Entrevista atualizada com sucesso.' : 'Entrevista agendada com sucesso.'); loadApplications(); loadDashboard(); if (!$('#section-entrevistas').hidden) loadInterviews(); }
    catch (err) { message(err.message, true); }
  });
  $('#applications-list').querySelector(`[data-id="${app.id}"]`)?.append(form);
}
// Busca candidaturas com paginação e aplica os filtros selecionados na tela.
// Consulta a API de candidaturas, atualiza resultados e controla a paginação.
async function loadApplications() { const root = $('#applications-list'), msg = $('#results-message'); root.replaceChildren(); msg.textContent = 'Carregando...'; const params = new URLSearchParams(new FormData($('#filters-form'))); params.set('page', String(state.page)); if ($('#application-scope').value) params.set('vagaId', $('#application-scope').value); if ($('#application-status').value) params.set('status', $('#application-status').value); try { const result = await json(`/api/admin/candidaturas?${params}`); let rows = result.candidaturas; if ($('#application-status').value) rows = rows.filter(r => (r.status || 'nao_avaliada') === $('#application-status').value); $('#results-count').textContent = `${result.total} candidatura(s)`; $('#page-status').textContent = `Página ${result.page} de ${result.totalPages || 1}`; $('#previous-page').disabled = result.page <= 1; $('#next-page').disabled = result.page >= result.totalPages; rows.forEach(app => root.append(applicationCard(app))); msg.textContent = rows.length ? '' : 'Nenhuma candidatura encontrada.'; state.totalPages = result.totalPages } catch (e) { msg.textContent = ''; message(e.message, true) } }
$('#load-applications').addEventListener('click', () => { state.page = 1; loadApplications() }); $('#application-scope').addEventListener('change', () => { state.page = 1; loadApplications() }); $('#application-status').addEventListener('change', () => { state.page = 1; loadApplications() }); $('#filters-form').addEventListener('submit', e => { e.preventDefault(); state.page = 1; loadApplications(); $('#candidate-filters-dialog')?.close(); }); $('#filters-form').addEventListener('reset', () => { state.page = 1; setTimeout(loadApplications, 0) }); $('#previous-page').addEventListener('click', () => { if (state.page > 1) { state.page--; loadApplications() } }); $('#next-page').addEventListener('click', () => { if (state.page < state.totalPages) { state.page++; loadApplications() } });
$('#user-form').addEventListener('submit', async e => { e.preventDefault(); const form = e.currentTarget, fd = new FormData(form); $('#user-submit').disabled = true; try { const result = await json('/api/admin/usuarios', { method: 'POST', body: JSON.stringify({ nome: fd.get('nome'), cpf: fd.get('cpf'), password: fd.get('password'), isAdmin: fd.get('isAdmin') === 'on' }) }); message(result.message || 'Usuário cadastrado com sucesso.'); form.reset(); loadUsers() } catch (err) { message(err.message, true) } finally { $('#user-submit').disabled = false } });
// Busca e exibe usuários administrativos quando a permissão permite.
async function loadUsers() { if (!state.canManageUsers) return; try { const { usuarios } = await json('/api/admin/usuarios'); const root = $('#users-list'); root.replaceChildren(); usuarios.forEach(u => { const row = document.createElement('div'); row.className = 'user-row'; const name = document.createElement('strong'); name.textContent = u.nome; const role = document.createElement('span'); role.textContent = u.is_admin ? 'Administrador' : 'Usuário'; const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'button-secondary'; remove.textContent = 'Remover'; remove.addEventListener('click', async () => { if (!confirm(`Remover o acesso de ${u.nome}?`)) return; try { await json(`/api/admin/usuarios/${u.id}`, { method: 'DELETE' }); loadUsers() } catch (e) { message(e.message, true) } }); row.append(name, role, remove); root.append(row) }) } catch (e) { $('#users-list').textContent = e.message } }
// Alterna as subabas da área Configuração e carrega os registros de auditoria sob demanda.
$$('[data-settings-tab]').forEach(tab => tab.addEventListener('click', () => {
  const selected = tab.dataset.settingsTab;
  $$('[data-settings-tab]').forEach(item => { const active = item === tab; item.classList.toggle('active', active); item.setAttribute('aria-selected', String(active)); });
  $('#settings-users-panel').hidden = selected !== 'users';
  $('#settings-logs-panel').hidden = selected !== 'logs';
  if (selected === 'logs') loadLogs();
}));
$('#refresh-logs')?.addEventListener('click', loadLogs);
async function loadLogs() {
  const body = $('#logs-list'); if (!body) return;
  body.replaceChildren(); const loading = document.createElement('tr'); const loadingCell = document.createElement('td'); loadingCell.colSpan = 4; loadingCell.textContent = 'Carregando registros...'; loading.append(loadingCell); body.append(loading);
  try {
    const { logs } = await json('/api/admin/logs'); body.replaceChildren();
    if (!logs.length) { const row = document.createElement('tr'); const cell = document.createElement('td'); cell.colSpan = 4; cell.textContent = 'Nenhuma atividade registrada.'; row.append(cell); body.append(row); return; }
    logs.forEach(log => { const row = document.createElement('tr'); const date = document.createElement('td'); date.textContent = new Date(`${log.criado_em.replace(' ', 'T')}Z`).toLocaleString('pt-BR'); const user = document.createElement('td'); user.textContent = log.usuario; const action = document.createElement('td'); action.textContent = `${log.acao} · ${log.entidade} #${log.entidade_id ?? '—'}`; const description = document.createElement('td'); description.textContent = log.descricao; row.append(date, user, action, description); body.append(row); });
  } catch (error) { body.replaceChildren(); const row = document.createElement('tr'); const cell = document.createElement('td'); cell.colSpan = 4; cell.textContent = error.message; row.append(cell); body.append(row); }
}

$('#logout-button').addEventListener('click', async e => { e.currentTarget.disabled = true; try { await fetch('/api/admin/logout', { method: 'POST' }) } finally { location.replace('/admin') } });
// Confere a sessão antes de revelar as áreas permitidas do painel.
async function init() { try { const session = await json('/api/admin/session'); $('#admin-username').textContent = session.username; state.canManageUsers = session.canManageUsers === true; $('#config-link').hidden = !state.canManageUsers; if (!state.canManageUsers) $('#section-configuracao').remove(); const section = location.hash.slice(1); switchSection(['inicio', 'vagas', 'candidaturas', 'entrevistas', 'configuracao'].includes(section) && (section !== 'configuracao' || state.canManageUsers) ? section : 'inicio') } catch (e) { location.replace('/admin') } }
init();

const answersDialog = $('#answers-dialog');
$('#answers-dialog-close')?.addEventListener('click', () => answersDialog?.close());
answersDialog?.addEventListener('click', event => {
  if (event.target === answersDialog) answersDialog.close();
});

const rejectionDialog = $('#rejection-dialog');
rejectionDialog?.addEventListener('click', event => {
  if (event.target !== rejectionDialog) return;
  const card = $(`#applications-list [data-id="${rejectionDialog.dataset.candidateId}"]`);
  const select = card?.querySelector('select');
  if (select) select.value = rejectionDialog.dataset.oldStatus || 'nao_avaliada';
  rejectionDialog.close();
});

const vacancyDialog = $('#vacancy-dialog');
vacancyDialog?.addEventListener('click', event => {
  if (event.target === vacancyDialog) minimizeVacancyForm();
});

function openFilterDialog(dialog) {
  if (!dialog) return;
  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }
}

const candidateFiltersDialog = $('#candidate-filters-dialog');
$('#open-candidate-filters')?.addEventListener('click', () => openFilterDialog(candidateFiltersDialog));
$('#close-candidate-filters')?.addEventListener('click', () => candidateFiltersDialog?.close());
candidateFiltersDialog?.addEventListener('click', event => {
  if (event.target === candidateFiltersDialog) candidateFiltersDialog.close();
});

const interviewCalendarDialog = $('#interview-calendar-dialog');
$('#open-interview-calendar')?.addEventListener('click', () => openFilterDialog(interviewCalendarDialog));
$('#close-interview-calendar')?.addEventListener('click', () => interviewCalendarDialog?.close());
interviewCalendarDialog?.addEventListener('click', event => {
  if (event.target === interviewCalendarDialog) interviewCalendarDialog.close();
});

const interviewFiltersDialog = $('#interview-filters-dialog');
$('#open-interview-filters')?.addEventListener('click', () => openFilterDialog(interviewFiltersDialog));
$('#close-interview-filters')?.addEventListener('click', () => interviewFiltersDialog?.close());
interviewFiltersDialog?.addEventListener('click', event => {
  if (event.target === interviewFiltersDialog) interviewFiltersDialog.close();
});

const interviewExecutionDialog = $('#interview-execution-dialog');
$('#close-interview-execution')?.addEventListener('click', () => interviewExecutionDialog?.close());
interviewExecutionDialog?.addEventListener('click', event => {
  if (event.target === interviewExecutionDialog) interviewExecutionDialog.close();
});
$('#save-interview-progress')?.addEventListener('click', async () => {
  const interviewId = interviewExecutionDialog?.dataset.interviewId;
  if (!interviewId) return;
  const collected = collectInterviewExecution();
  try {
    await json(`/api/admin/entrevistas/${interviewId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        action: 'save',
        checklist_snapshot: JSON.parse(interviewExecutionDialog.dataset.checklistSnapshot || '[]'),
        questionario_snapshot: JSON.parse(interviewExecutionDialog.dataset.questionarioSnapshot || '[]'),
        checklist_respostas: collected.checklistResponses,
        questionario_respostas: collected.questionarioRespostas,
      }),
    });
    await fetchInterviews();
    renderInterviewsList();
    message('Andamento da entrevista salvo.');
  } catch (error) {
    message(error.message, true);
  }
});
$('#complete-interview')?.addEventListener('click', async () => {
  const interviewId = interviewExecutionDialog?.dataset.interviewId;
  if (!interviewId) return;
  const collected = collectInterviewExecution();
  try {
    await json(`/api/admin/entrevistas/${interviewId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        action: 'complete',
        checklist_respostas: collected.checklistResponses,
        questionario_respostas: collected.questionarioRespostas,
      }),
    });
    interviewExecutionDialog.close();
    await fetchInterviews();
    renderInterviewsList();
    message('Entrevista concluída.');
  } catch (error) {
    message(error.message, true);
  }
});

const checklistManagementDialog = $('#checklist-management-dialog');
$('#open-checklist-management')?.addEventListener('click', () => {
  resetChecklistForm();
  resetInterviewQuestionForm();
  $('#interview-management-options').hidden = false;
  $('#checklist-manager').hidden = true;
  $('#interview-question-manager').hidden = true;
  openFilterDialog(checklistManagementDialog);
  loadChecklistTemplates();
  loadInterviewQuestionTemplates();
});
$('#close-checklist-management')?.addEventListener('click', () => checklistManagementDialog?.close());
checklistManagementDialog?.addEventListener('click', event => {
  if (event.target === checklistManagementDialog) checklistManagementDialog.close();
});
$('#manage-checklists')?.addEventListener('click', () => {
  $('#interview-management-options').hidden = true;
  $('#checklist-manager').hidden = false;
  $('#interview-question-manager').hidden = true;
  resetChecklistForm();
  loadChecklistTemplates();
});
$('#manage-interview-questionnaires')?.addEventListener('click', () => {
  $('#interview-management-options').hidden = true;
  $('#checklist-manager').hidden = true;
  $('#interview-question-manager').hidden = false;
  resetInterviewQuestionForm();
  loadInterviewQuestionTemplates();
});
$('#new-checklist')?.addEventListener('click', () => showChecklistEditor());
$('#new-interview-question')?.addEventListener('click', () => showInterviewQuestionEditor());
$('#add-checklist-item')?.addEventListener('click', () => addChecklistItem());
$('#cancel-checklist-edit')?.addEventListener('click', resetChecklistForm);
$('#checklist-form')?.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const titulo = form.elements.titulo.value.trim();
  const itens = $$('.checklist-item-description', form).map(input => ({
    descricao: input.value.trim(),
  })).filter(item => item.descricao);

  if (!titulo) {
    message('Informe o título do checklist.', true);
    form.elements.titulo.focus();
    return;
  }
  if (!itens.length) {
    message('Adicione ao menos um item ao checklist.', true);
    addChecklistItem();
    return;
  }

  const editingId = form.dataset.editingId;
  try {
    await json(editingId
      ? `/api/admin/checklists/${editingId}`
      : '/api/admin/checklists', {
      method: editingId ? 'PUT' : 'POST',
      body: JSON.stringify({ titulo, itens }),
    });
    message(editingId ? 'Checklist atualizado.' : 'Checklist cadastrado.');
    resetChecklistForm();
    await loadChecklistTemplates();
  } catch (error) {
    message(error.message, true);
  }
});

$('#add-interview-question')?.addEventListener('click', () => {
  addQuestion({}, $('#interview-question-list'));
});
$('#cancel-interview-question-edit')?.addEventListener('click', resetInterviewQuestionForm);
$('#interview-question-form')?.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const titulo = form.elements.titulo.value.trim();
  const perguntas = collectInterviewQuestions($('#interview-question-list'));

  if (!titulo) {
    message('Informe o título do questionário.', true);
    form.elements.titulo.focus();
    return;
  }
  if (!perguntas.length || perguntas.some(question => !question.pergunta)) {
    message('Adicione ao menos uma pergunta válida.', true);
    return;
  }

  const invalidChoice = perguntas.some(question => question.tipo !== 'discursiva'
    && question.opcoes.length < 2);
  if (invalidChoice) {
    message('Cada pergunta de múltipla escolha precisa ter pelo menos duas alternativas.', true);
    return;
  }

  const editingId = form.dataset.editingId;
  try {
    await json(editingId
      ? `/api/admin/questionarios-entrevista/${editingId}`
      : '/api/admin/questionarios-entrevista', {
      method: editingId ? 'PUT' : 'POST',
      body: JSON.stringify({ titulo, perguntas }),
    });
    message(editingId ? 'Questionário atualizado.' : 'Questionário cadastrado.');
    resetInterviewQuestionForm();
    await loadInterviewQuestionTemplates();
  } catch (error) {
    message(error.message, true);
  }
});

const vacancyChecklistDialog = $('#vacancy-checklist-dialog');
const vacancyQuestionnaireDialog = $('#vacancy-questionnaire-dialog');

$('#create-vacancy-checklist')?.addEventListener('click', () => {
  const form = $('#vacancy-checklist-form');
  form.reset();
  const items = $('#vacancy-checklist-items');
  items.replaceChildren();
  addChecklistItem('', items);
  openFilterDialog(vacancyChecklistDialog);
});
$('#add-vacancy-checklist-item')?.addEventListener('click', () => {
  addChecklistItem('', $('#vacancy-checklist-items'));
});
$('#cancel-vacancy-checklist')?.addEventListener('click', () => vacancyChecklistDialog?.close());
vacancyChecklistDialog?.addEventListener('click', event => {
  if (event.target === vacancyChecklistDialog) vacancyChecklistDialog.close();
});
$('#vacancy-checklist-form')?.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const titulo = form.elements.titulo.value.trim();
  const itens = $$('.checklist-item-description', $('#vacancy-checklist-items'))
    .map(input => ({ descricao: input.value.trim() }))
    .filter(item => item.descricao);
  if (!itens.length) {
    message('Adicione ao menos um item ao checklist.', true);
    addChecklistItem('', $('#vacancy-checklist-items'));
    return;
  }

  const submit = form.querySelector('button[type="submit"]');
  submit.disabled = true;
  try {
    const result = await json('/api/admin/checklists', {
      method: 'POST',
      body: JSON.stringify({ titulo, itens }),
    });
    const selectedChecklistIds = $$('input[name="vacancy_checklist_template"]:checked')
      .map(input => Number(input.value));
    selectedChecklistIds.push(result.id);
    const optionsLoaded = await loadInterviewModelOptions(
      selectedChecklistIds,
      $$('input[name="vacancy_interview_question_template"]:checked').map(input => Number(input.value)),
    );
    vacancyChecklistDialog.close();
    message(optionsLoaded
      ? 'Checklist cadastrado e selecionado para esta vaga.'
      : 'Checklist cadastrado, mas não foi possível atualizar a seleção da vaga.',
      !optionsLoaded);
  } catch (error) {
    message(error.message, true);
  } finally {
    submit.disabled = false;
  }
});


$('#create-vacancy-questionnaire')?.addEventListener('click', () => {
  const form = $('#vacancy-questionnaire-form');
  form.reset();
  const questions = $('#vacancy-questionnaire-questions');
  questions.replaceChildren();
  addQuestion({}, questions);
  openFilterDialog(vacancyQuestionnaireDialog);
});
$('#add-vacancy-questionnaire-question')?.addEventListener('click', () => {
  addQuestion({}, $('#vacancy-questionnaire-questions'));
});
$('#cancel-vacancy-questionnaire')?.addEventListener('click', () => vacancyQuestionnaireDialog?.close());
vacancyQuestionnaireDialog?.addEventListener('click', event => {
  if (event.target === vacancyQuestionnaireDialog) vacancyQuestionnaireDialog.close();
});
$('#vacancy-questionnaire-form')?.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const titulo = form.elements.titulo.value.trim();
  const perguntas = collectInterviewQuestions($('#vacancy-questionnaire-questions'));
  if (!perguntas.length || perguntas.some(question => !question.pergunta)) {
    message('Adicione ao menos uma pergunta válida.', true);
    if (!perguntas.length) addQuestion({}, $('#vacancy-questionnaire-questions'));
    return;
  }
  if (perguntas.length > 30) {
    message('O questionário pode ter no máximo 30 perguntas.', true);
    return;
  }
  if (perguntas.some(question => question.tipo !== 'discursiva' && question.opcoes.length < 2)) {
    message('Cada pergunta de múltipla escolha precisa ter pelo menos duas alternativas.', true);
    return;
  }

  const submit = form.querySelector('button[type="submit"]');
  submit.disabled = true;
  try {
    const result = await json('/api/admin/questionarios-entrevista', {
      method: 'POST',
      body: JSON.stringify({ titulo, perguntas }),
    });
    const selectedQuestionIds = $$('input[name="vacancy_interview_question_template"]:checked')
      .map(input => Number(input.value));
    selectedQuestionIds.push(result.id);
    const optionsLoaded = await loadInterviewModelOptions(
      $$('input[name="vacancy_checklist_template"]:checked').map(input => Number(input.value)),
      selectedQuestionIds,
    );
    vacancyQuestionnaireDialog.close();
    message(optionsLoaded
      ? 'Questionário cadastrado e selecionado para esta vaga.'
      : 'Questionário cadastrado, mas não foi possível atualizar a seleção da vaga.',
      !optionsLoaded);
  } catch (error) {
    message(error.message, true);
  } finally {
    submit.disabled = false;
  }
});
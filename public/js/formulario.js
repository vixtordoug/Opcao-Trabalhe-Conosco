/**
 * Formulário público de recrutamento.
 * Responsabilidades: carregar vagas abertas, sincronizar preferências da vaga,
 * renderizar perguntas discursivas/de múltipla escolha e enviar a candidatura.
 */
const formCandidatura = document.querySelector("#form-candidatura");

if (formCandidatura) {
    const vacancySelect = document.querySelector("#vagas-abertas");
    const questionnaireRoot = document.querySelector("#questionario-candidatura");
    const unitSelect = document.querySelector("#unidade-preferencia");
    const sectorSelect = document.querySelector("#sector");
    let currentVacancies = [];
    const vacancyDescription = document.querySelector("#vaga-descricao");
    const unitLabels = {
        "supermercado-opcao-matriz": "Supermercado Opção Matriz | Barbalha, Centro",
        "mercadao-opcao": "Mercadão Opção | Barbalha, Alto da Alegria",
        "supermercado-opcao-franciscanos": "Supermercado Opção Filial | Juazeiro do Norte, Franciscanos",
        "mercadinho-opcao": "Mercadinho Opção | Barbalha, Bela Vista",
        // Compatibilidade com identificadores usados por vagas cadastradas anteriormente.
        "matriz": "Supermercado Opção Matriz | Barbalha, Centro",
        "mercadao-alto-alegria": "Mercadão Opção | Barbalha, Alto da Alegria",
        "franciscanos": "Supermercado Opção Filial | Juazeiro do Norte, Franciscanos",
        "mercadao-bela-vista": "Mercadinho Opção | Barbalha, Bela Vista",
    };
    const unitValues = {
        "matriz": "supermercado-opcao-matriz",
        "mercadao-alto-alegria": "mercadao-opcao",
        "franciscanos": "supermercado-opcao-franciscanos",
        "mercadao-bela-vista": "mercadinho-opcao",
    };

    //Formatação do Input de CPF no formulário
    function formatCPF(cpf) {
        const digits = cpf.replace(/\D/g, "");

        if (digits.length !== 11) {
            return cpf;
        }

        return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
    }

    const cpfInput = document.querySelector("#cpf");
    cpfInput.addEventListener("blur", (event) => {
        cpfInput.value = formatCPF(cpfInput.value);
    });

    //Formatação do Input de Telefone/WhatsApp no formulário
    function formatTel(tel) {
        const digits = tel.replace(/\D/g, "");

        if (digits.length !== 11) {
            return tel;
        }

        return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
    }

    const telInput = document.querySelector("#telefone");
    telInput.addEventListener("blur", (event) => {
        telInput.value = formatTel(telInput.value);
    });

    // Preenche o seletor com as vagas publicadas; a opção vazia representa "Outras".
    async function loadPublicVacancies() {
        if (!vacancySelect) return;
        try {
            const response = await fetch("/api/vagas", { headers: { Accept: "application/json" } });
            if (!response.ok) throw new Error("Não foi possível carregar as vagas.");
            const data = await response.json();
            currentVacancies = Array.isArray(data.vagas) ? data.vagas : [];
            vacancySelect.replaceChildren(new Option("Outras", ""));
            currentVacancies.forEach(vaga => {
                const unidade = unitLabels[vaga.unidade] || "";
                const titulo = unidade ? `${vaga.cargo} | ${unidade}` : vaga.cargo;
                vacancySelect.add(new Option(titulo, String(vaga.id)));
            });
            syncVacancyPreferences();
            renderQuestionnaire();
        } catch (error) {
            // O candidato ainda pode enviar uma candidatura geral se a consulta falhar.
            vacancySelect.replaceChildren(new Option("Outras", ""));
        }
    }

    // Copia unidade e setor da vaga e bloqueia os controles quando ambos foram definidos.
    // Como campos disabled não entram no FormData, os valores também são inseridos no envio.
    function syncVacancyPreferences() {
        const vacancy = currentVacancies.find(item => String(item.id) === vacancySelect.value);
        const unidadeNormalizada = vacancy
            ? (unitValues[vacancy.unidade] || vacancy.unidade)
            : "";
        const hasFixedPreferences = Boolean(vacancy
            && unidadeNormalizada && unidadeNormalizada !== "sem-preferencia"
            && vacancy.setor && vacancy.setor !== "sem-preferencia");

        if (vacancy && hasFixedPreferences) {
            unitSelect.value = unidadeNormalizada;
            sectorSelect.value = vacancy.setor;
        }
        unitSelect.disabled = hasFixedPreferences;
        sectorSelect.disabled = hasFixedPreferences;
        unitSelect.setAttribute("aria-disabled", String(hasFixedPreferences));
        sectorSelect.setAttribute("aria-disabled", String(hasFixedPreferences));
    }

    // Cria o controle de resposta sem expor qualquer informação sobre o gabarito.
    function createAnswerControl(question, index) {
        const wrapper = document.createElement("div");
        wrapper.className = "candidate-question";
        const label = document.createElement("label");
        label.textContent = `${index + 1}. ${question.pergunta}`;
        wrapper.append(label);

        const required = question.obrigatoria !== false;
        const type = question.tipo || "discursiva";
        const isMultiple = ["multipla_escolha", "multipla_escolha_unica", "multipla_escolha_varias"].includes(type);
        const isMultiAnswer = type === "multipla_escolha_varias";
        if (isMultiple && Array.isArray(question.opcoes)) {
            const choices = document.createElement("div");
            choices.className = "question-choice-list";
            question.opcoes.forEach((option, optionIndex) => {
                const choiceLabel = document.createElement("label");
                choiceLabel.className = "question-choice";
                const input = document.createElement("input");
                input.type = isMultiAnswer ? "checkbox" : "radio";
                input.name = `resposta-${index}`;
                input.value = option;
                input.required = required && !isMultiAnswer && optionIndex === 0;
                input.dataset.question = question.pergunta;
                input.dataset.questionType = isMultiAnswer ? "multipla_escolha_varias" : "multipla_escolha_unica";
                const letter = document.createElement("span");
                letter.className = "question-choice-letter";
                letter.textContent = `${String.fromCharCode(97 + optionIndex)})`;
                choiceLabel.append(input, letter, document.createTextNode(option));
                choices.append(choiceLabel);
            });
            if (required && isMultiAnswer) {
                choices.querySelectorAll('input[type="checkbox"]').forEach(input => {
                    input.addEventListener("change", () => {
                        const checked = choices.querySelector('input[type="checkbox"]:checked');
                        choices.querySelectorAll('input[type="checkbox"]').forEach(item => item.required = !checked && item === input);
                    });
                });
                const first = choices.querySelector('input[type="checkbox"]');
                if (first) first.required = true;
            }
            wrapper.append(choices);
        } else {
            const textarea = document.createElement("textarea");
            textarea.rows = 3;
            textarea.maxLength = 2000;
            textarea.required = required;
            textarea.dataset.question = question.pergunta;
            textarea.dataset.questionType = "discursiva";
            textarea.setAttribute("aria-label", `Resposta: ${question.pergunta}`);
            wrapper.append(textarea);
        }
        return wrapper;
    }

    // Atualiza o questionário com base na vaga selecionada.
    function renderQuestionnaire() {
        if (!questionnaireRoot) return;
        questionnaireRoot.replaceChildren();
        const vacancy = currentVacancies.find(item => String(item.id) === vacancySelect.value);

        // A descrição acompanha a vaga selecionada; "Outras" não exibe descrição.
        if (vacancyDescription) {
            const description = vacancy && typeof vacancy.descricao === "string"
                ? vacancy.descricao.trim()
                : "";
            vacancyDescription.textContent = description;
            vacancyDescription.hidden = !description;
        }

        if (!vacancy || !Array.isArray(vacancy.questionario) || !vacancy.questionario.length) return;

        const heading = document.createElement("h2");
        heading.textContent = `Questionário — ${vacancy.cargo}`;
        questionnaireRoot.append(heading);
        vacancy.questionario.forEach((question, index) => {
            questionnaireRoot.append(createAnswerControl(question, index));
        });
    }

    // A troca de vaga atualiza preferências e perguntas em conjunto.
    vacancySelect?.addEventListener("change", () => {
        syncVacancyPreferences();
        renderQuestionnaire();
    });

    loadPublicVacancies();
    const submitButton = formCandidatura.querySelector('button[type="submit"]');

    // Valida o formulário e envia respostas em um objeto pergunta -> resposta.
    formCandidatura.addEventListener("submit", async (event) => {
        event.preventDefault();
        submitButton.disabled = true;

        try {
            const answers = {};
            questionnaireRoot?.querySelectorAll('[data-question]').forEach(input => {
                const key = input.dataset.question;
                if (input.type === "radio") {
                    if (input.checked) answers[key] = input.value;
                } else if (input.type === "checkbox") {
                    if (!Array.isArray(answers[key])) answers[key] = [];
                    if (input.checked) answers[key].push(input.value);
                } else {
                    answers[key] = input.value;
                }
            });

            const payload = new FormData(formCandidatura);
            payload.set("opcoes", unitSelect.value);
            payload.set("sector", sectorSelect.value);
            payload.set("respostas_questionario", JSON.stringify(answers));

            const response = await fetch(formCandidatura.action, {
                method: "POST",
                body: payload,
                headers: { Accept: "application/json" },
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || "Não foi possível enviar a candidatura.");

            window.showFeedback(result.message || "Candidatura enviada com sucesso.", "success");
            formCandidatura.reset();
            syncVacancyPreferences();
            renderQuestionnaire();
        } catch (error) {
            window.showFeedback(error.message || "Não foi possível conectar ao servidor. Tente novamente.", "error");
        } finally {
            submitButton.disabled = false;
        }
    });
}

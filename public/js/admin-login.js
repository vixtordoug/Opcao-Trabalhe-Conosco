/**
 * Controla o envio do formulário de login e o tratamento das respostas da autenticação administrativa.
 */
// Referências aos elementos do formulário e à área de feedback.
const loginForm = document.querySelector("#login-form");
const loginButton = loginForm.querySelector('button[type="submit"]');

// Se já existir uma sessão válida, encaminha diretamente para o painel.
fetch("/api/admin/session", { headers: { Accept: "application/json" } })
    .then((response) => {
        if (response.ok) {
            window.location.replace("/admin/candidaturas");
        }
    })
    .catch(() => {
        window.showFeedback("Não foi possível verificar a sessão. Tente novamente.", "error");
    });

// Envia as credenciais e redireciona após autenticação bem-sucedida.
loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    loginButton.disabled = true;

    try {
        const formData = new FormData(loginForm);
        const response = await fetch("/api/admin/login", {
            method: "POST",
            headers: {
                Accept: "application/json",
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                username: formData.get("username"),
                password: formData.get("password"),
            }),
        });
        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.error || "Não foi possível entrar.");
        }

        window.location.replace("/admin/candidaturas");
    } catch (error) {
        window.showFeedback(error.message || "Não foi possível conectar ao servidor.", "error");
    } finally {
        loginButton.disabled = false;
    }
});

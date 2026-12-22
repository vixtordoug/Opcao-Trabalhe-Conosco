/**
 * Sistema global de feedbacks: mensagens temporárias de sucesso e erro.
 * Uma nova mensagem substitui a anterior para evitar notificações acumuladas.
 */
(() => {
    let hideTimer;
    let removeTimer;
    let toast;

    function getToast() {
        if (toast?.isConnected) return toast;

        toast = document.createElement('div');
        toast.className = 'app-toast';
        toast.setAttribute('role', 'status');
        toast.setAttribute('aria-live', 'polite');
        toast.setAttribute('aria-atomic', 'true');
        toast.hidden = true;
        document.body.append(toast);
        return toast;
    }

    function showFeedback(message, type = 'success', duration = 4000) {
        if (!message) return;

        const element = getToast();
        window.clearTimeout(hideTimer);
        window.clearTimeout(removeTimer);

        element.textContent = String(message);
        element.classList.remove('is-visible', 'is-hiding', 'success', 'error');
        element.classList.add(type === 'error' ? 'error' : 'success');

        // Posiciona a notificação imediatamente abaixo do cabeçalho/menu, quando houver.
        const header = document.querySelector('.topo, .admin-header, header');
        const headerBottom = header ? header.getBoundingClientRect().bottom : 16;
        element.style.setProperty('--toast-top', `${Math.max(16, headerBottom + 12)}px`);
        element.hidden = false;

        // Reinicia a animação mesmo quando duas mensagens iguais são exibidas em sequência.
        void element.offsetWidth;
        requestAnimationFrame(() => element.classList.add('is-visible'));

        hideTimer = window.setTimeout(() => {
            element.classList.remove('is-visible');
            element.classList.add('is-hiding');
            removeTimer = window.setTimeout(() => {
                element.hidden = true;
                element.classList.remove('is-hiding');
            }, 260);
        }, Math.max(1500, duration));
    }

    window.showFeedback = showFeedback;
})();

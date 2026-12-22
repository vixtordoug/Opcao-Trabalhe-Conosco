/**
 * Comportamentos gerais do site institucional, como navegação responsiva e interações globais.
 */
// Atualiza automaticamente o ano exibido no rodapé, quando esse elemento existe.
const anoAtual = document.getElementById("ano");
if (anoAtual) {
  anoAtual.textContent = new Date().getFullYear();
}
// Seleciona os cartões de unidades para aplicar um realce visual ao passar o mouse.
const articleUnidades = document.querySelectorAll("article.unidade");

// Destaca o cartão enquanto o ponteiro estiver sobre ele.
articleUnidades.forEach((unidade) => {
  unidade.addEventListener('mouseenter', () => {
    unidade.style.backgroundColor = '#dedada';
  });
});

// Restaura o fundo original quando o ponteiro deixa o cartão.
articleUnidades.forEach((unidade) => {
  unidade.addEventListener('mouseleave', () => {
    unidade.style.backgroundColor = '';
  });
});
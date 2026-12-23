/**
 * D-PROD-477 — há algo digitado nesta janela que ainda não foi salvo?
 *
 * Não existe um registro único dos formulários abertos; a pergunta é respondida pela própria tela: um campo de
 * texto em que a pessoa digitou, que continua na tela e não está vazio, é dado que recarregar a página apagaria.
 * Salvar ou cancelar fecha o formulário e o campo sai da tela. Campos de busca e de filtro não contam.
 *
 * Na dúvida responde "sim": quem pergunta (o "Atualizar agora" do aviso de versão) pede a confirmação da pessoa.
 *
 * `vezesMexido` conta também as escolhas (lista, chave, caixa, botão do formulário): quem abre um registro guarda a
 * conta e, ao sair dele, a compara (`useSairDoRegistro`).
 */
import { textoEmPortugues } from "@/lib/i18n";

/** @type {Set<HTMLInputElement | HTMLTextAreaElement>} */
const mexidos = new Set();
let vezes = 0;
/** O que, tocado, muda um campo sem digitar. Aba, campo de lista e botão que só abre uma janela não mudam nada. */
const ESCOLHAS =
  '[role="option"], [role="menuitemradio"], [role="switch"], [role="checkbox"], [role="radio"], form button[type="button"]:not([role]):not([aria-haspopup]):not(.mg-dp-icon), .b1-cal-dia, .b1-cal-link, .mg-dp-day';
let ligado = false;

const NAO_DIGITADOS = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'range', 'color', 'hidden', 'image']);
const DE_BUSCA = /^\s*(buscar|pesquisar|procurar|filtrar)/i;

/** @param {EventTarget | null} el @returns {el is HTMLInputElement | HTMLTextAreaElement} */
const ehCampoDigitado = (el) =>
  el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !NAO_DIGITADOS.has(el.type));

/** @param {HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement} el */
const ehBuscaOuFiltro = (el) =>
  el.type === 'search' ||
  el.getAttribute('role') === 'searchbox' ||
  DE_BUSCA.test(textoEmPortugues(el.getAttribute('placeholder'))) ||
  DE_BUSCA.test(textoEmPortugues(el.getAttribute('aria-label')));

/** @param {Event} evento */
const anotar = (evento) => {
  const el = evento.target;
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) || ehBuscaOuFiltro(el)) return;
  vezes += 1;
  if (!ehCampoDigitado(el)) return;
  if (mexidos.size > 200) for (const m of mexidos) if (!m.isConnected) mexidos.delete(m);
  mexidos.add(el);
};

/** Uma escolha feita fora da página (a lista, a chave ou o menu do sistema no iPhone). */
export const anotarEscolha = () => {
  vezes += 1;
};

/** @param {Event} evento */
const anotarToque = (evento) => {
  if (evento.target instanceof Element && evento.target.closest(ESCOLHAS)) anotarEscolha();
};

/** Quantas vezes a pessoa mexeu em campos desde que a página abriu; só serve para comparar com uma leitura anterior. */
export const vezesMexido = () => vezes;

/** Começa a anotar os campos em que a pessoa digita (uma vez). */
export const ligarCamposMexidos = () => {
  if (ligado || typeof document === 'undefined') return;
  ligado = true;
  document.addEventListener('input', anotar, true);
  document.addEventListener('click', anotarToque, true);
};

/** `true` quando há um campo digitado, ainda na tela e com conteúdo. */
export const temCampoMexido = () => {
  for (const el of mexidos) {
    if (!el.isConnected) mexidos.delete(el);
    else if (String(el.value ?? '').trim() !== '') return true;
  }
  return false;
};

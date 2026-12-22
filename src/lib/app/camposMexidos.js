/**
 * D-PROD-477 — há algo digitado nesta janela que ainda não foi salvo?
 *
 * Não existe um registro único dos formulários abertos; a pergunta é respondida pela própria tela: um campo de
 * texto em que a pessoa digitou, que continua na tela e não está vazio, é dado que recarregar a página apagaria.
 * Salvar ou cancelar fecha o formulário e o campo sai da tela. Campos de busca e de filtro não contam.
 *
 * Na dúvida responde "sim": quem pergunta (o "Atualizar agora" do aviso de versão) pede a confirmação da pessoa.
 */
import { textoEmPortugues } from "@/lib/i18n";

/** @type {Set<HTMLInputElement | HTMLTextAreaElement>} */
const mexidos = new Set();
let ligado = false;

const NAO_DIGITADOS = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'range', 'color', 'hidden', 'image']);
const DE_BUSCA = /^\s*(buscar|pesquisar|procurar|filtrar)/i;

/** @param {EventTarget | null} el @returns {el is HTMLInputElement | HTMLTextAreaElement} */
const ehCampoDigitado = (el) =>
  el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !NAO_DIGITADOS.has(el.type));

/** @param {HTMLInputElement | HTMLTextAreaElement} el */
const ehBuscaOuFiltro = (el) =>
  el.type === 'search' ||
  el.getAttribute('role') === 'searchbox' ||
  DE_BUSCA.test(textoEmPortugues(el.getAttribute('placeholder'))) ||
  DE_BUSCA.test(textoEmPortugues(el.getAttribute('aria-label')));

/** @param {Event} evento */
const anotar = (evento) => {
  const el = evento.target;
  if (!ehCampoDigitado(el) || ehBuscaOuFiltro(el)) return;
  if (mexidos.size > 200) for (const m of mexidos) if (!m.isConnected) mexidos.delete(m);
  mexidos.add(el);
};

/** Começa a anotar os campos em que a pessoa digita (uma vez). */
export const ligarCamposMexidos = () => {
  if (ligado || typeof document === 'undefined') return;
  ligado = true;
  document.addEventListener('input', anotar, true);
};

/** `true` quando há um campo digitado, ainda na tela e com conteúdo. */
export const temCampoMexido = () => {
  for (const el of mexidos) {
    if (!el.isConnected) mexidos.delete(el);
    else if (String(el.value ?? '').trim() !== '') return true;
  }
  return false;
};

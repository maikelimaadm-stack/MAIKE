/**
 * MODELO BASE1 DO CELULAR — o LUGAR da linha.
 *
 * A linha (`B1Linha`) é igual em toda tela. Para o CARTÃO e as BORDAS também serem iguais sem ninguém ajustar tela
 * por tela, cada linha, ao aparecer no celular, marca onde está:
 *
 *   data-b1-trilho   o que fica ENTRE a linha e o cartão (grades, blocos): não desenha nada, só empilha as linhas;
 *   data-b1-cartao   o cartão (a grade de campos do motor; `.b1l-grupo` já é o cartão por si);
 *   data-b1-fora     o que fica entre o cartão e a tela: não desenha caixa nem recuo;
 *   data-b1-tela     o que rola: fundo do modelo e a borda de 8 px dos dois lados;
 *   data-b1-acima    o que fica por fora da tela, até a janela: sem recuo dos lados (a borda de 8 px é só da tela).
 *
 * O CSS do modelo desenha pelas marcas (bloco "3. O MODELO"), sem saber de que tela é. São atributos, não classes:
 * o React não mexe neles (a mesma técnica do `form[data-mk-lanc]`, D-PROD-166, que evita `:has()` no CSS).
 * Cada marca conta quantas linhas a pediram e sai quando a última sai.
 */
import { CARTOES_DO_MOTOR, LIMITES_DA_TELA } from "./modeloMobile";

const SELETOR_DO_CARTAO = CARTOES_DO_MOTOR.join(", ");
const SELETOR_DO_LIMITE = LIMITES_DA_TELA.join(", ");
const ATRIBUTO = { trilho: "data-b1-trilho", cartao: "data-b1-cartao", fora: "data-b1-fora", tela: "data-b1-tela", acima: "data-b1-acima" };
/** @type {Record<string, WeakMap<Element, number>>} */
const contagem = { trilho: new WeakMap(), cartao: new WeakMap(), fora: new WeakMap(), tela: new WeakMap(), acima: new WeakMap() };
/** @type {WeakMap<Element, boolean>} */
const rola = new WeakMap();

function somar(/** @type {string} */ tipo, /** @type {Element} */ el) {
  const n = (contagem[tipo].get(el) || 0) + 1;
  contagem[tipo].set(el, n);
  if (n === 1) el.setAttribute(ATRIBUTO[tipo], "");
}

function tirar(/** @type {string} */ tipo, /** @type {Element} */ el) {
  const n = (contagem[tipo].get(el) || 1) - 1;
  if (n > 0) {
    contagem[tipo].set(el, n);
    return;
  }
  contagem[tipo].delete(el);
  el.removeAttribute(ATRIBUTO[tipo]);
}

/** O elemento rola na vertical? (lido uma vez por elemento) */
function ehOQueRola(/** @type {Element} */ el) {
  let sim = rola.get(el);
  if (sim === undefined) {
    const jeito = getComputedStyle(el).overflowY;
    sim = jeito === "auto" || jeito === "scroll";
    rola.set(el, sim);
  }
  return sim;
}

/**
 * Marca o lugar de uma linha. Devolve a função que desfaz (para o `useLayoutEffect`).
 * Linha fora de cartão marca só a tela e o que fica por fora (a borda de 8 px vale do mesmo jeito).
 * @param {Element | null} linha
 * @returns {() => void}
 */
export function marcarLugarDaLinha(linha) {
  if (!linha) return () => {};
  const cartao = linha.parentElement?.closest(SELETOR_DO_CARTAO) ?? null;
  /** @type {Array<[string, Element]>} */
  const marcas = [];
  // 1) Lê tudo primeiro (nenhuma escrita no meio, para o navegador não recalcular a cada passo).
  if (cartao) {
    for (let el = linha.parentElement; el && el !== cartao; el = el.parentElement) marcas.push(["trilho", el]);
    marcas.push(["cartao", cartao]);
  }
  // Linha sozinha (fora de cartão, como a linha de ação): ela mesma faz o papel do cartão, e a tela é achada do mesmo jeito.
  let tela = null;
  let el = (cartao ?? linha).parentElement;
  for (; el && !el.matches(SELETOR_DO_LIMITE); el = el.parentElement) {
    if (el.hasAttribute(ATRIBUTO.tela) || (!el.hasAttribute(ATRIBUTO.fora) && !el.hasAttribute(ATRIBUTO.acima) && ehOQueRola(el))) {
      tela = el;
      break;
    }
    marcas.push(["fora", el]);
  }
  // Nada rola antes da janela: a tela é o bloco mais de fora.
  if (!tela && marcas[marcas.length - 1]?.[0] === "fora") tela = /** @type {Element} */ (marcas.pop()?.[1]);
  if (tela) {
    marcas.push(["tela", tela]);
    for (el = tela.parentElement; el && !el.matches(SELETOR_DO_LIMITE); el = el.parentElement) marcas.push(["acima", el]);
  }
  // 2) Depois escreve.
  for (const [tipo, el] of marcas) somar(tipo, el);
  return () => {
    for (const [tipo, el] of marcas) tirar(tipo, el);
  };
}


/**
 * OBSERVAÇÕES NO FIM. O campo de Observações é o último do cartão onde está: no celular, a linha marca o bloco dela
 * (o filho direto do cartão) com `data-b1-no-fim` e o CSS do modelo o desenha por último, sem a tela mudar a ordem
 * dos campos (no computador a ordem é a da tela). Vale no cartão da grade do motor, que empilha os campos em grade.
 * Devolve a função que desfaz.
 * @param {Element | null} linha
 * @returns {() => void}
 */
export function marcarNoFimDoCartao(linha) {
  const cartao = linha?.parentElement?.closest(SELETOR_DO_CARTAO) ?? null;
  if (!linha || !cartao) return () => {};
  let bloco = linha;
  while (bloco.parentElement && bloco.parentElement !== cartao) bloco = bloco.parentElement;
  bloco.setAttribute("data-b1-no-fim", "");
  return () => bloco.removeAttribute("data-b1-no-fim");
}

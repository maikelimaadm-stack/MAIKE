/**
 * D-PROD-712 — o idioma que está na tela e as funções que escrevem texto, sem React: as regras que os testes do servidor
 * carregam importam daqui, por caminho relativo. As telas importam de `@/lib/i18n`.
 */
import { IDIOMA_PADRAO } from "./idiomas.js";
import { traduzir } from "./motor.js";

/** @typedef {import("./motor.js").Catalogo} Catalogo */

/** @type {{ idioma: string, catalogo: Catalogo|null }} */
let estado = { idioma: IDIOMA_PADRAO, catalogo: null };
/** Chaves pedidas e não encontradas nesta abertura (para conferência e testes). @type {Set<string>} */
export const chavesSemTraducao = new Set();

/** Frase mostrada → a mesma frase em português. Só enche em outro idioma. @type {Map<string, string>} */
const emPortugues = new Map();
/** Idem, das frases com valor no meio: só as últimas, porque mudam a cada valor. @type {Map<string, string>} */
const emPortuguesComValor = new Map();
const ULTIMAS_COM_VALOR = 300;

/**
 * O português de uma frase que está na tela. Serve às regras antigas que leem o texto de um botão ou aviso já desenhado
 * (permissão pelo nome do botão, voltar do Android, vibração). Regra nova decide pelo id, nunca por aqui.
 * @param {string|null|undefined} texto
 * @returns {string}
 */
export const textoEmPortugues = (texto) => {
  const limpo = String(texto ?? "").trim();
  return estado.catalogo ? emPortugues.get(limpo) ?? emPortuguesComValor.get(limpo) ?? limpo : String(texto ?? "");
};

/** @param {string} chave */
const anotarFalta = (chave) => {
  chavesSemTraducao.add(`${estado.idioma}:${chave}`);
};

/**
 * @param {string} chave "dominio.chave", sempre literal (o `gate:i18n` lê o código)
 * @param {import("./motor.js").TextoPadrao} padrao o texto em português do Brasil
 * @param {import("./motor.js").Variaveis} [vars]
 * @returns {string}
 */
export const t = (chave, padrao, vars) => {
  const texto = traduzir(estado.idioma, estado.catalogo, chave, padrao, vars, anotarFalta);
  if (!estado.catalogo) return texto;
  const mostrado = texto.trim();
  if (!vars) emPortugues.set(mostrado, String(padrao).trim());
  else {
    if (emPortuguesComValor.size >= ULTIMAS_COM_VALOR) emPortuguesComValor.delete(/** @type {string} */ (emPortuguesComValor.keys().next().value));
    emPortuguesComValor.set(mostrado, traduzir(IDIOMA_PADRAO, null, chave, padrao, vars).trim());
  }
  return texto;
};

/** O idioma que está na tela. */
export const idiomaAtual = () => estado.idioma;

/** @param {string} idioma @param {Catalogo|null} catalogo @returns {boolean} se mudou */
export function assumirIdioma(idioma, catalogo) {
  if (estado.idioma === idioma && estado.catalogo === catalogo) return false;
  estado = { idioma, catalogo };
  emPortugues.clear();
  emPortuguesComValor.clear();
  return true;
}

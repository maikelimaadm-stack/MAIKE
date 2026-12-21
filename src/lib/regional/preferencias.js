/**
 * D-PROD-710 — preferências regionais da PESSOA (idioma e apresentação), guardadas no aparelho.
 *
 * Quem decide o quê (nunca se misturam):
 *   empresa      país, moeda e formato do financeiro (`PerfilFinanceiroEmpresa`);
 *   propriedade  fuso horário (`Empresa.fuso_horario`);
 *   pessoa       idioma da interface, relógio de 12/24 h e medidas de exibição (aqui).
 *
 * Cada pessoa tem a própria escolha neste aparelho (`mk-regional`): entrar com outra conta não herda o idioma de quem
 * saiu, e trocar de empresa não muda nada daqui. Antes de entrar (tela de login) vale a última pessoa do aparelho.
 * Só valores conhecidos são aceitos; o que não se reconhece vira o padrão, sem apagar o resto. Nada aqui altera dado
 * gravado, valor financeiro ou item da fila de envio.
 */

import { IDIOMAS, IDIOMA_PADRAO } from "@/lib/i18n/idiomas";

export const CHAVE_REGIONAL = "mk-regional";
export const EVENTO_REGIONAL = "mk:regional";
/** Quantas pessoas ficam guardadas no aparelho compartilhado; as mais antigas saem. */
export const LIMITE_DE_PESSOAS = 20;

export const OPCOES_REGIONAIS = Object.freeze({
  idioma: Object.freeze(IDIOMAS.map((i) => i.id)),
  /** "auto" segue o formato da empresa. */
  relogio: Object.freeze(["auto", "12", "24"]),
  /** "auto" segue o país da empresa; o dado gravado é sempre métrico. */
  medidas: Object.freeze(["auto", "metrico", "imperial"]),
});

/** @typedef {{ idioma: string, relogio: string, medidas: string }} PreferenciasRegionais */
/** @typedef {{ v: 1, ultima: string|null, pessoas: Record<string, Partial<PreferenciasRegionais>> }} Guardado */

/** @type {Readonly<PreferenciasRegionais>} */
export const PREFERENCIAS_PADRAO = Object.freeze({ idioma: IDIOMA_PADRAO, relogio: "auto", medidas: "auto" });

/** @returns {Guardado} */
const vazio = () => ({ v: 1, ultima: null, pessoas: {} });

/** A pessoa desta sessão. `undefined` = ainda não se sabe (vale a última do aparelho). @type {string|undefined} */
let pessoaAtual;
/** Escolha desta abertura quando o aparelho não deixa guardar. @type {Guardado|null} */
let emMemoria = null;

/** @type {{ bruto: string|null, valor: Guardado }} */
let lido = { bruto: null, valor: vazio() };

/** @param {unknown} v @returns {v is Record<string, any>} */
const ehObjeto = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);

/** @returns {Guardado} */
function lerGuardado() {
  if (emMemoria) return emMemoria;
  /** @type {string|null} */
  let bruto = null;
  try {
    bruto = window.localStorage.getItem(CHAVE_REGIONAL);
  } catch {
    return lido.valor;
  }
  if (bruto === lido.bruto) return lido.valor;
  let valor = vazio();
  try {
    const dados = bruto ? JSON.parse(bruto) : null;
    if (ehObjeto(dados) && ehObjeto(dados.pessoas)) {
      valor = { v: 1, ultima: typeof dados.ultima === "string" ? dados.ultima : null, pessoas: dados.pessoas };
    }
  } catch {
    valor = vazio();
  }
  lido = { bruto, valor };
  return valor;
}

/** @param {unknown} bruto @returns {PreferenciasRegionais} */
export function normalizarPreferencias(bruto) {
  /** @type {any} */
  const p = { ...PREFERENCIAS_PADRAO };
  if (!ehObjeto(bruto)) return p;
  for (const campo of /** @type {(keyof typeof OPCOES_REGIONAIS)[]} */ (Object.keys(OPCOES_REGIONAIS))) {
    const v = bruto[campo];
    if (typeof v === "string" && OPCOES_REGIONAIS[campo].includes(v)) p[campo] = v;
  }
  return p;
}

/** As preferências que valem agora. @returns {PreferenciasRegionais} */
export function lerPreferenciasRegionais() {
  const g = lerGuardado();
  const pessoa = pessoaAtual === undefined ? g.ultima : pessoaAtual;
  return normalizarPreferencias(pessoa ? g.pessoas[pessoa] : null);
}

const avisar = () => {
  try {
    window.dispatchEvent(new CustomEvent(EVENTO_REGIONAL));
  } catch {
    /* ambiente sem CustomEvent */
  }
};

/** @param {Guardado} g */
function guardar(g) {
  try {
    window.localStorage.setItem(CHAVE_REGIONAL, JSON.stringify(g));
    emMemoria = null;
  } catch {
    emMemoria = g; // sem armazenamento: vale só nesta abertura
  }
}

/**
 * A chave da pessoa no aparelho: organização + usuário (o mesmo login em outra organização é outra pessoa).
 * @param {string|null|undefined} clienteId @param {string|null|undefined} usuarioId
 */
export const chaveDaPessoa = (clienteId, usuarioId) => (clienteId && usuarioId ? `${clienteId}:${usuarioId}` : null);

/**
 * Diz de quem é a sessão. Chamado ao entrar e ao restaurar a sessão; ao sair nada muda (a tela de login continua no
 * idioma de quem saiu).
 * @param {string|null} chave
 */
export function usarPessoaRegional(chave) {
  if (!chave || chave === pessoaAtual) return;
  pessoaAtual = chave;
  const g = lerGuardado();
  if (g.ultima !== chave && (g.pessoas[chave] || g.ultima)) guardar({ ...g, ultima: chave });
  avisar();
}

/**
 * Guarda uma escolha da pessoa desta sessão. Valor desconhecido é ignorado.
 * @param {keyof typeof OPCOES_REGIONAIS} campo @param {string} valor
 * @returns {PreferenciasRegionais}
 */
export function salvarPreferenciaRegional(campo, valor) {
  if (!OPCOES_REGIONAIS[campo]?.includes(valor)) return lerPreferenciasRegionais();
  const g = lerGuardado();
  const pessoa = pessoaAtual ?? g.ultima ?? "aparelho";
  const { [pessoa]: atual, ...outras } = g.pessoas;
  const mantidas = Object.fromEntries(Object.entries(outras).slice(-(LIMITE_DE_PESSOAS - 1)));
  guardar({ v: 1, ultima: pessoa, pessoas: { ...mantidas, [pessoa]: { ...(ehObjeto(atual) ? atual : {}), [campo]: valor } } });
  avisar();
  return lerPreferenciasRegionais();
}

/** Chama `fn` quando a preferência muda (nesta aba ou em outra). @param {() => void} fn @returns {() => void} */
export function acompanharPreferenciasRegionais(fn) {
  if (typeof window === "undefined") return () => {};
  /** @param {StorageEvent} e */
  const deOutraAba = (e) => {
    if (e.key === CHAVE_REGIONAL || e.key === null) fn();
  };
  window.addEventListener(EVENTO_REGIONAL, fn);
  window.addEventListener("storage", deOutraAba);
  return () => {
    window.removeEventListener(EVENTO_REGIONAL, fn);
    window.removeEventListener("storage", deOutraAba);
  };
}

/** Só para os testes: esquece a pessoa e o que ficou em memória. */
export function reiniciarPreferenciasRegionais() {
  pessoaAtual = undefined;
  emMemoria = null;
  lido = { bruto: null, valor: vazio() };
}

/**
 * Base compartilhada — erro único dos motores (condições, fórmulas, agregações, períodos).
 *
 * `codigo` é estável (a tela e a tradução usam o código); `mensagem` é o texto em português de reserva;
 * `caminho` diz em que parte da definição está o problema (ex.: `args[1].onde`).
 */
export class ErroPlataforma extends Error {
  /** @param {string} codigo @param {string} mensagem @param {string} [caminho] */
  constructor(codigo, mensagem, caminho = '') {
    super(mensagem);
    this.name = 'ErroPlataforma';
    this.codigo = codigo;
    this.caminho = caminho;
  }
}

/** @typedef {{ codigo: string, caminho: string, mensagem: string }} Problema */

/** Junta partes de um caminho: `juntar('args[0]', 'onde')` → `args[0].onde`. @param {string} base @param {string} parte */
export const juntar = (base, parte) => (!base ? parte : parte.startsWith('[') ? `${base}${parte}` : `${base}.${parte}`);

/** O que veio, para escrever numa mensagem: só texto e número saem como estão (um objeto não derruba a mensagem). @param {unknown} v */
export const emTexto = (v) => (typeof v === 'string' ? v.slice(0, 80) : typeof v === 'number' ? String(v) : typeof v);

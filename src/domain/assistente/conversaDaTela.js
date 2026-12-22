/**
 * D-PROD-743 — a tela aberta pode responder ao chat do MAK IA antes do servidor. O MAK Studio é a primeira: a proposta
 * muda na prévia que a pessoa está vendo, sem ida ao servidor. Frase que não é da tela segue o caminho de sempre.
 *
 * A tela registra a conversa enquanto está aberta; o chat registra o painel, para a tela poder abri-lo.
 *
 * @typedef {{ resposta: string, acoes?: any[] }} RespostaDaTela
 * @typedef {{ dizer: (frase: string) => RespostaDaTela|null, confirmar: () => Promise<{ lancado: boolean, mensagem?: string }>,
 *   cancelar: () => void, sugestoes: () => string[], nota?: () => string }} ConversaDaTela  `nota`: o que a pessoa precisa saber antes da primeira frase
 */

/** O vale de um cartão da tela: nunca vai ao servidor. */
const VALE_DA_TELA = 'tela:proposta';
/** @param {unknown} vale */
export const valeDaTela = (vale) => vale === VALE_DA_TELA;
/** @param {{ titulo: string, resumo: string, linhas: Array<{ rotulo: string, valor: string }>, chamada: string, feito: string }} cartao */
export const cartaoDaTela = (cartao) => ({ tipo: 'lancamento', vale: VALE_DA_TELA, ...cartao });

/** @type {{ conversa: ConversaDaTela|null, painel: { abrir: () => void }|null, aberto: boolean }} */
let estado = { conversa: null, painel: null, aberto: false };
/** @type {Set<() => void>} */
const ouvintes = new Set();
const mudar = (/** @type {Partial<typeof estado>} */ parte) => { estado = { ...estado, ...parte }; for (const f of ouvintes) f(); };

export const conversaDaTela = () => estado.conversa;
/** @param {ConversaDaTela} conversa @returns {() => void} para tirar */
export const registrarConversaDaTela = (conversa) => {
  mudar({ conversa });
  return () => { if (estado.conversa === conversa) mudar({ conversa: null }); };
};
/** @param {{ abrir: () => void }} painel @returns {() => void} para tirar */
export const registrarPainelDoChat = (painel) => {
  mudar({ painel });
  return () => { if (estado.painel === painel) mudar({ painel: null, aberto: false }); };
};
/** @param {boolean} aberto */
export const avisarPainelDoChat = (aberto) => { if (estado.aberto !== aberto) mudar({ aberto }); };

/** Para `useSyncExternalStore`. */
export const estadoDaConversaDaTela = () => estado;
/** @param {() => void} f */
export const ouvirConversaDaTela = (f) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };

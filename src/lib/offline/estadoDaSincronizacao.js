/**
 * D-PROD-655 — o estado da sincronização num lugar só (Sistema, etapa 9).
 *
 * Antes, "conflito" e "sessão vencida" só apareciam como motivo de um item da fila. Agora a tela pergunta UM estado,
 * em ordem de urgência:
 *  1. `sessao-vencida` — algum registro espera a pessoa entrar de novo (o envio não anda sem isso);
 *  2. `offline`        — sem internet;
 *  3. `sincronizando`  — enviando agora;
 *  4. `conflito`       — o servidor recusou registro(s): precisa de atenção da pessoa;
 *  5. `erro`           — registro(s) esperando nova tentativa depois de falha do servidor;
 *  6. `aguardando`     — registro(s) na fila, esperando a vez;
 *  7. `sincronizado`   — fila lida e vazia;
 *  8. `online`         — com internet, fila ainda não lida.
 * Sem React, para a tela, o menu e os testes.
 */

export const ESTADOS_DA_SINCRONIZACAO = Object.freeze([
  'sessao-vencida',
  'offline',
  'sincronizando',
  'conflito',
  'erro',
  'aguardando',
  'sincronizado',
  'online',
]);

/** @type {Readonly<Record<string, string>>} */
export const TEXTO_DO_ESTADO = Object.freeze({
  'sessao-vencida': 'Acesso vencido: saia e entre de novo para enviar',
  offline: 'Sem internet',
  sincronizando: 'Enviando',
  conflito: 'Registros precisam de atenção',
  erro: 'Tentando enviar de novo',
  aguardando: 'Aguardando envio',
  sincronizado: 'Tudo enviado',
  online: 'Conectado',
});

/** @param {any} item */
const ehSessaoVencida = (item) => item?.ultimo_erro?.codigo === 'SESSAO_VENCIDA' || item?.ultimo_erro?.falha === 'sessao';

/**
 * @param {{ online?: boolean, fila?: { aguardando?: number, atencao?: number, enviando?: boolean, itens?: any[],
 *   outrosAguardando?: number, carregado?: boolean } | null }} p
 * @returns {{ estado: string, texto: string, quantos: number }}
 */
export function estadoDaSincronizacao({ online = true, fila = null } = {}) {
  const itens = Array.isArray(fila?.itens) ? fila.itens : [];
  const atencao = Math.max(0, Number(fila?.atencao) || 0);
  const aguardando = Math.max(0, Number(fila?.aguardando) || 0) + Math.max(0, Number(fila?.outrosAguardando) || 0);
  const comFalha = itens.filter((i) => i?.estado === 'pendente' && i?.ultimo_erro && !ehSessaoVencida(i)).length;
  const vencidos = itens.filter(ehSessaoVencida).length;
  const quantos = aguardando + atencao;
  /** @param {string} estado @param {number} n */
  const r = (estado, n) => ({ estado, texto: TEXTO_DO_ESTADO[estado], quantos: n });
  if (vencidos > 0) return r('sessao-vencida', vencidos);
  if (!online) return r('offline', quantos);
  if (fila?.enviando) return r('sincronizando', quantos);
  if (atencao > 0) return r('conflito', atencao);
  if (comFalha > 0) return r('erro', comFalha);
  if (aguardando > 0) return r('aguardando', aguardando);
  if (fila?.carregado) return r('sincronizado', 0);
  return r('online', 0);
}

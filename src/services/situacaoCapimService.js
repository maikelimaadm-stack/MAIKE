/**
 * D-PROD-490 — grava a situação do capim que a fazenda marca no mapa (verde, mais ou menos, seco) no cadastro de
 * Estações. O que gravar vem das regras puras (`passosParaMarcar` / `passosParaConfirmar`); aqui só se executa, um passo
 * de cada vez (a estação de antes termina antes da nova começar: o servidor não aceita duas no mesmo dia).
 */
import { atualizarEstacao, criarEstacao } from '@/services/estacaoCadastroService';
import { passosParaConfirmar, passosParaMarcar } from '@/domain/pastagem/situacaoDoCapim';

/**
 * D-PROD-558: desfaz, do último para o primeiro, os passos ATUALIZAR já gravados, devolvendo cada campo mudado ao
 * valor da estação antes da marcação. Sem isso, se a criação da nova falhava (ou a internet caía entre as duas
 * chamadas), a de antes ficava encerrada ontem e a fazenda ficava sem situação hoje. Cada volta é tentada à parte.
 * @param {Array<{ id: string, dados: Record<string, unknown> }>} feitos
 * @param {any[]} estacoes
 * @param {string} empresaId
 */
const desfazerAtualizacoes = async (feitos, estacoes, empresaId) => {
  for (const passo of [...feitos].reverse()) {
    const antes = (Array.isArray(estacoes) ? estacoes : []).find((e) => e && String(e.id) === String(passo.id));
    if (!antes) continue;
    /** @type {Record<string, unknown>} */
    const dados = {};
    for (const campo of Object.keys(passo.dados)) dados[campo] = antes[campo] ?? null;
    try {
      await atualizarEstacao({ id: passo.id, dados, empresaId });
    } catch {
      // A volta é o melhor esforço: o erro que a pessoa vê é o da gravação, e o mapa relê as estações depois.
    }
  }
};

/**
 * @param {import('@/domain/pastagem/situacaoDoCapim').PassoDaMarcacao[]} passos
 * @param {{ empresaId: string, estacoes?: any[] }} escopo `estacoes`: a lista de antes, para desfazer se um passo falhar
 * @returns {Promise<number>} quantos passos foram gravados
 */
export const executarPassosDaSituacao = async (passos, { empresaId, estacoes = [] }) => {
  /** @type {Array<{ id: string, dados: Record<string, unknown> }>} */
  const feitos = [];
  try {
    for (const passo of passos) {
      if (passo.acao === 'ATUALIZAR') {
        await atualizarEstacao({ id: passo.id, dados: passo.dados, empresaId });
        feitos.push(passo);
      } else await criarEstacao(passo.dados, { empresaId });
    }
  } catch (erro) {
    await desfazerAtualizacoes(feitos, estacoes, empresaId);
    throw erro;
  }
  return passos.length;
};

/**
 * Marca a situação do capim hoje.
 * @param {{ empresaId: string, estacoes: any[], situacao: string, hoje: string }} p
 */
export const marcarSituacaoDoCapim = ({ empresaId, estacoes, situacao, hoje }) =>
  executarPassosDaSituacao(passosParaMarcar({ estacoes, situacao, hoje }), { empresaId, estacoes });

/**
 * "Continua igual": confirma a situação de hoje.
 * @param {{ empresaId: string, estacoes: any[], hoje: string }} p
 */
export const confirmarSituacaoDoCapim = ({ empresaId, estacoes, hoje }) =>
  executarPassosDaSituacao(passosParaConfirmar({ estacoes, hoje }), { empresaId, estacoes });

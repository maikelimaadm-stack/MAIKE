/**
 * D-PROD-490 — grava a situação do capim que a fazenda marca no mapa (verde, mais ou menos, seco) no cadastro de
 * Estações. O que gravar vem das regras puras (`passosParaMarcar` / `passosParaConfirmar`); aqui só se executa, um passo
 * de cada vez (a estação de antes termina antes da nova começar: o servidor não aceita duas no mesmo dia).
 */
import { atualizarEstacao, criarEstacao } from '@/services/estacaoCadastroService';
import { passosParaConfirmar, passosParaMarcar } from '@/domain/pastagem/situacaoDoCapim';

/**
 * @param {import('@/domain/pastagem/situacaoDoCapim').PassoDaMarcacao[]} passos
 * @param {{ empresaId: string }} escopo
 * @returns {Promise<number>} quantos passos foram gravados
 */
export const executarPassosDaSituacao = async (passos, { empresaId }) => {
  for (const passo of passos) {
    if (passo.acao === 'ATUALIZAR') await atualizarEstacao({ id: passo.id, dados: passo.dados, empresaId });
    else await criarEstacao(passo.dados, { empresaId });
  }
  return passos.length;
};

/**
 * Marca a situação do capim hoje.
 * @param {{ empresaId: string, estacoes: any[], situacao: string, hoje: string }} p
 */
export const marcarSituacaoDoCapim = ({ empresaId, estacoes, situacao, hoje }) =>
  executarPassosDaSituacao(passosParaMarcar({ estacoes, situacao, hoje }), { empresaId });

/**
 * "Continua igual": confirma a situação de hoje.
 * @param {{ empresaId: string, estacoes: any[], hoje: string }} p
 */
export const confirmarSituacaoDoCapim = ({ empresaId, estacoes, hoje }) =>
  executarPassosDaSituacao(passosParaConfirmar({ estacoes, hoje }), { empresaId });

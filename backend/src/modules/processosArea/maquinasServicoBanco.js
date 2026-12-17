/**
 * Máquinas do serviço — o banco já tem a migration 20261229100000_maquinas_do_servico? (as 4 tabelas novas e as
 * colunas do operador entram juntas, na mesma transação, então a tabela "MaquinaServico" diz por todas.)
 *
 * Antes da migration aplicada, o código novo não pode dar 500: o lançamento sem operador segue igual (sem ler nem
 * gravar as colunas novas), e as rotas novas e o operador no lançamento viram uma recusa clara (422). A pergunta é ao
 * catálogo do PostgreSQL (`to_regclass`, não depende de permissão na tabela). O "sim" fica guardado para sempre (a
 * migration não volta); o "não", por 30 segundos, para a migration aplicada valer sem reiniciar o servidor.
 */

import { AppError } from '../../shared/errors/AppError.js';

/**
 * Recusa padronizada das rotas das máquinas do serviço (422, o mesmo código das recusas do lançamento da atividade).
 * @param {string} reason código estável da recusa
 * @param {string} mensagem frase para a pessoa (sem o "nada foi gravado", que entra aqui)
 * @param {Record<string, any>} [detalhes] `field` e o que ajudar a achar o problema
 */
export const maquinaServicoInvalido = (reason, mensagem, detalhes = {}) =>
  new AppError('PROCESSO_AREA_INVALIDO', `${mensagem}; nada foi gravado`, { details: { reason, ...detalhes } });

const NAO_VALE_POR_MS = 30_000;
/** @type {{ sim: boolean, ate: number } | null} */
let guardado = null;

/**
 * @param {{ $queryRaw: Function }} db cliente Prisma ou transação
 * @returns {Promise<boolean>}
 */
export const bancoTemMaquinasServico = async (db) => {
  if (guardado && (guardado.sim || guardado.ate > Date.now())) return guardado.sim;
  const [linha] = /** @type {Array<{ ok: boolean }>} */ (
    await db.$queryRaw`SELECT to_regclass('public."MaquinaServico"') IS NOT NULL AS ok`
  );
  const sim = linha?.ok === true;
  guardado = { sim, ate: Date.now() + NAO_VALE_POR_MS };
  return sim;
};

/**
 * Recusa clara (422) enquanto a migration não foi aplicada.
 * @param {{ $queryRaw: Function }} db
 * @param {string} [field] o campo da recusa (padrão `servico_id`)
 */
export const exigirMaquinasServicoNoBanco = async (db, field = 'servico_id') => {
  if (!(await bancoTemMaquinasServico(db))) {
    throw maquinaServicoInvalido(
      'maquinas_servico_indisponivel',
      'as máquinas do serviço ainda não estão liberadas neste servidor (falta aplicar a atualização do banco)',
      { field } // o tratador de erros só mostra o `reason` quando há `field`
    );
  }
};

/** Só para os testes: esquece a resposta guardada. */
export const esquecerMaquinasServicoNoBanco = () => {
  guardado = null;
};

/**
 * Só para os testes: fixa a resposta (ex.: `false` simula o banco antes da migration) até `esquecerMaquinasServicoNoBanco`.
 * @param {boolean} sim
 */
export const fixarMaquinasServicoNoBancoParaTeste = (sim) => {
  guardado = { sim, ate: Number.POSITIVE_INFINITY };
};

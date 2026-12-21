/**
 * D-PROD-644 — o banco já tem a migration 20270103100000_manutencao_bem? As 3 tabelas novas e as 5 colunas novas do
 * diário (exclusão lógica e estorno interno das linhas) entram juntas, na mesma transação, então a tabela
 * "ManutencaoBem" diz por todas.
 *
 * Antes da migration aplicada, o código novo não pode dar 500: as rotas da manutenção, do plano e da correção do diário
 * respondem uma recusa clara (422) e a lista do diário segue como antes (sem ler as colunas novas). A pergunta é ao
 * catálogo do PostgreSQL (`to_regclass`, não depende de permissão na tabela). O "sim" fica guardado para sempre (a
 * migration não volta); o "não", por 30 segundos, para a migration aplicada valer sem reiniciar o servidor.
 */

import { AppError } from '../../shared/errors/AppError.js';

/**
 * Recusa padronizada da manutenção (422, o mesmo código das recusas do lançamento da atividade).
 * @param {string} reason código estável da recusa
 * @param {string} mensagem frase para a pessoa (sem o "nada foi gravado", que entra aqui)
 * @param {Record<string, any>} [detalhes] `field` e o que ajudar a achar o problema
 */
export const manutencaoInvalida = (reason, mensagem, detalhes = {}) =>
  new AppError('PROCESSO_AREA_INVALIDO', `${mensagem}; nada foi gravado`, { details: { reason, ...detalhes } });

const NAO_VALE_POR_MS = 30_000;
/** @type {{ sim: boolean, ate: number } | null} */
let guardado = null;

/**
 * @param {{ $queryRaw: Function }} db cliente Prisma ou transação
 * @returns {Promise<boolean>}
 */
export const bancoTemManutencao = async (db) => {
  if (guardado && (guardado.sim || guardado.ate > Date.now())) return guardado.sim;
  const [linha] = /** @type {Array<{ ok: boolean }>} */ (await db.$queryRaw`SELECT to_regclass('public."ManutencaoBem"') IS NOT NULL AS ok`);
  const sim = linha?.ok === true;
  guardado = { sim, ate: Date.now() + NAO_VALE_POR_MS };
  return sim;
};

/**
 * Recusa clara (422) enquanto a migration não foi aplicada.
 * @param {{ $queryRaw: Function }} db
 * @param {string} [field] o campo da recusa (padrão `bem_id`)
 */
export const exigirManutencaoNoBanco = async (db, field = 'bem_id') => {
  if (!(await bancoTemManutencao(db))) {
    throw manutencaoInvalida(
      'manutencao_indisponivel',
      'a manutenção das máquinas e a correção do diário ainda não estão liberadas neste servidor (falta aplicar a atualização do banco)',
      { field } // o tratador de erros só mostra o `reason` quando há `field`
    );
  }
};

/** Só para os testes: esquece a resposta guardada. */
export const esquecerManutencaoNoBanco = () => {
  guardado = null;
};

/**
 * Só para os testes: fixa a resposta (ex.: `false` simula o banco antes da migration) até `esquecerManutencaoNoBanco`.
 * @param {boolean} sim
 */
export const fixarManutencaoNoBancoParaTeste = (sim) => {
  guardado = { sim, ate: Number.POSITIVE_INFINITY };
};

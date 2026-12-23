/**
 * O que saiu pelo diário das máquinas de um serviço, para entrar no custo da ATIVIDADE (D-PROD-608: "o custo fica na
 * linha do diário com o `servico_id`, isto é, na atividade").
 *
 * Tudo é lido na hora, do que já está gravado; nada é copiado nem gravado, e o custo da máquina não muda. Cada saída
 * conta uma vez só:
 *  - os insumos e a calda: as linhas em vigor de `DiarioMaquinaProduto` (a corrigida e a do registro excluído ficam de
 *    fora), com o valor da saída do estoque;
 *  - o combustível: o abastecimento único (`AbastecimentoBem`, D-PROD-760) em vigor ligado ao serviço. O diário não
 *    grava linha própria para ele; as linhas `abastecimento` que restam em `DiarioMaquinaProduto` são as de antes da
 *    D-PROD-760, que não têm par em `AbastecimentoBem`.
 *
 * Tudo entra no lançamento que identifica o serviço (`servico_id`): some com ele se ele for excluído.
 */

import { bancoTemManutencao } from '../manutencao/manutencaoBanco.js';
import { bancoTemMaquinasServico } from './maquinasServicoBanco.js';
import { dataPura } from './servicoComum.js';

/** @typedef {{ data: string|null, combustivel: boolean, valor: any }} SaidaDoDiario `valor` nulo: a saída está sem custo */

/**
 * Põe em cada lançamento lido (com `id`) as saídas do diário das máquinas dele, em `saidas_do_diario`. Antes da
 * migration das máquinas do serviço, nada. Muda os objetos recebidos.
 * @param {any} db cliente Prisma ou transação @param {string} cli @param {Array<Record<string, any>|null|undefined>} apontamentos
 */
export const completarComSaidasDoDiario = async (db, cli, apontamentos) => {
  const lista = /** @type {Array<Record<string, any>>} */ (apontamentos.filter(Boolean));
  if (!lista.length || !(await bancoTemMaquinasServico(db))) return;
  const servicos = { in: lista.map((a) => a.id) };
  const emVigor = (await bancoTemManutencao(db)) ? { excluido_em: null } : {};
  const linhas = await db.diarioMaquinaProduto.findMany({
    where: { cliente_id: cli, servico_id: servicos, ...emVigor, diario: { is: emVigor } },
    select: { servico_id: true, diario: { select: { tipo: true, data: true } }, movimento: { select: { valor_total: true } } },
  });
  const abastecimentos = await db.abastecimentoBem.findMany({
    where: { cliente_id: cli, servico_id: servicos, status: 'CONFIRMADO', versao_de_id: null },
    select: { servico_id: true, data_operacional: true, custo_total: true },
  });
  /** @type {Map<string, SaidaDoDiario[]>} */
  const porServico = new Map();
  const juntar = (/** @type {string} */ servicoId, /** @type {SaidaDoDiario} */ saida) => porServico.set(servicoId, [...(porServico.get(servicoId) ?? []), saida]);
  for (const l of linhas) juntar(l.servico_id, { data: dataPura(l.diario.data), combustivel: l.diario.tipo === 'abastecimento', valor: l.movimento?.valor_total ?? null });
  for (const a of abastecimentos) juntar(a.servico_id, { data: dataPura(a.data_operacional), combustivel: true, valor: a.custo_total ?? null });
  for (const a of lista) a.saidas_do_diario = porServico.get(a.id) ?? [];
};

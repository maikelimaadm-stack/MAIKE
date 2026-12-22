/**
 * D-PROD-700 — excluir a atividade que é um SERVIÇO de máquina.
 *
 * O registro do diário baixa estoque e soma custo na atividade, e só se corrige ou se exclui com a atividade em vigor.
 * Excluir a atividade por cima deixava essa baixa presa: o registro sumia com o serviço e ninguém mais conseguia
 * devolver o saldo. Agora:
 *  - com registro em vigor no diário, a exclusão é RECUSADA (422) e a frase diz o que fazer;
 *  - sem registro em vigor, as máquinas que ainda estavam no serviço SAEM dele na mesma transação;
 *  - D-PROD-760: o abastecimento da máquina não impede: ele é do Patrimônio, fica valendo e só deixa de mostrar a
 *    atividade; se a atividade voltar da lixeira, a ligação volta com ela;
 *  - a atividade com máquina ou conclusão sai de forma lógica (o histórico e as ligações ficam).
 *
 * Travas: o lançamento → as máquinas do serviço (a ordem de `maquinasServicoService`). Quem lança no diário trava a
 * máquina: ou o registro entra antes e a exclusão o vê, ou espera e encontra a máquina fora do serviço.
 */

import { agoraDoServidor } from '../rebanhoLedger/rebanhoLedgerTempo.js';
import { bancoTemManutencao } from '../manutencao/manutencaoBanco.js';
import { bancoTemMaquinasServico, maquinaServicoInvalido } from './maquinasServicoBanco.js';
import { servicoConcluidoEm } from './servicoComum.js';

/**
 * @param {any} tx @param {string} cli @param {string} servicoId o lançamento da atividade
 * @returns {Promise<{ ehServico: boolean, maquinasEncerradas: string[] }>} `ehServico`: há máquina ou conclusão ligada
 */
export const encerrarServicoAoExcluir = async (tx, cli, servicoId) => {
  if (!(await bancoTemMaquinasServico(tx))) return { ehServico: false, maquinasEncerradas: [] };
  await tx.$queryRaw`SELECT id FROM "ApontamentoAtividade" WHERE cliente_id = ${cli} AND id = ${servicoId} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM "MaquinaServico" WHERE cliente_id = ${cli} AND servico_id = ${servicoId} ORDER BY id FOR UPDATE`;
  const [maquinas, concluido] = [
    await tx.maquinaServico.findMany({ where: { cliente_id: cli, servico_id: servicoId }, select: { id: true, ativo: true }, orderBy: { id: 'asc' } }),
    await servicoConcluidoEm(tx, cli, servicoId),
  ];
  const registros = await tx.diarioMaquina.count({
    where: { cliente_id: cli, servico_id: servicoId, ...((await bancoTemManutencao(tx)) ? { excluido_em: null } : {}) },
  });
  if (registros > 0) {
    const quantos = registros === 1 ? '1 registro' : `${registros} registros`;
    throw maquinaServicoInvalido(
      concluido ? 'servico_concluido_com_diario' : 'servico_com_diario',
      concluido
        ? `esta atividade já foi concluída e tem ${quantos} no diário da máquina, então não pode ser excluída`
        : `esta atividade tem ${quantos} no diário da máquina: exclua primeiro o que está no diário e depois a atividade`,
      { field: 'id', registros }
    );
  }
  const maquinasEncerradas = maquinas.filter((/** @type {any} */ m) => m.ativo).map((/** @type {any} */ m) => m.id);
  if (maquinasEncerradas.length) {
    await tx.maquinaServico.updateMany({ where: { cliente_id: cli, id: { in: maquinasEncerradas }, ativo: true }, data: { ativo: false, saiu_em: agoraDoServidor() } });
  }
  return { ehServico: maquinas.length > 0 || Boolean(concluido), maquinasEncerradas };
};

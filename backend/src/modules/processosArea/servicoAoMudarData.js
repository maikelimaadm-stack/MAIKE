/**
 * Mudar a data da atividade que é um SERVIÇO de máquina. O serviço começa na data dela: o diário, o abastecimento e a
 * conclusão não podem ficar antes do começo. Se ficassem, nenhum deles poderia mais ser corrigido
 * (`data_antes_do_servico`). Então a data nova não passa do primeiro registro nem da conclusão.
 */

import { bancoTemManutencao } from '../manutencao/manutencaoBanco.js';
import { bancoTemMaquinasServico, maquinaServicoInvalido } from './maquinasServicoBanco.js';
import { dataPura, servicoConcluidoEm } from './servicoComum.js';

/**
 * @param {any} tx @param {string} cli @param {string} servicoId o lançamento da atividade
 * @param {string|null} de a data gravada @param {string} para a data pedida (`AAAA-MM-DD`)
 */
export const exigirDataAteOsRegistros = async (tx, cli, servicoId, de, para) => {
  if ((de && para <= de) || !(await bancoTemMaquinasServico(tx))) return;
  const ligado = { cliente_id: cli, servico_id: servicoId };
  const emVigor = (await bancoTemManutencao(tx)) ? { excluido_em: null } : {};
  const diario = await tx.diarioMaquina.findFirst({ where: { ...ligado, ...emVigor }, orderBy: { data: 'asc' }, select: { data: true } });
  const abastecimento = await tx.abastecimentoBem.findFirst({ where: { ...ligado, status: 'CONFIRMADO', versao_de_id: null }, orderBy: { data_operacional: 'asc' }, select: { data_operacional: true } });
  const conclusao = await servicoConcluidoEm(tx, cli, servicoId);
  /** @type {Array<[string|null, string, string]>} */
  const limites = [
    [dataPura(diario?.data), 'no diário da máquina', 'data_depois_do_diario'],
    [dataPura(abastecimento?.data_operacional), 'de abastecimento', 'data_depois_do_abastecimento'],
  ];
  const [primeiro] = limites.filter(([d]) => d).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  if (primeiro && para > String(primeiro[0])) {
    throw maquinaServicoInvalido(primeiro[2], `esta atividade já tem registro ${primeiro[1]} em ${primeiro[0]}: a data dela não pode ser depois disso`, { field: 'data', data: para, limite: primeiro[0] });
  }
  const fim = dataPura(conclusao?.data);
  if (fim && para > fim) {
    throw maquinaServicoInvalido('data_depois_da_conclusao', `esta atividade foi concluída em ${fim}: a data dela não pode ser depois disso`, { field: 'data', data: para, limite: fim });
  }
};

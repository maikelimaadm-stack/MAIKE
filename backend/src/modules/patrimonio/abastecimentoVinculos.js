/**
 * D-PROD-760 (abastecimento único) — o que o lançamento novo, igual ao do mapa, acha ou confere no servidor: o tanque da
 * máquina, a atividade em que ela estava, quem abasteceu, o setor, a área e o abastecimento parecido do mesmo dia.
 */

import { AppError } from '../../shared/errors/AppError.js';
import { arredondar, dec } from '../financeiro/decimalFinanceiro.js';
import { carregarServico, dataPura, servicoConcluidoEm, servicoEmVigor, validarOperador } from '../processosArea/servicoComum.js';
import { comoData } from './patrimonioComum.js';

/** Duas quantidades com até 5% de diferença, no mesmo dia, são "o mesmo abastecimento?". */
const PARECIDO = '0.05';

const TANQUE = Object.freeze({ id: true, bem_id: true, identificador: true, capacidade_litros: true, ativo: true, produtos: { select: { produto_id: true, ativo: true } } });

/** @param {string} field @param {string} reason @param {string} mensagem @param {Record<string, unknown>} [extra] */
const vinculoInvalido = (field, reason, mensagem, extra = {}) => new AppError('ABASTECIMENTO_VINCULO_INVALIDO', `${mensagem}; nada foi gravado`, { details: { field, reason, ...extra } });

/** O tanque escolhido no corpo (a regra de antes). @param {any} tx @param {string} cli @param {string} bemId @param {string} tanqueId */
export const tanqueEscolhido = (tx, cli, bemId, tanqueId) => tx.tanqueBem.findFirst({ where: { cliente_id: cli, id: tanqueId, bem_id: bemId }, select: TANQUE });

/**
 * O tanque que recebe o produto, sem perguntar: o ÚNICO tanque ativo que o aceita. Se nenhum aceita e a máquina tem um
 * tanque só, ainda sem nenhum produto marcado, é ele (`aceitar`: o aceite nasce ao gravar). Fora disso, nulo: o
 * abastecimento grava sem tanque e só não confere a capacidade. Um aceite desligado no cadastro nunca é religado aqui.
 * @param {any} tx @param {string} cli @param {string} bemId @param {string} produtoId
 * @param {string|null} [preferido] na correção, o tanque que o registro já tem
 * @returns {Promise<{ tanque: any, aceitar: boolean }>}
 */
export const acharTanque = async (tx, cli, bemId, produtoId, preferido = null) => {
  const tanques = await tx.tanqueBem.findMany({ where: { cliente_id: cli, bem_id: bemId, OR: [{ ativo: true }, { id: preferido ?? '' }] }, orderBy: [{ identificador: 'asc' }, { id: 'asc' }], select: TANQUE });
  const doRegistro = tanques.find((/** @type {any} */ t) => t.id === preferido && t.produtos.some((/** @type {any} */ p) => p.produto_id === produtoId));
  if (doRegistro) return { tanque: doRegistro, aceitar: false };
  const ativos = tanques.filter((/** @type {any} */ t) => t.ativo);
  const aceitam = ativos.filter((/** @type {any} */ t) => t.produtos.some((/** @type {any} */ p) => p.ativo && p.produto_id === produtoId));
  if (aceitam.length === 1) return { tanque: aceitam[0], aceitar: false };
  if (!aceitam.length && ativos.length === 1 && !ativos[0].produtos.length) return { tanque: ativos[0], aceitar: true };
  return { tanque: null, aceitar: false };
};

/**
 * Trava a máquina do serviço, ANTES da Empresa e do bem (a ordem do diário). Sem vínculo, nada.
 * @param {any} tx @param {string} cli @param {Array<string|null|undefined>} ids
 */
export const travarMaquinasServico = async (tx, cli, ids) => {
  const unicos = [...new Set(ids.filter(Boolean))].sort();
  if (unicos.length) await tx.$queryRaw`SELECT id FROM "MaquinaServico" WHERE cliente_id = ${cli} AND id = ANY(${unicos}::text[]) ORDER BY id FOR UPDATE`;
};

const SEM_LOCAL = Object.freeze({ setor_id: null, setor_nome: null, area_id: null, area_nome: null });

/** @param {any} tx @param {string} cli @param {string} empresaId @param {string} areaId */
const lerArea = (tx, cli, empresaId, areaId) =>
  tx.areaPastagem.findFirst({ where: { cliente_id: cli, empresa_id: empresaId, id: areaId }, select: { id: true, nome: true, setor: { select: { id: true, nome: true } } } });
/** @param {any} a */
const localDaArea = (a) => ({ setor_id: a.setor.id, setor_nome: a.setor.nome, area_id: a.id, area_nome: a.nome });

/**
 * Setor e área pedidos: a área traz o setor dela; com os dois, têm de ser do mesmo setor.
 * @param {any} tx @param {string} cli @param {string} empresaId @param {Record<string, any>} e
 */
const localPedido = async (tx, cli, empresaId, e) => {
  if (e.area_id) {
    const area = await lerArea(tx, cli, empresaId, e.area_id);
    if (!area) throw vinculoInvalido('area_id', 'area_inexistente', 'a área não foi encontrada nesta fazenda');
    if (e.setor_id && e.setor_id !== area.setor.id) throw vinculoInvalido('area_id', 'area_de_outro_setor', 'a área escolhida não é do setor escolhido');
    return localDaArea(area);
  }
  if (!e.setor_id) return SEM_LOCAL;
  const setor = await tx.setor.findFirst({ where: { cliente_id: cli, empresa_id: empresaId, id: e.setor_id }, select: { id: true, nome: true } });
  if (!setor) throw vinculoInvalido('setor_id', 'setor_inexistente', 'o setor não foi encontrado nesta fazenda');
  return { ...SEM_LOCAL, setor_id: setor.id, setor_nome: setor.nome };
};

/**
 * As colunas de vínculo do abastecimento, já conferidas: a atividade (a máquina dela é a do abastecimento, ainda está
 * nela, a atividade não foi concluída e já tinha começado), quem abasteceu (funcionário ativo da fazenda), o setor e a
 * área. A área da atividade manda: o setor e a área saem dela.
 * @param {any} tx @param {string} cli @param {string} empresaId @param {Record<string, any>} e a entrada normalizada
 * @param {{ maquina_servico_id?: string|null, responsavel_id?: string|null, responsavel_nome?: string|null }} [antes] na correção, o registro como está: a máquina que já saiu da
 *   atividade não impede corrigir o que ela já tinha
 */
export const resolverVinculos = async (tx, cli, empresaId, e, antes = {}) => {
  // Na correção, quem já estava no registro continua, mesmo se saiu da fazenda depois.
  const mesmo = Boolean(e.responsavel_id) && e.responsavel_id === antes.responsavel_id;
  const responsavel = e.responsavel_id && !mesmo ? await validarOperador(tx, cli, empresaId, e.responsavel_id, 'responsavel_id') : null;
  const comum = mesmo ? { responsavel_id: antes.responsavel_id, responsavel_nome: antes.responsavel_nome } : { responsavel_id: responsavel?.id ?? null, responsavel_nome: responsavel?.nome ?? null };
  if (!e.maquina_servico_id) return { ...comum, maquina_servico_id: null, servico_id: null, ...(await localPedido(tx, cli, empresaId, e)) };
  const ms = await tx.maquinaServico.findFirst({ where: { cliente_id: cli, empresa_id: empresaId, id: e.maquina_servico_id }, select: { id: true, servico_id: true, bem_id: true, ativo: true } });
  const campo = 'maquina_servico_id';
  if (!ms) throw vinculoInvalido(campo, 'maquina_servico_inexistente', 'a atividade desta máquina não foi encontrada');
  if (ms.bem_id !== e.bem_id) throw vinculoInvalido(campo, 'maquina_servico_de_outra_maquina', 'a atividade escolhida é de outra máquina');
  // Na correção, a atividade que o registro já tinha e foi excluída não manda mais: o setor e a área são os do corpo. A
  // ligação fica guardada, porque volta com a atividade se ela sair da lixeira (D-PROD-760).
  if (antes.maquina_servico_id === ms.id && !(await servicoEmVigor(tx, cli, ms.servico_id))) {
    return { ...comum, maquina_servico_id: ms.id, servico_id: ms.servico_id, ...(await localPedido(tx, cli, empresaId, e)) };
  }
  if (!ms.ativo && antes.maquina_servico_id !== ms.id) throw vinculoInvalido(campo, 'maquina_fora_do_servico', 'a máquina já saiu desta atividade');
  if (await servicoConcluidoEm(tx, cli, ms.servico_id)) throw vinculoInvalido(campo, 'servico_concluido', 'a atividade já foi concluída');
  const servico = await carregarServico(tx, cli, ms.servico_id, campo);
  const inicio = dataPura(servico.data);
  if (inicio && e.data_operacional < inicio) throw vinculoInvalido('data_operacional', 'data_antes_do_servico', `a data ${e.data_operacional} é antes do início da atividade (${inicio})`, { inicio });
  const doServico = servico.area_id ? await lerArea(tx, cli, empresaId, servico.area_id) : null;
  if (!doServico) return { ...comum, maquina_servico_id: ms.id, servico_id: ms.servico_id, ...(await localPedido(tx, cli, empresaId, e)) };
  const local = localDaArea(doServico);
  if (e.area_id && e.area_id !== local.area_id) throw vinculoInvalido('area_id', 'area_da_atividade', 'a área é a da atividade escolhida');
  if (e.setor_id && e.setor_id !== local.setor_id) throw vinculoInvalido('setor_id', 'setor_da_atividade', 'o setor é o da atividade escolhida');
  return { ...comum, maquina_servico_id: ms.id, servico_id: ms.servico_id, ...local };
};

/**
 * Um abastecimento em vigor da mesma máquina, no mesmo dia, com o mesmo produto e quantidade parecida.
 * @param {any} tx @param {string} cli @param {string} empresaId @param {Record<string, any>} e @param {string|null} excetoId
 */
export const abastecimentoParecido = (tx, cli, empresaId, e, excetoId) => {
  const q = dec(e.quantidade);
  const folga = q.times(PARECIDO);
  return tx.abastecimentoBem.findFirst({
    where: {
      cliente_id: cli, empresa_id: empresaId, bem_id: e.bem_id, produto_id: e.produto_id, status: 'CONFIRMADO', data_operacional: comoData(e.data_operacional),
      quantidade: { gte: arredondar(q.minus(folga), 4).toFixed(4), lte: arredondar(q.plus(folga), 4).toFixed(4) },
      ...(excetoId ? { NOT: { id: excetoId } } : {}),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true, numero: true, quantidade: true, unidade: true },
  });
};

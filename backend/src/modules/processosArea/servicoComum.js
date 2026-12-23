/**
 * Máquinas do serviço — o que as rotas novas usam em comum.
 *
 * SERVIÇO = a atividade em andamento num pasto, identificada pelo 1º lançamento dela (`servico_id` = id do
 * ApontamentoAtividade). O lançamento pode ser AVULSO (pasto e tipo no próprio lançamento; o "Sem áreas" tem centro de
 * custo e nenhum pasto) ou de uma ETAPA do planejamento (pasto do processo, tipo da etapa). A fazenda, o pasto e o tipo
 * saem SEMPRE do serviço gravado: nunca do corpo, da query ou de cabeçalho.
 */

import { AppError } from '../../shared/errors/AppError.js';
import { PAPEL_FUNCIONARIO, lerPapeis } from '../fornecedores/fornecedorDominio.js';
import { maquinaServicoInvalido } from './maquinasServicoBanco.js';

/** Naturezas do bem que trabalham no serviço e a do implemento (as mesmas do lançamento da atividade). */
export const NATUREZAS_MAQUINA_SERVICO = Object.freeze(['MAQUINA', 'VEICULO']);
export const NATUREZA_IMPLEMENTO_SERVICO = 'IMPLEMENTO';

/**
 * @typedef {{ id: string, empresa_id: string, data: Date, area_id: string|null, area_nome: string|null,
 *   tipo_atividade_id: string, tipo_atividade_nome: string }} Servico
 */

/** O serviço de outro tenant, excluído ou inexistente é "não encontrado" (sem oráculo). */
export const servicoNaoEncontrado = (field = 'servico_id') =>
  new AppError('APONTAMENTO_ATIVIDADE_NOT_FOUND', 'o serviço não foi encontrado', { details: { field, reason: 'servico_inexistente' } });

/**
 * Carrega o serviço (o 1º lançamento da atividade) do tenant. Devolve a fazenda, o pasto e o tipo dele.
 * @param {any} tx @param {string} cli @param {string} servicoId @param {string} [field]
 * @returns {Promise<Servico>}
 */
export const carregarServico = async (tx, cli, servicoId, field = 'servico_id') => {
  const a = await tx.apontamentoAtividade.findFirst({
    where: { cliente_id: cli, id: servicoId, excluido_em: null },
    select: {
      id: true,
      empresa_id: true,
      data: true,
      area_id: true,
      area_nome: true,
      tipo_atividade_id: true,
      tipo_atividade_nome: true,
      etapa: { select: { tipo_atividade_id: true, tipo_atividade_nome: true, processo: { select: { area_id: true, area_nome: true } } } },
    },
  });
  if (!a) throw servicoNaoEncontrado(field);
  const tipoId = a.tipo_atividade_id ?? a.etapa?.tipo_atividade_id ?? null;
  const tipoNome = a.tipo_atividade_nome ?? a.etapa?.tipo_atividade_nome ?? null;
  if (!tipoId || !tipoNome) throw servicoNaoEncontrado(field);
  return {
    id: a.id,
    empresa_id: a.empresa_id,
    data: a.data,
    area_id: a.area_id ?? a.etapa?.processo?.area_id ?? null,
    area_nome: a.area_nome ?? a.etapa?.processo?.area_nome ?? null,
    tipo_atividade_id: tipoId,
    tipo_atividade_nome: tipoNome,
  };
};

/**
 * O serviço já foi concluído? (as escritas nas máquinas e no diário param aqui).
 * @param {any} tx @param {string} cli @param {string} servicoId
 */
export const servicoConcluidoEm = async (tx, cli, servicoId) =>
  tx.servicoConcluido.findFirst({ where: { cliente_id: cli, servico_id: servicoId }, select: { id: true, data: true } });

/**
 * A atividade ainda está em vigor? (a excluída vai para a lixeira e pode voltar)
 * @param {any} tx @param {string} cli @param {string} servicoId @returns {Promise<boolean>}
 */
export const servicoEmVigor = async (tx, cli, servicoId) =>
  Boolean(await tx.apontamentoAtividade.findFirst({ where: { cliente_id: cli, id: servicoId, excluido_em: null }, select: { id: true } }));

/**
 * O operador é um parceiro com o papel Funcionário, ativo, da fazenda do serviço. Devolve o NOME do cadastro (o nome
 * que vem no corpo é só o que a tela mostrou; o gravado é o do cadastro).
 * @param {any} tx @param {string} cli @param {string} empresaId @param {string} operadorId @param {string} [field]
 * @returns {Promise<{ id: string, nome: string }>}
 */
export const validarOperador = async (tx, cli, empresaId, operadorId, field = 'operador_id') => {
  const p = await tx.fornecedor.findFirst({
    where: { cliente_id: cli, empresa_id: empresaId, id: operadorId },
    select: { id: true, nome: true, ativo: true, tipos: true },
  });
  if (!p) throw maquinaServicoInvalido('operador_inexistente', 'o operador não foi encontrado nesta fazenda', { field });
  if (!p.ativo) throw maquinaServicoInvalido('operador_inativo', 'o operador está inativo', { field });
  if (!lerPapeis(p.tipos).papeis.includes(PAPEL_FUNCIONARIO)) {
    throw maquinaServicoInvalido('operador_nao_funcionario', 'o operador precisa ter o papel Funcionário no cadastro de parceiros', { field });
  }
  return { id: p.id, nome: String(p.nome).trim().slice(0, 255) };
};

/**
 * Bem da fazenda do serviço, ativo, da natureza pedida (máquina/veículo ou implemento).
 * @param {any} tx @param {string} cli @param {string} empresaId @param {string} bemId
 * @param {'maquina'|'implemento'} papel @param {string} field
 */
export const validarBem = async (tx, cli, empresaId, bemId, papel, field) => {
  const bem = await tx.bemPatrimonial.findFirst({
    where: { cliente_id: cli, empresa_id: empresaId, id: bemId },
    select: { id: true, nome: true, codigo_frota: true, natureza: true, ativo: true, capacidade: true, capacidade_unidade: true },
  });
  const naturezaOk = bem && (papel === 'implemento' ? bem.natureza === NATUREZA_IMPLEMENTO_SERVICO : NATUREZAS_MAQUINA_SERVICO.includes(bem.natureza));
  if (!bem || !naturezaOk) {
    throw maquinaServicoInvalido(
      papel === 'implemento' ? 'implemento_invalido' : 'maquina_invalida',
      papel === 'implemento' ? 'o implemento não foi encontrado nesta fazenda' : 'a máquina não foi encontrada nesta fazenda',
      { field }
    );
  }
  if (!bem.ativo) {
    throw maquinaServicoInvalido(papel === 'implemento' ? 'implemento_inativo' : 'maquina_inativa', papel === 'implemento' ? 'o implemento está inativo' : 'a máquina está inativa', { field });
  }
  return bem;
};

/**
 * A capacidade do tanque da calda em litros: a do cadastro do implemento (capacidade + unidade L), em texto. Nulo sem
 * capacidade ou em KG.
 * @param {{ capacidade?: any, capacidade_unidade?: string|null } | null | undefined} bem
 */
export const capacidadeTanqueL = (bem) =>
  bem && bem.capacidade !== null && bem.capacidade !== undefined && bem.capacidade_unidade === 'L' ? Number(bem.capacidade).toFixed(4) : null;

/** `AAAA-MM-DD` de uma data pura do banco. @param {Date|null|undefined} d */
export const dataPura = (d) => (d ? d.toISOString().slice(0, 10) : null);

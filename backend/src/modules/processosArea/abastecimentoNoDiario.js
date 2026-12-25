/**
 * D-PROD-760 (abastecimento único) — o abastecimento no diário da máquina do serviço.
 *
 * O registro é um só: `AbastecimentoBem`, o mesmo do menu Abastecimentos, com a atividade preenchida. O diário lança,
 * mostra, corrige e exclui esse registro no formato de sempre dele (o app instalado não muda), e nunca baixa estoque por
 * conta própria. As linhas `abastecimento` que já existirem em `DiarioMaquina` continuam sendo lidas e corrigidas lá.
 *
 * O diário fala em litros: produto guardado em kg só entra pela conversão de litro do cadastro dele.
 */

import { randomUUID } from 'node:crypto';

import { extrasCrus } from '../../plataforma/porta/camposExtras.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { CASAS_QUANTIDADE, Dec } from '../financeiro/decimalFinanceiro.js';
import { hojeDaEmpresa } from '../rebanhoLedger/rebanhoLedgerTempo.js';
import { SELECT_CONVERSOES, resolverUnidade } from '../produtos/produtoUnidadesConversao.js';
import { corpoDoRegistro, corrigirNaTransacao } from '../patrimonio/abastecimentoCorrecao.js';
import { normalizarConfirmacao } from '../patrimonio/abastecimentoPlano.js';
import { cancelarAbastecimentoTravado, confirmarNaTransacao, travarAtividadeDoRegistro } from '../patrimonio/abastecimentoService.js';
import { unidadeEfetivaDoEstoque } from '../patrimonio/patrimonioDominio.js';
import { guardarNaLixeira } from '../lixeira/lixeiraGuardar.js';
import { linhasParaRefazer, nomeNaLixeira } from './dadosParaLixeira.js';
import { maquinaServicoInvalido } from './maquinasServicoBanco.js';
import { dataPura, servicoConcluidoEm } from './servicoComum.js';

const MOTIVO_EXCLUSAO = 'Excluído no diário da máquina';

/** @param {any} v @param {number} [casas] */
const texto = (v, casas = CASAS_QUANTIDADE) => (v === null || v === undefined ? null : new Dec(v.toString()).toFixed(casas));

const INCLUIR = Object.freeze({
  produto: { select: { nome_produto: true } },
  criadoPor: { select: { nome: true, login: true, excluido_em: true } },
});

/** O abastecimento no formato do registro do diário (`comoDiarioPublico`). @param {any} r */
const comoRegistroDoDiario = (r) => ({
  id: r.id,
  empresa_id: r.empresa_id,
  maquina_servico_id: r.maquina_servico_id,
  servico_id: r.servico_id,
  bem_id: r.bem_id,
  tipo: 'abastecimento',
  data: dataPura(r.data_operacional),
  hora_inicio: null,
  hora_fim: null,
  operador_id: r.responsavel_id,
  operador_nome: r.responsavel_nome,
  implemento_bem_id: null,
  motivo_troca_implemento: null,
  horimetro_inicial: null,
  horimetro_final: null,
  horas_deslocamento: null,
  area_feita: null,
  parou: false,
  motivo_parada: null,
  observacao: r.observacao ?? null,
  volume_l: null,
  litros: r.unidade === 'L' ? texto(r.quantidade) : null,
  destino_implemento_id: null,
  motivo: null,
  origem_servico_id: null,
  leitura: texto(r.medidor_leitura),
  tipo_manutencao: null,
  descricao: null,
  horas_parada: null,
  custo: null,
  operation_id: r.operation_id,
  usuario_id: r.criado_por_usuario_id,
  usuario_nome: r.criadoPor?.excluido_em ? 'Usuário removido' : r.criadoPor?.nome ?? r.criadoPor?.login ?? null,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
  produtos: [
    {
      produto_id: r.produto_id,
      produto_nome: r.produto?.nome_produto ?? null,
      local_estoque_id: r.local_estoque_id,
      unidade: r.unidade,
      quantidade: texto(r.quantidade),
      quantidade_estoque: texto(r.quantidade),
      custo: texto(r.custo_total, 2),
    },
  ],
});

/** @param {any} db @param {string} cli @param {string} id */
const lerRegistro = async (db, cli, id) => comoRegistroDoDiario(await db.abastecimentoBem.findFirst({ where: { cliente_id: cli, id }, include: INCLUIR }));

/**
 * Os abastecimentos em vigor ligados a atividades, no formato do diário.
 * @param {any} db @param {string} cli @param {string} empresaId @param {{ maquina_servico_id?: string, servico_id?: string }} filtros
 */
export const abastecimentosDoDiario = async (db, cli, empresaId, filtros) =>
  (
    await db.abastecimentoBem.findMany({
      where: {
        cliente_id: cli, empresa_id: empresaId, status: 'CONFIRMADO', versao_de_id: null, maquinaServico: { is: { servico: { is: { excluido_em: null } } } },
        ...(filtros.maquina_servico_id ? { maquina_servico_id: String(filtros.maquina_servico_id) } : {}),
        ...(filtros.servico_id ? { servico_id: String(filtros.servico_id) } : {}),
      },
      include: INCLUIR,
    })
  ).map(comoRegistroDoDiario);

/** Do mais novo para o mais antigo, como a lista do diário. @param {any} a @param {any} b */
export const porDataDecrescente = (a, b) => String(b.data).localeCompare(String(a.data)) || String(b.createdAt).localeCompare(String(a.createdAt));

/**
 * Os litros digitados na unidade de estoque do produto.
 * @param {any} tx @param {string} cli @param {string} empresaId @param {string} produtoId @param {string} litros
 */
const quantidadeDoEstoque = async (tx, cli, empresaId, produtoId, litros) => {
  const p = await tx.produto.findFirst({ where: { cliente_id: cli, empresa_id: empresaId, id: produtoId }, include: { unidadesConversao: SELECT_CONVERSOES } });
  if (!p || unidadeEfetivaDoEstoque(p.unidade_principal_estoque) === 'L') return new Dec(litros).toFixed(CASAS_QUANTIDADE);
  return resolverUnidade(p, 'L', { uso: 'venda', erro: (reason, mensagem) => maquinaServicoInvalido(reason, mensagem, { field: 'produto_id' }) }).quantidadeEstoque(litros).toFixed(CASAS_QUANTIDADE);
};

/** O id é de um abastecimento único ligado a uma atividade? @param {any} db @param {string} cli @param {string} id */
export const ehAbastecimentoDoDiario = async (db, cli, id) =>
  Boolean(await db.abastecimentoBem.findFirst({ where: { cliente_id: cli, id, status: 'CONFIRMADO', versao_de_id: null, NOT: { maquina_servico_id: null } }, select: { id: true } }));

/**
 * O lançamento do diário com o tipo abastecimento, já conferido por `lancarDiario`, gravado no registro único.
 * @param {any} tx @param {any} contexto @param {string} cli @param {{ id: string, empresa_id: string, bem_id: string }} ms @param {Record<string, any>} e o corpo do diário
 */
export const lancarNoDiario = async (tx, contexto, cli, ms, e) => {
  const semLeitura = e.leitura === undefined || e.leitura === null || e.leitura === '';
  const entrada = normalizarConfirmacao({
    empresa_id: ms.empresa_id,
    bem_id: ms.bem_id,
    maquina_servico_id: ms.id,
    responsavel_id: e.operador_id,
    produto_id: e.produto_id,
    local_estoque_id: e.local_estoque_id,
    data_operacional: e.data,
    quantidade: await quantidadeDoEstoque(tx, cli, ms.empresa_id, e.produto_id, String(e.litros)),
    medidor_leitura: semLeitura ? null : new Dec(String(e.leitura)).toFixed(CASAS_QUANTIDADE),
    tanque_cheio: false,
    observacao: typeof e.observacao === 'string' && e.observacao.trim() ? e.observacao : null,
    operation_id: String(e.operation_id),
    // O diário nunca perguntou estas: a leitura é opcional, o salto já foi conferido e o parecido não barra.
    sem_leitura: semLeitura,
    confirmar_salto: true,
    confirmar_repetido: true,
  });
  const { id } = await confirmarNaTransacao(tx, contexto, entrada);
  return lerRegistro(tx, cli, id);
};

const CONCLUIDO = 'o serviço já foi concluído: o registro não pode mais ser corrigido nem excluído';
/** A recusa do diário para o serviço concluído (a mesma dos outros registros dele). @param {any} tx @param {string} cli @param {string} servicoId */
const exigirServicoAberto = async (tx, cli, servicoId) => {
  if (await servicoConcluidoEm(tx, cli, servicoId)) throw maquinaServicoInvalido('servico_concluido', CONCLUIDO, { field: 'id' });
};

/**
 * Corrige pelo diário: os campos do diário viram os do abastecimento e a correção é a do próprio registro.
 * @param {any} tx @param {any} contexto @param {string} id @param {Record<string, any>} e o corpo do PATCH do diário
 */
export const corrigirNoDiario = async (tx, contexto, id, e) => {
  const cli = exigirAuthContext(contexto?.auth).clienteId;
  if (e.tipo !== undefined && e.tipo !== 'abastecimento') throw maquinaServicoInvalido('tipo_nao_muda', 'o tipo do registro não muda na correção: exclua e lance de novo', { field: 'tipo' });
  const r = await tx.abastecimentoBem.findFirst({ where: { cliente_id: cli, id }, include: { maquinaServico: { select: { servico: { select: { data: true } } } } } });
  await exigirServicoAberto(tx, cli, r.servico_id);
  const litros = e.litros ?? (r.unidade === 'L' ? texto(r.quantidade) : null);
  if (e.litros !== undefined && !(litros !== null && new Dec(litros).gt(0))) throw maquinaServicoInvalido('litros_obrigatorio', 'o abastecimento precisa dos litros (maior que zero)', { field: 'litros' });
  if (e.produto_id === null) throw maquinaServicoInvalido('combustivel_obrigatorio', 'o abastecimento precisa do combustível', { field: 'produto_id' });
  if (e.local_estoque_id === null) throw maquinaServicoInvalido('local_estoque_obrigatorio', 'o abastecimento precisa do depósito de onde sai o combustível', { field: 'local_estoque_id' });
  const inicio = dataPura(r.maquinaServico?.servico?.data);
  if (e.data && inicio && e.data < inicio) throw maquinaServicoInvalido('data_antes_do_servico', `a data ${e.data} é antes do início do serviço (${inicio})`, { field: 'data', data: e.data, inicio });
  const produtoId = e.produto_id ?? r.produto_id;
  const mudaQuantidade = litros !== null && (e.litros !== undefined || produtoId !== r.produto_id);
  await corrigirNaTransacao(tx, contexto, id, {
    operationId: e.operation_id ? String(e.operation_id) : randomUUID(),
    mudancas: {
      ...(e.data !== undefined ? { data_operacional: e.data } : {}),
      ...(e.produto_id !== undefined ? { produto_id: e.produto_id } : {}),
      ...(e.local_estoque_id !== undefined ? { local_estoque_id: e.local_estoque_id } : {}),
      ...(mudaQuantidade ? { quantidade: await quantidadeDoEstoque(tx, cli, r.empresa_id, produtoId, String(litros)) } : {}),
      ...(e.leitura !== undefined ? { medidor_leitura: e.leitura === null ? null : new Dec(String(e.leitura)).toFixed(CASAS_QUANTIDADE), sem_leitura: e.leitura === null } : {}),
      ...(e.operador_id !== undefined ? { responsavel_id: e.operador_id } : {}),
      ...(e.observacao !== undefined ? { observacao: typeof e.observacao === 'string' && e.observacao.trim() ? e.observacao : null } : {}),
      confirmar_salto: e.confirmar_salto === true,
      confirmar_repetido: true,
    },
  });
  return lerRegistro(tx, cli, id);
};

/**
 * Exclui pelo diário: vai para a lixeira e o abastecimento é cancelado, com o combustível de volta ao depósito.
 * @param {any} tx @param {any} contexto @param {string} id
 */
export const excluirNoDiario = async (tx, contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const base = await tx.abastecimentoBem.findFirst({ where: { cliente_id: cli, id }, select: { empresa_id: true, bem_id: true, servico_id: true } });
  await exigirServicoAberto(tx, cli, base.servico_id);
  await travarAtividadeDoRegistro(tx, cli, id);
  const { hoje } = await hojeDaEmpresa(tx, cli, base.empresa_id);
  await tx.$queryRaw`SELECT id FROM "BemPatrimonial" WHERE cliente_id = ${cli} AND id = ${base.bem_id} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM "AbastecimentoBem" WHERE cliente_id = ${cli} AND id = ${id} FOR UPDATE`;
  const antes = await tx.abastecimentoBem.findFirst({ where: { cliente_id: cli, id } });
  if (antes.status !== 'CONFIRMADO') return { ok: true };
  const mais = await tx.abastecimentoBem.findFirst({ where: { cliente_id: cli, id }, select: { produto: { select: { nome_produto: true } }, bem: { select: { nome: true } }, maquinaServico: { select: { tipo_atividade_nome: true, area_nome: true } } } });
  const { linhas, saidas } = await linhasParaRefazer(tx, cli, [{ ...antes, quantidade_estoque: antes.quantidade, produto: mais.produto }]);
  // D-PROD-875: o diário não mostra os campos criados no MAK Studio, mas eles vão e voltam com o registro.
  const extras = await extrasCrus(tx, 'abastecimento', { clienteId: cli, id });
  await guardarNaLixeira(contexto, tx, {
    entidade: 'AbastecimentoBem',
    id,
    nome: nomeNaLixeira(['Abastecimento', mais.bem.nome, mais.maquinaServico?.tipo_atividade_nome, mais.maquinaServico?.area_nome], antes.data_operacional),
    empresaId: antes.empresa_id,
    dados: { corpo: { ...corpoDoRegistro(antes), ...(linhas[0].lotes ? { lotes: linhas[0].lotes } : {}) }, original: { usuario_id: antes.criado_por_usuario_id, createdAt: antes.createdAt, saidas } },
    ...(extras ? { copias: { extras } } : {}),
  });
  await cancelarAbastecimentoTravado(tx, contexto, { cli, empresaId: antes.empresa_id, antes, hoje, motivo: MOTIVO_EXCLUSAO, usuarioId: auth.usuarioId ?? null, extraAuditoria: { excluido_no_diario: true } });
  return { ok: true };
};

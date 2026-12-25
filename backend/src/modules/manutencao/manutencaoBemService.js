/**
 * D-PROD-644 — a MANUTENÇÃO do bem (máquina, veículo ou implemento): preventiva ou corretiva, com as peças e os
 * produtos que saem do estoque, a oficina (parceiro), a mão de obra e o terceiro, as horas paradas e a leitura do
 * medidor na unidade do CADASTRO do bem (h, km…; o tipo e a unidade do medidor são copiados junto).
 *
 * - ABERTA = a máquina está em manutenção (a entrada dela num serviço recebe um aviso, sem bloquear); CONCLUIDA com a
 *   data de conclusão (`POST …/concluir`). A manutenção pode vir de dentro de um serviço (`maquina_servico_id`,
 *   opcional; o serviço é copiado dele), mas fica no BEM: o histórico da máquina junta as manutenções e o diário.
 * - As peças baixam o estoque pelo MESMO motor do diário e do lançamento da atividade (saída do processo, origem
 *   `processo_area`, o movimento diz "Manutenção: <bem>"). O custo é da MÁQUINA, não da atividade.
 * - Sem estorno visível: corrigir edita o PRÓPRIO registro (o estoque é ajustado por dentro, como no avulso); excluir é
 *   lógico (`excluido_em`, quem excluiu); quem alterou fica na auditoria. A linha nunca é apagada.
 * - O POST é idempotente por `operation_id` (o recibo e a coluna única por cliente); o PATCH que troca as peças também.
 * - A manutenção que cumpre um plano (`plano_id`, só a preventiva) reprograma o plano.
 * - Travas: a própria manutenção (FOR UPDATE, na correção, na conclusão e na exclusão) → Empresa (FOR SHARE, em
 *   hojeDaEmpresa) → o bem (FOR UPDATE, com leitura do medidor; D-PROD-702) → o estoque (helpers da E1).
 */

import { TIPO_MANUTENCAO_LANCAR } from './tiposDaManutencao.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError, processoAreaInvalido } from '../../shared/errors/AppError.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { executarComIdempotencia, fingerprintDePayload } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { MENSAGEM_CONFLITO_IDEMPOTENTE, TRANSACAO_LONGA, emTransacao } from '../../shared/prisma/transacaoConcorrente.js';
import { CASAS_QUANTIDADE, Dec, paraBanco as decimalParaBanco } from '../financeiro/decimalFinanceiro.js';
import { numerarMovimentos } from '../estoqueFisico/estoqueFisicoMotor.js';
import { hojeDaEmpresa } from '../rebanhoLedger/rebanhoLedgerTempo.js';
import { exigirEmpresaDoTenant } from '../gestao/gestaoComum.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { buscarNomeDoUsuario } from '../processosArea/processoAreaRepository.js';
import { linhasPedidas, prepararEstoque } from '../processosArea/apontamentoAtividadeService.js';
import { ehContador, maiorPonto, menorPonto, pontoDoCadastro, pontosVizinhos } from '../patrimonio/abastecimentoMedidor.js';
import { bancoTemManutencao, exigirManutencaoNoBanco, manutencaoInvalida } from './manutencaoBanco.js';
import { carregarBemDaManutencao, dataPura, informado, paraData, reprogramarPlano, textoDecimal, textoOuNulo } from './planoManutencaoService.js';
import { baixarLinhas, devolverLinhas, devolverNaExclusao, exigirNadaDepois } from './saidaEstoqueRegistro.js';
import { exigirVersaoEsperada, separarVersaoEsperada } from '../../shared/sincronizacao/versaoDoRegistro.js';
import { guardarNaLixeira } from '../lixeira/lixeiraGuardar.js';
import { linhasParaRefazer, nomeNaLixeira } from '../processosArea/dadosParaLixeira.js';
import { VALOR_ATE_4_CASAS, exigirCasasDaMoeda, textoDinheiro } from '../../shared/casasDaMoeda.js';

export const TIPO_MANUTENCAO_CORRIGIR = 'manutencao_bem_corrigir';
export const TIPOS_MANUTENCAO = Object.freeze(['PREVENTIVA', 'CORRETIVA']);
export const SITUACOES_MANUTENCAO = Object.freeze(['ABERTA', 'CONCLUIDA']);
const CASAS_VALOR = 2;
const CAMPOS_VALOR = Object.freeze(['valor_mao_de_obra', 'valor_terceiro']);

/** A manutenção de outro tenant, excluída ou inexistente é "não encontrada" (sem oráculo). */
const manutencaoNaoEncontrada = () =>
  new AppError('APONTAMENTO_ATIVIDADE_NOT_FOUND', 'a manutenção não foi encontrada', { details: { field: 'id', reason: 'manutencao_inexistente' } });

/** O "processo" e a "etapa" que os helpers do estoque esperam: a fazenda e o nome do bem; a etapa pede produto. */
const shimDoEstoque = (/** @type {string} */ empresaId, /** @type {string} */ bemNome) => ({
  processo: { id: null, empresa_id: empresaId, area_nome: bemNome, modelo_processo_nome: null, avulso: true },
  etapa: { id: null, ordem: null, tipo_atividade_nome: 'Manutenção', tipoAtividade: { pede_produto: true } },
});

export const SELECAO_MANUTENCAO = Object.freeze({
  id: true,
  empresa_id: true,
  bem_id: true,
  tipo: true,
  descricao: true,
  data: true,
  situacao: true,
  data_conclusao: true,
  leitura: true,
  medidor_tipo: true,
  medidor_unidade: true,
  oficina_id: true,
  responsavel_usuario_id: true,
  valor_mao_de_obra: true,
  valor_terceiro: true,
  horas_parada: true,
  maquina_servico_id: true,
  servico_id: true,
  plano_id: true,
  observacao: true,
  operation_id: true,
  usuario_id: true,
  usuario_nome: true,
  excluido_em: true,
  createdAt: true,
  updatedAt: true,
  bem: { select: { nome: true } },
  oficina: { select: { nome: true } },
  responsavel: { select: { nome: true } },
  plano: { select: { nome: true } },
  itens: {
    where: { excluido_em: null },
    orderBy: { ordem: /** @type {const} */ ('asc') },
    select: {
      id: true,
      ordem: true,
      produto_id: true,
      local_estoque_id: true,
      unidade: true,
      quantidade: true,
      quantidade_estoque: true,
      movimentacao_estoque_id: true,
      produto: { select: { nome_produto: true } },
      local: { select: { nome: true } },
      movimento: { select: { valor_total: true } },
    },
  },
});

/**
 * A manutenção no formato da API: decimais em texto, datas `AAAA-MM-DD`, as peças com o custo da saída e as somas (o
 * gancho das rotas tira os valores de quem não vê custo).
 * @param {Record<string, any>} m
 */
export const comoManutencaoPublica = (m) => {
  const itens = (m.itens ?? []).map((/** @type {Record<string, any>} */ i) => ({
    produto_id: i.produto_id,
    produto_nome: i.produto?.nome_produto ?? null,
    local_estoque_id: i.local_estoque_id,
    local_estoque_nome: i.local?.nome ?? null,
    unidade: i.unidade,
    quantidade: textoDecimal(i.quantidade),
    quantidade_estoque: textoDecimal(i.quantidade_estoque),
    custo: textoDecimal(i.movimento?.valor_total, CASAS_VALOR),
  }));
  const somar = (/** @type {Array<string|null>} */ valores) => valores.reduce((t, v) => (v === null ? t : t.plus(new Dec(v))), new Dec(0));
  const custoPecas = somar(itens.map((/** @type {any} */ i) => i.custo));
  const maoDeObra = textoDinheiro(m.valor_mao_de_obra); // D-PROD-679
  const terceiro = textoDinheiro(m.valor_terceiro);
  return {
    id: m.id,
    empresa_id: m.empresa_id,
    bem_id: m.bem_id,
    bem_nome: m.bem?.nome ?? null,
    tipo: m.tipo,
    descricao: m.descricao,
    data: dataPura(m.data),
    situacao: m.situacao,
    data_conclusao: dataPura(m.data_conclusao),
    leitura: textoDecimal(m.leitura),
    medidor_tipo: m.medidor_tipo ?? null,
    medidor_unidade: m.medidor_unidade ?? null,
    oficina_id: m.oficina_id ?? null,
    oficina_nome: m.oficina?.nome ?? null,
    responsavel_usuario_id: m.responsavel_usuario_id ?? null,
    responsavel_nome: m.responsavel?.nome ?? null,
    valor_mao_de_obra: maoDeObra,
    valor_terceiro: terceiro,
    horas_parada: textoDecimal(m.horas_parada),
    maquina_servico_id: m.maquina_servico_id ?? null,
    servico_id: m.servico_id ?? null,
    plano_id: m.plano_id ?? null,
    plano_nome: m.plano?.nome ?? null,
    observacao: m.observacao ?? null,
    operation_id: m.operation_id,
    usuario_id: m.usuario_id,
    usuario_nome: m.usuario_nome,
    createdAt: m.createdAt instanceof Date ? m.createdAt.toISOString() : m.createdAt,
    updatedAt: m.updatedAt instanceof Date ? m.updatedAt.toISOString() : m.updatedAt,
    itens,
    custo_pecas: custoPecas.toFixed(CASAS_VALOR),
    custo_total: textoDinheiro(somar([custoPecas.toFixed(CASAS_VALOR), maoDeObra, terceiro])),
  };
};

/** @param {any} tx @param {string} cli @param {string} id */
const buscarManutencao = (tx, cli, id) => tx.manutencaoBem.findFirst({ where: { cliente_id: cli, id }, select: SELECAO_MANUTENCAO });

/** Trava a manutenção (FOR UPDATE): correção, conclusão e exclusão de um mesmo registro são uma de cada vez. */
const travarManutencao = (/** @type {any} */ tx, /** @type {string} */ cli, /** @type {string} */ id) =>
  tx.$queryRaw`SELECT id FROM "ManutencaoBem" WHERE cliente_id = ${cli} AND id = ${id} FOR UPDATE`;

/** Os estornos internos já gravados nas peças desta manutenção (nunca contam como "depois" de uma peça em vigor). */
const estornosDaManutencao = async (/** @type {any} */ tx, /** @type {string} */ cli, /** @type {string} */ id) =>
  (
    await tx.manutencaoBemItem.findMany({ where: { cliente_id: cli, manutencao_id: id, NOT: { movimentacao_estorno_id: null } }, select: { movimentacao_estorno_id: true } })
  ).map((/** @type {any} */ l) => /** @type {string} */ (l.movimentacao_estorno_id));

/** Marca a peça devolvida (estorno interno) como fora de vigor. */
const marcarItemDevolvido = (/** @type {any} */ tx, /** @type {string} */ cli) => async (/** @type {string} */ itemId, /** @type {string} */ estornoId) => {
  await tx.manutencaoBemItem.update({
    where: { cliente_id_id: { cliente_id: cli, id: itemId } },
    data: { movimentacao_estorno_id: estornoId, excluido_em: new Date() },
    select: { id: true },
  });
};

/**
 * As conferências que não dependem do banco.
 * @param {Record<string, any>} e o corpo (ou o registro junto com a correção)
 */
const conferirCorpo = (e) => {
  if (!TIPOS_MANUTENCAO.includes(String(e.tipo))) throw manutencaoInvalida('tipo_invalido', `o tipo da manutenção deve ser ${TIPOS_MANUTENCAO.join(' ou ')}`, { field: 'tipo' });
  if (!textoOuNulo(e.descricao, 2000)) throw manutencaoInvalida('descricao_obrigatoria', 'diga o que foi feito na manutenção', { field: 'descricao' });
  for (const campo of CAMPOS_VALOR) {
    // D-PROD-679: até 4 casas aqui; as casas da moeda da empresa são conferidas na transação (`exigirCasasDaMoeda`).
    if (informado(e[campo]) && !VALOR_ATE_4_CASAS.test(String(e[campo]))) {
      throw manutencaoInvalida('valor_invalido', `o campo ${campo} tem no máximo 4 casas decimais`, { field: campo });
    }
  }
  if (informado(e.plano_id) && e.tipo !== 'PREVENTIVA') throw manutencaoInvalida('plano_so_preventiva', 'só a manutenção preventiva cumpre um plano', { field: 'plano_id' });
  if (informado(e.data_conclusao) && String(e.data_conclusao) < String(e.data)) {
    throw manutencaoInvalida('conclusao_antes_da_data', 'a data de conclusão não pode ser antes da data da manutenção', { field: 'data_conclusao' });
  }
};

/**
 * As datas contra o hoje da fazenda.
 * @param {string} hoje @param {Record<string, any>} e
 */
const conferirDatas = (hoje, e) => {
  if (String(e.data) > hoje) throw manutencaoInvalida('data_futura', `a data ${e.data} é depois de hoje (${hoje}) na fazenda`, { field: 'data', hoje });
  if (informado(e.data_conclusao) && String(e.data_conclusao) > hoje) {
    throw manutencaoInvalida('data_futura', `a data de conclusão ${e.data_conclusao} é depois de hoje (${hoje}) na fazenda`, { field: 'data_conclusao', hoje });
  }
};

/**
 * A leitura do medidor só com medidor contador no cadastro do bem; o tipo e a unidade são os do cadastro.
 * @param {Record<string, any>} bem @param {unknown} leitura
 */
const medidorDaLeitura = (bem, leitura) => {
  if (!informado(leitura)) return { leitura: null, medidor_tipo: null, medidor_unidade: null };
  if (!ehContador(bem.medidor_tipo)) {
    throw manutencaoInvalida('bem_sem_medidor', 'a máquina não tem medidor no cadastro (horímetro, odômetro ou ciclos)', { field: 'leitura' });
  }
  return { leitura: String(leitura), medidor_tipo: bem.medidor_tipo, medidor_unidade: bem.medidor_unidade ?? null };
};

/**
 * D-PROD-702 — a leitura da manutenção contra a série do medidor do bem: nem abaixo da maior de um dia anterior à data
 * dela, nem acima da menor de um dia depois da conclusão (ou da data, sem conclusão). As do mesmo dia não barram, como
 * no diário da máquina: não se sabe o que veio primeiro, e o lançamento feito sem internet chega fora de ordem. O bem
 * fica travado (FOR UPDATE), como no abastecimento, para as leituras lidas valerem até o fim.
 * @param {any} tx @param {string} cli @param {string} empresaId @param {string} bemId
 * @param {{ leitura: any, medidor_tipo: string|null }} medidor o que vai ser gravado
 * @param {{ data: string, conclusao: string|null, manutencaoId?: string }} quando
 */
const conferirSerieDoMedidor = async (tx, cli, empresaId, bemId, medidor, { data, conclusao, manutencaoId }) => {
  if (medidor.leitura === null || !medidor.medidor_tipo) return;
  const tipo = medidor.medidor_tipo;
  await tx.$queryRaw`SELECT id FROM "BemPatrimonial" WHERE cliente_id = ${cli} AND empresa_id = ${empresaId} AND id = ${bemId} FOR UPDATE`;
  const bem = await tx.bemPatrimonial.findFirst({ where: { cliente_id: cli, id: bemId }, select: { medidor_tipo: true, medidor_leitura_atual: true, medidor_data_leitura: true } });
  // O cadastro só fala do medidor que o bem tem hoje.
  const cadastro = bem?.medidor_tipo === tipo ? pontoDoCadastro(bem) : null;
  const fim = conclusao ?? data;
  const vespera = /** @type {string} */ (dataPura(new Date(paraData(data).getTime() - 86_400_000)));
  const opcoes = { excetoManutencao: manutencaoId ? [manutencaoId] : [] };
  const [antes, depois] = await Promise.all([pontosVizinhos(tx, cli, bemId, tipo, vespera, opcoes), pontosVizinhos(tx, cli, bemId, tipo, fim, opcoes)]);
  const anterior = maiorPonto(cadastro && cadastro.data < data ? cadastro : null, antes.anterior);
  const posterior = menorPonto(cadastro && cadastro.data > fim ? cadastro : null, depois.posterior);
  const leitura = new Dec(medidor.leitura.toString());
  if (anterior && leitura.lt(new Dec(anterior.leitura))) {
    throw manutencaoInvalida('leitura_menor_que_anterior', `a leitura (${leitura.toFixed()}) é menor que a de ${anterior.data} (${new Dec(anterior.leitura).toFixed()}): confira o número`, {
      field: 'leitura',
      leitura_anterior: anterior.leitura,
      data_anterior: anterior.data,
      origem_anterior: anterior.origem,
    });
  }
  if (posterior && leitura.gt(new Dec(posterior.leitura))) {
    throw manutencaoInvalida('leitura_passa_posterior', `a leitura (${leitura.toFixed()}) passa da de ${posterior.data} (${new Dec(posterior.leitura).toFixed()}): confira o número`, {
      field: 'leitura',
      leitura_posterior: posterior.leitura,
      data_posterior: posterior.data,
      origem_posterior: posterior.origem,
    });
  }
};

/**
 * A oficina (parceiro da fazenda, ativo) e o plano (do mesmo bem, ativo), quando vêm.
 * @param {any} tx @param {string} cli @param {string} empresaId @param {string} bemId @param {Record<string, any>} e
 */
const conferirOficinaEPlano = async (tx, cli, empresaId, bemId, e) => {
  if (informado(e.oficina_id)) {
    const o = await tx.fornecedor.findFirst({ where: { cliente_id: cli, empresa_id: empresaId, id: String(e.oficina_id) }, select: { id: true, ativo: true } });
    if (!o) throw manutencaoInvalida('oficina_inexistente', 'a oficina não foi encontrada nesta fazenda', { field: 'oficina_id' });
    if (!o.ativo) throw manutencaoInvalida('oficina_inativa', 'a oficina está inativa', { field: 'oficina_id' });
  }
  if (informado(e.plano_id)) {
    const p = await tx.planoManutencaoBem.findFirst({ where: { cliente_id: cli, id: String(e.plano_id) }, select: { id: true, bem_id: true, ativo: true } });
    if (!p || !p.ativo || p.bem_id !== bemId) throw manutencaoInvalida('plano_invalido', 'o plano não é desta máquina ou está desligado', { field: 'plano_id' });
  }
};

/**
 * D-PROD-870 — quem fica responsável: um usuário da mesma conta (de outra é "não encontrado", sem oráculo) e ativo. O
 * que já estava gravado continua valendo depois de inativado, também na volta da lixeira.
 * @param {any} tx @param {string} cli @param {unknown} id @param {unknown} jaEra
 */
const conferirResponsavel = async (tx, cli, id, jaEra) => {
  if (!informado(id)) return;
  const u = await tx.usuario.findFirst({ where: { cliente_id: cli, id: String(id) }, select: { ativo: true } });
  if (!u) throw manutencaoInvalida('responsavel_inexistente', 'o responsável não foi encontrado', { field: 'responsavel_usuario_id' });
  if (!u.ativo && id !== jaEra) throw manutencaoInvalida('responsavel_inativo', 'o responsável está inativo', { field: 'responsavel_usuario_id' });
};

/** O nome de quem grava. @param {any} tx @param {string} cli @param {any} auth */
const nomeDoUsuario = async (tx, cli, auth) => {
  const usuario = await buscarNomeDoUsuario(tx, cli, auth.usuarioId);
  return String(usuario?.nome || usuario?.login || auth.login || auth.usuarioId).trim().slice(0, 255);
};

/** O retrato para a auditoria (antes/depois). @param {Record<string, any>} m */
const retrato = (m) => {
  const p = comoManutencaoPublica(m);
  return {
    tipo: p.tipo,
    descricao: p.descricao,
    data: p.data,
    situacao: p.situacao,
    data_conclusao: p.data_conclusao,
    leitura: p.leitura,
    oficina_id: p.oficina_id,
    responsavel_usuario_id: p.responsavel_usuario_id,
    valor_mao_de_obra: p.valor_mao_de_obra,
    valor_terceiro: p.valor_terceiro,
    horas_parada: p.horas_parada,
    plano_id: p.plano_id,
    observacao: p.observacao,
    itens: p.itens.map((/** @type {any} */ i) => ({ produto_id: i.produto_id, local_estoque_id: i.local_estoque_id, unidade: i.unidade, quantidade: i.quantidade })),
  };
};

/**
 * Grava as peças: uma saída por linha e a linha da manutenção com o movimento. Devolve os movimentos (para numerar).
 * @param {any} tx @param {any} contexto @param {string} cli
 * @param {{ empresaId: string, manutencaoId: string, bemNome: string, dia: string, novas: any[], preparo: any }} a
 */
const lancarItens = (tx, contexto, cli, { empresaId, manutencaoId, bemNome, dia, novas, preparo }) =>
  baixarLinhas(tx, contexto, {
    empresaId,
    operacaoId: manutencaoId,
    dia,
    motivo: `Manutenção: ${bemNome}`,
    campoErro: 'itens',
    novas,
    preparo,
    gravar: async ({ indice, linha, produto, local, q, movimentoId }) => {
      await tx.manutencaoBemItem.create({
        data: {
          cliente_id: cli,
          empresa_id: empresaId,
          manutencao_id: manutencaoId,
          ordem: indice + 1,
          produto_id: produto.id,
          local_estoque_id: local.id,
          unidade: q.unidade ?? linha.unidade,
          quantidade: linha.quantidade,
          fator: decimalParaBanco(q.fator, CASAS_QUANTIDADE),
          quantidade_estoque: decimalParaBanco(q.quantidadeEstoque, CASAS_QUANTIDADE),
          movimentacao_estoque_id: movimentoId,
        },
        select: { id: true },
      });
    },
  });

/**
 * Roda o comando numa transação longa (as travas do estoque), com recibo de `operation_id` quando há.
 * @param {any} auth
 * @param {{ operationId: string, tipo: string, payload: Record<string, any>, status: number, conferir: (tx: any) => Promise<any> } | null} idem
 * @param {(tx: any) => Promise<any>} corpo
 */
const executar = async (auth, idem, corpo) => {
  if (!idem) return emTransacao(TRANSACAO_LONGA, corpo);
  const r = await emTransacao(
    TRANSACAO_LONGA,
    (tx) =>
      executarComIdempotencia(tx, {
        clienteId: auth.clienteId,
        operationKey: idem.operationId,
        tipoOperacao: idem.tipo,
        fingerprint: fingerprintDePayload(idem.payload),
        executar: async () => ({ httpStatus: idem.status, body: await corpo(tx) }),
      }),
    { operation_id: { erro: () => new AppError('CONCURRENCY_CONFLICT', MENSAGEM_CONFLITO_IDEMPOTENTE), conferir: idem.conferir } }
  );
  return r.body;
};

/**
 * Lista as manutenções em vigor da fazenda (filtros opcionais: o bem e a situação), da mais nova para a mais antiga.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{ empresa_id: string, bem_id?: string, situacao?: string }} filtros
 */
export const listarManutencoes = async (contexto, filtros) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const prisma = getPrismaClient();
  await exigirManutencaoNoBanco(prisma);
  const empresaId = await exigirEmpresaDoTenant(prisma, cli, filtros.empresa_id);
  /** @type {Record<string, any>} */
  const where = { cliente_id: cli, empresa_id: empresaId, excluido_em: null };
  if (filtros.bem_id) where.bem_id = String(filtros.bem_id);
  if (filtros.situacao) where.situacao = String(filtros.situacao);
  const linhas = await prisma.manutencaoBem.findMany({ where, select: SELECAO_MANUTENCAO, orderBy: [{ data: 'desc' }, { createdAt: 'desc' }] });
  return linhas.map(comoManutencaoPublica);
};

/**
 * Lançar a manutenção do bem. Idempotente por `operation_id`.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {Record<string, any>} entrada
 * @param {import('../processosArea/dadosParaLixeira.js').Restauracao|null} [restauracao] D-PROD-730: a volta da lixeira
 */
export const criarManutencao = async (contexto, entrada, restauracao = null) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  await exigirManutencaoNoBanco(getPrismaClient());
  conferirCorpo(entrada);
  const operationId = String(entrada.operation_id);
  const corpo = async (/** @type {any} */ tx) => {
    const empresaId = await exigirEmpresaDoTenant(tx, cli, entrada.empresa_id);
    // D-PROD-679: mão de obra e terceiro nas casas da moeda da empresa.
    await exigirCasasDaMoeda(tx, cli, empresaId, { valor_mao_de_obra: entrada.valor_mao_de_obra, valor_terceiro: entrada.valor_terceiro }, (campo, casas) => manutencaoInvalida('valor_invalido', `o campo ${campo} tem no máximo ${casas} casas decimais na moeda da fazenda`, { field: campo, casas }));
    const bem = await carregarBemDaManutencao(tx, cli, empresaId, String(entrada.bem_id));
    const { hoje } = await hojeDaEmpresa(tx, cli, empresaId);
    conferirDatas(hoje, entrada);
    const medidor = medidorDaLeitura(bem, entrada.leitura);
    await conferirSerieDoMedidor(tx, cli, empresaId, bem.id, medidor, { data: String(entrada.data), conclusao: informado(entrada.data_conclusao) ? String(entrada.data_conclusao) : null });
    await conferirOficinaEPlano(tx, cli, empresaId, bem.id, entrada);
    await conferirResponsavel(tx, cli, entrada.responsavel_usuario_id, restauracao ? entrada.responsavel_usuario_id : null);
    let servicoId = null;
    if (informado(entrada.maquina_servico_id)) {
      const ms = await tx.maquinaServico.findFirst({ where: { cliente_id: cli, id: String(entrada.maquina_servico_id) }, select: { id: true, bem_id: true, servico_id: true } });
      if (!ms || ms.bem_id !== bem.id) throw manutencaoInvalida('maquina_servico_invalida', 'a máquina do serviço não é esta máquina', { field: 'maquina_servico_id' });
      servicoId = ms.servico_id;
    }
    const { processo, etapa } = shimDoEstoque(empresaId, bem.nome);
    const novas = linhasPedidas(etapa, entrada.itens ?? []);
    const preparo = novas.length ? await prepararEstoque(tx, cli, processo, etapa, novas, []) : null;
    const concluida = informado(entrada.data_conclusao);
    const { id } = await tx.manutencaoBem.create({
      data: {
        cliente_id: cli,
        empresa_id: empresaId,
        bem_id: bem.id,
        tipo: String(entrada.tipo),
        descricao: /** @type {string} */ (textoOuNulo(entrada.descricao, 2000)),
        data: paraData(String(entrada.data)),
        situacao: concluida ? 'CONCLUIDA' : 'ABERTA',
        data_conclusao: concluida ? paraData(String(entrada.data_conclusao)) : null,
        ...medidor,
        oficina_id: informado(entrada.oficina_id) ? String(entrada.oficina_id) : null,
        responsavel_usuario_id: informado(entrada.responsavel_usuario_id) ? String(entrada.responsavel_usuario_id) : null,
        valor_mao_de_obra: informado(entrada.valor_mao_de_obra) ? String(entrada.valor_mao_de_obra) : null,
        valor_terceiro: informado(entrada.valor_terceiro) ? String(entrada.valor_terceiro) : null,
        horas_parada: informado(entrada.horas_parada) ? String(entrada.horas_parada) : null,
        maquina_servico_id: informado(entrada.maquina_servico_id) ? String(entrada.maquina_servico_id) : null,
        servico_id: servicoId,
        plano_id: informado(entrada.plano_id) ? String(entrada.plano_id) : null,
        observacao: textoOuNulo(entrada.observacao, 2000),
        operation_id: operationId,
        usuario_id: auth.usuarioId,
        usuario_nome: await nomeDoUsuario(tx, cli, auth),
      },
      select: { id: true },
    });
    if (preparo) {
      const movimentos = await lancarItens(tx, contexto, cli, { empresaId, manutencaoId: id, bemNome: bem.nome, dia: String(entrada.data), novas, preparo });
      await numerarMovimentos(tx, cli, movimentos);
    }
    await restauracao?.aoGravar(tx, id);
    await reprogramarPlano(tx, cli, informado(entrada.plano_id) ? String(entrada.plano_id) : null);
    const criada = await buscarManutencao(tx, cli, id);
    await registrarEvento(contexto, { acao: 'create', entidade: 'ManutencaoBem', entidadeId: id, dadosNovos: { bem_id: bem.id, ...retrato(criada) } }, tx);
    return comoManutencaoPublica(criada);
  };
  return executar(
    auth,
    {
      operationId,
      tipo: TIPO_MANUTENCAO_LANCAR,
      payload: { manutencao: true, ...entrada, operation_id: undefined },
      status: 201,
      conferir: (tx) => tx.manutencaoBem.findFirst({ where: { cliente_id: cli, operation_id: operationId }, select: { id: true } }),
    },
    corpo
  );
};

/**
 * Corrigir a manutenção: edita o PRÓPRIO registro (sem estorno visível). As peças (`itens`, a lista inteira) e a data
 * com peças refazem a saída por dentro: as em vigor são devolvidas e as novas entram, na mesma transação. O bem e a
 * máquina do serviço não mudam; a conclusão é pelo `concluir`. D-PROD-702: com `versao_esperada`, a manutenção que outra
 * pessoa alterou depois é recusada (409), em vez de valer a última.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} id @param {Record<string, any>} corpoPedido
 */
export const corrigirManutencao = async (contexto, id, corpoPedido) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const { versaoEsperada, resto } = separarVersaoEsperada(corpoPedido);
  const entrada = /** @type {Record<string, any>} */ (resto);
  await exigirManutencaoNoBanco(getPrismaClient(), 'id');
  const trocaItens = Array.isArray(entrada.itens);
  if (trocaItens && !entrada.operation_id) throw processoAreaInvalido('operation_id_obrigatorio');
  const corpo = async (/** @type {any} */ tx) => {
    await travarManutencao(tx, cli, id);
    const m = await buscarManutencao(tx, cli, id);
    if (!m || m.excluido_em) throw manutencaoNaoEncontrada();
    // As peças não são coluna: com elas, a repetição do mesmo pedido fica com o recibo do `operation_id`.
    const pedido = trocaItens ? null : Object.fromEntries(Object.entries(entrada).filter(([k]) => k !== 'operation_id'));
    await exigirVersaoEsperada(tx, { clienteId: cli, entidade: 'ManutencaoBem', registro: m, versaoEsperada, rotulo: 'A manutenção', pedido: pedido ?? undefined });
    const bem = await carregarBemDaManutencao(tx, cli, m.empresa_id, m.bem_id, { exigirAtivo: false });
    const campo = (/** @type {string} */ k, /** @type {any} */ atual) => (entrada[k] !== undefined ? entrada[k] : atual);
    const junto = {
      tipo: campo('tipo', m.tipo),
      descricao: campo('descricao', m.descricao),
      data: campo('data', dataPura(m.data)),
      data_conclusao: campo('data_conclusao', dataPura(m.data_conclusao)),
      leitura: campo('leitura', textoDecimal(m.leitura)),
      oficina_id: campo('oficina_id', m.oficina_id),
      responsavel_usuario_id: campo('responsavel_usuario_id', m.responsavel_usuario_id),
      valor_mao_de_obra: campo('valor_mao_de_obra', textoDinheiro(m.valor_mao_de_obra)),
      valor_terceiro: campo('valor_terceiro', textoDinheiro(m.valor_terceiro)),
      horas_parada: campo('horas_parada', textoDecimal(m.horas_parada)),
      plano_id: campo('plano_id', m.plano_id),
      observacao: campo('observacao', m.observacao),
    };
    if (m.situacao === 'ABERTA' && informado(junto.data_conclusao)) {
      throw manutencaoInvalida('conclusao_pelo_concluir', 'para concluir a manutenção aberta use "Concluir"', { field: 'data_conclusao' });
    }
    if (m.situacao === 'CONCLUIDA' && !informado(junto.data_conclusao)) {
      throw manutencaoInvalida('conclusao_obrigatoria', 'a manutenção concluída precisa da data de conclusão', { field: 'data_conclusao' });
    }
    conferirCorpo(junto);
    // D-PROD-679: mão de obra e terceiro nas casas da moeda da empresa.
    await exigirCasasDaMoeda(tx, cli, m.empresa_id, { valor_mao_de_obra: junto.valor_mao_de_obra, valor_terceiro: junto.valor_terceiro }, (campo, casas) => manutencaoInvalida('valor_invalido', `o campo ${campo} tem no máximo ${casas} casas decimais na moeda da fazenda`, { field: campo, casas }));
    const { hoje } = await hojeDaEmpresa(tx, cli, m.empresa_id);
    conferirDatas(hoje, junto);
    // Sem leitura nova na correção, fica a foto gravada (tipo e unidade do medidor daquele dia), mesmo que o cadastro
    // do bem tenha mudado depois.
    const medidor = entrada.leitura === undefined
      ? { leitura: m.leitura ?? null, medidor_tipo: m.medidor_tipo ?? null, medidor_unidade: m.medidor_unidade ?? null }
      : medidorDaLeitura(bem, junto.leitura);
    // O app reenvia a manutenção inteira: a leitura só é conferida quando ela ou uma das datas muda.
    const mudouALeitura = textoDecimal(medidor.leitura) !== textoDecimal(m.leitura) || medidor.medidor_tipo !== (m.medidor_tipo ?? null);
    if (mudouALeitura || junto.data !== dataPura(m.data) || (junto.data_conclusao || null) !== dataPura(m.data_conclusao)) {
      await conferirSerieDoMedidor(tx, cli, m.empresa_id, m.bem_id, medidor, { data: String(junto.data), conclusao: informado(junto.data_conclusao) ? String(junto.data_conclusao) : null, manutencaoId: m.id });
    }
    // O que já estava no registro continua, mesmo com a oficina inativada ou o plano desligado depois: só o novo é conferido.
    await conferirOficinaEPlano(tx, cli, m.empresa_id, m.bem_id, {
      oficina_id: junto.oficina_id === m.oficina_id ? null : junto.oficina_id,
      plano_id: junto.plano_id === m.plano_id ? null : junto.plano_id,
    });
    await conferirResponsavel(tx, cli, junto.responsavel_usuario_id, m.responsavel_usuario_id);

    const vigentes = m.itens ?? [];
    const dataMudou = junto.data !== dataPura(m.data);
    if (trocaItens || (dataMudou && vigentes.length)) {
      const { processo, etapa } = shimDoEstoque(m.empresa_id, bem.nome);
      const pedidas = trocaItens
        ? entrada.itens
        : vigentes.map((/** @type {any} */ l) => ({ produto_id: l.produto_id, local_estoque_id: l.local_estoque_id, unidade: l.unidade, quantidade: textoDecimal(l.quantidade) }));
      const novas = linhasPedidas(etapa, pedidas);
      const preparo = await prepararEstoque(tx, cli, processo, etapa, novas, vigentes);
      const ignorar = await estornosDaManutencao(tx, cli, m.id);
      await exigirNadaDepois(tx, cli, { empresaId: m.empresa_id, vigentes, ignorar });
      const estornos = await devolverLinhas(tx, contexto, cli, {
        empresaId: m.empresa_id,
        operacaoId: m.id,
        vigentes,
        produtos: preparo.produtos,
        hoje,
        motivoEstorno: `Correção da manutenção: ${bem.nome}`,
        marcar: marcarItemDevolvido(tx, cli),
      });
      const movimentos = await lancarItens(tx, contexto, cli, { empresaId: m.empresa_id, manutencaoId: m.id, bemNome: bem.nome, dia: String(junto.data), novas, preparo });
      await numerarMovimentos(tx, cli, [...estornos, ...movimentos]);
    }

    await tx.manutencaoBem.update({
      where: { cliente_id_id: { cliente_id: cli, id: m.id } },
      data: {
        tipo: String(junto.tipo),
        descricao: /** @type {string} */ (textoOuNulo(junto.descricao, 2000)),
        data: paraData(String(junto.data)),
        data_conclusao: informado(junto.data_conclusao) ? paraData(String(junto.data_conclusao)) : null,
        ...medidor,
        oficina_id: informado(junto.oficina_id) ? String(junto.oficina_id) : null,
        responsavel_usuario_id: informado(junto.responsavel_usuario_id) ? String(junto.responsavel_usuario_id) : null,
        valor_mao_de_obra: informado(junto.valor_mao_de_obra) ? String(junto.valor_mao_de_obra) : null,
        valor_terceiro: informado(junto.valor_terceiro) ? String(junto.valor_terceiro) : null,
        horas_parada: informado(junto.horas_parada) ? String(junto.horas_parada) : null,
        plano_id: informado(junto.plano_id) ? String(junto.plano_id) : null,
        observacao: textoOuNulo(junto.observacao, 2000),
      },
      select: { id: true },
    });
    await reprogramarPlano(tx, cli, m.plano_id);
    if (informado(junto.plano_id) && junto.plano_id !== m.plano_id) await reprogramarPlano(tx, cli, String(junto.plano_id));
    const salva = await buscarManutencao(tx, cli, m.id);
    await registrarEvento(contexto, { acao: 'update', entidade: 'ManutencaoBem', entidadeId: m.id, dadosAnteriores: retrato(m), dadosNovos: retrato(salva) }, tx);
    return comoManutencaoPublica(salva);
  };
  const idem = entrada.operation_id
    ? {
        operationId: String(entrada.operation_id),
        tipo: TIPO_MANUTENCAO_CORRIGIR,
        payload: { id, ...entrada, operation_id: undefined },
        status: 200,
        conferir: (/** @type {any} */ tx) =>
          tx.operacaoIdempotente.findFirst({ where: { cliente_id: cli, operation_key: String(entrada.operation_id), tipo_operacao: TIPO_MANUTENCAO_CORRIGIR }, select: { id: true } }),
      }
    : null;
  return executar(auth, idem, corpo);
};

/**
 * Concluir a manutenção aberta (a máquina sai de manutenção). A leitura, as horas paradas e a observação podem vir
 * junto; o plano cumprido é reprogramado.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} id @param {{ data_conclusao: string, leitura?: string|null, horas_parada?: string|null, observacao?: string|null }} entrada
 */
export const concluirManutencao = async (contexto, id, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  await exigirManutencaoNoBanco(getPrismaClient(), 'id');
  return executar(auth, null, async (tx) => {
    await travarManutencao(tx, cli, id);
    const m = await buscarManutencao(tx, cli, id);
    if (!m || m.excluido_em) throw manutencaoNaoEncontrada();
    if (m.situacao !== 'ABERTA') throw manutencaoInvalida('manutencao_ja_concluida', 'a manutenção já foi concluída', { field: 'id' });
    const conclusao = String(entrada.data_conclusao);
    if (conclusao < String(dataPura(m.data))) {
      throw manutencaoInvalida('conclusao_antes_da_data', 'a data de conclusão não pode ser antes da data da manutenção', { field: 'data_conclusao' });
    }
    const { hoje } = await hojeDaEmpresa(tx, cli, m.empresa_id);
    if (conclusao > hoje) throw manutencaoInvalida('data_futura', `a data de conclusão ${conclusao} é depois de hoje (${hoje}) na fazenda`, { field: 'data_conclusao', hoje });
    /** @type {Record<string, any>} */
    const campos = { situacao: 'CONCLUIDA', data_conclusao: paraData(conclusao) };
    if (entrada.leitura !== undefined) {
      const bem = await carregarBemDaManutencao(tx, cli, m.empresa_id, m.bem_id, { exigirAtivo: false });
      const medidor = medidorDaLeitura(bem, entrada.leitura);
      await conferirSerieDoMedidor(tx, cli, m.empresa_id, m.bem_id, medidor, { data: /** @type {string} */ (dataPura(m.data)), conclusao, manutencaoId: m.id });
      Object.assign(campos, medidor);
    }
    if (entrada.horas_parada !== undefined) campos.horas_parada = informado(entrada.horas_parada) ? String(entrada.horas_parada) : null;
    if (entrada.observacao !== undefined) campos.observacao = textoOuNulo(entrada.observacao, 2000);
    await tx.manutencaoBem.update({ where: { cliente_id_id: { cliente_id: cli, id: m.id } }, data: campos, select: { id: true } });
    await reprogramarPlano(tx, cli, m.plano_id);
    const salva = await buscarManutencao(tx, cli, m.id);
    await registrarEvento(contexto, { acao: 'update', entidade: 'ManutencaoBem', entidadeId: m.id, dadosAnteriores: retrato(m), dadosNovos: { concluiu: true, ...retrato(salva) } }, tx);
    return comoManutencaoPublica(salva);
  });
};

/**
 * Excluir a manutenção: LÓGICO (`excluido_em` e quem excluiu). As peças voltam ao estoque por dentro (com o
 * recálculo quando há movimento depois); a linha some das listas e nunca é apagada.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} id
 */
export const excluirManutencao = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  await exigirManutencaoNoBanco(getPrismaClient(), 'id');
  return executar(auth, null, async (tx) => {
    await travarManutencao(tx, cli, id);
    const m = await buscarManutencao(tx, cli, id);
    if (!m || m.excluido_em) throw manutencaoNaoEncontrada();
    const vigentes = m.itens ?? [];
    const { linhas, saidas } = await linhasParaRefazer(tx, cli, vigentes);
    await guardarNaLixeira(contexto, tx, {
      entidade: 'ManutencaoBem',
      id: m.id,
      nome: nomeNaLixeira([m.descricao.slice(0, 120), m.bem?.nome], m.data),
      empresaId: m.empresa_id,
      dados: {
        corpo: {
          empresa_id: m.empresa_id,
          bem_id: m.bem_id,
          maquina_servico_id: m.maquina_servico_id,
          tipo: m.tipo,
          descricao: m.descricao,
          data: dataPura(m.data),
          data_conclusao: dataPura(m.data_conclusao),
          leitura: textoDecimal(m.leitura),
          oficina_id: m.oficina_id,
          responsavel_usuario_id: m.responsavel_usuario_id,
          valor_mao_de_obra: textoDinheiro(m.valor_mao_de_obra),
          valor_terceiro: textoDinheiro(m.valor_terceiro),
          horas_parada: textoDecimal(m.horas_parada),
          plano_id: m.plano_id,
          observacao: m.observacao,
          itens: linhas,
        },
        original: { usuario_id: m.usuario_id, createdAt: m.createdAt, medidor_tipo: m.medidor_tipo, medidor_unidade: m.medidor_unidade, saidas },
      },
    });
    let recalculo = null;
    if (vigentes.length) {
      const { hoje } = await hojeDaEmpresa(tx, cli, m.empresa_id);
      const { processo, etapa } = shimDoEstoque(m.empresa_id, m.bem?.nome ?? '');
      const preparo = await prepararEstoque(tx, cli, processo, etapa, [], vigentes);
      const r = await devolverNaExclusao(tx, contexto, cli, {
        empresaId: m.empresa_id,
        operacaoId: m.id,
        vigentes,
        produtos: preparo.produtos,
        hoje,
        motivoEstorno: `Exclusão da manutenção: ${m.bem?.nome ?? ''}`,
        ignorar: await estornosDaManutencao(tx, cli, m.id),
        marcar: marcarItemDevolvido(tx, cli),
      });
      recalculo = r.recalculo;
      await numerarMovimentos(tx, cli, r.estornos);
    }
    await tx.manutencaoBem.update({
      where: { cliente_id_id: { cliente_id: cli, id: m.id } },
      data: { excluido_em: new Date(), excluido_por_id: auth.usuarioId, excluido_por_nome: await nomeDoUsuario(tx, cli, auth) },
      select: { id: true },
    });
    await reprogramarPlano(tx, cli, m.plano_id);
    await registrarEvento(
      contexto,
      { acao: 'delete', entidade: 'ManutencaoBem', entidadeId: m.id, dadosAnteriores: retrato(m), dadosNovos: { excluido_logico: true, ...(recalculo ? { recalculo } : {}) } },
      tx
    );
    return { ok: true };
  });
};

/**
 * O aviso de "máquina em manutenção" para a entrada da máquina num serviço (não bloqueia). Antes da migration, nenhum.
 * @param {any} db @param {string} cli @param {string} bemId
 * @returns {Promise<{ motivo: 'maquina_em_manutencao', manutencao_id: string, descricao: string } | null>}
 */
export const avisoMaquinaEmManutencao = async (db, cli, bemId) => {
  if (!(await bancoTemManutencao(db))) return null;
  const m = await db.manutencaoBem.findFirst({
    where: { cliente_id: cli, bem_id: bemId, situacao: 'ABERTA', excluido_em: null },
    orderBy: [{ data: 'desc' }, { createdAt: 'desc' }],
    select: { id: true, descricao: true },
  });
  return m ? { motivo: 'maquina_em_manutencao', manutencao_id: m.id, descricao: m.descricao } : null;
};

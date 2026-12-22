/**
 * D-PROD-257 (Estoque → Entradas; contrato P1-05a do Estoque P1, D-PROD-177) — entrada manual
 * documentada e saldo de implantação.
 *
 *  - Toda mudança de estoque passa pelo MOTOR (`aplicarEntradaDocumentada` e
 *    `estornarEntradaDocumentada`): este módulo não calcula custo à parte nem escreve em camada,
 *    movimento ou cache. Custo negativo é recusado pelo motor (M4); custo zero só com a declaração
 *    e o motivo (`conferirCustoZero`).
 *  - D-PROD-259: o motivo vem do CADASTRO de motivos (`motivo_id`, ativo); a natureza dele
 *    (SALDO_IMPLANTACAO | ENTRADA) é gravada em `motivo` e decide as regras. D-PROD-271: o motivo muda
 *    na edição com substituição (é parte da versão nova).
 *    Fornecedor (parceiro ativo da fazenda com papel de fornecedor/prestador, ou legado sem papel),
 *    centro de custo e centro de resultado (ativos, da fazenda) no cabeçalho; lote do fabricante e
 *    validade por item. A implantação não tem fornecedor nem documento.
 *  - Implantação: uma ativa por produto e empresa, e só para produto SEM histórico físico (as únicas
 *    exceções são os fatos das linhas JÁ ESTORNADAS de entrada manual, por FK).
 *  - Criar = confirmar numa só chamada, idempotente por `operation_id` (recibo + unique).
 *  - Editar (D-PROD-271), com CAS de versão: só a observação → `EDICAO/METADADOS` (não mexe no estoque);
 *    com campo físico → `EDICAO/SUBSTITUICAO`: o corpo é a versão nova COMPLETA, validada como a criação;
 *    só com a mesma prova da exclusão (`provaDeCamadaIntocada`, "nada mexeu depois"), as linhas vigentes
 *    são estornadas pelo motor (`estorno_entrada_revisao`, dia = hoje), encerradas (`revisao_fim`) e as
 *    novas lançadas pelo motor (dia = data nova, `revisao_inicio` = revisão + 1); idempotente por
 *    `operation_id`. Número e id da entrada não mudam; o histórico fica nas linhas encerradas e no evento.
 *  - Excluir: exclusão lógica (`EXCLUIDA`) com estorno integral pelo motor. Sem nada depois no depósito, só com a
 *    prova fail-closed de que a camada nunca foi tocada (`provaDeCamadaIntocada`). D-PROD-273 (fatia 5): com movimento
 *    depois, a exclusão recalcula o custo médio de tudo que veio depois (`estoqueExclusaoRecalculo`); saldo negativo
 *    em qualquer ponto → 409 `ESTOQUE_EXCLUSAO_SALDO_NEGATIVO`. A edição com substituição continua exigindo a prova.
 *  - Despesas (D-PROD-576): frete, seguro, imposto, descarga ou outra, rateadas entre as linhas por valor ou por
 *    quantidade (`ratearDespesas`): a parte de cada linha entra no custo da camada (custo_kg) e no valor do movimento;
 *    `custo_despesas` guarda a parte. A fatura que chega depois (`reavaliarDespesas`) troca as despesas e refaz o custo
 *    das linhas e de tudo que veio depois pelo recálculo (`aplicarReavaliacaoDeEntradas`); uma saída que gravou o
 *    custo do lote (lote/legado) já consumido → 409, nada muda.
 *  - Documento (D-PROD-261, R-DEDUPE): a entrada é recusada se outra entrada confirmada ou um
 *    lançamento da Central CONFIRMADO com mercadoria da fazenda já tem o mesmo documento; a Central
 *    faz a consulta recíproca (`documentoDeEstoque.js`), sob a mesma trava do documento.
 *
 * ORDEM DAS TRAVAS: recibo → Empresa FOR SHARE (o "hoje") → (edição e exclusão: cabeçalho FOR UPDATE) →
 * LocalEstoque FOR KEY SHARE → Produto (`travarProdutosEstoque`) → camadas → movimentos → sequências.
 */
import { MARCA_EXCLUSAO_RECALCULO } from '../estoqueFisico/movimentoPosterior.js';
import { SELECT_CONVERSOES, listarConversoesPublicas, unidadeEstoqueEfetiva } from '../produtos/produtoUnidadesConversao.js';
import { randomUUID } from 'node:crypto';

import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { executarComIdempotencia, fingerprintDePayload } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { TRANSACAO_CURTA, TRANSACAO_LONGA, emTransacao } from '../../shared/prisma/transacaoConcorrente.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { guardarNaLixeira } from '../lixeira/lixeiraGuardar.js';
import { CASAS_CUSTO, CASAS_CUSTO_UNITARIO, CASAS_QUANTIDADE, dec, paraBanco } from '../financeiro/decimalFinanceiro.js';
import { MOTIVO_AJUSTES_AUSENTES, ajusteAusenteNaEdicao, mensagemAjusteAusente } from '../financeiro/travaAjustesEdicao.js';
import { lancarLigadoAoEstoqueNaTransacao } from '../financeiro/operacaoFinanceiraService.js';
import {
  aplicarEntradaDocumentada, estornarEntradaDocumentada, exigirLocaisEstoque, numerarMovimentos, numeroMovimentoProvisorio, travarProdutosEstoque,
} from '../estoqueFisico/estoqueFisicoMotor.js';
import {
  avisoDeSemelhantes, chaveNormalizadaDoDocumento, documentosSemelhantes, entradaManualComDocumento, lancamentoQueMexeNoEstoque, travarDocumentoDeEstoque,
  exigirLancamentoLigadoNaEdicao, lancamentoLigadoResumo,
  filtroSemLancamento,
} from '../estoqueFisico/documentoDeEstoque.js';
import { lerPapeis } from '../fornecedores/fornecedorDominio.js';
import { exigirEmpresaDoTenant, invalido } from '../gestao/gestaoComum.js';
import { comoData, diaDe, diaDoCorpo, listarKeyset, paginacaoOpcoes, paginarPorNome, termoDeBusca } from '../patrimonio/patrimonioComum.js';
import { hojeDaEmpresa } from '../rebanhoLedger/rebanhoLedgerTempo.js';
import { ESCOPO_TENANT, reservarNumero } from '../sequencias/entidadeCodigoService.js';
import {
  ENTIDADE, MODO_METADADOS, MODO_SUBSTITUICAO, MOTIVO_IMPLANTACAO, ROTULOS_DA_NATUREZA, STATUS_CONFIRMADA, STATUS_EXCLUIDA, TIPO_CRIAR, TIPO_DESPESAS, TIPO_EDITAR,
  TIPO_EXCLUIR, ajusteGravado, ajusteParaCorpo, calcularAjustes, chaveDoDocumento, efeitoComDespesas, efeitoDoItem, fingerprintDaCriacao, fingerprintDaExclusao,
  fingerprintDaSubstituicao, fingerprintDasDespesasDepois, mesmaVersaoFisica, mesmasDespesas, normalizarCriacao, normalizarDespesasDepois, normalizarEdicao,
  normalizarExclusao, ratearDespesas,
} from './entradaEstoqueRegras.js';
import { exigirMotivoAtivo } from './motivoEntradaEstoqueService.js';
import {
  aplicarExclusaoComRecalculo, aplicarReavaliacaoDeEntradas, camadasPeloRecalculo, entradaIntocada, planejarExclusaoComRecalculo,
} from '../estoqueRecalculo/estoqueExclusaoRecalculo.js';
import { locaisComRegistroPorProduto } from '../estoqueFisico/locaisComRegistro.js';

const LEITURA = Object.freeze({ maxWait: 2000, timeout: 9000, isolationLevel: /** @type {const} */ ('RepeatableRead') });
/** Teto da prova (contrato A8.3): acima dele a prova é INDETERMINADA e a exclusão é recusada (nunca varredura ilimitada). */
const TETO_MOVIMENTOS_COM_FATIAS = 5000;

// ─── erros ──────────────────────────────────────────────────────────────────
export const naoEncontrada = () => new AppError('ENTRADA_ESTOQUE_NOT_FOUND', 'entrada de estoque não encontrada nesta fazenda');
const statusInvalido = (status) => new AppError('ENTRADA_ESTOQUE_STATUS_INVALIDO', `a entrada está ${status}; a ação não é possível; nada foi alterado`, { details: { status } });
const versaoConflito = () => new AppError('ENTRADA_ESTOQUE_VERSAO_CONFLITO', 'a entrada mudou desde a leitura; recarregue e tente de novo; nada foi alterado');
const invalida = (field, reason, mensagem, extra = {}) => new AppError('ENTRADA_ESTOQUE_INVALIDA', `${mensagem}; nada foi gravado`, { details: { field, reason, ...extra } });
/** D-PROD-271: a mesma recusa (código e forma) na exclusão e na edição com substituição; só o texto diz a ação. */
const dependencias = (reason, extra = {}, acao = 'exclusão') => new AppError('ENTRADA_ESTOQUE_DEPENDENCIAS_FISICAS', `o estoque desta entrada já foi consumido, movimentado ou não se prova intocado; ${acao} recusada; nada foi alterado`, { details: { field: 'itens', reason, ...extra } });

// ─── leitura ────────────────────────────────────────────────────────────────
const INCLUIR_ITENS = {
  where: { revisao_fim: null },
  orderBy: [{ ordem: 'asc' }],
  include: { produto: { select: { nome_produto: true, codigo_interno: true, unidade_principal_estoque: true } }, localEstoque: { select: { nome: true } } },
};
/** D-PROD-259: os nomes do motivo, do fornecedor e dos centros, lidos junto do cabeçalho. */
const INCLUIR_CABECALHO = {
  motivoCadastro: { select: { nome: true } },
  fornecedor: { select: { nome: true } },
  centroCusto: { select: { nome: true } },
  centroResultado: { select: { nome: true } },
};
const d4 = (v) => dec(v).toFixed(CASAS_QUANTIDADE);
const c4 = (v) => dec(v).toFixed(CASAS_CUSTO);
/** D-PROD-552: o custo unitário (na unidade digitada e por kg) com 8 casas; o total da linha continua com 4. */
const c8 = (v) => dec(v).toFixed(CASAS_CUSTO_UNITARIO);
const iso = (d) => (d instanceof Date ? d.toISOString() : d ?? null);

/**
 * D-PROD-672 — os valores da linha gravada: desconto e acréscimo (o da linha + a parte do geral; nulo = zero), o
 * líquido (`valor_total` − desconto + acréscimo) e se a linha tem ajuste.
 * @param {any} i
 */
const valoresDaLinha = (i) => {
  const valorDesconto = dec(i.valor_desconto ?? 0);
  const valorAcrescimo = dec(i.valor_acrescimo ?? 0);
  const liquido = dec(i.valor_total).minus(valorDesconto).plus(valorAcrescimo);
  return { valorDesconto, valorAcrescimo, liquido, ajustada: valorDesconto.gt(0) || valorAcrescimo.gt(0) };
};
/** D-PROD-672: os ajustes informados da linha gravada (forma normalizada). @param {any} i */
const ajustesDaLinha = (i) => ({ desconto: ajusteGravado(i.desconto_tipo, i.desconto_informado), acrescimo: ajusteGravado(i.acrescimo_tipo, i.acrescimo_informado) });
/** D-PROD-672: os ajustes gerais gravados no cabeçalho (forma normalizada). @param {any} e */
const ajustesGeraisDe = (e) => ({
  desconto_geral: ajusteGravado(e.desconto_geral_tipo, e.desconto_geral_informado), acrescimo_geral: ajusteGravado(e.acrescimo_geral_tipo, e.acrescimo_geral_informado),
});

/**
 * D-PROD-672 — no detalhe da linha: o bruto (`valor_total`), os ajustes informados, o desconto e o acréscimo apurados
 * (o da linha + a parte do geral), o líquido e o custo total (líquido + despesas).
 * @param {any} i
 */
const valoresDoItem = (i) => {
  const v = valoresDaLinha(i);
  const a = ajustesDaLinha(i);
  return {
    valor_bruto: c4(i.valor_total), desconto: ajusteParaCorpo(a.desconto), acrescimo: ajusteParaCorpo(a.acrescimo),
    valor_desconto: c4(v.valorDesconto), valor_acrescimo: c4(v.valorAcrescimo), valor_liquido: c4(v.liquido),
    custo_total: c4(v.liquido.plus(dec(i.custo_despesas ?? 0))),
  };
};

const comoItem = (i) => ({
  id: i.id,
  ordem: i.ordem,
  produto_id: i.produto_id,
  produto_nome: i.produto?.nome_produto ?? null,
  produto_codigo: i.produto?.codigo_interno ?? null,
  local_estoque_id: i.local_estoque_id,
  local_estoque_nome: i.localEstoque?.nome ?? null,
  unidade: i.unidade,
  quantidade: d4(i.quantidade),
  fator_kg: d4(i.fator_kg),
  quantidade_estoque: d4(i.quantidade_estoque),
  unidade_estoque: unidadeEstoqueEfetiva(i.produto),
  custo_unitario: c8(i.custo_unitario),
  custo_kg: c8(i.custo_kg),
  valor_total: c4(i.valor_total),
  custo_despesas: i.custo_despesas === null || i.custo_despesas === undefined ? null : c4(i.custo_despesas), // D-PROD-576
  ...valoresDoItem(i), // D-PROD-672
  custo_zero: i.custo_zero,
  estoque_lote_nota_id: i.estoque_lote_nota_id,
  movimentacao_estoque_id: i.movimentacao_estoque_id,
  movimentacao_estorno_id: i.movimentacao_estorno_id,
  lote_fabricante: i.lote_fabricante ?? null,
  data_validade: i.data_validade ? diaDe(i.data_validade) : null,
  revisao_inicio: i.revisao_inicio,
  revisao_fim: i.revisao_fim,
});

const comoResumo = (e) => ({
  id: e.id,
  empresa_id: e.empresa_id,
  numero: e.numero,
  status: e.status,
  versao: e.versao,
  revisao: e.revisao,
  motivo: e.motivo,
  motivo_id: e.motivo_id ?? null,
  motivo_nome: e.motivoCadastro?.nome ?? null,
  data_entrada: diaDe(e.data_entrada),
  fornecedor_id: e.fornecedor_id ?? null,
  fornecedor_nome: e.fornecedor?.nome ?? null,
  documento_numero: e.documento_numero,
  operacao_financeira_id: e.operacao_financeira_id ?? null, // D-PROD-677
  centro_custo_id: e.centro_custo_id ?? null,
  centro_custo_nome: e.centroCusto?.nome ?? null,
  centro_resultado_id: e.centro_resultado_id ?? null,
  centro_resultado_nome: e.centroResultado?.nome ?? null,
  observacao: e.observacao,
  excluida_em: iso(e.excluida_em),
  criada_em: iso(e.createdAt),
  itens: (e.itens ?? []).map(comoItem),
});

/** D-PROD-576: a despesa gravada → a forma do corpo (decimal canônico em 4 casas). */
const comoDespesa = (d) => ({
  tipo: d.tipo, descricao: d.descricao ?? null, valor: c4(d.valor), criterio: d.criterio, fornecedor_id: d.fornecedor_id ?? null, documento_numero: d.documento_numero ?? null,
});

/**
 * D-PROD-672 — os ajustes gerais informados e o resumo dos valores da entrada (linhas vigentes): bruto, descontos e
 * acréscimos das linhas, subtotal, gerais, líquido dos produtos, despesas e o custo total da aquisição.
 * @param {any} e cabeçalho gravado @param {any[]} vigentes linhas vigentes
 */
const resumoDosValores = (e, vigentes) => {
  const g = ajustesGeraisDe(e);
  const descontoGeral = dec(e.valor_desconto_geral ?? 0);
  const acrescimoGeral = dec(e.valor_acrescimo_geral ?? 0);
  const soma = (f) => vigentes.reduce((t, i) => t.plus(f(i)), dec(0));
  const bruto = soma((i) => dec(i.valor_total));
  const descontos = soma((i) => valoresDaLinha(i).valorDesconto);
  const acrescimos = soma((i) => valoresDaLinha(i).valorAcrescimo);
  const liquido = soma((i) => valoresDaLinha(i).liquido);
  const despesas = soma((i) => dec(i.custo_despesas ?? 0));
  const descontosItens = descontos.minus(descontoGeral);
  const acrescimosItens = acrescimos.minus(acrescimoGeral);
  return {
    desconto_geral: ajusteParaCorpo(g.desconto_geral),
    acrescimo_geral: ajusteParaCorpo(g.acrescimo_geral),
    resumo_valores: {
      subtotal_bruto: c4(bruto), descontos_itens: c4(descontosItens), acrescimos_itens: c4(acrescimosItens),
      subtotal: c4(bruto.minus(descontosItens).plus(acrescimosItens)), desconto_geral: c4(descontoGeral), acrescimo_geral: c4(acrescimoGeral),
      valor_liquido_produtos: c4(liquido), despesas: c4(despesas), custo_total_aquisicao: c4(liquido.plus(despesas)),
    },
  };
};

/** Detalhe: cabeçalho, linhas (todas as revisões) e eventos. */
export const carregarDetalhe = async (db, cli, empresaId, id) => {
  const e = await db.entradaEstoque.findFirst({
    where: { cliente_id: cli, empresa_id: empresaId, id },
    include: {
      ...INCLUIR_CABECALHO,
      itens: { orderBy: [{ ordem: 'asc' }, { revisao_inicio: 'asc' }], include: INCLUIR_ITENS.include },
      eventos: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
      despesas: { orderBy: [{ ordem: 'asc' }], include: { fornecedor: { select: { nome: true } } } }, // D-PROD-576
    },
  });
  if (!e) throw naoEncontrada();
  const vigentes = e.itens.filter((i) => i.revisao_fim === null);
  return {
    ...comoResumo({ ...e, itens: vigentes }),
    despesas: e.despesas.map((d) => ({ ...comoDespesa(d), fornecedor_nome: d.fornecedor?.nome ?? null })),
    ...resumoDosValores(e, vigentes), // D-PROD-672
    confirmada_em: iso(e.confirmada_em),
    excluida_por_usuario_id: e.excluida_por_usuario_id,
    motivo_exclusao: e.motivo_exclusao,
    excluida_de: e.excluida_de,
    operacao_financeira_id: e.operacao_financeira_id ?? null, // D-PROD-671: o lançamento da Central ligado (sem valores)
    lancamento_financeiro: await lancamentoLigadoResumo(db, cli, e.operacao_financeira_id), // D-PROD-675: número e situação, sem valores
    itens_historico: e.itens.filter((i) => i.revisao_fim !== null).map(comoItem),
    eventos: e.eventos.map((v) => ({
      id: v.id, tipo: v.tipo, modo: v.modo, revisao_anterior: v.revisao_anterior, revisao_nova: v.revisao_nova,
      versao_anterior: v.versao_anterior, versao_nova: v.versao_nova, motivo: v.motivo, usuario_id: v.usuario_id, criado_em: iso(v.createdAt),
    })),
  };
};

/** Lista keyset (createdAt desc, id desc) das entradas da fazenda. @param {any} contexto @param {Record<string, any>} [query] */
export const listar = async (contexto, query = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const cli = auth.clienteId;
  const empresaId = await exigirEmpresaDoTenant(prisma, cli, query.empresa_id);
  const de = diaDoCorpo(query.data_de, 'data_de') ?? null;
  const ate = diaDoCorpo(query.data_ate, 'data_ate') ?? null;
  if (de && ate && de > ate) throw invalido('o período está invertido: data_de é posterior a data_ate', { field: 'data_ate', reason: 'periodo_invertido' });
  /** @type {Record<string, any>} */
  const where = { cliente_id: cli, empresa_id: empresaId };
  for (const campo of ['status', 'motivo', 'motivo_id']) if (typeof query[campo] === 'string' && query[campo]) where[campo] = query[campo];
  if (typeof query.produto_id === 'string' && query.produto_id) where.itens = { some: { produto_id: query.produto_id, revisao_fim: null } };
  if (de || ate) where.data_entrada = { ...(de ? { gte: comoData(de) } : {}), ...(ate ? { lte: comoData(ate) } : {}) };
  // D-PROD-677: só o que pode ser ligado a um lançamento da Central.
  if (query.sem_lancamento === true) where.NOT = await filtroSemLancamento(prisma, 'entrada', cli, empresaId);
  const q = termoDeBusca(query.q);
  const busca = q ? [{ numero: { contains: q } }, { documento_numero: { contains: q, mode: 'insensitive' } }, { itens: { some: { produto: { nome_produto: { contains: q, mode: 'insensitive' } } } } }] : [];
  return listarKeyset(prisma.entradaEstoque, { where, busca, query, include: { ...INCLUIR_CABECALHO, itens: INCLUIR_ITENS }, mapItem: comoResumo });
};

/** @param {any} contexto @param {string} id @param {Record<string, any>} [query] */
export const detalhar = async (contexto, id, query = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  return emTransacao(LEITURA, async (tx) => {
    const empresaId = await exigirEmpresaDoTenant(tx, cli, query.empresa_id);
    return carregarDetalhe(tx, cli, empresaId, id);
  });
};

/** Opções do formulário: produtos ATIVOS da fazenda (com unidade e peso do saco) e depósitos ATIVOS. */
export const opcoesProdutos = async (contexto, query = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const cli = auth.clienteId;
  const empresaId = await exigirEmpresaDoTenant(prisma, cli, query.empresa_id);
  const { limit, cursor, q } = paginacaoOpcoes(query);
  /** @type {any[]} */
  const filtros = [{ cliente_id: cli, empresa_id: empresaId, ativo: true }];
  if (q) filtros.push({ OR: [{ nome_produto: { contains: q, mode: 'insensitive' } }, { codigo_interno: { contains: q, mode: 'insensitive' } }] });
  return paginarPorNome(prisma.produto, {
    where: { AND: filtros },
    campoNome: 'nome_produto',
    select: { id: true, nome_produto: true, codigo_interno: true, unidade_principal_estoque: true, peso_por_saco_kg: true, controla_lote: true, controla_validade: true, unidadesConversao: SELECT_CONVERSOES },
    limit,
    cursor,
    mapear: async (linhas) => {
      const registros = await locaisComRegistroPorProduto(prisma, cli, empresaId, linhas.map((p) => p.id));
      return linhas.map((p) => ({
      id: p.id, nome: p.nome_produto, codigo: p.codigo_interno ?? null,
      unidade_estoque: unidadeEstoqueEfetiva(p), peso_por_saco_kg: p.peso_por_saco_kg === null ? null : d4(p.peso_por_saco_kg),
      // A unidade principal como está no cadastro (o SACO legado): o produto previsto do planejamento gravado nela é
      // dose na unidade de estoque (`src/components/processos-area/unidadesDoProcesso.js`).
      unidade_principal_estoque: p.unidade_principal_estoque ?? null,
      // D-PROD-282: a tela exige lote/validade na entrada e oferece a escolha de lote na saída.
      controla_lote: p.controla_lote === true, controla_validade: p.controla_validade === true,
      // D-PROD-288: as unidades de conversão ATIVAS do produto, com a equivalência ("1 SACO = 25 KG").
      unidades_conversao: listarConversoesPublicas(p).filter((c) => c.ativa),
      // D-PROD-531: os depósitos com registro de estoque do produto (mesmo com saldo zero); a lista de depósitos da
      // saída e do lançamento de atividade mostra só estes (`src/lib/depositosDoProduto.js`).
      locais_estoque_ids: registros.get(p.id) ?? [],
      }));
    },
  });
};

/** D-PROD-567: até quantos produtos a lista de depósitos filtra de uma vez (o máximo de itens da transferência). */
export const MAX_PRODUTOS_DOS_LOCAIS = 50;

/**
 * Depósitos ATIVOS para o formulário, por nome. D-PROD-567: com `produto_ids` (ids separados por vírgula) e
 * `empresa_id`, só os depósitos com registro de estoque de TODOS esses produtos nesta fazenda (D-PROD-531, mesmo com
 * saldo zero), filtrados AQUI, antes da página: a página não vem mais vazia com "Carregar mais".
 */
export const opcoesLocais = async (contexto, query = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const { limit, cursor, q } = paginacaoOpcoes(query);
  /** @type {any[]} */
  const filtros = [{ cliente_id: auth.clienteId, ativo: true }];
  if (q) filtros.push({ nome: { contains: q, mode: 'insensitive' } });
  const produtoIds = [...new Set(String(query.produto_ids ?? '').split(',').map((v) => v.trim()).filter(Boolean))];
  if (produtoIds.length) {
    if (produtoIds.length > MAX_PRODUTOS_DOS_LOCAIS) throw invalido(`no máximo ${MAX_PRODUTOS_DOS_LOCAIS} produtos`, { field: 'produto_ids', reason: 'produtos_demais' });
    const empresaId = await exigirEmpresaDoTenant(prisma, auth.clienteId, query.empresa_id);
    const registros = await locaisComRegistroPorProduto(prisma, auth.clienteId, empresaId, produtoIds);
    /** @type {Set<string>|null} */
    let comTodos = null;
    for (const id of produtoIds) {
      const doProduto = new Set(registros.get(id) ?? []);
      comTodos = comTodos ? new Set([...comTodos].filter((l) => doProduto.has(l))) : doProduto;
    }
    filtros.push({ id: { in: [...(comTodos ?? [])] } });
  }
  return paginarPorNome(prisma.localEstoque, {
    where: { AND: filtros }, campoNome: 'nome', select: { id: true, nome: true }, limit, cursor,
    mapear: (linhas) => linhas.map((l) => ({ id: l.id, nome: l.nome })),
  });
};

// ─── elegibilidade (sob a trava do produto) ─────────────────────────────────

/**
 * Implantação (contrato A3): o histórico físico do produto tem de estar VAZIO em todos os locais e
 * sem implantação ativa. As exceções são os fatos (camada, movimento de entrada e de estorno)
 * ligados por FK a linhas JÁ ESTORNADAS de entrada manual e, desde a D-PROD-582, qualquer movimento
 * EXCLUÍDO com o par que o desfaz (saída de atividade, abastecimento, transferência…): excluído não é
 * histórico. Chamar depois de `travarProdutosEstoque`.
 * @param {any} tx @param {string} cli @param {string[]} produtoIds
 */
const exigirImplantacaoElegivel = async (tx, cli, produtoIds) => {
  for (const produtoId of produtoIds) {
    const ativa = /** @type {any[]} */ (await tx.$queryRaw`SELECT e.numero FROM "EntradaEstoqueItem" i JOIN "EntradaEstoque" e ON e.cliente_id = i.cliente_id AND e.id = i.entrada_id
      WHERE i.cliente_id = ${cli} AND i.produto_id = ${produtoId} AND i.revisao_fim IS NULL AND e.status = 'CONFIRMADA' AND e.motivo = 'SALDO_IMPLANTACAO' LIMIT 1`);
    if (ativa.length) {
      throw new AppError('ENTRADA_ESTOQUE_IMPLANTACAO_COM_HISTORICO', 'este produto já tem uma implantação ativa; corrija-a (edite ou exclua) em vez de lançar outra; nada foi gravado', {
        details: { field: 'produto_id', reason: 'implantacao_ativa', produto_id: produtoId, entrada_numero: ativa[0].numero },
      });
    }
    const lotes = /** @type {any[]} */ (await tx.$queryRaw`SELECT count(*)::int AS n FROM "EstoqueLoteNota" l WHERE l.cliente_id = ${cli} AND l.produto_id = ${produtoId}
      AND NOT EXISTS (SELECT 1 FROM "EntradaEstoqueItem" i WHERE i.cliente_id = l.cliente_id AND i.estoque_lote_nota_id = l.id AND i.movimentacao_estorno_id IS NOT NULL)`);
    const movimentos = /** @type {any[]} */ (await tx.$queryRaw`SELECT count(*)::int AS n FROM "MovimentacaoEstoque" m WHERE m.cliente_id = ${cli} AND m.produto_id = ${produtoId}
      AND NOT EXISTS (SELECT 1 FROM "EntradaEstoqueItem" i WHERE i.cliente_id = m.cliente_id AND i.movimentacao_estorno_id IS NOT NULL
        AND (i.movimentacao_estoque_id = m.id OR i.movimentacao_estorno_id = m.id))
      AND NOT (m.status = 'Estornada' AND EXISTS (SELECT 1 FROM "MovimentacaoEstoque" e WHERE e.cliente_id = m.cliente_id
        AND e.movimento_pai_id = m.id AND e.produto_id = m.produto_id AND left(COALESCE(e.tipo_detalhado, ''), 8) = 'estorno_'))
      AND NOT (left(COALESCE(m.tipo_detalhado, ''), 8) = 'estorno_' AND EXISTS (SELECT 1 FROM "MovimentacaoEstoque" o WHERE o.cliente_id = m.cliente_id
        AND o.id = m.movimento_pai_id AND o.produto_id = m.produto_id AND o.status = 'Estornada'))`);
    const cache = /** @type {any[]} */ (await tx.$queryRaw`SELECT estoque_atual FROM "Produto" WHERE cliente_id = ${cli} AND id = ${produtoId}`);
    const reason = lotes[0].n > 0 ? 'camadas_existentes' : movimentos[0].n > 0 ? 'movimentos_existentes' : cache[0] && !dec(cache[0].estoque_atual).eq(0) ? 'estoque_atual_nao_zero' : null;
    if (reason) {
      throw new AppError('ENTRADA_ESTOQUE_IMPLANTACAO_COM_HISTORICO', 'o saldo de implantação só vale para produto sem histórico de estoque; este produto já teve movimento; nada foi gravado', {
        details: { field: 'produto_id', reason, produto_id: produtoId },
      });
    }
  }
};

/**
 * Documento (identidade = número normalizado na fazenda + fornecedor, D-PROD-579): outra entrada CONFIRMADA ou lançamento
 * da Central CONFIRMADO COM mercadoria (D-PROD-261: só o que mexe no estoque) com o mesmo documento
 * recusa a entrada (nunca dupla contagem de estoque). O mesmo documento num lançamento sem produtos
 * (só o pagamento) não conflita. A trava do documento é a mesma da Central.
 * D-PROD-271: na edição, a própria entrada (`ignorarEntradaId`) não conflita consigo mesma.
 * D-PROD-579: o mesmo número de outro fornecedor passa; sem fornecedor de um dos lados, vale só o número.
 * @param {any} tx @param {string} cli @param {string} empresaId @param {string|null} documento @param {string|null} [ignorarEntradaId] @param {string|null} [fornecedorId]
 */
const exigirDocumentoLivre = async (tx, cli, empresaId, documento, ignorarEntradaId = null, fornecedorId = null) => {
  const chave = chaveDoDocumento(documento);
  if (!chave) return;
  await travarDocumentoDeEstoque(tx, cli, empresaId, chave);
  const outra = await entradaManualComDocumento(tx, cli, empresaId, chave, ignorarEntradaId, fornecedorId);
  if (outra) {
    throw new AppError('ENTRADA_ESTOQUE_DOCUMENTO_CONFLITANTE', 'já existe uma entrada confirmada com este documento deste fornecedor nesta fazenda; nada foi gravado', { details: { field: 'documento_numero', reason: 'documento_duplicado', entrada_numero: outra.numero } });
  }
  // D-PROD-671 (J10): só a COMPRA da Central que mexe no estoque conflita com a entrada (a venda com o mesmo número não;
  // o lançamento VINCULADO a uma entrada não mexeu no estoque).
  const financeiro = await lancamentoQueMexeNoEstoque(tx, cli, empresaId, 'ENTRADA', chave, fornecedorId);
  if (financeiro) {
    throw new AppError('ENTRADA_ESTOQUE_DOCUMENTO_CONFLITANTE', 'este documento já está em um lançamento confirmado com produtos; a mercadoria entra por ele, não por entrada manual; nada foi gravado', {
      details: { field: 'documento_numero', reason: financeiro.direcao === 'RECEBER' ? 'documento_de_venda' : 'documento_de_compra', lancamento_numero: financeiro.numero },
    });
  }
};

/**
 * D-PROD-259 — fornecedor e centros do cabeçalho, lidos na transação: da fazenda, ativos; o fornecedor
 * com papel de fornecedor/prestador (ou legado, sem papel), como no lançamento de compra. A implantação
 * não tem fornecedor nem documento.
 * @param {any} tx @param {string} cli @param {string} empresaId @param {ReturnType<typeof normalizarCriacao>} entrada @param {string} natureza
 */
const exigirVinculosDoCabecalho = async (tx, cli, empresaId, entrada, natureza) => {
  if (natureza === MOTIVO_IMPLANTACAO) {
    if (entrada.fornecedor_id) throw invalida('fornecedor_id', 'implantacao_sem_fornecedor', 'o saldo de implantação não tem fornecedor');
    if (entrada.documento_numero) throw invalida('documento_numero', 'implantacao_sem_documento', 'o saldo de implantação não tem documento');
  }
  if (entrada.fornecedor_id) {
    const f = await tx.fornecedor.findFirst({ where: { cliente_id: cli, id: entrada.fornecedor_id }, select: { empresa_id: true, ativo: true, tipos: true } });
    if (!f || f.empresa_id !== empresaId) throw invalida('fornecedor_id', 'fornecedor_inexistente', 'fornecedor não encontrado nesta fazenda');
    if (!f.ativo) throw invalida('fornecedor_id', 'fornecedor_inativo', 'o fornecedor está inativo');
    const { papeis } = lerPapeis(f.tipos);
    const temPapel = !Array.isArray(f.tipos) || f.tipos.length === 0 || papeis.includes('fornecedor') || papeis.includes('prestador_servico');
    if (!temPapel) throw invalida('fornecedor_id', 'fornecedor_sem_papel', 'o parceiro não tem o papel de fornecedor');
  }
  for (const [campo, delegado, rotulo] of /** @type {const} */ ([['centro_custo_id', 'centroCusto', 'centro de custo'], ['centro_resultado_id', 'centroResultado', 'centro de resultado']])) {
    const id = entrada[campo];
    if (!id) continue;
    const c = await tx[delegado].findFirst({ where: { cliente_id: cli, empresa_id: empresaId, id }, select: { ativo: true } });
    if (!c) throw invalida(campo, `${delegado === 'centroCusto' ? 'centro_custo' : 'centro_resultado'}_inexistente`, `${rotulo} não encontrado nesta fazenda`);
    if (!c.ativo) throw invalida(campo, `${delegado === 'centroCusto' ? 'centro_custo' : 'centro_resultado'}_inativo`, `o ${rotulo} está inativo`);
  }
};

// ─── despesas (D-PROD-576) ──────────────────────────────────────────────────

/** As despesas vigentes da entrada, na ordem, na forma do corpo. */
const despesasVigentes = async (tx, cli, entradaId) =>
  (await tx.entradaEstoqueDespesa.findMany({ where: { cliente_id: cli, entrada_id: entradaId }, orderBy: [{ ordem: 'asc' }] })).map(comoDespesa);

/**
 * As despesas valem só na entrada comum (a implantação não tem custo de compra). O fornecedor de cada despesa (a
 * transportadora do frete, por exemplo) segue as regras do fornecedor do cabeçalho: da fazenda, ativo, com o papel.
 */
const exigirDespesasValidas = async (tx, cli, empresaId, despesas, natureza) => {
  if (!despesas.length) return;
  if (natureza === MOTIVO_IMPLANTACAO) throw invalida('despesas', 'implantacao_sem_despesas', 'o saldo de implantação não tem despesas');
  for (const [indice, d] of despesas.entries()) {
    if (!d.fornecedor_id) continue;
    try {
      await exigirVinculosDoCabecalho(tx, cli, empresaId, /** @type {any} */ ({ fornecedor_id: d.fornecedor_id }), 'ENTRADA');
    } catch (erro) {
      const x = /** @type {any} */ (erro);
      if (x?.details?.field === 'fornecedor_id') x.details = { ...x.details, indice, despesa: true };
      throw erro;
    }
  }
};

/**
 * O custo de cada linha com a parte das despesas (sem despesa nem ajuste, o de sempre). D-PROD-672: no critério VALOR
 * o peso é o líquido da linha (`valorLiquido`, quando há ajuste).
 */
const efeitosComDespesas = (efeitos, despesas) => {
  const partes = ratearDespesas(efeitos.map((ef) => ({
    valor_total: ef.valorTotal, quantidade_estoque: ef.quantidadeEstoque, ...(ef.ajustada ? { valor_liquido: ef.valorLiquido } : {}),
  })), despesas);
  return efeitos.map((ef, i) => efeitoComDespesas(ef, partes[i]));
};

// ─── desconto e acréscimo (D-PROD-672) ──────────────────────────────────────

/**
 * Os ajustes da versão nova: a implantação não tem desconto nem acréscimo (não há compra); a conta (`calcularAjustes`)
 * dá o líquido de cada linha, que entra nos efeitos (`valorLiquido`, `ajustada`) e no rateio das despesas.
 * @param {ReturnType<typeof normalizarCriacao>} entrada @param {any[]} efeitos @param {string} natureza
 */
const efeitosComAjustes = (entrada, efeitos, natureza) => {
  const algum = entrada.desconto_geral || entrada.acrescimo_geral || entrada.itens.some((i) => i.desconto || i.acrescimo);
  if (algum && natureza === MOTIVO_IMPLANTACAO) {
    // 400: o corpo é incoerente com o motivo escolhido (a implantação não tem compra).
    throw invalido('o saldo de implantação não tem desconto nem acréscimo; nada foi gravado', { field: 'desconto', reason: 'implantacao_sem_ajustes' });
  }
  const conta = calcularAjustes(entrada.itens.map((item, k) => ({ valor_total: efeitos[k].valorTotal, custo_zero: item.custo_zero, desconto: item.desconto, acrescimo: item.acrescimo })), entrada);
  return {
    conta,
    efeitos: efeitos.map((ef, k) => (conta.linhas[k].ajustada ? { ...ef, valorLiquido: conta.linhas[k].liquido, ajustada: true } : ef)),
  };
};

/** As colunas dos ajustes da linha (nulo = nenhum). @param {any} item linha normalizada @param {any} aj a linha de `calcularAjustes` */
const colunasDosAjustes = (item, aj) => ({
  desconto_tipo: item.desconto?.tipo ?? null, desconto_informado: item.desconto?.informado ?? null,
  valor_desconto: aj.valorDesconto.gt(0) ? paraBanco(aj.valorDesconto, CASAS_CUSTO) : null,
  acrescimo_tipo: item.acrescimo?.tipo ?? null, acrescimo_informado: item.acrescimo?.informado ?? null,
  valor_acrescimo: aj.valorAcrescimo.gt(0) ? paraBanco(aj.valorAcrescimo, CASAS_CUSTO) : null,
});

/** As colunas dos ajustes gerais do cabeçalho (nulo = nenhum). @param {ReturnType<typeof normalizarCriacao>} entrada @param {ReturnType<typeof calcularAjustes>} conta */
const colunasDosAjustesGerais = (entrada, conta) => ({
  desconto_geral_tipo: entrada.desconto_geral?.tipo ?? null, desconto_geral_informado: entrada.desconto_geral?.informado ?? null,
  valor_desconto_geral: conta.valorDescontoGeral ? paraBanco(conta.valorDescontoGeral, CASAS_CUSTO) : null,
  acrescimo_geral_tipo: entrada.acrescimo_geral?.tipo ?? null, acrescimo_geral_informado: entrada.acrescimo_geral?.informado ?? null,
  valor_acrescimo_geral: conta.valorAcrescimoGeral ? paraBanco(conta.valorAcrescimoGeral, CASAS_CUSTO) : null,
});

/** Troca as despesas da entrada pelas novas (apaga e grava de novo; o histórico fica nos eventos). */
const gravarDespesas = async (tx, cli, empresaId, entradaId, despesas) => {
  await tx.entradaEstoqueDespesa.deleteMany({ where: { cliente_id: cli, entrada_id: entradaId } });
  if (!despesas.length) return;
  await tx.entradaEstoqueDespesa.createMany({
    data: despesas.map((d, k) => ({
      cliente_id: cli, empresa_id: empresaId, entrada_id: entradaId, ordem: k + 1, tipo: d.tipo, descricao: d.descricao, valor: d.valor, criterio: d.criterio,
      fornecedor_id: d.fornecedor_id, documento_numero: d.documento_numero,
    })),
  });
};

// ─── criar (confirmar) ──────────────────────────────────────────────────────

const paraAuditoria = (e, itens) => ({
  id: e.id, numero: e.numero, status: e.status, versao: e.versao, revisao: e.revisao, motivo: e.motivo, motivo_id: e.motivo_id ?? null,
  documento_informado: Boolean(e.documento_numero), fornecedor_id: e.fornecedor_id ?? null,
  centro_custo_id: e.centro_custo_id ?? null, centro_resultado_id: e.centro_resultado_id ?? null,
  itens: itens.map((i) => ({ id: i.id, produto_id: i.produto_id, local_estoque_id: i.local_estoque_id, estoque_lote_nota_id: i.estoque_lote_nota_id, movimentacao_estoque_id: i.movimentacao_estoque_id })),
});

/** @param {any} contexto @param {Record<string, any>} corpo */
export const criar = async (contexto, corpo) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const entrada = normalizarCriacao(corpo);
  // D-PROD-673: "Gerar conta a pagar" — o lançamento da Central nasce ligado a esta entrada, na mesma transação.
  const financeiro = corpo.financeiro ?? null;
  const fingerprint = fingerprintDePayload({ ...fingerprintDaCriacao(entrada), ...(financeiro ? { financeiro } : {}) });
  const r = await emTransacao(
    TRANSACAO_LONGA,
    (tx) =>
      executarComIdempotencia(tx, {
        clienteId: cli,
        operationKey: entrada.operation_id,
        tipoOperacao: TIPO_CRIAR,
        fingerprint,
        executar: async () => {
          const empresaId = await exigirEmpresaDoTenant(tx, cli, entrada.empresa_id);
          const tempo = await hojeDaEmpresa(tx, cli, empresaId);
          if (entrada.data_entrada > tempo.hoje) throw invalida('data_entrada', 'data_futura', `a data da entrada é posterior a hoje (${tempo.hoje}) na fazenda`, { hoje: tempo.hoje, fuso: tempo.fuso });
          const motivo = await exigirMotivoAtivo(tx, cli, entrada.motivo_id);
          const natureza = motivo.natureza;
          await exigirVinculosDoCabecalho(tx, cli, empresaId, entrada, natureza);
          const locais = await exigirLocaisEstoque(tx, cli, entrada.itens.map((i) => ({ id: i.local_estoque_id, field: 'local_destino_id', exigirAtivo: true })));
          const produtoIds = await travarProdutosEstoque(tx, cli, empresaId, entrada.itens.map((i) => i.produto_id));
          const produtos = new Map((await tx.produto.findMany({ where: { cliente_id: cli, empresa_id: empresaId, id: { in: produtoIds } }, include: { unidadesConversao: SELECT_CONVERSOES } })).map((p) => [p.id, p]));
          for (const item of entrada.itens) {
            const p = produtos.get(item.produto_id);
            if (!p) throw invalida('produto_id', 'produto_inexistente', 'produto não encontrado nesta fazenda');
            if (!p.ativo) throw invalida('produto_id', 'produto_inativo', 'o produto está inativo');
          }
          if (natureza === MOTIVO_IMPLANTACAO) await exigirImplantacaoElegivel(tx, cli, produtoIds);
          await exigirDocumentoLivre(tx, cli, empresaId, entrada.documento_numero, null, entrada.fornecedor_id ?? null);
          const despesas = entrada.despesas ?? [];
          await exigirDespesasValidas(tx, cli, empresaId, despesas, natureza);
          const brutos = entrada.itens.map((item) => efeitoDoItem(item, /** @type {any} */ (produtos.get(item.produto_id))));
          const { conta, efeitos } = efeitosComAjustes(entrada, brutos, natureza); // D-PROD-672
          const custos = efeitosComDespesas(efeitos, despesas); // D-PROD-576

          const id = randomUUID();
          const numero = String(await reservarNumero(tx, { clienteId: cli, entidade: ENTIDADE, escopoTipo: ESCOPO_TENANT }));
          const agora = new Date();
          const cabecalho = await tx.entradaEstoque.create({
            data: {
              id, cliente_id: cli, empresa_id: empresaId, numero, status: STATUS_CONFIRMADA, versao: 1, revisao: 1, motivo: natureza, motivo_id: motivo.id,
              data_entrada: comoData(entrada.data_entrada), fornecedor_id: entrada.fornecedor_id, documento_numero: entrada.documento_numero,
              documento_chave: chaveNormalizadaDoDocumento(entrada.documento_numero), // D-PROD-671
              centro_custo_id: entrada.centro_custo_id, centro_resultado_id: entrada.centro_resultado_id, observacao: entrada.observacao,
              confirmada_em: agora, confirmada_por_usuario_id: auth.usuarioId ?? null, ...colunasDosAjustesGerais(entrada, conta),
            },
          });
          const base = ROTULOS_DA_NATUREZA[/** @type {keyof typeof ROTULOS_DA_NATUREZA} */ (natureza)];
          const rotulo = { slug: base.slug, texto: natureza === MOTIVO_IMPLANTACAO ? base.texto : `${base.texto}: ${motivo.nome}`.slice(0, 200) };
          const movimentosIds = [];
          const linhas = [];
          for (const [indice, item] of entrada.itens.entries()) {
            const p = /** @type {any} */ (produtos.get(item.produto_id));
            const local = /** @type {any} */ (locais.get(item.local_estoque_id));
            const ef = efeitos[indice];
            const custo = custos[indice];
            const r = await aplicarEntradaDocumentada(tx, contexto, {
              empresaId,
              produto: p,
              local: { id: local.id, nome: local.nome },
              quantidadeKg: ef.quantidadeEstoque,
              custoUnitarioKg: custo.custoKg,
              valorTotal: custo.valorMovimento,
              dia: entrada.data_entrada,
              documento: { numero: entrada.documento_numero, data: entrada.data_entrada },
              motivoSlug: rotulo.slug,
              origem: { operacaoId: id, motivo: rotulo.texto },
              numeroMovimento: numeroMovimentoProvisorio(),
              contextoErro: { field: 'itens', indice },
              lote: { fabricante: item.lote_fabricante ?? null, validade: item.data_validade ?? null }, // D-PROD-282
            });
            movimentosIds.push(r.movimento.id);
            linhas.push(await tx.entradaEstoqueItem.create({
              data: {
                cliente_id: cli, empresa_id: empresaId, entrada_id: id, ordem: indice + 1, produto_id: p.id, local_estoque_id: local.id,
                unidade: item.unidade, quantidade: item.quantidade, fator_kg: paraBanco(ef.fator, CASAS_QUANTIDADE),
                quantidade_estoque: paraBanco(ef.quantidadeEstoque, CASAS_QUANTIDADE), custo_unitario: item.custo_unitario,
                custo_kg: paraBanco(custo.custoKg, CASAS_CUSTO_UNITARIO), valor_total: paraBanco(ef.valorTotal, CASAS_CUSTO), custo_zero: item.custo_zero,
                custo_despesas: custo.parte ? paraBanco(custo.parte, CASAS_CUSTO) : null, ...colunasDosAjustes(item, conta.linhas[indice]),
                lote_fabricante: item.lote_fabricante, data_validade: item.data_validade ? comoData(item.data_validade) : null,
                estoque_lote_nota_id: r.lote.id, movimentacao_estoque_id: r.movimento.id, revisao_inicio: 1,
              },
            }));
          }
          await numerarMovimentos(tx, cli, movimentosIds);
          await gravarDespesas(tx, cli, empresaId, id, despesas);
          await tx.entradaEstoqueEvento.create({
            data: {
              cliente_id: cli, empresa_id: empresaId, entrada_id: id, tipo: 'CONFIRMACAO', revisao_anterior: 0, revisao_nova: 1, versao_anterior: 0, versao_nova: 1,
              motivo: `Entrada ${rotulo.texto.toLowerCase()}`, usuario_id: auth.usuarioId ?? null,
              snapshot_novo: { cabecalho: paraAuditoria(cabecalho, linhas), motivo_nome: motivo.nome, observacao: entrada.observacao, ...(despesas.length ? { despesas } : {}) },
            },
          });
          await registrarEvento(contexto, { acao: 'entrada_estoque.confirmar', entidade: ENTIDADE, entidadeId: id, dadosNovos: { ...paraAuditoria(cabecalho, linhas), ...(despesas.length ? { despesas } : {}) } }, tx);
          // D-PROD-673: o lançamento gerado já ligado (VINCULADO: títulos sim, estoque não — a entrada já movimentou).
          const lancamento = financeiro ? await lancarLigadoAoEstoqueNaTransacao(tx, contexto, { empresaId, lado: 'entrada', documentoEstoqueId: id, financeiro }) : null;
          // D-PROD-671 (J10): documento parecido já lançado → AVISO na resposta (gravou; não bloqueia).
          const avisos = avisoDeSemelhantes(await documentosSemelhantes(tx, cli, empresaId, { lado: 'ENTRADA', documento: entrada.documento_numero, ignorar: id, parceiroId: entrada.fornecedor_id ?? null }));
          const todosAvisos = [...avisos, ...(lancamento?.avisos ?? [])]; // D-PROD-674: + o aviso de quantidade do lançamento gerado
          return { httpStatus: 201, body: { ...(await carregarDetalhe(tx, cli, empresaId, id)), ...(lancamento ? { lancamento_gerado: { id: lancamento.id, numero: lancamento.numero } } : {}), ...(todosAvisos.length ? { avisos: todosAvisos } : {}) } };
        },
      }),
    // D-PROD-253: o mapa do `emTransacao` é `{ erro, conferir }`. Nenhuma unique gravada aqui tem `operation_id`:
    // a idempotência é o recibo (reservado por INSERT … ON CONFLICT DO NOTHING). Sem o alvo do P2002 (produção:
    // papel não dono + RLS), a chave é conferida no recibo depois do rollback: se outra operação já gravou o
    // recibo desta chave, o reenvio com a mesma operation_id cai no replay. Com o alvo, como antes.
    {
      operation_id: {
        erro: () => new AppError('ENTRADA_ESTOQUE_VERSAO_CONFLITO', 'outra operação alterou os mesmos registros; tente de novo com a mesma operation_id'),
        conferir: (tx) =>
          tx.operacaoIdempotente.findFirst({ where: { cliente_id: cli, operation_key: entrada.operation_id, tipo_operacao: TIPO_CRIAR }, select: { id: true } }),
      },
    },
  );
  return { status: r.replay ? 200 : 201, body: { ...r.body, replay: r.replay } };
};

// ─── excluir (estorno integral pelo motor) ──────────────────────────────────

/**
 * Prova fail-closed (contrato A8.3) de que as camadas da entrada NUNCA foram tocadas: camada
 * Disponível, disponível = entrada, custo igual ao da linha (nenhuma reavaliação do poço), nenhuma
 * fatia de consumo (financeiro, abastecimento, atividade) — nem de baixa depois estornada — e nenhuma
 * citação em `lotes_consumidos` (suplementação, transferência). Acima do teto, indeterminada.
 * Lida sob a trava do produto. Qualquer dúvida recusa. D-PROD-271: a mesma prova na edição com substituição
 * (`acao` só muda o texto da recusa).
 * @param {any} tx @param {string} cli @param {any[]} itens @param {string} [acao]
 */
const provaDeCamadaIntocada = async (tx, cli, itens, acao = 'exclusão') => {
  const recusar = (reason, extra) => dependencias(reason, extra, acao);
  for (const item of itens) {
    const loteId = item.estoque_lote_nota_id;
    const base = { item_ordem: item.ordem, lote_id: loteId };
    const [lote] = /** @type {any[]} */ (await tx.$queryRaw`SELECT status, quantidade_entrada, quantidade_disponivel, custo_unitario FROM "EstoqueLoteNota" WHERE cliente_id = ${cli} AND id = ${loteId}`);
    if (!lote) throw recusar('camada_inexistente', base);
    if (lote.status !== 'Disponivel' || !dec(lote.quantidade_disponivel).eq(dec(lote.quantidade_entrada)) || !dec(lote.quantidade_entrada).eq(dec(item.quantidade_estoque))) throw recusar('camada_consumida', base);
    if (!dec(lote.custo_unitario).eq(dec(item.custo_kg))) throw recusar('custo_reavaliado', base);
    // D-PROD-314: a fatia de um dependente cujo movimento é de um par já excluído COM recálculo (fora da sequência)
    // não é consumo da camada.
    const fatias = /** @type {any[]} */ (await tx.$queryRaw`SELECT (
        (SELECT count(*) FROM "OperacaoFinanceiraConsumoLote" f JOIN "OperacaoFinanceiraItem" i ON i.cliente_id = f.cliente_id AND i.id = f.item_id
          LEFT JOIN "MovimentacaoEstoque" m ON m.cliente_id = i.cliente_id AND m.id = i.movimentacao_estoque_id
          WHERE f.cliente_id = ${cli} AND f.estoque_lote_nota_id = ${loteId} AND NOT starts_with(COALESCE(m.movimentacao_grupo_id, ''), ${MARCA_EXCLUSAO_RECALCULO})) +
        (SELECT count(*) FROM "AbastecimentoBemConsumoLote" f JOIN "AbastecimentoBem" b ON b.cliente_id = f.cliente_id AND b.id = f.abastecimento_id
          LEFT JOIN "MovimentacaoEstoque" m ON m.cliente_id = b.cliente_id AND m.id = b.movimentacao_estoque_id
          WHERE f.cliente_id = ${cli} AND f.estoque_lote_nota_id = ${loteId} AND NOT starts_with(COALESCE(m.movimentacao_grupo_id, ''), ${MARCA_EXCLUSAO_RECALCULO})))::int AS n`);
    if (fatias[0].n > 0) throw recusar('consumo_estornado', base);
    const [{ n: comFatias }] = /** @type {any[]} */ (await tx.$queryRaw`SELECT count(*)::int AS n FROM "MovimentacaoEstoque" WHERE cliente_id = ${cli} AND produto_id = ${item.produto_id} AND lotes_consumidos IS NOT NULL`);
    if (comFatias > TETO_MOVIMENTOS_COM_FATIAS) throw recusar('prova_indeterminada', { ...base, volume: comFatias });
    if (comFatias > 0) {
      // D-PROD-314: um par já excluído COM recálculo está fora da sequência (o recálculo refez as camadas sem ele): a
      // fatia que ele ainda guarda não é consumo da camada.
      const citada = /** @type {any[]} */ (await tx.$queryRaw`SELECT 1 FROM "MovimentacaoEstoque" WHERE cliente_id = ${cli} AND produto_id = ${item.produto_id} AND lotes_consumidos IS NOT NULL
        AND NOT starts_with(COALESCE(movimentacao_grupo_id, ''), ${MARCA_EXCLUSAO_RECALCULO})
        AND position(${loteId} in lotes_consumidos::text) > 0 LIMIT 1`);
      if (citada.length) throw recusar('camada_citada_em_baixa', base);
    }
  }
};

/**
 * D-PROD-671: a entrada ligada a um lançamento CONFIRMADO da Central (a compra que a paga, com efeito VINCULADO) não
 * é excluída: cancele ou exclua o lançamento antes (o cancelamento desfaz o vínculo). 422, nada gravado.
 * @param {any} tx @param {string} cli @param {any} atual
 */
const exigirSemVinculoAtivo = async (tx, cli, atual) => {
  if (!atual.operacao_financeira_id) return;
  const op = await tx.operacaoFinanceira.findUnique({ where: { cliente_id_id: { cliente_id: cli, id: atual.operacao_financeira_id } }, select: { numero: true, status: true } });
  if (!op || op.status !== 'CONFIRMADO') return;
  throw new AppError('ENTRADA_ESTOQUE_VINCULADA', `esta entrada está ligada ao lançamento financeiro nº ${op.numero}; cancele ou exclua o lançamento antes; nada foi gravado`, {
    details: { field: 'operacao_financeira_id', reason: 'vinculada_a_lancamento', lancamento_numero: op.numero },
  });
};

/** @param {any} contexto @param {string} id @param {Record<string, any>} corpo */
export const excluir = async (contexto, id, corpo) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const e = normalizarExclusao(id, corpo);
  const fingerprint = fingerprintDePayload(fingerprintDaExclusao(e));
  const r = await emTransacao(
    TRANSACAO_LONGA,
    (tx) =>
      executarComIdempotencia(tx, {
        clienteId: cli,
        operationKey: e.operation_id,
        tipoOperacao: TIPO_EXCLUIR,
        fingerprint,
        executar: async () => {
          const empresaId = await exigirEmpresaDoTenant(tx, cli, e.empresa_id);
          const tempo = await hojeDaEmpresa(tx, cli, empresaId);
          const [atual] = /** @type {any[]} */ (await tx.$queryRaw`SELECT * FROM "EntradaEstoque" WHERE cliente_id = ${cli} AND empresa_id = ${empresaId} AND id = ${id} FOR UPDATE`);
          if (!atual) throw naoEncontrada();
          if (atual.status !== STATUS_CONFIRMADA) throw statusInvalido(atual.status);
          if (!Number.isInteger(e.versao) || e.versao !== atual.versao) throw versaoConflito();
          await exigirSemVinculoAtivo(tx, cli, atual); // D-PROD-671
          const itens = await tx.entradaEstoqueItem.findMany({ where: { cliente_id: cli, entrada_id: id, revisao_fim: null }, orderBy: [{ ordem: 'asc' }], include: { localEstoque: { select: { nome: true } } } });
          if (!itens.length) throw statusInvalido('sem_linhas_vigentes');
          await exigirLocaisEstoque(tx, cli, itens.map((i) => ({ id: i.local_estoque_id, field: 'local_destino_id', exigirAtivo: false })));
          await travarProdutosEstoque(tx, cli, empresaId, itens.map((i) => i.produto_id));
          // D-PROD-273 (fatia 5): com outro movimento do produto no depósito depois, a exclusão RECALCULA o que veio
          // depois (prova antes de gravar; saldo negativo em qualquer ponto → 409, nada gravado; sem estorno exato como
          // saída). Sem nada depois: a prova da camada intocada e o estorno exato de sempre.
          const planos = await planejarExclusaoComRecalculo(tx, cli, {
            empresaId, movimentos: itens.map((i) => ({ id: i.movimentacao_estoque_id, produtoId: i.produto_id, localId: i.local_estoque_id })),
            // camada inteira e nenhuma saída válida depois (a mesma prova da prévia): o estorno exato de antes é a saída
            intacto: (movimentoId) => entradaIntocada(tx, cli, movimentoId),
          });
          const peloRecalculo = new Set(camadasPeloRecalculo(planos));
          // A prova de sempre só onde nada veio depois (sem plano); com plano, a prova é a do recálculo (ou `entradaIntocada`).
          const comPlano = new Set(planos.flatMap((p) => p.excluirIds));
          await provaDeCamadaIntocada(tx, cli, itens.filter((i) => !comPlano.has(i.movimentacao_estoque_id)));
          const motivoEstorno = `Exclusão da entrada ${atual.numero}: ${e.motivo}`.slice(0, 255);
          let estornos;
          try {
            estornos = await estornarEntradaDocumentada(tx, contexto, {
              empresaId,
              itens: itens.map((i) => ({
                produto_id: i.produto_id, local_estoque_id: i.local_estoque_id, local_estoque_nome: i.localEstoque?.nome, movimentacao_estoque_id: i.movimentacao_estoque_id,
                estoque_lote_nota_id: i.estoque_lote_nota_id, quantidade_estoque: i.quantidade_estoque.toString(), ordem: i.ordem, consumos: [],
              })),
              dia: tempo.hoje,
              documento: { numero: atual.documento_numero, data: tempo.hoje },
              origem: { operacaoId: id, motivoEstorno },
              numeroMovimento: numeroMovimentoProvisorio,
              camadaPeloRecalculo: peloRecalculo,
            });
          } catch (erro) {
            if (/** @type {any} */ (erro)?.code === 'ESTOQUE_JA_CONSUMIDO') throw dependencias(/** @type {any} */ (erro).details?.reason ?? 'estoque_ja_consumido', { lote_id: /** @type {any} */ (erro).details?.lote_id });
            throw erro;
          }
          for (const [indice, item] of itens.entries()) {
            await tx.entradaEstoqueItem.update({ where: { cliente_id_id: { cliente_id: cli, id: item.id } }, data: { movimentacao_estorno_id: estornos[indice], revisao_fim: atual.revisao } });
          }
          const recalculo = planos.length
            ? await aplicarExclusaoComRecalculo(tx, contexto, planos, {
              empresaId, motivo: motivoEstorno, origem: 'entrada_documentada', estornos: new Map(itens.map((item, k) => [item.movimentacao_estoque_id, estornos[k]])),
            })
            : null;
          await numerarMovimentos(tx, cli, estornos);
          const depois = await tx.entradaEstoque.update({
            where: { cliente_id_id: { cliente_id: cli, id } },
            data: { status: STATUS_EXCLUIDA, versao: atual.versao + 1, excluida_em: new Date(), excluida_por_usuario_id: auth.usuarioId ?? null, motivo_exclusao: e.motivo, excluida_de: STATUS_CONFIRMADA },
          });
          await tx.entradaEstoqueEvento.create({
            data: {
              cliente_id: cli, empresa_id: empresaId, entrada_id: id, tipo: 'EXCLUSAO', revisao_anterior: atual.revisao, revisao_nova: atual.revisao, versao_anterior: atual.versao,
              versao_nova: atual.versao + 1, motivo: e.motivo, usuario_id: auth.usuarioId ?? null,
              snapshot_anterior: { status: atual.status, motivo: atual.motivo, itens: itens.map((i) => ({ id: i.id, produto_id: i.produto_id, estoque_lote_nota_id: i.estoque_lote_nota_id, movimentacao_estoque_id: i.movimentacao_estoque_id, quantidade_estoque: d4(i.quantidade_estoque) })) },
              snapshot_novo: { status: depois.status, estornos },
            },
          });
          await registrarEvento(contexto, {
            acao: 'entrada_estoque.excluir', entidade: ENTIDADE, entidadeId: id,
            dadosAnteriores: { status: atual.status, versao: atual.versao }, dadosNovos: { status: depois.status, versao: depois.versao, motivo_informado: true, estornos, recalculo },
          }, tx);
          const detalhe = await carregarDetalhe(tx, cli, empresaId, id);
          await guardarNaLixeira(contexto, tx, { entidade: ENTIDADE, id, empresaId, nome: [`Entrada ${atual.numero}`, detalhe.fornecedor_nome ?? detalhe.motivo_nome].filter(Boolean).join(' · ') }); // D-PROD-730
          return { httpStatus: 200, body: { ...detalhe, recalculo } };
        },
      }),
  );
  return { status: 200, body: { ...r.body, replay: r.replay } };
};

// ─── editar (D-PROD-271: METADADOS ou SUBSTITUICAO) ─────────────────────────

/** Linha vigente → forma comparável e do snapshot (decimais canônicos, dias em AAAA-MM-DD, ids dos fatos). */
const linhaDoSnapshot = (i) => ({
  id: i.id, ordem: i.ordem, produto_id: i.produto_id, local_estoque_id: i.local_estoque_id, unidade: i.unidade,
  quantidade: d4(i.quantidade), fator_kg: d4(i.fator_kg), quantidade_estoque: d4(i.quantidade_estoque),
  custo_unitario: c8(i.custo_unitario), custo_kg: c8(i.custo_kg), valor_total: c4(i.valor_total), custo_zero: i.custo_zero,
  custo_despesas: i.custo_despesas === null || i.custo_despesas === undefined ? null : c4(i.custo_despesas), // D-PROD-576
  // D-PROD-672: só na linha com ajuste (o snapshot da linha sem ajuste é o mesmo de antes).
  ...(i.desconto_tipo || i.acrescimo_tipo || i.valor_desconto != null || i.valor_acrescimo != null ? {
    desconto: ajusteParaCorpo(ajustesDaLinha(i).desconto), acrescimo: ajusteParaCorpo(ajustesDaLinha(i).acrescimo),
    valor_desconto: c4(valoresDaLinha(i).valorDesconto), valor_acrescimo: c4(valoresDaLinha(i).valorAcrescimo),
  } : {}),
  lote_fabricante: i.lote_fabricante ?? null, data_validade: i.data_validade ? diaDe(i.data_validade) : null,
  estoque_lote_nota_id: i.estoque_lote_nota_id, movimentacao_estoque_id: i.movimentacao_estoque_id, movimentacao_estorno_id: i.movimentacao_estorno_id ?? null,
  revisao_inicio: i.revisao_inicio, revisao_fim: i.revisao_fim ?? null,
});
const cabecalhoDoSnapshot = (e) => ({
  numero: e.numero, status: e.status, versao: e.versao, revisao: e.revisao, motivo: e.motivo, motivo_id: e.motivo_id ?? null,
  data_entrada: diaDe(e.data_entrada), fornecedor_id: e.fornecedor_id ?? null, documento_numero: e.documento_numero ?? null,
  centro_custo_id: e.centro_custo_id ?? null, centro_resultado_id: e.centro_resultado_id ?? null, observacao: e.observacao ?? null,
  // D-PROD-672: só com ajuste geral (o snapshot sem ajuste é o mesmo de antes).
  ...(e.desconto_geral_tipo ? { desconto_geral: ajusteParaCorpo(ajustesGeraisDe(e).desconto_geral), valor_desconto_geral: c4(e.valor_desconto_geral) } : {}),
  ...(e.acrescimo_geral_tipo ? { acrescimo_geral: ajusteParaCorpo(ajustesGeraisDe(e).acrescimo_geral), valor_acrescimo_geral: c4(e.valor_acrescimo_geral) } : {}),
});

/**
 * METADADOS: só a observação (o cabeçalho já travado). Não mexe no estoque; versão e revisão sobem.
 * @param {any} tx @param {any} contexto @param {{ cli: string, empresaId: string, atual: any, motivoEdicao: string, observacao: string|null }} a
 */
const gravarMetadados = async (tx, contexto, a) => {
  const { cli, empresaId, atual } = a;
  const auth = exigirAuthContext(contexto?.auth);
  if (a.observacao === atual.observacao) throw invalida('observacao', 'nada_a_alterar', 'nada mudou na entrada');
  await tx.entradaEstoque.update({ where: { cliente_id_id: { cliente_id: cli, id: atual.id } }, data: { observacao: a.observacao, versao: atual.versao + 1, revisao: atual.revisao + 1 } });
  await tx.entradaEstoqueEvento.create({
    data: {
      cliente_id: cli, empresa_id: empresaId, entrada_id: atual.id, tipo: 'EDICAO', modo: MODO_METADADOS, revisao_anterior: atual.revisao, revisao_nova: atual.revisao + 1,
      versao_anterior: atual.versao, versao_nova: atual.versao + 1, motivo: a.motivoEdicao, usuario_id: auth.usuarioId ?? null,
      snapshot_anterior: { observacao: atual.observacao }, snapshot_novo: { observacao: a.observacao },
    },
  });
  await registrarEvento(contexto, {
    acao: 'entrada_estoque.editar', entidade: ENTIDADE, entidadeId: atual.id,
    dadosAnteriores: { versao: atual.versao, revisao: atual.revisao }, dadosNovos: { versao: atual.versao + 1, revisao: atual.revisao + 1, modo: MODO_METADADOS, motivo_informado: true },
  }, tx);
};

/** Cabeçalho travado (FOR UPDATE), CONFIRMADA e na versão lida. */
const travarCabecalhoEditavel = async (tx, cli, empresaId, id, versao) => {
  const [atual] = /** @type {any[]} */ (await tx.$queryRaw`SELECT * FROM "EntradaEstoque" WHERE cliente_id = ${cli} AND empresa_id = ${empresaId} AND id = ${id} FOR UPDATE`);
  if (!atual) throw naoEncontrada();
  if (atual.status !== STATUS_CONFIRMADA) throw statusInvalido(atual.status);
  if (!Number.isInteger(versao) || versao !== atual.versao) throw versaoConflito();
  return atual;
};

/**
 * D-PROD-670 — a edição com substituição é a versão nova COMPLETA: o corpo que não traz o desconto/acréscimo geral ou
 * da linha (D-PROD-672) que a entrada GRAVADA tem é recusado (422 `ENTRADA_ESTOQUE_INVALIDA`, reason
 * `ajustes_ausentes_na_edicao`, `field` e, na linha, `indice`), antes de qualquer escrita. A chave explícita (null para
 * tirar) passa; entrada sem ajuste: nada muda. As despesas não entram: ausentes no corpo, as vigentes já ficam
 * (D-PROD-576). Linhas por ordem (a vigente de `ordem` k ↔ `itens[k-1]` do corpo), como a substituição as recria.
 * @param {any} atual  cabeçalho gravado (sob trava) @param {any[]} vigentes  linhas vigentes, por ordem @param {Record<string, any>} corpo
 */
const exigirAjustesNaEdicao = (atual, vigentes, corpo) => {
  const gerais = ajustesGeraisDe(atual);
  const documento = ['desconto_geral', 'acrescimo_geral'].filter((k) => gerais[/** @type {'desconto_geral'|'acrescimo_geral'} */ (k)]);
  const linhas = vigentes.map((i) => {
    const a = ajustesDaLinha(i);
    return [...(a.desconto ? ['desconto'] : []), ...(a.acrescimo ? ['acrescimo'] : [])];
  });
  const falta = ajusteAusenteNaEdicao({ documento, linhas }, corpo);
  if (falta) throw invalida(falta.field, MOTIVO_AJUSTES_AUSENTES, mensagemAjusteAusente(falta), falta.indice === undefined ? {} : { indice: falta.indice });
};

/**
 * SUBSTITUICAO (D-PROD-271), já dentro do recibo idempotente: valida a versão nova como a criação, trava os
 * produtos de antes ∪ depois, prova que nada mexeu nas camadas vigentes (a prova da exclusão), estorna as
 * linhas vigentes pelo motor, lança as novas pelo motor e grava cabeçalho, evento e auditoria.
 * Fisicamente igual à vigente → só a observação (METADADOS), sem prova nem estorno.
 * @param {any} tx @param {any} contexto @param {ReturnType<typeof normalizarEdicao> & { entrada: ReturnType<typeof normalizarCriacao> }} e
 * @param {Record<string, any>} [corpo]  o corpo cru do PATCH (D-PROD-670: a trava dos ajustes vê a chave ausente)
 */
const substituir = async (tx, contexto, e, corpo = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const nova = e.entrada;
  const empresaId = await exigirEmpresaDoTenant(tx, cli, nova.empresa_id);
  const tempo = await hojeDaEmpresa(tx, cli, empresaId);
  const atual = await travarCabecalhoEditavel(tx, cli, empresaId, e.id, e.versao);
  if (nova.data_entrada > tempo.hoje) throw invalida('data_entrada', 'data_futura', `a data da entrada é posterior a hoje (${tempo.hoje}) na fazenda`, { hoje: tempo.hoje, fuso: tempo.fuso });
  const motivo = await exigirMotivoAtivo(tx, cli, nova.motivo_id);
  const natureza = motivo.natureza;
  await exigirVinculosDoCabecalho(tx, cli, empresaId, nova, natureza);
  const vigentes = await tx.entradaEstoqueItem.findMany({ where: { cliente_id: cli, entrada_id: e.id, revisao_fim: null }, orderBy: [{ ordem: 'asc' }], include: { localEstoque: { select: { nome: true } } } });
  if (!vigentes.length) throw statusInvalido('sem_linhas_vigentes');
  exigirAjustesNaEdicao(atual, vigentes, corpo); // D-PROD-670: antes de qualquer escrita
  const locais = await exigirLocaisEstoque(tx, cli, [
    ...nova.itens.map((i) => ({ id: i.local_estoque_id, field: 'local_destino_id', exigirAtivo: true })),
    ...vigentes.map((i) => ({ id: i.local_estoque_id, field: 'local_destino_id', exigirAtivo: false })),
  ]);
  // Uma chamada só: as travas dos produtos de ANTES e de DEPOIS saem na ordem canônica (sem deadlock entre edições).
  await travarProdutosEstoque(tx, cli, empresaId, [...vigentes.map((i) => i.produto_id), ...nova.itens.map((i) => i.produto_id)]);
  const novosIds = [...new Set(nova.itens.map((i) => i.produto_id))];
  const produtos = new Map((await tx.produto.findMany({ where: { cliente_id: cli, empresa_id: empresaId, id: { in: novosIds } }, include: { unidadesConversao: SELECT_CONVERSOES } })).map((p) => [p.id, p]));
  for (const item of nova.itens) {
    const p = produtos.get(item.produto_id);
    if (!p) throw invalida('produto_id', 'produto_inexistente', 'produto não encontrado nesta fazenda');
    if (!p.ativo) throw invalida('produto_id', 'produto_inativo', 'o produto está inativo');
  }
  // D-PROD-674: ligada a um lançamento confirmado, a edição mantém o fornecedor e os produtos dele.
  await exigirLancamentoLigadoNaEdicao(tx, cli, atual, { lado: 'entrada', produtoIds: novosIds, fornecedorId: nova.fornecedor_id ?? null });
  // A trava do documento na mesma posição da criação (depois dos produtos, antes das camadas); a própria entrada não conflita.
  await exigirDocumentoLivre(tx, cli, empresaId, nova.documento_numero, e.id, nova.fornecedor_id ?? null);
  // D-PROD-576: despesas ausentes no corpo → as vigentes ficam (rateadas de novo sobre as linhas novas); [] → nenhuma.
  const despesasAntes = await despesasVigentes(tx, cli, e.id);
  const despesas = nova.despesas ?? despesasAntes;
  await exigirDespesasValidas(tx, cli, empresaId, despesas, natureza);
  const brutos = nova.itens.map((item) => efeitoDoItem(item, /** @type {any} */ (produtos.get(item.produto_id))));
  const { conta, efeitos } = efeitosComAjustes(nova, brutos, natureza); // D-PROD-672
  const custos = efeitosComDespesas(efeitos, despesas);
  const fisicoAtual = {
    motivo_id: atual.motivo_id ?? null, data_entrada: diaDe(atual.data_entrada), fornecedor_id: atual.fornecedor_id ?? null, documento_numero: atual.documento_numero ?? null,
    centro_custo_id: atual.centro_custo_id ?? null, centro_resultado_id: atual.centro_resultado_id ?? null, ...ajustesGeraisDe(atual), // D-PROD-672
  };
  const linhasAtuais = vigentes.map(linhaDoSnapshot);
  if (mesmaVersaoFisica(fisicoAtual, vigentes.map((i, k) => ({ ...linhasAtuais[k], ...ajustesDaLinha(i) })), nova, despesasAntes)) {
    await gravarMetadados(tx, contexto, { cli, empresaId, atual, motivoEdicao: e.motivo_edicao, observacao: nova.observacao });
    return { httpStatus: 200, body: await carregarDetalhe(tx, cli, empresaId, e.id) };
  }

  // "Nada mexeu depois": a MESMA prova da exclusão, sob a trava dos produtos.
  await provaDeCamadaIntocada(tx, cli, vigentes, 'edição');
  let estornos;
  try {
    estornos = await estornarEntradaDocumentada(tx, contexto, {
      empresaId,
      itens: vigentes.map((i) => ({
        produto_id: i.produto_id, local_estoque_id: i.local_estoque_id, local_estoque_nome: i.localEstoque?.nome, movimentacao_estoque_id: i.movimentacao_estoque_id,
        estoque_lote_nota_id: i.estoque_lote_nota_id, quantidade_estoque: i.quantidade_estoque.toString(), ordem: i.ordem, consumos: [],
      })),
      dia: tempo.hoje,
      documento: { numero: atual.documento_numero, data: tempo.hoje },
      origem: { operacaoId: e.id, motivoEstorno: `Edição da entrada ${atual.numero}: ${e.motivo_edicao}`.slice(0, 255) },
      revisao: true,
      numeroMovimento: numeroMovimentoProvisorio,
    });
  } catch (erro) {
    if (/** @type {any} */ (erro)?.code === 'ESTOQUE_JA_CONSUMIDO') throw dependencias(/** @type {any} */ (erro).details?.reason ?? 'estoque_ja_consumido', { lote_id: /** @type {any} */ (erro).details?.lote_id }, 'edição');
    throw erro;
  }
  for (const [indice, item] of vigentes.entries()) {
    await tx.entradaEstoqueItem.update({ where: { cliente_id_id: { cliente_id: cli, id: item.id } }, data: { movimentacao_estorno_id: estornos[indice], revisao_fim: atual.revisao } });
  }
  // Depois do estorno: as linhas antigas (já estornadas) não contam como implantação ativa nem como histórico.
  if (natureza === MOTIVO_IMPLANTACAO) await exigirImplantacaoElegivel(tx, cli, novosIds);

  const revisaoNova = atual.revisao + 1;
  const base = ROTULOS_DA_NATUREZA[/** @type {keyof typeof ROTULOS_DA_NATUREZA} */ (natureza)];
  const rotulo = { slug: base.slug, texto: natureza === MOTIVO_IMPLANTACAO ? base.texto : `${base.texto}: ${motivo.nome}`.slice(0, 200) };
  const novosMovimentos = [];
  const linhas = [];
  for (const [indice, item] of nova.itens.entries()) {
    const p = /** @type {any} */ (produtos.get(item.produto_id));
    const local = /** @type {any} */ (locais.get(item.local_estoque_id));
    const ef = efeitos[indice];
    const custo = custos[indice];
    const r = await aplicarEntradaDocumentada(tx, contexto, {
      empresaId,
      produto: p,
      local: { id: local.id, nome: local.nome },
      quantidadeKg: ef.quantidadeEstoque,
      custoUnitarioKg: custo.custoKg,
      valorTotal: custo.valorMovimento,
      dia: nova.data_entrada,
      documento: { numero: nova.documento_numero, data: nova.data_entrada },
      motivoSlug: rotulo.slug,
      origem: { operacaoId: e.id, motivo: rotulo.texto },
      numeroMovimento: numeroMovimentoProvisorio(),
      contextoErro: { field: 'itens', indice },
      lote: { fabricante: item.lote_fabricante ?? null, validade: item.data_validade ?? null }, // D-PROD-282
    });
    novosMovimentos.push(r.movimento.id);
    linhas.push(await tx.entradaEstoqueItem.create({
      data: {
        cliente_id: cli, empresa_id: empresaId, entrada_id: e.id, ordem: indice + 1, produto_id: p.id, local_estoque_id: local.id,
        unidade: item.unidade, quantidade: item.quantidade, fator_kg: paraBanco(ef.fator, CASAS_QUANTIDADE),
        quantidade_estoque: paraBanco(ef.quantidadeEstoque, CASAS_QUANTIDADE), custo_unitario: item.custo_unitario,
        custo_kg: paraBanco(custo.custoKg, CASAS_CUSTO_UNITARIO), valor_total: paraBanco(ef.valorTotal, CASAS_CUSTO), custo_zero: item.custo_zero,
        custo_despesas: custo.parte ? paraBanco(custo.parte, CASAS_CUSTO) : null, ...colunasDosAjustes(item, conta.linhas[indice]),
        lote_fabricante: item.lote_fabricante, data_validade: item.data_validade ? comoData(item.data_validade) : null,
        estoque_lote_nota_id: r.lote.id, movimentacao_estoque_id: r.movimento.id, revisao_inicio: revisaoNova,
      },
    }));
  }
  // Estornos primeiro, novos depois: a sequência segue a ordem real dos fatos.
  await numerarMovimentos(tx, cli, [...estornos, ...novosMovimentos]);
  if (!mesmasDespesas(despesasAntes, despesas)) await gravarDespesas(tx, cli, empresaId, e.id, despesas);
  const depois = await tx.entradaEstoque.update({
    where: { cliente_id_id: { cliente_id: cli, id: e.id } },
    data: {
      motivo: natureza, motivo_id: motivo.id, data_entrada: comoData(nova.data_entrada), fornecedor_id: nova.fornecedor_id, documento_numero: nova.documento_numero,
      documento_chave: chaveNormalizadaDoDocumento(nova.documento_numero), // D-PROD-671
      centro_custo_id: nova.centro_custo_id, centro_resultado_id: nova.centro_resultado_id, observacao: nova.observacao,
      versao: atual.versao + 1, revisao: revisaoNova, ...colunasDosAjustesGerais(nova, conta), // D-PROD-672
    },
  });
  const encerradas = linhasAtuais.map((l, indice) => ({ ...l, movimentacao_estorno_id: estornos[indice], revisao_fim: atual.revisao }));
  await tx.entradaEstoqueEvento.create({
    data: {
      cliente_id: cli, empresa_id: empresaId, entrada_id: e.id, tipo: 'EDICAO', modo: MODO_SUBSTITUICAO, revisao_anterior: atual.revisao, revisao_nova: revisaoNova,
      versao_anterior: atual.versao, versao_nova: atual.versao + 1, motivo: e.motivo_edicao, usuario_id: auth.usuarioId ?? null,
      snapshot_anterior: { cabecalho: cabecalhoDoSnapshot(atual), itens: encerradas, ...(despesasAntes.length ? { despesas: despesasAntes } : {}) },
      snapshot_novo: { cabecalho: cabecalhoDoSnapshot(depois), motivo_nome: motivo.nome, itens: linhas.map(linhaDoSnapshot), estornos, ...(despesas.length ? { despesas } : {}) },
    },
  });
  await registrarEvento(contexto, {
    acao: 'entrada_estoque.editar', entidade: ENTIDADE, entidadeId: e.id,
    dadosAnteriores: { ...paraAuditoria(atual, vigentes), modo: MODO_SUBSTITUICAO },
    dadosNovos: { ...paraAuditoria(depois, linhas), modo: MODO_SUBSTITUICAO, motivo_informado: true, estornos },
  }, tx);
  const avisos = avisoDeSemelhantes(await documentosSemelhantes(tx, cli, empresaId, { lado: 'ENTRADA', documento: nova.documento_numero, ignorar: e.id, parceiroId: nova.fornecedor_id ?? null }));
  return { httpStatus: 200, body: { ...(await carregarDetalhe(tx, cli, empresaId, e.id)), ...(avisos.length ? { avisos } : {}) } };
};

/**
 * D-PROD-271 — PATCH da entrada. METADADOS (só observação): CAS de versão, sem recibo, corpo = detalhe.
 * SUBSTITUICAO (campo físico; corpo = versão nova completa): idempotente por `operation_id` (replay 200 com
 * `replay: true`; o mesmo `operation_id` com outro corpo → IDEMPOTENCY_CONFLICT).
 * @param {any} contexto @param {string} id @param {Record<string, any>} corpo
 * @returns {Promise<{ status: number, body: Record<string, any> }>}
 */
export const editar = async (contexto, id, corpo) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const e = normalizarEdicao(id, corpo);
  if (e.modo === MODO_METADADOS) {
    const body = await emTransacao(TRANSACAO_CURTA, async (tx) => {
      const empresaId = await exigirEmpresaDoTenant(tx, cli, e.empresa_id);
      const atual = await travarCabecalhoEditavel(tx, cli, empresaId, id, e.versao);
      const observacao = e.observacao === undefined ? atual.observacao : e.observacao;
      await gravarMetadados(tx, contexto, { cli, empresaId, atual, motivoEdicao: e.motivo_edicao, observacao });
      return carregarDetalhe(tx, cli, empresaId, id);
    });
    return { status: 200, body };
  }
  const sub = /** @type {any} */ (e);
  const fingerprint = fingerprintDePayload(fingerprintDaSubstituicao(sub));
  const r = await emTransacao(
    TRANSACAO_LONGA,
    (tx) => executarComIdempotencia(tx, { clienteId: cli, operationKey: sub.entrada.operation_id, tipoOperacao: TIPO_EDITAR, fingerprint, executar: () => substituir(tx, contexto, sub, corpo) }),
    // D-PROD-253: o mesmo molde do `criar` (mapa `{ erro, conferir }`; sem o alvo do P2002, a chave é conferida
    // no recibo depois do rollback e o reenvio com a mesma operation_id cai no replay).
    {
      operation_id: {
        erro: () => new AppError('ENTRADA_ESTOQUE_VERSAO_CONFLITO', 'outra operação alterou os mesmos registros; tente de novo com a mesma operation_id'),
        conferir: (tx) =>
          tx.operacaoIdempotente.findFirst({ where: { cliente_id: cli, operation_key: sub.entrada.operation_id, tipo_operacao: TIPO_EDITAR }, select: { id: true } }),
      },
    },
  );
  return { status: 200, body: { ...r.body, replay: r.replay } };
};

// ─── despesas que chegam depois (D-PROD-576) ────────────────────────────────

/**
 * O custo por unidade de estoque da linha SEM despesas: o gravado quando ela não tinha despesa; senão, o da conta da
 * criação (`efeitoDoItem`) se a conversão do produto ainda dá a mesma quantidade; senão, valor ÷ quantidade.
 */
const custoSemDespesas = (item, produto) => {
  if (item.custo_despesas === null || item.custo_despesas === undefined || !dec(item.custo_despesas).gt(0)) return dec(item.custo_kg);
  // D-PROD-672: a linha com desconto ou acréscimo parte do líquido (a mesma conta da criação, `efeitoComDespesas`).
  const v = valoresDaLinha(item);
  if (v.ajustada) return v.liquido.dividedBy(dec(item.quantidade_estoque)).toDecimalPlaces(CASAS_CUSTO_UNITARIO);
  try {
    const ef = efeitoDoItem({ unidade: item.unidade, quantidade: d4(item.quantidade), custo_unitario: c8(item.custo_unitario) }, produto);
    if (dec(ef.quantidadeEstoque).eq(dec(item.quantidade_estoque))) return dec(ef.custoKg);
  } catch {
    // a unidade deixou de valer no produto: a conta de reserva abaixo
  }
  return dec(item.valor_total).dividedBy(dec(item.quantidade_estoque)).toDecimalPlaces(CASAS_CUSTO_UNITARIO);
};

/**
 * D-PROD-576 — a fatura que chega depois (POST /estoque/entradas/:id/despesas): troca as despesas da entrada (a lista
 * nova e completa; vazia tira todas), refaz o custo de cada linha (camada, movimento e linha) e, pelo recálculo, o
 * custo médio de tudo que veio depois no depósito (saídas, transferências, dependentes). Idempotente por
 * `operation_id`, com CAS de versão. Uma saída por lote (ou legada) que já gravou o custo do lote desta entrada →
 * 409 `custo_gravado_reavaliado`, nada muda.
 * @param {any} contexto @param {string} id @param {Record<string, any>} corpo
 */
export const reavaliarDespesas = async (contexto, id, corpo) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const e = normalizarDespesasDepois(id, corpo);
  const fingerprint = fingerprintDePayload(fingerprintDasDespesasDepois(e));
  const r = await emTransacao(
    TRANSACAO_LONGA,
    (tx) =>
      executarComIdempotencia(tx, {
        clienteId: cli,
        operationKey: e.operation_id,
        tipoOperacao: TIPO_DESPESAS,
        fingerprint,
        executar: async () => {
          const empresaId = await exigirEmpresaDoTenant(tx, cli, e.empresa_id);
          const atual = await travarCabecalhoEditavel(tx, cli, empresaId, id, e.versao);
          await exigirDespesasValidas(tx, cli, empresaId, e.despesas, atual.motivo);
          const antes = await despesasVigentes(tx, cli, id);
          if (mesmasDespesas(antes, e.despesas)) throw invalida('despesas', 'nada_a_alterar', 'nada mudou nas despesas');
          const vigentes = await tx.entradaEstoqueItem.findMany({ where: { cliente_id: cli, entrada_id: id, revisao_fim: null }, orderBy: [{ ordem: 'asc' }] });
          if (!vigentes.length) throw statusInvalido('sem_linhas_vigentes');
          const produtoIds = await travarProdutosEstoque(tx, cli, empresaId, vigentes.map((i) => i.produto_id));
          const produtos = new Map((await tx.produto.findMany({ where: { cliente_id: cli, empresa_id: empresaId, id: { in: produtoIds } }, include: { unidadesConversao: SELECT_CONVERSOES } })).map((p) => [p.id, p]));
          // D-PROD-672: a linha com desconto ou acréscimo leva o líquido (peso do critério VALOR e base do custo).
          const efeitos = vigentes.map((i) => {
            const v = valoresDaLinha(i);
            return {
              quantidadeEstoque: dec(i.quantidade_estoque), valorTotal: dec(i.valor_total), custoKg: custoSemDespesas(i, produtos.get(i.produto_id)),
              ...(v.ajustada ? { valorLiquido: v.liquido, ajustada: true } : {}),
            };
          });
          const custos = efeitosComDespesas(efeitos, e.despesas);

          /** @type {Map<string, string[]>} os movimentos de entrada que mudam de custo, por produto */
          const porProduto = new Map();
          const linhasAntes = vigentes.map(linhaDoSnapshot);
          for (const [k, item] of vigentes.entries()) {
            const custo = custos[k];
            const custoKg = paraBanco(custo.custoKg, CASAS_CUSTO_UNITARIO);
            const parte = custo.parte ? paraBanco(custo.parte, CASAS_CUSTO) : null;
            const mov = await tx.movimentacaoEstoque.findFirst({ where: { cliente_id: cli, id: item.movimentacao_estoque_id }, select: { id: true, valor_unitario: true, valor_total: true } });
            if (!mov) throw dependencias('movimento_inexistente', { item_ordem: item.ordem }, 'mudança das despesas');
            const valorMovimento = paraBanco(custo.valorMovimento, CASAS_CUSTO);
            const igual = dec(mov.valor_unitario).eq(dec(custoKg)) && dec(mov.valor_total).eq(dec(valorMovimento)) && dec(item.custo_kg).eq(dec(custoKg));
            const parteIgual = (item.custo_despesas === null ? null : c4(item.custo_despesas)) === (parte === null ? null : c4(parte));
            if (!parteIgual || !igual) {
              await tx.entradaEstoqueItem.update({ where: { cliente_id_id: { cliente_id: cli, id: item.id } }, data: { custo_kg: custoKg, custo_despesas: parte } });
            }
            if (igual) continue;
            const u = await tx.movimentacaoEstoque.updateMany({
              where: { cliente_id: cli, id: mov.id, valor_unitario: mov.valor_unitario, valor_total: mov.valor_total },
              data: { valor_unitario: custoKg, valor_total: valorMovimento },
            });
            if (u.count !== 1) throw versaoConflito();
            porProduto.set(item.produto_id, [...(porProduto.get(item.produto_id) ?? []), mov.id]);
          }
          const motivoRecalculo = `Despesas da entrada ${atual.numero}: ${e.motivo}`.slice(0, 255);
          const recalculo = [];
          for (const [produtoId, entradas] of porProduto) {
            recalculo.push(await aplicarReavaliacaoDeEntradas(tx, contexto, { empresaId, produtoId, entradas, motivo: motivoRecalculo, origem: 'entrada_documentada' }));
          }
          await gravarDespesas(tx, cli, empresaId, id, e.despesas);
          const depois = await tx.entradaEstoque.update({ where: { cliente_id_id: { cliente_id: cli, id } }, data: { versao: atual.versao + 1, revisao: atual.revisao + 1 } });
          const linhasDepois = (await tx.entradaEstoqueItem.findMany({ where: { cliente_id: cli, entrada_id: id, revisao_fim: null }, orderBy: [{ ordem: 'asc' }] })).map(linhaDoSnapshot);
          await tx.entradaEstoqueEvento.create({
            data: {
              cliente_id: cli, empresa_id: empresaId, entrada_id: id, tipo: 'EDICAO', modo: MODO_SUBSTITUICAO, revisao_anterior: atual.revisao, revisao_nova: atual.revisao + 1,
              versao_anterior: atual.versao, versao_nova: atual.versao + 1, motivo: e.motivo, usuario_id: auth.usuarioId ?? null,
              snapshot_anterior: { reavaliacao_despesas: true, despesas: antes, itens: linhasAntes },
              snapshot_novo: { reavaliacao_despesas: true, despesas: e.despesas, itens: linhasDepois },
            },
          });
          await registrarEvento(contexto, {
            acao: 'entrada_estoque.despesas', entidade: ENTIDADE, entidadeId: id,
            dadosAnteriores: { versao: atual.versao, revisao: atual.revisao, despesas: antes },
            dadosNovos: { versao: depois.versao, revisao: depois.revisao, despesas: e.despesas, motivo_informado: true, movimentos_reavaliados: [...porProduto.values()].flat() },
          }, tx);
          return { httpStatus: 200, body: { ...(await carregarDetalhe(tx, cli, empresaId, id)), recalculo } };
        },
      }),
    {
      operation_id: {
        erro: () => new AppError('ENTRADA_ESTOQUE_VERSAO_CONFLITO', 'outra operação alterou os mesmos registros; tente de novo com a mesma operation_id'),
        conferir: (tx) => tx.operacaoIdempotente.findFirst({ where: { cliente_id: cli, operation_key: e.operation_id, tipo_operacao: TIPO_DESPESAS }, select: { id: true } }),
      },
    },
  );
  return { status: 200, body: { ...r.body, replay: r.replay } };
};

/**
 * Lote Operacional independente da categoria e do identificador (D-PROD-508).
 *
 * Separa em quatro dimensões independentes sobre o MESMO ledger único:
 *   1. Lote operacional (`LoteOperacional`, identidade interna estável por cliente + empresa; opcional = Sem lote)
 *   2. Categoria oficial + categoria de manejo
 *   3. Identificador operacional (nome, sigla, cor, identificador_desde)
 *   4. Pasto/Área (`AreaPastagem`)
 *
 * Contratos:
 *  - `GET /rebanho/lotes-operacionais?empresa_id=...`: lista os lotes operacionais ativos da fazenda com
 *    agregação viva a partir de `PosicaoRebanho` (nenhum saldo duplicado).
 *  - `POST /rebanho/comandos/lote-operacional`: comando transacional, idempotente (`operation_id` + fingerprint),
 *    autorizado por `porMapa('renomear_lotes')`:
 *      * Renomeação integral: quando a seleção cobre 100% das posições ativas do lote na fazenda e o novo nome
 *        está livre → atualiza `LoteOperacional.nome`/`nome_normalizado` mantendo o `id` estável, sem reconstruir
 *        posições nem mover cabeças, gravando histórico (`MovimentacaoMapa` tipo `'Renomeação de Lote'`) e auditoria.
 *      * Reatribuição / Atribuição: quando a mudança cobre apenas categorias selecionadas, apenas um pasto de um
 *        lote presente em vários pastos, posições `Sem lote`, ou atribuição explicitamente confirmada a lote
 *        existente (`confirmar_lote_existente: true`) → move cabeças entre posições via partidas balanceadas `-q/+q`
 *        (`inserirPartidasComOrigem`) preservando `origem_id`, peso derivado (`registrarPesosDerivados`), fator de
 *        consumo e passagens de cocho (`sincronizarCochosDasAreas`), em `EventoRebanho` (`MUDANCA_CATEGORIA` com
 *        `dados.comando = 'lote_operacional'`) + ponte `MovimentacaoMapa` cancelável/excluível pelo motor padrão.
 *
 * Nota sobre `EventoRebanho.tipo` (PostgreSQL CHECK `EventoRebanho_tipo_valido`):
 *  - Como a migration é estritamente EXPAND-ONLY (não remove nem altera CHECK em tabela antiga), o evento de
 *    reatribuição/atribuição reutiliza `TIPOS_EVENTO.MUDANCA_CATEGORIA` com `dados.comando = 'lote_operacional'`
 *    e `dados.acao_lote = 'reatribuicao' | 'atribuicao' | 'atribuicao_lote_existente'`, seguindo exatamente o
 *    mesmo padrão certificado de `rebanhoLedgerIdentificador.js`. Em `verificarLedger`, entra em `internos` (= 0),
 *    nunca como entrada ou saída, e a ponte `MovimentacaoMapa` usa `tipo` próprio (`'Alteração de Lote'` /
 *    `'Atribuição de Lote'`) para que relatórios e histórico nunca confundam com mudança de categoria.
 */

import { rotuloDaOrigem } from '../lotes/entradaDasLinhas.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { documentoComoPublico } from '../../shared/jsonDocument/jsonDocumentPublic.js';
import { executarComIdempotencia, fingerprintDePayload } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { misturarFatorNaTransferencia, sincronizarCochosDasAreas, travarCochosDasAreas } from '../suplementacaoEventos/passagensCocho.js';
import { compararOrigens } from './proporcional.js';
import { validarENormalizarNomeLote } from './loteOperacionalRegras.js';
import {
  COMANDO_LEDGER,
  TIPOS_EVENTO,
  ativacaoTravadaDaEmpresa,
  auditarPosicoes,
  criarEvento,
  criarPonteMovimentacao,
  dataOperacionalValida,
  detalheSaldo,
  diaDe,
  diaDoBanco,
  exigirDiaNoLedger,
  garantirPesoBase,
  invalido,
  normal,
  ponto,
  recusa,
  registrarPesosDerivados,
  saldoNaData,
  texto,
  travarAreas,
  travarPosicoes,
} from './rebanhoLedgerNucleo.js';
import { MODELO_PASTO_CATEGORIA, comoPosicaoPublicaGrupo, ehPosicaoDoGrupo, moldeDoGrupo, posicaoDoGrupo } from './rebanhoLedgerGrupo.js';
import {
  exigirPosicoesDoModelo,
  inserirPartidasComOrigem,
  repartirSaida,
  saldosPorOrigemNaData,
  validarEReprojetarPorOrigem,
  verificarDependenciasTemporaisModeloNovo,
} from './rebanhoLedgerOrigem.js';
import { agoraDoServidor, diaNoFuso, normalizarFusoIana } from './rebanhoLedgerTempo.js';

/** Mesmo tipo de operação do comando do rebanho: o cancelamento e a exclusão definitiva o reconhecem como recibo certificado. */
export const TIPO_OPERACAO_LOTE_OPERACIONAL = 'manejo_mapa_rebanho';
export const COMANDO_LOTE_OPERACIONAL = 'lote_operacional';
export const TIPO_MOVIMENTO_RENOMEACAO_LOTE = 'Renomeação de Lote';
export const TIPO_MOVIMENTO_ALTERACAO_LOTE = 'Alteração de Lote';
export const TIPO_MOVIMENTO_ATRIBUICAO_LOTE = 'Atribuição de Lote';

export const ESCOPOS_LOTE = Object.freeze(['pasto', 'fazenda']);
export const MODOS_CATEGORIA_LOTE = Object.freeze(['todas', 'selecionadas']);

const opcional = (v) => (typeof v === 'string' ? v.trim() || null : null);
const fatorDoGrupo = (p) => (p?.fator_consumo === null || p?.fator_consumo === undefined ? null : Number(Number(p.fator_consumo).toFixed(4)));

/**
 * Resolve ou cria um `LoteOperacional` dentro de uma transação já aberta (usado na Entrada de Animais e no comando).
 * Respeita estritamente `(cliente_id, empresa_id)` e trata corrida P2002 com `SAVEPOINT` + consulta de verificação
 * (D-PROD-253: nunca depende do alvo da unique no erro do Prisma, que é nulo em produção sob RLS).
 *
 * @param {any} tx
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{ clienteId: string, empresaId: string, loteId?: string|null, loteNome?: string|null }} p
 * @returns {Promise<{ lote: any|null, criado: boolean }>}
 */
export const resolverOuCriarLoteOperacionalNaTransacao = async (tx, contexto, { clienteId, empresaId, loteId = null, loteNome = null }) => {
  const idLimpo = opcional(loteId);
  const nomeLimpo = typeof loteNome === 'string' ? loteNome.trim() : '';

  if (idLimpo) {
    const existente = await tx.loteOperacional.findFirst({
      where: { cliente_id: clienteId, empresa_id: empresaId, id: idLimpo },
    });
    if (!existente) {
      throw recusa('REBANHO_LOTE_NAO_ENCONTRADO', 'lote operacional não encontrado nesta fazenda', { lote_operacional_id: idLimpo });
    }
    if (!existente.ativo) {
      const reativado = await tx.loteOperacional.update({
        where: { cliente_id_id: { cliente_id: clienteId, id: existente.id } },
        data: { ativo: true },
      });
      return { lote: reativado, criado: false };
    }
    return { lote: existente, criado: false };
  }

  if (!nomeLimpo) return { lote: null, criado: false };

  const validacao = validarENormalizarNomeLote(nomeLimpo);
  if (!validacao.ok) {
    throw invalido(validacao.mensagem, { field: 'lote_operacional_nome', reason: validacao.motivo });
  }

  const existente = await tx.loteOperacional.findUnique({
    where: {
      cliente_id_empresa_id_nome_normalizado: {
        cliente_id: clienteId,
        empresa_id: empresaId,
        nome_normalizado: validacao.nomeNormalizado,
      },
    },
  });
  if (existente) {
    if (!existente.ativo) {
      const reativado = await tx.loteOperacional.update({
        where: { cliente_id_id: { cliente_id: clienteId, id: existente.id } },
        data: { ativo: true, nome: validacao.nome },
      });
      await registrarEvento(contexto, {
        acao: 'update',
        entidade: 'LoteOperacional',
        entidadeId: reativado.id,
        dadosAnteriores: { id: existente.id, nome: existente.nome, ativo: false },
        dadosNovos: { id: reativado.id, nome: reativado.nome, ativo: true, operacao: 'reativar_lote_operacional' },
      }, tx);
      return { lote: reativado, criado: false };
    }
    return { lote: existente, criado: false };
  }

  await tx.$executeRawUnsafe('SAVEPOINT sp_lote_op_create');
  try {
    const criado = await tx.loteOperacional.create({
      data: {
        cliente_id: clienteId,
        empresa_id: empresaId,
        nome: validacao.nome,
        nome_normalizado: validacao.nomeNormalizado,
        ativo: true,
      },
    });
    await tx.$executeRawUnsafe('RELEASE SAVEPOINT sp_lote_op_create');
    await registrarEvento(contexto, {
      acao: 'create',
      entidade: 'LoteOperacional',
      entidadeId: criado.id,
      dadosNovos: { id: criado.id, empresa_id: empresaId, nome: criado.nome, nome_normalizado: criado.nome_normalizado },
    }, tx);
    return { lote: criado, criado: true };
  } catch (erro) {
    await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT sp_lote_op_create');
    if (erro?.code === 'P2002') {
      const vencedor = await tx.loteOperacional.findUnique({
        where: {
          cliente_id_empresa_id_nome_normalizado: {
            cliente_id: clienteId,
            empresa_id: empresaId,
            nome_normalizado: validacao.nomeNormalizado,
          },
        },
      });
      if (vencedor) return { lote: vencedor, criado: false };
    }
    throw erro;
  }
};

/**
 * `GET /rebanho/lotes-operacionais?empresa_id=...`:
 * Lista os lotes operacionais da fazenda com resumo vivo derivado do ledger (`PosicaoRebanho`).
 *
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{ empresa_id: string, updated_after?: string }} query
 */
export const listarLotesOperacionais = async (contexto, query) => {
  const auth = exigirAuthContext(contexto?.auth);
  const empresaId = texto(query?.empresa_id);
  if (!empresaId) throw invalido('empresa_id é obrigatório', { field: 'empresa_id' });
  const updatedAfterRaw = opcional(query?.updated_after);
  let updatedAfter = null;
  if (updatedAfterRaw) {
    const dt = new Date(updatedAfterRaw);
    if (Number.isNaN(dt.getTime())) throw invalido('updated_after deve ser data/hora ISO válida', { field: 'updated_after' });
    updatedAfter = dt;
  }
  const prisma = getPrismaClient();
  const empresa = await prisma.empresa.findUnique({
    where: { cliente_id_id: { cliente_id: auth.clienteId, id: empresaId } },
    select: { id: true },
  });
  if (!empresa) throw new AppError('EMPRESA_NOT_FOUND', 'empresa não encontrada');

  const [lotes, posicoes] = await Promise.all([
    prisma.loteOperacional.findMany({
      where: {
        cliente_id: auth.clienteId,
        empresa_id: empresaId,
        ativo: true,
        ...(updatedAfter ? { updatedAt: { gt: updatedAfter } } : {}),
      },
      orderBy: [{ nome: 'asc' }, { id: 'asc' }],
    }),
    prisma.posicaoRebanho.findMany({
      where: { cliente_id: auth.clienteId, empresa_id: empresaId, quantidade_cabecas: { gt: 0 } },
      select: { id: true, area_id: true, lote_operacional_id: true, categoria: true, quantidade_cabecas: true },
    }),
  ]);

  /** @type {Map<string, { cabecas: number, posicoes: number, areaIds: Set<string>, categorias: Set<string> }>} */
  const porLote = new Map();
  const semLote = { cabecas_ativas: 0, posicoes_ativas_count: 0, areaIds: new Set(), categorias: new Set() };
  for (const p of posicoes) {
    const cab = Number(p.quantidade_cabecas) || 0;
    if (!p.lote_operacional_id) {
      semLote.cabecas_ativas += cab;
      semLote.posicoes_ativas_count += 1;
      semLote.areaIds.add(p.area_id);
      if (p.categoria) semLote.categorias.add(p.categoria);
      continue;
    }
    let agg = porLote.get(p.lote_operacional_id);
    if (!agg) {
      agg = { cabecas: 0, posicoes: 0, areaIds: new Set(), categorias: new Set() };
      porLote.set(p.lote_operacional_id, agg);
    }
    agg.cabecas += cab;
    agg.posicoes += 1;
    agg.areaIds.add(p.area_id);
    if (p.categoria) agg.categorias.add(p.categoria);
  }

  return {
    empresa_id: empresaId,
    sincronizado_em: new Date().toISOString(),
    incremental: Boolean(updatedAfter),
    itens: lotes.map((l) => {
      const agg = porLote.get(l.id);
      return {
        id: l.id,
        empresa_id: l.empresa_id,
        nome: l.nome,
        nome_normalizado: l.nome_normalizado,
        ativo: l.ativo,
        cabecas_ativas: agg?.cabecas ?? 0,
        posicoes_ativas_count: agg?.posicoes ?? 0,
        areas_count: agg?.areaIds.size ?? 0,
        area_ids: agg ? [...agg.areaIds].sort() : [],
        categorias: agg ? [...agg.categorias].sort((a, b) => a.localeCompare(b, 'pt-BR')) : [],
        created_date: l.createdAt instanceof Date ? l.createdAt.toISOString() : l.createdAt,
        updated_date: l.updatedAt instanceof Date ? l.updatedAt.toISOString() : l.updatedAt,
      };
    }),
    sem_lote: {
      cabecas_ativas: semLote.cabecas_ativas,
      posicoes_ativas_count: semLote.posicoes_ativas_count,
      areas_count: semLote.areaIds.size,
      area_ids: [...semLote.areaIds].sort(),
      categorias: [...semLote.categorias].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    },
  };
};

/**
 * @typedef {{
 *   operationKey: string,
 *   empresaId: string,
 *   escopo: 'pasto'|'fazenda',
 *   areaId: string|null,
 *   loteOrigemId: string|null,
 *   novoNome: string,
 *   novoNomeNormalizado: string,
 *   modoCategorias: 'todas'|'selecionadas',
 *   categoriasSelecionadas: string[],
 *   categoriasManejoSelecionadas: string[],
 *   posicaoIds: string[]|null,
 *   esperadoPosicaoIds: string[]|null,
 *   esperadoTotalCabecas: number|null,
 *   esperadoSaldos: Array<{ id: string, quantidade_cabecas: number }>|null,
 *   confirmarEscopoGlobal: boolean,
 *   confirmarLoteExistente: boolean,
 *   confirmarLoteExistenteId: string|null,
 *   dataMovimentacao: string|null,
 *   observacoes: string|null,
 * }} EntradaLoteOperacional
 */

/**
 * Valida e normaliza o corpo de `POST /rebanho/comandos/lote-operacional`.
 * @param {Record<string, any>} entrada
 * @returns {EntradaLoteOperacional}
 */
export const lerEntradaLoteOperacional = (entrada) => {
  const operationKey = texto(entrada?.operation_id);
  const empresaId = texto(entrada?.empresa_id);
  if (!operationKey || !empresaId) {
    throw invalido('operation_id e empresa_id são obrigatórios');
  }
  const escopo = texto(entrada?.escopo) ?? 'pasto';
  if (!ESCOPOS_LOTE.includes(escopo)) {
    throw invalido('escopo deve ser pasto ou fazenda', { field: 'escopo' });
  }
  const areaId = opcional(entrada?.area_id);
  if (escopo === 'pasto' && !areaId) {
    throw invalido('area_id é obrigatório quando o escopo é pasto', { field: 'area_id' });
  }
  const validacaoNome = validarENormalizarNomeLote(entrada?.novo_nome);
  if (!validacaoNome.ok) {
    throw invalido(validacaoNome.mensagem, { field: 'novo_nome', reason: validacaoNome.motivo });
  }
  const modoCategorias = texto(entrada?.modo_categorias) ?? 'todas';
  if (!MODOS_CATEGORIA_LOTE.includes(modoCategorias)) {
    throw invalido('modo_categorias deve ser todas ou selecionadas', { field: 'modo_categorias' });
  }
  const catsBrutas = Array.isArray(entrada?.categorias_selecionadas) ? entrada.categorias_selecionadas : [];
  const categoriasSelecionadas = [...new Set(catsBrutas.map((c) => texto(c)).filter(Boolean))];
  const catsManejoBrutas = Array.isArray(entrada?.categorias_manejo_selecionadas) ? entrada.categorias_manejo_selecionadas : [];
  const categoriasManejoSelecionadas = [...new Set(catsManejoBrutas.map((c) => texto(c)).filter(Boolean))];
  if (modoCategorias === 'selecionadas' && !categoriasSelecionadas.length && !categoriasManejoSelecionadas.length) {
    throw invalido('selecione ao menos uma categoria', { field: 'categorias_selecionadas' });
  }
  let posicaoIds = null;
  if (entrada?.posicao_ids !== undefined && entrada?.posicao_ids !== null) {
    if (!Array.isArray(entrada.posicao_ids) || !entrada.posicao_ids.length) {
      throw invalido('posicao_ids deve ser uma lista não vazia', { field: 'posicao_ids' });
    }
    const ids = entrada.posicao_ids.map((id) => texto(id));
    if (ids.some((id) => !id)) throw invalido('posicao_ids contém id inválido', { field: 'posicao_ids' });
    posicaoIds = [...new Set(ids)].sort();
  }
  let esperadoPosicaoIds = null;
  if (entrada?.esperado_posicao_ids !== undefined && entrada?.esperado_posicao_ids !== null) {
    if (!Array.isArray(entrada.esperado_posicao_ids)) {
      throw invalido('esperado_posicao_ids deve ser lista', { field: 'esperado_posicao_ids' });
    }
    const ids = entrada.esperado_posicao_ids.map((id) => texto(id));
    if (ids.some((id) => !id)) throw invalido('esperado_posicao_ids contém id inválido', { field: 'esperado_posicao_ids' });
    esperadoPosicaoIds = [...new Set(ids)].sort();
  }
  let esperadoTotalCabecas = null;
  if (entrada?.esperado_total_cabecas !== undefined && entrada?.esperado_total_cabecas !== null) {
    if (!Number.isInteger(entrada.esperado_total_cabecas) || entrada.esperado_total_cabecas < 0) {
      throw invalido('esperado_total_cabecas deve ser inteiro não negativo', { field: 'esperado_total_cabecas' });
    }
    esperadoTotalCabecas = entrada.esperado_total_cabecas;
  }
  let esperadoSaldos = null;
  if (entrada?.esperado_saldos !== undefined && entrada?.esperado_saldos !== null) {
    if (!Array.isArray(entrada.esperado_saldos)) {
      throw invalido('esperado_saldos deve ser lista', { field: 'esperado_saldos' });
    }
    /** @type {Map<string, number>} */
    const vistos = new Map();
    for (const item of entrada.esperado_saldos) {
      const id = texto(item?.id);
      const q = item?.quantidade_cabecas;
      if (!id || !Number.isInteger(q) || q < 0) {
        throw invalido('esperado_saldos contém item inválido', { field: 'esperado_saldos' });
      }
      if (vistos.has(id)) throw invalido('esperado_saldos contém posição repetida', { field: 'esperado_saldos' });
      vistos.set(id, q);
    }
    esperadoSaldos = [...vistos.entries()]
      .map(([id, quantidade_cabecas]) => ({ id, quantidade_cabecas }))
      .sort((a, b) => a.id.localeCompare(b.id));
  }
  if (escopo === 'fazenda' && !esperadoSaldos && (esperadoPosicaoIds === null || esperadoTotalCabecas === null)) {
    throw invalido('alteração em escopo fazenda exige prévia coerente (esperado_saldos ou esperado_posicao_ids + esperado_total_cabecas)', { field: 'esperado_saldos' });
  }
  const dataMovimentacao = opcional(entrada?.data_movimentacao);
  if (dataMovimentacao && !dataOperacionalValida(dataMovimentacao)) {
    throw invalido('data_movimentacao inválida', { field: 'data_movimentacao' });
  }
  return {
    operationKey,
    empresaId,
    escopo: /** @type {'pasto'|'fazenda'} */ (escopo),
    areaId,
    loteOrigemId: opcional(entrada?.lote_origem_id),
    novoNome: validacaoNome.nome,
    novoNomeNormalizado: validacaoNome.nomeNormalizado,
    modoCategorias: /** @type {'todas'|'selecionadas'} */ (modoCategorias),
    categoriasSelecionadas: categoriasSelecionadas.sort(),
    categoriasManejoSelecionadas: categoriasManejoSelecionadas.sort(),
    posicaoIds,
    esperadoPosicaoIds,
    esperadoTotalCabecas,
    esperadoSaldos,
    confirmarEscopoGlobal: entrada?.confirmar_escopo_global === true,
    confirmarLoteExistente: entrada?.confirmar_lote_existente === true,
    confirmarLoteExistenteId: opcional(entrada?.confirmar_lote_existente_id),
    dataMovimentacao,
    observacoes: opcional(entrada?.observacoes),
  };
};

/** Partidas somadas por (posição, origem), sem zeros. */
const origensDasPartidas = (partidas) => {
  /** @type {Map<string, {posicao_id: string, origem_id: string, delta: number}>} */
  const m = new Map();
  for (const p of partidas) {
    const k = `${p.posicao_id}\u0000${p.origem_id}`;
    const atual = m.get(k);
    if (atual) atual.delta += p.delta;
    else m.set(k, { ...p });
  }
  return [...m.values()].filter((p) => p.delta !== 0);
};

/** Formas públicas das posições tocadas (com `origens[]` e `lote_operacional_nome`). */
const publicasDosGrupos = async (tx, clienteId, posicoes, areas) => {
  const lista = [...posicoes].filter(Boolean);
  if (!lista.length) return [];
  const ids = lista.map((p) => p.id);
  const loteIds = [...new Set(lista.map((p) => p.lote_operacional_id).filter(Boolean))];
  const lotesOp = loteIds.length
    ? await tx.loteOperacional.findMany({ where: { cliente_id: clienteId, id: { in: loteIds } }, select: { id: true, nome: true } })
    : [];
  const nomesLote = new Map(lotesOp.map((l) => [l.id, l.nome]));
  const linhas = /** @type {Array<{posicao_id: string, origem_id: string, cabecas: number, numero_entrada: string|null, tipo: string|null, data_entrada: Date|null, fornecedor_nome: string|null, cidade_origem: string|null, estado_origem: string|null, sistema_produtivo: string|null}>} */ (await tx.$queryRaw`
    SELECT x.posicao_id, x.origem_id, SUM(x.delta)::int AS cabecas, l.numero_entrada, l.tipo, l.data_entrada, l.fornecedor_nome, l.cidade_origem, l.estado_origem, l.sistema_produtivo
      FROM "PartidaRebanho" x
      LEFT JOIN "CADANIMAIS" l ON l.cliente_id = x.cliente_id AND l.id = x.origem_id
     WHERE x.cliente_id = ${clienteId} AND x.posicao_id = ANY(${ids}::text[]) AND x.ativa AND x.origem_id IS NOT NULL
     GROUP BY x.posicao_id, x.origem_id, l.numero_entrada, l.tipo, l.data_entrada, l.fornecedor_nome, l.cidade_origem, l.estado_origem, l.sistema_produtivo
    HAVING SUM(x.delta) > 0`);
  const chave = (o) => ({ origem_id: o.origem_id, saldo: o.cabecas, data_entrada: o.data_entrada, numero_entrada: o.numero_entrada });
  return lista.map((p) => {
    const os = linhas.filter((l) => l.posicao_id === p.id).map((l) => ({
      origem_id: l.origem_id, cabecas: l.cabecas, numero_entrada: l.numero_entrada ?? null, tipo: l.tipo ?? null,
      data_entrada: l.data_entrada ? diaDoBanco(l.data_entrada) : null, rotulo: rotuloDaOrigem({ ...l, data_entrada: l.data_entrada ? diaDoBanco(l.data_entrada) : null }), sistema_produtivo: l.sistema_produtivo ?? null,
    })).sort((a, b) => compararOrigens(chave(a), chave(b)));
    const maior = os.reduce((m, o) => (!m || o.cabecas > m.cabecas ? o : m), /** @type {(typeof os)[number]|null} */ (null));
    return comoPosicaoPublicaGrupo(p, {
      areaNome: areas?.get?.(p.area_id)?.nome ?? null,
      loteNome: p.lote_operacional_id ? (nomesLote.get(p.lote_operacional_id) ?? null) : null,
      origens: os.map((o) => ({ origem_id: o.origem_id, cabecas: o.cabecas, numero_entrada: o.numero_entrada, tipo: o.tipo, data_entrada: o.data_entrada, rotulo: o.rotulo })),
      sistema_produtivo: maior?.sistema_produtivo ?? null,
    });
  });
};

/**
 * Núcleo transacional de `POST /rebanho/comandos/lote-operacional`.
 * Ordem canônica de travas (alinhada a D-PROD-440 em todo o ledger):
 *   Empresa (FOR SHARE via ativacaoTravadaDaEmpresa)
 *   → AreaPastagem (FOR NO KEY UPDATE, ORDER BY id)
 *   → Cochos (travarCochosDasAreas)
 *   → PosicaoRebanho (FOR UPDATE, ORDER BY id)
 *   → LoteOperacional (FOR NO KEY UPDATE, ORDER BY id — nunca conflita com FOR KEY SHARE de FKs).
 *
 * @param {any} tx
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {EntradaLoteOperacional} e
 * @returns {Promise<{httpStatus: number, body: Record<string, unknown>}>}
 */
export const executarLoteOperacional = async (tx, contexto, e) => {
  const auth = exigirAuthContext(contexto?.auth);
  const clienteId = auth.clienteId;

  const empresa = await tx.empresa.findUnique({
    where: { cliente_id_id: { cliente_id: clienteId, id: e.empresaId } },
    select: { id: true, fuso_horario: true },
  });
  if (!empresa) throw new AppError('EMPRESA_NOT_FOUND', 'empresa não encontrada');

  // 1. Trava da empresa / ativação do ledger ANTES de tudo.
  const ativacao = await ativacaoTravadaDaEmpresa(tx, clienteId, e.empresaId);
  if (!ativacao) throw recusa('REBANHO_LEDGER_INATIVO', 'o ledger de posições não está ativo nesta empresa', { empresa_id: e.empresaId });

  const fuso = normalizarFusoIana(empresa.fuso_horario);
  const dia = e.dataMovimentacao
    ? diaDe(e.dataMovimentacao)
    : (fuso ? diaNoFuso(agoraDoServidor(), fuso) : null);
  if (!dia) {
    throw recusa('EMPRESA_FUSO_NAO_CONFIGURADO', 'configure o fuso horário da fazenda antes de registrar operações no rebanho', { empresa_id: e.empresaId });
  }
  const dataMov = e.dataMovimentacao ?? dia;
  await exigirDiaNoLedger(tx, clienteId, ativacao, dia);

  // 2. Descoberta sem trava das áreas envolvidas (padrão de rebanhoLedgerIdentificador / PastoCategoria).
  const previasDoLote = await tx.posicaoRebanho.findMany({
    where: {
      cliente_id: clienteId,
      empresa_id: e.empresaId,
      lote_operacional_id: e.loteOrigemId ?? null,
      quantidade_cabecas: { gt: 0 },
    },
    select: { id: true, area_id: true },
  });
  const areaIdsSet = new Set(previasDoLote.map((p) => p.area_id));
  if (e.areaId) areaIdsSet.add(e.areaId);
  if (e.posicaoIds?.length) {
    const pedidas = await tx.posicaoRebanho.findMany({
      where: { cliente_id: clienteId, id: { in: e.posicaoIds } },
      select: { id: true, empresa_id: true, area_id: true },
    });
    const foraEmpresa = e.posicaoIds.find((id) => pedidas.find((p) => p.id === id)?.empresa_id !== e.empresaId);
    if (foraEmpresa) {
      throw new AppError('POSICAO_REBANHO_NOT_FOUND', 'posição não encontrada nesta fazenda', { details: { posicao_id: foraEmpresa } });
    }
    for (const p of pedidas) areaIdsSet.add(p.area_id);
  }

  const areaIds = [...areaIdsSet].sort();
  // 3. Ordem canônica de travas: área → cocho → posição → LoteOperacional (FOR NO KEY UPDATE).
  const areas = await travarAreas(tx, clienteId, e.empresaId, areaIds);
  if (e.areaId && !areas.has(e.areaId)) {
    throw new AppError('AREA_NOT_FOUND', 'área não encontrada nesta fazenda', { details: { area_id: e.areaId } });
  }
  await travarCochosDasAreas(tx, clienteId, areaIds);

  const idsDasAreas = areaIds.length
    ? (await tx.posicaoRebanho.findMany({
        where: { cliente_id: clienteId, empresa_id: e.empresaId, area_id: { in: areaIds } },
        select: { id: true },
      })).map((p) => p.id)
    : [];
  const posicoes = await travarPosicoes(tx, clienteId, [...idsDasAreas, ...(e.posicaoIds ?? [])]);

  // 4. Trava determinística dos lotes operacionais da fazenda em FOR NO KEY UPDATE
  //    (serializa renomeações/criações sem conflitar com FOR KEY SHARE das FKs de PosicaoRebanho/CADANIMAIS).
  await tx.$queryRaw`
    SELECT id FROM "LoteOperacional"
     WHERE cliente_id = ${clienteId} AND empresa_id = ${e.empresaId}
     ORDER BY id FOR NO KEY UPDATE`;

  const loteOrigem = e.loteOrigemId
    ? await tx.loteOperacional.findFirst({ where: { cliente_id: clienteId, empresa_id: e.empresaId, id: e.loteOrigemId } })
    : null;
  if (e.loteOrigemId && !loteOrigem) {
    throw recusa('REBANHO_LOTE_NAO_ENCONTRADO', 'lote operacional não encontrado nesta fazenda', { lote_operacional_id: e.loteOrigemId });
  }

  // Reconfere sob trava se surgiu posição ativa do lote de origem em área não travada (ex.: transferência concorrente).
  const vivasForaDasAreas = await tx.posicaoRebanho.findFirst({
    where: {
      cliente_id: clienteId,
      empresa_id: e.empresaId,
      lote_operacional_id: e.loteOrigemId ?? null,
      quantidade_cabecas: { gt: 0 },
      ...(areaIds.length ? { area_id: { notIn: areaIds } } : {}),
    },
    select: { id: true, area_id: true },
  });
  if (vivasForaDasAreas) {
    throw recusa('REBANHO_SELECAO_DESATUALIZADA', 'o lote recebeu animais em outro pasto durante a operação; recarregue e tente novamente', {
      area_id: vivasForaDasAreas.area_id,
      posicao_id: vivasForaDasAreas.id,
    });
  }

  // Posições vivas do lote de origem em toda a fazenda (sob trava).
  const vivasDoLoteNaFazenda = [...posicoes.values()]
    .filter((p) => p.empresa_id === e.empresaId && p.quantidade_cabecas > 0 && ehPosicaoDoGrupo(p))
    .filter((p) => (p.lote_operacional_id ?? null) === (e.loteOrigemId ?? null))
    .sort((a, b) => a.id.localeCompare(b.id));

  const vivasNoEscopo = e.escopo === 'pasto'
    ? vivasDoLoteNaFazenda.filter((p) => p.area_id === e.areaId)
    : vivasDoLoteNaFazenda;

  const catsNormalizadas = new Set(e.categoriasSelecionadas.map((c) => normal(c)));
  const catsManejoChaves = new Set(e.categoriasManejoSelecionadas);
  const casaCategoriaSelecionada = (p) => {
    if (catsManejoChaves.size) {
      const chavePos = p.categoria_manejo_id ? `cm:${String(p.categoria_manejo_id)}` : `cat:${normal(p.categoria)}`;
      if (catsManejoChaves.has(chavePos)) return true;
    }
    if (catsNormalizadas.size) {
      if (catsNormalizadas.has(normal(p.categoria))) return true;
      if (p.categoria_manejo_nome && catsNormalizadas.has(normal(p.categoria_manejo_nome))) return true;
    }
    return false;
  };
  let alvos = vivasNoEscopo;
  if (e.posicaoIds?.length) {
    const mapaEscopo = new Map(vivasNoEscopo.map((p) => [p.id, p]));
    const foraEscopo = e.posicaoIds.find((id) => !mapaEscopo.has(id));
    if (foraEscopo) {
      throw recusa('REBANHO_SELECAO_DESATUALIZADA', 'uma ou mais posições selecionadas mudaram de pasto, lote ou saldo; recarregue e tente novamente', {
        posicao_id: foraEscopo,
      });
    }
    alvos = e.posicaoIds.map((id) => mapaEscopo.get(id)).filter(Boolean);
  } else if (e.modoCategorias === 'selecionadas') {
    alvos = vivasNoEscopo.filter(casaCategoriaSelecionada);
  }

  if (!alvos.length) {
    throw recusa('REBANHO_SELECAO_DESATUALIZADA', 'nenhuma posição ativa encontrada para a seleção informada; recarregue e tente novamente', {
      lote_origem_id: e.loteOrigemId ?? null,
      escopo: e.escopo,
      area_id: e.areaId,
    });
  }

  await exigirPosicoesDoModelo(tx, clienteId, alvos);

  // Validação otimista (CAS) da seleção vista pelo usuário antes de confirmar.
  const idsAlvoOrdenados = alvos.map((p) => p.id).sort();
  const totalCabecasAtuais = alvos.reduce((s, p) => s + Number(p.quantidade_cabecas || 0), 0);
  if (e.esperadoSaldos !== null) {
    const saldosAtuais = alvos
      .map((p) => ({ id: p.id, quantidade_cabecas: Number(p.quantidade_cabecas || 0) }))
      .sort((a, b) => a.id.localeCompare(b.id));
    const iguais = saldosAtuais.length === e.esperadoSaldos.length
      && saldosAtuais.every((s, idx) => s.id === e.esperadoSaldos[idx].id && s.quantidade_cabecas === e.esperadoSaldos[idx].quantidade_cabecas);
    if (!iguais) {
      throw recusa('REBANHO_SELECAO_DESATUALIZADA', 'as posições ou quantidades do lote mudaram desde a prévia; atualize a tela antes de confirmar', {
        esperado_saldos: e.esperadoSaldos,
        atual_saldos: saldosAtuais,
      });
    }
  }
  if (e.esperadoPosicaoIds !== null) {
    const mesmaLista = idsAlvoOrdenados.length === e.esperadoPosicaoIds.length
      && idsAlvoOrdenados.every((id, idx) => id === e.esperadoPosicaoIds[idx]);
    if (!mesmaLista) {
      throw recusa('REBANHO_SELECAO_DESATUALIZADA', 'as posições do lote mudaram desde a leitura; atualize a tela antes de confirmar', {
        esperado_posicao_ids: e.esperadoPosicaoIds,
        atual_posicao_ids: idsAlvoOrdenados,
      });
    }
  }
  if (e.esperadoTotalCabecas !== null && e.esperadoTotalCabecas !== totalCabecasAtuais) {
    throw recusa('REBANHO_SELECAO_DESATUALIZADA', 'a quantidade de cabeças mudou desde a leitura; atualize a tela antes de confirmar', {
      esperado_total_cabecas: e.esperadoTotalCabecas,
      atual_total_cabecas: totalCabecasAtuais,
    });
  }

  if (e.escopo === 'fazenda' && !e.confirmarEscopoGlobal) {
    throw recusa('REBANHO_LOTE_ESCOPO_GLOBAL_NAO_CONFIRMADO', 'alteração de lote em toda a fazenda exige confirmação explícita do escopo global', {
      escopo: e.escopo,
      areas_afetadas: [...new Set(alvos.map((p) => p.area_id))].length,
      total_cabecas: totalCabecasAtuais,
    });
  }

  // Conferência de conflito / no-op de nome na fazenda.
  const loteComMesmoNome = await tx.loteOperacional.findUnique({
    where: {
      cliente_id_empresa_id_nome_normalizado: {
        cliente_id: clienteId,
        empresa_id: e.empresaId,
        nome_normalizado: e.novoNomeNormalizado,
      },
    },
  });

  if (loteOrigem && loteComMesmoNome && loteComMesmoNome.id === loteOrigem.id) {
    throw recusa('REBANHO_LOTE_NOME_IGUAL', 'o lote já possui este nome normalizado; nada foi gravado', {
      lote_operacional_id: loteOrigem.id,
      nome_atual: loteOrigem.nome,
      novo_nome: e.novoNome,
    });
  }

  const destinoConfirmado = e.confirmarLoteExistente
    && (!e.confirmarLoteExistenteId || e.confirmarLoteExistenteId === loteComMesmoNome?.id);
  if (loteComMesmoNome && !destinoConfirmado) {
    const cabecasNoExistente = [...posicoes.values()]
      .filter((p) => p.empresa_id === e.empresaId && p.lote_operacional_id === loteComMesmoNome.id && p.quantidade_cabecas > 0)
      .reduce((s, p) => s + Number(p.quantidade_cabecas || 0), 0);
    // Consulta também pastos fora dos já travados caso o lote existente ocupe outras áreas.
    const aggExistente = await tx.posicaoRebanho.aggregate({
      where: { cliente_id: clienteId, empresa_id: e.empresaId, lote_operacional_id: loteComMesmoNome.id, quantidade_cabecas: { gt: 0 } },
      _sum: { quantidade_cabecas: true },
    });
    const cabecasDestino = Number(aggExistente?._sum?.quantidade_cabecas ?? cabecasNoExistente);
    throw recusa('REBANHO_LOTE_NOME_EM_USO', `já existe o lote "${loteComMesmoNome.nome}" nesta fazenda; confirme explicitamente se deseja atribuir estes animais ao lote existente`, {
      lote_existente_id: loteComMesmoNome.id,
      lote_existente_nome: loteComMesmoNome.nome,
      cabecas_ativas_no_destino: cabecasDestino,
    });
  }

  const cobreTodoLoteNaFazenda = Boolean(loteOrigem)
    && vivasDoLoteNaFazenda.length > 0
    && alvos.length === vivasDoLoteNaFazenda.length
    && idsAlvoOrdenados.every((id, idx) => id === vivasDoLoteNaFazenda[idx].id);

  ponto('apos_validar');

  const categoriasAfetadas = [...new Set(alvos.map((p) => p.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const areasAfetadas = [...new Set(alvos.map((p) => p.area_id))].sort();
  const areaPrincipalId = e.areaId ?? areasAfetadas[0];
  const areaPrincipalNome = areas.get(areaPrincipalId)?.nome ?? null;

  // ── CAMINHO A: RENOMEAÇÃO INTEGRAL (mesma identidade estável, zero partidas) ──
  if (cobreTodoLoteNaFazenda && !loteComMesmoNome && loteOrigem) {
    const atualizado = await tx.loteOperacional.update({
      where: { cliente_id_id: { cliente_id: clienteId, id: loteOrigem.id } },
      data: { nome: e.novoNome, nome_normalizado: e.novoNomeNormalizado, ativo: true },
    });
    ponto('apos_primeira_partida');

    const mov = await tx.movimentacaoMapa.create({
      data: {
        cliente_id: clienteId,
        empresa_id: e.empresaId,
        dados: {
          tipo: TIPO_MOVIMENTO_RENOMEACAO_LOTE,
          comando: COMANDO_LOTE_OPERACIONAL,
          acao_lote: 'renomeacao',
          escopo: areasAfetadas.length > 1 ? 'fazenda' : e.escopo,
          lote: atualizado.nome,
          lote_id: alvos[0].id,
          lote_ids: idsAlvoOrdenados,
          lote_operacional_id: atualizado.id,
          lote_anterior_id: loteOrigem.id,
          lote_anterior_nome: loteOrigem.nome,
          lote_novo_id: atualizado.id,
          lote_novo_nome: atualizado.nome,
          area_origem_id: areaPrincipalId,
          area_origem_nome: areaPrincipalNome,
          area_ids: areasAfetadas,
          categorias: categoriasAfetadas,
          quantidade_animais: totalCabecasAtuais,
          data_movimentacao: dataMov,
          operation_id: e.operationKey,
          registrado_por_usuario_id: auth.usuarioId ?? null,
          ...(e.observacoes ? { observacoes: e.observacoes } : {}),
          efeito_servidor: {
            modelo: MODELO_PASTO_CATEGORIA,
            comando: COMANDO_LOTE_OPERACIONAL,
            acao_lote: 'renomeacao',
            sem_movimento_cabecas: true,
          },
        },
      },
    });
    ponto('antes_auditoria_manejo');
    await registrarEvento(contexto, {
      acao: 'update',
      entidade: 'LoteOperacional',
      entidadeId: atualizado.id,
      dadosAnteriores: { id: loteOrigem.id, nome: loteOrigem.nome, nome_normalizado: loteOrigem.nome_normalizado },
      dadosNovos: {
        id: atualizado.id,
        nome: atualizado.nome,
        nome_normalizado: atualizado.nome_normalizado,
        operacao: 'renomeacao_integral_lote',
        operation_id: e.operationKey,
        escopo: areasAfetadas.length > 1 ? 'fazenda' : e.escopo,
        categorias: categoriasAfetadas,
        quantidade_animais: totalCabecasAtuais,
        movimentacao_id: mov.id,
      },
    }, tx);

    const publicas = await publicasDosGrupos(tx, clienteId, alvos, areas);
    return {
      httpStatus: 201,
      body: {
        modo_execucao: 'renomeacao_integral',
        lote_operacional: { id: atualizado.id, nome: atualizado.nome, nome_normalizado: atualizado.nome_normalizado },
        lote_anterior: { id: loteOrigem.id, nome: loteOrigem.nome },
        evento: null,
        movimentacao: documentoComoPublico(mov),
        lotes: publicas,
        posicoes: publicas,
      },
    };
  }

  // ── CAMINHO B: REATRIBUIÇÃO / ATRIBUIÇÃO (partidas balanceadas -q/+q no ledger) ──
  const acaoLote = !loteOrigem
    ? 'atribuicao'
    : loteComMesmoNome
      ? 'atribuicao_lote_existente'
      : 'reatribuicao';
  const tipoMovimento = !loteOrigem ? TIPO_MOVIMENTO_ATRIBUICAO_LOTE : TIPO_MOVIMENTO_ALTERACAO_LOTE;

  // Confere saldo na data operacional para cada posição alvo antes de criar lote ou partidas.
  /** @type {Map<string, number>} */
  const quantidadesNaData = new Map();
  for (const f of alvos) {
    const q = await saldoNaData(tx, clienteId, f.id, dia);
    if (q <= 0) {
      throw recusa('MANEJO_SALDO_INSUFICIENTE', 'a posição selecionada não tinha cabeças na data informada (nada foi gravado)', {
        posicao_id: f.id,
        data: dia,
        disponivel: q,
      });
    }
    quantidadesNaData.set(f.id, q);
  }
  const totalMovido = [...quantidadesNaData.values()].reduce((s, q) => s + q, 0);

  let loteDestino = loteComMesmoNome;
  if (loteDestino) {
    if (!loteDestino.ativo) {
      loteDestino = await tx.loteOperacional.update({
        where: { cliente_id_id: { cliente_id: clienteId, id: loteDestino.id } },
        data: { ativo: true, nome: e.novoNome },
      });
    }
  } else {
    loteDestino = await tx.loteOperacional.create({
      data: {
        cliente_id: clienteId,
        empresa_id: e.empresaId,
        nome: e.novoNome,
        nome_normalizado: e.novoNomeNormalizado,
        ativo: true,
      },
    });
    await registrarEvento(contexto, {
      acao: 'create',
      entidade: 'LoteOperacional',
      entidadeId: loteDestino.id,
      dadosNovos: { id: loteDestino.id, empresa_id: e.empresaId, nome: loteDestino.nome, nome_normalizado: loteDestino.nome_normalizado, operation_id: e.operationKey },
    }, tx);
  }

  const evento = await criarEvento(tx, {
    clienteId,
    empresaId: e.empresaId,
    tipo: TIPOS_EVENTO.MUDANCA_CATEGORIA,
    dia,
    usuarioId: auth.usuarioId,
    operationKey: e.operationKey,
    dados: {
      modelo: MODELO_PASTO_CATEGORIA,
      tipo: tipoMovimento,
      comando: COMANDO_LOTE_OPERACIONAL,
      acao_lote: acaoLote,
      escopo: e.escopo,
      area_id: areaPrincipalId,
      area_ids: areasAfetadas,
      lote_anterior: loteOrigem ? { id: loteOrigem.id, nome: loteOrigem.nome } : null,
      lote_novo: { id: loteDestino.id, nome: loteDestino.nome },
      categorias: categoriasAfetadas,
      quantidade_animais: totalMovido,
      ...(e.observacoes ? { observacoes: e.observacoes } : {}),
    },
  });

  const antes = new Map(posicoes);
  const saldos = await saldosPorOrigemNaData(tx, clienteId, alvos.map((p) => p.id), dia, { antesDe: evento });
  /** @type {Array<{posicao_id: string, origem_id: string, delta: number}>} */
  const partidas = [];
  /** @type {Map<string, Array<{q: number, posicao_id: string|null, peso_informado: number|null}>>} */
  const pesosPorDestino = new Map();
  /** @type {Map<string, number>} */
  const pedidos = new Map();
  /** @type {Array<{fonteId: string, destinoId: string, quantidade: number}>} */
  const paresFator = [];
  const linhasPonte = [];
  const tocadas = new Set();

  for (const f of alvos) {
    const q = quantidadesNaData.get(f.id) ?? 0;
    const areaNome = areas.get(f.area_id)?.nome ?? null;
    const molde = moldeDoGrupo(f, { lote_operacional_id: loteDestino.id });
    const { posicao: d } = await posicaoDoGrupo(tx, clienteId, e.empresaId, f.area_id, molde, {
      areaNome,
      dia,
      identificadorDesde: f.identificador_desde ?? null,
    });
    posicoes.set(d.id, d);

    const porOrigem = repartirSaida(saldos.get(f.id) ?? [], q, {
      codigoSemSaldo: 'MANEJO_SALDO_INSUFICIENTE',
      detalhes: { posicao_id: f.id, data: dia, area_id: f.area_id, area_nome: areaNome, nome: f.nome },
    });
    for (const pt of porOrigem) {
      partidas.push(
        { posicao_id: f.id, origem_id: pt.origem_id, delta: -pt.quantidade },
        { posicao_id: d.id, origem_id: pt.origem_id, delta: pt.quantidade },
      );
    }

    await garantirPesoBase(tx, clienteId, d);
    await garantirPesoBase(tx, clienteId, f);
    if (!pesosPorDestino.has(d.id)) pesosPorDestino.set(d.id, []);
    pesosPorDestino.get(d.id)?.push({ q, posicao_id: f.id, peso_informado: null });

    pedidos.set(f.id, (pedidos.get(f.id) ?? 0) + q);
    paresFator.push({ fonteId: f.id, destinoId: d.id, quantidade: q });
    tocadas.add(f.id);
    tocadas.add(d.id);

    linhasPonte.push({
      quantidade: q,
      area_id: f.area_id,
      area_nome: areaNome,
      categoria_atual: f.categoria ?? null,
      categoria_nova: f.categoria ?? null,
      categoria_manejo_nome: f.categoria_manejo_nome ?? null,
      identificador_nome: f.identificador_nome ?? null,
      identificador_sigla: f.identificador_sigla ?? null,
      lote_anterior_id: loteOrigem?.id ?? null,
      lote_anterior_nome: loteOrigem?.nome ?? null,
      lote_novo_id: loteDestino.id,
      lote_novo_nome: loteDestino.nome,
      partes: [{
        modo: q === f.quantidade_cabecas ? 'total' : 'parcial',
        quantidade: q,
        de_posicao_id: f.id,
        para_posicao_id: d.id,
        origens: porOrigem,
      }],
    });
  }

  const envolvidas = [...tocadas].sort();
  await travarPosicoes(tx, clienteId, envolvidas);
  await registrarPesosDerivados(tx, { clienteId, empresaId: e.empresaId, evento, dia, destinos: pesosPorDestino });
  await inserirPartidasComOrigem(tx, { clienteId, empresaId: e.empresaId, eventoId: evento.id, dia, partidas });
  ponto('apos_primeira_partida');

  // Mistura de fator de consumo do cocho quando a posição destino recebe cabeças.
  /** @type {Map<string, { cabecas: number, fator: number|null }>} */
  const estadoFator = new Map();
  for (const par of paresFator) {
    const f = antes.get(par.fonteId);
    const d = antes.get(par.destinoId);
    if (!f) continue;
    const atual = estadoFator.get(par.destinoId) ?? { cabecas: Math.max(0, Number(d?.quantidade_cabecas ?? 0)), fator: fatorDoGrupo(d) };
    const item = await misturarFatorNaTransferencia(tx, contexto, {
      posicaoDestinoId: par.destinoId,
      cabecasDestinoAntes: atual.cabecas,
      fatorDestino: atual.fator,
      cabecasChegando: par.quantidade,
      fatorChegando: fatorDoGrupo(f),
      eventoRebanhoId: evento.id,
    });
    estadoFator.set(par.destinoId, { cabecas: atual.cabecas + par.quantidade, fator: item ? item.depois : atual.fator });
  }

  const dadosAtualizados = {
    ...(evento.dados && typeof evento.dados === 'object' ? evento.dados : {}),
    modelo: MODELO_PASTO_CATEGORIA,
    origens: origensDasPartidas(partidas),
  };
  await tx.eventoRebanho.update({ where: { cliente_id_id: { cliente_id: clienteId, id: evento.id } }, data: { dados: dadosAtualizados } });
  evento.dados = dadosAtualizados;

  await validarEReprojetarPorOrigem(
    tx,
    clienteId,
    envolvidas,
    'REBANHO_SALDO_HISTORICO_NEGATIVO',
    'a alteração de lote deixaria saldo negativo numa data; nada foi gravado',
    detalheSaldo(posicoes, areas, pedidos, dia),
  );
  await verificarDependenciasTemporaisModeloNovo(tx, clienteId, envolvidas, dia, { exceto: evento.id });
  await sincronizarCochosDasAreas(tx, contexto, { areaIds: areasAfetadas, dias: [dia], origem: { tipo: 'evento_rebanho', id: evento.id } });
  ponto('apos_validar_manejo');

  const idsCitados = [...new Set([...envolvidas, ...partidas.map((p) => p.origem_id)].filter(Boolean))];
  const mov = await criarPonteMovimentacao(tx, contexto, {
    clienteId,
    empresaId: e.empresaId,
    evento,
    operationKey: e.operationKey,
    usuarioId: auth.usuarioId,
    dados: {
      tipo: tipoMovimento,
      comando: COMANDO_LOTE_OPERACIONAL,
      acao_lote: acaoLote,
      escopo: e.escopo,
      lote: loteDestino.nome,
      lote_id: alvos[0].id,
      lote_ids: idsCitados,
      lote_operacional_id: loteDestino.id,
      lote_anterior_id: loteOrigem?.id ?? null,
      lote_anterior_nome: loteOrigem?.nome ?? null,
      lote_novo_id: loteDestino.id,
      lote_novo_nome: loteDestino.nome,
      area_origem_id: areaPrincipalId,
      area_origem_nome: areaPrincipalNome,
      area_ids: areasAfetadas,
      categorias: categoriasAfetadas,
      quantidade_animais: totalMovido,
      data_movimentacao: dataMov,
      linhas: linhasPonte,
      ...(e.observacoes ? { observacoes: e.observacoes } : {}),
    },
  });

  ponto('antes_auditoria_manejo');
  const depois = await auditarPosicoes(contexto, tx, clienteId, envolvidas, antes);
  const publicas = await publicasDosGrupos(tx, clienteId, envolvidas.map((id) => depois.get(id)).filter(Boolean), areas);

  return {
    httpStatus: 201,
    body: {
      modo_execucao: acaoLote,
      lote_operacional: { id: loteDestino.id, nome: loteDestino.nome, nome_normalizado: loteDestino.nome_normalizado },
      lote_anterior: loteOrigem ? { id: loteOrigem.id, nome: loteOrigem.nome } : null,
      evento: { id: evento.id, tipo: evento.tipo, data_operacional: dia },
      movimentacao: documentoComoPublico(mov),
      lotes: publicas,
      posicoes: publicas,
    },
  };
};

/**
 * `POST /rebanho/comandos/lote-operacional`: uma transação PostgreSQL, idempotente por `operation_id`.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {Record<string, any>} entrada
 * @returns {Promise<{status: number, body: Record<string, unknown>}>}
 */
export const executarComandoLoteOperacional = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const e = lerEntradaLoteOperacional(entrada);
  const fingerprint = fingerprintDePayload({ comando: `${COMANDO_LEDGER}:${COMANDO_LOTE_OPERACIONAL}`, ...e, operationKey: undefined });
  const prisma = getPrismaClient();
  const r = await prisma.$transaction(async (tx) =>
    executarComIdempotencia(tx, {
      clienteId: auth.clienteId,
      operationKey: e.operationKey,
      tipoOperacao: TIPO_OPERACAO_LOTE_OPERACIONAL,
      fingerprint,
      executar: () => executarLoteOperacional(tx, contexto, e),
    }),
  );
  return { status: r.httpStatus, body: { ...r.body, replay: r.replay } };
};

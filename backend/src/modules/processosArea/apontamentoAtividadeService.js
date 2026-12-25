/**
 * ATIVIDADES-D — Lançar a etapa: o apontamento do dia (o que foi FEITO naquele dia numa etapa do processo), a situação
 * de cada etapa e a conclusão/reabertura do processo.
 *
 * - Um comando por vez em cada processo: o processo é travado (FOR UPDATE) no começo da transação.
 * - O servidor mantém a situação da etapa (PENDENTE | EM_ANDAMENTO | FEITA | PULADA), a data de conclusão e a situação
 *   do processo (ABERTO | CONCLUIDO) na MESMA transação do apontamento. O app nunca manda a situação.
 * - empresa_id vem do processo; usuario_id/usuario_nome vêm da sessão; medido_em é a cópia do tipo de atividade.
 * - NÃO calcula custo (fatia F), NÃO trata carência.
 *
 * ATIVIDADES-E1 — produto gasto: cada linha de `produtos` é uma SAÍDA do estoque pelo motor (origem `processo_area`,
 * a data do apontamento, custo médio; lote pelo vencimento mais próximo, ou os lotes escolhidos na linha — D-PROD-531). A linha nunca é apagada: editar os produtos
 * estorna as linhas em vigor e lança as novas; excluir o apontamento com linha é LÓGICO (`excluido_em`) e estorna com
 * o recálculo do estoque, pelo mesmo caminho da exclusão da saída manual. Com produto, o pedido leva `operation_id`
 * (repetível). Travas: processo (FOR UPDATE) → LocalEstoque (FOR KEY SHARE) → Produto → camadas → movimentos.
 *
 * ATIVIDADES-E2 — máquina (só a leitura final; a inicial vem da série do medidor do bem) e mão de obra (horas ou
 * diárias): as regras em `apontamentoRecursos.js`. As linhas nunca são apagadas: trocar ou excluir marca `excluido_em`.
 * Travas: processo → Empresa (FOR SHARE) → Bem (FOR UPDATE) → o estoque da E1.
 */

import { Prisma } from '@prisma/client';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { registrarEvento } from '../auditoria/auditService.js';
import {
  AppError,
  processoAreaNotFound,
  processoAreaInvalido,
  processoAreaAbertoConflito,
  apontamentoAtividadeNotFound,
  apontamentoProdutoMovimentoPosterior,
} from '../../shared/errors/AppError.js';
import { executarComIdempotencia, fingerprintDePayload } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { MENSAGEM_CONFLITO_IDEMPOTENTE, TRANSACAO_LONGA, emTransacao } from '../../shared/prisma/transacaoConcorrente.js';
import { CASAS_QUANTIDADE, paraBanco as decimalParaBanco } from '../financeiro/decimalFinanceiro.js';
import { SELECT_CONVERSOES, resolverUnidade } from '../produtos/produtoUnidadesConversao.js';
import { conferirQuantidadeDoCorpo, unidadeDoCorpo } from '../produtos/unidadeLancamento.js';
import {
  aplicarSaidaDoProcesso,
  estornarSaidaDoProcesso,
  exigirLocaisEstoque,
  numerarMovimentos,
  numeroMovimentoProvisorio,
  travarProdutosEstoque,
  normalizarLotesEscolhidos,
} from '../estoqueFisico/estoqueFisicoMotor.js';
import { buscarMovimentoPosterior } from '../estoqueFisico/movimentoPosterior.js';
import { aplicarExclusaoComRecalculo, planejarExclusaoComRecalculo } from '../estoqueRecalculo/estoqueExclusaoRecalculo.js';
import { hojeDaEmpresa } from '../rebanhoLedger/rebanhoLedgerTempo.js';
import {
  buscarProcessoArea,
  buscarAbertosDasAreas,
  atualizarProcessoAreaPorId,
  travarProcessoArea,
  buscarNomeDoUsuario,
  inserirApontamento,
  atualizarApontamentoPorId,
  excluirApontamentoPorId,
  marcarApontamentoExcluido,
  contarLinhasDoApontamento,
  inserirLinhaProduto,
  marcarLinhaEstornada,
  atualizarEtapaPorId,
} from './processoAreaRepository.js';
import {
  contarRecursosDoApontamento,
  exigirMaquinasSemLeituraDepois,
  gravarMaoDeObra,
  gravarMaquinas,
  maoDeObraPedida,
  maquinasPedidas,
  marcarMaoDeObraExcluida,
  marcarMaquinasExcluidas,
  prepararMaoDeObra,
  prepararMaquinas,
  retratoDaMaoDeObra,
  retratoDasMaquinas,
} from './apontamentoRecursos.js';
import { operadorDoLancamento } from './operadorLancamento.js';
import { encerrarServicoAoExcluir } from './servicoAoExcluir.js';
import { exigirDataAteOsRegistros } from './servicoAoMudarData.js';
import { dadosDoApontamento, nomeNaLixeira } from './dadosParaLixeira.js';
import { guardarNaLixeira } from '../lixeira/lixeiraGuardar.js';
import { extrasCrus, extrasParaGravar } from '../../plataforma/porta/camposExtras.js';
import { soCamposCriados } from './camposCriadosDaAtividade.js';

/** ATIVIDADES-E1: no máximo 20 linhas de produto por lançamento. */
export const PRODUTOS_POR_APONTAMENTO_MAX = 20;
export const TIPO_LANCAR = 'processo_area_apontamento_lancar';
export const TIPO_EDITAR = 'processo_area_apontamento_editar';
import { comoProcessoAreaPublico, comoDataPura, paraBanco, arredondar, hojeParaMostrar, exigirProcessoAberto } from './processoAreaService.js';

/**
 * D-PROD-531 (área opcional): a quantidade (os ha feitos, ou h/m/un) do corpo. `null` (ou ausente no lançar) = não
 * informada; um número tem de ser maior que zero (a validação recusa o resto).
 * @param {unknown} valor
 * @returns {number|null}
 */
export const quantidadeDoCorpo = (valor) => (valor === null || valor === undefined ? null : Number(valor));

/** A quantidade gravada: nula quando não foi informada. @param {unknown} valor @returns {number|null} */
export const quantidadeGravada = (valor) => (valor === null || valor === undefined ? null : Number(valor));

/** @param {unknown} valor */
const textoOuNulo = (valor) => {
  if (typeof valor !== 'string') return null;
  const limpo = valor.trim();
  return limpo === '' ? null : limpo.toUpperCase();
};

/** Violação do índice único parcial ao reabrir (corrida): a mesma recusa da conferência. @param {unknown} erro */
const eAberturaDuplicada = (erro) => erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === 'P2002';

/** @param {Record<string, any>} processo @param {string} etapaId */
const etapaDoProcesso = (processo, etapaId) => {
  const etapa = (processo.etapas ?? []).find((e) => e.id === etapaId);
  if (!etapa) throw processoAreaNotFound('etapa não encontrada neste planejamento');
  return etapa;
};

/** @param {Record<string, any>} processo @param {string} apontamentoId */
const apontamentoDoProcesso = (processo, apontamentoId) => {
  for (const etapa of processo.etapas ?? []) {
    const apontamento = (etapa.apontamentos ?? []).find((a) => a.id === apontamentoId);
    if (apontamento) return { etapa, apontamento };
  }
  throw apontamentoAtividadeNotFound();
};

/**
 * As regras de um apontamento (novo ou editado) contra os OUTROS apontamentos da mesma etapa.
 * @param {{processo: Record<string, any>, etapa: Record<string, any>, outros: Array<Record<string, any>>, hoje: string,
 *   data: string, quantidade: number|null, concluiu: boolean, medidoEm: string}} p
 */
const validarApontamento = ({ processo, etapa, outros, hoje, data, quantidade, concluiu, medidoEm }) => {
  const onde = { etapa: etapa.ordem, etapa_id: etapa.id };
  const inicio = comoDataPura(processo.data_inicio);
  if (data > hoje) throw processoAreaInvalido('data_futura', { ...onde, data, hoje });
  if (inicio && data < inicio) throw processoAreaInvalido('data_antes_inicio', { ...onde, data, data_inicio: inicio });
  // D-PROD-531: a quantidade é opcional (nula = não informada; conta como 0 no feito). Informada, maior que zero.
  if (quantidade !== null && (!Number.isFinite(quantidade) || quantidade <= 0)) throw processoAreaInvalido('quantidade_invalida', onde);

  if (medidoEm === 'HA' && quantidade !== null) {
    const area = Number(processo.area_trabalhada_ha);
    const jaFeito = arredondar(outros.filter((a) => a.medido_em === 'HA').reduce((soma, a) => soma + Number(a.quantidade ?? 0), 0));
    if (jaFeito + quantidade > area + 1e-9) {
      throw processoAreaInvalido('quantidade_passou_area', {
        ...onde,
        area_trabalhada_ha: area,
        ja_lancado_ha: jaFeito,
        falta_ha: Math.max(0, arredondar(area - jaFeito)),
      });
    }
  }

  const concluinte = outros.find((a) => a.concluiu_etapa);
  const maiorOutra = outros.reduce((maior, a) => {
    const d = comoDataPura(a.data);
    return d && (maior === null || d > maior) ? d : maior;
  }, /** @type {string|null} */ (null));
  if (concluiu) {
    if (concluinte) throw processoAreaInvalido('concluinte_duplicado', onde);
    if (maiorOutra && data < maiorOutra) throw processoAreaInvalido('concluinte_nao_ultimo', onde);
  } else if (concluinte && data > comoDataPura(concluinte.data)) {
    throw processoAreaInvalido('concluinte_nao_ultimo', onde);
  }
};

/**
 * Situação de cada etapa a partir dos apontamentos gravados: sem apontamento → PENDENTE; com o que terminou → FEITA
 * (data de conclusão = a dele); senão EM_ANDAMENTO. PULADA fica como está (não tem apontamento).
 * Depois, a do processo: toda etapa FEITA ou PULADA e pelo menos 1 FEITA → CONCLUIDO; senão ABERTO. Voltar de
 * CONCLUIDO para ABERTO só se a área não tem outro processo aberto.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} processoId
 */
const recalcularSituacoes = async (tx, clienteId, processoId) => {
  const processo = await buscarProcessoArea(clienteId, processoId, tx);
  if (!processo) throw processoAreaNotFound();
  const situacoes = [];
  for (const etapa of processo.etapas) {
    let situacao = etapa.situacao;
    let dataConclusao = comoDataPura(etapa.data_conclusao);
    if (situacao !== 'PULADA') {
      const concluinte = etapa.apontamentos.find((a) => a.concluiu_etapa);
      if (etapa.apontamentos.length === 0) [situacao, dataConclusao] = ['PENDENTE', null];
      else if (concluinte) [situacao, dataConclusao] = ['FEITA', comoDataPura(concluinte.data)];
      else [situacao, dataConclusao] = ['EM_ANDAMENTO', null];
      if (situacao !== etapa.situacao || dataConclusao !== comoDataPura(etapa.data_conclusao)) {
        await atualizarEtapaPorId(tx, clienteId, etapa.id, { situacao, data_conclusao: dataConclusao ? paraBanco(dataConclusao) : null });
      }
    }
    situacoes.push(situacao);
  }

  if (processo.situacao === 'CANCELADO') return processo.situacao;
  const concluido = situacoes.length > 0 && situacoes.every((s) => s === 'FEITA' || s === 'PULADA') && situacoes.includes('FEITA');
  const desejada = concluido ? 'CONCLUIDO' : 'ABERTO';
  if (desejada !== processo.situacao) {
    if (desejada === 'ABERTO') {
      const outro = (await buscarAbertosDasAreas(tx, clienteId, [processo.area_id])).find((p) => p.id !== processo.id);
      if (outro) {
        throw processoAreaAbertoConflito({
          area: outro.area_nome,
          area_id: outro.area_id,
          processo_id: outro.id,
          modelo: outro.modelo_processo_nome,
          data_inicio: comoDataPura(outro.data_inicio),
        });
      }
    }
    await atualizarProcessoAreaPorId(tx, clienteId, processo.id, { situacao: desejada });
  }
  return desejada;
};

/**
 * O esqueleto de todo comando: trava o processo, lê, executa, recalcula as situações e devolve o processo público.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} processoId
 * @param {(p: {tx: import('@prisma/client').Prisma.TransactionClient, auth: import('../../shared/auth/authContext.js').AuthContext, processo: Record<string, any>}) => Promise<{entidade: string, entidadeId: string, acao: string, dadosAnteriores?: unknown, dadosNovos?: unknown}|null>} executar `null`: nada mudou, sem registro no histórico
 */
const comandoNoProcesso = async (contexto, processoId, executar, idempotencia = null) => {
  const auth = exigirAuthContext(contexto?.auth);
  /** @param {import('@prisma/client').Prisma.TransactionClient} tx */
  const corpo = async (tx) => {
    await travarProcessoArea(tx, auth.clienteId, processoId);
    const processo = await buscarProcessoArea(auth.clienteId, processoId, tx);
    if (!processo) throw processoAreaNotFound();
    const evento = await executar({ tx, auth, processo });
    const situacao = await recalcularSituacoes(tx, auth.clienteId, processoId);

    const hoje = await hojeParaMostrar(tx, auth.clienteId, processo.empresa_id);
    const publico = comoProcessoAreaPublico(await buscarProcessoArea(auth.clienteId, processoId, tx), hoje);
    if (evento) await registrarEvento(contexto, evento, tx);
    if (situacao !== processo.situacao) {
      await registrarEvento(
        contexto,
        { acao: 'update', entidade: 'ProcessoArea', entidadeId: processoId, dadosAnteriores: { situacao: processo.situacao }, dadosNovos: { situacao } },
        tx
      );
    }
    return publico;
  };
  try {
    // ATIVIDADES-E1: espera longa (as travas do estoque); com `operation_id`, o recibo torna o pedido repetível.
    if (!idempotencia) return await emTransacao(TRANSACAO_LONGA, corpo);
    const r = await emTransacao(
      TRANSACAO_LONGA,
      (tx) =>
        executarComIdempotencia(tx, {
          clienteId: auth.clienteId,
          operationKey: idempotencia.operationId,
          tipoOperacao: idempotencia.tipo,
          fingerprint: fingerprintDePayload({ processoId, ...idempotencia.payload }),
          executar: async () => ({ httpStatus: 200, body: await corpo(tx) }),
        }),
      {
        operation_id: {
          erro: () => new AppError('CONCURRENCY_CONFLICT', MENSAGEM_CONFLITO_IDEMPOTENTE),
          conferir: (tx) =>
            tx.operacaoIdempotente.findFirst({
              where: { cliente_id: auth.clienteId, operation_key: idempotencia.operationId, tipo_operacao: idempotencia.tipo },
              select: { id: true },
            }),
        },
      }
    );
    return r.body;
  } catch (erro) {
    if (eAberturaDuplicada(erro)) throw processoAreaAbertoConflito();
    throw erro;
  }
};

// ─── ATIVIDADES-E1: produto gasto (saída do estoque) ─────────────────────────

/** A recusa da unidade (as regras da saída manual), na linha `indice`. */
const erroDeUnidade = (etapa, indice) => (reason, mensagem, extra = {}) =>
  new AppError('PROCESSO_AREA_INVALIDO', `${etapa.ordem ? `etapa ${etapa.ordem}` : 'lançamento avulso'}: ${String(mensagem).replace('do lançamento', 'do produto')}; nada foi gravado`, {
    details: { field: 'unidade', reason, ...extra, indice, etapa: etapa.ordem, etapa_id: etapa.id },
  });

/**
 * Confere as linhas pedidas (sem banco): tipo que pede produto, no máximo 20, um par produto × depósito por lançamento.
 *
 * D-PROD-531 (unidade de lançamento, a mesma regra da D-PROD-310 nos outros lançamentos): a linha vem em um de dois
 * formatos.
 *  - `unidade` + `quantidade`: a quantidade digitada nessa unidade (a de estoque ou a sigla de uma conversão), como
 *    sempre;
 *  - `unidade_lancamento` + `quantidade_lancamento` (o id ou a sigla da conversão e a quantidade nela): aí `quantidade`,
 *    se vier, é a conta na unidade de estoque que a tela mostrou, e o servidor confere (`quantidade_divergente`).
 *
 * D-PROD-531 (escolher lote, a regra da D-PROD-282 nas outras saídas): `lotes: [{ estoque_lote_nota_id, quantidade }]`
 * opcional, na unidade de ESTOQUE. Sem a lista, o FEFO de sempre (o vencido entra, sem confirmação). Com ela, o motor
 * confere: cada lote é do produto e do depósito da linha e tem o saldo, e a soma fecha com a quantidade de estoque
 * da linha. O lote vencido escolhido também não pede confirmação nem recusa. Produto sem controle de lote com a
 * lista: recusa (`produto_sem_controle_de_lote`).
 * @param {Record<string, any>} etapa @param {unknown} entrada
 * @returns {Array<{produto_id: string, local_estoque_id: string, unidade: string, quantidade: string, quantidade_estoque_conferir?: string, lotes?: Array<{estoque_lote_nota_id: string, quantidade: string}>}>}
 */
export const linhasPedidas = (etapa, entrada) => {
  const lista = Array.isArray(entrada) ? entrada : [];
  const onde = { etapa: etapa.ordem, etapa_id: etapa.id };
  if (lista.length === 0) return [];
  if (!etapa.tipoAtividade?.pede_produto) throw processoAreaInvalido('produto_nao_pedido', onde);
  if (lista.length > PRODUTOS_POR_APONTAMENTO_MAX) throw processoAreaInvalido('produtos_demais', onde);
  const pares = new Set();
  return lista.map((item, indice) => {
    const par = `${item.produto_id}|${item.local_estoque_id}`;
    if (pares.has(par)) throw processoAreaInvalido('par_duplicado', { ...onde, indice });
    pares.add(par);
    const lotes = normalizarLotesEscolhidos(item.lotes, { indice });
    const base = { produto_id: String(item.produto_id), local_estoque_id: String(item.local_estoque_id), ...(lotes ? { lotes } : {}) };
    const lancamento = unidadeDoCorpo(item, `produtos[${indice}].`);
    if (lancamento) {
      const conferir = item.quantidade === undefined || item.quantidade === null ? {} : { quantidade_estoque_conferir: String(item.quantidade) };
      return { ...base, unidade: lancamento.unidade_lancamento, quantidade: lancamento.quantidade_lancamento, ...conferir };
    }
    if (!(Number(item.quantidade) > 0)) throw processoAreaInvalido('produto_quantidade_invalida', { ...onde, indice });
    return { ...base, unidade: String(item.unidade).trim().toUpperCase(), quantidade: String(item.quantidade) };
  });
};

/** O id de uma conversão do produto vira a sigla dela; a sigla passa em maiúsculas. @param {any} produto @param {string} unidade */
const siglaDaUnidade = (produto, unidade) => {
  const porId = (produto?.unidadesConversao ?? []).find((/** @type {any} */ c) => c.id === unidade);
  return porId ? String(porId.sigla).toUpperCase() : String(unidade).trim().toUpperCase();
};

/**
 * Trava depósitos e produtos (os de antes e os de depois, numa chamada só: ordem canônica) e carrega os produtos da
 * fazenda do processo com as conversões. As linhas novas são conferidas: produto desta fazenda e ativo, depósito ativo
 * e unidade (a de estoque ou uma conversão ativa com uso em saída).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} cli @param {Record<string, any>} processo
 * @param {Record<string, any>} etapa @param {ReturnType<typeof linhasPedidas>} novas @param {Array<Record<string, any>>} vigentes
 */
export const prepararEstoque = async (tx, cli, processo, etapa, novas, vigentes) => {
  const locais = await exigirLocaisEstoque(tx, cli, [
    ...novas.map((l) => ({ id: l.local_estoque_id, field: /** @type {const} */ ('local_estoque_id'), exigirAtivo: true })),
    ...vigentes.map((l) => ({ id: l.local_estoque_id, field: /** @type {const} */ ('local_estoque_id'), exigirAtivo: false })),
  ]);
  const ids = await travarProdutosEstoque(tx, cli, processo.empresa_id, [...vigentes.map((l) => l.produto_id), ...novas.map((l) => l.produto_id)]);
  const produtos = new Map(
    (await tx.produto.findMany({ where: { cliente_id: cli, empresa_id: processo.empresa_id, id: { in: ids } }, include: { unidadesConversao: SELECT_CONVERSOES } })).map((p) => [p.id, p])
  );
  const onde = { etapa: etapa.ordem, etapa_id: etapa.id };
  const quantidades = novas.map((linha, indice) => {
    const p = produtos.get(linha.produto_id);
    if (!p) throw processoAreaInvalido('produto_inexistente', { ...onde, indice });
    if (!p.ativo) throw processoAreaInvalido('produto_inativo', { ...onde, indice });
    const unidade = siglaDaUnidade(p, linha.unidade);
    const r = resolverUnidade(p, unidade, { uso: 'venda', erro: erroDeUnidade(etapa, indice) });
    const quantidadeEstoque = r.quantidadeEstoque(linha.quantidade);
    // D-PROD-531: no formato `unidade_lancamento`, a conta que a tela mostrou tem de bater com a do servidor.
    if (linha.quantidade_estoque_conferir !== undefined) {
      conferirQuantidadeDoCorpo(
        linha.quantidade_estoque_conferir,
        { unidade, quantidadeLancamento: String(linha.quantidade), fator: decimalParaBanco(r.fator, CASAS_QUANTIDADE), quantidadeEstoque },
        { indice, etapa: etapa.ordem, etapa_id: etapa.id }
      );
    }
    return { unidade, fator: r.fator, quantidadeEstoque };
  });
  return { locais, produtos, quantidades };
};

/** O texto do movimento de saída: "Processo: <modelo> · <tipo de atividade> · <área>". */
export const textoDaSaida = (processo, etapa) =>
  // ATIVIDADES-G1: o lançamento avulso (sem planejamento) não diz "Planejamento" no movimento de estoque.
  [processo.avulso ? 'Atividade avulsa' : 'Planejamento', [processo.modelo_processo_nome, etapa.tipo_atividade_nome, processo.area_nome].filter(Boolean).join(' · ')].join(': ').slice(0, 200);

/**
 * Uma saída por linha nova, com a data do apontamento. Devolve os ids dos movimentos (para numerar).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {any} contexto @param {string} cli
 */
export const lancarLinhas = async (tx, contexto, cli, { processo, etapa, apontamentoId, dia, novas, preparo }) => {
  const movimentos = [];
  const motivo = textoDaSaida(processo, etapa);
  for (const [indice, linha] of novas.entries()) {
    const p = preparo.produtos.get(linha.produto_id);
    const local = preparo.locais.get(linha.local_estoque_id);
    const q = preparo.quantidades[indice];
    const r = await aplicarSaidaDoProcesso(tx, contexto, {
      empresaId: processo.empresa_id,
      produto: p,
      local: { id: local.id, nome: local.nome },
      quantidadeKg: q.quantidadeEstoque,
      dia,
      origem: { operacaoId: apontamentoId, motivo },
      numeroMovimento: numeroMovimentoProvisorio(),
      contextoErro: { field: 'produtos', indice },
      // D-PROD-531: os lotes escolhidos (na unidade de estoque); sem eles, FEFO.
      lotes: linha.lotes ?? null,
    });
    movimentos.push(r.movimento.id);
    await inserirLinhaProduto(tx, {
      cliente_id: cli,
      empresa_id: processo.empresa_id,
      apontamento_atividade_id: apontamentoId,
      ordem: indice + 1,
      produto_id: p.id,
      local_estoque_id: local.id,
      unidade: q.unidade ?? linha.unidade,
      quantidade: linha.quantidade,
      fator: decimalParaBanco(q.fator, CASAS_QUANTIDADE),
      quantidade_estoque: decimalParaBanco(q.quantidadeEstoque, CASAS_QUANTIDADE),
      movimentacao_estoque_id: r.movimento.id,
    });
  }
  return movimentos;
};

/** Os estornos já gravados das linhas deste apontamento (nunca contam como "depois" de uma linha em vigor). */
export const estornosDoApontamento = async (tx, cli, apontamentoId) =>
  (
    await tx.apontamentoAtividadeProduto.findMany({
      where: { cliente_id: cli, apontamento_atividade_id: apontamentoId, NOT: { movimentacao_estorno_id: null } },
      select: { movimentacao_estorno_id: true },
    })
  ).map((l) => /** @type {string} */ (l.movimentacao_estorno_id));

/**
 * Estorna as linhas em vigor (o motor devolve o que saiu, com as mesmas fatias de lote) e marca cada uma com o estorno.
 * O estorno tem a data de hoje na fazenda, como na saída manual.
 */
export const estornarLinhas = async (tx, contexto, cli, { processo, apontamentoId, vigentes, produtos, hoje, motivoEstorno }) => {
  const movimentos = new Map(
    (await tx.movimentacaoEstoque.findMany({ where: { cliente_id: cli, id: { in: vigentes.map((l) => l.movimentacao_estoque_id) } }, select: { id: true, lotes_consumidos: true } })).map((m) => [m.id, m])
  );
  const estornos = [];
  for (const linha of vigentes) {
    const fatias = /** @type {any} */ (movimentos.get(linha.movimentacao_estoque_id))?.lotes_consumidos;
    if (!Array.isArray(fatias) || !fatias.length) throw apontamentoProdutoMovimentoPosterior({ linha: linha.ordem, reason: 'fatias_ausentes' });
    const r = await estornarSaidaDoProcesso(tx, contexto, {
      empresaId: processo.empresa_id,
      item: { ordem: linha.ordem, quantidade_estoque: linha.quantidade_estoque.toString(), movimentacao_estoque_id: linha.movimentacao_estoque_id },
      consumos: fatias.map((f) => ({ estoque_lote_nota_id: f.lote_id, quantidade: f.quantidade })),
      produto: produtos.get(linha.produto_id),
      local: { id: linha.local_estoque_id, nome: linha.local?.nome ?? null },
      dia: hoje,
      origem: { operacaoId: apontamentoId, motivoEstorno },
      numeroMovimento: numeroMovimentoProvisorio(),
    });
    estornos.push(r.movimento.id);
    await marcarLinhaEstornada(tx, cli, linha.id, r.movimento.id);
  }
  return estornos;
};

/** O retrato das linhas para a auditoria. @param {Array<Record<string, any>>} linhas */
export const retratoDasLinhas = (linhas) =>
  linhas.map((l) => ({
    produto_id: l.produto_id,
    local_estoque_id: l.local_estoque_id,
    unidade: l.unidade,
    quantidade: String(l.quantidade),
    ...(Array.isArray(l.lotes) && l.lotes.length ? { lotes: l.lotes.map((/** @type {any} */ x) => ({ estoque_lote_nota_id: x.estoque_lote_nota_id, quantidade: x.quantidade })) } : {}),
  }));

/** @param {Record<string, any>} a */
const comoRetrato = (a) => ({
  id: a.id,
  data: comoDataPura(a.data),
  quantidade: quantidadeGravada(a.quantidade),
  medido_em: a.medido_em,
  concluiu_etapa: Boolean(a.concluiu_etapa),
  observacao: a.observacao ?? null,
});

/**
 * Lançar: o que foi feito num dia numa etapa PENDENTE ou EM_ANDAMENTO de processo ABERTO. Ordem livre entre as etapas.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} processoId @param {string} etapaId
 * @param {{data: string, quantidade?: number|null, concluiu_etapa?: boolean, observacao?: string|null, produtos?: Array<Record<string, any>>, maquinas?: Array<Record<string, any>>, mao_de_obra?: Array<Record<string, any>>, operation_id?: string, operador_id?: string|null, operador_nome?: string|null}} entrada
 * @param {import('./dadosParaLixeira.js').Restauracao|null} [restauracao] D-PROD-730: a volta da lixeira
 */
export const lancar = async (contexto, processoId, etapaId, entrada, restauracao = null) => {
  const temLinhas = (lista) => Array.isArray(lista) && lista.length > 0;
  const comLinhas = temLinhas(entrada.produtos) || temLinhas(entrada.maquinas) || temLinhas(entrada.mao_de_obra);
  if (comLinhas && !entrada.operation_id) throw processoAreaInvalido('operation_id_obrigatorio');
  const idempotencia = entrada.operation_id
    ? { operationId: String(entrada.operation_id), tipo: TIPO_LANCAR, payload: { etapaId, ...entrada, operation_id: undefined } }
    : null;
  return comandoNoProcesso(contexto, processoId, async ({ tx, auth, processo }) => {
    exigirProcessoAberto(processo);
    const etapa = etapaDoProcesso(processo, etapaId);
    const novas = linhasPedidas(etapa, entrada.produtos);
    const maquinas = maquinasPedidas(etapa, entrada.maquinas);
    const maoObra = maoDeObraPedida(etapa, entrada.mao_de_obra);
    if (etapa.situacao === 'FEITA') throw processoAreaInvalido('etapa_feita', { etapa: etapa.ordem, etapa_id: etapa.id });
    if (etapa.situacao === 'PULADA') throw processoAreaInvalido('etapa_pulada', { etapa: etapa.ordem, etapa_id: etapa.id });
    const { hoje } = await hojeDaEmpresa(tx, auth.clienteId, processo.empresa_id);
    const medidoEm = etapa.tipoAtividade?.medido_em ?? 'HA';
    const concluiu = entrada.concluiu_etapa === true;
    const quantidade = quantidadeDoCorpo(entrada.quantidade);
    validarApontamento({ processo, etapa, outros: etapa.apontamentos, hoje, data: entrada.data, quantidade, concluiu, medidoEm });
    // ATIVIDADES-E2: as máquinas (trava os bens) e a mão de obra são conferidas antes de gravar qualquer coisa.
    const linhasMaquina = await prepararMaquinas(tx, auth.clienteId, processo, etapa, entrada.data, maquinas);
    const linhasMaoObra = await prepararMaoDeObra(tx, auth.clienteId, processo, etapa, maoObra);
    // Máquinas do serviço: o operador do lançamento (opcional; as colunas só vão quando ele vem).
    const operador = await operadorDoLancamento(tx, auth.clienteId, processo.empresa_id, entrada);
    const extras = await extrasParaGravar(tx, contexto, 'atividade', entrada, { empresa_id: processo.empresa_id }); // D-PROD-875

    const usuario = await buscarNomeDoUsuario(tx, auth.clienteId, auth.usuarioId);
    const nome = String(usuario?.nome || usuario?.login || auth.login || auth.usuarioId).trim().slice(0, 255);
    const { id } = await inserirApontamento(tx, {
      cliente_id: auth.clienteId,
      empresa_id: processo.empresa_id,
      processo_area_etapa_id: etapa.id,
      data: paraBanco(entrada.data),
      quantidade,
      medido_em: medidoEm,
      concluiu_etapa: concluiu,
      observacao: textoOuNulo(entrada.observacao),
      usuario_id: auth.usuarioId,
      usuario_nome: nome,
      ...operador,
      ...extras.dados,
    });
    const alvo = { cli: auth.clienteId, empresaId: processo.empresa_id, apontamentoId: id };
    await gravarMaquinas(tx, alvo, linhasMaquina);
    await gravarMaoDeObra(tx, alvo, linhasMaoObra);
    if (novas.length) {
      const preparo = await prepararEstoque(tx, auth.clienteId, processo, etapa, novas, []);
      const movimentos = await lancarLinhas(tx, contexto, auth.clienteId, { processo, etapa, apontamentoId: id, dia: entrada.data, novas, preparo });
      await numerarMovimentos(tx, auth.clienteId, movimentos);
    }
    await restauracao?.aoGravar(tx, id);
    return {
      acao: 'create',
      entidade: 'ApontamentoAtividade',
      entidadeId: id,
      dadosNovos: {
        processo_area_id: processo.id,
        etapa: etapa.ordem,
        data: entrada.data,
        quantidade,
        medido_em: medidoEm,
        concluiu_etapa: concluiu,
        ...(operador.operador_id ? { operador_id: operador.operador_id } : {}),
        ...(novas.length ? { produtos: retratoDasLinhas(novas) } : {}),
        ...(linhasMaquina.length ? { maquinas: retratoDasMaquinas(linhasMaquina) } : {}),
        ...(linhasMaoObra.length ? { mao_de_obra: retratoDaMaoDeObra(linhasMaoObra) } : {}),
        ...extras.depois,
      },
    };
  }, idempotencia);
};

/**
 * Editar um apontamento (data, quantidade, observação, terminou) com o processo ABERTO. A situação da etapa é
 * recalculada.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} processoId @param {string} apontamentoId
 * @param {{data?: string, quantidade?: number|null, concluiu_etapa?: boolean, observacao?: string|null, produtos?: Array<Record<string, any>>, maquinas?: Array<Record<string, any>>, mao_de_obra?: Array<Record<string, any>>, operation_id?: string, operador_id?: string|null, operador_nome?: string|null}} entrada
 */
export const editarApontamento = async (contexto, processoId, apontamentoId, entrada) => {
  const trocaProdutos = Array.isArray(entrada.produtos);
  const trocaMaquinas = Array.isArray(entrada.maquinas);
  const trocaMaoObra = Array.isArray(entrada.mao_de_obra);
  if ((trocaProdutos || trocaMaquinas || trocaMaoObra) && !entrada.operation_id) throw processoAreaInvalido('operation_id_obrigatorio');
  const idempotencia = entrada.operation_id
    ? { operationId: String(entrada.operation_id), tipo: TIPO_EDITAR, payload: { apontamentoId, ...entrada, operation_id: undefined } }
    : null;
  return comandoNoProcesso(contexto, processoId, async ({ tx, auth, processo }) => {
    // D-PROD-875: só os campos criados no MAK Studio. Não mexe em data, estoque nem situação, e por isso vale também no
    // planejamento concluído.
    if (soCamposCriados(entrada)) {
      if (processo.situacao === 'CANCELADO') throw processoAreaInvalido('cancelado');
      const { apontamento: so } = apontamentoDoProcesso(processo, apontamentoId);
      const { dados, antes, depois } = await extrasParaGravar(tx, contexto, 'atividade', entrada, { id: so.id, empresa_id: processo.empresa_id });
      if (!Object.keys(dados).length) return null;
      await atualizarApontamentoPorId(tx, auth.clienteId, so.id, dados);
      return { acao: 'update', entidade: 'ApontamentoAtividade', entidadeId: so.id, dadosAnteriores: { id: so.id, ...antes }, dadosNovos: { id: so.id, ...depois } };
    }
    exigirProcessoAberto(processo);
    const { etapa, apontamento } = apontamentoDoProcesso(processo, apontamentoId);
    const vigentes = apontamento.produtos ?? [];
    const novas = trocaProdutos ? linhasPedidas(etapa, entrada.produtos) : [];
    const vigentesMaquina = apontamento.maquinas ?? [];
    const vigentesMaoObra = apontamento.maoObra ?? [];
    const maquinas = trocaMaquinas ? maquinasPedidas(etapa, entrada.maquinas) : [];
    const maoObra = trocaMaoObra ? maoDeObraPedida(etapa, entrada.mao_de_obra) : [];
    const { hoje } = await hojeDaEmpresa(tx, auth.clienteId, processo.empresa_id);
    const data = entrada.data ?? comoDataPura(apontamento.data);
    // D-PROD-531: `quantidade: null` apaga a área informada; ausente, fica a gravada (que pode ser nula).
    const quantidade = entrada.quantidade !== undefined ? quantidadeDoCorpo(entrada.quantidade) : quantidadeGravada(apontamento.quantidade);
    const concluiu = entrada.concluiu_etapa !== undefined ? entrada.concluiu_etapa === true : apontamento.concluiu_etapa;
    const outros = etapa.apontamentos.filter((a) => a.id !== apontamento.id);
    validarApontamento({ processo, etapa, outros, hoje, data, quantidade, concluiu, medidoEm: apontamento.medido_em });
    await exigirDataAteOsRegistros(tx, auth.clienteId, apontamento.id, comoDataPura(apontamento.data), data);
    // Sem `produtos` no corpo, as linhas ficam: a data delas é a do apontamento, então a data não muda.
    if (!trocaProdutos && vigentes.length && data !== comoDataPura(apontamento.data)) {
      throw processoAreaInvalido('data_com_produto', { etapa: etapa.ordem, etapa_id: etapa.id });
    }
    // ATIVIDADES-E2: a leitura da máquina é da data do apontamento; sem `maquinas`, a data não muda.
    if (!trocaMaquinas && vigentesMaquina.length && data !== comoDataPura(apontamento.data)) {
      throw processoAreaInvalido('data_com_maquina', { etapa: etapa.ordem, etapa_id: etapa.id });
    }
    let linhasMaquina = [];
    if (trocaMaquinas) {
      // "Só o último": as máquinas em vigor só saem se nada leu o bem depois delas; a inicial nova ignora as antigas.
      await exigirMaquinasSemLeituraDepois(tx, auth.clienteId, processo, vigentesMaquina);
      linhasMaquina = await prepararMaquinas(tx, auth.clienteId, processo, etapa, data, maquinas, vigentesMaquina.map((l) => l.id));
    }
    const linhasMaoObra = trocaMaoObra ? await prepararMaoDeObra(tx, auth.clienteId, processo, etapa, maoObra) : [];
    // Máquinas do serviço: o operador muda só quando vem (`null` tira).
    const operador = await operadorDoLancamento(tx, auth.clienteId, processo.empresa_id, entrada, { edicao: true });

    const extras = await extrasParaGravar(tx, contexto, 'atividade', entrada, { id: apontamento.id, empresa_id: processo.empresa_id });
    /** @type {Record<string, any>} */
    const campos = { data: paraBanco(data), quantidade, concluiu_etapa: concluiu, ...operador, ...extras.dados };
    if (entrada.observacao !== undefined) campos.observacao = textoOuNulo(entrada.observacao);
    await atualizarApontamentoPorId(tx, auth.clienteId, apontamento.id, campos);
    const alvo = { cli: auth.clienteId, empresaId: processo.empresa_id, apontamentoId: apontamento.id };
    if (trocaMaquinas) {
      await marcarMaquinasExcluidas(tx, auth.clienteId, apontamento.id);
      await gravarMaquinas(tx, alvo, linhasMaquina);
    }
    if (trocaMaoObra) {
      await marcarMaoDeObraExcluida(tx, auth.clienteId, apontamento.id);
      await gravarMaoDeObra(tx, alvo, linhasMaoObra);
    }

    if (trocaProdutos && (vigentes.length || novas.length)) {
      const preparo = await prepararEstoque(tx, auth.clienteId, processo, etapa, novas, vigentes);
      // "Nada mexeu depois" em cada linha em vigor, sob a trava dos produtos (a regra da saída manual).
      const ignorar = await estornosDoApontamento(tx, auth.clienteId, apontamento.id);
      for (const linha of vigentes) {
        const [original] = /** @type {any[]} */ (
          await tx.$queryRaw`SELECT id, numero_movimentacao, "createdAt" FROM "MovimentacaoEstoque" WHERE cliente_id = ${auth.clienteId} AND id = ${linha.movimentacao_estoque_id}`
        );
        const depois = await buscarMovimentoPosterior(tx, auth.clienteId, {
          empresaId: processo.empresa_id,
          produtoId: linha.produto_id,
          locais: [linha.local_estoque_id],
          ignorarIds: [original.id, ...ignorar],
          desde: { createdAt: original.createdAt, numero: original.numero_movimentacao },
        });
        if (depois) {
          throw apontamentoProdutoMovimentoPosterior({ linha: linha.ordem, produto_id: linha.produto_id, local_estoque_id: linha.local_estoque_id, movimento_numero: depois.numero_movimentacao });
        }
      }
      const estornos = await estornarLinhas(tx, contexto, auth.clienteId, {
        processo,
        apontamentoId: apontamento.id,
        vigentes,
        produtos: preparo.produtos,
        hoje,
        motivoEstorno: `Edição do apontamento do planejamento: ${textoDaSaida(processo, etapa)}`.slice(0, 255),
      });
      const movimentos = await lancarLinhas(tx, contexto, auth.clienteId, { processo, etapa, apontamentoId: apontamento.id, dia: data, novas, preparo });
      // Estornos primeiro, novos depois: a sequência segue a ordem real dos fatos.
      await numerarMovimentos(tx, auth.clienteId, [...estornos, ...movimentos]);
    }
    return {
      acao: 'update',
      entidade: 'ApontamentoAtividade',
      entidadeId: apontamento.id,
      dadosAnteriores: {
        ...comoRetrato(apontamento),
        ...(vigentes.length ? { produtos: retratoDasLinhas(vigentes) } : {}),
        ...(trocaMaquinas && vigentesMaquina.length ? { maquinas: retratoDasMaquinas(vigentesMaquina) } : {}),
        ...(trocaMaoObra && vigentesMaoObra.length ? { mao_de_obra: retratoDaMaoDeObra(vigentesMaoObra) } : {}),
        ...extras.antes,
      },
      dadosNovos: {
        ...comoRetrato(apontamento),
        data,
        quantidade,
        concluiu_etapa: concluiu,
        ...(entrada.observacao !== undefined ? { observacao: campos.observacao } : {}),
        ...('operador_id' in operador ? { operador_id: operador.operador_id } : {}),
        ...(trocaProdutos ? { produtos: retratoDasLinhas(novas) } : {}),
        ...(trocaMaquinas ? { maquinas: retratoDasMaquinas(linhasMaquina) } : {}),
        ...(trocaMaoObra ? { mao_de_obra: retratoDaMaoDeObra(linhasMaoObra) } : {}),
        ...extras.depois,
      },
    };
  }, idempotencia);
};

/**
 * Excluir um apontamento (processo ABERTO ou CONCLUIDO). Sem apontamento a etapa volta a PENDENTE; sem o que terminou,
 * a EM_ANDAMENTO. Processo CONCLUIDO volta a ABERTO (se a área não tem outro aberto).
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} processoId @param {string} apontamentoId
 */
export const excluirApontamento = async (contexto, processoId, apontamentoId) =>
  comandoNoProcesso(contexto, processoId, async ({ tx, auth, processo }) => {
    if (processo.situacao === 'CANCELADO') throw processoAreaInvalido('cancelado');
    const { etapa, apontamento } = apontamentoDoProcesso(processo, apontamentoId);
    // D-PROD-700: com registro em vigor no diário da máquina, recusa; sem ele, as máquinas saem do serviço.
    const { ehServico, maquinasEncerradas } = await encerrarServicoAoExcluir(tx, auth.clienteId, apontamento.id);
    const extras = await extrasCrus(tx, 'atividade', { clienteId: auth.clienteId, id: apontamento.id });
    await guardarNaLixeira(contexto, tx, {
      entidade: 'ApontamentoEtapa',
      id: apontamento.id,
      nome: nomeNaLixeira([etapa.tipo_atividade_nome, processo.area_nome], apontamento.data),
      empresaId: processo.empresa_id,
      dados: {
        processo_id: processo.id,
        etapa_id: etapa.id,
        ...(await dadosDoApontamento(tx, auth.clienteId, apontamento, { onde: { concluiu_etapa: Boolean(apontamento.concluiu_etapa) }, maquinasEncerradas })),
      },
      ...(extras ? { copias: { extras } } : {}),
    });
    // ATIVIDADES-E1/E2: sem linha de produto, máquina ou mão de obra (nunca teve), sai de verdade. Com linha, é LÓGICO:
    // o histórico do estoque e do custo fica.
    const linhas = (await contarLinhasDoApontamento(tx, auth.clienteId, apontamento.id)) + (await contarRecursosDoApontamento(tx, auth.clienteId, apontamento.id));
    if (linhas === 0 && !ehServico) {
      await excluirApontamentoPorId(tx, auth.clienteId, apontamento.id);
      return { acao: 'delete', entidade: 'ApontamentoAtividade', entidadeId: apontamento.id, dadosAnteriores: comoRetrato(apontamento) };
    }
    const vigentes = apontamento.produtos ?? [];
    const vigentesMaquina = apontamento.maquinas ?? [];
    const vigentesMaoObra = apontamento.maoObra ?? [];
    if (vigentesMaquina.length) {
      await hojeDaEmpresa(tx, auth.clienteId, processo.empresa_id); // Empresa FOR SHARE antes do Bem (a ordem do abastecimento)
      await exigirMaquinasSemLeituraDepois(tx, auth.clienteId, processo, vigentesMaquina);
    }
    let recalculo = null;
    if (vigentes.length) {
      const { hoje } = await hojeDaEmpresa(tx, auth.clienteId, processo.empresa_id);
      const preparo = await prepararEstoque(tx, auth.clienteId, processo, etapa, [], vigentes);
      // Com movimento depois no depósito, a exclusão RECALCULA o que veio depois (a mesma regra da saída manual).
      const planos = await planejarExclusaoComRecalculo(tx, auth.clienteId, {
        empresaId: processo.empresa_id,
        movimentos: vigentes.map((l) => ({ id: l.movimentacao_estoque_id, produtoId: l.produto_id, localId: l.local_estoque_id })),
        ignorarIds: await estornosDoApontamento(tx, auth.clienteId, apontamento.id),
      });
      const motivoEstorno = `Exclusão do apontamento do planejamento: ${textoDaSaida(processo, etapa)}`.slice(0, 255);
      const estornos = await estornarLinhas(tx, contexto, auth.clienteId, {
        processo,
        apontamentoId: apontamento.id,
        vigentes,
        produtos: preparo.produtos,
        hoje,
        motivoEstorno,
      });
      recalculo = planos.length
        ? await aplicarExclusaoComRecalculo(tx, contexto, planos, {
            empresaId: processo.empresa_id,
            motivo: motivoEstorno,
            origem: 'processo_area',
            estornos: new Map(vigentes.map((l, k) => [l.movimentacao_estoque_id, estornos[k]])),
          })
        : null;
      await numerarMovimentos(tx, auth.clienteId, estornos);
    }
    await marcarMaquinasExcluidas(tx, auth.clienteId, apontamento.id);
    await marcarMaoDeObraExcluida(tx, auth.clienteId, apontamento.id);
    await marcarApontamentoExcluido(tx, auth.clienteId, apontamento.id);
    return {
      acao: 'delete',
      entidade: 'ApontamentoAtividade',
      entidadeId: apontamento.id,
      dadosAnteriores: {
        ...comoRetrato(apontamento),
        ...(vigentes.length ? { produtos: retratoDasLinhas(vigentes) } : {}),
        ...(vigentesMaquina.length ? { maquinas: retratoDasMaquinas(vigentesMaquina) } : {}),
        ...(vigentesMaoObra.length ? { mao_de_obra: retratoDaMaoDeObra(vigentesMaoObra) } : {}),
      },
      dadosNovos: { excluido_logico: true, ...(recalculo ? { recalculo } : {}), ...(maquinasEncerradas.length ? { maquinas_encerradas: maquinasEncerradas } : {}) },
    };
  });

/**
 * Quem conclui o serviço de uma ETAPA terminou a etapa: o último lançamento dela leva o "terminou", como na tela do
 * lançamento, e as situações da etapa e do planejamento são recalculadas. Sem isto a etapa concluída no pasto voltava
 * para "Planejadas". Serviço sem planejamento, planejamento fechado ou etapa já FEITA: nada a fazer. Trava o
 * planejamento antes do lançamento (a ordem de `comandoNoProcesso`): chame ANTES de travar o serviço.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} servicoId
 * @returns {Promise<() => Promise<void>>} o que fazer depois de gravar a conclusão
 */
export const terminarEtapaDoServico = async (contexto, tx, servicoId) => {
  const cli = exigirAuthContext(contexto?.auth).clienteId;
  const lancamento = await tx.apontamentoAtividade.findFirst({
    where: { cliente_id: cli, id: servicoId, excluido_em: null },
    select: { processo_area_etapa_id: true, etapa: { select: { processo_area_id: true } } },
  });
  const processoId = lancamento?.etapa?.processo_area_id;
  if (!processoId) return async () => {};
  await travarProcessoArea(tx, cli, processoId);
  return async () => {
    const processo = await buscarProcessoArea(cli, processoId, tx);
    const etapa = processo?.etapas.find((/** @type {any} */ e) => e.id === lancamento.processo_area_etapa_id);
    if (!etapa || processo.situacao !== 'ABERTO' || etapa.situacao !== 'EM_ANDAMENTO') return;
    const ultimo = [...etapa.apontamentos].sort((a, b) => Number(b.data) - Number(a.data) || Number(b.createdAt) - Number(a.createdAt) || (a.id < b.id ? 1 : -1))[0];
    if (!ultimo) return;
    await atualizarApontamentoPorId(tx, cli, ultimo.id, { concluiu_etapa: true });
    const situacao = await recalcularSituacoes(tx, cli, processoId);
    await registrarEvento(
      contexto,
      {
        acao: 'update',
        entidade: 'ProcessoAreaEtapa',
        entidadeId: etapa.id,
        dadosAnteriores: { situacao: etapa.situacao },
        dadosNovos: { situacao: 'FEITA', data_conclusao: comoDataPura(ultimo.data), servico_concluido: servicoId },
      },
      tx
    );
    if (situacao !== processo.situacao) {
      await registrarEvento(
        contexto,
        { acao: 'update', entidade: 'ProcessoArea', entidadeId: processoId, dadosAnteriores: { situacao: processo.situacao }, dadosNovos: { situacao } },
        tx
      );
    }
  };
};

/**
 * Reabrir uma etapa FEITA: tira o "terminou" do apontamento que a concluiu → EM_ANDAMENTO. Processo CONCLUIDO volta
 * a ABERTO (se a área não tem outro aberto).
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} processoId @param {string} etapaId
 */
export const reabrirEtapa = async (contexto, processoId, etapaId) =>
  comandoNoProcesso(contexto, processoId, async ({ tx, auth, processo }) => {
    if (processo.situacao === 'CANCELADO') throw processoAreaInvalido('cancelado');
    const etapa = etapaDoProcesso(processo, etapaId);
    const concluinte = etapa.apontamentos.find((a) => a.concluiu_etapa);
    if (etapa.situacao !== 'FEITA' || !concluinte) throw processoAreaInvalido('etapa_nao_feita', { etapa: etapa.ordem, etapa_id: etapa.id });
    await atualizarApontamentoPorId(tx, auth.clienteId, concluinte.id, { concluiu_etapa: false });
    return {
      acao: 'update',
      entidade: 'ProcessoAreaEtapa',
      entidadeId: etapa.id,
      dadosAnteriores: { situacao: 'FEITA', data_conclusao: comoDataPura(etapa.data_conclusao) },
      dadosNovos: { situacao: 'EM_ANDAMENTO', reaberta: true },
    };
  });

/**
 * Pular: só etapa PENDENTE (sem apontamento) de processo ABERTO, com motivo. Os dias dela não contam nas datas.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} processoId @param {string} etapaId @param {{motivo?: string|null}} entrada
 */
export const pularEtapa = async (contexto, processoId, etapaId, entrada) =>
  comandoNoProcesso(contexto, processoId, async ({ tx, auth, processo }) => {
    exigirProcessoAberto(processo);
    const etapa = etapaDoProcesso(processo, etapaId);
    const onde = { etapa: etapa.ordem, etapa_id: etapa.id };
    if (etapa.situacao !== 'PENDENTE' || etapa.apontamentos.length > 0) throw processoAreaInvalido('pular_nao_pendente', onde);
    const motivo = textoOuNulo(entrada?.motivo);
    if (!motivo) throw processoAreaInvalido('motivo_pulo_obrigatorio', onde);
    await atualizarEtapaPorId(tx, auth.clienteId, etapa.id, { situacao: 'PULADA', motivo_pulo: motivo, data_conclusao: null });
    return {
      acao: 'update',
      entidade: 'ProcessoAreaEtapa',
      entidadeId: etapa.id,
      dadosAnteriores: { situacao: 'PENDENTE' },
      dadosNovos: { situacao: 'PULADA', motivo_pulo: motivo },
    };
  });

/**
 * Desfazer o pulo: PULADA volta a PENDENTE. Processo CONCLUIDO volta a ABERTO (se a área não tem outro aberto).
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} processoId @param {string} etapaId
 */
export const desfazerPulo = async (contexto, processoId, etapaId) =>
  comandoNoProcesso(contexto, processoId, async ({ tx, auth, processo }) => {
    if (processo.situacao === 'CANCELADO') throw processoAreaInvalido('cancelado');
    const etapa = etapaDoProcesso(processo, etapaId);
    if (etapa.situacao !== 'PULADA') throw processoAreaInvalido('etapa_nao_pulada', { etapa: etapa.ordem, etapa_id: etapa.id });
    await atualizarEtapaPorId(tx, auth.clienteId, etapa.id, { situacao: 'PENDENTE', motivo_pulo: null });
    return {
      acao: 'update',
      entidade: 'ProcessoAreaEtapa',
      entidadeId: etapa.id,
      dadosAnteriores: { situacao: 'PULADA', motivo_pulo: etapa.motivo_pulo ?? null },
      dadosNovos: { situacao: 'PENDENTE' },
    };
  });

/**
 * D-PROD-730 — a volta dos lançamentos de estoque: EntradaEstoque, SaidaEstoque. Contrato em `../lixeiraRefazer.js`.
 *
 * O documento excluído continua no banco; o corpo é montado dele e lançado pelo `criar` do módulo, que confere tudo de
 * novo (saldo, lote, documento, motivo, unidade) e recusa com a mensagem dele. A data é a original e o número é novo.
 */

import { getPrismaClient } from '../../../database/prismaClient.js';
import { AppError } from '../../../shared/errors/AppError.js';
import { CASAS_CUSTO, CASAS_CUSTO_UNITARIO, CASAS_QUANTIDADE, dec } from '../../financeiro/decimalFinanceiro.js';
import { diaDe } from '../../patrimonio/patrimonioComum.js';
import { TIPO_CRIAR as CRIAR_ENTRADA, ajusteGravado, ajusteParaCorpo } from '../../estoqueEntradas/entradaEstoqueRegras.js';
import { criar as criarEntrada } from '../../estoqueEntradas/entradaEstoqueService.js';
import { MODO_LOTE } from '../../estoqueFisico/estoqueFisicoMotor.js';
import { buscarRegistroPosteriorValendo } from '../../estoqueFisico/movimentoPosterior.js';
import { TIPO_CRIAR as CRIAR_SAIDA } from '../../estoqueSaidas/saidaEstoqueRegras.js';
import { criar as criarSaida } from '../../estoqueSaidas/saidaEstoqueService.js';
import { SELECT_CONVERSOES, resolverUnidade, unidadeEstoqueEfetiva } from '../../produtos/produtoUnidadesConversao.js';

/** Número como a pessoa lê, sem zeros à direita. @param {any} v */
const lido = (v) => dec(v).toFixed().replace('.', ',');

const PRODUTO = { include: { unidadesConversao: SELECT_CONVERSOES } };
const MOVIMENTO = { select: { id: true, numero_movimentacao: true, createdAt: true, lotes_consumidos: true, modo_saida_fifo: true } };

/** @param {any} doc @param {any[]} linhas */
const exigirDocumento = (doc, linhas) => {
  if (doc?.status !== 'EXCLUIDA' || !linhas.length) throw new AppError('LIXEIRA_SEM_VOLTA', 'Não dá para restaurar: o documento excluído não está mais no histórico.');
};

/**
 * A resposta do lançamento desta chave: a já gravada (restauração repetida ou interrompida antes de concluir o item) ou a
 * de agora. A gravada vem primeiro porque o cadastro pode ter mudado nesse meio-tempo.
 * @param {any} contexto @param {string} chave @param {string} tipo @param {() => Promise<{ body: any }>} lancar
 */
const lancarUmaVez = async (contexto, chave, tipo, lancar) => {
  const recibo = await getPrismaClient().operacaoIdempotente.findUnique({
    where: { cliente_id_operation_key_tipo_operacao: { cliente_id: contexto.auth.clienteId, operation_key: chave, tipo_operacao: tipo } },
    select: { status: true, response_json: true },
  });
  return /** @type {any} */ (recibo?.status === 'committed' && recibo.response_json ? recibo.response_json : (await lancar()).body);
};

/** A unidade digitada ainda dá a mesma quantidade no estoque? Unidade que saiu do cadastro: quem recusa é o módulo. @param {any} i */
const mesmaConversao = (i) => {
  try {
    const r = resolverUnidade(i.produto, i.unidade, { erro: (_r, mensagem) => new Error(mensagem) });
    return dec(r.quantidadeEstoque(dec(i.quantidade).toFixed(CASAS_QUANTIDADE))).eq(dec(i.quantidade_estoque));
  } catch {
    return true;
  }
};

/**
 * A quantidade da linha. Se a conversão mudou no cadastro (o saco era de 25 kg e hoje é de 30), a linha volta na unidade de
 * estoque: o que não pode mudar é o que entrou ou saiu do depósito.
 * @param {any} i @param {string[]} avisos
 */
const quantidadeDaLinha = (i, avisos) => {
  if (mesmaConversao(i)) return { trocada: false, unidade: i.unidade, quantidade: dec(i.quantidade).toFixed(CASAS_QUANTIDADE) };
  const unidade = unidadeEstoqueEfetiva(i.produto);
  avisos.push(`${i.produto.nome_produto} voltou como ${lido(i.quantidade_estoque)} ${unidade} (eram ${lido(i.quantidade)} ${i.unidade}): a conversão da unidade mudou no cadastro do produto.`);
  return { trocada: true, unidade, quantidade: dec(i.quantidade_estoque).toFixed(CASAS_QUANTIDADE) };
};

/** O valor que a linha levou ao estoque (líquido + despesas na entrada; o próprio total na saída). @param {any} i */
const valorDaLinha = (i) => dec(i.valor_total).minus(dec(i.valor_desconto ?? 0)).plus(dec(i.valor_acrescimo ?? 0)).plus(dec(i.custo_despesas ?? 0));

/**
 * O que não voltou igual, linha a linha: o custo, e o custo médio do depósito quando houve outro movimento depois.
 * @param {string} clienteId @param {string} empresaId @param {any[]} antes @param {any[]} agora @param {'custo_kg'|'custo_unitario'} custo
 */
const diferencas = async (clienteId, empresaId, antes, agora, custo) => {
  const db = getPrismaClient();
  const avisos = /** @type {string[]} */ ([]);
  const casas = custo === 'custo_kg' ? CASAS_CUSTO_UNITARIO : CASAS_CUSTO; // as casas em que cada documento mostra o custo
  const ignorarIds = [...antes, ...agora].map((i) => i.movimentacao_estoque_id);
  for (const [k, a] of antes.entries()) {
    const n = agora[k];
    const nome = a.produto.nome_produto;
    if (!dec(dec(a[custo]).toFixed(casas)).eq(dec(n[custo]))) {
      avisos.push(`O custo de ${nome} voltou como ${lido(n[custo])} por ${unidadeEstoqueEfetiva(a.produto)} (era ${lido(a[custo])}).`);
    } else if (!valorDaLinha(a).eq(valorDaLinha(n))) {
      avisos.push(`O valor de ${nome} voltou como ${lido(valorDaLinha(n))} (era ${lido(valorDaLinha(a))}).`);
    }
    // Com lote, cada lote guarda o próprio custo: não há custo médio que mude.
    if (a.produto.controla_lote) continue;
    const depois = await buscarRegistroPosteriorValendo(db, clienteId, {
      empresaId, produtoId: a.produto_id, locais: [a.local_estoque_id], ignorarIds, desde: { createdAt: a.movimento.createdAt, numero: a.movimento.numero_movimentacao },
    });
    if (depois) avisos.push(`${nome} teve outros movimentos em ${depois.local_nome ?? 'seu depósito'} depois deste lançamento: o custo médio pode não voltar ao de antes da exclusão.`);
  }
  return [...new Set(avisos)];
};

/** @param {any} corpo a resposta do `criar` */
const avisosDoModulo = (corpo) => (corpo.avisos ?? []).map((/** @type {any} */ a) => a.mensagem).filter(Boolean);

/** @param {any} doc @param {string} artigo */
const avisoDoFinanceiro = (doc, artigo) => (doc.operacao_financeira_id ? [`${artigo} voltou sem a ligação com o lançamento financeiro.`] : []);

/**
 * O lote de hoje: se ele saiu com a entrada que o trouxe e essa entrada voltou pela lixeira, é o lote da entrada nova.
 * @param {string} clienteId @param {string} loteId @returns {Promise<string>}
 */
const loteDeHoje = async (clienteId, loteId) => {
  const db = getPrismaClient();
  const linha = await db.entradaEstoqueItem.findFirst({
    where: { cliente_id: clienteId, estoque_lote_nota_id: loteId, movimentacao_estorno_id: { not: null } }, select: { entrada_id: true, ordem: true },
  });
  const voltou = linha && await db.itemLixeira.findFirst({
    where: { cliente_id: clienteId, entidade: 'EntradaEstoque', registro_id: linha.entrada_id, situacao: 'RESTAURADO' }, select: { restaurado_como_id: true },
  });
  const nova = voltou?.restaurado_como_id && await db.entradaEstoqueItem.findFirst({
    where: { cliente_id: clienteId, entrada_id: voltou.restaurado_como_id, ordem: linha.ordem }, orderBy: { revisao_inicio: 'desc' }, select: { estoque_lote_nota_id: true },
  });
  return nova && nova.estoque_lote_nota_id ? loteDeHoje(clienteId, nova.estoque_lote_nota_id) : loteId;
};

/** @type {Record<string, import('../lixeiraRefazer.js').Refazer>} */
export const REFAZER_ESTOQUE = {
  EntradaEstoque: async (contexto, item, chave) => {
    const { clienteId } = contexto.auth;
    const db = getPrismaClient();
    const ler = (/** @type {string} */ id) => db.entradaEstoque.findUnique({
      where: { cliente_id_id: { cliente_id: clienteId, id } },
      include: { itens: { orderBy: [{ ordem: 'asc' }, { revisao_inicio: 'asc' }], include: { produto: PRODUTO, movimentacao: MOVIMENTO } }, despesas: { orderBy: { ordem: 'asc' } } },
    });
    const doc = /** @type {any} */ (await ler(item.registro_id));
    // As linhas que a exclusão encerrou; as de revisões anteriores saíram por edição.
    const linhas = (doc?.itens ?? []).filter((/** @type {any} */ i) => i.revisao_fim === doc.revisao).map((/** @type {any} */ i) => ({ ...i, movimento: i.movimentacao }));
    exigirDocumento(doc, linhas);

    const avisos = avisoDoFinanceiro(doc, 'A entrada');
    const corpo = {
      operation_id: chave,
      empresa_id: doc.empresa_id,
      motivo_id: doc.motivo_id,
      data_entrada: diaDe(doc.data_entrada),
      fornecedor_id: doc.fornecedor_id,
      documento_numero: doc.documento_numero,
      centro_custo_id: doc.centro_custo_id,
      centro_resultado_id: doc.centro_resultado_id,
      observacao: doc.observacao,
      desconto_geral: ajusteParaCorpo(ajusteGravado(doc.desconto_geral_tipo, doc.desconto_geral_informado)),
      acrescimo_geral: ajusteParaCorpo(ajusteGravado(doc.acrescimo_geral_tipo, doc.acrescimo_geral_informado)),
      itens: linhas.map((/** @type {any} */ i) => {
        const { trocada, unidade, quantidade } = quantidadeDaLinha(i, avisos);
        return {
          produto_id: i.produto_id,
          local_estoque_id: i.local_estoque_id,
          unidade,
          quantidade,
          custo_unitario: (trocada ? dec(i.valor_total).dividedBy(dec(i.quantidade_estoque)) : dec(i.custo_unitario)).toFixed(CASAS_CUSTO_UNITARIO),
          custo_zero: i.custo_zero,
          lote_fabricante: i.lote_fabricante,
          data_validade: i.data_validade ? diaDe(i.data_validade) : null,
          desconto: ajusteParaCorpo(ajusteGravado(i.desconto_tipo, i.desconto_informado)),
          acrescimo: ajusteParaCorpo(ajusteGravado(i.acrescimo_tipo, i.acrescimo_informado)),
        };
      }),
      despesas: doc.despesas.map((/** @type {any} */ d) => ({
        tipo: d.tipo, descricao: d.descricao, valor: dec(d.valor).toFixed(CASAS_CUSTO), criterio: d.criterio, fornecedor_id: d.fornecedor_id, documento_numero: d.documento_numero,
      })),
    };
    const criada = await lancarUmaVez(contexto, chave, CRIAR_ENTRADA, () => criarEntrada(contexto, corpo));
    avisos.push(...await diferencas(clienteId, doc.empresa_id, linhas, criada.itens, 'custo_kg'), ...avisosDoModulo(criada));
    return { id: criada.id, avisos };
  },

  SaidaEstoque: async (contexto, item, chave) => {
    const { clienteId } = contexto.auth;
    const doc = /** @type {any} */ (await getPrismaClient().saidaEstoque.findUnique({
      where: { cliente_id_id: { cliente_id: clienteId, id: item.registro_id } },
      include: { itens: { orderBy: { ordem: 'asc' }, include: { produto: PRODUTO, movimento: MOVIMENTO } } },
    }));
    const linhas = doc?.itens ?? [];
    exigirDocumento(doc, linhas);

    const avisos = avisoDoFinanceiro(doc, 'A saída');
    const itens = [];
    for (const i of linhas) {
      const { unidade, quantidade } = quantidadeDaLinha(i, avisos);
      // Produto com lote: sai dos mesmos lotes de antes (escolhidos ou sugeridos), nunca de outros em silêncio.
      const lotes = i.movimento.modo_saida_fifo === MODO_LOTE ? [] : null;
      if (lotes) for (const f of i.movimento.lotes_consumidos ?? []) lotes.push({ estoque_lote_nota_id: await loteDeHoje(clienteId, f.lote_id), quantidade: f.quantidade });
      itens.push({ produto_id: i.produto_id, local_estoque_id: i.local_estoque_id, unidade, quantidade, ...(lotes ? { lotes } : {}) });
    }
    const corpo = {
      operation_id: chave,
      empresa_id: doc.empresa_id,
      motivo_id: doc.motivo_id,
      data_saida: diaDe(doc.data_saida),
      centro_custo_id: doc.centro_custo_id,
      centro_resultado_id: doc.centro_resultado_id,
      observacao: doc.observacao,
      documento_numero: doc.documento_numero,
      itens,
    };
    const criada = await lancarUmaVez(contexto, chave, CRIAR_SAIDA, () => criarSaida(contexto, corpo));
    avisos.push(...await diferencas(clienteId, doc.empresa_id, linhas, criada.itens, 'custo_unitario'), ...avisosDoModulo(criada));
    return { id: criada.id, avisos };
  },
};

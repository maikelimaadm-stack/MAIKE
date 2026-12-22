/**
 * D-PROD-730 — a volta dos lançamentos de financeiro: OperacaoFinanceira. Contrato em `../lixeiraRefazer.js`.
 *
 * Criar e confirmar rodam numa transação só, pelos núcleos da Central (os mesmos do POST, da confirmação e da compra de
 * animais): se a confirmação recusa (saldo, documento repetido, cadastro inativo), o rascunho volta atrás junto e nada fica gravado.
 */

import { getPrismaClient } from '../../../database/prismaClient.js';
import { exigirAuthContext } from '../../../shared/auth/authContext.js';
import { TELAS, acaoNaoPermitida, carregarAutorizacao, telaPermite } from '../../../shared/auth/autorizacaoTela.js';
import { AppError } from '../../../shared/errors/AppError.js';
import { executarComIdempotencia, fingerprintDePayload } from '../../../shared/idempotency/operacaoIdempotenteService.js';
import { emTransacao } from '../../../shared/prisma/transacaoConcorrente.js';
import { ZERO, dec } from '../../financeiro/decimalFinanceiro.js';
import {
  EFEITO_NENHUM, EFEITO_VINCULADO, TIPO_CRIAR, TX_EFEITO, UNICAS_DO_LANCAMENTO, confirmarNaTransacao, criarRascunhoNaTransacao, efeitoEstoqueDe, lerDocumentoComoCorpo,
  levarEntradaDeAnimais,
} from '../../financeiro/operacaoFinanceiraService.js';
import { comLotesDeHoje } from './loteDeHoje.js';

const TELA = TELAS.LANCAMENTOS_FINANCEIROS;

/** O item não tem mais o que precisa para voltar. */
const semDocumento = () => new AppError('LIXEIRA_SEM_VOLTA', 'Não dá para restaurar: o lançamento original não está mais guardado.');

/** Os valores do documento são na moeda dele; o lançamento novo nasce na do perfil de hoje. @param {any} tx @param {string} cli @param {string} empresaId @param {string} moeda */
const exigirMesmaMoeda = async (tx, cli, empresaId, moeda) => {
  const perfil = await tx.perfilFinanceiroEmpresa.findFirst({ where: { cliente_id: cli, empresa_id: empresaId }, select: { moeda: true } });
  if (perfil && perfil.moeda !== moeda) throw new AppError('LIXEIRA_SEM_VOLTA', `Não dá para restaurar: o lançamento é em ${moeda} e a moeda da fazenda agora é ${perfil.moeda}.`);
};

/** @param {string} dia AAAA-MM-DD */
const diaBr = (dia) => dia.split('-').reverse().join('/');
/** @param {any} a aviso da confirmação */
const frase = (a) => (a.tipo === 'lote_vencido' ? `Saiu do lote ${a.lote ?? 'sem número'}, vencido em ${diaBr(a.validade)}.` : a.mensagem);

/** @param {any[]} itens linhas do banco com `consumos` */
const custoDaSaida = (itens) => itens.flatMap((i) => i.consumos).reduce((t, c) => t.plus(dec(c.quantidade).times(dec(c.custo_unitario))), ZERO);

/**
 * Os lotes de antes: na compra, o lote e a validade que entraram (os da camada; os da linha como reserva); na venda de
 * produto com lote, as mesmas camadas. Se uma delas não tem mais saldo, o estoque recusa: nunca troca de lote calado.
 * @param {any} tx @param {string} cli @param {any} op @param {any[]} mercadorias
 */
const lotesDeAntes = async (tx, cli, op, mercadorias) => {
  if (op.direcao === 'PAGAR') {
    const ids = mercadorias.map((i) => i.estoque_lote_nota_id).filter(Boolean);
    const camadas = new Map((await tx.estoqueLoteNota.findMany({ where: { cliente_id: cli, id: { in: ids } }, select: { id: true, lote_fabricante: true, data_validade: true } })).map((/** @type {any} */ c) => [c.id, c]));
    return mercadorias.flatMap((i) => {
      const camada = camadas.get(i.estoque_lote_nota_id);
      const lote = camada?.lote_fabricante ?? i.lote_fabricante;
      const validade = camada?.data_validade ?? i.data_validade;
      return lote || validade ? [{ item_ordem: i.ordem, lote_fabricante: lote ?? null, data_validade: validade?.toISOString().slice(0, 10) ?? null }] : [];
    });
  }
  const comLote = new Set((await tx.produto.findMany({ where: { cliente_id: cli, id: { in: mercadorias.map((i) => i.produto_id) }, controla_lote: true }, select: { id: true } })).map((/** @type {any} */ p) => p.id));
  return comLotesDeHoje(tx, cli, mercadorias.filter((i) => comLote.has(i.produto_id) && i.consumos.length)
    .map((i) => ({ item_ordem: i.ordem, lotes: i.consumos.map((/** @type {any} */ c) => ({ estoque_lote_nota_id: c.estoque_lote_nota_id, quantidade: dec(c.quantidade).toFixed() })) })));
};

/**
 * Lança de novo o confirmado que foi excluído.
 * @param {any} tx @param {any} contexto @param {any} op o excluído (fica no banco como histórico) @param {any} dados o que foi guardado no item
 */
const refazerConfirmado = async (tx, contexto, op, dados) => {
  const cli = op.cliente_id;
  const { documento, itens } = await lerDocumentoComoCorpo(tx, cli, op);
  const mercadorias = itens.filter((i) => i.tipo_item === 'MERCADORIA');
  /** @type {string[]} */
  const avisos = [];
  // O fator (kg por saco, conversão) é o do recebimento, como na retificação: o cadastro de hoje não muda o que entrou.
  const { op: novo, plano } = await criarRascunhoNaTransacao(tx, contexto, documento, { duplicadoDeId: op.id, mercadoriasGravadas: mercadorias });
  const confirmar = (/** @type {Record<string, any>} */ mais) =>
    confirmarNaTransacao(tx, contexto, novo.id, { empresa_id: op.empresa_id, versao: novo.versao, ...mais }, undefined, mercadorias);

  const efeito = efeitoEstoqueDe(op, mercadorias.length > 0);
  let feito;
  if (!mercadorias.length) feito = await confirmar({});
  else if (efeito === EFEITO_NENHUM) feito = await confirmar({ efeito_estoque: EFEITO_NENHUM });
  else if (efeito === EFEITO_VINCULADO) {
    const doc = dados?.vinculo_estoque ?? null;
    // O vínculo é conferido antes de a confirmação gravar qualquer coisa: se não serve mais, volta só no financeiro.
    feito = doc ? await confirmar({ vinculo_estoque_id: doc.id }).catch((erro) => {
      if (erro?.code !== 'OPERACAO_VINCULO_ESTOQUE_INVALIDO') throw erro;
    }) : null;
    if (!feito) {
      feito = await confirmar({ efeito_estoque: EFEITO_NENHUM });
      const qual = doc ? `à ${doc.tipo === 'entrada' ? 'entrada' : 'saída'} nº ${doc.numero} do estoque` : 'ao documento do estoque';
      avisos.push(`O lançamento voltou sem a ligação ${qual}. Ligue de novo pela tela do lançamento.`);
    }
  } else feito = await confirmar({ lotes_por_item: await lotesDeAntes(tx, cli, op, mercadorias) });
  avisos.push(...feito.avisos.map(frase));

  const passaram = await levarEntradaDeAnimais(tx, cli, op.id, novo.id);
  if ((dados?.entradas_animais ?? []).some((/** @type {string} */ e) => !passaram.includes(e))) {
    avisos.push('A entrada de animais desta conta foi excluída ou já tem outra conta: o lançamento voltou sem a ligação com ela.');
  }
  // Documento de antes da D-PROD-672: o desconto geral passou a ir só para as mercadorias. O total é o mesmo.
  if (itens.some((i) => !dec(i.valor_liquido).eq(plano.itens[i.ordem - 1].valor_liquido))) {
    avisos.push('O desconto ou acréscimo geral foi dividido de novo entre as linhas pela regra atual: o total é o mesmo, o custo de cada linha pode mudar.');
  }
  if (op.direcao === 'RECEBER' && mercadorias.length) {
    const novas = await tx.operacaoFinanceiraItem.findMany({ where: { cliente_id: cli, operacao_id: novo.id }, include: { consumos: true } });
    if (!custoDaSaida(novas).eq(custoDaSaida(itens))) avisos.push('O custo da mercadoria vendida foi calculado de novo com o estoque de agora.');
  }
  return { id: novo.id, avisos };
};

/** O confirmado e o rascunho descartado: `dados.rascunho` decide. @type {import('../lixeiraRefazer.js').Refazer} */
const refazerLancamento = async (contexto, item, chave) => {
  const cli = exigirAuthContext(contexto?.auth).clienteId;
  const guardado = await getPrismaClient().itemLixeira.findUnique({ where: { cliente_id_id: { cliente_id: cli, id: item.id } }, select: { dados: true } });
  const dados = /** @type {any} */ (guardado?.dados) ?? null;
  // O mesmo recibo do POST: se o que voltou for descartado depois, o recibo é marcado com ele (D-PROD-110).
  const r = await emTransacao(TX_EFEITO, (tx) => executarComIdempotencia(tx, {
    clienteId: cli,
    operationKey: chave,
    tipoOperacao: TIPO_CRIAR,
    fingerprint: fingerprintDePayload({ lixeira_id: item.id }),
    executar: async () => {
      // Volta criando um lançamento: a mesma permissão do POST.
      const aut = await carregarAutorizacao(contexto, tx);
      if (!telaPermite(aut, TELA, 'novo') && !telaPermite(aut, TELA, 'salvar')) throw acaoNaoPermitida({ tela: TELA.tela, acao: 'novo' });
      if (dados?.rascunho) {
        await exigirMesmaMoeda(tx, cli, dados.documento.empresa_id, dados.moeda);
        const { op } = await criarRascunhoNaTransacao(tx, contexto, dados.documento);
        return { httpStatus: 201, body: { id: op.id, avisos: [] } };
      }
      const op = await tx.operacaoFinanceira.findUnique({ where: { cliente_id_id: { cliente_id: cli, id: item.registro_id } } });
      if (!op?.excluido_em) throw semDocumento();
      await exigirMesmaMoeda(tx, cli, op.empresa_id, op.moeda);
      return { httpStatus: 201, body: await refazerConfirmado(tx, contexto, op, dados) };
    },
  }), UNICAS_DO_LANCAMENTO);
  return /** @type {{ id: string, avisos: string[] }} */ (r.body);
};

/** @type {Record<string, import('../lixeiraRefazer.js').Refazer>} */
export const REFAZER_FINANCEIRO = { OperacaoFinanceira: refazerLancamento, OperacaoFinanceiraRascunho: refazerLancamento };

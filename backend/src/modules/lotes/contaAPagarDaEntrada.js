/**
 * Rebanho por pasto × categoria, etapa 2 — PAGAMENTO da compra de animais (opcional).
 *
 * O corpo do POST /lotes (entrada do tipo Compra) pode trazer `pagamento`:
 *   { forma: 'a_vista' | 'a_prazo', natureza_id, centro_custo_id?, centro_resultado_id?,
 *     vencimentos?: [{ data: 'AAAA-MM-DD', valor }] }
 *  - a_vista: UM vencimento no dia da entrada com o custo total (gerado aqui; se vier, tem de ser esse);
 *  - a_prazo: a lista de vencimentos; a soma tem de bater com o custo total de `contasDaCompra` (até 0,01 de
 *    diferença; o centavo de arredondamento vai para o ÚLTIMO vencimento, porque o financeiro exige soma exata).
 *
 * Empresa que USA o financeiro do MAIKE = tem `PerfilFinanceiroEmpresa` (o onboarding obrigatório da Central
 * Única de Lançamentos, D-PROD-155: sem ele nenhum lançamento é aceito). Nela, a conta a pagar é criada e
 * confirmada PELOS NÚCLEOS da própria Central (`criarRascunhoNaTransacao` + `confirmarNaTransacao`, as mesmas
 * funções do POST e da confirmação), dentro da MESMA transação da entrada: documento PAGAR, SEM_PRODUTOS
 * (o gado não é produto de estoque), parceiro = fornecedor da entrada, descrição = rótulo da entrada, rateio
 * VALOR de uma linha (natureza obrigatória da Central, informada no `pagamento`), títulos ABERTOS (sem baixa:
 * à vista não diz o método de pagamento). Empresa sem perfil financeiro: a entrada só guarda o custo.
 *
 * Exigências extras (só quando a conta é gerada): fornecedor cadastrado (`fornecedor_id`), natureza, e a
 * permissão da Central (novo/salvar + confirmar) — quem não lança no financeiro não gera conta por aqui.
 */

import { AppError } from '../../shared/errors/AppError.js';
import { TELAS, acaoNaoPermitida, carregarAutorizacao, telaPermite } from '../../shared/auth/autorizacaoTela.js';
import { criarRascunhoNaTransacao, confirmarNaTransacao } from '../financeiro/operacaoFinanceiraService.js';
import { diaValido, MAX_PARCELAS } from '../financeiro/operacaoFinanceiraPlano.js';
import { casasDaMoeda } from '../financeiro/financeiroCatalogo.js';
import { dec } from '../financeiro/decimalFinanceiro.js';
import { contasDaCompra } from './compraDaEntrada.js';

export const FORMAS_DE_PAGAMENTO = Object.freeze(['a_vista', 'a_prazo']);
/** Diferença aceita entre a soma dos vencimentos e o custo total, na menor parte da moeda (centavo no Real). */
const TOLERANCIA_CENTAVOS = 1;

/** @param {string} reason @param {string} message @param {Record<string, unknown>} [extra] */
const invalido = (reason, message, extra = {}) => new AppError('ENTRADA_PAGAMENTO_INVALIDO', message, { details: { field: 'pagamento', reason, ...extra } });

/** Valor → a menor parte da moeda (centavo no Real; o próprio guarani, que não tem centavo). @param {unknown} v @param {number} casas */
const centavosDe = (v, casas) => {
  // D-PROD-679: exato (Decimal, meio para cima), não `Math.round(Number(v) × 10^casas)`: 1,005 dá 101 centavos, não 100.
  const n = Number(v);
  if (v === null || v === undefined || v === '' || !Number.isFinite(n)) return NaN;
  return dec(typeof v === 'string' ? v.trim() : String(n)).times(dec(10).pow(casas)).toDecimalPlaces(0).toNumber();
};
/** O caminho de volta, em texto decimal mínimo (sem zeros à direita: o financeiro confere as casas da moeda). @param {number} c @param {number} casas */
const textoDeCentavos = (c, casas) => dec(String(c)).dividedBy(10 ** casas).toFixed();
const diaDe = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);
const textoOuNulo = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/**
 * Validação PURA do `pagamento` (antes de qualquer transação). Sem `pagamento` → null.
 * @param {unknown} bruto
 * @param {Record<string, any>} campos campos da entrada já tratados (`camposDe` + cabeçalho das linhas)
 * @param {Array<Record<string, any>>} linhas
 * @param {number} [casas] casas da moeda da empresa (D-PROD-711)
 */
export const pagamentoDoCorpo = (bruto, campos, linhas, casas = 2) => {
  if (bruto === undefined || bruto === null) return null;
  const p = /** @type {Record<string, any>} */ (bruto);
  if (campos.tipo !== 'Compra') throw invalido('so_compra', 'o pagamento só existe na entrada do tipo Compra');
  if (!FORMAS_DE_PAGAMENTO.includes(p.forma)) throw invalido('forma_invalida', 'forma do pagamento: a_vista ou a_prazo');
  const contas = contasDaCompra(/** @type {any} */ ({ ...campos, linhas, cabecas: Number(campos.quantidade_cabecas) || 0, casas_moeda: casas }));
  const custo = contas.custo_total === null ? 0 : centavosDe(contas.custo_total, casas);
  if (!(custo > 0)) throw invalido('sem_custo', 'para gerar o pagamento, informe o preço da compra (custo total maior que zero)');
  const dataEntrada = diaDe(campos.data_entrada);
  if (!dataEntrada || !diaValido(dataEntrada)) throw invalido('sem_data', 'para gerar o pagamento, informe a data da entrada', { field: 'data_entrada' });

  const informados = Array.isArray(p.vencimentos) ? p.vencimentos : null;
  /** @type {Array<{ data: string, centavos: number }>} */
  let vencimentos;
  if (p.forma === 'a_vista') {
    if (informados && (informados.length !== 1 || informados[0]?.data !== dataEntrada)) {
      throw invalido('vencimentos', 'à vista: um único vencimento, no dia da entrada', { data_entrada: dataEntrada });
    }
    vencimentos = [{ data: dataEntrada, centavos: informados ? centavosDe(informados[0].valor, casas) : custo }];
  } else {
    if (!informados || !informados.length) throw invalido('vencimentos', 'a prazo: informe ao menos um vencimento');
    if (informados.length > MAX_PARCELAS) throw invalido('vencimentos', `a prazo: no máximo ${MAX_PARCELAS} vencimentos`);
    vencimentos = informados.map((v, indice) => {
      if (!diaValido(v?.data)) throw invalido('vencimentos', `o vencimento ${indice + 1} não tem data válida (AAAA-MM-DD)`, { indice });
      const c = centavosDe(v?.valor, casas);
      if (!Number.isFinite(c) || c <= 0) throw invalido('vencimentos', `o vencimento ${indice + 1} precisa de valor maior que zero`, { indice });
      return { data: String(v.data), centavos: c };
    });
  }
  const soma = vencimentos.reduce((t, v) => t + v.centavos, 0);
  if (Math.abs(soma - custo) > TOLERANCIA_CENTAVOS) {
    throw new AppError('ENTRADA_PAGAMENTO_SOMA_DIFERENTE', 'a soma dos vencimentos difere do custo total da compra; nada foi gravado', {
      details: { field: 'pagamento.vencimentos', esperado: textoDeCentavos(custo, casas), informado: textoDeCentavos(soma, casas) },
    });
  }
  // O financeiro exige soma EXATA: o centavo de arredondamento fica no último vencimento.
  const ultimo = vencimentos[vencimentos.length - 1];
  ultimo.centavos += custo - soma;
  if (ultimo.centavos <= 0) throw invalido('vencimentos', 'o último vencimento ficaria sem valor');
  return {
    forma: p.forma,
    natureza_id: textoOuNulo(p.natureza_id),
    centro_custo_id: textoOuNulo(p.centro_custo_id),
    centro_resultado_id: textoOuNulo(p.centro_resultado_id),
    data_emissao: dataEntrada,
    total: custo,
    casas,
    vencimentos,
  };
};

/** Casas da moeda da empresa; sem perfil financeiro, as do Real. @param {any} tx @param {string} clienteId @param {string|null|undefined} empresaId */
export const casasDaMoedaDaEmpresa = async (tx, clienteId, empresaId) => {
  if (!empresaId) return 2;
  const perfil = await tx.perfilFinanceiroEmpresa.findUnique({ where: { cliente_id_empresa_id: { cliente_id: clienteId, empresa_id: empresaId } }, select: { moeda: true } });
  return casasDaMoeda(perfil?.moeda) ?? 2;
};

/** A empresa usa o financeiro do MAIKE? (tem o perfil financeiro da Central Única de Lançamentos.) */
export const empresaUsaFinanceiro = async (tx, clienteId, empresaId) =>
  Boolean(await tx.perfilFinanceiroEmpresa.findUnique({ where: { cliente_id_empresa_id: { cliente_id: clienteId, empresa_id: empresaId } }, select: { id: true } }));

/**
 * Gera e confirma a conta a pagar da compra, na transação da entrada. Empresa sem financeiro → null (nada gerado).
 * @param {any} tx @param {any} contexto
 * @param {{ clienteId: string, empresaId: string, fornecedorId: string|null, descricao: string,
 *   pagamento: NonNullable<ReturnType<typeof pagamentoDoCorpo>> }} a
 * @returns {Promise<string|null>} id da `OperacaoFinanceira` gerada
 */
export const gerarContaAPagarDaEntrada = async (tx, contexto, a) => {
  if (!(await empresaUsaFinanceiro(tx, a.clienteId, a.empresaId))) return null;
  if (!a.fornecedorId) {
    throw new AppError('ENTRADA_PAGAMENTO_SEM_FORNECEDOR', 'para gerar a conta a pagar da compra, escolha o fornecedor cadastrado; nada foi gravado', {
      details: { field: 'fornecedor_id' },
    });
  }
  const { pagamento } = a;
  if (!pagamento.natureza_id) {
    throw invalido('natureza_obrigatoria', 'para gerar a conta a pagar, escolha a natureza financeira (despesa) da compra', { field: 'pagamento.natureza_id' });
  }
  // A mesma permissão de quem lança e confirma na Central (as guardas das rotas de lá).
  const aut = await carregarAutorizacao(contexto, tx);
  const T = TELAS.LANCAMENTOS_FINANCEIROS;
  const podeCriar = telaPermite(aut, T, 'novo') || telaPermite(aut, T, 'salvar');
  if (!podeCriar || !telaPermite(aut, T, 'confirmar')) throw acaoNaoPermitida({ tela: T.tela, acao: podeCriar ? 'confirmar' : 'novo' });

  const total = textoDeCentavos(pagamento.total, pagamento.casas);
  const n = pagamento.vencimentos.length;
  const documento = {
    empresa_id: a.empresaId,
    direcao: 'PAGAR',
    conteudo: 'SEM_PRODUTOS',
    condicao: pagamento.forma === 'a_vista' ? 'AVISTA' : n === 1 ? 'PRAZO' : 'PARCELADO',
    parceiro_id: a.fornecedorId,
    data_emissao: pagamento.data_emissao,
    descricao: a.descricao,
    valor_bruto: total,
    rateio_modo: 'VALOR',
    rateios: [{ natureza_id: pagamento.natureza_id, centro_custo_id: pagamento.centro_custo_id, centro_resultado_id: pagamento.centro_resultado_id, valor: total }],
    parcelas: pagamento.vencimentos.map((v) => ({ vencimento: v.data, valor: textoDeCentavos(v.centavos, pagamento.casas) })),
  };
  const { op } = await criarRascunhoNaTransacao(tx, contexto, documento);
  await confirmarNaTransacao(tx, contexto, op.id, { empresa_id: a.empresaId, versao: op.versao });
  return op.id;
};

/**
 * A conta a pagar ligada à entrada ainda vale (não cancelada nem excluída na Central)? Devolve `{id, numero}` ou null.
 * @param {any} tx @param {string} clienteId @param {string|null|undefined} operacaoId
 */
export const contaAPagarAtiva = async (tx, clienteId, operacaoId) => {
  if (!operacaoId) return null;
  const op = await tx.operacaoFinanceira.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: operacaoId } }, select: { id: true, numero: true, status: true } });
  return op && op.status !== 'CANCELADO' ? { id: op.id, numero: op.numero, status: op.status } : null;
};

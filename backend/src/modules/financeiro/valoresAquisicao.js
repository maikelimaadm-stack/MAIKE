/**
 * D-PROD-655 (Estoque × Financeiro, etapa 03) — regras PURAS de valor de uma compra, comuns à Central de Lançamentos
 * e à entrada manual do Estoque. Sem banco, sem `Number` em dinheiro.
 *
 * Ordem da conta (aprovada pelo proprietário em 21/12/2026):
 *  1. bruto da linha = quantidade × valor unitário (casas da moeda);
 *  2. desconto e acréscimo DA LINHA: em valor, ou em percentual sobre o BRUTO da linha;
 *  3. subtotal da linha = bruto − desconto da linha + acréscimo da linha;
 *  4. desconto e acréscimo GERAIS: em valor, ou em percentual sobre a soma dos subtotais das linhas ELEGÍVEIS
 *     (as mercadorias; sem mercadoria, todas as linhas), rateados entre elas pelos maiores restos, proporcionais ao
 *     subtotal;
 *  5. despesas de aquisição (frete, seguro, imposto, descarga, outra): rateadas entre as mercadorias pelo VALOR
 *     (líquido da linha) ou pela QUANTIDADE (na unidade de estoque; só entre unidades iguais);
 *  6. custo da linha = líquido + despesas rateadas; custo unitário = custo ÷ quantidade de estoque (8 casas).
 *
 * Todas as distribuições usam os maiores restos em unidades mínimas da moeda (empate → menor índice): a soma das
 * partes é sempre o total, sem centavo criado ou perdido, e o resultado é o mesmo na tela e no servidor.
 */
import { AppError } from '../../shared/errors/AppError.js';
import { CEM, Dec, ZERO, arredondar, dec, somar } from './decimalFinanceiro.js';

export const TIPO_VALOR = 'VALOR';
export const TIPO_PERCENTUAL = 'PERCENTUAL';
export const TIPOS_AJUSTE = Object.freeze([TIPO_VALOR, TIPO_PERCENTUAL]);
export const CRITERIO_VALOR = 'VALOR';
export const CRITERIO_QUANTIDADE = 'QUANTIDADE';
export const TIPOS_DESPESA = Object.freeze(['FRETE', 'SEGURO', 'IMPOSTO', 'DESCARGA', 'OUTRA']);

/** @param {any} x @param {number} casas */
const unidades = (x, casas) => BigInt(dec(x).times(new Dec(10).pow(casas)).toFixed(0, Dec.ROUND_HALF_UP));
/** @param {bigint} n @param {number} casas */
const deUnidades = (n, casas) => new Dec(n.toString()).dividedBy(new Dec(10).pow(casas));

/**
 * Maiores restos em inteiros: Σ = alvo, exato; empate → menor índice.
 * @param {bigint} alvo @param {bigint[]} pesos @returns {bigint[]}
 */
export const maioresRestos = (alvo, pesos) => {
  const base = pesos.reduce((t, p) => t + p, 0n);
  if (alvo === 0n || base <= 0n) return pesos.map(() => 0n);
  const partes = pesos.map((p) => (alvo * p) / base);
  const restos = pesos.map((p) => (alvo * p) % base);
  let faltam = alvo - partes.reduce((t, p) => t + p, 0n);
  const ordem = pesos.map((_, i) => i).sort((a, b) => (restos[b] > restos[a] ? 1 : restos[b] < restos[a] ? -1 : a - b));
  for (let k = 0; faltam > 0n; k += 1, faltam -= 1n) partes[ordem[k % ordem.length]] += 1n;
  return partes;
};

/**
 * Distribui `valor` (escala `casas`) proporcional a `pesos` (qualquer escala, não negativos).
 * @param {any} valor @param {any[]} pesos @param {number} casas @returns {any[]}
 */
export const distribuir = (valor, pesos, casas) => {
  const escala = Math.max(0, ...pesos.map((p) => dec(p).decimalPlaces()));
  const fator = new Dec(10).pow(escala);
  const inteiros = pesos.map((p) => BigInt(dec(p).times(fator).toFixed(0)));
  return maioresRestos(unidades(valor, casas), inteiros).map((n) => deUnidades(n, casas));
};

/**
 * Normaliza um ajuste vindo do corpo: `null`/ausente = nenhum. `{ tipo: 'VALOR', valor }` ou
 * `{ tipo: 'PERCENTUAL', percentual }` (0 a 100, até 6 casas). Valor negativo, percentual fora de 0–100 ou tipo
 * desconhecido → 400 com `field`.
 * @param {any} bruto @param {string} field
 * @returns {{ tipo: string, informado: any } | null}
 */
export const normalizarAjuste = (bruto, field) => {
  if (bruto === null || bruto === undefined) return null;
  const invalido = (reason, extra = {}) => new AppError('REQUEST_VALIDATION_FAILED', `ajuste inválido em ${field}`, { details: { field, reason, ...extra } });
  if (typeof bruto !== 'object' || !TIPOS_AJUSTE.includes(bruto.tipo)) throw invalido('tipo_ajuste_invalido');
  const campo = bruto.tipo === TIPO_VALOR ? bruto.valor : bruto.percentual;
  // D-PROD-655: até 12 dígitos inteiros e 6 casas, o que cabe nas colunas `*_informado` (DECIMAL(18,6)).
  if (typeof campo !== 'string' || !/^\d{1,12}(\.\d{1,6})?$/.test(campo)) throw invalido('numero_invalido');
  const v = dec(campo);
  if (bruto.tipo === TIPO_PERCENTUAL && v.gt(CEM)) throw invalido('percentual_acima_de_100');
  if (v.isZero()) return null;
  return { tipo: bruto.tipo, informado: v };
};

/**
 * Valor de um ajuste sobre uma base, nas casas da moeda (percentual: HALF_UP; valor: tem de caber nas casas).
 * @param {{ tipo: string, informado: any } | null} ajuste @param {any} base @param {number} casas @param {string} field
 */
export const valorDoAjuste = (ajuste, base, casas, field) => {
  if (!ajuste) return ZERO;
  if (ajuste.tipo === TIPO_PERCENTUAL) return arredondar(dec(base).times(ajuste.informado).dividedBy(CEM), casas);
  const v = dec(ajuste.informado);
  if (v.decimalPlaces() > casas) {
    throw new AppError('REQUEST_VALIDATION_FAILED', `o valor tem mais casas que a moeda (${casas})`, { details: { field, reason: 'casas_decimais_excedidas', casas } });
  }
  return v;
};

/**
 * Linhas elegíveis ao rateio dos ajustes gerais: as mercadorias; sem nenhuma, todas.
 * @param {Array<{ tipo_item?: string }>} linhas @returns {number[]}
 */
export const elegiveisDoGeral = (linhas) => {
  const merc = linhas.map((l, i) => (l.tipo_item === undefined || l.tipo_item === 'MERCADORIA' ? i : -1)).filter((i) => i >= 0);
  return merc.length ? merc : linhas.map((_, i) => i);
};

/**
 * Rateio das despesas de aquisição entre as linhas de mercadoria. Por VALOR pesa o líquido; por QUANTIDADE, a
 * quantidade de estoque — só se todas as linhas participantes tiverem a mesma unidade de estoque (senão 422
 * `criterio_quantidade_unidades_diferentes`, a tela orienta a usar por valor). Sem peso (todas valendo zero) no VALOR,
 * divide pela quantidade, como a entrada manual (D-PROD-576).
 * @param {Array<{ valor: any, criterio: string }>} despesas
 * @param {Array<{ liquido: any, quantidade_estoque: any, unidade_estoque?: string|null, participa?: boolean }>} linhas
 * @param {number} casas
 * @returns {{ porLinha: any[], porDespesa: any[][] }}
 */
export const ratearDespesasAquisicao = (despesas, linhas, casas) => {
  const porLinha = linhas.map(() => ZERO);
  const porDespesa = [];
  const alvo = linhas.map((l, i) => (l.participa === false ? -1 : i)).filter((i) => i >= 0);
  for (const [k, d] of despesas.entries()) {
    if (!alvo.length) {
      throw new AppError('OPERACAO_VALORES_INVALIDOS', 'a despesa precisa de ao menos uma mercadoria para entrar no custo', {
        details: { field: 'despesas', reason: 'despesa_sem_mercadoria', indice: k },
      });
    }
    if (d.criterio === CRITERIO_QUANTIDADE) {
      const siglas = new Set(alvo.map((i) => linhas[i].unidade_estoque ?? null));
      if (siglas.size > 1) {
        throw new AppError('OPERACAO_VALORES_INVALIDOS', 'rateio por quantidade só entre produtos da mesma unidade de estoque; use o rateio por valor', {
          details: { field: 'despesas', reason: 'criterio_quantidade_unidades_diferentes', indice: k, unidades: [...siglas] },
        });
      }
    }
    let pesos = alvo.map((i) => dec(d.criterio === CRITERIO_QUANTIDADE ? linhas[i].quantidade_estoque : linhas[i].liquido));
    if (!somar(pesos).gt(0)) pesos = alvo.map((i) => dec(linhas[i].quantidade_estoque));
    const partes = distribuir(d.valor, pesos, casas);
    const daDespesa = linhas.map(() => ZERO);
    alvo.forEach((i, j) => {
      porLinha[i] = porLinha[i].plus(partes[j]);
      daDespesa[i] = partes[j];
    });
    porDespesa.push(daDespesa);
  }
  return { porLinha, porDespesa };
};

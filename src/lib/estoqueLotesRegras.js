/**
 * D-PROD-282 — regras de TELA da escolha de lote (produto que controla lote): a sugestão FEFO (a mesma do servidor,
 * que já devolve os lotes nessa ordem), a divisão entre lotes, o aviso de vencido e o corpo `lotes` da linha.
 * Sem cálculo de custo: o servidor valoriza cada fatia pelo custo da camada.
 */
// Só imports relativos e sem efeitos de tela: as regras de abastecimento e de atividade (que o backend também carrega,
// nos testes de contrato da tela) importam este módulo direto pelo Node, sem o alias `@/`.
import { dividirArredondar, lerNumeroLocal, multiplicarArredondar } from './dinheiroDecimal.js';
import { decimalNoCampo, diaEMesNaTela, juntarData, sinalDecimal } from './regional/formato.js';
import { t } from './i18n/estado.js';

/** Locale e limites das quantidades de lote: os mesmos da Entrada (`estoqueEntradasRegras`: pt-BR, 10 inteiros e 4 casas). */
const LOCALE_ENTRADA = undefined; // D-PROD-711: sem formato fixo, vale o da empresa aberta
const LIMITES_ENTRADA = Object.freeze({ inteiros: 10, casas: 4 });

/**
 * D-PROD-567 — o texto digitado na quantidade manual de um lote, no formato das quantidades de lote (pt-BR, vírgula
 * decimal). O teclado do aparelho pode mandar ponto ou vírgula como decimal: os dois valem ("1.5" e "1,5" → "1,5"),
 * e o ponto nunca some (antes "1.5" virava "15"). Com vírgula no texto, o ponto é o separador de milhar e sai
 * ("1.234,5" → "1234,5"); só com pontos, um ponto é o decimal e dois ou mais são milhar ("1.234.567" → "1234567").
 * Fora dígitos, ponto e vírgula, nada fica.
 * @param {unknown} digitado @returns {string}
 */
export const textoDaQuantidadeDoLote = (digitado) => {
  const limpo = String(digitado ?? '').replace(/[^0-9.,]/g, '');
  const decimal = sinalDecimal();
  const milhar = decimal === ',' ? '.' : ',';
  const pedacos = limpo.split(milhar);
  return pedacos.length === 2 && !limpo.includes(decimal) ? pedacos.join(decimal) : pedacos.join('');
};

/** Dias de antecedência do aviso "vence em N dias" (o mesmo do servidor). */
export const DIAS_AVISO_VENCIMENTO = 30;

const num = (/** @type {unknown} */ v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const q4 = (/** @type {number} */ n) => Math.round(n * 10000) / 10000;

/** AAAA-MM-DD → dd/mm. @param {string|null|undefined} dia */
export const diaMes = (dia) => (dia && /^\d{4}-\d{2}-\d{2}$/.test(dia) ? diaEMesNaTela(dia.slice(8, 10), dia.slice(5, 7)) : '');

/** Texto do aviso do lote (vencido ou vencendo em até 30 dias); vazio sem aviso. @param {any} lote */
export const avisoDoLote = (lote) => {
  if (!lote?.data_validade) return '';
  if (lote.vencido) return t("livestock.loteVencidoEm", "Lote vencido em {{data_validade}}", { data_validade: diaMes(lote.data_validade) });
  if (Number.isInteger(lote.vence_em_dias) && lote.vence_em_dias <= DIAS_AVISO_VENCIMENTO) {
    return lote.vence_em_dias === 0 ? t("livestock.venceHoje", "Vence hoje") : t("livestock.venceEmDias", { one: "Vence em {{count}} dia", other: "Vence em {{count}} dias" }, { count: lote.vence_em_dias });
  }
  return '';
};

/**
 * Sugestão FEFO: consome `quantidade` (na unidade de estoque) dos lotes na ordem recebida (o servidor já ordena).
 * @param {any[]} lotes @param {number} quantidade
 * @returns {{ fatias: Array<{ id: string, quantidade: number }>, suficiente: boolean }}
 */
export const sugestaoFefo = (lotes, quantidade) => {
  const fatias = [];
  let resta = q4(quantidade);
  for (const l of lotes ?? []) {
    if (resta <= 0) break;
    const disp = num(l.quantidade_disponivel);
    if (disp <= 0) continue;
    const q = q4(Math.min(disp, resta));
    fatias.push({ id: l.id, quantidade: q });
    resta = q4(resta - q);
  }
  return { fatias, suficiente: resta <= 0 };
};

/** Quantidade da linha na unidade de ESTOQUE: conversão do cadastro (D-PROD-288/310) pelo fator, ou SACO legado pelo peso do saco. @param {any} linha */
export const quantidadeDeEstoque = (linha) => {
  const r = lerNumeroLocal(linha?.quantidade, LOCALE_ENTRADA, LIMITES_ENTRADA);
  if (!r.ok) return 0;
  const q = num(r.valor);
  const unidade = String(linha?.unidade ?? '');
  // D-PROD-288/310: unidade de conversão do cadastro, pela mesma conta do servidor (multiplica ou divide, 4 casas).
  const conversoes = Array.isArray(linha?.produto?.unidades_conversao) ? linha.produto.unidades_conversao : [];
  const c = conversoes.find((x) => x && x.ativa !== false && x.sigla === unidade);
  if (c && num(c.fator) > 0) {
    try {
      return num(c.operacao === 'DIVIDE' ? dividirArredondar(String(r.valor), String(c.fator), 4) : multiplicarArredondar(String(r.valor), String(c.fator), 4));
    } catch {
      return 0;
    }
  }
  return unidade === 'SACO' ? q4(q * num(linha?.produto?.peso_por_saco_kg)) : q;
};

/**
 * Confere a escolha (`escolha`: null = FEFO; [{ id, quantidade: texto }] = manual) contra a quantidade `total` (na
 * unidade de estoque); devolve o erro em português ou ''. Sem escolha manual, confere só se a sugestão cobre o total.
 * É a regra de qualquer tela que tira produto com lote do estoque (Saída, cocho, financeiro, atividade, abastecimento).
 * @param {Array<{ id: string, quantidade: string }>|null|undefined} escolha @param {number} total @param {any[]} lotes disponíveis
 */
export const erroDaEscolha = (escolha, total, lotes) => {
  if (!(total > 0)) return '';
  if (!Array.isArray(escolha)) return sugestaoFefo(lotes, total).suficiente ? '' : t("livestock.saldoDosLotesInsuficienteNesteDeposito", "Saldo dos lotes insuficiente neste depósito.");
  let soma = 0;
  for (const f of escolha) {
    const r = lerNumeroLocal(f.quantidade, LOCALE_ENTRADA, LIMITES_ENTRADA);
    if (!r.ok) return t("livestock.quantidadeDeLoteInvalida", "Quantidade de lote inválida.");
    const l = (lotes ?? []).find((x) => x.id === f.id);
    if (l && num(r.valor) > num(l.quantidade_disponivel)) return t("livestock.oLoteNaoTemEssaQuantidade", "O lote {{lote_fabricante}} não tem essa quantidade.", { lote_fabricante: l.lote_fabricante ?? '' });
    soma = q4(soma + num(r.valor));
  }
  return soma === q4(total) ? '' : t("livestock.aSomaDosLotesTemDeSer", "A soma dos lotes tem de ser a quantidade da linha.");
};

/**
 * Confere a escolha manual da linha do Estoque (`linha.lotes`) contra a quantidade da linha; '' sem erro.
 * @param {any} linha @param {any[]} lotes disponíveis
 */
export const erroDosLotes = (linha, lotes) => {
  if (!linha?.produto?.controla_lote) return '';
  return erroDaEscolha(linha.lotes, quantidadeDeEstoque(linha), lotes);
};

/** Os lotes que a escolha vai usar (a manual ou a sugestão FEFO de `total`). @param {any} escolha @param {number} total @param {any[]} lotes */
export const lotesUsadosNaEscolha = (escolha, total, lotes) => {
  if (Array.isArray(escolha)) return escolha.map((f) => (lotes ?? []).find((l) => l.id === f.id)).filter(Boolean);
  return sugestaoFefo(lotes, total).fatias.map((f) => (lotes ?? []).find((l) => l.id === f.id)).filter(Boolean);
};

/** Os lotes que a linha vai usar (a escolha manual ou a sugestão FEFO). @param {any} linha @param {any[]} lotes */
export const lotesUsados = (linha, lotes) => lotesUsadosNaEscolha(linha?.lotes, quantidadeDeEstoque(linha), lotes);

/** Algum lote usado pela escolha está vencido (a tela pede confirmação). @param {any} escolha @param {number} total @param {any[]} lotes */
export const usaLoteVencidoNaEscolha = (escolha, total, lotes) => lotesUsadosNaEscolha(escolha, total, lotes).some((l) => l.vencido);

/** Algum lote usado está vencido (a tela pede confirmação). @param {any} linha @param {any[]} lotes */
export const usaLoteVencido = (linha, lotes) => lotesUsados(linha, lotes).some((l) => l.vencido);

/**
 * Lista `lotes` do corpo HTTP a partir da escolha manual (quantidades com ponto; zeradas saem). Sem escolha manual,
 * `null`: o servidor aplica o FEFO.
 * @param {Array<{ id: string, quantidade: string }>|null|undefined} escolha
 * @returns {Array<{ estoque_lote_nota_id: string, quantidade: string }>|null}
 */
export const corpoDaEscolha = (escolha) => {
  if (!Array.isArray(escolha)) return null;
  return escolha
    .map((f) => ({ estoque_lote_nota_id: f.id, quantidade: /** @type {any} */ (lerNumeroLocal(f.quantidade, LOCALE_ENTRADA, LIMITES_ENTRADA)).valor }))
    .filter((f) => f.quantidade && !/^0(\.0*)?$/.test(f.quantidade));
};

/** Corpo `lotes` da linha (só com escolha manual; sem ela, o servidor aplica o FEFO). @param {any} linha */
export const corpoDosLotes = (linha) => {
  if (!linha?.produto?.controla_lote || !Array.isArray(linha.lotes)) return {};
  return { lotes: /** @type {any[]} */ (corpoDaEscolha(linha.lotes)) };
};

// ─── edição de uma saída ou transferência gravada: a linha guarda de onde saiu ──────────────────────────────────────

/** @typedef {{ lote_id: string, lote_fabricante?: string|null, data_validade?: string|null, quantidade: string|number }} FatiaGravada */
/** @typedef {{ item_id?: string|null, produto_id: string, deposito_id: string, lotes: FatiaGravada[] }} LinhaGravada */

/** O que a edição guarda de uma linha gravada. @param {any} item @param {any} depositoId @returns {LinhaGravada} */
export const linhaGravadaDe = (item, depositoId) => ({
  item_id: item?.id ? String(item.id) : null,
  produto_id: String(item?.produto_id ?? ''),
  deposito_id: String(depositoId ?? ''),
  lotes: (Array.isArray(item?.lotes) ? item.lotes : []).filter((/** @type {any} */ f) => f?.lote_id),
});

/** A linha ainda é do produto e do depósito em que foi gravada? @param {any} linha @param {any} [deposito] */
export const continuaALinhaGravada = (linha, deposito = linha?.deposito) =>
  Boolean(linha?.gravada && linha.produto?.id && linha.gravada.produto_id === String(linha.produto.id) && linha.gravada.deposito_id === String(deposito?.id ?? ''));

/** A linha da saída editada segue nos lotes gravados: a mesma, com lotes e sem outra escolha. @param {any} linha */
export const mantemOsLotesGravados = (linha) => Boolean(linha?.produto?.controla_lote && !Array.isArray(linha.lotes) && linha.gravada?.lotes?.length && continuaALinhaGravada(linha));

/**
 * Os lotes gravados como escolha manual, ajustados à quantidade `total` (na unidade de estoque): quando diminui, corta do
 * fim; quando aumenta, o resto vai no último lote (a tela confere se ele tem). @param {FatiaGravada[]} gravados @param {number} total
 */
export const escolhaDosGravados = (gravados, total) => {
  /** @type {Array<{ id: string, quantidade: number }>} */
  const fatias = [];
  let resta = q4(total);
  for (const f of gravados ?? []) {
    const q = q4(Math.min(num(f.quantidade), resta));
    if (q <= 0) continue;
    fatias.push({ id: String(f.lote_id), quantidade: q });
    resta = q4(resta - q);
  }
  if (resta > 0 && fatias.length) fatias[fatias.length - 1].quantidade = q4(fatias[fatias.length - 1].quantidade + resta);
  return fatias.map((f) => ({ id: f.id, quantidade: decimalNoCampo(f.quantidade) }));
};

/**
 * De quais lotes a saída editada sai sem outra escolha — a regra do servidor: os gravados até a quantidade nova, o que
 * aumentou nos mesmos lotes e, só se não couber, no que vence primeiro. @param {FatiaGravada[]} gravados @param {number} total
 * @param {any[]} lotes disponíveis (com o que a saída devolve)
 */
export const fatiasMantidas = (gravados, total, lotes) => {
  const livre = new Map((lotes ?? []).map((l) => [String(l.id), num(l.quantidade_disponivel)]));
  /** @type {Map<string, number>} */
  const fatias = new Map();
  let resta = q4(total);
  const tirar = (/** @type {string} */ id, /** @type {number} */ pedido) => {
    const q = q4(Math.min(livre.get(id) ?? 0, pedido, resta));
    if (q <= 0) return;
    livre.set(id, q4((livre.get(id) ?? 0) - q));
    fatias.set(id, q4((fatias.get(id) ?? 0) + q));
    resta = q4(resta - q);
  };
  for (const f of gravados ?? []) tirar(String(f.lote_id), num(f.quantidade));
  for (const f of gravados ?? []) tirar(String(f.lote_id), resta);
  for (const l of lotes ?? []) tirar(String(l.id), resta);
  return [...fatias].map(([id, quantidade]) => ({ id, quantidade }));
};

/**
 * O que volta ao saldo dos lotes para a linha `k` de uma edição: tudo que o documento gravado tirou do mesmo produto e
 * depósito (o servidor desfaz antes de lançar de novo), menos o que as outras linhas dele já usam.
 * @param {{ gravadas?: LinhaGravada[], origem?: any, itens: any[] }} form @param {number} k @returns {FatiaGravada[]|null}
 */
export const devolvidosDaEdicao = (form, k) => {
  const poco = (/** @type {any} */ l) => `${l?.produto?.id ?? ''}|${(l?.deposito ?? form.origem)?.id ?? ''}`;
  const meu = poco(form.itens[k]);
  /** @type {Map<string, any>} */
  const voltam = new Map();
  for (const g of form.gravadas ?? []) {
    if (`${g.produto_id}|${g.deposito_id}` !== meu) continue;
    for (const f of g.lotes) voltam.set(String(f.lote_id), { ...f, quantidade: q4(num(f.quantidade) + (voltam.get(String(f.lote_id))?.quantidade ?? 0)) });
  }
  if (!voltam.size) return null;
  form.itens.forEach((l, j) => {
    if (j === k || poco(l) !== meu) return;
    const usa = Array.isArray(l.lotes) ? l.lotes : mantemOsLotesGravados(l) ? escolhaDosGravados(l.gravada.lotes, quantidadeDeEstoque(l)) : [];
    for (const u of usa) {
      const f = voltam.get(String(u.id));
      const q = lerNumeroLocal(u.quantidade, LOCALE_ENTRADA, LIMITES_ENTRADA);
      if (f && q.ok) f.quantidade = Math.max(0, q4(f.quantidade - num(q.valor)));
    }
  });
  return [...voltam.values()];
};

/**
 * Pendência da escolha de lote para o formulário bloquear o envio ('' sem pendência): o erro dos lotes (que o campo
 * devolve). Produto sem lote: nunca pendente. D-PROD-550: o vencido não pede mais confirmação.
 * @param {{ produto?: any, erroLote?: string, loteVencido?: boolean, confirmaVencido?: boolean }} estado
 */
export const pendenciaDoLote = ({ produto, erroLote }) => {
  if (!produto?.controla_lote) return '';
  // D-PROD-550: o lote vencido entra sem aviso nem confirmação (só fica em vermelho); `loteVencido` e
  // `confirmaVencido` ainda chegam de quem usa, e não bloqueiam mais.
  return erroLote || '';
};

/**
 * `lotes_por_item` da confirmação do lançamento financeiro e a primeira pendência ('' sem pendência). Só os efeitos
 * de estoque de produto que controla lote (`controla_lote` da prévia) entram:
 *  - compra (PAGAR): `lote_fabricante` obrigatório (aparado, até 64) e `data_validade` obrigatória se o produto
 *    controla validade (opcional nos demais; vai só quando informada);
 *  - venda (RECEBER): a escolha do `CampoLotes` (`lotes` só com escolha manual; sem ela, o servidor aplica o FEFO),
 *    com a soma conferida e o vencido confirmado.
 * `estado` por `item_ordem`: compra `{ lote, validade }`; venda `{ lotes, confirmaVencido, loteVencido, erroLote }`.
 * @param {string} direcao @param {any[]} efeitos @param {Record<string|number, any>} estado
 * @returns {{ lotes_por_item: Array<Record<string, unknown>>, pendencia: string }}
 */
export const lotesDaConfirmacao = (direcao, efeitos, estado) => {
  /** @type {Array<Record<string, unknown>>} */
  const lotesPorItem = [];
  /** @type {string[]} */
  const pendencias = [];
  for (const e of efeitos ?? []) {
    if (!e?.controla_lote) continue;
    const n = e.item_ordem;
    const s = estado?.[n] ?? {};
    if (direcao === 'PAGAR') {
      const lote = String(s.lote ?? '').trim();
      const validade = String(s.validade ?? '');
      if (!lote) pendencias.push(t("livestock.itemInformeOLoteDoFabricante", "Item {{n}}: informe o lote do fabricante.", { n }));
      else if (lote.length > 64) pendencias.push(t("livestock.itemOLoteTemNoMaximo64", "Item {{n}}: o lote tem no máximo 64 caracteres.", { n }));
      else if (e.controla_validade && !validade) pendencias.push(t("livestock.itemInformeAValidade", "Item {{n}}: informe a validade.", { n }));
      else lotesPorItem.push({ item_ordem: n, lote_fabricante: lote, ...(validade ? { data_validade: validade } : {}) });
      continue;
    }
    const pendencia = pendenciaDoLote({ produto: { controla_lote: true }, ...s });
    if (pendencia) {
      pendencias.push(`Item ${n}: ${pendencia}`);
      continue;
    }
    const corpo = corpoDaEscolha(s.lotes);
    if (corpo && corpo.length) lotesPorItem.push({ item_ordem: n, lotes: corpo });
  }
  return { lotes_por_item: lotesPorItem, pendencia: pendencias[0] ?? '' };
};

/** Estado inicial da escolha de lote de uma tela (FEFO, sem confirmação, sem erro). */
export const ESCOLHA_LOTE_INICIAL = Object.freeze({ lotes: null, confirmaVencido: false, loteVencido: false, erroLote: '' });

/** AAAA-MM-DD → dd/mm/aaaa. @param {string|null|undefined} dia */
const diaMesAno = (dia) => (dia && /^\d{4}-\d{2}-\d{2}$/.test(dia) ? juntarData(dia.slice(8, 10), dia.slice(5, 7), dia.slice(0, 4)) : '');

/**
 * Texto do alerta quando a resposta de uma saída traz `avisos: [{ tipo: 'lote_vencido', lote, validade }]` (o
 * servidor nunca recusa o vencido; só avisa). '' sem aviso de vencido. Um texto só para vários lotes.
 * @param {Array<{ tipo?: string, lote?: string|null, validade?: string }>|null|undefined} avisos
 */
export const mensagemDeLoteVencido = (avisos) => {
  const vencidos = (Array.isArray(avisos) ? avisos : []).filter((a) => a?.tipo === 'lote_vencido');
  if (!vencidos.length) return '';
  const partes = vencidos.map((a) => t("livestock.venceuEm", "{{lote}} (venceu em {{validade}})", { lote: a.lote ?? t("livestock.semLote2", "sem lote"), validade: diaMesAno(a.validade) }));
  return t("livestock.saiuDeLoteVencido", "Saiu de lote vencido: {{partes}}.", { partes: partes.join(', ') });
};

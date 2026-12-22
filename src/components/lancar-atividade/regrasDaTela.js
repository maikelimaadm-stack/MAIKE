/**
 * D-PROD-540 — as regras de TELA do lançamento de atividades (desenho aprovado): textos dos quadros, o depósito do
 * produto, a barra do saldo, os lotes (automático pelo vencimento ou escolhidos), a unidade convertida e a lista das
 * lançadas por mês. Funções puras, sem React e sem rede: testadas em `tests/smoke`.
 *
 * Quem confere e grava é o servidor; aqui só o que a pessoa vê antes de tocar em ✓.
 */

import { parseDecimalPtBR } from "@/domain/numeroPtBR";
import { diasEntre } from "@/domain/atividades/datasPrevistasProcessoArea";
import { conversoesOferecidas, rotuloDoEstoque, unidadeDeEstoqueDoProduto } from "@/lib/unidadeLancamentoRegras";
import { depositosDoProduto as depositosDaRegra, idsComRegistro } from "@/lib/depositosDoProduto";
import { mesesNaTela } from "@/lib/regional/calendario";
import { decimalNoCampo, diaEMesNaTela, juntarData, numeroNaTela, sinalDecimal } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

/** Número com até 4 casas, sem ruído de ponto flutuante. @param {number} n */
export const q4 = (n) => Math.round(n * 10000) / 10000;

/** "12,5" (até 4 casas, milhar com ponto). Sem número, "". @param {unknown} n */
export const numeroBr = (n) => {
  if (n === null || n === undefined || n === "") return "";
  const v = Number(n);
  return Number.isFinite(v) ? numeroNaTela(v, { maximumFractionDigits: 4 }) : "";
};

/** "12,5" no formato do campo (vírgula, sem milhar). Sem número, "". @param {unknown} n */
export const numeroNoCampo = (n) => {
  if (n === null || n === undefined || n === "") return "";
  const v = Number(n);
  return Number.isFinite(v) ? decimalNoCampo(q4(v)) : "";
};

/** Só dígitos e um sinal decimal, o da empresa (no Brasil o ponto vira vírgula). @param {string} v */
export const soDecimal = (v) => {
  const sinal = sinalDecimal();
  const limpo = String(v ?? "").replace(/[.,]/g, sinal).replace(/[^\d.,]/g, "");
  const i = limpo.indexOf(sinal);
  return i < 0 ? limpo : limpo.slice(0, i + 1) + limpo.slice(i + 1).split(sinal).join("");
};

/** AAAA-MM-DD → dd/mm. @param {string|null|undefined} dia */
export const diaMesBr = (dia) => (dia && /^\d{4}-\d{2}-\d{2}/.test(dia) ? diaEMesNaTela(dia.slice(8, 10), dia.slice(5, 7)) : "");
/** AAAA-MM-DD → dd/mm/aaaa. @param {string|null|undefined} dia */
export const diaBr = (dia) => (dia && /^\d{4}-\d{2}-\d{2}/.test(dia) ? juntarData(dia.slice(8, 10), dia.slice(5, 7), dia.slice(0, 4)) : "");

const MESES = ["JANEIRO", "FEVEREIRO", "MARÇO", "ABRIL", "MAIO", "JUNHO", "JULHO", "AGOSTO", "SETEMBRO", "OUTUBRO", "NOVEMBRO", "DEZEMBRO"];
const MESES_CURTOS = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];
/** "DEZ" de "2026-12-05". @param {string} dia */
export const mesCurto = (dia) => mesesNaTela(MESES_CURTOS, "short")[Number(String(dia).slice(5, 7)) - 1] || "";

// ─── os quadros do pasto ─────────────────────────────────────────────────────

/**
 * A frase de uma etapa do planejamento no quadro: "Atrasada 3 dias · falta 12,5 ha", "Prevista para hoje", "Prevista
 * para 15/12". `atrasada` deixa a frase em vermelho.
 * @param {{ data_prevista: string|null, etapa: any }} item @param {string} hoje
 * @returns {{ texto: string, atrasada: boolean }}
 */
export const fraseDaEtapa = (item, hoje) => {
  const prevista = item?.data_prevista || null;
  const dias = prevista && hoje ? diasEntre(prevista, hoje) : null;
  let texto = t("activities.semDataPrevista", "Sem data prevista");
  if (dias !== null && dias > 0) texto = t("activities.atrasadaDias", { one: "Atrasada {{count}} dia", other: "Atrasada {{count}} dias" }, { count: dias });
  else if (dias === 0) texto = t("activities.previstaParaHoje", "Prevista para hoje");
  else if (prevista) texto = t("activities.previstaPara", "Prevista para {{prevista}}", { prevista: diaMesBr(prevista) });
  const falta = Number(item?.etapa?.falta_ha);
  if (item?.etapa?.medido_em === "HA" && Number.isFinite(falta) && falta > 0) texto += ` · falta ${numeroBr(falta)} ha`;
  return { texto, atrasada: dias !== null && dias > 0 };
};

/** Já tem lançamento nesta etapa? (o quadro diz "Continuar" em vez de "Iniciar"). @param {any} etapa */
export const etapaComecada = (etapa) => (Array.isArray(etapa?.apontamentos) ? etapa.apontamentos.length : 0) > 0;

/** O nome do quadro da etapa: "ADUBAÇÃO · Etapa 2". @param {any} etapa */
export const nomeDaEtapa = (etapa) => [String(etapa?.tipo_atividade_nome || "Atividade").toUpperCase(), etapa?.ordem ? `Etapa ${etapa.ordem}` : ""].filter(Boolean).join(" · ");

/** A frase curta do tipo no quadro "Nova atividade": a descrição (uma linha), o grupo ou como é medido. @param {any} tipo */
export const fraseDoTipo = (tipo) => {
  const descricao = String(tipo?.descricao || "").split(/\r?\n/)[0].trim();
  if (descricao) return descricao.length > 60 ? `${descricao.slice(0, 57).trimEnd()}…` : descricao;
  if (tipo?.grupo_atividade_nome) return String(tipo.grupo_atividade_nome);
  return tipo?.medido_em === "HA" ? t("activities.lancadaEmHectares", "Lançada em hectares") : t("activities.lancarNoPasto", "Lançar no pasto");
};

/** Os tipos ativos em ordem alfabética (pt-BR). @param {any[]} tipos */
export const tiposEmOrdem = (tipos) =>
  (Array.isArray(tipos) ? tipos : []).filter((t) => t && t.ativo !== false).sort((a, b) => String(a.nome || "").localeCompare(String(b.nome || ""), "pt-BR"));

// ─── as lançadas ─────────────────────────────────────────────────────────────

/** D-PROD-561: o filtro da lista de todos os pastos (menu Manejo e Mapa Geral): onde foi feita. */
export const FILTROS_LANCADAS = Object.freeze([
  { valor: "todas", get rotulo() { return t("activities.todas", "Todas"); } },
  { valor: "com_areas", get rotulo() { return t("activities.comAreas", "Com áreas"); } },
  { valor: "sem_areas", get rotulo() { return t("activities.semAreas", "Sem áreas"); } },
]);

/** D-PROD-540: o filtro da lista de UM pasto (todas têm pasto): de onde veio. */
export const FILTROS_ORIGEM = Object.freeze([
  { valor: "todas", get rotulo() { return t("activities.todas", "Todas"); } },
  { valor: "planejamento", get rotulo() { return t("activities.planejado", "Planejado"); } },
  { valor: "avulsa", get rotulo() { return t("activities.semPlanejamento", "Sem planejamento"); } },
]);

/** Filtra a lista (de `historicoDeLancamentos`) pela origem: todas, do planejamento ou sem planejamento. @param {any[]} itens @param {string} filtro */
export const filtrarPorOrigem = (itens, filtro) => (Array.isArray(itens) ? itens : []).filter((i) => filtro === "todas" || !filtro || i.origem === filtro);

/** A lançada tem pasto? (a sem áreas tem o centro de custo). @param {any} item */
export const temPasto = (item) => item?.area_id !== null && item?.area_id !== undefined && String(item.area_id) !== "";

/**
 * D-PROD-561 — filtra a lista por qualquer um dos dois filtros: onde foi feita (`com_areas`, `sem_areas`) ou a origem
 * (`planejamento`, `avulsa`). `todas` (ou vazio) não filtra.
 * @param {any[]} itens @param {string} filtro
 */
export const filtrarLancadas = (itens, filtro) => {
  if (filtro === "com_areas") return (Array.isArray(itens) ? itens : []).filter(temPasto);
  if (filtro === "sem_areas") return (Array.isArray(itens) ? itens : []).filter((i) => !temPasto(i));
  return filtrarPorOrigem(itens, filtro);
};

/** A etiqueta da linha: o pasto ou o centro de custo. @param {any} item */
export const etiquetaDaLancada = (item) => (temPasto(item) ? String(item?.area_nome || t("activities.pasto", "Pasto")).toUpperCase() : String(item?.centro_custo_nome || t("activities.semAreas", "Sem áreas")).toUpperCase());

/**
 * As lançadas por mês (o mais novo primeiro), com o total de hectares do mês.
 * @param {any[]} itens já na ordem da data (a mais nova primeiro)
 * @returns {Array<{ chave: string, titulo: string, ha: number, itens: any[] }>}
 */
export const lancadasPorMes = (itens) => {
  /** @type {Map<string, { chave: string, titulo: string, ha: number, itens: any[] }>} */
  const grupos = new Map();
  for (const i of Array.isArray(itens) ? itens : []) {
    const chave = String(i?.data || "").slice(0, 7) || "sem-data";
    if (!grupos.has(chave)) {
      const mes = Number(chave.slice(5, 7));
      grupos.set(chave, { chave, titulo: mes ? `${mesesNaTela(MESES)[mes - 1]} ${chave.slice(0, 4)}` : t("activities.semData", "SEM DATA"), ha: 0, itens: [] });
    }
    const g = /** @type {{ chave: string, titulo: string, ha: number, itens: any[] }} */ (grupos.get(chave));
    g.itens.push(i);
    if (i?.medido_em === "HA" && Number.isFinite(Number(i.quantidade))) g.ha = q4(g.ha + Number(i.quantidade));
  }
  return [...grupos.values()].sort((a, b) => b.chave.localeCompare(a.chave));
};

/** "Planejado · Etapa 2" / "Sem planejamento". @param {any} item */
export const origemDaLancada = (item) =>
  item?._aguardando ? t("activities.aguardandoEnvio", "Aguardando envio") : (item?.origem === "planejamento" ? [t("activities.planejado", "Planejado"), item?.etapa?.ordem ? t("inventory.etapa", "Etapa {{numero}}", { numero: item.etapa.ordem }) : ""].filter(Boolean).join(" · ") : t("activities.semPlanejamento", "Sem planejamento"));

/** "12,5 ha" (medida em ha) / "12,5" (outra medida ou sem medida) / "—". D-PROD-568: "ha" só quando é em ha. @param {any} item */
export const quantidadeDaLancada = (item) => {
  const n = Number(item?.quantidade);
  if (!Number.isFinite(n) || n <= 0) return "—";
  return item?.medido_em === "HA" ? `${numeroBr(n)} ha` : numeroBr(n);
};

/** "Área feita" só com pasto e medida em ha; senão "Quantidade feita" (D-PROD-568). @param {any} item @param {boolean} comPasto */
export const rotuloDaQuantidadeFeita = (item, comPasto) => (comPasto && item?.medido_em === "HA" ? t("activities.areaFeita", "Área feita") : t("activities.quantidadeFeita", "Quantidade feita"));

// ─── produto: depósito, saldo e unidade ──────────────────────────────────────

/**
 * Os depósitos que TÊM registro do produto (mesmo com saldo zero), com o saldo em unidade de estoque. A regra é a de
 * toda lista de onde o produto sai (`src/lib/depositosDoProduto.js`, D-PROD-531): o registro vem do servidor no produto
 * (`locais_estoque_ids`). O saldo vem da consulta do Estoque; sem ela (`saldos` nulo: sem permissão ou sem rede), os
 * mesmos depósitos, sem saldo. Produto sem a informação do registro (servidor de antes): os depósitos que têm linha de
 * saldo do produto; sem saldo também, todos.
 * @param {any[]|null} saldos linhas de `/estoque/saldo` do produto (produto × depósito)
 * @param {Array<{ id: string, nome: string }>} depositos os depósitos ativos
 * @param {any} [produto] o produto escolhido (com `locais_estoque_ids`)
 * @returns {Array<{ id: string, nome: string, saldo: number|null }>}
 */
export const depositosDoProduto = (saldos, depositos, produto = null) => {
  const lista = Array.isArray(depositos) ? depositos : [];
  /** @type {Map<string, number>} */
  const saldoPorId = new Map();
  /** @type {Map<string, string>} */
  const nomePorId = new Map();
  for (const s of Array.isArray(saldos) ? saldos : []) {
    const id = String(s?.local_estoque_id ?? "");
    if (!id) continue;
    const q = Number(s.quantidade);
    saldoPorId.set(id, q4((saldoPorId.get(id) ?? 0) + (Number.isFinite(q) ? q : 0)));
    nomePorId.set(id, s.local_estoque_nome || s.local_nome || "");
  }
  const comSaldo = (/** @type {string} */ id, /** @type {string} */ nome) => ({ id, nome, saldo: Array.isArray(saldos) ? saldoPorId.get(id) ?? 0 : null });
  const ordem = (/** @type {{ nome: string }} */ a, /** @type {{ nome: string }} */ b) => a.nome.localeCompare(b.nome, "pt-BR");
  if (produto && idsComRegistro(produto)) {
    return depositosDaRegra(lista, produto).map((d) => comSaldo(String(d.id), d.nome || "")).sort(ordem);
  }
  if (!Array.isArray(saldos)) return lista.map((d) => ({ id: String(d.id), nome: d.nome || "", saldo: null }));
  return [...saldoPorId.keys()].map((id) => comSaldo(id, lista.find((d) => String(d.id) === id)?.nome || nomePorId.get(id) || "")).sort(ordem);
};

/**
 * O depósito que já vem escolhido: o único; com mais de um, o de maior saldo (se algum tem saldo); senão nenhum.
 * @param {Array<{ id: string, saldo: number|null }>} lista
 */
export const depositoPadrao = (lista) => {
  if (!Array.isArray(lista) || !lista.length) return "";
  if (lista.length === 1) return lista[0].id;
  const maior = lista.reduce((m, d) => ((d.saldo ?? 0) > (m.saldo ?? 0) ? d : m), lista[0]);
  return (maior.saldo ?? 0) > 0 ? maior.id : "";
};

/**
 * A barra do saldo do depósito: verde, amarela (usa mais de 80% do saldo) ou vermelha (falta).
 * @param {number|null} saldo em unidade de estoque @param {number|null} usa em unidade de estoque @param {string} un rótulo da unidade
 * @returns {{ tom: "verde"|"amarelo"|"vermelho", pct: number, texto: string } | null}
 */
export const barraDoSaldo = (saldo, usa, un) => {
  if (saldo === null || saldo === undefined || !Number.isFinite(saldo)) return null;
  const gasto = Number.isFinite(Number(usa)) && Number(usa) > 0 ? Number(usa) : 0;
  const falta = gasto > saldo + 1e-9;
  const pct = saldo > 0 ? Math.min(100, Math.round((gasto / saldo) * 100)) : gasto > 0 ? 100 : 0;
  const texto = falta
    ? t("activities.saldoFaltam", "Saldo {{saldo}} {{un}} · faltam {{gasto}} {{un}}", { saldo: numeroBr(saldo), un, gasto: numeroBr(q4(gasto - saldo)) })
    : t("activities.saldoFica", "Saldo {{saldo}} {{un}} · fica {{saldo2}} {{un}}", { saldo: numeroBr(saldo), un, saldo2: numeroBr(q4(saldo - gasto)) });
  return { tom: falta ? "vermelho" : pct > 80 ? "amarelo" : "verde", pct, texto };
};

/**
 * As unidades do campo "Unidade": a de estoque e as conversões ATIVAS de saída ("SC (1 SC = 50 KG)").
 * @param {any} produto
 * @returns {Array<{ id: string, rotulo: string }>}
 */
export const unidadesDoProduto = (produto) => {
  if (!produto) return [];
  const estoque = unidadeDeEstoqueDoProduto(produto);
  return [{ id: estoque, rotulo: estoque }, ...conversoesOferecidas(produto, "venda").map((c) => ({ id: c.sigla, rotulo: `${c.sigla} (${c.equivalencia})` }))];
};

/**
 * Quanto 1 da `unidade` vale em unidade de estoque (1 na de estoque; o fator da conversão). Sem conversão conhecida, 1.
 * @param {any} produto @param {string} unidade
 */
export const fatorParaEstoque = (produto, unidade) => {
  if (!produto || !unidade || unidade === unidadeDeEstoqueDoProduto(produto)) return 1;
  const c = conversoesOferecidas(produto, "venda").find((x) => x.sigla === unidade);
  const f = Number(c?.fator);
  if (!c || !Number.isFinite(f) || f <= 0) return 1;
  return c.operacao === "DIVIDE" ? 1 / f : f;
};

/**
 * A unidade da dose prevista no planejamento: a de estoque quando gravada nela (ou na do cadastro, como o SACO legado
 * de um produto em KG); senão, a sigla da conversão escolhida ao prever. Sem o produto, a gravada.
 * @param {string|null|undefined} unidade a gravada @param {any} produto
 */
export const unidadeDaDosePrevista = (unidade, produto) => {
  const u = String(unidade || "").trim().toUpperCase();
  if (!produto) return u || "KG";
  const estoque = unidadeDeEstoqueDoProduto(produto);
  const doCadastro = String(produto.unidade_principal_estoque || "").trim().toUpperCase();
  return !u || u === estoque || u === doCadastro ? estoque : u;
};

/**
 * A quantidade da linha (texto do campo) na unidade escolhida: a digitada; ou, enquanto a pessoa não mexe e o
 * planejamento traz a dose, dose × ha lançados. A dose está na unidade `dose_unidade` (a do produto previsto; sem ela,
 * a de estoque) e vira unidade de estoque antes da conta.
 * @param {{ manual?: boolean, dose?: number|null, dose_unidade?: string|null, quantidade?: string, unidade?: string }} linha @param {any} produto
 * @param {number|null} ha os hectares lançados
 */
export const quantidadeDaLinha = (linha, produto, ha) => {
  if (linha?.manual || !(Number(linha?.dose) > 0) || !(Number(ha) > 0)) return String(linha?.quantidade ?? "");
  const emEstoque = Number(linha.dose) * fatorParaEstoque(produto, unidadeDaDosePrevista(linha.dose_unidade, produto)) * Number(ha);
  return numeroNoCampo(emEstoque / fatorParaEstoque(produto, String(linha.unidade || "")));
};

/** A quantidade da linha em unidade de estoque (número) ou null. @param {string} texto @param {any} produto @param {string} unidade */
export const emEstoque = (texto, produto, unidade) => {
  const n = parseDecimalPtBR(texto);
  return n === null ? null : q4(n * fatorParaEstoque(produto, unidade));
};

/** Ao trocar a unidade, a mesma quantidade na nova unidade (texto do campo). @param {string} texto @param {any} produto @param {string} de @param {string} para */
export const converterQuantidade = (texto, produto, de, para) => {
  const est = emEstoque(texto, produto, de);
  return est === null ? texto : numeroNoCampo(est / fatorParaEstoque(produto, para));
};

/** "kg" / "L" / a sigla da unidade de estoque. @param {any} produto */
export const unidadeDoEstoque = (produto) => rotuloDoEstoque(produto);

// ─── lotes ───────────────────────────────────────────────────────────────────

/**
 * A conta dos lotes da linha: no AUTOMÁTICO (`escolha` nula) as fatias pelo vencimento, o mais velho primeiro (o
 * vencido entra, como no servidor); na escolha, as quantidades digitadas. `erro` quando não fecha.
 * @param {{ lotes: any[], total: number|null, escolha: Array<{ id: string, quantidade: string }>|null }} p
 * @returns {{ manual: boolean, fatias: Array<{ id: string, nome: string, validade: string|null, vencido: boolean, quantidade: number }>, soma: number, erro: string }}
 */
export const contaDosLotes = ({ lotes, total, escolha }) => {
  const lista = Array.isArray(lotes) ? lotes : [];
  const alvo = Number.isFinite(Number(total)) && Number(total) > 0 ? q4(Number(total)) : 0;
  const nome = (/** @type {any} */ l) => String(l?.lote_fabricante || t("activities.semNumero", "Sem número"));
  /** @type {Array<{ id: string, nome: string, validade: string|null, vencido: boolean, quantidade: number }>} */
  const fatias = [];
  let soma = 0;
  let erro = "";
  if (!Array.isArray(escolha)) {
    let resta = alvo;
    for (const l of lista) {
      if (resta <= 1e-9) break;
      const disp = Number(l.quantidade_disponivel);
      if (!(disp > 0)) continue;
      const q = q4(Math.min(disp, resta));
      fatias.push({ id: String(l.id), nome: nome(l), validade: l.data_validade || null, vencido: Boolean(l.vencido), quantidade: q });
      resta = q4(resta - q);
      soma = q4(soma + q);
    }
    if (alvo > 0 && resta > 1e-9) erro = t("activities.saldoDosLotesInsuficienteNesteDeposito", "Saldo dos lotes insuficiente neste depósito.");
    return { manual: false, fatias, soma, erro };
  }
  for (const f of escolha) {
    const q = parseDecimalPtBR(f.quantidade);
    if (q === null || q <= 0) continue;
    const l = lista.find((x) => String(x.id) === String(f.id));
    fatias.push({ id: String(f.id), nome: nome(l), validade: l?.data_validade || null, vencido: Boolean(l?.vencido), quantidade: q4(q) });
    soma = q4(soma + q);
    if (l && q > Number(l.quantidade_disponivel) + 1e-9 && !erro) erro = t("activities.oLoteNaoTemEssaQuantidade", "O lote {{l}} não tem essa quantidade.", { l: nome(l) });
  }
  if (!erro && alvo > 0 && Math.abs(soma - alvo) > 1e-9) erro = t("activities.aSomaDosLotesTemDeSer", "A soma dos lotes tem de ser a quantidade da linha.");
  return { manual: true, fatias, soma, erro };
};

/** O corpo `lotes` da linha: só na escolha (no automático, nada: o servidor usa o vencimento). @param {Array<{ id: string, quantidade: string }>|null|undefined} escolha */
export const lotesDeEnvio = (escolha) => {
  if (!Array.isArray(escolha)) return null;
  return escolha
    .map((f) => ({ estoque_lote_nota_id: String(f.id), quantidade: parseDecimalPtBR(f.quantidade) }))
    .filter((f) => f.quantidade !== null && f.quantidade > 0)
    .map((f) => ({ estoque_lote_nota_id: f.estoque_lote_nota_id, quantidade: String(q4(/** @type {number} */ (f.quantidade))) }));
};

// ─── as linhas curtas do formulário ──────────────────────────────────────────

/**
 * A linha curta do produto no lançamento: embaixo do nome o depósito (e "= 750 kg" na unidade convertida) ou o que
 * falta; à direita a quantidade. `tom` "falta" (âmbar), "erro" (vermelho: o saldo não dá ou a pessoa já tentou gravar).
 * @param {{ deposito: string, quantidade: string, unidade: string, produto: any, faltaSaldo?: boolean, marcado?: boolean }} p
 * @returns {{ texto: string, tom: ""|"falta"|"erro", quantidade: string }}
 */
export const subDoProduto = ({ deposito, quantidade, unidade, produto, faltaSaldo = false, marcado = false }) => {
  const q = parseDecimalPtBR(quantidade);
  const temQ = q !== null && q > 0;
  const estoque = unidadeDeEstoqueDoProduto(produto);
  const convertida = Boolean(unidade && unidade !== estoque);
  const qtd = temQ ? `${numeroBr(q)} ${convertida ? unidade : rotuloDoEstoque(produto)}` : "";
  if (!deposito || !temQ) return { texto: deposito ? t("activities.faltaAQuantidade", "Falta a quantidade") : temQ ? t("activities.faltaODeposito", "Falta o depósito") : t("activities.faltaODepositoEAQuantidade", "Falta o depósito e a quantidade"), tom: marcado ? "erro" : "falta", quantidade: qtd };
  const partes = [deposito];
  if (convertida) partes.push(`= ${numeroBr(emEstoque(quantidade, produto, unidade))} ${rotuloDoEstoque(produto)}`);
  if (faltaSaldo) partes.push(t("activities.saldoNaoDa", "saldo não dá"));
  return { texto: partes.join(" · "), tom: faltaSaldo || marcado ? "erro" : "", quantidade: qtd };
};

// ─── dose prevista e medidor da máquina (D-PROD-567) ─────────────────────────

/**
 * D-PROD-567 — a conta da nota da dose prevista: a dose NA UNIDADE DELA (a do planejamento: a de estoque ou a da
 * conversão, como "SC") e o resultado dose × ha na unidade da linha (a mesma conta de `quantidadeDaLinha`). Sem
 * dose ou sem produto, null; sem a área, `resultado` null (a tela pede a área).
 * @param {{ dose?: number|null, dose_unidade?: string|null, unidade?: string }} linha @param {any} produto @param {number|null} ha
 * @returns {{ dose: string, unidadeDose: string, ha: string, resultado: string|null, unidadeResultado: string } | null}
 */
export const contaDaDose = (linha, produto, ha) => {
  const dose = Number(linha?.dose);
  if (!(dose > 0) || !produto) return null;
  const estoque = unidadeDeEstoqueDoProduto(produto);
  const rotulo = (/** @type {string} */ u) => (!u || u === estoque ? rotuloDoEstoque(produto) : u);
  const texto = Number(ha) > 0 ? quantidadeDaLinha({ ...linha, manual: false }, produto, Number(ha)) : "";
  const n = parseDecimalPtBR(texto);
  return {
    dose: numeroBr(dose),
    unidadeDose: rotulo(unidadeDaDosePrevista(linha?.dose_unidade, produto)),
    ha: Number(ha) > 0 ? numeroBr(Number(ha)) : "",
    resultado: n === null ? null : numeroBr(n),
    unidadeResultado: rotulo(String(linha?.unidade || "") || estoque),
  };
};

/**
 * D-PROD-567 — os textos do medidor da máquina pelo tipo (ou, sem ele, pela unidade da leitura): horímetro (horas),
 * odômetro (km) ou contador (ciclos). Sem medidor conhecido, os do horímetro.
 * @param {string|null|undefined} tipo `medidor_tipo` (HORIMETRO, ODOMETRO, CICLOS) @param {string|null|undefined} [unidade] a unidade da leitura
 * @returns {{ cartao: string, lendo: string, inicial: string, final: string, uso: string, sem: string, unidade: string }}
 */
export const textosDoMedidor = (tipo, unidade = null) => {
  const tt = String(tipo || "").toUpperCase();
  const u = String(unidade || "").toLowerCase();
  if (tt === "ODOMETRO" || (!tt && u === "km")) {
    const un = unidade || "km";
    return { cartao: t("activities.odometro", "Odômetro"), lendo: t("activities.lendoOOdometro", "Lendo o odômetro…"), inicial: t("activities.leituraInicial", "Leitura inicial ({{un}})", { un }), final: t("activities.leituraFinal", "Leitura final ({{un}})", { un }), uso: t("activities.kmRodados", "Km rodados"), sem: t("machinery.semLeitura", "Sem leitura"), unidade: un };
  }
  if (tt === "CICLOS" || (!tt && u === "ciclos")) {
    const un = unidade || "ciclos";
    return { cartao: t("activities.contador", "Contador"), lendo: t("activities.lendoOContador", "Lendo o contador…"), inicial: t("activities.leituraInicial", "Leitura inicial ({{un}})", { un }), final: t("activities.leituraFinal", "Leitura final ({{un}})", { un }), uso: t("machinery.ciclos2", "Ciclos"), sem: t("machinery.semLeitura", "Sem leitura"), unidade: un };
  }
  const un = unidade || "h";
  return { cartao: t("activities.horimetro", "Horímetro"), lendo: t("activities.lendoOHorimetro", "Lendo o horímetro…"), inicial: t("activities.horaInicial", "Hora inicial ({{un}})", { un }), final: t("activities.horaFinal", "Hora final ({{un}})", { un }), uso: t("activities.horasTrabalhadas", "Horas trabalhadas"), sem: t("activities.semHoras", "Sem horas"), unidade: un };
};

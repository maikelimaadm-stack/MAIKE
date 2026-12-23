/**
 * ATIVIDADES-G1 (D-PROD-510) — a lógica pura da tela "Lançar atividade" e do formulário compartilhado. Sem React e sem
 * rede: tudo testável em `tests/smoke`.
 *
 * - `agruparEtapasPendentes`: as etapas em aberto (PENDENTE/EM_ANDAMENTO) de todos os planejamentos ABERTOS, agrupadas em
 *   Atrasadas (primeiro), Hoje e Próximas. A data prevista e o atraso são os do Planejamento (`andamentoDoProcesso`, a
 *   mesma conta do servidor): refeitos aqui para valerem com o dia de hoje também sem internet.
 * - `avisoDoHorimetro`: aviso (não bloqueia) quando a leitura final não passa da inicial, ou quando o uso passa de 24 h
 *   por dia desde a última leitura. O servidor continua sendo quem recusa a leitura errada.
 * - `avisosDeEstoque`: o aviso ANTES de salvar quando um insumo não tem saldo no depósito escolhido.
 * - `doseDoUltimoLancamento` / `montarRepeticao`: o "Repetir último lançamento" (máquina, implemento, funcionários,
 *   insumos e dose; a data é a de hoje).
 * - `quantidadeDoInsumo`: a quantidade prevista de um insumo = dose/ha × a base (ha lançados, ou a área trabalhada
 *   quando a unidade da atividade não é hectare).
 */

import { andamentoDoProcesso, diasEntre } from "@/domain/atividades/datasPrevistasProcessoArea";
import { decimalNoCampo } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

/** Horas por dia que uma máquina pode rodar sem aviso (a leitura anterior conta os dias). */
export const HORAS_POR_DIA_LIMITE = 24;

const SITUACOES_EM_ABERTO = Object.freeze(["PENDENTE", "EM_ANDAMENTO"]);

/** Número com até 4 casas, sem ruído de ponto flutuante. @param {number} n */
const arredondar4 = (n) => Math.round(n * 10000) / 10000;

/** @param {unknown} valor número positivo ou null */
const positivoOuNulo = (valor) => {
  const n = Number(valor);
  return valor === null || valor === undefined || valor === "" || !Number.isFinite(n) || n <= 0 ? null : n;
};

/**
 * A quantidade prevista de um insumo: dose por ha × base (ha ou área trabalhada). Sem dose ou sem base, nula.
 * @param {unknown} dose @param {unknown} base
 * @returns {number|null}
 */
export const quantidadeDoInsumo = (dose, base) => {
  const d = positivoOuNulo(dose);
  const b = positivoOuNulo(base);
  if (d === null || b === null) return null;
  return arredondar4(d * b);
};

/**
 * A etapa do planejamento, com as datas previstas e o atraso. Sem data válida, a etapa vai para Próximas (no fim).
 * @param {{ id: string, data_inicio: string, etapas: any[], area_nome?: string, modelo_processo_nome?: string, situacao?: string }} processo
 * @param {string} hoje `AAAA-MM-DD` da fazenda
 */
const itensDoProcesso = (processo, hoje) => {
  const andamento = andamentoDoProcesso(processo.data_inicio, processo.etapas ?? [], hoje);
  return (processo.etapas ?? [])
    .map((etapa, indice) => ({ etapa, indice }))
    .filter(({ etapa }) => SITUACOES_EM_ABERTO.includes(String(etapa.situacao || "PENDENTE")))
    .map(({ etapa, indice }) => {
      const { data_prevista, atraso_dias } = andamento.etapas[indice];
      return {
        chave: `${processo.id}:${etapa.id}`,
        processo_id: processo.id,
        etapa_id: etapa.id,
        processo,
        etapa,
        area_nome: processo.area_nome || "",
        tipo_nome: etapa.tipo_atividade_nome || "",
        data_prevista,
        dias_atraso: atraso_dias ?? 0,
      };
    });
};

/**
 * Agrupa as etapas pendentes de todos os planejamentos ABERTOS. Atrasadas = data prevista antes de hoje (a mais
 * atrasada primeiro); Hoje = data igual a hoje; Próximas = depois de hoje (ou sem data), a mais perto primeiro.
 * @param {any[]} processos
 * @param {string} hoje `AAAA-MM-DD`
 * @returns {{ atrasadas: any[], hoje: any[], proximas: any[] }}
 */
export const agruparEtapasPendentes = (processos, hoje) => {
  const itens = (Array.isArray(processos) ? processos : [])
    .filter((p) => p && p.situacao === "ABERTO")
    .flatMap((p) => itensDoProcesso(p, hoje));
  const porData = (a, b) => (a.data_prevista ?? "9999-12-31").localeCompare(b.data_prevista ?? "9999-12-31") || a.area_nome.localeCompare(b.area_nome);
  const atrasadas = itens.filter((i) => i.data_prevista && i.data_prevista < hoje).sort(porData);
  const hojeItens = itens.filter((i) => i.data_prevista === hoje).sort(porData);
  const proximas = itens.filter((i) => !i.data_prevista || i.data_prevista > hoje).sort(porData);
  return { atrasadas, hoje: hojeItens, proximas };
};

/**
 * As etapas pendentes de UM pasto (só os planejamentos desse pasto), na mesma ordem de `agruparEtapasPendentes`.
 * @param {{ atrasadas: any[], hoje: any[], proximas: any[] }} grupos
 * @param {string|number} areaId
 */
export const pendentesDoPasto = (grupos, areaId) => {
  const doPasto = (/** @type {any} */ i) => String(i?.processo?.area_id ?? "") === String(areaId);
  return { atrasadas: grupos.atrasadas.filter(doPasto), hoje: grupos.hoje.filter(doPasto), proximas: grupos.proximas.filter(doPasto) };
};

/**
 * Aviso do horímetro/odômetro: leitura final que não passa da inicial, ou uso acima de 24 h por dia desde a última
 * leitura. Sem a inicial (ou sem a final), nada a avisar.
 * @param {{ inicial: number|null, final: number|null, dataAnterior?: string|null, data?: string|null }} p
 * @returns {string|null}
 */
export const avisoDoHorimetro = ({ inicial, final, dataAnterior = null, data = null }) => {
  if (inicial === null || final === null || !Number.isFinite(inicial) || !Number.isFinite(final)) return null;
  if (final <= inicial) {
    return t("activities.aLeituraFinalNaoEMaiorQue", "A leitura final ({{final}}) não é maior que a inicial ({{inicial}}). Confira o horímetro.", { final: numeroBr(final), inicial: numeroBr(inicial) });
  }
  const dias = dataAnterior && data ? diasEntre(dataAnterior, data) : null;
  const uso = arredondar4(final - inicial);
  if (dias !== null && dias > 0 && uso > HORAS_POR_DIA_LIMITE * dias) {
    return t("activities.usoDeEmDiasMaisDeH", { one: "Uso de {{uso}} em {{count}} dia: mais de {{HORAS_POR_DIA_LIMITE}} h por dia desde a última leitura. Confira o horímetro.", other: "Uso de {{uso}} em {{count}} dias: mais de {{HORAS_POR_DIA_LIMITE}} h por dia desde a última leitura. Confira o horímetro." }, { count: dias, uso: numeroBr(uso), HORAS_POR_DIA_LIMITE });
  }
  return null;
};

/** @param {number} n */
const numeroBr = (n) => (Number.isFinite(n) ? decimalNoCampo(arredondar4(n)) : "—");

/**
 * Avisos de estoque ANTES de salvar: para cada insumo, a quantidade (já em unidade de estoque) contra o saldo do
 * depósito escolhido. Sem saldo conhecido para a linha, a linha não é avisada (o servidor confere ao gravar).
 * @param {Array<{produto_nome: string, local_nome: string, produto_id: string, local_estoque_id: string, quantidade_estoque: number|null}>} linhas
 * @param {Map<string, number>|Record<string, number>} saldos chave `produto_id|local_estoque_id`
 * @returns {string[]}
 */
export const avisosDeEstoque = (linhas, saldos) => {
  const mapa = saldos instanceof Map ? saldos : new Map(Object.entries(saldos ?? {}));
  const avisos = [];
  for (const l of Array.isArray(linhas) ? linhas : []) {
    const quantidade = Number(l.quantidade_estoque);
    if (!Number.isFinite(quantidade) || quantidade <= 0) continue;
    const saldo = mapa.get(`${l.produto_id}|${l.local_estoque_id}`);
    if (saldo === undefined || saldo === null || !Number.isFinite(Number(saldo))) continue;
    if (quantidade > Number(saldo) + 1e-9) {
      avisos.push(
        t("activities.faltaEstoqueDeEmOSaldoE", "Falta estoque de {{produto_nome}} em {{local_nome}}: o saldo é {{saldo}} e o lançamento usa {{quantidade}}.", { produto_nome: String(l.produto_nome || t("activities.produtoMinusculo", "produto")).toUpperCase(), local_nome: String(l.local_nome || t("activities.depositoMinusculo", "depósito")).toUpperCase(), saldo: numeroBr(Number(saldo)), quantidade: numeroBr(quantidade) }),
      );
    }
  }
  return avisos;
};

/**
 * A dose por ha de um insumo gasto num lançamento: quantidade ÷ quantidade lançada (só em hectare). Sem isso, nula.
 * @param {unknown} quantidadeDoInsumoGasto @param {unknown} quantidadeLancada @param {string} medidoEm
 * @returns {number|null}
 */
export const doseDoUltimoLancamento = (quantidadeDoInsumoGasto, quantidadeLancada, medidoEm) => {
  if (medidoEm !== "HA") return null;
  const q = positivoOuNulo(quantidadeDoInsumoGasto);
  const ha = positivoOuNulo(quantidadeLancada);
  if (q === null || ha === null) return null;
  return arredondar4(q / ha);
};

/**
 * D-PROD-554: o gasto de um insumo do lançamento em UNIDADE DE ESTOQUE, de onde sai a dose por ha (a dose é sempre em
 * unidade de estoque por ha; a tela divide pelo fator da unidade escolhida). É `quantidade_estoque`; `quantidade` é na
 * unidade do lançamento (2 SC, por exemplo) e só serve quando ela É a de estoque. Sem saber, nula: a linha vai como
 * manual, com a quantidade na unidade do lançamento.
 * @param {any} p linha de produto do lançamento (o que a API devolve)
 * @returns {unknown}
 */
const gastoEmEstoque = (p) => {
  if (p?.quantidade_estoque !== null && p?.quantidade_estoque !== undefined) return p.quantidade_estoque;
  const unidade = String(p?.unidade || "").toUpperCase();
  const deEstoque = String(p?.unidade_estoque || "").toUpperCase();
  return !unidade || !deEstoque || unidade === deEstoque ? p?.quantidade : null;
};

/**
 * "Repetir último lançamento": os insumos (com a dose por ha quando dá para tirá-la do lançamento), a máquina e o
 * implemento (a leitura final e a inicial ficam em branco: são do dia), e os funcionários. A data é a de hoje, feita
 * pelo chamador. Devolve as listas no formato do formulário (sem chave).
 * @param {any} ultimo lançamento não excluído da etapa (o que a API devolve)
 * @returns {{ produtos: any[], maquinas: any[], mao_de_obra: any[] }}
 */
export const montarRepeticao = (ultimo) => {
  const medidoEm = ultimo?.medido_em || "HA";
  const quantidadeLancada = Number(ultimo?.quantidade);
  return {
    produtos: (Array.isArray(ultimo?.produtos) ? ultimo.produtos : []).map((p) => {
      const dose = doseDoUltimoLancamento(gastoEmEstoque(p), quantidadeLancada, medidoEm);
      return {
        produto_id: p.produto_id,
        produto_nome: p.produto_nome || "",
        local_estoque_id: p.local_estoque_id || "",
        unidade: p.unidade || p.unidade_estoque || "KG",
        quantidade: dose === null ? textoDeQuantidade(p.quantidade) : "",
        dose,
        manual: dose === null,
      };
    }),
    maquinas: (Array.isArray(ultimo?.maquinas) ? ultimo.maquinas : []).map((m) => ({
      bem_id: m.bem_id,
      bem_nome: m.bem_nome || "",
      implemento_bem_id: m.implemento_bem_id || "",
      implemento_nome: m.implemento_nome || "",
      leitura_final: "",
      leitura_inicial: "",
      confirmar_salto: false,
    })),
    mao_de_obra: (Array.isArray(ultimo?.mao_de_obra) ? ultimo.mao_de_obra : []).map((p) => ({
      parceiro_id: p.parceiro_id,
      parceiro_nome: p.parceiro_nome || "",
      unidade: p.unidade === "DIARIA" ? "DIARIA" : "HORA",
      quantidade: textoDeQuantidade(p.quantidade),
    })),
  };
};

/** @param {unknown} n */
const textoDeQuantidade = (n) => (Number.isFinite(Number(n)) && n !== null && n !== undefined ? decimalNoCampo(Number(n)) : "");

/**
 * O último lançamento da etapa (a lista já vem sem os excluídos, na ordem da data). Nulo se não há nenhum.
 * @param {any} etapa
 */
export const ultimoLancamentoDaEtapa = (etapa) => {
  const lista = Array.isArray(etapa?.apontamentos) ? etapa.apontamentos : [];
  return lista.length ? lista[lista.length - 1] : null;
};

/**
 * A ordem do lançamento mais novo para o mais antigo: o dia e, no mesmo dia, a hora em que foi lançado (o que espera
 * envio neste aparelho é o mais novo). Iguais: 0, fica a ordem da lista.
 * @param {any} a @param {any} b
 */
export const maisNovoPrimeiro = (a, b) =>
  String(b?.data ?? "").localeCompare(String(a?.data ?? "")) ||
  Number(Boolean(b?._aguardando)) - Number(Boolean(a?._aguardando)) ||
  String(b?.created_date ?? "").localeCompare(String(a?.created_date ?? ""));

/**
 * O último lançamento AVULSO do mesmo pasto e do mesmo tipo (o que "Repetir" copia na avulsa).
 * @param {any[]} avulsos @param {string} areaId @param {string} tipoId
 */
export const ultimoAvulsoDoPastoETipo = (avulsos, areaId, tipoId) => {
  const lista = (Array.isArray(avulsos) ? avulsos : []).filter((a) => a.area_id === areaId && a.tipo_atividade_id === tipoId);
  return lista.sort(maisNovoPrimeiro)[0] ?? null;
};

/**
 * ATIVIDADES-G1 — um item do histórico: um lançamento de planejamento (com pasto, etapa e processo) ou um avulso. Os
 * valores em R$ só existem quando o servidor mandou o custo (quem tem "ver custos").
 * @param {any[]} processos @param {any[]} avulsos
 * @returns {any[]}
 */
export const historicoDeLancamentos = (processos, avulsos) => {
  const doPlanejamento = (Array.isArray(processos) ? processos : []).flatMap((p) =>
    (p.etapas ?? []).flatMap((etapa) =>
      (etapa.apontamentos ?? []).map((a) => ({
        chave: `pl:${a.id}`,
        origem: "planejamento",
        id: a.id,
        data: a.data,
        created_date: a.created_date ?? null,
        quantidade: a.quantidade,
        medido_em: a.medido_em,
        concluiu_etapa: a.concluiu_etapa,
        observacao: a.observacao,
        area_id: p.area_id,
        area_nome: p.area_nome || "",
        centro_custo_id: null,
        centro_custo_nome: "",
        tipo_id: etapa.tipo_atividade_id,
        tipo_nome: etapa.tipo_atividade_nome || "",
        processo: p,
        etapa,
        apontamento: a,
        produtos: a.produtos ?? [],
        maquinas: a.maquinas ?? [],
        mao_de_obra: a.mao_de_obra ?? [],
        custo: a.custo ?? null,
        usuario_nome: a.usuario_nome || "",
        operador_id: a.operador_id ?? null,
        operador_nome: a.operador_nome || a.usuario_nome || "",
      })),
    ),
  );
  const dosAvulsos = (Array.isArray(avulsos) ? avulsos : []).map((a) => ({
    chave: `av:${a.id}`,
    origem: "avulsa",
    id: a.id,
    data: a.data,
    created_date: a.created_date ?? null,
    quantidade: a.quantidade,
    medido_em: a.medido_em,
    concluiu_etapa: false,
    observacao: a.observacao,
    // D-PROD-561: o lançamento sem planejamento é num pasto OU sem áreas, num centro de custo (os outros nulos).
    area_id: a.area_id ?? null,
    area_nome: a.area_nome || "",
    centro_custo_id: a.centro_custo_id ?? null,
    centro_custo_nome: a.centro_custo_nome || "",
    tipo_id: a.tipo_atividade_id,
    tipo_nome: a.tipo_atividade_nome || "",
    processo: null,
    etapa: null,
    apontamento: a,
    produtos: a.produtos ?? [],
    maquinas: a.maquinas ?? [],
    mao_de_obra: a.mao_de_obra ?? [],
    custo: a.custo ?? null,
    usuario_nome: a.usuario_nome || "",
    operador_id: a.operador_id ?? null,
    operador_nome: a.operador_nome || a.usuario_nome || "",
    // D-PROD-691: feito neste aparelho, sem internet, e ainda não enviado.
    ...(a._aguardando ? { _aguardando: true } : {}),
  }));
  return [...doPlanejamento, ...dosAvulsos].sort((x, y) => String(y.data).localeCompare(String(x.data)) || String(x.area_nome).localeCompare(String(y.area_nome)) || maisNovoPrimeiro(x, y));
};

/**
 * Filtros do histórico: pasto, tipo de atividade, período (de/até, inclusive), funcionário e máquina. Vazio = sem filtro.
 * @param {any[]} itens
 * @param {{ area_id?: string, tipo_id?: string, de?: string, ate?: string, parceiro_id?: string, bem_id?: string }} filtros
 */
export const filtrarHistorico = (itens, filtros = {}) =>
  (Array.isArray(itens) ? itens : []).filter((i) => {
    if (filtros.area_id && i.area_id !== filtros.area_id) return false;
    if (filtros.tipo_id && i.tipo_id !== filtros.tipo_id) return false;
    if (filtros.de && String(i.data) < filtros.de) return false;
    if (filtros.ate && String(i.data) > filtros.ate) return false;
    if (filtros.parceiro_id && !i.mao_de_obra.some((m) => m.parceiro_id === filtros.parceiro_id)) return false;
    if (filtros.bem_id && !i.maquinas.some((m) => m.bem_id === filtros.bem_id)) return false;
    return true;
  });

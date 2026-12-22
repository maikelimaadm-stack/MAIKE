/**
 * As regras puras do painel de ATIVIDADES DO PASTO (o modelo aprovado): os serviços sem planejamento ainda em
 * andamento, o descanso do pasto depois de uma atividade com prazo, a unidade curta da medida e os textos do tipo
 * na escolha do serviço. Sem React e sem rede: o painel (`AtividadesNoPasto`) e os testes usam daqui.
 */

import { diasEntre } from "@/domain/atividades/datasPrevistasProcessoArea";
import { numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

/** Um dia em milissegundos. */
const UM_DIA = 86400000;

/** Um serviço sem planejamento deixa de estar em andamento quando o último lançamento passa deste número de dias. */
export const DIAS_PARA_PARAR = 45;

/** Lançamentos do mesmo tipo com mais deste número de dias entre eles são serviços diferentes. */
export const DIAS_ENTRE_LANCAMENTOS = 30;

/** O serviço chegou no tamanho do pasto (98% ou mais): fica "Concluir" em verde e o aviso. */
export const PCT_DE_CHEGOU = 98;

/** A unidade curta de cada medida do tipo. */
const UNIDADE_CURTA = Object.freeze({ HA: "ha", HORA: "h", METRO: "m", UNIDADE: "un" });

/** "por hectare" etc.: como o tipo é medido, na escolha do serviço. */
const POR_MEDIDA = Object.freeze({ get HA() { return t("activities.porHectare2", "por hectare"); }, get HORA() { return t("activities.porHora2", "por hora"); }, get METRO() { return t("activities.porMetro", "por metro"); }, get UNIDADE() { return t("activities.porUnidade", "por unidade"); } });

/** "ha" / "h" / "m" / "un"; sem medida conhecida, "". @param {unknown} medida */
export const unidadeCurta = (medida) => UNIDADE_CURTA[/** @type {keyof typeof UNIDADE_CURTA} */ (String(medida || ""))] || "";

/** "por hectare" / "por hora" / …; sem medida conhecida, "". @param {unknown} medida */
export const porMedida = (medida) => POR_MEDIDA[/** @type {keyof typeof POR_MEDIDA} */ (String(medida || ""))] || "";

/**
 * O número no formato do Brasil, com `casas` casas fixas (0: até 2 casas, só as que existem).
 * @param {unknown} n @param {number} [casas]
 */
export const numeroComCasas = (n, casas = 0) =>
  numeroNaTela(Number(n || 0), { minimumFractionDigits: casas, maximumFractionDigits: casas || 2 });

/** "pede produto, máquina, mão de obra" (o que o tipo pede no lançamento); sem nada, "". @param {any} tipo */
export const oQueOTipoPede = (tipo) => {
  const partes = [tipo?.pede_produto ? t("machinery.produto2", "produto") : "", tipo?.pede_maquina ? t("activities.maquina3", "máquina") : "", tipo?.pede_mao_de_obra ? t("activities.maoDeObra3", "mão de obra") : ""].filter(Boolean);
  return partes.length ? t("activities.pede2", "pede {{partes}}", { partes: partes.join(", ") }) : "";
};

/** A linha de baixo do serviço na escolha: "por hectare · pede máquina · descanso de 30 dias". @param {any} tipo */
export const detalheDoTipo = (tipo) =>
  [porMedida(tipo?.medido_em), oQueOTipoPede(tipo), tipo?.tem_carencia && tipo?.dias_carencia ? t("activities.descansoDeDias", "descanso de {{dias}} dias", { dias: tipo.dias_carencia }) : ""].filter(Boolean).join(" · ");

/** O nome do grupo de operação com só a primeira letra maiúscula ("ROÇAGEM" → "Roçagem"). @param {string} nome */
export const nomeDoGrupo = (nome) => nome.charAt(0) + nome.slice(1).toLowerCase();

/** Para pesquisar: sem acento e em minúsculas. @param {unknown} texto */
export const semAcento = (texto) =>
  String(texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/**
 * Os tipos ativos do pasto por grupo de operação (`grupo_atividade_nome`, "Outras" sem grupo). Pasto de lavoura (o
 * tipo de cultura diz lavoura, soja ou milho) não mostra os tipos só de pastagem; pastagem não mostra os de lavoura.
 * @param {any[]} tiposEmOrdem os tipos ativos, já em ordem @param {unknown} tipoCultura
 * @returns {Map<string, any[]>}
 */
export const tiposPorGrupo = (tiposEmOrdem, tipoCultura) => {
  const lavoura = /lavoura|soja|milho/i.test(String(tipoCultura || ""));
  /** @type {Map<string, any[]>} */
  const grupos = new Map();
  for (const tipo of tiposEmOrdem) {
    if ((!lavoura && tipo.vale_para === "LAVOURA") || (lavoura && tipo.vale_para === "PASTAGEM")) continue;
    const grupo = String(tipo.grupo_atividade_nome || "Outras");
    grupos.set(grupo, [...(grupos.get(grupo) || []), tipo]);
  }
  return grupos;
};

/**
 * Os grupos de operação para a lista "O que foi feito?": os que batem com a pesquisa (no nome do grupo ou de um dos
 * tipos), os com mais tipos primeiro e, empatados, em ordem alfabética.
 * @param {Map<string, any[]>} grupos @param {string} busca já sem acento e sem espaço nas pontas
 * @returns {Array<[string, any[]]>}
 */
export const gruposDaPesquisa = (grupos, busca) =>
  [...grupos.entries()]
    .filter(([grupo, tipos]) => !busca || semAcento(grupo).includes(busca) || tipos.some((t) => semAcento(t.nome).includes(busca)))
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "pt-BR"));

/**
 * Os serviços SEM planejamento ainda em andamento no pasto: para cada tipo medido em hectares, os lançamentos mais
 * novos em sequência (até 30 dias entre um e outro), enquanto a soma não chega em 98% do pasto e o último não passou
 * de 45 dias. Sem o tamanho do pasto, nenhum.
 * @param {any[]} avulsos os lançamentos sem planejamento da fazenda @param {string|number} areaId
 * @param {number|null} tamanho os hectares do pasto @param {string|null} hoje o dia da fazenda
 * @returns {Array<{ tipoId: string, tipoNome: string, ultimo: any, inicio: string, lancamentos: number, total: number, alvo: number, pct: number, ids: string[] }>}
 */
export const servicosSemPlanejamentoEmAndamento = (avulsos, areaId, tamanho = null, hoje = null) => {
  const alvo = Number(tamanho) || 0;
  if (!(alvo > 0)) return [];
  /** @type {Map<string, any[]>} */
  const porTipo = new Map();
  for (const a of Array.isArray(avulsos) ? avulsos : []) {
    if (String(a?.area_id ?? "") !== String(areaId) || !a?.tipo_atividade_id || !a?.data || a?.medido_em !== "HA") continue;
    const tipoId = String(a.tipo_atividade_id);
    porTipo.set(tipoId, [...(porTipo.get(tipoId) || []), a]);
  }
  const dia = (/** @type {any} */ a) => String(a.data).slice(0, 10);
  const servicos = [];
  for (const [tipoId, lista] of porTipo) {
    lista.sort((x, y) => (`${x.data}|${x.created_date || ""}` < `${y.data}|${y.created_date || ""}` ? 1 : -1));
    const ultimo = lista[0];
    const parado = hoje ? diasEntre(dia(ultimo), hoje) : null;
    if (parado !== null && parado > DIAS_PARA_PARAR) continue;
    const doServico = [ultimo];
    for (let i = 1; i < lista.length; i += 1) {
      const intervalo = diasEntre(dia(lista[i]), dia(doServico[doServico.length - 1]));
      if (intervalo !== null && intervalo > DIAS_ENTRE_LANCAMENTOS) break;
      doServico.push(lista[i]);
    }
    const total = Math.round(doServico.reduce((s, a) => s + (Number(a.quantidade) || 0), 0) * 100) / 100;
    if (total >= alvo * (PCT_DE_CHEGOU / 100)) continue;
    servicos.push({
      tipoId,
      tipoNome: String(ultimo.tipo_atividade_nome || ""),
      ultimo,
      inicio: String(doServico[doServico.length - 1].data),
      lancamentos: doServico.length,
      total,
      alvo,
      pct: Math.round((total / alvo) * 100),
      ids: doServico.map((a) => String(a.id)),
    });
  }
  return servicos.sort((x, y) => (x.ultimo.data < y.ultimo.data ? 1 : -1));
};

/**
 * O descanso do pasto: a atividade lançada (com quantidade) cujo tipo tem prazo de descanso (`tem_carencia` e
 * `dias_carencia`) e o prazo que termina mais tarde, se ainda não passou. Sem `hoje`, nenhum.
 * @param {any[]} lancadas as lançadas do pasto (de `historicoDeLancamentos`, `tipo_id`) @param {any[]} tipos @param {string|null} hoje
 * @returns {{ ate: string, faltam: number, tipoNome: string, data: string, dias: number } | null}
 */
export const descansoDoPasto = (lancadas, tipos, hoje) => {
  if (!hoje) return null;
  /** @type {{ ate: string, faltam: number, tipoNome: string, data: string, dias: number } | null} */
  let descanso = null;
  for (const l of Array.isArray(lancadas) ? lancadas : []) {
    if (!(Number(l.quantidade) > 0)) continue;
    const tipo = (tipos || []).find((t) => String(t.id) === String(l.tipo_id));
    const dias = (tipo?.tem_carencia && Number(tipo.dias_carencia)) || 0;
    if (!dias || !l.data) continue;
    const ate = new Date(Date.parse(`${String(l.data).slice(0, 10)}T00:00:00Z`) + dias * UM_DIA).toISOString().slice(0, 10);
    const faltam = diasEntre(hoje, ate);
    if (faltam !== null && faltam > 0 && (!descanso || ate > descanso.ate)) {
      descanso = { ate, faltam, tipoNome: String(tipo.nome || l.tipo_nome || ""), data: String(l.data).slice(0, 10), dias };
    }
  }
  return descanso;
};

/** Os dias desde a última atividade (nunca negativo), ou `null` sem atividade ou sem `hoje`. @param {any} ultima @param {string|null} hoje */
export const diasSemAtividade = (ultima, hoje) => {
  if (!ultima?.data || !hoje) return null;
  const dias = diasEntre(String(ultima.data).slice(0, 10), hoje);
  return dias === null ? null : Math.max(0, dias);
};

/** O custo total (R$) de uma lista de lançadas. @param {any[]} lancadas */
export const custoDasLancadas = (lancadas) => lancadas.reduce((s, l) => s + (Number(l?.custo?.total) || 0), 0);

/** O operador da lançada (ou quem lançou); sem nenhum, "—". @param {any} item */
export const operadorDaLancada = (item) => item?.operador_nome || item?.apontamento?.operador_nome || item?.usuario_nome || "—";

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
 * O que o servidor já ligou aos serviços da fazenda: as máquinas (com as que saíram), o diário delas e as conclusões.
 * @typedef {{ escala?: any[], diario?: any[], conclusoes?: any[] }} LigacoesDosServicos
 * @typedef {{ lancamentos: any[], servicoId: string, servicosIds: string[], temMaquina: boolean, temDiario: boolean }} ServicoSeparado
 */

const diaDe = (/** @type {any} */ a) => String(a?.data || "").slice(0, 10);
const gravadoEm = (/** @type {any} */ a) => String(a?.created_date || "");

/** A conclusão pega este lançamento? O de antes dela; e o gravado antes dela, mesmo com data depois. @param {any} conclusao @param {any} lancamento */
const conclusaoAlcanca = (conclusao, lancamento) => {
  if (diaDe(lancamento) < diaDe(conclusao)) return true;
  const [gravado, concluido] = [gravadoEm(lancamento), String(conclusao?.criado_em || "")];
  return gravado && concluido ? gravado <= concluido : diaDe(lancamento) === diaDe(conclusao);
};

/** @param {any[]|undefined} lista @param {(x: any) => unknown} chave @returns {Map<string, any[]>} */
const porChave = (lista, chave) => {
  /** @type {Map<string, any[]>} */
  const mapa = new Map();
  for (const x of lista || []) mapa.set(String(chave(x)), [...(mapa.get(String(chave(x))) || []), x]);
  return mapa;
};

/**
 * A regra única de "quando a sequência termina" e "qual é o id do serviço", para os lançamentos de um tipo num pasto
 * (ou de uma etapa do planejamento). Para o servidor, o serviço é UM lançamento: nele ficam as máquinas, o diário e a
 * conclusão.
 *
 * Quando termina: na conclusão (o que é lançado depois dela é outro serviço) ou quando passam mais de `intervalo` dias
 * sem lançamento nem diário. Com máquina no serviço, os dias não o terminam: só a conclusão.
 *
 * Qual é o id: o do lançamento que já tem máquina no serviço, diário ou máquina que saiu, nesta ordem; sem nenhum, o do
 * mais antigo. Assim, um lançamento com data anterior não troca o id de um serviço que já tem máquina. `servicosIds`
 * são todos os que têm alguma ligação (mais de um só quando a máquina foi posta de novo em outro lançamento).
 * @param {any[]} lancamentos com `id`, `data` e, se houver, `created_date` @param {LigacoesDosServicos} [ligacoes]
 * @param {number} [intervalo]
 * @returns {ServicoSeparado[]} os serviços sem conclusão, do mais antigo ao mais novo, os `lancamentos` do mais novo ao
 *   mais antigo; o último lugar é sempre o da sequência mais nova, sem `lancamentos` quando ela já foi concluída
 */
export const separarServicos = (lancamentos, { escala, diario, conclusoes } = {}, intervalo = DIAS_ENTRE_LANCAMENTOS) => {
  const maquinas = porChave(escala, (m) => m.servico_id);
  const servicoDaMaquina = new Map((escala || []).map((m) => [String(m.id), m.servico_id]));
  const registros = porChave(diario, (r) => servicoDaMaquina.get(String(r.maquina_servico_id)) ?? r.servico_id);
  const conclusaoDe = new Map((conclusoes || []).map((c) => [String(c.servico_id), c]));
  const ids = new Set(lancamentos.map((a) => String(a.id)));
  // O serviço concluído cujo lançamento foi excluído continua terminado: a conclusão marca o lugar dele.
  const excluidos = (conclusoes || []).filter((c) => !ids.has(String(c.servico_id))).map((c) => ({ id: c.servico_id, data: c.data, created_date: c.criado_em, _excluido: true }));
  const emOrdem = [...lancamentos, ...excluidos].filter(diaDe).sort((x, y) => (`${diaDe(x)}|${gravadoEm(x)}` < `${diaDe(y)}|${gravadoEm(y)}` ? -1 : 1));

  /** @type {Array<{ itens: any[], conclusoes: any[], maquinas: any[], ultimoDia: string }>} */
  const grupos = [];
  for (const a of emOrdem) {
    const atual = grupos[grupos.length - 1];
    const terminou = () => atual.conclusoes.some((c) => !conclusaoAlcanca(c, a));
    // A máquina estava no serviço quando este lançamento entrou.
    const comMaquina = () => atual.maquinas.some((m) => m.ativo !== false || String(m.saiu_em || "") > (gravadoEm(a) || diaDe(a)));
    const passou = () => (diasEntre(atual.ultimoDia, diaDe(a)) ?? 0) > intervalo;
    const grupo = !atual || terminou() || (passou() && !comMaquina()) ? { itens: [], conclusoes: [], maquinas: [], ultimoDia: "" } : atual;
    if (grupo !== atual) grupos.push(grupo);
    const id = String(a.id);
    grupo.itens.push(a);
    if (conclusaoDe.has(id)) grupo.conclusoes.push(conclusaoDe.get(id));
    grupo.maquinas.push(...(maquinas.get(id) || []));
    grupo.ultimoDia = [grupo.ultimoDia, diaDe(a), ...(registros.get(id) || []).map(diaDe)].sort().pop() || "";
  }

  const comMaquinaAgora = (/** @type {any} */ a) => (maquinas.get(String(a.id)) || []).some((m) => m.ativo !== false);
  const peso = (/** @type {any} */ a) => (comMaquinaAgora(a) ? 3 : registros.has(String(a.id)) ? 2 : maquinas.has(String(a.id)) ? 1 : 0);
  return grupos
    .map((grupo) => {
      // Concluído: só sobra o lançamento que ainda tem máquina e não foi, ele mesmo, concluído.
      const abertos = grupo.conclusoes.length ? grupo.itens.filter((a) => !conclusaoDe.has(String(a.id)) && comMaquinaAgora(a)) : grupo.itens;
      const maior = Math.max(0, ...abertos.map(peso));
      const candidatos = abertos.filter((a) => peso(a) === maior);
      const servicoId = String((candidatos.find((a) => !a._aguardando) || candidatos[0])?.id ?? "");
      const lancados = [...abertos].reverse();
      return {
        lancamentos: lancados,
        servicoId,
        servicosIds: lancados.filter((a) => peso(a) > 0 || String(a.id) === servicoId).map((a) => String(a.id)),
        temMaquina: maior === 3,
        temDiario: abertos.some((a) => registros.has(String(a.id))),
      };
    })
    .filter((s, i, todos) => s.lancamentos.length || i === todos.length - 1);
};

/**
 * Os serviços SEM planejamento ainda em andamento no pasto, para cada tipo medido em hectares (`separarServicos`). O
 * que tem máquina no serviço ou diário fica até ser concluído. O que só tem lançamentos fica enquanto é a sequência mais
 * nova, a soma não chega em 98% do pasto e o último não passou de 45 dias. Sem o tamanho do pasto, nenhum.
 * @param {any[]} avulsos os lançamentos sem planejamento da fazenda @param {string|number} areaId
 * @param {number|null} tamanho os hectares do pasto @param {string|null} hoje o dia da fazenda
 * @param {LigacoesDosServicos} [ligacoes] as `conclusoes` sem as de etapas do planejamento
 * @returns {Array<{ tipoId: string, tipoNome: string, servicoId: string, servicosIds: string[], ultimo: any, inicio: string, lancamentos: number, total: number, alvo: number, pct: number, ids: string[] }>}
 */
export const servicosSemPlanejamentoEmAndamento = (avulsos, areaId, tamanho = null, hoje = null, ligacoes = {}) => {
  const alvo = Number(tamanho) || 0;
  if (!(alvo > 0)) return [];
  const doPasto = (Array.isArray(avulsos) ? avulsos : []).filter((a) => String(a?.area_id ?? "") === String(areaId) && a?.tipo_atividade_id && a?.data && a?.medido_em === "HA");
  const servicos = [];
  for (const [tipoId, lista] of porChave(doPasto, (a) => a.tipo_atividade_id)) {
    const conclusoes = (ligacoes.conclusoes || []).filter((c) => String(c.area_id ?? "") === String(areaId) && String(c.tipo_atividade_id) === tipoId);
    const separados = separarServicos(lista, { ...ligacoes, conclusoes });
    for (const [i, s] of separados.entries()) {
      const [ultimo] = s.lancamentos;
      if (!ultimo) continue;
      const total = Math.round(s.lancamentos.reduce((soma, a) => soma + (Number(a.quantidade) || 0), 0) * 100) / 100;
      const parado = hoje ? diasEntre(diaDe(ultimo), hoje) : null;
      const soLancamentos = !s.temMaquina && !s.temDiario;
      if (soLancamentos && (i < separados.length - 1 || (parado !== null && parado > DIAS_PARA_PARAR) || total >= alvo * (PCT_DE_CHEGOU / 100))) continue;
      servicos.push({
        tipoId,
        tipoNome: String(ultimo.tipo_atividade_nome || ""),
        servicoId: s.servicoId,
        servicosIds: s.servicosIds,
        ultimo,
        inicio: String(s.lancamentos[s.lancamentos.length - 1].data),
        lancamentos: s.lancamentos.length,
        total,
        alvo,
        pct: Math.round((total / alvo) * 100),
        ids: s.lancamentos.map((a) => String(a.id)),
      });
    }
  }
  return servicos.sort((x, y) => (x.ultimo.data < y.ultimo.data ? 1 : -1));
};

/**
 * O serviço em andamento de uma ETAPA do planejamento, ou `null` (nada lançado ou já concluído). Na etapa os dias entre
 * os lançamentos não separam: só a conclusão. A etapa `encerrada` (feita, ou de planejamento fechado) só continua
 * enquanto há máquina no serviço.
 * @param {any} etapa @param {LigacoesDosServicos} ligacoes @param {boolean} [encerrada] @returns {ServicoSeparado|null}
 */
export const servicoDaEtapa = (etapa, ligacoes, encerrada = false) => {
  const lancamentos = Array.isArray(etapa?.apontamentos) ? etapa.apontamentos : [];
  const ids = new Set(lancamentos.map((/** @type {any} */ a) => String(a.id)));
  const conclusoes = (ligacoes.conclusoes || []).filter((c) => ids.has(String(c.servico_id)));
  const abertos = separarServicos(lancamentos, { ...ligacoes, conclusoes }, Infinity).filter((s) => s.lancamentos.length);
  return abertos.find((s) => s.temMaquina) || (encerrada ? null : abertos[abertos.length - 1]) || null;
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

/**
 * O custo (R$) de um ano: o de cada lançada entra no ano da data dela; o que saiu pelo diário das máquinas
 * (`custo.diario_por_ano`, só no lançamento que é o serviço), no ano do registro do diário.
 * @param {any[]} lancadas @param {string} ano
 */
export const custoDoAnoDasLancadas = (lancadas, ano) => {
  const soma = lancadas.reduce((s, l) => {
    const doDiario = l?.custo?.diario_por_ano || {};
    const proprio = (Number(l?.custo?.total) || 0) - Object.values(doDiario).reduce((x, v) => x + (Number(v) || 0), 0);
    return s + (String(l?.data || "").startsWith(ano) ? proprio : 0) + (Number(doDiario[ano]) || 0);
  }, 0);
  return Math.round(soma * 100) / 100;
};

/** O operador da lançada (ou quem lançou); sem nenhum, "—". @param {any} item */
export const operadorDaLancada = (item) => item?.operador_nome || item?.apontamento?.operador_nome || item?.usuario_nome || "—";

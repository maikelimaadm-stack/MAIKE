import { hojeNoFuso } from "@/lib/diaCivil";
import { ultimoAvulsoDoPastoETipo, ultimoLancamentoDaEtapa } from "@/domain/atividades/lancarAtividadeLogica";

/**
 * ATIVIDADES-G1 (D-PROD-510) — quem monta o que o formulário de lançar recebe (a etapa, o processo, o último
 * lançamento). Funções puras: a tela e o fluxo reutilizável usam as mesmas.
 */

/**
 * O planejamento com o "hoje" da fazenda. D-PROD-567: `hoje` é o dia no fuso da fazenda (`useHojeDaFazenda`); sem ele,
 * o da lista do servidor; sem os dois, o do aparelho.
 * @param {any} processo @param {string|null} [hoje]
 */
export const comHoje = (processo, hoje = null) => ({ ...processo, hoje: hoje || processo?.hoje || hojeNoFuso(null) || "" });

/**
 * A etapa do formulário para um lançamento sem planejamento: não tem ordem nem terminou; pede produto, máquina e mão
 * de obra, menos o que o tipo diz que não pede (`pede_* === false`).
 * @param {{ nome: string, medido_em?: string, pede_produto?: boolean, pede_maquina?: boolean, pede_mao_de_obra?: boolean }} tipo
 */
export const etapaAvulsa = (tipo) => ({
  ordem: null,
  tipo_atividade_nome: tipo?.nome || "",
  pede_produto: tipo?.pede_produto !== false,
  pede_maquina: tipo?.pede_maquina !== false,
  pede_mao_de_obra: tipo?.pede_mao_de_obra !== false,
  medido_em: tipo?.medido_em || "HA",
  produtos_previstos: [],
});

/** Lançar uma etapa pendente do planejamento. @param {any} item (uma linha de `agruparEtapasPendentes`) @param {string|null} [hoje] o dia da fazenda */
export const lancamentoDoPlanejamento = (item, hoje = null) => ({
  tipo: "lancar",
  origem: "planejamento",
  chave: `lancar-${item.chave}`,
  processo: comHoje(item.processo, hoje),
  etapa: item.etapa,
  processoId: item.processo.id,
  etapaId: item.etapa.id,
  ultimo: ultimoLancamentoDaEtapa(item.etapa),
});

/**
 * Lançar sem planejamento: o tipo e, se veio de um pasto, o pasto (a tela abre em "Com áreas" com ele). D-PROD-561:
 * sem pasto, `onde` diz como a tela abre ("com_areas", sem pasto escolhido, ou "sem_areas", com o centro de custo).
 * `pastoFixo` (só com o pasto): o lançamento é daquele pasto e a tela o mostra no cartão da atividade, sem "Onde foi feita".
 * @param {{ area?: any, tipo: any, onde?: string, pastoFixo?: boolean }} escolha @param {any[]} avulsos @param {string|null} [hoje] o dia da fazenda (D-PROD-567)
 */
export const lancamentoSemPlanejamento = ({ area = null, tipo, onde = "com_areas", pastoFixo = false }, avulsos, hoje = null) => ({
  pastoFixo: Boolean(pastoFixo && area),
  tipo: "lancar",
  origem: "avulsa",
  chave: `avulsa-${area?.id ?? onde}-${tipo.id}-${Date.now()}`,
  processo: { area_nome: area?.nome || "", hoje: hoje || hojeNoFuso(null) || "", area_trabalhada_ha: null },
  etapa: etapaAvulsa(tipo),
  areaId: area ? String(area.id) : "",
  onde: area ? "com_areas" : onde,
  tipoId: String(tipo.id),
  ultimo: area ? ultimoAvulsoDoPastoETipo(avulsos, String(area.id), String(tipo.id)) : null,
});

/** Editar um lançamento da lista (planejamento ou sem planejamento). @param {any} item @param {any[]} tipos @param {string|null} [hoje] o dia da fazenda (D-PROD-567) */
export const lancamentoDeEdicao = (item, tipos, hoje = null) => {
  if (item.origem === "planejamento") {
    return {
      tipo: "editar",
      origem: "planejamento",
      chave: `editar-${item.chave}`,
      processo: comHoje(item.processo, hoje),
      etapa: item.etapa,
      apontamento: item.apontamento,
      processoId: item.processo.id,
      apontamentoId: item.id,
    };
  }
  const tipo = tipos.find((t) => String(t.id) === String(item.tipo_id)) ?? { nome: item.tipo_nome, medido_em: item.medido_em };
  return {
    tipo: "editar",
    origem: "avulsa",
    chave: `editar-${item.chave}`,
    processo: { area_nome: item.area_nome, hoje: hoje || hojeNoFuso(null) || "", area_trabalhada_ha: null },
    etapa: etapaAvulsa(tipo),
    apontamento: item.apontamento,
    apontamentoId: item.id,
    // D-PROD-561: o sem áreas abre com o centro de custo travado (não troca, como o pasto).
    onde: item.area_id ? "com_areas" : item.centro_custo_id ? "sem_areas" : "com_areas",
    centroCusto: item.centro_custo_id ? { id: String(item.centro_custo_id), nome: item.centro_custo_nome || "" } : null,
  };
};

// ─── o operador e o que cada máquina fez, no corpo do lançamento ─────────────

/** O texto em maiúsculas, ou "" sem texto. @param {unknown} v */
const maiusculo = (v) => String(v ?? "").trim().toUpperCase();

/**
 * O id do operador que vai ao servidor: só o de um funcionário do cadastro. A pessoa que está lançando aparece na
 * lista como "usuario:<id>" (ela não é um funcionário do cadastro) e o servidor recusa esse id: aí não vai operador.
 * @param {unknown} id
 */
const idDoOperador = (id) => {
  const texto = String(id ?? "").trim();
  return texto && !texto.startsWith("usuario:") ? texto : "";
};

/**
 * O operador responsável no corpo do lançamento: `operador_id` e `operador_nome` (em maiúsculas). Sem operador (ou
 * quando o operador é a própria pessoa que lança), nada. Na edição de um lançamento com operador `gravado`, vai
 * `operador_id: null`: para o servidor, o campo que não vem é "não mexer".
 * @param {{ id?: string|null, nome?: string|null }|null|undefined} operador @param {unknown} [gravado] o operador gravado
 * @returns {{ operador_id?: string|null, operador_nome?: string }}
 */
export const operadorDoLancamento = (operador, gravado = null) => {
  const id = idDoOperador(operador?.id);
  if (id) return { operador_id: id, operador_nome: maiusculo(operador?.nome) };
  return gravado ? { operador_id: null } : {};
};

/**
 * O particular de uma máquina no corpo do lançamento: quem operou, o serviço (quando é outro do grupo) e quanto ela
 * fez. Só vai o que foi preenchido; a área feita vai como foi digitada (o envio troca a vírgula pelo ponto).
 * @param {{ operador_id?: string, operador_nome?: string, servico_tipo_id?: string, servico_nome?: string, area_feita?: string }} m
 * @returns {{ operador_id?: string, operador_nome?: string, servico_tipo_id?: string, servico_nome?: string, area_feita?: string }}
 */
export const particularDaMaquina = (m) => ({
  ...(idDoOperador(m?.operador_id) ? { operador_id: idDoOperador(m?.operador_id), operador_nome: maiusculo(m?.operador_nome) } : {}),
  ...(m?.servico_tipo_id ? { servico_tipo_id: String(m.servico_tipo_id), servico_nome: maiusculo(m.servico_nome) } : {}),
  ...(String(m?.area_feita ?? "").trim() ? { area_feita: String(m.area_feita).trim() } : {}),
});

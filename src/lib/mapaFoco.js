import { t } from "@/lib/i18n";
/**
 * Abas do Mapa Geral (D-PROD-218, D-PROD-326, D-PROD-561, D-PROD-642): os segmentos da barra do topo escolhem o que o
 * mapa mostra e o que dá para fazer nele. Esta é a FONTE ÚNICA das regras de cada aba — camadas, filtros, cores,
 * ações, toque no mapa e resumo de baixo. O Mapa Geral pergunta aqui em vez de comparar a aba em vários lugares.
 *
 * - Lotes (padrão): o rebanho — lotes, alertas, manejos e mover lotes.
 * - Áreas (D-PROD-642, antes "Pastos", que a barra chamava de "Pontos"): o território — pastos, talhões, linhas e o
 *   editor de áreas e linhas; cores do uso da área, pastagem, ocupação, situação e forragem.
 * - Pontos (D-PROD-642): a infraestrutura — cochos, depósitos, bebedouros e pontos de referência; o editor de pontos.
 * - Tarefas: as tarefas no mapa; só aqui o toque longo abre uma tarefa nova.
 * - Atividades (D-PROD-561): a cor da última atividade de cada pasto e o lançamento de atividades.
 *
 * Ao trocar de aba, nada da aba anterior continua valendo (filtro, mover lote, toque longo). O Setor é o único filtro
 * geral: o mesmo em todas as abas e visível em todas (D-PROD-642). A aba não é salva: o mapa abre sempre em Lotes.
 * Puro: sem React, sem mapa, sem storage.
 */

/** @typedef {'lotes' | 'areas' | 'pontos' | 'tarefas' | 'atividades'} FocoMapa */
/** @typedef {{ lotes: boolean, suplementacao: boolean, tarefas: boolean, textoNoRotulo: boolean }} CamadasDoFoco */

/** @type {FocoMapa} */
export const FOCO_PADRAO = 'lotes';

/** Segmentos da barra do topo, na ordem da tela. */
export const FOCOS_MAPA = Object.freeze([
  Object.freeze({ id: /** @type {FocoMapa} */ ('lotes'), get rotulo() { return t("maps.lotes", "Lotes"); } }),
  Object.freeze({ id: /** @type {FocoMapa} */ ('areas'), get rotulo() { return t("maps.areas", "Áreas"); } }),
  Object.freeze({ id: /** @type {FocoMapa} */ ('pontos'), get rotulo() { return t("maps.pontos", "Pontos"); } }),
  Object.freeze({ id: /** @type {FocoMapa} */ ('tarefas'), get rotulo() { return t("maps.tarefas", "Tarefas"); } }),
  Object.freeze({ id: /** @type {FocoMapa} */ ('atividades'), get rotulo() { return t("maps.atividades", "Atividades"); } }),
]);

const IDS = Object.freeze(['lotes', 'areas', 'pontos', 'tarefas', 'atividades']);

/**
 * @param {unknown} valor
 * @returns {valor is FocoMapa}
 */
export const ehFocoMapa = (valor) => typeof valor === 'string' && IDS.includes(valor);

/**
 * O id antigo `pastos` (até a D-PROD-642) vale como Áreas.
 * @param {unknown} valor
 * @returns {unknown}
 */
const idAtual = (valor) => (valor === 'pastos' ? 'areas' : valor);

/**
 * Uma constante por aba: o mesmo objeto a cada chamada, para servir de dependência de efeito sem redesenhar o mapa
 * a cada render.
 *
 * @type {Readonly<Record<FocoMapa, Readonly<CamadasDoFoco>>>}
 */
const CAMADAS_POR_FOCO = Object.freeze({
  lotes: Object.freeze({ lotes: true, suplementacao: false, tarefas: false, textoNoRotulo: true }),
  areas: Object.freeze({ lotes: false, suplementacao: false, tarefas: false, textoNoRotulo: true }),
  pontos: Object.freeze({ lotes: false, suplementacao: true, tarefas: false, textoNoRotulo: false }),
  tarefas: Object.freeze({ lotes: false, suplementacao: false, tarefas: true, textoNoRotulo: false }),
  atividades: Object.freeze({ lotes: false, suplementacao: false, tarefas: false, textoNoRotulo: false }),
});

/**
 * Abas que a conta pode usar: Lotes sempre; Áreas com "Ver áreas"; Pontos com "Ver cochos" ou "Ver pontos de
 * referência"; Tarefas com o uso das tarefas no mapa (`podeUsarTarefasMapa`); Atividades com a tela Atividades
 * (Visualizar) e "Ver áreas" (a aba pinta os pastos).
 *
 * @param {{ visualizarAreas?: boolean, verPontos?: boolean, usarTarefas?: boolean, verAtividades?: boolean }} [permissoes]
 * @returns {FocoMapa[]}
 */
export function focosPermitidos({ visualizarAreas = false, verPontos = false, usarTarefas = false, verAtividades = false } = {}) {
  /** @type {FocoMapa[]} */
  const lista = [FOCO_PADRAO];
  if (visualizarAreas === true) lista.push('areas');
  if (verPontos === true) lista.push('pontos');
  if (usarTarefas === true) lista.push('tarefas');
  if (verAtividades === true && visualizarAreas === true) lista.push('atividades');
  return lista;
}

/**
 * Aba em vigor: a escolhida, enquanto a conta puder usá-la; senão Lotes.
 *
 * @param {unknown} foco
 * @param {readonly string[]} permitidos
 * @returns {FocoMapa}
 */
export function focoEmVigor(foco, permitidos) {
  const id = idAtual(foco);
  return ehFocoMapa(id) && permitidos.includes(id) ? id : FOCO_PADRAO;
}

/**
 * O que a aba deixa no mapa, sempre somado às camadas e permissões de hoje: `lotes` (marcadores de lote),
 * `suplementacao` (cochos e depósitos), `tarefas` (marcadores de tarefa) e `textoNoRotulo` (o texto embaixo do nome
 * da área — UA ou situação do pasto, conforme a cor). Aba desconhecida vale como Lotes.
 *
 * @param {unknown} foco
 * @returns {Readonly<CamadasDoFoco>}
 */
export function camadasDoFoco(foco) {
  const id = idAtual(foco);
  return CAMADAS_POR_FOCO[ehFocoMapa(id) ? id : FOCO_PADRAO];
}

/** @typedef {'areas' | 'nomes' | 'hectares' | 'pontos' | 'linhas' | 'lotes' | 'cochos' | 'depositos' | 'alertas' | 'localizacao' | 'tarefas'} CamadaDoPainel */
/** @typedef {{ camadas: readonly CamadaDoPainel[], filtrosDeArea: 'todos' | 'setor', filtrosDeLote: boolean, filtrosDeTarefa: boolean, filtrosDePonto: boolean, filtrosDeAtividade: boolean }} PainelDoFoco */

/**
 * O que o painel de filtros mostra em cada aba. `camadas` são os ids de `camadasDoMapa` ("Mostrar no mapa");
 * `filtrosDeArea` "todos" = setor, uso da área, pastagem e ocupação; "setor" = só o setor (o filtro geral, que
 * aparece em TODAS as abas, D-PROD-642); `filtrosDeLote` = os filtros dos lotes; `filtrosDeTarefa` = situação,
 * prioridade, responsável e prazo; `filtrosDePonto` = o tipo de ponto; `filtrosDeAtividade` (D-PROD-646) = grupo, tipo, operador, máquina,
 * período, situação e dias desde a última atividade. Um filtro que a aba não mostra também não
 * vale nela.
 *
 * @type {Readonly<Record<FocoMapa, Readonly<PainelDoFoco>>>}
 */
const PAINEL_POR_FOCO = Object.freeze({
  lotes: Object.freeze({
    camadas: Object.freeze(/** @type {CamadaDoPainel[]} */ (['areas', 'nomes', 'hectares', 'pontos', 'linhas', 'lotes', 'alertas', 'localizacao'])),
    filtrosDeArea: /** @type {'setor'} */ ('setor'),
    filtrosDeLote: true,
    filtrosDeTarefa: false,
    filtrosDePonto: false,
    filtrosDeAtividade: false,
  }),
  areas: Object.freeze({
    camadas: Object.freeze(/** @type {CamadaDoPainel[]} */ (['areas', 'nomes', 'hectares', 'pontos', 'linhas', 'localizacao'])),
    filtrosDeArea: /** @type {'todos'} */ ('todos'),
    filtrosDeLote: false,
    filtrosDeTarefa: false,
    filtrosDePonto: false,
    filtrosDeAtividade: false,
  }),
  pontos: Object.freeze({
    camadas: Object.freeze(/** @type {CamadaDoPainel[]} */ (['areas', 'nomes', 'pontos', 'linhas', 'cochos', 'depositos', 'localizacao'])),
    filtrosDeArea: /** @type {'setor'} */ ('setor'),
    filtrosDeLote: false,
    filtrosDeTarefa: false,
    filtrosDePonto: true,
    filtrosDeAtividade: false,
  }),
  tarefas: Object.freeze({
    camadas: Object.freeze(/** @type {CamadaDoPainel[]} */ (['areas', 'nomes', 'linhas', 'pontos', 'localizacao'])),
    filtrosDeArea: /** @type {'setor'} */ ('setor'),
    filtrosDeLote: false,
    filtrosDeTarefa: true,
    filtrosDePonto: false,
    filtrosDeAtividade: false,
  }),
  atividades: Object.freeze({
    camadas: Object.freeze(/** @type {CamadaDoPainel[]} */ (['areas', 'nomes', 'hectares', 'linhas', 'pontos', 'localizacao'])),
    filtrosDeArea: /** @type {'setor'} */ ('setor'),
    filtrosDeLote: false,
    filtrosDeTarefa: false,
    filtrosDePonto: false,
    filtrosDeAtividade: true,
  }),
});

/**
 * @param {unknown} foco
 * @returns {Readonly<PainelDoFoco>}
 */
export function painelDoFoco(foco) {
  const id = idAtual(foco);
  return PAINEL_POR_FOCO[ehFocoMapa(id) ? id : FOCO_PADRAO];
}

/**
 * @typedef {{
 *   editor: null | 'areas' | 'pontos',
 *   moverLotes: boolean,
 *   toqueLongoTarefa: boolean,
 *   toqueNaArea: 'detalhes' | 'atividades',
 *   forragemNaArea: boolean,
 *   atividadesNaArea: boolean,
 *   lancarAtividade: boolean,
 *   criarTarefa: boolean,
 *   cores: readonly string[] | 'atividade',
 *   resumo: 'rebanho' | 'areas' | 'pontos' | 'tarefas' | 'atividades',
 * }} AcoesDoFoco
 */

/**
 * D-PROD-642 — o que dá para FAZER em cada aba:
 * - `editor`: o "+" abre o editor do mapa só com as áreas e linhas (Áreas) ou só com os pontos (Pontos);
 * - `moverLotes`: arrastar ou pegar um lote por toque (só em Lotes; trocar de aba solta o lote pego);
 * - `toqueLongoTarefa`: segurar o dedo no mapa abre uma tarefa nova (só em Tarefas);
 * - `toqueNaArea`: o toque no pasto abre os detalhes da área ou, em Atividades, o que foi feito nele;
 * - `forragemNaArea`: a medição de forragem nos detalhes da área (só em Áreas);
 * - `atividadesNaArea`: o lançamento de atividades pelos detalhes da área (nunca: só pela aba Atividades);
 * - `lancarAtividade` / `criarTarefa`: o botão principal da aba;
 * - `cores`: as cores de área que a aba oferece (a primeira é a cor da própria área); `'atividade'` = a cor da
 *   última atividade, sem escolha; lista vazia = sem escolha de cor;
 * - `resumo`: o cartão de baixo.
 *
 * @type {Readonly<Record<FocoMapa, Readonly<AcoesDoFoco>>>}
 */
const ACOES_POR_FOCO = Object.freeze({
  lotes: Object.freeze({
    editor: null, moverLotes: true, toqueLongoTarefa: false, toqueNaArea: /** @type {'detalhes'} */ ('detalhes'),
    forragemNaArea: false, atividadesNaArea: false, lancarAtividade: false, criarTarefa: false,
    cores: Object.freeze(['padrao', 'categoria_gado', 'ocupacao', 'ua_ha', 'situacao_pasto']),
    resumo: /** @type {'rebanho'} */ ('rebanho'),
  }),
  areas: Object.freeze({
    editor: /** @type {'areas'} */ ('areas'), moverLotes: false, toqueLongoTarefa: false, toqueNaArea: /** @type {'detalhes'} */ ('detalhes'),
    forragemNaArea: true, atividadesNaArea: false, lancarAtividade: false, criarTarefa: false,
    cores: Object.freeze(['padrao', 'tipo_cultura', 'tipo_pastagem', 'aproveitamento', 'ocupacao', 'situacao_pasto', 'forragem']),
    resumo: /** @type {'areas'} */ ('areas'),
  }),
  pontos: Object.freeze({
    editor: /** @type {'pontos'} */ ('pontos'), moverLotes: false, toqueLongoTarefa: false, toqueNaArea: /** @type {'detalhes'} */ ('detalhes'),
    forragemNaArea: false, atividadesNaArea: false, lancarAtividade: false, criarTarefa: false,
    cores: Object.freeze([]),
    resumo: /** @type {'pontos'} */ ('pontos'),
  }),
  tarefas: Object.freeze({
    editor: null, moverLotes: false, toqueLongoTarefa: true, toqueNaArea: /** @type {'detalhes'} */ ('detalhes'),
    forragemNaArea: false, atividadesNaArea: false, lancarAtividade: false, criarTarefa: true,
    cores: Object.freeze([]),
    resumo: /** @type {'tarefas'} */ ('tarefas'),
  }),
  atividades: Object.freeze({
    editor: null, moverLotes: false, toqueLongoTarefa: false, toqueNaArea: /** @type {'atividades'} */ ('atividades'),
    forragemNaArea: false, atividadesNaArea: false, lancarAtividade: true, criarTarefa: false,
    cores: /** @type {'atividade'} */ ('atividade'),
    resumo: /** @type {'atividades'} */ ('atividades'),
  }),
});

/**
 * @param {unknown} foco
 * @returns {Readonly<AcoesDoFoco>}
 */
export function acoesDoFoco(foco) {
  const id = idAtual(foco);
  return ACOES_POR_FOCO[ehFocoMapa(id) ? id : FOCO_PADRAO];
}

/** Editor do mapa aberto pelo "+" de cada aba: os tipos de item que ele mostra e deixa mexer. */
const TIPOS_DO_EDITOR = Object.freeze({
  areas: Object.freeze(['area', 'linha']),
  pontos: Object.freeze(['ponto']),
});

/**
 * @param {unknown} foco
 * @returns {readonly string[] | null} null = o editor sem limite de tipo (régua ou pedido do Cadastro do Mapa)
 */
export function tiposDoEditor(foco) {
  const editor = acoesDoFoco(foco).editor;
  return editor ? TIPOS_DO_EDITOR[editor] : null;
}

/**
 * D-PROD-642 — a cor de área em vigor na aba: a escolhida para a aba quando ela está na lista da aba; senão a cor da
 * própria área ('padrao'). Lotes e Áreas guardam cada uma a sua escolha; Pontos e Tarefas não colorem; Atividades
 * pinta pela última atividade (quem pinta é o Mapa Geral) e não usa estas cores.
 *
 * @param {unknown} foco
 * @param {{ lotes?: string, areas?: string }} escolhas
 * @returns {string}
 */
export function coloracaoDoFoco(foco, escolhas) {
  const id = idAtual(foco);
  const cores = acoesDoFoco(id).cores;
  if (!Array.isArray(cores)) return 'padrao';
  const escolhida = id === 'areas' ? escolhas?.areas : id === 'lotes' ? escolhas?.lotes : undefined;
  return typeof escolhida === 'string' && cores.includes(escolhida) ? escolhida : 'padrao';
}

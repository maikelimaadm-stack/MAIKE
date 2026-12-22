/**
 * D-PROD-405 — a regra única do cadastro de pontos: um ponto e vários pontos (lote), no editor do Mapa Geral e no
 * Cadastro do Mapa. Antes o lote tinha regras próprias (`ModalCadastroLotePontos`, com o mapa do Google do site):
 * salvava só os pontos com nome e tipo e deixava os outros de fora sem avisar, não conferia os campos obrigatórios do
 * cocho, do depósito e do bebedouro, procurava o ícone na ordem trocada e, numa falha no meio, deixava os pontos já
 * gravados na lista (salvar de novo gravava em dobro).
 *
 * Aqui ficam, sem React e sem servidor:
 *  - `dadosDoPonto`: os dados de um ponto como o formulário os grava (o que não é do tipo vai vazio);
 *  - `conferirPonto`: os campos obrigatórios de cada tipo (as mesmas mensagens do formulário);
 *  - `areaQueContem` e `depositoPerto`: o pasto em que o ponto caiu e o depósito a até 20 m dele;
 *  - `novoItemDoLote`: o ponto marcado no mapa (herda o tipo e os dados do anterior, como sempre foi);
 *  - `aplicarTipoATodos` e `proximoNumero`: um tipo para todos, com nomes e siglas em sequência;
 *  - `conferirLote`: o que falta em cada ponto antes de gravar (nada é deixado de fora em silêncio);
 *  - `montarGravacao`: os corpos do ponto, do bebedouro e do cocho/depósito (os de `payloadsPontoMapa`).
 * A gravação (com o desfazer numa falha) é do `pontosEmLoteService`.
 */
import { parseVertices } from "@/lib/geografia/coords.js";
import { comprimentoMetros } from "@/lib/geografia/medidas.js";
import { categoriaSuplementacaoDoTipo, normalizarLigacao, tipoEhBebedouro } from "./ligacaoPontoReferencia";
import { montarPayloadBebedouro, montarPayloadSuplementacao } from "./payloadsPontoMapa";
import { t } from "@/lib/i18n";

// O pedido do "Cadastrar em lote" pelo endereço do Mapa Geral (`MapaGeral?editor=pontos-lote`) mora com os outros
// pedidos do Cadastro do Mapa ao editor, em `pedidoDoEditor` (D-PROD-408).

/** O depósito sugerido para o ponto fica a até esta distância dele (metros). */
export const DEPOSITO_PERTO_METROS = 20;
/** A sigla do ponto tem no máximo 10 letras (o campo do formulário). */
export const SIGLA_MAXIMO = 10;
/** As leituras que mudam depois de gravar pontos (as mesmas do formulário de um ponto). */
/** @type {string[]} */
export const CHAVES_DOS_PONTOS_GRAVADOS = [
  "pontos",
  "pontos-suplementacao-form",
  "pontos-referencia-form",
  "mapa-pontos",
  "mapa-pontos-supl",
  "pontos-suplementacao",
  "bebedouros",
  "bebedouros-form",
  "locais-estoque",
  "saldo-deposito",
  "historico-deposito",
  "movimentacoes-deposito-detalhe",
  "mapa-estoque-lotes",
  "movimentacoes",
];

/** Os campos de um ponto vazio (o formulário começa daqui). */
export const pontoVazio = () => ({
  nome: "",
  sigla: "",
  tipo: "",
  configuracao_icone_id: "",
  observacoes: "",
  produto_padrao: "",
  capacidade_cocho_kg: "",
  setor_id: "",
  area_vinculada_id: "",
  area_vinculada_ids: /** @type {string[]} */ ([]),
  deposito_origem_id: "",
  metragem_cocho_m: "",
  cobertura_cocho: "",
  consumo_ideal_por_cabeca_kg: "",
  limite_minimo_consumo: "",
  limite_maximo_consumo: "",
  dias_alerta_reposicao: "3",
  estoque_minimo_kg: "",
  alerta_sem_lancamento_dias: "10",
  tipo_bebedouro: "Bebedouro australiano",
  capacidade_agua_litros: "",
  origem_agua: "Poço",
  dias_limpeza_personalizado: "30",
  dias_inspecao_personalizado: "7",
});

/** @param {unknown} tipo */
const tipoDe = (tipo) => {
  const categoria = categoriaSuplementacaoDoTipo(tipo);
  return { ehCocho: categoria === "COCHO", ehDeposito: categoria === "DEPOSITO", ehBebedouro: tipoEhBebedouro(tipo), categoria };
};

/** @param {unknown} v */
const maiusculas = (v) => String(v ?? "").toUpperCase();

/**
 * Os dados do ponto como são gravados: nome e sigla em maiúsculas, a categoria (cocho/depósito) pelo tipo e só os
 * campos do tipo (o resto vai vazio). Um ponto e o lote passam por aqui.
 * @param {any} f os valores do formulário (ou do ponto do lote)
 */
export function dadosDoPonto(f) {
  const { ehCocho, ehDeposito, ehBebedouro, categoria } = tipoDe(f?.tipo);
  const areas = Array.isArray(f?.area_vinculada_ids) ? f.area_vinculada_ids : [];
  return {
    nome: maiusculas(f?.nome).trim(),
    sigla: maiusculas(f?.sigla).trim(),
    tipo: f?.tipo || "",
    configuracao_icone_id: f?.configuracao_icone_id || "",
    observacoes: f?.observacoes ? maiusculas(f.observacoes) : "",
    setor_id: f?.setor_id || "",
    produto_padrao: ehCocho ? f?.produto_padrao || "" : null,
    capacidade_cocho_kg: f?.capacidade_cocho_kg ?? "",
    area_vinculada_id: ehCocho || ehBebedouro ? areas[0] || "" : null,
    area_vinculada_ids: ehCocho || ehBebedouro ? areas : [],
    deposito_origem_id: ehCocho ? f?.deposito_origem_id || "" : null,
    metragem_cocho_m: ehCocho ? f?.metragem_cocho_m ?? "" : null,
    cobertura_cocho: ehCocho ? f?.cobertura_cocho || "" : null,
    consumo_ideal_por_cabeca_kg: ehCocho ? f?.consumo_ideal_por_cabeca_kg ?? "" : null,
    limite_minimo_consumo: ehCocho ? f?.limite_minimo_consumo ?? "" : null,
    limite_maximo_consumo: ehCocho ? f?.limite_maximo_consumo ?? "" : null,
    dias_alerta_reposicao: ehCocho ? f?.dias_alerta_reposicao ?? "3" : null,
    estoque_minimo_kg: ehDeposito ? f?.estoque_minimo_kg ?? "" : null,
    alerta_sem_lancamento_dias: ehCocho ? f?.alerta_sem_lancamento_dias ?? "10" : null,
    tipo_bebedouro: ehBebedouro ? f?.tipo_bebedouro || "Bebedouro australiano" : null,
    capacidade_agua_litros: ehBebedouro ? f?.capacidade_agua_litros ?? "" : null,
    origem_agua: ehBebedouro ? f?.origem_agua || "Poço" : null,
    dias_limpeza_personalizado: ehBebedouro ? f?.dias_limpeza_personalizado ?? "30" : null,
    dias_inspecao_personalizado: ehBebedouro ? f?.dias_inspecao_personalizado ?? "7" : null,
    tipo_categoria: categoria,
  };
}

/** @param {unknown} v */
const vazio = (v) => v === null || v === undefined || String(v).trim() === "";

/**
 * O primeiro campo obrigatório que falta, com a mesma frase do formulário; `null` quando está tudo certo.
 * @param {any} f os valores do formulário (ou do ponto do lote)
 * @param {{ temLugar?: boolean }} [o] `temLugar`: o ponto já tem o lugar no mapa
 * @returns {string | null}
 */
export function conferirPonto(f, { temLugar = true } = {}) {
  const { ehCocho, ehDeposito, ehBebedouro } = tipoDe(f?.tipo);
  const areas = Array.isArray(f?.area_vinculada_ids) ? f.area_vinculada_ids : [];
  if (vazio(f?.nome) || vazio(f?.tipo)) return t("livestock.preenchaONomeEOTipoDo", "Preencha o nome e o tipo do ponto.");
  if (!temLugar) return t("livestock.coordenadasNaoInformadas", "Coordenadas não informadas.");
  if ((ehCocho || ehDeposito || ehBebedouro) && vazio(f?.setor_id)) return t("livestock.selecioneOSetorDoPonto", "Selecione o setor do ponto.");
  if (ehCocho && !areas.length) return t("livestock.selecionePeloMenosUmaAreaDoCocho", "Selecione pelo menos uma área do cocho.");
  if (ehBebedouro && !areas.length) return t("livestock.selecionePeloMenosUmPastoDoBebedouro", "Selecione pelo menos um pasto do bebedouro.");
  if (ehBebedouro && vazio(f?.capacidade_agua_litros)) return t("livestock.informeACapacidadeDeAguaDoBebedouro", "Informe a capacidade de água do bebedouro.");
  if (ehCocho && vazio(f?.deposito_origem_id)) return t("livestock.selecioneODepositoVinculadoAoCocho", "Selecione o depósito vinculado ao cocho.");
  if (ehCocho && vazio(f?.capacidade_cocho_kg)) return t("livestock.informeOLimiteDoCochoEmKg", "Informe o limite do cocho em kg.");
  if (ehCocho && vazio(f?.metragem_cocho_m)) return t("livestock.informeAMetragemDoCocho", "Informe a metragem do cocho.");
  if (ehCocho && vazio(f?.cobertura_cocho)) return t("livestock.selecioneSeOCochoECobertoOu", "Selecione se o cocho é coberto ou não coberto.");
  if (ehDeposito && vazio(f?.capacidade_cocho_kg)) return t("livestock.informeOLimiteDoDepositoEmKg", "Informe o limite do depósito em kg.");
  if (ehDeposito && vazio(f?.estoque_minimo_kg)) return t("livestock.informeOEstoqueMinimoDoDepositoEm", "Informe o estoque mínimo do depósito em kg.");
  return null;
}

/**
 * O pasto em que o lugar caiu (o primeiro, pela ordem da lista), ou `null`. Lê as coordenadas gravadas nos dois
 * formatos (`[lat, lng]` e `{ lat, lng }`) sem trocar 0 por vazio.
 * @param {{ lat: number, lng: number } | null | undefined} lugar
 * @param {any[]} areas
 */
export function areaQueContem(lugar, areas) {
  if (!lugar || !Number.isFinite(lugar.lat) || !Number.isFinite(lugar.lng)) return null;
  for (const area of areas || []) {
    const anel = parseVertices(area?.coordenadas?.coords);
    if (anel.length < 3) continue;
    let dentro = false;
    for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
      const a = anel[i];
      const b = anel[j];
      const cruza = a.lng > lugar.lng !== b.lng > lugar.lng && lugar.lat < ((b.lat - a.lat) * (lugar.lng - a.lng)) / (b.lng - a.lng) + a.lat;
      if (cruza) dentro = !dentro;
    }
    if (dentro) return area;
  }
  return null;
}

/**
 * O depósito de suplementação mais perto do lugar, se estiver a até `limite` metros; senão "".
 * @param {{ lat: number, lng: number } | null | undefined} lugar
 * @param {any[]} depositos registros de suplementação com `categoria_ponto` DEPOSITO
 * @param {number} [limite]
 * @returns {string}
 */
export function depositoPerto(lugar, depositos, limite = DEPOSITO_PERTO_METROS) {
  if (!lugar || !Number.isFinite(lugar.lat) || !Number.isFinite(lugar.lng)) return "";
  let melhor = "";
  let menor = Infinity;
  for (const d of depositos || []) {
    if (normalizarLigacao(d?.categoria_ponto) !== "DEPOSITO") continue;
    const c = parseVertices([d?.coordenadas])[0];
    if (!c) continue;
    const m = comprimentoMetros([lugar, c]);
    if (m < menor) {
      menor = m;
      melhor = d.id;
    }
  }
  return menor <= limite ? String(melhor) : "";
}

/** O que o ponto novo do lote herda do anterior (o tipo e os dados do tipo, como o lote sempre fez). */
const HERDADOS = Object.freeze([
  "tipo",
  "tipo_categoria",
  "configuracao_icone_id",
  "observacoes",
  "produto_padrao",
  "capacidade_cocho_kg",
  "metragem_cocho_m",
  "cobertura_cocho",
  "consumo_ideal_por_cabeca_kg",
  "limite_minimo_consumo",
  "limite_maximo_consumo",
  "dias_alerta_reposicao",
  "estoque_minimo_kg",
  "alerta_sem_lancamento_dias",
  "tipo_bebedouro",
  "capacidade_agua_litros",
  "origem_agua",
  "dias_limpeza_personalizado",
  "dias_inspecao_personalizado",
]);

/**
 * Um ponto marcado no mapa, para o lote. Nome e sigla começam vazios; tipo e dados do tipo vêm do ponto anterior; o
 * setor e o pasto, do pasto em que ele caiu; o depósito de origem, do depósito a até 20 m.
 * @param {{ lugar: { lat: number, lng: number }, anterior?: any, areas?: any[], depositos?: any[], id: string, idDoPonto: string }} p
 */
export function novoItemDoLote({ lugar, anterior = null, areas = [], depositos = [], id, idDoPonto }) {
  const area = areaQueContem(lugar, areas);
  const deposito = depositoPerto(lugar, depositos);
  const item = { ...pontoVazio(), tempId: id, id_ponto: idDoPonto, coordenadas: { lat: lugar.lat, lng: lugar.lng }, tipo_categoria: /** @type {string | null} */ (null) };
  if (anterior) for (const k of HERDADOS) if (anterior[k] !== undefined) /** @type {any} */ (item)[k] = anterior[k];
  item.setor_id = area?.setor_id || "";
  item.area_vinculada_id = area?.id || "";
  item.area_vinculada_ids = area?.id ? [area.id] : [];
  item.deposito_origem_id = deposito;
  return item;
}

/** @param {unknown} s */
const escaparRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * O próximo número livre para nomes "BASE 1", "BASE 2"…: um a mais que o maior já usado (nos pontos que já existem).
 * @param {string} base @param {string[]} nomesExistentes
 */
export function proximoNumero(base, nomesExistentes) {
  const b = maiusculas(base).trim();
  if (!b) return 1;
  const padrao = new RegExp(`^${escaparRegex(b)}\\s*(\\d+)$`);
  let maior = 0;
  for (const nome of nomesExistentes || []) {
    const m = padrao.exec(maiusculas(nome).trim());
    if (m) maior = Math.max(maior, Number(m[1]));
  }
  return maior + 1;
}

/**
 * Os dados do tipo que valem para todos os pontos do lote (o "Para todos" do painel): os que não dependem do lugar.
 * O setor e os pastos vêm do pasto em que cada ponto caiu; o depósito do cocho, do depósito a até 20 m (e, se
 * escolhido no "Para todos", o mesmo para todos).
 * @param {unknown} tipo
 * @returns {string[]}
 */
export function dadosComunsDoTipo(tipo) {
  const { ehCocho, ehDeposito, ehBebedouro } = tipoDe(tipo);
  if (ehCocho) return ["deposito_origem_id", "produto_padrao", "capacidade_cocho_kg", "metragem_cocho_m", "cobertura_cocho"];
  if (ehDeposito) return ["capacidade_cocho_kg", "estoque_minimo_kg"];
  if (ehBebedouro) return ["tipo_bebedouro", "capacidade_agua_litros", "origem_agua", "dias_limpeza_personalizado", "dias_inspecao_personalizado"];
  return [];
}

/**
 * Um tipo para todos os pontos do lote e, com `nomeBase`, nomes em sequência ("BEBEDOURO 1", "BEBEDOURO 2"…), a partir
 * do próximo número livre entre os pontos que já existem. Com `siglaBase`, a sigla segue o mesmo número (até 10
 * letras). Sem tipo, o tipo de cada um fica; sem nome base, os nomes ficam. Com `dados`, os dados do tipo preenchidos
 * (os de `dadosComunsDoTipo`) vão para todos os pontos desse tipo; os vazios não apagam o que cada ponto já tem.
 * @param {any[]} itens
 * @param {{ tipo?: string, configuracao_icone_id?: string, nomeBase?: string, siglaBase?: string, nomesExistentes?: string[], dados?: Record<string, unknown> }} o
 */
export function aplicarTipoATodos(itens, { tipo = "", configuracao_icone_id = "", nomeBase = "", siglaBase = "", nomesExistentes = [], dados = {} }) {
  const base = maiusculas(nomeBase).trim();
  const sigla = maiusculas(siglaBase).trim();
  const inicio = proximoNumero(base, nomesExistentes);
  const comuns = tipo ? dadosComunsDoTipo(tipo).filter((k) => !vazio(dados?.[k])) : [];
  return (itens || []).map((item, i) => {
    const n = inicio + i;
    const novo = { ...item };
    if (tipo) {
      novo.tipo = tipo;
      novo.configuracao_icone_id = configuracao_icone_id || "";
      novo.tipo_categoria = categoriaSuplementacaoDoTipo(tipo);
      for (const k of comuns) novo[k] = String(dados[k]);
    }
    if (base) novo.nome = `${base} ${n}`;
    if (sigla) novo.sigla = `${sigla.slice(0, Math.max(1, SIGLA_MAXIMO - String(n).length))}${n}`;
    return novo;
  });
}

/**
 * O que falta em cada ponto do lote. Nenhum ponto fica de fora em silêncio: com uma pendência, o lote não grava.
 * @param {any[]} itens
 * @returns {{ ok: boolean, pendencias: Array<{ tempId: string, numero: number, nome: string, motivo: string }> }}
 */
export function conferirLote(itens) {
  const pendencias = [];
  (itens || []).forEach((item, i) => {
    const motivo = conferirPonto(item, { temLugar: Boolean(item?.coordenadas && Number.isFinite(item.coordenadas.lat) && Number.isFinite(item.coordenadas.lng)) });
    if (motivo) pendencias.push({ tempId: item.tempId, numero: i + 1, nome: item.nome || t("livestock.ponto", "Ponto {{i}}", { i: i + 1 }), motivo });
  });
  return { ok: (itens || []).length > 0 && pendencias.length === 0, pendencias };
}

/**
 * Os corpos da gravação de UM ponto novo: o ponto de referência; o bebedouro (pede o id do ponto criado); o cocho ou
 * o depósito (o depósito leva o local no mesmo POST: o servidor cria os dois juntos).
 * @param {any} f os valores do ponto (passam por `dadosDoPonto`)
 * @param {{ empresaId: string, areas?: any[], setores?: any[], iconesConfig?: any[], depositos?: any[], coordenadas: any, id?: string }} ctx
 */
export function montarGravacao(f, { empresaId, areas = [], setores = [], iconesConfig = [], depositos = [], coordenadas, id }) {
  const dados = dadosDoPonto(f);
  const icone =
    (iconesConfig || []).find((ic) => dados.configuracao_icone_id && ic.id === dados.configuracao_icone_id) ||
    (iconesConfig || []).find((ic) => normalizarLigacao(ic.categoria) === normalizarLigacao(dados.tipo)) ||
    null;
  const ponto = {
    ...(id ? { id } : {}),
    nome: dados.nome,
    sigla: dados.sigla,
    tipo: dados.tipo,
    configuracao_icone_id: dados.configuracao_icone_id || null,
    icone_url: icone?.icone_url || null,
    sub_icone_url: icone?.sub_icone_url || null,
    observacoes: dados.observacoes,
    empresa_id: empresaId,
    ativo: true,
    cor: icone?.cor_padrao || "#0066ff",
    coordenadas,
  };
  const bebedouro = tipoEhBebedouro(dados.tipo)
    ? (/** @type {string} */ pontoReferenciaId) => montarPayloadBebedouro({ data: dados, pontoReferenciaId, empresaId, areas, setores, coordenadas })
    : null;
  let suplementacao = null;
  if (dados.tipo_categoria) {
    const corpo = montarPayloadSuplementacao({
      data: dados,
      empresaId,
      areas,
      setores,
      depositoOrigem: (depositos || []).find((d) => d.id === dados.deposito_origem_id) || null,
      localEstoqueId: null,
      localEstoqueNome: null,
      coordenadas,
    });
    suplementacao = dados.tipo_categoria === "DEPOSITO"
      ? { ...corpo, local_estoque: { nome: dados.nome, descricao: `DEPÓSITO DE SUPLEMENTAÇÃO - ${dados.nome}` } }
      : corpo;
  }
  return { dados, ponto, bebedouro, suplementacao };
}

/**
 * A frase de uma falha na gravação de um ponto novo.
 * @param {unknown} erro @param {{ nome?: string, desfeito: boolean, salvosAntes?: number }} o
 */
export function mensagemDaFalha(erro, { nome = "", desfeito, salvosAntes = 0 }) {
  const motivo = /** @type {any} */ (erro)?.message ? `${/** @type {any} */ (erro).message} ` : "";
  const quem = nome ? t("livestock.oPonto2", "O ponto \"{{nome}}\"", { nome }) : "O ponto";
  const salvos = salvosAntes > 0 ? t("livestock.osPontosAnterioresDoLoteForamSalvos", { one: " O ponto anterior do lote foi salvo e saiu da lista.", other: " Os {{count}} pontos anteriores do lote foram salvos e saiu da lista." }, { count: salvosAntes }) : "";
  return desfeito
    ? t("livestock.naoFoiCadastrado", "{{motivo}}{{quem}} não foi cadastrado.{{salvos}}", { motivo, quem, salvos })
    : (nome ? t("livestock.oCadastroDoPontoFicouIncompletoConfira", "{{motivo}}O cadastro do ponto \"{{nome}}\" ficou incompleto; confira a lista de pontos antes de tentar de novo.{{salvos}}", { motivo, nome, salvos }) : t("livestock.oCadastroDoPontoFicouIncompletoConfira2", "{{motivo}}O cadastro do ponto ficou incompleto; confira a lista de pontos antes de tentar de novo.{{salvos}}", { motivo, salvos }));
}

import { t } from "@/lib/i18n";
/**
 * D-PROD-470 — lista de capins com os números da Embrapa, num módulo puro (sem React, sem rede).
 *
 * Serve para o cadastro da cultura ficar simples: a pessoa escolhe o capim e o resto se preenche (nome, espécie,
 * cultivar, alturas de entrada e saída, dias de descanso, densidade e o crescimento das 3 situações). Tudo fica à vista
 * no cadastro: é o pré-cadastro da fazenda, que ela edita para calibrar (D-PROD-490).
 *
 * Cada capim tem:
 *  - `densidade`: kg MS/ha por cm de altura (Embrapa; nos Panicum de touceira alta, massa antes do pastejo ÷ altura);
 *  - `verde`, `medio`, `seco`: crescimento (kg MS/ha/dia) com o capim verde (águas), mais ou menos (transição) e seco,
 *    com adubação leve (cerca de 50 kg N/ha/ano). O verde é a média das águas da curva da Embrapa para o capim; o mais
 *    ou menos, a média dos meses de transição; o seco, a média da seca (capins que aguentam a seca ficam mais altos).
 *    Os mesmos números da lista de referência do servidor (`culturaService.js`);
 *  - `entrada`/`saida`: alturas da régua de manejo da Embrapa (cm); `descanso`: dias de descanso nas águas.
 *
 * Fontes (Embrapa): Régua de manejo de pastagens (CT 135, 2017); lançamentos das cultivares (BRS Piatã, Paiaguás,
 * Ipyporã, Zuri, Quênia, Tamani, Tupi, Carinás); ensaios de pastejo de Campo Grande (MS) e Planaltina (DF);
 * Circular Técnica 113 (Panicum); Circular Técnica 46 (andropógon); Boletim 36 da Embrapa Cerrados (Tifton 85).
 * Um campo `null` quer dizer que a Embrapa não traz o número: o cadastro deixa o campo vazio.
 */

/** @typedef {{ id: string, familia: string, rotulo: string, nome: string, especie: string, cultivar: string,
 *   padrao: RegExp, densidade: number, verde: number, medio: number, seco: number, entrada: number|null,
 *   saida: number|null, descanso: number|null }} Capim */

export const FAMILIAS_CAPIM = Object.freeze(['Braquiárias', 'Panicum (colonião)', 'Cynodon (grama)', 'Outros']);

/** @param {Capim} c @returns {Readonly<Capim>} */
const capim = (c) => Object.freeze(c);

/** Ordem importa: o primeiro que casar com o texto da cultura vale (Carinás antes de decumbens, Tupi antes de humidícola). */
export const CAPINS = Object.freeze([
  capim({ id: 'marandu', familia: 'Braquiárias', get rotulo() { return t("livestock.maranduBraquiarao", "Marandu (braquiarão)"); }, nome: 'BRAQUIÁRIA MARANDU', especie: 'Urochloa brizantha', cultivar: 'Marandu', padrao: /marandu|braquiarao/, densidade: 145, verde: 51, medio: 35, seco: 8, entrada: 35, saida: 20, descanso: 28 }),
  capim({ id: 'xaraes', familia: 'Braquiárias', get rotulo() { return t("livestock.xaraesMg5", "Xaraés (MG-5)"); }, nome: 'BRAQUIÁRIA XARAÉS', especie: 'Urochloa brizantha', cultivar: 'Xaraés', padrao: /xaraes|\bmg-?5\b/, densidade: 150, verde: 72, medio: 50, seco: 11, entrada: 40, saida: 20, descanso: 28 }),
  capim({ id: 'piata', familia: 'Braquiárias', get rotulo() { return t("livestock.brsPiata", "BRS Piatã"); }, nome: 'BRAQUIÁRIA PIATÃ', especie: 'Urochloa brizantha', cultivar: 'BRS Piatã', padrao: /piata/, densidade: 120, verde: 55, medio: 38, seco: 8, entrada: 40, saida: 20, descanso: 28 }),
  capim({ id: 'paiaguas', familia: 'Braquiárias', get rotulo() { return t("livestock.brsPaiaguas", "BRS Paiaguás"); }, nome: 'BRAQUIÁRIA PAIAGUÁS', especie: 'Urochloa brizantha', cultivar: 'BRS Paiaguás', padrao: /paiaguas/, densidade: 110, verde: 57, medio: 39, seco: 17, entrada: 35, saida: 20, descanso: 28 }),
  capim({ id: 'ipypora', familia: 'Braquiárias', get rotulo() { return t("livestock.brsIpypora", "BRS Ipyporã"); }, nome: 'BRAQUIÁRIA IPYPORÃ', especie: 'Urochloa híbrida', cultivar: 'BRS Ipyporã', padrao: /ipypora/, densidade: 125, verde: 48, medio: 33, seco: 12, entrada: 35, saida: 20, descanso: 28 }),
  capim({ id: 'carinas', familia: 'Braquiárias', get rotulo() { return t("livestock.brsCarinasDecumbens", "BRS Carinás (decumbens)"); }, nome: 'DECUMBENS CARINÁS', especie: 'Urochloa decumbens', cultivar: 'BRS Carinás', padrao: /carinas/, densidade: 130, verde: 53, medio: 37, seco: 8, entrada: 30, saida: 15, descanso: 28 }),
  capim({ id: 'basilisk', familia: 'Braquiárias', get rotulo() { return t("livestock.decumbensBasilisk", "Decumbens (Basilisk)"); }, nome: 'DECUMBENS BASILISK', especie: 'Urochloa decumbens', cultivar: 'Basilisk', padrao: /basilisk|decumbens/, densidade: 130, verde: 48, medio: 33, seco: 8, entrada: 30, saida: 15, descanso: 28 }),
  capim({ id: 'tupi', familia: 'Braquiárias', get rotulo() { return t("livestock.brsTupiHumidicola", "BRS Tupi (humidícola)"); }, nome: 'HUMIDÍCOLA TUPI', especie: 'Urochloa humidicola', cultivar: 'BRS Tupi', padrao: /\btupi\b/, densidade: 150, verde: 53, medio: 37, seco: 16, entrada: 20, saida: 10, descanso: 28 }),
  capim({ id: 'humidicola', familia: 'Braquiárias', get rotulo() { return t("livestock.humidicolaComum", "Humidícola (comum)"); }, nome: 'HUMIDÍCOLA', especie: 'Urochloa humidicola', cultivar: 'Comum', padrao: /humidicola|quicuio/, densidade: 150, verde: 38, medio: 26, seco: 22, entrada: 20, saida: 10, descanso: 28 }),
  capim({ id: 'mombaca', familia: 'Panicum (colonião)', get rotulo() { return t("livestock.mombaca", "Mombaça"); }, nome: 'MOMBAÇA', especie: 'Megathyrsus maximus', cultivar: 'Mombaça', padrao: /mombaca/, densidade: 60, verde: 57, medio: 39, seco: 9, entrada: 85, saida: 45, descanso: 25 }),
  capim({ id: 'zuri', familia: 'Panicum (colonião)', get rotulo() { return t("livestock.brsZuri", "BRS Zuri"); }, nome: 'ZURI', especie: 'Megathyrsus maximus', cultivar: 'BRS Zuri', padrao: /\bzuri\b/, densidade: 60, verde: 58, medio: 40, seco: 9, entrada: 80, saida: 40, descanso: 25 }),
  capim({ id: 'tanzania', familia: 'Panicum (colonião)', get rotulo() { return t("livestock.tanzania", "Tanzânia"); }, nome: 'TANZÂNIA', especie: 'Megathyrsus maximus', cultivar: 'Tanzânia', padrao: /tanzania/, densidade: 60, verde: 48, medio: 33, seco: 8, entrada: 70, saida: 35, descanso: 25 }),
  capim({ id: 'quenia', familia: 'Panicum (colonião)', get rotulo() { return t("livestock.brsQuenia", "BRS Quênia"); }, nome: 'QUÊNIA', especie: 'Megathyrsus maximus', cultivar: 'BRS Quênia', padrao: /quenia/, densidade: 55, verde: 58, medio: 40, seco: 9, entrada: 65, saida: 35, descanso: 25 }),
  capim({ id: 'massai', familia: 'Panicum (colonião)', get rotulo() { return t("livestock.massai", "Massai"); }, nome: 'MASSAI', especie: 'Megathyrsus maximus', cultivar: 'Massai', padrao: /massai/, densidade: 80, verde: 48, medio: 33, seco: 8, entrada: 55, saida: 30, descanso: 21 }),
  capim({ id: 'tamani', familia: 'Panicum (colonião)', get rotulo() { return t("livestock.brsTamani", "BRS Tamani"); }, nome: 'TAMANI', especie: 'Megathyrsus maximus', cultivar: 'BRS Tamani', padrao: /tamani/, densidade: 80, verde: 41, medio: 28, seco: 6, entrada: 50, saida: 25, descanso: 21 }),
  capim({ id: 'tifton85', familia: 'Cynodon (grama)', get rotulo() { return t("livestock.tifton85", "Tifton 85"); }, nome: 'TIFTON 85', especie: 'Cynodon spp.', cultivar: 'Tifton 85', padrao: /tifton/, densidade: 150, verde: 66, medio: 46, seco: 10, entrada: 25, saida: 10, descanso: 28 }),
  capim({ id: 'jiggs', familia: 'Cynodon (grama)', get rotulo() { return t("livestock.jiggs", "Jiggs"); }, nome: 'JIGGS', especie: 'Cynodon dactylon', cultivar: 'Jiggs', padrao: /jiggs/, densidade: 112, verde: 66, medio: 46, seco: 10, entrada: 25, saida: 10, descanso: 28 }),
  capim({ id: 'coastcross', familia: 'Cynodon (grama)', get rotulo() { return t("livestock.coastcross", "Coastcross"); }, nome: 'COASTCROSS', especie: 'Cynodon dactylon', cultivar: 'Coastcross', padrao: /coast/, densidade: 150, verde: 66, medio: 46, seco: 10, entrada: null, saida: null, descanso: 24 }),
  capim({ id: 'andropogon', familia: 'Outros', get rotulo() { return t("livestock.andropogonPlanaltina", "Andropógon (Planaltina)"); }, nome: 'ANDROPÓGON', especie: 'Andropogon gayanus', cultivar: 'Planaltina', padrao: /andropogon|planaltina/, densidade: 60, verde: 33, medio: 23, seco: 9, entrada: 55, saida: 25, descanso: null }),
]);

/** @param {unknown} v */
const semAcento = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** O capim da lista com esse id. @param {unknown} id @returns {Readonly<Capim>|null} */
export const capimPorId = (id) => CAPINS.find((c) => c.id === id) ?? null;

/**
 * O capim da lista que casa com a espécie, a cultivar e o nome da cultura; nenhum → null.
 * @param {any} cultura @returns {Readonly<Capim>|null}
 */
export const capimDaCultura = (cultura) => {
  const texto = semAcento(`${cultura?.especie ?? ''} ${cultura?.cultivar ?? ''} ${cultura?.nome ?? ''}`);
  if (!texto.trim()) return null;
  return CAPINS.find((c) => c.padrao.test(texto)) ?? null;
};

/** Campos do cadastro que o capim preenche, com o valor do capim (texto, como no formulário). */
export const CAMPOS_DO_CAPIM = Object.freeze([
  'nome', 'especie', 'cultivar', 'altura_entrada_cm', 'altura_saida_cm', 'dias_descanso',
  'kg_ms_por_cm', 'crescimento_aguas', 'crescimento_transicao', 'crescimento_seca',
]);

/** @param {Readonly<Capim>|null} c @param {string} campo @returns {string} */
const valorDoCapim = (c, campo) => {
  if (!c) return '';
  /** @type {Record<string, unknown>} */
  const v = {
    nome: c.nome, especie: c.especie, cultivar: c.cultivar, altura_entrada_cm: c.entrada, altura_saida_cm: c.saida, dias_descanso: c.descanso,
    kg_ms_por_cm: c.densidade, crescimento_aguas: c.verde, crescimento_transicao: c.medio, crescimento_seca: c.seco,
  };
  return v[campo] === null || v[campo] === undefined ? '' : String(v[campo]);
};

/**
 * Preenche o formulário com o capim escolhido. Só troca o campo vazio ou que ainda tem o valor do capim anterior:
 * o que a pessoa digitou fica. Também marca o tipo como PASTAGEM quando vazio.
 * @template {Record<string, any>} T
 * @param {T} form @param {Readonly<Capim>|null} novo @param {Readonly<Capim>|null} [anterior]
 * @returns {T}
 */
export const preencherComCapim = (form, novo, anterior = null) => {
  if (!novo) return form;
  /** @type {Record<string, any>} */
  const saida = { ...form };
  for (const campo of CAMPOS_DO_CAPIM) {
    const atual = String(form?.[campo] ?? '').trim();
    const doAnterior = valorDoCapim(anterior, campo);
    if (atual === '' || (doAnterior !== '' && atual.toUpperCase() === doAnterior.toUpperCase())) saida[campo] = valorDoCapim(novo, campo);
  }
  if (!String(form?.tipo ?? '').trim()) saida.tipo = 'PASTAGEM';
  return /** @type {T} */ (saida);
};

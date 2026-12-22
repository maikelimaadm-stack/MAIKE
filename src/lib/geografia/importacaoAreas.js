/**
 * Leitura de contornos de área em KML e GeoJSON (D-PROD-90) — regra pura.
 *
 * Entrada: nome do arquivo (ou `null` para texto colado) e o texto. Saída: um
 * item por elemento do arquivo, já classificado:
 *
 *   area      Polygon de um só anel (ou MultiPolygon/MultiGeometry com UMA
 *             parte, convertido sem perda). Pode seguir para a conferência;
 *   ignorado  ponto ou linha — não é área e nunca vira ponto/linha aqui;
 *   invalido  algo que o cadastro não representa sem perder dado (buraco,
 *             várias partes, coordenada fora de WGS84, contorno que se cruza…).
 *             Nunca é gravado pela metade nem "só o primeiro anel".
 *
 * Contrato de coordenadas: GeoJSON/KML trazem `lng,lat`; o item devolve
 * `vertices: [{lat, lng}]` em anel ABERTO, e `toPersistedCoords` produz o
 * `[[lat, lng], ...]` gravado. 0 é coordenada válida: nada de `x || y`.
 *
 * Segurança: XML com DOCTYPE/ENTITY é recusado antes de ser lido; nenhuma
 * referência remota (NetworkLink, ícone, imagem) é seguida; texto do arquivo
 * vira só dado (nome, sigla), limpo e com tamanho limitado.
 */

import { isValidLatLng } from "./coords.js";
import { areaHectares, validatePolygonForSave } from "./medidas.js";
import { anelSeAutoIntersecta } from "./topologia.js";
import { numeroNaTela } from "../regional/formato.js";
import { t } from "../i18n/estado.js";

export const LIMITES_ARQUIVO = Object.freeze({
  /** Tamanho máximo do arquivo lido no navegador. */
  maxBytes: 10 * 1024 * 1024,
  /** Elementos (Placemark/Feature) lidos de um arquivo. */
  maxElementos: 500,
  /** Vértices por contorno (o servidor recusa acima disso). */
  maxVerticesPorArea: 5000,
});

export const EXTENSOES_ACEITAS = Object.freeze([".kml", ".geojson", ".json"]);

/** Diferença tolerada entre a área informada no arquivo e a calculada. */
const TOLERANCIA_DIVERGENCIA = Object.freeze({ relativa: 0.01, absolutaHa: 0.01 });

const CRS_WGS84 = new Set([
  "urn:ogc:def:crs:OGC:1.3:CRS84",
  "urn:ogc:def:crs:OGC::CRS84",
  "urn:ogc:def:crs:EPSG::4326",
  "EPSG:4326",
]);

const CHAVES_NOME = ["name", "Name", "NAME", "nome", "Nome", "NOME", "title", "Title", "titulo", "Titulo"];
const CHAVES_SIGLA = ["sigla", "Sigla", "SIGLA"];
const CHAVES_AREA_HA = ["area_hectares", "area_ha", "hectares", "Hectares", "area", "Area", "AREA"];

/** Texto do arquivo → dado de exibição: sem controle, espaços colapsados, limitado. */
export const textoDoArquivo = (valor, max = 255) => {
  if (typeof valor !== "string") return "";
  return valor
    // Caracteres de controle e invisíveis viram espaço: o nome é só exibição.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028\u2029\ufeff]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
};

const extensaoDe = (nome) => {
  const m = /\.[^.]+$/.exec(String(nome ?? "").toLowerCase());
  return m ? m[0] : "";
};

/**
 * Identifica o formato por extensão E conteúdo. Contradição é erro.
 * @param {string | null} nomeArquivo
 * @param {string} texto já sem BOM
 * @returns {{ formato: 'kml' | 'geojson' } | { erro: string }}
 */
export function detectarFormato(nomeArquivo, texto) {
  const pareceXml = texto.startsWith("<");
  const pareceJson = texto.startsWith("{") || texto.startsWith("[");
  if (nomeArquivo) {
    const ext = extensaoDe(nomeArquivo);
    if (ext === ".kmz") return { erro: t("maps.arquivoKmzECompactadoExtraiaOKml", "Arquivo KMZ é compactado. Extraia o .kml de dentro dele e envie o .kml.") };
    if (!EXTENSOES_ACEITAS.includes(ext)) {
      return { erro: t("maps.formatoNaoAceitoEnvieUmArquivoKml", "Formato não aceito. Envie um arquivo .kml, .geojson ou .json com GeoJSON.") };
    }
    if (ext === ".kml") {
      return pareceXml ? { formato: "kml" } : { erro: t("maps.oArquivoTemExtensaoKmlMasO", "O arquivo tem extensão .kml, mas o conteúdo não é XML/KML.") };
    }
    return pareceJson
      ? { formato: "geojson" }
      : { erro: t("maps.oArquivoTemExtensaoMasOConteudo", "O arquivo tem extensão {{ext}}, mas o conteúdo não é JSON.", { ext }) };
  }
  if (pareceXml) return { formato: "kml" };
  if (pareceJson) return { formato: "geojson" };
  return { erro: t("maps.conteudoNaoReconhecidoColeUmKmlOu", "Conteúdo não reconhecido. Cole um KML ou um GeoJSON.") };
}

/**
 * Normaliza o anel: tira o vértice de fechamento repetido e repetições em
 * sequência (não são vértices reais), e valida. Nunca descarta vértice
 * inválido em silêncio: qualquer um invalida o contorno inteiro.
 *
 * @param {{lat: number, lng: number}[]} brutos
 * @returns {{ ok: true, vertices: {lat: number, lng: number}[], hectares: number, avisos: string[] }
 *   | { ok: false, motivo: string }}
 */
export function normalizarAnel(brutos) {
  /** @type {string[]} */
  const avisos = [];
  for (let i = 0; i < brutos.length; i += 1) {
    const v = brutos[i];
    if (!isValidLatLng(v.lat, v.lng)) {
      const foraDaFaixa = Number.isFinite(v.lat) && Number.isFinite(v.lng);
      return {
        ok: false,
        motivo: foraDaFaixa
          ? t("maps.verticeForaDeLatitudeLongitudeWgs84O", "Vértice {{i}} fora de latitude/longitude WGS84 (o arquivo está em outra projeção?).", { i: i + 1 })
          : t("maps.verticeComCoordenadaInvalida", "Vértice {{i}} com coordenada inválida.", { i: i + 1 }),
      };
    }
  }
  const anel = [...brutos];
  if (anel.length >= 2 && anel[0].lat === anel[anel.length - 1].lat && anel[0].lng === anel[anel.length - 1].lng) {
    anel.pop();
  }
  /** @type {{lat: number, lng: number}[]} */
  const vertices = [];
  let repetidos = 0;
  for (const v of anel) {
    const ultimo = vertices[vertices.length - 1];
    if (ultimo && ultimo.lat === v.lat && ultimo.lng === v.lng) {
      repetidos += 1;
      continue;
    }
    vertices.push(v);
  }
  if (vertices.length >= 2) {
    const a = vertices[0];
    const z = vertices[vertices.length - 1];
    if (a.lat === z.lat && a.lng === z.lng) {
      vertices.pop();
      repetidos += 1;
    }
  }
  if (repetidos > 0) avisos.push(t("maps.verticeSRepetidoSEmSequenciaDesconsiderado", "{{repetidos}} vértice(s) repetido(s) em sequência desconsiderado(s).", { repetidos }));
  if (vertices.length > LIMITES_ARQUIVO.maxVerticesPorArea) {
    return { ok: false, motivo: t("maps.contornoComMaisDeVertices", "Contorno com mais de {{maxVerticesPorArea}} vértices.", { maxVerticesPorArea: LIMITES_ARQUIVO.maxVerticesPorArea }) };
  }
  // Contorno que se cruza é importado como está, com aviso (D-PROD-90 R2):
  // é o desenho do arquivo, e o proprietário decidiu não travar por isso.
  if (anelSeAutoIntersecta(vertices)) {
    avisos.push(t("maps.oContornoSeCruzaOuPassaDuas", "O contorno se cruza ou passa duas vezes pelo mesmo ponto; será importado como está no arquivo."));
  }
  const check = validatePolygonForSave(vertices);
  if (!check.ok) return { ok: false, motivo: check.reason || t("maps.contornoInvalido", "Contorno inválido.") };
  return { ok: true, vertices, hectares: areaHectares(vertices), avisos };
}

/** Área informada no arquivo (se houver) vs. calculada: aviso, nunca substituição. */
const avisoDeDivergencia = (informadaHa, calculadaHa) => {
  if (typeof informadaHa !== "number" || !Number.isFinite(informadaHa) || informadaHa <= 0) return null;
  const diff = Math.abs(informadaHa - calculadaHa);
  if (diff <= TOLERANCIA_DIVERGENCIA.absolutaHa || diff / calculadaHa <= TOLERANCIA_DIVERGENCIA.relativa) return null;
  const fmt = (n) => numeroNaTela(n, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return t("maps.oArquivoInformaHaOCalculoGeodesico", "O arquivo informa {{informadaHa}} ha; o cálculo geodésico do contorno dá {{calculadaHa}} ha (vale o cálculo).", { informadaHa: fmt(informadaHa), calculadaHa: fmt(calculadaHa) });
};

const primeiroTexto = (props, chaves, max) => {
  for (const k of chaves) {
    const t = textoDoArquivo(props?.[k], max);
    if (t) return t;
  }
  return "";
};

const RE_UUID = /^\{?[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}\}?$/i;
const NOMES_PADRAO_DE_APP = /^(pol[ií]gono sem t[ií]tulo|untitled( polygon| placemark)?|unnamed|sem t[ií]tulo|sem nome|placemark|polygon|pol[ií]gono|caminho sem t[ií]tulo)( \d+)?$/i;

/**
 * Nome que não é nome: código gerado pelo aplicativo (UUID, hash) ou o rótulo
 * padrão de quem não nomeou o polígono. Não serve como nome da área.
 */
export const pareceIdentificador = (texto) => {
  const t = String(texto ?? "").trim();
  if (!t) return true;
  return RE_UUID.test(t) || /^[0-9a-f]{16,}$/i.test(t) || NOMES_PADRAO_DE_APP.test(t);
};

/** Primeiro nome de verdade entre os candidatos, na ordem dada. */
const primeiroNome = (candidatos) => candidatos.map((c) => textoDoArquivo(c, 255)).find((t) => t && !pareceIdentificador(t)) ?? "";

const primeiroNumero = (props, chaves) => {
  for (const k of chaves) {
    const v = props?.[k];
    const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(",", ".")) : NaN;
    if (Number.isFinite(n)) return n;
  }
  return null;
};

/**
 * Monta o item a partir do anel lido.
 * @returns {object}
 */
const itemDeArea = (base, brutos, extras = {}) => {
  const anel = normalizarAnel(brutos);
  if ("motivo" in anel) return { ...base, situacao: "invalido", motivo: anel.motivo };
  const avisos = [...anel.avisos, ...(extras.avisos ?? [])];
  const divergencia = avisoDeDivergencia(extras.areaInformadaHa, anel.hectares);
  if (divergencia) avisos.push(divergencia);
  return {
    ...base,
    situacao: "area",
    vertices: anel.vertices,
    hectares: anel.hectares,
    avisos,
  };
};

// ─── GeoJSON ────────────────────────────────────────────────────────────────

const posicaoGeoJson = (pos) => {
  if (!Array.isArray(pos) || pos.length < 2) return { lat: NaN, lng: NaN };
  const [lng, lat] = pos;
  return { lat: typeof lat === "number" ? lat : NaN, lng: typeof lng === "number" ? lng : NaN };
};

const GEOMETRIAS_GEOJSON = new Set([
  "Point", "MultiPoint", "LineString", "MultiLineString", "Polygon", "MultiPolygon", "GeometryCollection",
]);

/** @param {unknown} json */
function itensDoGeoJson(json) {
  if (!json || typeof json !== "object" || Array.isArray(json)) {
    return { erro: t("maps.oJsonNaoEGeojsonEsperadoUm", "O JSON não é GeoJSON: esperado um objeto com \"type\".") };
  }
  const obj = /** @type {Record<string, any>} */ (json);
  const crsNome = obj.crs?.properties?.name;
  if (obj.crs && (typeof crsNome !== "string" || !CRS_WGS84.has(crsNome))) {
    return { erro: t("maps.sistemaDeCoordenadasCrsNaoSuportadoExporte", "Sistema de coordenadas (CRS) não suportado. Exporte o arquivo em WGS84 (EPSG:4326).") };
  }
  /** @type {any[]} */
  let features;
  if (obj.type === "FeatureCollection") {
    if (!Array.isArray(obj.features)) return { erro: t("maps.featurecollectionSemListaFeatures", "FeatureCollection sem lista \"features\".") };
    features = obj.features;
  } else if (obj.type === "Feature") {
    features = [obj];
  } else if (GEOMETRIAS_GEOJSON.has(obj.type)) {
    features = [{ type: "Feature", geometry: obj, properties: {} }];
  } else {
    return { erro: t("maps.oJsonNaoEGeojsonValidoType", "O JSON não é GeoJSON válido (\"type\" ausente ou desconhecido).") };
  }
  if (features.length > LIMITES_ARQUIVO.maxElementos) {
    return { erro: t("maps.oArquivoTemElementosOMaximoE2", "O arquivo tem {{nFeatures}} elementos; o máximo é {{maxElementos}}. Divida o arquivo.", { nFeatures: features.length, maxElementos: LIMITES_ARQUIVO.maxElementos }) };
  }

  const itens = features.map((feature, i) => {
    const props = feature && typeof feature === "object" && feature.properties && typeof feature.properties === "object"
      ? feature.properties
      : {};
    const base = {
      ref: `f${i + 1}`,
      origem: `Elemento ${i + 1}`,
      nomeNoArquivo: primeiroNome(CHAVES_NOME.map((k) => props?.[k])),
      siglaNoArquivo: primeiroTexto(props, CHAVES_SIGLA, 10),
      tipoGeometria: "",
    };
    if (!feature || feature.type !== "Feature") return { ...base, situacao: "invalido", motivo: t("maps.elementoNaoEUmFeatureGeojson", "Elemento não é um Feature GeoJSON.") };
    const g = feature.geometry;
    if (!g || typeof g !== "object") return { ...base, situacao: "invalido", motivo: t("maps.elementoSemGeometria", "Elemento sem geometria.") };
    base.tipoGeometria = String(g.type ?? "");
    const areaInformadaHa = primeiroNumero(props, CHAVES_AREA_HA);

    switch (g.type) {
      case "Point":
      case "MultiPoint":
      case "LineString":
      case "MultiLineString":
        return { ...base, situacao: "ignorado", motivo: t("maps.ignoradoNaoEAreaPontoOuLinha", "Ignorado: não é área (ponto ou linha).") };
      case "Polygon": {
        if (!Array.isArray(g.coordinates) || !Array.isArray(g.coordinates[0])) {
          return { ...base, situacao: "invalido", motivo: t("maps.polygonSemCoordenadas", "Polygon sem coordenadas.") };
        }
        if (g.coordinates.length > 1) {
          return { ...base, situacao: "invalido", motivo: t("maps.poligonoComBuracoInternoOCadastroNao", "Polígono com buraco interno: o cadastro não representa buracos.") };
        }
        return itemDeArea(base, g.coordinates[0].map(posicaoGeoJson), { areaInformadaHa });
      }
      case "MultiPolygon": {
        const partes = Array.isArray(g.coordinates) ? g.coordinates : [];
        if (partes.length !== 1) {
          return {
            ...base,
            situacao: "invalido",
            motivo: t("maps.multipolygonComPartesOCadastroGravaUma", "MultiPolygon com {{nPartes}} partes: o cadastro grava uma parte por área. Separe as partes no arquivo.", { nPartes: partes.length }),
          };
        }
        const aneis = Array.isArray(partes[0]) ? partes[0] : [];
        if (aneis.length !== 1) {
          return { ...base, situacao: "invalido", motivo: t("maps.poligonoComBuracoInternoOCadastroNao", "Polígono com buraco interno: o cadastro não representa buracos.") };
        }
        return itemDeArea(base, aneis[0].map(posicaoGeoJson), {
          areaInformadaHa,
          avisos: [t("maps.multipolygonDeUmaUnicaParte", "MultiPolygon de uma única parte, lido como polígono simples (sem perda).")],
        });
      }
      case "GeometryCollection":
        return { ...base, situacao: "invalido", motivo: t("maps.geometrycollectionNaoESuportadoSepareOsElementos", "GeometryCollection não é suportado: separe os elementos.") };
      default:
        return { ...base, situacao: "invalido", motivo: t("maps.tipoDeGeometriaDesconhecido", "Tipo de geometria desconhecido.") };
    }
  });
  return { itens };
}

// ─── KML ────────────────────────────────────────────────────────────────────

/** Descendentes por nome local, ignorando namespace (kml:, gx:, sem prefixo). */
const descendentes = (raiz, nomeLocal) =>
  Array.from(raiz.getElementsByTagName("*")).filter((el) => el.localName === nomeLocal);

const filhoDireto = (raiz, nomeLocal) =>
  Array.from(raiz.children ?? []).find((el) => el.localName === nomeLocal) ?? null;

/**
 * Campos do Placemark em <ExtendedData>: `<Data name="…"><value>` e
 * `<SchemaData><SimpleData name="…">`, como exportam QGIS, CAR/SIGEF e os
 * aplicativos de medição de campo.
 * @returns {Record<string, string>}
 */
const dadosEstendidos = (pm) => {
  /** @type {Record<string, string>} */
  const out = {};
  const ext = filhoDireto(pm, "ExtendedData");
  if (!ext) return out;
  for (const d of descendentes(ext, "Data")) {
    const chave = d.getAttribute("name");
    const valor = filhoDireto(d, "value");
    if (chave && valor && !(chave in out)) out[chave] = valor.textContent ?? "";
  }
  for (const d of descendentes(ext, "SimpleData")) {
    const chave = d.getAttribute("name");
    if (chave && !(chave in out)) out[chave] = d.textContent ?? "";
  }
  return out;
};

const normalizarChave = (k) => String(k).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Valores dos campos cuja chave (sem acento, caixa ou separador) está na lista, na ordem da lista. */
const valoresPorChave = (dados, chaves) => {
  const entradas = Object.entries(dados).map(([k, v]) => [normalizarChave(k), v]);
  return chaves
    .map(normalizarChave)
    .flatMap((p) => entradas.filter(([k, v]) => k === p && textoDoArquivo(v)).map(([, v]) => v));
};

const CHAVES_NOME_KML = [
  "nome", "name", "nome_area", "nome_pasto", "pasto", "piquete", "talhao", "invernada", "area_nome",
  "titulo", "title", "label", "rotulo", "descricao",
];

/** Texto curto e sem HTML da <description>; tabela ou texto longo não é nome. */
const descricaoComoNome = (pm) => {
  const bruto = filhoDireto(pm, "description")?.textContent ?? "";
  if (/<(table|tr|td|br|img|div|p)\b/i.test(bruto)) return "";
  const t = textoDoArquivo(bruto.replace(/<[^>]*>/g, " "), 255);
  return t.length <= 60 ? t : "";
};

/** Nome da pasta (<Folder>) quando ela guarda só este Placemark. */
const nomeDaPastaUnica = (pm) => {
  const pai = pm.parentElement;
  if (!pai || pai.localName !== "Folder") return "";
  if (descendentes(pai, "Placemark").length !== 1) return "";
  return filhoDireto(pai, "name")?.textContent ?? "";
};

/**
 * Nome da área no KML. <name> vale quando é um nome de verdade; quando falta
 * ou é um código do aplicativo (UUID, "Polígono sem título"), o nome vem dos
 * campos do <ExtendedData>, de uma <description> curta ou da pasta que guarda
 * só este Placemark. Sem nenhum, fica vazio e a conferência sugere um nome.
 */
const nomeDoPlacemark = (pm, dados) =>
  primeiroNome([
    filhoDireto(pm, "name")?.textContent ?? "",
    ...valoresPorChave(dados, CHAVES_NOME_KML),
    descricaoComoNome(pm),
    nomeDaPastaUnica(pm),
  ]);

/** "lng,lat[,alt] lng,lat[,alt] …" → vértices. Token malformado → null. */
const coordenadasKml = (texto) => {
  const tokens = String(texto ?? "").replace(/\s*,\s*/g, ",").trim().split(/\s+/).filter(Boolean);
  /** @type {{lat: number, lng: number}[]} */
  const out = [];
  for (const tok of tokens) {
    const partes = tok.split(",");
    if (partes.length < 2 || partes.length > 3) return null;
    const lng = Number(partes[0]);
    const lat = Number(partes[1]);
    if (partes[0] === "" || partes[1] === "" || !Number.isFinite(lng) || !Number.isFinite(lat)) return null;
    if (partes.length === 3 && partes[2] !== "" && !Number.isFinite(Number(partes[2]))) return null;
    out.push({ lat, lng });
  }
  return out;
};

/** @param {string} texto */
function itensDoKml(texto) {
  if (/<!DOCTYPE|<!ENTITY/i.test(texto)) {
    return { erro: t("maps.kmlRecusadoDeclaracoesDoctypeEntityNaoSao", "KML recusado: declarações DOCTYPE/ENTITY não são aceitas por segurança.") };
  }
  if (typeof DOMParser === "undefined") return { erro: t("maps.leituraDeKmlIndisponivelNesteNavegador", "Leitura de KML indisponível neste navegador.") };
  const doc = new DOMParser().parseFromString(texto, "application/xml");
  if (doc.getElementsByTagName("parsererror").length > 0) {
    return { erro: t("maps.kmlMalformadoOXmlNaoPodeSer", "KML malformado: o XML não pôde ser lido.") };
  }
  const raiz = doc.documentElement;
  if (!raiz || raiz.localName !== "kml") return { erro: t("maps.oXmlNaoEUmKmlElemento", "O XML não é um KML (elemento raiz <kml> ausente).") };

  const placemarks = descendentes(raiz, "Placemark");
  if (placemarks.length > LIMITES_ARQUIVO.maxElementos) {
    return { erro: t("maps.oArquivoTemElementosOMaximoE", "O arquivo tem {{nPlacemarks}} elementos; o máximo é {{maxElementos}}. Divida o arquivo.", { nPlacemarks: placemarks.length, maxElementos: LIMITES_ARQUIVO.maxElementos }) };
  }
  /** @type {string[]} */
  const avisosDoArquivo = [];
  if (descendentes(raiz, "NetworkLink").length > 0) {
    avisosDoArquivo.push(t("maps.oArquivoCitaConteudoRemotoNetworklinkEle", "O arquivo cita conteúdo remoto (NetworkLink); ele não foi baixado nem importado."));
  }

  const itens = placemarks.map((pm, i) => {
    const dados = dadosEstendidos(pm);
    const base = {
      ref: `f${i + 1}`,
      origem: `Placemark ${i + 1}`,
      nomeNoArquivo: nomeDoPlacemark(pm, dados),
      siglaNoArquivo: textoDoArquivo(valoresPorChave(dados, CHAVES_SIGLA)[0], 10),
      tipoGeometria: "",
    };
    const poligonos = descendentes(pm, "Polygon");
    const naoAreas = ["Point", "LineString", "LinearRing", "Track", "MultiTrack", "Model"]
      .flatMap((nome) => descendentes(pm, nome))
      // LinearRing dentro de Polygon é o próprio contorno, não um elemento à parte.
      .filter((el) => !poligonos.some((p) => p.contains(el)));

    if (poligonos.length === 0) {
      if (naoAreas.length > 0) {
        base.tipoGeometria = naoAreas[0].localName;
        return { ...base, situacao: "ignorado", motivo: t("maps.ignoradoNaoEAreaPontoOuLinha", "Ignorado: não é área (ponto ou linha).") };
      }
      return { ...base, situacao: "invalido", motivo: t("maps.placemarkSemGeometria", "Placemark sem geometria.") };
    }
    base.tipoGeometria = poligonos.length > 1 ? "MultiGeometry" : "Polygon";
    if (poligonos.length > 1) {
      return {
        ...base,
        situacao: "invalido",
        motivo: t("maps.multigeometryComPoligonosOCadastroGravaUm", "MultiGeometry com {{nPoligonos}} polígonos: o cadastro grava um polígono por área. Separe em Placemarks.", { nPoligonos: poligonos.length }),
      };
    }
    const poligono = poligonos[0];
    if (descendentes(poligono, "innerBoundaryIs").length > 0) {
      return { ...base, situacao: "invalido", motivo: t("maps.poligonoComBuracoInternoOCadastroNao", "Polígono com buraco interno: o cadastro não representa buracos.") };
    }
    const externo = descendentes(poligono, "outerBoundaryIs")[0];
    const coordEl = externo ? descendentes(externo, "coordinates")[0] : null;
    const vertices = coordEl ? coordenadasKml(coordEl.textContent) : null;
    if (!vertices) return { ...base, situacao: "invalido", motivo: t("maps.coordenadasDoPoligonoAusentesOuMalformadas", "Coordenadas do polígono ausentes ou malformadas.") };
    /** @type {string[]} */
    const avisos = [];
    if (naoAreas.length > 0) avisos.push(t("maps.elementosQueNaoSaoAreaNoMesmo", "Elementos que não são área no mesmo Placemark foram ignorados."));
    return itemDeArea(base, vertices, { avisos });
  });
  return { itens, avisosDoArquivo };
}

// ─── Entrada pública ────────────────────────────────────────────────────────

/**
 * @param {{ nomeArquivo: string | null, texto: string, tamanhoBytes?: number }} entrada
 * @returns {{ ok: false, erro: string } | {
 *   ok: true, formato: 'kml' | 'geojson', itens: any[], avisosDoArquivo: string[],
 *   contagem: { elementos: number, areas: number, ignorados: number, invalidos: number }
 * }}
 */
export function lerArquivoDeAreas({ nomeArquivo, texto, tamanhoBytes }) {
  if ((tamanhoBytes ?? texto.length) > LIMITES_ARQUIVO.maxBytes) {
    return { ok: false, erro: t("maps.arquivoMaiorQueMbDividaOArquivo", "Arquivo maior que {{maxBytes}} MB. Divida o arquivo.", { maxBytes: LIMITES_ARQUIVO.maxBytes / 1024 / 1024 }) };
  }
  const limpo = String(texto ?? "").replace(/^\uFEFF/, "").split("\u0000").join("").trim();
  if (!limpo) return { ok: false, erro: t("maps.arquivoVazio", "Arquivo vazio.") };
  const deteccao = detectarFormato(nomeArquivo, limpo);
  if ("erro" in deteccao) return { ok: false, erro: deteccao.erro };

  /** @type {any} */
  let lido;
  if (deteccao.formato === "kml") {
    lido = itensDoKml(limpo);
  } else {
    let json;
    try {
      json = JSON.parse(limpo);
    } catch {
      return { ok: false, erro: t("maps.jsonInvalidoOArquivoNaoPodeSer", "JSON inválido: o arquivo não pôde ser lido.") };
    }
    lido = itensDoGeoJson(json);
  }
  if (lido.erro) return { ok: false, erro: lido.erro };

  const itens = lido.itens;
  const contagem = {
    elementos: itens.length,
    areas: itens.filter((i) => i.situacao === "area").length,
    ignorados: itens.filter((i) => i.situacao === "ignorado").length,
    invalidos: itens.filter((i) => i.situacao === "invalido").length,
  };
  if (contagem.elementos === 0) return { ok: false, erro: t("maps.oArquivoNaoTemNenhumElementoPlacemark", "O arquivo não tem nenhum elemento (Placemark/Feature).") };
  return { ok: true, formato: deteccao.formato, itens, avisosDoArquivo: lido.avisosDoArquivo ?? [], contagem };
}

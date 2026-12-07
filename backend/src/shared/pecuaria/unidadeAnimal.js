/**
 * MAIKE-UA-FORRAGEM — Unidade Animal (UA) no servidor: CÓPIA das regras de `src/domain/pastagem/unidadeAnimal.js`
 * (a tela). O servidor usa esta cópia na ocupação das áreas e na validação; `backend/tests/uaForragem.test.mjs` compara
 * as duas, caso a caso.
 *
 * Como no app de referência, a UA é uma unidade de CONSUMO: 1 UA come 10 kg de matéria seca (MS) por dia
 * (76 MJ de energia metabolizável por dia ÷ 7,6 MJ por kg de MS). A fazenda escolhe como cada grupo vira UA:
 *
 *  - PESO (o padrão, quando a fazenda não escolheu): UA = peso vivo ÷ 450 kg — o mesmo número de antes.
 *  - CATEGORIA: UA por cabeça da Categoria de Manejo. Categoria sem valor usa a SUGESTÃO pelo nome e pela idade
 *    (a tabela de classes do app de referência, em UA: bezerro(a) ao pé 0,191 · desmama 0,439 · garrote, novilha
 *    ou boi 0,955 · vaca 1,26 · touro 1,91); sem sugestão, volta ao peso ÷ 450.
 *  - PERCENTUAL_PV: o grupo come X% do peso vivo em MS por dia; UA = peso × X% ÷ 10 kg MS (X padrão 2,5).
 *
 * Grupo sem como medir (sem peso no PESO e no PERCENTUAL_PV; sem categoria, sugestão nem peso no CATEGORIA) → null.
 */

/** 1 UA = 450 kg de peso vivo (modelo PESO). */
export const KG_POR_UA = 450;
/** 1 UA come 10 kg de MS por dia (76 MJ ÷ 7,6 MJ/kg MS). */
export const KG_MS_POR_UA_DIA = 10;

export const MODELOS_UA = Object.freeze(['PESO', 'CATEGORIA', 'PERCENTUAL_PV']);
export const MODELO_UA_PADRAO = 'PESO';
/** Consumo padrão do modelo PERCENTUAL_PV (% do peso vivo em MS por dia). */
export const PERCENTUAL_PV_PADRAO = 2.5;
export const PERCENTUAL_PV_MINIMO = 0.5;
export const PERCENTUAL_PV_MAXIMO = 5;
/** UA por cabeça aceita na categoria (DECIMAL(5,3) no banco). */
export const UA_CABECA_MINIMA = 0.01;
export const UA_CABECA_MAXIMA = 5;

export const ROTULO_MODELO_UA = Object.freeze({
  PESO: 'Por peso (peso vivo ÷ 450 kg)',
  CATEGORIA: 'Por categoria (UA por cabeça)',
  PERCENTUAL_PV: 'Por % do peso vivo (consumo)',
});

/** Classes da sugestão por categoria (UA por cabeça), na ordem da idade. */
export const CLASSES_UA = Object.freeze({
  BEZERRO: Object.freeze({ rotulo: 'Bezerro(a) ao pé da vaca', ua: 0.191 }),
  DESMAMA: Object.freeze({ rotulo: 'Desmama', ua: 0.439 }),
  SOBREANO: Object.freeze({ rotulo: 'Garrote, novilha ou boi', ua: 0.955 }),
  VACA: Object.freeze({ rotulo: 'Vaca', ua: 1.26 }),
  TOURO: Object.freeze({ rotulo: 'Touro', ua: 1.91 }),
});

/** @param {unknown} v @returns {number|null} */
const positivo = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** @param {unknown} v */
const semAcento = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Espécies em que a tabela de bovinos não vale (sem sugestão). Início de palavra: "bovinos" contém "ovin". */
const ESPECIES_SEM_SUGESTAO = /\b(ovin|caprin|equin|muar|asinin|suin|aves?\b)/;

/**
 * Classe da categoria pelo nome; sem pista no nome, pela idade (meses) e pelo sexo.
 * @param {any} categoria
 * @returns {keyof typeof CLASSES_UA | null}
 */
export const classeUaDaCategoria = (categoria) => {
  if (!categoria) return null;
  if (ESPECIES_SEM_SUGESTAO.test(semAcento(categoria.especie))) return null;
  const nome = ` ${semAcento(`${categoria.nome ?? ''} ${categoria.sigla ?? ''}`).replace(/[^a-z0-9]+/g, ' ')} `;
  if (/ touros? /.test(nome)) return 'TOURO';
  if (/ (vacas?|matriz(es)?|multiparas?|primiparas?) /.test(nome)) return 'VACA';
  if (/desmam/.test(nome)) return 'DESMAMA';
  if (/bezerr/.test(nome)) return 'BEZERRO';
  if (/ (garrot\w*|novilh\w*|bois?|sobreano\w*|tourinhos?|recria|engorda) /.test(nome)) return 'SOBREANO';
  const min = positivo(categoria.idade_minima_meses);
  const max = positivo(categoria.idade_maxima_meses);
  if (max !== null && max <= 7) return 'BEZERRO';
  if (max !== null && max <= 12) return 'DESMAMA';
  const femea = /^f/.test(semAcento(categoria.sexo));
  if (femea && min !== null && min >= 36) return 'VACA';
  if (min !== null || max !== null) return 'SOBREANO';
  return null;
};

/**
 * Sugestão de UA por cabeça para a categoria (null sem pista).
 * @param {any} categoria
 * @returns {{ classe: keyof typeof CLASSES_UA, rotulo: string, ua: number } | null}
 */
export const sugestaoUaDaCategoria = (categoria) => {
  const classe = classeUaDaCategoria(categoria);
  return classe ? { classe, rotulo: CLASSES_UA[classe].rotulo, ua: CLASSES_UA[classe].ua } : null;
};

/**
 * UA por cabeça que vale para a categoria no modelo CATEGORIA: a digitada ou, vazia, a sugestão.
 * @param {any} categoria
 * @returns {{ ua: number, origem: 'CATEGORIA'|'SUGESTAO' } | null}
 */
export const uaDaCategoria = (categoria) => {
  const digitada = positivo(categoria?.ua_cabeca);
  if (digitada !== null) return { ua: digitada, origem: 'CATEGORIA' };
  const sugestao = sugestaoUaDaCategoria(categoria);
  return sugestao ? { ua: sugestao.ua, origem: 'SUGESTAO' } : null;
};

/**
 * Regra de UA da fazenda.
 * @typedef {{ modelo: 'PESO'|'CATEGORIA'|'PERCENTUAL_PV', percentual_pv: number, categoriasPorId: Map<string, any> }} RegraUa
 */

/**
 * @param {any} [empresa] a empresa (fazenda), com `ua_modelo` e `ua_percentual_pv`
 * @param {any[]|Map<string, any>|null} [categorias] Categorias de Manejo (lista ou mapa por id)
 * @returns {RegraUa}
 */
export const regraDeUa = (empresa = null, categorias = null) => {
  const modelo = MODELOS_UA.includes(empresa?.ua_modelo) ? empresa.ua_modelo : MODELO_UA_PADRAO;
  const pct = positivo(empresa?.ua_percentual_pv);
  /** @type {Map<string, any>} */
  let categoriasPorId;
  if (categorias instanceof Map) categoriasPorId = categorias;
  else {
    categoriasPorId = new Map();
    for (const c of Array.isArray(categorias) ? categorias : []) if (c?.id) categoriasPorId.set(String(c.id), c);
  }
  return { modelo, percentual_pv: pct ?? PERCENTUAL_PV_PADRAO, categoriasPorId };
};

/** A regra de antes (1 UA = 450 kg), para quem não tem a fazenda. */
export const REGRA_UA_PESO = Object.freeze(regraDeUa());

/**
 * UA de UMA cabeça.
 * @param {{ peso_kg?: unknown, categoria?: any }} animal
 * @param {RegraUa} [regra]
 * @returns {number|null}
 */
export const uaPorCabeca = ({ peso_kg, categoria } = {}, regra = REGRA_UA_PESO) => {
  const peso = positivo(peso_kg);
  if (regra?.modelo === 'CATEGORIA') {
    const daCategoria = uaDaCategoria(categoria);
    if (daCategoria) return daCategoria.ua;
    return peso === null ? null : peso / KG_POR_UA;
  }
  if (regra?.modelo === 'PERCENTUAL_PV') {
    if (peso === null) return null;
    const pct = positivo(regra.percentual_pv) ?? PERCENTUAL_PV_PADRAO;
    return (peso * pct) / 100 / KG_MS_POR_UA_DIA;
  }
  return peso === null ? null : peso / KG_POR_UA;
};

/**
 * UA total de um grupo (lote/posição): cabeças × UA por cabeça. Sem cabeças → 0; sem como medir → null.
 * @param {{ quantidade_cabecas?: unknown, peso_medio_kg?: unknown, categoria_manejo_id?: unknown }} grupo
 * @param {RegraUa} [regra]
 * @returns {number|null}
 */
export const uaDoGrupo = (grupo, regra = REGRA_UA_PESO) => {
  const cab = Number(grupo?.quantidade_cabecas) || 0;
  if (cab <= 0) return 0;
  const id = grupo?.categoria_manejo_id;
  const categoria = id ? regra?.categoriasPorId?.get(String(id)) ?? null : null;
  const porCabeca = uaPorCabeca({ peso_kg: grupo?.peso_medio_kg, categoria }, regra);
  return porCabeca === null ? null : porCabeca * cab;
};

/**
 * Soma de UA de vários grupos. `medidos` = cabeças com UA conhecida (para dizer "sem como medir").
 * @param {any[]} grupos
 * @param {RegraUa} [regra]
 * @returns {{ ua: number, cabecas: number, medidos: number }}
 */
export const somarUa = (grupos, regra = REGRA_UA_PESO) => {
  let ua = 0;
  let cabecas = 0;
  let medidos = 0;
  for (const g of Array.isArray(grupos) ? grupos : []) {
    const cab = Number(g?.quantidade_cabecas) || 0;
    if (cab <= 0) continue;
    cabecas += cab;
    const u = uaDoGrupo(g, regra);
    if (u !== null) {
      ua += u;
      medidos += cab;
    }
  }
  return { ua, cabecas, medidos };
};

/**
 * A regra em uma linha, para legendas ("1 UA = 450 kg", …).
 * @param {RegraUa} [regra]
 */
export const descreverRegraUa = (regra = REGRA_UA_PESO) => {
  if (regra?.modelo === 'CATEGORIA') return 'UA por categoria';
  if (regra?.modelo === 'PERCENTUAL_PV') {
    const pct = (positivo(regra.percentual_pv) ?? PERCENTUAL_PV_PADRAO).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
    return `UA = ${pct}% do peso vivo ÷ ${KG_MS_POR_UA_DIA} kg MS`;
  }
  return `1 UA = ${KG_POR_UA} kg`;
};

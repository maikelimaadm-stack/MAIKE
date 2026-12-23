/** O que automação e relatório fazem do mesmo jeito ao ler uma lista de dados: achar o que existe, o período e o recorte. */
import { TIPOS_PERIODO, resolverPeriodo } from './periodos.js';

const RE_CODIGO = /^[A-Za-z0-9_-]{1,64}$/;
/** @typedef {import('./automacoes/definicao.js').CampoVisto} CampoVisto */
/** @typedef {(codigo: string, caminho: string, mensagem: string) => void} Anotar */


/** Item próprio de um mapa. @template T @param {Record<string, T>|undefined} mapa @param {any} id @returns {T|null} */
export const doMapa = (mapa, id) => (typeof id === 'string' && mapa && Object.hasOwn(mapa, id) ? mapa[id] : null);
const doMotor = (/** @type {CampoVisto} */ c) => Object.fromEntries(['tipo', 'casas', 'grandeza', 'unidade', 'opcoes', 'unidade_de'].flatMap((k) => (/** @type {any} */ (c)[k] === undefined || /** @type {any} */ (c)[k] === null ? [] : [[k, /** @type {any} */ (c)[k]]])));
/** @param {readonly CampoVisto[]} campos @returns {import('./campos.js').Campos} */
export const camposDoMotor = (campos) => /** @type {any} */ (Object.fromEntries(campos.map((c) => [c.id, doMotor(c)])));

/** As datas por onde dá para escolher o período. @param {{ data?: string|null, datas?: readonly string[], campos: readonly any[] }} fonte @returns {readonly string[]} */
export const datasDoPeriodo = (fonte) => (fonte.datas ?? (fonte.data ? [fonte.data] : [])).filter((id) => fonte.campos.some((c) => c.id === id));
/** A data que o período usa, para dizer à pessoa. @param {any} fonte @param {any} periodo @returns {any} */
export const dataDoPeriodo = (fonte, periodo) => fonte?.campos.find((/** @type {any} */ c) => c.id === (periodo?.campo ?? fonte.data)) ?? null;

/** A condição limita o campo da data (para um fato sem período não varrer a vida toda)? @param {any} no @param {string} campo @returns {boolean} */
export const limitaData = (no, campo) => (Array.isArray(no?.e) ? no.e.some((/** @type {any} */ x) => limitaData(x, campo)) : no?.campo === campo && ['igual', 'maior', 'maior_igual', 'menor', 'menor_igual', 'entre'].includes(no?.op));

/**
 * @param {{ periodo?: any, recorte?: any }} pedido
 * @param {{ fonte?: { data?: string|null, datas?: readonly string[], campos: readonly any[] }|null, indicador?: { com_periodo: boolean, recortes: readonly string[] }|null, caminho?: string }} de
 * @param {{ barra: Anotar, falta: Anotar }} anotar  `barra`: nem dá para guardar; `falta`: não dá para usar
 */
export const conferirLeitura = ({ periodo, recorte }, { fonte, indicador, caminho = '' }, { barra, falta }) => {
  if (periodo !== undefined) {
    if (!TIPOS_PERIODO.includes(periodo?.tipo)) barra('formato', `${caminho}periodo`, 'período desconhecido');
    else try { resolverPeriodo(periodo, '2026-01-15'); } catch (e) { barra('formato', `${caminho}periodo`, /** @type {Error} */ (e).message); }
    if (periodo?.campo !== undefined && (typeof periodo.campo !== 'string' || indicador)) barra('formato', `${caminho}periodo.campo`, 'a data do período é um campo da lista');
    else if (fonte && periodo?.campo !== undefined && !datasDoPeriodo(fonte).includes(periodo.campo)) falta('periodo', `${caminho}periodo.campo`, `não dá para escolher o período por esta data: ${periodo.campo}`);
    else if ((fonte && !periodo?.campo && !fonte.data) || (indicador && !indicador.com_periodo)) falta('periodo', `${caminho}periodo`, 'estes dados são a situação de agora: não têm período');
  }
  if (recorte !== undefined) {
    const aceitos = fonte ? fonte.campos.filter((c) => c.cadastro).map((c) => c.id) : indicador?.recortes ?? [];
    if (!recorte || typeof recorte !== 'object' || Array.isArray(recorte) || Object.values(recorte).some((v) => typeof v !== 'string' || !RE_CODIGO.test(v))) barra('formato', `${caminho}recorte`, 'o recorte é o código de um cadastro');
    else for (const k of Object.keys(recorte)) if ((fonte || indicador) && !aceitos.includes(k)) falta('recorte', `${caminho}recorte.${k}`, `não dá para recortar por ${k}`);
  }
};

const DO_RECORTE = Object.freeze(/** @type {Record<string, string>} */ ({ bem_id: 'Máquina ou bem', produto_id: 'Produto', local_id: 'Depósito', parceiro_id: 'Parceiro' }));
/** Por qual cadastro se separa, com o nome que a pessoa lê. @param {string} campo */
export const nomeDoRecorte = (campo) => (Object.hasOwn(DO_RECORTE, campo) ? DO_RECORTE[campo] : campo);

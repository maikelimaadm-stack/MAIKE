/** MAK Studio (D-PROD-786) — os registros inventados da prévia da lista. Fora de `lista.js` para quem só usa o módulo não baixar o construtor. */
import { registroDeExemplo } from '../../../compartilhado/makStudio/construtor.js';
import { consultarRegistros, prepararConsulta } from '../../../compartilhado/makStudio/consulta.js';
import { campoDe, camposVivos } from '../../../compartilhado/makStudio/definicao.js';
import { prepararRegistro, tituloDoRegistro } from '../../../compartilhado/makStudio/registro.js';
import { lerValor, tipoDe } from '../../../compartilhado/makStudio/tipos.js';

/** @typedef {Record<string, any>} Campo @typedef {Record<string, any>} Definicao */
const UM_DIA = 86400000;
const diasAntes = (/** @type {string} */ dia, /** @type {number} */ n) => new Date(Date.parse(`${dia}T00:00:00Z`) - n * UM_DIA).toISOString().slice(0, 10);
/** O valor de exemplo, um pouco diferente em cada linha; o que o campo não aceita fica igual. @param {Campo} c @param {any} v @param {number} i */
const variar = (c, v, i) => {
  if (v === null || v === undefined) return v;
  const nome = `${c.rotulo} ${i + 1}`;
  const opcoes = (c.opcoes ?? []).filter((/** @type {any} */ o) => o.inativa !== true);
  const novo = {
    texto: () => (c.tipo === 'codigo' ? `EX-00${i + 1}` : ['email', 'telefone', 'url'].includes(c.tipo) ? v : nome), numero: () => String(10 * (i + 1)), data: () => diasAntes(v, 2 - i),
    data_hora: () => `${diasAntes(v.slice(0, 10), 2 - i)}${v.slice(10)}`, opcao: () => opcoes[i % opcoes.length]?.id, logico: () => i % 2 === 0,
    vinculo: () => (Array.isArray(v) ? [{ id: `exemplo${i}`, rotulo: nome }] : { id: `exemplo${i}`, rotulo: nome }),
  }[String(tipoDe(c.tipo)?.base)]?.();
  return novo !== undefined && lerValor(/** @type {any} */ (c), novo).ok ? novo : v;
};
/**
 * Três registros inventados, na ordem e com as somas que a lista terá. Nada disso é gravado.
 * @param {Definicao} def @param {{ hoje: string, usuario: { id: string, rotulo: string } }} o @returns {{ registros: any[], totais: Record<string, string> }}
 */
export const listaDeExemplo = (def, { hoje, usuario }) => {
  const exemplo = registroDeExemplo({ ...def, campos: camposVivos(def).filter((c) => c.tipo !== 'subtabela' || Array.isArray(c.campos)) }, hoje);
  const registros = [0, 1, 2].map((i) => {
    const valores = Object.fromEntries(Object.entries(exemplo).map(([id, v]) => [id, variar(/** @type {Campo} */ (campoDe(def, id)), v, i)]));
    const criado_em = `${diasAntes(hoje, 2 - i)}T12:00:00.000Z`;
    const pronto = prepararRegistro(def, valores, { hoje, agora: criado_em, usuario }).valores;
    return { id: String(i), numero: i + 1, situacao: 'aberto', criado_em, alterado_em: criado_em, valores: pronto, titulo: tituloDoRegistro(def, pronto, i + 1) };
  });
  const consulta = prepararConsulta(def, null, { com_totais: true });
  return consulta.ok === true ? consultarRegistros(def, registros, consulta.consulta, { limite: 3 }) : { registros, totais: {} };
};

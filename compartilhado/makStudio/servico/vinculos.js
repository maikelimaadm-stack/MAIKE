/**
 * MAK Studio — os cadastros citados por um registro ou pelos campos a mais de um cadastro: relidos no sistema a cada
 * gravação, nunca aceitos como o pedido os escreveu.
 */

import { LIMITES, iguais } from '../constantes.js';
import { campoDe, camposVivos } from '../definicao.js';
import { tituloDoRegistro } from '../registro.js';
import { vazio } from '../tipos.js';
import { RecusaDoStudio } from './porta.js';

/** @typedef {import('./porta.js').Acesso} Acesso @typedef {import('./porta.js').Armazem} Armazem */

/** Os códigos de um vínculo, de uma escolha ou de várias. @param {any} v @returns {string[]} */
const idsDe = (v) => (vazio(v) ? [] : (Array.isArray(v) ? v : [v]).map((/** @type {any} */ x) => x?.id));

/** O documento que vale agora num módulo citado por outro. @param {Pick<Armazem, 'lerDefinicao'|'lerVersoes'>} a @param {string} id @param {string} ambiente */
export const emVigor = async (a, id, ambiente) => {
  const d = await a.lerDefinicao(id);
  const numero = ambiente === 'teste' ? d?.versao_teste : d?.versao_real;
  return numero ? (await a.lerVersoes([{ definicao_id: id, numero }]))[0]?.documento ?? null : null;
};

/** Quantos registros se buscam de uma vez. */
const POR_VEZ = 5000;
/**
 * Os mesmos valores, com o nome de hoje nos registros citados de outro módulo. O nome fica guardado como era no dia; se um campo que
 * entrava nele virou restrito, sairia para quem não pode vê-lo. Só relê do módulo que tem campo restrito (D-PROD-817).
 * @template {Record<string, any>|null|undefined} V
 * @param {Pick<Armazem, 'lerDefinicao'|'lerVersoes'|'lerRegistros'>} a @param {any} def @param {string} ambiente @param {V[]} todos @returns {Promise<V[]>}
 */
export const comNomesDeHoje = async (a, def, ambiente, todos) => {
  const doModulo = (/** @type {any} */ c) => c.tipo === 'vinculo' && String(c.alvo).startsWith('modulo:');
  /** @type {any[]} */ const campos = (def.campos ?? []).filter((/** @type {any} */ c) => doModulo(c) || (c.tipo === 'subtabela' && (c.campos ?? []).some(doModulo)));
  /** @type {Map<string, any>} */ const docs = new Map();
  for (const alvo of new Set(campos.flatMap((c) => (doModulo(c) ? [c] : c.campos.filter(doModulo))).map((c) => String(c.alvo).slice(7)))) {
    const doc = todos.length ? await emVigor(a, alvo, ambiente) : null;
    if (doc?.campos?.some((/** @type {any} */ c) => c.grupo_acesso)) docs.set(alvo, doc);
  }
  if (!docs.size) return todos;
  /** @param {(alvo: string, v: any) => any} fazer @param {any} c @param {any} v */
  const noCampo = (fazer, c, v) => {
    if (doModulo(c)) return docs.has(String(c.alvo).slice(7)) && !vazio(v) ? (Array.isArray(v) ? v.map((x) => fazer(String(c.alvo).slice(7), x)) : fazer(String(c.alvo).slice(7), v)) : v;
    return c.tipo === 'subtabela' && Array.isArray(v) ? v.map((l) => ({ ...l, valores: { ...l?.valores, ...Object.fromEntries(c.campos.filter((/** @type {any} */ f) => doModulo(f) && l?.valores?.[f.id] !== undefined).map((/** @type {any} */ f) => [f.id, noCampo(fazer, f, l.valores[f.id])])) } })) : v;
  };
  const percorrer = (/** @type {(alvo: string, v: any) => any} */ fazer) => todos.map((v) => (v ? { ...v, ...Object.fromEntries(campos.filter((c) => v[c.id] !== undefined).map((c) => [c.id, noCampo(fazer, c, v[c.id])])) } : v));
  /** @type {Set<string>} */ const ids = new Set();
  percorrer((_, v) => { if (typeof v?.id === 'string') ids.add(v.id); return v; });
  /** @type {Map<string, string>} */ const nomes = new Map();
  const lista = [...ids];
  for (let i = 0; i < lista.length; i += POR_VEZ) {
    for (const r of await a.lerRegistros(lista.slice(i, i + POR_VEZ))) if (docs.has(r.definicao_id)) nomes.set(`${r.definicao_id}:${r.id}`, tituloDoRegistro(docs.get(r.definicao_id), r.valores, r.numero));
  }
  return percorrer((alvo, v) => { const rotulo = nomes.get(`${alvo}:${v?.id}`); return rotulo === undefined ? v : { ...v, rotulo }; });
};

/**
 * Relê no sistema cada cadastro citado, também dentro dos itens: existe, a pessoa pode ver, e o que se copia é o valor
 * de hoje. O que já estava gravado e não mudou continua valendo, mesmo que o cadastro tenha saído do alcance dela.
 * @param {any} def @param {Record<string, any>} entrada @param {Record<string, any>} antes @param {Acesso} acesso @param {Armazem} a @param {string} empresaId @param {string} ambiente
 */
export const lerVinculos = async (def, entrada, antes, acesso, a, empresaId, ambiente) => {
  /** @type {Record<string, any>} */ const valores = { ...entrada };
  /** @type {Record<string, any>} */ const copias = {};
  /** @type {any[]} */ const avisos = [];
  /** @type {Map<string, any>} */ const lidos = new Map();
  /** @param {Record<string, any>} campo @param {string} id */
  const achar = async (campo, id) => {
    const alvo = String(campo.alvo);
    const chave = `${alvo}:${id}:${campo.so_nome === true}`;
    if (!lidos.has(chave)) {
      if (alvo.startsWith('modulo:')) {
        const r = await a.lerRegistro(id);
        const doc = r && r.definicao_id === alvo.slice(7) && r.empresa_id === empresaId && r.ambiente === ambiente && !r.excluido_em && acesso.acoesDoModulo(r.definicao_id).includes('visualizar') ? await emVigor(a, r.definicao_id, ambiente) : null;
        lidos.set(chave, r && doc ? { id: r.id, rotulo: tituloDoRegistro(doc, r.valores, r.numero), dados: {} } : null);
      } else {
        // A própria pessoa sempre pode se pôr como responsável, mesmo sem ver a lista de usuários.
        const euMesmo = alvo === 'usuario' && id === acesso.usuario.id ? { id, rotulo: acesso.usuario.rotulo, dados: {} } : null;
        lidos.set(chave, (await a.lerCadastro(alvo, id, empresaId, { so_nome: campo.so_nome === true })) ?? euMesmo);
      }
    }
    return lidos.get(chave);
  };
  /** @param {Record<string, any>} campo @param {any} v @param {any} anterior @param {Record<string, any>} onde */
  const um = async (campo, v, anterior, onde) => {
    if (!v || typeof v.id !== 'string') return v;
    const ja = (Array.isArray(anterior) ? anterior : [anterior]).find((/** @type {any} */ x) => x?.id === v.id);
    const c = await achar(campo, v.id);
    if (!c && ja) return ja;
    if (!c) throw new RecusaDoStudio('registro_invalido', `${campo.rotulo}: este cadastro não existe ou não está liberado para você`, { erros: [{ ...onde, codigo: 'vinculo', mensagem: 'cadastro não encontrado' }] });
    if (c.ativo === false && !ja) avisos.push({ ...onde, codigo: 'inativo', mensagem: `${campo.rotulo}: "${c.rotulo}" está inativo no cadastro` });
    return { id: c.id, rotulo: c.rotulo };
  };
  /** @param {Record<string, any>} campo @param {any} v @param {any} anterior @param {Record<string, any>} onde */
  const doCampo = async (campo, v, anterior, onde) => {
    if (campo.multiplo !== true || !Array.isArray(v)) return um(campo, v, anterior, onde);
    const saida = [];
    for (const x of v.slice(0, LIMITES.linhas + 1)) saida.push(await um(campo, x, anterior, onde));
    return saida;
  };
  /** O cadastro escolhido aceita o que depende dele? @param {Record<string, any>} campo @param {any} v @param {{ lista: string }} r @param {any} c @param {Record<string, any>} onde */
  const serve = (campo, v, r, c, onde) => {
    const aceitos = c?.listas?.[r.lista];
    if (aceitos && idsDe(v).some((id) => !aceitos.includes(id))) throw new RecusaDoStudio('registro_invalido', `${campo.rotulo} não serve para o cadastro escolhido`, { erros: [{ ...onde, codigo: 'fora_da_lista', mensagem: 'não é aceito pelo cadastro escolhido' }] });
  };
  for (const campo of camposVivos(def)) {
    const v = entrada[campo.id];
    if (vazio(v)) continue;
    if (campo.tipo === 'vinculo') valores[campo.id] = await doCampo(campo, v, antes[campo.id], { campo: campo.id });
    const doItem = campo.tipo === 'subtabela' ? (campo.campos ?? []).filter((/** @type {any} */ f) => f.tipo === 'vinculo' && f.aposentado !== true) : [];
    if (!doItem.length || !Array.isArray(v)) continue;
    valores[campo.id] = [];
    for (const l of v.slice(0, LIMITES.linhas + 1)) {
      const antiga = (Array.isArray(antes[campo.id]) ? antes[campo.id] : []).find((/** @type {any} */ x) => x.linha_id === l?.linha_id);
      const novos = { ...(l?.valores ?? {}) };
      const onde = { campo: campo.id, linha: l?.linha_id };
      for (const f of doItem) if (!vazio(novos[f.id])) novos[f.id] = await doCampo(f, novos[f.id], antiga?.valores?.[f.id], { ...onde, item: f.id });
      const era = antiga?.valores ?? {};
      // A lista vai inteira em cada envio: só se confere o item em que a pessoa mexeu no cadastro ou no que depende dele.
      const mudou = (/** @type {string} */ id) => novos[id] !== undefined && !iguais(idsDe(novos[id]), idsDe(era[id]));
      for (const f of doItem) {
        const r = f.restrito_por;
        if (!r || !(mudou(f.id) || mudou(r.vinculo))) continue;
        const v = novos[r.vinculo] === undefined ? era[r.vinculo] : novos[r.vinculo];
        const origem = campoDe(campo, r.vinculo);
        if (origem && v?.id) serve(f, novos[f.id] === undefined ? era[f.id] : novos[f.id], r, await achar(origem, v.id), { ...onde, item: f.id });
      }
      valores[campo.id].push({ ...l, valores: novos });
    }
  }
  const escolhidoEm = async (/** @type {string} */ id) => { const v = valores[id] ?? (Object.hasOwn(entrada, id) ? null : antes[id]); return v && !Array.isArray(v) ? achar({ ...campoDe(def, id), so_nome: campoDe(def, id).so_nome === true }, v.id) : null; };
  for (const campo of camposVivos(def)) {
    const origem = campo.copiado_de?.vinculo;
    // Escondida por condição, a cópia ficou vazia: relê, para ela se preencher quando o campo aparecer.
    if (origem && (Object.hasOwn(entrada, origem) || (vazio(antes[campo.id]) && !vazio(antes[origem])))) {
      const c = await escolhidoEm(origem);
      // O mesmo cadastro, que saiu do alcance da pessoa: a cópia fica como estava.
      const mesmo = !c && valores[origem]?.id !== undefined && valores[origem].id === antes[origem]?.id;
      copias[campo.id] = mesmo ? antes[campo.id] ?? null : c?.dados?.[campo.copiado_de.dado] ?? null;
    }
    const r = campo.restrito_por;
    // Mudar a máquina também confere o combustível que já estava escolhido.
    if (!r || !(Object.hasOwn(entrada, campo.id) || Object.hasOwn(entrada, r.vinculo))) continue;
    const escolhido = Object.hasOwn(entrada, campo.id) ? valores[campo.id] : antes[campo.id];
    if (vazio(escolhido)) continue;
    serve(campo, escolhido, r, await escolhidoEm(r.vinculo), { campo: campo.id });
  }
  return { valores, copias, avisos };
};

/**
 * A mesma definição, com o cadastro que ela põe sozinha num registro novo relido como se a pessoa o tivesse escolhido. O que
 * não existe mais, é de outra fazenda ou não está liberado sai: o campo começa vazio.
 * @param {any} def @param {Record<string, any>} entrada @param {boolean} novo @param {Acesso} acesso @param {Armazem} a @param {string} empresaId @param {string} ambiente
 */
export const comPadroesRelidos = async (def, entrada, novo, acesso, a, empresaId, ambiente) => {
  const temPadrao = (/** @type {Record<string, any>} */ c) => c.tipo === 'vinculo' && c.aposentado !== true && !vazio(c.padrao) && typeof c.padrao === 'object';
  /** @param {any} onde @param {Record<string, any>} campo @param {Record<string, any>} junto */
  const reler = async (onde, campo, junto) => {
    try {
      const { valores } = await lerVinculos(onde, { ...junto, [campo.id]: campo.padrao }, {}, acesso, a, empresaId, ambiente);
      return { ...campo, padrao: valores[campo.id] };
    } catch (e) {
      if (!(e instanceof RecusaDoStudio)) throw e;
      return { ...campo, padrao: null };
    }
  };
  const campos = [];
  for (const c of def.campos ?? []) {
    if (temPadrao(c) && novo && entrada[c.id] === undefined) campos.push(await reler(def, c, entrada));
    else if (c.tipo === 'subtabela' && c.aposentado !== true && Array.isArray(entrada[c.id]) && (c.campos ?? []).some(temPadrao)) {
      const doItem = [];
      for (const f of c.campos) doItem.push(temPadrao(f) ? await reler({ campos: [{ ...f, restrito_por: undefined }] }, f, {}) : f);
      campos.push({ ...c, campos: doItem });
    } else campos.push(c);
  }
  return { ...def, campos };
};

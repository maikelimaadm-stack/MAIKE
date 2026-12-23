/**
 * MAK IA — o cadastro que um módulo, um relatório ou uma automação cita pelo código (D-PROD-831): só daquela máquina, daquele
 * produto, daquele cliente. A pessoa lê o nome dele no cartão, e o código que não é de ninguém volta para a IA, sem cartão:
 * ele daria um relatório vazio, um aviso que nunca chega ou um campo que nunca vem preenchido.
 *
 * O nome vem do banco, na fazenda da conversa e com a permissão da pessoa; o que a IA escreveu ao lado do código não vale.
 */
import { ehObjeto, semAcento, vazio } from '../../../../../compartilhado/makStudio/index.js';
import { alvoDaColuna, camposDaRegra } from '../../../../../compartilhado/plataforma/automacoes/index.js';
import { getPrismaClient } from '../../../database/prismaClient.js';
import { nomeDoApontado } from '../../../plataforma/porta/lancarNoModulo.js';

/** @typedef {{ alvo: string, id: string, campo: string, caminho: string, dito?: string, so_nome?: boolean }} Citado `dito`: o nome que a IA pôs ao lado do código; `so_nome`: o campo mostra o nome também a quem não abre o cadastro */

const COMPARAM = new Set(['igual', 'diferente', 'em', 'nao_em']);
const chave = (/** @type {string} */ alvo, /** @type {string} */ id) => `${alvo}|${id}`;
/** "Bem (código interno)" é o nome da coluna; para a pessoa, é o Bem. */
const semCodigo = (/** @type {any} */ c) => String(c.rotulo ?? c.nome).replace(/\s*\(código[^)]*\)$/, '');

/** De onde se lê, nos dois tipos: o relatório tem tudo no alto; na automação fica em `olhar`. @param {any} d */
const leituraDe = (d) => (ehObjeto(d.olhar) ? d.olhar : d.olhar === undefined ? d : {});
/** @param {any} d @param {any} nomes */
const colunasDe = (d, nomes) => {
  const { fonte } = leituraDe(d);
  return d.olhar === undefined ? nomes.fontes[String(fonte)]?.campos ?? [] : camposDaRegra(d, nomes);
};
/** O que cada campo do recorte aponta. O indicador só diz o campo: o cadastro é o das listas que o têm. @param {any} d @param {any} nomes @param {string} k */
const colunaDoRecorte = (d, nomes, k) => {
  const daFonte = nomes.fontes[String(leituraDe(d).fonte)]?.campos;
  return (daFonte ?? Object.values(nomes.fontes).flatMap((/** @type {any} */ f) => f.campos)).find((/** @type {any} */ c) => c.id === k && c.cadastro) ?? null;
};
/** Cada regra da condição que compara um campo de código. @param {any} no @param {(regra: any) => any} trocar @returns {any} */
const nasRegras = (no, trocar) => {
  if (!ehObjeto(no)) return no;
  if (no.nao) return { ...no, nao: nasRegras(no.nao, trocar) };
  for (const g of ['e', 'ou']) if (Array.isArray(no[g])) return { ...no, [g]: no[g].map((/** @type {any} */ x) => nasRegras(x, trocar)) };
  return COMPARAM.has(no.op) ? trocar(no) : no;
};
const doLancamento = (/** @type {any} */ v) => ehObjeto(v) && typeof v.id === 'string' && v.id !== '';

/** Tudo o que a definição cita pelo código. @param {any} d @param {any} nomes @returns {Citado[]} */
const citadosPor = (d, nomes) => {
  /** @type {Citado[]} */ const l = [];
  const { recorte, fonte = null } = leituraDe(d);
  for (const [k, id] of Object.entries(ehObjeto(recorte) ? recorte : {})) {
    const c = colunaDoRecorte(d, nomes, k);
    if (c && typeof id === 'string') l.push({ alvo: c.cadastro, id, campo: semCodigo(c), caminho: `recorte.${k}` });
  }
  const colunas = colunasDe(d, nomes);
  nasRegras(d.se, (r) => {
    const c = colunas.find((/** @type {any} */ x) => x.id === r.campo);
    const alvo = c && alvoDaColuna(c, fonte);
    if (alvo) for (const id of [r.valor].flat()) if (typeof id === 'string') l.push({ alvo, id, campo: semCodigo(c), caminho: `se.${r.campo}` });
    return r;
  });
  for (const a of Array.isArray(d.entao) ? d.entao : []) {
    const campos = nomes.operacoes[String(a?.operacao)]?.lanca_em ? nomes.operacoes[a.operacao].campos : {};
    for (const [k, v] of Object.entries(ehObjeto(a?.corpo) ? a.corpo : {})) if (campos[k]?.alvo && doLancamento(v)) l.push({ alvo: campos[k].alvo, id: v.id, campo: campos[k].nome, caminho: `corpo.${k}`, dito: v.rotulo });
  }
  return l;
};

/** @typedef {{ pessoa: any, empresaId: string }} Quem @typedef {(alvo: string, id: any) => any} Escrever */

/** @param {any} d @param {any} nomes @param {Escrever} escrever @returns {{ d: any, soDe: string }} */
const comNomes = (d, nomes, escrever) => {
  const { fonte = null } = leituraDe(d);
  const colunas = colunasDe(d, nomes);
  const se = nasRegras(d.se, (r) => {
    const c = colunas.find((/** @type {any} */ x) => x.id === r.campo);
    const alvo = c && alvoDaColuna(c, fonte);
    return alvo ? { ...r, valor: Array.isArray(r.valor) ? r.valor.map((/** @type {any} */ v) => escrever(alvo, v)) : escrever(alvo, r.valor) } : r;
  });
  const entao = !Array.isArray(d.entao) ? undefined : d.entao.map((/** @type {any} */ a) => {
    const campos = nomes.operacoes[String(a?.operacao)]?.lanca_em ? nomes.operacoes[a.operacao].campos : {};
    return ehObjeto(a?.corpo) ? { ...a, corpo: Object.fromEntries(Object.entries(a.corpo).map(([k, v]) => [k, campos[k]?.alvo && doLancamento(v) ? { ...v, rotulo: escrever(campos[k].alvo, v.id) } : v])) } : a;
  });
  return {
    d: { ...d, se, ...(entao ? { entao } : {}) },
    soDe: citadosPor(d, nomes).filter((c) => c.caminho.startsWith('recorte.')).map((c) => `${c.campo}: ${escrever(c.alvo, c.id)}`).join('; '),
  };
};

// ─── o módulo criado e os campos novos de um cadastro ────────────────────────

/** O mesmo caminho lê e troca: o que um campo já traz preenchido, e o cadastro com que uma condição compara. @param {any} d @param {(c: any, id: any, caminho: string, dito?: string) => any} trocar @returns {any} */
const noModulo = (d, trocar) => {
  const camposDe = (/** @type {any} */ c) => (Array.isArray(c?.campos) ? c.campos : []);
  const padrao = (/** @type {any} */ c) => { const um = (/** @type {any} */ v) => (doLancamento(v) ? { ...v, rotulo: trocar(c, v.id, `campos.${c.id}.padrao`, v.rotulo) } : v); return Array.isArray(c.padrao) ? c.padrao.map(um) : um(c.padrao); };
  /** Um campo do item pode ter o código de um de fora e apontar outro cadastro: vale o de dentro. @param {any} v @param {any[]} campos os do lugar, do mais perto para o mais longe @returns {any} */
  const andar = (v, campos) => {
    if (Array.isArray(v)) return v.map((x) => andar(x, campos));
    if (!ehObjeto(v)) return v;
    const c = COMPARAM.has(v.op) ? campos.find((x) => x?.id === v.campo) : null;
    if (c?.tipo === 'vinculo') return { ...v, valor: Array.isArray(v.valor) ? v.valor.map((/** @type {any} */ x) => trocar(c, x, `condicao.${c.id}`)) : trocar(c, v.valor, `condicao.${c.id}`) };
    const daqui = v.tipo === 'subtabela' ? camposDe(v) : typeof v.tabela === 'string' ? camposDe(campos.find((x) => x?.id === v.tabela)) : [];
    const dentro = daqui.length ? [...daqui, ...campos] : campos;
    return { ...Object.fromEntries(Object.entries(v).map(([k, x]) => [k, andar(x, dentro)])), ...(v.tipo === 'vinculo' && !vazio(v.padrao) ? { padrao: padrao(v) } : {}) };
  };
  return andar(d, d.campos ?? []);
};
/** @param {any} d @returns {Citado[]} */
const citadosNoModulo = (d) => {
  /** @type {Citado[]} */ const l = [];
  noModulo(d, (c, id, caminho, dito) => { if (typeof id === 'string') l.push({ alvo: String(c.alvo), id, campo: String(c.rotulo), caminho, dito, so_nome: c.so_nome === true }); return id; });
  return l;
};

// ─── os nomes ────────────────────────────────────────────────────────────────

/** @param {Citado[]} citados @param {Quem} quem @returns {Promise<(alvo: string, id: string) => string>} vazio quando não existe, é de outra fazenda ou a pessoa não vê */
const lerNomes = async (citados, { pessoa, empresaId }) => {
  /** @type {Map<string, string>} */ const achados = new Map();
  await Promise.all([...new Map(citados.map((c) => [chave(c.alvo, c.id), c]))].map(async ([k, c]) => { achados.set(k, (await nomeDoApontado(getPrismaClient(), pessoa, { alvo: c.alvo, so_nome: c.so_nome }, c.id, empresaId)).rotulo); }));
  return (alvo, id) => achados.get(chave(alvo, id)) ?? '';
};
/** @param {(d: any, nomes?: any) => Citado[]} citados @param {(d: any, nomes: any, escrever: Escrever) => any} trocar */
const leitorDe = (citados, trocar) => ({
  /**
   * Os códigos novos que não são de nenhum cadastro, ou são de outro que não o que a IA disse. O que já estava guardado não
   * barra: a definição vale para a conta, e pode citar o cadastro de outra fazenda. @param {any} d @param {Quem} quem @param {any} [antes] @param {any} [nomes]
   */
  naoAchados: async (d, quem, antes = null, nomes = null) => {
    const velhos = new Set((antes ? citados(antes, nomes) : []).map((c) => chave(c.alvo, c.id)));
    const novos = citados(d, nomes).filter((c) => !velhos.has(chave(c.alvo, c.id)));
    const nomeDe = await lerNomes(novos, quem);
    return novos.flatMap((c) => {
      const nome = nomeDe(c.alvo, c.id);
      const problema = (/** @type {string} */ codigo, /** @type {string} */ mensagem) => [{ codigo, caminho: c.caminho, impede: /** @type {const} */ ('rascunho'), mensagem }];
      if (!nome) return problema('cadastro_nao_achado', `"${c.id}" não é o código de "${c.campo}" nesta fazenda; consulte e use o id que a consulta devolver${c.caminho.startsWith('se.') ? ', ou compare pelo campo com o nome' : ''}`);
      return c.dito && semAcento(c.dito) !== semAcento(nome) ? problema('cadastro_trocado', `o código que você pôs em "${c.campo}" é de "${nome}", e não de "${c.dito}"; confira qual a pessoa quer`) : [];
    });
  },
  /** A definição como a pessoa lê, com o nome no lugar do código. Só para escrever o cartão, nunca para gravar. @param {any} d @param {Quem} quem @param {any} [nomes] */
  comOsNomes: async (d, quem, nomes = null) => {
    const nomeDe = await lerNomes(citados(d, nomes), quem);
    return trocar(d, nomes, (alvo, id) => (typeof id === 'string' ? nomeDe(alvo, id) || 'não encontrado nesta fazenda' : id));
  },
});
/** Relatório e automação; `nomes`: o que existe para a pessoa. */
export const NA_PLATAFORMA = Object.freeze(leitorDe(citadosPor, comNomes));
/** Módulo criado e campos novos de um cadastro. */
export const NO_MODULO = Object.freeze(leitorDe(citadosNoModulo, (d, _nomes, escrever) => noModulo(d, (c, id) => escrever(String(c.alvo), id))));

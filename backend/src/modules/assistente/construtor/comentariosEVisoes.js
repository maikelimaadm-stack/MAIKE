/**
 * MAK IA — os comentários de um lançamento e as visões guardadas de um controle, pela conversa (D-PROD-839). As rotas são as da
 * tela (D-PROD-817): aqui só se traduz o que a pessoa disse no que elas aceitam, e o que está guardado no que a IA lê.
 *
 * A visão guarda o filtro da tela; a consulta do servidor tem menos condições. O que não tem igual nunca some calado: volta
 * dito, para a IA contar à pessoa.
 */
import { AppError } from '../../../shared/errors/AppError.js';
import { COLUNA_DA_SITUACAO, ORDENS_DO_REGISTRO, SITUACOES_DO_REGISTRO, listaDoModulo, operadoresDoFiltro, tipoDe } from '../../../../../compartilhado/makStudio/index.js';
import { camposVivos, listar, pessoal, porNome, valorEscrito } from './valorDito.js';

/** @typedef {import('../../../../../compartilhado/makStudio/visoesGuardadas.js').DadosDaVisao} DadosDaVisao @typedef {import('../../../../../compartilhado/makStudio/visoesGuardadas.js').FiltroGuardado} FiltroGuardado */
/** @typedef {{ campo: string, op: string, valor?: any }} Filtro */
const erro = (/** @type {string} */ mensagem) => new AppError('REQUEST_VALIDATION_FAILED', mensagem);
/** Os comentários que vão junto de um lançamento aberto pela IA. */
export const COMENTARIOS_POR_VEZ = 10;

/** @param {{ disponivel: boolean, comentarios: any[], proximo: string|null }} r @param {any} fazenda */
export const comentariosParaIA = (r, fazenda) => (r.disponivel ? {
  comentarios: r.comentarios.filter((c) => !c.apagado).map((c) => ({
    de: c.autor.nome ?? 'pessoa que saiu da conta', em: valorEscrito({ id: 'em', tipo: 'data_hora' }, c.em, fazenda), texto: c.texto, ...(c.marcados.length ? { marcou: c.marcados.map((/** @type {any} */ p) => p.nome).filter(Boolean) } : {}),
  })),
  ...(r.proximo ? { ha_comentarios_mais_antigos: true } : {}),
} : {});

/** Quem ela quer marcar, pelo nome. @param {{ id: string, nome: string }[]} pessoas @param {string[]} nomes */
export const quemMarcar = (pessoas, nomes) => [...new Map(nomes.map((nome) => {
  const achadas = porNome(pessoas, nome, (p) => [p.id, p.nome]);
  if (achadas.length === 1) return /** @type {const} */ ([achadas[0].id, achadas[0]]);
  if (achadas.length) throw erro(`"${nome}" serve para mais de uma pessoa: ${listar(achadas.map((p) => p.nome))}; pergunte qual`);
  throw erro(pessoas.length ? `"${nome}" não usa este controle nesta fazenda; dá para marcar: ${listar(pessoas.map((p) => p.nome))}` : 'ninguém mais usa este controle nesta fazenda; o comentário vai sem marcar ninguém');
})).values()];

const PALAVRA = Object.freeze(/** @type {Record<string, string>} */ ({ dif: 'diferente de', com: 'começa com', ter: 'termina com', cont: 'contém', ncont: 'não contém' }));
/** O dia seguinte ou o anterior. @param {string} dia @param {number} n */
const andarDia = (dia, n) => { const d = new Date(`${dia}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/**
 * Da visão guardada para a consulta do servidor.
 * @param {any} def @param {DadosDaVisao} dados
 * @param {{ umaEscolha: (c: Record<string, any>, v: any, caminho: string) => Promise<any> }} leitor o cadastro está guardado pelo nome
 * @returns {Promise<{ busca?: string, situacao: string[], filtros: Filtro[], ordem?: { campo: string, direcao: 'asc'|'desc' }, sem: string[] }>} `sem`: o que não entrou, em palavras
 */
export const visaoParaConsulta = async (def, dados, { umaEscolha }) => {
  /** @type {Filtro[]} */ const filtros = [];
  /** @type {string[]} */ const sem = [];
  /** @type {string[]} */ let situacao = [];
  const campos = camposVivos(def);
  for (const f of dados.filtros ?? []) {
    if (f.campo === COLUNA_DA_SITUACAO) {
      const servem = (f.valores ?? []).filter((v) => SITUACOES_DO_REGISTRO.includes(/** @type {any} */ (v)));
      if (servem.length && !(f.op && f.v1)) situacao = /** @type {string[]} */ (servem); else sem.push('o filtro da Situação');
      continue;
    }
    const c = campos.find((x) => x.id === f.campo);
    if (!c || pessoal(c) || !operadoresDoFiltro(c).length) { sem.push(c ? `o filtro de ${c.rotulo}` : 'um filtro de um campo que saiu'); continue; }
    const base = tipoDe(c.tipo)?.base;
    const por = (/** @type {string} */ op, /** @type {any} */ valor) => filtros.push({ campo: c.id, op, valor });
    if (f.op && f.v1) {
      const [numero, data] = [base === 'numero', base === 'data'];
      if (f.op === 'ig' && (numero || data)) por('igual', f.v1);
      else if (f.op === 'maie' && (numero || data)) por('maior_igual', f.v1);
      else if (f.op === 'mene' && (numero || data)) por('menor_igual', f.v1);
      else if (f.op === 'entre' && (numero || data)) { const [a, b] = numero && Number(f.v1) > Number(f.v2) || data && f.v1 > f.v2 ? [f.v2, f.v1] : [f.v1, f.v2]; if (f.v2) { por('maior_igual', a); por('menor_igual', b); } }
      else if (['mai', 'men'].includes(f.op) && data) por(f.op === 'mai' ? 'maior_igual' : 'menor_igual', andarDia(f.v1, f.op === 'mai' ? 1 : -1));
      else if (['mai', 'men'].includes(f.op) && numero) { por(f.op === 'mai' ? 'maior_igual' : 'menor_igual', f.v1); sem.push(`${c.rotulo} igual a ${f.v1} entrou, e na visão não entra`); }
      else sem.push(`${c.rotulo} ${PALAVRA[f.op] ?? 'com o filtro da tela'} "${f.v1}"`);
    }
    if (!f.valores) continue;
    if (f.valores.length === 1 && f.valores[0] === '') { filtros.push({ campo: c.id, op: 'vazio' }); continue; }
    try {
      const ids = [];
      for (const v of f.valores) {
        if (v === '' || Array.isArray(v)) throw erro('não cabe');
        const texto = typeof v === 'object' ? v.texto : null;
        if (texto === null) ids.push(v);
        else if (base === 'vinculo') ids.push((await umaEscolha(c, texto, c.id)).id);
        else throw erro('não cabe');
      }
      por('em', ids);
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      sem.push(`os valores marcados em ${c.rotulo}`);
    }
  }
  const o = dados.ordem;
  const daOrdem = o && campos.find((c) => c.id === o.campo);
  const ordena = o && (ORDENS_DO_REGISTRO.includes(o.campo) ? o.campo : daOrdem?.tipo === 'numero_automatico' ? 'numero' : daOrdem && !pessoal(daOrdem) && operadoresDoFiltro(daOrdem).length ? daOrdem.id : null);
  return { ...(dados.busca ? { busca: dados.busca } : {}), situacao, filtros, ...(o && ordena ? { ordem: { campo: ordena, direcao: o.direcao } } : {}), sem };
};

/**
 * Do que a pessoa disse, já com os códigos do módulo, para o documento que a tela abre.
 * @param {any} def @param {any} grupos
 * @param {{ busca?: string, situacao?: string[], filtros: Array<{ campo: Record<string, any>, op: string, valor?: any }>, ordem?: { campo: string, direcao: 'asc'|'desc' }, colunas?: Record<string, any>[] }} pedido `valor` do cadastro: `{ id, rotulo }`
 * @returns {DadosDaVisao}
 */
export const consultaParaVisao = (def, grupos, { busca, situacao, filtros, ordem, colunas }) => {
  const lista = listaDoModulo(def, grupos);
  const daLista = [...lista.colunas, ...lista.filtros.filter((/** @type {any} */ f) => f.rapido)];
  const exigirNaLista = (/** @type {Record<string, any>} */ c) => {
    if (!daLista.some((x) => x.id === c.id)) throw erro(`${c.rotulo} não aparece na lista deste controle, e a visão só guarda o que aparece: ${listar(daLista.map((x) => x.rotulo))}`);
  };
  /** @type {Map<string, FiltroGuardado>} */ const guardados = new Map();
  for (const { campo: c, op, valor } of filtros) {
    exigirNaLista(c);
    const base = String(tipoDe(c.tipo)?.base);
    const intervalo = ['maior_igual', 'menor_igual'].includes(op);
    if (intervalo && !['numero', 'data'].includes(base)) throw erro(`${c.rotulo}: numa visão guardada, intervalo só em número ou data`);
    const ja = guardados.get(c.id);
    if (ja) {
      const par = { maie: 'menor_igual', mene: 'maior_igual' }[/** @type {'maie'|'mene'} */ (ja.op)];
      if (par !== op) throw erro(`${c.rotulo}: numa visão guardada cabe um filtro por campo, ou um intervalo (de… até…)`);
      const [de, ate] = ja.op === 'maie' ? [ja.v1, String(valor)] : [String(valor), ja.v1];
      guardados.set(c.id, { campo: c.id, op: 'entre', v1: de, v2: ate, valores: null });
      continue;
    }
    const v = (/** @type {any} */ x) => (base === 'vinculo' ? { texto: x.rotulo } : x);
    guardados.set(c.id, intervalo || (op === 'igual' && ['numero', 'data'].includes(base))
      ? { campo: c.id, op: op === 'igual' ? 'ig' : op === 'maior_igual' ? 'maie' : 'mene', v1: String(valor), v2: '', valores: null }
      : { campo: c.id, op: '', v1: '', v2: '', valores: op === 'vazio' ? [''] : (op === 'em' ? valor : [valor]).map(v) });
  }
  if (situacao?.length) {
    if (def.fluxo?.confirmacao !== true) throw erro('este controle não tem situação: todo lançamento já vale');
    guardados.set(COLUNA_DA_SITUACAO, { campo: COLUNA_DA_SITUACAO, op: '', v1: '', v2: '', valores: situacao });
  }
  for (const c of colunas ?? []) exigirNaLista(c);
  const dados = {
    ...(busca?.trim() ? { busca: busca.trim() } : {}), ...(guardados.size ? { filtros: [...guardados.values()] } : {}), ...(ordem ? { ordem } : {}),
    ...(colunas?.length ? { colunas: [...new Set([...colunas.map((c) => c.id), ...(def.fluxo?.confirmacao === true ? [COLUNA_DA_SITUACAO] : [])])] } : {}),
  };
  if (!Object.keys(dados).length) throw erro('diga o que a visão mostra: um filtro, a ordem, as colunas ou uma busca');
  return dados;
};

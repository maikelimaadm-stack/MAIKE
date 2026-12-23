/**
 * MAK IA — no relatório e na automação, o que a IA cita pelo nome que a pessoa lê vira o código (D-PROD-833): a lista de
 * dados, o fato, o campo, a opção ("Morte" por `MORTE`). Só quando um, e só um, tem aquele nome; na dúvida fica como veio, e
 * a conferência devolve. Puro.
 */
import { ehObjeto, semAcento } from '../../../../../compartilhado/makStudio/index.js';
import { agrupado } from '../../../../../compartilhado/plataforma/relatorios/definicao.js';
import { TIPO_RELATORIO } from '../../../../../compartilhado/plataforma/relatorios/index.js';
import { nomeDaOpcao } from '../../../../../compartilhado/plataforma/opcoes.js';

const limpo = (/** @type {any} */ v) => semAcento(v).replace(/[.\s]+$/, '');
/** @param {any} v @param {Array<{ id: string, nomes: any[] }>} lista */
const codigoDe = (v, lista) => {
  if (typeof v !== 'string' || !v.trim() || lista.some((x) => x.id === v)) return v;
  const servem = lista.filter((x) => x.nomes.some((n) => limpo(n) === limpo(v)));
  return servem.length === 1 ? servem[0].id : v;
};
const doMapa = (/** @type {any} */ mapa) => Object.entries(mapa ?? {}).map(([id, x]) => ({ id, nomes: [/** @type {any} */ (x).nome] }));
/** A opção é um código (`MORTE`) ou, no lançamento de um controle criado, `{ id, nome }`. @param {any} v @param {any} campo */
const opcaoDe = (v, campo) => {
  if (!Array.isArray(campo?.opcoes)) return v;
  const lista = campo.opcoes.map((/** @type {any} */ o) => (ehObjeto(o) ? { id: o.id, nomes: [o.nome] } : { id: o, nomes: [nomeDaOpcao(o, campo), String(o).replace(/_/g, ' ')] }));
  return Array.isArray(v) ? v.map((x) => codigoDe(x, lista)) : codigoDe(v, lista);
};

/** Onde se cita um campo da lista de dados, e onde se cita vários. */
const CITA = new Set(['campo', 'peso']);
const CITA_VARIOS = new Set(['campos', 'grupos']);
/** Onde se cita uma coluna do relatório. */
const CITA_COLUNA = new Set(['coluna', 'percentual', 'acumulado', 'anterior', 'variacao']);

/**
 * @param {any} partida a definição antes deste pedido @param {any[]} alteracoes @param {any} existe o que esta pessoa pode citar @returns {any[]}
 */
export const comOsCodigosDaPlataforma = (partida, alteracoes, existe) => {
  const fontes = doMapa(existe.fontes);
  const fatos = doMapa(existe.fatos);
  const operacoes = doMapa(existe.operacoes);
  const indicadores = doMapa(existe.indicadores);
  // Quem monta na ordem que quer pode citar o campo antes de escolher a lista: vale a que o pedido escolhe, ou a de antes.
  const pedida = alteracoes.map((a) => (['escolher_dados', 'olhar_dados'].includes(a?.op) ? codigoDe(a.fonte, fontes) : undefined)).filter(Boolean).at(-1);
  const campos = existe.fontes?.[String(pedida ?? partida?.fonte ?? partida?.olhar?.fonte)]?.campos ?? [];
  const nomes = campos.map((/** @type {any} */ c) => ({ id: c.id, nomes: [c.nome] }));
  // O que o próprio pedido batiza (a coluna, a conta do grupo) também se cita, pelo id ou pelo nome que ele deu.
  const batizados = [partida?.colunas, partida?.olhar?.agrupar?.contas, ...alteracoes.flatMap((a) => (a?.op === 'definir_colunas' ? [a.colunas] : a?.op === 'coluna' ? [[a.coluna]] : a?.op === 'agrupar' ? [a.contas] : []))]
    .flatMap((l) => (Array.isArray(l) ? l : [])).filter((x) => typeof x?.id === 'string');
  // A coluna que o pedido troca aparece duas vezes, com o mesmo id: vale a última.
  const proprios = [...new Map(batizados.map((x) => [x.id, { id: x.id, nomes: [x.nome] }])).values()];
  const daLista = (/** @type {any} */ v) => (proprios.some((x) => x.id === v) ? v : codigoDe(v, nomes));
  /** Numa conta e no texto do aviso, "Total" é a coluna Total antes de ser um campo da lista. @param {any} v */
  const doPedido = (v) => { const id = nomes.some((/** @type {any} */ x) => x.id === v) ? v : codigoDe(v, proprios); return id === v ? daLista(v) : id; };
  const noTexto = (/** @type {any} */ t) => (typeof t === 'string' ? t.replace(/\{([^{}]+)\}/g, (_, n) => `{${doPedido(n)}}`) : t);

  const ultima = (/** @type {string} */ op) => alteracoes.filter((a) => a?.op === op).at(-1);
  const colunas = [ultima('definir_colunas')?.colunas ?? partida?.colunas ?? [], alteracoes.filter((a) => a?.op === 'coluna').map((a) => a.coluna)].flat();
  /** A conta de um relatório agrupado é entre as colunas dele; a de uma lista, entre os campos de cada linha. */
  const naFormula = agrupado({ grupos: ultima('agrupar')?.grupos ?? partida?.grupos, colunas }) ? doPedido : daLista;

  /** @param {any} no @param {(v: any) => any} campoDe @returns {any} */
  const andar = (no, campoDe) => {
    if (Array.isArray(no)) return no.map((x) => andar(x, campoDe));
    if (!ehObjeto(no)) return no;
    const novo = Object.fromEntries(Object.entries(no).map(([k, v]) => {
      if (CITA.has(k) && typeof v === 'string') return [k, campoDe(v)];
      if (CITA_COLUNA.has(k) && typeof v === 'string') return [k, doPedido(v)];
      if (CITA_VARIOS.has(k) && Array.isArray(v)) return [k, v.map((x) => (typeof x === 'string' ? campoDe(x) : andar(x, campoDe)))];
      return [k, andar(v, k === 'formula' ? naFormula : campoDe)];
    }));
    return novo.op !== undefined && typeof novo.campo === 'string' && novo.valor !== undefined ? { ...novo, valor: opcaoDe(novo.valor, campos.find((/** @type {any} */ c) => c.id === novo.campo)) } : novo;
  };
  const agrupa = partida?.tipo !== TIPO_RELATORIO && (partida?.olhar?.agrupar || alteracoes.some((a) => a?.op === 'agrupar'));
  /** O que o lançamento pronto leva: a chave é um campo do controle, não da lista de dados. @param {any} proposta */
  const daProposta = (proposta) => {
    if (!ehObjeto(proposta)) return proposta;
    const operacao = codigoDe(proposta.operacao, operacoes);
    const doControle = existe.operacoes?.[operacao]?.lanca_em ? existe.operacoes[operacao].campos ?? {} : {};
    const corpo = ehObjeto(proposta.corpo) ? Object.fromEntries(Object.entries(proposta.corpo).map(([k, v]) => {
      const id = codigoDe(k, doMapa(doControle));
      return [id, ehObjeto(v) ? { ...andar(v, doPedido), ...(typeof v.texto === 'string' ? { texto: noTexto(v.texto) } : {}) } : opcaoDe(v, doControle[id])];
    })) : proposta.corpo;
    return { ...proposta, ...(operacao === undefined ? {} : { operacao }), ...(corpo === undefined ? {} : { corpo }), ...(proposta.titulo === undefined ? {} : { titulo: noTexto(proposta.titulo) }) };
  };

  return alteracoes.map((a) => {
    if (!ehObjeto(a)) return a;
    switch (a.op) {
      case 'escolher_dados': case 'olhar_dados': return { ...a, ...(a.fonte === undefined ? {} : { fonte: codigoDe(a.fonte, fontes) }) };
      case 'quando_acontecer': return Array.isArray(a.fatos) ? { ...a, fatos: a.fatos.map((/** @type {any} */ f) => codigoDe(f, fatos)) } : a;
      case 'olhar_indicador': return { ...a, ...(a.indicador === undefined ? {} : { indicador: codigoDe(a.indicador, indicadores) }) };
      case 'escolher_indicadores': return Array.isArray(a.ids) ? { ...a, ids: a.ids.map((/** @type {any} */ i) => codigoDe(i, indicadores)) } : a;
      case 'avisar': return ehObjeto(a.aviso) ? { ...a, aviso: { ...a.aviso, ...Object.fromEntries(['titulo', 'texto'].filter((k) => a.aviso[k] !== undefined).map((k) => [k, noTexto(a.aviso[k])])) } } : a;
      case 'propor': return { ...a, proposta: daProposta(a.proposta) };
      // Quem agrupa compara o grupo; o relatório filtra antes de agrupar.
      case 'definir_condicao': return andar(a, agrupa ? doPedido : daLista);
      case 'agrupar': case 'definir_colunas': case 'coluna': return andar(a, daLista);
      case 'ordenar': case 'definir_indicador': return andar(a, doPedido);
      case 'definir_grafico': return Array.isArray(a.grafico?.colunas) ? { ...a, grafico: { ...a.grafico, colunas: a.grafico.colunas.map(doPedido) } } : a;
      case 'remover_coluna': return { ...a, id: doPedido(a.id) };
      default: return a;
    }
  });
};

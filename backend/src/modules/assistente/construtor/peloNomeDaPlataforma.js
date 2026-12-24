/**
 * MAK IA — no relatório e na automação, o que a IA cita pelo nome que a pessoa lê vira o código (D-PROD-833): a lista de
 * dados, o fato, o campo, a opção ("Morte" por `MORTE`). Só quando um, e só um, tem aquele nome; na dúvida fica como veio, e
 * a conferência devolve. Puro.
 */
import { ehObjeto, semAcento } from '../../../../../compartilhado/makStudio/index.js';
import { agrupado, idDoGrupo } from '../../../../../compartilhado/plataforma/relatorios/definicao.js';
import { camposDaRegra } from '../../../../../compartilhado/plataforma/automacoes/definicao.js';
import { TIPO_RELATORIO, metaEscrita } from '../../../../../compartilhado/plataforma/relatorios/index.js';
import { ehNumerico } from '../../../../../compartilhado/plataforma/index.js';
import { nomeDaOpcao } from '../../../../../compartilhado/plataforma/opcoes.js';
import { diaDito } from './escritaDaPlataforma.js';
import { numeroDito } from './valorDito.js';

const DIAS_DITOS = Object.freeze(/** @type {Record<string, any>} */ ({ hoje: { hoje: true }, ontem: { hoje: true, dias: -1 }, amanha: { hoje: true, dias: 1 } }));
const LOGICOS = Object.freeze(/** @type {Record<string, boolean>} */ ({ sim: true, nao: false, verdadeiro: true, falso: false }));
/** O valor de uma regra como se fala: "R$ 1.000,00", "31/12/2026", "hoje", "sim". @param {any} v @param {any} campo @returns {any} */
const valorDaRegra = (v, campo) => {
  if (Array.isArray(v)) return v.map((x) => valorDaRegra(x, campo));
  if (typeof v !== 'string' || !campo || campo.opcoes) return v;
  const chave = semAcento(v);
  if (ehNumerico(campo.tipo)) return numeroDito(v);
  if (campo.tipo === 'data') return Object.hasOwn(DIAS_DITOS, chave) ? DIAS_DITOS[chave] : diaDito(v);
  if (campo.tipo === 'booleano') return Object.hasOwn(LOGICOS, chave) ? LOGICOS[chave] : v;
  return v;
};
const EM_LISTA = Object.freeze(/** @type {Record<string, string>} */ ({ igual: 'em', diferente: 'nao_em' }));
const ESPECIES = ['campo', 'conta', 'formula', 'percentual', 'acumulado', 'anterior', 'variacao'];

const limpo = (/** @type {any} */ v) => semAcento(v).replace(/[.\s]+$/, '');
/** @param {any} v @param {Array<{ id: string, nomes: any[] }>} lista */
export const codigoDe = (v, lista) => {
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
const POR_QUANTO = Object.freeze(/** @type {Record<string, string>} */ ({ dia: 'dia', mes: 'mês', ano: 'ano' }));

/** "Agora a meta é 7 mil": a coluna, e se é teto ou alvo, seguem as de antes. @param {any} v @param {any} antes */
const comODeAntes = (v, antes) => {
  if (!ehObjeto(v) || !antes) return v;
  const nova = metaEscrita(v);
  const velha = metaEscrita(antes);
  return { ...(v.coluna === undefined ? { coluna: antes.coluna } : {}), ...v, ...(ehObjeto(nova) && velha ? { meta: { valor: velha.valor, quando: velha.quando, ...nova } } : {}) };
};

/**
 * Mudar só o período do que a automação olha: a lista continua a mesma, e a soma por grupo também, que é outra alteração.
 * @param {any} partida @param {any[]} alteracoes @returns {any[]}
 */
const comOQueContinua = (partida, alteracoes) => {
  const olhar = partida?.tipo === TIPO_RELATORIO ? null : partida?.olhar;
  if (!olhar) return alteracoes;
  const { agrupar, ...antes } = olhar;
  return alteracoes.flatMap((a) => {
    if (a?.op !== 'olhar_dados' && a?.op !== 'olhar_indicador') return [a];
    const chave = a.op === 'olhar_dados' ? 'fonte' : 'indicador';
    if (antes[chave] === undefined || (a[chave] !== undefined && a[chave] !== antes[chave])) return [a];
    const nova = a[chave] === undefined ? { ...antes, ...a } : a;
    return [nova, ...(agrupar && !alteracoes.some((x) => x?.op === 'agrupar') ? [{ op: 'agrupar', ...agrupar }] : [])];
  });
};

/**
 * @param {any} partida a definição antes deste pedido @param {any[]} alteracoes @param {any} existe o que esta pessoa pode citar @returns {any[]}
 */
export const comOsCodigosDaPlataforma = (partida, alteracoes, existe) => {
  const fontes = doMapa(existe.fontes);
  // "Um cocho foi lido." também se diz "cocho foi lido".
  const fatos = doMapa(existe.fatos).map((f) => ({ ...f, nomes: [...f.nomes, String(f.nomes[0] ?? '').replace(/^(?:uma?|os?|as?)\s+/i, '')] }));
  const operacoes = doMapa(existe.operacoes);
  const indicadores = doMapa(existe.indicadores);
  const relatorios = doMapa(existe.relatorios);
  // Quem monta na ordem que quer pode citar o campo antes de escolher a lista: vale a que o pedido escolhe, ou a de antes.
  const pedida = alteracoes.map((a) => (['escolher_dados', 'olhar_dados'].includes(a?.op) ? codigoDe(a.fonte, fontes) : undefined)).filter(Boolean).at(-1);
  // A automação que olha um indicador cita o que ele tem: o valor, a meta, o período anterior.
  const olha = partida?.tipo === TIPO_RELATORIO ? undefined : alteracoes.filter((a) => ['olhar_dados', 'olhar_indicador', 'olhar_so_o_fato'].includes(a?.op)).at(-1);
  const indicador = !olha ? partida?.olhar?.indicador : olha.op === 'olhar_indicador' ? codigoDe(olha.indicador, indicadores) : undefined;
  const campos = indicador !== undefined ? camposDaRegra({ olhar: { indicador } }, existe) : existe.fontes?.[String(pedida ?? partida?.fonte ?? partida?.olhar?.fonte)]?.campos ?? [];
  const nomes = campos.map((/** @type {any} */ c) => ({ id: c.id, nomes: [c.nome, ...(indicador === undefined ? [] : [c.id])] }));
  // O que o próprio pedido batiza (a coluna, a conta do grupo) também se cita, pelo id ou pelo nome que ele deu.
  const batizados = [partida?.colunas, partida?.olhar?.agrupar?.contas, ...alteracoes.flatMap((a) => (a?.op === 'definir_colunas' ? [a.colunas] : a?.op === 'coluna' ? [[a.coluna]] : a?.op === 'agrupar' ? [a.contas] : []))]
    .flatMap((l) => (Array.isArray(l) ? l : [])).filter((x) => typeof x?.id === 'string');
  // A coluna que o pedido troca aparece duas vezes, com o mesmo id: vale a última.
  const proprios = [...new Map(batizados.map((x) => [x.id, { id: x.id, nomes: [x.nome] }])).values()];
  /** A conta do grupo é número; de texto, mínimo e máximo não há. O que é uma data, a conferência diz. @param {string} id */
  const tipoDaConta = (id) => { const c = batizados.find((x) => x.id === id); const de = campos.find((/** @type {any} */ x) => x.id === c?.campo); return c?.conta && de?.tipo !== 'data' ? { tipo: 'decimal' } : c?.conta ? { tipo: 'data' } : undefined; };
  const daLista = (/** @type {any} */ v) => (proprios.some((x) => x.id === v) ? v : codigoDe(v, nomes));
  /** Numa conta e no texto do aviso, "Total" é a coluna Total antes de ser um campo da lista. @param {any} v */
  const doPedido = (v) => { const id = nomes.some((/** @type {any} */ x) => x.id === v) ? v : codigoDe(v, proprios); return id === v ? daLista(v) : id; };
  const noTexto = (/** @type {any} */ t) => (typeof t === 'string' ? t.replace(/\{([^{}]+)\}/g, (_, n) => `{${doPedido(n)}}`) : t);

  const ultima = (/** @type {string} */ op) => alteracoes.filter((a) => a?.op === op).at(-1);
  const colunas = [ultima('definir_colunas')?.colunas ?? partida?.colunas ?? [], alteracoes.filter((a) => a?.op === 'coluna').map((a) => a.coluna)].flat();
  /** A conta de um relatório agrupado é entre as colunas dele; a de uma lista, entre os campos de cada linha. */
  const naFormula = agrupado({ grupos: ultima('agrupar')?.grupos ?? partida?.grupos, colunas }) ? doPedido : daLista;

  /** "Por mês", sem dizer de quê: a data de que a lista conta o período. @param {any} g */
  const comAData = (g) => {
    const por = !ehObjeto(g) || typeof g.campo !== 'string' || g.por !== undefined || daLista(g.campo) !== g.campo || nomes.some((/** @type {any} */ x) => x.id === g.campo) ? null : semAcento(g.campo).replace(/^por /, '');
    const data = existe.fontes?.[String(pedida ?? partida?.fonte)]?.data;
    return por && Object.hasOwn(POR_QUANTO, por) && data ? { ...g, campo: data, por } : g;
  };
  /** O grupo que vira colunas, como a IA o chama: "vencimento", "mês", "Vencimento por mês" ou o próprio grupo. @param {any} dito */
  const grupoDe = (dito) => {
    const v = ehObjeto(dito) && typeof dito.campo === 'string' ? idDoGrupo({ ...dito, campo: daLista(dito.campo) }) : dito;
    const lista = [ultima('agrupar')?.grupos ?? partida?.grupos ?? []].flat().map(comAData).filter((g) => typeof g?.campo === 'string').map((g) => {
      const campo = daLista(g.campo);
      const nome = campos.find((/** @type {any} */ c) => c.id === campo)?.nome ?? campo;
      const por = POR_QUANTO[g.por ?? 'dia'];
      return { id: idDoGrupo({ ...g, campo }), nomes: [campo, nome, ...(por && g.por ? [g.por, por, `${nome} por ${por}`, `${nome} ${por}`, `${campo} por ${por}`] : [])] };
    });
    return codigoDe(v, lista);
  };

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
    if (novo.op === undefined || typeof novo.campo !== 'string' || novo.valor === undefined) return novo;
    // "valor maior que a meta": num indicador só há números, e o nome escrito no lugar do valor é o outro campo dele.
    const outro = indicador !== undefined && typeof novo.valor === 'string' ? codigoDe(novo.valor, nomes) : null;
    if (outro !== null && campos.some((/** @type {any} */ c) => c.id === outro)) return { ...novo, valor: { campo: outro } };
    const c = campos.find((/** @type {any} */ x) => x.id === novo.campo) ?? tipoDaConta(novo.campo);
    return { ...novo, op: Array.isArray(novo.valor) ? EM_LISTA[novo.op] ?? novo.op : novo.op, valor: valorDaRegra(opcaoDe(novo.valor, c), c) };
  };
  /** "Só mude o nome da coluna Total": o que ela mostra continua. @param {any} a */
  const naColuna = (a) => {
    const antes = !ehObjeto(a.coluna) ? null : (partida?.colunas ?? []).find((/** @type {any} */ c) => c.id === a.coluna.id || c.id === codigoDe(a.coluna.id, (partida.colunas ?? []).map((/** @type {any} */ x) => ({ id: x.id, nomes: [x.nome] }))));
    const coluna = antes && !ESPECIES.some((k) => a.coluna[k] !== undefined) ? { ...antes, ...a.coluna, id: antes.id } : a.coluna;
    return { ...a, coluna, ...(a.antes_de === undefined ? {} : { antes_de: doPedido(a.antes_de) }) };
  };
  /** O aviso escrito só com o que muda é o que já existe, quando só há um; o lançamento pronto guarda o que não veio. @param {any} dados @param {'avisar'|'propor'} tipo */
  const naAcao = (dados, tipo) => {
    if (!ehObjeto(dados)) return dados;
    const deles = (Array.isArray(partida?.entao) ? partida.entao : []).filter((/** @type {any} */ x) => x?.tipo === tipo);
    const pedaco = tipo === 'avisar' ? dados.titulo === undefined || dados.texto === undefined : dados.operacao === undefined;
    const antes = dados.id === undefined ? (pedaco && deles.length === 1 ? deles[0] : null) : deles.find((/** @type {any} */ x) => x.id === dados.id);
    if (!antes) return dados;
    const mesma = tipo === 'propor' && ehObjeto(dados.corpo) && (dados.operacao === undefined || codigoDe(dados.operacao, operacoes) === antes.operacao);
    return { ...dados, id: antes.id, ...(tipo === 'propor' && dados.operacao === undefined ? { operacao: antes.operacao } : {}), ...(mesma ? { corpo: Object.fromEntries(Object.entries({ ...antes.corpo, ...dados.corpo }).filter(([, v]) => v !== null)) } : {}) };
  };
  const agrupa = partida?.tipo !== TIPO_RELATORIO && (partida?.olhar?.agrupar || alteracoes.some((a) => a?.op === 'agrupar'));
  /**
   * A preventiva pronta leva o plano e a leitura, como na tela: sem eles, a revisão feita continuaria vencida e voltaria
   * amanhã. Só a preventiva cumpre um plano; trocar o tipo o tira. @param {any} corpo
   */
  const comOPlano = (corpo) => {
    if (!ehObjeto(corpo) || corpo.tipo === undefined) return corpo;
    const { plano_id: plano, ...resto } = corpo;
    if (corpo.tipo !== 'PREVENTIVA') return ehObjeto(plano) ? resto : corpo;
    const tem = (/** @type {string} */ id) => !agrupa && campos.some((/** @type {any} */ c) => c.id === id);
    if (plano !== undefined || !tem('plano_id')) return corpo;
    return { ...corpo, plano_id: { campo: 'plano_id' }, ...(corpo.leitura === undefined && tem('leitura') ? { leitura: { campo: 'leitura' } } : {}) };
  };
  /** O que o lançamento pronto leva: a chave é um campo do controle, não da lista de dados. @param {any} proposta */
  const daProposta = (proposta) => {
    if (!ehObjeto(proposta)) return proposta;
    const operacao = codigoDe(proposta.operacao, operacoes);
    const doControle = existe.operacoes?.[operacao]?.lanca_em ? existe.operacoes[operacao].campos ?? {} : {};
    const corpo = ehObjeto(proposta.corpo) ? Object.fromEntries(Object.entries(proposta.corpo).map(([k, v]) => {
      const id = codigoDe(k, doMapa(doControle));
      return [id, ehObjeto(v) ? { ...andar(v, doPedido), ...(typeof v.texto === 'string' ? { texto: noTexto(v.texto) } : {}) } : opcaoDe(v, doControle[id])];
    })) : proposta.corpo;
    return { ...proposta, ...(operacao === undefined ? {} : { operacao }), ...(corpo === undefined ? {} : { corpo: operacao === 'manutencao.confirmar' ? comOPlano(corpo) : corpo }), ...(proposta.titulo === undefined ? {} : { titulo: noTexto(proposta.titulo) }) };
  };

  return comOQueContinua(partida, alteracoes).map((a) => {
    if (!ehObjeto(a)) return a;
    switch (a.op) {
      case 'escolher_dados': case 'olhar_dados': return { ...a, ...(a.fonte === undefined ? {} : { fonte: codigoDe(a.fonte, fontes) }) };
      case 'quando_acontecer': return Array.isArray(a.fatos) ? { ...a, fatos: a.fatos.map((/** @type {any} */ f) => codigoDe(f, fatos)) } : a;
      case 'olhar_indicador': return { ...a, ...(a.indicador === undefined ? {} : { indicador: codigoDe(a.indicador, indicadores) }) };
      case 'escolher_indicadores': return Array.isArray(a.ids) ? { ...a, ids: a.ids.map((/** @type {any} */ i) => codigoDe(i, indicadores)), ...(ehObjeto(a.metas) ? { metas: Object.fromEntries(Object.entries(a.metas).map(([i, m]) => [codigoDe(i, indicadores), m])) } : {}) } : a;
      case 'avisar': return ehObjeto(a.aviso) ? { ...a, aviso: { ...naAcao(a.aviso, 'avisar'), ...Object.fromEntries(['titulo', 'texto'].filter((k) => a.aviso[k] !== undefined).map((k) => [k, noTexto(a.aviso[k])])), ...(typeof a.aviso.relatorio === 'string' ? { relatorio: codigoDe(a.aviso.relatorio, relatorios) } : {}) } } : a;
      case 'propor': return { ...a, proposta: daProposta(naAcao(a.proposta, 'propor')) };
      // Quem agrupa compara o grupo; o relatório filtra antes de agrupar.
      case 'definir_condicao': return andar(a, agrupa ? doPedido : daLista);
      case 'agrupar': return andar(Array.isArray(a.grupos) ? { ...a, grupos: a.grupos.map(comAData) } : a, daLista);
      case 'definir_colunas': return andar(a, daLista);
      case 'coluna': return andar(naColuna(a), daLista);
      case 'ordenar': return andar(a, doPedido);
      case 'cruzar': return { ...a, ...(a.grupo === undefined ? {} : { grupo: grupoDe(a.grupo) }) };
      case 'definir_indicador': return { ...a, ...(a.indicador === undefined ? {} : { indicador: andar(comODeAntes(a.indicador, partida?.indicador), doPedido) }) };
      case 'destacar': return Array.isArray(a.destaques) ? { ...a, destaques: a.destaques.map((/** @type {any} */ x) => (ehObjeto(x) ? { ...x, coluna: doPedido(x.coluna) } : x)) } : a;
      case 'definir_grafico': return Array.isArray(a.grafico?.colunas) ? { ...a, grafico: { ...a.grafico, colunas: a.grafico.colunas.map(doPedido) } } : a;
      case 'remover_coluna': return { ...a, id: doPedido(a.id) };
      default: return a;
    }
  });
};

/**
 * Automação — o que a conversa e a tela precisam para montar uma: as sete funções do construtor (alteracoes, vazia,
 * aplicar, conferir, vocabulario, resumir, simular). Sem sessão nem banco. Quem liga ao sistema entrega os nomes de tudo
 * que existe (para o resumo) e, em cada chamada, só o que ESTA pessoa pode ver (`contexto.existe`).
 */
import { TIPOS_COMPARACAO, agregacoesDoTipo, operadoresDoTipo } from '../index.js';
import { ALTERACOES_DA_AUTOMACAO, OPERACOES_DA_AUTOMACAO, aplicarNaAutomacao } from './alteracoes.js';
import { CATEGORIAS, CONTAS_DO_GRUPO, DESTINOS, PRIORIDADES, REPETICOES, TIPO_AUTOMACAO, automacaoVazia, camposDaRegra, conferirAutomacao, doMapa } from './definicao.js';

/** @typedef {import('./definicao.js').OQueExiste} OQueExiste @typedef {{ rotulo: string, valor: string }} Linha */

const DIAS = ['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'];
const OPS = Object.freeze(/** @type {Record<string, string>} */ ({
  igual: 'é', diferente: 'não é', maior: 'maior que', menor: 'menor que', maior_igual: 'a partir de', menor_igual: 'até', entre: 'entre', contem: 'contém', nao_contem: 'não contém', comeca_com: 'começa com', em: 'é um de', nao_em: 'não é nenhum de', vazio: 'está vazio', nao_vazio: 'está preenchido',
}));
const PERIODOS = Object.freeze(/** @type {Record<string, string>} */ ({ hoje: 'hoje', ontem: 'ontem', mes_atual: 'este mês', mes_ate_hoje: 'este mês até hoje', mes_anterior: 'mês passado', ano_atual: 'este ano', ano_ate_hoje: 'este ano até hoje', ano_anterior: 'ano passado' }));
const lista = (/** @type {any[]} */ v) => (v.length < 2 ? String(v[0] ?? '') : `${v.slice(0, -1).join(', ')} e ${v[v.length - 1]}`);

/** @param {any} p */
export const periodoEmPalavras = (p) => (!p ? '' : p.tipo === 'ultimos_dias' ? `últimos ${p.dias} dias` : p.tipo === 'proximos_dias' ? `próximos ${p.dias} dias` : p.tipo === 'intervalo' ? `de ${p.de} a ${p.ate}` : PERIODOS[p.tipo] ?? p.tipo);

/** A condição escrita por extenso. @param {any} c @param {readonly import('./definicao.js').CampoVisto[]} campos @returns {string} */
export const condicaoEmPalavras = (c, campos, dentro = false) => {
  if (!c) return '';
  if (c.nao) return `não (${condicaoEmPalavras(c.nao, campos)})`;
  for (const [g, liga] of /** @type {const} */ ([['e', ' e '], ['ou', ' ou ']])) {
    if (!c[g]) continue;
    const t = c[g].map((/** @type {any} */ x) => condicaoEmPalavras(x, campos, true)).join(liga);
    return dentro && c[g].length > 1 ? `(${t})` : t;
  }
  const nome = (/** @type {string} */ id) => campos.find((x) => x.id === id)?.nome ?? id;
  const valor = (/** @type {any} */ v) => {
    if (v?.hoje) return !v.dias ? 'hoje' : v.dias > 0 ? `hoje mais ${v.dias} dias` : `hoje menos ${-v.dias} dias`;
    return v?.campo ? nome(v.campo) : typeof v === 'boolean' ? (v ? 'sim' : 'não') : String(v);
  };
  return [nome(c.campo), OPS[c.op] ?? c.op, c.valor === undefined ? '' : Array.isArray(c.valor) ? lista(c.valor.map(valor)) : valor(c.valor)].filter(Boolean).join(' ');
};

/** As linhas que a pessoa lê, sem código técnico. @param {any} d @param {OQueExiste} nomes @returns {Linha[]} */
export const resumirAutomacao = (d, nomes) => {
  const campos = camposDaRegra(d, nomes);
  const { quando, olhar } = d;
  const daFonte = doMapa(nomes.fontes, olhar?.fonte);
  const deCampo = (/** @type {string} */ id) => daFonte?.campos.find((c) => c.id === id)?.nome ?? id;
  return [
    { rotulo: 'Nome', valor: String(d.nome ?? '') },
    ...(!quando ? [] : [{
      rotulo: 'Quando',
      valor: quando.tipo === 'horario'
        ? `${quando.dias ? lista([...quando.dias].sort().map((/** @type {number} */ x) => DIAS[x - 1])) : 'todo dia'}, às ${String(quando.hora).padStart(2, '0')}h`
        : lista((quando.fatos ?? []).map((/** @type {string} */ t) => doMapa(nomes.fatos, t)?.nome ?? t)),
    }]),
    ...(!olhar ? [] : [{ rotulo: 'O que olha', valor: [daFonte?.nome ?? doMapa(nomes.indicadores, olhar.indicador)?.nome ?? olhar.fonte ?? olhar.indicador, olhar.so_do_fato ? 'só o registro do fato' : '', periodoEmPalavras(olhar.periodo)].filter(Boolean).join(', ') }]),
    ...(olhar?.agrupar ? [{ rotulo: 'Junta por', valor: `${lista(olhar.agrupar.campos.map(deCampo)) || 'tudo'}: ${lista(olhar.agrupar.contas.map((/** @type {any} */ c) => c.nome || c.id))}` }] : []),
    ...(d.se ? [{ rotulo: 'Se', valor: condicaoEmPalavras(d.se, campos) }] : []),
    ...(d.entao ?? []).map((/** @type {any} */ a) => (a.tipo === 'propor'
      ? { rotulo: 'Deixa pronto', valor: `${a.titulo} (${doMapa(nomes.operacoes, a.operacao)?.nome ?? a.operacao}); só grava com a confirmação de uma pessoa` }
      : { rotulo: 'Avisa', valor: [a.titulo, { quem_ve: 'para quem pode ver os dados', eu: 'só para quem criou', pessoas: `para ${a.para?.pessoas?.length ?? 0} pessoa(s)` }[/** @type {'eu'} */ (a.para?.quem)] ?? '', a.juntar ? 'num aviso só' : 'um por registro'].filter(Boolean).join(', ') })),
    ...(olhar && !olhar.so_do_fato ? [{ rotulo: 'Repete', valor: d.repetir === 'todo_dia' ? 'todo dia, enquanto durar' : 'uma vez; de novo só se parar e voltar' }] : []),
  ];
};

/** O que esta pessoa pode citar. @param {{ existe: OQueExiste }} contexto */
export const vocabularioDaAutomacao = ({ existe }) => ({
  fatos: Object.entries(existe.fatos).map(([id, f]) => ({ id, nome: f.nome, registro_de: Object.entries(existe.fontes).filter(([, x]) => x.registro === f.registro).map(([k]) => k) })),
  dados: Object.entries(existe.fontes).map(([id, f]) => ({
    id, nome: f.nome, campo_do_periodo: f.data ?? null, so_agrupada: !f.registro && !f.chave?.length,
    campos: f.campos.map((c) => ({ id: c.id, nome: c.nome, tipo: c.tipo, ...(c.opcoes ? { opcoes: c.opcoes } : {}), ...(c.unidade_de ? { unidade_de: c.unidade_de } : {}), ...(c.cadastro ? { cadastro: c.cadastro } : {}) })),
  })),
  indicadores: Object.entries(existe.indicadores).map(([id, i]) => ({ id, nome: i.nome, com_periodo: i.com_periodo, recortes: i.recortes })),
  operacoes: Object.entries(existe.operacoes).map(([id, o]) => ({ id, nome: o.nome, campos: o.campos ? Object.entries(o.campos).map(([k, c]) => (c.obrigatorio ? `${k}*` : k)) : null })),
  operadores: Object.fromEntries(['texto', 'opcao', 'inteiro', 'decimal', 'booleano', 'data'].map((t) => [t, operadoresDoTipo(t)])),
  contas: Object.fromEntries(['texto', 'inteiro', 'decimal', 'data'].map((t) => [t, agregacoesDoTipo(t).filter((a) => CONTAS_DO_GRUPO.includes(a))])),
  comparacoes: TIPOS_COMPARACAO, categorias: CATEGORIAS, prioridades: PRIORIDADES, destinos: DESTINOS, repeticoes: REPETICOES,
});

/** @param {{ nomes: () => OQueExiste, simular?: (doc: any, contexto: any) => any }} ligacao  `nomes`: tudo que existe, só para escrever o resumo */
export const criarConstrutorDaAutomacao = ({ nomes, simular }) => Object.freeze({
  tipo: TIPO_AUTOMACAO, nome: 'Automação', alteracoes: ALTERACOES_DA_AUTOMACAO,
  vazia: automacaoVazia, aplicar: aplicarNaAutomacao, conferir: conferirAutomacao, vocabulario: vocabularioDaAutomacao,
  resumir: (/** @type {any} */ d) => resumirAutomacao(d, nomes()), ...(simular ? { simular } : {}),
});

/** Partes da automação que mudam o que ela faz. */
const COM_EFEITO = Object.freeze({ quando: 'quando ela roda', olhar: 'o que ela olha', se: 'a condição', entao: 'o que ela faz', repetir: 'de quanto em quanto tempo repete' });
/**
 * O que muda entre duas versões (nada aqui estraga registro gravado).
 * @param {any} antes @param {any} depois @returns {Array<{ nivel: 'livre'|'atencao', codigo: string, campo: string|null, mensagem: string }>}
 */
export const compararAutomacoes = (antes, depois) => {
  if (!antes) return [];
  const mudou = (/** @type {string} */ k) => JSON.stringify(antes[k] ?? null) !== JSON.stringify(depois[k] ?? null);
  return [
    ...['nome', 'descricao', 'icone', 'categoria'].filter(mudou).map((k) => ({ nivel: /** @type {const} */ ('livre'), codigo: k, campo: null, mensagem: `muda ${k === 'nome' ? 'o nome' : k === 'descricao' ? 'a descrição' : `o ${k}`}` })),
    ...Object.entries(COM_EFEITO).filter(([k]) => mudou(k)).map(([k, oque]) => ({ nivel: /** @type {const} */ ('atencao'), codigo: k, campo: null, mensagem: `muda ${oque}` })),
  ];
};

/** O tipo para o ciclo comum das definições. */
export const TIPO_DE_DEFINICAO_AUTOMACAO = Object.freeze({
  id: TIPO_AUTOMACAO, nome: 'Automação', vazia: automacaoVazia, conferir: conferirAutomacao, operacoes: OPERACOES_DA_AUTOMACAO, comparar: compararAutomacoes,
});

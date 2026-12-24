/**
 * Automação — o que a conversa e a tela precisam para montar uma: as sete funções do construtor (alteracoes, vazia,
 * aplicar, conferir, vocabulario, resumir, simular). Sem sessão nem banco. Quem liga ao sistema entrega os nomes de tudo
 * que existe (para o resumo) e, em cada chamada, só o que ESTA pessoa pode ver (`contexto.existe`).
 */
import { TIPOS_COMPARACAO, agregacoesDoTipo } from '../index.js';
import { condicaoEmPalavras, criarComparar, dadosParaMontar, indicadoresParaMontar, lista, operadoresParaMontar, periodoEmPalavras } from '../palavras.js';
import { nomeDoRecorte } from '../leitura.js';
import { ALTERACOES_DA_AUTOMACAO, OPERACOES_DA_AUTOMACAO, aplicarNaAutomacao } from './alteracoes.js';
import { CATEGORIAS, CONTAS_DO_GRUPO, DESTINOS, PRIORIDADES, REPETICOES, TIPO_AUTOMACAO, automacaoVazia, camposDaRegra, conferirAutomacao, doMapa, horasDo } from './definicao.js';

/** @typedef {import('./definicao.js').OQueExiste} OQueExiste @typedef {{ rotulo: string, valor: string }} Linha */

const DIAS = ['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'];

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
        ? `${quando.dias_do_mes ? `dia ${lista([...quando.dias_do_mes].sort((/** @type {number} */ a, /** @type {number} */ b) => a - b))} de cada mês` : quando.dias ? lista([...quando.dias].sort().map((/** @type {number} */ x) => DIAS[x - 1])) : 'todo dia'}, às ${lista(horasDo(quando).map((h) => `${String(h).padStart(2, '0')}h`))}`
        : lista((quando.fatos ?? []).map((/** @type {string} */ t) => doMapa(nomes.fatos, t)?.nome ?? t)),
    }]),
    ...(!olhar ? [] : [{ rotulo: 'O que olha', valor: [daFonte?.nome ?? doMapa(nomes.indicadores, olhar.indicador)?.nome ?? olhar.fonte ?? olhar.indicador, olhar.so_do_fato ? 'só o registro do fato' : '', periodoEmPalavras(olhar.periodo, daFonte)].filter(Boolean).join(', ') }]),
    ...(Object.keys(olhar?.recorte ?? {}).length ? [{ rotulo: 'Só de um', valor: lista(Object.keys(olhar.recorte).map(nomeDoRecorte)) }] : []),
    ...(olhar?.agrupar ? [{ rotulo: 'Junta por', valor: `${lista(olhar.agrupar.campos.map(deCampo)) || 'tudo'}: ${lista(olhar.agrupar.contas.map((/** @type {any} */ c) => c.nome || c.id))}` }] : []),
    ...(d.se ? [{ rotulo: 'Se', valor: condicaoEmPalavras(d.se, campos) }] : []),
    ...(d.entao ?? []).map((/** @type {any} */ a) => (a.tipo === 'propor'
      ? { rotulo: 'Deixa pronto', valor: `${a.titulo} (${doMapa(nomes.operacoes, a.operacao)?.nome ?? a.operacao}); só grava com a confirmação de uma pessoa` }
      : { rotulo: 'Avisa', valor: [a.titulo, { quem_ve: 'para quem pode ver os dados', eu: 'só para quem criou', pessoas: `para ${a.para?.pessoas?.length ?? 0} pessoa(s)` }[/** @type {'eu'} */ (a.para?.quem)] ?? '', a.juntar ? 'num aviso só' : 'um por registro', a.relatorio ? 'abrindo um relatório' : ''].filter(Boolean).join(', ') })),
    ...(olhar && !olhar.so_do_fato ? [{ rotulo: 'Repete', valor: d.repetir === 'todo_dia' ? 'todo dia, enquanto durar' : 'uma vez; de novo só se parar e voltar' }] : []),
  ];
};

/** O que esta pessoa pode citar. @param {{ existe: OQueExiste }} contexto */
export const vocabularioDaAutomacao = ({ existe }) => ({
  fatos: Object.entries(existe.fatos).map(([id, f]) => ({ id, nome: f.nome, registro_de: Object.entries(existe.fontes).filter(([, x]) => x.registro === f.registro).map(([k]) => k) })),
  dados: dadosParaMontar(existe).map((f) => ({ ...f, so_agrupada: !existe.fontes[f.id].registro && !existe.fontes[f.id].chave?.length })),
  indicadores: indicadoresParaMontar(existe),
  operacoes: Object.entries(existe.operacoes).map(([id, o]) => ({ id, nome: o.nome, campos: o.campos ? Object.entries(o.campos).map(([k, c]) => `${k}${c.obrigatorio ? '*' : ''}${c.nome ? `: ${c.nome} (${c.especie}${c.alvo ? ` ${c.alvo}` : ''}${c.opcoes ? `: ${c.opcoes.map((/** @type {any} */ o) => `${o.id}=${o.nome}`).join(', ')}` : ''})` : ''}`) : null, ...(o.impede ? { impede: o.impede } : {}) })),
  operadores: operadoresParaMontar(),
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
export const compararAutomacoes = criarComparar({ quando: 'quando ela roda', olhar: 'o que ela olha', se: 'a condição', entao: 'o que ela faz', repetir: 'de quanto em quanto tempo repete' });

/** O tipo para o ciclo comum das definições. */
export const TIPO_DE_DEFINICAO_AUTOMACAO = Object.freeze({
  id: TIPO_AUTOMACAO, nome: 'Automação', vazia: automacaoVazia, conferir: conferirAutomacao, operacoes: OPERACOES_DA_AUTOMACAO, comparar: compararAutomacoes,
});

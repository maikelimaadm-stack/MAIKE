/**
 * MAK IA — construtor das automações que existem hoje (D-PROD-591/599): gatilho por fato novo ou por hora, e a ação só
 * grava aviso interno. A definição, a validação e a gravação são as do serviço de automações; nada é refeito aqui.
 *
 * Quando a regra com condição da Plataforma entrar, ela traz o próprio construtor e este sai: a conversa não muda.
 */

import { ATRASO_PADRAO_SEGUNDOS, FONTES, LIMITE_MAXIMO, codificarCursor, lerEventos, tiposPermitidos } from '../../../centralEventos/centralEventos.js';
import { AppError } from '../../../shared/errors/AppError.js';
import { ACOES, normalizarAutomacao, tiposDaAutomacao } from '../../automacoes/automacaoService.js';
import { listarReposicao } from '../../estoqueConsulta/estoqueReposicao.js';
import { aplicadorDe } from './contratoConstrutor.js';

/** A simulação olha para trás este tanto de dias e lê no máximo estas páginas de fatos. */
export const DIAS_SIMULADOS = 7;
const MAX_PAGINAS = 5;
/** Acima disto por dia, a prévia sugere juntar num resumo diário. */
export const AVISOS_DEMAIS_POR_DIA = 10;
const DIA_MS = 86_400_000;
/** O agendador passa a cada 5 minutos e junta num aviso só os fatos do mesmo módulo lidos na passada. */
const PASSADA_MS = 300_000;

const objeto = (/** @type {Record<string, any>} */ properties, /** @type {string[]} */ required = []) => ({ type: 'object', additionalProperties: false, properties, required });
const EVENTOS = { type: 'array', minItems: 1, maxItems: 20, items: { type: 'string', enum: FONTES.map((f) => f.tipo) } };

const OPERACOES = Object.freeze([
  { op: 'definir_nome', descricao: 'O nome da automação, curto, como a pessoa a chamaria.', campos: objeto({ nome: { type: 'string', minLength: 1, maxLength: 120 } }, ['nome']), fazer: (d, a) => ({ ...d, nome: a.nome }) },
  { op: 'quando_acontecer', descricao: 'Roda a cada fato novo destes tipos.', campos: objeto({ eventos: EVENTOS }, ['eventos']), fazer: (d, a) => ({ ...d, gatilho: 'evento', agenda_hora: null, eventos: a.eventos }) },
  { op: 'todo_dia', descricao: 'Roda uma vez por dia nesta hora (0 a 23, no fuso da fazenda).', campos: objeto({ hora: { type: 'integer', minimum: 0, maximum: 23 } }, ['hora']), fazer: (d, a) => ({ ...d, gatilho: 'agenda', agenda_hora: a.hora }) },
  { op: 'incluir_eventos', descricao: 'Passa a olhar também estes tipos de fato.', campos: objeto({ eventos: EVENTOS }, ['eventos']), fazer: (d, a) => ({ ...d, eventos: [...new Set([...d.eventos, ...a.eventos])] }) },
  { op: 'retirar_eventos', descricao: 'Deixa de olhar estes tipos de fato.', campos: objeto({ eventos: EVENTOS }, ['eventos']), fazer: (d, a) => ({ ...d, eventos: d.eventos.filter((/** @type {string} */ t) => !a.eventos.includes(t)) }) },
  { op: 'avisar', descricao: 'O que ela avisa.', campos: objeto({ acao: { type: 'string', enum: Object.keys(ACOES) } }, ['acao']), fazer: (d, a) => ({ ...d, acao: a.acao }) },
  { op: 'ligar', descricao: 'Liga a automação.', campos: objeto({}), fazer: (d) => ({ ...d, ativo: true }) },
  { op: 'desligar', descricao: 'Desliga sem apagar.', campos: objeto({}), fazer: (d) => ({ ...d, ativo: false }) },
]);

const CAMPOS = ['nome', 'gatilho', 'eventos', 'agenda_hora', 'acao', 'ativo'];
const soCampos = (/** @type {any} */ v) => Object.fromEntries(CAMPOS.map((c) => [c, v?.[c] ?? (c === 'eventos' ? [] : null)]));
const nomeDoFato = (/** @type {string} */ tipo) => FONTES.find((f) => f.tipo === tipo)?.descricao ?? tipo;

/** Os fatos dos últimos dias, na ordem, com teto. @param {any} ctx @param {string[]} tipos */
const fatosRecentes = async ({ contexto, empresaId }, tipos) => {
  let depois = codificarCursor({ t: new Date(Date.now() - DIAS_SIMULADOS * DIA_MS).toISOString(), i: '~' });
  /** @type {any[]} */
  let fatos = [];
  for (let pagina = 0; pagina < MAX_PAGINAS; pagina += 1) {
    const r = await lerEventos(contexto, { empresa_id: empresaId, depois, tipos, limite: LIMITE_MAXIMO, atraso_segundos: ATRASO_PADRAO_SEGUNDOS });
    fatos = fatos.concat(r.eventos);
    if (r.completo !== false) return { fatos, cortado: false };
    depois = r.proximo ?? depois;
  }
  return { fatos, cortado: true };
};

/** @type {import('./contratoConstrutor.js').Construtor} */
export const CONSTRUTOR_AUTOMACAO = Object.freeze({
  tipo: 'automacao',
  nome: 'Automação',
  descricao: 'Regra que roda sozinha, com o chat fechado, e grava avisos dentro do sistema. Não lança nada e não manda mensagem para fora.',
  operacoes: { criar: 'automacoes.criar', alterar: 'automacoes.alterar' },
  consulta: { operacao: 'automacoes.consultar', achar: (/** @type {any} */ corpo, /** @type {string} */ id) => corpo?.items?.find((/** @type {any} */ a) => a.id === id) ?? null },
  alteracoes: OPERACOES.map(({ op, descricao, campos }) => ({ op, descricao, campos })),
  vazia: () => ({ nome: '', gatilho: null, eventos: [], agenda_hora: null, acao: 'aviso_eventos', ativo: true }),
  aplicar: aplicadorDe(OPERACOES),
  conferir: (definicao, { autorizacao }) => {
    /** @type {import('./contratoConstrutor.js').Problema[]} */
    const problemas = [];
    try {
      const { agenda_hora, ...resto } = definicao;
      const a = normalizarAutomacao({ ...resto, ...(agenda_hora === null ? {} : { agenda_hora }) });
      // Agenda de resumo sem nenhum tipo de fato rodaria todo dia sem nunca avisar.
      if (a.acao === 'aviso_eventos' && !a.eventos.length) problemas.push({ codigo: 'sem_eventos', caminho: 'eventos', mensagem: 'escolha ao menos um tipo de fato para resumir' });
      const podeLer = new Set(tiposPermitidos(autorizacao).map((f) => f.tipo));
      const negados = tiposDaAutomacao(a).filter((/** @type {string} */ t) => !podeLer.has(t));
      if (negados.length) problemas.push({ codigo: 'sem_permissao', caminho: 'eventos', mensagem: `esta pessoa não pode ler: ${negados.map(nomeDoFato).join(', ')}` });
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      problemas.push({ codigo: 'invalida', caminho: String(/** @type {any} */ (e).details?.field ?? ''), mensagem: e.message });
    }
    return { problemas };
  },
  vocabulario: ({ autorizacao }) => ({
    eventos: tiposPermitidos(autorizacao).map((f) => ({ tipo: f.tipo, descricao: f.descricao })),
    acoes: Object.entries(ACOES).map(([acao, a]) => ({ acao, descricao: a.descricao })),
  }),
  resumir: (d) => [
    { rotulo: 'Nome', valor: d.nome },
    { rotulo: 'Quando roda', valor: d.gatilho === 'agenda' ? `todo dia às ${String(d.agenda_hora).padStart(2, '0')}h, no fuso da fazenda` : 'a cada fato novo' },
    ...(d.eventos.length ? [{ rotulo: 'Fatos que olha', valor: d.eventos.map(nomeDoFato).join(', ') }] : []),
    { rotulo: 'O que faz', valor: ACOES[/** @type {keyof typeof ACOES} */ (d.acao)]?.descricao ?? d.acao },
    { rotulo: 'Ligada', valor: d.ativo ? 'sim' : 'não' },
  ],
  simular: async (d, ctx) => {
    if (d.acao === 'aviso_reposicao') {
      const { items } = await listarReposicao(ctx.contexto, { empresa_id: ctx.empresaId, so_pedindo: true });
      const nomes = items.slice(0, 3).map((/** @type {any} */ i) => `${i.produto_nome} (${i.local_nome})`).join(', ');
      return { linhas: [{ rotulo: 'Se rodasse agora', valor: items.length ? `avisaria ${items.length} ${items.length === 1 ? 'produto' : 'produtos'}: ${nomes}${items.length > 3 ? '…' : ''}` : 'nenhum produto pede reposição' }] };
    }
    const { fatos, cortado } = await fatosRecentes(ctx, d.eventos);
    // Por fato novo, um aviso por módulo a cada passada do agendador; por agenda, um por módulo e por dia.
    const janela = d.gatilho === 'agenda' ? DIA_MS : PASSADA_MS;
    const avisos = new Set(fatos.map((f) => `${Math.floor(new Date(f.ocorrido_em).getTime() / janela)}|${f.modulo}`)).size;
    const quantos = `${cortado ? 'mais de ' : ''}${fatos.length}`;
    return {
      linhas: [{ rotulo: `Últimos ${DIAS_SIMULADOS} dias`, valor: fatos.length ? `${quantos} ${fatos.length === 1 ? 'fato' : 'fatos'}, cerca de ${avisos} ${avisos === 1 ? 'aviso' : 'avisos'}` : 'nenhum fato: não teria avisado' }],
      avisos: d.gatilho === 'evento' && avisos > AVISOS_DEMAIS_POR_DIA * DIAS_SIMULADOS ? ['avisaria muitas vezes por dia; ofereça trocar por um resumo diário'] : [],
    };
  },
  corpo: (d) => ({ ...soCampos(d) }),
  deCorpo: soCampos,
  deRegistro: soCampos,
});

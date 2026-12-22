/**
 * Automação — a lista fechada de alterações sobre o rascunho: o único caminho de mudança, para a tela e para a conversa.
 * Cada operação só escreve a parte que ela nomeia; quem diz se ficou certo é a conferência.
 */
import { ErroPlataforma } from '../erros.js';

const ehObjeto = (/** @type {any} */ v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const copia = (/** @type {any} */ v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
/** @param {string} mensagem @returns {never} */
const recusar = (mensagem) => { throw new ErroPlataforma('ALTERACAO_INVALIDA', mensagem); };
const LIMITE = 200;

/** O id da ação nasce sozinho quando não vem. @param {any[]} acoes @param {string} base */
const novoId = (acoes, base) => { for (let n = 1; ; n += 1) if (!acoes.some((a) => a.id === `${base}_${n}`)) return `${base}_${n}`; };
const porAcao = (/** @type {any} */ d, /** @type {any} */ dados, /** @type {'avisar'|'propor'} */ tipo, /** @type {any} */ padrao) => {
  if (!ehObjeto(dados)) recusar('faltam os dados da ação');
  const acoes = Array.isArray(d.entao) ? d.entao : [];
  const i = acoes.findIndex((/** @type {any} */ a) => a.id === dados.id);
  if (i >= 0 && acoes[i].tipo !== tipo) recusar(`a ação ${dados.id} é de outro tipo`);
  const nova = { ...(i < 0 ? { id: dados.id ?? novoId(acoes, tipo), tipo, ...padrao } : acoes[i]), ...copia(dados), tipo };
  if (nova.id === null || nova.id === undefined) nova.id = novoId(acoes, tipo);
  d.entao = i < 0 ? [...acoes, nova] : acoes.map((/** @type {any} */ a, /** @type {number} */ n) => (n === i ? nova : a));
};
/** Opcionais: só entram quando vieram. @param {any} a @param {string[]} chaves */
const queVieram = (a, chaves) => Object.fromEntries(chaves.filter((k) => a[k] !== undefined && a[k] !== null).map((k) => [k, copia(a[k])]));

/** @type {Readonly<Record<string, (d: any, a: any) => void>>} */
export const OPERACOES_DA_AUTOMACAO = Object.freeze({
  quando_acontecer: (d, a) => { d.quando = { tipo: 'fato', fatos: copia(a.fatos ?? []) }; },
  no_horario: (d, a) => { d.quando = { tipo: 'horario', hora: a.hora, ...queVieram(a, ['dias']) }; if (d.olhar) delete d.olhar.so_do_fato; },
  olhar_dados: (d, a) => {
    if (d.olhar?.fonte !== a.fonte) d.se = null;
    d.olhar = { fonte: a.fonte, ...queVieram(a, ['periodo', 'recorte', 'so_do_fato']) };
  },
  olhar_indicador: (d, a) => {
    if (d.olhar?.indicador !== a.indicador) d.se = null;
    d.olhar = { indicador: a.indicador, ...queVieram(a, ['periodo', 'recorte']) };
  },
  olhar_so_o_fato: (d) => { d.olhar = null; d.se = null; },
  agrupar: (d, a) => {
    if (!d.olhar?.fonte) recusar('escolha primeiro a lista de dados');
    if (a.campos === null) delete d.olhar.agrupar;
    else d.olhar.agrupar = { campos: copia(a.campos ?? []), contas: copia(a.contas ?? []) };
  },
  definir_condicao: (d, a) => { d.se = copia(a.condicao ?? null); },
  avisar: (d, a) => porAcao(d, a.aviso, 'avisar', { titulo: '', texto: '', categoria: 'alerta', prioridade: 'normal', juntar: true, para: { quem: 'quem_ve' } }),
  propor: (d, a) => porAcao(d, a.proposta, 'propor', { titulo: '', operacao: '', corpo: {} }),
  remover_acao: (d, a) => {
    if (!d.entao?.some((/** @type {any} */ x) => x.id === a.id)) recusar(`a ação não existe: ${a.id}`);
    d.entao = d.entao.filter((/** @type {any} */ x) => x.id !== a.id);
  },
  repetir: (d, a) => { d.repetir = a.como; },
});

/** O que toda definição aceita (o ciclo das definições tem a dele; esta é para quem usa a automação sozinha). */
const definirDados = (/** @type {any} */ d, /** @type {any} */ a) => {
  if (!ehObjeto(a.dados)) recusar('faltam os dados');
  for (const [k, v] of Object.entries(a.dados)) {
    if (!['nome', 'descricao', 'icone', 'categoria'].includes(k)) recusar(`"${k}" não muda por aqui`);
    if (v === null && k !== 'nome') delete d[k]; else d[k] = copia(v);
  }
};

/** As alterações explicadas para quem monta (tela ou IA). */
export const ALTERACOES_DA_AUTOMACAO = Object.freeze([
  { op: 'definir_dados', descricao: 'Muda nome e descrição', exemplo: { dados: { nome: 'Contas que vencem', descricao: 'Avisa três dias antes' } } },
  { op: 'quando_acontecer', descricao: 'Roda a cada fato novo destes tipos', exemplo: { fatos: ['estoque.saida_confirmada'] } },
  { op: 'no_horario', descricao: 'Roda nesta hora (0 a 23, no fuso da fazenda); dias da semana de 1 (segunda) a 7 (domingo), ou todos', exemplo: { hora: 7, dias: [1, 2, 3, 4, 5] } },
  { op: 'olhar_dados', descricao: 'Escolhe a lista de dados. Com so_do_fato, olha só o registro que o fato criou ou mudou. Trocar de lista apaga a condição', exemplo: { fonte: 'financeiro.titulos', periodo: { tipo: 'proximos_dias', dias: 3 } } },
  { op: 'olhar_indicador', descricao: 'Escolhe um indicador; a condição usa valor, anterior e variacao (%)', exemplo: { indicador: 'rebanho.mortalidade', periodo: { tipo: 'mes_atual' } } },
  { op: 'olhar_so_o_fato', descricao: 'Não olha dados: avisa o resumo do que aconteceu', exemplo: {} },
  { op: 'agrupar', descricao: 'Junta as linhas por campos e faz contas (soma, media, minimo, maximo, contagem, contagem_distinta); campos nulo desfaz', exemplo: { campos: ['produto', 'local', 'unidade'], contas: [{ id: 'saldo_total', nome: 'Saldo', conta: 'soma', campo: 'quantidade' }] } },
  { op: 'definir_condicao', descricao: 'O SE, sobre os campos do que ela olha: regras { campo, op, valor } em grupos e, ou, nao', exemplo: { condicao: { e: [{ campo: 'direcao', op: 'igual', valor: 'PAGAR' }, { campo: 'situacao', op: 'em', valor: ['ABERTO', 'PARCIAL'] }] } } },
  { op: 'avisar', descricao: 'Cria ou muda um aviso interno. {campo} no texto vira o valor. juntar = um aviso só com a lista; para.quem: quem_ve (todos que podem ver os dados), eu ou pessoas', exemplo: { aviso: { titulo: 'Contas que vencem em 3 dias', texto: '{parceiro}: {saldo} em {vencimento}', categoria: 'financeiro', prioridade: 'alta', juntar: true, para: { quem: 'quem_ve' } } } },
  { op: 'propor', descricao: 'Deixa um lançamento pronto para uma pessoa confirmar; valores: constante, { campo }, { texto } ou { hoje, dias }', exemplo: { proposta: { titulo: 'Revisão de {bem}', operacao: 'manutencao.confirmar', corpo: { bem_id: { campo: 'bem_id' }, tipo: 'PREVENTIVA', descricao: { texto: 'Revisão de {bem}' }, data: { hoje: true } } } } },
  { op: 'remover_acao', descricao: 'Tira um aviso ou uma proposta', exemplo: { id: 'avisar_1' } },
  { op: 'repetir', descricao: 'quando_comecar: avisa uma vez enquanto a situação durar; todo_dia: lembra todo dia', exemplo: { como: 'todo_dia' } },
]);

/**
 * Tudo ou nada, numa cópia.
 * @param {any} definicao @param {any[]} alteracoes
 * @returns {{ ok: true, definicao: any } | { ok: false, problemas: Array<{ indice: number, codigo: string, caminho: string, mensagem: string }> }}
 */
export const aplicarNaAutomacao = (definicao, alteracoes) => {
  const nao = (/** @type {number} */ indice, /** @type {string} */ codigo, /** @type {string} */ mensagem) => ({ ok: /** @type {const} */ (false), problemas: [{ indice, codigo, caminho: `alteracoes[${indice}]`, mensagem }] });
  if (!Array.isArray(alteracoes) || !alteracoes.length || alteracoes.length > LIMITE) return nao(0, 'formato', `envie de 1 a ${LIMITE} alterações`);
  const nova = copia(definicao);
  const operacoes = { definir_dados: definirDados, ...OPERACOES_DA_AUTOMACAO };
  for (const [i, original] of alteracoes.entries()) {
    if (!ehObjeto(original) || !Object.hasOwn(operacoes, String(original.op))) return nao(i, 'operacao_desconhecida', `use uma de: ${Object.keys(operacoes).join(', ')}`);
    try { operacoes[/** @type {keyof typeof operacoes} */ (original.op)](nova, copia(original)); } catch (e) {
      if (!(e instanceof ErroPlataforma)) throw e;
      return nao(i, e.codigo.toLowerCase(), e.message);
    }
  }
  return { ok: true, definicao: nova };
};

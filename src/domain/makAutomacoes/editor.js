/**
 * Automações (D-PROD-737) — da definição para os campos da tela e de volta. Puro. Quem muda o documento é a lista fechada de
 * alterações do servidor (`aplicarNaAutomacao`); aqui só se escolhe qual delas o toque da pessoa pede.
 *
 * O que a tela não sabe desenhar (condição dentro de condição, contas de grupo, lançamento montado na conversa) continua no
 * documento e aparece escrito, para nunca sumir ao salvar.
 */
import { t } from '@/lib/i18n';
import { decimalNoCampo, diaNaTela } from '@/lib/regional/formato';
import { comData } from '@/domain/makStudio/documento';
import { camposDoMotor, dataDoPeriodo, datasDoPeriodo, limitaData } from '../../../compartilhado/plataforma/leitura.js';
import { agregacoesDoTipo, ehNumerico, validarCondicao } from '../../../compartilhado/plataforma/index.js';
import { citados } from '../../../compartilhado/plataforma/relatorios/definicao.js';
import { O_QUE_SEPARA, nomeDaConta } from '@/domain/makRelatorios/palavras';
import { campoSeSoma } from '@/domain/makRelatorios/somas';
import { hojeNoFuso } from '@/lib/diaCivil';
import { CONTAS_DO_GRUPO, LIMITES_AUTOMACAO, aplicarNaAutomacao, automacaoVazia, camposDaRegra, conferirAutomacao, marcasDoTexto } from '../../../compartilhado/plataforma/automacoes/index.js';
import { condicaoEmPalavras } from '../../../compartilhado/plataforma/palavras.js';
import { moduloDaOperacao, modulosParaLancar, registroNovo, semOQueSumiu } from './lancamento.js';
import { nomeDaOpcao, nomeDoFato } from './palavras.js';

/** @typedef {import('../../../compartilhado/plataforma/automacoes/definicao.js').OQueExiste} OQueExiste @typedef {import('../../../compartilhado/plataforma/automacoes/definicao.js').CampoVisto} CampoVisto */
/** @typedef {{ campo?: string, op?: string, valor?: any }} Regra @typedef {{ regra: any, propria: boolean, grupo?: { modo: 'e'|'ou', regras: any[] }|null }} LinhaDaCondicao  `propria`: só se lê e se tira; `grupo`: condições juntas */

const doMapa = (/** @type {any} */ mapa, /** @type {any} */ id) => (typeof id === 'string' && mapa && Object.hasOwn(mapa, id) ? mapa[id] : null);

// ── O que ela olha ──
/** @param {any} doc */
export const olharEscolhido = (doc) => (doc?.olhar?.fonte ? `f:${doc.olhar.fonte}` : doc?.olhar?.indicador ? `i:${doc.olhar.indicador}` : '');
/** O fato escolhido criou ou mudou um registro desta lista? @param {any} doc @param {OQueExiste} existe @param {string} fonte */
export const podeSoDoFato = (doc, existe, fonte) => {
  const registro = doMapa(existe.fontes, fonte)?.registro;
  const fatos = doc?.quando?.tipo === 'fato' ? doc.quando.fatos ?? [] : [];
  // Cancelado ou excluído, o registro já saiu da lista: sozinho, esse fato não acha nada.
  if (fatos.every((/** @type {string} */ f) => doMapa(existe.fatos, f)?.desfaz)) return false;
  return Boolean(registro) && fatos.length > 0 && fatos.every((/** @type {string} */ f) => doMapa(existe.fatos, f)?.registro === registro);
};
/** @param {any} doc @param {OQueExiste} existe @returns {Array<{ value: string, label: string }>} */
export const opcoesDoOlhar = (doc, existe) => {
  const porNome = (/** @type {{ label: string }} */ a, /** @type {{ label: string }} */ b) => a.label.localeCompare(b.label);
  return [
    { value: '', label: doc?.quando?.tipo === 'fato' ? t('automation.soOQueAconteceu', 'Só o que aconteceu') : t('automation.nadaSoAHora', 'Nada, só o horário') },
    ...Object.entries(existe.fontes).map(([id, f]) => ({ value: `f:${id}`, label: f.nome })).sort(porNome),
    ...Object.entries(existe.indicadores).map(([id, i]) => ({ value: `i:${id}`, label: t('automation.indicador', 'Indicador: {{nome}}', { nome: i.nome }) })).sort(porNome),
  ];
};
/**
 * O que vence se olha para a frente; o que já aconteceu, para trás. Num horário fixo é o dia de ontem: de manhã, o de hoje ainda
 * nem foi lançado. @param {any} doc @param {any} fonte
 */
const periodoInicial = (doc, fonte) => comData(fonte, dataDoPeriodo(fonte, null)?.adiante ? { tipo: 'proximos_dias', dias: 3 } : { tipo: doc?.quando?.tipo === 'fato' ? 'hoje' : 'ontem' });
/** O documento com a data do período escrita, quando a lista pede. @param {any} doc @param {OQueExiste|null} existe */
export const comDataEscrita = (doc, existe) => {
  const f = existe && doc.olhar?.periodo && !doc.olhar.periodo.campo ? doMapa(existe.fontes, doc.olhar.fonte) : null;
  return f?.periodo_livre && datasDoPeriodo(f).length ? { ...doc, olhar: { ...doc.olhar, periodo: comData(f, doc.olhar.periodo) } } : doc;
};
/** @param {any} doc @param {OQueExiste} existe @param {string} escolha @returns {any[]} */
export const escolherOlhar = (doc, existe, escolha) => {
  if (!escolha) return [{ op: 'olhar_so_o_fato' }];
  const id = escolha.slice(2);
  if (escolha.startsWith('i:')) return [{ op: 'olhar_indicador', indicador: id, ...(existe.indicadores[id]?.com_periodo ? { periodo: existe.indicadores[id].periodo_padrao ?? { tipo: 'mes_atual' } } : {}) }];
  if (podeSoDoFato(doc, existe, id)) return [{ op: 'olhar_dados', fonte: id, so_do_fato: true }];
  const olhar = { fonte: id, ...(existe.fontes[id]?.natureza === 'fato' ? { periodo: periodoInicial(doc, existe.fontes[id]) } : {}) };
  const novo = { ...doc, olhar, se: null };
  return [{ op: 'olhar_dados', ...olhar }, ...(soSeLeSomada(novo, existe) ? comecarAJuntar(novo, existe) : [])];
};
/** Mudar o período, ou olhar só o registro do fato, sem trocar de lista. @param {any} doc @param {{ periodo?: any, so_do_fato?: boolean, recorte?: Record<string, string>|null }} parte @returns {any[]} */
export const mudarLeitura = (doc, parte) => {
  const { agrupar, ...olhar } = { ...doc.olhar, ...parte };
  const limpo = Object.fromEntries(Object.entries(olhar).filter(([, v]) => v !== undefined && v !== false && v !== null));
  return [{ op: olhar.fonte ? 'olhar_dados' : 'olhar_indicador', ...limpo }, ...(agrupar ? [{ op: 'agrupar', ...agrupar }] : [])];
};
/**
 * Pode escolher período? E pode ficar sem? `datas`: por quais ele pode valer. A lista que perdeu a data ainda mostra o período que
 * ficou, para dar como tirar. @param {any} doc @param {OQueExiste} existe @returns {{ tem: boolean, livre: boolean, datas: CampoVisto[] }}
 */
export const periodoDoOlhar = (doc, existe) => {
  const { olhar } = doc ?? {};
  if (olhar?.indicador) return { tem: existe.indicadores[olhar.indicador]?.com_periodo === true, livre: false, datas: [] };
  const f = doMapa(existe.fontes, olhar?.fonte);
  const datas = f ? datasDoPeriodo(f).map((id) => /** @type {CampoVisto} */ (f.campos.find((/** @type {any} */ c) => c.id === id))) : [];
  return { tem: (datas.length > 0 || Boolean(olhar?.periodo)) && olhar?.so_do_fato !== true, livre: f?.natureza !== 'fato' || f.periodo_livre === true || !datas.length || limitaData(doc.se, String(f.data)), datas };
};

// ── Juntar e somar ──
/** @param {any} doc @param {OQueExiste} existe @returns {readonly CampoVisto[]} */
const camposDaLista = (doc, existe) => doMapa(existe.fontes, doc?.olhar?.fonte)?.campos ?? [];
/** Por que campos dá para juntar: uma quantidade não separa nada. @param {any} doc @param {OQueExiste} existe */
export const camposParaJuntar = (doc, existe) => camposParaEscolher(camposDaLista(doc, existe)).filter((c) => !['decimal', 'instante'].includes(c.tipo));
/** O que dá para fazer com cada campo. Contar não olha campo nenhum. @param {any} doc @param {OQueExiste} existe @param {string} conta */
export const camposDaConta = (doc, existe, conta) => (conta === 'contagem' ? [] : camposParaEscolher(camposDaLista(doc, existe)).filter((c) => agregacoesDoTipo(c.tipo).includes(conta)));
/** @param {any} doc @param {OQueExiste} existe @returns {string[]} */
export const contasDaTela = (doc, existe) => CONTAS_DO_GRUPO.filter((c) => c === 'contagem' || camposDaConta(doc, existe, c).length > 0);
/** @param {any} doc @param {OQueExiste} existe @param {string} conta @param {string} [campo] @param {readonly any[]} [outras] */
export const contaNova = (doc, existe, conta, campo, outras = []) => {
  const servem = camposDaConta(doc, existe, conta);
  const de = servem.find((c) => c.id === campo) ?? (conta === 'soma' ? servem.find(campoSeSoma) : undefined) ?? servem[0];
  const base = conta === 'contagem' ? 'quantos' : `${conta}_${de?.id}`.slice(0, 36).replace(/_+$/, '');
  const usados = new Set([...camposDaLista(doc, existe).map((c) => c.id), ...outras.map((c) => c.id)]);
  let id = base;
  for (let n = 2; usados.has(id); n += 1) id = `${base}_${n}`;
  return { id, nome: conta === 'contagem' ? nomeDaConta(conta) : conta === 'soma' ? de?.nome : `${de?.nome} (${nomeDaConta(conta).toLowerCase()})`, conta, ...(conta === 'contagem' ? {} : { campo: de?.id }) };
};
/**
 * Outra conta, ou outro campo, no lugar da que está: o id fica, e com ele a condição e o texto que a citam. Só muda de id quando
 * o resultado deixa de ser número (o maior dia), porque a condição não serviria mais.
 * @param {any} doc @param {OQueExiste} existe @param {readonly any[]} contas @param {number} i @param {string} conta @param {string} [campo] @returns {any[]}
 */
export const trocarConta = (doc, existe, contas, i, conta, campo) => {
  const nova = contaNova(doc, existe, conta, campo, contas.filter((_, n) => n !== i));
  const numero = (/** @type {any} */ c) => { const r = camposDaRegra({ ...doc, olhar: { ...doc.olhar, agrupar: { campos: [], contas: [c] } } }, existe)[0]; return Boolean(r && ehNumerico(r.tipo)); };
  return contas.map((c, n) => (n !== i ? c : numero(c) && numero(nova) ? { ...nova, id: c.id } : nova));
};
/**
 * Junta os registros e faz contas. Litro não se soma com quilo: a coluna da unidade entra junto. A condição que citava o que
 * não existe mais sai. @param {any} doc @param {OQueExiste} existe @param {{ campos: string[], contas: any[] }|null} agrupar nulo volta a um caso por registro @returns {any[]}
 */
export const juntarPor = (doc, existe, agrupar) => {
  const campos = camposDaLista(doc, existe);
  const unidades = (agrupar?.contas ?? []).flatMap((c) => { const de = c.conta.startsWith('contagem') ? null : campos.find((x) => x.id === c.campo); return de?.unidade_de ? [de.unidade_de] : []; });
  const todos = agrupar ? { campos: [...new Set([...agrupar.campos, ...unidades])].slice(0, LIMITES_AUTOMACAO.grupos), contas: agrupar.contas } : null;
  const depois = { ...doc, olhar: { ...doc.olhar, agrupar: todos ?? undefined } };
  const ha = new Set(camposDaRegra(depois, existe).map((c) => c.id));
  const { modo, linhas } = lerCondicoes(doc.se, camposDaRegra(doc, existe));
  const ficam = linhas.filter((l) => [...citados(l.regra)].every((c) => ha.has(c)));
  return [{ op: 'agrupar', ...(todos ?? { campos: null }) }, ...(ficam.length !== linhas.length ? [{ op: 'definir_condicao', condicao: escreverCondicoes({ modo, linhas: ficam }) }] : [])];
};
/** Por quem se começa a juntar, nas listas em que o primeiro campo diz pouco: o gasto é de cada produto, e não de "entrada" e "saída". */
const QUEM_SE_JUNTA = Object.freeze(/** @type {Record<string, string>} */ ({
  'estoque.movimentos': 'produto', 'financeiro.titulos': 'parceiro', 'financeiro.baixas': 'parceiro', 'financeiro.itens': 'item', 'financeiro.por_natureza': 'natureza',
  'rebanho.grupos': 'pasto', 'rebanho.movimentos': 'pasto', 'rebanho.acontecimentos': 'categoria', 'rebanho.entradas': 'fornecedor', 'tarefas.lancamentos': 'responsavel',
  'atividades.produtos': 'produto', 'atividades.maquinas': 'bem', 'atividades.pessoas': 'pessoa', 'patrimonio.diario': 'bem', 'patrimonio.preventivas': 'bem',
}));
/** Um começo que já diz alguma coisa: quantos e a soma do primeiro número, por quem é. A pagar e a receber, ou entrada e saída, não se somam: o lado entra junto. @param {any} doc @param {OQueExiste} existe @returns {any[]} */
export const comecarAJuntar = (doc, existe) => {
  const servem = camposParaJuntar(doc, existe).filter((c) => ['texto', 'opcao'].includes(c.tipo));
  const quem = servem.find((c) => c.id === QUEM_SE_JUNTA[doc.olhar?.fonte ?? '']) ?? servem[0];
  const numero = camposDaConta(doc, existe, 'soma').find(campoSeSoma);
  const separa = numero ? camposParaJuntar(doc, existe).find((c) => c.id === O_QUE_SEPARA[doc.olhar?.fonte ?? '']) : undefined;
  const quantos = contaNova(doc, existe, 'contagem');
  return juntarPor(doc, existe, { campos: [...new Set([quem?.id, separa?.id].filter(Boolean))], contas: [quantos, ...(numero ? [contaNova(doc, existe, 'soma', numero.id, [quantos])] : [])] });
};
/** A lista que só se lê somada: um registro dela sozinho não quer dizer nada. @param {any} doc @param {OQueExiste} existe */
export const soSeLeSomada = (doc, existe) => { const f = doMapa(existe.fontes, doc?.olhar?.fonte); return Boolean(f) && !f.registro && !f.chave?.length; };

// ── Quando ──
/** A mesma lista, lida de novo sem "só o do fato": a máquina, o produto ou o depósito escolhido continua. @param {any} doc o de antes @param {OQueExiste} existe @param {any} depois @returns {any[]} */
const relerSemOFato = (doc, existe, depois) => escolherOlhar(depois, existe, olharEscolhido(doc)).map((o) => (o.op === 'olhar_dados' && doc.olhar.recorte ? { ...o, recorte: doc.olhar.recorte } : o));
/** Trocar o gatilho leva junto o que só servia ao antigo. @param {any} doc @param {OQueExiste} existe @param {'fato'|'horario'} tipo @returns {any[]} */
export const trocarGatilho = (doc, existe, tipo) => {
  if (tipo === 'horario') {
    // "Hoje" servia ao fato, que roda na hora; de manhã ainda não há nada de hoje.
    const semPeriodo = doc.olhar?.so_do_fato ? relerSemOFato(doc, existe, { quando: { tipo: 'horario' } })
      : doc.olhar?.periodo?.tipo === 'hoje' && doc.olhar.fonte ? mudarLeitura(doc, { periodo: { ...doc.olhar.periodo, tipo: 'ontem' } }) : [];
    // Sem nada para olhar não há condição: a que falava do fato ficaria escondida, impedindo de publicar.
    return [{ op: 'no_horario', hora: 7 }, ...semPeriodo, ...(!doc.olhar && doc.se ? [{ op: 'definir_condicao', condicao: null }] : [])];
  }
  return escolherFatos(doc, existe, [Object.keys(existe.fatos).includes('abastecimento.confirmado') ? 'abastecimento.confirmado' : Object.keys(existe.fatos)[0]].filter(Boolean));
};
/** @param {any} doc @param {OQueExiste} existe @param {string[]} fatos @returns {any[]} */
export const escolherFatos = (doc, existe, fatos) => {
  const novo = { ...doc, quando: { tipo: 'fato', fatos } };
  const so = doc.olhar?.so_do_fato === true && !podeSoDoFato(novo, existe, doc.olhar.fonte);
  return [{ op: 'quando_acontecer', fatos }, ...(so ? relerSemOFato(doc, existe, novo) : [])];
};

// ── Se ──
const DA_TELA = Object.freeze(/** @type {Record<string, string[]>} */ ({
  texto: ['igual', 'diferente', 'contem', 'nao_contem', 'comeca_com', 'vazio', 'nao_vazio'], opcao: ['igual', 'diferente', 'em', 'nao_em', 'vazio', 'nao_vazio'], booleano: ['igual'],
  inteiro: ['maior', 'menor', 'maior_igual', 'menor_igual', 'entre', 'igual', 'diferente', 'vazio', 'nao_vazio'], decimal: ['maior', 'menor', 'maior_igual', 'menor_igual', 'entre', 'igual', 'diferente', 'vazio', 'nao_vazio'],
  data: ['menor', 'menor_igual', 'igual', 'maior_igual', 'maior', 'entre', 'vazio', 'nao_vazio'],
  // Data com hora não se compara com um dia: para isso o módulo traz o dia dela, num campo à parte.
  instante: ['nao_vazio', 'vazio'],
}));
/** @param {string} tipo */
export const operadoresDaTela = (tipo) => DA_TELA[tipo] ?? DA_TELA.texto;
export const SEM_VALOR = Object.freeze(['vazio', 'nao_vazio']);
export const DE_LISTA = Object.freeze(['em', 'nao_em']);
/** Os que comparam um campo com outro do mesmo registro: gasto maior que orçado. */
const COM_CAMPO = Object.freeze(['maior', 'menor', 'maior_igual', 'menor_igual', 'igual', 'diferente']);
const DE_CAMPO = ':campo';
/** O que a escolha da comparação mostra: a operação e, com outro campo do outro lado, a marca disso. @param {any} regra */
export const comparacaoDa = (regra) => (ehCampo(regra?.valor) ? `${regra.op}${DE_CAMPO}` : regra?.op ?? '');
/** @param {string} comparacao @returns {{ op: string, comCampo: boolean }} */
export const lerComparacao = (comparacao) => ({ op: comparacao.replace(DE_CAMPO, ''), comCampo: comparacao.endsWith(DE_CAMPO) });
/** Os campos que se comparam com este: do mesmo tipo e da mesma medida, como o servidor confere. @param {string} id @param {readonly CampoVisto[]} campos @returns {CampoVisto[]} */
export const camposComparaveis = (id, campos) => {
  const doMotor = camposDoMotor(campos);
  return camposParaEscolher(campos).filter((c) => c.id !== id && validarCondicao({ campo: id, op: 'igual', valor: { campo: c.id } }, { campos: doMotor }).ok);
};
/** @param {string} id @param {readonly CampoVisto[]} campos @returns {string[]} */
export const comparacoesDaTela = (id, campos) => {
  const ops = operadoresDaTela(campos.find((c) => c.id === id)?.tipo ?? 'texto');
  return [...ops, ...(camposComparaveis(id, campos).length ? ops.filter((op) => COM_CAMPO.includes(op)).map((op) => `${op}${DE_CAMPO}`) : [])];
};
/** Os que a pessoa entende: o código interno fica para o sistema. @param {readonly CampoVisto[]} campos */
export const camposParaEscolher = (campos) => campos.filter((c) => !c.cadastro && !c.interno);

/** @param {any} v @returns {boolean} */
function ehCampo(v) { return Boolean(v) && typeof v === 'object' && Object.keys(v).length === 1 && typeof v.campo === 'string'; }
const ehHoje = (/** @type {any} */ v) => v?.hoje === true && Object.keys(v).every((k) => k === 'hoje' || k === 'dias');
/** A tela sabe desenhar esta regra? @param {any} r @param {readonly CampoVisto[]} campos */
const desenhavel = (r, campos) => {
  if (!r || typeof r !== 'object' || Object.keys(r).some((k) => !['campo', 'op', 'valor'].includes(k))) return false;
  const c = camposParaEscolher(campos).find((x) => x.id === r.campo);
  if (!c || !operadoresDaTela(c.tipo).includes(r.op)) return false;
  if (r.valor === undefined || r.valor === null) return true;
  if (DE_LISTA.includes(r.op)) return Array.isArray(r.valor);
  if (r.op === 'entre') return Array.isArray(r.valor) && r.valor.length === 2 && r.valor.every((/** @type {any} */ v) => typeof v !== 'object');
  if (ehCampo(r.valor)) return COM_CAMPO.includes(r.op) && camposParaEscolher(campos).some((x) => x.id === r.valor.campo);
  return typeof r.valor !== 'object' || (c.tipo === 'data' && ehHoje(r.valor));
};
/** Condições juntas dentro de outra: "e (uma ou outra)". Um grupo dentro de outro fica para a conversa. @param {any} r @param {readonly CampoVisto[]} campos @returns {{ modo: 'e'|'ou', regras: any[] }|null} */
const grupoDe = (r, campos) => {
  const modo = Array.isArray(r?.ou) ? 'ou' : Array.isArray(r?.e) ? 'e' : null;
  return modo && Object.keys(r).length === 1 && r[modo].length && r[modo].every((/** @type {any} */ x) => desenhavel(x, campos)) ? { modo, regras: r[modo] } : null;
};
/** @param {any} se @param {readonly CampoVisto[]} campos @returns {{ modo: 'e'|'ou', linhas: LinhaDaCondicao[] }} */
export const lerCondicoes = (se, campos) => {
  if (!se) return { modo: 'e', linhas: [] };
  const modo = Array.isArray(se.ou) ? 'ou' : 'e';
  const regras = Array.isArray(se[modo]) ? se[modo] : [se];
  return { modo, linhas: regras.map((/** @type {any} */ regra) => { const grupo = grupoDe(regra, campos); return { regra, grupo, propria: !grupo && !desenhavel(regra, campos) }; }) };
};
/** @param {{ modo: 'e'|'ou', linhas: ReadonlyArray<{ regra: any }> }} c */
export const escreverCondicoes = ({ modo, linhas }) => (linhas.length > 1 || modo === 'ou' && linhas.length ? { [modo]: linhas.map((l) => l.regra) } : linhas[0]?.regra ?? null);
/** Trocar de campo recomeça a regra: o valor de um não serve ao outro. @param {CampoVisto} campo @returns {Regra} */
export const regraNova = (campo) => ({ campo: campo.id, op: operadoresDaTela(campo.tipo)[0], ...(campo.tipo === 'booleano' ? { valor: true } : campo.tipo === 'data' ? { valor: { hoje: true } } : {}) });
/** @param {Regra} regra @param {string} op @param {string} [tipo] @returns {Regra} */
export const trocarOperador = (regra, op, tipo = 'texto') => {
  const { valor: antes, ...resto } = regra;
  // O campo do outro lado não serve de valor.
  const valor = ehCampo(antes) ? undefined : antes;
  if (op === 'entre') { const [de = '', ate = ''] = Array.isArray(valor) ? valor : [valor]; const dia = tipo === 'data' ? hojeNoFuso(undefined) : ''; return { ...resto, op, valor: [typeof de === 'string' && de ? de : dia, ate || dia] }; }
  if (SEM_VALOR.includes(op)) return { ...resto, op };
  if (DE_LISTA.includes(op)) return { ...resto, op, valor: Array.isArray(valor) ? valor : valor ? [valor] : [] };
  const v = Array.isArray(valor) ? valor[0] : valor;
  // A tela mostra "Hoje" numa data sem valor: é o que tem de ficar guardado.
  return v === undefined ? { ...resto, op, ...(tipo === 'data' ? { valor: { hoje: true } } : {}) } : { ...resto, op, valor: v };
};
/** @param {any} regra @param {readonly CampoVisto[]} campos */
export const regraEmPalavras = (regra, campos) => condicaoEmPalavras(comValoresEscritos(regra, campos), campos);

// ── Então ──
const CATEGORIA_DO_MODULO = Object.freeze(/** @type {Record<string, string>} */ ({ estoque: 'estoque', financeiro: 'financeiro', rebanho: 'pecuaria', pastos: 'pecuaria', patrimonio: 'maquinas', atividades: 'agricultura', tarefas: 'tarefa' }));
/** @param {any} doc @param {OQueExiste} existe */
export const categoriaDoAviso = (doc, existe) => {
  const modulo = doMapa(existe.fontes, doc.olhar?.fonte)?.modulo ?? doMapa(existe.indicadores, doc.olhar?.indicador)?.modulo ?? doMapa(existe.fatos, doc.quando?.fatos?.[0])?.modulo;
  return CATEGORIA_DO_MODULO[String(modulo)] ?? 'alerta';
};
/**
 * O número que interessa quando se junta: o que a condição compara, senão a soma. Quantos registros há só vale quando é a única conta:
 * em "diesel abaixo de 200 litros", o aviso é do saldo, e não de quantos lotes. @param {any} doc @returns {string|undefined}
 */
const contaDoTexto = (doc) => {
  const contas = doc?.olhar?.agrupar?.contas ?? [];
  const daCondicao = doc?.se ? citados(doc.se) : new Set();
  const de = (/** @type {(c: any) => boolean} */ serve) => contas.find(serve)?.id;
  return de((c) => c.conta !== 'contagem' && daCondicao.has(c.id)) ?? de((c) => c.conta === 'soma') ?? de((c) => !c.conta.startsWith('contagem')) ?? contas[0]?.id;
};
/** Onde "quem é, quanto e quando" não diz o que interessa. */
const TEXTO_DA_LISTA = Object.freeze(/** @type {Record<string, string>} */ ({ 'patrimonio.preventivas': '{bem} · {plano}: {situacao}' }));
/** O indicador sozinho não diz se subiu: o aviso leva o de antes, ou a meta quando é com ela que se compara. @param {any} doc @param {readonly CampoVisto[]} campos */
const textoDoIndicador = (doc, campos) => {
  const usa = doc.se ? citados(doc.se) : new Set();
  const tem = (/** @type {string} */ id) => campos.some((c) => c.id === id);
  if (tem('meta') && usa.has('meta')) return t('automation.avisoDaMeta', 'Agora: {{agora}}. Meta: {{meta}}', { agora: '{valor}', meta: '{meta}' });
  return tem('anterior') ? t('automation.avisoDoIndicador', 'Agora: {{agora}}. Antes: {{antes}}', { agora: '{valor}', antes: `{anterior}${usa.has('variacao') ? ' ({variacao}%)' : ''}` }) : '{valor}';
};
/** Um texto que já serve: quem é, quanto e quando. @param {any} doc @param {OQueExiste} existe */
export const textoSugerido = (doc, existe) => {
  const campos = camposDaRegra(doc, existe);
  if (doc?.olhar?.indicador) return textoDoIndicador(doc, campos);
  const pronto = doc?.olhar?.agrupar ? undefined : doMapa(TEXTO_DA_LISTA, doc?.olhar?.fonte);
  if (pronto && marcasDoTexto(pronto).every((m) => campos.some((c) => c.id === m))) return pronto;
  const conta = contaDoTexto(doc);
  // O código do registro ("plano_id") é do sistema, mesmo quando a lista não o marca.
  const vistos = camposParaEscolher(campos).filter((c) => !c.id.endsWith('_id'));
  if (vistos.some((c) => c.id === 'fatos')) return '{fatos}';
  const [quem, quanto, quando] = [vistos.find((c) => c.tipo === 'texto'), vistos.find((c) => c.id === conta) ?? vistos.find((c) => ['saldo', 'quantidade', 'valor'].includes(c.id)) ?? vistos.find((c) => c.tipo === 'decimal' || c.tipo === 'inteiro'), vistos.find((c) => c.tipo === 'data')];
  const resto = [quanto, quando].filter((c) => c && c !== quem).map((c) => `{${c?.id}}`).join(', ');
  return [quem ? `{${quem.id}}` : '', resto].filter(Boolean).join(': ');
};
/** As marcas do texto que os dados de agora não têm. @param {any} acao @param {readonly CampoVisto[]} campos */
const citaOQueNaoTem = (acao, campos) => [acao.titulo, acao.texto].some((x) => marcasDoTexto(x).some((m) => !campos.some((c) => c.id === m)));
/** Com os dados de agora, falta algo nesta ação? @param {any} doc @param {OQueExiste} existe @param {any} acao */
const temProblema = (doc, existe, acao) => conferirAutomacao(doc, { existe, daTela: true }).problemas.some((p) => String(p.caminho).startsWith(`entao[${doc.entao.indexOf(acao)}]`));
/** Uma ação escrita antes ainda serve ao que ela olha agora? @param {any} doc @param {OQueExiste} existe @param {any} acao */
export const acaoServe = (doc, existe, acao) => { const so = { ...doc, entao: [acao] }; return !citaOQueNaoTem(acao, camposDaRegra(doc, existe)) && !temProblema(so, existe, acao); };
/**
 * Depois de trocar o que ela olha: nasce o aviso, ou o que já existe ganha um texto que serve; o lançamento que não dá mais
 * para preencher vira aviso.
 * @param {any} doc @param {OQueExiste} existe @param {any} [antes] como estava: o texto que ninguém mudou desde a sugestão acompanha @returns {any[]}
 */
export const acertarAcoes = (doc, existe, antes = null) => {
  const campos = camposDaRegra(doc, existe);
  if (!campos.length) return [];
  const [sugerido, deAntes] = [textoSugerido(doc, existe), antes?.olhar ? textoSugerido(antes, existe) : null];
  if (!doc.entao?.length) return [{ op: 'avisar', aviso: avisoNovo(doc, existe) }];
  return doc.entao.flatMap((/** @type {any} */ a) => {
    if (a.tipo === 'avisar') return !a.texto || citaOQueNaoTem(a, campos) || (a.texto === deAntes && deAntes !== sugerido) ? [{ op: 'avisar', aviso: { id: a.id, titulo: citaOQueNaoTem({ titulo: a.titulo }, campos) ? doc.nome : a.titulo, texto: sugerido, categoria: categoriaDoAviso(doc, existe) } }] : [];
    const modulo = moduloDaOperacao(a.operacao) ? doMapa(existe.operacoes, a.operacao) : null;
    if (modulo?.campos) { const certo = semOQueSumiu(a, modulo, campos, doc.olhar?.fonte ?? null); return certo ? [{ op: 'propor', proposta: { id: a.id, ...certo } }] : []; }
    // O que veio da conversa pode ter a máquina fixa: só sai o que não dá mais para preencher.
    return daParaManutencao(doc, existe) || !temProblema(doc, existe, a) ? [] : [{ op: 'remover_acao', id: a.id }, { op: 'avisar', aviso: avisoNovo(doc, existe) }];
  });
};
/** A condição mudou: o texto que ainda é a sugestão de antes acompanha; o que a pessoa escreveu fica. @param {any} doc @param {OQueExiste} existe @param {any} antes @returns {any[]} */
export const acompanharTexto = (doc, existe, antes) => {
  if (!antes?.olhar || !doc?.olhar) return [];
  const [sugerido, deAntes] = [textoSugerido(doc, existe), textoSugerido(antes, existe)];
  return sugerido === deAntes ? [] : (doc.entao ?? []).filter((/** @type {any} */ a) => a.tipo === 'avisar' && a.texto === deAntes).map((/** @type {any} */ a) => ({ op: 'avisar', aviso: { id: a.id, texto: sugerido } }));
};
/** A que começa do zero já funciona: todo dia, um lembrete. */
export const automacaoEmBranco = () => {
  const nada = /** @type {OQueExiste} */ ({ fontes: {}, fatos: {}, indicadores: {}, operacoes: {} });
  const doc = { ...automacaoVazia(t('automation.novaAutomacao', 'Nova automação')), quando: { tipo: 'horario', hora: 7 } };
  return /** @type {any} */ (aplicarNaAutomacao(doc, acertarAcoes(doc, nada))).definicao;
};
/** @param {any} doc @param {OQueExiste} existe */
export const avisoNovo = (doc, existe) => ({ titulo: String(doc.nome ?? ''), texto: textoSugerido(doc, existe), categoria: categoriaDoAviso(doc, existe), prioridade: 'normal', juntar: true, para: { quem: 'quem_ve' } });
/**
 * Um aviso só não cita campo no título: o título é da lista, não de um caso. @param {any} doc @param {any} acao @param {boolean} umSo
 */
export const juntarAvisos = (doc, acao, umSo) => ({ juntar: umSo, ...(umSo && marcasDoTexto(acao.titulo).length ? { titulo: String(doc.nome ?? '') } : {}) });
/** Troca o nome; o aviso que ainda tem o nome dela como título acompanha. @param {any} doc @param {string} nome @returns {any[]} */
export const renomear = (doc, nome) => [
  { op: 'definir_dados', dados: { nome } },
  ...(doc.entao ?? []).filter((/** @type {any} */ a) => a.tipo === 'avisar' && a.titulo === doc.nome).map((/** @type {any} */ a) => ({ op: 'avisar', aviso: { id: a.id, titulo: nome } })),
];

/** Do sistema, o único lançamento que a tela monta; os outros vêm da conversa e aparecem escritos. */
export const OPERACAO_DA_TELA = 'manutencao.confirmar';
const campoDaMaquina = (/** @type {any} */ doc, /** @type {OQueExiste} */ existe) => camposDaRegra(doc, existe).find((c) => c.cadastro === 'bem_patrimonial');
/** Só dá para deixar uma manutenção pronta quando os dados dizem de qual máquina. @param {any} doc @param {OQueExiste} existe */
const daParaManutencao = (doc, existe) => Boolean(doMapa(existe.operacoes, OPERACAO_DA_TELA) && campoDaMaquina(doc, existe));
/** O que dá para deixar pronto com estes dados: a manutenção da máquina e um registro em cada módulo criado. @param {any} doc @param {OQueExiste} existe @returns {Array<{ value: string, label: string }>} */
export const lancamentosPossiveis = (doc, existe) => [
  ...(daParaManutencao(doc, existe) ? [{ value: OPERACAO_DA_TELA, label: t('automation.manutencao', 'Manutenção') }] : []),
  // Só o que aconteceu, sem o registro, não diz o que escrever num lançamento.
  ...(doc?.quando?.tipo === 'fato' && !doc.olhar ? [] : modulosParaLancar(existe).map((m) => ({ value: m.id, label: m.nome }))),
];
/** @param {any} doc @param {OQueExiste} existe */
export const daParaPropor = (doc, existe) => lancamentosPossiveis(doc, existe).length > 0;
/** @param {any} doc @param {OQueExiste} existe @param {string} [qual] sem dizer, o primeiro que serve */
export const propostaNova = (doc, existe, qual = lancamentosPossiveis(doc, existe)[0]?.value) => {
  const campos = camposDaRegra(doc, existe);
  if (moduloDaOperacao(qual)) return registroNovo(existe, qual, campos, doc.olhar?.fonte ?? null);
  const [maquina, nome] = [campoDaMaquina(doc, existe), campos.find((c) => c.id === 'bem') ?? campos.find((c) => c.id === 'nome')];
  const texto = nome ? t('automation.manutencaoDe', 'Manutenção de {{maquina}}', { maquina: `{${nome.id}}` }) : t('automation.manutencao', 'Manutenção');
  return { titulo: texto, operacao: OPERACAO_DA_TELA, corpo: { bem_id: { campo: maquina?.id }, tipo: 'PREVENTIVA', ...doPlano(campos), descricao: { texto }, data: { hoje: true } } };
};
/** O que faz a manutenção cumprir o plano: sem ele, a preventiva feita continuaria vencida. @param {readonly CampoVisto[]} campos @returns {Record<string, any>} */
export const doPlano = (campos) => (campos.some((c) => c.id === 'plano_id') ? { plano_id: { campo: 'plano_id' }, ...(campos.some((c) => c.id === 'leitura') ? { leitura: { campo: 'leitura' } } : {}) } : {});
const DO_PLANO = Object.freeze(['plano_id', 'leitura']);
/** Só a preventiva cumpre um plano: trocar o tipo leva o plano junto, e voltar o traz. @param {any} corpo @param {string} tipo @param {readonly CampoVisto[]} campos */
export const comTipo = ({ plano_id: _plano, ...corpo }, tipo, campos) => ({ ...corpo, tipo, ...(tipo === 'PREVENTIVA' ? doPlano(campos) : {}) });
/** A tela sabe editar este lançamento? @param {any} a */
export const propostaDesenhavel = (a) => {
  const c = a?.corpo ?? {};
  return a?.operacao === OPERACAO_DA_TELA && Object.keys(c).every((k) => ['bem_id', 'tipo', 'descricao', 'data', ...DO_PLANO].includes(k)) && DO_PLANO.every((k) => c[k] === undefined || c[k]?.campo === k) && typeof c.bem_id?.campo === 'string' && typeof c.descricao?.texto === 'string' && c.data?.hoje === true;
};

// ── O texto com os nomes dos campos: a pessoa lê e escreve {Parceiro}; guarda-se {parceiro}. ──
/** Nome repetido ganha número, para a volta não trocar um pelo outro. @param {readonly CampoVisto[]} campos @returns {Array<{ id: string, nome: string }>} */
export const nomesNoTexto = (campos) => {
  /** @type {Map<string, number>} */
  const vistos = new Map();
  return camposParaEscolher(campos).map((c) => {
    const nome = c.nome.replace(/[{}]/g, '').trim();
    const n = (vistos.get(nome.toLowerCase()) ?? 0) + 1;
    vistos.set(nome.toLowerCase(), n);
    return { id: c.id, nome: n > 1 ? `${nome} ${n}` : nome };
  });
};
/** @param {unknown} texto @param {ReadonlyArray<{ id: string, nome: string }>} nomes */
export const textoParaLer = (texto, nomes) => String(texto ?? '').replace(/\{([a-z][a-z0-9_]*)\}/g, (tudo, id) => { const c = nomes.find((x) => x.id === id); return c ? `{${c.nome}}` : tudo; });
/** @param {string} texto @param {ReadonlyArray<{ id: string, nome: string }>} nomes */
export const textoParaGuardar = (texto, nomes) => texto.replace(/\{([^{}]+)\}/g, (tudo, nome) => { const c = nomes.find((x) => x.nome.toLowerCase() === nome.trim().toLowerCase()); return c ? `{${c.id}}` : tudo; });

// ── Para ler ──
/** O valor da regra como a pessoa lê: opção pelo nome, número e data no formato da fazenda. @param {any} campo @param {any} v @returns {any} */
const escrito = (campo, v) => {
  const tipo = campo?.tipo;
  if (Array.isArray(v)) return v.map((x) => escrito(campo, x));
  if (typeof v !== 'string') return v;
  if (tipo === 'opcao') return nomeDaOpcao(v, campo);
  if (tipo === 'data') return diaNaTela(v) || v;
  return tipo === 'decimal' || tipo === 'inteiro' ? decimalNoCampo(v) : v;
};
export const comValoresEscritos = (/** @type {any} */ no, /** @type {readonly CampoVisto[]} */ campos) => {
  if (!no || typeof no !== 'object') return no;
  for (const g of ['e', 'ou']) if (Array.isArray(no[g])) return { [g]: no[g].map((/** @type {any} */ x) => comValoresEscritos(x, campos)) };
  if (no.nao) return { nao: comValoresEscritos(no.nao, campos) };
  return { ...no, valor: escrito(campos.find((c) => c.id === no.campo), no.valor) };
};
/** O documento e os nomes como o resumo os escreve: opção gravada pelo nome dela, marca do texto pelo nome do campo. @param {any} doc @param {OQueExiste} existe */
export const paraResumir = (doc, existe) => {
  const campos = camposDaRegra(doc, existe);
  const nomes = nomesNoTexto(campos);
  return {
    doc: { ...doc, se: comValoresEscritos(doc.se, campos), entao: (doc.entao ?? []).map((/** @type {any} */ a) => ({ ...a, titulo: textoParaLer(a.titulo, nomes).replace(/[{}]/g, '') })) },
    existe: { ...existe, fatos: Object.fromEntries(Object.entries(existe.fatos).map(([id, f]) => [id, { ...f, nome: nomeDoFato(id, f) }])) },
  };
};

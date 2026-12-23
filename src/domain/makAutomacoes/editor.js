/**
 * Automações (D-PROD-737) — da definição para os campos da tela e de volta. Puro. Quem muda o documento é a lista fechada de
 * alterações do servidor (`aplicarNaAutomacao`); aqui só se escolhe qual delas o toque da pessoa pede.
 *
 * O que a tela não sabe desenhar (condição dentro de condição, contas de grupo, lançamento montado na conversa) continua no
 * documento e aparece escrito, para nunca sumir ao salvar.
 */
import { t } from '@/lib/i18n';
import { decimalNoCampo, diaNaTela } from '@/lib/regional/formato';
import { camposDaRegra, conferirAutomacao, marcasDoTexto } from '../../../compartilhado/plataforma/automacoes/index.js';
import { condicaoEmPalavras } from '../../../compartilhado/plataforma/palavras.js';
import { nomeDaOpcao, nomeDoFato } from './palavras.js';

/** @typedef {import('../../../compartilhado/plataforma/automacoes/definicao.js').OQueExiste} OQueExiste @typedef {import('../../../compartilhado/plataforma/automacoes/definicao.js').CampoVisto} CampoVisto */
/** @typedef {{ campo?: string, op?: string, valor?: any }} Regra @typedef {{ regra: any, propria: boolean }} LinhaDaCondicao  `propria`: só se lê e se tira */

const doMapa = (/** @type {any} */ mapa, /** @type {any} */ id) => (typeof id === 'string' && mapa && Object.hasOwn(mapa, id) ? mapa[id] : null);

// ── O que ela olha ──
/** @param {any} doc */
export const olharEscolhido = (doc) => (doc?.olhar?.fonte ? `f:${doc.olhar.fonte}` : doc?.olhar?.indicador ? `i:${doc.olhar.indicador}` : '');
/** O fato escolhido criou ou mudou um registro desta lista? @param {any} doc @param {OQueExiste} existe @param {string} fonte */
export const podeSoDoFato = (doc, existe, fonte) => {
  const registro = doMapa(existe.fontes, fonte)?.registro;
  const fatos = doc?.quando?.tipo === 'fato' ? doc.quando.fatos ?? [] : [];
  return Boolean(registro) && fatos.length > 0 && fatos.every((/** @type {string} */ f) => doMapa(existe.fatos, f)?.registro === registro);
};
/** @param {any} doc @param {OQueExiste} existe @returns {Array<{ value: string, label: string }>} */
export const opcoesDoOlhar = (doc, existe) => {
  const agora = olharEscolhido(doc);
  const porNome = (/** @type {{ label: string }} */ a, /** @type {{ label: string }} */ b) => a.label.localeCompare(b.label);
  return [
    ...(doc?.quando?.tipo === 'fato' ? [{ value: '', label: t('automation.soOQueAconteceu', 'Só o que aconteceu') }] : []),
    // Lista que só se lê somada pede a conversa: a tela ainda não monta contas.
    ...Object.entries(existe.fontes).filter(([id, f]) => f.registro || f.chave?.length || agora === `f:${id}`).map(([id, f]) => ({ value: `f:${id}`, label: f.nome })).sort(porNome),
    ...Object.entries(existe.indicadores).map(([id, i]) => ({ value: `i:${id}`, label: t('automation.indicador', 'Indicador: {{nome}}', { nome: i.nome }) })).sort(porNome),
  ];
};
/** Contas a vencer se olham para a frente; o que já aconteceu, para trás. */
const periodoInicial = (/** @type {string} */ fonte) => (fonte === 'financeiro.titulos' ? { tipo: 'proximos_dias', dias: 3 } : { tipo: 'hoje' });
/** @param {any} doc @param {OQueExiste} existe @param {string} escolha @returns {any[]} */
export const escolherOlhar = (doc, existe, escolha) => {
  if (!escolha) return [{ op: 'olhar_so_o_fato' }];
  const id = escolha.slice(2);
  if (escolha.startsWith('i:')) return [{ op: 'olhar_indicador', indicador: id, ...(existe.indicadores[id]?.com_periodo ? { periodo: { tipo: 'mes_atual' } } : {}) }];
  if (podeSoDoFato(doc, existe, id)) return [{ op: 'olhar_dados', fonte: id, so_do_fato: true }];
  return [{ op: 'olhar_dados', fonte: id, ...(existe.fontes[id]?.natureza === 'fato' ? { periodo: periodoInicial(id) } : {}) }];
};
/** Mudar o período, ou olhar só o registro do fato, sem trocar de lista. @param {any} doc @param {{ periodo?: any, so_do_fato?: boolean }} parte @returns {any[]} */
export const mudarLeitura = (doc, parte) => {
  const { agrupar, ...olhar } = { ...doc.olhar, ...parte };
  const limpo = Object.fromEntries(Object.entries(olhar).filter(([, v]) => v !== undefined && v !== false && v !== null));
  return [{ op: olhar.fonte ? 'olhar_dados' : 'olhar_indicador', ...limpo }, ...(agrupar ? [{ op: 'agrupar', ...agrupar }] : [])];
};
/** Pode escolher período? E pode ficar sem? @param {any} doc @param {OQueExiste} existe */
export const periodoDoOlhar = (doc, existe) => {
  const { olhar } = doc ?? {};
  if (olhar?.indicador) return { tem: existe.indicadores[olhar.indicador]?.com_periodo === true, livre: false };
  const f = doMapa(existe.fontes, olhar?.fonte);
  return { tem: Boolean(f?.data) && olhar.so_do_fato !== true, livre: f?.natureza !== 'fato' };
};

// ── Quando ──
/** Trocar o gatilho leva junto o que só servia ao antigo. @param {any} doc @param {OQueExiste} existe @param {'fato'|'horario'} tipo @returns {any[]} */
export const trocarGatilho = (doc, existe, tipo) => {
  if (tipo === 'horario') {
    const semPeriodo = doc.olhar?.so_do_fato ? escolherOlhar({ quando: { tipo: 'horario' } }, existe, olharEscolhido(doc)) : [];
    return [{ op: 'no_horario', hora: 7 }, ...semPeriodo];
  }
  return escolherFatos(doc, existe, [Object.keys(existe.fatos).includes('abastecimento.confirmado') ? 'abastecimento.confirmado' : Object.keys(existe.fatos)[0]].filter(Boolean));
};
/** @param {any} doc @param {OQueExiste} existe @param {string[]} fatos @returns {any[]} */
export const escolherFatos = (doc, existe, fatos) => {
  const novo = { ...doc, quando: { tipo: 'fato', fatos } };
  const so = doc.olhar?.so_do_fato === true && !podeSoDoFato(novo, existe, doc.olhar.fonte);
  return [{ op: 'quando_acontecer', fatos }, ...(so ? escolherOlhar(novo, existe, olharEscolhido(doc)) : [])];
};

// ── Se ──
const DA_TELA = Object.freeze(/** @type {Record<string, string[]>} */ ({
  texto: ['igual', 'diferente', 'contem', 'nao_contem', 'vazio', 'nao_vazio'], opcao: ['igual', 'diferente', 'em', 'nao_em'], booleano: ['igual'],
  inteiro: ['maior', 'menor', 'maior_igual', 'menor_igual', 'igual', 'diferente'], decimal: ['maior', 'menor', 'maior_igual', 'menor_igual', 'igual', 'diferente'],
  data: ['menor', 'menor_igual', 'igual', 'maior_igual', 'maior', 'vazio', 'nao_vazio'],
}));
/** @param {string} tipo */
export const operadoresDaTela = (tipo) => DA_TELA[tipo] ?? DA_TELA.texto;
export const SEM_VALOR = Object.freeze(['vazio', 'nao_vazio']);
export const DE_LISTA = Object.freeze(['em', 'nao_em']);
/** Os que a pessoa entende: o código interno fica para o sistema. @param {readonly CampoVisto[]} campos */
export const camposParaEscolher = (campos) => campos.filter((c) => !c.cadastro && !c.interno);

const ehHoje = (/** @type {any} */ v) => v?.hoje === true && Object.keys(v).every((k) => k === 'hoje' || k === 'dias');
/** A tela sabe desenhar esta regra? @param {any} r @param {readonly CampoVisto[]} campos */
const desenhavel = (r, campos) => {
  if (!r || typeof r !== 'object' || Object.keys(r).some((k) => !['campo', 'op', 'valor'].includes(k))) return false;
  const c = camposParaEscolher(campos).find((x) => x.id === r.campo);
  if (!c || !operadoresDaTela(c.tipo).includes(r.op)) return false;
  if (r.valor === undefined || r.valor === null) return true;
  if (DE_LISTA.includes(r.op)) return Array.isArray(r.valor);
  return typeof r.valor !== 'object' || (c.tipo === 'data' && ehHoje(r.valor));
};
/** @param {any} se @param {readonly CampoVisto[]} campos @returns {{ modo: 'e'|'ou', linhas: LinhaDaCondicao[] }} */
export const lerCondicoes = (se, campos) => {
  if (!se) return { modo: 'e', linhas: [] };
  const modo = Array.isArray(se.ou) ? 'ou' : 'e';
  const regras = Array.isArray(se[modo]) ? se[modo] : [se];
  return { modo, linhas: regras.map((/** @type {any} */ regra) => ({ regra, propria: !desenhavel(regra, campos) })) };
};
/** @param {{ modo: 'e'|'ou', linhas: ReadonlyArray<{ regra: any }> }} c */
export const escreverCondicoes = ({ modo, linhas }) => (linhas.length > 1 || modo === 'ou' && linhas.length ? { [modo]: linhas.map((l) => l.regra) } : linhas[0]?.regra ?? null);
/** Trocar de campo recomeça a regra: o valor de um não serve ao outro. @param {CampoVisto} campo @returns {Regra} */
export const regraNova = (campo) => ({ campo: campo.id, op: operadoresDaTela(campo.tipo)[0], ...(campo.tipo === 'booleano' ? { valor: true } : campo.tipo === 'data' ? { valor: { hoje: true } } : {}) });
/** @param {Regra} regra @param {string} op @returns {Regra} */
export const trocarOperador = (regra, op) => {
  const { valor, ...resto } = regra;
  if (SEM_VALOR.includes(op)) return { ...resto, op };
  if (DE_LISTA.includes(op)) return { ...resto, op, valor: Array.isArray(valor) ? valor : valor ? [valor] : [] };
  const v = Array.isArray(valor) ? valor[0] : valor;
  return v === undefined ? { ...resto, op } : { ...resto, op, valor: v };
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
/** Um texto que já serve: quem é, quanto e quando. @param {readonly CampoVisto[]} campos */
export const textoSugerido = (campos) => {
  const vistos = camposParaEscolher(campos);
  if (vistos.some((c) => c.id === 'fatos')) return '{fatos}';
  const [quem, quanto, quando] = [vistos.find((c) => c.tipo === 'texto'), vistos.find((c) => ['saldo', 'quantidade', 'valor'].includes(c.id)) ?? vistos.find((c) => c.tipo === 'decimal' || c.tipo === 'inteiro'), vistos.find((c) => c.tipo === 'data')];
  const resto = [quanto, quando].filter((c) => c && c !== quem).map((c) => `{${c?.id}}`).join(', ');
  return [quem ? `{${quem.id}}` : '', resto].filter(Boolean).join(': ');
};
/** As marcas do texto que os dados de agora não têm. @param {any} acao @param {readonly CampoVisto[]} campos */
const citaOQueNaoTem = (acao, campos) => [acao.titulo, acao.texto].some((x) => marcasDoTexto(x).some((m) => !campos.some((c) => c.id === m)));
/** Com os dados de agora, falta algo nesta ação? @param {any} doc @param {OQueExiste} existe @param {any} acao */
const temProblema = (doc, existe, acao) => conferirAutomacao(doc, { existe }).problemas.some((p) => String(p.caminho).startsWith(`entao[${doc.entao.indexOf(acao)}]`));
/**
 * Depois de trocar o que ela olha: nasce o aviso, ou o que já existe ganha um texto que serve; o lançamento que não dá mais
 * para preencher vira aviso.
 * @param {any} doc @param {OQueExiste} existe @returns {any[]}
 */
export const acertarAcoes = (doc, existe) => {
  const campos = camposDaRegra(doc, existe);
  if (!campos.length) return [];
  if (!doc.entao?.length) return [{ op: 'avisar', aviso: avisoNovo(doc, existe) }];
  return doc.entao.flatMap((/** @type {any} */ a) => {
    if (a.tipo === 'avisar') return !a.texto || citaOQueNaoTem(a, campos) ? [{ op: 'avisar', aviso: { id: a.id, titulo: citaOQueNaoTem({ titulo: a.titulo }, campos) ? doc.nome : a.titulo, texto: textoSugerido(campos), categoria: categoriaDoAviso(doc, existe) } }] : [];
    // O que veio da conversa pode ter a máquina fixa: só sai o que não dá mais para preencher.
    return daParaPropor(doc, existe) || !temProblema(doc, existe, a) ? [] : [{ op: 'remover_acao', id: a.id }, { op: 'avisar', aviso: avisoNovo(doc, existe) }];
  });
};
/** @param {any} doc @param {OQueExiste} existe */
export const avisoNovo = (doc, existe) => ({ titulo: String(doc.nome ?? ''), texto: textoSugerido(camposDaRegra(doc, existe)), categoria: categoriaDoAviso(doc, existe), prioridade: 'normal', juntar: true, para: { quem: 'quem_ve' } });
/** Troca o nome; o aviso que ainda tem o nome dela como título acompanha. @param {any} doc @param {string} nome @returns {any[]} */
export const renomear = (doc, nome) => [
  { op: 'definir_dados', dados: { nome } },
  ...(doc.entao ?? []).filter((/** @type {any} */ a) => a.tipo === 'avisar' && a.titulo === doc.nome).map((/** @type {any} */ a) => ({ op: 'avisar', aviso: { id: a.id, titulo: nome } })),
];

/** O único lançamento que a tela monta; os outros vêm da conversa e aparecem escritos. */
export const OPERACAO_DA_TELA = 'manutencao.confirmar';
const campoDaMaquina = (/** @type {any} */ doc, /** @type {OQueExiste} */ existe) => camposDaRegra(doc, existe).find((c) => c.cadastro === 'bem_patrimonial');
/** Só dá para deixar uma manutenção pronta quando os dados dizem de qual máquina. @param {any} doc @param {OQueExiste} existe */
export const daParaPropor = (doc, existe) => Boolean(doMapa(existe.operacoes, OPERACAO_DA_TELA) && campoDaMaquina(doc, existe));
/** @param {any} doc @param {OQueExiste} existe */
export const propostaNova = (doc, existe) => {
  const campos = camposDaRegra(doc, existe);
  const [maquina, nome] = [campoDaMaquina(doc, existe), campos.find((c) => c.id === 'bem') ?? campos.find((c) => c.id === 'nome')];
  const texto = nome ? t('automation.manutencaoDe', 'Manutenção de {{maquina}}', { maquina: `{${nome.id}}` }) : t('automation.manutencao', 'Manutenção');
  return { titulo: texto, operacao: OPERACAO_DA_TELA, corpo: { bem_id: { campo: maquina?.id }, tipo: 'PREVENTIVA', descricao: { texto }, data: { hoje: true } } };
};
/** A tela sabe editar este lançamento? @param {any} a */
export const propostaDesenhavel = (a) => {
  const c = a?.corpo ?? {};
  return a?.operacao === OPERACAO_DA_TELA && Object.keys(c).every((k) => ['bem_id', 'tipo', 'descricao', 'data'].includes(k)) && typeof c.bem_id?.campo === 'string' && typeof c.descricao?.texto === 'string' && c.data?.hoje === true;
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
/** O valor da regra como a pessoa lê: opção pelo nome, número e data no formato da fazenda. @param {string|undefined} tipo @param {any} v @returns {any} */
const escrito = (tipo, v) => {
  if (Array.isArray(v)) return v.map((x) => escrito(tipo, x));
  if (typeof v !== 'string') return v;
  if (tipo === 'opcao') return nomeDaOpcao(v);
  if (tipo === 'data') return diaNaTela(v) || v;
  return tipo === 'decimal' || tipo === 'inteiro' ? decimalNoCampo(v) : v;
};
export const comValoresEscritos = (/** @type {any} */ no, /** @type {readonly CampoVisto[]} */ campos) => {
  if (!no || typeof no !== 'object') return no;
  for (const g of ['e', 'ou']) if (Array.isArray(no[g])) return { [g]: no[g].map((/** @type {any} */ x) => comValoresEscritos(x, campos)) };
  if (no.nao) return { nao: comValoresEscritos(no.nao, campos) };
  return { ...no, valor: escrito(campos.find((c) => c.id === no.campo)?.tipo, no.valor) };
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

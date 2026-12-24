/**
 * Relatórios (D-PROD-738) — do toque da pessoa para as alterações do rascunho. Puro. Quem muda o documento é a lista fechada
 * do servidor (`aplicarNoRelatorio`) e quem diz se ficou certo é a conferência dele; aqui só se escolhe o que pedir.
 *
 * A pessoa vê "Custo · Parte do total"; o documento guarda duas colunas, porque a parte sai da soma. A tela cuida disso, e da
 * coluna da unidade: litro não se soma com quilo, então o agrupamento por unidade entra e sai sozinho.
 */
import { t } from '@/lib/i18n';
import { O_QUE_SEPARA } from '@/domain/makRelatorios/palavras';
import { campoSeSoma } from './somas';
import { agregacoesDoTipo, ehNumerico } from '../../../compartilhado/plataforma/index.js';
import { comData } from '@/domain/makStudio/documento';
import { datasDoPeriodo, limitaData } from '../../../compartilhado/plataforma/leitura.js';
import { DERIVADAS, LIMITES_DO_CRUZAMENTO, LIMITES_RELATORIO, TOTAIS_DA_LISTA, agrupado, citados, colunasDoRelatorio, conferirRelatorio, especieDa, idDoGrupo } from '../../../compartilhado/plataforma/relatorios/definicao.js';
import { LIMITES_DO_GRAFICO, medidaDaColuna, seSomaNoGrafico } from '../../../compartilhado/plataforma/relatorios/grafico.js';
import { aplicarNoRelatorio } from '../../../compartilhado/plataforma/relatorios/alteracoes.js';
import { colunasDoIndicador } from '../../../compartilhado/plataforma/relatorios/indicador.js';

/** @typedef {import('../../../compartilhado/plataforma/automacoes/definicao.js').OQueExiste} OQueExiste @typedef {import('../../../compartilhado/plataforma/automacoes/definicao.js').CampoVisto} CampoVisto */

export const REGISTRO = '#registro';
/** Contar linhas não olha campo nenhum. */
export const QUANTOS = '#';
/** Os códigos internos não dizem nada a quem lê. A data com hora fica: numa coluna ela serve, só não numa condição. @param {readonly CampoVisto[]} campos */
export const paraVer = (campos) => campos.filter((c) => !c.cadastro && !c.interno && !c.id.endsWith('_id'));
/** Existem para quem quiser incluir, mas não abrem o relatório. */
export const SO_DEPOIS = Object.freeze(['origem', 'detalhe', 'motivo', 'documento', 'numero', 'lancamento', 'frota', 'emissao', 'uso', 'categoria_oficial', 'custo_unitario', 'valor_unitario', 'parcela', 'medidor']);
/** Ficam para depois, menos a data por onde a lista conta. @param {any} f @param {CampoVisto} c */
export const ficaParaDepois = (f, c) => SO_DEPOIS.includes(c.id) && c.id !== f.data;
const TEXTOS_NO_COMECO = 4;
const NUMEROS_NO_COMECO = 2;
const TITULO = LIMITES_RELATORIO.titulo;
/** Num módulo criado, a quantidade e o que ele calcula dizem mais que os dois primeiros números: o preço de um não se soma. @param {readonly CampoVisto[]} numeros */
export const numerosDoComeco = (numeros) => { const contas = numeros.filter((c) => c.calculado); return (contas.length ? [...numeros.filter((c) => !c.calculado).slice(0, 1), ...contas] : numeros).slice(0, NUMEROS_NO_COMECO); };
const COM_DIAS = Object.freeze(['ultimos_dias', 'proximos_dias']);

/** @param {any} doc @param {OQueExiste} existe @returns {any} */
export const fonteDo = (doc, existe) => (typeof doc?.fonte === 'string' && Object.hasOwn(existe.fontes, doc.fonte) ? existe.fontes[doc.fonte] : null);
/** @param {any} doc @param {OQueExiste} existe @returns {readonly CampoVisto[]} */
export const camposDo = (doc, existe) => fonteDo(doc, existe)?.campos ?? [];
const achar = (/** @type {any} */ doc, /** @type {OQueExiste} */ existe, /** @type {any} */ id) => camposDo(doc, existe).find((c) => c.id === id);
const ehDinheiro = (/** @type {any} */ c) => c.grandeza === 'dinheiro' || Boolean(c.grandeza?.dinheiro);

/** O id de uma coluna cabe em 40 letras; o de um campo criado pode passar disso. */
const doTamanho = (/** @type {string} */ id) => id.slice(0, 36).replace(/_+$/, '');
/** @param {string} base @param {Set<string>} usados */
const idLivre = (base, usados) => { let id = doTamanho(base); for (let n = 2; usados.has(id); n += 1) id = `${doTamanho(base)}_${n}`; usados.add(id); return id; };
// ── De onde vem ──
/** @param {OQueExiste} existe @returns {Array<{ value: string, label: string }>} */
export const opcoesDeDados = (existe) => Object.entries(existe.fontes).map(([id, f]) => ({ value: id, label: f.nome })).sort((a, b) => a.label.localeCompare(b.label));
/** Contas a vencer se olham para a frente; o que já aconteceu, no mês. */
const periodoInicial = (/** @type {string} */ fonte) => (fonte === 'financeiro.titulos' ? { tipo: 'proximos_dias', dias: 7 } : { tipo: 'mes_ate_hoje' });
/** O documento com a data do período escrita, quando a lista pede. @param {any} doc @param {OQueExiste|null} existe */
export const comDataEscrita = (doc, existe) => {
  const f = existe && doc.periodo && !doc.periodo.campo ? fonteDo(doc, existe) : null;
  return f?.periodo_livre && datasDoPeriodo(f).length ? { ...doc, periodo: comData(f, doc.periodo) } : doc;
};
/** Escolher a mesma lista não muda nada; trocar recomeça o que depende dela, já com colunas que mostram alguma coisa. @param {any} doc @param {OQueExiste} existe @param {string} fonte @returns {any[]} */
export const escolherDados = (doc, existe, fonte) => {
  const f = existe.fontes[fonte];
  if (!f || doc.fonte === fonte) return [];
  const campos = paraVer(f.campos).filter((c) => !ficaParaDepois(f, c) && !f.campos.some((/** @type {any} */ x) => x.unidade_de === c.id));
  const [numeros, textos] = [campos.filter((c) => ehNumerico(c.tipo)), campos.filter((c) => !ehNumerico(c.tipo))];
  const vistos = [...textos.slice(0, TEXTOS_NO_COMECO), ...numerosDoComeco(numeros)];
  const usados = new Set();
  const colunas = vistos.map((c) => colunaDaLista(c, usados, !faltaSeparar({ fonte }, existe)));
  const doDia = colunas.find((c) => c.campo === f.data);
  const como = { ...doc, fonte, grupos: [], colunas, ordenar: [], indicador: undefined };
  return [
    { op: 'escolher_dados', fonte }, { op: 'definir_periodo', periodo: f.data ? comData(f, doc.periodo ?? periodoInicial(fonte)) : null, comparar: null }, { op: 'escolher_indicadores', ids: [] },
    { op: 'definir_colunas', colunas },
    ...(doDia ? [{ op: 'ordenar', por: [{ coluna: doDia.id, sentido: 'decresce' }] }] : []),
    // Quem está criando um indicador continua criando: o total de uma coluna da lista nova.
    ...(doc.indicador ? virarIndicador(como, existe) : []),
  ];
};

// ── O total que vira indicador (D-PROD-840) ──
/** As colunas que servem. @param {any} doc @param {OQueExiste} existe @returns {Array<{ value: string, label: string }>} */
export const opcoesDeIndicador = (doc, existe) => colunasDoIndicador(doc, existe).map((c) => ({ value: c.id, label: c.nome }));
/**
 * O primeiro total que já existe. Sem nenhum, a coluna de número da lista ganha a soma; sem número, conta-se a primeira.
 * @param {any} doc @param {OQueExiste} existe @returns {any[]}
 */
export const virarIndicador = (doc, existe) => {
  const [pronta] = opcoesDeIndicador(doc, existe);
  if (pronta) return [{ op: 'definir_indicador', indicador: { coluna: pronta.value } }];
  const seSoma = (/** @type {any} */ c) => { const de = achar(doc, existe, c.campo); return Boolean(de && campoSeSoma(de)); };
  const daLista = doc.colunas.filter((/** @type {any} */ c) => c.campo && !c.conta);
  const com = (/** @type {any} */ c, /** @type {string} */ total) => (c && opcoesDeIndicador({ ...doc, colunas: doc.colunas.map((/** @type {any} */ x) => (x === c ? { ...c, total } : x)) }, existe).length ? [{ op: 'coluna', coluna: { ...c, total } }, { op: 'definir_indicador', indicador: { coluna: c.id } }] : null);
  return com(faltaSeparar(doc, existe) ? null : daLista.find(seSoma), 'soma') ?? com(daLista[0], 'contagem') ?? [];
};
/**
 * Agrupar troca as colunas por contas, e o indicador ia embora com a dele. Aqui ele passa para a coluna que mede o mesmo, com a
 * meta; se nenhuma mede, fica o primeiro total, sem ela. @param {any} doc @param {OQueExiste} existe @param {any[]} alteracoes @returns {any[]}
 */
const levarIndicador = (doc, existe, alteracoes) => {
  const era = doc.colunas.find((/** @type {any} */ c) => c.id === doc.indicador?.coluna);
  const r = era ? /** @type {any} */ (aplicarNoRelatorio(doc, alteracoes)) : null;
  if (!r?.ok || r.definicao.indicador) return alteracoes;
  const novo = r.definicao;
  const contaDe = (/** @type {any} */ c) => c.conta ?? c.total ?? 'soma';
  const mesma = novo.colunas.find((/** @type {any} */ c) => (era.formula ? c.formula && c.nome === era.nome : era.campo ? c.campo === era.campo && !c.formula : contaDe(c) === 'contagem'));
  const total = mesma && !mesma.conta && !mesma.total && !agrupado(novo) ? [{ op: 'coluna', coluna: { ...mesma, total: TOTAIS_DA_LISTA.includes(contaDe(era)) ? contaDe(era) : 'soma' } }] : [];
  const pronto = total.length ? /** @type {any} */ (aplicarNoRelatorio(novo, total)).definicao : novo;
  const coluna = mesma ? pronto.colunas.find((/** @type {any} */ c) => c.id === mesma.id) : null;
  if (!coluna || !opcoesDeIndicador(pronto, existe).some((o) => o.value === coluna.id)) return [...alteracoes, ...virarIndicador(novo, existe)];
  const { meta } = doc.indicador;
  return [...alteracoes, ...total, { op: 'definir_indicador', indicador: { coluna: coluna.id, ...(meta && contaDe(coluna) === contaDe(era) ? { meta } : {}) } }];
};
// ── As cores (D-PROD-848) ──
/** O que uma coluna mede, sem o id e o título dela. @param {any} c */
const medidaDe = ({ id: _i, nome: _n, total: _t, casas: _c, ...resto }) => JSON.stringify(resto);
/**
 * As cores depois de uma mudança: seguem a conta delas quando ela muda de lugar, e saem da coluna que virou texto ou porcentagem.
 * Reais viram outra coisa num "parte do total", e a faixa ficaria valendo calada. `saiu`: as colunas que perderam a cor sem que
 * a pessoa as tirasse. @param {any} antes @param {any} depois @param {OQueExiste} existe @returns {{ alteracoes: any[], saiu: string[] }}
 */
export const levarDestaques = (antes, depois, existe) => {
  if (!antes.destaques?.length || antes.fonte !== depois.fonte || JSON.stringify(antes.colunas) === JSON.stringify(depois.colunas)) return { alteracoes: [], saiu: [] };
  const [vistasAntes, vistas] = [antes, depois].map((d) => colunasDoRelatorio(d, existe));
  /** @type {Set<string>} */ const saiu = new Set();
  // As que a própria mudança pôs ou trocou ficam como ela disse.
  const mexeu = depois.destaques?.some((/** @type {any} */ d) => !antes.destaques.some((/** @type {any} */ x) => JSON.stringify(x) === JSON.stringify(d)));
  if (mexeu) return { alteracoes: [], saiu: [] };
  const destaques = antes.destaques.flatMap((/** @type {any} */ d) => {
    const era = antes.colunas.find((/** @type {any} */ c) => c.id === d.coluna);
    const aMesma = depois.colunas.find((/** @type {any} */ c) => c.id === d.coluna);
    const [vistaAntes, vista] = [vistasAntes, vistas].map((l) => l.find((c) => c.id === d.coluna));
    if (!era || (aMesma && !vista)) return [d];
    if (aMesma && vista && ehNumerico(vista.tipo) && Boolean(vista.porcento) === Boolean(vistaAntes?.porcento)) return depois.destaques?.some((/** @type {any} */ x) => x.coluna === d.coluna) ? [d] : [];
    const nova = depois.colunas.find((/** @type {any} */ c) => medidaDe(c) === medidaDe(era));
    if (nova) return [{ ...d, coluna: nova.id }];
    if (aMesma || agrupado(antes) !== agrupado(depois)) saiu.add(vistaAntes?.nome ?? d.coluna);
    return [];
  });
  return { alteracoes: JSON.stringify(destaques) === JSON.stringify(depois.destaques ?? []) ? [] : [{ op: 'destacar', destaques }], saiu: [...saiu] };
};
/** @param {any} doc @param {{ coluna?: string, meta?: { valor: string, quando: string }|null }} parte @returns {any[]} */
export const mudarIndicador = (doc, parte) => {
  const { meta, ...resto } = { ...doc.indicador, ...parte };
  return [{ op: 'definir_indicador', indicador: { ...resto, ...(meta ? { meta } : {}) } }];
};
/**
 * Pode escolher período? E pode ficar sem? `datas`: por quais ele pode valer. A lista que perdeu a data ainda mostra o período que
 * ficou no documento, para dar como tirar. @param {any} doc @param {OQueExiste} existe @returns {{ tem: boolean, livre: boolean, datas: CampoVisto[] }}
 */
export const periodoDo = (doc, existe) => {
  const f = fonteDo(doc, existe);
  const datas = f ? datasDoPeriodo(f).map((id) => /** @type {CampoVisto} */ (f.campos.find((/** @type {any} */ c) => c.id === id))) : [];
  return { tem: datas.length > 0 || Boolean(doc?.periodo), livre: f?.natureza !== 'fato' || f.periodo_livre === true || !datas.length || limitaData(doc?.se, String(f.data)), datas };
};
/** A data por onde ele vale continua a mesma. @param {string} escolha o tipo, com os dias quando a escolha já os traz ("ultimos_dias:90") @param {any} [atual] @param {string} [hoje] */
export const periodoDoTipo = (escolha, atual = null, hoje = '') => {
  if (!escolha) return null;
  const [tipo, dias] = escolha.split(':');
  return {
    tipo, ...(COM_DIAS.includes(tipo) ? { dias: Number(dias) || (atual?.dias ?? 30) } : tipo === 'intervalo' ? { de: atual?.de ?? hoje, ate: atual?.ate ?? hoje } : {}), ...(atual?.campo ? { campo: atual.campo } : {}),
  };
};
/** Na lista, a conta própria cita os campos dos dados, e não as outras colunas: tirar uma não tira a outra. @param {any[]} colunas @param {Set<string>} fora @param {boolean} [deGrupos] */
const semDependentes = (colunas, fora, deGrupos = true) => {
  for (const c of colunas) if (DERIVADAS.some((k) => fora.has(c[k])) || (deGrupos && c.formula && [...citados(c.formula)].some((x) => fora.has(x)))) fora.add(c.id);
  return colunas.filter((c) => !fora.has(c.id));
};
/** Sem comparação, o "antes" e a variação não têm de onde sair. @param {any} doc @param {any} periodo @param {string|null} comparar @returns {any[]} */
export const mudarPeriodo = (doc, periodo, comparar) => {
  const com = periodo ? comparar : null;
  const colunas = com ? doc.colunas : semDependentes(doc.colunas, new Set(doc.colunas.filter((/** @type {any} */ c) => c.anterior !== undefined || c.variacao !== undefined).map((/** @type {any} */ c) => c.id)));
  return [{ op: 'definir_periodo', periodo, comparar: com }, ...(colunas.length !== doc.colunas.length ? [{ op: 'definir_colunas', colunas }] : [])];
};
/** Agrupado por data, os dias não são os mesmos: não há o que comparar. @param {any} doc @param {OQueExiste} existe */
export const daParaComparar = (doc, existe) => Boolean(doc.periodo) && !(doc.grupos ?? []).some((/** @type {any} */ g) => achar(doc, existe, g.campo)?.tipo === 'data');

// ── As linhas ──
/** Os campos de unidade que o agrupamento precisa ter por causa das contas. @param {any} doc @param {OQueExiste} existe @returns {string[]} */
const unidadesPedidas = (doc, existe) => [...new Set((doc.colunas ?? []).flatMap((/** @type {any} */ c) => { const de = c.conta !== undefined && c.conta !== 'contagem_distinta' ? achar(doc, existe, c.campo) : null; const mede = de?.pesa ? achar(doc, existe, de.pesa) : de; return mede?.unidade_de && !ehDinheiro(mede) ? [mede.unidade_de] : []; }))];
/** Os grupos que a pessoa escolheu: a unidade que entrou sozinha não aparece. Sem outro grupo, ou quando é a das colunas, foi a pessoa que a escolheu. @param {any} doc @param {OQueExiste} existe @returns {any[]} */
export const gruposVistos = (doc, existe) => {
  const [sozinhas, grupos] = [unidadesPedidas(doc, existe), doc.grupos ?? []];
  const outros = grupos.filter((/** @type {any} */ g) => !sozinhas.includes(g.campo) || (doc.cruzar && idDoGrupo(g) === doc.cruzar));
  return outros.length ? outros : grupos;
};
/** O agrupamento com as unidades certas. @param {any} doc @param {OQueExiste} existe @param {any[]} grupos os da pessoa @param {any[]} colunas @returns {any[]} */
const comUnidades = (doc, existe, grupos, colunas) => (!grupos.length ? grupos : [...grupos, ...unidadesPedidas({ ...doc, colunas }, existe).filter((u) => !grupos.some((g) => g.campo === u)).map((campo) => ({ campo }))]);
/** Com um grupo só à vista não há o que subtotalizar, e a chave some da tela: o subtotal sai junto. @param {any} doc @param {OQueExiste} existe @param {any[]} grupos @param {any[]} colunas @returns {any[]} */
const semSubtotalPreso = (doc, existe, grupos, colunas) => (doc.subtotais && gruposVistos({ ...doc, grupos, colunas }, existe).length < 2 ? [{ op: 'mostrar', subtotais: false }] : []);
/** @param {any} doc @param {OQueExiste} existe @returns {Array<{ value: string, label: string }>} */
export const camposDeGrupo = (doc, existe) => {
  const usados = (doc.grupos ?? []).map((/** @type {any} */ g) => g.campo);
  return paraVer(camposDo(doc, existe)).filter((c) => c.tipo !== 'instante' && c.tipo !== 'decimal' && !usados.includes(c.id) && !(doc.comparar && c.tipo === 'data')).map((c) => ({ value: c.id, label: c.nome }));
};
const idsUsados = (/** @type {any[]} */ grupos, /** @type {any[]} */ colunas) => new Set([...grupos.map(idDoGrupo), ...colunas.map((c) => c.id)]);
/** Soma leva o nome do campo; as outras contas, o nome que o servidor dá. @param {string} conta @param {CampoVisto|undefined} campo */
const nomeDa = (conta, campo) => (conta === 'soma' && campo ? { nome: campo.nome.length > TITULO ? `${campo.nome.slice(0, TITULO - 1).trimEnd()}…` : campo.nome } : {});
/** O preço de cada quilo tem média pela quantidade: 1.000 kg a R$ 2 e 1 kg a R$ 10 não dão R$ 6. @param {any} c */
const mediaDo = (c) => (c.pesa ? 'media_ponderada' : 'media');
/** @param {string} conta @param {any} campo */
const comPeso = (conta, campo) => (conta === 'media_ponderada' ? { peso: campo.pesa } : {});
/** A conta com que um campo entra num relatório agrupado. @param {CampoVisto} c */
const contaInicial = (c) => (campoSeSoma(c) ? 'soma' : ehNumerico(c.tipo) ? mediaDo(c) : 'contagem_distinta');

/** O campo por onde separar antes de somar; nulo quando não precisa, ou quando o filtro já deixa um lado só. @param {any} doc @param {OQueExiste} existe @returns {string|null} */
export const faltaSeparar = (doc, existe) => {
  const campo = Object.hasOwn(O_QUE_SEPARA, doc?.fonte ?? '') ? O_QUE_SEPARA[doc.fonte] : null;
  if (!campo || !achar(doc, existe, campo)) return null;
  const regras = Array.isArray(doc.se?.e) ? doc.se.e : [doc.se];
  const umLado = regras.some((/** @type {any} */ r) => r?.campo === campo && (r.op === 'igual' || (r.op === 'em' && r.valor?.length === 1)));
  return umLado || (doc.grupos ?? []).some((/** @type {any} */ g) => g.campo === campo) ? null : campo;
};
/** Soma alguma coisa que tem dois lados? @param {any} doc @param {OQueExiste} existe */
const somaAlgo = (doc, existe) => doc.colunas.some((/** @type {any} */ c) => { const de = achar(doc, existe, c.campo); return agrupado(doc) ? c.conta === 'soma' && Boolean(de && campoSeSoma(de)) : doc.totais !== false && c.total === 'soma'; });
/**
 * Tirar a condição do lado, ou incluir o valor depois, deixaria o que se paga somado com o que se recebe (D-PROD-856): o lado entra nas
 * linhas, ou o total sai da lista. Quem tirou o próprio lado das linhas escolheu assim. @param {any} antes @param {any} doc @param {OQueExiste} existe @returns {any[]}
 */
export const acertarLados = (antes, doc, existe) => {
  const campo = faltaSeparar(doc, existe);
  const jaEra = antes.fonte === doc.fonte && faltaSeparar(antes, existe) === campo && somaAlgo(antes, existe);
  if (!campo || !somaAlgo(doc, existe) || jaEra || (antes.grupos ?? []).some((/** @type {any} */ g) => g.campo === campo)) return [];
  if (!agrupado(doc)) return [{ op: 'definir_colunas', colunas: doc.colunas.map((/** @type {any} */ c) => { const { total, ...resto } = c; return total === 'soma' ? resto : c; }) }];
  return doc.grupos.length < LIMITES_RELATORIO.grupos ? [{ op: 'agrupar', grupos: [...doc.grupos, { campo }] }, { op: 'mostrar', totais: false }] : [{ op: 'mostrar', totais: false }];
};
/** As colunas da lista em que a soma no fim diz alguma coisa. @param {any} doc @param {OQueExiste} existe @returns {any[]} */
const colunasQueSomam = (doc, existe) => (faltaSeparar(doc, existe) ? [] : doc.colunas).filter((/** @type {any} */ c) => { const de = achar(doc, existe, c.campo); return Boolean(de && campoSeSoma(de)); });
/** Numa lista, o que se soma já vem com a soma no fim. @param {CampoVisto} c @param {Set<string>} usados @param {boolean} soma falso: há linhas de sinais contrários */
const colunaDaLista = (c, usados, soma) => ({ id: idLivre(c.id, usados), campo: c.id, ...(soma && campoSeSoma(c) ? { total: 'soma' } : {}) });

/** O que dá o mesmo somando antes ou depois: só soma e subtração de campos, e cada um vezes ou dividido por um número. @param {any} no @returns {boolean} */
const seSomaPorPartes = (no) => {
  if (!no?.op) return no?.campo !== undefined;
  const [a, b] = no.args;
  if (no.op === 'somar' || no.op === 'subtrair') return no.args.every(seSomaPorPartes);
  if (no.op === 'multiplicar') return no.args.length === 2 && ((seSomaPorPartes(a) && b.valor !== undefined) || (seSomaPorPartes(b) && a.valor !== undefined));
  return no.op === 'dividir' && no.args.length === 2 && seSomaPorPartes(a) && b.valor !== undefined;
};
/** Uma divisão entre somas também serve no grupo: o preço médio é o valor todo pela quantidade toda. @param {any} no */
const serveNoGrupo = (no) => seSomaPorPartes(no) || ((no?.op === 'dividir' || no?.op === 'percentual') && no.args.length === 2 && no.args.every(seSomaPorPartes));
/**
 * As contas próprias do outro lado do agrupamento: na lista citam campos; no grupo, as colunas que somam esses campos. A que não
 * tem de onde sair fica de fora, e também a que mudaria de sentido: preço vezes quantidade não é a soma dos preços vezes a soma das quantidades.
 * @param {any[]} deAntes @param {any[]} colunas as novas @param {boolean} juntando @returns {any[]}
 */
const contasRefeitas = (deAntes, colunas, juntando) => {
  /** @type {Map<string, string>} */
  const de = new Map(juntando ? colunas.filter((c) => c.conta === 'soma').map((c) => [c.campo, c.id]) : deAntes.filter((c) => c.conta === 'soma').map((c) => [c.id, c.campo]));
  const trocar = (/** @type {any} */ no) => (Array.isArray(no) ? no.map(trocar) : no && typeof no === 'object' ? Object.fromEntries(Object.entries(no).map(([k, v]) => [k, k === 'campo' ? de.get(v) : trocar(v)])) : no);
  const usados = new Set(colunas.map((c) => c.id));
  return deAntes.filter((c) => c.formula && [...citados(c.formula)].every((x) => de.has(x)) && (!juntando || serveNoGrupo(c.formula)))
    .map(({ total: _total, ...c }) => ({ ...c, id: idLivre(c.id, usados), formula: trocar(c.formula) }));
};
/** Os nomes das contas próprias e das comparações que uma mudança leva embora. @param {any} doc @param {any[]} alteracoes @param {OQueExiste} existe @returns {string[]} */
export const contasQueSaem = (doc, alteracoes, existe) => {
  const r = /** @type {any} */ (alteracoes.length ? aplicarNoRelatorio(doc, alteracoes) : null);
  if (!r?.ok) return [];
  const novas = r.definicao.colunas;
  const nomes = new Map(colunasDoRelatorio(doc, existe).map((c) => [c.id, c.nome]));
  return doc.colunas.filter((/** @type {any} */ c) => (c.formula ? !novas.some((/** @type {any} */ n) => n.formula && n.nome === c.nome) : (c.anterior ?? c.variacao) !== undefined && !novas.some((/** @type {any} */ n) => n.id === c.id)))
    .map((/** @type {any} */ c) => c.nome ?? nomes.get(c.id) ?? c.id);
};

/**
 * Troca os grupos da pessoa. Do registro para o grupo, os números viram soma e o resto sai; de volta, as contas viram os
 * próprios campos. @param {any} doc @param {OQueExiste} existe @param {any[]} grupos @returns {any[]}
 */
export const agruparPor = (doc, existe, grupos) => levarCruzado(doc, existe, levarIndicador(doc, existe, trocarGrupos(doc, existe, grupos)));
/** O grupo que virou colunas. @param {any} doc @returns {any} */
export const grupoCruzado = (doc) => (doc.cruzar ? (doc.grupos ?? []).find((/** @type {any} */ g) => idDoGrupo(g) === doc.cruzar) ?? null : null);
/**
 * Trocar "por mês" para "por ano" muda o id do grupo: as colunas continuam sendo dele. E se só ele sobra à vista, volta a ser
 * linha: a unidade, que entrou sozinha, não é linha que alguém pediu. @param {any} doc @param {OQueExiste} existe @param {any[]} alteracoes @returns {any[]}
 */
const levarCruzado = (doc, existe, alteracoes) => {
  const era = grupoCruzado(doc);
  const r = era ? /** @type {any} */ (aplicarNoRelatorio(doc, alteracoes)) : null;
  if (!r?.ok) return alteracoes;
  const novo = r.definicao.grupos.find((/** @type {any} */ g) => g.campo === era.campo);
  const grupo = novo && gruposVistos(r.definicao, existe).length > 1 ? idDoGrupo(novo) : null;
  return grupo === (r.definicao.cruzar ?? null) ? alteracoes : [...alteracoes, { op: 'cruzar', grupo }];
};
/**
 * Uma coluna para cada valor de um campo (D-PROD-841). O campo que ainda não junta as linhas entra no agrupamento; sem campo, sai
 * o que estava cruzado. @param {any} doc @param {OQueExiste} existe @param {string} campo @returns {any[]}
 */
export const cruzarPor = (doc, existe, campo) => {
  const vistos = gruposVistos(doc, existe);
  const era = grupoCruzado(doc);
  const jaTem = vistos.find((g) => g.campo === campo);
  if ((!campo && !era) || (era && jaTem === era)) return [];
  if (jaTem && !era) return [{ op: 'cruzar', grupo: idDoGrupo(jaTem) }];
  const ficam = vistos.filter((g) => g !== era);
  if (!campo) return agruparPor(doc, existe, ficam);
  const novo = jaTem ?? grupoNovo(doc, existe, campo);
  return [...agruparPor(doc, existe, jaTem ? ficam : [...ficam, novo]), { op: 'cruzar', grupo: idDoGrupo(novo) }];
};
/** O que impede de cruzar este relatório: a tela diz, em vez de o deixar parado. @param {any} doc @returns {'colunas'|'acumulado'|null} */
export const porQueNaoCruza = (doc) => (doc.colunas.length > LIMITES_DO_CRUZAMENTO.medidas ? 'colunas' : doc.colunas.some((/** @type {any} */ c) => c.acumulado !== undefined) ? 'acumulado' : null);
/** O que pode virar coluna: o que já junta as linhas, quando sobra outro para elas, e os outros campos. @param {any} doc @param {OQueExiste} existe @returns {Array<{ value: string, label: string }>} */
export const camposParaCruzar = (doc, existe) => {
  const vistos = gruposVistos(doc, existe);
  if (!vistos.length) return [];
  const era = grupoCruzado(doc);
  const deLinha = vistos.filter((g) => g !== era);
  const dosGrupos = [...(era ? [era] : []), ...(deLinha.length > 1 ? deLinha : [])].map((g) => ({ value: g.campo, label: achar(doc, existe, g.campo)?.nome ?? g.campo }));
  const cabe = era || (doc.grupos ?? []).length < LIMITES_RELATORIO.grupos;
  return [...dosGrupos, ...(cabe ? camposDeGrupo(doc, existe) : [])];
};
/** Cruzado, cada coluna leva poucos números: cheio, não se inclui outro. @param {any} doc */
export const cabeOutraColuna = (doc) => doc.colunas.length < (doc.cruzar ? LIMITES_DO_CRUZAMENTO.medidas : LIMITES_RELATORIO.colunas);
/** @param {any} doc @param {OQueExiste} existe @param {any[]} grupos @returns {any[]} */
const trocarGrupos = (doc, existe, grupos) => {
  const era = agrupado(doc);
  if (!grupos.length) {
    const campos = [...new Set([...gruposVistos(doc, existe).map((g) => g.campo), ...doc.colunas.map((/** @type {any} */ c) => c.campo).filter(Boolean)])].filter((c) => achar(doc, existe, c));
    const usados = new Set();
    const lista = campos.map((campo) => colunaDaLista(/** @type {any} */ (achar(doc, existe, campo)), usados, !faltaSeparar({ ...doc, grupos: [] }, existe)));
    return [{ op: 'agrupar', grupos: [] }, { op: 'definir_periodo', periodo: doc.periodo, comparar: null }, { op: 'definir_colunas', colunas: [...lista, ...contasRefeitas(doc.colunas, lista, false)] }, { op: 'ordenar', por: [] }];
  }
  let { colunas } = doc;
  // A pagar e a receber somados no mesmo grupo não querem dizer nada: o lado entra junto, e a pessoa tira se quiser.
  const separa = era || grupos.length >= LIMITES_RELATORIO.grupos ? null : faltaSeparar({ ...doc, grupos }, existe);
  if (separa && doc.colunas.some((/** @type {any} */ c) => { const de = achar(doc, existe, c.campo); return de && campoSeSoma(de); })) grupos = [...grupos, { campo: separa }];
  if (!era) {
    const usados = new Set(grupos.map(idDoGrupo));
    colunas = doc.colunas.flatMap((/** @type {any} */ c) => { const de = achar(doc, existe, c.campo); return de && ehNumerico(de.tipo) ? [{ id: idLivre(`total_${de.id}`, usados), ...nomeDa(contaInicial(de), de), conta: contaInicial(de), campo: de.id, ...comPeso(contaInicial(de), de) }] : []; });
    if (!colunas.length) colunas = [{ id: idLivre('quantos', usados), conta: 'contagem' }];
    colunas = [...colunas, ...contasRefeitas(doc.colunas, colunas, true)];
  }
  // O primeiro grupo é o do subtotal: a unidade que a pessoa não vê fica depois dos dela.
  const vistos = gruposVistos({ ...doc, grupos, colunas }, existe);
  const todos = comUnidades(doc, existe, [...vistos, ...grupos.filter((g) => !vistos.includes(g))], colunas);
  const porData = todos.some((g) => achar(doc, existe, g.campo)?.tipo === 'data');
  const primeira = colunas.find((/** @type {any} */ c) => c.conta === 'soma') ?? colunas[0];
  return [
    { op: 'agrupar', grupos: todos }, ...semSubtotalPreso(doc, existe, todos, colunas), ...(separa && todos.some((g) => g.campo === separa) ? [{ op: 'mostrar', totais: false }] : []),
    ...(porData && doc.comparar ? mudarPeriodo({ ...doc, colunas }, doc.periodo, null) : []),
    ...(era ? [] : [{ op: 'definir_colunas', colunas }, { op: 'ordenar', por: porData ? [{ coluna: idDoGrupo(todos[0]), sentido: 'cresce' }] : [{ coluna: primeira.id, sentido: 'decresce' }] }]),
    ...(era && doc.ordenar.some((/** @type {any} */ o) => !idsUsados(todos, colunas).has(o.coluna)) ? [{ op: 'ordenar', por: doc.ordenar.filter((/** @type {any} */ o) => idsUsados(todos, colunas).has(o.coluna)) }] : []),
  ];
};
/** @param {any} doc @param {OQueExiste} existe @param {string} campo */
export const grupoNovo = (doc, existe, campo) => ({ campo, ...(achar(doc, existe, campo)?.tipo === 'data' ? { por: 'mes' } : {}) });

// ── As colunas ──
/** Depois de mexer nas colunas, as unidades do agrupamento acompanham. @param {any} doc @param {OQueExiste} existe @param {any[]} colunas @returns {any[]} */
const comColunas = (doc, existe, colunas) => {
  const vistos = gruposVistos(doc, existe);
  const grupos = comUnidades(doc, existe, vistos, colunas);
  const mudou = JSON.stringify(grupos) !== JSON.stringify(doc.grupos);
  return [...(mudou ? [{ op: 'agrupar', grupos }] : []), { op: 'definir_colunas', colunas }, ...semSubtotalPreso(doc, existe, grupos, colunas)];
};
/** A coluna de onde esta sai, até chegar na que olha um campo. @param {any[]} colunas @param {any} c @returns {any} */
const origemDa = (colunas, c) => { const de = DERIVADAS.find((k) => c?.[k] !== undefined); return de ? origemDa(colunas, colunas.find((x) => x.id === c[de])) : c; };
/** Como a pessoa vê uma coluna: o campo e a conta sobre ele. `editavel` falso: montada na conversa. @param {any} doc @param {OQueExiste} existe @param {any} c */
export const verColuna = (doc, existe, c) => {
  const especie = especieDa(c);
  const origem = origemDa(doc.colunas, c);
  const campo = achar(doc, existe, origem?.campo);
  const conta = especie === 'conta' ? c.conta : especie === 'campo' ? c.total ?? '' : String(especie);
  const simples = origem?.conta === 'contagem' || Boolean(campo);
  const nome = colunasDoRelatorio(doc, existe).find((x) => x.id === c.id)?.nome ?? c.nome ?? (especie === 'campo' || especie === 'conta' ? t('reports.campoQueSaiu', 'Campo que saiu') : c.id);
  return { id: c.id, nome, campo: campo?.nome ?? nome, conta, temConta: agrupado(doc) || Boolean(conta) || Boolean(campo && ehNumerico(campo.tipo)), editavel: simples && especie !== 'formula' && (c.conta !== 'media_ponderada' || c.peso === /** @type {any} */ (campo)?.pesa) };
};
/** As contas que servem à coluna. @param {any} doc @param {OQueExiste} existe @param {any} c @returns {string[]} */
export const contasDa = (doc, existe, c) => {
  const origem = origemDa(doc.colunas, c);
  const campo = achar(doc, existe, origem?.campo);
  if (!agrupado(doc)) return campo && ehNumerico(campo.tipo) ? ['', ...TOTAIS_DA_LISTA] : ['', 'contagem'];
  const comparaveis = daParaComparar(doc, existe) ? ['anterior', 'variacao'] : [];
  // Cruzado não tem acumulado, que depende da ordem das linhas; o que já existe continua na lista, para dar como trocar.
  const daOrdem = !doc.cruzar || c.acumulado !== undefined ? ['acumulado'] : [];
  // Cruzado e cheio, não entra a conta de onde a derivada sairia: só se oferece a que já tem de onde sair.
  const cheio = !cabeOutraColuna(doc);
  const cabem = (/** @type {string[]} */ quais) => quais.filter((k) => !cheio || c[k] !== undefined || Boolean(baseDa(doc, c, campo, k)));
  if (!campo) return ['contagem', ...cabem(['percentual', ...daOrdem, ...comparaveis])];
  // A parte do total e o acumulado só saem do que se soma: enquanto existirem, esta continua soma.
  const presa = doc.colunas.some((/** @type {any} */ x) => x.percentual === c.id || x.acumulado === c.id);
  const contas = agregacoesDoTipo(campo.tipo).filter((a) => a !== (/** @type {any} */ (campo).pesa ? (c.conta === 'media' ? '' : 'media') : 'media_ponderada') && a !== 'contagem' && (!presa || a === 'soma'));
  return ehNumerico(campo.tipo) ? [...contas, ...cabem(['percentual', ...daOrdem, ...comparaveis])] : contas;
};
/** A coluna, antes desta, de onde uma conta derivada pode sair. @param {any} doc @param {any} c @param {CampoVisto|undefined} campo @param {string} conta */
const baseDa = (doc, c, campo, conta) => {
  const servem = doc.colunas.slice(0, doc.colunas.indexOf(c)).filter((/** @type {any} */ x) => x.conta !== undefined && (x.campo ?? null) === (campo?.id ?? null));
  const daSoma = servem.find((/** @type {any} */ x) => x.conta === (campo ? 'soma' : 'contagem'));
  if (conta === 'percentual' || conta === 'acumulado') return daSoma;
  // O antes e a variação são da conta que estava aqui: a variação da soma não sai do maior.
  if (c.conta !== undefined) return servem.find((/** @type {any} */ x) => x.conta === c.conta);
  const de = DERIVADAS.map((k) => c[k]).find((v) => v !== undefined);
  return servem.find((/** @type {any} */ x) => x.id === de) ?? daSoma ?? servem[0];
};
/** @param {any} doc @param {OQueExiste} existe @param {string} id @param {string} conta @returns {any[]} */
export const trocarConta = (doc, existe, id, conta) => {
  const i = doc.colunas.findIndex((/** @type {any} */ c) => c.id === id);
  const c = doc.colunas[i];
  if (!c || !contasDa(doc, existe, c).includes(conta)) return [];
  if (!agrupado(doc)) { const { total: _t, ...resto } = c; return [{ op: 'coluna', coluna: conta ? { ...resto, total: conta } : resto }]; }
  const origem = origemDa(doc.colunas, c);
  const campo = achar(doc, existe, origem.campo);
  if (!DERIVADAS.includes(conta)) return comColunas(doc, existe, doc.colunas.map((/** @type {any} */ x) => (x.id === id ? { id, ...nomeDa(conta, campo), conta, ...(campo ? { campo: campo.id } : {}), ...comPeso(conta, campo) } : x)));
  // A parte, o acumulado, o antes e a variação saem de uma conta que já está na tabela: sem ela, entra a que serve.
  const base = !campo ? 'contagem' : c.conta !== undefined && (conta === 'anterior' || conta === 'variacao') ? c.conta : 'soma';
  const antes = baseDa(doc, c, campo, conta);
  const usados = idsUsados(doc.grupos, doc.colunas);
  const nova = antes ? null : { id: idLivre(campo ? `total_${campo.id}` : 'quantos', usados), ...nomeDa(base, campo), conta: base, ...(campo ? { campo: campo.id, ...(base === 'media_ponderada' ? { peso: c.peso } : {}) } : {}) };
  // Quem saía desta passa a sair da mesma conta que ela.
  const de = (antes ?? /** @type {any} */ (nova)).id;
  const resto = doc.colunas.slice(i + 1).map((/** @type {any} */ x) => { const k = DERIVADAS.find((q) => x[q] === id); return k && c.conta !== undefined ? { ...x, [k]: de } : x; });
  const comparar = (conta === 'anterior' || conta === 'variacao') && !doc.comparar ? [{ op: 'definir_periodo', periodo: doc.periodo, comparar: 'periodo_anterior' }] : [];
  // O acumulado depende da ordem das linhas: quem ordenava por esta coluna passa a ordenar pela conta de onde ela sai.
  const ordem = conta === 'acumulado' && doc.ordenar.some((/** @type {any} */ o) => o.coluna === id) ? [{ op: 'ordenar', por: doc.ordenar.map((/** @type {any} */ o) => (o.coluna === id ? { ...o, coluna: de } : o)) }] : [];
  return [...comparar, ...comColunas(doc, existe, [...doc.colunas.slice(0, i), ...(nova ? [nova] : []), { id, [conta]: de }, ...resto]), ...ordem];
};
/** O que dá para pôr numa coluna. @param {any} doc @param {OQueExiste} existe @returns {Array<{ value: string, label: string }>} */
export const camposDeColuna = (doc, existe) => {
  const campos = camposDo(doc, existe);
  const nosGrupos = agrupado(doc) ? (doc.grupos ?? []).map((/** @type {any} */ g) => g.campo) : [];
  const unidades = campos.map((c) => c.unidade_de).filter(Boolean);
  const [primeiros, outros] = [paraVer(campos).filter((c) => ehNumerico(c.tipo)), paraVer(campos).filter((c) => !ehNumerico(c.tipo) && !unidades.includes(c.id))];
  return (agrupado(doc) ? [...primeiros, ...outros] : [...outros, ...primeiros]).filter((c) => !nosGrupos.includes(c.id)).map((c) => ({ value: c.id, label: c.nome }));
};
/** @param {any} doc @param {OQueExiste} existe @param {string} campo ou `QUANTOS` @returns {any[]} */
export const incluirColuna = (doc, existe, campo) => {
  const usados = idsUsados(agrupado(doc) ? doc.grupos : [], doc.colunas);
  if (campo === QUANTOS) return comColunas(doc, existe, [...doc.colunas, { id: idLivre('quantos', usados), conta: 'contagem' }]);
  const de = achar(doc, existe, campo);
  if (!de) return [];
  if (!agrupado(doc)) return [{ op: 'coluna', coluna: { id: idLivre(de.id, usados), campo: de.id } }];
  const conta = contaInicial(de);
  return comColunas(doc, existe, [...doc.colunas, { id: idLivre(`${conta === 'soma' ? 'total' : conta.startsWith('media') ? 'media' : 'quantos'}_${de.id}`, usados), ...nomeDa(conta, de), conta, campo: de.id, ...comPeso(conta, de) }]);
};
/** Tira a coluna e as que saíam dela. @param {any} doc @param {OQueExiste} existe @param {string} id @returns {{ alteracoes: any[], juntas: string[] }} */
export const tirarColuna = (doc, existe, id) => {
  const fora = new Set([id]);
  const ficam = semDependentes(doc.colunas, fora, agrupado(doc));
  const nomes = colunasDoRelatorio(doc, existe);
  return { alteracoes: comColunas(doc, existe, ficam), juntas: [...[...fora].filter((x) => x !== id).map((x) => nomes.find((c) => c.id === x)?.nome ?? x), ...(fora.has(doc.indicador?.coluna) ? [t('reports.oIndicadorDele', 'o indicador deste relatório')] : [])] };
};
/** Muda de lugar; a que sai de outra nunca passa para antes dela. @param {any} doc @param {string} id @param {number} para @returns {any[]} */
export const moverColuna = (doc, id, para) => {
  const c = doc.colunas.find((/** @type {any} */ x) => x.id === id);
  if (!c) return [];
  const colunas = doc.colunas.filter((/** @type {any} */ x) => x.id !== id);
  colunas.splice(Math.max(0, Math.min(para, colunas.length)), 0, c);
  const vistas = new Set();
  const naOrdem = colunas.every((/** @type {any} */ x) => { vistas.add(x.id); return DERIVADAS.every((k) => x[k] === undefined || vistas.has(x[k])) && (!agrupado(doc) || !x.formula || [...citados(x.formula)].every((q) => vistas.has(q) || (doc.grupos ?? []).some((/** @type {any} */ g) => idDoGrupo(g) === q))); });
  return naOrdem ? [{ op: 'definir_colunas', colunas }] : [];
};
/** @param {any} doc @param {string} id @param {string} nome @returns {any[]} */
export const renomearColuna = (doc, id, nome) => {
  const c = doc.colunas.find((/** @type {any} */ x) => x.id === id);
  if (!c) return [];
  const { nome: _n, ...resto } = c;
  return [{ op: 'coluna', coluna: nome.trim() ? { ...resto, nome } : resto }];
};

// ── A ordem ──
/** @param {any} doc @param {OQueExiste} existe @returns {Array<{ value: string, label: string }>} */
export const opcoesDeOrdem = (doc, existe) => {
  const daOrdem = new Set(doc.colunas.filter((/** @type {any} */ c) => c.acumulado !== undefined).map((/** @type {any} */ c) => c.id));
  semDependentes(doc.colunas, daOrdem);
  const cruzado = grupoCruzado(doc);
  const vistos = gruposVistos(doc, existe).filter((g) => g !== cruzado).map((g) => g.campo);
  return colunasDoRelatorio(doc, existe).filter((c) => !daOrdem.has(c.id) && !(c.grupo && !vistos.includes(c.campo))).map((c) => ({ value: c.id, label: c.nome }));
};
/** O total no fim: na lista ele só existe nas colunas que têm uma conta. `cabe` falso: não há o que somar. @param {any} doc @param {OQueExiste} existe */
export const totalDo = (doc, existe) => {
  const [emGrupo, comConta] = [agrupado(doc), doc.colunas.some((/** @type {any} */ c) => c.total)];
  return { ligado: doc.totais !== false && (emGrupo || comConta), cabe: emGrupo || comConta || colunasQueSomam(doc, existe).length > 0 };
};
/** Ligar o total numa lista sem conta nenhuma põe a soma no que se soma. @param {any} doc @param {OQueExiste} existe @param {boolean} totais @returns {any[]} */
export const mostrarTotal = (doc, existe, totais) => [
  { op: 'mostrar', totais },
  ...(totais && !totalDo({ ...doc, totais }, existe).ligado ? colunasQueSomam(doc, existe).map((c) => ({ op: 'coluna', coluna: { ...c, total: 'soma' } })) : []),
];
/** Põe, troca ou tira a meta de um indicador do alto (D-PROD-854). @param {any} doc @param {string} id @param {{ valor: string, quando: string }|null} meta @returns {any[]} */
export const mudarMeta = (doc, id, meta) => [{ op: 'escolher_indicadores', ids: doc.indicadores, metas: { [id]: meta } }];
/** Os indicadores que cabem neste relatório. @param {any} doc @param {OQueExiste} existe @returns {Array<{ value: string, label: string }>} */
export const indicadoresQueCabem = (doc, existe) => Object.entries(existe.indicadores)
  .filter(([id, i]) => !doc.indicadores.includes(id) && !(i.com_periodo && !doc.periodo && periodoDo(doc, existe).datas.length) && Object.keys(doc.recorte ?? {}).every((k) => i.recortes.includes(k)))
  .map(([id, i]) => ({ value: id, label: i.nome })).sort((a, b) => a.label.localeCompare(b.label));

// ── O gráfico ──
/** A fatia juntaria o que se paga com o que se recebe: com o lado separando as linhas de outro grupo, não há pizza. @param {any} doc @param {OQueExiste} existe */
const fatiaMistura = (doc, existe) => gruposVistos(doc, existe).length > 1 && doc.grupos.some((/** @type {any} */ g) => g.campo === O_QUE_SEPARA[doc.fonte]);
/** As colunas que cabem num tipo de gráfico; `junto`: só as que dividem o eixo com esta. @param {any} doc @param {OQueExiste} existe @param {string} tipo @param {string} [junto] @returns {Array<{ value: string, label: string }>} */
export const colunasDoGrafico = (doc, existe, tipo, junto) => {
  if (tipo === 'pizza' && fatiaMistura(doc, existe)) return [];
  const prontas = colunasDoRelatorio(doc, existe).filter((c) => !c.grupo && ehNumerico(c.tipo));
  const com = junto ? prontas.find((c) => c.id === junto) : undefined;
  return prontas.filter((c) => (tipo !== 'pizza' || seSomaNoGrafico(doc.colunas, c.id)) && (!com || medidaDaColuna(c) === medidaDaColuna(com))).map((c) => ({ value: c.id, label: c.nome }));
};
/** Escolher o tipo já escolhe o que desenhar: o que estava, ou a primeira coluna que serve. @param {any} doc @param {OQueExiste} existe @param {string} tipo vazio tira @returns {any[]} */
export const trocarGrafico = (doc, existe, tipo) => {
  if (!tipo) return [{ op: 'definir_grafico', grafico: null }];
  const servem = colunasDoGrafico(doc, existe, tipo).map((c) => c.value);
  const [primeira = servem.find((id) => doc.colunas.some((/** @type {any} */ c) => c.id === id && c.conta === 'soma')) ?? servem[0]] = (doc.grafico?.colunas ?? []).filter((/** @type {string} */ c) => servem.includes(c));
  return primeira ? desenharColunas(doc, existe, tipo, [primeira]) : [];
};
/** @param {any} doc @param {OQueExiste} existe @param {string} tipo @param {string[]} colunas @returns {any[]} */
export const desenharColunas = (doc, existe, tipo, colunas) => {
  const juntas = colunasDoGrafico(doc, existe, tipo, colunas[0]).map((c) => c.value);
  const cabem = colunas.filter((c) => juntas.includes(c)).slice(0, umaCorPorColuna(doc, existe, tipo) ? LIMITES_DO_GRAFICO.series : 1);
  return cabem.length ? [{ op: 'definir_grafico', grafico: { tipo, colunas: cabem } }] : [];
};
/** Várias colunas no mesmo gráfico: só com um grupo à vista, porque o segundo já separa as cores. @param {any} doc @param {OQueExiste} existe @param {string} tipo */
export const umaCorPorColuna = (doc, existe, tipo) => tipo !== 'pizza' && gruposVistos(doc, existe).length < 2;
/** O que mudou no relatório pode ter deixado o gráfico sem servir: ele se ajusta, ou sai. @param {any} doc @param {OQueExiste} existe @returns {any[]} */
export const acertarGrafico = (doc, existe) => {
  if (!doc.grafico || !fonteDo(doc, existe)) return [];
  const { tipo, colunas } = doc.grafico;
  if (tipo === 'pizza' && fatiaMistura(doc, existe)) return desenharColunas(doc, existe, 'barras', colunas);
  if (!conferirRelatorio(doc, { existe, daTela: true }).problemas.some((p) => p.caminho.startsWith('grafico'))) return [];
  const servem = colunasDoGrafico(doc, existe, tipo).map((c) => c.value);
  const ficam = colunas.filter((/** @type {string} */ c) => servem.includes(c));
  const novo = desenharColunas(doc, existe, tipo, ficam.length ? ficam : servem.slice(0, 1));
  return novo.length ? novo : trocarGrafico(doc, existe, '');
};

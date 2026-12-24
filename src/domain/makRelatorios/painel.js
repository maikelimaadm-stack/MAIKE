/**
 * O painel de uma lista de dados (D-PROD-800): os números do período e os gráficos. Puro. Começa pronto, a partir dos campos
 * que a lista tem; o relatório que a pessoa marcar "mostrar no painel" entra na frente e toma o lugar do pronto que separa
 * pelo mesmo campo. Cada cartão é um relatório comum: quem abre vê com a própria permissão.
 */
import { t } from '@/lib/i18n';
import { O_QUE_SEPARA, periodoNaTela } from './palavras';
import { comData } from '@/domain/makStudio/documento';
import { ehNumerico } from '../../../compartilhado/plataforma/index.js';
import { datasDoPeriodo } from '../../../compartilhado/plataforma/leitura.js';
import { conferirRelatorio, relatorioVazio } from '../../../compartilhado/plataforma/relatorios/index.js';
import { LIMITES_DO_GRAFICO } from '../../../compartilhado/plataforma/relatorios/grafico.js';
import { ficaParaDepois, numerosDoComeco, paraVer } from './editor';
import { campoSeSoma } from './somas';

/** @typedef {import('../../../compartilhado/plataforma/automacoes/definicao.js').OQueExiste} OQueExiste @typedef {import('../../../compartilhado/plataforma/automacoes/definicao.js').CampoVisto} CampoVisto @typedef {import('./lista').LinhaDoRelatorio} LinhaDoRelatorio */
/** @typedef {{ id: string, grupo: string|null, titulo: string, por_tempo: boolean, documento?: any, chave?: string, so_de?: LinhaDoRelatorio['so_de'] }} CartaoDoPainel `documento`: um pronto; `chave`: um relatório da pessoa ou de todos */

export const PERIODO_DO_PAINEL = Object.freeze({ tipo: 'mes_ate_hoje' });
const UM_ANO = Object.freeze({ tipo: 'ultimos_dias', dias: 365 });
/** Os prontos completam o painel até aqui; com tantos da pessoa, ficam só os dela. */
const CARTOES = 4;
const BARRAS = 10;
const TITULO = 60;
/** Nas listas do sistema, os textos que juntam vários registros: um nome próprio daria uma barra para cada linha. */
const JUNTAM = Object.freeze(['categoria', 'pasto', 'lote', 'setor', 'tipo', 'uso', 'marca', 'cidade', 'atividade', 'responsavel', 'forrageira', 'capim', 'natureza', 'centro_custo', 'item']);
const curto = (/** @type {string} */ s) => (s.length > TITULO ? `${s.slice(0, TITULO - 1).trimEnd()}…` : s);

/** A data por onde o painel conta: a da lista ou, sem ela, quando o registro foi criado. @param {any} f */
const dataDo = (f) => { const datas = datasDoPeriodo(f); return f.data ?? (datas.includes('criado_em_dia') ? 'criado_em_dia' : datas[0] ?? null); };
/** @param {any} f @param {any} periodo */
const noPeriodo = (f, periodo) => { const campo = dataDo(f); return campo ? comData(f, campo === f.data ? periodo : { ...periodo, campo }) : null; };
/** Os números que dizem alguma coisa somados, sem o que muda de unidade em cada linha. @param {any} f @returns {CampoVisto[]} */
const numerosDo = (f) => numerosDoComeco(paraVer(f.campos).filter((c) => ehNumerico(c.tipo) && campoSeSoma(c) && !ficaParaDepois(f, c) && (!c.unidade_de || c.grandeza === 'dinheiro')));
/** Por que campos separar: as escolhas primeiro, depois os nomes. O que vem de outro registro e o texto livre ficam de fora. @param {any} f @returns {CampoVisto[]} */
const separadores = (f) => {
  const campos = paraVer(f.campos).filter((c) => !c.ligado && !ficaParaDepois(f, c));
  const nomes = new Set(f.campos.filter((/** @type {any} */ c) => c.interno || c.cadastro).map((/** @type {any} */ c) => c.id));
  const situacao = campos.filter((c) => c.id === 'situacao');
  const vinculos = campos.filter((c) => c.tipo === 'texto' && (nomes.has(c.id.replace(/_nome$/, '')) || nomes.has(`${c.id}_id`) || JUNTAM.includes(c.id)));
  return [...campos.filter((c) => c.tipo === 'opcao' && c.id !== 'situacao' && !f.campos.some((/** @type {any} */ x) => x.unidade_de === c.id)), ...vinculos, ...situacao];
};

/**
 * O painel que qualquer lista já tem.
 * @param {string} fonte @param {OQueExiste} existe @returns {{ numeros: any, graficos: CartaoDoPainel[], so_de: LinhaDoRelatorio['so_de'] }|null} `numeros`: o relatório de uma linha só
 */
export const painelPronto = (fonte, existe) => {
  const f = Object.hasOwn(existe.fontes, fonte) ? existe.fontes[fonte] : null;
  if (!f) return null;
  const abre = (/** @type {any} */ d) => conferirRelatorio(d, { existe, daTela: true }).ok;
  const base = { ...relatorioVazio(curto(f.nome)), fonte, periodo: noPeriodo(f, PERIODO_DO_PAINEL) };
  const so_de = { recorte: {}, aceita: f.campos.filter((/** @type {any} */ c) => c.cadastro).map((/** @type {any} */ c) => c.id) };
  const numeros = numerosDo(f);
  const principal = numeros.filter((c) => c.calculado).pop() ?? numeros[0] ?? null;
  const quantos = t('reports.quantos', 'Quantos');
  // O que se paga e o que se recebe não se somam, nem o que entra com o que sai: o alto só conta, e cada gráfico separa.
  const separa = Object.hasOwn(O_QUE_SEPARA, fonte) ? O_QUE_SEPARA[fonte] : null;
  const junto = (/** @type {any[]} */ grupos) => (separa && !grupos.some((g) => g.campo === separa) ? [...grupos, { campo: separa }] : grupos);
  const contas = [{ id: 'quantos', nome: quantos, conta: 'contagem' }, ...numeros.map((c, i) => ({ id: `total_${i + 1}`, nome: curto(c.nome), conta: 'soma', campo: c.id }))];
  const comparar = base.periodo ? 'periodo_anterior' : null;
  const noAlto = separa ? contas.slice(0, 1) : contas;
  const alto = { ...base, comparar, colunas: [...noAlto, ...(comparar ? noAlto.map((c) => ({ id: `${c.id}_var`, variacao: c.id })) : [])] };
  const conta = principal ? { ...contas[numeros.indexOf(principal) + 1], id: 'valor' } : { ...contas[0], id: 'valor' };
  const doQue = principal ? principal.nome : quantos;
  /** @param {string} id @param {string} titulo @param {any} mais @returns {CartaoDoPainel[]} */
  const cartao = (id, titulo, mais) => { const documento = { ...base, nome: curto(titulo), colunas: [conta], ...mais }; return abre(documento) ? [{ id, grupo: documento.grupos[0].campo, titulo, por_tempo: documento.periodo?.tipo === UM_ANO.tipo, documento, so_de }] : []; };
  const data = dataDo(f);
  return {
    so_de,
    numeros: abre(alto) ? alto : null,
    graficos: [
      ...(data ? cartao('mes', t('reports.valorPorMes', '{{oQue}} por mês', { oQue: doQue }), { periodo: noPeriodo(f, UM_ANO), grupos: junto([{ campo: data, por: 'mes' }]), ordenar: [{ coluna: `${data}_mes`, sentido: 'cresce' }], grafico: { tipo: 'colunas', colunas: ['valor'] } }) : []),
      ...separadores(f).slice(0, CARTOES - 1).flatMap((c) => cartao(c.id, t('reports.graficoDe', '{{oQue}} por {{eixo}}', { oQue: doQue, eixo: c.nome.toLowerCase() }), {
        grupos: junto([{ campo: c.id }]), ordenar: [{ coluna: 'valor', sentido: 'decresce' }],
        ...(c.tipo === 'opcao' && junto([{ campo: c.id }]).length === 1 && (c.opcoes?.length ?? 99) <= LIMITES_DO_GRAFICO.pontos.pizza ? { grafico: { tipo: 'pizza', colunas: ['valor'] } } : { ...(junto([{ campo: c.id }]).length === 1 ? { limite: BARRAS } : {}), grafico: { tipo: 'barras', colunas: ['valor'] } }),
      })),
    ],
  };
};
/** O que olha para a frente (as contas da semana que vem) não troca pelo período do painel, que olha para trás. @param {any} p */
export const paraAFrente = (p) => p?.tipo === 'proximos_dias' || p?.tipo === 'intervalo';
/** Os da pessoa na frente; os prontos completam. @param {readonly LinhaDoRelatorio[]} dela já só os deste painel @param {readonly CartaoDoPainel[]} prontos @returns {CartaoDoPainel[]} */
export const cartoesDoPainel = (dela, prontos) => {
  const usados = new Set(dela.map((l) => l.painel?.grupo));
  const meus = dela.map((l) => ({ id: l.id, chave: l.id, grupo: l.painel?.grupo ?? null, titulo: paraAFrente(l.periodo) ? `${l.nome} · ${periodoNaTela(l.periodo)}` : l.nome, por_tempo: l.painel?.por_tempo === true, periodo: l.periodo, so_de: l.so_de }));
  return [...meus, ...prontos.filter((p) => !usados.has(p.grupo)).slice(0, Math.max(0, CARTOES - meus.length))];
};
/** Ele separa por tudo o que se escolheu ver? Separar só por uma parte daria um número que ninguém pediu. @param {LinhaDoRelatorio['so_de']|undefined} so_de @param {Record<string, string>} recorte */
export const segueAEscolha = (so_de, recorte) => Object.keys(recorte).every((k) => so_de?.aceita.includes(k));
/** O nome diz quando o número não é só do que se escolheu ver. @param {string} nome @param {LinhaDoRelatorio['so_de']|undefined} so_de @param {Record<string, string>} recorte */
export const comAEscolha = (nome, so_de, recorte) => (segueAEscolha(so_de, recorte) ? nome
  : Object.keys(recorte).some((k) => k in (so_de?.recorte ?? {})) ? t('reports.comAEscolhaDele', '{{nome}} · com a escolha dele', { nome }) : t('reports.todaAFazenda', '{{nome}} · toda a fazenda', { nome }));
/**
 * O pedido de um cartão no período do painel. A linha do tempo tem o período dela; o que é a situação de agora não tem nenhum.
 * @param {CartaoDoPainel & { periodo?: any }} c @param {any} periodo @param {Record<string, string>} [recorte] só de uma máquina, de um produto ou de um depósito @returns {any}
 */
export const pedidoDoCartao = (c, periodo, recorte = {}) => {
  const seu = c.documento ? c.documento.periodo : c.periodo;
  const { campo: _outra, ...limpo } = periodo ?? {};
  const muda = {
    ...(seu && periodo && !c.por_tempo && !(c.chave && paraAFrente(seu)) ? { periodo: { ...limpo, ...(seu.campo ? { campo: seu.campo } : {}) } } : {}),
    ...(Object.keys(recorte).length && segueAEscolha(c.so_de, recorte) ? { recorte: { ...c.so_de?.recorte, ...recorte } } : {}),
  };
  const ajustes = Object.keys(muda).length ? { ajustes: muda } : {};
  if (c.documento) return { documento: c.documento, ...ajustes };
  const [onde, id] = [String(c.chave)[0], String(c.chave).slice(2)];
  return { ...(onde === 'g' ? { salvo: id } : { id }), ...ajustes };
};

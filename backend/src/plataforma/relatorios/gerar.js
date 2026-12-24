/**
 * Relatório — do banco à tela. Só leitura, numa fotografia só da fazenda, com a permissão de quem ABRE relida a cada vez: o
 * relatório que outra pessoa montou nunca mostra mais do que esta pode ver.
 */
import { mesmoPeriodo, periodoDeComparacao, periodoDeComparacaoAteHoje } from '../../../../compartilhado/plataforma/index.js';
import { dataDoPeriodo } from '../../../../compartilhado/plataforma/leitura.js';
import { agrupado, camposUsados, conferirRelatorio, documentoDoDetalhe, linhasDaLinha, metasDe, montarGrafico, montarRelatorio, paraQuemAbre, planoDoGrafico, semColunasVazias, soAsQueSaem } from '../../../../compartilhado/plataforma/relatorios/index.js';
import { podeExportar } from '../catalogoDados/catalogoDados.js';
import { lerFonte } from '../catalogoDados/leitorFonte.js';
import { calcularIndicadores, indicadorExportavel } from '../indicadores/calcularIndicadores.js';

/** O que quem abre pode trocar na hora, sem mudar o relatório guardado. */
export const AJUSTES = Object.freeze(['periodo', 'comparar', 'recorte']);
const PROBLEMAS_NA_RESPOSTA = 20;
/**
 * Quanto trabalho cabe num pedido: registros × (colunas × 10 + partes das fórmulas). A conta não cede a vez no servidor: perto
 * de 5 segundos no pior caso medido, e acima disso é recusado antes de começar.
 */
export const TRABALHO_MAXIMO = 22_000_000;
const PESO_DA_COLUNA = 10;
const partesDe = (/** @type {any} */ no) => (no && typeof no === 'object' ? 1 + Object.values(no).reduce((n, x) => n + partesDe(x), 0) : 0);
// O cruzado se monta três vezes (células, linhas e colunas), e mais uma se tiver gráfico.
const vezes = (/** @type {any} */ doc) => (doc.cruzar ? 3 + Number(Boolean(doc.grafico)) : 1);
/** @param {any} doc @param {number} registros */
export const trabalhoDe = (doc, registros) => vezes(doc) * registros * doc.colunas.reduce((/** @type {number} */ n, /** @type {any} */ c) => n + PESO_DA_COLUNA + partesDe(c.formula), PESO_DA_COLUNA);

/** O documento como esta pessoa pode abrir, ou os problemas. @param {any} porta @param {any} pessoa @param {any} documento @param {Record<string, any>} [ajustes] */
export const prepararRelatorio = (porta, pessoa, documento, ajustes = {}) => {
  const existe = porta.existePara(pessoa);
  const pedido = { ...documento, ...Object.fromEntries(AJUSTES.filter((k) => ajustes[k] !== undefined).map((k) => [k, ajustes[k]])) };
  const primeira = conferirRelatorio(pedido, { existe, publicado: true });
  // Sem a forma certa, nem se tenta tirar o que ela não vê.
  if (!primeira.guardavel || primeira.ok) return { existe, doc: pedido, escondidas: 0, ...primeira };
  const { doc, escondidas } = paraQuemAbre(pedido, existe);
  return { existe, doc, escondidas, ...conferirRelatorio(doc, { existe, publicado: true }) };
};
/** @param {any} a @param {any} b */
const mesmoRecorte = (a, b) => [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])].every((k) => a?.[k] === b?.[k]);
/**
 * A meta é do período e do recorte que quem montou escolheu; vendo outro, ela seria de outra conta, e sai. O indicador que é
 * só a situação de agora não muda com o período, e a meta dele fica.
 * @param {any} doc o que se vê @param {any} documento o que foi montado @param {(id: string) => boolean} comPeriodo
 */
const comAsMetasQueValem = (doc, documento, comPeriodo) => {
  if (!doc.metas) return doc;
  const { metas, ...sem } = doc;
  const [ve, era] = [doc.periodo ?? {}, documento.periodo ?? {}];
  const noPeriodo = mesmoPeriodo(ve, era) && (ve.campo ?? null) === (era.campo ?? null);
  if (!mesmoRecorte(doc.recorte, documento.recorte)) return sem;
  return { ...sem, ...metasDe(metas, noPeriodo ? doc.indicadores : doc.indicadores.filter((/** @type {string} */ id) => !comPeriodo(id))) };
};
/** @param {any} porta @param {ReturnType<typeof prepararRelatorio>} p */
export const exigirQueAbra = (porta, { ok, problemas }) => {
  if (ok) return;
  const p = problemas.find((x) => x.impede === 'rascunho') ?? problemas[0];
  throw porta.recusa('RELATORIO_NAO_ABRE', p.mensagem, p.caminho || null, { ...(p.caminho === 'fonte' && p.codigo === 'dados_desconhecidos' ? { especie: 'proibido' } : {}), detalhes: { problemas: problemas.slice(0, PROBLEMAS_NA_RESPOSTA) } });
};

/**
 * @param {{ porta: any, pessoa: any, empresaId: string, documento: any, ajustes?: Record<string, any>, dentro?: Record<string, any>, para_exportar?: boolean, com_regional?: boolean }} p  `com_regional`: traz também quem escreve os valores no idioma da fazenda; `dentro`: só os registros desta linha dele, em lista (D-PROD-852)
 */
export const gerarRelatorio = async ({ porta, pessoa, empresaId, documento, ajustes, dentro, para_exportar = false, com_regional = para_exportar }) => {
  const preparado = prepararRelatorio(porta, pessoa, documento, ajustes);
  exigirQueAbra(porta, preparado);
  const { existe, escondidas } = preparado;
  let { doc } = preparado;
  /** O relatório de onde a linha saiu: é ele que diz quais registros são dela. */
  const deOnde = doc;
  if (dentro) doc = documentoDoDetalhe(doc, existe, dentro);
  const { catalogo, indicadores } = porta.oQueExiste(pessoa);
  doc = comAsMetasQueValem(doc, documento, (id) => Boolean(indicadores.get(id)?.periodo));
  const fonte = catalogo.get(doc.fonte);
  const usados = (/** @type {any} */ d) => camposUsados(d, (id) => existe.fontes[d.fonte].campos.find((/** @type {any} */ c) => c.id === id));
  const doOriginal = usados(deOnde);
  if (dentro && para_exportar) doc = soAsQueSaem(doc, (c) => doOriginal.includes(c) || podeExportar(fonte, [c], pessoa.permite));
  const campos = dentro ? [...new Set([...doOriginal, ...usados(doc)])].sort() : doOriginal;
  /** Uma linha por registro: ela diz qual é, para a tela o abrir. */
  const emLista = !para_exportar && !agrupado(doc);
  let indicadoresFora = 0;
  if (para_exportar) {
    if (!podeExportar(fonte, campos, pessoa.permite)) throw porta.recusa('SEM_PERMISSAO', `você pode ver, mas não exportar, "${fonte.nome}"`, null, { especie: 'proibido' });
    const saem = doc.indicadores.filter((/** @type {string} */ id) => indicadorExportavel(id, { indicadores, catalogo, permite: pessoa.permite }));
    indicadoresFora = doc.indicadores.length - saem.length;
    doc = { ...doc, indicadores: saem };
  }

  const lido = await porta.emLeitura(pessoa, empresaId, async (/** @type {any} */ f) => {
    const periodo = doc.periodo ? porta.periodo(doc.periodo, f.hoje) : null;
    const ler = (/** @type {any} */ per) => lerFonte(fonte, { com_destino: emLista, tx: f.tx, clienteId: pessoa.clienteId, empresaId: f.empresaId, hoje: f.hoje, campos, periodo: per && { ...per, ...(doc.periodo.campo ? { campo: doc.periodo.campo } : {}) }, recorte: doc.recorte ?? {}, condicao: doc.se ?? null });
    const linhas = await ler(periodo);
    // Período que ainda corre compara com o mesmo trecho de antes, como os indicadores. O que já traz registro para a frente
    // (vencimento, prazo) compara inteiro: o resto do período também já está escrito.
    const data = dataDoPeriodo(fonte, doc.periodo);
    const inteiro = doc.periodo?.tipo === 'proximos_dias' || Boolean(data?.adiante) || linhas.some((/** @type {any} */ l) => l[data?.id] > f.hoje);
    const comparacao = periodo && doc.comparar ? (inteiro ? periodoDeComparacao(periodo, doc.comparar) : periodoDeComparacaoAteHoje(periodo, f.hoje, doc.comparar)) : null;
    const anteriores = comparacao ? await ler(comparacao) : null;
    const oficiais = doc.indicadores.length ? (await calcularIndicadores({
      ...f, catalogo, indicadores, clienteId: pessoa.clienteId, permite: pessoa.permite, casasDaMoeda: porta.casasDaMoeda,
      ids: doc.indicadores, periodo: doc.periodo ?? null, comparar: doc.comparar ?? null, recorte: doc.recorte ?? {}, parametros: {}, objetivos: doc.metas ?? {},
    })).indicadores : [];
    return { hoje: f.hoje, moeda: f.moeda, periodo, comparacao, linhas, anteriores, indicadores: oficiais, ...(com_regional ? { regional: await porta.regional(f, f.moeda) } : {}) };
  });
  // A conta fica fora da transação: não segura a conexão do banco enquanto calcula.
  const { linhas: lidas, anteriores, ...resto } = lido;
  const linhas = dentro ? linhasDaLinha(deOnde, dentro, lidas, existe) : lidas;
  if (trabalhoDe(doc, linhas.length + (anteriores?.length ?? 0)) > TRABALHO_MAXIMO) throw porta.recusa('RELATORIO_PESADO', `são ${linhas.length} registros para ${doc.colunas.length} colunas; use um período menor, um filtro ou menos colunas`, 'periodo');
  const montado = montarRelatorio(doc, { linhas, anteriores }, { existe, hoje: lido.hoje });
  const pronto = dentro ? semColunasVazias(montado) : montado;
  return {
    ...(emLista ? { registro_tipo: fonte.abre?.tipo ?? existe.fontes[doc.fonte].registro ?? null } : {}),
    nome: doc.nome, descricao: doc.descricao ?? '', dados: fonte.nome, registros: linhas.length, escondidas, ...resto, ...pronto,
    ...(doc.destaques?.length ? { destaques: doc.destaques } : {}),
    ...(doc.grafico ? { grafico: montarGrafico(doc, planoDoGrafico(doc, { linhas, anteriores }, { existe, hoje: lido.hoje }, pronto)) } : {}),
    ...(para_exportar ? { doc, indicadores_fora: indicadoresFora } : {}),
  };
};

/**
 * Relatório — do banco à tela. Só leitura, numa fotografia só da fazenda, com a permissão de quem ABRE relida a cada vez: o
 * relatório que outra pessoa montou nunca mostra mais do que esta pode ver.
 */
import { periodoDeComparacao } from '../../../../compartilhado/plataforma/index.js';
import { camposUsados, conferirRelatorio, montarRelatorio, paraQuemAbre } from '../../../../compartilhado/plataforma/relatorios/index.js';
import { podeExportar } from '../catalogoDados/catalogoDados.js';
import { lerFonte } from '../catalogoDados/leitorFonte.js';
import { calcularIndicadores, indicadorExportavel } from '../indicadores/calcularIndicadores.js';

/** O que quem abre pode trocar na hora, sem mudar o relatório guardado. */
export const AJUSTES = Object.freeze(['periodo', 'comparar', 'recorte']);
const PROBLEMAS_NA_RESPOSTA = 20;

/** O documento como esta pessoa pode abrir, ou a recusa com o motivo. @param {any} porta @param {any} pessoa @param {any} documento @param {Record<string, any>} [ajustes] */
export const prepararRelatorio = (porta, pessoa, documento, ajustes = {}) => {
  const existe = porta.existePara(pessoa);
  const pedido = { ...documento, ...Object.fromEntries(AJUSTES.filter((k) => ajustes[k] !== undefined).map((k) => [k, ajustes[k]])) };
  const { doc, escondidas } = paraQuemAbre(pedido, existe);
  const { ok, problemas } = conferirRelatorio(doc, { existe });
  return { existe, doc, escondidas, ok, problemas };
};
/** @param {any} porta @param {ReturnType<typeof prepararRelatorio>} p */
export const exigirQueAbra = (porta, { ok, problemas }) => {
  if (ok) return;
  const [p] = problemas;
  throw porta.recusa('RELATORIO_NAO_ABRE', p.mensagem, p.caminho || null, { ...(p.caminho === 'fonte' && p.codigo === 'dados_desconhecidos' ? { especie: 'proibido' } : {}), detalhes: { problemas: problemas.slice(0, PROBLEMAS_NA_RESPOSTA) } });
};

/**
 * @param {{ porta: any, pessoa: any, empresaId: string, documento: any, ajustes?: Record<string, any>, para_exportar?: boolean }} p
 */
export const gerarRelatorio = async ({ porta, pessoa, empresaId, documento, ajustes, para_exportar = false }) => {
  const preparado = prepararRelatorio(porta, pessoa, documento, ajustes);
  exigirQueAbra(porta, preparado);
  const { existe, doc, escondidas } = preparado;
  const { catalogo, indicadores } = porta.oQueExiste();
  const fonte = catalogo.get(doc.fonte);
  const campos = camposUsados(doc, (id) => existe.fontes[doc.fonte].campos.find((/** @type {any} */ c) => c.id === id));
  if (para_exportar && !podeExportar(fonte, campos, pessoa.permite)) throw porta.recusa('SEM_PERMISSAO', `você pode ver, mas não exportar, "${fonte.nome}"`, null, { especie: 'proibido' });
  const ids = para_exportar ? doc.indicadores.filter((/** @type {string} */ id) => indicadorExportavel(id, { indicadores, catalogo, permite: pessoa.permite })) : doc.indicadores;

  return porta.emLeitura(pessoa, empresaId, async (/** @type {any} */ f) => {
    const periodo = doc.periodo ? porta.periodo(doc.periodo, f.hoje) : null;
    const antes = periodo && doc.comparar ? periodoDeComparacao(periodo, doc.comparar) : null;
    const ler = (/** @type {any} */ per) => lerFonte(fonte, { tx: f.tx, clienteId: pessoa.clienteId, empresaId: f.empresaId, hoje: f.hoje, campos, periodo: per, recorte: doc.recorte ?? {}, condicao: doc.se ?? null });
    const linhas = await ler(periodo);
    const pronto = montarRelatorio(doc, { linhas, anteriores: antes ? await ler(antes) : null }, { existe, hoje: f.hoje });
    const oficiais = ids.length ? (await calcularIndicadores({
      ...f, catalogo, indicadores, clienteId: pessoa.clienteId, permite: pessoa.permite, casasDaMoeda: porta.casasDaMoeda,
      ids, periodo: doc.periodo ?? null, comparar: doc.comparar ?? null, recorte: doc.recorte ?? {}, parametros: {},
    })).indicadores : [];
    return {
      nome: doc.nome, descricao: doc.descricao ?? '', dados: fonte.nome, hoje: f.hoje, moeda: f.moeda, periodo, comparacao: antes, registros: linhas.length, escondidas, indicadores: oficiais, ...pronto,
      ...(para_exportar ? { regional: await porta.regional(f, f.moeda) } : {}),
    };
  });
};

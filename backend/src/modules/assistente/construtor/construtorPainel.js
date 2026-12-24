/**
 * MAK IA — o painel montado pela conversa (D-PROD-838): os relatórios e os indicadores que já existem, na ordem da pessoa. O
 * painel não tem conta nenhuma (D-PROD-857); aqui entra o que esta pessoa pode citar, pelo nome, e o cartão em palavras.
 *
 * É uma definição como as outras do MAK Studio: criar e mudar gravam só o rascunho, pelas mesmas rotas da tela.
 */

import { ehObjeto, semAcento } from '../../../../../compartilhado/makStudio/index.js';
import { TIPOS_PERIODO } from '../../../../../compartilhado/plataforma/periodos.js';
import { periodoEmPalavras } from '../../../../../compartilhado/plataforma/palavras.js';
import { ALTERACOES_DO_PAINEL, TIPO_PAINEL, aplicarNoPainel, conferirPainel, painelVazio } from '../../../../../compartilhado/plataforma/paineis/index.js';
import { TIPO_RELATORIO } from '../../../../../compartilhado/plataforma/relatorios/index.js';
import { portaMaike } from '../../../plataforma/porta/portaMaike.js';
import { comCodigo, contexto as contextoDaPlataforma, copiar, jaExistem, paraLer, parecidos } from './construtorPlataforma.js';
import { comoFica, comum, conferirCom } from './construtorStudio.js';
import { ligarConstrutor } from './contratoConstrutor.js';
import { normalizarPainel } from './escritaDaPlataforma.js';
import { LEVA_NO_PAINEL, semSumirNada } from './oQueCadaUmaLeva.js';
import { codigoDe } from './peloNomeDaPlataforma.js';

/** @typedef {import('./contratoConstrutor.js').Linha} Linha @typedef {import('./contratoConstrutor.js').ContextoDoConstrutor} ContextoDoConstrutor */

/** O mesmo pedido confere, resume e completa: os relatórios de todos se leem uma vez. @type {WeakMap<object, Promise<any>>} */
const lidos = new WeakMap();
/** O que a conversa já sabe da pessoa, mais os relatórios que valem para todos nesta fazenda. @param {ContextoDoConstrutor} ctx */
const contexto = (ctx) => {
  const achado = lidos.get(ctx) ?? (async () => {
    const [c, { pessoa, empresaId }] = await Promise.all([contextoDaPlataforma(ctx), paraLer(ctx)]);
    const relatorios = (await portaMaike.relatorios.publicados(pessoa, empresaId, 'real')).map((/** @type {any} */ r) => ({ id: r.id, nome: String(r.documento.nome), grafico: Boolean(r.documento.grafico) }));
    return { ...c, relatorios, indicadores: Object.entries(portaMaike.existePara(pessoa).indicadores).map(([id, i]) => ({ id, nome: String(/** @type {any} */ (i).nome) })) };
  })();
  lidos.set(ctx, achado);
  return achado;
};
const peloId = (/** @type {Array<{ id: string, nome: string }>} */ lista) => Object.fromEntries(lista.map((x) => [x.id, x]));
/** @param {any} p @param {any} c */
const nomeDaParte = (p, c) => (p.tipo === 'titulo' ? p.texto : (p.tipo === 'indicador' ? c.indicadores.find((/** @type {any} */ x) => x.id === p.indicador) : c.relatorios.find((/** @type {any} */ x) => x.id === p.relatorio))?.nome) ?? (p.salvo ? 'um relatório só de quem montou' : 'algo que saiu de uso');

// ─── o que a IA cita pelo nome ───────────────────────────────────────────────

const comNomes = (/** @type {Array<{ id: string, nome: string }>} */ lista) => lista.map((x) => ({ id: x.id, nomes: [x.nome] }));
/** @param {any} parte @param {any} c @param {boolean} nova */
const comOCodigo = (parte, c, nova) => {
  if (!ehObjeto(parte)) return parte;
  /** @type {Record<string, any>} */ const p = { ...parte, ...(parte.relatorio === undefined ? {} : { relatorio: codigoDe(parte.relatorio, comNomes(c.relatorios)) }), ...(parte.indicador === undefined ? {} : { indicador: codigoDe(parte.indicador, comNomes(c.indicadores)) }) };
  // Relatório sem gráfico entra como tabela, como na tela: "gráfico" mostraria um quadro vazio.
  const semGrafico = p.tipo === 'relatorio' && c.relatorios.some((/** @type {any} */ r) => r.id === p.relatorio && !r.grafico);
  return nova && semGrafico && p.mostra === undefined ? { ...p, mostra: 'tabela', largura: p.largura ?? 'inteira' } : p;
};
/** @param {any} partida @param {any[]} alteracoes @param {any} _registro @param {ContextoDoConstrutor} ctx */
const completar = async (partida, alteracoes, _registro, ctx) => {
  const c = await contexto(ctx);
  const partes = (partida?.partes ?? []).map((/** @type {any} */ p) => ({ id: p.id, nomes: [nomeDaParte(p, c)] }));
  return { alteracoes: alteracoes.map((a) => (!ehObjeto(a) ? a : {
    ...a, ...(a.parte === undefined ? {} : { parte: comOCodigo(a.parte, c, a.op === 'incluir_parte') }), ...(['mudar_parte', 'mover_parte', 'tirar_parte'].includes(a.op) ? { id: codigoDe(a.id, partes) } : {}),
  })) };
};

// ─── a conferência ───────────────────────────────────────────────────────────

/** O que não se achou volta com o que fazer: publicar antes, ou o nome parecido. @param {any} d @param {any} c */
const conferir = (d, c) => {
  const existe = { indicadores: peloId(c.indicadores), relatorios: peloId(c.relatorios) };
  const r = conferirCom({ conferir: (/** @type {any} */ doc) => conferirPainel(doc, { existe, paraTodos: true }) })(d, c);
  const antes = new Set((c.ctx.antes?.partes ?? []).map((/** @type {any} */ p) => p.id));
  return { problemas: r.problemas.flatMap((/** @type {any} */ p) => {
    const parte = d.partes?.[Number(/^partes\[(\d+)\]/.exec(p.caminho)?.[1])];
    // O que já estava no painel e deixou de servir não impede de mudar o resto: impede de publicar, e a tela diz.
    if (parte && antes.has(parte.id) && ['so_da_pessoa', 'relatorio_desconhecido', 'indicador_desconhecido'].includes(p.codigo)) return [{ ...p, impede: 'publicacao' }];
    if (p.codigo === 'relatorio_desconhecido') {
      const rascunho = c.existem.find((/** @type {any} */ x) => x.tipo === TIPO_RELATORIO && (x.id === parte.relatorio || semAcento(x.nome) === semAcento(parte.relatorio)));
      if (rascunho) return [{ ...p, mensagem: `o relatório "${rascunho.nome}" só entra num painel depois de publicado para todos, na tela do MAK Studio, em Relatórios: diga isso à pessoa` }];
      const l = parecidos(parte.relatorio, c.relatorios);
      return [{ ...p, mensagem: `não há o relatório "${parte.relatorio}" entre os publicados.${l.length ? ` Parecidos: ${comCodigo(l)}` : ' Crie o relatório antes, ou use outro'}` }];
    }
    if (p.codigo === 'indicador_desconhecido') { const l = parecidos(parte.indicador, c.indicadores); return [{ ...p, mensagem: `não há o indicador "${parte.indicador}".${l.length ? ` Parecidos: ${comCodigo(l)}` : ' Chame vocabulario_construcao com procurar'}` }]; }
    return [p];
  }) };
};

// ─── o cartão, em palavras ───────────────────────────────────────────────────

/** @param {any} p @param {any} c */
const parteEmPalavras = (p, c) => (p.tipo === 'titulo' ? `título: ${p.texto}` : p.tipo === 'indicador' ? `indicador: ${nomeDaParte(p, c)}` : `relatório: ${nomeDaParte(p, c)}, ${p.mostra === 'grafico' ? 'em gráfico' : 'em tabela'}, ${p.largura === 'inteira' ? 'na largura toda' : 'em meia largura'}`);
const PERIODO = 'Período';
const periodoDe = (/** @type {any} */ d) => (d.periodo ? `${periodoEmPalavras(d.periodo)}, em tudo que tem período` : 'cada relatório no período dele');
const doAlto = (/** @type {any} */ d) => [{ rotulo: 'Nome', valor: String(d.nome) }, ...(d.descricao ? [{ rotulo: 'Descrição', valor: d.descricao }] : []), { rotulo: PERIODO, valor: periodoDe(d) }];
const mostrarPartes = (/** @type {any} */ d, /** @type {any} */ c) => (d.partes ?? []).map((/** @type {any} */ p, /** @type {number} */ i) => ({ rotulo: `${i + 1}º`, valor: parteEmPalavras(p, c) }));
/** O que entra, o que sai, o que muda e a ordem nova: com a posição no rótulo, tirar a primeira pareceria mudar todas. @param {any} antes @param {any} depois @param {ContextoDoConstrutor} ctx @returns {Promise<Linha[]>} */
const mudancas = async (antes, depois, ctx) => {
  const c = await contexto(ctx);
  const [velhas, novas] = [antes, depois].map((d) => new Map((d.partes ?? []).map((/** @type {any} */ p) => [p.id, parteEmPalavras(p, c)])));
  const [era, ficou] = [antes, depois].map(doAlto).map((l) => new Map(l.map((x) => [x.rotulo, x.valor])));
  const comuns = (/** @type {Map<string, string>} */ de, /** @type {Map<string, string>} */ em) => [...de.keys()].filter((id) => em.has(id)).join();
  return [
    ...['Nome', 'Descrição', PERIODO].filter((k) => era.get(k) !== ficou.get(k)).map((k) => ({ rotulo: k, valor: `${era.get(k) ?? 'sem'} → ${ficou.get(k) ?? 'sai'}` })),
    ...[...novas].filter(([id]) => !velhas.has(id)).map(([, v]) => ({ rotulo: 'Entra', valor: v })),
    ...[...novas].filter(([id, v]) => velhas.has(id) && velhas.get(id) !== v).map(([id, v]) => ({ rotulo: 'Muda', valor: `${velhas.get(id)} → ${v}` })),
    ...[...velhas].filter(([id]) => !novas.has(id)).map(([, v]) => ({ rotulo: 'Sai', valor: v })),
    ...(comuns(velhas, novas) !== comuns(novas, velhas) ? [{ rotulo: 'Ordem', valor: depois.partes.map((/** @type {any} */ p) => nomeDaParte(p, c)).join(', ') }] : []),
  ];
};

// ─── a peça ──────────────────────────────────────────────────────────────────

const PAINEL = semSumirNada(Object.freeze({
  tipo: TIPO_PAINEL, nome: 'Painel', alteracoes: ALTERACOES_DO_PAINEL, vazia: painelVazio, aplicar: aplicarNoPainel, conferir,
}), LEVA_NO_PAINEL);
const COMO_ESCREVER = Object.freeze({
  partes: 'incluir_parte, uma por vez, na ordem em que aparecem: { "tipo": "indicador", "indicador": id }, { "tipo": "relatorio", "relatorio": id, "mostra": "grafico" ou "tabela", "largura": "meia" ou "inteira" } ou { "tipo": "titulo", "texto": "Gado" }. Até 16. Indicadores seguidos ficam lado a lado: ponha primeiro os números, depois os gráficos.',
  falta: 'número ou gráfico que a pessoa quer e não está em relatorios nem em indicadores: o painel não faz conta. Monte com o que há e diga em uma frase qual relatório falta criar e publicar.',
  periodo: 'definir_periodo vale para tudo que tem período; sem ele, cada relatório fica no seu.',
});
const EXEMPLO = Object.freeze([
  { op: 'definir_dados', dados: { nome: 'Minha fazenda hoje' } }, { op: 'definir_periodo', periodo: { tipo: 'mes_atual' } },
  { op: 'incluir_parte', parte: { tipo: 'indicador', indicador: 'estoque.valor' } }, { op: 'incluir_parte', parte: { tipo: 'titulo', texto: 'Gastos' } },
]);

/** @type {import('./contratoConstrutor.js').Construtor} */
export const CONSTRUTOR_PAINEL = ligarConstrutor({
  ...PAINEL,
  vocabulario: (/** @type {any} */ c) => ({
    como_escrever: COMO_ESCREVER, exemplo: EXEMPLO, relatorios: c.relatorios.map((/** @type {any} */ r) => ({ id: r.id, nome: r.nome, ...(r.grafico ? { grafico: true } : {}) })), indicadores: c.indicadores, periodos: TIPOS_PERIODO, ja_existem: jaExistem(c, TIPO_PAINEL),
    nao_da: ['Pôr num painel o relatório que a pessoa guardou só para ela: pela conversa, só os publicados para todos. Na tela dá, num painel que também fica só dela.', 'Publicar o painel para todos pela conversa: só na tela do MAK Studio, em Relatórios, Painéis.'],
  }),
}, {
  descricao: 'painel: uma página com os indicadores, gráficos e relatórios que já existem, na ordem da pessoa. Não faz conta nova.',
  ...comum(PAINEL, contexto), copiar, completar, normalizar: normalizarPainel, mudancas,
  resumir: async (d, ctx) => [...doAlto(d), ...mostrarPartes(d, await contexto(ctx))],
  simular: async () => ({ linhas: [comoFica('rascunho no MAK Studio, em Relatórios, Painéis: só quem monta vê, até você publicar')] }),
});

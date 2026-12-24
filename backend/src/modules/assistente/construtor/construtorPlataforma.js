/**
 * MAK IA — o relatório e a automação com condição na conversa (D-PROD-780). As peças são da Plataforma, puras; aqui entra o
 * que esta pessoa pode ver e fazer, a simulação com os dados da fazenda e o cartão em palavras.
 *
 * Os dois são definições do MAK Studio como as outras: criar e mudar gravam só o rascunho, pelas mesmas rotas da tela.
 *
 * As listas de dados não cabem inteiras numa resposta: a primeira consulta traz os nomes; os campos vêm das listas que a IA
 * pedir em `dados`.
 */

import { ehObjeto, semAcento } from '../../../../../compartilhado/makStudio/index.js';
import { TIPOS_PERIODO } from '../../../../../compartilhado/plataforma/periodos.js';
import { nomeDaOpcao } from '../../../../../compartilhado/plataforma/opcoes.js';
import { condicaoEmPalavras } from '../../../../../compartilhado/plataforma/palavras.js';
import { TIPO_RELATORIO, colunasDoRelatorio, compararRelatorios, criarConstrutorDoRelatorio, metaEscrita, resumirRelatorio } from '../../../../../compartilhado/plataforma/relatorios/index.js';
import { TIPO_AUTOMACAO, camposDaRegra, compararAutomacoes, criarConstrutorDaAutomacao, resumirAutomacao } from '../../../../../compartilhado/plataforma/automacoes/index.js';
import { simulacaoEmLinhas, simularAutomacao } from '../../../plataforma/automacoes/simular.js';
import { codigoDoIndicador } from '../../../plataforma/indicadores/indicadorDaPessoa.js';
import { portaMaike } from '../../../plataforma/porta/portaMaike.js';
import { simularRelatorio } from '../../../plataforma/relatorios/simular.js';
import { pedidosEmLinhas } from '../assistenteLancamentos.js';
import { NA_PLATAFORMA } from './cadastrosCitados.js';
import { CONTAS, contaEmPalavras } from './contaEmPalavras.js';
import { comoFica, comum, conferirCom, copiaDe } from './construtorStudio.js';
import { normalizarAutomacao, normalizarRelatorio } from './escritaDaPlataforma.js';
import { somaDosDoisLados } from './ladosContrarios.js';
import { LEVA_NA_AUTOMACAO, LEVA_NO_RELATORIO, semSumirNada } from './oQueCadaUmaLeva.js';
import { comOsCodigosDaPlataforma } from './peloNomeDaPlataforma.js';
import { ligarConstrutor, mudancasDoResumo } from './contratoConstrutor.js';

/** @typedef {import('./contratoConstrutor.js').Linha} Linha @typedef {import('./contratoConstrutor.js').ContextoDoConstrutor} ContextoDoConstrutor */

/** O mesmo pedido confere, resume e simula: a pessoa e o que ela vê se leem uma vez. @type {WeakMap<object, Promise<any>>} */
const lidos = new WeakMap();
/** @param {ContextoDoConstrutor} ctx */
export const contexto = (ctx) => {
  const achado = lidos.get(ctx) ?? (async () => {
    // Sem fazenda: a definição vale para a conta, e pode citar o módulo criado de qualquer fazenda dela, como na tela.
    const [pessoa, lista] = await Promise.all([portaMaike.pessoaComModulos(ctx.contexto, null), ctx.ler?.('studio.definicao.listar')]);
    return {
      ctx, pessoa, proprioId: ctx.id ?? undefined, existe: await portaMaike.existeParaPublicar(pessoa), nomes: portaMaike.nomesPara(pessoa),
      existem: (lista?.definicoes ?? []).filter((/** @type {any} */ d) => d.situacao !== 'arquivado'),
    };
  })();
  lidos.set(ctx, achado);
  return achado;
};
/** Quem lê os dados é a pessoa, na fazenda da conversa. @param {ContextoDoConstrutor} ctx */
export const paraLer = async (ctx) => ({ porta: portaMaike, pessoa: await portaMaike.pessoaComModulos(ctx.contexto, ctx.empresaId), empresaId: ctx.empresaId });
/** O que a peça confere e, se ela deixar passar, os cadastros citados pelo código. @param {(d: any, c: any) => { problemas: any[] }} conferir */
const comOsCadastros = (conferir) => async (/** @type {any} */ d, /** @type {any} */ c) => {
  const { problemas } = conferir(d, c);
  // O que já somava os dois lados foi escolha de alguém na tela: mudar outra coisa nele não obriga a desfazer.
  const lados = c.ctx.antes && somaDosDoisLados(c.ctx.antes, c.existe) ? null : somaDosDoisLados(d, c.existe);
  const todos = [...(lados ? [{ codigo: 'soma_lados_contrarios', ...lados, impede: 'rascunho' }] : []), ...problemas];
  if (todos.some((p) => p.impede !== 'publicacao')) return { problemas: todos };
  return { problemas: [...await NA_PLATAFORMA.naoAchados(d, await paraLer(c.ctx), c.ctx.antes, c.nomes), ...todos] };
};

/** Palavras que qualquer nome tem: não fazem um parecer com o outro. */
const SEM_PESO = new Set(['uma', 'foi', 'dos', 'das', 'por', 'para', 'com', 'que', 'nos', 'nas']);
const palavrasDe = (/** @type {any} */ t) => semAcento(t).split(/[^a-z0-9]+/).filter((p) => p.length > 2 && !SEM_PESO.has(p)).map((p) => p.replace(/s$/, ''));
/** Os que têm alguma palavra do que foi dito, os de mais palavras em comum primeiro. @param {any} dito @param {Array<{ id: string, nome: string }>} lista */
export const parecidos = (dito, lista) => {
  const ditas = palavrasDe(dito);
  const pontos = (/** @type {any} */ x) => { const dele = palavrasDe(`${x.nome} ${x.id}`); return ditas.filter((p) => dele.includes(p)).length; };
  return lista.map((x) => ({ x, n: pontos(x) })).filter((p) => p.n).sort((a, b) => b.n - a.n).slice(0, 5).map((p) => p.x);
};
export const comCodigo = (/** @type {any[]} */ l) => l.map((x) => `${x.nome} (${x.id})`).join(', ');
/**
 * O que não se achou volta com o que há de parecido: a IA acerta na segunda tentativa, em vez de adivinhar outro nome. Sem
 * nada parecido, vão os nomes todos, uma vez só. @param {(d: any, c: any) => Promise<{ problemas: any[] }>} conferir
 */
const comDicas = (conferir) => async (/** @type {any} */ d, /** @type {any} */ c) => {
  const r = await conferir(d, c);
  const fontes = Object.entries(c.existe.fontes).map(([id, f]) => ({ id, nome: /** @type {any} */ (f).nome }));
  const campos = c.existe.fontes[String(d?.fonte ?? d?.olhar?.fonte)]?.campos ?? [];
  let listados = false;
  const dica = (/** @type {any} */ p) => {
    const dito = /: ([^:]+)$/.exec(p.mensagem)?.[1];
    if (p.mensagem === 'período desconhecido') return `; use um de: ${TIPOS_PERIODO.join(', ')}. Uma semana é ultimos_dias com dias 7`;
    if (p.codigo === 'fato_desconhecido' && dito) { const l = parecidos(dito, Object.entries(c.existe.fatos).map(([id, f]) => ({ id, nome: String(/** @type {any} */ (f).nome ?? f) }))); return l.length ? `. Parecidos: ${comCodigo(l)}` : ''; }
    if (/^não há a coluna /.test(p.mensagem)) return d.colunas?.length ? `; as colunas são: ${colunasDoRelatorio(d, c.nomes).map((/** @type {any} */ x) => `${x.nome} (${x.id})`).join(', ')}` : '';
    if (p.codigo === 'dados_desconhecidos' && dito) { const l = parecidos(dito, fontes); return l.length ? `. Parecidos: ${comCodigo(l)}` : ''; }
    if (/^opcao_desconhecida$/i.test(p.codigo)) {
      const citados = JSON.stringify(d?.se ?? '');
      const comOpcoes = campos.filter((/** @type {any} */ x) => Array.isArray(x.opcoes) && citados.includes(`"campo":"${x.id}"`));
      return comOpcoes.length ? `. As opções: ${comOpcoes.map((/** @type {any} */ x) => `${x.nome}: ${x.opcoes.map((/** @type {any} */ o) => (ehObjeto(o) ? `${o.nome} (${o.id})` : `${nomeDaOpcao(o, x)} (${o})`)).join(', ')}`).join('; ')}` : '';
    }
    if (!['campo_desconhecido', 'CAMPO_DESCONHECIDO'].includes(p.codigo) || !dito || !campos.length || /coluna/.test(p.mensagem)) return '';
    const l = parecidos(dito, campos);
    if (l.length) return `. Parecidos: ${comCodigo(l)}`;
    if (listados) return '';
    listados = true;
    return `. Os campos são: ${comCodigo(campos)}`;
  };
  return { ...r, problemas: r.problemas.map((/** @type {any} */ p) => ({ ...p, mensagem: `${p.mensagem}${dica(p)}` })) };
};

/** As listas pelo nome e, das pedidas (ou da que a definição já usa), os campos. @param {any} v @param {any} c @param {string|undefined} [daDefinicao] */
const dadosDoVocabulario = (v, { ctx }, daDefinicao) => {
  const pedidos = [...new Set([...(ctx.dados ?? []), ...(daDefinicao ? [daDefinicao] : [])])];
  const campos = v.dados.filter((/** @type {any} */ f) => pedidos.includes(f.id));
  // O que um lançamento pede: `studio.<módulo>.criar`, por exemplo.
  const lancamentos = (v.operacoes ?? []).filter((/** @type {any} */ o) => pedidos.includes(o.id));
  const faltam = pedidos.filter((id) => ![...campos, ...lancamentos].some((/** @type {any} */ f) => f.id === id));
  return {
    ...(ctx.dados?.length ? {} : { dados: v.dados.map((/** @type {any} */ f) => ({ id: f.id, nome: f.nome })), como_ver_os_campos: 'chame de novo com dados: [ids das listas que vai usar, até 3]; vêm os campos de cada uma' }),
    ...(campos.length ? { campos_de: campos } : {}), ...(lancamentos.length ? { campos_do_lancamento: lancamentos } : {}),
    ...(faltam.length ? { nao_achei: faltam } : {}),
    operadores: v.operadores,
  };
};
/** Os relatórios que valem para todos: só eles se abrem por um aviso (D-PROD-850). @param {any} c @returns {any[]} */
const relatoriosPublicados = (c) => c.existem.filter((/** @type {any} */ d) => d.tipo === TIPO_RELATORIO && d.situacao === 'publicado' && d.versao_real !== null);
/** Os códigos no lugar dos nomes, com o que esta pessoa vê. @param {any} partida @param {any[]} alteracoes @param {any} _registro @param {ContextoDoConstrutor} ctx */
const completar = async (partida, alteracoes, _registro, ctx) => {
  const c = await contexto(ctx);
  return { alteracoes: comOsCodigosDaPlataforma(partida, alteracoes, { ...c.existe, relatorios: Object.fromEntries(relatoriosPublicados(c).map((d) => [d.id, d])) }) };
};
/** @param {any} d */
export const copiar = (d) => ({ definicao: { ...structuredClone(d), nome: copiaDe(d.nome) } });
export const jaExistem = (/** @type {any} */ c, /** @type {string} */ tipo) => c.existem.filter((/** @type {any} */ d) => d.tipo === tipo).map((/** @type {any} */ d) => ({ id: d.id, nome: d.nome, situacao: d.situacao }));
const enxutos = (/** @type {any[]} */ indicadores) => indicadores.map((i) => ({ id: i.id, nome: i.nome, ...(i.com_periodo ? { com_periodo: true } : {}), ...(i.recortes.length ? { recortes: i.recortes } : {}) }));

// ─── o cartão, em palavras ───────────────────────────────────────────────────

/** O que uma coluna mostra. @param {any} c @param {any} fonte @param {(id: string) => string} coluna */
const colunaEmPalavras = (c, fonte, coluna) => {
  const campo = (/** @type {string} */ id) => fonte?.campos.find((/** @type {any} */ x) => x.id === id)?.nome ?? coluna(id);
  const total = c.total ? `; no fim, ${CONTAS[c.total] === 'quantos' ? 'quantos' : `${CONTAS[c.total] ?? c.total} tudo`}` : '';
  if (c.conta) return c.conta === 'contagem' ? 'quantos registros' : `${CONTAS[c.conta] ?? c.conta} ${campo(c.campo)}${c.peso ? `, com o peso de ${campo(c.peso)}` : ''}`;
  if (c.formula) return `conta: ${contaEmPalavras(c.formula, (id) => (coluna(id) !== id ? coluna(id) : campo(id)), (se) => condicaoEmPalavras(se, fonte?.campos ?? []))}${total}`;
  if (c.percentual) return `% do total de ${coluna(c.percentual)}`;
  if (c.acumulado) return `${coluna(c.acumulado)}, somando de cima para baixo`;
  if (c.anterior) return `${coluna(c.anterior)}, no período de comparação`;
  if (c.variacao) return `variação % de ${coluna(c.variacao)}`;
  return `${campo(c.campo)}${total}`;
};
/** O nome do cadastro no lugar do código dele, e "Só de" com quem é. @param {Linha[]} linhas @param {string} soDe @param {string} depoisDe @returns {Linha[]} */
const comSoDe = (linhas, soDe, depoisDe) => linhas.filter((l) => l.rotulo !== 'Só de').flatMap((l) => [
  ['Filtro', 'Se'].includes(l.rotulo) ? { ...l, valor: l.valor.replace(/ \(código(?: interno)?\)/g, '') } : l,
  ...(soDe && l.rotulo === depoisDe ? [{ rotulo: 'Só de', valor: soDe }] : []),
]);
/** "até 5.000,50": com o ponto do milhar, para ninguém confirmar 5 no lugar de 5 mil. @param {any} meta */
const metaEmPalavras = (meta) => `${meta.quando === 'ate' ? 'até' : 'a partir de'} ${new Intl.NumberFormat('pt-BR', { minimumFractionDigits: meta.valor.includes('.') ? 2 : 0, maximumFractionDigits: 6 }).format(meta.valor)}`;
/** @param {any} cru @param {any} c @returns {Promise<Linha[]>} */
const linhasDoRelatorio = async (cru, { ctx, nomes }) => {
  const { d, soDe } = await NA_PLATAFORMA.comOsNomes(cru, await paraLer(ctx), nomes);
  const prontas = new Map(colunasDoRelatorio(d, nomes).map((c) => [c.id, c.nome]));
  const fonte = Object.hasOwn(nomes.fontes, String(d.fonte)) ? nomes.fontes[d.fonte] : null;
  const nome = (/** @type {string} */ id) => prontas.get(id) ?? id;
  return [
    ...(d.descricao ? [{ rotulo: 'Descrição', valor: d.descricao }] : []),
    ...comSoDe(resumirRelatorio(d, nomes), soDe, 'Dados').flatMap((l) => (l.rotulo === 'Colunas' ? (d.colunas ?? []).map((/** @type {any} */ c) => ({ rotulo: `Coluna ${nome(c.id)}`, valor: colunaEmPalavras(c, fonte, nome) })) : [l.rotulo === 'Indicador' ? { ...l, valor: `o total de ${nome(d.indicador.coluna)}${metaEscrita(d.indicador) ? `, com meta: ${metaEmPalavras(metaEscrita(d.indicador))}` : ''}` } : l])),
    ...(d.painel === true ? [{ rotulo: 'Painel', valor: 'aparece no painel desta lista de dados' }] : []),
    ...(d.totais === false ? [{ rotulo: 'Total', valor: 'sem linha de total' }] : []),
  ];
};

const CAMPO_DA_PROPOSTA = (/** @type {string} */ k) => k.replace(/_id$/, '').replace(/_/g, ' ');
const constante = (/** @type {any} */ v) => !ehObjeto(v) || !(v.campo !== undefined || v.texto !== undefined || v.hoje === true);
/** O que a proposta leva: o que é fixo, com o nome dos cadastros; o que vem do registro, pelo nome do campo. @param {any} a @param {any} c @param {(texto: any) => string} comCampos @returns {Promise<Linha[]>} */
const linhasDaProposta = async (a, { ctx, nomes }, comCampos) => {
  const noModulo = nomes.operacoes[a.operacao];
  if (noModulo?.lanca_em) {
    const escrever = (/** @type {any} */ c, /** @type {any} */ v) => {
      if (!constante(v)) return v.campo !== undefined ? comCampos(`{${v.campo}}`) : v.texto !== undefined ? comCampos(v.texto) : condicaoEmPalavras({ campo: '', op: '', valor: v }, []).trim();
      if (typeof v === 'boolean') return v ? 'Sim' : 'Não';
      return String(c?.opcoes?.find((/** @type {any} */ o) => o.id === v)?.nome ?? v?.rotulo ?? v ?? '');
    };
    return Object.entries(ehObjeto(a.corpo) ? a.corpo : {}).map(([k, v]) => ({ rotulo: `Preenche ${noModulo.campos[k]?.nome ?? k}`, valor: escrever(noModulo.campos[k], v) }));
  }
  const corpo = Object.entries(ehObjeto(a.corpo) ? a.corpo : {});
  const fixo = Object.fromEntries(corpo.filter(([, v]) => constante(v)));
  const vem = corpo.filter(([, v]) => !constante(v)).map(([k, v]) => {
    const x = /** @type {any} */ (v);
    return `${CAMPO_DA_PROPOSTA(k)}: ${x.campo !== undefined ? comCampos(`{${x.campo}}`) : x.texto !== undefined ? comCampos(x.texto) : condicaoEmPalavras({ campo: '', op: '', valor: x }, []).trim()}`;
  });
  const [escrito] = Object.keys(fixo).length ? await pedidosEmLinhas(ctx.contexto.auth.clienteId, ctx.empresaId, [{ operacao: a.operacao, corpo: fixo }]) : [];
  return [...(vem.length ? [{ rotulo: 'Preenche com', valor: vem.join('; ') }] : []), ...(escrito?.linhas ?? []).map((/** @type {Linha} */ l) => ({ rotulo: `Fixo: ${l.rotulo}`, valor: l.valor }))];
};
/** @param {any} cru @param {any} c @returns {Promise<Linha[]>} */
const linhasDaAutomacao = async (cru, c) => {
  const { d, soDe } = await NA_PLATAFORMA.comOsNomes(cru, await paraLer(c.ctx), c.nomes);
  const campos = camposDaRegra(d, c.nomes);
  const comCampos = (/** @type {any} */ t) => String(t ?? '').replace(/\{([a-z][a-z0-9_]*)\}/g, (_, id) => `[${(campos.find((x) => x.id === id)?.nome ?? id).replace(/ \(código interno\)$/, '')}]`);
  const acoes = d.entao ?? [];
  const fonte = c.nomes.fontes[String(d.olhar?.fonte)] ?? null;
  const doCampo = (/** @type {string} */ id) => fonte?.campos.find((/** @type {any} */ x) => x.id === id)?.nome ?? id;
  let n = -1;
  /** @type {Linha[]} */
  const linhas = d.descricao ? [{ rotulo: 'Descrição', valor: d.descricao }] : [];
  const pessoas = acoes.some((/** @type {any} */ a) => a.para?.quem === 'pessoas') ? await portaMaike.pessoasDaConta(c.pessoa) : [];
  for (const l of comSoDe(resumirAutomacao(d, c.nomes), soDe, 'O que olha')) {
    // Somar ou contar muda o aviso: a conta do grupo aparece por inteiro, e não só o nome que a IA deu.
    if (l.rotulo === 'Junta por') { linhas.push({ ...l, valor: `${(d.olhar.agrupar.campos ?? []).map(doCampo).join(' e ') || 'tudo junto'}: ${(d.olhar.agrupar.contas ?? []).map((/** @type {any} */ x) => `${x.nome} (${colunaEmPalavras(x, fonte, doCampo)})`).join(', ')}` }); continue; }
    if (!['Avisa', 'Deixa pronto'].includes(l.rotulo)) { linhas.push(l); continue; }
    n += 1;
    const a = acoes[n];
    // Com duas ações, cada uma tem o número dela: linha de mesmo nome se confunde ao comparar o antes e o depois.
    const daAcao = (/** @type {string} */ r) => (acoes.length > 1 ? `${r} (ação ${n + 1})` : r);
    const quem = a.para?.quem === 'pessoas' ? (a.para.pessoas ?? []).map((/** @type {string} */ id) => pessoas.find((/** @type {any} */ p) => p.id === id)?.nome ?? 'alguém que saiu').join(', ') : '';
    const relatorio = a.relatorio ? c.existem.find((/** @type {any} */ x) => x.id === a.relatorio)?.nome : null;
    linhas.push({ rotulo: daAcao(l.rotulo), valor: comCampos(l.valor).replace(/para \d+ pessoa\(s\)/, () => `para ${quem}`).replace(/abrindo um relatório$/, (/** @type {string} */ s) => (relatorio ? `abrindo o relatório "${relatorio}"` : s)) + (a.prioridade && a.prioridade !== 'normal' ? `, prioridade ${a.prioridade}` : '') });
    if (a.texto) linhas.push({ rotulo: daAcao('Texto do aviso'), valor: comCampos(a.texto) });
    if (a.tipo === 'propor') for (const x of await linhasDaProposta(a, c, comCampos)) linhas.push({ rotulo: daAcao(x.rotulo), valor: x.valor });
  }
  return linhas;
};
/**
 * O que muda, linha a linha; o que mudou e não tem linha própria aparece pelo nome, para nada mudar sem a pessoa ver.
 * @param {(d: any, c: any) => Linha[]|Promise<Linha[]>} resumir @param {(antes: any, depois: any) => any[]} comparar @param {Readonly<Record<string, readonly string[]>>} rotulos  parte do documento → começo dos rótulos que a mostram
 */
const mudancasCom = (resumir, comparar, rotulos) => async (/** @type {any} */ antes, /** @type {any} */ depois, /** @type {ContextoDoConstrutor} */ ctx) => {
  const c = await contexto(ctx);
  const linhas = mudancasDoResumo(await resumir(antes, c), await resumir(depois, c));
  const mostrou = (/** @type {string} */ codigo) => (rotulos[codigo] ?? []).some((r) => linhas.some((l) => l.rotulo.startsWith(r)));
  return [...linhas, ...comparar(antes, depois).filter((m) => !mostrou(m.codigo)).map((m) => ({ rotulo: 'Também', valor: m.mensagem }))];
};

// ─── as duas peças ───────────────────────────────────────────────────────────

const RELATORIO = semSumirNada(criarConstrutorDoRelatorio({ nomes: () => portaMaike.nomesPara(undefined) }), LEVA_NO_RELATORIO);
const COMO_ESCREVER_RELATORIO = Object.freeze({
  coluna: 'id em letras minúsculas e nome curto, do jeito da pessoa. Relatório agrupado só leva coluna com conta, formula ou derivada; lista só leva coluna com campo ou formula.',
  unidade: 'quantidade e dinheiro têm a unidade noutro campo (unidade_de): para somar quantidade, agrupe também por esse campo.',
  filtro: '{ "campo": "direcao", "op": "igual", "valor": "PAGAR" }; junta com { "e": [ … ] } ou { "ou": [ … ] }. Opção se escreve como veio no campo; número vai em texto.',
  lados: 'o que se paga não se soma com o que se recebe, nem o que entra com o que sai: filtre um lado (direcao, ou tipo nos movimentos) ou agrupe também por ele, com mostrar totais: false.',
  periodo: 'lista com campo_do_periodo pede periodo: { "tipo": "mes_atual" }, { "tipo": "ultimos_dias", "dias": 30 } ou { "tipo": "intervalo", "de": "2026-01-01", "ate": "2026-06-30" }.',
  cruzar: '"uma coluna para cada mês", "por máquina em cada mês": agrupe pelos dois e use cruzar com o id do grupo que vira coluna (data_mes quando a data é por mes). Até 3 números, sem subtotal nem acumulado.',
  grafico: 'só em relatório agrupado: colunas, barras, linha (ao longo do tempo: agrupe a data por mes ou dia) ou pizza (parte de um total). "Um gráfico de…" é um relatório com definir_grafico; para aparecer no painel, mostrar com painel: true.',
  destacar: '"pinte de vermelho o que passar de 10 mil": destacar, com a coluna, quando (a_partir ou abaixo), o valor em texto e a cor. A lista vai inteira: para somar uma faixa, mande também as que já existem.',
  indicador: 'número que a pessoa quer acompanhar ("quanto gasto de diesel por mês", "minha meta é 5 mil"): um relatório com definir_indicador, na coluna do total; a meta é opcional, e quando diz se é teto (ate) ou alvo (a_partir): se não der para saber, pergunte. Para tirar só a meta, mande a coluna sem ela. Publicado, serve também para automação.',
});
const EXEMPLO_RELATORIO = Object.freeze([
  { op: 'definir_dados', dados: { nome: 'Gastos por fornecedor' } }, { op: 'escolher_dados', fonte: 'financeiro.titulos' }, { op: 'definir_periodo', periodo: { tipo: 'mes_atual' } },
  { op: 'definir_condicao', condicao: { campo: 'direcao', op: 'igual', valor: 'PAGAR' } }, { op: 'agrupar', grupos: [{ campo: 'parceiro' }] },
  { op: 'definir_colunas', colunas: [{ id: 'total', nome: 'Total', conta: 'soma', campo: 'valor' }, { id: 'parte', nome: '% do total', percentual: 'total' }] }, { op: 'ordenar', por: [{ coluna: 'total', sentido: 'decresce' }] },
]);

/** @type {import('./contratoConstrutor.js').Construtor} */
export const CONSTRUTOR_RELATORIO = ligarConstrutor({
  ...RELATORIO,
  conferir: comDicas(comOsCadastros(conferirCom(RELATORIO))),
  vocabulario: (/** @type {any} */ c) => {
    const v = RELATORIO.vocabulario(c);
    const { ctx } = c;
    return {
      ...(ctx.dados?.length ? {} : { como_escrever: COMO_ESCREVER_RELATORIO, exemplo: EXEMPLO_RELATORIO, indicadores: enxutos(v.indicadores), periodos: v.periodos, comparacoes: v.comparacoes, ja_existem: jaExistem(c, TIPO_RELATORIO) }),
      ...dadosDoVocabulario(v, c, ctx.atual?.fonte), contas: v.contas,
      nao_da: ['Juntar duas listas de dados num relatório só e mandar o relatório por mensagem: ainda não dá.', 'Publicar para todos pela conversa: só na tela do MAK Studio, em Relatórios.'],
    };
  },
}, {
  descricao: 'relatório montado do jeito da pessoa sobre os dados do sistema e dos módulos criados: filtros, grupos, somas, contas, gráfico, comparação com outro período; abre na tela e sai em planilha.',
  ...comum(RELATORIO, contexto), copiar, completar, normalizar: normalizarRelatorio,
  resumir: async (d, ctx) => linhasDoRelatorio(d, await contexto(ctx)),
  mudancas: mudancasCom(linhasDoRelatorio, compararRelatorios, { nome: ['Nome'], descricao: ['Descrição'], fonte: ['Dados'], periodo: ['Dados'], comparar: ['Compara'], recorte: ['Só de'], se: ['Filtro'], grupos: ['Agrupa'], subtotais: ['Agrupa'], cruzar: ['Cruza'], colunas: ['Coluna'], ordenar: ['Ordem'], totais: ['Total'], limite: ['Mostra'], grafico: ['Gráfico'], painel: ['Painel'], indicador: ['Indicador'], indicadores: ['No alto'], metas: ['No alto'] }),
  simular: async (d, ctx) => {
    const { linhas, avisos } = await simularRelatorio({ ...(await paraLer(ctx)), documento: d });
    return { linhas: [...linhas, comoFica('rascunho no MAK Studio, em Relatórios: só quem monta vê, até você publicar')], avisos };
  },
});

const AUTOMACAO = semSumirNada(criarConstrutorDaAutomacao({ nomes: () => portaMaike.nomesPara(undefined) }), LEVA_NA_AUTOMACAO);
const COMO_ESCREVER_AUTOMACAO = Object.freeze({
  partes: 'quando (quando_acontecer ou no_horario), o que olha (olhar_dados ou olhar_indicador), a condição e o que faz (avisar ou propor).',
  escolha: 'situação que dura ou vence (saldo baixo, conta vencendo, manutenção atrasada): no_horario, uma vez por dia. Coisa que acaba de acontecer: quando_acontecer, com so_do_fato para olhar só aquele registro, ou olhar_so_o_fato para só dizer o que aconteceu.',
  condicao: '{ "campo": "saldo", "op": "menor", "valor": "100" }; data: { "campo": "vencimento", "op": "menor_igual", "valor": { "hoje": true, "dias": 3 } }; junta com { "e": [ … ] } ou { "ou": [ … ] }. Com agrupar, compara o grupo: só o que está em campos e contas; para somar só uma parte (só as mortes), ponha aquele campo também em campos.',
  indicador: 'com olhar_indicador, a condição e o aviso citam valor, meta (se ele tem) e, nos que têm período, anterior e variacao. "Avisa quando passar da meta": { "campo": "valor", "op": "maior", "valor": { "campo": "meta" } }, sem periodo nem recorte. O que ainda é rascunho não aparece aqui: antes, a pessoa publica o relatório dele.',
  aviso: 'aviso com juntar: true não cita {campo} no título, só no texto. para.quem: quem_ve, eu ou pessoas (com pessoas: [ids]). "Toda segunda me mostra o gasto": aviso com relatorio, um de relatorios_do_aviso. Para mudar um que já existe, mande o id dele e só o que muda.',
  lancamento: 'propor com proposta: { "titulo": "Entrega de {c_cliente}", "operacao": um de lancamentos_que_deixa_prontos, "corpo": { "c_cliente": { "campo": "c_cliente" }, "c_data": { "hoje": true }, "c_obs": { "texto": "Pedido de {c_cliente}" }, "c_situacao": "o_novo" } }. Para ver os campos de um lançamento, chame de novo com o id dele em dados. O que se repete ("toda segunda deixa pronto o checklist") é no_horario com olhar_so_o_fato.',
});
const EXEMPLO_AUTOMACAO = Object.freeze([
  { op: 'definir_dados', dados: { nome: 'Contas que vencem' } }, { op: 'no_horario', hora: 7 }, { op: 'olhar_dados', fonte: 'financeiro.titulos', periodo: { tipo: 'proximos_dias', dias: 3 } },
  { op: 'definir_condicao', condicao: { e: [{ campo: 'direcao', op: 'igual', valor: 'PAGAR' }, { campo: 'saldo', op: 'maior', valor: '0' }] } },
  { op: 'avisar', aviso: { titulo: 'Contas que vencem em 3 dias', texto: '{parceiro}: {saldo} em {vencimento}', categoria: 'financeiro', juntar: true } },
]);
const SO_ADMINISTRADOR = Object.freeze({ codigo: 'so_administrador', caminho: '', mensagem: 'só o administrador cuida das automações', impede: 'rascunho' });
const conferirNaPlataforma = comDicas(comOsCadastros(conferirCom(AUTOMACAO)));
/** O indicador citado que ainda é rascunho não existe para a regra: a IA fica sabendo o que falta, e não que ele não existe. @param {any} d @param {any} c */
const conferirAutomacao = async (d, c) => {
  const conferido = await conferirNaPlataforma(d, c);
  // "{valor total}" não é código de campo: sem isto, o aviso chegaria com as chaves escritas.
  const textos = (/** @type {any} */ a) => [['titulo', a?.titulo], ['texto', a?.texto], ...Object.entries(ehObjeto(a?.corpo) ? a.corpo : {}).map(([k, v]) => [`corpo.${k}`, /** @type {any} */ (v)?.texto])];
  const soltas = (d?.entao ?? []).flatMap((/** @type {any} */ a, /** @type {number} */ i) => textos(a).flatMap(([k, t]) => (String(t ?? '').match(/\{[^{}]*\}/g) ?? []).filter((m) => !/^\{[a-z][a-z0-9_]*\}$/.test(m)).map((m) => ({ codigo: 'campo_desconhecido', caminho: `entao[${i}].${k}`, mensagem: `o texto cita ${m}, que não é um campo. Pode citar: ${comCodigo(camposDaRegra(d, c.existe))}`, impede: 'rascunho' }))));
  const publicados = relatoriosPublicados(c);
  const semRelatorio = (d?.entao ?? []).flatMap((/** @type {any} */ a, /** @type {number} */ i) => {
    // O que já estava na automação e saiu do ar não impede mudar o resto dela.
    if (typeof a?.relatorio !== 'string' || publicados.some((x) => x.id === a.relatorio) || (c.ctx.antes?.entao ?? []).some((/** @type {any} */ x) => x.relatorio === a.relatorio)) return [];
    const rascunho = c.existem.find((/** @type {any} */ x) => x.tipo === TIPO_RELATORIO && (x.id === a.relatorio || semAcento(x.nome) === semAcento(a.relatorio)));
    const mensagem = rascunho ? `o relatório "${rascunho.nome}" só se abre por um aviso depois de publicado para todos. Publicar é na tela do MAK Studio, em Relatórios: diga isso à pessoa` : `não há o relatório "${a.relatorio}" publicado. ${publicados.length ? `Há: ${comCodigo(publicados)}` : 'Ainda não há nenhum: monte o relatório antes'}`;
    return [{ codigo: 'relatorio_desconhecido', caminho: `entao[${i}].relatorio`, mensagem, impede: 'rascunho' }];
  });
  const r = { ...conferido, problemas: [...conferido.problemas, ...soltas, ...semRelatorio] };
  const citado = d?.olhar?.indicador;
  if (typeof citado !== 'string' || Object.hasOwn(c.existe.indicadores, citado)) return r;
  const rascunho = c.existem.find((/** @type {any} */ x) => x.tipo === TIPO_RELATORIO && (semAcento(x.nome) === semAcento(citado) || codigoDoIndicador('publicado', x.id) === citado));
  return rascunho ? { ...r, problemas: r.problemas.map((/** @type {any} */ p) => (p.codigo === 'dados_desconhecidos' ? { ...p, mensagem: `o relatório "${rascunho.nome}" só serve de indicador para uma automação depois de publicado, com a coluna do indicador escolhida. Publicar é na tela do MAK Studio, em Relatórios: diga isso à pessoa` } : p)) } : r;
};

/** @type {import('./contratoConstrutor.js').Construtor} */
export const CONSTRUTOR_REGRA = ligarConstrutor({
  ...AUTOMACAO,
  conferir: (/** @type {any} */ d, /** @type {any} */ c) => (c.pessoa.administrador ? conferirAutomacao(d, c) : { problemas: [{ ...SO_ADMINISTRADOR }] }),
  vocabulario: async (/** @type {any} */ c) => {
    const v = AUTOMACAO.vocabulario(c);
    const { ctx } = c;
    return {
      ...(ctx.dados?.length ? {} : {
        como_escrever: COMO_ESCREVER_AUTOMACAO, exemplo: EXEMPLO_AUTOMACAO, fatos: v.fatos.map((/** @type {any} */ f) => ({ id: f.id, nome: f.nome, ...(f.registro_de.length ? { registro_de: f.registro_de } : {}) })),
        indicadores: v.indicadores.map((/** @type {any} */ i) => ({ id: i.id, nome: i.nome, ...(metaEscrita(c.existe.indicadores[i.id]) ? { meta: metaEmPalavras(metaEscrita(c.existe.indicadores[i.id])) } : {}) })), ...(relatoriosPublicados(c).length ? { relatorios_do_aviso: relatoriosPublicados(c).map((d) => ({ id: d.id, nome: d.nome })) } : {}), categorias: v.categorias, prioridades: v.prioridades, periodos: TIPOS_PERIODO, ja_existem: jaExistem(c, TIPO_AUTOMACAO),
        lancamentos_que_deixa_prontos: v.operacoes.map((/** @type {any} */ o) => ({ id: o.id, nome: o.nome, ...(o.impede ? { nao_da_porque: `"${o.impede}" é obrigatório e só se preenche na tela` } : {}) })), pessoas: await portaMaike.pessoasDaConta(c.pessoa),
      }),
      ...dadosDoVocabulario(v, c, ctx.atual?.olhar?.fonte), contas: v.contas,
      nao_da: ['Rodar em hora quebrada (7h30): é sempre em hora cheia, até seis por dia. Pergunte se serve a hora mais perto.', 'Lançar sozinha: ela só avisa ou deixa um lançamento pronto para uma pessoa confirmar.', 'Mandar por WhatsApp, e-mail ou mensagem: o aviso é dentro do sistema.', 'Publicar e ligar pela conversa: só na tela do MAK Studio, em Automações.'],
    };
  },
}, {
  descricao: 'automação com condição: na hora marcada ou quando algo acontece, olha os dados, confere a condição e avisa ou deixa um lançamento pronto. Não lança nada sozinha nem manda mensagem para fora.',
  ...comum(AUTOMACAO, contexto), copiar, completar, normalizar: normalizarAutomacao,
  resumir: async (d, ctx) => linhasDaAutomacao(d, await contexto(ctx)),
  mudancas: mudancasCom(linhasDaAutomacao, compararAutomacoes, { nome: ['Nome'], descricao: ['Descrição'], quando: ['Quando'], olhar: ['O que olha', 'Só de', 'Junta por'], se: ['Se'], entao: ['Avisa', 'Deixa pronto', 'Texto', 'Preenche', 'Fixo'], repetir: ['Repete'] }),
  simular: async (d, ctx) => {
    const { linhas, avisos } = simulacaoEmLinhas(await simularAutomacao({ ...(await paraLer(ctx)), contexto: ctx.contexto, doc: d }));
    return { linhas: [...linhas, comoFica('rascunho no MAK Studio, em Automações: não roda nem avisa ninguém até você publicar e ligar')], avisos };
  },
});

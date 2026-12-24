/** MAK Studio, relatórios e indicadores (D-PROD-738) — o que as telas chamam. */
import { relatoriosDoStudio as porta } from '@/apis/mak-relatorios';
import { linhasDosRelatorios } from '@/domain/makRelatorios/lista';
import { comTitulos } from '@/domain/makRelatorios/valores';
import { t } from '@/lib/i18n';
import { criarGuardadosEDeTodos } from './guardadosEDeTodos';
import { relatorioVazio } from '../../compartilhado/plataforma/relatorios/index.js';

export { fraseDaRecusa } from './fraseDaRecusa';

const INDICADORES_POR_PEDIDO = 20;
const PROPRIOS_POR_PEDIDO = 5;
const LINHAS_POR_PEDIDO = 500;
const VEZES_DE_NOVO = 3;
/** Mais do que isto não é folha para imprimir: baixa-se a planilha. */
export const LINHAS_PARA_IMPRIMIR = 2000;


/** @param {string} empresaId */
export const listarRelatorios = async (empresaId) => linhasDosRelatorios(await porta.listar(empresaId));
export const lerMontador = () => porta.montador();

const doRelatorio = criarGuardadosEDeTodos({
  porta, linhasDe: linhasDosRelatorios,
  textos: {
    emMudanca: () => t('reports.deTodosEmMudanca', 'O de todos com este nome tem mudanças guardadas que ninguém publicou. Abra ele antes, ou desligue a troca para ficar com os dois.'),
    mudou: () => t('reports.mudouAntesDePublicar', 'Alguém mudou este relatório. Confira como ele ficou antes de publicar.'),
  },
});
export const { abrir: abrirRelatorio, guardarParaMim, excluirGuardado, publicar: publicarRelatorio, voltarParaVersao, mudarSituacao, listarArquivados, trazerDeVolta } = doRelatorio;
/** @typedef {{ documento?: any, id?: string, ajustes?: { periodo?: any, comparar?: string|null }, dentro?: Record<string, any> }} OQueAbrir o relatório da tela, ou o `id` do que vale para todos, com o período que a pessoa escolheu ao ver; `dentro`, só os registros de uma linha */
/** @param {string} empresaId @param {OQueAbrir} o @param {{ pagina?: number, por_pagina?: number }} [p] */
export const gerarRelatorio = async (empresaId, o, p = {}) => { const r = await porta.gerar({ empresa_id: empresaId, ...o, ...p }); return { ...r, colunas: comTitulos(r.colunas) }; };
/** As linhas para a folha impressa. @param {string} empresaId @param {OQueAbrir} o */
export const gerarParaImprimir = async (empresaId, o) => {
  for (let vez = 0; vez < VEZES_DE_NOVO; vez += 1) {
    const primeira = await gerarRelatorio(empresaId, o, { por_pagina: LINHAS_POR_PEDIDO });
    const linhas = [...primeira.linhas];
    let igual = true;
    for (let pagina = 2; igual && pagina <= primeira.paginas && linhas.length < LINHAS_PARA_IMPRIMIR; pagina += 1) {
      const r = await gerarRelatorio(empresaId, o, { pagina, por_pagina: LINHAS_POR_PEDIDO });
      igual = r.marca === primeira.marca;
      linhas.push(...r.linhas);
    }
    // Alguém lançou enquanto as páginas vinham: a folha não junta duas contas (D-PROD-851).
    if (igual) return { ...primeira, linhas };
  }
  throw Object.assign(new Error('relatorio_mudando'), { mensagemDaFila: t('reports.mudandoAgora', 'Estão lançando agora mesmo, e os números mudaram enquanto a folha era feita. Tente de novo.') });
};
/** @param {string} empresaId @param {OQueAbrir} o @param {'csv'|'xlsx'} formato */
export const baixarRelatorio = (empresaId, o, formato) => porta.baixar({ empresa_id: empresaId, ...o, formato });

/**
 * Os indicadores que ela vê, com o valor no período. O que não acumula (saldo, cabeças) é sempre o de agora.
 * @param {string} empresaId @param {any} periodo nulo = cada um no período dele @param {string|null} comparar @param {readonly string[]|null} [so] só estes @returns {Promise<any[]>}
 */
export const indicadoresDaFazenda = async (empresaId, periodo, comparar, so = null, recorte = {}) => {
  const definicoes = (await porta.indicadores(empresaId)).filter((d) => !so || so.includes(d.id));
  const emLotes = (/** @type {any[]} */ lista, /** @type {number} */ de) => Array.from({ length: Math.ceil(lista.length / de) }, (_, i) => lista.slice(i * de, (i + 1) * de).map((d) => d.id));
  const pedir = (/** @type {string[]} */ ids) => porta.valores(empresaId, ids, periodo, comparar, recorte);
  // Os que a pessoa criou vão à parte, em grupos menores: um relatório pesado não leva os do sistema junto.
  const [doSistema, dela] = await Promise.all([
    Promise.all(emLotes(definicoes.filter((d) => !d.proprio), INDICADORES_POR_PEDIDO).map(pedir)),
    Promise.all(emLotes(definicoes.filter((d) => d.proprio), PROPRIOS_POR_PEDIDO).map((ids) => pedir(ids).catch(() => ids.map((id) => ({ id, valor: null, motivo: 'CONSULTA_GRANDE_DEMAIS' }))))),
  ]);
  const valores = new Map([...doSistema, ...dela].flat().map((v) => [v.id, v]));
  return definicoes.map((d) => ({ ...valores.get(d.id), id: d.id, nome: d.nome, modulo: d.modulo, descricao: d.descricao, exportavel: d.exportavel, periodo_padrao: d.periodo_padrao ?? null, recortes: d.recortes ?? [], tem_meta: Boolean(d.meta), relatorio: d.relatorio ?? null }));
};
/** Só os nomes, sem calcular. @param {string} empresaId @returns {Promise<any[]>} */
export const indicadoresQueVe = (empresaId) => porta.indicadores(empresaId);
const CADASTRO_DE = Object.freeze(/** @type {Record<string, string>} */ ({ bem_id: 'patrimonio.bens', produto_id: 'cadastros.produtos', local_id: 'cadastros.depositos' }));
/** O nome de quem está escolhido, lido da lista do cadastro. Vazio: ela não vê o cadastro, ou ele saiu de lá. @param {string} empresaId @param {string} campo @param {string} id @returns {Promise<string>} */
export const nomeNoCadastro = async (empresaId, campo, id) => {
  const documento = { ...relatorioVazio('Nome'), fonte: CADASTRO_DE[campo], recorte: { [campo]: id }, colunas: [{ id: 'nome', campo: 'nome' }] };
  try { return String((await gerarRelatorio(empresaId, { documento }, { por_pagina: 1 })).linhas[0]?.valores?.nome ?? ''); } catch { return ''; }
};
/**
 * Uma página do cadastro, com a permissão dele: para quem vê Produtos ou Depósitos, mas não o Estoque. O cursor é a página seguinte.
 * @param {string} empresaId @param {string} campo @param {{ q?: string, cursor?: string|null, limit?: number }} [p]
 */
export const paginaDoCadastro = async (empresaId, campo, { q, cursor, limit = 50 } = {}) => {
  const documento = {
    ...relatorioVazio('Lista'), fonte: CADASTRO_DE[campo], totais: false, colunas: [{ id: 'codigo', campo }, { id: 'nome', campo: 'nome' }], ordenar: [{ coluna: 'nome', sentido: 'cresce' }],
    ...(q?.trim() ? { se: { campo: 'nome', op: 'contem', valor: q.trim() } } : {}),
  };
  const pagina = Number(cursor) || 1;
  const r = await gerarRelatorio(empresaId, { documento }, { pagina, por_pagina: limit });
  return { itens: r.linhas.map((/** @type {any} */ l) => ({ id: String(l.valores.codigo), nome: String(l.valores.nome ?? '') })), has_more: pagina < r.paginas, next_cursor: pagina < r.paginas ? String(pagina + 1) : null };
};
/** Um só, separado por máquina, produto ou depósito. @param {string} empresaId @param {string} id @param {any} periodo @param {string|null} comparar @param {Record<string, string>} recorte */
export const valorDoIndicadorDe = async (empresaId, id, periodo, comparar, recorte) => (await porta.valores(empresaId, [id], periodo, comparar, recorte))[0];

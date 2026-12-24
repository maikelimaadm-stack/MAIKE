/** MAK Studio, relatórios e indicadores (D-PROD-738) — o que as telas chamam. */
import { relatoriosDoStudio as porta } from '@/apis/mak-relatorios';
import { mesmoDocumento } from '@/domain/makStudio/documento';
import { lerChave, linhasDosRelatorios } from '@/domain/makRelatorios/lista';
import { comTitulos } from '@/domain/makRelatorios/valores';
import { t } from '@/lib/i18n';
import { novoIdDoAparelho } from '@/lib/offline/idDoAparelho';
import { guardarDefinicao, publicarParaTodos } from './publicarDefinicao';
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

/**
 * O relatório aberto para montar. `definicao` nula: guardado só pela pessoa.
 * @param {string} chave @returns {Promise<{ documento: any, definicao: any, publicacao: any, versoes: any[] }>}
 */
export const abrirRelatorio = async (chave) => {
  const { guardado, id } = lerChave(chave);
  if (guardado) return { documento: (await porta.abrirGuardado(id)).documento, definicao: null, publicacao: null, versoes: [] };
  const { definicao, publicacao, versoes } = await porta.abrir(id);
  return { documento: definicao.rascunho, definicao, publicacao, versoes };
};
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

/** O que ficou sem resposta pode ter sido guardado: acha o que ela já tem igual. @param {string} empresaId @param {any} documento @returns {Promise<string|null>} */
const jaGuardado = async (empresaId, documento) => {
  const mesmoNome = linhasDosRelatorios(await porta.listar(empresaId)).filter((l) => lerChave(l.id).guardado && l.nome === String(documento.nome).trim());
  for (const l of mesmoNome) { const { id } = lerChave(l.id); if (mesmoDocumento({ ...(await porta.abrirGuardado(id)).documento, nome: documento.nome }, documento)) return id; }
  return null;
};
/** Guarda só para a pessoa. @param {{ empresaId: string, documento: any, chave: string|null, tentada?: { documento: any }|null }} p `chave`: o que está aberto @returns {Promise<string>} a chave dele */
export const guardarParaMim = async ({ empresaId, documento, chave, tentada = null }) => {
  const id = chave && lerChave(chave).guardado ? lerChave(chave).id : tentada ? await jaGuardado(empresaId, tentada.documento) : null;
  return `g:${(await porta.guardar(documento, id)).id}`;
};
/** @param {string} chave */
export const excluirGuardado = (chave) => porta.excluirGuardado(lerChave(chave).id);

/**
 * Publica para todos: a definição que está aberta, ou uma nova. O guardado só da pessoa continua com ela. `noLugarDe`: o que já é de
 * todos e recebe este como versão nova. @param {{ noLugarDe?: string|null, operacao: string, empresaId: string, aberto: { definicao: any }|null, documento: any, pendente: boolean, tentada?: { operacao: string, documento: any }|null, aoCriar?: (chave: string) => void }} p @returns {Promise<string>} a chave da definição
 */
export const publicarRelatorio = async ({ operacao, empresaId, aberto, documento, pendente, tentada = null, aoCriar, noLugarDe = null }) => {
  let id = aberto?.definicao?.id ?? null;
  if (!id && noLugarDe) {
    const { definicao, publicacao } = await porta.abrir(noLugarDe);
    // Numa tentativa anterior ela pode ter sido guardada, e só a publicação ter caído: segue de onde parou.
    const falta = !mesmoDocumento(definicao.rascunho, documento);
    // O rascunho de quem ainda não publicou não se troca sem a pessoa saber.
    if (falta && publicacao && !publicacao.igual) throw Object.assign(new Error('relatorio_em_mudanca'), { mensagemDaFila: t('reports.deTodosEmMudanca', 'O de todos com este nome tem mudanças guardadas que ninguém publicou. Abra ele antes, ou desligue a troca para ficar com os dois.') });
    if (falta) await guardarDefinicao(porta, { operacao, empresaId, id: noLugarDe, versao: definicao.versao, documento });
    await publicarParaTodos(porta, { id: noLugarDe, empresaId });
    return `d:${noLugarDe}`;
  }
  if (!id || pendente) { const d = await guardarDefinicao(porta, { operacao, empresaId, id, versao: aberto?.definicao?.versao ?? null, documento, tentada }); if (!id) aoCriar?.(`d:${d.id}`); id = String(d.id); }
  // Sem mudança dela, publica-se o que está guardado: tem de ser o que ela viu.
  else if (!mesmoDocumento((await porta.abrir(id)).definicao.rascunho, documento)) throw Object.assign(new Error('relatorio_mudou'), { mensagemDaFila: t('reports.mudouAntesDePublicar', 'Alguém mudou este relatório. Confira como ele ficou antes de publicar.') });
  await publicarParaTodos(porta, { id, empresaId });
  return `d:${id}`;
};
/** @param {any} definicao @param {number} numero @param {string} empresaId */
export const voltarParaVersao = (definicao, numero, empresaId) => porta.voltar({ operation_id: novoIdDoAparelho(), empresa_id: empresaId, id: definicao.id, versao: definicao.versao, da_versao: numero });
/** @param {any} definicao @param {'publicado'|'desativado'|'arquivado'|'rascunho'} situacao @param {string} empresaId */
export const mudarSituacao = (definicao, situacao, empresaId) => porta.mudarSituacao({ operation_id: novoIdDoAparelho(), empresa_id: empresaId, id: definicao.id, versao: definicao.versao, situacao });
/** @param {string} empresaId */
export const listarArquivados = (empresaId) => porta.arquivados(empresaId);
/** Volta em rascunho, ou fora de uso se já teve versão. @param {{ id: string, versao: number, versao_teste: number|null }} a @param {string} empresaId */
export const trazerDeVolta = (a, empresaId) => mudarSituacao(a, a.versao_teste === null ? 'rascunho' : 'desativado', empresaId);

/**
 * Os indicadores que ela vê, com o valor no período. O que não acumula (saldo, cabeças) é sempre o de agora.
 * @param {string} empresaId @param {any} periodo nulo = cada um no período dele @param {string|null} comparar @returns {Promise<any[]>}
 */
export const indicadoresDaFazenda = async (empresaId, periodo, comparar) => {
  const definicoes = await porta.indicadores(empresaId);
  const emLotes = (/** @type {any[]} */ lista, /** @type {number} */ de) => Array.from({ length: Math.ceil(lista.length / de) }, (_, i) => lista.slice(i * de, (i + 1) * de).map((d) => d.id));
  const pedir = (/** @type {string[]} */ ids) => porta.valores(empresaId, ids, periodo, comparar);
  // Os que a pessoa criou vão à parte, em grupos menores: um relatório pesado não leva os do sistema junto.
  const [doSistema, dela] = await Promise.all([
    Promise.all(emLotes(definicoes.filter((d) => !d.proprio), INDICADORES_POR_PEDIDO).map(pedir)),
    Promise.all(emLotes(definicoes.filter((d) => d.proprio), PROPRIOS_POR_PEDIDO).map((ids) => pedir(ids).catch(() => ids.map((id) => ({ id, valor: null, motivo: 'CONSULTA_GRANDE_DEMAIS' }))))),
  ]);
  const valores = new Map([...doSistema, ...dela].flat().map((v) => [v.id, v]));
  return definicoes.map((d) => ({ ...valores.get(d.id), id: d.id, nome: d.nome, modulo: d.modulo, descricao: d.descricao, exportavel: d.exportavel, periodo_padrao: d.periodo_padrao ?? null, recortes: d.recortes ?? [], tem_meta: Boolean(d.meta), relatorio: d.relatorio ?? null }));
};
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

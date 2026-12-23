/** MAK Studio, relatórios e indicadores (D-PROD-738) — o que as telas chamam. */
import { relatoriosDoStudio as porta } from '@/apis/mak-relatorios';
import { lerChave, linhasDosRelatorios } from '@/domain/makRelatorios/lista';
import { novoIdDoAparelho } from '@/lib/offline/idDoAparelho';
import { publicarParaTodos } from './publicarDefinicao';

const INDICADORES_POR_PEDIDO = 20;
const LINHAS_POR_PEDIDO = 500;
/** Mais do que isto não é folha para imprimir: baixa-se a planilha. */
export const LINHAS_PARA_IMPRIMIR = 2000;

/** A frase do servidor, pronta para a pessoa; sem ela, `padrao`. @param {unknown} erro @param {string} padrao @returns {string} */
export const fraseDaRecusa = (erro, padrao) => { const m = /** @type {any} */ (erro)?.mensagemDaFila; return typeof m === 'string' && m ? `${m.charAt(0).toUpperCase()}${m.slice(1)}` : padrao; };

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
/** @typedef {{ documento?: any, id?: string, ajustes?: { periodo?: any, comparar?: string|null } }} OQueAbrir o relatório da tela, ou o `id` do que vale para todos, com o período que a pessoa escolheu ao ver */
/** @param {string} empresaId @param {OQueAbrir} o @param {{ pagina?: number, por_pagina?: number }} [p] */
export const gerarRelatorio = (empresaId, o, p = {}) => porta.gerar({ empresa_id: empresaId, ...o, ...p });
/** As linhas para a folha impressa. @param {string} empresaId @param {OQueAbrir} o */
export const gerarParaImprimir = async (empresaId, o) => {
  const primeira = await gerarRelatorio(empresaId, o, { por_pagina: LINHAS_POR_PEDIDO });
  const { linhas } = primeira;
  for (let pagina = 2; pagina <= primeira.paginas && linhas.length < LINHAS_PARA_IMPRIMIR; pagina += 1) linhas.push(...(await gerarRelatorio(empresaId, o, { pagina, por_pagina: LINHAS_POR_PEDIDO })).linhas);
  return { ...primeira, linhas };
};
/** @param {string} empresaId @param {OQueAbrir} o @param {'csv'|'xlsx'} formato */
export const baixarRelatorio = (empresaId, o, formato) => porta.baixar({ empresa_id: empresaId, ...o, formato });

/** Guarda só para a pessoa. @param {any} documento @param {string|null} chave o que está aberto @returns {Promise<string>} a chave dele */
export const guardarParaMim = async (documento, chave) => `g:${(await porta.guardar(documento, chave && lerChave(chave).guardado ? lerChave(chave).id : null)).id}`;
/** @param {string} chave */
export const excluirGuardado = (chave) => porta.excluirGuardado(lerChave(chave).id);

/**
 * Publica para todos: a definição que está aberta, ou uma nova. O guardado só da pessoa continua com ela.
 * @param {{ operacao: string, empresaId: string, aberto: { definicao: any }|null, documento: any, pendente: boolean, aoCriar?: (chave: string) => void }} p @returns {Promise<string>} a chave da definição
 */
export const publicarRelatorio = async ({ operacao, empresaId, aberto, documento, pendente, aoCriar }) => {
  const comum = { operation_id: operacao, empresa_id: empresaId, documento };
  let id = aberto?.definicao?.id ?? null;
  if (!id) { id = (await porta.criar(comum)).definicao.id; aoCriar?.(`d:${id}`); } else if (pendente) await porta.trocar({ ...comum, id, versao: aberto?.definicao.versao });
  await publicarParaTodos(porta, { id, empresaId });
  return `d:${id}`;
};
/** @param {any} definicao @param {number} numero @param {string} empresaId */
export const voltarParaVersao = (definicao, numero, empresaId) => porta.voltar({ operation_id: novoIdDoAparelho(), empresa_id: empresaId, id: definicao.id, versao: definicao.versao, da_versao: numero });
/** @param {any} definicao @param {'publicado'|'desativado'|'arquivado'} situacao @param {string} empresaId */
export const mudarSituacao = (definicao, situacao, empresaId) => porta.mudarSituacao({ operation_id: novoIdDoAparelho(), empresa_id: empresaId, id: definicao.id, versao: definicao.versao, situacao });

/**
 * Os indicadores que ela vê, com o valor no período. O que não acumula (saldo, cabeças) é sempre o de agora.
 * @param {string} empresaId @param {any} periodo @param {string|null} comparar @returns {Promise<any[]>}
 */
export const indicadoresDaFazenda = async (empresaId, periodo, comparar) => {
  const definicoes = await porta.indicadores();
  const lotes = Array.from({ length: Math.ceil(definicoes.length / INDICADORES_POR_PEDIDO) }, (_, i) => definicoes.slice(i * INDICADORES_POR_PEDIDO, (i + 1) * INDICADORES_POR_PEDIDO).map((d) => d.id));
  const valores = new Map((await Promise.all(lotes.map((ids) => porta.valores(empresaId, ids, periodo, comparar)))).flat().map((v) => [v.id, v]));
  return definicoes.map((d) => ({ ...valores.get(d.id), id: d.id, nome: d.nome, modulo: d.modulo, descricao: d.descricao }));
};

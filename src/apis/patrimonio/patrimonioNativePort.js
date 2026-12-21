/**
 * Porta nativa de Patrimônio e Frota (D-PROD-157, simplificada pela D-PROD-162
 * e pela D-PROD-169). Só online; tenant só no JWT.
 *
 * Catálogo do TENANT: nenhuma rota de catálogo leva `empresa_id`. D-PROD-169:
 * a tela só usa os TIPOS (`/patrimonio-tipos`, filtro `natureza`, com
 * DELETE); a família saiu da tela (o servidor resolve a família padrão da
 * natureza) e a instalação do catálogo padrão deixou de ser chamada. Bens
 * pertencem a uma empresa: `empresa_id` vai na query da leitura e no corpo da
 * gravação. Os Produtos que um tanque aceita vêm da opção
 * `/bens-patrimoniais-opcoes/produtos` (empresa obrigatória, filtro `unidade`
 * `L`|`KG`|`SACO`). Saíram (D-PROD-162, as rotas respondem 404): perfis de
 * medição, combustíveis, vínculo combustível × produto, produtos elegíveis do
 * bem e os fatores kg/L.
 */

import { nativeRequest } from '../_core/nativeHttpClient.js';
import { UNIDADES_ESTOQUE_TANQUE } from '@/lib/patrimonioDominio';
import { LIMITE_DE_CADASTROS_POR_LEITURA, registrarLeiturasDependentes, registrarLeiturasOffline } from '@/lib/offline/leiturasOffline';
import { registrarTipoDeEnvio } from '@/lib/offline/sincronizacao/motorDeSincronizacao';
import { gravarOuGuardar } from '@/lib/offline/sincronizacao/registrosDoAparelho';
import { TIPO_ABASTECIMENTO } from '@/lib/offline/sincronizacao/tiposDeEnvio';

/** Caminho de cada catálogo (recurso → rota). D-PROD-169: só os tipos (a família saiu da tela). */
export const CAMINHOS_CATALOGO = Object.freeze({
  tipos: '/patrimonio-tipos',
});

const RECURSO_DO_CATALOGO = Object.freeze({
  tipos: 'TipoPatrimonial',
});

const CAMINHO_BENS = '/bens-patrimoniais';
const CAMINHO_PREVIA = '/bens-patrimoniais-previa-depreciacao';
const CAMINHO_OPCOES = '/bens-patrimoniais-opcoes';

const RESOURCE_BEM = 'BemPatrimonial';

/** @param {string} operation @param {string} resource @param {Record<string, unknown>} [details] */
const ctx = (operation, resource, details) => ({ operation, resource, ...(details ? { details } : {}) });

/** @param {unknown} v */
const texto = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** @param {string} recurso @returns {string} */
const caminhoDoCatalogo = (recurso) => /** @type {Record<string, string>} */ (CAMINHOS_CATALOGO)[recurso];
/** @param {string} recurso @returns {string} */
const recursoDoCatalogo = (recurso) => /** @type {Record<string, string>} */ (RECURSO_DO_CATALOGO)[recurso];

/**
 * @param {URLSearchParams} params
 * @param {Record<string, unknown>} filtros
 */
const paginacao = (params, filtros) => {
  const q = texto(filtros.q);
  if (q) params.set('q', q);
  if (filtros.limit != null) params.set('limit', String(filtros.limit));
  if (typeof filtros.cursor === 'string' && filtros.cursor) params.set('cursor', filtros.cursor);
};

/** @param {string} caminho @param {URLSearchParams} params */
const comQuery = (caminho, params) => {
  const qs = params.toString();
  return qs ? `${caminho}?${qs}` : caminho;
};

/**
 * Listagem keyset de um catálogo: `q`, `ativo` e `natureza` (D-PROD-169: o
 * "Tipo de bem" — os tipos da natureza, pela família deles).
 * @param {string} recurso @param {Record<string, unknown>} [filtros]
 */
export const montarCaminhoListagemCatalogo = (recurso, filtros = {}) => {
  const params = new URLSearchParams();
  if (filtros.ativo === true || filtros.ativo === false) params.set('ativo', String(filtros.ativo));
  const natureza = texto(filtros.natureza);
  if (natureza) params.set('natureza', natureza);
  paginacao(params, filtros);
  return comQuery(caminhoDoCatalogo(recurso), params);
};

/** @param {Record<string, unknown>} [filtros] */
export const montarCaminhoListagemBens = (filtros = {}) => {
  const params = new URLSearchParams();
  const empresa = texto(filtros.empresa_id);
  if (empresa) params.set('empresa_id', empresa);
  if (filtros.ativo === true || filtros.ativo === false) params.set('ativo', String(filtros.ativo));
  for (const chave of ['tipo_id', 'natureza']) {
    const valor = texto(filtros[chave]);
    if (valor) params.set(chave, valor);
  }
  paginacao(params, filtros);
  return comQuery(CAMINHO_BENS, params);
};

/**
 * Opções do formulário do bem: `empresa_id`, `natureza` (só em `tipos`,
 * D-PROD-169: os tipos ATIVOS do "Tipo de bem") e, só em `produtos` (Produtos
 * que o tanque aceita), `unidade` (`L` | `KG` | `SACO`); mais `q`, `limit` e
 * `cursor`.
 * @param {string} recurso @param {Record<string, unknown>} [filtros]
 */
export const montarCaminhoOpcoes = (recurso, filtros = {}) => {
  const params = new URLSearchParams();
  const empresa = texto(filtros.empresa_id);
  if (empresa) params.set('empresa_id', empresa);
  const natureza = texto(filtros.natureza);
  if (recurso === 'tipos' && natureza) params.set('natureza', natureza);
  // D-PROD-162 (achado D8): filtro opcional dos Produtos que o tanque aceita.
  const unidade = texto(filtros.unidade);
  if (recurso === 'produtos' && unidade && UNIDADES_ESTOQUE_TANQUE.includes(unidade)) params.set('unidade', unidade);
  paginacao(params, filtros);
  return comQuery(`${CAMINHO_OPCOES}/${encodeURIComponent(recurso)}`, params);
};

/** @param {string} recurso @param {string} id */
const doCatalogo = (recurso, id) => `${caminhoDoCatalogo(recurso)}/${encodeURIComponent(id)}`;

/**
 * DELETE de um item do catálogo (D-PROD-169: só tipos) com a `versao` lida
 * (concorrência otimista, como o PATCH) na query: `/patrimonio-tipos/:id?versao=N`.
 * @param {string} recurso @param {string} id @param {number} versao
 */
export const montarCaminhoExclusaoCatalogo = (recurso, id, versao) =>
  `${doCatalogo(recurso, id)}?${new URLSearchParams({ versao: String(versao) }).toString()}`;
/** @param {string} id */
const doBem = (id) => `${CAMINHO_BENS}/${encodeURIComponent(id)}`;
/** @param {string} caminho @param {string} empresaId */
const comEmpresa = (caminho, empresaId) => `${caminho}?${new URLSearchParams({ empresa_id: String(empresaId) }).toString()}`;

// ─── Abastecimentos (D-PROD-159, simplificados pela D-PROD-162) ─────────
/**
 * Abastecimentos da EMPRESA (Patrimônio P1-02). Prefixo próprio
 * (`/patrimonio-abastecimentos…`); as opções da tela são rotas DESTA tela
 * (`/patrimonio-abastecimentos-opcoes/<recurso>`), montadas por template —
 * nenhuma rota é a da porta de Produtos ou de Locais. Decimais (quantidade na
 * unidade do Produto, leitura) viajam como TEXTO canônico. D-PROD-162: saíram
 * as opções `tipos` e `produtos` (por tipo) e os fatores kg/L.
 */
const CAMINHO_ABASTECIMENTOS = '/patrimonio-abastecimentos';
const CAMINHO_ABASTECIMENTOS_PREVIA = '/patrimonio-abastecimentos-previa';
const CAMINHO_ABASTECIMENTOS_OPCOES = '/patrimonio-abastecimentos-opcoes';
const CAMINHO_ABASTECIMENTOS_CONSUMO = '/patrimonio-abastecimentos-consumo';
const RESOURCE_ABASTECIMENTO = 'AbastecimentoBem';

/** Prévia/confirmar/cancelar mexem em lotes e movimentos: prazo próprio (o servidor responde em ≤ 19 s). */
export const TIMEOUT_COMANDO_ABASTECIMENTO_MS = 60000;
/**
 * Recursos de opção da tela Abastecimentos (guardados pela própria tela).
 * `produtos-do-bem` (A16): os Produtos aceitos pelos tanques ativos do bem, com
 * os tanques de cada um (D-PROD-162: sem tipo de combustível nem fator).
 */
export const RECURSOS_OPCOES_ABASTECIMENTO = Object.freeze(['bens', 'tanques', 'produtos-filtro', 'locais', 'produtos-do-bem']);

/** Filtros aceitos por recurso (query FECHADA no servidor: nada além disso vai). */
const FILTROS_LISTA_ABASTECIMENTOS = Object.freeze([
  'empresa_id', 'bem_id', 'tanque_id', 'produto_id', 'status', 'data_de', 'data_ate', 'operation_id', 'q', 'limit', 'cursor',
]);
const FILTROS_OPCOES_ABASTECIMENTO = Object.freeze(/** @type {Record<string, readonly string[]>} */ ({
  bens: ['empresa_id', 'uso', 'q', 'limit', 'cursor'],
  tanques: ['empresa_id', 'bem_id'],
  'produtos-filtro': ['empresa_id', 'q', 'limit', 'cursor'],
  locais: ['empresa_id', 'produto_id'],
  'produtos-do-bem': ['empresa_id', 'bem_id', 'q', 'limit', 'cursor'],
}));
const FILTROS_CONSUMO = Object.freeze(['empresa_id', 'bem_id', 'tanque_id', 'limit']);

/**
 * Caminho com só as chaves permitidas, sem vazio (texto aparado; número como texto).
 * @param {string} caminho @param {readonly string[]} permitidas @param {Record<string, unknown>} filtros
 */
const comFiltros = (caminho, permitidas, filtros) => {
  const params = new URLSearchParams();
  for (const chave of permitidas) {
    const valor = filtros[chave];
    if (valor === undefined || valor === null) continue;
    const textoValor = typeof valor === 'string' ? valor.trim() : String(valor);
    if (textoValor) params.set(chave, textoValor);
  }
  return comQuery(caminho, params);
};

/** @param {Record<string, unknown>} [filtros] */
export const montarCaminhoListagemAbastecimentos = (filtros = {}) => comFiltros(CAMINHO_ABASTECIMENTOS, FILTROS_LISTA_ABASTECIMENTOS, filtros);
/** @param {string} recurso @param {Record<string, unknown>} [filtros] */
export const montarCaminhoOpcoesAbastecimento = (recurso, filtros = {}) =>
  comFiltros(`${CAMINHO_ABASTECIMENTOS_OPCOES}/${encodeURIComponent(recurso)}`, FILTROS_OPCOES_ABASTECIMENTO[recurso] ?? [], filtros);
/** @param {Record<string, unknown>} [filtros] */
export const montarCaminhoConsumoAbastecimento = (filtros = {}) => comFiltros(CAMINHO_ABASTECIMENTOS_CONSUMO, FILTROS_CONSUMO, filtros);
/** @param {string} id */
const doAbastecimento = (id) => `${CAMINHO_ABASTECIMENTOS}/${encodeURIComponent(id)}`;

export const operacoesNativas = Object.freeze({
  /** @param {string} recurso @param {Record<string, unknown>} [filtros] */
  catalogoListPage: (recurso, filtros = {}) =>
    nativeRequest(montarCaminhoListagemCatalogo(recurso, filtros), { autenticado: true }, ctx('listPatrimonioCatalogoPage', recursoDoCatalogo(recurso))),
  /** @param {string} recurso @param {Record<string, unknown>} corpo */
  catalogoCreate: (recurso, corpo) =>
    nativeRequest(caminhoDoCatalogo(recurso), { method: 'POST', body: corpo, autenticado: true }, ctx('createPatrimonioCatalogo', recursoDoCatalogo(recurso))),
  /** @param {string} recurso @param {string} id @param {Record<string, unknown>} corpo */
  catalogoUpdate: (recurso, id, corpo) =>
    nativeRequest(doCatalogo(recurso, id), { method: 'PATCH', body: corpo, autenticado: true }, ctx('updatePatrimonioCatalogo', recursoDoCatalogo(recurso), { id })),
  /** @param {string} recurso @param {string} id @param {number} versao */
  catalogoDelete: (recurso, id, versao) =>
    nativeRequest(
      montarCaminhoExclusaoCatalogo(recurso, id, versao),
      { method: 'DELETE', autenticado: true },
      ctx('deletePatrimonioCatalogo', recursoDoCatalogo(recurso), { id }),
    ),
  /** @param {Record<string, unknown>} [filtros] */
  bensListPage: (filtros = {}) => nativeRequest(montarCaminhoListagemBens(filtros), { autenticado: true }, ctx('listBensPatrimoniaisPage', RESOURCE_BEM)),
  /** @param {string} id @param {string} empresaId */
  bemGet: (id, empresaId) => nativeRequest(comEmpresa(doBem(id), empresaId), { autenticado: true }, ctx('getBemPatrimonial', RESOURCE_BEM, { id })),
  /** @param {Record<string, unknown>} corpo */
  bemCreate: (corpo) => nativeRequest(CAMINHO_BENS, { method: 'POST', body: corpo, autenticado: true }, ctx('createBemPatrimonial', RESOURCE_BEM)),
  /** D-PROD-287: excluir de vez o bem nunca usado (fazenda e versão na query). @param {string} id @param {string} empresaId @param {number} versao */
  bemDelete: (id, empresaId, versao) =>
    nativeRequest(
      `${doBem(id)}?${new URLSearchParams({ empresa_id: String(empresaId), versao: String(versao) }).toString()}`,
      { method: 'DELETE', autenticado: true },
      ctx('deleteBemPatrimonial', RESOURCE_BEM, { id }),
    ),
  /** @param {string} id @param {Record<string, unknown>} corpo */
  bemUpdate: (id, corpo) => nativeRequest(doBem(id), { method: 'PATCH', body: corpo, autenticado: true }, ctx('updateBemPatrimonial', RESOURCE_BEM, { id })),
  /** @param {Record<string, unknown>} corpo */
  previaDepreciacao: (corpo) =>
    nativeRequest(CAMINHO_PREVIA, { method: 'POST', body: corpo, autenticado: true }, ctx('previaDepreciacaoBemPatrimonial', RESOURCE_BEM)),
  /** @param {string} recurso @param {Record<string, unknown>} [filtros] */
  opcoes: (recurso, filtros = {}) =>
    nativeRequest(montarCaminhoOpcoes(recurso, filtros), { autenticado: true }, ctx('listOpcoesBemPatrimonial', RESOURCE_BEM, { recurso })),
  // ─── Abastecimentos (D-PROD-159) ───
  /** @param {Record<string, unknown>} [filtros] */
  abastecimentosListPage: (filtros = {}) =>
    nativeRequest(montarCaminhoListagemAbastecimentos(filtros), { autenticado: true }, ctx('listAbastecimentosPage', RESOURCE_ABASTECIMENTO)),
  /** @param {string} id @param {string} empresaId */
  abastecimentoGet: (id, empresaId) =>
    nativeRequest(comEmpresa(doAbastecimento(id), empresaId), { autenticado: true }, ctx('getAbastecimento', RESOURCE_ABASTECIMENTO, { id })),
  /** @param {Record<string, unknown>} corpo */
  abastecimentoPrevia: (corpo) =>
    nativeRequest(
      CAMINHO_ABASTECIMENTOS_PREVIA,
      { method: 'POST', body: corpo, autenticado: true, timeoutMs: TIMEOUT_COMANDO_ABASTECIMENTO_MS },
      ctx('previaAbastecimento', RESOURCE_ABASTECIMENTO),
    ),
  /** @param {Record<string, unknown>} corpo */
  abastecimentoConfirmar: (corpo) =>
    nativeRequest(
      CAMINHO_ABASTECIMENTOS,
      { method: 'POST', body: corpo, autenticado: true, timeoutMs: TIMEOUT_COMANDO_ABASTECIMENTO_MS },
      ctx('confirmarAbastecimento', RESOURCE_ABASTECIMENTO),
    ),
  /** @param {string} id @param {Record<string, unknown>} corpo */
  abastecimentoCancelar: (id, corpo) =>
    nativeRequest(
      `${doAbastecimento(id)}/cancelar`,
      { method: 'POST', body: corpo, autenticado: true, timeoutMs: TIMEOUT_COMANDO_ABASTECIMENTO_MS },
      ctx('cancelarAbastecimento', RESOURCE_ABASTECIMENTO, { id }),
    ),
  /** @param {string} recurso @param {Record<string, unknown>} [filtros] */
  abastecimentoOpcoes: (recurso, filtros = {}) =>
    nativeRequest(montarCaminhoOpcoesAbastecimento(recurso, filtros), { autenticado: true }, ctx('listOpcoesAbastecimento', RESOURCE_ABASTECIMENTO, { recurso })),
  /** @param {Record<string, unknown>} [filtros] */
  abastecimentoConsumo: (filtros = {}) =>
    nativeRequest(montarCaminhoConsumoAbastecimento(filtros), { autenticado: true }, ctx('getConsumoAbastecimento', RESOURCE_ABASTECIMENTO)),
});

// D-PROD-294: leituras que as telas deste módulo fazem ao abrir — baixadas antes
// de o app abrir pela primeira vez (o caminho fica aqui, na porta do módulo).
registrarLeiturasOffline([
  '/bens-patrimoniais?empresa_id={empresa}&ativo=true&limit=100',
  '/patrimonio-abastecimentos?empresa_id={empresa}&limit=100',
]);

// ── D-PROD-691: abastecer sem internet. ──

/** Exportado para os testes, que zeram o motor. */
export const registrarEnvioDoAbastecimento = () =>
  registrarTipoDeEnvio({
    tipo: TIPO_ABASTECIMENTO,
    versao: 1,
    offline: true,
    independente: true,
    rotulo: (p) => ['Abastecimento', p?.tela?.bem_nome, String(p?.corpo?.data_operacional ?? '').split('-').reverse().join('/')].filter(Boolean).join(' · '),
    consultas: ['patrimonio-abastecimentos'],
    enviar: (p, { operationId }) => operacoesNativas.abastecimentoConfirmar({ ...p.corpo, operation_id: operationId }),
  });
registrarEnvioDoAbastecimento();

/** Sem a revisão do servidor (saldo e lotes), que é conferida quando subir. @param {Record<string, any>} corpo @param {{ bem_nome?: string|null }} tela */
export const guardarAbastecimentoNativo = (corpo, tela) => gravarOuGuardar(TIPO_ABASTECIMENTO, { corpo, tela }, { empresaId: corpo.empresa_id });

// O formulário: as máquinas, os produtos que cada uma aceita (com os tanques) e os depósitos de cada produto.
registrarLeiturasDependentes(async ({ empresaId, ler }) => {
  const itens = async (/** @type {string} */ caminho) => /** @type {any[]} */ ((await ler(caminho).catch(() => null))?.itens ?? []);
  // 50 por página e a busca vazia: o pedido exato do seletor de máquina.
  const bens = await itens(montarCaminhoOpcoesAbastecimento('bens', { empresa_id: empresaId, uso: 'formulario', limit: 50 }));
  const doBem = bens.slice(0, LIMITE_DE_CADASTROS_POR_LEITURA).map((b) => montarCaminhoOpcoesAbastecimento('produtos-do-bem', { empresa_id: empresaId, bem_id: b.id, limit: 100 }));
  const produtos = new Set((await Promise.all(doBem.map(itens))).flat().map((i) => i?.produto?.id).filter(Boolean));
  return [...doBem, ...[...produtos].map((id) => montarCaminhoOpcoesAbastecimento('locais', { empresa_id: empresaId, produto_id: id }))];
});

/**
 * Service de Abastecimentos (Patrimônio e Frota P1-02, D-PROD-159; revisto
 * pela D-PROD-162, SIMPLIFICA-01).
 *
 * Abastecimento CONFIRMADO de um bem da EMPRESA: o Produto vem dos "Produtos
 * aceitos" do tanque e a baixa física FIFO do estoque é EXATAMENTE a
 * quantidade digitada, na unidade de estoque do Produto (L ou KG; D-PROD-169: SACO em kg), sem fator
 * nem conversão. Nenhum lançamento financeiro é criado. Sem rascunho: a tela
 * pede a PRÉVIA (sem escrita) com o formulário e só então confirma.
 *
 * Retentativa segura (C7): confirmar e cancelar levam um `operation_id`
 * guardado por (escopo, ação, empresa, alvo) até a resposta DEFINITIVA, pelo
 * MESMO mecanismo da Central (`enviarComPendencia`, sem alterá-la), com escopo
 * próprio `abastecimento:<cliente>:<login>` e perguntas com textos de
 * abastecimento. Sem resposta (rede, prazo, 5xx) = resultado incerto: repetir
 * reaproveita a chave e o servidor devolve o gravado (replay), nunca duplica.
 *
 * Decimais (quantidade, leitura, custo) são TEXTO canônico do servidor: nada
 * aqui faz aritmética de ponto flutuante.
 */

import {
  listAbastecimentosPage,
  getAbastecimento,
  previaAbastecimento,
  confirmarAbastecimento as confirmarAbastecimentoApi,
  guardarAbastecimento as guardarAbastecimentoApi,
  cancelarAbastecimento as cancelarAbastecimentoApi,
  listOpcoesAbastecimento,
  getConsumoAbastecimento,
} from '@/apis/patrimonio';
import { confirmar } from '@/lib/maikeConfirmar';
import { montarCorpoCancelamento, montarCorpoConfirmacao, montarCorpoPrevia, rotuloDoBem } from '@/lib/abastecimentoRegras';
import { TIPO_ABASTECIMENTO } from '@/lib/offline/sincronizacao/tiposDeEnvio';
import { comOsDoAparelho } from './lancamentosNoAparelhoService.js';
import { enviarComPendencia, lerPendenciaLancamento, limparPendenciaLancamento } from './operacaoFinanceiraService.js';
import { exigirEmpresa, paginaVazia } from './gestaoCadastroComum.js';
import { t } from '@/lib/i18n';

const RESOURCE = 'AbastecimentoBem';

/** Página padrão da lista. */
export const POR_PAGINA_ABASTECIMENTOS = 100;

/** `AGUARDANDO` só existe neste aparelho (D-PROD-691): o servidor ainda não recebeu. */
export const ROTULO_STATUS_ABASTECIMENTO = Object.freeze({ get CONFIRMADO() { return t("machinery.confirmado", "Confirmado"); }, get CANCELADO() { return t("machinery.cancelado2", "Cancelado"); }, get AGUARDANDO() { return t("machinery.aguardandoEnvio", "Aguardando envio"); } });

/** Ações com pendência de `operation_id` (alvo: 'novo' ou o id do abastecimento). */
export const ACAO_CONFIRMAR = 'criar';
export const ACAO_CANCELAR = 'cancelar';
const ALVO_NOVO = 'novo';

/** Escopo da pendência: separado da Central (`<cliente>:<login>` → `abastecimento:<cliente>:<login>`). @param {string} escopo */
const escopoDaPendencia = (escopo) => `abastecimento:${escopo}`;

/**
 * Onde a chave pendente mora: no storage do navegador e, quando ele não grava
 * (cota cheia, bloqueado, ausente), em memória nesta página — assim "Repetir o
 * mesmo envio" e "Consultar" ainda usam a MESMA chave e o estoque não é baixado
 * duas vezes. A Central (C7) fica como está: só o armazenamento passado muda.
 * @type {Map<string, string>}
 */
const pendenciasEmMemoria = new Map();
const storageDoNavegador = () => {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
};
const armazenamentoDaPendencia = /** @type {Storage} */ (
  /** @type {unknown} */ ({
    /** @param {string} k */
    getItem: (k) => {
      if (pendenciasEmMemoria.has(k)) return pendenciasEmMemoria.get(k) ?? null;
      try {
        return storageDoNavegador()?.getItem(k) ?? null;
      } catch {
        return null;
      }
    },
    /** @param {string} k @param {string} v */
    setItem: (k, v) => {
      try {
        const s = storageDoNavegador();
        if (!s) throw new Error('sem storage');
        s.setItem(k, v);
        pendenciasEmMemoria.delete(k);
      } catch {
        pendenciasEmMemoria.set(k, v);
      }
    },
    /** @param {string} k */
    removeItem: (k) => {
      pendenciasEmMemoria.delete(k);
      try {
        storageDoNavegador()?.removeItem(k);
      } catch {
        /* sem storage: só a memória tinha a chave */
      }
    },
  })
);
/** @param {Storage|null|undefined} storage */
const storageDaPendencia = (storage) => (storage === undefined ? armazenamentoDaPendencia : storage);

const mensagemDescarte = () =>
  t("machinery.haUmEnvioAnteriorDesteAbastecimentoSem", "Há um envio anterior deste abastecimento sem resposta do servidor — ele pode ter sido gravado. Consulte a lista antes.\n\nDescartar e enviar: abandona o envio anterior e envia este conteúdo.\nManter: nada é enviado agora; repita aquele envio para concluí-lo sem duplicar.");

const mensagemNovoEnvio = () =>
  t("machinery.haUmEnvioIgualAEsteSem", "Há um envio IGUAL a este sem resposta do servidor — ele pode ter sido gravado. Consulte a lista antes.\n\nEnviar como novo: grava OUTRO abastecimento (outra baixa de estoque).\nManter: nada é enviado agora; consulte a lista ou repita aquele envio (\"Repetir o mesmo envio\") para concluí-lo sem duplicar.");

/** Perguntas com textos de ABASTECIMENTO (ignoram a mensagem genérica da Central). */
const perguntarDescarte = () =>
  confirmar({ titulo: t("machinery.envioAnteriorSemResposta", "Envio anterior sem resposta"), descricao: mensagemDescarte(), textoConfirmar: t("machinery.descartarEEnviar", "Descartar e enviar"), textoCancelar: t("machinery.manter", "Manter"), perigo: true });
const perguntarNovoEnvio = () =>
  confirmar({ titulo: t("machinery.envioIgualSemResposta", "Envio igual sem resposta"), descricao: mensagemNovoEnvio(), textoConfirmar: t("machinery.enviarComoNovo", "Enviar como novo"), textoCancelar: t("machinery.manter", "Manter"), perigo: true });

/** @param {unknown} v */
const textoOuIndefinido = (v) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

const semInternet = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/** Sem internet a busca é feita na lista guardada (a página da cópia). @template {{ itens?: any[] }} T @param {T} pagina @param {string|undefined} q @param {(item: any) => string} texto @returns {T} */
const buscarNaCopia = (pagina, q, texto) => {
  const termo = String(q ?? '').trim().toLocaleLowerCase('pt-BR');
  return termo ? { ...pagina, itens: (pagina.itens ?? []).filter((i) => texto(i).toLocaleLowerCase('pt-BR').includes(termo)) } : pagina;
};

// ─── Leitura ─────────────────────────────────────────────────────────────

/**
 * Uma página (keyset) dos abastecimentos da empresa. Sem empresa: página vazia, nada é lido.
 * @param {string|null} empresaId
 * @param {{ limit?: number, cursor?: string|null, q?: string, bemId?: string|null, tanqueId?: string|null, produtoId?: string|null,
 *   status?: string|null, dataDe?: string|null, dataAte?: string|null, operationId?: string|null }} [opts]
 */
export const listarAbastecimentosPagina = async (empresaId, opts = {}) => {
  const limit = opts.limit ?? POR_PAGINA_ABASTECIMENTOS;
  if (!empresaId) return paginaVazia(limit);
  const pagina = await listAbastecimentosPage({
    empresa_id: empresaId,
    bem_id: textoOuIndefinido(opts.bemId),
    tanque_id: textoOuIndefinido(opts.tanqueId),
    produto_id: textoOuIndefinido(opts.produtoId),
    status: textoOuIndefinido(opts.status),
    data_de: textoOuIndefinido(opts.dataDe),
    data_ate: textoOuIndefinido(opts.dataAte),
    operation_id: textoOuIndefinido(opts.operationId),
    q: textoOuIndefinido(opts.q),
    limit,
    cursor: textoOuIndefinido(opts.cursor),
  });
  // D-PROD-691: na 1ª página, sem filtro, o que ainda espera envio neste aparelho vem primeiro.
  const filtrada = [opts.cursor, opts.q, opts.bemId, opts.tanqueId, opts.produtoId, opts.status, opts.dataDe, opts.dataAte, opts.operationId].some(Boolean);
  if (filtrada || !Array.isArray(pagina?.items)) return pagina;
  return { ...pagina, items: await comOsDoAparelho(TIPO_ABASTECIMENTO, pagina.items, { paraTela: (p) => abastecimentoParaALista(p, empresaId) }) };
};

/** O que espera envio, no formato da lista. @param {any} p @param {string} empresaId */
const abastecimentoParaALista = (p, empresaId) =>
  p?.corpo?.empresa_id === empresaId
    ? {
        status: 'AGUARDANDO',
        data_operacional: p.corpo.data_operacional,
        quantidade: p.corpo.quantidade,
        tanque_cheio: p.corpo.tanque_cheio === true,
        referencia_externa: p.corpo.referencia_externa,
        origem: p.corpo.origem ?? 'ESTOQUE',
        custo_total: p.corpo.custo_total ?? null,
        ...p.tela,
      }
    : null;

/** @param {string|null} empresaId @param {string} id */
export const detalharAbastecimento = async (empresaId, id) => getAbastecimento(id, exigirEmpresa(empresaId, 'detalharAbastecimento', RESOURCE));

/**
 * Opções da tela (bens, tanques do bem com os Produtos aceitos, produtos do
 * filtro, locais com saldo do Produto na unidade dele). Sem empresa: vazio,
 * nada é lido.
 * @param {string} recurso
 * @param {string|null} empresaId
 * @param {{ q?: string, cursor?: string|null, limit?: number, uso?: 'formulario'|'filtro', bemId?: string|null, produtoId?: string|null }} [opts]
 */
export const listarOpcoesAbastecimento = async (recurso, empresaId, opts = {}) => {
  if (!empresaId) return recurso === 'tanques' ? { bem: null, itens: [] } : { itens: [], has_more: false, next_cursor: null };
  if (semInternet() && opts.q) return buscarNaCopia(await listarOpcoesAbastecimento(recurso, empresaId, { ...opts, q: undefined }), opts.q, (i) => `${rotuloDoBem(i)} ${i?.nome ?? ''}`);
  return listOpcoesAbastecimento(recurso, {
    empresa_id: empresaId,
    q: textoOuIndefinido(opts.q),
    cursor: textoOuIndefinido(opts.cursor),
    limit: opts.limit,
    uso: opts.uso,
    bem_id: textoOuIndefinido(opts.bemId),
    produto_id: textoOuIndefinido(opts.produtoId),
  });
};

/**
 * Produtos que o operador escolhe para o bem (A16, D-PROD-160 revista pela
 * D-PROD-162): cada item é um PRODUTO aceito (ativo) por algum tanque ativo do
 * bem, ativo, da fazenda e em L, KG ou SACO, com os tanques que o aceitam; `resumo`
 * é do conjunto inteiro (motivo quando não há opção). Sem empresa ou sem bem:
 * vazio, nada é lido.
 * @param {string|null} empresaId @param {string|null} bemId
 * @param {{ q?: string, cursor?: string|null, limit?: number }} [opts]
 * @returns {Promise<{ bem: any, itens: any[], has_more: boolean, next_cursor: string|null, resumo: any }>}
 */
export const listarProdutosDoBem = async (empresaId, bemId, opts = {}) => {
  if (!empresaId || !bemId) return { bem: null, itens: [], has_more: false, next_cursor: null, resumo: null };
  // Sem internet a cópia guardada é a do formulário: a lista inteira (100), sem busca.
  if (semInternet() && (opts.q || opts.limit !== 100)) {
    return buscarNaCopia(await listarProdutosDoBem(empresaId, bemId, { limit: 100 }), opts.q, (i) => String(i?.produto?.nome ?? ''));
  }
  return listOpcoesAbastecimento('produtos-do-bem', {
    empresa_id: empresaId,
    bem_id: bemId,
    q: textoOuIndefinido(opts.q),
    cursor: textoOuIndefinido(opts.cursor),
    limit: opts.limit,
  });
};

/**
 * Consumo do bem pelo método do tanque cheio (km/L, L/h, km/kg ou kg/h: a
 * métrica vem em cada intervalo, pela unidade do Produto).
 * @param {string|null} empresaId @param {string} bemId @param {{ tanqueId?: string|null, limit?: number }} [opts]
 */
export const consumoDoBem = async (empresaId, bemId, opts = {}) =>
  getConsumoAbastecimento({
    empresa_id: exigirEmpresa(empresaId, 'consumoDoBem', RESOURCE),
    bem_id: bemId,
    tanque_id: textoOuIndefinido(opts.tanqueId),
    limit: opts.limit,
  });

// ─── Prévia, confirmação e cancelamento ─────────────────────────────────

/**
 * Prévia SEM escrita do formulário: `{plano, bloqueios}`.
 * @param {string|null} empresaId @param {any} form
 */
export const previaDoAbastecimento = async (empresaId, form) =>
  previaAbastecimento(montarCorpoPrevia(exigirEmpresa(empresaId, 'previaDoAbastecimento', RESOURCE), form));

/**
 * D-PROD-691 — sem sinal não há revisão (saldo e lotes são do servidor): guarda o que foi digitado para subir depois.
 * Devolve `{_aguardando: true}` ou, se o sinal voltou no meio, o abastecimento gravado.
 * @param {string|null} empresaId @param {any} form
 */
export const guardarAbastecimentoNoAparelho = async (empresaId, form) =>
  guardarAbastecimentoApi(montarCorpoPrevia(exigirEmpresa(empresaId, 'guardarAbastecimentoNoAparelho', RESOURCE), form), {
    bem: form?.bem ?? null,
    bem_nome: rotuloDoBem(form?.bem) || form?.bem?.rotulo || null,
    produto: form?.produto ? { id: form.produto.id, nome: form.produto.nome ?? form.produto.rotulo ?? null } : null,
    unidade: form?.produto?.unidade_principal_estoque ?? null,
  });

/**
 * Confirma o abastecimento que a prévia mostrou (o MESMO corpo da prévia; o
 * servidor relê tudo sob as travas). `operation_id` persistente por pendência.
 * D-PROD-211: o corpo leva `origem`/`custo_total` no posto externo (sem local).
 * @param {string|null} empresaId @param {any} form @param {any} plano
 * @param {{ escopo: string, storage?: Storage|null, retentativa?: boolean,
 *   confirmarDescarte?: (m: string) => boolean | Promise<boolean>, confirmarNovoEnvio?: (m: string) => boolean | Promise<boolean> }} c
 */
export const confirmarAbastecimento = async (empresaId, form, plano, c) => {
  const empresa = exigirEmpresa(empresaId, 'confirmarAbastecimento', RESOURCE);
  const corpo = montarCorpoConfirmacao(empresa, form, plano);
  return enviarComPendencia({
    escopo: escopoDaPendencia(c.escopo),
    acao: ACAO_CONFIRMAR,
    empresaId: empresa,
    alvo: ALVO_NOVO,
    conteudo: corpo,
    enviar: (operationId) => confirmarAbastecimentoApi({ ...corpo, operation_id: operationId }),
    storage: storageDaPendencia(c.storage),
    retentativa: c.retentativa,
    confirmarDescarte: c.confirmarDescarte ?? perguntarDescarte,
    confirmarNovoEnvio: c.confirmarNovoEnvio ?? perguntarNovoEnvio,
  });
};

/**
 * Cancela (estorno exato pelas fatias gravadas). Motivo obrigatório (3..500).
 * @param {string|null} empresaId @param {any} registro (detalhe: `id`, `versao`)
 * @param {{ motivo: string, escopo: string, storage?: Storage|null, retentativa?: boolean,
 *   confirmarDescarte?: (m: string) => boolean | Promise<boolean> }} c
 */
export const cancelarAbastecimento = async (empresaId, registro, c) => {
  const empresa = exigirEmpresa(empresaId, 'cancelarAbastecimento', RESOURCE);
  const corpo = montarCorpoCancelamento(empresa, registro, c.motivo);
  const id = String(registro?.id ?? '');
  return enviarComPendencia({
    escopo: escopoDaPendencia(c.escopo),
    acao: ACAO_CANCELAR,
    empresaId: empresa,
    alvo: id,
    conteudo: corpo,
    enviar: (operationId) => cancelarAbastecimentoApi(id, { ...corpo, operation_id: operationId }),
    storage: storageDaPendencia(c.storage),
    retentativa: c.retentativa,
    confirmarDescarte: c.confirmarDescarte ?? perguntarDescarte,
    confirmarNovoEnvio: perguntarNovoEnvio,
  });
};

/**
 * Pendência (envio sem resposta) desta ação: `{operation_id, conteudo}` ou null.
 * @param {string} escopo @param {string} acao @param {string} empresaId @param {string} alvo @param {Storage|null} [storage]
 */
export const pendenciaDoAbastecimento = (escopo, acao, empresaId, alvo, storage) =>
  lerPendenciaLancamento(escopoDaPendencia(escopo), acao, empresaId, alvo, storageDaPendencia(storage));

/** @param {string} escopo @param {string} acao @param {string} empresaId @param {string} alvo @param {Storage|null} [storage] */
export const limparPendenciaDoAbastecimento = (escopo, acao, empresaId, alvo, storage) =>
  limparPendenciaLancamento(escopoDaPendencia(escopo), acao, empresaId, alvo, storageDaPendencia(storage));

export const ALVO_NOVO_ABASTECIMENTO = ALVO_NOVO;

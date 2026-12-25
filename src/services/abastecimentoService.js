/**
 * Service de Abastecimentos (Patrimônio e Frota P1-02, D-PROD-159; o lançamento único é da D-PROD-760).
 *
 * A baixa física FIFO do estoque é EXATAMENTE a quantidade digitada, na unidade de estoque do Produto (L ou KG;
 * D-PROD-169: SACO em kg), sem fator nem conversão. Nenhum lançamento financeiro é criado.
 *
 * Lançar vai pela fila de envio (D-PROD-691): com sinal grava na hora; sem sinal, ou sem resposta, sobe depois com o
 * MESMO código. Corrigir e cancelar só com internet; cancelar guarda o `operation_id` até a resposta DEFINITIVA, pelo
 * MESMO mecanismo da Central (`enviarComPendencia`), com escopo próprio `abastecimento:<cliente>:<login>`: repetir
 * reaproveita a chave e o servidor devolve o gravado (replay), nunca duplica.
 *
 * Decimais (quantidade, leitura, custo) são TEXTO canônico do servidor: nada aqui faz aritmética de ponto flutuante.
 */

import {
  listAbastecimentosPage,
  getAbastecimento,
  lancarAbastecimento as lancarAbastecimentoApi,
  corrigirAbastecimento as corrigirAbastecimentoApi,
  cancelarAbastecimento as cancelarAbastecimentoApi,
  listOpcoesAbastecimento,
  getConsumoAbastecimento,
} from '@/apis/patrimonio';
import { confirmar } from '@/lib/maikeConfirmar';
import { montarCorpoCancelamento, rotuloDoBem } from '@/lib/abastecimentoRegras';
import { TIPO_ABASTECIMENTO } from '@/lib/offline/sincronizacao/tiposDeEnvio';
import { comOsDoAparelho } from './lancamentosNoAparelhoService.js';
import { enviarComPendencia, limparPendenciaLancamento } from './operacaoFinanceiraService.js';
import { exigirEmpresa, paginaVazia } from './gestaoCadastroComum.js';
import { t } from '@/lib/i18n';

const RESOURCE = 'AbastecimentoBem';

/** Página padrão da lista. */
export const POR_PAGINA_ABASTECIMENTOS = 100;

/** `AGUARDANDO` só existe neste aparelho (D-PROD-691): o servidor ainda não recebeu. */
export const ROTULO_STATUS_ABASTECIMENTO = Object.freeze({ get CONFIRMADO() { return t("machinery.confirmado", "Confirmado"); }, get CANCELADO() { return t("machinery.cancelado2", "Cancelado"); }, get AGUARDANDO() { return t("machinery.aguardandoEnvio", "Aguardando envio"); } });

/** Ação com pendência de `operation_id` (alvo: o id do abastecimento). */
export const ACAO_CANCELAR = 'cancelar';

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
        ...(p.corpo.extras ? { extras: p.corpo.extras } : {}),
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

// ─── Lançamento único (D-PROD-760) ──────────────────────────────────────

/** Tudo o que o lançamento escolhe: máquinas, responsáveis, atividades abertas, setores, áreas e combustíveis. @param {string|null} empresaId @returns {Promise<any>} */
export const opcoesDoLancamento = (empresaId) => listOpcoesAbastecimento('formulario', { empresa_id: exigirEmpresa(empresaId, 'opcoesDoLancamento', RESOURCE) });

/** A última leitura do medidor da máquina. @param {string|null} empresaId @param {string} bemId @returns {Promise<any>} */
export const ultimaLeituraDoBem = (empresaId, bemId) => listOpcoesAbastecimento('medidor', { empresa_id: exigirEmpresa(empresaId, 'ultimaLeituraDoBem', RESOURCE), bem_id: bemId });

/**
 * Lança agora ou, sem sinal, guarda no aparelho (`{_aguardando: true}`).
 * @param {Record<string, any>} corpo @param {{ bem: any, produto: any, unidade: string|null, responsavel: any }} tela o que as listas mostram enquanto espera
 */
export const lancarAbastecimento = (corpo, { bem, produto, unidade, responsavel }) =>
  lancarAbastecimentoApi(corpo, { bem, bem_nome: rotuloDoBem(bem) || null, produto: produto ? { id: produto.id, nome: produto.nome } : null, unidade, responsavel_nome: responsavel?.nome ?? null });

/** O código de cada correção, o mesmo enquanto o conteúdo e a versão forem os mesmos: repetir sem resposta não corrige duas vezes. @type {Map<string, string>} */
const codigosDeCorrecao = new Map();

/** @param {string|null} empresaId @param {any} registro o detalhe lido (`id`, `versao`) @param {Record<string, any>} mudancas */
export const corrigirAbastecimento = async (empresaId, registro, mudancas) => {
  const corpo = { empresa_id: exigirEmpresa(empresaId, 'corrigirAbastecimento', RESOURCE), versao: registro.versao, ...mudancas };
  const chave = JSON.stringify([registro.id, corpo]);
  const operationId = codigosDeCorrecao.get(chave) ?? `corrigir-${crypto.randomUUID()}`;
  codigosDeCorrecao.set(chave, operationId);
  const r = await corrigirAbastecimentoApi(String(registro.id), { ...corpo, operation_id: operationId });
  codigosDeCorrecao.delete(chave);
  return r;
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

/** @param {string} escopo @param {string} acao @param {string} empresaId @param {string} alvo @param {Storage|null} [storage] */
export const limparPendenciaDoAbastecimento = (escopo, acao, empresaId, alvo, storage) =>
  limparPendenciaLancamento(escopoDaPendencia(escopo), acao, empresaId, alvo, storageDaPendencia(storage));

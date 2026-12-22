/**
 * Porta nativa do Assistente só de leitura (D-PROD-230), `POST /assistente/perguntar`.
 * Só online: a resposta vem da API do Claude pelo servidor; nada vai para a fila offline.
 */
import { nativeRequest, nativeStream } from '../_core/nativeHttpClient.js';

/** O servidor pode levar alguns ciclos de ferramenta: prazo maior que o padrão. */
const PRAZO_MS = 120_000;

/** @param {{ tela?: string|null, por_voz?: boolean, documentos?: string[], contexto?: Record<string, any>, empresa_id: string, pergunta: string, historico?: Array<{papel: 'usuario'|'assistente', texto: string}> }} dados */
const corpoDe = (dados) => {
  const body = { empresa_id: dados.empresa_id, pergunta: dados.pergunta };
  if (dados.tela && /^[A-Za-z0-9_-]{1,64}$/.test(dados.tela)) body.tela = dados.tela;
  if (dados.historico?.length) body.historico = dados.historico;
  // D-PROD-598: pergunta falada (a resposta vai ser lida em voz alta).
  if (dados.por_voz === true) body.por_voz = true;
  // D-PROD-759: os documentos já lidos desta conversa.
  if (dados.documentos?.length) body.documentos = dados.documentos;
  // D-PROD-604: o que a tela mostrava (o servidor valida, descarta se for de outra fazenda e nunca grava).
  if (dados.contexto && typeof dados.contexto === 'object' && !Array.isArray(dados.contexto)) body.contexto = dados.contexto;
  return body;
};

/**
 * @param {{ empresa_id: string, pergunta: string, tela?: string|null, por_voz?: boolean, documentos?: string[], contexto?: Record<string, any>, historico?: Array<{papel: 'usuario'|'assistente', texto: string}> }} dados
 * @param {{ signal?: AbortSignal }} [opcoes]
 * @returns {Promise<{ resposta: string, ferramentas: string[], recusada: boolean, acoes?: Array<{ tipo: string, tela: string, nome_tela?: string, filtros: Record<string, any>, resumo?: string, aplicar_agora?: boolean }> }>}
 */
export const perguntarAoAssistente = (dados, opcoes = {}) => {
  const body = corpoDe(dados);
  return /** @type {any} */ (
    nativeRequest('/assistente/perguntar', { method: 'POST', body, autenticado: true, timeoutMs: PRAZO_MS, signal: opcoes.signal }, { operation: 'perguntarAssistente', resource: 'Assistente' })
  );
};

/**
 * A mesma pergunta pela rota com fluxo (`/assistente/perguntar/stream`): `aoTexto` recebe
 * cada pedaço, `aoFerramenta` o nome da consulta em andamento. Resolve com o resultado
 * final (o mesmo formato da rota sem fluxo).
 * @param {Parameters<typeof perguntarAoAssistente>[0]} dados
 * @param {{ aoTexto?: (t: string) => void, aoFerramenta?: (nome: string) => void, aoAcao?: (acao: any) => void, signal?: AbortSignal }} [opcoes]
 * @returns {Promise<{ resposta: string, ferramentas: string[], recusada: boolean, acoes?: Array<{ tipo: string, tela: string, nome_tela?: string, filtros: Record<string, any>, resumo?: string, aplicar_agora?: boolean }> }>}
 */
export const perguntarAoAssistenteAoVivo = async (dados, opcoes = {}) => {
  let final = null;
  let recebeu = false;
  await nativeStream(
    '/assistente/perguntar/stream',
    { body: corpoDe(dados), signal: opcoes.signal },
    { operation: 'perguntarAssistente', resource: 'Assistente' },
    ({ evento, dados: d }) => {
      recebeu = true;
      if (evento === 'delta' && typeof d?.texto === 'string') opcoes.aoTexto?.(d.texto);
      else if (evento === 'ferramenta' && typeof d?.nome === 'string') opcoes.aoFerramenta?.(d.nome);
      else if (evento === 'acao' && d && typeof d === 'object') opcoes.aoAcao?.(d);
      else if (evento === 'fim') final = d;
    },
  );
  if (!final) throw Object.assign(new Error('fluxo terminou sem resposta final'), { recebeuAlgo: recebeu });
  return final;
};

/**
 * D-PROD-596 — Confirmar o lançamento que o assistente preparou. O `vale` é o cartão
 * assinado pelo servidor (o que a pessoa viu); o servidor grava pela rota real do módulo,
 * com a permissão de quem confirma. Só online: nada vai para a fila offline.
 * @param {{ vale: string }} dados
 * @returns {Promise<{ lancado: boolean, status: number, operacao?: string, mensagem?: string, code?: string, registro?: { id?: string, numero?: string|number } }>}
 */
export const confirmarLancamentoDoAssistente = (dados) =>
  /** @type {any} */ (
    nativeRequest('/assistente/lancamentos/confirmar', { method: 'POST', body: { vale: dados.vale }, autenticado: true, timeoutMs: 60_000 }, { operation: 'confirmarLancamentoAssistente', resource: 'Assistente' })
  );

/**
 * D-PROD-628 — Cancelar o cartão do assistente no servidor: o vale deixa de valer em qualquer aba ou aparelho.
 * Nada é gravado no módulo. Só online; falhar não muda o cartão na tela (ele já some como cancelado).
 * @param {{ vale: string }} dados
 * @returns {Promise<{ cancelado: boolean }>}
 */
export const cancelarLancamentoDoAssistente = (dados) =>
  /** @type {any} */ (
    nativeRequest('/assistente/lancamentos/cancelar', { method: 'POST', body: { vale: dados.vale }, autenticado: true, timeoutMs: 15_000 }, { operation: 'cancelarLancamentoAssistente', resource: 'Assistente' })
  );

/**
 * D-PROD-599 — Avisos das automações (`GET /avisos`), só dos módulos que a pessoa lê. Só online.
 * @param {{ empresa_id: string, limite?: number }} dados
 * @returns {Promise<{ items: Array<{ id: string, modulo: string, titulo: string, texto: string, automacao_id: string|null, createdAt: string }> }>}
 */
export const listarAvisosDoAssistente = (dados) => {
  const q = new URLSearchParams({ empresa_id: dados.empresa_id, limite: String(dados.limite ?? 20) });
  return /** @type {any} */ (
    nativeRequest(`/avisos?${q.toString()}`, { autenticado: true, timeoutMs: 20_000 }, { operation: 'listarAvisos', resource: 'Assistente' })
  );
};

/**
 * D-PROD-623 — A conversa guardada no servidor desta pessoa na fazenda (`GET /assistente/conversa`): as últimas
 * falas, com os cartões de lançamento que ainda valem (o vale vencido não volta). Sem a atualização do banco no
 * servidor, vem a lista vazia. Só online.
 * @param {{ empresa_id: string }} dados
 * @returns {Promise<{ mensagens: Array<{ papel: 'usuario'|'assistente', texto: string, cartoes?: Array<{ tipo: 'lancamento', titulo: string, resumo: string, linhas: Array<{rotulo: string, valor: string}>, vale?: string, perigoso: boolean, estado?: 'lancado', mensagem?: string }> }> }>}
 */
export const carregarConversaDoAssistente = (dados) => {
  const q = new URLSearchParams({ empresa_id: dados.empresa_id });
  return /** @type {any} */ (
    nativeRequest(`/assistente/conversa?${q.toString()}`, { autenticado: true, timeoutMs: 20_000 }, { operation: 'carregarConversaAssistente', resource: 'Assistente' })
  );
};

/**
 * D-PROD-623 — Começar uma conversa nova (`DELETE /assistente/conversa`): apaga a guardada desta pessoa na fazenda.
 * Só online.
 * @param {{ empresa_id: string }} dados
 * @returns {Promise<{ ok: boolean }>}
 */
export const novaConversaDoAssistente = (dados) => {
  const q = new URLSearchParams({ empresa_id: dados.empresa_id });
  return /** @type {any} */ (
    nativeRequest(`/assistente/conversa?${q.toString()}`, { method: 'DELETE', autenticado: true, timeoutMs: 20_000 }, { operation: 'novaConversaAssistente', resource: 'Assistente' })
  );
};

/** D-PROD-605: o servidor espera a voz por até 10 s; aqui um pouco mais, para a resposta dele chegar. */
const PRAZO_VOZ_MS = 15_000;

/**
 * D-PROD-605 — A resposta do chat em voz natural (`POST /assistente/voz`): o servidor devolve o MP3 em base64.
 * Sem a chave no servidor vem ASSISTENTE_VOZ_NAO_CONFIGURADA; quem chama fala com a voz do aparelho. Só online.
 * @param {{ texto: string }} dados
 * @param {{ signal?: AbortSignal }} [opcoes]
 * @returns {Promise<{ audio: string, tipo: string, voz?: string }>}
 */
export const vozNaturalDoAssistente = (dados, opcoes = {}) =>
  /** @type {any} */ (
    nativeRequest('/assistente/voz', { method: 'POST', body: { texto: dados.texto }, autenticado: true, timeoutMs: PRAZO_VOZ_MS, signal: opcoes.signal }, { operation: 'vozNaturalAssistente', resource: 'Assistente' })
  );

/**
 * D-PROD-639 — conversa ao vivo (Realtime, piloto). `estado` diz se o botão aparece para esta pessoa; `abrir` manda a
 * oferta SDP e recebe a resposta SDP (a chave fica no servidor); `encerrar` desliga a chamada. Só online.
 * @returns {Promise<{ disponivel: boolean, limite_min: number, parada_seg: number }>}
 */
export const estadoConversaAoVivo = () =>
  /** @type {any} */ (nativeRequest('/assistente/realtime/estado', { method: 'GET', autenticado: true, timeoutMs: 10_000 }, { operation: 'estadoConversaAoVivo', resource: 'Assistente' }));

/**
 * @param {{ empresa_id: string, sdp: string }} dados
 * @returns {Promise<{ sessao_id: string, sdp: string, expira_em: string, modelo: string, limite_min: number }>}
 */
export const abrirConversaAoVivo = (dados) =>
  /** @type {any} */ (
    nativeRequest('/assistente/realtime/sessao', { method: 'POST', body: { empresa_id: dados.empresa_id, sdp: dados.sdp }, autenticado: true, timeoutMs: 20_000 }, { operation: 'abrirConversaAoVivo', resource: 'Assistente' })
  );

/** @param {string} id @param {string} [motivo] por que o app fechou (D-PROD-640) */
export const encerrarConversaAoVivo = (id, motivo) =>
  /** @type {any} */ (
    nativeRequest(`/assistente/realtime/sessao/${encodeURIComponent(id)}/encerrar`, { method: 'POST', body: motivo ? { motivo } : {}, autenticado: true, timeoutMs: 10_000 }, { operation: 'encerrarConversaAoVivo', resource: 'Assistente' })
  );

/**
 * D-PROD-759 — foto, PDF e planilha na conversa. `estado` diz se o clipe aparece para esta pessoa; `enviar` guarda o arquivo
 * (nada é lido nem pago aqui); `ler` lê os arquivos como UM documento; `remover` tira o que a pessoa mandou. Só online.
 * @returns {Promise<{ disponivel: boolean, max_arquivos: number, max_bytes: number }>}
 */
export const estadoDosDocumentos = () =>
  /** @type {any} */ (nativeRequest('/assistente/documentos/estado', { method: 'GET', autenticado: true, timeoutMs: 10_000 }, { operation: 'estadoDosDocumentos', resource: 'Assistente' }));

/** @param {{ empresa_id: string, nome: string, conteudo: string }} dados `conteudo` em base64 @returns {Promise<{ id: string, nome: string, forma: string, repetido: boolean }>} */
export const enviarDocumentoAoAssistente = (dados) =>
  /** @type {any} */ (nativeRequest('/assistente/documentos', { method: 'POST', body: { empresa_id: dados.empresa_id, nome: dados.nome, conteudo: dados.conteudo }, autenticado: true, timeoutMs: 90_000 }, { operation: 'enviarDocumento', resource: 'Assistente' }));

/** @param {{ empresa_id: string, documentos: string[] }} dados @param {{ signal?: AbortSignal }} [opcoes] @returns {Promise<any>} */
export const lerDocumentosNoAssistente = (dados, opcoes = {}) =>
  /** @type {any} */ (nativeRequest('/assistente/documentos/ler', { method: 'POST', body: { empresa_id: dados.empresa_id, documentos: dados.documentos }, autenticado: true, timeoutMs: 65_000, signal: opcoes.signal }, { operation: 'lerDocumento', resource: 'Assistente' }));

/** @param {{ empresa_id: string, id: string }} dados @returns {Promise<{ removido: boolean }>} */
export const removerDocumentoDoAssistente = (dados) =>
  /** @type {any} */ (nativeRequest(`/assistente/documentos/${encodeURIComponent(dados.id)}?${new URLSearchParams({ empresa_id: dados.empresa_id })}`, { method: 'DELETE', autenticado: true, timeoutMs: 20_000 }, { operation: 'removerDocumento', resource: 'Assistente' }));

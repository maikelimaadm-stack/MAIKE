/**
 * Porta nativa de LancamentoTarefa (P5.3, D-PROD-49).
 *
 * D-PROD-319 (Etapa 5a): o id da tarefa nova é gerado no aparelho (UUID) e é definitivo; repetir a criação
 * (resposta perdida, app fechado no meio) devolve a mesma tarefa em vez de criar outra.
 */

import { nativeRequest } from '../_core/nativeHttpClient.js';
import {
  createOfflineEntityAdapter,
  offlineStorageDisponivel,
} from '@/lib/offline/offlineEntityRuntime';
import { registrarLeiturasOffline } from '@/lib/offline/leiturasOffline';
import { ordemPorAtualizacao, registrarListaIncremental } from '@/lib/offline/sincronizacaoIncremental';
import { eIdDoAparelho } from '@/lib/offline/idDoAparelho';

const RESOURCE = 'LancamentoTarefa';
const CAMINHO = '/lancamentos-tarefa';

export const ENTIDADE_OFFLINE = 'LancamentoTarefa';

const ctx = (operation) => ({ operation, resource: RESOURCE });

const CAMPOS_DE_CRIACAO = Object.freeze([
  'empresa_id',
  'titulo',
  'descricao',
  'tipo',
  'tipo_tarefa_id',
  'solicitante',
  'data_pedido',
  'prioridade',
  'status',
  'data_prevista',
  // D-PROD-398: a hora do prazo ("HH:MM") e os vários responsáveis (ids dos usuários; o servidor põe os nomes).
  'hora_prevista',
  'data_inicio',
  'data_conclusao',
  'area_id',
  // Etapa 5 (D-PROD-412): a tarefa fica no grupo do pasto (`posicao_id`). `lote_id` só para o que a fila do aparelho
  // guardou antes da atualização (o servidor lê como o id do grupo).
  'lote_id',
  'posicao_id',
  'ponto_suplementacao_id',
  'coordenadas',
  'responsavel_id',
  'responsavel',
  'responsaveis_ids',
  'responsavel_geral',
  'observacoes',
  'observacoes_conclusao',
  'fotos',
  'anexos_urls',
]);

/**
 * D-PROD-319: o evento do histórico que a tela do mapa manda junto (Criação, Conclusão, Mudança de Status,
 * Registro…). O servidor grava o histórico na mesma transação; antes estes campos eram descartados aqui e o
 * histórico da tarefa feito pelo mapa nunca era gravado (o "Registro" mandava um corpo vazio e era recusado).
 */
const CAMPOS_DO_HISTORICO = Object.freeze(['historico_evento', 'historico_descricao', 'historico_data_evento']);

/**
 * D-PROD-398: a edição NÃO manda mais o `status` — o estado muda só pelas ações (`/acoes`, pelo motor de
 * sincronização). Antes, o formulário mandava a tarefa inteira com o status que a tela tinha; com uma ação ainda na
 * fila (ex.: "Iniciar" sem internet), o servidor convertia esse status numa ação e a ação da fila era recusada depois.
 */
const CAMPOS_DE_ATUALIZACAO = Object.freeze([
  ...CAMPOS_DE_CRIACAO.filter((campo) => campo !== 'empresa_id' && campo !== 'status'),
  ...CAMPOS_DO_HISTORICO,
  // D-PROD-335: as fotos que sobem depois (tiradas sem internet) são SOMADAS no servidor às que a tarefa já tem.
  'fotos_adicionar',
]);

/**
 * D-PROD-398: o app de antes mudava o estado pela edição, com um destes eventos. O que ele deixou guardado na fila do
 * celular (feito sem internet antes da atualização) ainda sobe com o `status`: o servidor converte em ação. A tela
 * nova nunca manda estes eventos com status.
 */
const EVENTOS_DE_STATUS_DO_APP_ANTIGO = Object.freeze(['Mudança de Status', 'Conclusão', 'Cancelamento']);

/** @param {Record<string, unknown>} dados */
const camposDaEdicao = (dados) =>
  EVENTOS_DE_STATUS_DO_APP_ANTIGO.includes(String(dados?.historico_evento ?? ''))
    ? [...CAMPOS_DE_ATUALIZACAO, 'status', 'versao_esperada']
    : [...CAMPOS_DE_ATUALIZACAO, 'versao_esperada'];

const valorDeEnvio = (valor) => {
  if (valor === undefined) return undefined;
  if (typeof valor === 'string' && valor.trim() === '') return null;
  return valor;
};

/** @param {Record<string, unknown>} dados @param {readonly string[]} permitidos */
export const corpoDeEnvio = (dados, permitidos) => {
  /** @type {Record<string, unknown>} */
  const corpo = {};
  for (const campo of permitidos) {
    if (!Object.prototype.hasOwnProperty.call(dados ?? {}, campo)) continue;
    const valor = valorDeEnvio(/** @type {Record<string, unknown>} */ (dados)[campo]);
    if (valor !== undefined) corpo[campo] = valor;
  }
  return corpo;
};

export const operacoesNativas = Object.freeze({
  list: () => nativeRequest(CAMINHO, { autenticado: true }, ctx('listLancamentos')),

  create: (dados) =>
    nativeRequest(
      CAMINHO,
      {
        method: 'POST',
        body: {
          ...corpoDeEnvio(dados, [...CAMPOS_DE_CRIACAO, ...CAMPOS_DO_HISTORICO]),
          ...(eIdDoAparelho(/** @type {any} */ (dados)?.id) ? { id: /** @type {any} */ (dados).id } : {}),
        },
        autenticado: true,
      },
      ctx('createLancamento')
    ),

  update: (id, dados) =>
    nativeRequest(
      `${CAMINHO}/${encodeURIComponent(id)}`,
      // D-PROD-344: a versão que a pessoa viu vai junto; o servidor confere na edição de campos.
      { method: 'PATCH', body: corpoDeEnvio(dados, camposDaEdicao(dados)), autenticado: true },
      ctx('updateLancamento')
    ),

  delete: (id) =>
    nativeRequest(
      `${CAMINHO}/${encodeURIComponent(id)}`,
      { method: 'DELETE', autenticado: true },
      ctx('deleteLancamento')
    ),
});

/** D-PROD-398: os únicos campos que o servidor aceita na ação (o corpo é fechado). */
export const CAMPOS_DA_ACAO = Object.freeze(['acao', 'data_evento', 'motivo', 'observacao', 'fotos_adicionar', 'versao_esperada']);
/** D-PROD-398: os únicos campos que o servidor aceita no comentário. */
export const CAMPOS_DO_COMENTARIO = Object.freeze(['id', 'texto', 'anexos']);
/** D-PROD-398: os únicos campos de cada anexo do comentário. */
export const CAMPOS_DO_ANEXO = Object.freeze(['tipo', 'url', 'nome', 'duracao_segundos', 'tamanho_bytes', 'mime']);

/** @param {Record<string, unknown>|null|undefined} dados @param {readonly string[]} campos */
const soOsCampos = (dados, campos) =>
  Object.fromEntries(campos.filter((k) => dados?.[k] !== undefined && dados?.[k] !== null).map((k) => [k, /** @type {any} */ (dados)[k]]));

/**
 * D-PROD-398 — ações, comentários e anexos da tarefa (servidor da D-PROD-392). Ficam AQUI porque o caminho
 * `/lancamentos-tarefa` vive só nesta porta (gate `lancamento-tarefa-native`); o envio pelo motor de sincronização
 * está em `tarefaAcoesNativePort.js`.
 */
export const operacoesDaTarefa = Object.freeze({
  /**
   * `POST /lancamentos-tarefa/:id/acoes` — idempotente pelo `operation_id`.
   * @param {string} id @param {Record<string, unknown>} dados @param {string} operationId
   */
  acao: (id, dados, operationId) =>
    nativeRequest(
      `${CAMINHO}/${encodeURIComponent(id)}/acoes`,
      { method: 'POST', body: { ...soOsCampos(dados, CAMPOS_DA_ACAO), operation_id: operationId }, autenticado: true },
      ctx('acaoTarefa')
    ),

  /**
   * `GET /lancamentos-tarefa/:id/comentarios` — a resposta fica guardada no aparelho (o `nativeRequest` guarda toda
   * leitura) e volta sem internet.
   * @param {string} id
   */
  listarComentarios: (id) =>
    nativeRequest(`${CAMINHO}/${encodeURIComponent(id)}/comentarios`, { autenticado: true }, ctx('listarComentariosTarefa')),

  /**
   * `POST /lancamentos-tarefa/:id/comentarios` — idempotente pelo `operation_id`; o `id` do comentário vem do aparelho.
   * @param {string} id @param {Record<string, any>} dados @param {string} operationId
   */
  comentar: (id, dados, operationId) => {
    const corpo = soOsCampos(dados, CAMPOS_DO_COMENTARIO);
    if (Array.isArray(corpo.anexos)) corpo.anexos = corpo.anexos.map((a) => soOsCampos(a, CAMPOS_DO_ANEXO));
    return nativeRequest(
      `${CAMINHO}/${encodeURIComponent(id)}/comentarios`,
      { method: 'POST', body: { ...corpo, operation_id: operationId }, autenticado: true },
      ctx('comentarTarefa')
    );
  },

  /** `DELETE /lancamentos-tarefa/:id/anexos/:anexoId` (só com internet). @param {string} id @param {string} anexoId */
  excluirAnexo: (id, anexoId) =>
    nativeRequest(
      `${CAMINHO}/${encodeURIComponent(id)}/anexos/${encodeURIComponent(anexoId)}`,
      { method: 'DELETE', autenticado: true },
      ctx('excluirAnexoTarefa')
    ),
});

export const lancamentoTarefaPort = createOfflineEntityAdapter({
  entityName: ENTIDADE_OFFLINE,
  operations: operacoesNativas,
  enabled: offlineStorageDisponivel(),
  tenantScoped: true,
  idDoAparelho: true,
  // D-PROD-387: cada evento do histórico feito sem internet vira o seu registro no servidor
  campoDoEvento: 'historico_evento',
});

// D-PROD-294: leituras que as telas deste módulo fazem ao abrir — baixadas antes
// de o app abrir pela primeira vez (o caminho fica aqui, na porta do módulo).
registrarLeiturasOffline([
  '/lancamentos-tarefa',
]);

// D-PROD-345: a lista inteira (sem filtros) sincroniza só o que mudou desde a última vez. Antes vinha inteira a cada
// baixa, com as fotos dentro de cada tarefa.
registrarListaIncremental(CAMINHO, { mudancas: `${CAMINHO}/mudancas`, ordem: ordemPorAtualizacao });

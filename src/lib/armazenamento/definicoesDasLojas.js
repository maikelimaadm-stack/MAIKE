/**
 * SQLite no app — etapa 1: as "lojas" que o app guarda no aparelho.
 *
 * Cópia fiel das lojas que os três bancos do IndexedDB criam hoje (nome, chave, autoincremento e
 * índices). No SQLite tudo vai para a tabela genérica `registros`, separada por banco e loja, com as
 * mesmas chaves (a fila do motor tem tabela própria, `fila_envio`). Um teste confere esta lista contra o
 * que o IndexedDB cria de verdade, para as duas não se separarem.
 *
 * Etapa 1c: as lojas que são só cópia do servidor (`eLojaDeCopia`) ficam no IndexedDB também no app e
 * nunca vão para o SQLite.
 *
 * Índice: nome → campo do registro (aqui o nome é sempre igual ao campo).
 */

export const BANCO_PRINCIPAL = 'pesagens_offline_db';
export const BANCO_FILA = 'maike_fila_envio';
export const BANCO_RESPOSTAS = 'maike_respostas_offline';

/** Os bancos do IndexedDB com o que só existe no aparelho (o das respostas é só cópia do servidor). */
export const BANCOS_COM_FILAS = [BANCO_PRINCIPAL, BANCO_FILA];

/** A loja das cópias das listas do mapa e dos cadastros (só cópia do servidor). */
export const LOJA_DAS_COPIAS_DAS_LISTAS = 'entity_cache';

/**
 * Etapa 1c: a loja é SÓ cópia de leitura do servidor (re-baixável)? Essas ficam no IndexedDB também no app — a tela as
 * lê sem passar pela ponte do app — e nunca vão para o SQLite: as respostas guardadas (o banco inteiro) e as cópias das
 * listas. O resto (filas, pendências, fotos e as lojas antigas do banco principal) fica no SQLite no app.
 * @param {string} banco @param {string} loja
 */
export const eLojaDeCopia = (banco, loja) => banco === BANCO_RESPOSTAS || (banco === BANCO_PRINCIPAL && loja === LOJA_DAS_COPIAS_DAS_LISTAS);

/** Lojas do banco principal que só existem no aparelho (filas, pendências, fotos): nunca podem se perder. */
export const LOJAS_SO_NO_APARELHO = new Set([
  'pending_pesagens',
  'pending_apartacoes',
  'pending_lotes',
  'pending_sanidade',
  'pending_updates',
  'sync_queue',
  'entity_queue',
  'pending_tarefas',
  'pending_tarefa_images',
]);

/**
 * @typedef {{keyPath: string, autoIncrement: boolean, indices: Record<string, string>}} DefinicaoDeLoja
 */

/** @param {string} keyPath @param {boolean} autoIncrement @param {string[]} campos @returns {DefinicaoDeLoja} */
const loja = (keyPath, autoIncrement, campos) => ({
  keyPath,
  autoIncrement,
  indices: Object.fromEntries(campos.map((c) => [c, c])),
});

/** @type {Record<string, Record<string, DefinicaoDeLoja>>} */
export const DEFINICOES_DAS_LOJAS = {
  [BANCO_PRINCIPAL]: {
    pesagens_individuais: loja('id', false, ['empresa_id', 'data_pesagem']),
    apartacoes: loja('id', false, ['empresa_id']),
    lotes_apartacao: loja('id', false, ['empresa_id', 'apartacao_id']),
    embarques: loja('id', false, ['empresa_id']),
    documentos_embarque: loja('id', false, ['empresa_id', 'embarque_id']),
    pending_pesagens: loja('_offlineId', true, ['empresa_id', 'data_pesagem']),
    pending_apartacoes: loja('_offlineId', true, ['empresa_id', 'action']),
    pending_lotes: loja('_offlineId', true, ['empresa_id', 'action']),
    pending_sanidade: loja('_offlineId', true, ['empresa_id', 'data_aplicacao']),
    pending_updates: loja('_offlineId', true, ['entity', 'entity_id']),
    sync_queue: loja('id', true, ['type', 'timestamp']),
    entity_cache: loja('cache_key', false, ['entity_name', 'empresa_id']),
    entity_queue: loja('id', true, ['entity_name', 'empresa_id', 'operation', 'created_at']),
    pending_tarefas: loja('_offlineId', true, ['empresa_id', '_action']),
    pending_tarefa_images: loja('_imgId', true, ['tarefa_offline_id']),
  },
  [BANCO_FILA]: {
    itens: loja('id', false, ['cliente_id']),
  },
  [BANCO_RESPOSTAS]: {
    respostas: loja('chave', false, ['tenant', 'em']),
  },
};

/**
 * Definição da loja, ou erro como o do IndexedDB para loja que não existe.
 * @param {string} banco @param {string} nome @returns {DefinicaoDeLoja}
 */
export const definicaoDaLoja = (banco, nome) => {
  const definicao = DEFINICOES_DAS_LOJAS[banco]?.[nome];
  if (!definicao) {
    const erro = new Error(`loja "${nome}" não existe no banco "${banco}"`);
    erro.name = 'NotFoundError';
    throw erro;
  }
  return definicao;
};

/**
 * Política de cache offline do mapa (P1.2).
 *
 * Antes, `src/components/offline/mapaOfflineCache.jsx` misturava IndexedDB,
 * política de refresh, deduplicação, cooldown **e** acesso direto à Base44.
 * A cadeia da P1.1 não permite isso. A separação agora é:
 *
 * ```
 * UI/hook → mapaCacheService → APIs explícitas de módulo
 *                            → IndexedDB (provider-agnostic)
 * ```
 *
 * Este arquivo conhece política. Não conhece provider: os dados vêm por
 * `@/apis/*`, e o armazenamento por `IndexedDBManager`, que nunca falou Base44.
 *
 * Semântica preservada da versão anterior, com teste para cada item:
 * chave por empresa (`__GLOBAL__` sem empresa), stale-while-revalidate, leitura offline,
 * deduplicação de request em andamento, `MIN_REFRESH_INTERVAL_MS`, cooldown,
 * `force: true`, limpeza do mapa de promises em `finally`.
 */

import { ehMovimentoAtivo } from '@/domain/lotes/situacaoMovimento';
import { comManejosDoRebanhoAguardando } from '@/services/rebanhoAguardandoEnvioService';
import {
  getEntityCacheItems,
  getEntityCacheRecord,
  getEntitySyncQueue,
  setEntityCacheItems,
  deleteEntityCacheRecord,
} from '@/components/offline/IndexedDBManager';
import { getOfflineTenant } from '@/lib/offline/offlineTenant';
import { hasApiErrorCode, isApiError, API_ERROR_CODES } from '@/apis/_core/ApiError';
import { contadorDeCopiasDoAparelho } from '@/lib/offline/copiasDoAparelho';
import {
  listAreas,
  listPontos,
  listPontosSuplementacao,
  listLinhas,
  listIcones,
} from '@/apis/mapa';
import {
  listarPosicoesRebanhoServidor,
  listMovimentacoes,
  listSuplementacaoEventos,
  listSuplementacaoLotes,
  listCategoriasManejo,
} from '@/apis/lotes';
import { listLotesNota, listMovimentacoes as listMovimentacoesEstoque, listProdutos } from '@/apis/estoque';
import { listLancamentosDoServidor, listHistorico, comAcoesDoAparelho } from '@/apis/tarefas';
import { listPermissoes } from '@/apis/session';
import { listLeiturasCocho } from '@/apis/leituras-cocho';
import { leiturasAguardandoEnvio } from '@/services/leituraCochoService';
import { comEstoqueAguardandoEnvio } from '@/services/estoqueAguardandoEnvioService';
import { comLancamentosAguardandoEnvio } from '@/services/lancamentoCochoAguardandoService';
import { comTransferenciasCanceladasAguardando } from '@/services/cancelamentosAguardandoService';
import { comMovimentacoesDoAparelho } from '@/services/historicoAguardandoEnvioService';
import { listMedicoesForragem, listDescansoPastos, listOcupacaoPastos } from '@/apis/medicoes-forragem';
import { listEstacoes } from '@/apis/estacoes';
import { listarItensDaFilaDeEntidades } from '@/lib/offline/offlineEntityRuntime';
import { marcarTempoDeAbertura } from '@/lib/app/temposDeAbertura';
import { armazenamentoJaDecidido, armazenamentoPronto } from '@/lib/armazenamento/armazenamentoPronto';
import { haAlgoNaFilaDoAparelho } from '@/lib/offline/sincronizacao/motorDeSincronizacao';
import {
  listAplicacoesMedicamento,
  listEventosSanitarios,
  listManejosTecnicos,
} from '@/apis/rebanho';
import { EVENTO_SERVIDOR_DE_VOLTA } from '@/lib/app/servidorDeVolta';

export const MIN_REFRESH_INTERVAL_MS = 60000;
export const RATE_LIMIT_COOLDOWN_MS = 120000;
export const GLOBAL_EMPRESA_KEY = '__GLOBAL__';
/** Marca o dono "tenant" na chave — o mesmo prefixo do runtime offline (P4.1-R1). */
const TENANT_PREFIXO = 'cli:';

const refreshPromises = new Map();
/**
 * Leitura FORÇADA em andamento, por dono. Separada da comum: a forçada vem
 * depois de uma gravação (manejo, cadastro) e não pode reaproveitar uma leitura
 * comum que saiu ANTES da gravação, senão devolve o dado velho e ainda marca
 * `lastRefreshAt`, travando a cópia velha por 60 s.
 */
const refreshForcados = new Map();
/**
 * D-PROD-307: a forçada que vai SAIR depois da que está em andamento. Uma forçada
 * nova nunca reaproveita a que já saiu (ela pode ter saído antes da gravação que
 * motivou a nova); as que chegam enquanto a anterior roda se juntam numa só.
 */
const proximosForcados = new Map();
const lastRefreshAt = new Map();
const rateLimitedUntil = new Map();

/**
 * @param {any[]} items
 * @param {string} empresaId
 * @returns {any[]}
 */
const daEmpresa = (items, empresaId) => items.filter((item) => item.empresa_id === empresaId);

/**
 * Capacidades do cache. Cada uma é uma função explícita — nada de
 * `entities[nome]`, nada de nome de entidade aberto (QLT-P12-03).
 */
const CAPACIDADES = {
  areas: async (empresaId) => daEmpresa(await listAreas(), empresaId).filter((a) => a.ativo !== false),
  pontos: async (empresaId) => daEmpresa(await listPontos(), empresaId).filter((p) => p.ativo !== false),
  pontosSuplementacao: async (empresaId) =>
    daEmpresa(await listPontosSuplementacao(), empresaId).filter((p) => p.status === 'Ativo'),
  linhas: async (empresaId) => daEmpresa(await listLinhas(), empresaId).filter((l) => l.ativo !== false),
  // R2E-P1 (D-PROD-107) e etapa 3C (D-PROD-413): o mapa mostra as POSIÇÕES (grupos com saldo por pasto); a entrada
  // é só o cadastro. Toda fazenda está no ledger: não há mais leitura do saldo no cadastro de entradas. Erro na
  // consulta propaga.
  lotes: async (empresaId) => {
    const ledger = /** @type {{ativo?: boolean, itens?: any[]}} */ (await listarPosicoesRebanhoServidor(empresaId));
    return ledger?.ativo ? ledger.itens || [] : [];
  },
  icones: async () => (await listIcones()).filter((i) => i.ativo !== false),
  // D-PROD-191: o ícone do lote vem do código pela faixa de idade da Categoria de
  // Manejo; ela fica no cache para o ícone sair certo também sem rede. Inclui as
  // inativas: uma posição antiga pode apontar para uma delas.
  categoriasManejo: async (empresaId) => daEmpresa(await listCategoriasManejo(), empresaId),
  eventosSuplementacao: async (empresaId) => daEmpresa(await listSuplementacaoEventos(), empresaId),
  // D-PROD-205: leituras de cocho (escore, estrutura e a sobra) — o farol do cocho no mapa, também sem rede.
  leiturasCocho: async (empresaId) => daEmpresa(await listLeiturasCocho(), empresaId),
  // D-PROD-219: medições de forragem dos pastos (régua, no olho, amostra de MS), também sem rede.
  medicoesForragem: async (empresaId) => daEmpresa(await listMedicoesForragem(), empresaId),
  // D-PROD-223: por pasto, lote dentro agora e o dia da última saída (ledger), para o farol estimado.
  // Sem fazenda não há o que pedir: lista vazia.
  descansoPastos: async (empresaId) => (empresaId ? listDescansoPastos(empresaId) : []),
  // D-PROD-458: o gado de cada pasto dia a dia (por grupo), para o crescimento entre medições e a massa de hoje.
  ocupacaoPastos: async (empresaId) => (empresaId ? listOcupacaoPastos(empresaId) : []),
  // D-PROD-490: as estações da fazenda são a situação do capim marcada (verde, mais ou menos, seco), também sem rede.
  estacoes: async (empresaId) => (empresaId ? listEstacoes(empresaId) : []),
  estoqueLotes: async (empresaId) =>
    daEmpresa(await listLotesNota(), empresaId).filter((item) => item.status === 'Disponivel'),
  // Etapa 1b do SQLite (achado 3.3): a cópia guarda a lista CRUA do servidor; as ações que esperam envio entram só na
  // visão (`comTarefasDaFila`). O filtro "aberta no mapa" também fica para a visão: uma ação feita no aparelho
  // (Reabrir) pode trazer de volta ao mapa uma tarefa que o servidor ainda diz concluída.
  tarefas: async (empresaId) => daEmpresa(await listLancamentosDoServidor(), empresaId),
  // Cancelado (R2A) não tem efeito atual: fora do cache que alimenta mapa e lotes.
  movimentacoes: async (empresaId) => daEmpresa(await listMovimentacoes(), empresaId).filter(ehMovimentoAtivo),
  // Histórico (R2A-R1, P1-B): ativos E cancelados, com situação, motivo e autor.
  // É cópia parcial do que o servidor tinha no último refresh — não é histórico completo.
  movimentacoesHistorico: async (empresaId) => daEmpresa(await listMovimentacoes(), empresaId),
  permissoes: async () => listPermissoes(),
  historicoTarefa: async (empresaId) => daEmpresa(await listHistorico(), empresaId),
  suplementacaoLote: async (empresaId) => daEmpresa(await listSuplementacaoLotes(), empresaId),
  aplicacaoMedicamento: async (empresaId) => daEmpresa(await listAplicacoesMedicamento(), empresaId),
  eventoSanitario: async (empresaId) => daEmpresa(await listEventosSanitarios(), empresaId),
  manejoTecnico: async (empresaId) => daEmpresa(await listManejosTecnicos(), empresaId),
  movimentacaoEstoque: async (empresaId) => daEmpresa(await listMovimentacoesEstoque(), empresaId),
  /**
   * `produtos` faltava no registro anterior enquanto `MapaGeral` pedia a query.
   * O resultado era uma lista sempre vazia, em silêncio (seção 11.4).
   *
   * Inclui os INATIVOS (D-PROD-178): o mapa usa o cadastro para saber a
   * unidade dos lotes de estoque do depósito, e um lote em litros continua em
   * litros quando o produto é desativado (P-11). Só com os ativos, o marcador
   * somava esse litro no kg enquanto o detalhe do depósito (cadastro inteiro)
   * não somava. Quem precisa só dos ativos filtra na hora de usar.
   */
  produtos: async (empresaId) => daEmpresa(await listProdutos(), empresaId),
};

export const CACHE_KEYS = Object.keys(CAPACIDADES);

/**
 * Chaves cujo dado é do TENANT, não de uma empresa (D-PROD-137, GET-06).
 *
 * Antes eram "globais": `mapa_icones::__GLOBAL__`, sem dono, e o logout não as
 * apagava. Mas `ConfiguracaoIcone` e `Permissao` têm `cliente_id` no servidor:
 * no mesmo aparelho, a fazenda B abria o mapa com os ícones da fazenda A. O
 * catálogo global PUBLICADO (`@/apis/catalogoGlobal`) não passa por aqui.
 */
const CHAVES_DO_TENANT = new Set(['icones', 'permissoes']);

export const isChaveDoTenant = (cacheKey) => CHAVES_DO_TENANT.has(cacheKey);
export const temCapacidade = (cacheKey) => Object.prototype.hasOwnProperty.call(CAPACIDADES, cacheKey);

const chaveDeArmazenamento = (cacheKey) => `mapa_${cacheKey}`;

/**
 * Dono do registro no cache: a empresa (`__GLOBAL__` sem empresa) ou, para dado
 * do tenant, o tenant da sessão nativa — a empresa recebida é ignorada, quem
 * decide é a política, não a tela. `null` = dado do tenant sem tenant conhecido:
 * nada é lido nem gravado (falha fechada; a rede tira o tenant do token).
 *
 * @param {string} cacheKey
 * @param {string|null|undefined} empresaId
 * @returns {string|null}
 */
const donoDoCache = (cacheKey, empresaId) => {
  if (!isChaveDoTenant(cacheKey)) return empresaId || GLOBAL_EMPRESA_KEY;
  const tenant = getOfflineTenant();
  return tenant ? `${TENANT_PREFIXO}${tenant}` : null;
};

/**
 * D-PROD-296/298 — o que foi feito sem internet e espera envio, aplicado NA
 * LEITURA (nunca gravado no cache). O cache guarda só o que o servidor
 * respondeu; assim, excluir da fila um registro (ou um cancelamento) que ainda
 * não subiu desfaz o efeito na tela, sem sobrar nada gravado. Marcas
 * `aguardando:…` antigas que uma tela tenha gravado são trocadas pelas da fila.
 */
const SEM_MARCAS = (/** @type {any[]} */ itens) =>
  (Array.isArray(itens) ? itens : []).filter((i) => !String(i?.id ?? '').startsWith('aguardando:'));
/** A tarefa entra no mapa: tem ponto e está aberta. @param {any} t */
// D-PROD-398: a Pausada continua aberta (parou, mas não terminou).
const tarefaAbertaNoMapa = (t) =>
  Boolean(t?.coordenadas) && (t.status === 'Pendente' || t.status === 'Em Andamento' || t.status === 'Pausada');

/**
 * D-PROD-330 — as tarefas feitas ou mudadas SEM internet aparecem no mapa já (antes só na lista): a cópia do mapa
 * é a do servidor, e a criação/alteração/exclusão que espera envio fica na fila de cadastros. Aplica a fila, na
 * ordem, por cima da cópia, casando pelo id (nem buraco, nem em dobro): criação entra (com `_isOffline`),
 * alteração mistura, exclusão tira. O recusado pelo servidor não entra.
 * @param {any[]} itens @param {string|null} empresaId
 */
const comTarefasDaFila = async (itens, empresaId) =>
  // D-PROD-398: depois da fila de cadastros, as AÇÕES feitas sem internet (Iniciar, Concluir…) mudam o estado já,
  // também na cópia de 60 s do mapa (a tarefa concluída sai do mapa na hora).
  (await comAcoesDoAparelho(await comFilaDaEntidade('LancamentoTarefa', itens, empresaId, { status: 'Pendente' }, () => true))).filter(
    tarefaAbertaNoMapa
  );

/**
 * D-PROD-330/343 — aplica a fila de cadastros de UMA entidade por cima da cópia do mapa, na ordem, casando pelo id.
 * `aoCriar`: o que o servidor põe sozinho na criação (a do app não leva). `noMapa`: o filtro da capacidade.
 * @param {string} entidade @param {any[]} itens @param {string|null} empresaId
 * @param {Record<string, unknown>} aoCriar @param {(r: any) => boolean} noMapa
 */
const comFilaDaEntidade = async (entidade, itens, empresaId, aoCriar, noMapa) => {
  // D-PROD-337: só a fila desta fazenda. A edição não leva `empresa_id` nos dados: antes, o registro da fazenda A
  // editado sem internet aparecia no mapa da fazenda B.
  const daFazenda = (/** @type {any} */ f) => !empresaId || !f.empresaId || f.empresaId === empresaId;
  const fila = (await listarItensDaFilaDeEntidades()).filter((f) => f.entidade === entidade && f.situacao === 'aguardando' && daFazenda(f));
  if (!fila.length) return itens;
  /** @type {Map<string, any>} */
  const porId = new Map(itens.map((t) => [String(t?.id), t]));
  for (const f of fila) {
    const id = f.registroId ?? (f.dados && typeof f.dados.id === 'string' ? f.dados.id : null);
    if (!id) continue;
    if (f.operacao === 'delete') porId.delete(id);
    else if (f.operacao === 'create') porId.set(id, { ...aoCriar, ...(porId.get(id) ?? {}), ...f.dados, id, _isOffline: true });
    else if (f.operacao === 'update' && porId.has(id)) porId.set(id, { ...porId.get(id), ...f.dados, id, _isOffline: true });
    else if (f.operacao === 'update' && f.dados?.coordenadas) porId.set(id, { ...f.dados, id, _isOffline: true });
  }
  return [...porId.values()].filter((t) => (!empresaId || !t.empresa_id || t.empresa_id === empresaId) && noMapa(t));
};

const ativoNoMapa = (/** @type {any} */ r) => r?.ativo !== false;

/**
 * D-PROD-387 — os eventos do histórico das tarefas feitos SEM internet aparecem já nos detalhes e no histórico da
 * tarefa (antes só depois de enviados: a tarefa criada sem internet mostrava "Nenhum evento registrado"). Cada
 * gravação da tarefa na fila que leva um evento vira um evento "esperando envio" (`_isOffline`), por cima dos do
 * servidor. Depois do envio, o do servidor entra no lugar dele (o item sai da fila).
 * @param {any[]} itens @param {string|null} empresaId
 */
const comEventosDaFila = async (itens, empresaId) => [
  ...eventosDeTarefaNaFila(await listarItensDaFilaDeEntidades(), empresaId),
  ...SEM_MARCAS(itens),
];

/**
 * D-PROD-387 — os eventos do histórico que esperam envio, a partir dos itens da fila de cadastros (puro).
 * @param {any[]} itensDaFila o que `listarItensDaFilaDeEntidades` devolve @param {string|null} empresaId
 */
export const eventosDeTarefaNaFila = (itensDaFila, empresaId) => {
  const daFazenda = (/** @type {any} */ f) => !empresaId || !f.empresaId || f.empresaId === empresaId;
  const fila = (Array.isArray(itensDaFila) ? itensDaFila : []).filter(
    (f) => f.entidade === 'LancamentoTarefa' && f.situacao === 'aguardando' && f.dados?.historico_evento && daFazenda(f)
  );
  return fila.map((f) => ({
    id: `aguardando:${f.id}`,
    tarefa_id: f.registroId ?? (typeof f.dados?.id === 'string' ? f.dados.id : null),
    evento: f.dados?.historico_evento,
    descricao: f.dados?.historico_descricao ?? null,
    data_evento: f.dados?.historico_data_evento ?? f.criado_em,
    status: f.dados?.status ?? null,
    empresa_id: f.empresaId ?? empresaId ?? null,
    _isOffline: true,
  }));
};

/** @type {Record<string, (itens: any[], empresaId: string|null) => Promise<any[]>>} */
const VISAO_DO_QUE_ESPERA_ENVIO = {
  tarefas: (itens, empresaId) => comTarefasDaFila(itens, empresaId),
  historicoTarefa: (itens, empresaId) => comEventosDaFila(itens, empresaId),
  // D-PROD-343: o cocho, o depósito, a área, o ponto e a linha feitos ou mudados SEM internet aparecem no mapa já
  // (antes só no cadastro: no pasto, o cocho novo não podia ser tocado para lançar a leitura).
  pontosSuplementacao: (itens, empresaId) =>
    comFilaDaEntidade('PontoSuplementacao', itens, empresaId, { status: 'Ativo' }, (p) => p?.status === 'Ativo'),
  areas: (itens, empresaId) => comFilaDaEntidade('AreaPastagem', itens, empresaId, { ativo: true }, ativoNoMapa),
  pontos: (itens, empresaId) => comFilaDaEntidade('PontoReferencia', itens, empresaId, { ativo: true }, ativoNoMapa),
  linhas: (itens, empresaId) => comFilaDaEntidade('LinhaGeografica', itens, empresaId, { ativo: true }, ativoNoMapa),
  // D-PROD-429: os manejos do rebanho feitos SEM internet (mover, morte, abate, nascimento, pesagem, mudança de
  // categoria, identificador) já contam no mapa, no resumo e nos formulários.
  lotes: (itens, empresaId) => comManejosDoRebanhoAguardando(itens, empresaId),
  leiturasCocho: async (itens, empresaId) => [...(await leiturasAguardandoEnvio(empresaId)), ...SEM_MARCAS(itens)],
  eventosSuplementacao: (itens, empresaId) => comLancamentosAguardandoEnvio(SEM_MARCAS(itens), empresaId),
  estoqueLotes: async (itens, empresaId) =>
    (await comEstoqueAguardandoEnvio(SEM_MARCAS(itens))).filter((l) => !empresaId || l.empresa_id === empresaId),
  // D-PROD-301: o que espera envio também aparece no histórico do depósito.
  movimentacaoEstoque: async (itens, empresaId) =>
    // D-PROD-318: casa pelo id o que o aparelho sabe com a lista do servidor (nem buraco, nem em dobro).
    comTransferenciasCanceladasAguardando(await comMovimentacoesDoAparelho(SEM_MARCAS(itens), empresaId)),
};

/**
 * A abertura do app mostrou as cópias sem as filas (o banco ainda abria). Quando ele responde: se há algo esperando
 * envio, o mapa reaplica as cópias com a visão das filas (sem ir ao servidor); se não há, nada muda na tela.
 * Uma vez só por abertura.
 */
let reaplicacaoMarcada = false;
const reaplicarQuandoAsFilasChegarem = () => {
  if (reaplicacaoMarcada) return;
  reaplicacaoMarcada = true;
  void armazenamentoPronto()
    .then(async () => {
      // sem filtro de sessão: nesta hora a sessão pode ainda não estar montada; reaplicar à toa só relê a cópia
      const [antiga, doMotor] = await Promise.all([getEntitySyncQueue().catch(() => []), haAlgoNaFilaDoAparelho().catch(() => false)]);
      if ((antiga.length || doMotor) && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('atualizar-mapa', { detail: { jaBuscado: true } }));
      }
    })
    .catch(() => {});
};

/**
 * @param {string} cacheKey
 * @param {any[]} itens
 * @param {string|null|undefined} empresaId
 */
const comOQueEsperaEnvio = async (cacheKey, itens, empresaId) => {
  const visao = VISAO_DO_QUE_ESPERA_ENVIO[cacheKey];
  if (!visao) return itens;
  // O banco do aparelho (as filas) ainda está abrindo: a tela NÃO espera por ele para mostrar a cópia. Mostra a cópia
  // já e, quando o banco responder, reaplica só se houver algo esperando envio (ver `reaplicarQuandoAsFilasChegarem`).
  if (armazenamentoJaDecidido() === null) {
    reaplicarQuandoAsFilasChegarem();
    const lista = SEM_MARCAS(itens);
    return cacheKey === 'tarefas' ? lista.filter(tarefaAbertaNoMapa) : lista;
  }
  try {
    return await visao(Array.isArray(itens) ? itens : [], empresaId ?? null);
  } catch {
    return itens;
  }
};

/**
 * A cópia guardada de uma lista, ou `[]`. Nunca lança: erro ao ler a cópia (o banco do aparelho falhou) é o mesmo que
 * não ter cópia — quem chama segue para a rede em vez de derrubar a tela (etapa 1b do SQLite).
 * @param {string} storageKey @param {string} dono
 */
const lerCopia = async (storageKey, dono) => {
  try {
    const itens = await getEntityCacheItems(storageKey, dono);
    return Array.isArray(itens) ? itens : [];
  } catch (erro) {
    console.warn('[mapa-cache] a cópia do aparelho não abriu; segue sem ela', { cacheKey: storageKey, codigo: /** @type {any} */ (erro)?.name ?? 'ERRO' });
    return [];
  }
};

/** Camadas cuja primeira leitura da cópia entra nos tempos de abertura (canal de teste). O "0" no fim = cópia vazia. */
const PASSOS_MEDIDOS = Object.freeze({ areas: 'pastos', lotes: 'lotes' });

/** Leitura pura do cache, sem rede (com a visão do que espera envio). Sem cópia (ou erro ao lê-la): `[]`. */
export const getMapaCachedData = async (cacheKey, empresaId) => {
  const dono = donoDoCache(cacheKey, empresaId);
  if (!dono) return [];
  marcarTempoDeAbertura('pede');
  const lista = await comOQueEsperaEnvio(cacheKey, await lerCopia(chaveDeArmazenamento(cacheKey), dono), empresaId);
  if (PASSOS_MEDIDOS[cacheKey]) marcarTempoDeAbertura(`${PASSOS_MEDIDOS[cacheKey]}${lista.length ? '' : '0'}`);
  return lista;
};

/**
 * Cache + quando foi gravado. Para a tela dizer "dados salvos em …" em vez de
 * apresentar cache como se fosse a resposta do servidor (D-PROD-94).
 *
 * @returns {Promise<{ items: any[], atualizadoEm: string|null }>}
 */
export const getMapaCacheSnapshot = async (cacheKey, empresaId) => {
  const dono = donoDoCache(cacheKey, empresaId);
  const registro = dono ? await getEntityCacheRecord(chaveDeArmazenamento(cacheKey), dono).catch(() => null) : null;
  return {
    items: await comOQueEsperaEnvio(cacheKey, Array.isArray(registro?.items) ? registro.items : [], empresaId),
    atualizadoEm: typeof registro?.updated_at === 'string' ? registro.updated_at : null,
  };
};

/**
 * O erro merece cooldown?
 *
 * Antes: `String(error.message).includes('rate limit exceeded')`. Decidir por
 * substring de mensagem do SDK é frágil e vaza texto cru para a lógica. Agora a
 * decisão é por **código estável** (QLT-P12-07).
 */
const mereceCooldown = (erro) =>
  hasApiErrorCode(erro, API_ERROR_CODES.PROVIDER_UNAVAILABLE) ||
  (isApiError(erro) && erro.retryable === true);

// D-PROD-307: a espera depois de uma queda (até 2 min sem buscar) acaba quando a internet
// volta — antes, depois de um trecho de sinal fraco, as leituras seguiam no cache mesmo
// com o sinal bom.
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => rateLimitedUntil.clear());
  // D-PROD-426: o mesmo quando o servidor volta a responder sem o aviso `online` (ver `servidorDeVolta.js`).
  window.addEventListener(EVENTO_SERVIDOR_DE_VOLTA, () => rateLimitedUntil.clear());
}

/**
 * Atualiza uma entrada do cache respeitando política.
 *
 * @param {string} cacheKey
 * @param {string|null} empresaId
 * @param {{force?: boolean}} [options]
 * @returns {Promise<Array<object>>}
 */
export const refreshMapaCacheEntry = async (cacheKey, empresaId, options = {}) => {
  const r = await refreshMapaCacheEntryDetalhado(cacheKey, empresaId, options);
  if (cacheKey === 'areas') marcarTempoDeAbertura(r.origem === 'cache' ? 'servidor?' : 'servidor');
  return r.dados;
};

/**
 * Igual a `refreshMapaCacheEntryDetalhado`, com a visão do que espera envio
 * nos dados devolvidos (o cache continua só com o que o servidor respondeu).
 * @param {string} cacheKey
 * @param {string|null} empresaId
 * @param {{force?: boolean}} [options]
 */
const refreshComVisao = async (cacheKey, empresaId, options) => {
  const r = await refreshMapaCacheEntryCru(cacheKey, empresaId, options);
  return { ...r, dados: await comOQueEsperaEnvio(cacheKey, r.dados, empresaId) };
};

/** @typedef {{ dados: Array<object>, origem: 'rede'|'cache', erro: string|null }} ResultadoLeituraMapa */

/**
 * Igual a `refreshMapaCacheEntry`, mas diz DE ONDE veio o dado (D-PROD-250):
 * `origem: 'rede'` só quando o servidor respondeu e a resposta foi gravada;
 * `'cache'` quando voltou a cópia do aparelho (intervalo de 60 s, cooldown,
 * falha de rede ou troca de sessão no meio da leitura), com `erro` (código
 * estável) quando houve falha. Quem precisa SABER se releu do servidor (depois
 * de um manejo) usa esta.
 *
 * @param {string} cacheKey
 * @param {string|null} empresaId
 * @param {{force?: boolean}} [options]
 * @returns {Promise<ResultadoLeituraMapa>}
 */
export const refreshMapaCacheEntryDetalhado = (cacheKey, empresaId, options = {}) => refreshComVisao(cacheKey, empresaId, options);

/**
 * @param {string} cacheKey
 * @param {string|null} empresaId
 * @param {{force?: boolean}} [options]
 * @returns {Promise<ResultadoLeituraMapa>}
 */
const refreshMapaCacheEntryCru = async (cacheKey, empresaId, options = {}) => {
  if (!temCapacidade(cacheKey)) return { dados: [], origem: 'cache', erro: 'SEM_CAPACIDADE' };

  const dono = donoDoCache(cacheKey, empresaId);
  // Dado do tenant sem tenant conhecido: só rede, sem cache e sem política em
  // memória — as duas são por dono, e aqui não há dono.
  if (!dono) {
    try {
      return { dados: await CAPACIDADES[cacheKey](empresaId), origem: 'rede', erro: null };
    } catch (erro) {
      return { dados: [], origem: 'cache', erro: isApiError(erro) ? erro.code : API_ERROR_CODES.OPERATION_FAILED };
    }
  }
  // Política (dedupe, intervalo, cooldown) também por dono: `icones:__GLOBAL__`
  // fazia o refresh da fazenda B, em menos de 60 s, devolver o cache da A.
  const requestKey = `${cacheKey}:${dono}`;
  const storageKey = chaveDeArmazenamento(cacheKey);
  const agora = Date.now();
  const force = options.force === true;

  // Deduplicação: leitura comum espera a que estiver em andamento (comum ou
  // forçada). A forçada só se junta a outra forçada; se houver uma comum no
  // meio, espera ela terminar e busca de novo (a comum pode ter saído antes da
  // gravação que motivou a forçada).
  if (force && proximosForcados.has(requestKey)) return proximosForcados.get(requestKey);
  if (!force && refreshPromises.has(requestKey)) return refreshPromises.get(requestKey);


  const emCooldown = agora < (rateLimitedUntil.get(requestKey) || 0);
  const recente = agora - (lastRefreshAt.get(requestKey) || 0) < MIN_REFRESH_INTERVAL_MS;
  if (!force && (emCooldown || recente)) {
    return { dados: await lerCopia(storageKey, dono), origem: 'cache', erro: null };
  }

  const anterior = force ? refreshPromises.get(requestKey) : null;
  /** @type {Promise<ResultadoLeituraMapa>} */
  const promise = (async () => {
    if (anterior) {
      await anterior.catch(() => {});
      // Saiu agora: quem chegar daqui em diante espera esta e busca de novo.
      if (proximosForcados.get(requestKey) === promise) proximosForcados.delete(requestKey);
    }
    // A sessão (tenant) de quando a leitura saiu: se mudou até a resposta
    // chegar, a resposta é de OUTRA sessão e não vai para o cache (D-PROD-250).
    const tenantNaSaida = getOfflineTenant();
    const copiasAntes = contadorDeCopiasDoAparelho();
    try {
      const items = await CAPACIDADES[cacheKey](empresaId);
      if (getOfflineTenant() !== tenantNaSaida) {
        return { dados: await lerCopia(storageKey, dono), origem: 'cache', erro: 'TENANT_TROCOU' };
      }
      // D-PROD-307: sem internet, o que veio é do aparelho (cópia das leituras + o que foi
      // criado sem internet): mostra, mas NÃO grava como resposta do servidor nem marca a
      // hora — senão a leitura de verdade, quando a internet volta, esperava 60 s.
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return { dados: items, origem: 'cache', erro: 'OFFLINE' };
      }
      // D-PROD-307: com internet, mas a rede não respondeu a tempo e veio (ou pode ter
      // vindo) a cópia do aparelho: pode ser de ANTES do lançamento que acabou de ser
      // feito. Fica o cache (com o que a tela já gravou) e a próxima leitura tenta de novo.
      if (contadorDeCopiasDoAparelho() !== copiasAntes) {
        return { dados: await lerCopia(storageKey, dono), origem: 'cache', erro: 'COPIA_DO_APARELHO' };
      }
      // A cópia é conveniência: se o armazenamento do aparelho falhar, a tela segue com a resposta do servidor.
      try {
        await setEntityCacheItems(storageKey, dono, items);
      } catch (erro) {
        console.warn('[mapa-cache] a cópia do aparelho não foi gravada; a tela segue com a resposta', { cacheKey, codigo: /** @type {any} */ (erro)?.name ?? 'ERRO' });
      }
      lastRefreshAt.set(requestKey, Date.now());
      rateLimitedUntil.delete(requestKey);
      return { dados: items, origem: 'rede', erro: null };
    } catch (erro) {
      if (mereceCooldown(erro)) {
        rateLimitedUntil.set(requestKey, Date.now() + RATE_LIMIT_COOLDOWN_MS);
      }
      const code = isApiError(erro) ? erro.code : API_ERROR_CODES.OPERATION_FAILED;
      // Só código, operação e chave. Nunca token, URL, payload ou texto do SDK.
      console.warn('[mapa-cache] usando cache offline', {
        code,
        cacheKey,
        empresa: isChaveDoTenant(cacheKey) ? 'tenant' : dono,
      });
      return { dados: await lerCopia(storageKey, dono), origem: 'cache', erro: code };
    }
  })();

  refreshPromises.set(requestKey, promise);
  if (force) refreshForcados.set(requestKey, promise);
  if (force && anterior) proximosForcados.set(requestKey, promise);
  try {
    return await promise;
  } finally {
    if (refreshPromises.get(requestKey) === promise) refreshPromises.delete(requestKey);
    if (refreshForcados.get(requestKey) === promise) refreshForcados.delete(requestKey);
    if (proximosForcados.get(requestKey) === promise) proximosForcados.delete(requestKey);
  }
};

/** Reescreve uma entrada do cache. Aceita valor ou função de atualização. */
export const updateMapaCachedData = async (cacheKey, empresaId, updater) => {
  const dono = donoDoCache(cacheKey, empresaId);
  const storageKey = chaveDeArmazenamento(cacheKey);
  const atuais = dono ? await lerCopia(storageKey, dono) : [];
  const proximos = typeof updater === 'function' ? updater(atuais) : updater;
  if (dono) await setEntityCacheItems(storageKey, dono, proximos || []);
  return comOQueEsperaEnvio(cacheKey, proximos || [], empresaId);
};

/** Aquece todas as capacidades. Uma falha isolada não derruba as demais. */
export const warmMapaCache = async (empresaId) => {
  await Promise.all(
    CACHE_KEYS.map(async (cacheKey) => {
      try {
        // O dono (empresa ou tenant) é resolvido pela política, por chave.
        await refreshMapaCacheEntry(cacheKey, empresaId);
      } catch {
        // `refreshMapaCacheEntry` já trata e cai no cache; aqui é só contenção.
      }
    })
  );
};

const zerarPolitica = () => {
  refreshPromises.clear();
  refreshForcados.clear();
  proximosForcados.clear();
  lastRefreshAt.clear();
  rateLimitedUntil.clear();
};

/**
 * Logout (D-PROD-137, GET-06): apaga do aparelho o cache do tenant que sai e o
 * legado `__GLOBAL__` (gravado antes desta correção, sem dono), e zera a
 * política em memória — sem isso, o mesmo tenant que voltasse em menos de 60 s
 * leria como "recente" o cache recém-apagado e ficaria sem ícones.
 *
 * Cache por empresa fica: id de empresa é único entre tenants e nenhuma outra
 * fazenda o lê. Fila e pendências NÃO são tocadas: são dado de campo ainda não
 * sincronizado. Falha de IndexedDB não propaga: o logout não espera por isto.
 *
 * @param {string|null|undefined} tenantId tenant lido ANTES do descarte da sessão
 */
export const esquecerCacheDoTenant = async (tenantId) => {
  zerarPolitica();
  const donos = [GLOBAL_EMPRESA_KEY, ...(tenantId ? [`${TENANT_PREFIXO}${tenantId}`] : [])];
  await Promise.all(
    [...CHAVES_DO_TENANT].flatMap((cacheKey) =>
      donos.map((dono) => deleteEntityCacheRecord(chaveDeArmazenamento(cacheKey), dono).catch(() => {}))
    )
  );
};

/**
 * D-PROD-655 — "Apagar cópias do aparelho": tira a cópia do mapa de UMA empresa (as chaves por empresa). Fila e
 * pendências não são tocadas. Nunca lança.
 * @param {string|null|undefined} empresaId
 */
export const esquecerCacheDaEmpresa = async (empresaId) => {
  if (!empresaId) return;
  await Promise.all(
    CACHE_KEYS.filter((k) => !isChaveDoTenant(k)).map((cacheKey) =>
      deleteEntityCacheRecord(chaveDeArmazenamento(cacheKey), String(empresaId)).catch(() => {})
    )
  );
};

/** Reinicia a política. Existe para teste (a aplicação zera só no logout). */
export const __resetMapaCachePolicy = zerarPolitica;

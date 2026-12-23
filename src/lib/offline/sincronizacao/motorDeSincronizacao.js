/**
 * Motor de sincronização (D-PROD-295) — o caminho único de gravação que
 * funciona com e sem internet.
 *
 * ─── O que ele é ───────────────────────────────────────────────────────────
 *
 * Um motor GENÉRICO por contrato. Ele não conhece cocho, depósito, lote nem
 * manejo nenhum: conhece "tipos de envio". Cada tipo se registra dizendo
 *
 *   - `tipo`     nome estável (ex.: 'cocho.lancamento'); nunca muda depois de
 *                publicado, porque já pode haver item dele guardado em celular;
 *   - `versao`   versão do formato do payload desse tipo (+ `migrar` opcional);
 *   - `offline`  true = guarda na fila sem internet e envia depois;
 *                false = só grava com internet (como antes);
 *   - `recursos` o que o registro toca (ex.: ['cocho:ID', 'deposito:ID']) —
 *                itens que tocam o mesmo recurso vão ao servidor NA ORDEM;
 *   - `enviar`   como mandar ao servidor, recebendo o `operationId`;
 *   - `rotulo`   texto curto para a pessoa reconhecer o registro na lista;
 *   - `atualiza` (opcional) o que as telas releem depois que um registro deste
 *                tipo chega ao servidor (ex.: ['leiturasCocho']);
 *   - `consultas` (opcional, D-PROD-691) as raízes das consultas de tela que ficam velhas quando um registro deste tipo
 *                chega ao servidor (ex.: ['bebedouro-historico']); quem as relê é o gatilho, não o motor.
 *   - `reajustar` (opcional) no "Tentar de novo" de um item recusado, devolve o
 *                payload corrigido com o que o servidor tem agora (o código
 *                continua o mesmo: o que já foi gravado não é gravado de novo).
 *   - `esperar`  (opcional, D-PROD-398) `true` = o registro espera algo de fora
 *                da fila do motor (ex.: a edição da tarefa na fila antiga).
 *
 * `enviar` recebe `registrarProgresso`: um tipo com vários passos grava o que
 * já foi confirmado (ex.: a baixa do estoque), e a tela sabe o que não volta.
 *
 * Os manejos de hoje se registram assim, e uma aplicação criada no futuro
 * dentro do sistema também: basta declarar o tipo e se usa offline. O motor
 * não muda.
 *
 * ─── As regras que não mudam ───────────────────────────────────────────────
 *
 * 1. Código único: cada registro nasce com um `operationId` (UUID) no
 *    aparelho, e TODA tentativa de envio leva o mesmo código. O servidor
 *    deduplica pelo código (`OperacaoIdempotente`, ESTAB-P0-01): reenviar
 *    depois de uma queda nunca grava duas vezes.
 * 2. Ordem: itens com recurso em comum saem na ordem em que foram feitos. Se
 *    um deles parar (sem rede, recusado), os de trás do mesmo recurso esperam.
 *    Itens de recursos diferentes não se seguram.
 * 3. Nada some: item recusado pelo servidor vai para "precisa de atenção",
 *    com o motivo. Só sai da fila se a pessoa descartar — nunca por heurística.
 * 4. Dono: a fila é da organização (tenant, `cliente_id`), não da pessoa
 *    (D-PROD-350: celular compartilhado na fazenda). Só vai ao servidor com
 *    uma sessão da mesma organização; cada item guarda a própria empresa.
 * 5. Formato versionado: item gravado por um formato que este app não
 *    conhece fica intocado na fila, em vez de ser enviado ou apagado.
 *
 * ─── Ligação entre registros ───────────────────────────────────────────────
 *
 * Um registro feito sem internet pode precisar do id que o servidor ainda vai
 * dar a outro (ex.: o 2º lançamento do cocho cita o 1º). O payload guarda
 * `referenciaAoResultado(operationIdDoOutro, 'evento.id')`; no envio, a
 * referência é trocada pelo valor real do resultado já confirmado. Enquanto o
 * outro não foi confirmado, este espera.
 */

import { naVezDaSincronia } from './vezDaSincronia.js';
import { API_ERROR_CODES, getApiErrorMessage } from '@/apis/_core/ApiError';
import { copiaComoNaFila, criarFilaDoAparelho, criarFilaIndexedDB, filaDeEnvioDisponivel } from './filaDeEnvio.js';
import { usaSQLite } from '../../armazenamento/plataforma.js';
import { t } from '@/lib/i18n';

/** @typedef {import('./filaDeEnvio.js').ItemDaFila} ItemDaFila */
/** @typedef {import('./filaDeEnvio.js').PortaDaFila} PortaDaFila */

/**
 * @typedef {{
 *   tipo: string,
 *   versao: number,
 *   offline: boolean,
 *   recursos?: (payload: any) => string[],
 *   rotulo?: (payload: any) => string,
 *   enviar: (payload: any, contexto: {operationId: string, empresaId: string|null,
 *            registrarProgresso: (progresso: Record<string, unknown>) => Promise<void>}) => Promise<unknown>,
 *   migrar?: (payload: any, versaoAntiga: number) => any,
 *   atualiza?: string[],
 *   consultas?: string[],
 *   independente?: boolean,
 *   esperar?: (payload: any, contexto: {operationId: string}) => Promise<boolean>,
 *   reajustar?: (payload: any, contexto: {ultimoErro: ItemDaFila['ultimo_erro'], progresso: Record<string, unknown>}) => Promise<any>,
 *   aliviar?: (payload: any) => any,
 * }} TipoDeEnvio
 *   `aliviar`: payload de item ANTIGO com foto/áudio em `data:` → o mesmo payload com o conteúdo como Blob (o
 *   armazenamento o guarda em arquivo); `null` quando não há o que trocar. O envio do tipo precisa aceitar as duas
 *   formas (ver `aliviarAnexosAntigos`).
 *
 * @typedef {{cliente_id: string, usuario_id: string|null}} SessaoDaFila
 *
 * @typedef {{estado: 'enviado', operationId: string, resultado: unknown}
 *         | {estado: 'aguardando', operationId: string}} ResultadoDoEnvio
 *
 * @typedef {{
 *   aguardando: number,
 *   atencao: number,
 *   enviando: boolean,
 *   atualizar?: string[],
 *   consultas?: string[],
 *   seguradosPorFora?: number,
 *   itens: Array<{id: string, tipo: string, rotulo: string, estado: string, criado_em: string,
 *                 tentativas: number, ultimo_erro: ItemDaFila['ultimo_erro'], esperando: boolean,
 *                 confirmando: boolean, progresso: Record<string, any>, payload?: unknown, proxima_tentativa_em?: number}>,
 * }} ResumoDaFila
 */

/** Formato do item da fila. Subir só com migração e decisão própria. */
export const FORMATO_DA_FILA = 1;

/** Evento disparado no `window` a cada mudança da fila. */
export const EVENTO_FILA_DE_ENVIO = 'maike:fila-de-envio';

/** Intervalos entre tentativas sem rede (ms). Depois do último, repete o último. */
const ESPERAS_MS = Object.freeze([5_000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000]);
/** Erro do próprio servidor (5xx com corpo) vira "precisa de atenção" depois disto. */
const TENTATIVAS_COM_ERRO_DO_SERVIDOR = 5;
/** Item enviado fica guardado este tempo (para quem cita o resultado dele). */
const GUARDAR_ENVIADO_MS = 7 * 24 * 3600 * 1000;
/**
 * D-PROD-308: o envio direto (com internet, a tela esperando) reserva o item por este tempo;
 * a passada não manda o mesmo item enquanto a reserva vale. Se o app fechar no meio, a
 * reserva vence e a passada termina o envio com o MESMO código (o servidor não duplica).
 */
const RESERVA_DO_ENVIO_DIRETO_MS = 2 * 60 * 1000;

/**
 * D-PROD-308: quem mais pode segurar um item — a fila antiga, quando o item cita um registro
 * criado no aparelho que ainda não chegou ao servidor (a leitura de um cocho criado sem
 * internet). Recebe os textos do payload; `true` = esperar.
 * @type {((valores: Set<string>) => Promise<boolean>)|null}
 */
let esperaDeFora = null;

/** @param {((valores: Set<string>) => Promise<boolean>)|null} fn */
export const definirEsperaDeFora = (fn) => {
  esperaDeFora = typeof fn === 'function' ? fn : null;
};

/**
 * Etapa 1b (TESTE 42): leituras da fila "sem arquivos" — foto e áudio do payload ficam como referência ao arquivo
 * guardado (tipo e tamanho), sem os bytes. Só quem vai ENVIAR o item lê os bytes. Gravar de volta um item lido assim
 * mantém os mesmos arquivos.
 */
const LEVE = Object.freeze({ semArquivos: true });

/**
 * Objeto simples (o que vem do JSON). Foto, áudio (Blob, bytes, arquivo guardado) e outros objetos especiais do payload
 * não são percorridos nem remontados: seguem como estão.
 * @param {unknown} v @returns {v is Record<string, unknown>}
 */
const objetoSimples = (v) => {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

/** Todos os textos de um payload (ids que ele cita, em qualquer profundidade). @param {unknown} valor */
const textosDoPayload = (valor, acc = new Set()) => {
  if (typeof valor === 'string') acc.add(valor);
  else if (Array.isArray(valor)) valor.forEach((v) => textosDoPayload(v, acc));
  else if (objetoSimples(valor)) Object.values(valor).forEach((v) => textosDoPayload(v, acc));
  return acc;
};

/**
 * Etapa 1b: o item CONFIRMADO pelo servidor guarda só o que ainda serve — o resultado (para quem cita este registro e
 * para a tela, por 7 dias) e o payload sem as partes pesadas: foto e áudio (arquivo, bytes ou endereço `data:`) saem
 * (os arquivos são apagados do aparelho). Em lista, o item pesado some da lista.
 * @param {unknown} v
 * @returns {unknown}
 */
const semPartesPesadas = (v) => {
  if (typeof v === 'string') return v.startsWith('data:') ? undefined : v;
  if (Array.isArray(v)) return v.map(semPartesPesadas).filter((x) => x !== undefined);
  if (objetoSimples(v)) {
    /** @type {Record<string, unknown>} */
    const leve = {};
    for (const [k, x] of Object.entries(v)) {
      const y = semPartesPesadas(x);
      if (y !== undefined) leve[k] = y;
    }
    return leve;
  }
  if (v !== null && typeof v === 'object' && !(v instanceof Date)) return undefined;
  return v;
};

/** @param {unknown} payload */
const esperaPorFora = async (payload) => {
  if (!esperaDeFora) return false;
  try {
    return Boolean(await esperaDeFora(textosDoPayload(payload)));
  } catch {
    return false;
  }
};

/**
 * D-PROD-398: o próprio tipo pode pedir para esperar algo de fora da fila do motor (`esperar`), como a espera de fora
 * acima. Ex.: a ação de uma tarefa espera a criação E a edição dessa tarefa que estão na fila antiga de cadastros
 * (a edição leva a versão que a pessoa viu; se a ação fosse antes, a edição voltaria como conflito). Falha na
 * conferência não segura nada.
 * @param {TipoDeEnvio|undefined} def @param {unknown} payload @param {string} operationId
 */
const esperaDoTipo = async (def, payload, operationId) => {
  if (typeof def?.esperar !== 'function') return false;
  try {
    return Boolean(await def.esperar(payload, { operationId }));
  } catch {
    return false;
  }
};

/**
 * O envio direto ainda reserva este item? Reserva além do limite (o relógio do aparelho
 * voltou) não vale: o item não pode sumir até o relógio alcançar.
 * @param {{direto_ate?: number}} item
 */
const reservadoPeloEnvioDireto = (item) => {
  const ate = Number(item?.direto_ate ?? 0);
  return ate > agora() && ate <= agora() + RESERVA_DO_ENVIO_DIRETO_MS;
};

/** O item ainda está com a reserva DESTE envio direto (a passada não o tomou)? @param {any} item @param {number} marca */
const aindaNossaReserva = (item, marca) => item?.estado === 'pendente' && item?.reserva_de === marca;

const PREFIXO_REFERENCIA = '@@resultado:';

/** Códigos do servidor que significam "tente de novo daqui a pouco", não recusa. */
const CODIGOS_PASSAGEIROS = new Set(['IDEMPOTENCY_IN_PROGRESS', 'CONCURRENCY_CONFLICT', 'INTERNAL_ERROR', 'RATE_LIMITED']);

/** @type {Map<string, TipoDeEnvio>} */
const TIPOS = new Map();

/**
 * D-PROD-298 (revisão): mudanças num item da fila acontecem uma de cada vez —
 * editar, excluir, "tentar de novo" e o envio tomando o item para si. Sem isto,
 * uma edição feita enquanto a passada esperava o item anterior era sobrescrita
 * pela cópia antiga que a passada levava.
 */
/** @type {Promise<unknown>} */
let cadeiaDaFila = Promise.resolve();
/**
 * @template T
 * @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
const exclusivo = (fn) => {
  const r = cadeiaDaFila.then(fn);
  cadeiaDaFila = r.catch(() => {});
  return r;
};

/** @type {PortaDaFila|null} */
let porta = null;
/** @type {SessaoDaFila|null} */
let sessao = null;
/** @type {() => number} */
let agora = () => Date.now();
/** @type {() => boolean} */
let online = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false);
/** @type {() => number} */
let sorteio = () => Math.random();
/** @type {Promise<ResumoDaFila>|null} */
let passadaEmCurso = null;

const portaDaFila = () => {
  // SQLite no app (etapa 1): o app com os plugins novos guarda a fila no SQLite.
  if (!porta && filaDeEnvioDisponivel()) porta = usaSQLite() ? criarFilaDoAparelho() : criarFilaIndexedDB();
  return porta;
};

/** @param {string[]} [atualizar] o que as telas devem reler (registros que chegaram ao servidor) @param {string[]} [consultas] */
const emitir = (atualizar, consultas) => {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(EVENTO_FILA_DE_ENVIO, { detail: { atualizar: atualizar ?? [], consultas: consultas ?? [] } }));
  } catch {
    // sem window: nada a avisar
  }
};

/**
 * Só para teste: troca a porta, o relógio e o detector de rede, e zera o
 * estado do motor.
 *
 * @param {{porta?: PortaDaFila|null, agora?: () => number, online?: () => boolean, sorteio?: () => number}} [opcoes]
 */
export const configurarMotorDeSincronizacao = (opcoes = {}) => {
  TIPOS.clear();
  porta = opcoes.porta ?? null;
  sessao = null;
  passadaEmCurso = null;
  esperaDeFora = null;
  if (opcoes.agora) agora = opcoes.agora;
  if (opcoes.online) online = opcoes.online;
  if (opcoes.sorteio) sorteio = opcoes.sorteio;
};

/**
 * Registra um tipo de envio. Registrar o mesmo tipo de novo substitui (o módulo
 * pode ser recarregado); nome vazio, versão inválida ou sem `enviar` é erro de
 * programação e para na hora.
 *
 * @param {TipoDeEnvio} definicao
 */
export const registrarTipoDeEnvio = (definicao) => {
  const { tipo, versao, enviar, offline } = definicao ?? /** @type {any} */ ({});
  if (typeof tipo !== 'string' || !/^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)+$/.test(tipo)) {
    throw new Error(`sincronização: nome de tipo inválido "${tipo}" (use "modulo.acao")`);
  }
  if (!Number.isInteger(versao) || versao < 1) throw new Error(`sincronização: versão inválida em "${tipo}"`);
  if (typeof enviar !== 'function') throw new Error(`sincronização: "${tipo}" precisa de enviar()`);
  if (typeof offline !== 'boolean') throw new Error(`sincronização: "${tipo}" precisa declarar offline: true|false`);
  TIPOS.set(tipo, Object.freeze({ ...definicao }));
};

/** Tipos registrados e se cada um usa offline (para inventário e testes). */
export const tiposDeEnvioRegistrados = () =>
  [...TIPOS.values()].map(({ tipo, versao, offline }) => ({ tipo, versao, offline }));

/**
 * Dono da fila nesta sessão. `null` no logout: nada é enviado sem dono.
 * @param {SessaoDaFila|null} nova
 */
export const definirSessaoDaFila = (nova) => {
  sessao = nova && nova.cliente_id ? { cliente_id: String(nova.cliente_id), usuario_id: nova.usuario_id ? String(nova.usuario_id) : null } : null;
  emitir();
};

/** O dono da fila agora, com ou sem "Manter conectado". `null` fora da sessão. @returns {SessaoDaFila|null} */
export const sessaoDaFila = () => sessao;

/**
 * O registro é desta sessão? D-PROD-350: o dono é a CONTA da fazenda (cliente), não a pessoa.
 * O que um peão lançou sem internet sobe mesmo que outra pessoa da mesma conta entre no celular (antes esperava a
 * mesma pessoa voltar, e podia nunca subir). Registro de outra conta continua nunca indo com esta sessão. A pessoa
 * que lançou continua gravada no item (`usuario_id`).
 * @param {ItemDaFila} item
 */
const eDaSessao = (item) => Boolean(sessao) && item.cliente_id === sessao?.cliente_id;

const novoOperationId = () => {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch {
    // segue para o reserva
  }
  const hex = (n) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  return `${hex(8)}-${hex(4)}-4${hex(3)}-a${hex(3)}-${hex(12)}`;
};

/**
 * Marca, dentro de um payload, "o valor X do resultado do registro Y". Trocada
 * pelo valor real no envio, quando Y já foi confirmado pelo servidor.
 *
 * @param {string} operationId do registro de quem se quer o resultado
 * @param {string} caminho no resultado, com pontos (ex.: 'evento.id')
 */
export const referenciaAoResultado = (operationId, caminho) => `${PREFIXO_REFERENCIA}${operationId}:${caminho}`;

/**
 * O registro citado por uma referência (`referenciaAoResultado`), ou null.
 * @param {unknown} valor
 * @returns {string|null}
 */
export const operacaoDaReferencia = (valor) => {
  if (typeof valor !== 'string' || !valor.startsWith(PREFIXO_REFERENCIA)) return null;
  const resto = valor.slice(PREFIXO_REFERENCIA.length);
  const fim = resto.indexOf(':');
  return fim > 0 ? resto.slice(0, fim) : null;
};

/** @param {unknown} valor @param {Set<string>} [acc] */
const referenciasNoPayload = (valor, acc = new Set()) => {
  if (typeof valor === 'string' && valor.startsWith(PREFIXO_REFERENCIA)) {
    const resto = valor.slice(PREFIXO_REFERENCIA.length);
    const fim = resto.indexOf(':');
    if (fim > 0) acc.add(resto.slice(0, fim));
  } else if (Array.isArray(valor)) {
    valor.forEach((v) => referenciasNoPayload(v, acc));
  } else if (objetoSimples(valor)) {
    Object.values(valor).forEach((v) => referenciasNoPayload(v, acc));
  }
  return acc;
};

/** @param {unknown} obj @param {string} caminho */
const lerCaminho = (obj, caminho) =>
  caminho.split('.').reduce((/** @type {any} */ atual, chave) => (atual == null ? undefined : atual[chave]), obj);

/**
 * Troca cada referência pelo valor do resultado já confirmado.
 * @param {unknown} valor
 * @param {Map<string, unknown>} resultados
 * @returns {unknown}
 */
const resolverReferencias = (valor, resultados) => {
  if (typeof valor === 'string' && valor.startsWith(PREFIXO_REFERENCIA)) {
    const resto = valor.slice(PREFIXO_REFERENCIA.length);
    const fim = resto.indexOf(':');
    const id = resto.slice(0, fim);
    const achado = lerCaminho(resultados.get(id), resto.slice(fim + 1));
    if (achado === undefined) throw new ErroDeReferencia(id);
    return achado;
  }
  if (Array.isArray(valor)) return valor.map((v) => resolverReferencias(v, resultados));
  if (objetoSimples(valor)) {
    return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, resolverReferencias(v, resultados)]));
  }
  return valor;
};

class ErroDeReferencia extends Error {
  /** @param {string} operationId */
  constructor(operationId) {
    super(`o registro ${operationId} não trouxe o valor esperado`);
    this.operationId = operationId;
  }
}

/**
 * Como tratar uma falha de envio.
 *  - 'rede'     sem resposta do servidor: tenta de novo mais tarde, sem limite;
 *  - 'sessao'   o servidor não reconheceu a sessão: espera a pessoa entrar de novo;
 *  - 'servidor' erro do servidor sem motivo de negócio, ou a mesma operação
 *               ainda em processamento: tenta algumas vezes;
 *  - 'recusado' o servidor respondeu "não": precisa de atenção da pessoa.
 *
 * @param {unknown} erro
 * @returns {'rede'|'sessao'|'servidor'|'recusado'}
 */
export const classificarFalhaDeEnvio = (erro) => {
  const codigo = /** @type {any} */ (erro)?.code;
  const doServidor = /** @type {any} */ (erro)?.cause?.code;
  // D-PROD-307: erro sem código (não veio do servidor: falha inesperada no aparelho) não é
  // recusa do servidor — tenta mais algumas vezes antes de pedir atenção.
  if (!codigo) return 'servidor';
  if (codigo === API_ERROR_CODES.PROVIDER_UNAVAILABLE) return 'rede';
  if (codigo === API_ERROR_CODES.TENANT_CONTEXT_REQUIRED) return 'sessao';
  // Passageiro do lado do servidor (a mesma operação ainda em processamento,
  // trava concorrente, erro interno): esperar e perguntar de novo.
  if (typeof doServidor === 'string' && CODIGOS_PASSAGEIROS.has(doServidor)) return 'servidor';
  // O cliente HTTP traduz para OPERATION_FAILED todo código que não está no
  // catálogo do app. Com o código do servidor junto, é uma resposta de negócio
  // ("o cocho mudou", "saldo insuficiente"): definitiva. Sem código, é erro do
  // servidor sem motivo: tenta mais algumas vezes.
  if (codigo === API_ERROR_CODES.OPERATION_FAILED && !(typeof doServidor === 'string' && doServidor)) return 'servidor';
  return 'recusado';
};

/**
 * Motivo guardado no item. O tipo pode explicar melhor o que fazer
 * (`erro.mensagemDaFila`, ex.: "a baixa já foi feita; tente de novo").
 * @param {unknown} erro
 */
const resumoDoErro = (erro) => {
  const base = getApiErrorMessage(erro, /** @type {any} */ (erro)?.message || t("sync.oServidorRecusouEsteRegistro", "O servidor recusou este registro."));
  const extra = /** @type {any} */ (erro)?.mensagemDaFila;
  return {
    codigo: String(/** @type {any} */ (erro)?.cause?.code ?? /** @type {any} */ (erro)?.code ?? 'ERRO'),
    mensagem: typeof extra === 'string' && extra.trim() ? `${base} ${extra.trim()}` : base,
    em: new Date(agora()).toISOString(),
  };
};

/** @param {number} tentativas */
const ESPERA_MAXIMA_MS = ESPERAS_MS[ESPERAS_MS.length - 1];
/**
 * D-PROD-691: até 30% a menos, sorteado, para os celulares da fazenda que voltam juntos ao sinal não baterem no servidor
 * no mesmo instante. Nunca a mais: a espera máxima continua sendo o limite de quem confere o relógio do aparelho.
 */
const esperaDepoisDe = (/** @type {number} */ tentativas) =>
  Math.round(ESPERAS_MS[Math.min(Math.max(tentativas - 1, 0), ESPERAS_MS.length - 1)] * (1 - 0.3 * sorteio()));

/**
 * Ordem de criação. A `sequencia` (monotônica, gravada no item) decide; o
 * horário só desempata itens sem ela. Dois registros no mesmo milissegundo
 * nunca trocam de lugar.
 * @param {ItemDaFila} a @param {ItemDaFila} b
 */
const emOrdem = (a, b) => {
  const sa = Number.isFinite(a.sequencia) ? /** @type {number} */ (a.sequencia) : null;
  const sb = Number.isFinite(b.sequencia) ? /** @type {number} */ (b.sequencia) : null;
  if (sa !== null && sb !== null && sa !== sb) return sa - sb;
  if (a.criado_em !== b.criado_em) return a.criado_em < b.criado_em ? -1 : 1;
  return a.id < b.id ? -1 : 1;
};

/** Última sequência dada nesta carga do app (junta com a maior já gravada). */
let ultimaSequencia = 0;
/** @param {ItemDaFila[]} itens */
const proximaSequencia = (itens) => {
  const maiorGravada = itens.reduce((m, i) => (Number.isFinite(i.sequencia) ? Math.max(m, /** @type {number} */ (i.sequencia)) : m), 0);
  ultimaSequencia = Math.max(ultimaSequencia, maiorGravada) + 1;
  return ultimaSequencia;
};

/** A sessão ainda é a mesma de quando a passada começou? */
const mesmaSessao = (/** @type {SessaoDaFila} */ dono) =>
  Boolean(sessao) && sessao?.cliente_id === dono.cliente_id && (sessao?.usuario_id ?? null) === (dono.usuario_id ?? null);

/** @param {TipoDeEnvio} def @param {unknown} payload */
const recursosDe = (def, payload) => {
  const lista = typeof def.recursos === 'function' ? def.recursos(payload) : [];
  return [...new Set((Array.isArray(lista) ? lista : []).filter((r) => typeof r === 'string' && r))];
};

/** @param {TipoDeEnvio} def @param {unknown} payload */
const rotuloDe = (def, payload) => {
  try {
    const texto = typeof def.rotulo === 'function' ? def.rotulo(payload) : '';
    return typeof texto === 'string' && texto.trim() ? texto.trim().slice(0, 160) : def.tipo;
  } catch {
    return def.tipo;
  }
};

const erroSemInternet = (/** @type {string} */ tipo) => {
  const erro = new Error(t("sync.esteRegistroPrecisaDeInternetParaSer", "Este registro precisa de internet para ser salvo."));
  /** @type {any} */ (erro).code = API_ERROR_CODES.PROVIDER_UNAVAILABLE;
  /** @type {any} */ (erro).tipo = tipo;
  return erro;
};

/**
 * Grava um registro: com internet, vai direto ao servidor; sem internet (ou se
 * a rede cair no meio), fica na fila com o mesmo código e sai depois.
 *
 * Com internet e o servidor recusando, o erro volta para a tela na hora, como
 * sempre: a pessoa está ali para corrigir. Só a falta de rede vira fila.
 *
 * Também vai para a fila, mesmo com internet, o registro que cita outro ainda
 * não confirmado ou que toca um recurso com item esperando na fila — enviar
 * agora passaria na frente.
 *
 * @param {string} tipo
 * @param {unknown} payload
 * @param {{empresaId?: string|null, operationId?: string, rotulo?: string}} [opcoes]
 *        `rotulo`: texto da lista de envio, quando a tela sabe mais que o payload
 *        (ex.: o nome do cocho).
 * @returns {Promise<ResultadoDoEnvio>}
 */
export const enviarOuGuardar = async (tipo, payload, opcoes = {}) => {
  const def = TIPOS.get(tipo);
  if (!def) throw new Error(`sincronização: tipo "${tipo}" não registrado`);
  const operationId = opcoes.operationId || novoOperationId();
  const empresaId = opcoes.empresaId ?? null;
  const fila = portaDaFila();
  const recursos = recursosDe(def, payload);
  const referencias = [...referenciasNoPayload(payload)];

  /** @type {ItemDaFila[]} */
  let itens = [];
  // A fila do aparelho não respondeu (banco travado ou indisponível): com internet, envia direto, sem guardar — como
  // quando a gravação na fila falha (ver `guardar` abaixo); sem internet, o erro volta para a tela.
  let filaLegivel = true;
  if (fila && sessao) {
    try {
      itens = (await fila.listarResumo()).filter(eDaSessao);
    } catch (erro) {
      if (!online()) throw erro;
      console.warn('[sincronização] a fila do aparelho não respondeu; o registro vai direto ao servidor:', erro);
      filaLegivel = false;
    }
  }
  const podeGuardar = def.offline && Boolean(fila) && Boolean(sessao) && filaLegivel;
  const porId = new Map(itens.map((i) => [i.id, i]));
  // O mesmo registro de novo (a tela reenviou o mesmo código): não duplica nem
  // regrava. Na fila, continua esperando; já enviado, devolve o resultado.
  const jaNaFila = porId.get(operationId);
  if (jaNaFila && jaNaFila.tipo === tipo) {
    if (jaNaFila.estado === 'enviado') return { estado: 'enviado', operationId, resultado: jaNaFila.resultado };
    return { estado: 'aguardando', operationId };
  }
  const naoConfirmado = (/** @type {string} */ id) => porId.get(id)?.estado !== 'enviado';
  // D-PROD-337: tipo `independente` (a leitura de cocho) não espera nem segura ninguém pelo recurso. Antes, uma leitura
  // parada ("precisa de atenção") fazia todo lançamento novo daquele cocho ficar "aguardando" para sempre.
  const semDisputa = (/** @type {ItemDaFila} */ i) => def.independente === true || TIPOS.get(i.tipo)?.independente === true;
  const temQueEsperar =
    referencias.some(naoConfirmado) ||
    itens.some((i) => i.estado !== 'enviado' && !semDisputa(i) && i.recursos.some((r) => recursos.includes(r))) ||
    (podeGuardar && ((await esperaPorFora(payload)) || (await esperaDoTipo(def, payload, operationId))));

  /**
   * Grava o item. 'pendente' espera envio; 'enviado' guarda o resultado de um
   * envio direto, para quem citar este registro depois (referência).
   * @param {'pendente'|'enviado'} [estado]
   * @param {unknown} [resultado]
   * @param {boolean} [tentado] já houve tentativa de envio (a rede caiu no meio)
   * @param {{direto_ate?: number, reserva_de?: number, agendar?: boolean}} [extra] reserva do envio direto
   */
  const guardar = async (estado = 'pendente', resultado = undefined, tentado = false, progresso = undefined, extra = {}) => {
    if (!podeGuardar || !fila || !sessao) throw erroSemInternet(tipo);
    const enviado = estado === 'enviado';
    /** @type {ItemDaFila} */
    const item = {
      id: operationId,
      formato: FORMATO_DA_FILA,
      tipo,
      versao: def.versao,
      cliente_id: sessao.cliente_id,
      usuario_id: sessao.usuario_id,
      empresa_id: empresaId,
      // Confirmado: só o leve (ver `semPartesPesadas`); esperando: foto e áudio vão junto (o armazenamento guarda em arquivo).
      payload: enviado ? semPartesPesadas(copiaComoNaFila(payload ?? null)) : copiaComoNaFila(payload ?? null),
      recursos,
      referencias,
      rotulo: typeof opcoes.rotulo === 'string' && opcoes.rotulo.trim() ? opcoes.rotulo.trim().slice(0, 160) : rotuloDe(def, payload),
      criado_em: new Date(agora()).toISOString(),
      sequencia: proximaSequencia(itens),
      estado,
      tentado: tentado || estado === 'enviado',
      // D-PROD-318: quando o servidor PODE ter começado a receber (a primeira tentativa). O envio direto começa agora.
      tentado_em: tentado || estado === 'enviado' || extra.direto_ate ? new Date(agora()).toISOString() : null,
      tentativas: 0,
      proxima_tentativa_em: 0,
      ultimo_erro: null,
      enviado_em: enviado ? new Date(agora()).toISOString() : null,
      ...(enviado ? { resultado: JSON.parse(JSON.stringify(resultado ?? null)) } : {}),
      ...(progresso && Object.keys(progresso).length ? { progresso: JSON.parse(JSON.stringify(progresso)) } : {}),
      ...(extra.direto_ate ? { direto_ate: extra.direto_ate, reserva_de: extra.reserva_de } : {}),
    };
    await fila.gravar(item);
    emitir();
    if (!enviado && extra.agendar !== false) agendarSincronizacao();
    return /** @type {ResultadoDoEnvio} */ ({ estado: 'aguardando', operationId });
  };

  // Fila que não respondeu: não dá para saber quem espera quem; vai direto (a recusa, se houver, volta para a tela).
  if (!online() || (filaLegivel && temQueEsperar)) return guardar();

  // D-PROD-308: gravado ANTES de sair (com a reserva do envio direto). Se o app fechar com o
  // pedido no ar, o registro e o código continuam no aparelho e a passada termina o envio
  // depois — o servidor reconhece o código e não grava duas vezes. Antes, o código vivia só
  // na memória: o que o servidor já tinha feito (a baixa do estoque) ficava sem registro aqui.
  let gravadoAntes = false;
  /** Marca desta reserva: o envio direto só mexe no item enquanto ele ainda é dele. */
  const marcaDaReserva = agora();
  if (podeGuardar) {
    try {
      await guardar('pendente', undefined, true, undefined, {
        direto_ate: agora() + RESERVA_DO_ENVIO_DIRETO_MS,
        reserva_de: marcaDaReserva,
        agendar: false,
      });
      gravadoAntes = true;
    } catch {
      // sem como gravar no aparelho: envia como antes (sem a garantia)
    }
  }
  /** Atualiza o item gravado (sob a trava da fila). @param {(i: ItemDaFila) => ItemDaFila|null} mudar */
  const regravar = (mudar) =>
    exclusivo(async () => {
      if (!gravadoAntes || !fila) return;
      const atual = await fila.ler(operationId, LEVE);
      if (!atual) return;
      const novo = mudar(atual);
      if (novo) await fila.gravar(novo);
      else await fila.remover(operationId);
    });

  const resultados = new Map(itens.filter((i) => i.estado === 'enviado').map((i) => [i.id, i.resultado]));
  /** @type {Record<string, unknown>} */
  const progressoDoEnvio = {};
  try {
    const resultado = await def.enviar(resolverReferencias(payload, resultados), {
      operationId,
      empresaId,
      registrarProgresso: async (p) => {
        Object.assign(progressoDoEnvio, p);
        // O passo feito fica no aparelho (a baixa já feita não se repete) e a reserva renova.
        await regravar((i) =>
          aindaNossaReserva(i, marcaDaReserva)
            ? {
                ...i,
                progresso: { ...(i.progresso ?? {}), ...JSON.parse(JSON.stringify(p)) },
                direto_ate: agora() + RESERVA_DO_ENVIO_DIRETO_MS,
              }
            : i
        ).catch(() => undefined);
      },
    });
    // O resultado fica guardado (como no envio pela fila): um registro seguinte
    // pode citar o id que o servidor deu a este.
    if (podeGuardar) {
      try {
        if (gravadoAntes) {
          await regravar((i) => {
            // A passada já terminou (reserva vencida): o que ela gravou vale.
            if (i.estado === 'enviado') return i;
            const { direto_ate: _reserva, reserva_de: _marca, ...resto } = /** @type {any} */ (i);
            return {
              ...resto,
              payload: semPartesPesadas(resto.payload),
              estado: 'enviado',
              resultado: JSON.parse(JSON.stringify(resultado ?? null)),
              enviado_em: new Date(agora()).toISOString(),
              ultimo_erro: null,
            };
          });
          emitir();
          // Quem esperava atrás deste (mesmo cocho, ou que o cita) sai logo, não em 1 minuto.
          agendarSincronizacao();
        } else {
          await guardar('enviado', resultado);
        }
      } catch {
        // o registro já está no servidor; só a referência futura fica sem ele
      }
    }
    return { estado: 'enviado', operationId, resultado };
  } catch (erro) {
    // A rede caiu no meio: o servidor pode ter gravado ou não. Na fila, com o
    // MESMO código, o reenvio é deduplicado — nunca duas vezes.
    // D-PROD-307: também erro passageiro do servidor e sessão vencida — o que já foi feito
    // (a baixa do estoque, o lançamento) não se perde: fica na fila com o progresso e o motor
    // termina depois. Só a recusa do servidor volta para a tela decidir.
    const tipoDeFalha = classificarFalhaDeEnvio(erro);
    if (tipoDeFalha !== 'recusado' && podeGuardar) {
      if (gravadoAntes) {
        await regravar((i) => {
          if (!aindaNossaReserva(i, marcaDaReserva)) return i; // a passada já tomou o item
          const { direto_ate: _reserva, reserva_de: _marca, ...resto } = /** @type {any} */ (i);
          return { ...resto, estado: 'pendente', tentado: true, tentado_em: i.tentado_em ?? i.criado_em, progresso: { ...(i.progresso ?? {}), ...progressoDoEnvio } };
        }).catch(() => undefined);
        emitir();
        agendarSincronizacao();
        return { estado: 'aguardando', operationId };
      }
      return guardar('pendente', undefined, true, progressoDoEnvio);
    }
    // Recusa: a tela decide (corrige e manda de novo); o item não fica na fila (se ainda é
    // deste envio — o que a passada já resolveu fica como ela deixou).
    await regravar((i) => (aindaNossaReserva(i, marcaDaReserva) ? null : i)).catch(() => undefined);
    if (gravadoAntes) {
      emitir();
      agendarSincronizacao();
    }
    throw erro;
  }
};

/** @type {ReturnType<typeof setTimeout>|null} */
let agendada = null;

/** Pede uma passada logo (junta pedidos seguidos numa só). */
export const agendarSincronizacao = (atrasoMs = 1500) => {
  if (agendada || typeof setTimeout === 'undefined') return;
  agendada = setTimeout(() => {
    agendada = null;
    // D-PROD-308: na vez (e na trava entre abas), como as outras sincronizações.
    void naVezDaSincronia(() => sincronizar()).catch(() => undefined);
  }, atrasoMs);
};

/**
 * Uma passada pela fila desta sessão, em ordem. Nunca roda duas ao mesmo tempo
 * (quem pede durante uma passada recebe a mesma).
 *
 * @returns {Promise<ResumoDaFila>}
 */
/** D-PROD-307: alguém pediu uma passada enquanto outra rodava (registro novo, "tentar de novo"). */
let pedidaDuranteAPassada = false;

/**
 * D-PROD-337 — a internet voltou, o app voltou à tela ou a pessoa tocou em "Enviar agora": o que esperava por FALTA
 * DE REDE tenta já. Antes, depois de várias falhas (celular com sinal mas sem dados), "Enviar agora" não mandava
 * nada por até 10 minutos. A espera depois de erro do SERVIDOR continua (não martelar um servidor com problema).
 */
export const liberarEsperaDeRede = () =>
  exclusivo(async () => {
    const fila = portaDaFila();
    if (!fila || !sessao) return 0;
    let liberados = 0;
    for (const doResumo of await fila.listarResumo()) {
      if (!eDaSessao(doResumo) || doResumo.estado !== 'pendente' || !(doResumo.proxima_tentativa_em > 0)) continue;
      if (doResumo.ultimo_erro?.falha !== 'rede') continue;
      const item = await fila.ler(doResumo.id, LEVE);
      if (!item) continue;
      await fila.gravar({ ...item, proxima_tentativa_em: 0 });
      liberados += 1;
    }
    return liberados;
  });

export const sincronizar = () => {
  if (passadaEmCurso) {
    // A passada em curso já leu a fila: o que entrou agora só sairia na próxima (até 60 s).
    pedidaDuranteAPassada = true;
    return passadaEmCurso;
  }
  if (!passadaEmCurso) {
    let atualizar = /** @type {string[]} */ ([]);
    let consultas = /** @type {string[]} */ ([]);
    passadaEmCurso = passada()
      .then((r) => {
        atualizar = r.atualizar ?? [];
        consultas = r.consultas ?? [];
        return r;
      })
      .finally(() => {
        passadaEmCurso = null;
        emitir(atualizar, consultas);
        if (pedidaDuranteAPassada) {
          pedidaDuranteAPassada = false;
          agendarSincronizacao(200);
        }
      });
    emitir();
  }
  return passadaEmCurso;
};

const passada = async () => {
  const fila = portaDaFila();
  if (!fila || !sessao || !online()) return resumoDaFila();
  // Dono desta passada. Se a sessão mudar no meio (saiu e outra conta entrou),
  // a passada para antes do próximo envio: o token já seria o da outra conta.
  const dono = { ...sessao };

  const todos = (await fila.listarResumo()).filter(eDaSessao).sort(emOrdem);
  /** @type {Map<string, unknown>} */
  const resultados = new Map(todos.filter((i) => i.estado === 'enviado').map((i) => [i.id, i.resultado]));
  const existentes = new Set(todos.map((i) => i.id));
  const recursosParados = new Set();
  const itensParados = new Set();
  /** O que as telas precisam reler: `atualiza` dos tipos que chegaram ao servidor nesta passada. */
  const atualizar = new Set();
  const consultas = new Set();
  /** D-PROD-308: itens segurados porque citam uma criação ainda na fila antiga. */
  let seguradosPorFora = 0;
  const fim = async () => ({ ...(await resumoDaFila()), atualizar: [...atualizar], consultas: [...consultas], seguradosPorFora });

  /** @param {ItemDaFila} item */
  const parar = (item) => {
    // D-PROD-337: o item `independente` (leitura de cocho) parado não segura o recurso (o cocho) dos outros.
    if (TIPOS.get(item.tipo)?.independente !== true) item.recursos.forEach((r) => recursosParados.add(r));
    itensParados.add(item.id);
  };

  /** @param {ItemDaFila} item @param {ItemDaFila['ultimo_erro']} motivo */
  /**
   * D-PROD-335 — grava o que aconteceu no envio SÓ se o item ainda está na fila: a pessoa pode tê-lo excluído
   * ("Excluir" na janela Sincronização) enquanto ele ia ao servidor. Antes, a gravação o recriava e ele era
   * enviado assim mesmo na passada seguinte.
   * @param {ItemDaFila} novo
   */
  const gravarSeAindaNaFila = (novo) =>
    exclusivo(async () => {
      if (!(await fila.ler(novo.id, LEVE))) return false;
      await fila.gravar(novo);
      return true;
    });

  const precisaDeAtencao = async (item, motivo) => {
    await gravarSeAindaNaFila({ ...item, estado: 'atencao', ultimo_erro: motivo });
    parar(item);
    emitir();
  };

  for (const doRetrato of todos) {
    if (doRetrato.estado === 'enviado') continue;
    // A versão mais nova do item (pode ter sido editado ou excluído desde o retrato).
    /** @type {ItemDaFila|undefined} */
    let item = await fila.ler(doRetrato.id, LEVE);
    if (!item || !eDaSessao(item)) continue;
    if (item.estado === 'enviado') {
      // D-PROD-307: enviado depois do retrato (outra janela, ou o envio direto): quem vem
      // atrás e cita este registro precisa do resultado (senão iria para "atenção").
      resultados.set(item.id, item.resultado);
      continue;
    }
    if (item.estado === 'atencao') {
      parar(item);
      continue;
    }
    if (!mesmaSessao(dono)) return fim();
    const def = TIPOS.get(item.tipo);
    // Formato ou versão que este app não conhece, tipo ainda não carregado, ou
    // versão antiga sem migração declarada: fica intocado e segura quem vem
    // atrás no mesmo recurso (enviar o payload antigo como se fosse o novo
    // gravaria errado).
    const versaoSemMigracao = Boolean(def) && item.versao < /** @type {TipoDeEnvio} */ (def).versao && typeof def?.migrar !== 'function';
    if (item.formato !== FORMATO_DA_FILA || !def || item.versao > def.versao || versaoSemMigracao) {
      parar(item);
      continue;
    }
    const independenteDoRecurso = TIPOS.get(item.tipo)?.independente === true;
    if ((!independenteDoRecurso && item.recursos.some((r) => recursosParados.has(r))) || item.referencias.some((id) => itensParados.has(id))) {
      parar(item);
      continue;
    }
    // D-PROD-337: uma espera maior que a maior possível é relógio do celular que voltou (estava adiantado quando a
    // falha foi gravada): não segura o item por dias.
    if (item.proxima_tentativa_em > agora() && item.proxima_tentativa_em <= agora() + ESPERA_MAXIMA_MS) {
      parar(item);
      continue;
    }
    // D-PROD-308: a tela está enviando este item agora (envio direto): não manda junto.
    if (reservadoPeloEnvioDireto(item)) {
      parar(item);
      continue;
    }
    // D-PROD-308: cita um registro criado no aparelho que ainda está na fila antiga.
    // D-PROD-398: ou o próprio tipo pede para esperar algo da fila antiga (`esperar`).
    if ((await esperaPorFora(item.payload)) || (await esperaDoTipo(def, item.payload, item.id))) {
      parar(item);
      seguradosPorFora += 1;
      continue;
    }
    const perdida = item.referencias.find((id) => !existentes.has(id));
    if (perdida) {
      await precisaDeAtencao(item, {
        codigo: 'REFERENCIA_DESCARTADA',
        mensagem: t("sync.esteRegistroDependiaDeOutroQueFoi", "Este registro dependia de outro que foi descartado da fila."),
        em: new Date(agora()).toISOString(),
      });
      continue;
    }

    const versaoDoItem = item.versao;
    /** O payload como vai ao servidor (migrado e com as referências trocadas pelos valores). @param {unknown} p */
    const montar = (p) => {
      const migrado = versaoDoItem < def.versao && typeof def.migrar === 'function' ? def.migrar(p, versaoDoItem) : p;
      return resolverReferencias(migrado, resultados);
    };
    /** @param {unknown} erro */
    const naoMontou = (erro) =>
      precisaDeAtencao(/** @type {ItemDaFila} */ (item), {
        codigo: erro instanceof ErroDeReferencia ? 'REFERENCIA_SEM_VALOR' : 'MIGRACAO_FALHOU',
        mensagem: t("sync.naoFoiPossivelMontarEsteRegistroPara", "Não foi possível montar este registro para envio."),
        em: new Date(agora()).toISOString(),
      });
    // Confere antes de tomar o item (com o payload leve): o que não dá para montar vai para "precisa de atenção"
    // sem o item passar a "confirmando envio".
    try {
      montar(item.payload);
    } catch (erro) {
      await naoMontou(erro);
      continue;
    }

    if (!mesmaSessao(dono)) return fim();
    // A partir daqui o servidor pode receber: o item passa a "confirmando envio"
    // (não se exclui nem se edita até o servidor responder). Tomado de forma
    // exclusiva: se foi editado depois desta leitura, não sai nesta passada.
    const montado = item;
    const tomado = await exclusivo(async () => {
      const fresco = await fila.ler(montado.id, LEVE);
      if (!fresco || fresco.estado !== 'pendente' || (fresco.revisao ?? 0) !== (montado.revisao ?? 0)) return null;
      if (reservadoPeloEnvioDireto(fresco)) return null;
      // Reserva vencida (o app fechou com o envio direto no ar): a passada assume o item.
      if (fresco.direto_ate || fresco.reserva_de) {
        delete fresco.direto_ate;
        delete fresco.reserva_de;
        fresco.tentado = true;
        fresco.tentado_em = fresco.tentado_em ?? fresco.criado_em;
        await fila.gravar(fresco);
      } else if (!fresco.tentado) {
        fresco.tentado = true;
        fresco.tentado_em = fresco.tentado_em ?? new Date(agora()).toISOString();
        await fila.gravar(fresco);
      }
      return fresco;
    });
    if (!tomado) {
      parar(montado);
      continue;
    }
    item = tomado;
    // Só agora os bytes de foto e áudio: o item que vai ao servidor é o único lido completo.
    /** @type {ItemDaFila|undefined} */
    let completo;
    try {
      completo = await fila.ler(item.id);
    } catch {
      // A foto ou o áudio guardado não abre no aparelho: a pessoa decide ("Tentar de novo" ou "Excluir").
      await precisaDeAtencao(item, {
        codigo: 'ARQUIVO_ILEGIVEL',
        mensagem: t("sync.naoFoiPossivelLerAFotoOu", "Não foi possível ler a foto ou o áudio deste registro no aparelho."),
        em: new Date(agora()).toISOString(),
      });
      continue;
    }
    if (!completo) continue; // descartado pela pessoa enquanto era tomado
    let payload;
    try {
      payload = montar(completo.payload);
    } catch (erro) {
      await naoMontou(erro);
      continue;
    }
    try {
      const resultado = await def.enviar(payload, {
        operationId: item.id,
        empresaId: item.empresa_id,
        registrarProgresso: async (p) => {
          const alvo = /** @type {ItemDaFila} */ (item);
          alvo.progresso = { ...(alvo.progresso ?? {}), ...p };
          await exclusivo(async () => {
            const fresco = await fila.ler(alvo.id, LEVE);
            if (fresco) await fila.gravar({ ...fresco, progresso: alvo.progresso });
          });
        },
      });
      await gravarSeAindaNaFila({
        ...item,
        payload: semPartesPesadas(item.payload),
        estado: 'enviado',
        resultado: JSON.parse(JSON.stringify(resultado ?? null)),
        enviado_em: new Date(agora()).toISOString(),
        ultimo_erro: null,
      });
      resultados.set(item.id, resultado);
      (def.atualiza ?? []).forEach((chave) => atualizar.add(chave));
      (def.consultas ?? []).forEach((chave) => consultas.add(chave));
      emitir();
    } catch (erro) {
      const tipoDeFalha = classificarFalhaDeEnvio(erro);
      if (tipoDeFalha === 'sessao') {
        // D-PROD-337: a sessão venceu (ou o servidor recusou o login): o item diz o motivo na janela Sincronização.
        // Antes nada era gravado e a fila ficava "aguardando" sem explicação.
        await gravarSeAindaNaFila({
          ...item,
          ultimo_erro: { codigo: 'SESSAO_VENCIDA', mensagem: t("sync.oAcessoDesteCelularVenceuSaiaE", "O acesso deste celular venceu: saia e entre de novo para enviar."), em: new Date(agora()).toISOString(), falha: 'sessao' },
        });
        emitir();
        return fim();
      }
      const tentativas = item.tentativas + 1;
      if (tipoDeFalha === 'rede') {
        // D-PROD-337: a falha de REDE fica marcada (`falha: 'rede'`): quando a internet volta, ou a pessoa pede
        // "Enviar agora", a espera acaba (`liberarEsperaDeRede`).
        await gravarSeAindaNaFila({ ...item, tentativas, proxima_tentativa_em: agora() + esperaDepoisDe(tentativas), ultimo_erro: { ...resumoDoErro(erro), falha: 'rede' } });
        emitir();
        // Sem rede para um, sem rede para os outros: para a passada.
        return fim();
      }
      if (tipoDeFalha === 'servidor' && tentativas < TENTATIVAS_COM_ERRO_DO_SERVIDOR) {
        await gravarSeAindaNaFila({ ...item, tentativas, proxima_tentativa_em: agora() + esperaDepoisDe(tentativas), ultimo_erro: resumoDoErro(erro) });
        parar(item);
        emitir();
        continue;
      }
      await precisaDeAtencao({ ...item, tentativas }, resumoDoErro(erro));
    }
  }

  await limparEnviadosAntigos(fila);
  return fim();
};

/** @param {PortaDaFila} fila */
const limparEnviadosAntigos = async (fila) => {
  const todos = await fila.listarResumo();
  const citados = new Set(todos.filter((i) => i.estado !== 'enviado').flatMap((i) => i.referencias ?? []));
  const limite = agora() - GUARDAR_ENVIADO_MS;
  for (const item of todos) {
    if (item.estado !== 'enviado' || citados.has(item.id)) continue;
    const quando = Date.parse(item.enviado_em ?? '') || 0;
    if (quando < limite) await fila.remover(item.id);
  }
};

/**
 * D-PROD-335 — há na fila desta sessão algum registro esperando envio cujo tipo ninguém registrou ainda (o módulo
 * que sabe enviá-lo carrega sob demanda)? A passada carrega esses módulos antes de enviar.
 */
export const temTipoSemRegistroNaFila = async () => {
  const fila = portaDaFila();
  if (!fila || !sessao) return false;
  return (await fila.listarResumo()).some((i) => eDaSessao(i) && i.estado !== 'enviado' && !TIPOS.has(i.tipo));
};

/**
 * Quantos registros desta sessão esperam envio e quantos precisam de atenção — sem ler payload nenhum (o que roda de
 * minuto em minuto e no "sair da conta").
 * @returns {Promise<{aguardando: number, atencao: number}>}
 */
export const contagemDaFila = async () => {
  const fila = portaDaFila();
  if (!fila || !sessao) return { aguardando: 0, atencao: 0 };
  // Só os números, contados no banco (o item da tela que está sendo enviado agora não conta como esperando).
  const r = await fila.contar(sessao.cliente_id);
  return {
    aguardando: r.pendente - r.pendentesComReserva.filter(reservadoPeloEnvioDireto).length,
    atencao: r.atencao,
  };
};

/**
 * O que está na fila desta sessão, para a tela (com o conteúdo de cada registro, sem os bytes de foto e áudio).
 * @returns {Promise<ResumoDaFila>}
 */
export const resumoDaFila = async () => {
  const fila = portaDaFila();
  // D-PROD-308: o item que a tela está enviando agora (envio direto) não conta como esperando.
  const itens =
    fila && sessao
      ? (await fila.listar({ semArquivos: true, semEnviados: true }))
          .filter(eDaSessao)
          .filter((i) => i.estado !== 'enviado' && !reservadoPeloEnvioDireto(i))
          .sort(emOrdem)
      : [];
  return {
    aguardando: itens.filter((i) => i.estado === 'pendente').length,
    atencao: itens.filter((i) => i.estado === 'atencao').length,
    enviando: Boolean(passadaEmCurso),
    itens: itens.map((i) => ({
      id: i.id,
      tipo: i.tipo,
      rotulo: i.rotulo,
      estado: i.estado,
      criado_em: i.criado_em,
      tentativas: i.tentativas,
      ultimo_erro: i.ultimo_erro,
      esperando: i.estado === 'pendente' && i.proxima_tentativa_em > agora(),
      confirmando: i.estado === 'pendente' && Boolean(i.tentado),
      progresso: i.progresso ?? {},
      // D-PROD-328: o conteúdo, para o "Ver detalhes" da fila única.
      payload: i.payload,
      proxima_tentativa_em: i.proxima_tentativa_em ?? 0,
    })),
  };
};

/**
 * Registros desta sessão ainda não confirmados, de um tipo — para a tela
 * mostrar na hora o que foi feito sem internet.
 *
 * @param {string} tipo
 * @returns {Promise<Array<{operationId: string, payload: unknown, estado: string, criado_em: string,
 *   tentado: boolean, progresso: Record<string, any>}>>}
 */
export const registrosAguardandoDoTipo = async (tipo) => {
  const fila = portaDaFila();
  if (!fila || !sessao) return [];
  return (await fila.listar({ semArquivos: true, tipo, semEnviados: true }))
    // D-PROD-308: o item que a tela está enviando agora (envio direto) não aparece como
    // "aguardando": a tela já mostra o resultado quando o servidor responder.
    .filter((i) => eDaSessao(i) && i.tipo === tipo && i.estado !== 'enviado' && !reservadoPeloEnvioDireto(i))
    .sort(emOrdem)
    .map((i) => ({
      operationId: i.id,
      payload: i.payload,
      estado: i.estado,
      criado_em: i.criado_em,
      // Já tentou subir: o servidor pode ter gravado (ou gravado parte, ver `progresso`).
      tentado: Boolean(i.tentado),
      progresso: i.progresso ?? {},
    }));
};

/**
 * D-PROD-318: o registro do aparelho (de `registrosDoAparelhoDoTipo`) aparece na tela como "aguardando envio"?
 *  - nunca tentou subir: sim (o servidor não o tem);
 *  - tentou e não teve resposta: sem internet sim (a lista guardada é de antes, não pode tê-lo); com internet não —
 *    a lista do servidor pode já tê-lo e não há como casar os dois; a próxima passada confirma em segundos;
 *  - confirmado: não (aparece com o que o servidor devolveu, até a lista do servidor trazê-lo).
 * @param {{ estado: string, tentado: boolean }} r
 */
export const mostrarComoAguardando = (r) =>
  r.estado !== 'enviado' && r.estado !== 'atencao' && (!r.tentado || (typeof navigator !== 'undefined' && navigator.onLine === false));

/** D-PROD-318: por quanto tempo um registro já confirmado continua na visão da tela (até a lista do servidor o trazer). */
export const JANELA_CONFIRMADO_NA_TELA_MS = 30 * 60 * 1000;

/**
 * D-PROD-318 — Etapa 4 (a tela nunca "pisca"): os registros deste tipo que a tela deve mostrar a partir do aparelho,
 * com o que se sabe deles no servidor, para quem mistura com a lista do servidor casar pelo id e nunca deixar um
 * buraco nem mostrar em dobro:
 *  - os que esperam envio (como `registrosAguardandoDoTipo`), inclusive os já tentados (`tentado`);
 *  - os CONFIRMADOS há pouco (`JANELA_CONFIRMADO_NA_TELA_MS`), com o `resultado` do servidor: a lista do servidor
 *    na tela pode ser de antes da confirmação, e sem eles o registro sumiria até ela ser relida.
 * Fora: o item que a tela está enviando agora (envio direto: a tela mostra a resposta).
 * @param {string} tipo
 * @returns {Promise<Array<{operationId: string, payload: unknown, estado: string, criado_em: string,
 *   tentado: boolean, tentado_em: string|null, enviado_em: string|null, progresso: Record<string, any>, resultado: unknown,
 *   ultimo_erro: ItemDaFila['ultimo_erro']}>>}
 */
export const registrosDoAparelhoDoTipo = async (tipo) => {
  const fila = portaDaFila();
  if (!fila || !sessao) return [];
  const limite = agora() - JANELA_CONFIRMADO_NA_TELA_MS;
  return (await fila.listar({ semArquivos: true, tipo }))
    .filter((i) => eDaSessao(i) && i.tipo === tipo && !reservadoPeloEnvioDireto(i))
    .filter((i) => i.estado !== 'enviado' || (Date.parse(i.enviado_em ?? '') || 0) >= limite)
    .sort(emOrdem)
    .map((i) => ({
      operationId: i.id,
      payload: i.payload,
      estado: i.estado,
      criado_em: i.criado_em,
      tentado: Boolean(i.tentado) || i.estado === 'enviado',
      // Desde quando o servidor pode ter o registro (a primeira tentativa); sem o campo (fila antiga), a criação.
      tentado_em: i.tentado || i.estado === 'enviado' ? (i.tentado_em ?? i.criado_em) : null,
      enviado_em: i.estado === 'enviado' ? (i.enviado_em ?? null) : null,
      progresso: i.progresso ?? {},
      resultado: i.estado === 'enviado' ? i.resultado : undefined,
      // D-PROD-741: por que o servidor recusou, para a tela dizer se é conflito ou recusa.
      ultimo_erro: i.ultimo_erro ?? null,
    }));
};

/**
 * Situação de um registro na fila desta sessão:
 *  - 'aguardando'   nunca tentou subir: pode excluir ou editar;
 *  - 'confirmando'  tentou e o servidor não respondeu: espera;
 *  - 'atencao'      o servidor recusou;
 *  - 'enviado'      está no servidor;
 *  - null           não está na fila.
 * @param {string} id
 * @returns {Promise<'aguardando'|'confirmando'|'atencao'|'enviado'|null>}
 */
export const situacaoNaFila = async (id) => {
  const fila = portaDaFila();
  const item = fila && id ? await fila.ler(id, LEVE) : undefined;
  if (!item || !eDaSessao(item)) return null;
  if (item.estado === 'enviado' || item.estado === 'atencao') return item.estado;
  return item.tentado ? 'confirmando' : 'aguardando';
};

/**
 * Por que este registro guardado não foi ao servidor agora, para a tela dizer o motivo certo:
 *  - 'atencao'       há um registro antes dele, do mesmo lugar (ou que ele cita), que o servidor recusou: só sobe
 *                    depois que a pessoa resolver ou excluir aquele em Sincronização, mesmo com internet;
 *  - 'sem_internet'  o aparelho está sem conexão;
 *  - 'na_vez'        espera a vez ou outra tentativa, e sobe sozinho;
 *  - null            não está esperando (já subiu, ou não está na fila).
 * @param {string} id
 * @returns {Promise<'atencao'|'sem_internet'|'na_vez'|null>}
 */
export const motivoDaEspera = async (id) => {
  const fila = portaDaFila();
  if (!fila || !sessao || !id) return null;
  const itens = (await fila.listarResumo()).filter((i) => eDaSessao(i) && i.estado !== 'enviado');
  const alvo = itens.find((i) => i.id === id);
  if (!alvo) return null;
  const independente = (/** @type {ItemDaFila} */ i) => TIPOS.get(i.tipo)?.independente === true;
  // Quem segura quem, como na passada: o que o item cita e, na ordem, o que veio antes no mesmo recurso.
  const vistos = new Set([alvo.id]);
  const aOlhar = [alvo];
  while (aOlhar.length) {
    const atual = /** @type {ItemDaFila} */ (aOlhar.pop());
    if (atual.estado === 'atencao') return 'atencao';
    for (const i of itens) {
      if (vistos.has(i.id)) continue;
      const mesmoRecurso = !independente(atual) && !independente(i) && emOrdem(i, atual) < 0 && (i.recursos ?? []).some((r) => (atual.recursos ?? []).includes(r));
      if (!mesmoRecurso && !(atual.referencias ?? []).includes(i.id)) continue;
      vistos.add(i.id);
      aOlhar.push(i);
    }
  }
  return online() ? 'na_vez' : 'sem_internet';
};

/** Há registro desta sessão que ainda não chegou ao servidor? (aviso ao sair) */
export const temRegistrosNaoEnviados = async () => {
  const r = await contagemDaFila();
  return r.aguardando + r.atencao > 0;
};

/**
 * Há algo na fila do aparelho que ainda não subiu, de QUALQUER sessão? Para a abertura do app, antes de a sessão
 * estar montada: só diz se vale reler as telas com a fila (quem mostra continua filtrando pela sessão).
 */
export const haAlgoNaFilaDoAparelho = async () => {
  const fila = portaDaFila();
  if (!fila) return false;
  return (await fila.listarResumo()).some((item) => item.estado !== 'enviado');
};

/**
 * "Tentar de novo": o item volta para a fila (ex.: a pessoa deu entrada no
 * estoque que faltava). Só itens desta sessão.
 * @param {string} id
 */
export const tentarDeNovo = (id) => exclusivo(() => tentarDeNovoJa(id));

/** @param {string} id */
const tentarDeNovoJa = async (id) => {
  const fila = portaDaFila();
  const item = fila ? await fila.ler(id, LEVE) : undefined;
  if (!fila || !item || !eDaSessao(item) || item.estado === 'enviado') return false;
  const def = TIPOS.get(item.tipo);
  let payload = item.payload;
  if (item.estado === 'atencao' && typeof def?.reajustar === 'function') {
    try {
      payload = await def.reajustar(item.payload, { ultimoErro: item.ultimo_erro, progresso: item.progresso ?? {} });
    } catch (erro) {
      // Sem conseguir reajustar (sem rede, por exemplo): continua em atenção, com o motivo.
      await fila.gravar({ ...item, ultimo_erro: resumoDoErro(erro) });
      emitir();
      return false;
    }
  }
  await fila.gravar({
    ...item,
    payload: copiaComoNaFila(payload ?? null),
    referencias: [...referenciasNoPayload(payload)],
    estado: 'pendente',
    tentativas: 0,
    proxima_tentativa_em: 0,
  });
  emitir();
  agendarSincronizacao(0);
  return true;
};

/**
 * Descartar: a pessoa decidiu que este registro não vai ao servidor. Única
 * forma de um item não enviado sair da fila. Quem dependia dele vai para
 * "precisa de atenção" na próxima passada.
 * @param {string} id @param {{ mesmoSemResposta?: boolean, juntando?: string[] }} [opcoes] `juntando`: ver `alterarNaFila`
 */
export const descartarDaFila = (id, opcoes = {}) => exclusivo(() => descartarDaFilaJa(id, opcoes));

/** @param {string} id @param {{ mesmoSemResposta?: boolean, juntando?: string[] }} [opcoes] */
const descartarDaFilaJa = async (id, opcoes = {}) => {
  const fila = portaDaFila();
  const item = fila ? await fila.ler(id, LEVE) : undefined;
  if (!fila || !item || !eDaSessao(item) || item.estado === 'enviado') return false;
  // Já tentou subir e o servidor não respondeu: pode ter gravado. Só depois da
  // resposta (enviado, ou recusado → atenção) dá para decidir — a não ser que a
  // pessoa, avisada disso, decida tirar assim mesmo (D-PROD-328: nada fica preso
  // na fila sem saída; o id do aparelho impede a duplicata se ele já tiver chegado).
  if (item.estado === 'pendente' && item.tentado && !opcoes.mesmoSemResposta) return false;
  // D-PROD-311: só o ÚLTIMO da sequência sai. Com um registro posterior que depende deste
  // (o lançamento seguinte do mesmo cocho), excluir este deixaria o outro órfão ("precisa de
  // atenção" ao voltar a internet): a pessoa exclui primeiro o mais recente.
  const saem = await quemSaiJunto(fila, id, opcoes.juntando);
  if (!saem) return false;
  for (const outro of [...saem.reverse(), id]) await fila.remover(outro);
  emitir();
  return true;
};

/**
 * Os dependentes deste registro, quando todos podem sair com ele; `null` = há um que não foi citado, ou que já pode ter subido.
 * @param {PortaDaFila} fila @param {string} id @param {string[]} [juntando] @returns {Promise<string[]|null>}
 */
const quemSaiJunto = async (fila, id, juntando = []) => {
  const dependentes = dependentesDe(id, (await fila.listarResumo()).filter(eDaSessao));
  return dependentes.every((i) => juntando.includes(i.id) && podeAlterar(i)) ? dependentes.map((i) => i.id) : null;
};

/**
 * D-PROD-298 — dá para editar este registro na fila? Só quando o servidor
 * certamente não tem nada dele:
 *  - esperando e nunca tentou subir; ou
 *  - recusado ("precisa de atenção") sem nenhum passo confirmado (`progresso`
 *    vazio) — a recusa não gravou nada.
 * @param {ItemDaFila} item
 */
const podeAlterar = (item) =>
  (item.estado === 'pendente' && !item.tentado) ||
  (item.estado === 'atencao' && Object.keys(item.progresso ?? {}).length === 0);

/**
 * Corrige o registro na fila: o payload novo toma o lugar do antigo, na MESMA
 * posição (sequência) e com o MESMO código. Quem cita este registro continua
 * citando. Devolve false quando não dá mais (subindo, já enviado, passo já
 * confirmado no servidor).
 *
 * @param {string} id
 * @param {unknown} payload
 * @param {{ rotulo?: string, juntando?: string[] }} [opcoes] `juntando`: os que dependem deste e já estão no payload novo;
 *   saem da fila com a correção gravada. Qualquer outro dependente continua impedindo.
 */
export const alterarNaFila = (id, payload, opcoes = {}) => exclusivo(() => alterarNaFilaJa(id, payload, opcoes));

/** @param {string} id @param {unknown} payload @param {{ rotulo?: string, juntando?: string[] }} opcoes */
const alterarNaFilaJa = async (id, payload, opcoes) => {
  const fila = portaDaFila();
  const item = fila ? await fila.ler(id, LEVE) : undefined;
  if (!fila || !item || !eDaSessao(item) || !podeAlterar(item)) return false;
  // D-PROD-311: com um registro posterior que depende deste (o lançamento seguinte do cocho
  // foi feito com o fechamento e a sobra DESTE), editar este deixaria o outro errado.
  const saem = await quemSaiJunto(fila, id, opcoes.juntando);
  if (!saem) return false;
  const def = TIPOS.get(item.tipo);
  if (!def) return false;
  const referencias = [...referenciasNoPayload(payload)];
  if (referencias.includes(id)) return false;
  await fila.gravar({
    ...item,
    payload: copiaComoNaFila(payload ?? null),
    versao: def.versao,
    recursos: recursosDe(def, payload),
    referencias,
    rotulo: typeof opcoes.rotulo === 'string' && opcoes.rotulo.trim() ? opcoes.rotulo.trim().slice(0, 160) : rotuloDe(def, payload),
    estado: 'pendente',
    // D-PROD-307: corrigido, é um registro que o servidor ainda não tem (`podeAlterar` exige
    // que nada tenha sido confirmado): volta a "aguardando" — editável e excluível — em vez de
    // ficar em "confirmando envio" (preso até um envio responder, dias sem internet).
    tentado: false,
    revisao: (item.revisao ?? 0) + 1,
    tentativas: 0,
    proxima_tentativa_em: 0,
    ultimo_erro: null,
  });
  for (const outro of saem.reverse()) await fila.remover(outro);
  emitir();
  agendarSincronizacao();
  return true;
};

/**
 * Registros desta sessão, ainda não enviados, que citam este (o 2º lançamento
 * do cocho cita o 1º). Para a tela avisar antes de excluir.
 * @param {string} id
 * @returns {Promise<Array<{id: string, rotulo: string}>>}
 */
export const dependentesNaFila = async (id) => {
  const fila = portaDaFila();
  if (!fila || !sessao) return [];
  return dependentesDe(id, (await fila.listarResumo()).filter(eDaSessao)).map((i) => ({ id: i.id, rotulo: i.rotulo }));
};

/**
 * D-PROD-311 — registros desta sessão, ainda não enviados, que mexem em algum destes recursos
 * (ex.: `estoque:<local>`): o que foi feito sem internet depois de um registro que já está no
 * servidor. Quem quer desfazer esse registro sem internet confere aqui antes.
 * @param {string[]} recursos
 */
export const pendentesNosRecursos = async (recursos) => {
  const fila = portaDaFila();
  if (!fila || !sessao || !recursos.length) return [];
  return (await fila.listarResumo())
    .filter((i) => eDaSessao(i) && i.estado !== 'enviado' && TIPOS.get(i.tipo)?.independente !== true)
    .filter((i) => (i.recursos ?? []).some((r) => recursos.includes(r)))
    .sort(emOrdem)
    .map((i) => ({ id: i.id, rotulo: i.rotulo }));
};

/**
 * D-PROD-311 — quem, na fila, depende deste registro: os que o CITAM (referência) e os que
 * vieram DEPOIS no mesmo recurso (o lançamento seguinte do mesmo cocho, o que tirou do
 * estoque que a transferência trouxe). Tipo marcado `independente` (a leitura de cocho) não
 * prende nem é preso pela ordem do recurso.
 * @param {string} id
 * @param {ItemDaFila[]} itens
 */
const dependentesDe = (id, itens) => {
  const alvo = itens.find((i) => i.id === id);
  const independente = (/** @type {ItemDaFila} */ i) => TIPOS.get(i.tipo)?.independente === true;
  return itens
    .filter((i) => i.id !== id && i.estado !== 'enviado')
    .filter((i) => {
      if ((i.referencias ?? []).includes(id)) return true;
      if (!alvo || independente(alvo) || independente(i)) return false;
      return emOrdem(alvo, i) < 0 && (i.recursos ?? []).some((r) => (alvo.recursos ?? []).includes(r));
    })
    .sort(emOrdem);
};

/**
 * Etapa 1c do SQLite (achado 2.5 da segunda revisão): itens ANTIGOS da fila (gravados antes da etapa 1b) ainda têm
 * foto e áudio em `data:` dentro do payload — uma linha de vários MB lida a cada olhada na fila. Uma vez por abertura,
 * cada um deles que ainda espera envio passa pelo `aliviar` do seu tipo (o conteúdo vira Blob, que o armazenamento
 * guarda em arquivo), um por vez, na vez da fila (`exclusivo`). Não mexe no item que uma passada ou o envio direto
 * está levando agora (fica para a próxima abertura) nem em tipo que não declara `aliviar`. Nunca lança.
 * @returns {Promise<number>} quantos itens ficaram leves
 */
export const aliviarAnexosAntigos = async () => {
  const fila = portaDaFila();
  if (!fila) return 0;
  let aliviados = 0;
  try {
    for (const id of await fila.idsComDataUrl()) {
      const mudou = await exclusivo(async () => {
        if (passadaEmCurso) return false;
        const item = await fila.ler(id, LEVE);
        if (!item || item.estado === 'enviado' || reservadoPeloEnvioDireto(item)) return false;
        const def = TIPOS.get(item.tipo);
        if (typeof def?.aliviar !== 'function') return false;
        const leve = def.aliviar(item.payload);
        if (!leve) return false;
        await fila.gravar({ ...item, payload: leve });
        return true;
      });
      if (mudou) aliviados += 1;
    }
  } catch (erro) {
    console.warn('[sincronização] itens antigos da fila não foram aliviados (tenta de novo na próxima abertura):', erro);
  }
  if (aliviados) emitir();
  return aliviados;
};

/**
 * O payload COMPLETO (com os bytes de foto e áudio) de um registro desta sessão — para a tela mostrar o anexo que
 * espera envio. Só de um registro, quando a tela precisa.
 * @param {string} id
 */
export const payloadCompletoNaFila = async (id) => {
  const fila = portaDaFila();
  const item = fila && id ? await fila.ler(id) : undefined;
  return item && eDaSessao(item) ? item.payload : undefined;
};

/**
 * O registro da fila desta sessão (para a tela abrir o formulário de edição).
 * @param {string} id
 */
export const registroNaFila = async (id) => {
  const fila = portaDaFila();
  const item = fila && id ? await fila.ler(id) : undefined;
  if (!item || !eDaSessao(item) || item.estado === 'enviado') return null;
  return { operationId: item.id, tipo: item.tipo, payload: item.payload, estado: item.estado, podeAlterar: podeAlterar(item), progresso: item.progresso ?? {} };
};

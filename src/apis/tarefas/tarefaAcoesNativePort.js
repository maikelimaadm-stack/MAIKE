/**
 * D-PROD-396 — ações e comentários da tarefa pelo MOTOR de sincronização (com e sem internet).
 *
 * Dois tipos de envio (nomes em `tiposDeEnvio.js`; nunca mudam):
 *  - `tarefa.acao`: iniciar, pausar, retomar, concluir, reabrir, cancelar (`POST …/:id/acoes`);
 *  - `tarefa.comentario`: texto, foto e/ou áudio (`POST …/:id/comentarios`), com o id gerado no aparelho.
 *
 * As AÇÕES tocam o recurso `tarefa:<id>` e NÃO são independentes: o que se faz numa tarefa sai na ordem em que foi
 * feito (Iniciar → Pausar → Retomar…). O COMENTÁRIO é independente: não espera as ações nem as segura. Um comentário
 * recusado (ex.: áudio grande demais) não pode travar os botões da tarefa até alguém descartá-lo. O servidor deduplica
 * pelo `operation_id`: reenviar nunca grava duas vezes.
 *
 * Tarefa criada sem internet que ainda não subiu: a ação e o comentário esperam a criação (a fila antiga de
 * cadastros). A ação espera também a EDIÇÃO dessa tarefa que está na fila antiga: a edição leva a versão que a pessoa
 * viu, e a ação, indo antes, mudaria a versão (a edição voltaria como conflito). Ver `esperar` no motor.
 *
 * O caminho HTTP vive só em `lancamentoTarefaNativePort.js` (porta única); aqui ficam o envio e a leitura da fila.
 */

import { listarItensDaFilaDeEntidades } from '@/lib/offline/offlineEntityRuntime';
import {
  registrarTipoDeEnvio,
  registrosAguardandoDoTipo,
  registrosDoAparelhoDoTipo,
} from '@/lib/offline/sincronizacao/motorDeSincronizacao';
import { TIPO_ACAO_TAREFA, TIPO_COMENTARIO_TAREFA } from '@/lib/offline/sincronizacao/tiposDeEnvio';
import { STATUS_TAREFA, aplicarAcaoLocal, eventoDaAcao, rotuloDaAcao, transicaoPermitida } from '@/lib/tarefas/regrasDaTarefa';
import { ENTIDADE_OFFLINE, operacoesDaTarefa } from './lancamentoTarefaNativePort.js';

/** @param {unknown} texto */
const comMaiuscula = (texto) => {
  const t = typeof texto === 'string' ? texto.trim() : '';
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
};

/**
 * A mensagem do servidor ("para cancelar a tarefa, escreva o motivo") vai junto para a lista de envio ("precisa de
 * atenção"): o código do app sozinho diria só "a operação falhou".
 * @param {unknown} erro
 */
const levarMensagemDoServidor = (erro) => {
  const doServidor = comMaiuscula(/** @type {any} */ (erro)?.cause?.message);
  if (!doServidor || !erro || typeof erro !== 'object') return;
  try {
    /** @type {any} */ (erro).mensagemDaFila = `${doServidor}.`.replace(/\.\.$/, '.');
  } catch {
    // objeto travado: fica a mensagem do app
  }
};

/** Recurso da tarefa: o que se faz nela sai na ordem. @param {unknown} tarefaId */
export const recursoDaTarefa = (tarefaId) => `tarefa:${String(tarefaId ?? '')}`;

/**
 * A tarefa tem criação (ou, com `comEdicao`, edição) esperando envio na fila antiga de cadastros? Só o que AGUARDA
 * conta: o que o servidor recusou espera a pessoa decidir e não pode prender a ação para sempre.
 * @param {unknown} tarefaId @param {{ comEdicao?: boolean }} [opcoes]
 */
export const tarefaComPendenciaNaFilaAntiga = async (tarefaId, { comEdicao = true } = {}) => {
  if (typeof tarefaId !== 'string' || !tarefaId) return false;
  const itens = await listarItensDaFilaDeEntidades();
  return itens.some(
    (f) =>
      f.entidade === ENTIDADE_OFFLINE &&
      f.situacao === 'aguardando' &&
      (f.operacao === 'create' || (comEdicao && f.operacao === 'update')) &&
      (f.registroId === tarefaId || (typeof f.dados?.id === 'string' && f.dados.id === tarefaId))
  );
};

/** @param {any} p */
const tituloDe = (p) => (typeof p?.titulo === 'string' && p.titulo.trim() ? p.titulo.trim() : 'sem título');

/**
 * Registra os dois tipos no motor. Roda ao carregar este arquivo; exportado para os testes (que zeram o motor).
 */
export const registrarEnviosDaTarefa = () => {
  registrarTipoDeEnvio({
    tipo: TIPO_ACAO_TAREFA,
    versao: 1,
    offline: true,
    recursos: (p) => [recursoDaTarefa(p?.tarefa_id)],
    rotulo: (p) => `Tarefa ${tituloDe(p)}: ${rotuloDaAcao(p?.acao) || 'ação'}`,
    // O mapa relê as tarefas e o histórico quando a ação chega ao servidor.
    atualiza: ['tarefas', 'historicoTarefa'],
    esperar: (p) => tarefaComPendenciaNaFilaAntiga(p?.tarefa_id, { comEdicao: true }),
    enviar: async (p, { operationId }) => {
      try {
        return await operacoesDaTarefa.acao(p.tarefa_id, p, operationId);
      } catch (erro) {
        levarMensagemDoServidor(erro);
        throw erro;
      }
    },
  });

  registrarTipoDeEnvio({
    tipo: TIPO_COMENTARIO_TAREFA,
    versao: 1,
    offline: true,
    recursos: (p) => [recursoDaTarefa(p?.tarefa_id)],
    rotulo: (p) => `Tarefa ${tituloDe(p)}: comentário`,
    // Independente: o comentário não entra na ordem das ações (ver o cabeçalho).
    independente: true,
    atualiza: ['tarefas', 'historicoTarefa'],
    // O comentário não leva versão: só espera a tarefa existir no servidor.
    esperar: (p) => tarefaComPendenciaNaFilaAntiga(p?.tarefa_id, { comEdicao: false }),
    enviar: async (p, { operationId }) => {
      try {
        return await operacoesDaTarefa.comentar(p.tarefa_id, p, operationId);
      } catch (erro) {
        levarMensagemDoServidor(erro);
        throw erro;
      }
    },
  });
};

registrarEnviosDaTarefa();

/**
 * D-PROD-396 — as tarefas com as ações que o aparelho sabe e o servidor (ou a cópia guardada) ainda não mostra, na
 * ordem em que foram feitas, casando pelo id (nem buraco, nem em dobro):
 *  - ação esperando envio: aplicada por cima (`aplicarAcaoLocal`), com `_isOffline` e `_acoesAguardando`; se a tarefa
 *    já está no estado em que a ação a deixaria (o servidor já recebeu), não aplica de novo;
 *  - ação já confirmada há pouco: a tarefa que o servidor devolveu, se for mais nova que a da lista (a lista guardada
 *    pode ser de antes do envio);
 *  - ação recusada ("precisa de atenção"): não aplica (o servidor não aceitou).
 * Nunca grava nada: a cópia do aparelho continua só com o que o servidor respondeu.
 * @template {Record<string, any>} T
 * @param {T[]} tarefas
 * @returns {Promise<T[]>}
 */
export const comAcoesDoAparelho = async (tarefas) => {
  const lista = Array.isArray(tarefas) ? tarefas : [];
  if (!lista.length) return lista;
  let registros;
  try {
    registros = await registrosDoAparelhoDoTipo(TIPO_ACAO_TAREFA);
  } catch {
    return lista;
  }
  if (!registros.length) return lista;
  /** @type {Map<string, any>} */
  const porId = new Map(lista.map((t) => [String(t?.id), t]));
  // Lista que já passou por aqui (a lista das telas e, depois, a cópia do mapa): não aplica a fila de novo (somaria o
  // tempo trabalhado duas vezes numa sequência Pausar → Retomar).
  const jaAplicadas = new Set(lista.filter((t) => t?._acoesDoAparelho).map((t) => String(t.id)));
  let mudou = false;
  for (const r of registros) {
    const p = /** @type {any} */ (r.payload);
    const id = typeof p?.tarefa_id === 'string' ? p.tarefa_id : null;
    const atual = id ? porId.get(id) : null;
    if (!id || !atual) continue;
    if (r.estado === 'enviado') {
      const res = /** @type {any} */ (r.resultado);
      if (res && res.id === id && String(res.updated_date ?? '') > String(atual.updated_date ?? '')) {
        porId.set(id, { ...atual, ...res });
        mudou = true;
      }
      continue;
    }
    if (r.estado === 'atencao' || jaAplicadas.has(id)) continue;
    // A tarefa criada no aparelho ainda sem estado nasce Pendente (o servidor faz o mesmo).
    const status = atual.status || STATUS_TAREFA.PENDENTE;
    if (!transicaoPermitida(status, p.acao)) continue;
    porId.set(id, {
      ...aplicarAcaoLocal({ ...atual, status }, p),
      _isOffline: true,
      _acoesDoAparelho: true,
      _acoesAguardando: Number(atual._acoesAguardando ?? 0) + 1,
    });
    mudou = true;
  }
  return mudou ? /** @type {T[]} */ (lista.map((t) => porId.get(String(t?.id)) ?? t)) : lista;
};

/**
 * @typedef {{ operationId: string, acao: string, evento: string, motivo: string|null, observacao: string|null,
 *   data_evento: string|null, criado_em: string, estado: string }} AcaoAguardando
 */

/**
 * As ações desta tarefa que ainda não chegaram ao servidor (para o histórico mostrar "Aguardando envio"), na ordem.
 * `estado`: 'pendente' (vai quando tiver internet) ou 'atencao' (o servidor recusou; ver a janela Sincronização).
 * @param {string} tarefaId
 * @returns {Promise<AcaoAguardando[]>}
 */
export const acoesNaFilaDaTarefa = async (tarefaId) => {
  if (typeof tarefaId !== 'string' || !tarefaId) return [];
  const registros = await registrosAguardandoDoTipo(TIPO_ACAO_TAREFA);
  return registros
    .filter((r) => /** @type {any} */ (r.payload)?.tarefa_id === tarefaId)
    .map((r) => {
      const p = /** @type {any} */ (r.payload);
      return {
        operationId: r.operationId,
        acao: String(p?.acao ?? ''),
        evento: eventoDaAcao(String(p?.acao ?? '')),
        motivo: p?.motivo ?? null,
        observacao: p?.observacao ?? null,
        data_evento: p?.data_evento ?? null,
        criado_em: r.criado_em,
        estado: r.estado,
      };
    });
};

/**
 * Um comentário na forma pública (a mesma do servidor) a partir do que foi guardado no aparelho.
 * @param {any} p payload do comentário @param {{ operationId: string, criado_em: string, estado: string }} r
 */
export const comentarioDaFila = (p, r) => ({
  id: p?.id ?? `aguardando:${r.operationId}`,
  tarefa_id: p?.tarefa_id ?? null,
  empresa_id: p?.empresa_id ?? null,
  autor_id: p?.autor_id ?? null,
  autor_nome: p?.autor_nome ?? null,
  texto: p?.texto ?? null,
  anexos: (Array.isArray(p?.anexos) ? p.anexos : []).map((/** @type {any} */ a, /** @type {number} */ i) => ({
    id: `aguardando:${r.operationId}:${i}`,
    tipo: a?.tipo,
    url: a?.url,
    nome: a?.nome ?? null,
    duracao_segundos: a?.duracao_segundos ?? null,
    tamanho_bytes: a?.tamanho_bytes ?? null,
    mime: a?.mime ?? null,
  })),
  created_date: p?.criado_em ?? r.criado_em,
  createdAt: p?.criado_em ?? r.criado_em,
  _aguardando: true,
  _operationId: r.operationId,
  ...(r.estado === 'atencao' ? { _atencao: true } : {}),
});

/**
 * Os comentários desta tarefa que o aparelho sabe: os que esperam envio (`_aguardando`) e os confirmados há pouco
 * (como o servidor devolveu), para juntar à lista do servidor sem buraco nem repetição.
 * @param {string} tarefaId
 * @returns {Promise<{ aguardando: any[], confirmados: any[] }>}
 */
export const comentariosDoAparelho = async (tarefaId) => {
  if (typeof tarefaId !== 'string' || !tarefaId) return { aguardando: [], confirmados: [] };
  const registros = (await registrosDoAparelhoDoTipo(TIPO_COMENTARIO_TAREFA)).filter(
    (r) => /** @type {any} */ (r.payload)?.tarefa_id === tarefaId
  );
  return {
    aguardando: registros.filter((r) => r.estado !== 'enviado').map((r) => comentarioDaFila(r.payload, r)),
    confirmados: registros
      .filter((r) => r.estado === 'enviado' && r.resultado && typeof r.resultado === 'object')
      .map((r) => /** @type {any} */ (r.resultado)),
  };
};

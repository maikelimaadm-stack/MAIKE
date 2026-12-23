import { listarItensDaFilaDeEntidades } from "@/lib/offline/offlineEntityRuntime";
import { somarEdicao } from "@/lib/offline/somarEdicao";

/**
 * Lista Base1 com a fila offline por cima (D-PROD-337 / D-PROD-328).
 *
 * A lista do servidor continua sendo a fonte; por cima dela entram só as pendências
 * `aguardando` da entidade (create/update/delete ainda não enviados). `recusado` e
 * `retido` não entram: já não vão subir sozinhos, e a tela de Sincronização mostra.
 *
 * Função pura: não lê o aparelho nem muda os objetos de entrada.
 *
 * @typedef {{
 *   id: number|string,
 *   entidade: string,
 *   operacao: string,
 *   registroId: string|null,
 *   situacao: 'aguardando'|'recusado'|'retido',
 *   dados: Record<string, any>|null,
 *   empresaId: string|null,
 * }} PendenciaDaFila
 */

/**
 * @typedef {{
 *   entidade?: string|null,
 *   empresaId?: string|null,
 *   getRowId?: (item: any) => string,
 *   filterItem?: (item: any) => boolean,
 * }} OpcoesPendenciasListaBase1
 */

/** @param {any} item @returns {string} */
const idPadrao = (item) => (item?.id != null ? String(item.id) : "");

/**
 * Chaves temporárias que o aparelho põe no registro criado sem internet.
 * @param {any} obj @returns {string[]}
 */
const temposDe = (obj) =>
  [obj?.tempId, obj?._tempId, obj?.offline_id]
    .filter((v) => v != null && v !== "")
    .map((v) => String(v));

/**
 * Id que a pendência aponta: o registroId da fila ou o id dentro dos dados.
 * @param {PendenciaDaFila} f @returns {string|null}
 */
const idDaPendencia = (f) => {
  if (typeof f.registroId === "string" && f.registroId !== "") return f.registroId;
  const id = f.dados?.id;
  return id != null && id !== "" ? String(id) : null;
};

/**
 * Pendência `aguardando` que vale para esta lista (entidade e, se houver, empresa).
 * @param {PendenciaDaFila} f
 * @param {string|null} entidade
 * @param {string|null} empresaId
 */
const aplicavelNaLista = (f, entidade, empresaId) =>
  Boolean(f) &&
  f.entidade === entidade &&
  f.situacao === "aguardando" &&
  (!empresaId ||
    !f.empresaId ||
    f.empresaId === "__GLOBAL__" ||
    String(f.empresaId) === String(empresaId));

/**
 * Aplica as pendências na ordem de entrada da fila.
 *
 * - Itens criados offline ficam numa lista própria, no topo, na ordem da fila.
 * - Itens do servidor mantêm a ordem; update troca no lugar e delete tira.
 * - Um create que já está na resposta do servidor (por id ou tempId) não duplica.
 * - Update de linha que não está carregada é ignorado (sem PATCH parcial na lista).
 *
 * @template {Record<string, any>} T
 * @param {T[]} items linhas do servidor, na ordem da página
 * @param {PendenciaDaFila[]} pendencias fila completa (o filtro é feito aqui)
 * @param {OpcoesPendenciasListaBase1} [opcoes]
 * @returns {{ items: any[], deltaTotal: number, alterado: boolean }}
 */
export function aplicarPendenciasNaListaBase1(items, pendencias, opcoes = {}) {
  const base = Array.isArray(items) ? items : [];
  const entidade = opcoes.entidade ?? null;
  const empresaId = opcoes.empresaId ?? null;
  const getRowId = opcoes.getRowId ?? idPadrao;
  const filterItem = opcoes.filterItem ?? null;

  const aplicaveis = (Array.isArray(pendencias) ? pendencias : []).filter((f) =>
    aplicavelNaLista(f, entidade, empresaId),
  );
  if (aplicaveis.length === 0) return { items: base, deltaTotal: 0, alterado: false };

  /** @type {any[]} */
  const servidor = base.slice();
  /** @type {any[]} */
  const criados = [];
  let addedCount = 0;
  let removedCount = 0;

  /**
   * Acha a linha pelo id ou por tempId (o mesmo registro pode chegar com um ou com o outro).
   * @param {any[]} lista
   * @param {PendenciaDaFila} f
   * @param {string|null} id
   * @returns {number}
   */
  const indiceDe = (lista, f, id) => {
    const tempos = temposDe(f.dados);
    return lista.findIndex((item) => {
      if (id && getRowId(item) === id) return true;
      if (tempos.length === 0) return false;
      const tempoDoItem = temposDe(item);
      return tempoDoItem.some((t) => tempos.includes(t));
    });
  };

  for (const f of aplicaveis) {
    const id = idDaPendencia(f);

    if (f.operacao === "create") {
      const noServidor = indiceDe(servidor, f, id);
      if (noServidor >= 0) {
        const existing = servidor[noServidor];
        servidor[noServidor] = {
          ...somarEdicao(existing, f.dados),
          id: existing.id ?? id,
          _isOffline: true,
        };
        continue;
      }
      const jaCriado = indiceDe(criados, f, id);
      if (jaCriado >= 0) {
        const existing = criados[jaCriado];
        criados[jaCriado] = {
          ...somarEdicao(existing, f.dados),
          id: existing.id ?? id,
          _isOffline: true,
        };
        continue;
      }
      const novoId = id ?? temposDe(f.dados)[0] ?? `offline-${String(f.id)}`;
      const novo = { ...(f.dados ?? {}), id: novoId, _isOffline: true };
      if (filterItem && !filterItem(novo)) continue;
      criados.push(novo);
      addedCount += 1;
      continue;
    }

    if (f.operacao === "update") {
      const jaCriado = indiceDe(criados, f, id);
      if (jaCriado >= 0) {
        const existing = criados[jaCriado];
        const atualizado = {
          ...somarEdicao(existing, f.dados),
          id: existing.id ?? id,
          _isOffline: true,
        };
        if (filterItem && !filterItem(atualizado)) {
          criados.splice(jaCriado, 1);
          addedCount -= 1;
        } else {
          criados[jaCriado] = atualizado;
        }
        continue;
      }
      const noServidor = indiceDe(servidor, f, id);
      if (noServidor >= 0) {
        const existing = servidor[noServidor];
        servidor[noServidor] = {
          ...somarEdicao(existing, f.dados),
          id: existing.id ?? id,
          _isOffline: true,
        };
      }
      // Linha que não está carregada: não inventa linha a partir do PATCH parcial.
      continue;
    }

    if (f.operacao === "delete") {
      const jaCriado = indiceDe(criados, f, id);
      if (jaCriado >= 0) {
        criados.splice(jaCriado, 1);
        addedCount -= 1;
        continue;
      }
      const noServidor = indiceDe(servidor, f, id);
      if (noServidor >= 0) {
        servidor.splice(noServidor, 1);
        removedCount += 1;
      }
    }
  }

  return {
    items: [...criados, ...servidor],
    deltaTotal: addedCount - removedCount,
    alterado: true,
  };
}

/**
 * Lê a fila de entidades do aparelho. Sem fila (web, erro de leitura): lista vazia.
 * @returns {Promise<PendenciaDaFila[]>}
 */
export async function carregarPendenciasDaEntidade() {
  try {
    return /** @type {PendenciaDaFila[]} */ (await listarItensDaFilaDeEntidades());
  } catch {
    return [];
  }
}

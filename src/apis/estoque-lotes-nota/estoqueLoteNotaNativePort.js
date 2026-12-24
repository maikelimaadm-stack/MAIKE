/**
 * Porta nativa de EstoqueLoteNota (P5.4).
 *
 * D-PROD-161 (MAIKE-ESTOQUE-P0-01, F3): sem `create` e sem `delete`. Lote só
 * nasce de uma entrada (compra confirmada) ou de uma transferência, e nunca é
 * apagado (o backend responde 409). Como o adaptador offline só expõe as
 * operações que existem, não há como enfileirar essas escritas. Ficam a
 * leitura e o `update` — a renomeação do local (`local_estoque_nome`) feita
 * pelo FormularioPonto.
 */
import { nativeRequest } from '../_core/nativeHttpClient.js';
import {
  createOfflineEntityAdapter,
  offlineStorageDisponivel,
} from '@/lib/offline/offlineEntityRuntime';
import { registrarLeiturasOffline } from '@/lib/offline/leiturasOffline';
import { IDS_POR_CONFERENCIA, ordemPorCriacao, registrarListaIncremental } from '@/lib/offline/sincronizacaoIncremental';

const RESOURCE = 'EstoqueLoteNota';
const CAMINHO = '/estoque-lotes-nota';
export const ENTIDADE_OFFLINE = 'EstoqueLoteNota';

const ctx = (operation) => ({ operation, resource: RESOURCE });

const operacoesNativas = Object.freeze({
  list: (ordenacao) => {
    void ordenacao;
    return nativeRequest(CAMINHO, { autenticado: true }, ctx('listEstoqueLoteNota'));
  },
  filter: async (criterio) => {
    const chaves = Object.keys(criterio || {}).filter(
      (k) => criterio[k] !== undefined && criterio[k] !== null && criterio[k] !== ''
    );
    if (chaves.length === 1 && chaves[0] === 'id') {
      const item = await nativeRequest(
        `${CAMINHO}/${encodeURIComponent(String(criterio.id))}`,
        { autenticado: true },
        ctx('getEstoqueLoteNotaById')
      );
      return item ? [item] : [];
    }
    // D-PROD-874: o filtro sai da lista que o aparelho já sincroniza (só o que mudou), em vez de baixar outra.
    const lotes = /** @type {any} */ (await nativeRequest(CAMINHO, { autenticado: true }, ctx('filterEstoqueLoteNota')));
    return (Array.isArray(lotes) ? lotes : []).filter((lote) => chaves.every((k) => String(lote?.[k] ?? '') === String(criterio[k])));
  },
  update: (id, dados) =>
    nativeRequest(
      `${CAMINHO}/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: dados, autenticado: true },
      ctx('updateEstoqueLoteNota')
    ),
});

export const estoqueLoteNotaPort = offlineStorageDisponivel()
  ? createOfflineEntityAdapter({
      entityName: ENTIDADE_OFFLINE,
      operations: operacoesNativas,
      enabled: true,
      tenantScoped: true,
    })
  : operacoesNativas;

// D-PROD-294: leituras que as telas deste módulo fazem ao abrir — baixadas antes
// de o app abrir pela primeira vez (o caminho fica aqui, na porta do módulo).
registrarLeiturasOffline([
  '/estoque-lotes-nota',
]);

// D-PROD-874: `nativeRequest` pede só o que mudou e junta com a cópia do aparelho; quem usa a lista recebe todos os
// lotes, na ordem de sempre. O lote nunca é apagado: a conferência dos ids é de tempos em tempos.
registrarListaIncremental(CAMINHO, { mudancas: `${CAMINHO}/mudancas`, ordem: ordemPorCriacao, conferirSempreAte: IDS_POR_CONFERENCIA });

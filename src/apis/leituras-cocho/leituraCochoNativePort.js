/**
 * Porta nativa da Leitura de cocho (D-PROD-205), `/leituras-cocho`.
 *
 * A criação passa pela fila offline (o vaqueiro lê o cocho no pasto, muitas vezes
 * sem sinal): offline, a leitura entra no cache com id `offline_…` e vai ao
 * servidor no replay. O servidor tem o corpo FECHADO; por isso o `create` envia
 * só os campos da leitura (o replay acrescenta `created_date`, `updated_date`…).
 */
import { registrarListaIncremental, ordemPorDiaDaLeitura } from '@/lib/offline/sincronizacaoIncremental';
import { nativeRequest } from '../_core/nativeHttpClient.js';
import {
  createOfflineEntityAdapter,
  offlineStorageDisponivel,
} from '@/lib/offline/offlineEntityRuntime';
import { registrarLeiturasOffline } from '@/lib/offline/leiturasOffline';
import { registrarTipoDeEnvio } from '@/lib/offline/sincronizacao/motorDeSincronizacao';
import { TIPO_LEITURA_COCHO } from '@/lib/offline/sincronizacao/tiposDeEnvio';
import { t } from '@/lib/i18n';

const RESOURCE = 'LeituraCocho';
const CAMINHO = '/leituras-cocho';
export const ENTIDADE_OFFLINE = 'LeituraCocho';

/**
 * Os únicos campos que o servidor aceita no POST.
 * D-PROD-437: + a sobra estimada/esperada, o desvio (%) e o motivo dele e o que o cocho precisa
 * (todos opcionais; a leitura antiga continua indo só com os de antes).
 * Fatia 5b: sem `acesso` (a coluna saiu do banco; a leitura nova nunca o leva).
 */
export const CAMPOS_DA_LEITURA = Object.freeze([
  'empresa_id', 'ponto_suplementacao_id', 'data_leitura', 'escore', 'estrutura', 'observacoes',
  'sobra_estimada_kg', 'sobra_esperada_kg', 'desvio_percentual', 'motivo_desvio', 'cocho_precisa',
]);

/** @param {Record<string, unknown>} dados */
export const corpoDaLeitura = (dados) =>
  Object.fromEntries(CAMPOS_DA_LEITURA.filter((k) => dados?.[k] !== undefined).map((k) => [k, dados[k]]));

/**
 * Fatia 5b: o corpo da leitura que sai da FILA do aparelho. Uma leitura guardada por uma versão antiga do app (antes
 * da fatia 5) tem `acesso`; ele vai junto, como foi guardado, só para o código único casar com o recibo que o
 * servidor já tiver dela (o acesso faz parte do conteúdo conferido no reenvio). O servidor o aceita e ignora: nada é
 * gravado. A leitura nova não tem `acesso` e sai igual a `corpoDaLeitura`.
 * @param {Record<string, unknown>} dados
 */
export const corpoDaLeituraDaFila = (dados) => {
  const corpo = corpoDaLeitura(dados);
  return typeof dados?.acesso === 'string' ? { ...corpo, acesso: dados.acesso } : corpo;
};

/** @param {string} operation */
const ctx = (operation) => ({ operation, resource: RESOURCE });

const operacoesNativas = Object.freeze({
  list: (ordenacao, limite) => {
    void ordenacao;
    const qs = limite ? `?limit=${encodeURIComponent(String(limite))}` : '';
    return nativeRequest(`${CAMINHO}${qs}`, { autenticado: true }, ctx('listLeituraCocho'));
  },

  create: (dados) =>
    nativeRequest(CAMINHO, { method: 'POST', body: corpoDaLeitura(dados), autenticado: true }, ctx('createLeituraCocho')),

  delete: (id) =>
    nativeRequest(`${CAMINHO}/${encodeURIComponent(id)}`, { method: 'DELETE', autenticado: true }, ctx('deleteLeituraCocho')),
});

export const leituraCochoPort = offlineStorageDisponivel()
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
  '/leituras-cocho',
]);

// D-PROD-309: a lista inteira (sem filtros) sincroniza só o que mudou desde a última vez
// (`nativeRequest` usa `${CAMINHO}/mudancas` e junta com a cópia do aparelho).
registrarListaIncremental(CAMINHO, { mudancas: `${CAMINHO}/mudancas`, ordem: ordemPorDiaDaLeitura });

/**
 * D-PROD-296 — a leitura pelo motor de sincronização: com internet vai direto;
 * sem internet fica na fila do aparelho e sai depois, com o código único
 * (`operation_id`) que o servidor deduplica. Leituras do mesmo cocho saem na
 * ordem em que foram feitas.
 */
registrarTipoDeEnvio({
  tipo: TIPO_LEITURA_COCHO,
  versao: 1,
  offline: true,
  recursos: (p) => [`cocho:${p?.ponto_suplementacao_id ?? ''}`],
  // D-PROD-311: a leitura não depende do lançamento nem o lançamento dela (a ordem do cocho é
  // só para subir na ordem em que foram feitas; excluir uma não prende a outra).
  independente: true,
  rotulo: (p) => t("livestock.leituraDeCocho", "Leitura de cocho ({{data_leitura}})", { data_leitura: String(p?.data_leitura ?? '').split('-').reverse().join('/') }),
  // D-PROD-441: a leitura fora da tolerância vira o ponto medido do nível (`saldo_ponto` do evento) e, no pasto vazio,
  // pode reajustar a passagem de quem saiu: as telas releem também o evento e as linhas do cocho.
  atualiza: ['leiturasCocho', 'eventosSuplementacao', 'suplementacaoLote'],
  enviar: async (p, { operationId }) => {
    try {
      return await nativeRequest(
        CAMINHO,
        { method: 'POST', body: { ...corpoDaLeituraDaFila(p), operation_id: operationId }, autenticado: true },
        ctx('createLeituraCocho')
      );
    } catch (erro) {
      // A leitura chegou ao servidor (a resposta se perdeu) e depois foi excluída lá: o recibo dela está marcado como
      // excluído e o reenvio é recusado de vez. A fila diz o que houve; a pessoa só exclui o item daqui.
      if (/** @type {any} */ (erro)?.cause?.code === 'IDEMPOTENCY_EFEITO_EXCLUIDO') {
        /** @type {any} */ (erro).mensagemDaFila = t("livestock.estaLeituraJaTinhaChegadoAoSistema", "Esta leitura já tinha chegado ao sistema e foi excluída lá. Pode excluir daqui.");
      }
      throw erro;
    }
  },
});


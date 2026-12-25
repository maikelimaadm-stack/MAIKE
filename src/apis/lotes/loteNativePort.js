/**
 * Porta nativa de Lote (P5.1, D-PROD-47).
 */

import { registrarListaIncremental, ordemPorCriacao } from '@/lib/offline/sincronizacaoIncremental';
import { eIdDoAparelho } from '@/lib/offline/idDoAparelho';
import { nativeRequest } from '../_core/nativeHttpClient.js';
import {
  createOfflineEntityAdapter,
  offlineStorageDisponivel,
  removerRegistroDosCachesOffline,
  temPendenciaOfflineDoRegistro,
  pendenciasOfflineDoRegistro,
} from '@/lib/offline/offlineEntityRuntime';
import { ApiError, API_ERROR_CODES } from '../_core/ApiError.js';
import { getOfflineTenant } from '@/lib/offline/offlineTenant';
import { esquecerMarca } from '@/lib/offline/respostasOffline';
import { registrarLeiturasOffline } from '@/lib/offline/leiturasOffline';
import { comNomesNovosDaEntrada } from '@/domain/rebanho/nomesDaEntrada';

const RESOURCE = 'Lote';
const CAMINHO = '/lotes';

export const ENTIDADE_OFFLINE = 'Lote';

const ctx = (operation) => ({ operation, resource: RESOURCE });

const CAMPOS_DE_CRIACAO = Object.freeze([
  'empresa_id',
  'nome',
  'identificador_nome',
  'identificador_sigla',
  'identificador_cor',
  'lote_operacional_id',
  'lote_operacional_nome',
  'quantidade_cabecas',
  'categoria',
  'categoria_manejo_id',
  'categoria_manejo_nome',
  'sexo',
  'peso_medio_kg',
  'setor_id',
  'area_destino_id',
  'area_atual_id',
  'sistema_produtivo',
  'data_entrada',
  'tipo',
  'origem',
  'fornecedor_id',
  'fornecedor_nome',
  'nota_fiscal',
  'chave_nfe',
  'numero_gta',
  'cidade_origem',
  'estado_origem',
  'valor_total_compra',
  'valor_por_cabeca',
  'valor_frete',
  'motivo_ajuste',
  'motivo_outros',
  'observacoes',
  'status',
  'campos_personalizados',
  // Rebanho por pasto × categoria, etapa 2: a compra melhorada (pesos totais, forma e valor do preço, despesas,
  // divisor da arroba) e as linhas por categoria (só na criação: o PATCH não edita linhas).
  'peso_origem_total_kg',
  'peso_chegada_total_kg',
  'preco_forma',
  'preco_valor',
  'valor_comissao',
  'valor_outras_despesas',
  'divisor_arroba',
  'linhas',
  // D-PROD-881: os campos criados no MAK Studio, com a versão em que foram preenchidos.
  'extras',
  'extras_versao',
]);

const CAMPOS_DE_ATUALIZACAO = Object.freeze(
  CAMPOS_DE_CRIACAO.filter(
    (campo) => campo !== 'empresa_id' && campo !== 'area_destino_id' && campo !== 'linhas' && campo !== 'lote_operacional_id' && campo !== 'lote_operacional_nome'
  )
);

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
  list: () => nativeRequest(CAMINHO, { autenticado: true }, ctx('listLotes')),

  // D-PROD-308: o id gerado no aparelho (UUID) vai junto; o servidor grava com ele e repetir não duplica.
  create: (dados) =>
    nativeRequest(
      CAMINHO,
      {
        method: 'POST',
        body: {
          // Etapa 3D (D-PROD-415): o item que já estava na fila sem internet traz os nomes antigos da entrada.
          ...corpoDeEnvio(comNomesNovosDaEntrada(dados), CAMPOS_DE_CRIACAO),
          ...(eIdDoAparelho(/** @type {any} */ (dados)?.id) ? { id: /** @type {any} */ (dados).id } : {}),
        },
        autenticado: true,
      },
      ctx('createLote')
    ),

  update: (id, dados) =>
    nativeRequest(
      `${CAMINHO}/${encodeURIComponent(id)}`,
      // D-PROD-335: a versão que a pessoa viu (D-PROD-316) vai junto; sem ela o servidor não confere e a edição
      // feita sem internet apagava, sem aviso, o que outra pessoa mudou no lote.
      { method: 'PATCH', body: corpoDeEnvio(comNomesNovosDaEntrada(dados), [...CAMPOS_DE_ATUALIZACAO, 'versao_esperada']), autenticado: true },
      ctx('updateLote')
    ),

  // Exclusão de Lote é definitiva e decidida pelo servidor (D-PROD-100): sem
  // conexão, recusa tipada ANTES de qualquer HTTP — nunca vira fila (PR167-R2).
  delete: (id) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return Promise.reject(new ApiError(API_ERROR_CODES.OFFLINE_DELETE_FORBIDDEN, { ...ctx('deleteLote'), details: { id } }));
    }
    return nativeRequest(
      `${CAMINHO}/${encodeURIComponent(id)}`,
      { method: 'DELETE', autenticado: true },
      ctx('deleteLote')
    );
  },
});

/**
 * Exclusão do Cadastro (MAIKE-LOTES-R1): sempre direto no servidor, nunca pela
 * fila offline — exclusão é definitiva e o servidor decide física × lógica.
 */
export const operacoesDeExclusao = Object.freeze({
  elegibilidade: (id) =>
    nativeRequest(`${CAMINHO}/${encodeURIComponent(id)}/elegibilidade-exclusao`, { autenticado: true }, ctx('elegibilidadeExclusaoLote')),
  // Mesmo caminho de qualquer export (deleteLote): a política está no adaptador.
  excluirOnline: (id) => lotePort.delete(id),
  /** Depois de 204 do servidor: tira o lote de todos os caches offline do tenant. */
  removerDosCachesOffline: (id) => removerRegistroDosCachesOffline(ENTIDADE_OFFLINE, id),
  /** Edição/criação offline deste lote ainda na fila? */
  temPendenciaOffline: (id) => temPendenciaOfflineDoRegistro(ENTIDADE_OFFLINE, id),
  /** Operações deste lote na fila (ex. ['update'], ['delete'] retido). */
  pendenciasOffline: (id) => pendenciasOfflineDoRegistro(ENTIDADE_OFFLINE, id),
});

/**
 * R1 — correção da ENTRADA original: sempre direto no servidor (nunca fila
 * offline). O servidor decide a elegibilidade e reescreve o fato inteiro.
 */
export const operacoesDeCorrecaoEntrada = Object.freeze({
  elegibilidade: (id) =>
    nativeRequest(`${CAMINHO}/${encodeURIComponent(id)}/elegibilidade-correcao-entrada`, { autenticado: true }, ctx('elegibilidadeCorrecaoEntradaLote')),
  corrigir: (id, corpo) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return Promise.reject(new ApiError(API_ERROR_CODES.PROVIDER_UNAVAILABLE, { ...ctx('corrigirEntradaLote'), details: { id, offline: true } }));
    }
    return nativeRequest(
      `${CAMINHO}/${encodeURIComponent(id)}/correcao-entrada`,
      { method: 'POST', body: corpo, autenticado: true },
      ctx('corrigirEntradaLote')
    );
  },
});

/** Os campos criados com que a lista guardada neste aparelho foi baixada. */
const CHAVE_DOS_CAMPOS = 'maike_lotes_campos_criados';
const lerChave = () => { try { return window.localStorage.getItem(CHAVE_DOS_CAMPOS); } catch { return null; } };

/**
 * D-PROD-881: o aparelho só baixa os lotes que mudaram, e publicar um campo ou mudar quem o vê não muda lote nenhum. Quando os
 * campos desta pessoa não são os da última leitura, a lista vem inteira uma vez. Sem internet, vale a cópia.
 * @param {string|null} [campos] a versão dos campos e os grupos da pessoa; nulo = sem campo criado
 */
export const listarComCamposCriados = async (campos = null) => {
  const tenant = getOfflineTenant();
  if (campos && tenant && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
    const desta = `${tenant}|${campos}`;
    if (lerChave() !== desta) {
      await esquecerMarca(tenant, CAMINHO);
      try { window.localStorage.setItem(CHAVE_DOS_CAMPOS, desta); } catch { /* sem guardar, a próxima leitura vem inteira de novo */ }
    }
  }
  return lotePort.list();
};

export const lotePort = createOfflineEntityAdapter({
  entityName: ENTIDADE_OFFLINE,
  operations: operacoesNativas,
  enabled: offlineStorageDisponivel(),
  tenantScoped: true,
  // D-PROD-308: o lote novo nasce com o id do aparelho (com ou sem internet).
  idDoAparelho: true,
  // PR167-R2: exclusão de Lote nunca passa pela fila offline.
  exclusao: 'somente_online',
});

// D-PROD-294: leituras que as telas deste módulo fazem ao abrir — baixadas antes
// de o app abrir pela primeira vez (o caminho fica aqui, na porta do módulo).
registrarLeiturasOffline([
  '/lotes',
]);

// D-PROD-309: a lista inteira (sem filtros) sincroniza só o que mudou desde a última vez
// (`nativeRequest` usa `${CAMINHO}/mudancas` e junta com a cópia do aparelho).
registrarListaIncremental(CAMINHO, { mudancas: `${CAMINHO}/mudancas`, ordem: ordemPorCriacao });

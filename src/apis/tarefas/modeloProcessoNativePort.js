/**
 * Porta nativa de ModeloProcesso (ATIVIDADES-B — a "receita" de um serviço em etapas, cada etapa um tipo de atividade).
 *
 * Escrita SÓ com internet, como a do tipo de atividade: sem `createOfflineEntityAdapter`. A leitura usa a cópia
 * guardada como as outras listas.
 */

import { nativeRequest } from '../_core/nativeHttpClient.js';
import { registrarLeiturasOffline } from '@/lib/offline/leiturasOffline';

const RESOURCE = 'ModeloProcesso';
const CAMINHO = '/modelos-processo';

const ctx = (operation) => ({ operation, resource: RESOURCE });

/** Os campos que o servidor aceita (`additionalProperties: false`: campo a mais é recusado). */
const CAMPOS_GRAVAVEIS = Object.freeze(['nome', 'vale_para', 'descricao', 'ativo', 'etapas']);

const valorDeEnvio = (valor) => {
  if (valor === undefined) return undefined;
  if (typeof valor === 'string' && valor.trim() === '') return null;
  return valor;
};

/**
 * Uma etapa como o servidor aceita: só o tipo de atividade, os dias depois da anterior e a observação. A ORDEM é a da
 * lista (o servidor numera de 1 a n e põe 0 dia na etapa 1); `id`, `ordem`, nomes e o dia previsto não vão.
 * @param {any} etapa
 */
const etapaDeEnvio = (etapa) => {
  const dias = Number(etapa?.dias_apos_anterior);
  const observacao = typeof etapa?.observacao === 'string' ? etapa.observacao.trim() : '';
  return {
    tipo_atividade_id: etapa?.tipo_atividade_id ?? null,
    dias_apos_anterior: Number.isInteger(dias) && dias >= 0 ? dias : 0,
    observacao: observacao || null,
    // ATIVIDADES-E1: os produtos previstos (produto e dose por ha, texto decimal com ponto).
    produtos: (Array.isArray(etapa?.produtos) ? etapa.produtos : [])
      .filter((p) => p?.produto_id)
      .map((p) => ({ produto_id: String(p.produto_id), dose_por_ha: decimalDeEnvio(p.dose_por_ha) })),
  };
};

/** "2,5" ou 2.5 → "2.5" (o servidor aceita só texto decimal com ponto, até 4 casas). @param {unknown} valor */
export const decimalDeEnvio = (valor) => {
  const texto = String(valor ?? '').trim();
  return texto.includes(',') ? texto.replace(/\./g, '').replace(',', '.') : texto;
};

/** @param {Record<string, unknown>} dados */
export const corpoDeEnvio = (dados) => {
  /** @type {Record<string, unknown>} */
  const corpo = {};
  for (const campo of CAMPOS_GRAVAVEIS) {
    if (!Object.prototype.hasOwnProperty.call(dados ?? {}, campo)) continue;
    const bruto = /** @type {Record<string, unknown>} */ (dados)[campo];
    if (campo === 'etapas') {
      if (Array.isArray(bruto)) corpo.etapas = bruto.map(etapaDeEnvio);
      continue;
    }
    const valor = valorDeEnvio(bruto);
    if (valor !== undefined) corpo[campo] = valor;
  }
  return corpo;
};

export const modeloProcessoPort = Object.freeze({
  list: () => nativeRequest(CAMINHO, { autenticado: true }, ctx('listModelosProcesso')),

  create: (dados) =>
    nativeRequest(
      CAMINHO,
      { method: 'POST', body: corpoDeEnvio(dados), autenticado: true },
      ctx('createModeloProcesso')
    ),

  update: (id, dados) =>
    nativeRequest(
      `${CAMINHO}/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: corpoDeEnvio(dados), autenticado: true },
      ctx('updateModeloProcesso')
    ),

  delete: (id) =>
    nativeRequest(
      `${CAMINHO}/${encodeURIComponent(id)}`,
      { method: 'DELETE', autenticado: true },
      ctx('deleteModeloProcesso')
    ),
});

// D-PROD-294: a lista é baixada antes de o app abrir pela primeira vez.
registrarLeiturasOffline([
  '/modelos-processo',
]);

/**
 * Etapa 3D (D-PROD-415): os nomes do plano nas colunas da entrada de animais (`CADANIMAIS`).
 *
 * | nome antigo (até a etapa 3C) | nome novo      |
 * |------------------------------|----------------|
 * | `numero_lote`                | `numero_entrada` |
 * | `motivo_entrada`             | `tipo`         |
 * | `area_entrada_id`            | `area_destino_id` |
 * | `area_entrada_nome`          | `area_destino_nome` |
 *
 * JANELA DE COMPATIBILIDADE: o banco e o código usam só os nomes novos, mas a API da entrada (`/lotes`) ainda
 *  - ACEITA os nomes antigos no corpo (app antigo em campo e itens que já estão na fila do aparelho): `comNomesNovos`
 *    troca o nome antigo pelo novo antes da validação; e
 *  - DEVOLVE os nomes antigos ao lado dos novos, com o mesmo valor (`comEspelhoDosNomesAntigos`), para o app antigo
 *    que lê `numero_lote`, `motivo_entrada` e `area_entrada_*`.
 * A janela termina quando a missão do modo sem internet subir a versão mínima do app (o app abaixo dela é bloqueado):
 * aí saem o espelho, a troca e este arquivo, numa missão própria. Documentos JSON já gravados que citam os nomes
 * antigos (auditoria, eventos, documentos de outros módulos) ficam como estão: são histórico e continuam legíveis.
 */

import { AppError } from '../../shared/errors/AppError.js';

/** Nome antigo → nome novo. */
export const NOMES_ANTIGOS_DA_ENTRADA = Object.freeze({
  numero_lote: 'numero_entrada',
  motivo_entrada: 'tipo',
  area_entrada_id: 'area_destino_id',
  area_entrada_nome: 'area_destino_nome',
});

/** Nome novo → nome antigo. */
const NOMES_NOVOS_DA_ENTRADA = Object.freeze(Object.fromEntries(Object.entries(NOMES_ANTIGOS_DA_ENTRADA).map(([a, n]) => [n, a])));

const igual = (a, b) => (a ?? null) === (b ?? null);

/**
 * O corpo com os nomes novos (o mesmo objeto, se não há nome antigo). Nome antigo sozinho vira o novo, na MESMA posição
 * (a ordem das chaves entra na impressão digital da idempotência). Os dois nomes com o mesmo valor: fica o novo. Os
 * dois com valores diferentes: 400, nada é gravado (não há como saber qual a pessoa quis).
 * @template {unknown} T
 * @param {T} corpo
 * @param {string} [prefixo] o caminho do objeto no corpo, para o `field` da recusa (ex.: `campos.`)
 * @returns {T}
 */
export const comNomesNovos = (corpo, prefixo = '') => {
  if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) return corpo;
  const c = /** @type {Record<string, unknown>} */ (corpo);
  if (!Object.keys(NOMES_ANTIGOS_DA_ENTRADA).some((k) => Object.prototype.hasOwnProperty.call(c, k))) return corpo;
  /** @type {Record<string, unknown>} */
  const saida = {};
  for (const [k, v] of Object.entries(c)) {
    const novo = NOMES_ANTIGOS_DA_ENTRADA[/** @type {keyof typeof NOMES_ANTIGOS_DA_ENTRADA} */ (k)];
    if (!novo) {
      if (!Object.prototype.hasOwnProperty.call(saida, k)) saida[k] = v;
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(c, novo)) {
      if (!igual(c[novo], v)) {
        throw new AppError('REQUEST_VALIDATION_FAILED', `${k} e ${novo} são o mesmo campo e vieram com valores diferentes`, {
          details: { field: `${prefixo}${novo}`, reason: 'nome_antigo_e_novo_divergentes', nome_antigo: `${prefixo}${k}` },
        });
      }
      continue;
    }
    saida[novo] = v;
  }
  return /** @type {T} */ (saida);
};

/**
 * As chaves com os nomes antigos, na mesma ordem (só para a impressão digital da idempotência da correção da entrada:
 * a operação gravada antes da etapa 3D, repetida depois, continua sendo a MESMA operação).
 * @param {Record<string, unknown>} campos
 */
export const comChavesAntigas = (campos) =>
  Object.fromEntries(Object.entries(campos ?? {}).map(([k, v]) => [NOMES_NOVOS_DA_ENTRADA[k] ?? k, v]));

/**
 * A forma pública da entrada com o espelho dos nomes antigos (mesmo valor), logo depois dos novos. Só na janela de
 * compatibilidade (ver o topo do arquivo).
 * @template {Record<string, unknown>} T
 * @param {T} publico
 */
export const comEspelhoDosNomesAntigos = (publico) => {
  if (!publico || typeof publico !== 'object') return publico;
  /** @type {Record<string, unknown>} */
  const saida = {};
  for (const [k, v] of Object.entries(publico)) {
    saida[k] = v;
    const antigo = NOMES_NOVOS_DA_ENTRADA[k];
    if (antigo) saida[antigo] = v;
  }
  return /** @type {T} */ (saida);
};

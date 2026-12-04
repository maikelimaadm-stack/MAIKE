/**
 * D-PROD-438 (cocho, fatia 2) — a única escrita do FATOR DE CONSUMO do grupo (`PosicaoRebanho.fator_consumo`).
 *
 * A posição é a projeção do ledger e só o motor do rebanho escreve nela (gate `rebanho-ssot`, P107-LEDGER-PROJECAO).
 * O fator não é saldo: é o que o grupo aprendeu no cocho (quanto come em relação ao esperado). Quem aprende e desfaz é
 * o cocho (`suplementacaoEventos/fatorDoGrupoCocho.js`), sob a trava das posições (`travarPosicoes`); a gravação passa
 * por aqui e muda SÓ essa coluna (nunca cabeças, peso, área ou identidade). Nenhuma rota do cliente chega aqui.
 */

/**
 * Grava o fator de consumo de uma posição do tenant (null = volta a "ainda não aprendeu").
 * @param {any} tx
 * @param {string} clienteId
 * @param {string} posicaoId
 * @param {number|null} fator 4 casas
 */
export const gravarFatorConsumo = (tx, clienteId, posicaoId, fator) =>
  tx.posicaoRebanho.update({
    where: { cliente_id_id: { cliente_id: clienteId, id: posicaoId } },
    data: { fator_consumo: fator },
  });

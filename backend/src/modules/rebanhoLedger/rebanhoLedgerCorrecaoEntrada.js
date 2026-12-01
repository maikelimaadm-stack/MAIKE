/**
 * R1 — correção atômica da ENTRADA ORIGINAL: a parte do MOTOR do ledger.
 *
 * Chamado só pelo comando do Cadastro de Lotes, dentro da transação dele,
 * DEPOIS da elegibilidade (a partida e os pesos do evento ENTRADA próprio).
 * Reescreve o MESMO fato com os mesmos ids e reprojeta pela função canônica.
 * Nada aqui cria entrada, transferência ou escreve no Lote.
 *
 * Etapa 3B-1 (D-PROD-409): só existe o modelo pasto × categoria; a correção é
 * `corrigirEntradaPastoCategoria` (grupo, origem e peso do grupo).
 */
import { corrigirEntradaPastoCategoria } from './rebanhoLedgerPastoCategoria.js';

/**
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{ clienteId: string, empresaId: string, loteId: string, ativacao: any, fato: any,
 *   novo: { quantidade: number, peso: number|null, dia: string, categoria: string|null, categoriaManejoId: string|null, sexo: string|null, areaId: string },
 *   categoriaManejoNome: string|null, operationKey: string, motivo: string }} p
 * @returns {Promise<{ evento_id: string, posicao_id: string }>}
 */
export const corrigirEntradaNoLedger = (tx, contexto, p) => corrigirEntradaPastoCategoria(tx, contexto, p);

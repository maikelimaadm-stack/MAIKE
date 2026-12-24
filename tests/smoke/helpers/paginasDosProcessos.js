/**
 * D-PROD-874 — a tela Planejamento lê em páginas. Com o serviço trocado no teste, a página sai da lista do próprio teste,
 * pela mesma conta que o app faz sem internet (igual à do servidor: ver `paginaDosProcessosParidade`).
 */
import { paginaDaCopiaDeProcessos } from "@/domain/atividades/paginaDaCopiaDeProcessos";

/** @param {(empresaId: string) => Promise<any[]>} listar */
export const paginarComALista = (listar) => async (/** @type {any} */ { empresaId, ...pedido }) => paginaDaCopiaDeProcessos(await listar(empresaId), pedido);

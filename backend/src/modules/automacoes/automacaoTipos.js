/**
 * D-PROD-599 — Recibos (`tipo_operacao` da OperacaoIdempotente) das automações. Ficam num arquivo sem dependências
 * porque o serviço e o catálogo do sistema leem os mesmos nomes (e o serviço já importa o catálogo).
 */
export const TIPO_CRIAR = 'criar_automacao';
export const TIPO_ALTERAR = 'alterar_automacao';
export const TIPO_EXCLUIR = 'excluir_automacao';

/**
 * Comando atômico de manejo do mapa — R2A-R1 (D-PROD-99a) → PR174-R5.
 *
 * A rota do comando (Morte, Abate e Transferência de Área de uma posição)
 * saiu: o app registra baixa pelo comando de baixa, transferência pelo comando
 * de transferência do rebanho e os demais manejos pelo comando do rebanho.
 *
 * Ficam só os identificadores com que o comando gravou o histórico antigo: o
 * cancelamento e a exclusão certificados ainda reconhecem esses movimentos.
 */

export const TIPO_OPERACAO_MANEJO = 'manejo_mapa_lote';
export const COMANDO_MANEJO = 'manejo_mapa_lote';

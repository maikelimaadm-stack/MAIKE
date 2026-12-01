/**
 * Constantes da Junção de Lotes (R2C-P1, D-PROD-104). Módulo sem dependências
 * para ser importado pelo cancelamento e pela guarda do POST genérico sem ciclo
 * de imports. Etapa 3B-1 (D-PROD-408): o comando de junção saiu; ficam só as
 * marcas que reconhecem as junções antigas no histórico e no cancelamento.
 */
export const TIPO_JUNCAO = 'Junção de Lotes';
export const COMANDO_JUNCAO = 'manejo_mapa_juncao_lotes';
/** Marcador do fluxo legado do navegador (snapshot em observações). */
export const MARCADOR_JUNCAO_LEGADO = '[JUNCAO_LOTES]';

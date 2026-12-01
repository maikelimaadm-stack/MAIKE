/**
 * Rebanho por pasto × categoria, etapa 3A (D-PROD-397) — a LEITURA `GET /rebanho/posicoes` no modelo novo.
 *
 * Desenho: docs/engineering/REBANHO-ETAPA3A-DESENHO.md, seção 5. Pacote WP-D implementa. `listarPosicoes`
 * (rebanhoLedgerService) despacha para cá quando a fazenda está no modelo `pasto_categoria`.
 *
 * Contrato da resposta (a tela não muda):
 *  `{ ativo: true, modo, data_corte, modelo: 'pasto_categoria', itens: [...] }`, cada item =
 *  `comoPosicaoPublicaGrupo(p, { areaNome, origens, data_entrada, sistema_produtivo })` + `projecao_peso` (o mesmo
 *  projetor de hoje), onde:
 *   - só posições de grupo (`["pc",…`) com quantidade > 0 (ou todas com `incluir_vazias=true`);
 *   - `origens[]` = `[{origem_id, cabecas, numero_entrada, tipo, data_entrada, rotulo}]` — saldo por origem hoje, na
 *     ordem de desempate do proporcional (`compararOrigens`), `rotulo` pelo `rotuloDaEntrada` do cadastro;
 *   - `data_entrada` = início da ocupação contínua do grupo no pasto (o último dia em que o saldo passou de 0 para > 0);
 *   - `sistema_produtivo` = o da origem com mais cabeças.
 */

import { AppError } from '../../shared/errors/AppError.js';

/**
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{empresa_id: string, incluir_vazias?: 'true'|'false'}} query
 * @param {{ id: string, empresa_id: string, modo: string, data_corte: Date, modelo: string|null }} ativacao
 * @returns {Promise<{ativo: true, modo: string, data_corte: string, modelo: 'pasto_categoria', itens: Array<Record<string, unknown>>}>}
 */
export const listarPosicoesPastoCategoria = async (contexto, query, ativacao) => {
  throw new AppError('INTERNAL_ERROR', 'modelo pasto × categoria: listarPosicoesPastoCategoria ainda não implementado (etapa 3A)', {
    details: { caminho: 'listarPosicoesPastoCategoria', argumentos: [contexto, query, ativacao].length },
  });
};

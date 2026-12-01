/**
 * Rebanho por pasto × categoria, etapa 3A (D-PROD-397) — o CÁLCULO da migração de uma fazenda (puro, sem banco).
 *
 * Desenho: docs/engineering/REBANHO-ETAPA3A-DESENHO.md, seção 3 (item 2) e plano, seção 4.1. Pacote WP-C implementa.
 *
 * `reconstruir(instantaneo)` recebe tudo o que a transação leu (sob as travas) e devolve o modelo novo calculado:
 *  - marcador de cada posição antiga pela `origemDaPosicao` atual (id da entrada, `nascimento`, `legado:<id>`,
 *    `nascimento-legado:<id>`); grupo = (área, `chaveDoGrupo`);
 *  - uma origem NASCIMENTO por evento de nascimento (ativo OU cancelado);
 *  - eventos em ordem (data, registrado_em, id), com adiamento dentro do dia (sem progresso → divergência
 *    `MIGRACAO_ORDEM_DO_DIA`); saídas repartidas pelo proporcional (`proporcional.repartirProporcional`); o destino
 *    herda as origens (transferência por `dados.itens`, mudança pela ponte, junção por `dados.principal/origens`;
 *    ambíguo → `MIGRACAO_PAREAMENTO`); positivas sem fonte → origem do marcador ou do nascimento;
 *  - cada partida antiga → 1..n partes com Σ = delta (mesmo evento, data e `ativa`);
 *  - pesos por grupo em TODO dia em que muda peso ou saldo (`combinarPesos`), gravando só quando muda.
 */

/**
 * O instantâneo lido sob as travas: `posicoes` (PosicaoRebanho da empresa, ordem de id), `eventos` (EventoRebanho,
 * ativos e cancelados), `partidas` (PartidaRebanho, ativas e inativas), `pesos` (PesoRebanho, ativos e inativos),
 * `lotes` (Lote citadas: entradas das posições e das linhagens), `pontes` (MovimentacaoMapa dos eventos: partes das
 * mudanças de categoria, junções, nascimentos) e `tarefas` (LancamentoTarefa com `posicao_id`).
 * @typedef {{
 *   empresaId: string,
 *   areas: Array<{id: string, nome: string}>,
 *   posicoes: any[],
 *   eventos: any[],
 *   partidas: any[],
 *   pesos: any[],
 *   lotes: any[],
 *   pontes: any[],
 *   tarefas: Array<{id: string, posicao_id: string}>
 * }} Instantaneo
 *
 * @typedef {{
 *   grupos: Array<{chave: string, area_id: string, molde: Record<string, unknown>, posicoes_antigas: string[]}>,
 *   origensNascimento: Array<{evento_id: string, area_id: string, dia: string, quantidade: number, categoria: string, sexo: string|null, categoria_manejo_id: string|null}>,
 *   posicoesMigradas: Array<{posicao_antiga_id: string, chave_grupo: string, area_id: string, origem_antiga: string, origem_id: string|null}>,
 *   partes: Array<{partida_id: string, chave_grupo: string, area_id: string, origem_id: string, delta: number}>,
 *   pesos: Array<{chave_grupo: string, area_id: string, evento_id: string, dia: string, peso_medio_kg: number|null}>,
 *   diferencas: Array<Record<string, unknown>>,
 *   avisos: Array<Record<string, unknown>>
 * }} Reconstrucao
 */

/**
 * @param {Instantaneo} instantaneo
 * @returns {Reconstrucao}
 */
export const reconstruir = (instantaneo) => {
  throw Object.assign(new Error('modelo pasto × categoria: reconstruir ainda não implementado (etapa 3A)'), {
    codigo: 'NAO_IMPLEMENTADO',
    detalhes: { empresa_id: instantaneo?.empresaId ?? null },
  });
};

/**
 * Etapa 3D (D-PROD-415): os nomes novos dos campos da entrada de animais, no app.
 *
 * | nome antigo         | nome novo          |
 * |---------------------|--------------------|
 * | `numero_lote`       | `numero_entrada`   |
 * | `motivo_entrada`    | `tipo`             |
 * | `area_entrada_id`   | `area_destino_id`  |
 * | `area_entrada_nome` | `area_destino_nome`|
 *
 * O app usa só os nomes novos. Durante a janela de compatibilidade o servidor ainda devolve os dois e aceita os dois;
 * aqui ficam só as pontes do aparelho para o que foi guardado ANTES desta versão: a lista de entradas na cópia do
 * aparelho, os itens que já estavam na fila sem internet e a configuração de tela salva no aparelho.
 */

/** Nome antigo → nome novo. */
export const NOMES_ANTIGOS_DA_ENTRADA = Object.freeze({
  numero_lote: 'numero_entrada',
  motivo_entrada: 'tipo',
  area_entrada_id: 'area_destino_id',
  area_entrada_nome: 'area_destino_nome',
});

/**
 * O registro (ou os dados de um item da fila) com os nomes novos: o nome antigo vira o novo quando o novo não veio.
 * Sem nome antigo, devolve o MESMO objeto.
 * @template T
 * @param {T} registro
 * @returns {T}
 */
export const comNomesNovosDaEntrada = (registro) => {
  if (!registro || typeof registro !== 'object' || Array.isArray(registro)) return registro;
  const r = /** @type {Record<string, unknown>} */ (registro);
  const faltam = Object.entries(NOMES_ANTIGOS_DA_ENTRADA).filter(([antigo, novo]) => antigo in r && !(novo in r));
  if (!faltam.length) return registro;
  /** @type {Record<string, unknown>} */
  const saida = { ...r };
  for (const [antigo, novo] of faltam) saida[novo] = r[antigo];
  return /** @type {T} */ (saida);
};

/** O id de campo com o nome novo (configuração de tela salva antes desta versão). @param {string} id */
export const idDoCampoNovo = (id) => /** @type {Record<string, string>} */ (NOMES_ANTIGOS_DA_ENTRADA)[id] ?? id;

/**
 * A configuração de tela do formulário da entrada, salva no aparelho, com os ids de campo novos (em toda lista de ids
 * e em toda chave e origem de regra). Texto JSON → objeto; inválido → null.
 * @param {string|null} salvo
 */
export const configuracaoDeTelaComNomesNovos = (salvo) => {
  if (!salvo) return null;
  try {
    let texto = salvo;
    for (const [antigo, novo] of Object.entries(NOMES_ANTIGOS_DA_ENTRADA)) texto = texto.split(`"${antigo}"`).join(`"${novo}"`);
    return JSON.parse(texto);
  } catch {
    return null;
  }
};

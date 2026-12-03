/**
 * D-PROD-435 — como a tela chama um grupo do rebanho (pasto × categoria).
 *
 * O nome é a CATEGORIA QUE A PESSOA CADASTROU (Categoria de Manejo, ex.:
 * "BEZERRO MAMANDO") e, quando há, o identificador. A categoria oficial fixa
 * ("Bezerro 0 a 12 meses") só aparece em dado antigo, sem categoria de
 * manejo. O pasto nunca entra no nome: a tela já está dentro dele.
 *
 * Funções puras: nada de rede, cache ou React.
 */

/** @param {unknown} v */
const aparado = (v) => (v === null || v === undefined ? "" : String(v).trim());

/**
 * Grupo do modelo pasto × categoria (o servidor publica `modelo` só nesses).
 * Fora dele (registro antigo, fixture) o nome próprio continua valendo.
 * @param {any} g
 */
const ehGrupo = (g) => g?.modelo === "pasto_categoria";

/**
 * A categoria do grupo como a pessoa cadastrou; sem ela, a oficial.
 * @param {{ modelo?: unknown, categoria_manejo_nome?: unknown, categoria?: unknown } | null | undefined} g
 */
export const categoriaDoGrupo = (g) => (ehGrupo(g) ? aparado(g?.categoria_manejo_nome) : "") || aparado(g?.categoria) || "Sem categoria";

/**
 * "BEZERRO MAMANDO" ou "BEZERRO MAMANDO · B2" (com identificador). Fora do
 * modelo pasto × categoria, o `nome` do registro.
 * @param {{ modelo?: unknown, nome?: unknown, categoria_manejo_nome?: unknown, categoria?: unknown, identificador_sigla?: unknown, identificador_nome?: unknown } | null | undefined} g
 */
export const nomeDoGrupo = (g) => {
  if (!ehGrupo(g) && aparado(g?.nome)) return aparado(g?.nome);
  const ident = aparado(g?.identificador_sigla) || aparado(g?.identificador_nome);
  return ident ? `${categoriaDoGrupo(g)} · ${ident}` : categoriaDoGrupo(g);
};

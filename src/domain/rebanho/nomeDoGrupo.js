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
import { t } from "@/lib/i18n";
import { mostrarGravado } from "@/lib/i18n/gravados";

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
export const categoriaDoGrupo = (g) => (ehGrupo(g) ? aparado(g?.categoria_manejo_nome) : "") || aparado(g?.categoria) || t("common.semCategoria", "Sem categoria");

/**
 * A categoria do grupo para mostrar: a do cadastro como a pessoa escreveu; a oficial no idioma da tela. Para comparar,
 * filtrar ou agrupar, use `categoriaDoGrupo`.
 * @param {Parameters<typeof categoriaDoGrupo>[0]} g
 */
export const categoriaDoGrupoNaTela = (g) => (ehGrupo(g) && aparado(g?.categoria_manejo_nome) ? categoriaDoGrupo(g) : mostrarGravado(categoriaDoGrupo(g), "categoria"));

/**
 * "BEZERRO MAMANDO" ou "BEZERRO MAMANDO · B2" (com identificador). Fora do
 * modelo pasto × categoria, o `nome` do registro.
 * @param {{ modelo?: unknown, nome?: unknown, categoria_manejo_nome?: unknown, categoria?: unknown, identificador_sigla?: unknown, identificador_nome?: unknown } | null | undefined} g
 */
export const nomeDoGrupo = (g) => {
  if (!ehGrupo(g) && aparado(g?.nome)) return aparado(g?.nome);
  const ident = aparado(g?.identificador_sigla) || aparado(g?.identificador_nome);
  return ident ? `${categoriaDoGrupoNaTela(g)} · ${ident}` : categoriaDoGrupoNaTela(g);
};

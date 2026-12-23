/** As leituras de setores das telas que ficam montadas (o Mapa Geral fica vivo por trás das outras). */
const LEITURAS_DE_SETORES = new Set([
  "setores",
  "setores-por-area",
  "areas-por-setor",
  "setores-cadastro-mapa",
  "setores-form-area",
  "setores-importacao-areas",
]);

/**
 * Depois de criar, editar ou excluir um setor: toda tela que mostra setores relê a lista.
 * @param {import("@tanstack/react-query").QueryClient} queryClient
 */
export const invalidarSetores = (queryClient) =>
  queryClient.invalidateQueries({ predicate: ({ queryKey }) => LEITURAS_DE_SETORES.has(String(queryKey[0])) });

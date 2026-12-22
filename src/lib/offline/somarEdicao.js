/**
 * Soma uma edição ao que o aparelho já tem. Os campos criados no MAK Studio (`extras`, D-PROD-749) vão só com o que mudou:
 * trocar o conjunto inteiro apagaria, na cópia e na fila, os que a pessoa não mexeu.
 * @param {Record<string, any>|null|undefined} antes @param {Record<string, any>|null|undefined} dados @returns {Record<string, any>}
 */
export const somarEdicao = (antes, dados) => ({
  ...antes, ...dados, ...(antes?.extras && dados?.extras ? { extras: { ...antes.extras, ...dados.extras } } : {}),
});

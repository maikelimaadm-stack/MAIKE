/**
 * Entrega um arquivo pronto ao navegador. Só no site: quem chama confere `podeImprimirEExportar()` antes.
 * @param {string} nome @param {string} tipo @param {BlobPart} conteudo
 */
export const baixarArquivo = (nome, tipo, conteudo) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
  a.download = nome;
  a.click();
  URL.revokeObjectURL(a.href);
};

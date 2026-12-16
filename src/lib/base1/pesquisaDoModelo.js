/**
 * MODELO BASE1 DO CELULAR — a pesquisa das listas de escolha.
 *
 * A pesquisa é na hora, no topo da lista, e não liga para acento nem para maiúscula: "racao" acha "Ração",
 * "JOAO" acha "João". Quem filtra uma lista do modelo usa estas duas funções (a lista do sistema, no app do iPhone,
 * tem a pesquisa dela).
 */

/** O texto como a pesquisa compara: sem acento, em minúsculas. @param {unknown} texto */
export const semAcento = (texto) =>
  String(texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** `texto` tem o `termo`? Termo vazio acha tudo. @param {unknown} texto @param {unknown} termo */
export const achaNaPesquisa = (texto, termo) => {
  const procurado = semAcento(termo).trim();
  return !procurado || semAcento(texto).includes(procurado);
};

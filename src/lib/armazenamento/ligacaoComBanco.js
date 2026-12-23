/**
 * A ligação do aparelho com um banco do IndexedDB, que se refaz sozinha quando cai.
 *
 * O navegador do iPhone derruba a ligação quando o app ou o site fica em segundo plano. Com a ligação guardada para
 * sempre, tudo o que vinha depois falhava até a pessoa fechar e abrir. Aqui a ligação que caiu (`onclose`, troca de
 * versão ou erro ao usá-la) é esquecida, e a operação que a encontrou caída abre outra e repete uma vez. Uma falha ao
 * abrir também não fica guardada: a próxima operação tenta de novo.
 */

/** A ligação caiu? A transação não chegou a gravar: repetir não duplica. @param {any} erro */
const ligacaoCaiu = (erro) =>
  erro?.name === 'InvalidStateError' || (erro?.name === 'UnknownError' && /connection|lost/i.test(String(erro?.message ?? '')));

/**
 * @param {() => Promise<IDBDatabase|null>} abrirBanco `null`: não há banco neste aparelho agora
 */
export const criarLigacaoComBanco = (abrirBanco) => {
  /** @type {Promise<IDBDatabase|null>|null} */
  let guardada = null;
  const esquecer = (/** @type {Promise<IDBDatabase|null>} */ ligacao) => {
    if (guardada === ligacao) guardada = null;
  };

  /** @returns {Promise<IDBDatabase|null>} */
  const abrir = () => {
    if (guardada) return guardada;
    /** @type {Promise<IDBDatabase|null>} */
    const ligacao = abrirBanco().then(
      (db) => {
        if (!db) {
          esquecer(ligacao);
          return null;
        }
        db.onclose = () => esquecer(ligacao);
        // Outra conexão pediu troca de versão (outra aba, um pacote do app mais novo): fecha e abre de novo na próxima.
        db.onversionchange = () => {
          db.close();
          esquecer(ligacao);
        };
        return db;
      },
      (erro) => {
        esquecer(ligacao);
        throw erro;
      },
    );
    guardada = ligacao;
    return ligacao;
  };

  /**
   * Abre uma transação e entrega a `usar`, que devolve a promessa do resultado. Sem banco, devolve `semBanco()`.
   * @template T
   * @param {string} loja @param {'readonly'|'readwrite'} modo
   * @param {(tx: IDBTransaction) => Promise<T>} usar
   * @param {() => T} semBanco
   * @returns {Promise<T>}
   */
  const comTransacao = async (loja, modo, usar, semBanco) => {
    const ligacao = abrir();
    const db = await ligacao;
    if (!db) return semBanco();
    try {
      return await usar(db.transaction(loja, modo));
    } catch (erro) {
      if (!ligacaoCaiu(erro)) throw erro;
      esquecer(ligacao);
    }
    const outro = await abrir();
    return outro ? usar(outro.transaction(loja, modo)) : semBanco();
  };

  return { abrir, comTransacao };
};

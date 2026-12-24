/**
 * D-PROD-874 — listas que o servidor entrega em páginas, para quem precisa delas inteiras.
 *
 * Mapa, Atividades e a consulta do pasto trabalham com todos os planejamentos da fazenda, também sem internet. A lista
 * inteira numa resposta só passava do tamanho que o servidor pode mandar. Aqui, dentro de `nativeRequest`, o caminho da
 * lista é montado página por página e guardado no aparelho no MESMO caminho de antes: quem pede não percebe diferença, e
 * a cópia já guardada continua valendo. Servidor sem a rota de páginas: quem chama cai na lista inteira.
 *
 * Para a lista que o aparelho pode sincronizar só pelo que mudou, é o `sincronizacaoIncremental`.
 */

/** Segurança: um cursor que não termina não prende a tela. */
const MAX_PAGINAS = 2000;

/** @typedef {{ pagina: (caminho: string, cursor: string|null) => string }} DefinicaoEmPaginas */
/** @type {Array<{ padrao: RegExp } & DefinicaoEmPaginas>} */
const LISTAS = [];

/**
 * Cada porta registra a sua (o caminho do recurso vive só na porta do módulo).
 * @param {RegExp} padrao casa o caminho inteiro da lista, com a query @param {DefinicaoEmPaginas} definicao
 */
export const registrarListaEmPaginas = (padrao, definicao) => {
  if (!LISTAS.some((l) => l.padrao.source === padrao.source)) LISTAS.push({ padrao, ...definicao });
};

/** @param {string} caminho */
export const listaEmPaginasDe = (caminho) => LISTAS.find((l) => l.padrao.test(caminho)) ?? null;

/** @param {any} r */
const paginaValida = (r) =>
  Boolean(r) && typeof r === 'object' && Array.isArray(r.items) && typeof r.total === 'number' && (r.has_more === false || typeof r.next_cursor === 'string');

/**
 * Todas as linhas, na ordem do servidor. O que mudou de lugar entre uma página e outra não repete; se a conta final não
 * bate com o total (algo entrou ou saiu no meio), lê de novo uma vez.
 * @param {{ caminho: string, definicao: DefinicaoEmPaginas, pedir: (caminho: string) => Promise<any> }} p
 * @returns {Promise<any[]>}
 */
export const montarDasPaginas = async ({ caminho, definicao, pedir }) => {
  const ler = async () => {
    /** @type {Map<string, any>} */
    const porId = new Map();
    /** @type {string|null} */
    let cursor = null;
    let total = 0;
    for (let n = 0; n < MAX_PAGINAS; n += 1) {
      const r = await pedir(definicao.pagina(caminho, cursor));
      if (!paginaValida(r)) throw new Error(`páginas: resposta fora do contrato em "${caminho}"`);
      for (const item of r.items) porId.set(String(item?.id), item);
      total = r.total;
      if (!r.has_more) return { linhas: [...porId.values()], total };
      if (r.next_cursor === cursor) break;
      cursor = r.next_cursor;
    }
    throw new Error(`páginas: a lista não terminou em "${caminho}"`);
  };
  const primeira = await ler();
  return primeira.linhas.length === primeira.total ? primeira.linhas : (await ler()).linhas;
};

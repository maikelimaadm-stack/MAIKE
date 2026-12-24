/**
 * D-PROD-309 — sincronização incremental das listas grandes.
 *
 * Antes, cada leitura com internet de `/lotes`, `/pontos-suplementacao`, `/leituras-cocho` e
 * `/suplementacao-eventos` (D-PROD-345: e `/pontos-referencia`, `/linhas-geograficas`, `/lancamentos-tarefa`) baixava
 * a lista INTEIRA — e a mesma lista era pedida pelo cache
 * das entidades, pelo mapa e pelas telas (até três vezes por sincronização). Com milhões de
 * registros por cliente, não escala.
 *
 * Agora, para esses caminhos, o aparelho guarda a lista e a MARCA (instante do servidor) da
 * última sincronização, e pede só `GET /…/mudancas?desde=marca` (páginas): junta os itens
 * novos e alterados pelo id, tira os excluídos, ordena como a listagem do servidor e devolve
 * a lista inteira — quem chama não percebe diferença. Sem marca (primeira vez, ou a cópia
 * foi gravada por uma leitura comum), as mesmas páginas trazem tudo.
 *
 * Tudo isto acontece dentro de `nativeRequest` (um ponto só): as três camadas ganham juntas.
 *
 * D-PROD-557: o servidor só conta as exclusões que passaram pelo histórico. O que saiu do banco
 * por outro caminho (limpeza direta, restauração) ficava na cópia do aparelho para sempre. Por
 * isso, depois de juntar as mudanças, o aparelho CONFERE os ids que já tinha guardados
 * (`POST /…/mudancas/conferir`, em blocos) e tira os que não existem mais. A cópia guarda só o
 * que veio do servidor: lançamento feito no aparelho que ainda não subiu fica na fila, não aqui,
 * e nunca é tocado pela conferência.
 */

/** Sobe quando a forma guardada muda: a cópia antiga é descartada e a lista vem toda. */
export const FORMATO_INCREMENTAL = 1;

/** Tamanho da página pedida ao servidor. */
const LIMITE_POR_PAGINA = 1000;
/** Segurança: uma sincronização nunca pede mais que isto de páginas (1 milhão de registros). */
const MAX_PAGINAS = 1000;

/** D-PROD-557: ids por pedido de conferência (o mesmo limite do servidor). */
export const IDS_POR_CONFERENCIA = 2000;
/** D-PROD-557: até este tamanho a lista é conferida em toda sincronização. */
export const CONFERIR_SEMPRE_ATE = 20000;
/** D-PROD-557: lista maior que isso é conferida no máximo uma vez neste intervalo. */
export const INTERVALO_CONFERENCIA_LISTA_GRANDE_MS = 6 * 60 * 60 * 1000;

/** @param {string} a @param {string} b */
const desc = (a, b) => (a < b ? 1 : a > b ? -1 : 0);
const texto = (v) => (v === null || v === undefined ? '' : String(v));

/** Ordem da listagem do servidor: createdAt DESC, id DESC. */
export const ordemPorCriacao = (/** @type {any} */ a, /** @type {any} */ b) =>
  desc(texto(a?.created_date), texto(b?.created_date)) || desc(texto(a?.id), texto(b?.id));

/** D-PROD-345: ordem dos pontos de referência e das linhas: createdAt ASC, id ASC. */
export const ordemPorCriacaoCrescente = (/** @type {any} */ a, /** @type {any} */ b) => ordemPorCriacao(b, a);

/** D-PROD-345: ordem das tarefas: updatedAt DESC, id DESC. */
export const ordemPorAtualizacao = (/** @type {any} */ a, /** @type {any} */ b) =>
  desc(texto(a?.updated_date), texto(b?.updated_date)) || desc(texto(a?.id), texto(b?.id));

/** Ordem das leituras de cocho: dia da leitura DESC, depois createdAt DESC, id DESC. */
export const ordemPorDiaDaLeitura = (/** @type {any} */ a, /** @type {any} */ b) =>
  desc(texto(a?.data_leitura), texto(b?.data_leitura)) || ordemPorCriacao(a, b);

/**
 * Caminhos com sincronização incremental: a lista (sem filtros) → a rota de mudanças e a
 * ordem da listagem do servidor. Cada PORTA registra o seu (o caminho do recurso vive só na
 * porta do módulo — gates `lote-native` e afins), como `registrarLeiturasOffline`.
 * `conferirSempreAte` (D-PROD-874): a partir de quantos registros a conferência dos ids passa a ser só de tempos em
 * tempos; para a lista que o sistema nunca apaga (lotes do estoque), conferir milhares de ids a cada leitura é à toa.
 * @typedef {{mudancas: string, ordem: (a: any, b: any) => number, conferirSempreAte?: number}} DefinicaoIncremental
 * @type {Map<string, DefinicaoIncremental>}
 */
const CAMINHOS_INCREMENTAIS = new Map();

/**
 * @param {string} caminho a lista, exatamente como a porta a pede (sem query)
 * @param {DefinicaoIncremental} definicao
 */
export const registrarListaIncremental = (caminho, definicao) => {
  CAMINHOS_INCREMENTAIS.set(caminho, Object.freeze({ ...definicao }));
};

/**
 * D-PROD-741: listas que só se conhecem em uso (uma por módulo criado no MAK Studio). O reconhecimento é pelo caminho, e
 * não por um registro feito depois de saber quais módulos existem: sem internet, a cópia já guardada precisa ser
 * reconhecida logo na abertura. A rota de mudanças é sempre `<lista>/mudancas`.
 * @type {Array<{padrao: RegExp, ordem: (a: any, b: any) => number}>}
 */
const FAMILIAS_INCREMENTAIS = [];

/** @param {RegExp} padrao casa o caminho inteiro, sem query @param {{ordem: (a: any, b: any) => number}} definicao */
export const registrarFamiliaIncremental = (padrao, { ordem }) => {
  if (!FAMILIAS_INCREMENTAIS.some((f) => f.padrao.source === padrao.source)) FAMILIAS_INCREMENTAIS.push({ padrao, ordem });
};

/**
 * A resposta de `/…/mudancas` tem a forma do contrato? (Senão, quem chama cai na lista inteira.)
 * @param {any} r
 */
const respostaValida = (r) =>
  Boolean(r) &&
  typeof r === 'object' &&
  !Array.isArray(r) &&
  typeof r.agora === 'string' &&
  !Number.isNaN(Date.parse(r.agora)) &&
  Array.isArray(r.itens) &&
  Array.isArray(r.excluidos) &&
  (r.proximo === null || typeof r.proximo === 'string');

/** @param {string} caminho @returns {DefinicaoIncremental|null} */
export const incrementalDe = (caminho) => {
  const lista = CAMINHOS_INCREMENTAIS.get(caminho);
  if (lista) return lista;
  const familia = FAMILIAS_INCREMENTAIS.find((f) => f.padrao.test(caminho));
  return familia ? { mudancas: `${caminho}/mudancas`, ordem: familia.ordem } : null;
};

/**
 * Lê a lista pelo que mudou desde a marca guardada.
 *
 * @param {{
 *   caminho: string,
 *   guardada?: {corpo: unknown, marca?: string|null, formato?: number|null, conferido_em?: number|null},
 *   pedir: (caminho: string) => Promise<any>,
 *   conferir?: (caminho: string, ids: string[]) => Promise<any>,
 *   agora?: () => number,
 * }} p `pedir`: GET na rede (sem cópia), com o timeout de quem chama. `conferir` (D-PROD-557): POST na rede com
 *   os ids guardados; sem ela, nada é conferido.
 * @returns {Promise<{corpo: any[], marca: string, conferido_em: number|null}>}
 */
export const lerIncremental = async ({ caminho, guardada, pedir, conferir, agora = () => Date.now() }) => {
  const inc = incrementalDe(caminho);
  if (!inc) throw new Error(`incremental: caminho sem registro "${caminho}"`);
  const podeContinuar =
    Boolean(guardada?.marca) && guardada?.formato === FORMATO_INCREMENTAL && Array.isArray(guardada?.corpo);

  /**
   * @param {string|null} desde
   * @returns {Promise<{corpo: any[], marca: string}|{recarregar: true}>}
   */
  const sincronizar = async (desde) => {
    /** @type {Map<string, any>} */
    const porId = new Map();
    if (desde) for (const item of /** @type {any[]} */ (guardada?.corpo ?? [])) if (item?.id != null) porId.set(String(item.id), item);
    let marca = null;
    let cursor = null;
    for (let pagina = 0; pagina < MAX_PAGINAS; pagina += 1) {
      const busca = new URLSearchParams();
      if (desde) busca.set('desde', desde);
      if (cursor) busca.set('cursor', cursor);
      busca.set('limite', String(LIMITE_POR_PAGINA));
      const resposta = await pedir(`${inc.mudancas}?${busca.toString()}`);
      if (!respostaValida(resposta)) throw new Error(`incremental: resposta fora do contrato em "${inc.mudancas}"`);
      if (resposta.recarregar) return { recarregar: true };
      // A marca nova é o "agora" da PRIMEIRA página: o que mudar durante as páginas seguintes
      // volta na próxima sincronização (a margem do servidor cobre o resto).
      if (marca === null) marca = resposta.agora;
      for (const id of resposta.excluidos) porId.delete(String(id));
      for (const item of resposta.itens) if (item?.id != null) porId.set(String(item.id), item);
      cursor = resposta.proximo;
      if (!cursor) break;
    }
    if (cursor) throw new Error(`incremental: páginas demais em "${caminho}"`);
    return { corpo: [...porId.values()].sort(inc.ordem), marca: /** @type {string} */ (marca) };
  };

  const r = await sincronizar(podeContinuar ? /** @type {string} */ (guardada?.marca) : null);
  if ('recarregar' in r) {
    const tudo = await sincronizar(null);
    if ('recarregar' in tudo) throw new Error(`incremental: o servidor pediu recarga sem "desde" em "${caminho}"`);
    // A lista veio inteira do servidor: não há o que conferir.
    return { ...tudo, conferido_em: agora() };
  }
  if (!podeContinuar) return { ...r, conferido_em: agora() };
  return conferirGuardados({ inc, resultado: r, guardada, conferir, agora });
};

/**
 * D-PROD-557 — tira da lista os registros que o aparelho tinha guardados e o servidor não tem mais.
 * Confere só os ids que já estavam na cópia (o que acabou de chegar existe). Falha na conferência
 * (sem rede, servidor antigo sem a rota) não estraga a sincronização: a lista fica como estava e
 * a conferência tenta de novo na próxima vez.
 *
 * @param {{
 *   inc: DefinicaoIncremental,
 *   resultado: {corpo: any[], marca: string},
 *   guardada?: {corpo: unknown, conferido_em?: number|null},
 *   conferir?: (caminho: string, ids: string[]) => Promise<any>,
 *   agora: () => number,
 * }} p
 * @returns {Promise<{corpo: any[], marca: string, conferido_em: number|null}>}
 */
const conferirGuardados = async ({ inc, resultado, guardada, conferir, agora }) => {
  const anterior = Number.isFinite(Number(guardada?.conferido_em)) ? Number(guardada?.conferido_em) : null;
  if (typeof conferir !== 'function') return { ...resultado, conferido_em: anterior };
  const lista = resultado.corpo;
  if (lista.length > (inc.conferirSempreAte ?? CONFERIR_SEMPRE_ATE) && anterior !== null && agora() - anterior < INTERVALO_CONFERENCIA_LISTA_GRANDE_MS) {
    return { ...resultado, conferido_em: anterior };
  }
  const tinha = new Set();
  for (const item of /** @type {any[]} */ (Array.isArray(guardada?.corpo) ? guardada.corpo : [])) if (item?.id != null) tinha.add(String(item.id));
  const aConferir = lista.map((item) => String(item?.id)).filter((id) => tinha.has(id));
  if (aConferir.length === 0) return { ...resultado, conferido_em: agora() };
  /** @type {Set<string>} */
  const ausentes = new Set();
  try {
    for (let i = 0; i < aConferir.length; i += IDS_POR_CONFERENCIA) {
      const bloco = aConferir.slice(i, i + IDS_POR_CONFERENCIA);
      const resposta = await conferir(`${inc.mudancas}/conferir`, bloco);
      if (!resposta || typeof resposta !== 'object' || !Array.isArray(resposta.ausentes)) {
        return { ...resultado, conferido_em: anterior };
      }
      const doBloco = new Set(bloco);
      for (const id of resposta.ausentes) if (doBloco.has(String(id))) ausentes.add(String(id));
    }
  } catch {
    return { ...resultado, conferido_em: anterior };
  }
  const corpo = ausentes.size === 0 ? lista : lista.filter((item) => !ausentes.has(String(item?.id)));
  return { ...resultado, corpo, conferido_em: agora() };
};

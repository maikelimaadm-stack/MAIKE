/**
 * D-PROD-408 — os pedidos do Cadastro do Mapa ao editor do Mapa Geral, pelo endereço. Um lugar só para o que antes era
 * só do lote de pontos (D-PROD-405): o "+ Novo" de cada aba, o "Editar no mapa" de um registro e o "Cadastrar em
 * lote" abrem o MESMO editor do Mapa Geral (`EditorNoMapa`), e ao salvar ou fechar voltam ao cadastro, na aba de
 * origem.
 *
 *  - `MapaGeral?editor=pontos-lote`: os pontos em lote (pede `novo` no Cadastro do Mapa);
 *  - `MapaGeral?editor=novo&tipo=area|linha|ponto`: já desenhando aquele tipo (pede `novo`);
 *  - `MapaGeral?editor=editar&tipo=area|linha|ponto&id=<id>`: já editando aquele item (pede `editar`).
 *
 * O pedido fica no endereço enquanto o editor está aberto: é por ele que o `Layout` deixa quem só tem o Cadastro do
 * Mapa abrir o Mapa Geral (o resto do Mapa Geral continua pelas permissões dele) e que o botão voltar do aparelho ou
 * do navegador leva de volta ao cadastro. Sem React e sem servidor.
 */

/** A chave do pedido no endereço do Mapa Geral. */
export const CHAVE_DO_PEDIDO = "editor";
/** Os tipos que o editor desenha e edita, e a aba do Cadastro do Mapa de cada um. */
export const ABA_DO_TIPO = Object.freeze({ area: "areas", ponto: "pontos", linha: "linhas" });
/** O valor de `editor=` de cada pedido. */
const VALOR_DA_ACAO = Object.freeze({ lote: "pontos-lote", novo: "novo", editar: "editar" });
const ACAO_DO_VALOR = Object.freeze({ "pontos-lote": "lote", novo: "novo", editar: "editar" });

/** @param {Record<string, unknown>} obj @param {unknown} chave */
const temChave = (obj, chave) => typeof chave === "string" && Object.prototype.hasOwnProperty.call(obj, chave);

/**
 * O endereço (sem o "?") de um pedido ao editor.
 * @param {{ acao: "lote" | "novo" | "editar", tipo?: string, id?: string | number }} pedido
 */
export function enderecoDoPedido({ acao, tipo, id }) {
  const p = new URLSearchParams();
  p.set(CHAVE_DO_PEDIDO, VALOR_DA_ACAO[acao]);
  if (acao !== "lote" && tipo) p.set("tipo", tipo);
  if (acao === "editar" && id != null) p.set("id", String(id));
  return p.toString();
}

/** O "Cadastrar em lote" do Cadastro do Mapa (D-PROD-405). */
export const ENDERECO_DO_LOTE_DE_PONTOS = enderecoDoPedido({ acao: "lote" });

/**
 * @typedef {{ acao: "lote" | "novo" | "editar", tipo: string | null, id: string | null, valido: boolean, chave: string }} PedidoDoEditor
 */

/**
 * O pedido que está no endereço, ou `null` quando não há (ou o valor de `editor=` é desconhecido). Um pedido com o tipo
 * desconhecido ou, na edição, sem o id, vem com `valido: false`: o Mapa Geral avisa e volta ao cadastro.
 * @param {string | URLSearchParams | null | undefined} busca
 * @returns {PedidoDoEditor | null}
 */
export function lerPedido(busca) {
  const p = busca instanceof URLSearchParams ? busca : new URLSearchParams(busca || "");
  const valor = p.get(CHAVE_DO_PEDIDO);
  if (!temChave(ACAO_DO_VALOR, valor)) return null;
  const acao = ACAO_DO_VALOR[/** @type {keyof typeof ACAO_DO_VALOR} */ (valor)];
  if (acao === "lote") return { acao, tipo: "ponto", id: null, valido: true, chave: String(valor) };
  const tipoLido = p.get("tipo");
  const tipo = temChave(ABA_DO_TIPO, tipoLido) ? tipoLido : null;
  const id = acao === "editar" ? (p.get("id") || "").trim() || null : null;
  const valido = Boolean(tipo) && (acao === "novo" || Boolean(id));
  return { acao, tipo, id, valido, chave: `${valor}|${tipoLido ?? ""}|${id ?? ""}` };
}

/**
 * A ação do Cadastro do Mapa que o pedido exige: `novo` para desenhar (e para o lote), `editar` para mudar um item.
 * @param {PedidoDoEditor} pedido
 * @returns {"novo" | "editar"}
 */
export function permissaoDoPedido(pedido) {
  return pedido?.acao === "editar" ? "editar" : "novo";
}

/**
 * Para onde o editor aberto pelo pedido volta (sem o "?"): o Cadastro do Mapa, na aba do tipo (o lote, na aba Pontos;
 * um tipo desconhecido, na aba Áreas, a primeira).
 * @param {PedidoDoEditor | null} pedido
 */
export function voltaDoPedido(pedido) {
  const aba = pedido?.tipo && temChave(ABA_DO_TIPO, pedido.tipo) ? ABA_DO_TIPO[/** @type {keyof typeof ABA_DO_TIPO} */ (pedido.tipo)] : "areas";
  return `aba=${aba}`;
}

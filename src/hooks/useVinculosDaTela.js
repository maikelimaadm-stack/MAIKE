import { useEffect, useRef, useState } from "react";
import { abrirVinculos, ouvirRegistroPedido, registroAtendido, registroPedido } from "@/lib/vinculos/vinculosBus";
import { notifyInfo } from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";

/** Os hooks da ação Vínculos na tela Base1 (D-PROD-771). Sem o roteador: a tela também é desenhada fora dele. */

/** @typedef {import('@/hooks/useCadastroBase1Controller').CadastroBase1ControllerSurface} Controlador */
/** @typedef {string | ((linha: any) => { entidade: string, id: string, nome?: string | null } | null)} VinculosDaTela */

/**
 * O que o botão Vínculos faz com o registro marcado (ou aberto). `undefined`: a tela não tem a ação.
 * @param {any} c @param {VinculosDaTela | undefined} vinculos
 */
export const useAcaoVinculos = (c, vinculos) => {
  if (!vinculos) return undefined;
  const id = c.chrome?.selectedIds?.length === 1 ? String(c.chrome.selectedIds[0]) : null;
  const linhas = [...(c.recordNavRows ?? []), ...(c.visibleRows ?? []), ...(c.allItems ?? [])];
  const linha = (id && linhas.find((l) => String(l?.id) === id)) || (c.showForm && c.editingItem?.id ? c.editingItem : null);
  if (typeof vinculos === "function") {
    const alvo = linha ? vinculos(linha) : null;
    return alvo ? () => abrirVinculos(alvo) : undefined;
  }
  return () => {
    const alvo = linha?.id ?? id;
    if (alvo) abrirVinculos({ entidade: vinculos, id: String(alvo) });
  };
};

/**
 * O registro pedido pela janela Vínculos para esta tela, enquanto não for atendido.
 * @param {readonly string[]} tipos
 */
export const usePedidoDeRegistro = (tipos) => {
  const [, avisar] = useState(0);
  useEffect(() => ouvirRegistroPedido(() => avisar((n) => n + 1)), []);
  return tipos.length ? registroPedido(tipos) : null;
};

/**
 * Abre o registro que a pessoa tocou na janela Vínculos: na lista já carregada ou, se não está nela, depois de uma busca
 * pelo nome (ou pelo número). Não achou: diz, e a lista fica na tela.
 * @param {any} c @param {readonly string[]} tipos @param {VinculosDaTela} [vinculos] onde a linha não é o próprio registro (o ponto
 *   do mapa e o cocho dele), a mesma função da ação diz de quem é a linha
 */
export const useRegistroPedido = (c, tipos, vinculos = undefined) => {
  const buscado = useRef(/** @type {object | null} */ (null));
  const pedido = usePedidoDeRegistro(tipos);

  useEffect(() => {
    if (!pedido) return;
    const linhas = [...(c.allItems ?? []), ...(c.lista?.items ?? []), ...(c.visibleRows ?? [])];
    const linha = linhas.find((l) => String(l?.id) === pedido.id || (typeof vinculos === "function" && l && String(vinculos(l)?.id) === pedido.id));
    if (linha) {
      registroAtendido(pedido);
      c.handleEdit?.(linha);
      return;
    }
    // `isPending`: a lista ainda não ligou (a permissão ou a fazenda a caminho); desistir aqui perderia o pedido.
    if (c.isLoading || c.listaFetching || c.lista?.isPending) return;
    if (pedido.busca && buscado.current !== pedido && !c.listaErro) {
      buscado.current = pedido;
      if (c.showForm) c.closeForm?.();
      c.handleSearchApply?.(pedido.busca);
      return;
    }
    // A busca é aplicada no próximo desenho: só desiste depois que a lista dela chegou.
    if (buscado.current === pedido && String(c.chrome?.appliedSearch ?? "") !== pedido.busca) return;
    // Em páginas (D-PROD-874), o registro pode estar numa que ainda não veio.
    if (c.comTodas && c.lista?.hasMore && !c.listaErro) {
      c.lista.carregarTodas();
      return;
    }
    registroAtendido(pedido);
    if (!c.listaErro) notifyInfo(t("common.vincRegistroNaoEstaNaLista", "Este registro não está na lista."), t("common.vincVejaOsFiltros", "Ele pode estar escondido pelos filtros da tela."));
  });
};

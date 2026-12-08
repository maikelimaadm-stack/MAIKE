import React from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import {
  Check,
  Columns3,
  Download,
  Ellipsis,
  FileText,
  FilterX,
  LayoutGrid,
  ListChecks,
  ListPlus,
  Map as IconeMapa,
  MapPinned,
  Paperclip,
  Printer,
  Table2,
} from "lucide-react";

/**
 * D-PROD-491 — o botão "⋯" do cabeçalho do celular, com o menu da tela aberta (hoje, o das listas).
 *
 * O menu chega descrito como o sistema o desenha (`ItemDeMenu`: seções em linha, ✓, símbolos). No iPhone o botão
 * carrega o nome do menu (`data-topo-menu`) e a barra do sistema mostra o menu do próprio aparelho (D-PROD-482); no
 * site e no Android o mesmo menu abre aqui, na página, com o mesmo texto, a mesma ordem e o mesmo ✓.
 *
 * @typedef {import("@/lib/nativo/topoNativoIos").ItemDeMenu} ItemDeMenu
 */

/** O ícone da página de cada símbolo do sistema que o menu usa (o item que a tela deu com ícone usa o dela). */
export const ICONE_DO_SIMBOLO = Object.freeze({
  tablecells: Table2,
  "square.grid.2x2": LayoutGrid,
  "doc.text": FileText,
  "xmark.circle": FilterX,
  "square.and.arrow.down": Download,
  printer: Printer,
  "rectangle.split.3x1": Columns3,
  checklist: ListChecks,
  paperclip: Paperclip,
  map: IconeMapa,
  "mappin.and.ellipse": MapPinned,
  "text.badge.plus": ListPlus,
});

/** O nome do menu no cabeçalho (o mesmo que o `Layout` registra para a barra do sistema). */
export const NOME_DO_MENU_DA_TELA = "lista";

/**
 * As seções do menu: cada item com filhos em linha é uma seção; um item solto vira uma seção de um item só.
 * @param {ItemDeMenu[]} itens
 * @returns {{ id: string, titulo: string, itens: ItemDeMenu[] }[]}
 */
export function secoesDoMenu(itens) {
  return (itens ?? [])
    .map((item) =>
      item.filhos?.length
        ? { id: item.id, titulo: item.titulo || "", itens: item.filhos }
        : { id: `solto:${item.id}`, titulo: "", itens: [item] },
    )
    .filter((secao) => secao.itens.length > 0);
}

/**
 * @param {{ menu: { itens: ItemDeMenu[], aoEscolher: (id: string) => void, iconeDe?: (id: string) => React.ReactNode } }} props
 */
export default function MenuDaTelaNoTopo({ menu }) {
  const secoes = secoesDoMenu(menu.itens);
  if (!secoes.length) return null;

  /** @param {ItemDeMenu} item */
  const icone = (item) => {
    const daTela = menu.iconeDe?.(item.id);
    if (daTela) return daTela;
    const Icone = item.simbolo ? ICONE_DO_SIMBOLO[/** @type {keyof typeof ICONE_DO_SIMBOLO} */ (item.simbolo)] : null;
    return Icone ? <Icone aria-hidden="true" /> : null;
  };

  /** @param {ItemDeMenu} item */
  const conteudo = (item) => (
    <>
      <span className="mk-menu-tela__marca" aria-hidden="true">
        {item.marcado ? <Check /> : null}
      </span>
      <span className="mk-menu-tela__textos">
        <span className="mk-menu-tela__titulo">{item.titulo}</span>
        {item.subtitulo ? <span className="mk-menu-tela__sub">{item.subtitulo}</span> : null}
      </span>
      <span className="mk-menu-tela__icone" aria-hidden="true">
        {icone(item)}
      </span>
    </>
  );

  return (
    <Menu.Root>
      <Menu.Trigger asChild>
        <button
          type="button"
          className="mk-mhdr__round mk-mhdr__acao"
          data-topo-menu={NOME_DO_MENU_DA_TELA}
          data-topo-simbolo="ellipsis"
          aria-label="Mais opções"
          title="Mais opções"
          data-testid="menu-da-tela"
        >
          <Ellipsis aria-hidden="true" />
        </button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" sideOffset={6} collisionPadding={8} className="mk-menu mk-menu-tela z-50" data-testid="menu-da-tela-itens">
          {secoes.map((secao, n) => {
            // A seção com ✓ é uma escolha (como "Ver como"): os itens são de rádio, para o leitor de tela.
            const escolha = secao.itens.some((item) => typeof item.marcado === "boolean");
            const marcado = secao.itens.find((item) => item.marcado)?.id ?? "";
            return (
              <React.Fragment key={secao.id}>
                {n > 0 ? <Menu.Separator className="mk-menu-tela__divisa" /> : null}
                {secao.titulo ? <Menu.Label className="mk-menu-tela__secao">{secao.titulo}</Menu.Label> : null}
                {escolha ? (
                  <Menu.RadioGroup value={marcado}>
                    {secao.itens.map((item) => (
                      <Menu.RadioItem
                        key={item.id}
                        value={item.id}
                        disabled={item.desativado}
                        className="mk-menu-tela__item"
                        onSelect={() => menu.aoEscolher(item.id)}
                      >
                        {conteudo(item)}
                      </Menu.RadioItem>
                    ))}
                  </Menu.RadioGroup>
                ) : (
                  secao.itens.map((item) => (
                    <Menu.Item
                      key={item.id}
                      disabled={item.desativado}
                      className={`mk-menu-tela__item${item.destrutivo ? " is-destrutivo" : ""}`}
                      onSelect={() => menu.aoEscolher(item.id)}
                    >
                      {conteudo(item)}
                    </Menu.Item>
                  ))
                )}
              </React.Fragment>
            );
          })}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

import React from "react";
import { Ellipsis } from "lucide-react";
import FolhaDeMenu, { ICONE_DO_SIMBOLO, secoesDoMenu } from "@/components/common/FolhaDeMenu";

/**
 * D-PROD-491 — o botão "⋯" do cabeçalho do celular, com o menu da tela aberta (hoje, o das listas).
 *
 * D-PROD-495 — o menu abre numa folha só, a do Design System (`FolhaDeMenu`): cor cheia, as linhas em grupos, o
 * mesmo texto, a mesma ordem e o mesmo ✓. É a mesma folha no app do iPhone, no Android e no site no celular: no
 * iPhone a barra do sistema mostra o botão (`data-topo-simbolo`) e o toque nele volta para este botão da página.
 *
 * @typedef {import("@/lib/nativo/topoNativoIos").ItemDeMenu} ItemDeMenu
 */

export { ICONE_DO_SIMBOLO, secoesDoMenu };

/**
 * @param {{ menu: { itens: ItemDeMenu[], aoEscolher: (id: string) => void, iconeDe?: (id: string) => React.ReactNode } }} props
 */
export default function MenuDaTelaNoTopo({ menu }) {
  const [aberto, setAberto] = React.useState(false);
  if (!secoesDoMenu(menu.itens).length) return null;

  return (
    <>
      <button
        type="button"
        className="mk-mhdr__round mk-mhdr__acao"
        data-topo-simbolo="ellipsis"
        aria-label="Mais opções"
        title="Mais opções"
        aria-haspopup="dialog"
        aria-expanded={aberto}
        data-testid="menu-da-tela"
        onClick={() => setAberto(true)}
      >
        <Ellipsis aria-hidden="true" />
      </button>
      <FolhaDeMenu
        aberta={aberto}
        aoFechar={() => setAberto(false)}
        titulo="Mais opções"
        itens={menu.itens}
        aoEscolher={menu.aoEscolher}
        iconeDe={menu.iconeDe}
        testId="menu-da-tela-itens"
      />
    </>
  );
}

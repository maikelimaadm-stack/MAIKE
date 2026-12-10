import React from "react";
import { Zap } from "lucide-react";
import FolhaDeMenu, { ICONE_DO_SIMBOLO, secoesDoMenu } from "@/components/common/FolhaDeMenu";
import { registrarMenuDoTopo } from "@/lib/nativo/topoNativoIos";

/**
 * D-PROD-491 — o botão "⋯" do cabeçalho do celular, com o menu da tela aberta (hoje, o das listas).
 *
 * D-PROD-495 — o menu abre numa folha só, a do Design System (`FolhaDeMenu`): cor cheia, as linhas em grupos, o
 * mesmo texto, a mesma ordem e o mesmo ✓. É a mesma folha no app do iPhone, no Android e no site no celular: no
 * iPhone a barra do sistema mostra o botão (`data-topo-simbolo`) e o toque nele volta para este botão da página.
 *
 * D-PROD-506 — o botão volta a ser o raio (⚡) e, no iPhone, abre o pop-up do sistema preso a ele
 * (`data-topo-menu`): a barra do sistema desenha o menu com as mesmas linhas. No site, no Android e no app sem a barra
 * do sistema, a folha da página, como antes.
 *
 * @typedef {import("@/lib/nativo/topoNativoIos").ItemDeMenu} ItemDeMenu
 */

export { ICONE_DO_SIMBOLO, secoesDoMenu };

/**
 * @param {{ menu: { itens: ItemDeMenu[], aoEscolher: (id: string) => void, iconeDe?: (id: string) => React.ReactNode } }} props
 */
export default function MenuDaTelaNoTopo({ menu }) {
  const [aberto, setAberto] = React.useState(false);
  const { itens, aoEscolher } = menu;
  React.useEffect(() => registrarMenuDoTopo("acoes-da-tela", { titulo: "Mais opções", itens, aoEscolher }), [itens, aoEscolher]);
  if (!secoesDoMenu(menu.itens).length) return null;

  return (
    <>
      <button
        type="button"
        className="mk-mhdr__round mk-mhdr__acao"
        data-topo-simbolo="bolt.fill"
        data-topo-menu="acoes-da-tela"
        aria-label="Mais opções"
        title="Mais opções"
        aria-haspopup="dialog"
        aria-expanded={aberto}
        data-testid="menu-da-tela"
        onClick={() => setAberto(true)}
      >
        <Zap aria-hidden="true" />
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

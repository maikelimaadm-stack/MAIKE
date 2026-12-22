import React from "react";
import { Zap } from "lucide-react";
import { ICONE_DO_SIMBOLO, secoesDoMenu } from "@/components/common/FolhaDeMenu";
import MenuSuspenso from "@/components/common/MenuSuspenso";
import { t } from "@/lib/i18n";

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
 * D-PROD-521 — o ⚡ sai do cabeçalho e vai para a linha das ferramentas da lista, ao lado do filtro, da lupa e da
 * troca de visualização. Abre a folha da página em todo celular (no iPhone também): um modelo só.
 *
 * D-PROD-523 — o mesmo botão serve para a escolha da visualização (Tabela, Lista, Registro), em cima do botão de Novo:
 * outro ícone, outro nome e outra folha, com as mesmas linhas e o mesmo ✓.
 *
 * D-PROD-564 — o proprietário: "botão de mais opções você vai colocar menu suspenso". O ⚡ abre o menu suspenso padrão
 * (`MenuSuspenso`) preso a ele, não mais uma folha: no app do iPhone, o pop-up do sistema; no resto, o da página, com o
 * fundo cinza agrupado e os grupos brancos da folha da conta.
 *
 * @typedef {import("@/lib/nativo/topoNativoIos").ItemDeMenu} ItemDeMenu
 */

export { ICONE_DO_SIMBOLO, secoesDoMenu };

/**
 * @param {{
 *   menu: { itens: ItemDeMenu[], aoEscolher: (id: string) => void, iconeDe?: (id: string) => React.ReactNode },
 *   className?: string,
 *   rotulo?: string,
 *   titulo?: string,
 *   icone?: React.ReactNode,
 *   testId?: string,
 * }} props
 */
export default function MenuDaTela({
  menu,
  className = "mk-ferr__btn",
  rotulo = t("common.maisOpcoes", "Mais opções"),
  titulo = t("common.maisOpcoes", "Mais opções"),
  icone = null,
  testId = "menu-da-tela",
}) {
  return (
    <MenuSuspenso
      menu={menu}
      rotulo={rotulo}
      titulo={titulo}
      className={className}
      icone={icone ?? <Zap aria-hidden="true" />}
      testId={testId}
    />
  );
}

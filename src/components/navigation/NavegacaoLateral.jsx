import React from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronRight, House, PanelLeftClose, PanelLeftOpen, Search } from "lucide-react";
import { createPageUrl } from "@/utils";
import { flattenMenuPages, gruposDeTelas } from "@/lib/menuConfig";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { iconeDoModulo } from "@/components/navigation/MobileModulesView";
import { useMenuDoBotao } from "@/components/navigation/useMenuDoBotao";
import { t } from "@/lib/i18n";

/** O menu suspenso do ui não declara as props (como no `Layout`, D-PROD-294). */
/** @type {React.ComponentType<any>} */ const Conteudo = DropdownMenuContent;
/** @type {React.ComponentType<any>} */ const Item = DropdownMenuItem;
/** @type {React.ComponentType<any>} */ const Rotulo = DropdownMenuLabel;

/**
 * @typedef {{ id: string, title: string, url?: string, secao?: string }} TelaDoMenu
 * @typedef {{ id: string, title: string, url?: string, submenu?: TelaDoMenu[] }} ModuloDoMenu
 */

/**
 * As telas de um módulo, na ordem do menu, com o grupo ("Rotina", "Cadastros") de cada uma.
 * @param {ModuloDoMenu} modulo
 */
export function telasDoModulo(modulo) {
  const secaoDe = new Map((modulo.submenu || []).map((sub) => [sub.id, sub.secao || ""]));
  return flattenMenuPages(/** @type {any} */ (modulo.submenu?.length ? modulo.submenu : [modulo])).map((tela) => ({
    ...tela,
    secao: secaoDe.get(tela.id) || "",
  }));
}

/**
 * O módulo do menu recolhido: o ícone abre as telas num menu ao lado. No iPad o menu é o do sistema (D-PROD-722); a tela
 * escolhida passa pela mesma trava dos links (`aoClicarMenu`).
 * @param {{ modulo: ModuloDoMenu & { telas: ReturnType<typeof telasDoModulo> }, atual: boolean, paginaAtualUrl: string | null,
 *   aoClicarMenu: (event: any, destino: string) => void }} props
 */
function ModuloRecolhido({ modulo, atual, paginaAtualUrl, aoClicarMenu }) {
  const navigate = useNavigate();
  const Icone = iconeDoModulo(modulo.id);
  const grupos = gruposDeTelas(modulo.telas);
  const menu = useMenuDoBotao({
    titulo: modulo.title,
    itens: grupos.map((grupo, i) => ({
      id: `grupo-${i}`,
      titulo: grupo.titulo || "",
      filhos: grupo.telas.map((tela) => ({ id: tela.id, titulo: tela.title, marcado: tela.url === paginaAtualUrl })),
    })),
    aoEscolher: (id) => {
      const tela = modulo.telas.find((x) => x.id === id);
      if (!tela) return;
      const destino = createPageUrl(tela.url);
      let barrado = false;
      aoClicarMenu({ preventDefault: () => { barrado = true; } }, destino);
      if (!barrado) navigate(destino);
    },
  });
  return (
    <DropdownMenu open={menu.aberto} onOpenChange={menu.aoMudar}>
      <DropdownMenuTrigger asChild>
        <button
          ref={menu.ref}
          type="button"
          className="mk-ml__item mk-ml__grupo"
          title={modulo.title}
          aria-label={modulo.title}
          data-modulo={modulo.id}
          data-active={atual ? "true" : undefined}
        >
          <Icone aria-hidden="true" />
          <span>{modulo.title}</span>
        </button>
      </DropdownMenuTrigger>
      <Conteudo side="right" align="start" className="mk-ml__menu w-56" data-testid={`menu-lateral-flutuante-${modulo.id}`}>
        <Rotulo className="text-xs font-semibold">{modulo.title}</Rotulo>
        {grupos.map((grupo, i) => (
          <React.Fragment key={grupo.titulo || `g${i}`}>
            {i > 0 ? <DropdownMenuSeparator /> : null}
            {grupo.titulo ? <Rotulo className="text-[11px] text-slate-500 font-normal">{grupo.titulo}</Rotulo> : null}
            {grupo.telas.map((tela) => {
              const destino = createPageUrl(tela.url);
              return (
                <Item key={tela.id} asChild className="text-xs">
                  <Link
                    to={destino}
                    onClick={(/** @type {any} */ event) => aoClicarMenu(event, destino)}
                    aria-current={tela.url === paginaAtualUrl ? "page" : undefined}
                  >
                    {tela.title}
                  </Link>
                </Item>
              );
            })}
          </React.Fragment>
        ))}
      </Conteudo>
    </DropdownMenu>
  );
}

/**
 * D-PROD-564 — o menu lateral do computador e do tablet (md+), sem cartão, sobre o fundo da página: no alto "Buscar
 * telas" e "Início" (a troca de empresa fica logo acima, no topo: `SeletorDeEmpresa`); depois "Módulos", cada módulo um
 * grupo que abre e fecha (ícone, nome e a setinha) com as telas dele, em grupos ("Rotina", "Cadastros") quando o menu os
 * traz. A tela aberta fica marcada com a seleção do sistema e o módulo dela começa aberto. No pé, a conta de quem está
 * usando e o botão que recolhe o menu num trilho só de ícones (o nome de cada um no `title`); recolhido, o módulo abre
 * as telas num menu ao lado.
 *
 * Mostra exatamente os módulos e as telas que chegam (`menuItems` já filtrado pelas permissões) e todo link passa por
 * `aoClicarMenu` (a trava de alteração não salva e de permissão do `Layout`).
 *
 * @param {{
 *   menuItems: ModuloDoMenu[],
 *   paginaAtualUrl: string | null,
 *   moduloAtualId: string | null,
 *   naInicio: boolean,
 *   urlInicio: string,
 *   recolhido: boolean,
 *   aoRecolher: () => void,
 *   aoBuscar: () => void,
 *   aoClicarMenu: (event: any, destino: string) => void,
 *   conta?: React.ReactNode,
 * }} props
 */
export default function NavegacaoLateral({
  menuItems,
  paginaAtualUrl,
  moduloAtualId,
  naInicio,
  urlInicio,
  recolhido,
  aoRecolher,
  aoBuscar,
  aoClicarMenu,
  conta = null,
}) {
  const [abertos, setAbertos] = React.useState(() => new Set(moduloAtualId ? [moduloAtualId] : []));
  // O módulo da tela aberta (também a aberta por fora do menu) fica aberto.
  React.useEffect(() => {
    if (!moduloAtualId) return;
    setAbertos((antes) => (antes.has(moduloAtualId) ? antes : new Set([...antes, moduloAtualId])));
  }, [moduloAtualId]);
  const alternar = (/** @type {string} */ id) =>
    setAbertos((antes) => {
      const depois = new Set(antes);
      if (depois.has(id)) depois.delete(id);
      else depois.add(id);
      return depois;
    });

  const modulos = React.useMemo(() => menuItems.map((modulo) => ({ ...modulo, telas: telasDoModulo(modulo) })), [menuItems]);

  /** @param {{ id: string, title: string, url: string }} tela */
  const linkDaTela = (tela) => {
    const ativa = tela.url === paginaAtualUrl;
    const destino = createPageUrl(tela.url);
    return (
      <Link
        key={tela.id}
        to={destino}
        onClick={(event) => aoClicarMenu(event, destino)}
        className="mk-ml__tela"
        data-active={ativa ? "true" : undefined}
        aria-current={ativa ? "page" : undefined}
        data-tela={tela.url}
      >
        <span>{tela.title}</span>
      </Link>
    );
  };

  return (
    <aside className={`mk-ml hidden md:flex${recolhido ? " mk-ml--recolhido" : ""}`} data-testid="menu-lateral" data-recolhido={recolhido ? "true" : "false"}>
      <div className="mk-ml__topo">
        <button type="button" className="mk-ml__item" onClick={aoBuscar} title={t("navigation.buscarTelas", "Buscar telas")} aria-label={t("navigation.buscarTelas", "Buscar telas")} data-testid="menu-lateral-buscar">
          <Search aria-hidden="true" />
          <span>{t("navigation.buscarTelas", "Buscar telas")}</span>
        </button>
      </div>

      <nav aria-label={t("navigation.menuLateral", "Menu lateral")} className="mk-ml__nav">
        <Link
          to={urlInicio}
          onClick={(event) => aoClicarMenu(event, urlInicio)}
          className="mk-ml__item"
          data-active={naInicio ? "true" : undefined}
          aria-current={naInicio ? "page" : undefined}
          title={t("common.inicio", "Início")}
        >
          <House aria-hidden="true" />
          <span>{t("common.inicio", "Início")}</span>
        </Link>

        <div className="mk-ml__rotulo" aria-hidden={recolhido ? "true" : undefined}>
          {t("common.modulos", "Módulos")}
        </div>
        <ul className="mk-ml__modulos">
          {modulos.map((modulo) => {
            const Icone = iconeDoModulo(modulo.id);
            const atual = modulo.id === moduloAtualId;
            const grupos = gruposDeTelas(modulo.telas);
            if (recolhido) {
              return (
                <li key={modulo.id} className="mk-ml__modulo">
                  <ModuloRecolhido modulo={modulo} atual={atual} paginaAtualUrl={paginaAtualUrl} aoClicarMenu={aoClicarMenu} />
                </li>
              );
            }
            const aberto = abertos.has(modulo.id);
            return (
              <li key={modulo.id} className="mk-ml__modulo">
                <button
                  type="button"
                  className="mk-ml__item mk-ml__grupo"
                  aria-expanded={aberto}
                  aria-controls={`mk-ml-${modulo.id}`}
                  onClick={() => alternar(modulo.id)}
                  data-modulo={modulo.id}
                  data-active={atual ? "true" : undefined}
                  title={modulo.title}
                >
                  <Icone aria-hidden="true" />
                  <span>{modulo.title}</span>
                  <ChevronRight className="mk-ml__chev" aria-hidden="true" />
                </button>
                {/* fechado, as telas ficam na página escondidas (o aria-controls aponta para elas) */}
                <div id={`mk-ml-${modulo.id}`} className="mk-ml__telas" hidden={!aberto}>
                  {grupos.map((grupo, i) => (
                    <div key={grupo.titulo || `g${i}`} className="mk-ml__secao" role="group" aria-label={grupo.titulo || undefined}>
                      {grupo.titulo ? <div className="mk-ml__secao-titulo">{grupo.titulo}</div> : null}
                      {grupo.telas.map((tela) => linkDaTela(tela))}
                    </div>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="mk-ml__pe">
        {conta}
        <button
          type="button"
          className="mk-ml__recolher"
          onClick={aoRecolher}
          title={recolhido ? t("navigation.expandirMenuLateral", "Expandir menu lateral") : t("navigation.recolherMenuLateral", "Recolher menu lateral")}
          aria-label={recolhido ? t("navigation.expandirMenuLateral", "Expandir menu lateral") : t("navigation.recolherMenuLateral", "Recolher menu lateral")}
          aria-pressed={recolhido}
          data-testid="menu-lateral-recolher"
        >
          {recolhido ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
        </button>
      </div>
    </aside>
  );
}

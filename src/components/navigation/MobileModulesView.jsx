import React from "react";
import { Link } from "react-router-dom";
import { useVoltar } from "@/lib/app/botaoVoltar";
import { prenderTelaNoTeclado } from "@/lib/nativo/telaParadaNoTeclado";
import { ChevronRight, Folder, Search, X } from "lucide-react";
import { ICONE_DO_MODULO } from "@/lib/icones/iconesDoSistema";
import { createPageUrl } from "@/utils";
import { flattenMenuPages, gruposDeTelas } from "@/lib/menuConfig";
import { achaNaPesquisa } from "@/lib/base1/pesquisaDoModelo";
import { t } from "@/lib/i18n";

/**
 * Ícone de cada módulo (id do `menuConfig`), da biblioteca única (`@/lib/icones/iconesDoSistema`, D-PROD-565). O mesmo
 * mapa serve o menu lateral do computador, os Módulos do celular e o tablet. D-PROD-565: telas e submenus vão só com
 * texto (ícone só nos módulos, nas ações padrão e nos status); substitui os ícones por tela da D-PROD-509.
 */
export const ICONE_MODULO = Object.freeze(
  Object.fromEntries(Object.entries(ICONE_DO_MODULO).map(([id, c]) => [id, c.web])),
);

/** Ícone de um módulo pelo id (sem ícone próprio, a pasta). */
export const iconeDoModulo = (/** @type {string | null | undefined} */ id) =>
  /** @type {React.ComponentType<{ size?: number | string, className?: string }>} */ (
    (id && ICONE_MODULO[/** @type {keyof typeof ICONE_MODULO} */ (id)]) || Folder
  );

const contarTelas = (/** @type {number} */ n) => t("navigation.contagemDeTelas", { one: "{{count}} tela", other: "{{count}} telas" }, { count: n });

/**
 * Tela de Módulos do celular — aberta pela aba "Módulos" da barra inferior ou
 * pelo voltar de uma tela. Grade com os módulos; ao tocar, as telas do módulo.
 *
 * @param {{
 *   menuItems: Array<{ id: string, title: string, submenu?: Array<{ id: string, title: string, url?: string, secao?: string }> }>,
 *   moduloId: string | null,
 *   onModulo: (id: string | null) => void,
 *   moduloAtualId: string | null,
 *   paginaAtualUrl: string | null,
 *   onAbrirTela: (event: React.MouseEvent, url: string) => void,
 *   onVoltar?: (() => void) | null,
 * }} props
 */
export default function MobileModulesView({ menuItems, moduloId, onModulo, moduloAtualId, paginaAtualUrl, onAbrirTela, onVoltar = null }) {
  const [busca, setBusca] = React.useState("");
  const raizRef = React.useRef(/** @type {HTMLDivElement | null} */ (null));
  // D-PROD-559: com o teclado aberto na busca, a página não sobe.
  const soltarTela = React.useRef(/** @type {(() => void) | null} */ (null));
  const prenderTela = () => {
    soltarTela.current?.();
    soltarTela.current = prenderTelaNoTeclado();
  };
  const liberarTela = () => {
    soltarTela.current?.();
    soltarTela.current = null;
  };
  React.useEffect(() => liberarTela, []);
  // D-PROD-427: o voltar do Android: de um módulo para todos os módulos; de todos os módulos, fecha.
  useVoltar(() => onVoltar?.(), { ativo: Boolean(onVoltar), camada: raizRef });
  const termo = busca.trim();

  const modulos = React.useMemo(
    () =>
      menuItems.map((item) => {
        // D-PROD-564: o grupo de cada tela ("Rotina", "Cadastros") vem do menu; a lista não muda por ele.
        const secaoDe = new Map((item.submenu || []).map((sub) => [sub.id, sub.secao || ""]));
        return {
          id: item.id,
          title: item.title,
          pages: flattenMenuPages(/** @type {any} */ (item.submenu?.length ? item.submenu : [item])).map((page) => ({
            ...page,
            secao: secaoDe.get(page.id) || "",
          })),
        };
      }),
    [menuItems],
  );

  const modulo = moduloId ? modulos.find((m) => m.id === moduloId) || null : null;
  const resultados = termo
    ? modulos.flatMap((m) =>
        m.pages.filter((p) => achaNaPesquisa(p.title, termo)).map((p) => ({ ...p, moduleTitle: m.title })),
      )
    : [];

  const linhaTela = (page, sub = null) => {
    const aberta = page.url === paginaAtualUrl;
    return (
      <Link
        key={page.id}
        to={createPageUrl(page.url)}
        onClick={(event) => onAbrirTela(event, page.url)}
        aria-current={aberta ? "page" : undefined}
        className="mk-mods__row"
      >
        <span className="mk-mods__row-label">
          {page.title}
          {sub ? <span className="mk-mods__row-sub">{sub}</span> : null}
        </span>
        {aberta ? <span className="mk-mods__open">{t("navigation.aberta", "Aberta")}</span> : null}
        <span className="mk-mods__chev" aria-hidden>
          <ChevronRight size={15} />
        </span>
      </Link>
    );
  };

  return (
    <div ref={raizRef} className="mk-mods md:hidden" role="dialog" aria-label={t("common.modulos", "Módulos")}>
      <div className="mk-mods__inner">
        <div className="mk-pill" role="search">
          <span className="mk-pill__icon" aria-hidden>
            <Search size={16} />
          </span>
          <input
            type="text"
            inputMode="search"
            autoComplete="off"
            value={busca}
            onChange={(event) => setBusca(event.target.value)}
            onFocus={prenderTela}
            onBlur={liberarTela}
            placeholder={t("navigation.buscarTela", "Buscar tela")}
            aria-label={t("navigation.buscarTela", "Buscar tela")}
          />
          {busca ? (
            <button type="button" className="mk-pill__clear" aria-label={t("common.limparBusca", "Limpar busca")} onClick={() => setBusca("")}>
              <X size={16} />
            </button>
          ) : null}
        </div>

        {termo ? (
          <div className="mk-mods__list">
            {resultados.map((page) => linhaTela(page, page.moduleTitle))}
            {!resultados.length ? <div className="mk-mods__empty">{t("navigation.nenhumaTelaEncontrada", "Nenhuma tela encontrada.")}</div> : null}
          </div>
        ) : modulo ? (
          <>
            <div className="mk-mods__head">
              <span className="mk-mods__badge" aria-hidden>
                {React.createElement(iconeDoModulo(modulo.id), { size: 19 })}
              </span>
              <div className="min-w-0 flex-1">
                <div className="mk-mods__head-eyebrow">{t("navigation.modulo", "Módulo")}</div>
                <div className="mk-mods__head-name">{modulo.title}</div>
              </div>
              <span className="mk-mods__count">{contarTelas(modulo.pages.length)}</span>
            </div>
            {gruposDeTelas(modulo.pages).map((grupo) => (
              <div key={grupo.titulo || "telas"} className="mk-mods__grupo" role="group" aria-label={grupo.titulo || undefined}>
                {grupo.titulo ? <div className="mk-mods__secao">{grupo.titulo}</div> : null}
                <div className="mk-mods__list">{grupo.telas.map((page) => linhaTela(page))}</div>
              </div>
            ))}
          </>
        ) : (
          <>
            <div className="mk-mods__grid">
              {modulos.map((m) => {
                const Icon = iconeDoModulo(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    className={`mk-mods__tile${m.id === moduloAtualId ? " is-current" : ""}`}
                    onClick={() => onModulo(m.id)}
                  >
                    <span className="mk-mods__badge" aria-hidden>
                      <Icon size={19} />
                    </span>
                    <span className="mk-mods__tile-name">{m.title}</span>
                    <span className="mk-mods__tile-count">{contarTelas(m.pages.length)}</span>
                  </button>
                );
              })}
            </div>
            <div className="mk-mods__hint">{t("navigation.toqueNoModuloParaVerAsTelas", "Toque no módulo para ver as telas dele.")}</div>
          </>
        )}
      </div>
    </div>
  );
}

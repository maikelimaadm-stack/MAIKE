import React from "react";
import { Link } from "react-router-dom";
import { useVoltar } from "@/lib/app/botaoVoltar";
import { prenderTelaNoTeclado } from "@/lib/nativo/telaParadaNoTeclado";
import {
  BadgeCheck,
  Beef,
  Boxes,
  Briefcase,
  Building2,
  CalendarRange,
  ChevronRight,
  CloudSun,
  Coins,
  Droplet,
  Droplets,
  Fence,
  FlaskConical,
  Folder,
  Handshake,
  KeyRound,
  LandPlot,
  ListChecks,
  ListOrdered,
  ListTree,
  Map,
  MapPinned,
  Package,
  PackageOpen,
  PawPrint,
  Pen,
  PieChart,
  ReceiptText,
  Ruler,
  Search,
  Settings,
  SlidersHorizontal,
  Sprout,
  Tags,
  Tractor,
  TrendingUp,
  Truck,
  UserRound,
  Warehouse,
  Wrench,
  X,
} from "lucide-react";
import { createPageUrl } from "@/utils";
import { flattenMenuPages } from "@/lib/menuConfig";

/**
 * Ícone de cada módulo (id do `menuConfig`). D-PROD-509: cada módulo e cada tela com um ícone só dele — nenhum
 * ícone repetido entre módulos e telas. O nome do ícone no `menuConfig` é o mesmo (site e app iguais, R14).
 */
export const ICONE_MODULO = {
  mapa: MapPinned,
  manejo: Beef,
  "suporte-mapa": PackageOpen,
  "gestao-rural": Briefcase,
  patrimonio: Truck,
  administracao: Settings,
};

/** Ícone de cada tela (url do `menuConfig`). */
export const ICONE_TELA = {
  MapaGeral: Map,
  MapaCadastro: Pen,
  CadastroLotes: Fence,
  CadastroSetores: LandPlot,
  CategoriasManejo: PawPrint,
  Estacoes: CloudSun, // D-PROD-188
  Culturas: Sprout, // D-PROD-215
  CurvasGanho: TrendingUp, // D-PROD-189
  Formulacoes: FlaskConical, // D-PROD-203
  Bebedouros: Droplet,
  Produtos: Package,
  Categorias: Tags,
  Marcas: BadgeCheck,
  UnidadesMedida: Ruler,
  LocaisEstoque: Warehouse,
  Estoque: Boxes, // D-PROD-255
  TiposTarefa: ListChecks,
  TiposAtividade: Wrench, // ATIVIDADES-A
  ModelosProcesso: ListOrdered, // ATIVIDADES-B
  ProcessosArea: CalendarRange, // ATIVIDADES-C
  GruposAtividades: Folder,
  Empresa: Building2,
  Usuarios: UserRound,
  Permissoes: KeyRound,
  ConfiguracoesGerais: SlidersHorizontal,
  Parceiros: Handshake,
  CentrosCusto: Coins,
  CentrosResultado: PieChart,
  NaturezasFinanceiras: ListTree,
  LancamentosFinanceiros: ReceiptText,
  // D-PROD-157 — Patrimônio e Frota (D-PROD-162: só Bens e Abastecimentos).
  BensPatrimoniais: Tractor,
  // D-PROD-159 — Abastecimentos (Droplets ≠ Droplet dos Bebedouros).
  Abastecimentos: Droplets,
};

const contarTelas = (n) => `${n} ${n === 1 ? "tela" : "telas"}`;

/**
 * Tela de Módulos do celular — aberta pela aba "Módulos" da barra inferior ou
 * pelo voltar de uma tela. Grade com os módulos; ao tocar, as telas do módulo.
 *
 * @param {{
 *   menuItems: Array<{ id: string, title: string, submenu?: Array<{ id: string, title: string, url?: string }> }>,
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
  const termo = busca.trim().toLowerCase();

  const modulos = React.useMemo(
    () =>
      menuItems.map((item) => ({
        id: item.id,
        title: item.title,
        pages: flattenMenuPages(/** @type {any} */ (item.submenu?.length ? item.submenu : [item])),
      })),
    [menuItems],
  );

  const modulo = moduloId ? modulos.find((m) => m.id === moduloId) || null : null;
  const resultados = termo
    ? modulos.flatMap((m) =>
        m.pages.filter((p) => p.title.toLowerCase().includes(termo)).map((p) => ({ ...p, moduleTitle: m.title })),
      )
    : [];

  const linhaTela = (page, sub = null) => {
    const Icon = ICONE_TELA[page.url] || Folder;
    const aberta = page.url === paginaAtualUrl;
    return (
      <Link
        key={page.id}
        to={createPageUrl(page.url)}
        onClick={(event) => onAbrirTela(event, page.url)}
        aria-current={aberta ? "page" : undefined}
        className="mk-mods__row"
      >
        <span className="mk-mods__row-icon" aria-hidden>
          <Icon size={16} />
        </span>
        <span className="mk-mods__row-label">
          {page.title}
          {sub ? <span className="mk-mods__row-sub">{sub}</span> : null}
        </span>
        {aberta ? <span className="mk-mods__open">Aberta</span> : null}
        <span className="mk-mods__chev" aria-hidden>
          <ChevronRight size={15} />
        </span>
      </Link>
    );
  };

  return (
    <div ref={raizRef} className="mk-mods lg:hidden" role="dialog" aria-label="Módulos">
      <div className="mk-mods__inner">
        <div className="mk-pill" role="search">
          {busca ? (
            <button type="button" className="mk-pill__clear" aria-label="Limpar busca" onClick={() => setBusca("")}>
              <X size={16} />
            </button>
          ) : (
            <span className="mk-pill__icon" aria-hidden>
              <Search size={16} />
            </span>
          )}
          <input
            type="text"
            inputMode="search"
            autoComplete="off"
            value={busca}
            onChange={(event) => setBusca(event.target.value)}
            onFocus={prenderTela}
            onBlur={liberarTela}
            placeholder="Buscar tela"
            aria-label="Buscar tela"
          />
        </div>

        {termo ? (
          <div className="mk-mods__list">
            {resultados.map((page) => linhaTela(page, page.moduleTitle))}
            {!resultados.length ? <div className="mk-mods__empty">Nenhuma tela encontrada.</div> : null}
          </div>
        ) : modulo ? (
          <>
            <div className="mk-mods__head">
              <span className="mk-mods__badge" aria-hidden>
                {React.createElement(ICONE_MODULO[modulo.id] || Folder, { size: 19 })}
              </span>
              <div className="min-w-0 flex-1">
                <div className="mk-mods__head-eyebrow">Módulo</div>
                <div className="mk-mods__head-name">{modulo.title}</div>
              </div>
              <span className="mk-mods__count">{contarTelas(modulo.pages.length)}</span>
            </div>
            <div className="mk-mods__list">{modulo.pages.map((page) => linhaTela(page))}</div>
          </>
        ) : (
          <>
            <div className="mk-mods__grid">
              {modulos.map((m) => {
                const Icon = ICONE_MODULO[m.id] || Folder;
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
            <div className="mk-mods__hint">Toque no módulo para ver as telas dele.</div>
          </>
        )}
      </div>
    </div>
  );
}

import React from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { B1Popover } from "@/components/cadastro/base1/Base1Ui";
import { focoFicaOndeEsta } from "@/components/cadastro/base1/janelaUnica";
import { ICONE_DO_SIMBOLO, secoesDoMenu } from "@/components/common/FolhaDeMenu";
import { abrirMenuDoSistema, menuDoSistemaLigado } from "@/lib/nativo/menuDoSistema";

/**
 * D-PROD-564 — o menu suspenso padrão das listas (o "⚡ Mais opções", o "…" do cabeçalho da tabela e o "⋯" da linha):
 * preso ao botão que o abriu, nunca uma folha. No app do iPhone com o pop-up do sistema (`menuDoSistema`) é ele que
 * abre, com as mesmas linhas, a mesma ordem, o ✓ e o vermelho do destrutivo; no site, no Android, num app sem o pop-up
 * ou se o sistema não abrir (`null`), abre o da página: fundo cinza agrupado (`--ds-bg`), os grupos em cartões brancos
 * com a linha fina entre as linhas e o ícone à esquerda. Igual no computador, no site do celular e no app (R14).
 * D-PROD-568: menu com opção marcada fica como o menu do sistema do iPhone — o ✓ na coluna da esquerda (as outras
 * linhas guardam o espaço) e o ícone à direita.
 *
 * O menu chega descrito como as telas já o descrevem (`ItemDeMenu`, com seções em `filhos`).
 *
 * @typedef {import("@/lib/nativo/topoNativoIos").ItemDeMenu} ItemDeMenu
 */

/**
 * As opções do pop-up do sistema, na ordem do menu: a primeira linha de cada grupo (menos o primeiro) abre um grupo
 * novo; o que está desativado não entra (o pop-up do sistema não desenha linha travada).
 * @param {ItemDeMenu[]} itens
 * @returns {{ id: string, titulo: string, simbolo?: string, marcado?: boolean, destrutivo?: boolean, grupo?: boolean }[]}
 */
export function opcoesDoSistema(itens) {
  /** @type {{ id: string, titulo: string, simbolo?: string, marcado?: boolean, destrutivo?: boolean, grupo?: boolean }[]} */
  const saida = [];
  secoesDoMenu(itens).forEach((secao, s) => {
    let primeira = true;
    for (const item of secao.itens) {
      if (item.desativado) continue;
      saida.push({
        id: item.id,
        titulo: item.titulo || "",
        ...(item.simbolo ? { simbolo: item.simbolo } : {}),
        ...(item.marcado ? { marcado: true } : {}),
        ...(item.destrutivo ? { destrutivo: true } : {}),
        ...(primeira && s > 0 && saida.length > 0 ? { grupo: true } : {}),
      });
      primeira = false;
    }
  });
  return saida;
}

/**
 * Abre o menu: o do sistema quando há; devolve `true` quando a página deve desenhar o dela.
 * @param {{ aberto: boolean, ancora: () => Element | null, itens: ItemDeMenu[], titulo?: string,
 *   aoEscolher: (id: string) => void, aoFechar: () => void }} p
 * @returns {boolean}
 */
export function useMenuSuspenso(p) {
  const ref = React.useRef(p);
  ref.current = p;
  const [naPagina, setNaPagina] = React.useState(false);
  const aberto = Boolean(p.aberto);

  React.useEffect(() => {
    if (!aberto) {
      setNaPagina(false);
      return undefined;
    }
    if (!menuDoSistemaLigado()) return undefined;
    let vivo = true;
    // D-PROD-571: fechou por fora ou saiu da tela com o pop-up do sistema aberto → ele fecha também.
    const desistencia = new AbortController();
    const agora = ref.current;
    const opcoes = opcoesDoSistema(agora.itens);
    if (!opcoes.length) {
      agora.aoFechar();
      return undefined;
    }
    abrirMenuDoSistema(/** @type {HTMLElement | null} */ (agora.ancora()), { titulo: agora.titulo || "", opcoes }, { sinal: desistencia.signal }).then((r) => {
      if (!vivo) return;
      if (r === null) {
        setNaPagina(true);
        return;
      }
      ref.current.aoFechar();
      if ("id" in r) ref.current.aoEscolher(r.id);
    });
    return () => {
      vivo = false;
      desistencia.abort();
    };
  }, [aberto]);

  return aberto && (naPagina || !menuDoSistemaLigado());
}

/**
 * O menu da página, preso a uma âncora.
 * @param {{
 *   aberto: boolean,
 *   aoFechar: () => void,
 *   ancora: () => Element | null,
 *   rotulo: string,
 *   itens: ItemDeMenu[],
 *   aoEscolher: (id: string) => void,
 *   iconeDe?: (id: string) => React.ReactNode,
 *   alinhar?: 'start' | 'center' | 'end',
 *   className?: string,
 *   testId?: string,
 * }} props
 */
export function MenuSuspensoNaPagina({ aberto, aoFechar, ancora, rotulo, itens, aoEscolher, iconeDe = undefined, alinhar = "end", className = undefined, testId = undefined }) {
  const ancoraRef = React.useRef(/** @type {Element | null} */ (null));
  const menuRef = React.useRef(/** @type {HTMLDivElement | null} */ (null));
  if (aberto) ancoraRef.current = ancora();
  if (!aberto) return null;

  const linhas = () =>
    /** @type {HTMLElement[]} */ (Array.from(menuRef.current?.querySelectorAll("[role^='menuitem']:not(:disabled)") ?? []));

  /** @param {React.KeyboardEvent<HTMLDivElement>} e */
  const andar = (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      return;
    }
    const lista = linhas();
    if (!lista.length || !["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const i = lista.indexOf(/** @type {HTMLElement} */ (document.activeElement));
    const prox =
      e.key === "Home" ? 0 : e.key === "End" ? lista.length - 1 : e.key === "ArrowDown" ? (i + 1) % lista.length : (i - 1 + lista.length) % lista.length;
    lista[prox]?.focus();
  };

  /** @param {ItemDeMenu} item */
  const icone = (item) => {
    const daTela = iconeDe?.(item.id);
    if (daTela) return daTela;
    const Icone = item.simbolo ? ICONE_DO_SIMBOLO[/** @type {keyof typeof ICONE_DO_SIMBOLO} */ (item.simbolo)] : null;
    return Icone ? <Icone aria-hidden="true" /> : null;
  };

  const secoes = secoesDoMenu(itens);
  const temMarca = secoes.some((secao) => secao.itens.some((item) => item.marcado === true));
  return (
    <B1Popover
      open
      onOpenChange={(o) => {
        if (!o) aoFechar();
      }}
      ancoraRef={ancoraRef}
      align={alinhar}
      className={cn("mk-ms-pop z-[10000] w-auto min-w-[14rem] max-w-[min(calc(100vw-16px),20rem)] p-0", className)}
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        const lista = linhas();
        (lista.find((el) => el.getAttribute("aria-checked") === "true") ?? lista[0])?.focus();
      }}
      onCloseAutoFocus={(e) => {
        if (focoFicaOndeEsta(e)) return;
        e.preventDefault();
        /** @type {HTMLElement | null} */ (ancora())?.focus?.();
      }}
    >
      <div ref={menuRef} role="menu" aria-label={rotulo} className="mk-ms" data-testid={testId} onKeyDown={andar}>
        {secoes.map((secao) => {
          const escolha = secao.itens.some((item) => typeof item.marcado === "boolean");
          return (
            <div key={secao.id} role="group" aria-label={secao.titulo || undefined} className="mk-ms__secao">
              {secao.titulo ? <div className="mk-ms__titulo">{secao.titulo}</div> : null}
              <div className="mk-ms__grupo">
                {secao.itens.map((item) => {
                  const desenho = icone(item);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role={escolha ? "menuitemradio" : "menuitem"}
                      aria-checked={escolha ? Boolean(item.marcado) : undefined}
                      disabled={item.desativado}
                      title={item.subtitulo || undefined}
                      className={cn("mk-ms__linha", item.destrutivo && "is-destrutivo", item.marcado && "is-marcado")}
                      data-item={item.id}
                      onClick={() => {
                        aoFechar();
                        aoEscolher(item.id);
                      }}
                    >
                      <span className="mk-ms__icone" aria-hidden="true">
                        {temMarca ? item.marcado ? <Check className="mk-ms__marca" aria-hidden="true" /> : null : desenho}
                      </span>
                      <span className="mk-ms__nome">{item.titulo}</span>
                      {temMarca && desenho ? (
                        <span className="mk-ms__icone" aria-hidden="true">
                          {desenho}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </B1Popover>
  );
}

/**
 * O botão e o menu suspenso dele.
 * @param {{
 *   menu: { itens: ItemDeMenu[], aoEscolher: (id: string) => void, iconeDe?: (id: string) => React.ReactNode },
 *   rotulo: string,
 *   titulo?: string,
 *   className?: string,
 *   classeDoMenu?: string,
 *   icone: React.ReactNode,
 *   testId?: string,
 *   alinhar?: 'start' | 'center' | 'end',
 *   desativado?: boolean,
 *   botaoProps?: Record<string, any>,
 * }} props
 */
export default function MenuSuspenso({ menu, rotulo, titulo = "", className = undefined, classeDoMenu = undefined, icone, testId = undefined, alinhar = "end", desativado = false, botaoProps = undefined }) {
  const [aberto, setAberto] = React.useState(false);
  const botaoRef = React.useRef(/** @type {HTMLButtonElement | null} */ (null));
  // O toque no próprio botão com o menu aberto fecha o menu (é um toque "fora" dele) e não deve abri-lo de novo.
  const abertoNoToque = React.useRef(false);
  const fechar = React.useCallback(() => setAberto(false), []);
  const naPagina = useMenuSuspenso({
    aberto,
    ancora: () => botaoRef.current,
    itens: menu.itens,
    titulo,
    aoEscolher: menu.aoEscolher,
    aoFechar: fechar,
  });
  if (!secoesDoMenu(menu.itens).length) return null;
  return (
    <>
      <button
        ref={botaoRef}
        type="button"
        className={className}
        aria-label={rotulo}
        title={rotulo}
        aria-haspopup="menu"
        aria-expanded={aberto}
        disabled={desativado}
        data-testid={testId}
        {...botaoProps}
        onPointerDown={() => {
          abertoNoToque.current = aberto;
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (abertoNoToque.current) {
            abertoNoToque.current = false;
            setAberto(false);
            return;
          }
          setAberto((a) => !a);
        }}
      >
        {icone}
      </button>
      <MenuSuspensoNaPagina
        aberto={naPagina}
        aoFechar={fechar}
        ancora={() => botaoRef.current}
        rotulo={titulo || rotulo}
        itens={menu.itens}
        aoEscolher={menu.aoEscolher}
        iconeDe={menu.iconeDe}
        alinhar={alinhar}
        className={classeDoMenu}
        testId={testId ? `${testId}-itens` : undefined}
      />
    </>
  );
}

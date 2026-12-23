import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { focarSemRolar, prenderTelaNoTeclado } from "@/lib/nativo/telaParadaNoTeclado";
import { t } from "@/lib/i18n";

// D-PROD-570 (R17): os ícones vêm da biblioteca única (o mesmo desenho de antes).
const Search = ICONE_DA_ACAO.buscar.web;
const X = ICONE_DA_ACAO.fechar.web;

/** Espera entre a digitação e a pesquisa aplicada na lista (D-PROD-530). */
export const ESPERA_DA_PESQUISA_MS = 200;

/**
 * D-PROD-530 — a pesquisa da lista no celular, em cima do teclado (como no app de referência): uma cápsula com a
 * lupa, o campo e o ⓧ quando há texto, e o "Cancelar" à direita (D-PROD-559: um botão redondo com o X, separado
 * da cápsula; os dois de vidro, com a lista parada e desfocada atrás). A lista filtra enquanto a pessoa digita (sem tela
 * nova). O Enter aplica e fecha (o teclado sai, a pesquisa fica); o "Cancelar" volta ao que estava aplicado quando a
 * barra abriu e fecha.
 *
 * D-PROD-564 — o proprietário: "apertar o ✓ o botão de pesquisa tem que se recolher, e lá tem dois botões de X, um
 * fora do campo da pesquisa e outro dentro, deixe o que está dentro". O X redondo de fora saiu: fica só o ⓧ de limpar,
 * dentro do campo. O ✓ do teclado (que só tira o foco do campo), o Buscar/Enter e o toque fora aplicam a pesquisa e
 * recolhem a barra de volta à lupa, que fica marcada quando sobra pesquisa aplicada. O Esc ainda volta ao que estava
 * aplicado quando a barra abriu.
 *
 * A barra fica fixa logo acima do teclado: a altura do teclado é o que a janela visível perdeu embaixo
 * (`innerHeight − visualViewport.height − visualViewport.offsetTop`). Sem teclado (ou quando a própria página já
 * encolheu), fica acima da barra de baixo, na altura do botão de Novo.
 *
 * @param {object} props
 * @param {boolean} props.aberta
 * @param {() => void} props.aoFechar
 * @param {string} props.valor o texto que está no campo
 * @param {(v: string) => void} props.aoMudar
 * @param {(v?: string) => void} [props.aoAplicar]
 * @param {string} [props.valorAoAbrir] o que estava aplicado quando a barra abriu (o "Cancelar" volta para ele)
 * @param {string} [props.dica]
 */
export default function BarraDePesquisaNoTeclado({
  aberta,
  aoFechar,
  valor,
  aoMudar,
  aoAplicar,
  valorAoAbrir = "",
  dica = t("common.pesquisar4", "Pesquisar…"),
}) {
  const campo = useRef(/** @type {HTMLInputElement | null} */ (null));
  const espera = useRef(/** @type {ReturnType<typeof setTimeout> | null} */ (null));
  const [alturaDoTeclado, setAlturaDoTeclado] = useState(0);

  const pararEspera = () => {
    if (espera.current) clearTimeout(espera.current);
    espera.current = null;
  };

  // O foco no mesmo toque da lupa: no iPhone o teclado só abre se o foco vier do gesto da pessoa.
  // D-PROD-559: sem rolar a página até o campo, e a página presa no lugar enquanto a pesquisa está aberta.
  useLayoutEffect(() => {
    if (!aberta) return undefined;
    const soltar = prenderTelaNoTeclado();
    focarSemRolar(campo.current);
    return soltar;
  }, [aberta]);

  useEffect(() => {
    if (!aberta || typeof window === "undefined") return undefined;
    const janela = window.visualViewport;
    if (!janela) return undefined;
    const medir = () =>
      setAlturaDoTeclado(Math.max(0, Math.round(window.innerHeight - janela.height - janela.offsetTop)));
    medir();
    janela.addEventListener("resize", medir);
    janela.addEventListener("scroll", medir);
    return () => {
      janela.removeEventListener("resize", medir);
      janela.removeEventListener("scroll", medir);
    };
  }, [aberta]);

  // Saiu da tela com uma pesquisa à espera: nada aplica depois.
  useEffect(
    () => () => {
      if (espera.current) clearTimeout(espera.current);
    },
    [],
  );

  if (!aberta || typeof document === "undefined") return null;

  const mudar = (/** @type {string} */ texto) => {
    aoMudar(texto);
    pararEspera();
    espera.current = setTimeout(() => {
      espera.current = null;
      aoAplicar?.(texto);
    }, ESPERA_DA_PESQUISA_MS);
  };
  const fechando = { atual: false };
  const aplicarEFechar = () => {
    if (fechando.atual) return;
    fechando.atual = true;
    pararEspera();
    aoAplicar?.(valor);
    campo.current?.blur();
    aoFechar();
  };
  const cancelar = () => {
    fechando.atual = true;
    pararEspera();
    aoMudar(valorAoAbrir);
    aoAplicar?.(valorAoAbrir);
    aoFechar();
  };

  return createPortal(
    <div
      role="search"
      data-permissao-explicita=""
      className="mk-pesquisa-teclado"
      data-testid="mk-pesquisa-teclado"
      style={alturaDoTeclado > 0 ? { bottom: `${alturaDoTeclado}px` } : undefined}
    >
      <form
        className="mk-pesquisa-teclado__pilula"
        onSubmit={(e) => {
          e.preventDefault();
          aplicarEFechar();
        }}
      >
        <Search className="mk-pesquisa-teclado__lupa" aria-hidden="true" />
        <input
          ref={campo}
          type="search"
          className="mk-pesquisa-teclado__campo"
          data-testid="mk-pesquisa-teclado-campo"
          aria-label={t("common.pesquisar2", "Pesquisar")}
          placeholder={dica}
          value={valor}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          inputMode="search"
          enterKeyHint="search"
          onChange={(e) => mudar(e.target.value)}
          onBlur={(e) => {
            // o ⓧ de limpar não tira o foco (onMouseDown); qualquer outra saída do campo é o "pronto"
            const destino = /** @type {Node | null} */ (e.relatedTarget);
            if (destino && e.currentTarget.form?.contains(destino)) return;
            aplicarEFechar();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              aplicarEFechar();
            } else if (e.key === "Escape") {
              e.preventDefault();
              cancelar();
            }
          }}
        />
        {valor ? (
          <button
            type="button"
            className="mk-pesquisa-teclado__limpar"
            data-limpar="pesquisa" aria-label={t("common.limparPesquisa", "Limpar pesquisa")}
            // não tira o foco do campo: o teclado fica aberto
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              mudar("");
              campo.current?.focus();
            }}
          >
            <X aria-hidden="true" />
          </button>
        ) : null}
      </form>
    </div>,
    document.body,
  );
}

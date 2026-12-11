import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Search, X } from "lucide-react";
import { focarSemRolar, prenderTelaNoTeclado } from "@/lib/nativo/telaParadaNoTeclado";

/** Espera entre a digitação e a pesquisa aplicada na lista (D-PROD-530). */
export const ESPERA_DA_PESQUISA_MS = 200;

/**
 * D-PROD-530 — a pesquisa da lista no celular, em cima do teclado (como no app de referência): uma cápsula com a
 * lupa, o campo e o ⓧ quando há texto, e o "Cancelar" à direita (D-PROD-559: um botão redondo com o X, separado
 * da cápsula; os dois de vidro, com a lista parada e desfocada atrás). A lista filtra enquanto a pessoa digita (sem tela
 * nova). O Enter aplica e fecha (o teclado sai, a pesquisa fica); o "Cancelar" volta ao que estava aplicado quando a
 * barra abriu e fecha.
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
  dica = "Pesquisar…",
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
  const aplicarEFechar = () => {
    pararEspera();
    aoAplicar?.(valor);
    campo.current?.blur();
    aoFechar();
  };
  const cancelar = () => {
    pararEspera();
    aoMudar(valorAoAbrir);
    aoAplicar?.(valorAoAbrir);
    aoFechar();
  };

  return createPortal(
    <div
      role="search"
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
          aria-label="Pesquisar"
          placeholder={dica}
          value={valor}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          inputMode="search"
          enterKeyHint="search"
          onChange={(e) => mudar(e.target.value)}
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
            aria-label="Limpar pesquisa"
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
      <button
        type="button"
        className="mk-pesquisa-teclado__cancelar"
        data-testid="mk-pesquisa-teclado-cancelar"
        onMouseDown={(e) => e.preventDefault()}
        onClick={cancelar}
        aria-label="Cancelar"
      >
        <X aria-hidden="true" />
      </button>
    </div>,
    document.body,
  );
}

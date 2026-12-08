/**
 * D-PROD-481 — liga a barra de cima do sistema no iPhone e a mantém igual ao cabeçalho da página.
 *
 * Devolve `true` enquanto quem aparece é a barra do sistema: aí o cabeçalho da página fica no lugar, invisível, só
 * como âncora. Devolve `false` em todo o resto: site, Android, iPhone com build sem o topo, cabeçalho coberto por
 * uma janela (o da página volta a aparecer por baixo dela) e qualquer falha de chamada.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  abasNativasDisponiveis,
  ancoraAparece,
  corDaAbaAtiva,
  definirTopoNativo,
  fecharJanelaDeCima,
  mostrarTopoNativo,
  ouvirTopoNativo,
  paginaTravada,
} from "./abasNativasIos.js";
import { acionar, centroDoTopo, escolher, lerTopo, ouvirMenusDoTopo, registrarMenuDoTopo } from "./topoNativoIos.js";

const calado = () => {};

/**
 * @param {{ ligada: boolean, ancoraRef: { current: HTMLElement | null } }} p
 * @returns {boolean}
 */
export function useTopoNativoIos({ ligada, ancoraRef }) {
  const disponivel = useMemo(() => abasNativasDisponiveis(), []);
  const [quebrou, setQuebrou] = useState(false);
  const [mostrando, setMostrando] = useState(false);
  /** @type {{ current: Map<string, HTMLElement> }} */
  const alvosRef = useRef(new Map());
  const ativo = disponivel && ligada && !quebrou;

  // 1. O toque e a escolha no menu voltam para a página.
  useEffect(() => {
    if (!ativo) return undefined;
    let vivo = true;
    /** @type {(() => void) | null} */
    let desligar = null;
    ouvirTopoNativo({
      aoTocar: (id) => {
        if (paginaTravada()) fecharJanelaDeCima();
        else acionar(alvosRef.current.get(id));
      },
      aoEscolher: (botao, item) => {
        escolher(alvosRef.current, botao, item);
      },
    })
      .then((d) => {
        if (vivo) desligar = d;
        else d();
      })
      .catch(() => {
        if (vivo) setQuebrou(true);
      });
    return () => {
      vivo = false;
      desligar?.();
    };
  }, [ativo]);

  // 2. A barra do sistema segue o cabeçalho da página: o que ele mostra, onde está e se algo o cobre.
  useEffect(() => {
    if (!ativo) {
      setMostrando(false);
      return undefined;
    }
    let vivo = true;
    let quadro = 0;
    let ultima = "";
    let visivel = false;
    const esconder = () => {
      if (!visivel) return;
      visivel = false;
      ultima = "";
      setMostrando(false);
      mostrarTopoNativo(false).catch(calado);
    };
    const medir = () => {
      quadro = 0;
      const ancora = ancoraRef.current;
      if (!ancora || !ancoraAparece(ancora)) {
        esconder();
        return;
      }
      const lido = lerTopo(ancora);
      alvosRef.current = lido.alvos;
      const pedido = { ...lido.descricao, centroY: centroDoTopo(ancora), cor: corDaAbaAtiva(), visivel: true };
      const chave = JSON.stringify(pedido);
      if (chave === ultima) return;
      ultima = chave;
      definirTopoNativo(pedido)
        .then(() => {
          if (!vivo || ultima !== chave) return;
          visivel = true;
          setMostrando(true);
        })
        .catch(() => {
          if (vivo) setQuebrou(true);
        });
    };
    const pedir = () => {
      if (!quadro) quadro = requestAnimationFrame(medir);
    };
    const olho = new MutationObserver(pedir);
    olho.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["class", "style", "data-state", "hidden", "open", "disabled", "aria-label", "data-topo-menu"],
    });
    const semMenus = ouvirMenusDoTopo(pedir);
    window.addEventListener("resize", pedir);
    window.addEventListener("orientationchange", pedir);
    const relogio = setInterval(pedir, 500);
    medir();
    return () => {
      vivo = false;
      olho.disconnect();
      semMenus();
      window.removeEventListener("resize", pedir);
      window.removeEventListener("orientationchange", pedir);
      clearInterval(relogio);
      if (quadro) cancelAnimationFrame(quadro);
      mostrarTopoNativo(false).catch(calado);
    };
  }, [ativo, ancoraRef]);

  return ativo && mostrando;
}

/**
 * Um menu do cabeçalho para a barra do sistema, pelo nome que o botão da página carrega em `data-topo-menu`.
 * Os itens são os mesmos do menu da página; a escolha chama a mesma ação.
 * @param {string} nome
 * @param {{ titulo?: string, itens: import("./topoNativoIos.js").ItemDeMenu[], aoEscolher: (id: string) => void }} menu
 */
export function useMenuDoTopo(nome, menu) {
  const aoEscolherRef = useRef(menu.aoEscolher);
  aoEscolherRef.current = menu.aoEscolher;
  const chave = JSON.stringify([menu.titulo || "", menu.itens]);
  useEffect(() => {
    const [titulo, itens] = JSON.parse(chave);
    return registrarMenuDoTopo(nome, { titulo, itens, aoEscolher: (id) => aoEscolherRef.current(id) });
  }, [nome, chave]);
}

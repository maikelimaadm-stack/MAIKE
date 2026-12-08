/**
 * D-PROD-482 / D-PROD-484 — a barra de cima do sistema no iPhone segue o cabeçalho da página que está por cima.
 *
 * Há uma barra do sistema só e vários cabeçalhos na página (o do `Layout`, o do editor do mapa, o da janela de dados,
 * o dos pontos em lote). Um controle único escolhe, a cada medida, o cabeçalho que aparece por cima e está parado, e
 * manda a descrição dele para o sistema. Os outros continuam desenhados pela página.
 *
 * `useTopoNativoIos` devolve `true` enquanto quem aparece no lugar daquele cabeçalho é a barra do sistema: aí ele
 * fica no lugar, invisível, só como âncora. Devolve `false` em todo o resto: site, Android, iPhone com build sem o
 * topo, cabeçalho coberto por uma janela (o da página volta a aparecer por baixo dela), cabeçalho ainda chegando (a
 * janela sobe animada) e qualquer falha de chamada.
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

/** @typedef {{ ancoraRef: { current: HTMLElement | null }, avisar: (mostrando: boolean) => void }} Cabecalho */

/** Os cabeçalhos ligados, na ordem em que entraram na tela: o último é o que abriu por último. @type {Cabecalho[]} */
const cabecalhos = [];
/** Uma chamada foi recusada (build sem o topo): vale o cabeçalho da página até todos saírem da tela. */
let quebrado = false;
/** @type {null | { pedir: () => void, saiu: (c: Cabecalho) => void, parar: () => void }} */
let controle = null;

/** Liga o controle único: ouve o toque, mede e manda a descrição do cabeçalho de cima. */
function ligarControle() {
  let vivo = true;
  let quadro = 0;
  /** A última descrição pedida ao sistema e a última que ele confirmou. */
  let pedida = "";
  let confirmada = "";
  /** @type {Cabecalho | null} */
  let dono = null;
  /** @type {Map<string, HTMLElement>} */
  let alvos = new Map();
  /** Onde cada cabeçalho estava na medida anterior: só vira barra do sistema o que está parado. */
  /** @type {WeakMap<HTMLElement, number>} */
  let centros = new WeakMap();
  /** @type {null | (() => void)} */
  let semToque = null;

  const quebrar = () => {
    if (!vivo) return;
    quebrado = true;
    cabecalhos.forEach((c) => c.avisar(false));
    parar();
  };

  // O toque e a escolha no menu voltam para a página.
  ouvirTopoNativo({
    aoTocar: (id) => {
      if (paginaTravada()) fecharJanelaDeCima();
      else acionar(alvos.get(id));
    },
    aoEscolher: (botao, item) => {
      escolher(alvos, botao, item);
    },
  })
    .then((d) => {
      if (vivo) semToque = d;
      else d();
    })
    .catch(quebrar);

  const esconder = () => {
    const tinha = Boolean(pedida);
    pedida = "";
    confirmada = "";
    if (dono) {
      dono.avisar(false);
      dono = null;
    }
    if (tinha) mostrarTopoNativo(false).catch(calado);
  };

  const medir = () => {
    quadro = 0;
    if (!vivo) return;
    /** @type {Cabecalho | null} */
    let novo = null;
    let centroY = 0;
    let chegando = false;
    for (let i = cabecalhos.length - 1; i >= 0; i -= 1) {
      const ancora = cabecalhos[i].ancoraRef.current;
      if (!ancora) continue;
      if (!ancoraAparece(ancora)) {
        centros.delete(ancora);
        continue;
      }
      const centro = centroDoTopo(ancora);
      const antes = centros.get(ancora);
      centros.set(ancora, centro);
      if (antes !== centro) {
        // Acabou de aparecer ou ainda está andando: espera o quadro seguinte.
        chegando = true;
        continue;
      }
      novo = cabecalhos[i];
      centroY = centro;
      break;
    }
    if (chegando) pedir();
    if (!novo) {
      // Alguém está chegando (a janela sobe, ou a de cima fechou e o de baixo reapareceu): a barra fica como está
      // até ele parar, sem piscar. Sem ninguém na tela, a barra some.
      if (!chegando) esconder();
      return;
    }
    const ancora = /** @type {HTMLElement} */ (novo.ancoraRef.current);
    const lido = lerTopo(ancora);
    alvos = lido.alvos;
    const pedido = { ...lido.descricao, centroY, cor: corDaAbaAtiva(), visivel: true };
    const chave = JSON.stringify(pedido);
    if (dono && dono !== novo) {
      // O cabeçalho de antes volta a ser desenhado pela página (está coberto ou saiu).
      dono.avisar(false);
      dono = null;
    }
    if (chave === pedida) {
      if (confirmada === chave && dono !== novo) {
        dono = novo;
        novo.avisar(true);
      }
      return;
    }
    pedida = chave;
    const escolhido = novo;
    definirTopoNativo(pedido)
      .then(() => {
        if (!vivo) return;
        if (pedida !== chave) {
          if (!pedida) mostrarTopoNativo(false).catch(calado);
          return;
        }
        confirmada = chave;
        if (!cabecalhos.includes(escolhido)) return;
        dono = escolhido;
        escolhido.avisar(true);
      })
      .catch(quebrar);
  };

  const pedir = () => {
    if (vivo && !quadro) quadro = requestAnimationFrame(medir);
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

  function parar() {
    if (!vivo) return;
    vivo = false;
    controle = null;
    olho.disconnect();
    semMenus();
    semToque?.();
    window.removeEventListener("resize", pedir);
    window.removeEventListener("orientationchange", pedir);
    clearInterval(relogio);
    if (quadro) cancelAnimationFrame(quadro);
    centros = new WeakMap();
    mostrarTopoNativo(false).catch(calado);
  }

  return {
    pedir,
    saiu: (c) => {
      if (dono === c) dono = null;
      pedir();
    },
    parar,
  };
}

/**
 * Um cabeçalho entra na disputa pela barra do sistema. Devolve a função que o tira.
 * @param {Cabecalho} cabecalho
 * @returns {() => void}
 */
function ligarCabecalho(cabecalho) {
  if (quebrado) return calado;
  cabecalhos.push(cabecalho);
  if (!controle) controle = ligarControle();
  controle?.pedir();
  return () => {
    const i = cabecalhos.indexOf(cabecalho);
    if (i >= 0) cabecalhos.splice(i, 1);
    if (cabecalhos.length) controle?.saiu(cabecalho);
    else {
      controle?.parar();
      quebrado = false;
    }
  };
}

/**
 * @param {{ ligada: boolean, ancoraRef: { current: HTMLElement | null } }} p
 * @returns {boolean}
 */
export function useTopoNativoIos({ ligada, ancoraRef }) {
  const disponivel = useMemo(() => abasNativasDisponiveis(), []);
  const [mostrando, setMostrando] = useState(false);
  const ativo = disponivel && ligada;

  useEffect(() => {
    if (!ativo) {
      setMostrando(false);
      return undefined;
    }
    let vivo = true;
    const sair = ligarCabecalho({
      ancoraRef,
      avisar: (v) => {
        if (vivo) setMostrando(v);
      },
    });
    return () => {
      vivo = false;
      sair();
    };
  }, [ativo, ancoraRef]);

  return ativo && mostrando;
}

/**
 * O que um cabeçalho `.mk-mhdr` precisa para a barra do sistema ficar no lugar dele no iPhone: a referência e, enquanto
 * a barra do sistema aparece, a marca que o deixa invisível como âncora. Uso: `<div className="mk-mhdr …" {...cab}>`.
 * @param {boolean} [ligada]
 * @returns {{ ref: { current: any }, "aria-hidden": true | undefined, "data-topo-nativo": "" | undefined }}
 */
export function useCabecalhoDoSistema(ligada = true) {
  const ref = useRef(null);
  const noSistema = useTopoNativoIos({ ligada, ancoraRef: ref });
  return { ref, "aria-hidden": noSistema ? true : undefined, "data-topo-nativo": noSistema ? "" : undefined };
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

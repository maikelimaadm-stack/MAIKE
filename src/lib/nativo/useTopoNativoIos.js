/**
 * D-PROD-482 / D-PROD-484 / D-PROD-488 — a barra de cima do sistema no iPhone segue o cabeçalho da página que está
 * por cima.
 *
 * Há uma barra do sistema só e vários cabeçalhos na página (o do `Layout`, o do editor do mapa, o da janela de dados,
 * o dos pontos em lote). Um controle único escolhe, a cada medida, o cabeçalho que aparece por cima e está parado, e
 * manda a descrição dele para o sistema. Os outros continuam desenhados pela página.
 *
 * `useTopoNativoIos` devolve `true` enquanto quem fica no lugar daquele cabeçalho é a barra do sistema: aí ele fica
 * no lugar, invisível, só como âncora. Com uma janela da página por cima (sincronização, folha, diálogo), ele
 * continua invisível (D-PROD-488: por baixo da janela não volta o modelo antigo) e a barra do sistema escurece junto
 * com o fundo da janela, ou some num app de antes. Devolve `false` no resto: site, Android, iPhone com build sem o
 * topo, cabeçalho ainda chegando (a janela sobe animada), cabeçalho que outro de cima substituiu e qualquer falha.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  abasNativasDisponiveis,
  corDaAbaAtiva,
  definirTopoNativo,
  esmaecerDisponivel,
  estadoDaAncora,
  fecharJanelaDeCima,
  mostrarTopoNativo,
  ouvirTopoNativo,
  paginaTravada,
  pedidoDaBarra,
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
  /** O sistema já mostrou um topo: só então um cabeçalho coberto pode ficar invisível (D-PROD-488). */
  let funciona = false;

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

  /** Some com a barra do sistema; o cabeçalho dono continua como está. */
  const recolher = () => {
    const tinha = Boolean(pedida);
    pedida = "";
    confirmada = "";
    if (tinha) mostrarTopoNativo(false).catch(calado);
  };

  const esconder = () => {
    if (dono) {
      dono.avisar(false);
      dono = null;
    }
    recolher();
  };

  /**
   * Manda a descrição para o sistema; quando ele confirma, o cabeçalho escolhido fica invisível no lugar.
   * @param {Cabecalho} escolhido
   * @param {Record<string, unknown>} pedido
   */
  const pedirAoSistema = (escolhido, pedido) => {
    const chave = JSON.stringify(pedido);
    if (chave === pedida) {
      if (confirmada === chave && dono !== escolhido) {
        dono = escolhido;
        escolhido.avisar(true);
      }
      return;
    }
    pedida = chave;
    definirTopoNativo(pedido)
      .then(() => {
        if (!vivo) return;
        funciona = true;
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

  /**
   * D-PROD-488 — os cabeçalhos estão no lugar, mas uma janela da página os cobre. O que está na barra do sistema
   * (ou, sem ele, o de cima) continua invisível: por baixo da janela não volta o modelo antigo. A barra do sistema
   * escurece junto com o fundo da janela; num app de antes, ou com a própria janela por cima, ela some.
   * @param {{ cabecalho: Cabecalho, estado: ReturnType<typeof estadoDaAncora>, centro: number }[]} cobertos de cima para baixo
   */
  const cobrir = (cobertos) => {
    const { cabecalho, estado, centro } = cobertos.find((c) => c.cabecalho === dono) || cobertos[0];
    if (!funciona) {
      esconder();
      return;
    }
    if (dono !== cabecalho) {
      dono?.avisar(false);
      dono = cabecalho;
      cabecalho.avisar(true);
    }
    const barra = pedidoDaBarra(estado, esmaecerDisponivel());
    if (!barra.visivel) {
      recolher();
      return;
    }
    const lido = lerTopo(/** @type {HTMLElement} */ (cabecalho.ancoraRef.current));
    alvos = lido.alvos;
    pedirAoSistema(cabecalho, { ...lido.descricao, centroY: centro, cor: corDaAbaAtiva(), ...barra });
  };

  const medir = () => {
    quadro = 0;
    if (!vivo) return;
    /** @type {Cabecalho | null} */
    let novo = null;
    let centroY = 0;
    let chegando = false;
    /** Os que estão no lugar, mas com uma janela por cima, de cima para baixo. */
    /** @type {{ cabecalho: Cabecalho, estado: ReturnType<typeof estadoDaAncora>, centro: number }[]} */
    const cobertos = [];
    for (let i = cabecalhos.length - 1; i >= 0; i -= 1) {
      const ancora = cabecalhos[i].ancoraRef.current;
      if (!ancora) continue;
      const estado = estadoDaAncora(ancora);
      if (estado.como === "fora") {
        centros.delete(ancora);
        continue;
      }
      const centro = centroDoTopo(ancora);
      if (estado.como !== "aparece") {
        // Guarda o lugar: quando a janela fechar, a barra volta na hora, sem esperar ele parar.
        centros.set(ancora, centro);
        cobertos.push({ cabecalho: cabecalhos[i], estado, centro });
        continue;
      }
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
      // até ele parar, sem piscar. Com uma janela por cima, escurece; sem ninguém na tela, some.
      if (chegando) return;
      if (cobertos.length) cobrir(cobertos);
      else esconder();
      return;
    }
    const ancora = /** @type {HTMLElement} */ (novo.ancoraRef.current);
    const lido = lerTopo(ancora);
    alvos = lido.alvos;
    if (dono && dono !== novo) {
      // O cabeçalho de antes volta a ser desenhado pela página (o de cima o substituiu, ou saiu).
      dono.avisar(false);
      dono = null;
    }
    pedirAoSistema(novo, { ...lido.descricao, centroY, cor: corDaAbaAtiva(), visivel: true });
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

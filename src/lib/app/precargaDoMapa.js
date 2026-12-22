/**
 * D-PROD-701 — o código do Mapa Geral não vem mais no pacote inicial, mas vem SEMPRE, sem esperar o toque no menu:
 *
 *   - o endereço já é o do mapa: na hora, junto com o resto do app (`main.jsx`);
 *   - qualquer outra tela: logo depois da primeira pintura (`App.jsx`).
 *
 * É obrigatório porque o site não guarda o app no aparelho (`public/sw.js`): sem isto, quem perdesse o sinal antes de
 * abrir o mapa pela primeira vez ficaria sem ele. Por isso também a falha é tentada de novo, e na volta da internet.
 * No app Android/iOS os arquivos estão no pacote: isto só adianta a leitura deles, e o toque no menu abre o mapa mesmo
 * que a pré-carga ainda esteja esperando a internet.
 */
import { pagesConfig } from "@/pages.config";
import { createPageUrl } from "@/utils";
import { normalizeAppPathname } from "@/lib/navigation/normalizeAppPathname";

/** Quanto esperar antes de tentar de novo; acabou a lista, só na volta da internet. */
const ESPERAS_MS = [3_000, 10_000, 30_000, 60_000];

/** @param {string} pathname */
export const enderecoEhDoMapa = (pathname) => normalizeAppPathname(pathname) === createPageUrl(pagesConfig.mainPage);

/** A internet voltou ou, quando há `ms`, passou esse tempo. @param {number | undefined} [ms] @returns {Promise<void>} */
const novaChance = (ms) =>
  new Promise((ok) => {
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let relogio;
    const seguir = () => {
      window.removeEventListener("online", seguir);
      clearTimeout(relogio);
      ok();
    };
    window.addEventListener("online", seguir);
    if (ms !== undefined) relogio = setTimeout(seguir, ms);
  });

/** @param {() => Promise<unknown>} carregar */
const trazer = async (carregar) => {
  for (let tentativa = 0; ; tentativa += 1) {
    // Sem internet nem tenta: o navegador pode guardar a falha de um arquivo até a página recarregar.
    if (navigator.onLine === false) await novaChance();
    try {
      await carregar();
      return;
    } catch {
      await novaChance(ESPERAS_MS[tentativa]);
    }
  }
};

/** @type {Promise<void> | null} */
let precarga = null;

/** Traz o Mapa Geral e, em seguida, as janelas da aba Atividades (que também vinham no pacote inicial). Uma vez só. */
export const precarregarMapaGeral = () => {
  const mapa = /** @type {{ carregar?: () => Promise<unknown> } | undefined} */ (pagesConfig.Pages[pagesConfig.mainPage]);
  if (!precarga) {
    precarga = trazer(async () => mapa?.carregar?.()).then(() => trazer(() => import("@/components/mapa/JanelasDasAtividades")));
  }
  return precarga;
};

/** Depois que a tela de agora foi pintada e o navegador ficou livre (no máximo uns 2 s, mesmo com a aba escondida). */
export const precarregarMapaDepoisDaPintura = () => {
  let comecou = false;
  const comecar = () => {
    if (comecou) return;
    comecou = true;
    void precarregarMapaGeral();
  };
  setTimeout(comecar, 2_000);
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      // O Safari do iPhone não tem `requestIdleCallback`.
      if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(comecar, { timeout: 1_500 });
      else setTimeout(comecar, 300);
    }),
  );
};

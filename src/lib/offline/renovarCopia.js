/**
 * D-PROD-874 — a tela em páginas não traz mais a lista inteira ao abrir, e é ela que serve sem internet. Por isso a cópia do
 * aparelho é renovada por trás, um instante depois, no máximo uma vez a cada {@link RENOVAR_A_COPIA_APOS_MS}, ou logo que
 * algo é gravado.
 */
export const RENOVAR_A_COPIA_APOS_MS = 10 * 60 * 1000;
const ESPERA_PARA_RENOVAR_MS = 5000;

/** @type {Map<string, { em: number, relogio?: ReturnType<typeof setTimeout> }>} */
const renovacoes = new Map();

/** Sem onde guardar, ou sem internet, não há o que renovar. */
const naoAdianta = () => typeof indexedDB === 'undefined' || !indexedDB || (typeof navigator !== 'undefined' && navigator.onLine === false);

/** @param {string} caminho a lista inteira @param {() => Promise<unknown>} ler a leitura que guarda a cópia @param {{ gravou?: boolean }} [opcoes] */
export const renovarCopiaPorTras = (caminho, ler, { gravou = false } = {}) => {
  if (naoAdianta()) return;
  const anterior = renovacoes.get(caminho);
  if (anterior && !gravou && Date.now() - anterior.em < RENOVAR_A_COPIA_APOS_MS) return;
  clearTimeout(anterior?.relogio);
  const relogio = setTimeout(() => {
    ler().catch(() => undefined);
  }, ESPERA_PARA_RENOVAR_MS);
  renovacoes.set(caminho, { em: Date.now(), relogio });
};

/**
 * Id desta instalação do app (ou deste navegador, no site): um UUID gerado uma vez e guardado no aparelho.
 *
 * Vai em todo pedido ao servidor do MAIKE no cabeçalho `X-Maike-Aparelho` (só ao servidor do MAIKE: quem anexa é a
 * fronteira HTTP, `src/apis/_core/nativeHttpClient.js`). O servidor guarda de qual aparelho veio cada gravação, para
 * rastrear um lançamento repetido ou feito sem internet.
 *
 * ─── Por que `localStorage` ────────────────────────────────────────────────
 *
 * Precisa durar o mesmo que a fila offline (que sobrevive a fechar o app) e ser lido na hora, sem espera, a cada
 * pedido — como o dono da fila (`src/lib/offline/offlineTenant.js`). No app (Android e iPhone) e no site é o mesmo
 * caminho: o `localStorage` da página (R14/R15).
 *
 * **Não é segredo nem credencial.** Não autoriza nada, não diz quem é a pessoa nem a conta: só "este aparelho". Por
 * isso não passa pela guarda do token (`src/lib/auth/nativeTokenStorage.js`) e não some ao sair da conta.
 *
 * Sem armazenamento (Safari privado, dados de site bloqueados, teste em Node), o id vale enquanto o app está aberto.
 */

import { eIdDoAparelho, novoIdDoAparelho } from '@/lib/offline/idDoAparelho';

/** Uma chave, estável, com o mesmo prefixo do resto do armazenamento do app. */
const CHAVE_ID_DA_INSTALACAO = 'maike_id_da_instalacao';

/** @type {string | null} */
let idEmMemoria = null;

/**
 * O acesso ao `localStorage` pode lançar (`SecurityError`), não só a chamada: o `try` envolve a propriedade.
 * @returns {Storage | null}
 */
const armazenamento = () => {
  try {
    return typeof window !== 'undefined' ? window.localStorage ?? null : null;
  } catch {
    return null;
  }
};

/**
 * O id desta instalação. Na primeira vez gera e guarda; depois devolve sempre o mesmo. Nunca lança.
 * @returns {string}
 */
export const idDaInstalacao = () => {
  if (idEmMemoria) return idEmMemoria;
  const loja = armazenamento();
  let guardado = null;
  try {
    guardado = loja?.getItem(CHAVE_ID_DA_INSTALACAO) ?? null;
  } catch {
    guardado = null;
  }
  if (eIdDoAparelho(guardado)) {
    idEmMemoria = /** @type {string} */ (guardado);
    return idEmMemoria;
  }
  const novo = novoIdDoAparelho();
  try {
    loja?.setItem(CHAVE_ID_DA_INSTALACAO, novo);
  } catch {
    // Armazenamento cheio ou bloqueado: o id vale enquanto o app está aberto.
  }
  idEmMemoria = novo;
  return idEmMemoria;
};

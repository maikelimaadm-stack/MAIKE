/**
 * D-PROD-567 — sessão encerrada pelo servidor (troca de senha em outro aparelho, "sair dos outros aparelhos",
 * conta suspensa, organização excluída).
 *
 * O cliente HTTP (`nativeHttpClient`) avisa aqui quando uma chamada autenticada volta com 401 e a sessão que a fez
 * ainda é a atual. `AuthContext` escuta, sai neste aparelho (a fila de envio continua guardada) e a tela de login
 * abre com "Sua sessão terminou. Entre de novo.". Nunca lança.
 */
import { t } from '@/lib/i18n';

export const EVENTO_SESSAO_ENCERRADA = 'sessao-encerrada';

/** Texto que a tela de login mostra depois que o servidor encerrou a sessão. */
export const textoSessaoEncerrada = () => t("authentication.suaSessaoTerminouEntreDeNovo", "Sua sessão terminou. Entre de novo.");

export const avisarSessaoEncerrada = () => {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  try {
    window.dispatchEvent(new CustomEvent(EVENTO_SESSAO_ENCERRADA));
  } catch {
    // Sem evento, a tela segue como antes (a próxima validação leva ao login).
  }
};

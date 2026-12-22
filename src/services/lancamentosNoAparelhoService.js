/**
 * D-PROD-691 — o que as telas usam para os lançamentos que esperam envio (atividades, diário e manutenção).
 */
import { notifySuccess } from '@/lib/maikeNotify';
import { t } from '@/lib/i18n';

export { alterarNoAparelho, comOsDoAparelho, excluirDoAparelho, soNoAparelho } from '@/lib/offline/sincronizacao/registrosDoAparelho';

/** Avisa que ficou guardado no aparelho. `false`: já está no servidor, a tela mostra o aviso dela. @param {any} resposta */
export const avisarGuardado = (resposta) => {
  if (resposta?._aguardando !== true) return false;
  notifySuccess(t("common.guardadoNoAparelho", "Guardado no aparelho"), t("common.sobeQuandoAInternetVoltar", "Sobe quando a internet voltar."));
  return true;
};

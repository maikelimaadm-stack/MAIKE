/** Serviço de exclusão de conta (D-PROD-512): fala com `/conta/*` e deixa o aviso para a tela de login. */

import { getSituacaoDaExclusao, excluirMinhaConta, excluirOrganizacao, transferirPropriedade } from '@/apis/conta';
import { textoSessaoEncerrada } from '@/lib/auth/sessaoEncerrada';
import { t } from '@/lib/i18n';

export { getSituacaoDaExclusao, excluirMinhaConta, excluirOrganizacao, transferirPropriedade };

export const PALAVRA_DE_CONFIRMACAO = 'EXCLUIR';

/** Aviso que a tela de login mostra depois da exclusão (não é segredo; some ao ser lido). */
const CHAVE_AVISO = 'maike_aviso_login';

/** @param {'conta'|'organizacao'} tipo */
export const guardarAvisoDeExclusao = (tipo) => {
  try {
    window.sessionStorage.setItem(
      CHAVE_AVISO,
      tipo === 'organizacao' ? t("settings.aOrganizacaoFoiExcluidaETodosOs", "A organização foi excluída e todos os acessos foram encerrados.") : t("settings.suaContaFoiExcluidaVoceNaoTem", "Sua conta foi excluída. Você não tem mais acesso.")
    );
  } catch {
    // Sem storage a tela de login só não mostra o aviso.
  }
};

/** D-PROD-567: o servidor encerrou a sessão; o login abre com o aviso (mesma chave do aviso de exclusão). */
export const guardarAvisoDeSessaoEncerrada = () => {
  try {
    window.sessionStorage.setItem(CHAVE_AVISO, textoSessaoEncerrada());
  } catch {
    // Sem storage a tela de login só não mostra o aviso.
  }
};

/** @returns {string|null} */
export const lerAvisoDeExclusao = () => {
  try {
    const texto = window.sessionStorage.getItem(CHAVE_AVISO);
    if (texto) window.sessionStorage.removeItem(CHAVE_AVISO);
    return texto || null;
  } catch {
    return null;
  }
};

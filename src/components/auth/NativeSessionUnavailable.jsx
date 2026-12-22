/**
 * Sessão não pôde ser validada (P4.0-R1).
 *
 * Este é o estado que faltava. Antes, uma falha transitória ao restaurar a
 * sessão levava direto ao formulário de login — o que dizia ao usuário, em
 * efeito, "suas credenciais não servem", quando a verdade era "o servidor não
 * respondeu". Além de mentir, apagava o token que ele tinha.
 *
 * Três coisas que esta tela **não** faz, e cada uma foi decidida:
 *
 *  - não pede senha. A credencial existe e continua guardada; o que falta é
 *    resposta do servidor;
 *  - não libera o aplicativo. Sem confirmação não há sessão — é fail-closed,
 *    só que sem destruir a credencial;
 *  - não mostra detalhe técnico. Nada de status cru, URL, mensagem do
 *    servidor, `request_id` ou stack. O texto vem do catálogo público, via
 *    `getApiErrorMessage` no `AuthContext`.
 */

import React from 'react';
import { t } from '@/lib/i18n';

/**
 * @param {{
 *   mensagem?: string|null,
 *   aoTentarNovamente: () => void,
 *   aoIrParaLogin?: () => void,
 *   tentando?: boolean,
 * }} props
 */
const NativeSessionUnavailable = ({ mensagem, aoTentarNovamente, aoIrParaLogin, tentando = false }) => (
  <div className="fixed inset-0 flex items-center justify-center bg-[var(--ds-bg)] p-4">
    <div
      role="status"
      className="w-full max-w-sm space-y-4 rounded-lg border border-[var(--ds-borda)] bg-[var(--ds-superficie)] p-6 text-center shadow-sm"
    >
      <h1 className="text-lg font-semibold text-[var(--ds-texto)]">{t("authentication.naoFoiPossivelValidarSuaSessao", "Não foi possível validar sua sessão.")}</h1>

      <p className="text-sm text-[var(--ds-texto-2)]">
        {mensagem || t("authentication.verifiqueSuaConexaoOuTenteNovamente", "Verifique sua conexão ou tente novamente.")}
      </p>

      <button
        type="button"
        onClick={aoTentarNovamente}
        disabled={tentando}
        className="ds-botao ds-botao--principal min-h-[44px] w-full rounded-md bg-[var(--ds-primario)] px-3 py-2 text-sm font-medium text-[var(--ds-primario-sobre)] disabled:opacity-60"
      >
        {tentando ? t("authentication.validando", "Validando…") : t("authentication.tentarNovamente", "Tentar novamente")}
      </button>
      {aoIrParaLogin ? (
        <button
          type="button"
          onClick={aoIrParaLogin}
          disabled={tentando}
          className="ds-botao ds-botao--secundario min-h-[44px] w-full rounded-md border border-[var(--ds-borda-forte)] bg-[var(--ds-superficie)] px-3 py-2 text-sm font-medium text-[var(--ds-texto-botao)] disabled:opacity-60"
        >
          {t("authentication.entrarComUsuarioESenha", "Entrar com usuário e senha")}
        </button>
      ) : null}
    </div>
  </div>
);

export default NativeSessionUnavailable;

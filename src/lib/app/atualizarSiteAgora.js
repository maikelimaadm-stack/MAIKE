/**
 * D-PROD-477 — o "Atualizar agora" do aviso de versão nova do site.
 */
import { temCampoMexido } from '@/lib/app/camposMexidos';
import { confirmar } from '@/lib/maikeConfirmar';
import { notifyWarning } from '@/lib/maikeNotify';
import { sincronizarTudo, temAlgoEsperando } from '@/lib/offline/sincronizacao/gatilhosDeSincronizacao';
import { t } from '@/lib/i18n';

/** Quanto espera o envio do que estava na fila antes de recarregar. */
const ESPERA_DO_ENVIO_MS = 8_000;

const semInternet = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/**
 * "Atualizar agora": recarrega a página (o navegador busca a versão nova). Espera a pessoa quando:
 *  - não há internet: a página não abriria de novo, e o que foi feito sem internet ficaria fora de alcance;
 *  - há algo digitado e não salvo: pergunta antes, porque recarregar apaga.
 * Com internet, o que estava na fila de envio vai ao servidor antes de recarregar.
 *
 * @param {{ recarregar?: () => void }} [opcoes] (teste)
 * @returns {Promise<'recarregou'|'sem-internet'|'desistiu'>}
 */
export const atualizarSiteAgora = async ({ recarregar = () => window.location.reload() } = {}) => {
  if (semInternet()) {
    notifyWarning(t("common.semInternetAgora", "Sem internet agora"), t("common.atualizeQuandoAInternetVoltarNadaDo", "Atualize quando a internet voltar. Nada do que você fez se perde."));
    return 'sem-internet';
  }
  if (temCampoMexido()) {
    const seguir = await confirmar({
      titulo: t("common.haDadosNaoSalvos", "Há dados não salvos"),
      descricao: t("common.atualizarAgoraApagaOQueFoiDigitado", "Atualizar agora apaga o que foi digitado e ainda não foi salvo nesta janela. Salve primeiro, ou atualize assim mesmo."),
      textoConfirmar: t("common.atualizarAssimMesmo", "Atualizar assim mesmo"),
      textoCancelar: t("common.voltar", "Voltar"),
    });
    if (!seguir) return 'desistiu';
  }
  try {
    if (await temAlgoEsperando()) {
      await Promise.race([sincronizarTudo({ jaEmVoltaDaRede: true }), new Promise((ok) => setTimeout(ok, ESPERA_DO_ENVIO_MS))]);
    }
  } catch {
    // o que não foi enviado continua guardado na fila e sai depois de recarregar
  }
  recarregar();
  return 'recarregou';
};

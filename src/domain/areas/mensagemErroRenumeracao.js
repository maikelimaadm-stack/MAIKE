import { t } from "@/lib/i18n";
/**
 * Texto em português para a recusa de "Reatribuir códigos" das áreas.
 *
 * A renumeração é uma operação só do servidor (`POST /areas-pastagem/renumerar`),
 * atômica: quando ela falha, nenhum código muda. O servidor diz o motivo em
 * `details.reason` (e, quando há, o código em `details.codigo`/`details.codigos`);
 * aqui isso vira uma frase que o usuário entende. Sem motivo conhecido, a frase
 * genérica — sem nunca expor texto cru do provider.
 *
 * @param {unknown} erro
 * @returns {string}
 */
export const mensagemErroRenumeracao = (erro) => {
  const e = /** @type {any} */ (erro);
  const detalhes = e && typeof e === "object" && e.details && typeof e.details === "object" ? e.details : {};
  const reason = typeof detalhes.reason === "string" ? detalhes.reason : "";
  const nenhum = t("maps.nenhumCodigoFoiMudado", "Nenhum código foi mudado.");
  const lista = (valor) =>
    (Array.isArray(valor) ? valor : [valor]).filter((v) => typeof v === "string" || typeof v === "number").map(String);

  // `API_ERROR_CODES.PROVIDER_UNAVAILABLE` (src/apis/_core/ApiError.js): rede/timeout/5xx de gateway.
  if (e?.code === "API_PROVIDER_UNAVAILABLE") {
    return t("maps.naoFoiPossivelReatribuirOsCodigosSem", "Não foi possível reatribuir os códigos: sem conexão com o servidor. {{nenhum}}", { nenhum });
  }
  switch (reason) {
    case "codigo_em_uso": {
      const codigos = lista(detalhes.codigos);
      if (!codigos.length) {
        return t("maps.naoFoiPossivelReatribuirOsCodigosUm", "Não foi possível reatribuir os códigos: um dos códigos já pertence a outra área fora da seleção. {{nenhum}}", { nenhum });
      }
      const varios = codigos.length > 1;
      return (varios ? t("maps.naoFoiPossivelReatribuirOsCodigosOs", "Não foi possível reatribuir os códigos: os códigos {{codigos}} já pertencem a outra área (ativa ou inativa) fora da seleção. {{nenhum}}", { codigos: codigos.join(", "), nenhum }) : t("maps.naoFoiPossivelReatribuirOsCodigosO5", "Não foi possível reatribuir os códigos: o código {{codigos}} já pertence a outra área (ativa ou inativa) fora da seleção. {{nenhum}}", { codigos: codigos.join(", "), nenhum }));
    }
    case "codigo_repetido":
      return t("maps.naoFoiPossivelReatribuirOsCodigosO4", "Não foi possível reatribuir os códigos: o mesmo código foi pedido para mais de uma área. {{nenhum}}", { nenhum });
    case "area_repetida":
      return t("maps.naoFoiPossivelReatribuirOsCodigosA", "Não foi possível reatribuir os códigos: a mesma área apareceu duas vezes. {{nenhum}}", { nenhum });
    case "codigo_vazio":
      return t("maps.naoFoiPossivelReatribuirOsCodigosO3", "Não foi possível reatribuir os códigos: o código não pode ficar vazio. {{nenhum}}", { nenhum });
    case "codigo_reservado":
      return t("maps.naoFoiPossivelReatribuirOsCodigosO2", "Não foi possível reatribuir os códigos: o código não pode começar com #. {{nenhum}}", { nenhum });
    default:
      break;
  }
  return t("maps.naoFoiPossivelReatribuirOsCodigosO", "Não foi possível reatribuir os códigos: o servidor não aceitou a alteração. {{nenhum}}", { nenhum });
};

/** D-PROD-712 — os textos que moram no CSS (`content`), como variável do documento. Em português vale o que está no CSS. */
import { t } from "./estado.js";

/** @returns {Record<string, string>} variável → texto (`mk-dp-historico.css`) */
export const textosDoCss = () => ({ "--mk-txt-mostrar": t("common.mostrar", "Mostrar") });

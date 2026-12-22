/**
 * D-PROD-653 — "Relatar um problema" (Sistema, etapa 6).
 *
 * O relato vira um e-mail para o suporte, que a própria pessoa revisa e envia pelo app de e-mail dela: nada vai
 * sozinho. O diagnóstico é uma LISTA FECHADA de campos técnicos, que a pessoa vê antes e pode tirar. Nunca entram
 * senha, token, cookie, login, dados de registros, de outras pessoas ou localização.
 */

import { EMAIL_SUPORTE, NOME_PRODUTO } from "@/lib/legal/infoLegal";
import { t } from "@/lib/i18n";

/** Os únicos campos que o diagnóstico pode ter, na ordem em que aparecem. */
export const CAMPOS_DO_DIAGNOSTICO = Object.freeze([
  { id: "tela", get rotulo() { return t("settings.tela", "Tela"); } },
  { id: "modulo", get rotulo() { return t("settings.modulo", "Módulo"); } },
  { id: "versao", get rotulo() { return t("settings.versao", "Versão"); } },
  { id: "plataforma", get rotulo() { return t("settings.plataforma", "Plataforma"); } },
  { id: "navegador", get rotulo() { return t("settings.navegador", "Navegador"); } },
  { id: "conexao", get rotulo() { return t("settings.conexao", "Conexão"); } },
  { id: "fila", get rotulo() { return t("settings.registrosAguardandoEnvio", "Registros aguardando envio"); } },
  { id: "dataHora", get rotulo() { return t("settings.dataEHora", "Data e hora"); } },
]);

const LIMITE = 120;

/** @param {unknown} v */
const texto = (v) => (v == null ? "" : String(v).replace(/[\r\n]+/g, " ").trim().slice(0, LIMITE));

/**
 * Monta o diagnóstico só com os campos permitidos (qualquer outro é descartado).
 * @param {Record<string, unknown>} dados
 * @returns {{ id: string, rotulo: string, valor: string }[]}
 */
export function montarDiagnostico(dados) {
  return CAMPOS_DO_DIAGNOSTICO.map((c) => ({ ...c, valor: texto(dados?.[c.id]) })).filter((c) => c.valor);
}

/**
 * Lê do aparelho o que o diagnóstico pode levar.
 * @param {{ tela?: string|null, modulo?: string|null, versao?: string|null, naoEnviados?: number, agora?: Date }} p
 */
export function diagnosticoDoAparelho({ tela = null, modulo = null, versao = null, naoEnviados = 0, agora = new Date() } = {}) {
  const nav = typeof navigator === "undefined" ? null : navigator;
  const ua = String(nav?.userAgent || "");
  const plataforma = /iPhone|iPad/i.test(ua) ? "iOS" : /Android/i.test(ua) ? "Android" : /Windows/i.test(ua) ? "Windows" : /Mac OS/i.test(ua) ? "macOS" : /Linux/i.test(ua) ? "Linux" : "";
  const navegador = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "";
  return montarDiagnostico({
    tela,
    modulo,
    versao,
    plataforma,
    navegador,
    conexao: nav && nav.onLine === false ? "sem internet" : "com internet",
    fila: String(Math.max(0, Math.trunc(Number(naoEnviados) || 0))),
    dataHora: agora.toISOString(),
  });
}

/**
 * O endereço `mailto:` do relato, para o app de e-mail da pessoa.
 * @param {{ titulo: string, descricao: string, diagnostico?: { rotulo: string, valor: string }[] }} p
 * @returns {string}
 */
export function emailDoProblema({ titulo, descricao, diagnostico = [] }) {
  const assunto = t("common.assuntoDoProblema", "[{{produto}}] Problema: {{titulo}}", { produto: NOME_PRODUTO, titulo: texto(titulo) || t("activities.semTitulo", "sem título") });
  const linhas = [String(descricao || "").trim()];
  if (diagnostico.length) {
    linhas.push("", t("common.diagnosticoRevisadoPorQuemEnviou", "Diagnóstico (revisado por quem enviou):"), ...diagnostico.map((d) => `- ${d.rotulo}: ${d.valor}`));
  }
  return `mailto:${EMAIL_SUPORTE}?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(linhas.join("\n"))}`;
}

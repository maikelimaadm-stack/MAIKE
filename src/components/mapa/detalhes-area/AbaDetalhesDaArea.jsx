import React from "react";
import { IconeCulturaForragem } from "@/components/mapa/IconesManejo";
import { Cartao, Celula, Chip, Grade } from "@/components/mapa/detalhes-lote/blocos";

import "@/styles/mk-dp-detalhes-v13.css";
import "@/styles/mk-dp-area-v13.css";
import { numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";
import { mostrarGravado } from "@/lib/i18n/gravados";

/*
 * Aba Detalhes da área (D-PROD-254), no desenho do Detalhes do Lote v12: o cartão da área (nome, hectares, tipo,
 * cultura/forragem, situação).
 *
 * D-PROD-383: as atividades saíram (para recomeçar do zero). Com elas saíram desta aba as atividades em andamento, a
 * reforma, o resumo de Manejos e Custos e as seções "manejos" e "custos" (D-PROD-276, D-PROD-278, D-PROD-289).
 */

/** @param {unknown} v */
const texto = (v) => (typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim());
/** Os hectares do cartão da área, com duas casas ("22,00"). @param {unknown} v */
const ha2 = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? numeroNaTela(n, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "";
};

/** Pasto, talhão, infraestrutura ou o próprio uso (reserva, APP), pelo uso da área. @param {any} area */
export const tipoDaAreaTexto = (area) => {
  const uso = texto(area?.tipo_cultura).toLowerCase();
  if (uso === "infraestrutura") return mostrarGravado(texto(area?.tipo_infraestrutura || area?.tipo_pastagem)) || t("maps.infraestrutura", "Infraestrutura");
  if (uso === "agricultura") return t("maps.talhao", "Talhão");
  if (uso && uso !== "pastagem") return mostrarGravado(texto(area?.tipo_cultura));
  return t("maps.pasto", "Pasto");
};

/** @param {{ area: any, ocupada?: boolean | null }} props */
export default function AbaDetalhesDaArea({ area, ocupada = null }) {
  const cultura = texto(area.tipo_cultura) !== "Infraestrutura" ? area.cultura?.nome || area.cultura_id ? texto(area.cultura?.nome || area.tipo_pastagem) : mostrarGravado(texto(area.tipo_pastagem)) : "";
  const situacao = ocupada === null ? null : ocupada ? t("livestock.ocupado", "OCUPADO") : t("livestock.vazio", "VAZIO");
  return (
    <div className="mk-dp-area-organizada mk-dp-d13">
      <Cartao
        icone={IconeCulturaForragem}
        titulo={cultura || area.nome}
        sub={cultura ? t("maps.culturaForragem", "Cultura / forragem") : undefined}
        chip={situacao ? <Chip tom={ocupada ? "ok" : "neutro"} className="mk-dp-d13-status">{situacao}</Chip> : null}
        className="mk-dp-area-resumo mk-dp-d13-area"
      >
        <Grade className="mk-dp-area-superficies mk-dp-d13-grade mk-dp-d13-grade--3">
          <Celula textoAutomatico rotulo={t("maps.areaHa", "Área (ha)")} valor={ha2(area.tamanho_hectares) || "—"} />
          <Celula textoAutomatico rotulo={t("maps.tipo", "Tipo")} valor={tipoDaAreaTexto(area).toUpperCase()} />
          {situacao ? <Celula textoAutomatico rotulo={t("common.situacao", "Situação")} valor={situacao} /> : null}
        </Grade>
      </Cartao>
    </div>
  );
}

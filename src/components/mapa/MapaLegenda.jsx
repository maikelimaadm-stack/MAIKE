import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { ChevronDown, ChevronUp } from "lucide-react";
import {
  CORES_TIPO_CULTURA,
  CORES_APROVEITAMENTO,
  CORES_OCUPACAO,
  CORES_UA_HA,
  CORES_SITUACAO_PASTO,
  MODOS_COLORACAO,
  rotuloDaCor,
} from "./MapaFiltrosAvancados";
import { MARCA_OLHO, legendaForragem } from "@/domain/pastagem/farolForragem";
import { t, tn } from "@/lib/i18n";
import { mostrarGravado } from "@/lib/i18n/gravados";

/** @param {Record<string, string>} cores */
const comRotulo = (cores) => Object.entries(cores).map(([chave, cor]) => [rotuloDaCor(chave), cor]);

/**
 * Legenda das cores do mapa. D-PROD-490: `extra` aparece embaixo, mesmo com a legenda fechada (o botão da situação do
 * capim nas cores de Ocupação e Forragem).
 */
export default function MapaLegenda({ modoColoracao, categoriasGadoCores, tiposPastagemCores, extra = null }) {
  const [collapsed, setCollapsed] = useState(false);

  if (modoColoracao === 'padrao') return null;

  const modoLabel = MODOS_COLORACAO.find(m => m.id === modoColoracao)?.label || '';

  let items = [];
  if (modoColoracao === 'tipo_cultura') {
    items = comRotulo(CORES_TIPO_CULTURA);
  } else if (modoColoracao === 'aproveitamento') {
    items = comRotulo(CORES_APROVEITAMENTO);
  } else if (modoColoracao === 'ocupacao') {
    items = comRotulo(CORES_OCUPACAO);
  } else if (modoColoracao === 'categoria_gado' && categoriasGadoCores) {
    items = Object.entries(categoriasGadoCores).map(([categoria, cor]) => [mostrarGravado(categoria, "categoria"), cor]);
  } else if (modoColoracao === 'tipo_pastagem' && tiposPastagemCores) {
    items = Object.entries(tiposPastagemCores);
  } else if (modoColoracao === 'ua_ha') {
    items = comRotulo(CORES_UA_HA);
  } else if (modoColoracao === 'situacao_pasto') {
    items = comRotulo(CORES_SITUACAO_PASTO);
  } else if (modoColoracao === 'forragem') {
    items = Object.entries(legendaForragem());
  }

  if (items.length === 0) return null;

  return (
    <div data-testid="mapa-legenda" className="mk-map-legend absolute bottom-20 md:bottom-16 left-3 z-10 bg-white/95 backdrop-blur-sm ds-cor-cheia max-md:bg-[var(--ds-superficie)] max-md:backdrop-blur-none rounded-[var(--ds-r-campo)] shadow-[var(--ds-s2)] max-w-[200px]">
      <button
        onClick={() => setCollapsed(c => !c)}
        className="w-full flex items-center justify-between px-3 py-1.5 text-xs font-bold text-[var(--ds-texto)] uppercase"
      >
        <span>{modoLabel}</span>
        {collapsed ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
      </button>
      {!collapsed && (
        <div className="px-3 pb-2 space-y-1">
          {items.map(([label, cor]) => (
            <div key={label} className="flex items-center gap-2">
              <div className="w-3 h-2.5 rounded-sm flex-shrink-0" style={{ backgroundColor: cor, border: '1px solid rgba(0,0,0,0.15)' }} />
              <span className="text-xs text-[var(--ds-texto)] leading-tight">{label}</span>
            </div>
          ))}
          {modoColoracao === 'forragem' ? (
            <>
              <div className="text-xs text-[var(--ds-texto-2)] leading-tight pt-0.5" data-testid="legenda-forragem-olho">{tn("maps.tomMaisClaroAvaliadoNoOlho", "{{MARCA_OLHO}} Tom mais claro: avaliado no olho", { MARCA_OLHO })}</div>
              <div className="text-xs text-[var(--ds-texto-2)] leading-tight pt-0.5" data-testid="legenda-forragem-estimado">{t("maps.estimadoTomBemClaroSemMedicaoRecente", "(estimado) Tom bem claro: sem medição recente, pelos dias de descanso da cultura")}</div>
            </>
          ) : null}
        </div>
      )}
      {extra}
    </div>
  );
}
import React, { useState } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Calendar } from "lucide-react";
import { getTodayLocalDate } from "../utils/pecuariaUtils";
import { LancLoteForm, LancLoteRodape, LL_CTL } from "@/components/lotes/LancamentoLoteUi";
import ToggleSwitch from "@/components/common/ToggleSwitch";
import LancField from "@/components/cadastro/base1/LancField";
import { notifyWarning } from "@/lib/maikeNotify";

/** Campo flutuante Base1 (rótulo dentro) — D-PROD-88. */
const FL = LancField;

const numero = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * Linhas da pesagem (D-PROD-433, padrão visual do Mover): uma por categoria; a
 * categoria cujos lotes têm pesos diferentes abre uma linha por lote, para cada
 * um receber o seu peso (antes era o modo "Por Lote").
 */
export function linhasPesagem(lotes) {
  /** @type {Record<string, any[]>} */
  const grupos = {};
  for (const l of lotes) (grupos[l.categoria || "SEM CATEGORIA"] ||= []).push(l);
  const linhas = [];
  for (const categoria of Object.keys(grupos).sort()) {
    const doGrupo = grupos[categoria];
    const pesos = new Set(doGrupo.map((l) => Number(l.peso_medio_kg) || 0));
    if (doGrupo.length > 1 && pesos.size > 1) {
      for (const l of doGrupo) {
        linhas.push({ chave: `lote:${l.id}`, titulo: l.nome || categoria, categoria, lotes: [l], cabecas: Number(l.quantidade_cabecas) || 0, pesoAtual: Number(l.peso_medio_kg) || 0 });
      }
    } else {
      linhas.push({ chave: `cat:${categoria}`, titulo: categoria, categoria, lotes: doGrupo, cabecas: doGrupo.reduce((s, l) => s + (Number(l.quantidade_cabecas) || 0), 0), pesoAtual: Number(doGrupo[0].peso_medio_kg) || 0 });
    }
  }
  return linhas;
}

export default function FormularioPesagem({ lote, onSubmit, onCancel }) {
  const [saving, setSaving] = useState(false);
  const lotesArray = (Array.isArray(lote) ? lote : [lote]).filter(Boolean);
  const linhas = linhasPesagem(lotesArray);
  const categorias = [...new Set(linhas.map((l) => l.categoria))];
  const porLote = linhas.some((l) => l.chave.startsWith("lote:"));

  const [data, setData] = useState(getTodayLocalDate());
  const [mesmoPeso, setMesmoPeso] = useState(false);
  const [pesoGeral, setPesoGeral] = useState("");
  const [pesos, setPesos] = useState(/** @type {Record<string, string>} */ ({}));
  const [observacoes, setObservacoes] = useState("");

  const pesoDaLinha = (linha) => (mesmoPeso ? numero(pesoGeral) : numero(pesos[linha.chave]));
  const pesadas = linhas.filter((l) => pesoDaLinha(l) !== null);
  const cabPesadas = pesadas.reduce((s, l) => s + l.cabecas, 0);
  const ganhoMedio = cabPesadas > 0 && pesadas.every((l) => l.pesoAtual > 0)
    ? pesadas.reduce((s, l) => s + (pesoDaLinha(l) - l.pesoAtual) * l.cabecas, 0) / cabPesadas
    : null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    let corpo;
    if (mesmoPeso) {
      const peso = numero(pesoGeral);
      if (peso === null) { notifyWarning("Atenção", "Informe o peso para todos os animais"); return; }
      corpo = { modo: "todos", categorias_selecionadas: categorias, pesos_por_categoria: Object.fromEntries(categorias.map((c) => [c, peso])) };
    } else {
      if (pesadas.length === 0) { notifyWarning("Atenção", "Informe o peso de pelo menos uma categoria"); return; }
      const cats = [...new Set(pesadas.map((l) => l.categoria))];
      const pesoCat = Object.fromEntries(cats.map((c) => [c, pesoDaLinha(pesadas.find((l) => l.categoria === c))]));
      corpo = porLote
        ? { modo: "por_lote", categorias_selecionadas: cats, pesos_por_categoria: pesoCat, pesos_por_lote: Object.fromEntries(pesadas.flatMap((l) => l.lotes.map((x) => [x.id, pesoDaLinha(l)]))) }
        : { modo: "por_categoria", categorias_selecionadas: cats, pesos_por_categoria: pesoCat };
    }
    setSaving(true);
    try {
      await onSubmit({ ...corpo, data_pesagem: data, observacoes });
    } finally {
      setSaving(false);
    }
  };

  return (
    <LancLoteForm onSubmit={handleSubmit}>
      <section className="mk-mv__card mk-mv__card--linha">
        <div className="mk-mv__data">
          <FL label="Data da Pesagem" required>
            <Input type="date" value={data} onChange={(e) => setData(e.target.value)} className={LL_CTL} required />
          </FL>
          <Calendar size={18} className="mk-mv__data-ic" aria-hidden />
        </div>
        <label className="mk-mv__todos">
          <span>Mesmo peso para todos?</span>
          <ToggleSwitch ariaLabel="Mesmo peso para todos?" checked={mesmoPeso} onChange={setMesmoPeso} />
        </label>
      </section>

      {mesmoPeso && (
        <section className="mk-mv__card">
          <FL label="Peso para todos (kg)" required>
            <Input type="number" inputMode="decimal" step="0.1" value={pesoGeral} onChange={(e) => setPesoGeral(e.target.value)} className={LL_CTL} placeholder="0" />
          </FL>
        </section>
      )}

      <section className="mk-mv__card mk-mv__cats" data-testid="pes-categorias">
        <div className="mk-mv__card-tit">Categorias</div>
        {linhas.map((linha) => (
          <div key={linha.chave} className="mk-mv__cat" data-testid="pes-linha">
            <span className="mk-mv__cat-txt">
              <span className="mk-mv__cat-nome">{linha.titulo}</span>
              <span className="mk-mv__cat-sub">
                {linha.chave.startsWith("lote:") ? `${linha.categoria} · ` : ""}{linha.cabecas} cab{linha.pesoAtual > 0 ? ` · atual ${linha.pesoAtual} kg` : ""}
              </span>
            </span>
            {mesmoPeso ? (
              <span className="mk-mv__cat-total">{numero(pesoGeral) ?? "—"} kg</span>
            ) : (
              <input type="number" inputMode="decimal" step="0.1" min="0" aria-label={`Peso de ${linha.titulo}`} className="mk-mv__qtd-ed" placeholder={linha.pesoAtual > 0 ? String(linha.pesoAtual) : "kg"}
                value={pesos[linha.chave] ?? ""} onChange={(e) => setPesos((p) => ({ ...p, [linha.chave]: e.target.value }))} />
            )}
          </div>
        ))}
        {ganhoMedio !== null && (
          <div className="mk-mv__resumo" data-testid="pes-resumo"><span>Ganho médio</span><strong>{ganhoMedio >= 0 ? "+" : ""}{Math.round(ganhoMedio * 10) / 10} kg</strong></div>
        )}
      </section>

      <section className="mk-mv__card">
        <FL label="Observações">
          <Textarea value={observacoes} onChange={(e) => setObservacoes(e.target.value)} className={LL_CTL} rows={2} />
        </FL>
      </section>

      <LancLoteRodape onCancelar={onCancel} cancelarDesabilitado={saving} textoAcao="Registrar Pesagens" textoEnviando="Salvando..." enviando={saving} />
    </LancLoteForm>
  );
}

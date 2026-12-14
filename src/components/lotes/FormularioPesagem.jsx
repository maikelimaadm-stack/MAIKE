import React, { useState } from "react";
import { Input } from "@/components/ui/input";
import { useDataDoManejo, conferirDataDoManejo } from "@/components/lotes/hojeDaFazenda";
import { LancLoteForm, LancLoteRodape, LL_CTL } from "@/components/lotes/LancamentoLoteUi";
import ToggleSwitch from "@/components/common/ToggleSwitch";
import LancField from "@/components/cadastro/base1/LancField";
import { B1DatePicker } from "@/components/cadastro/base1/MgDatePicker";
import { notifyWarning } from "@/lib/maikeNotify";
import { agruparPorCategoria, minDataDosLotes } from "@/components/lotes/LancLotePadrao";

/** Campo flutuante Base1 (rótulo dentro) — D-PROD-88. */
const FL = LancField;

const numero = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * Linhas da pesagem (D-PROD-433, fiel ao modelo): uma por categoria DO CADASTRO
 * (D-PROD-435), sem nome de pasto ou de lote. Grupos da mesma categoria com
 * pesos diferentes mostram como "atual" a média ponderada pelas cabeças; o peso
 * digitado vale para todos eles.
 * @param {any[]} lotes
 */
export function linhasPesagem(lotes) {
  return agruparPorCategoria(lotes).map((g) => {
    const comPeso = g.lotes.filter((l) => Number(l.peso_medio_kg) > 0);
    const cabComPeso = comPeso.reduce((s, l) => s + (Number(l.quantidade_cabecas) || 0), 0);
    const pesoAtual = cabComPeso > 0 ? Math.round(comPeso.reduce((s, l) => s + Number(l.peso_medio_kg) * (Number(l.quantidade_cabecas) || 0), 0) / cabComPeso) : 0;
    return { chave: g.chave, titulo: g.nome, categoria: g.categoria, lotes: g.lotes, cabecas: g.total, pesoAtual };
  });
}

export default function FormularioPesagem({ lote, onSubmit, onCancel }) {
  const [saving, setSaving] = useState(false);
  const lotesArray = (Array.isArray(lote) ? lote : [lote]).filter(Boolean);
  const linhas = linhasPesagem(lotesArray);
  const categorias = [...new Set(linhas.map((l) => l.categoria))];

  // D-PROD-567: abre em hoje da fazenda e não aceita dia futuro.
  const { data, setData, hoje } = useDataDoManejo();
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
    const erroData = conferirDataDoManejo(data, hoje);
    if (erroData) { notifyWarning("Atenção", erroData); return; }
    let corpo;
    if (mesmoPeso) {
      const peso = numero(pesoGeral);
      if (peso === null) { notifyWarning("Atenção", "Informe o peso para todos os animais"); return; }
      corpo = { modo: "todos", categorias_selecionadas: categorias, pesos_por_categoria: Object.fromEntries(categorias.map((c) => [c, peso])) };
    } else {
      if (pesadas.length === 0) { notifyWarning("Atenção", "Informe o peso de pelo menos uma categoria"); return; }
      // D-PROD-435: o peso vai para os grupos da linha (categoria do cadastro), nunca para a faixa oficial inteira.
      corpo = { modo: "por_lote", pesos_por_lote: Object.fromEntries(pesadas.flatMap((l) => l.lotes.map((x) => [String(x.id), pesoDaLinha(l)]))) };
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
      <section className="mk-mv__card">
        <div className="mk-mv__data">
          <FL label="Data da Pesagem" required>
            <B1DatePicker value={data} onChange={setData} min={minDataDosLotes(Array.isArray(lote) ? lote : [lote])} max={hoje} className={LL_CTL} required />
          </FL>
        </div>
        <label className="mk-pes__todos">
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
              <span className="mk-mv__cat-sub mk-pes__sub">
                {linha.cabecas} cab{linha.pesoAtual > 0 ? ` · atual ${linha.pesoAtual} kg` : ""}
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
          <div className="mk-mv__resumo" data-testid="pes-resumo"><span>Ganho médio</span><strong>{ganhoMedio >= 0 ? "+" : ""}{(Math.round(ganhoMedio * 10) / 10).toLocaleString("pt-BR")} kg</strong></div>
        )}
      </section>

      <section className="mk-mv__card">
        <FL label="Observações">
          <Input value={observacoes} onChange={(e) => setObservacoes(e.target.value)} className={LL_CTL} placeholder="Opcional" />
        </FL>
      </section>

      <LancLoteRodape onCancelar={onCancel} cancelarDesabilitado={saving} textoAcao="Registrar Pesagens" textoEnviando="Salvando..." enviando={saving} />
    </LancLoteForm>
  );
}

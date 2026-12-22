import React, { useState } from "react";
import { Input } from "@/components/ui/input";
import { useDataDoManejo, conferirDataDoManejo } from "@/components/lotes/hojeDaFazenda";
import { LancLoteForm, LancLoteRodape, LL_CTL } from "@/components/lotes/LancamentoLoteUi";
import ToggleSwitch from "@/components/common/ToggleSwitch";
import LancField from "@/components/cadastro/base1/LancField";
import { B1DatePicker } from "@/components/cadastro/base1/MgDatePicker";
import { notifyWarning } from "@/lib/maikeNotify";
import { agruparPorCategoria, minDataDosLotes, CartaoSimples, LinhaItem, LinhaChave, Resumo } from "@/components/lotes/LancLotePadrao";
import { textoDeLinha } from "@/components/cadastro/base1/B1MenuDeEscolha";
import { B1CaixaDeObservacao } from "@/components/cadastro/base1/B1Linha";
import { numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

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
    if (erroData) { notifyWarning(t("common.atencao", "Atenção"), erroData); return; }
    let corpo;
    if (mesmoPeso) {
      const peso = numero(pesoGeral);
      if (peso === null) { notifyWarning(t("common.atencao", "Atenção"), t("livestock.informeOPesoParaTodosOsAnimais", "Informe o peso para todos os animais")); return; }
      corpo = { modo: "todos", categorias_selecionadas: categorias, pesos_por_categoria: Object.fromEntries(categorias.map((c) => [c, peso])) };
    } else {
      if (pesadas.length === 0) { notifyWarning(t("common.atencao", "Atenção"), t("livestock.informeOPesoDePeloMenosUma", "Informe o peso de pelo menos uma categoria")); return; }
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
      <CartaoSimples>
        <div className="mk-mv__data">
          <FL label={t("livestock.dataDaPesagem", "Data da Pesagem")} required>
            <B1DatePicker value={data} onChange={setData} min={minDataDosLotes(Array.isArray(lote) ? lote : [lote])} max={hoje} className={LL_CTL} required />
          </FL>
        </div>
        <LinhaChave rotulo={t("livestock.mesmoPesoParaTodos", "Mesmo peso para todos?")} classeNoComputador="mk-pes__todos">
          <ToggleSwitch ariaLabel={t("livestock.mesmoPesoParaTodos", "Mesmo peso para todos?")} checked={mesmoPeso} onChange={setMesmoPeso} />
        </LinhaChave>
      </CartaoSimples>

      {mesmoPeso && (
        <CartaoSimples>
          <FL label={t("livestock.pesoParaTodosKg", "Peso para todos (kg)")} required>
            <Input type="number" inputMode="decimal" step="0.1" value={pesoGeral} onChange={(e) => setPesoGeral(e.target.value)} className={LL_CTL} placeholder="0" />
          </FL>
        </CartaoSimples>
      )}

      <CartaoSimples titulo={t("livestock.categorias", "Categorias")} className="mk-mv__cats" data-testid="pes-categorias">
        {linhas.map((linha) => (
          <LinhaItem
            key={linha.chave}
            testId="pes-linha"
            nome={linha.titulo}
            sub={`${linha.cabecas} cab${linha.pesoAtual > 0 ? ` · atual ${linha.pesoAtual} kg` : ""}`}
            subClasse="mk-mv__cat-sub mk-pes__sub"
            valor={mesmoPeso ? `${numero(pesoGeral) ?? "—"} kg` : undefined}
            unidade="kg"
          >
            {mesmoPeso ? undefined : (
              <input type="number" inputMode="decimal" step="0.1" min="0" aria-label={t("livestock.pesoDe", "Peso de {{titulo}}", { titulo: linha.titulo })} className="mk-mv__qtd-ed" placeholder={linha.pesoAtual > 0 ? String(linha.pesoAtual) : "kg"}
                value={pesos[linha.chave] ?? ""} onChange={(e) => setPesos((p) => ({ ...p, [linha.chave]: e.target.value }))} />
            )}
          </LinhaItem>
        ))}
        {ganhoMedio !== null && (
          <Resumo rotulo={t("common.ganhoMedio", "Ganho médio")} testId="pes-resumo">{ganhoMedio >= 0 ? "+" : ""}{numeroNaTela(Math.round(ganhoMedio * 10) / 10)} kg</Resumo>
        )}
      </CartaoSimples>

      <CartaoSimples>
        <FL label={t("common.observacoes", "Observações")}>
          {/* Celular: o texto longo do modelo; computador: a caixa de uma linha de sempre. */}
          <B1CaixaDeObservacao value={observacoes} onChange={setObservacoes} aria-label={t("common.observacoes", "Observações")} noComputador={<Input value={observacoes} onChange={(e) => setObservacoes(e.target.value)} className={LL_CTL} placeholder={t("livestock.opcional", "Opcional")} />} />
        </FL>
      </CartaoSimples>

      <LancLoteRodape onCancelar={onCancel} cancelarDesabilitado={saving} textoAcao={t("livestock.registrarPesagens", "Registrar Pesagens")} textoEnviando={t("livestock.salvando", "Salvando...")} enviando={saving} />
    </LancLoteForm>
  );
}

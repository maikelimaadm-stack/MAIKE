import React, { useState } from "react";
import { Input } from "@/components/ui/input";
import { getTodayLocalDate } from "../utils/pecuariaUtils";
import { LancLoteForm, LancLoteRodape, LL_CTL } from "@/components/lotes/LancamentoLoteUi";
import LancField from "@/components/cadastro/base1/LancField";
import { ehLoteDeMatriz } from "@/domain/lotes/manejoRebanho";
import { agruparPorCategoria, minDataDosLotes, CardData, Escolhas, CardObservacoes, positivo } from "@/components/lotes/LancLotePadrao";
import { notifyWarning } from "@/lib/maikeNotify";

/** Campo flutuante Base1 (rótulo dentro) — D-PROD-88. */
const FL = LancField;

/**
 * PR168-R2 (D-PROD-101): só lotes FÊMEA de categoria oficial de matriz.
 * R2B-P1: UMA confirmação = UM envio (o servidor grava tudo ou nada).
 * Permite lançar Machos e Fêmeas no mesmo registro e bloqueia no calendário
 * datas anteriores à entrada das matrizes no pasto.
 */
export default function FormularioNascimento({ lote, onSubmit, onCancel }) {
  // D-PROD-435: as mães pelo nome do cadastro; o servidor recebe a categoria oficial delas.
  const maes = agruparPorCategoria(Array.isArray(lote) ? lote : [lote], ehLoteDeMatriz);
  const [mae, setMae] = useState(maes.length === 1 ? maes[0].chave : "");
  const grupoMae = maes.find((g) => g.chave === mae);
  const minData = minDataDosLotes(grupoMae ? grupoMae.lotes : maes.flatMap((g) => g.lotes));

  const [data, setData] = useState(getTodayLocalDate());
  const [qtdMacho, setQtdMacho] = useState("");
  const [pesoMacho, setPesoMacho] = useState("");
  const [qtdFemea, setQtdFemea] = useState("");
  const [pesoFemea, setPesoFemea] = useState("");
  const [observacoes, setObservacoes] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    if (!grupoMae) {
      notifyWarning("Atenção", "Escolha a categoria da mãe");
      return;
    }
    const linhas = [];
    const erros = [];
    const checar = (sexo, qtdTexto, pesoTexto) => {
      const limpo = String(qtdTexto ?? "").trim();
      if (!limpo) return;
      const n = Number(limpo);
      if (!(n > 0) || !Number.isInteger(n)) {
        erros.push(sexo);
        return;
      }
      linhas.push({
        categoria_mae: grupoMae.categoria,
        quantidade: n,
        sexo,
        peso_medio: positivo(pesoTexto),
      });
    };
    checar("Macho", qtdMacho, pesoMacho);
    checar("Fêmea", qtdFemea, pesoFemea);

    if (erros.length > 0 || linhas.length === 0) {
      notifyWarning("Atenção", "Informe a quantidade inteira maior que zero para Machos, Fêmeas ou ambos");
      return;
    }
    if (minData && data < minData) {
      notifyWarning("Atenção", "A data do nascimento não pode ser anterior à entrada das matrizes neste pasto");
      return;
    }
    setSaving(true);
    try {
      await onSubmit({ data_nascimento: data, observacoes, linhas });
    } finally {
      setSaving(false);
    }
  };

  return (
    <LancLoteForm onSubmit={handleSubmit}>
      <CardData rotulo="Data do Nascimento" value={data} onChange={setData} min={minData} />
      <section className="mk-mv__card">
        {maes.length > 0
          ? <Escolhas titulo="Categoria da mãe" opcoes={maes.map((g) => ({ valor: g.chave, rotulo: g.nome }))} value={mae} onChange={setMae} />
          : <p className="mk-lt__aviso">Nenhum lote de matriz (vaca ou novilha) neste pasto.</p>}
      </section>
      <section className="mk-mv__card">
        <div className="mk-mv__card-tit">Filhotes nascidos</div>
        <div className="mk-lt__par">
          <FL label="Qtd. Machos">
            <Input type="number" inputMode="numeric" min="0" value={qtdMacho} onChange={(e) => setQtdMacho(e.target.value)} className={LL_CTL} />
          </FL>
          <FL label="Peso médio machos (kg)">
            <Input type="number" inputMode="decimal" step="0.1" value={pesoMacho} onChange={(e) => setPesoMacho(e.target.value)} className={LL_CTL} />
          </FL>
        </div>
        <div className="mk-lt__par mt-2">
          <FL label="Qtd. Fêmeas">
            <Input type="number" inputMode="numeric" min="0" value={qtdFemea} onChange={(e) => setQtdFemea(e.target.value)} className={LL_CTL} />
          </FL>
          <FL label="Peso médio fêmeas (kg)">
            <Input type="number" inputMode="decimal" step="0.1" value={pesoFemea} onChange={(e) => setPesoFemea(e.target.value)} className={LL_CTL} />
          </FL>
        </div>
      </section>
      <CardObservacoes value={observacoes} onChange={setObservacoes} />
      <LancLoteRodape onCancelar={onCancel} cancelarDesabilitado={saving} textoAcao="Registrar Nascimentos" textoEnviando="Salvando..." enviando={saving} />
    </LancLoteForm>
  );
}

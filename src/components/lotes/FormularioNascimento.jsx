import React, { useState } from "react";
import { Input } from "@/components/ui/input";
import { useDataDoManejo, conferirDataDoManejo } from "@/components/lotes/hojeDaFazenda";
import { LancLoteForm, LancLoteRodape, LL_CTL } from "@/components/lotes/LancamentoLoteUi";
import LancField from "@/components/cadastro/base1/LancField";
import { ehLoteDeMatriz } from "@/domain/lotes/manejoRebanho";
import { agruparPorCategoria, CardData, Escolhas, CardObservacoes, positivo } from "@/components/lotes/LancLotePadrao";
import { notifyWarning } from "@/lib/maikeNotify";

/** Campo flutuante Base1 (rótulo dentro) — D-PROD-88. */
const FL = LancField;

/**
 * PR168-R2 (D-PROD-101): só lotes FÊMEA de categoria oficial de matriz.
 * R2B-P1: UMA confirmação = UM envio (o servidor grava tudo ou nada).
 * D-PROD-434: padrão visual do Mover — sexo e categoria da mãe em botões,
 * quantidade e peso médio lado a lado.
 */
export default function FormularioNascimento({ lote, onSubmit, onCancel }) {
  // D-PROD-435: as mães pelo nome do cadastro; o servidor recebe a categoria oficial delas.
  const maes = agruparPorCategoria(Array.isArray(lote) ? lote : [lote], ehLoteDeMatriz);
  // D-PROD-567: abre em hoje da fazenda e não aceita dia futuro.
  const { data, setData, hoje } = useDataDoManejo();
  const [sexo, setSexo] = useState("");
  const [mae, setMae] = useState(maes.length === 1 ? maes[0].chave : "");
  const [quantidade, setQuantidade] = useState("");
  const [peso, setPeso] = useState("");
  const [observacoes, setObservacoes] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    const erroData = conferirDataDoManejo(data, hoje);
    if (erroData) { notifyWarning("Atenção", erroData); return; }
    const qtd = Number(quantidade);
    const grupoMae = maes.find((g) => g.chave === mae);
    if (!sexo || !grupoMae || !(qtd > 0) || !Number.isInteger(qtd)) {
      notifyWarning("Atenção", "Escolha o sexo e a categoria da mãe e informe a quantidade inteira maior que zero");
      return;
    }
    setSaving(true);
    try {
      await onSubmit({ data_nascimento: data, observacoes, linhas: [{ categoria_mae: grupoMae.categoria, quantidade: qtd, sexo, peso_medio: positivo(peso) }] });
    } finally {
      setSaving(false);
    }
  };

  return (
    <LancLoteForm onSubmit={handleSubmit}>
      <CardData rotulo="Data do Nascimento" value={data} onChange={setData} max={hoje} />
      <section className="mk-mv__card">
        <Escolhas titulo="Sexo" opcoes={["Macho", "Fêmea"]} value={sexo} onChange={setSexo} />
        {maes.length > 0
          ? <Escolhas titulo="Categoria da mãe" opcoes={maes.map((g) => ({ valor: g.chave, rotulo: g.nome }))} value={mae} onChange={setMae} />
          : <p className="mk-lt__aviso">Nenhum lote de matriz (vaca ou novilha) neste pasto.</p>}
      </section>
      <section className="mk-mv__card">
        <div className="mk-lt__par">
          <FL label="Quantidade" required>
            <Input type="number" inputMode="numeric" min="1" value={quantidade} onChange={(e) => setQuantidade(e.target.value)} className={LL_CTL} />
          </FL>
          <FL label="Peso médio (kg)">
            <Input type="number" inputMode="decimal" step="0.1" value={peso} onChange={(e) => setPeso(e.target.value)} className={LL_CTL} />
          </FL>
        </div>
      </section>
      <CardObservacoes value={observacoes} onChange={setObservacoes} />
      <LancLoteRodape onCancelar={onCancel} cancelarDesabilitado={saving} textoAcao="Registrar Nascimentos" textoEnviando="Salvando..." enviando={saving} />
    </LancLoteForm>
  );
}

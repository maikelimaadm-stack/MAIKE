import React, { useState } from "react";
import { Input } from "@/components/ui/input";
import { useDataDoManejo, conferirDataDoManejo } from "@/components/lotes/hojeDaFazenda";
import { LancLoteForm, LancLoteRodape, LL_CTL } from "@/components/lotes/LancamentoLoteUi";
import LancField from "@/components/cadastro/base1/LancField";
import B1Select from "@/components/cadastro/base1/B1Select";
import { ehLoteDeMatriz } from "@/domain/lotes/manejoRebanho";
import { agruparPorCategoria, minDataDosLotes, CardData, CardObservacoes, positivo, CartaoSimples } from "@/components/lotes/LancLotePadrao";
import { notifyWarning } from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";

/** Campo flutuante Base1 (rótulo dentro) — D-PROD-88. */
const FL = LancField;

/**
 * PR168-R2 (D-PROD-101): só lotes FÊMEA de categoria oficial de matriz.
 * R2B-P1: UMA confirmação = UM envio (o servidor grava tudo ou nada).
 * D-PROD-434: padrão visual do Mover. D-PROD-569: sexo e categoria da mãe são
 * campos de escolha, como nos cadastros; quantidade e peso médio lado a lado
 * no computador e um embaixo do outro no celular. Bloqueia no calendário datas
 * anteriores à entrada das matrizes no pasto (`min`) e futuras (`max`).
 */
export default function FormularioNascimento({ lote, onSubmit, onCancel }) {
  // D-PROD-435: as mães pelo nome do cadastro; o servidor recebe a categoria oficial delas.
  const maes = agruparPorCategoria(Array.isArray(lote) ? lote : [lote], ehLoteDeMatriz);
  // D-PROD-567: abre em hoje da fazenda e não aceita dia futuro.
  const { data, setData, hoje } = useDataDoManejo();
  const [sexo, setSexo] = useState("");
  const [mae, setMae] = useState(maes.length === 1 ? maes[0].chave : "");
  const grupoMae = maes.find((g) => g.chave === mae);
  const minData = minDataDosLotes(grupoMae ? grupoMae.lotes : maes.flatMap((g) => g.lotes));

  const [quantidade, setQuantidade] = useState("");
  const [peso, setPeso] = useState("");
  const [observacoes, setObservacoes] = useState("");
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    const erroData = conferirDataDoManejo(data, hoje);
    if (erroData) { notifyWarning(t("common.atencao", "Atenção"), erroData); return; }
    if (minData && data < minData) {
      notifyWarning(t("common.atencao", "Atenção"), t("livestock.aDataDoNascimentoNaoPodeSer", "A data do nascimento não pode ser anterior à entrada das matrizes neste pasto"));
      return;
    }
    const qtd = Number(quantidade);
    if (!sexo || !grupoMae || !(qtd > 0) || !Number.isInteger(qtd)) {
      notifyWarning(t("common.atencao", "Atenção"), t("livestock.escolhaOSexoEACategoriaDa", "Escolha o sexo e a categoria da mãe e informe a quantidade inteira maior que zero"));
      return;
    }
    setSaving(true);
    try {
      await onSubmit({
        data_nascimento: data,
        observacoes,
        linhas: [{ categoria_mae: grupoMae.categoria, quantidade: qtd, sexo, peso_medio: positivo(peso) }],
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <LancLoteForm onSubmit={handleSubmit}>
      <CardData rotulo={t("livestock.dataDoNascimento", "Data do Nascimento")} value={data} onChange={setData} min={minData} max={hoje} />
      <CartaoSimples>
        <FL label={t("livestock.sexo", "Sexo")} required>
          <B1Select value={sexo} onChange={(e) => setSexo(e.target.value)} className={LL_CTL}>
            <option value="Macho">{t("livestock.macho", "Macho")}</option>
            <option value="Fêmea">{t("livestock.femea", "Fêmea")}</option>
          </B1Select>
        </FL>
        {maes.length > 0
          ? (
            <FL label={t("livestock.categoriaDaMae", "Categoria da mãe")} required>
              <B1Select value={mae} onChange={(e) => setMae(e.target.value)} className={LL_CTL}>
                {maes.map((g) => <option key={g.chave} value={g.chave}>{g.nome}</option>)}
              </B1Select>
            </FL>
          )
          : <p className="mk-lt__aviso">{t("livestock.nenhumLoteDeMatrizVacaOuNovilha", "Nenhum lote de matriz (vaca ou novilha) neste pasto.")}</p>}
      </CartaoSimples>
      <CartaoSimples titulo={t("livestock.filhotesNascidos", "Filhotes nascidos")}>
        <div className="mk-lt__par">
          <FL label={t("livestock.quantidade", "Quantidade")} required>
            <Input type="number" inputMode="numeric" min="1" value={quantidade} onChange={(e) => setQuantidade(e.target.value)} className={LL_CTL} placeholder="0" />
          </FL>
          <FL label={t("livestock.pesoMedioKg", "Peso médio (kg)")}>
            <Input type="number" inputMode="decimal" step="0.1" value={peso} onChange={(e) => setPeso(e.target.value)} className={LL_CTL} placeholder={t("livestock.opcional", "Opcional")} />
          </FL>
        </div>
      </CartaoSimples>
      <CardObservacoes value={observacoes} onChange={setObservacoes} />
      <LancLoteRodape onCancelar={onCancel} cancelarDesabilitado={saving} textoAcao={t("livestock.registrarNascimentos", "Registrar Nascimentos")} textoEnviando={t("livestock.salvando", "Salvando...")} enviando={saving} />
    </LancLoteForm>
  );
}

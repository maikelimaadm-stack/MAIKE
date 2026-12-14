import React, { useState } from "react";
import { getTodayLocalDate } from "../utils/pecuariaUtils";
import { LancLoteForm, LancLoteRodape } from "@/components/lotes/LancamentoLoteUi";
import { agruparPorCategoria, idsDosGrupos, mesmaFaixaParcial, minDataDosLotes, CardData, Escolhas, LinhaCategoria, Resumo, CardObservacoes } from "@/components/lotes/LancLotePadrao";
import { notifyWarning } from "@/lib/maikeNotify";

export const CAUSAS_MORTE = ["Doença", "Acidente", "Predador", "Natural", "Desconhecida", "Outra"];

/**
 * R2D-P1 (D-PROD-105): UMA confirmação = UM envio com todas as categorias
 * (`linhas`); o servidor escolhe os lotes e baixa tudo numa transação.
 * D-PROD-434: padrão visual do Mover — a causa vale para todas as linhas.
 */
export default function FormularioMorte({ lote, onSubmit, onCancel, enviando = false }) {
  const grupos = agruparPorCategoria(Array.isArray(lote) ? lote : [lote]);
  const minData = minDataDosLotes(grupos.flatMap((g) => g.lotes));
  const [data, setData] = useState(getTodayLocalDate());
  const [causa, setCausa] = useState("");
  const [marcadas, setMarcadas] = useState(/** @type {Record<string, string>} */ ({}));
  const [observacoes, setObservacoes] = useState("");

  const validas = grupos.filter((g) => marcadas[g.chave] !== undefined && parseInt(marcadas[g.chave]) > 0);
  const total = validas.reduce((s, g) => s + parseInt(marcadas[g.chave]), 0);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!causa) { notifyWarning("Atenção", "Escolha a causa da morte"); return; }
    if (validas.length === 0) { notifyWarning("Atenção", "Marque pelo menos uma categoria com quantidade"); return; }
    const juntas = mesmaFaixaParcial(validas, (g) => parseInt(marcadas[g.chave]));
    if (juntas) { notifyWarning("Atenção", `Lance ${juntas.join(" e ")} em vezes separadas`); return; }
    if (enviando) return;
    onSubmit({
      data_ocorrencia: data,
      observacoes,
      // D-PROD-435: só os grupos marcados (a categoria do cadastro); o servidor baixa pela categoria oficial deles.
      lote_ids: idsDosGrupos(validas),
      linhas: validas.map((g) => ({ categoria: g.categoria, quantidade: parseInt(marcadas[g.chave]), causa_morte: causa })),
    });
  };

  const marcar = (cat, sim) => setMarcadas((m) => { const n = { ...m }; if (sim) n[cat] = "1"; else delete n[cat]; return n; });

  return (
    <LancLoteForm onSubmit={handleSubmit}>
      <CardData rotulo="Data da Ocorrência" value={data} onChange={setData} min={minData} />
      <section className="mk-mv__card">
        <Escolhas titulo="Causa" opcoes={CAUSAS_MORTE} value={causa} onChange={setCausa} />
      </section>
      <section className="mk-mv__card mk-mv__cats" data-testid="morte-categorias">
        <div className="mk-mv__card-tit">Categorias</div>
        {grupos.map((g) => (
          <LinhaCategoria key={g.chave} verbo="Baixar" categoria={g.nome} total={g.total} marcada={marcadas[g.chave] !== undefined}
            onMarcar={(sim) => marcar(g.chave, sim)} quantidade={marcadas[g.chave] ?? ""} onQuantidade={(v) => setMarcadas((m) => ({ ...m, [g.chave]: v }))} />
        ))}
        <Resumo rotulo="Baixa" testId="morte-resumo">{total} cab</Resumo>
      </section>
      <CardObservacoes value={observacoes} onChange={setObservacoes} />
      <LancLoteRodape onCancelar={onCancel} textoAcao="Registrar Mortes" enviando={enviando} textoEnviando="Registrando…" />
    </LancLoteForm>
  );
}

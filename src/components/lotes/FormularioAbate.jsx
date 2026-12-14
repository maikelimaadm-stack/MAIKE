import React, { useState } from "react";
import { Input } from "@/components/ui/input";
import { getTodayLocalDate } from "../utils/pecuariaUtils";
import { LancLoteForm, LancLoteRodape, LL_CTL } from "@/components/lotes/LancamentoLoteUi";
import B1Select from "@/components/cadastro/base1/B1Select";
import LancField from "@/components/cadastro/base1/LancField";
import { agruparPorCategoria, idsDosGrupos, mesmaFaixaParcial, minDataDosLotes, CardData, LinhaCategoria, Resumo, CardObservacoes, positivo } from "@/components/lotes/LancLotePadrao";
import { notifyWarning } from "@/lib/maikeNotify";

/** Campo flutuante Base1 (rótulo dentro) — D-PROD-88. */
const FL = LancField;

const DESTINOS = ["Frigorífico", "Açougue", "Consumo Próprio", "Venda Direta", "Outro"];
const pedeNome = (d) => d === "Frigorífico" || d === "Açougue" || d === "Venda Direta" || d === "Outro";

/**
 * R2D-P1 (D-PROD-105): UMA confirmação = UM envio com todas as categorias
 * (`linhas`); pesos são totais da linha. O servidor escolhe os lotes.
 * D-PROD-434: padrão visual do Mover — destino vale para todas as linhas; cada
 * categoria marcada tem o seu "vivo total" e a sua "carcaça".
 */
export default function FormularioAbate({ lote, onSubmit, onCancel, enviando = false }) {
  const grupos = agruparPorCategoria(Array.isArray(lote) ? lote : [lote]);
  const minData = minDataDosLotes(grupos.flatMap((g) => g.lotes));
  const [data, setData] = useState(getTodayLocalDate());
  const [destino, setDestino] = useState("");
  const [destinoNome, setDestinoNome] = useState("");
  const [linhas, setLinhas] = useState(/** @type {Record<string, {quantidade: string, vivo: string, carcaca: string}>} */ ({}));
  const [observacoes, setObservacoes] = useState("");

  const validas = grupos.filter((g) => linhas[g.chave] && parseInt(linhas[g.chave].quantidade) > 0);
  const total = validas.reduce((s, g) => s + parseInt(linhas[g.chave].quantidade), 0);
  const vivo = validas.reduce((s, g) => s + (positivo(linhas[g.chave].vivo) ?? 0), 0);
  const carcaca = validas.reduce((s, g) => s + (positivo(linhas[g.chave].carcaca) ?? 0), 0);
  const rendimento = vivo > 0 && carcaca > 0 ? (carcaca / vivo) * 100 : null;

  const handleSubmit = (e) => {
    e.preventDefault();
    if (validas.length === 0) { notifyWarning("Atenção", "Marque pelo menos uma categoria com quantidade"); return; }
    const juntas = mesmaFaixaParcial(validas, (g) => parseInt(linhas[g.chave].quantidade));
    if (juntas) { notifyWarning("Atenção", `Lance ${juntas.join(" e ")} em vezes separadas`); return; }
    if (enviando) return;
    onSubmit({
      data_abate: data,
      observacoes,
      lote_ids: idsDosGrupos(validas),
      linhas: validas.map((g) => ({
        categoria: g.categoria,
        quantidade: parseInt(linhas[g.chave].quantidade),
        peso_vivo_total: positivo(linhas[g.chave].vivo),
        peso_carcaca_total: positivo(linhas[g.chave].carcaca),
        destino,
        destino_nome: pedeNome(destino) ? destinoNome : undefined,
      })),
    });
  };

  const muda = (cat, campo, v) => setLinhas((l) => ({ ...l, [cat]: { ...l[cat], [campo]: v } }));
  const marcar = (cat, sim) => setLinhas((l) => { const n = { ...l }; if (sim) n[cat] = { quantidade: "1", vivo: "", carcaca: "" }; else delete n[cat]; return n; });

  return (
    <LancLoteForm onSubmit={handleSubmit}>
      <CardData rotulo="Data do Abate" value={data} onChange={setData} min={minData}>
        <div className="mk-lt__mais">
          <FL label="Destino">
            <B1Select value={destino} onChange={(e) => setDestino(e.target.value)} className={LL_CTL}>
              <option value="">Escolha o destino</option>
              {DESTINOS.map((d) => <option key={d} value={d}>{d}</option>)}
            </B1Select>
          </FL>
          {pedeNome(destino) && (
            <FL label={destino === "Frigorífico" ? "Nome do Frigorífico" : "Nome do Cliente"} required>
              <Input value={destinoNome} onChange={(e) => setDestinoNome(e.target.value.toUpperCase())} className={LL_CTL} style={{ textTransform: "uppercase" }} required />
            </FL>
          )}
        </div>
      </CardData>
      <section className="mk-mv__card mk-mv__cats" data-testid="abate-categorias">
        <div className="mk-mv__card-tit">Categorias</div>
        {grupos.map((g) => {
          const l = linhas[g.chave];
          return (
            <LinhaCategoria key={g.chave} verbo="Abater" categoria={g.nome} total={g.total} marcada={!!l}
              onMarcar={(sim) => marcar(g.chave, sim)} quantidade={l?.quantidade ?? ""} onQuantidade={(v) => muda(g.chave, "quantidade", v)}>
              <div className="mk-lt__par">
                <FL label="Vivo total (kg)">
                  <Input type="number" inputMode="decimal" step="0.1" value={l?.vivo ?? ""} onChange={(e) => muda(g.chave, "vivo", e.target.value)} className={LL_CTL} />
                </FL>
                <FL label="Carcaça (kg)">
                  <Input type="number" inputMode="decimal" step="0.1" value={l?.carcaca ?? ""} onChange={(e) => muda(g.chave, "carcaca", e.target.value)} className={LL_CTL} />
                </FL>
              </div>
            </LinhaCategoria>
          );
        })}
        <Resumo rotulo="Abatendo" testId="abate-resumo">{total} cab</Resumo>
        {rendimento !== null && <Resumo rotulo="Rendimento" testId="abate-rendimento">{(Math.round(rendimento * 10) / 10).toLocaleString("pt-BR")}%</Resumo>}
      </section>
      <CardObservacoes value={observacoes} onChange={setObservacoes} />
      <LancLoteRodape onCancelar={onCancel} textoAcao="Registrar Abates" textoEnviando="Registrando…" enviando={enviando} />
    </LancLoteForm>
  );
}

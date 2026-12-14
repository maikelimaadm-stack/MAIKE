import React, { useState } from "react";
import { useDataDoManejo, conferirDataDoManejo } from "@/components/lotes/hojeDaFazenda";
import { LancLoteForm, LancLoteRodape, LL_CTL } from "@/components/lotes/LancamentoLoteUi";
import LancField from "@/components/cadastro/base1/LancField";
import B1Select from "@/components/cadastro/base1/B1Select";
import { agruparPorCategoria, idsDosGrupos, mesmaFaixaParcial, minDataDosLotes, conferirQuantidadesMarcadas, CardData, LinhaCategoria, Resumo, CardObservacoes } from "@/components/lotes/LancLotePadrao";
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
  // D-PROD-567: abre em hoje da fazenda e não aceita dia futuro.
  const { data, setData, hoje } = useDataDoManejo();
  const [causa, setCausa] = useState("");
  const [marcadas, setMarcadas] = useState(/** @type {Record<string, string>} */ ({}));
  const [observacoes, setObservacoes] = useState("");

  const marcados = grupos.filter((g) => marcadas[g.chave] !== undefined);
  const total = marcados.reduce((s, g) => s + (/^\d+$/.test(String(marcadas[g.chave] ?? "")) ? Number(marcadas[g.chave]) : 0), 0);

  const handleSubmit = (e) => {
    e.preventDefault();
    const erroData = conferirDataDoManejo(data, hoje);
    if (erroData) { notifyWarning("Atenção", erroData); return; }
    if (!causa) { notifyWarning("Atenção", "Escolha a causa da morte"); return; }
    // D-PROD-567 (D-PROD-538 aqui): quantidade só inteira, > 0 e até o total; nada é cortado em silêncio.
    const conferido = conferirQuantidadesMarcadas(marcados, (g) => marcadas[g.chave]);
    if (conferido.erro) { notifyWarning("Atenção", conferido.erro); return; }
    const validas = conferido.validos.map((v) => v.grupo);
    const quantidadeDe = new Map(conferido.validos.map((v) => [v.grupo.chave, v.quantidade]));
    const juntas = mesmaFaixaParcial(validas, (g) => quantidadeDe.get(g.chave));
    if (juntas) { notifyWarning("Atenção", `Lance ${juntas.join(" e ")} em vezes separadas`); return; }
    if (enviando) return;
    onSubmit({
      data_ocorrencia: data,
      observacoes,
      // D-PROD-435: só os grupos marcados (a categoria do cadastro); o servidor baixa pela categoria oficial deles.
      lote_ids: idsDosGrupos(validas),
      linhas: validas.map((g) => ({ categoria: g.categoria, quantidade: quantidadeDe.get(g.chave), causa_morte: causa })),
    });
  };

  const marcar = (cat, sim) => setMarcadas((m) => { const n = { ...m }; if (sim) n[cat] = "1"; else delete n[cat]; return n; });

  return (
    <LancLoteForm onSubmit={handleSubmit}>
      <CardData rotulo="Data da Ocorrência" value={data} onChange={setData} min={minData} max={hoje} />
      {/* D-PROD-569: a causa é campo de escolha, como nos cadastros (menu suspenso padrão), não botões. */}
      <section className="mk-mv__card">
        <LancField label="Causa" required>
          <B1Select value={causa} onChange={(e) => setCausa(e.target.value)} className={LL_CTL}>
            {CAUSAS_MORTE.map((c) => <option key={c} value={c}>{c}</option>)}
          </B1Select>
        </LancField>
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

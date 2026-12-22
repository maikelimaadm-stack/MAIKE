import React, { useState } from "react";
import { Input } from "@/components/ui/input";
import { useDataDoManejo, conferirDataDoManejo } from "@/components/lotes/hojeDaFazenda";
import { LancLoteForm, LancLoteRodape, LL_CTL } from "@/components/lotes/LancamentoLoteUi";
import B1Select from "@/components/cadastro/base1/B1Select";
import LancField from "@/components/cadastro/base1/LancField";
import { agruparPorCategoria, idsDosGrupos, mesmaFaixaParcial, minDataDosLotes, conferirQuantidadesMarcadas, CardData, LinhaCategoria, Resumo, CardObservacoes, Nota, positivo, CartaoSimples } from "@/components/lotes/LancLotePadrao";
import { notifyWarning } from "@/lib/maikeNotify";
import { numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

/** Campo flutuante Base1 (rótulo dentro) — D-PROD-88. */
const FL = LancField;

/** `value` é o que se grava; `label`, o que se lê. */
const DESTINOS = [
  { value: "Frigorífico", get label() { return t("livestock.frigorifico", "Frigorífico"); } },
  { value: "Açougue", get label() { return t("livestock.acougue", "Açougue"); } },
  { value: "Consumo Próprio", get label() { return t("livestock.consumoProprio", "Consumo Próprio"); } },
  { value: "Venda Direta", get label() { return t("livestock.vendaDireta", "Venda Direta"); } },
  { value: "Outro", get label() { return t("livestock.outro", "Outro"); } },
];
const pedeNome = (d) => d === "Frigorífico" || d === "Açougue" || d === "Venda Direta" || d === "Outro";

/** Carcaça maior que o peso vivo na linha (os dois digitados)? @param {{ vivo?: string, carcaca?: string }|undefined} l */
export const carcacaMaiorQueVivo = (l) => {
  const vivo = positivo(l?.vivo);
  const carcaca = positivo(l?.carcaca);
  return vivo !== null && carcaca !== null && carcaca > vivo;
};

/**
 * D-PROD-567 (item 3) — rendimento da saída (%) só com as linhas que têm o peso vivo E a carcaça (e carcaça até o
 * vivo). Antes o vivo de uma linha sem carcaça entrava no divisor e o percentual saía baixo; carcaça maior que o vivo
 * passava de 100%. Nenhuma linha completa → null.
 * @param {Array<{ vivo?: string, carcaca?: string }>} linhas
 * @returns {number|null}
 */
export function rendimentoDaSaida(linhas) {
  let vivo = 0;
  let carcaca = 0;
  for (const l of linhas || []) {
    const v = positivo(l?.vivo);
    const c = positivo(l?.carcaca);
    if (v === null || c === null || c > v) continue;
    vivo += v;
    carcaca += c;
  }
  return vivo > 0 && carcaca > 0 ? (carcaca / vivo) * 100 : null;
}

/**
 * R2D-P1 (D-PROD-105): UMA confirmação = UM envio com todas as categorias
 * (`linhas`); pesos são totais da linha. O servidor escolhe os lotes.
 * D-PROD-434: padrão visual do Mover — destino vale para todas as linhas; cada
 * categoria marcada tem o seu "vivo total" e a sua "carcaça".
 */
export default function FormularioAbate({ lote, onSubmit, onCancel, enviando = false }) {
  const grupos = agruparPorCategoria(Array.isArray(lote) ? lote : [lote]);
  const minData = minDataDosLotes(grupos.flatMap((g) => g.lotes));
  // D-PROD-567: abre em hoje da fazenda e não aceita dia futuro.
  const { data, setData, hoje } = useDataDoManejo();
  const [destino, setDestino] = useState("");
  const [destinoNome, setDestinoNome] = useState("");
  const [linhas, setLinhas] = useState(/** @type {Record<string, {quantidade: string, vivo: string, carcaca: string}>} */ ({}));
  const [observacoes, setObservacoes] = useState("");

  const marcados = grupos.filter((g) => linhas[g.chave]);
  const total = marcados.reduce((s, g) => s + (/^\d+$/.test(String(linhas[g.chave].quantidade ?? "")) ? Number(linhas[g.chave].quantidade) : 0), 0);
  const rendimento = rendimentoDaSaida(marcados.map((g) => linhas[g.chave]));

  const handleSubmit = (e) => {
    e.preventDefault();
    const erroData = conferirDataDoManejo(data, hoje);
    if (erroData) { notifyWarning(t("common.atencao", "Atenção"), erroData); return; }
    // D-PROD-567: o destino é obrigatório (e o nome, quando o destino pede).
    if (!destino) { notifyWarning(t("common.atencao", "Atenção"), t("livestock.escolhaODestino", "Escolha o destino")); return; }
    if (pedeNome(destino) && !destinoNome.trim()) { notifyWarning(t("common.atencao", "Atenção"), destino === "Frigorífico" ? t("livestock.informeONomeDoFrigorifico", "Informe o nome do frigorífico") : t("livestock.informeONomeDoCliente", "Informe o nome do cliente")); return; }
    // D-PROD-567 (D-PROD-538 aqui): quantidade só inteira, > 0 e até o total; nada é cortado em silêncio.
    const conferido = conferirQuantidadesMarcadas(marcados, (g) => linhas[g.chave].quantidade);
    if (conferido.erro) { notifyWarning(t("common.atencao", "Atenção"), conferido.erro); return; }
    const validas = conferido.validos.map((v) => v.grupo);
    const quantidadeDe = new Map(conferido.validos.map((v) => [v.grupo.chave, v.quantidade]));
    const comCarcacaMaior = validas.find((g) => carcacaMaiorQueVivo(linhas[g.chave]));
    if (comCarcacaMaior) { notifyWarning(t("common.atencao", "Atenção"), t("livestock.emACarcacaEMaiorQueO", "Em {{nome}}, a carcaça é maior que o peso vivo", { nome: comCarcacaMaior.nome })); return; }
    const juntas = mesmaFaixaParcial(validas, (g) => quantidadeDe.get(g.chave));
    if (juntas) { notifyWarning(t("common.atencao", "Atenção"), t("livestock.lanceEmVezesSeparadas", "Lance {{juntas}} em vezes separadas", { juntas: juntas.join(" e ") })); return; }
    if (enviando) return;
    onSubmit({
      data_abate: data,
      observacoes,
      lote_ids: idsDosGrupos(validas),
      linhas: validas.map((g) => ({
        categoria: g.categoria,
        quantidade: quantidadeDe.get(g.chave),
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
      <CardData rotulo={t("livestock.dataDaSaida", "Data da Saída")} value={data} onChange={setData} min={minData} max={hoje}>
        <div className="mk-lt__mais">
          <FL label={t("livestock.destino", "Destino")} required>
            <B1Select value={destino} onChange={(e) => setDestino(e.target.value)} className={LL_CTL}>
              <option value="">{t("livestock.escolhaODestino", "Escolha o destino")}</option>
              {DESTINOS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
            </B1Select>
          </FL>
          {pedeNome(destino) && (
            <FL label={destino === "Frigorífico" ? t("livestock.nomeDoFrigorifico", "Nome do Frigorífico") : t("livestock.nomeDoCliente", "Nome do Cliente")} required>
              <Input value={destinoNome} onChange={(e) => setDestinoNome(e.target.value.toUpperCase())} className={LL_CTL} style={{ textTransform: "uppercase" }} required />
            </FL>
          )}
        </div>
      </CardData>
      <CartaoSimples titulo={t("livestock.categorias", "Categorias")} className="mk-mv__cats" data-testid="abate-categorias">
        {grupos.map((g) => {
          const l = linhas[g.chave];
          return (
            <LinhaCategoria key={g.chave} verbo={t("livestock.saidaDe", "Saída de")} categoria={g.nome} total={g.total} marcada={!!l}
              onMarcar={(sim) => marcar(g.chave, sim)} quantidade={l?.quantidade ?? ""} onQuantidade={(v) => muda(g.chave, "quantidade", v)}>
              <div className="mk-lt__par">
                <FL label={t("livestock.vivoTotalKg", "Vivo total (kg)")}>
                  <Input type="number" inputMode="decimal" step="0.1" value={l?.vivo ?? ""} onChange={(e) => muda(g.chave, "vivo", e.target.value)} className={LL_CTL} />
                </FL>
                <FL label={t("livestock.carcacaKg", "Carcaça (kg)")}>
                  <Input type="number" inputMode="decimal" step="0.1" value={l?.carcaca ?? ""} onChange={(e) => muda(g.chave, "carcaca", e.target.value)} className={LL_CTL} />
                </FL>
              </div>
              {carcacaMaiorQueVivo(l) ? <Nota alerta testId="abate-carcaca-maior">{t("livestock.carcacaMaiorQueOPesoVivo", "Carcaça maior que o peso vivo")}</Nota> : null}
            </LinhaCategoria>
          );
        })}
        <Resumo rotulo={t("livestock.saindo", "Saindo")} testId="abate-resumo">{total} cab</Resumo>
        {rendimento !== null && <Resumo rotulo={t("livestock.rendimento", "Rendimento")} testId="abate-rendimento">{numeroNaTela(Math.round(rendimento * 10) / 10)}%</Resumo>}
      </CartaoSimples>
      <CardObservacoes value={observacoes} onChange={setObservacoes} />
      <LancLoteRodape onCancelar={onCancel} textoAcao={t("livestock.registrarSaida", "Registrar Saída")} textoEnviando={t("livestock.registrando", "Registrando…")} enviando={enviando} />
    </LancLoteForm>
  );
}

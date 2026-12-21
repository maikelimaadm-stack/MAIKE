/**
 * Cena de prova visual do modelo de formulário (D-PROD-653): um campo de cada tipo, com as peças de verdade.
 * Abrir: `npx vite --config tests/e2e/harness/vite.e2e.config.mjs` e `/?cena=formularios`.
 */
import React from "react";
import LancField from "@/components/cadastro/base1/LancField";
import B1Field from "@/components/cadastro/base1/B1Field";
import { B1DatePicker } from "@/components/cadastro/base1/MgDatePicker";
import { B1Linha, B1LinhaEscolha, B1LinhaTexto, B1LinhaValor } from "@/components/cadastro/base1/B1Linhas";
import { CardObservacoes, CartaoSimples, LinhaCategoria, LinhaChave, LinhaItem, Resumo } from "@/components/lotes/LancLotePadrao";
import { LL_CTL } from "@/components/lotes/LancamentoLoteUi";
import { Input } from "@/components/ui/input";
import ToggleSwitch from "@/components/common/ToggleSwitch";

const SETORES = [{ id: "1", rotulo: "Sede" }, { id: "2", rotulo: "Retiro do Alto" }, { id: "3", rotulo: "Confinamento" }];

export default function CenaFormularios() {
  const [f, setF] = React.useState(/** @type {Record<string, any>} */ ({ nome: "Pasto da Represa", setor: "2", area: "", dias: "30", data: "2026-12-17", dataVazia: "", chave: true, boi: "5", vaca: "12", bez: "", peso: "", lote: "2,5", obs: "" }));
  const mudar = (/** @type {string} */ c) => (/** @type {any} */ v) => setF((a) => ({ ...a, [c]: v }));
  return (
    <div className="cadastro-b1" style={{ minHeight: "100vh", background: "var(--ds-bg)" }}>
      <div className="b1l-tela" style={{ maxWidth: 640, margin: "0 auto", padding: 12 }}>
        <CartaoSimples titulo="Dados">
          <LancField label="Nome" required><Input id="c-nome" value={f.nome} onChange={(e) => mudar("nome")(e.target.value)} className={LL_CTL} /></LancField>
          <LancField label="Responsável"><Input id="c-resp" defaultValue="" className={LL_CTL} /></LancField>
          <B1LinhaEscolha rotulo="Setor" valor={f.setor} opcoes={SETORES} onEscolher={mudar("setor")} />
          <B1LinhaEscolha rotulo="Encarregado" valor="" opcoes={SETORES} onEscolher={() => {}} obrigatorio />
          <LancField label="Data de início" required><B1DatePicker value={f.data} onChange={mudar("data")} className={LL_CTL} /></LancField>
          <LancField label="Prazo previsto"><B1DatePicker value={f.dataVazia} onChange={mudar("dataVazia")} className={LL_CTL} /></LancField>
          <LancField label="Área total (ha)"><Input id="c-area" inputMode="decimal" value={f.area} onChange={(e) => mudar("area")(e.target.value)} className={LL_CTL} /></LancField>
          <LancField label="Carência (dias)"><Input id="c-dias" type="number" inputMode="numeric" value={f.dias} onChange={(e) => mudar("dias")(e.target.value)} className={LL_CTL} /></LancField>
          <LancField label="Sigla" error><Input defaultValue="" className={LL_CTL} /></LancField>
          <LinhaChave rotulo="Ativo" classeNoComputador="mk-pes__todos"><ToggleSwitch ariaLabel="Ativo" checked={f.chave} onChange={mudar("chave")} /></LinhaChave>
          <B1Field label="Código" locked><input value="PST-014" readOnly /></B1Field>
          <B1Linha rotulo="Saindo de" travado valor="Retiro do Alto · Pasto da Represa Grande" />
          <B1LinhaTexto rotulo="Capacidade" valor="120" modo="decimal" onMudar={() => {}} travado />
          <B1Linha rotulo="Total calculado"><output>1.250,00</output></B1Linha>
          <B1LinhaValor rotulo="Última pesagem" valor="12/11/2026" />
        </CartaoSimples>
        <CartaoSimples titulo="Categorias" className="mk-mv__cats">
          <LinhaCategoria verbo="Mover" categoria="BOI 25 A 36 MESES" total={60} marcada onMarcar={() => {}} quantidade={f.boi} onQuantidade={mudar("boi")} />
          <LinhaCategoria verbo="Mover" categoria="VACA" total={12} marcada onMarcar={() => {}} quantidade={f.vaca} onQuantidade={mudar("vaca")} />
          <LinhaCategoria verbo="Mover" categoria="NOVILHA" total={40} marcada onMarcar={() => {}} quantidade={f.bez} onQuantidade={mudar("bez")} />
          <LinhaCategoria verbo="Mover" categoria="BEZERRO" total={18} marcada={false} onMarcar={() => {}} quantidade="" onQuantidade={() => {}} />
          <Resumo rotulo="Movendo">17 de 130 cab</Resumo>
        </CartaoSimples>
        <CartaoSimples titulo="Pesagem e lote de produto" className="mk-mv__cats">
          <LinhaItem nome="BOI 25 A 36 MESES" sub="60 cab · atual 460 kg" unidade="kg">
            <input type="number" inputMode="decimal" step="0.1" aria-label="Peso de BOI" className="mk-mv__qtd-ed" value={f.peso} onChange={(e) => mudar("peso")(e.target.value)} />
          </LinhaItem>
          <LinhaItem nome="L-2210" sub="Vence 10/03/2027" total="12,5" totalRotulo="saldo do lote 12,5">
            <input type="text" inputMode="decimal" aria-label="Quantidade do lote" className="mk-mv__qtd-ed" value={f.lote} onChange={(e) => mudar("lote")(e.target.value)} />
          </LinhaItem>
          <LinhaItem nome="VACA" sub="12 cab" valor="410 kg" />
        </CartaoSimples>
        <CardObservacoes value={f.obs} onChange={mudar("obs")} />
      </div>
    </div>
  );
}

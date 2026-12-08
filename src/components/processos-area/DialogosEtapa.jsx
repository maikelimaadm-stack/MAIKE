import React, { useState } from "react";
import { Loader2 } from "lucide-react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import B1Field, { B1_FIELD_CTL_CLS, DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import { CampoDia } from "@/components/financeiroGestao/CamposLancamento";
import { useCelular } from "@/components/common/MobileSheet";
import { ehDiaValido, hojeNoFuso } from "@/lib/diaCivil";
import { parseDecimalPtBR } from "@/domain/numeroPtBR";
import {
  BOTAO_TOQUE,
  formatarData,
  formatarQuantidade,
  unidadeDaMedida,
} from "@/components/processos-area/opcoesProcessoArea";

export const FORMULARIO_LANCAR_ETAPA_ID = "formulario-lancar-etapa";

const BOTAO = `tb-btn ${BOTAO_TOQUE}`;
const CTL_NUMERO = `${B1_FIELD_CTL_CLS} text-center tabular-nums`;

/** Número → texto pt-BR do campo ("12,5"); sem número, "". @param {unknown} valor */
const textoDoNumero = (valor) => {
  if (valor === null || valor === undefined || valor === "") return "";
  const n = Number(valor);
  return Number.isFinite(n) ? String(n).replace(".", ",") : "";
};

/** "Etapa 2 · CALAGEM". @param {any} etapa */
const nomeDaEtapa = (etapa) => [`Etapa ${etapa?.ordem ?? ""}`.trim(), etapa?.tipo_atividade_nome].filter(Boolean).join(" · ");

/** A janela do motor: tela cheia no celular. @param {boolean} celular */
const janelaDoAparelho = (celular) =>
  celular ? { className: "b1-janela--tela-cheia", contentProps: { className: "b1-janela__camada--tela-cheia" } } : {};

/** A recusa do servidor, como ele disse (diz a etapa e quanto falta). @param {{ erro?: string|null, testId: string }} props */
function ErroDoServidor({ erro, testId }) {
  if (!erro) return null;
  return (
    <p role="alert" className="mt-2 text-[13px] text-red-800" data-testid={testId}>
      {erro}
    </p>
  );
}

/**
 * ATIVIDADES-D — "Lançar" (o apontamento do dia de uma etapa), curto e pensado para o celular; o mesmo formulário edita
 * um lançamento. Data (começa no "hoje" da fazenda), Quanto fez (com a unidade da medida; em ha, começa no que falta),
 * "Terminou a etapa?" (em ha, marcado quando a quantidade cobre o que falta, até a pessoa mexer nele) e Observação.
 * O app nunca manda a situação da etapa: o servidor decide pelo lançamento e pelo "Terminou a etapa?".
 *
 * @param {{
 *   aberto: boolean, processo: any, etapa: any, apontamento?: any, enviando?: boolean, erro?: string|null,
 *   onFechar: () => void, onConfirmar: (dados: { data: string, quantidade: number, concluiu_etapa: boolean, observacao: string|null }) => void,
 * }} props `apontamento` presente = editar.
 */
export function DialogoLancarEtapa({ aberto, processo, etapa, apontamento = null, enviando = false, erro = null, onFechar, onConfirmar }) {
  const celular = useCelular();
  const editando = Boolean(apontamento?.id);
  const medidoEm = apontamento?.medido_em ?? etapa?.medido_em;
  const emHa = medidoEm === "HA";
  const unidade = unidadeDaMedida(medidoEm);
  const falta = emHa ? Number(etapa?.falta_ha ?? NaN) : NaN;
  const temFalta = Number.isFinite(falta) && falta > 0;

  const [data, setData] = useState(() => (editando ? apontamento.data : processo?.hoje || hojeNoFuso(null)) || "");
  const [quantidade, setQuantidade] = useState(() =>
    editando ? textoDoNumero(apontamento.quantidade) : temFalta ? textoDoNumero(falta) : "",
  );
  // Em ha, "Terminou" acompanha a quantidade (cobre o que falta) até a pessoa mexer nele; ao editar, fica o gravado.
  const [terminouManual, setTerminouManual] = useState(editando);
  const [terminouEscolhido, setTerminouEscolhido] = useState(() => (editando ? apontamento.concluiu_etapa === true : false));
  const [observacao, setObservacao] = useState(() => (editando ? apontamento.observacao || "" : ""));
  const [invalidos, setInvalidos] = useState(/** @type {string[]} */ ([]));

  const numero = parseDecimalPtBR(quantidade);
  const terminouAutomatico = emHa && temFalta && numero !== null && numero >= falta - 1e-9;
  const terminou = terminouManual ? terminouEscolhido : terminouAutomatico;

  const confirmar = () => {
    if (enviando) return;
    const faltando = [];
    if (!ehDiaValido(data)) faltando.push("data");
    if (numero === null || numero <= 0) faltando.push("quantidade");
    setInvalidos(faltando);
    if (faltando.length) return;
    onConfirmar({
      data,
      quantidade: /** @type {number} */ (numero),
      concluiu_etapa: terminou,
      observacao: observacao.trim() ? observacao.trim().toUpperCase() : null,
    });
  };

  return (
    <B1Janela
      aberto={aberto}
      onFechar={onFechar}
      podeFechar={!enviando}
      titulo={editando ? "Editar lançamento" : "Lançar"}
      descricao={
        <>
          {nomeDaEtapa(etapa)} · {processo?.area_nome || "—"}
          {!editando && temFalta ? <> · falta {formatarQuantidade(falta, "HA")}</> : null}
        </>
      }
      testId="dialogo-lancar-etapa"
      {...janelaDoAparelho(celular)}
      rodape={
        <>
          <button type="button" className={BOTAO} onClick={onFechar} disabled={enviando}>
            Voltar
          </button>
          <button
            type="button"
            className={`${BOTAO} tb-btn-green`}
            disabled={enviando}
            onClick={confirmar}
            data-testid="lancar-etapa-gravar"
          >
            {enviando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
            {enviando ? "Gravando…" : editando ? "Gravar" : "Lançar"}
          </button>
        </>
      }
    >
      <form
        id={FORMULARIO_LANCAR_ETAPA_ID}
        className="b1 mg-b1-form-grid w-full min-w-0"
        data-densidade={DENSIDADE_BASE1}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          confirmar();
        }}
        data-testid="lancar-etapa-form"
      >
        <CampoDia
          label="Data"
          required
          span={6}
          value={data}
          onChange={(v) => {
            setInvalidos((p) => p.filter((c) => c !== "data"));
            setData(v);
          }}
          readOnly={enviando}
          error={invalidos.includes("data") ? "Informe a data" : null}
          testId="lancar-etapa-data"
        />
        <B1Field
          label={unidade ? `Quanto fez (${unidade})` : "Quanto fez"}
          required
          span={6}
          hasValue={Boolean(quantidade)}
          disabled={enviando}
          error={invalidos.includes("quantidade") ? "Maior que zero" : undefined}
        >
          <input
            type="text"
            inputMode="decimal"
            value={quantidade}
            onChange={(e) => {
              setInvalidos((p) => p.filter((c) => c !== "quantidade"));
              setQuantidade(e.target.value.replace(/[^\d.,]/g, ""));
            }}
            className={CTL_NUMERO}
            disabled={enviando}
            autoComplete="off"
            aria-label={unidade ? `Quanto fez (${unidade})` : "Quanto fez"}
            data-testid="lancar-etapa-quantidade"
          />
        </B1Field>
        <label className="col-span-12 flex min-h-[40px] min-w-0 items-center gap-2 text-[13px] max-lg:min-h-[44px]">
          <input
            type="checkbox"
            className="shrink-0"
            style={{ width: 20, height: 20 }}
            checked={terminou}
            disabled={enviando}
            onChange={(e) => {
              setTerminouManual(true);
              setTerminouEscolhido(e.target.checked);
            }}
            data-testid="lancar-etapa-terminou"
          />
          <span className="min-w-0">Terminou a etapa?</span>
        </label>
        <B1Field label="Observação" span={12} hasValue={Boolean(observacao.trim())} disabled={enviando}>
          <textarea
            value={observacao}
            onChange={(e) => setObservacao(e.target.value.toUpperCase())}
            maxLength={2000}
            rows={2}
            className={`${B1_FIELD_CTL_CLS} uppercase min-h-[3rem] resize-y`}
            disabled={enviando}
            aria-label="Observação"
            data-testid="lancar-etapa-observacao"
          />
        </B1Field>
      </form>
      <ErroDoServidor erro={erro} testId="lancar-etapa-erro" />
    </B1Janela>
  );
}

/**
 * ATIVIDADES-D — pular uma etapa: pede o motivo (obrigatório), como o cancelamento do processo.
 * @param {{ aberto: boolean, processo: any, etapa: any, enviando?: boolean, erro?: string|null, onFechar: () => void, onConfirmar: (motivo: string) => void }} props
 */
export function DialogoPularEtapa({ aberto, processo, etapa, enviando = false, erro = null, onFechar, onConfirmar }) {
  const [motivo, setMotivo] = useState("");
  const [tentou, setTentou] = useState(false);
  const motivoLimpo = motivo.trim();
  const semMotivo = motivoLimpo.length === 0;

  const confirmar = () => {
    setTentou(true);
    if (semMotivo || enviando) return;
    onConfirmar(motivoLimpo.toUpperCase());
  };

  return (
    <B1Janela
      aberto={aberto}
      onFechar={onFechar}
      podeFechar={!enviando}
      titulo="Pular etapa"
      descricao={
        <>
          {nomeDaEtapa(etapa)} · {processo?.area_nome || "—"}. A etapa pulada não conta como feita; dá para desfazer o pulo
          depois.
        </>
      }
      testId="dialogo-pular-etapa"
      rodape={
        <>
          <button type="button" className={BOTAO} onClick={onFechar} disabled={enviando}>
            Voltar
          </button>
          <button
            type="button"
            className={`${BOTAO} tb-btn-green`}
            disabled={enviando}
            onClick={confirmar}
            data-testid="pular-etapa-confirmar"
          >
            {enviando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
            {enviando ? "Gravando…" : "Pular etapa"}
          </button>
        </>
      }
    >
      <label className="b1-janela__rotulo">
        Motivo (obrigatório)
        <textarea
          className="b1-janela__ctl uppercase"
          value={motivo}
          maxLength={2000}
          onChange={(e) => setMotivo(e.target.value)}
          aria-label="Motivo do pulo"
          data-testid="pular-etapa-motivo"
          disabled={enviando}
        />
      </label>
      {tentou && semMotivo ? (
        <p className="text-[12px] text-red-700" role="alert" data-testid="pular-etapa-motivo-erro">
          Informe o motivo do pulo.
        </p>
      ) : null}
      <ErroDoServidor erro={erro} testId="pular-etapa-erro" />
    </B1Janela>
  );
}

/**
 * ATIVIDADES-D — confirmação simples (reabrir a etapa, desfazer o pulo, excluir um lançamento).
 * @param {{
 *   aberto: boolean, titulo: string, texto: React.ReactNode, rotuloConfirmar: string, perigo?: boolean,
 *   enviando?: boolean, erro?: string|null, onFechar: () => void, onConfirmar: () => void,
 * }} props
 */
export function DialogoConfirmarEtapa({
  aberto,
  titulo,
  texto,
  rotuloConfirmar,
  perigo = false,
  enviando = false,
  erro = null,
  onFechar,
  onConfirmar,
}) {
  return (
    <B1Janela
      aberto={aberto}
      onFechar={onFechar}
      podeFechar={!enviando}
      titulo={titulo}
      descricao={texto}
      testId="dialogo-confirmar-etapa"
      rodape={
        <>
          <button type="button" className={BOTAO} onClick={onFechar} disabled={enviando}>
            Voltar
          </button>
          <button
            type="button"
            className={`${BOTAO} ${perigo ? "tb-btn-red" : "tb-btn-green"}`}
            disabled={enviando}
            onClick={onConfirmar}
            data-testid="confirmar-etapa-confirmar"
          >
            {enviando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
            {enviando ? "Gravando…" : rotuloConfirmar}
          </button>
        </>
      }
    >
      <ErroDoServidor erro={erro} testId="confirmar-etapa-erro" />
    </B1Janela>
  );
}

/** Texto do lançamento na confirmação de exclusão ("10/01/2027 · 20 ha"). @param {any} apontamento @param {any} etapa */
export const resumoDoApontamento = (apontamento, etapa) =>
  [formatarData(apontamento?.data), formatarQuantidade(apontamento?.quantidade, apontamento?.medido_em ?? etapa?.medido_em)]
    .filter(Boolean)
    .join(" · ");

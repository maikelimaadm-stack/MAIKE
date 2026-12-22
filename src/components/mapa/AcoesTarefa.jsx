import React, { useEffect, useRef, useState } from "react";
import { Camera, Check, CircleX, Loader2, Pause, Play, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { LancLoteDialogo, LancLoteForm, LancLoteRodape, LL_CTL } from "@/components/lotes/LancamentoLoteUi";
import LancField from "@/components/cadastro/base1/LancField";
import VisualizadorDeFotos from "@/components/tarefas/VisualizadorDeFotos";
import { acoesPossiveis, exigenciaDaAcao, normalizarStatus, rotuloDaAcao } from "@/lib/tarefas/regrasDaTarefa";
import { podeAgirNaTarefa } from "@/lib/tarefas/permissoesDaTarefa";
import { executarAcaoTarefa, mensagemDoErroDaTarefa } from "@/services/tarefasAcoesService";
import { reduzirFoto } from "@/lib/imagens/reduzirFoto";
import { avisoDeFotosDemais, conferirFotoEscolhida, fotosCabemNaTarefa } from "@/lib/imagens/fotosDaTarefa";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { t } from "@/lib/i18n";

/*
 * D-PROD-398 (Fatia 3) — os botões que mudam o estado da tarefa (no lugar do "Registrar evento"/"Concluir" antigos,
 * que mandavam `status` no PATCH). Um botão grande para a ação principal (Iniciar, Retomar, Concluir, Reabrir), os
 * outros ao lado (Pausar) e o "Cancelar tarefa" discreto embaixo. Só aparece para quem pode agir na tarefa (quem
 * gerencia ou um dos responsáveis).
 *
 * Iniciar e Retomar vão com um toque. As que pedem texto abrem uma janela curta:
 *   Pausar  → "Por que parou? (opcional)"
 *   Concluir → "O que foi feito?" (obrigatório) + fotos (conferidas e reduzidas como no formulário da tarefa)
 *   Reabrir / Cancelar → "Motivo" (obrigatório)
 * Com internet: "Feito". Sem internet a ação fica guardada no aparelho e a tela já mostra o estado novo.
 */

/** A ação que vira o botão grande, na ordem de preferência. */
const PRINCIPAIS = ["iniciar", "retomar", "concluir", "reabrir"];

const ICONE_DA_ACAO = { iniciar: Play, pausar: Pause, retomar: Play, concluir: Check, reabrir: RotateCcw, cancelar: CircleX };

/** Título da janela e o que ela pergunta, por ação. */
const JANELA = {
  pausar: { get titulo() { return t("activities.pausarTarefa", "Pausar tarefa"); }, get pergunta() { return t("activities.porQueParouOpcional", "Por que parou? (opcional)"); }, exemplo: "Ex.: faltou arame" },
  concluir: { get titulo() { return t("activities.concluirTarefa", "Concluir tarefa"); }, get pergunta() { return t("activities.oQueFoiFeito", "O que foi feito?"); }, get exemplo() { return t("activities.exTroquei3LancesDeArame", "Ex.: troquei 3 lances de arame"); } },
  reabrir: { get titulo() { return t("activities.reabrirTarefa", "Reabrir tarefa"); }, get pergunta() { return t("activities.motivo", "Motivo"); }, get exemplo() { return t("activities.exACercaCaiuDeNovo", "Ex.: a cerca caiu de novo"); } },
  cancelar: { get titulo() { return t("activities.cancelarTarefa", "Cancelar tarefa"); }, get pergunta() { return t("activities.motivo", "Motivo"); }, get exemplo() { return t("activities.exNaoPrecisaMais", "Ex.: não precisa mais"); } },
};

/**
 * O texto da recusa para a pessoa: a mensagem do servidor (ou da conferência no aparelho) que a API das tarefas
 * entrega (`mensagemDoErroDaTarefa`); sem ela, a mensagem pública de sempre.
 * @param {any} erro @param {string} reserva
 * @returns {string}
 */
export const mensagemDaRecusa = (erro, reserva) => {
  try {
    const texto = mensagemDoErroDaTarefa(erro);
    if (typeof texto === "string" && texto.trim()) return texto;
  } catch {
    /* usa a de sempre */
  }
  return getApiErrorMessage(erro, reserva);
};

/** @param {Blob} f */
const urlDaPrevia = (f) => (typeof URL !== "undefined" && typeof URL.createObjectURL === "function" ? URL.createObjectURL(f) : "");
/** @param {string} u */
const soltarPrevia = (u) => {
  if (u && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(u);
};

/**
 * @param {{
 *   tarefa: any,
 *   acesso: any,
 *   onFeito?: (tarefa: any, estado: 'enviado'|'aguardando', acao: string) => void,
 *   pedidoDeCancelar?: number,
 * }} props
 *   `acesso`: o `useAcessoATarefas()` de quem monta a tela.
 *   `onFeito`: a tarefa como ficou (do servidor ou a cópia do aparelho) — quem monta atualiza a tela e as listas.
 *   `pedidoDeCancelar`: D-PROD-419 — cada número novo (> 0) abre a janela "Cancelar tarefa" (o aviso de "não pode ser
 *   apagada, só cancelada" do detalhe oferece o botão ali mesmo).
 */
export default function AcoesTarefa({ tarefa, acesso, onFeito, pedidoDeCancelar = 0 }) {
  const [aberta, setAberta] = useState(/** @type {string | null} */ (null));
  const [texto, setTexto] = useState("");
  const [fotos, setFotos] = useState(/** @type {Blob[]} */ ([]));
  const [previas, setPrevias] = useState(/** @type {string[]} */ ([]));
  const [fotoAberta, setFotoAberta] = useState(/** @type {number | null} */ (null));
  const [enviando, setEnviando] = useState(/** @type {string | null} */ (null));
  const [faltaTexto, setFaltaTexto] = useState(false);
  const entradaFoto = useRef(/** @type {HTMLInputElement | null} */ (null));
  const previasRef = useRef(previas);
  previasRef.current = previas;
  useEffect(() => () => previasRef.current.forEach(soltarPrevia), []);
  // D-PROD-419: o detalhe pediu "Cancelar tarefa" (do aviso de que ela não pode ser apagada).
  useEffect(() => {
    if (!pedidoDeCancelar || !tarefa || !podeAgirNaTarefa(tarefa, acesso)) return;
    if (!acoesPossiveis(normalizarStatus(tarefa.status)).includes("cancelar")) return;
    previasRef.current.forEach(soltarPrevia);
    setTexto("");
    setFotos([]);
    setPrevias([]);
    setFaltaTexto(false);
    setAberta("cancelar");
    // Só o pedido novo abre a janela; mudar a tarefa ou o acesso não reabre.
  }, [pedidoDeCancelar]);

  if (!tarefa || !podeAgirNaTarefa(tarefa, acesso)) return null;
  const acoes = acoesPossiveis(normalizarStatus(tarefa.status)) || [];
  if (!acoes.length) return null;

  const principal = PRINCIPAIS.find((a) => acoes.includes(a)) || null;
  const outras = acoes.filter((a) => a !== principal && a !== "cancelar");
  const podeCancelar = acoes.includes("cancelar");
  const ocupado = enviando != null;

  const limparJanela = () => {
    previas.forEach(soltarPrevia);
    setTexto("");
    setFotos([]);
    setPrevias([]);
    setFaltaTexto(false);
  };

  const fecharJanela = () => {
    if (ocupado) return;
    setAberta(null);
    limparJanela();
  };

  /**
   * Manda a ação (com internet vai direto; sem internet fica guardada).
   * @param {string} acao @param {{ motivo?: string, observacao?: string, fotos_adicionar?: Blob[] }} [extra]
   */
  const executar = async (acao, extra = {}) => {
    if (ocupado) return false;
    setEnviando(acao);
    try {
      const resposta = await executarAcaoTarefa(tarefa, { acao, ...extra });
      const estado = resposta?.estado === "aguardando" ? "aguardando" : "enviado";
      toast.success(estado === "aguardando" ? t("activities.salvoNoAparelhoEnviaQuandoTiverInternet", "Salvo no aparelho, envia quando tiver internet") : t("activities.feito", "Feito"));
      onFeito?.(resposta?.tarefa ?? tarefa, estado, acao);
      return true;
    } catch (erro) {
      toast.error(mensagemDaRecusa(erro, t("activities.naoDeuCertoTenteDeNovo", "Não deu certo. Tente de novo.")));
      return false;
    } finally {
      setEnviando(null);
    }
  };

  /** @param {string} acao */
  const tocar = (acao) => {
    const exigencia = exigenciaDaAcao(acao) || { campo: null, obrigatorio: false };
    if (!exigencia.campo) {
      executar(acao);
      return;
    }
    limparJanela();
    setAberta(acao);
  };

  const exigenciaAberta = aberta ? exigenciaDaAcao(aberta) || { campo: null, obrigatorio: false } : null;

  const confirmar = async () => {
    if (!aberta || !exigenciaAberta || ocupado) return;
    const limpo = texto.trim();
    if (exigenciaAberta.obrigatorio && !limpo) {
      setFaltaTexto(true);
      return;
    }
    /** @type {{ motivo?: string, observacao?: string, fotos_adicionar?: Blob[] }} */
    const extra = {};
    if (limpo && exigenciaAberta.campo === "observacao") extra.observacao = limpo;
    if (limpo && exigenciaAberta.campo === "motivo") extra.motivo = limpo;
    // As fotos vão como arquivo (etapa 1b do SQLite): guardadas assim sem internet; só o envio as passa para `data:`.
    if (aberta === "concluir" && fotos.length) extra.fotos_adicionar = [...fotos];
    const ok = await executar(aberta, extra);
    if (ok) {
      setAberta(null);
      limparJanela();
    }
  };

  /** Fotos da conclusão: conferidas e reduzidas na hora, como no formulário da tarefa (D-PROD-338). */
  const escolherFotos = async (/** @type {React.ChangeEvent<HTMLInputElement>} */ e) => {
    const escolhidas = Array.from(e.target.files || []);
    e.target.value = "";
    if (!escolhidas.length) return;
    /** @type {Blob[]} */
    const aceitas = [];
    for (const arquivo of escolhidas) {
      const conferida = conferirFotoEscolhida(arquivo);
      if (conferida.ok === false) {
        toast.error(conferida.motivo);
        continue;
      }
      const reduzida = await reduzirFoto(conferida.arquivo);
      const cabe = fotosCabemNaTarefa({ salvas: tarefa.fotos || [], novas: [...fotos, ...aceitas, reduzida] });
      if (!cabe.cabe) {
        toast.error(avisoDeFotosDemais(cabe.total));
        break;
      }
      aceitas.push(reduzida);
    }
    if (!aceitas.length) return;
    setFotos((antes) => [...antes, ...aceitas]);
    setPrevias((antes) => [...antes, ...aceitas.map(urlDaPrevia)]);
  };

  /** @param {number} i */
  const tirarFoto = (i) => {
    soltarPrevia(previas[i]);
    setFotos((antes) => antes.filter((_, j) => j !== i));
    setPrevias((antes) => antes.filter((_, j) => j !== i));
  };

  /** @param {string} acao @param {boolean} grande */
  const botao = (acao, grande) => {
    const Icone = ICONE_DA_ACAO[acao] || Check;
    const rotulo = rotuloDaAcao(acao);
    return (
      <Button
        key={acao}
        type="button"
        variant={grande ? "default" : "outline"}
        disabled={ocupado}
        aria-busy={enviando === acao || undefined}
        onClick={() => tocar(acao)}
        className={
          grande
            ? "h-14 flex-1 rounded-[var(--ds-r-pill)] text-lg font-bold [&_svg]:size-6"
            : "h-14 min-w-[7.5rem] rounded-[var(--ds-r-pill)] text-base font-semibold text-[var(--ds-texto)] [&_svg]:size-5"
        }
      >
        {enviando === acao ? <Loader2 className="animate-spin" aria-hidden /> : <Icone aria-hidden />}
        <span>{rotulo}</span>
      </Button>
    );
  };

  const janela = aberta ? JANELA[aberta] || { titulo: rotuloDaAcao(aberta), pergunta: t("activities.motivo", "Motivo"), exemplo: "" } : null;
  const rotuloConfirmar = aberta === "cancelar" ? t("activities.cancelarTarefa", "Cancelar tarefa") : aberta ? rotuloDaAcao(aberta) : "";

  return (
    <>
      {/* A regra de quem pode é a do servidor (responsável ou quem gerencia), fora da leitura do texto do botão. */}
      <div className="flex flex-col gap-1 border-t border-[var(--ds-borda)] bg-[var(--ds-superficie)] px-3 pb-1 pt-2" role="group" aria-label={t("activities.andamentoDaTarefa", "Andamento da tarefa")} data-permissao-explicita="" data-mk-acoes-tarefa="">
        {principal || outras.length ? (
          <div className="flex items-stretch gap-2">
            {principal ? botao(principal, true) : null}
            {outras.map((a) => botao(a, !principal))}
          </div>
        ) : null}
        {podeCancelar ? (
          <button
            type="button"
            onClick={() => tocar("cancelar")}
            disabled={ocupado}
            className="self-center px-3 py-1.5 text-sm text-[var(--ds-texto-2)] underline underline-offset-2 disabled:opacity-50"
          >
            {t("activities.cancelarTarefa", "Cancelar tarefa")}
          </button>
        ) : null}
      </div>

      <LancLoteDialogo open={Boolean(aberta)} onOpenChange={(v) => (v ? null : fecharJanela())} titulo={janela?.titulo || ""} lotes={[{ nome: tarefa.titulo }]}>
        {aberta ? (
          <LancLoteForm
            onSubmit={(e) => {
              e.preventDefault();
              confirmar();
            }}
          >
            <div className="flex flex-col gap-3" data-permissao-explicita="">
              <LancField label={janela?.pergunta || t("activities.motivo", "Motivo")} required={Boolean(exigenciaAberta?.obrigatorio)}>
                <textarea
                  value={texto}
                  onChange={(e) => {
                    setTexto(e.target.value);
                    if (faltaTexto && e.target.value.trim()) setFaltaTexto(false);
                  }}
                  rows={3}
                  aria-invalid={faltaTexto || undefined}
                  placeholder={janela?.exemplo}
                  className={LL_CTL}
                />
              </LancField>
              {faltaTexto ? (
                <p role="alert" className="text-sm font-medium text-[var(--ds-erro)]">
                  {aberta === "concluir" ? t("activities.escrevaOQueFoiFeito", "Escreva o que foi feito.") : t("activities.escrevaOMotivo", "Escreva o motivo.")}
                </p>
              ) : null}

              {aberta === "concluir" ? (
                <div className="flex flex-col gap-2">
                  <input ref={entradaFoto} type="file" accept="image/*" multiple className="hidden" onChange={escolherFotos} aria-label={t("activities.escolherFoto", "Escolher foto")} />
                  <Button type="button" variant="outline" disabled={ocupado} onClick={() => entradaFoto.current?.click()} className="h-12 rounded-[var(--ds-r-campo)] border border-[var(--ds-borda)] text-base font-semibold [&_svg]:size-5">
                    <Camera aria-hidden />
                    <span>{t("activities.foto", "Foto")}</span>
                  </Button>
                  {previas.length ? (
                    <div className="grid grid-cols-4 gap-2">
                      {previas.map((url, i) => (
                        <div key={`${i}-${url}`} className="relative aspect-square">
                          <button type="button" onClick={() => setFotoAberta(i)} aria-label={t("activities.abrirFoto", "Abrir foto {{i}}", { i: i + 1 })} className="h-full w-full overflow-hidden rounded-[var(--ds-r-campo)] border border-[var(--ds-borda)] bg-[var(--ds-superficie-2)]">
                            {url ? <img src={url} alt={t("activities.fotoNova", "Foto nova {{i}}", { i: i + 1 })} className="h-full w-full object-cover" /> : null}
                          </button>
                          <button
                            type="button"
                            onClick={() => tirarFoto(i)}
                            aria-label={t("activities.tirarAFoto", "Tirar a foto {{i}}", { i: i + 1 })}
                            className="absolute -right-1.5 -top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-[var(--ds-erro)] text-[var(--ds-superficie)] shadow-[var(--ds-s1)]"
                          >
                            <X className="h-4 w-4" aria-hidden />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              <Button
                type="submit"
                disabled={ocupado}
                className={
                  aberta === "cancelar"
                    ? "ds-botao--perigo h-14 rounded-[var(--ds-r-pill)] text-lg font-bold [&_svg]:size-6"
                    : "h-14 rounded-[var(--ds-r-pill)] text-lg font-bold [&_svg]:size-6"
                }
              >
                {ocupado ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />}
                <span>{rotuloConfirmar}</span>
              </Button>
            </div>
            <LancLoteRodape onCancelar={fecharJanela} cancelarDesabilitado={ocupado} textoAcao={rotuloConfirmar} textoEnviando={t("activities.enviando", "Enviando...")} enviando={ocupado} tom={aberta === "cancelar" ? "ambar" : "verde"} />
          </LancLoteForm>
        ) : null}
      </LancLoteDialogo>
      <VisualizadorDeFotos fotos={previas.filter(Boolean)} indice={fotoAberta} onMudar={setFotoAberta} onFechar={() => setFotoAberta(null)} />
    </>
  );
}

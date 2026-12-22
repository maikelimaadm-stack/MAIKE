import React, { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import {
  Dialog as DialogUi,
  DialogContent as DialogContentUi,
  DialogDescription as DialogDescriptionUi,
  DialogHeader as DialogHeaderUi,
  DialogTitle as DialogTitleUi,
} from "@/components/ui/dialog";
import { createPageUrl } from "@/utils";
import { formatarDia } from "@/lib/diaCivil";
import { notifySuccess, notifyWarning } from "@/lib/maikeNotify";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { useCacheDoMapa } from "@/hooks/useForragemDaFazenda";
import { invalidarCachesDoMapa } from "@/components/mapa/invalidarCachesMapa";
import {
  DIAS_LEMBRETE_SITUACAO,
  ROTULO_SITUACAO_CAPIM,
  SITUACOES_CAPIM,
  marcacoesDasEstacoes,
  passosParaConfirmar,
  passosParaMarcar,
  resumoDaSituacao,
} from "@/domain/pastagem/situacaoDoCapim";
import { executarPassosDaSituacao } from "@/services/situacaoCapimService";
import MobileSheet, { useCelular } from "@/components/common/MobileSheet";
import { B1Apoio, B1LinhaAcao, B1LinhaAviso, B1LinhaEscolha, B1LinhasGrupo, B1LinhasTela } from "@/components/cadastro/base1/B1Linhas";
import { t } from "@/lib/i18n";

/** @type {React.ComponentType<any>} */ const Dialog = DialogUi;
/** @type {React.ComponentType<any>} */ const DialogContent = DialogContentUi;
/** @type {React.ComponentType<any>} */ const DialogDescription = DialogDescriptionUi;
/** @type {React.ComponentType<any>} */ const DialogHeader = DialogHeaderUi;
/** @type {React.ComponentType<any>} */ const DialogTitle = DialogTitleUi;

/** A cor de cada situação (o ponto do botão e o botão escolhido). */
export const COR_SITUACAO_CAPIM = Object.freeze({ AGUAS: "#16a34a", TRANSICAO: "#ca8a04", SECA: "#b45309" });

/** Sem permissão de gravar em Estações (o padrão). */
const SEM_PERMISSAO = Object.freeze({ criar: false, editar: false });

/**
 * Os passos pedem uma ação que a pessoa não tem? (ATUALIZAR = editar a estação de antes; CRIAR = a nova.)
 * @param {import('@/domain/pastagem/situacaoDoCapim').PassoDaMarcacao[]} passos
 * @param {{ criar?: boolean, editar?: boolean }|null|undefined} pode
 */
export const faltaPermissaoNosPassos = (passos, pode) =>
  (Array.isArray(passos) ? passos : []).some((p) => (p.acao === "CRIAR" ? pode?.criar !== true : pode?.editar !== true));

/** @param {unknown} s @returns {string} */
const rotuloDe = (s) => ROTULO_SITUACAO_CAPIM[/** @type {"AGUAS"|"TRANSICAO"|"SECA"} */ (s)] ?? "";

/**
 * D-PROD-490 — a situação do capim da fazenda (verde, mais ou menos ou seco), marcada no mapa. Substitui o calendário
 * do ano: a capacidade usa o crescimento do cadastro da cultura para a situação marcada, até a fazenda marcar outra.
 * Cada marcação é uma estação do cadastro de Estações (o histórico). Passou de 30 dias sem mudar nem confirmar, o botão
 * pede para confirmar. Gravar precisa de internet; a leitura vem da cópia do mapa (também sem internet).
 *
 * Permissão: gravar é escrever no cadastro de Estações, e o servidor exige a ação da tela `pec-estacoes` em cada
 * passo (criar: "novo" ou "salvar"; terminar ou confirmar a de antes: "editar" ou "salvar"). `pode` traz essas duas,
 * calculadas por quem monta com a mesma regra; o que a pessoa não pode gravar fica desligado (padrão: nada). A
 * situação marcada continua visível para todos.
 * @param {{ empresaId: string|null, hoje: string|null, ligado?: boolean, pode?: { criar?: boolean, editar?: boolean } }} props
 */
export default function SituacaoDoCapim({ empresaId, hoje, ligado = true, pode = SEM_PERMISSAO }) {
  const queryClient = useQueryClient();
  const { data: estacoesLidas = [] } = useCacheDoMapa("estacoes", empresaId, Boolean(empresaId) && ligado);
  const estacoes = useMemo(() => (Array.isArray(estacoesLidas) ? estacoesLidas : []), [estacoesLidas]);
  const resumo = useMemo(() => (hoje ? resumoDaSituacao(marcacoesDasEstacoes(estacoes), hoje) : null), [estacoes, hoje]);
  const [aberto, setAberto] = useState(false);
  const [gravando, setGravando] = useState(false);
  const celular = useCelular();
  const navegar = useNavigate();

  if (!empresaId || !hoje || !resumo) return null;
  const rotuloAtual = rotuloDe(resumo.situacao);
  const pedeConfirmacao = Boolean(resumo.situacao) && resumo.lembrar;

  /**
   * @param {import('@/domain/pastagem/situacaoDoCapim').PassoDaMarcacao[]} passos
   * @param {string} mensagem
   */
  const aplicar = async (passos, mensagem) => {
    if (!passos.length) {
      notifySuccess(t("common.situacaoDoCapim", "Situação do capim"), mensagem);
      setAberto(false);
      return;
    }
    if (faltaPermissaoNosPassos(passos, pode)) {
      notifyWarning(t("maps.semPermissao", "Sem permissão"), t("maps.paraMarcarASituacaoDoCapimE", "Para marcar a situação do capim, é preciso poder gravar em Estações."));
      return;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      notifyWarning(t("common.semInternet", "Sem internet"), t("maps.paraMarcarASituacaoDoCapimConecte", "Para marcar a situação do capim, conecte o aparelho à internet."));
      return;
    }
    setGravando(true);
    try {
      await executarPassosDaSituacao(passos, { empresaId, estacoes });
      notifySuccess(t("common.situacaoDoCapim", "Situação do capim"), mensagem);
      setAberto(false);
    } catch (erro) {
      notifyWarning(t("common.atencao", "Atenção"), getApiErrorMessage(erro, t("maps.naoFoiPossivelMarcarASituacaoDo", "Não foi possível marcar a situação do capim.")));
    } finally {
      setGravando(false);
      // A lista do mapa e a tela de Estações voltam ao servidor (também depois de um erro: a cópia podia estar velha).
      invalidarCachesDoMapa(queryClient, ["estacoes"]);
    }
  };

  /** @param {string} situacao */
  const marcar = (situacao) =>
    aplicar(passosParaMarcar({ estacoes, situacao, hoje }), `Capim marcado como ${rotuloDe(situacao).toLowerCase()}.`);
  const confirmar = () =>
    aplicar(passosParaConfirmar({ estacoes, hoje }), t("maps.oCapimContinua", "O capim continua {{situacao}}.", { situacao: rotuloAtual.toLowerCase() }));
  /** @param {string} situacao */
  const semPermissaoPara = (situacao) => faltaPermissaoNosPassos(passosParaMarcar({ estacoes, situacao, hoje }), pode);
  const semPermissaoConfirmar = faltaPermissaoNosPassos(passosParaConfirmar({ estacoes, hoje }), pode);
  const algumaSemPermissao = SITUACOES_CAPIM.some(semPermissaoPara) || (Boolean(resumo.situacao) && semPermissaoConfirmar);

  return (
    <>
      <button
        type="button"
        data-testid="situacao-capim"
        data-situacao={resumo.situacao ?? ""}
        data-lembrar={resumo.lembrar ? "sim" : "nao"}
        className={`w-full flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-t border-[var(--ds-linha)] text-left ${
          resumo.lembrar ? "bg-[var(--ds-aviso-fundo)] text-[var(--ds-aviso-texto)]" : "text-[var(--ds-texto)]"
        }`}
        title={t("maps.marcarASituacaoDoCapimVerdeMais", "Marcar a situação do capim (verde, mais ou menos ou seco)")}
        onClick={() => setAberto(true)}
      >
        <span
          aria-hidden
          className="inline-block w-2.5 h-2.5 rounded-full flex-shrink-0"
          style={{ backgroundColor: COR_SITUACAO_CAPIM[/** @type {"AGUAS"|"TRANSICAO"|"SECA"} */ (resumo.situacao)] ?? "#94a3b8" }}
        />
        <span className="leading-tight">
          {resumo.situacao ? t("maps.capim", "Capim {{rotuloAtual}}", { rotuloAtual: rotuloAtual.toLowerCase() }) : t("maps.marcarSituacaoDoCapim", "Marcar situação do capim")}
          {pedeConfirmacao ? t("maps.confirme", " · confirme") : ""}
        </span>
      </button>

      {celular ? (
        // MODELO BASE1 DO CELULAR (D-PROD-593): a folha do celular com as peças do modelo. A situação é a linha de
        // escolha (nunca botões lado a lado); escolher marca na hora, como o toque no botão de antes. "Continua" e o
        // histórico são linhas de ação.
        <MobileSheet open={aberto} onClose={() => (gravando ? null : setAberto(false))} label={t("common.situacaoDoCapim", "Situação do capim")} title={t("common.situacaoDoCapim", "Situação do capim")}>
          <B1LinhasTela data-testid="situacao-capim-janela">
            <B1Apoio>
              {t("maps.comoEstaOCapimDaFazendaHoje", "Como está o capim da fazenda hoje? A capacidade dos pastos usa o crescimento do cadastro da cultura para a situação marcada, até você marcar outra.")}
            </B1Apoio>
            <B1LinhasGrupo titulo={t("maps.capimDaFazenda", "Capim da fazenda")}>
              <B1LinhaEscolha
                rotulo={t("common.situacao", "Situação")}
                valor={resumo.situacao ?? ""}
                opcoes={SITUACOES_CAPIM.map((s) => ({ id: s, rotulo: rotuloDe(s), desativada: semPermissaoPara(s) }))}
                onEscolher={(s) => {
                  if (s !== resumo.situacao) marcar(s);
                }}
                obrigatorio
                semPesquisa
                travado={gravando || SITUACOES_CAPIM.every(semPermissaoPara)}
                testId="situacao-capim-escolha"
              />
              {resumo.situacao ? (
                <B1LinhaAcao rotulo={t("maps.continua", "Continua {{rotuloAtual}}", { rotuloAtual: rotuloAtual.toLowerCase() })} aoTocar={confirmar} desabilitado={gravando || semPermissaoConfirmar} semIcone testId="situacao-capim-continua" />
              ) : null}
              <B1LinhaAcao
                rotulo={t("maps.verOHistoricoEmEstacoes", "Ver o histórico em Estações")}
                aoTocar={() => {
                  setAberto(false);
                  navegar(createPageUrl("Estacoes"));
                }}
                semIcone
                testId="situacao-capim-historico"
              />
            </B1LinhasGrupo>
            <B1Apoio testId="situacao-capim-atual">
              {resumo.situacao
                ? (resumo.confirmadaAte && resumo.confirmadaAte !== resumo.desde ? t("maps.marcadoDesdeConfirmadoEm", "Marcado: {{rotuloAtual}} desde {{desde}}, confirmado em {{confirmadaAte}}.", { rotuloAtual: rotuloAtual.toLowerCase(), desde: formatarDia(resumo.desde), confirmadaAte: formatarDia(resumo.confirmadaAte) }) : t("maps.marcadoDesde", "Marcado: {{rotuloAtual}} desde {{desde}}.", { rotuloAtual: rotuloAtual.toLowerCase(), desde: formatarDia(resumo.desde) }))
                : t("maps.nenhumaSituacaoMarcadaAindaSemElaA", "Nenhuma situação marcada ainda: sem ela, a capacidade estimada não aparece.")}
            </B1Apoio>
            {pedeConfirmacao ? (
              <B1LinhaAviso>{t("maps.fazDiasSemConfirmarOAppPergunta", "Faz {{dias}} dias sem confirmar (o app pergunta a cada {{DIAS_LEMBRETE_SITUACAO}}). O capim continua {{rotuloAtual}}?", { dias: resumo.dias, DIAS_LEMBRETE_SITUACAO, rotuloAtual: rotuloAtual.toLowerCase() })}</B1LinhaAviso>
            ) : null}
            {algumaSemPermissao ? (
              <B1Apoio testId="situacao-capim-sem-permissao">{t("maps.voceSoPodeVerASituacaoMarcar", "Você só pode ver a situação: marcar ou confirmar precisa da permissão de gravar em Estações.")}</B1Apoio>
            ) : null}
          </B1LinhasTela>
        </MobileSheet>
      ) : (
      <Dialog open={aberto} onOpenChange={(/** @type {boolean} */ v) => (gravando ? null : setAberto(v))}>
        <DialogContent data-testid="situacao-capim-janela" className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("common.situacaoDoCapim", "Situação do capim")}</DialogTitle>
            <DialogDescription>
              {t("maps.comoEstaOCapimDaFazendaHoje", "Como está o capim da fazenda hoje? A capacidade dos pastos usa o crescimento do cadastro da cultura para a situação marcada, até você marcar outra.")}
            </DialogDescription>
          </DialogHeader>

          <p className="text-sm text-[var(--ds-texto-2)]" data-testid="situacao-capim-atual">
            {resumo.situacao
              ? (resumo.confirmadaAte && resumo.confirmadaAte !== resumo.desde ? t("maps.marcadoDesdeConfirmadoEm", "Marcado: {{rotuloAtual}} desde {{desde}}, confirmado em {{confirmadaAte}}.", { rotuloAtual: rotuloAtual.toLowerCase(), desde: formatarDia(resumo.desde), confirmadaAte: formatarDia(resumo.confirmadaAte) }) : t("maps.marcadoDesde", "Marcado: {{rotuloAtual}} desde {{desde}}.", { rotuloAtual: rotuloAtual.toLowerCase(), desde: formatarDia(resumo.desde) }))
              : t("maps.nenhumaSituacaoMarcadaAindaSemElaA", "Nenhuma situação marcada ainda: sem ela, a capacidade estimada não aparece.")}
          </p>
          {pedeConfirmacao ? (
            <p className="text-sm text-[var(--ds-aviso-texto)] bg-[var(--ds-aviso-fundo)] rounded-[var(--ds-r-campo)] px-3 py-2" data-testid="situacao-capim-lembrete">
              {t("maps.fazDiasSemConfirmarOAppPergunta", "Faz {{dias}} dias sem confirmar (o app pergunta a cada {{DIAS_LEMBRETE_SITUACAO}}). O capim continua {{rotuloAtual}}?", { dias: resumo.dias, DIAS_LEMBRETE_SITUACAO, rotuloAtual: rotuloAtual.toLowerCase() })}
            </p>
          ) : null}

          {algumaSemPermissao ? (
            <p className="text-sm text-[var(--ds-texto-2)]" data-testid="situacao-capim-sem-permissao">
              {t("maps.voceSoPodeVerASituacaoMarcar", "Você só pode ver a situação: marcar ou confirmar precisa da permissão de gravar em Estações.")}
            </p>
          ) : null}

          <div className="grid grid-cols-3 gap-2" role="group" aria-label={t("common.situacaoDoCapim", "Situação do capim")}>
            {SITUACOES_CAPIM.map((s) => {
              const escolhida = resumo.situacao === s;
              const cor = COR_SITUACAO_CAPIM[/** @type {"AGUAS"|"TRANSICAO"|"SECA"} */ (s)];
              return (
                <button
                  key={s}
                  type="button"
                  data-testid={`situacao-capim-${s}`}
                  aria-pressed={escolhida}
                  disabled={gravando || semPermissaoPara(s)}
                  onClick={() => marcar(s)}
                  className="min-h-11 rounded-[var(--ds-r-pill)] border-2 px-2 py-2 text-sm font-semibold disabled:opacity-60"
                  style={escolhida ? { borderColor: cor, backgroundColor: cor, color: "#fff" } : { borderColor: cor, color: cor }}
                >
                  {rotuloDe(s)}
                </button>
              );
            })}
          </div>

          {resumo.situacao ? (
            <button
              type="button"
              data-testid="situacao-capim-continua"
              disabled={gravando || semPermissaoConfirmar}
              onClick={confirmar}
              className="tb-btn tb-btn-gray w-full justify-center disabled:opacity-60"
            >
              {t("maps.continua", "Continua {{rotuloAtual}}", { rotuloAtual: rotuloAtual.toLowerCase() })}
            </button>
          ) : null}

          <Link
            to={createPageUrl("Estacoes")}
            className="text-xs text-[var(--ds-texto-3)] underline-offset-2 hover:underline"
            data-testid="situacao-capim-historico"
            onClick={() => setAberto(false)}
          >
            {t("maps.verOHistoricoEmEstacoes", "Ver o histórico em Estações")}
          </Link>
        </DialogContent>
      </Dialog>
      )}
    </>
  );
}

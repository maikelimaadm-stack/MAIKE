import React, { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import "@/styles/atividades-sem-areas.css";
import { useEmpresaRealSelecionadaId } from "@/hooks/useGestaoSessao";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { historicoDeLancamentos } from "@/domain/atividades/lancarAtividadeLogica";
import { textoDaUltimaAtividade } from "@/domain/atividades/ultimaAtividadePorPasto";
import { listarAvulsos, listarProcessosArea, listarTiposAtividade } from "@/services/tarefaCadastroService";
import { listarMaquinasDoServico, listarServicosConcluidos } from "@/services/maquinasServicoService";
import { RAIZ_ATIVIDADES, comoLista } from "@/components/lancar-atividade/chavesDasAtividades";
import { numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

// R17: os ícones vêm da biblioteca única.
const IconeDaLista = ICONE_DA_ACAO.listaDeAtividades.web;
const IconeNovo = ICONE_DA_ACAO.novo.web;

/**
 * D-PROD-561 — a aba "Atividades" do Mapa Geral: cada pasto pintado pela última atividade lançada (verde até 30 dias,
 * amarelo de 31 a 90, cinza depois ou sem nada), o texto embaixo do nome ("ROÇADA · 12 dias" / "Nada lançado"), a
 * legenda das três cores, o resumo que abre "Atividades da fazenda" embaixo à esquerda (a folha no celular, o painel ao lado no
 * computador, como o de Tarefas), o "+" verde embaixo à direita (o lançamento, sem pasto escolhido) e o toque no
 * pasto (o que foi feito nele). As cores são as do sistema (`--ds-acento`, `--ds-aviso`, `--ds-texto-3`), lidas na
 * hora porque o desenho do mapa pede a cor em hex.
 *
 * As janelas da aba (a lista, a nova atividade e o pasto tocado) ficam em `JanelasDasAtividades.jsx`, que só carrega
 * quando uma delas abre (D-PROD-701).
 */

const UM_MINUTO = 60_000;

/** O token de cor de cada faixa e o valor dele (o mesmo de ds-tokens.css), para quando o CSS ainda não carregou. */
const TOKEN_DA_FAIXA = Object.freeze({
  recente: ["--ds-acento", "#34C759"],
  media: ["--ds-aviso", "#D97706"],
  antiga: ["--ds-texto-3", "#8E8E93"],
});

/** A cor (hex) da faixa, lida do token do sistema. @param {"recente"|"media"|"antiga"} faixa */
export const corDaFaixa = (faixa) => {
  const [token, padrao] = TOKEN_DA_FAIXA[faixa] ?? TOKEN_DA_FAIXA.antiga;
  if (typeof window === "undefined" || typeof document === "undefined" || !window.getComputedStyle) return padrao;
  const valor = window.getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  return valor || padrao;
};

/**
 * D-PROD-646 (C3) — o que a aba Atividades lê para pintar, filtrar e resumir: os lançamentos (planejamento e sem
 * planejamento), os tipos (o grupo de cada um), as máquinas do serviço e os serviços concluídos. São as MESMAS
 * consultas (mesma chave, em cache) da tela Atividades e das máquinas do serviço: os filtros rodam sobre elas, sem
 * consulta nova a cada troca. Só lê com `ligado`. D-PROD-701: voltar à aba em menos de um minuto não relê; lançar,
 * editar ou excluir relê na hora (`invalidar`, pela raiz da chave).
 * @param {boolean} ligado
 */
export function useAtividadesDoMapa(ligado) {
  const empresaId = useEmpresaRealSelecionadaId();
  const fazenda = empresaId ? String(empresaId) : "";
  const pode = Boolean(ligado && fazenda);
  const { data: processos } = useQuery({ queryKey: [RAIZ_ATIVIDADES, "processos", fazenda], queryFn: () => listarProcessosArea(fazenda), enabled: pode, staleTime: UM_MINUTO });
  const { data: avulsos } = useQuery({ queryKey: [RAIZ_ATIVIDADES, "avulsos", fazenda], queryFn: () => listarAvulsos({ empresaId: fazenda }), enabled: pode, retry: false, staleTime: UM_MINUTO });
  const { data: tipos } = useQuery({
    // Com os inativos: um tipo desativado depois de usado continua dando o grupo dos lançamentos antigos (filtro, cor e
    // resumo). Chave própria, para não misturar com a lista só de ativos da tela de lançar.
    queryKey: [RAIZ_ATIVIDADES, "tipos", "com-inativos"],
    queryFn: async () => (await listarTiposAtividade()) ?? [],
    enabled: pode,
    staleTime: UM_MINUTO,
  });
  const { data: escala } = useQuery({ queryKey: [RAIZ_ATIVIDADES, "maquinas-servico", fazenda], queryFn: () => listarMaquinasDoServico(fazenda).then(comoLista), enabled: pode, retry: false, staleTime: UM_MINUTO });
  const { data: conclusoes } = useQuery({ queryKey: [RAIZ_ATIVIDADES, "servicos-concluidos", fazenda], queryFn: () => listarServicosConcluidos(fazenda).then(comoLista), enabled: pode, retry: false, staleTime: UM_MINUTO });
  const listaDeProcessos = useMemo(() => (Array.isArray(processos) ? processos : []), [processos]);
  const historico = useMemo(
    () => historicoDeLancamentos(listaDeProcessos, Array.isArray(avulsos) ? avulsos : []),
    [listaDeProcessos, avulsos],
  );
  return useMemo(() => ({
    historico,
    processos: listaDeProcessos,
    tipos: /** @type {any[]} */ (Array.isArray(tipos) ? tipos : []),
    escala: /** @type {any[]} */ (Array.isArray(escala) ? escala : []),
    conclusoes: /** @type {any[]} */ (Array.isArray(conclusoes) ? conclusoes : []),
  }), [historico, listaDeProcessos, tipos, escala, conclusoes]);
}

/** O texto embaixo do nome do pasto na aba. @param {Map<string, any>} porPasto */
export const textoDoPastoNaAba = (porPasto) => (/** @type {any} */ area) => textoDaUltimaAtividade(porPasto.get(String(area?.id)));

/** A legenda pequena das três cores. */
export function LegendaDasAtividades() {
  return (
    <div className="mk-ati-sa-legenda" role="note" aria-label={t("activities.legendaDasAtividades", "Legenda das atividades")} data-testid="mapa-atividades-legenda">
      <span className="mk-ati-sa-legenda__item"><span className="mk-ati-sa-legenda__cor is-recente" aria-hidden />{t("activities.ate30Dias", "Até 30 dias")}</span>
      <span className="mk-ati-sa-legenda__item"><span className="mk-ati-sa-legenda__cor is-media" aria-hidden />{t("activities.n31A90Dias", "31 a 90 dias")}</span>
      <span className="mk-ati-sa-legenda__item"><span className="mk-ati-sa-legenda__cor is-antiga" aria-hidden />{t("activities.maisDe90DiasOuSemRegistro", "Mais de 90 dias ou sem registro")}</span>
    </div>
  );
}

/**
 * O cartão de baixo da aba, à esquerda: o mesmo cartão de resumo das outras abas (número grande, rótulo discreto, a seta
 * que abre). D-PROD-646: com `resumo`, os pastos do mapa em andamento · feitas · sem atividade; o toque abre
 * "Atividades da fazenda". Sem o resumo ainda (lendo), só o nome da lista.
 * @param {{ onAbrir: () => void, resumo?: { emAndamento: number, feitas: number, semAtividade: number } | null }} props
 */
export function BotaoListaDeAtividades({ onAbrir, resumo = null }) {
  const numero = (/** @type {number} */ n) => numeroNaTela(n);
  return (
    <div
      className="mk-mapa-resumo mk-mapa-card"
      aria-label={t("activities.resumoDasAtividades", "Resumo das atividades")}
      role="button"
      tabIndex={0}
      title={t("activities.abrirAtividadesDaFazenda", "Abrir Atividades da fazenda")}
      data-mk-resumo-rebanho=""
      data-mk-resumo-atividades=""
      data-testid="mapa-atividades-lista"
      onClick={onAbrir}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onAbrir();
        }
      }}
    >
      {resumo ? (
        <>
          <div className="mk-mapa-resumo__item" data-testid="mapa-atividades-resumo-andamento">
            <span className="mk-mapa-resumo__num mk-mapa-resumo__num--verde">{numero(resumo.emAndamento)}</span>
            <span className="mk-mapa-resumo__rot">{t("activities.emAndamento2", "em andamento")}</span>
          </div>
          <div className="mk-mapa-resumo__item" data-testid="mapa-atividades-resumo-feitas">
            <span className="mk-mapa-resumo__num">{numero(resumo.feitas)}</span>
            <span className="mk-mapa-resumo__rot">{resumo.feitas === 1 ? t("activities.feita", "feita") : t("activities.feitas", "feitas")}</span>
          </div>
          <div className="mk-mapa-resumo__item" data-testid="mapa-atividades-resumo-sem">
            <span className="mk-mapa-resumo__num">{numero(resumo.semAtividade)}</span>
            <span className="mk-mapa-resumo__rot">{t("activities.semAtividade", "sem atividade")}</span>
          </div>
        </>
      ) : (
        <div className="mk-mapa-resumo__item">
          <IconeDaLista size={15} aria-hidden />
          <span className="mk-mapa-resumo__rot">{t("activities.atividadesDaFazenda", "Atividades da fazenda")}</span>
        </div>
      )}
      <span className="mk-mapa-resumo__abrir" aria-hidden="true">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>
      </span>
    </div>
  );
}

/** O "+" verde da aba (no espaço `acimaDaPilha`). @param {{ onClick: () => void }} props */
export function BotaoNovaAtividade({ onClick }) {
  return (
    <button type="button" className="mk-mapa-novo-ponto" aria-label={t("activities.lancarAtividade", "Lançar atividade")} title={t("activities.lancarAtividade", "Lançar atividade")} data-mk-novo-ponto="" data-testid="mapa-atividades-nova" onClick={onClick}>
      <IconeNovo size={30} strokeWidth={2.6} aria-hidden />
    </button>
  );
}

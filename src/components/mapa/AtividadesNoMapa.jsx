import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ClipboardList, Plus } from "lucide-react";
import "@/styles/atividades-sem-areas.css";
import { useEmpresaRealSelecionadaId } from "@/hooks/useGestaoSessao";
import { LancLoteDialogo } from "@/components/lotes/LancamentoLoteUi";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { historicoDeLancamentos } from "@/domain/atividades/lancarAtividadeLogica";
import { textoDaUltimaAtividade, ultimaAtividadePorPasto } from "@/domain/atividades/ultimaAtividadePorPasto";
import { listarAvulsos, listarProcessosArea } from "@/services/tarefaCadastroService";
import { lancamentoDeEdicao } from "@/components/lancar-atividade/montarLancamento";
import { RAIZ_ATIVIDADES, useLancarAtividadeDados } from "@/components/lancar-atividade/useLancarAtividadeDados";
import { usePermissoesDeAtividade } from "@/components/lancar-atividade/useEstoqueDaAtividade";
import ListaDeLancadas from "@/components/lancar-atividade/ListaDeLancadas";
import AtividadesNoPasto, { TelaDaLancada } from "@/components/lancar-atividade/AtividadesNoPasto";
import NovaAtividade from "@/components/lancar-atividade/NovaAtividade";
import TelaLancarAtividade from "@/components/lancar-atividade/TelaLancarAtividade";

/**
 * D-PROD-561 — a aba "Atividades" do Mapa Geral: cada pasto pintado pela última atividade lançada (verde até 30 dias,
 * amarelo de 31 a 90, cinza depois ou sem nada), o texto embaixo do nome ("ROÇADA · 12 dias" / "Nada lançado"), a
 * legenda das três cores, "Lista de atividades" embaixo à esquerda (a folha no celular, o painel ao lado no
 * computador, como o de Tarefas), o "+" verde embaixo à direita (o lançamento, sem pasto escolhido) e o toque no
 * pasto (o que foi feito nele). As cores são as do sistema (`--ds-acento`, `--ds-aviso`, `--ds-texto-3`), lidas na
 * hora porque o desenho do mapa pede a cor em hex.
 */

/** O token de cor de cada faixa e o valor dele (o mesmo de ds-tokens.css), para quando o CSS ainda não carregou. */
const TOKEN_DA_FAIXA = Object.freeze({
  recente: ["--ds-acento", "#40DE63"],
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
 * A última atividade de cada pasto, pelas MESMAS consultas (em cache) da tela Atividades. Só lê com `ligado` (a aba
 * Atividades aberta, com a permissão).
 * @param {boolean} ligado @param {string} hoje
 */
export function useUltimasAtividadesDoMapa(ligado, hoje) {
  const empresaId = useEmpresaRealSelecionadaId();
  const fazenda = empresaId ? String(empresaId) : "";
  const pode = Boolean(ligado && fazenda);
  const { data: processos } = useQuery({ queryKey: [RAIZ_ATIVIDADES, "processos", fazenda], queryFn: () => listarProcessosArea(fazenda), enabled: pode });
  const { data: avulsos } = useQuery({ queryKey: [RAIZ_ATIVIDADES, "avulsos", fazenda], queryFn: () => listarAvulsos({ empresaId: fazenda }), enabled: pode, retry: false });
  return useMemo(
    () => ultimaAtividadePorPasto(historicoDeLancamentos(Array.isArray(processos) ? processos : [], Array.isArray(avulsos) ? avulsos : []), hoje),
    [processos, avulsos, hoje],
  );
}

/** O texto embaixo do nome do pasto na aba. @param {Map<string, any>} porPasto */
export const textoDoPastoNaAba = (porPasto) => (/** @type {any} */ area) => textoDaUltimaAtividade(porPasto.get(String(area?.id)));

/** A legenda pequena das três cores. */
export function LegendaDasAtividades() {
  return (
    <div className="mk-ati-sa-legenda" role="note" aria-label="Legenda das atividades" data-testid="mapa-atividades-legenda">
      <span className="mk-ati-sa-legenda__item"><span className="mk-ati-sa-legenda__cor is-recente" aria-hidden />Até 30 dias</span>
      <span className="mk-ati-sa-legenda__item"><span className="mk-ati-sa-legenda__cor is-media" aria-hidden />31 a 90 dias</span>
      <span className="mk-ati-sa-legenda__item"><span className="mk-ati-sa-legenda__cor is-antiga" aria-hidden />Mais de 90 ou nada</span>
    </div>
  );
}

/** "Lista de atividades", embaixo à esquerda (o mesmo cartão do resumo das tarefas). @param {{ onAbrir: () => void }} props */
export function BotaoListaDeAtividades({ onAbrir }) {
  return (
    <div
      className="mk-mapa-resumo mk-mapa-card"
      aria-label="Lista de atividades"
      role="button"
      tabIndex={0}
      title="Abrir a lista de atividades"
      data-mk-resumo-rebanho=""
      data-testid="mapa-atividades-lista"
      onClick={onAbrir}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onAbrir();
        }
      }}
    >
      <div className="mk-mapa-resumo__item">
        <ClipboardList size={15} aria-hidden />
        <span className="mk-mapa-resumo__rot">Lista de atividades</span>
      </div>
      <span className="mk-mapa-resumo__abrir" aria-hidden="true">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>
      </span>
    </div>
  );
}

/** O "+" verde da aba (no espaço `acimaDaPilha`). @param {{ onClick: () => void }} props */
export function BotaoNovaAtividade({ onClick }) {
  return (
    <button type="button" className="mk-mapa-novo-ponto" aria-label="Lançar atividade" title="Lançar atividade" data-mk-novo-ponto="" data-testid="mapa-atividades-nova" onClick={onClick}>
      <Plus size={30} strokeWidth={2.6} aria-hidden />
    </button>
  );
}

/**
 * As janelas da aba: a lista de atividades, a nova atividade e o pasto tocado. Os dados do lançamento só são lidos
 * quando uma delas abre.
 * @param {{ aberto: null | "lista" | "nova" | { area: any }, onFechar: () => void }} props
 */
export function JanelasDasAtividades({ aberto, onFechar }) {
  const titulo = aberto === "lista" ? "Atividades" : aberto === "nova" ? "Nova atividade" : aberto ? aberto.area?.nome || "Atividades" : "";
  return (
    <LancLoteDialogo open={Boolean(aberto)} onOpenChange={(v) => (v ? null : onFechar())} titulo={titulo} largo somenteLeitura popupDesde="tablet">
      {aberto ? <ConteudoDasAtividades aberto={aberto} onFechar={onFechar} /> : null}
    </LancLoteDialogo>
  );
}

/** @param {{ aberto: "lista" | "nova" | { area: any }, onFechar: () => void }} props */
function ConteudoDasAtividades({ aberto, onFechar }) {
  const empresaId = useEmpresaRealSelecionadaId();
  const fazenda = empresaId ? String(empresaId) : "";
  const dados = useLancarAtividadeDados(fazenda);
  if (aberto === "nova") return <NovaAtividade dados={dados} fazenda={fazenda} onFechar={onFechar} pastoPrimeiro={false} />;
  if (aberto === "lista") return <ListaDoMapa dados={dados} fazenda={fazenda} onFechar={onFechar} />;
  return <AtividadesNoPasto area={aberto.area} dados={dados} fazenda={fazenda} onSair={onFechar} />;
}

/**
 * A lista de todas as atividades (Todas / Com áreas / Sem áreas, com o pasto ou o centro de custo na linha) e
 * "+ Lançar atividade" no fim. Tocar numa linha abre o detalhe (Voltar / Excluir / Editar).
 * @param {{ dados: any, fazenda: string, onFechar: () => void }} props
 */
function ListaDoMapa({ dados, fazenda, onFechar }) {
  const permissoes = usePermissoesDeAtividade();
  const [filtro, setFiltro] = useState("todas");
  const [tela, setTela] = useState(/** @type {"lista" | "nova" | { lancada: any }} */ ("lista"));
  const [anim, setAnim] = useState(/** @type {"empurrar" | "voltar" | null} */ (null));
  const [edicao, setEdicao] = useState(/** @type {any} */ (null));
  const itens = useMemo(() => historicoDeLancamentos(dados.processos, dados.avulsos), [dados.processos, dados.avulsos]);
  const ir = (/** @type {"lista" | "nova" | { lancada: any }} */ t, /** @type {"empurrar" | "voltar"} */ a) => {
    setAnim(a);
    setTela(t);
  };
  const edicaoAberta = edicao ? <TelaLancarAtividade lancamento={edicao} dados={dados} fazenda={fazenda} onFechar={() => setEdicao(null)} /> : null;
  if (tela === "nova") return <NovaAtividade dados={dados} fazenda={fazenda} onFechar={() => ir("lista", "voltar")} pastoPrimeiro={false} />;
  if (typeof tela === "object") {
    return (
      <>
        <TelaDaLancada
          item={tela.lancada}
          dados={dados}
          sub={tela.lancada.area_nome || tela.lancada.centro_custo_nome || ""}
          anim={anim}
          onVoltar={() => ir("lista", "voltar")}
          onEditar={(item) => {
            setEdicao(lancamentoDeEdicao(item, dados.tipos, dados.hoje));
            ir("lista", "voltar");
          }}
        />
        {edicaoAberta}
      </>
    );
  }
  return (
    <>
      <CascaDetalhe titulo="Atividades" sub="Lista de atividades" onVoltar={onFechar} chaveTela="lista" anim={anim} data-testid="mapa-atividades-tela-lista">
        <ListaDeLancadas
          itens={itens}
          filtro={filtro}
          onFiltro={setFiltro}
          onAbrir={(i) => ir({ lancada: i }, "empurrar")}
          comPasto
          carregando={dados.carregandoProcessos}
          falhou={dados.falhouLancadas}
          onTentarDeNovo={dados.tentarDeNovo}
          onLancar={permissoes.lancar ? () => ir("nova", "empurrar") : null}
        />
      </CascaDetalhe>
      {edicaoAberta}
    </>
  );
}

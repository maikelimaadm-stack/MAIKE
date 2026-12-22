import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import "@/styles/atividades-sem-areas.css";
import { useEmpresaRealSelecionadaId } from "@/hooks/useGestaoSessao";
import { useAuth } from "@/lib/AuthContext";
import { ICONE_DA_ACAO, ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import { LancLoteDialogo } from "@/components/lotes/LancamentoLoteUi";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { historicoDeLancamentos } from "@/domain/atividades/lancarAtividadeLogica";
import { textoDaUltimaAtividade } from "@/domain/atividades/ultimaAtividadePorPasto";
import { listarAvulsos, listarProcessosArea, listarTiposAtividade } from "@/services/tarefaCadastroService";
import { listarMaquinasDoServico, listarServicosConcluidos } from "@/services/maquinasServicoService";
import { comoLista } from "@/components/lancar-atividade/maquinas-servico/useMaquinasDoServico";
import { lancamentoDeEdicao } from "@/components/lancar-atividade/montarLancamento";
import { RAIZ_ATIVIDADES, useLancarAtividadeDados } from "@/components/lancar-atividade/useLancarAtividadeDados";
import { usePermissoesDeAtividade } from "@/components/lancar-atividade/useEstoqueDaAtividade";
import ListaDeLancadas from "@/components/lancar-atividade/ListaDeLancadas";
import AtividadesNoPasto, { TelaDaLancada } from "@/components/lancar-atividade/AtividadesNoPasto";
import NovaAtividade from "@/components/lancar-atividade/NovaAtividade";
import TelaLancarAtividade from "@/components/lancar-atividade/TelaLancarAtividade";
import { nomesDaMaquina, opcoesDoServico, useMaquinasDoServico } from "@/components/lancar-atividade/maquinas-servico";
import { numeroNaTela } from "@/lib/regional/formato";

// R17: os ícones vêm da biblioteca única.
const Seta = ICONE_DO_CONTROLE.seguinte.web;
const IconeDaLista = ICONE_DA_ACAO.listaDeAtividades.web;
const IconeNovo = ICONE_DA_ACAO.novo.web;

/**
 * D-PROD-561 — a aba "Atividades" do Mapa Geral: cada pasto pintado pela última atividade lançada (verde até 30 dias,
 * amarelo de 31 a 90, cinza depois ou sem nada), o texto embaixo do nome ("ROÇADA · 12 dias" / "Nada lançado"), a
 * legenda das três cores, o resumo que abre "Atividades da fazenda" embaixo à esquerda (a folha no celular, o painel ao lado no
 * computador, como o de Tarefas), o "+" verde embaixo à direita (o lançamento, sem pasto escolhido) e o toque no
 * pasto (o que foi feito nele). As cores são as do sistema (`--ds-acento`, `--ds-aviso`, `--ds-texto-3`), lidas na
 * hora porque o desenho do mapa pede a cor em hex.
 */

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
 * consulta nova a cada troca. Só lê com `ligado`.
 * @param {boolean} ligado
 */
export function useAtividadesDoMapa(ligado) {
  const empresaId = useEmpresaRealSelecionadaId();
  const fazenda = empresaId ? String(empresaId) : "";
  const pode = Boolean(ligado && fazenda);
  const { data: processos } = useQuery({ queryKey: [RAIZ_ATIVIDADES, "processos", fazenda], queryFn: () => listarProcessosArea(fazenda), enabled: pode });
  const { data: avulsos } = useQuery({ queryKey: [RAIZ_ATIVIDADES, "avulsos", fazenda], queryFn: () => listarAvulsos({ empresaId: fazenda }), enabled: pode, retry: false });
  const { data: tipos } = useQuery({
    // Com os inativos: um tipo desativado depois de usado continua dando o grupo dos lançamentos antigos (filtro, cor e
    // resumo). Chave própria, para não misturar com a lista só de ativos da tela de lançar.
    queryKey: [RAIZ_ATIVIDADES, "tipos", "com-inativos"],
    queryFn: async () => (await listarTiposAtividade()) ?? [],
    enabled: pode,
  });
  const { data: escala } = useQuery({ queryKey: [RAIZ_ATIVIDADES, "maquinas-servico", fazenda], queryFn: () => listarMaquinasDoServico(fazenda).then(comoLista), enabled: pode, retry: false });
  const { data: conclusoes } = useQuery({ queryKey: [RAIZ_ATIVIDADES, "servicos-concluidos", fazenda], queryFn: () => listarServicosConcluidos(fazenda).then(comoLista), enabled: pode, retry: false });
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
    <div className="mk-ati-sa-legenda" role="note" aria-label="Legenda das atividades" data-testid="mapa-atividades-legenda">
      <span className="mk-ati-sa-legenda__item"><span className="mk-ati-sa-legenda__cor is-recente" aria-hidden />Até 30 dias</span>
      <span className="mk-ati-sa-legenda__item"><span className="mk-ati-sa-legenda__cor is-media" aria-hidden />31 a 90 dias</span>
      <span className="mk-ati-sa-legenda__item"><span className="mk-ati-sa-legenda__cor is-antiga" aria-hidden />Mais de 90 dias ou sem registro</span>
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
      aria-label="Resumo das atividades"
      role="button"
      tabIndex={0}
      title="Abrir Atividades da fazenda"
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
            <span className="mk-mapa-resumo__rot">em andamento</span>
          </div>
          <div className="mk-mapa-resumo__item" data-testid="mapa-atividades-resumo-feitas">
            <span className="mk-mapa-resumo__num">{numero(resumo.feitas)}</span>
            <span className="mk-mapa-resumo__rot">{resumo.feitas === 1 ? "feita" : "feitas"}</span>
          </div>
          <div className="mk-mapa-resumo__item" data-testid="mapa-atividades-resumo-sem">
            <span className="mk-mapa-resumo__num">{numero(resumo.semAtividade)}</span>
            <span className="mk-mapa-resumo__rot">sem atividade</span>
          </div>
        </>
      ) : (
        <div className="mk-mapa-resumo__item">
          <IconeDaLista size={15} aria-hidden />
          <span className="mk-mapa-resumo__rot">Atividades da fazenda</span>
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
    <button type="button" className="mk-mapa-novo-ponto" aria-label="Lançar atividade" title="Lançar atividade" data-mk-novo-ponto="" data-testid="mapa-atividades-nova" onClick={onClick}>
      <IconeNovo size={30} strokeWidth={2.6} aria-hidden />
    </button>
  );
}

/**
 * @typedef {{ ligado: boolean, lancamentos: (itens: any[]) => any[], servicos: (lista: any[]) => any[] }} FiltroDaLista
 */

/**
 * As janelas da aba: a lista de atividades, a nova atividade e o pasto tocado. Os dados do lançamento só são lidos
 * quando uma delas abre. D-PROD-646: `filtro` (os filtros da aba, do Mapa Geral) vale na lista.
 * @param {{ aberto: null | "lista" | "nova" | { area: any }, onFechar: () => void, filtro?: FiltroDaLista | null }} props
 */
export function JanelasDasAtividades({ aberto, onFechar, filtro = null }) {
  const titulo = aberto === "lista" ? "Atividades da fazenda" : aberto === "nova" ? "Nova atividade" : aberto ? aberto.area?.nome || "Atividades" : "";
  return (
    <LancLoteDialogo open={Boolean(aberto)} onOpenChange={(v) => (v ? null : onFechar())} titulo={titulo} largo somenteLeitura popupDesde="tablet">
      {aberto ? <ConteudoDasAtividades aberto={aberto} onFechar={onFechar} filtro={filtro} /> : null}
    </LancLoteDialogo>
  );
}

/** @param {{ aberto: "lista" | "nova" | { area: any }, onFechar: () => void, filtro: FiltroDaLista | null }} props */
function ConteudoDasAtividades({ aberto, onFechar, filtro }) {
  const empresaId = useEmpresaRealSelecionadaId();
  const fazenda = empresaId ? String(empresaId) : "";
  const dados = useLancarAtividadeDados(fazenda);
  if (aberto === "nova") return <NovaAtividade dados={dados} fazenda={fazenda} onFechar={onFechar} pastoPrimeiro={false} />;
  if (aberto === "lista") return <ListaDoMapa dados={dados} fazenda={fazenda} onFechar={onFechar} filtroDoMapa={filtro} />;
  return <AtividadesNoPasto area={aberto.area} dados={dados} fazenda={fazenda} onSair={onFechar} />;
}

/**
 * A lista de atividades: em cima "Meus serviços" (os serviços em andamento com uma máquina sob a minha
 * responsabilidade; "Ver todos" mostra os de todos), cada um abre o serviço no pasto; embaixo os "Lançamentos" de
 * todos os pastos (Todas / Com áreas / Sem áreas, com o pasto ou o centro de custo na linha) e "+ Lançar atividade" no
 * fim. Tocar numa lançada abre o detalhe (Voltar / Excluir / Editar). D-PROD-646: com os filtros do mapa ligados, os
 * lançamentos e os serviços são só os que passam neles.
 * @param {{ dados: any, fazenda: string, onFechar: () => void, filtroDoMapa: FiltroDaLista | null }} props
 */
function ListaDoMapa({ dados, fazenda, onFechar, filtroDoMapa }) {
  const permissoes = usePermissoesDeAtividade();
  const [filtro, setFiltro] = useState("todas");
  const [tela, setTela] = useState(/** @type {"lista" | "nova" | { lancada: any } | { servico: any }} */ ("lista"));
  const [anim, setAnim] = useState(/** @type {"empurrar" | "voltar" | null} */ (null));
  const [edicao, setEdicao] = useState(/** @type {any} */ (null));
  const itens = useMemo(() => {
    const todos = historicoDeLancamentos(dados.processos, dados.avulsos);
    return filtroDoMapa?.ligado ? filtroDoMapa.lancamentos(todos) : todos;
  }, [dados.processos, dados.avulsos, filtroDoMapa]);
  const { user: usuario } = useAuth();
  const servico = useMaquinasDoServico(fazenda);
  const [soOsMeus, setSoOsMeus] = useState(true);
  const op = opcoesDoServico(dados, usuario);
  const concluidos = new Set(servico.conclusoes.map((/** @type {any} */ c) => String(c.servico_id)));
  const andando = servico.escala.filter((/** @type {any} */ m) => m.ativo !== false && !concluidos.has(String(m.servico_id)));
  const emAndamento = filtroDoMapa?.ligado ? filtroDoMapa.servicos(andando) : andando;
  const eu = usuario?.id ? `usuario:${usuario.id}` : "";
  const servicos = (soOsMeus ? emAndamento.filter((/** @type {any} */ m) => String(m.operador_id) === eu) : emAndamento).map((/** @type {any} */ m) => {
    const area = (dados.areas || []).find((/** @type {any} */ a) => String(a.id) === String(m.area_id)) || { id: m.area_id, nome: "" };
    const tipo = (dados.tipos || []).find((/** @type {any} */ t) => String(t.id) === String(m.tipo_atividade_id));
    const { maq, imp } = nomesDaMaquina(m, op);
    return {
      m,
      area,
      // O serviço do planejamento é a etapa; o sem planejamento, o tipo (como o painel do pasto o abre).
      chave: String(m.servico_id).startsWith("etapa:") ? String(m.servico_id) : String(m.tipo_atividade_id),
      titulo: `${String(tipo?.nome || "Serviço").toUpperCase()} · ${area.nome || ""}`,
      sub: `${maq}${imp ? ` + ${imp}` : ""} · ${String(m.operador_nome || "").toUpperCase()}`,
    };
  });
  const ir = (/** @type {"lista" | "nova" | { lancada: any } | { servico: any }} */ t, /** @type {"empurrar" | "voltar"} */ a) => {
    setAnim(a);
    setTela(t);
  };
  const edicaoAberta = edicao ? <TelaLancarAtividade lancamento={edicao} dados={dados} fazenda={fazenda} onFechar={() => setEdicao(null)} /> : null;
  if (typeof tela === "object" && "servico" in tela) {
    return <AtividadesNoPasto area={tela.servico.area} dados={dados} fazenda={fazenda} onSair={() => ir("lista", "voltar")} servicoInicial={tela.servico.chave} />;
  }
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
      <CascaDetalhe titulo="Atividades da fazenda" onVoltar={onFechar} chaveTela="lista" anim={anim} data-testid="mapa-atividades-tela-lista">
        <div className="mk-atp" data-testid="meus-servicos">
          <div className="mk-atp__titulo-linha">
            <div className="mk-atp__titulo">{soOsMeus ? "Meus serviços" : "Serviços em andamento"}</div>
            <button type="button" className="mk-atp__botao" onClick={() => setSoOsMeus((v) => !v)} data-testid="meus-servicos-alternar">
              {soOsMeus ? "Ver todos" : "Só os meus"}
            </button>
          </div>
          {servicos.length ? (
            <div className="mk-atp__lista">
              {servicos.map((s) => (
                <button key={s.m.id} type="button" className="mk-atp__linha" onClick={() => ir({ servico: s }, "empurrar")} data-testid="meu-servico">
                  <span className="mk-atp__linha-txt">
                    <strong>{s.titulo}</strong>
                    <small>{s.sub}</small>
                  </span>
                  <Seta size={18} aria-hidden />
                </button>
              ))}
            </div>
          ) : (
            <div className="mk-atp__vazio">{soOsMeus ? "Nenhum serviço com você de responsável." : "Nenhum serviço em andamento com máquina."}</div>
          )}
          <div className="mk-atp__titulo">Lançamentos</div>
        </div>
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

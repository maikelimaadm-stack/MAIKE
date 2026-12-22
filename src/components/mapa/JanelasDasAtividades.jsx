import React, { useMemo, useState } from "react";
import { useEmpresaRealSelecionadaId } from "@/hooks/useGestaoSessao";
import { useAuth } from "@/lib/AuthContext";
import { ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import { LancLoteDialogo } from "@/components/lotes/LancamentoLoteUi";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { historicoDeLancamentos } from "@/domain/atividades/lancarAtividadeLogica";
import { lancamentoDeEdicao } from "@/components/lancar-atividade/montarLancamento";
import { useLancarAtividadeDados } from "@/components/lancar-atividade/useLancarAtividadeDados";
import { usePermissoesDeAtividade } from "@/components/lancar-atividade/useEstoqueDaAtividade";
import ListaDeLancadas from "@/components/lancar-atividade/ListaDeLancadas";
import AtividadesNoPasto, { TelaDaLancada } from "@/components/lancar-atividade/AtividadesNoPasto";
import NovaAtividade from "@/components/lancar-atividade/NovaAtividade";
import TelaLancarAtividade from "@/components/lancar-atividade/TelaLancarAtividade";
import { nomesDaMaquina, opcoesDoServico, useMaquinasDoServico } from "@/components/lancar-atividade/maquinas-servico";
import { t } from "@/lib/i18n";

// R17: os ícones vêm da biblioteca única.
const Seta = ICONE_DO_CONTROLE.seguinte.web;

/**
 * @typedef {{ ligado: boolean, lancamentos: (itens: any[]) => any[], servicos: (lista: any[]) => any[] }} FiltroDaLista
 */

/**
 * As janelas da aba: a lista de atividades, a nova atividade e o pasto tocado. Os dados do lançamento só são lidos
 * quando uma delas abre. D-PROD-646: `filtro` (os filtros da aba, do Mapa Geral) vale na lista.
 * @param {{ aberto: null | "lista" | "nova" | { area: any }, onFechar: () => void, filtro?: FiltroDaLista | null }} props
 */
export default function JanelasDasAtividades({ aberto, onFechar, filtro = null }) {
  const titulo = aberto === "lista" ? t("activities.atividadesDaFazenda", "Atividades da fazenda") : aberto === "nova" ? t("activities.novaAtividade", "Nova atividade") : aberto ? aberto.area?.nome || t("activities.atividades", "Atividades") : "";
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
    const tipo = (dados.tipos || []).find((/** @type {any} */ x) => String(x.id) === String(m.tipo_atividade_id));
    const { maq, imp } = nomesDaMaquina(m, op);
    return {
      m,
      area,
      // O serviço do planejamento é a etapa; o sem planejamento, o tipo (como o painel do pasto o abre).
      chave: String(m.servico_id).startsWith("etapa:") ? String(m.servico_id) : String(m.tipo_atividade_id),
      titulo: `${String(tipo?.nome || t("activities.servico", "Serviço")).toUpperCase()} · ${area.nome || ""}`,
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
      <CascaDetalhe titulo={t("activities.atividadesDaFazenda", "Atividades da fazenda")} onVoltar={onFechar} chaveTela="lista" anim={anim} data-testid="mapa-atividades-tela-lista">
        <div className="mk-atp" data-testid="meus-servicos">
          <div className="mk-atp__titulo-linha">
            <div className="mk-atp__titulo">{soOsMeus ? t("activities.meusServicos", "Meus serviços") : t("activities.servicosEmAndamento", "Serviços em andamento")}</div>
            <button type="button" className="mk-atp__botao" onClick={() => setSoOsMeus((v) => !v)} data-testid="meus-servicos-alternar">
              {soOsMeus ? t("activities.verTodos", "Ver todos") : t("activities.soOsMeus", "Só os meus")}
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
            <div className="mk-atp__vazio">{soOsMeus ? t("activities.nenhumServicoComVoceDeResponsavel", "Nenhum serviço com você de responsável.") : t("activities.nenhumServicoEmAndamentoComMaquina", "Nenhum serviço em andamento com máquina.")}</div>
          )}
          <div className="mk-atp__titulo">{t("activities.lancamentos", "Lançamentos")}</div>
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

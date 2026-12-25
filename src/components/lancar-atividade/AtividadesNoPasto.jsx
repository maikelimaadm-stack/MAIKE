import React, { useMemo, useState } from "react";
import { useIsFetching } from "@tanstack/react-query";
import "@/styles/lancar-atividade.css";
import { useAuth } from "@/lib/AuthContext";
import { ICONE_DA_ACAO, ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import { notifySuccess } from "@/lib/maikeNotify";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { Abas, Cartao, Celula, Chip, Grade, Kpis, RodapeBotoes, RodapePilulas, SecaoDetalhe } from "@/components/mapa/detalhes-lote/blocos";
import { Nota } from "@/components/lotes/LancLotePadrao";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { hojeNoFuso } from "@/lib/diaCivil";
import { historicoDeLancamentos, pendentesDoPasto } from "@/domain/atividades/lancarAtividadeLogica";
import { lancamentoDeEdicao, lancamentoDoPlanejamento, lancamentoSemPlanejamento } from "@/components/lancar-atividade/montarLancamento";
import { RAIZ_ATIVIDADES } from "@/components/lancar-atividade/useLancarAtividadeDados";
import { permissoesDoLancamento, usePermissoesDeAtividade } from "@/components/lancar-atividade/useEstoqueDaAtividade";
import ErroDeLeitura from "@/components/lancar-atividade/ErroDeLeitura";
import { confirmar, confirmarExclusao } from "@/lib/maikeConfirmar";
import TelaLancarAtividade from "@/components/lancar-atividade/TelaLancarAtividade";
import ListaDeLancadas, { DetalheDaLancada } from "@/components/lancar-atividade/ListaDeLancadas";
import { FILTROS_ORIGEM, diaBr, fraseDaEtapa, nomeDaEtapa, tiposEmOrdem } from "@/components/lancar-atividade/regrasDaTela";
import {
  PCT_DE_CHEGOU,
  custoDasLancadas,
  custoDoAnoDasLancadas,
  descansoDoPasto,
  detalheDoTipo,
  diasSemAtividade,
  gruposDaPesquisa,
  nomeDoGrupo,
  numeroComCasas,
  operadorDaLancada,
  semAcento,
  servicoDaEtapa,
  servicosSemPlanejamentoEmAndamento,
  tiposPorGrupo,
  unidadeCurta,
} from "@/components/lancar-atividade/servicosDoPasto";
import {
  MaquinasEmAndamento,
  TelaAbastecimento,
  TelaAdicionarMaquina,
  TelaConcluirServico,
  TelaDeslocamento,
  TelaDiaLancado,
  TelaInsumos,
  TelaLancarDia,
  TelaCorrigirRegistro,
  TelaMaquinaDoServico,
  TelaTrocarImplemento,
  areaFeita,
  deslocamentoAberto,
  nomesDaMaquina,
  novoOperationIdDoDiario,
  opcoesDoServico,
  saldoDoTanque,
  tipoDoRegistro,
  useMaquinasDoServico,
} from "@/components/lancar-atividade/maquinas-servico";
import { DadoDoResumo, ResumoDoServico } from "@/components/lancar-atividade/maquinas-servico/pecas";
import { ManutencaoDoBem, TelaHistoricoDaMaquina, bemDasTelas } from "@/components/manutencao-bem";
import { casasDaEmpresa, comSimbolo } from "@/lib/regional/formato";
import { abrirVinculos } from "@/lib/vinculos/vinculosBus";
import { t, tn } from "@/lib/i18n";

// R17: os ícones de ação, de controle e das atividades vêm da biblioteca única.
const Mais = ICONE_DA_ACAO.novo.web;
const Seta = ICONE_DO_CONTROLE.seguinte.web;
const IconeDaEtapa = ICONE_DA_ACAO.etapaPlanejada.web;
const IconeDoHistorico = ICONE_DA_ACAO.historico.web;
const IconeDaAtividade = ICONE_DA_ACAO.atividadeLancada.web;

/** O vermelho dos "Dias sem atividade" depois de 90 dias. */
const COR_DE_PERIGO = "var(--ds-perigo, #d93025)";

/**
 * @typedef {"quadros" | "lancadas" | "nova" | "nova-servico" | { andamento: string } | { lancada: any }} TelaDoPasto
 * @typedef {"fechada" | "aberta" | "auto" | "concluir" | { maquina: string|number, dia?: string|number, corrigir?: boolean, acao?: string, lancarDia?: boolean }} PainelDasMaquinas
 */

/**
 * As Atividades de UM pasto (modelo aprovado), empilhadas nos Detalhes da Área, na aba Atividades do Mapa Geral e na
 * lista de atividades:
 *  - o painel do pasto: o nome do pasto no topo, as abas Resumo · Em andamento · Planejadas · Histórico (com os
 *    números) e as pílulas "Nova atividade" e "Histórico". O Resumo traz os números (em andamento, planejadas,
 *    lançadas no ano, dias sem atividade), o descanso do pasto, a última atividade, o que está em andamento e o custo
 *    do ano (total e por hectare);
 *  - "Nova atividade": "O que foi feito?" (a operação, com pesquisa) e "Qual serviço?" (o tipo). Se o serviço já
 *    está aberto no pasto, abre ele em vez de começar outro;
 *  - o serviço em andamento: a situação, o progresso no tamanho do pasto, os dados (início, último lançamento,
 *    feito, custo, perdas de calda), as máquinas do serviço (cada uma abre o diário dela) e o rodapé "Adicionar
 *    máquina" / "Lançar o que foi feito" e "Concluir". O tipo que não pede máquina mostra os lançamentos.
 * Só um serviço em andamento: o painel já abre nele. O lançamento abre por cima, em tela cheia.
 *
 * @param {{ area: { id: string|number, nome?: string, setor_nome?: string, tamanho_hectares?: number, tipo_cultura?: string }, dados: any, fazenda: string, onSair: (() => void) | null, animInicial?: "empurrar" | null, servicoInicial?: string | null }} props
 */
export default function AtividadesNoPasto({ area, dados, fazenda, onSair, animInicial = "empurrar", servicoInicial = null }) {
  const permissoes = usePermissoesDeAtividade();
  const [tela, setTela] = useState(/** @type {TelaDoPasto} */ (servicoInicial ? { andamento: servicoInicial } : "quadros"));
  const [voltarDaLancada, setVoltarDaLancada] = useState(/** @type {TelaDoPasto} */ ("lancadas"));
  const [aba, setAba] = useState("resumo");
  const [escolha, setEscolha] = useState(/** @type {{ grupo: string|null, tipo: string|null, busca: string }} */ ({ grupo: null, tipo: null, busca: "" }));
  const [anim, setAnim] = useState(/** @type {"empurrar" | "voltar" | null} */ (animInicial));
  const [lancamento, setLancamento] = useState(/** @type {any} */ (null));
  const { user: usuario } = useAuth();
  const servico = useMaquinasDoServico(fazenda);
  const [painel, setPainel] = useState(/** @type {PainelDasMaquinas} */ ("fechada"));
  const [erro, setErro] = useState(/** @type {string|null} */ (null));
  const [jaDecidiuAbertura, setJaDecidiuAbertura] = useState(false);
  // Os lançamentos sem planejamento chegam numa leitura à parte: o painel só decide abrir direto no serviço depois dela.
  const lendoAvulsos = useIsFetching({ queryKey: [RAIZ_ATIVIDADES, "avulsos", fazenda] }) > 0;
  const [filtro, setFiltro] = useState("todas");
  // D-PROD-567: o "hoje" da fazenda (o do servidor), não o do aparelho.
  const hoje = dados.hoje || hojeNoFuso(null) || "";
  const areaId = String(area.id);

  const lancadas = useMemo(
    () => historicoDeLancamentos(dados.processos, dados.avulsos).filter((i) => String(i.area_id ?? "") === areaId),
    [dados.processos, dados.avulsos, areaId],
  );
  const pendentes = pendentesDoPasto(dados.grupos, areaId);
  const etapas = [...pendentes.atrasadas, ...pendentes.hoje, ...pendentes.proximas];
  const ir = (/** @type {TelaDoPasto} */ t, /** @type {"empurrar" | "voltar"} */ a) => {
    setAnim(a);
    setTela(t);
  };
  const nome = area.nome || "";
  const setor = String(area.setor_nome || (dados.areas || []).find((/** @type {any} */ a) => String(a.id) === areaId)?.setor_nome || "");

  const lancamentoAberto = lancamento ? (
    <TelaLancarAtividade
      lancamento={lancamento}
      dados={dados}
      fazenda={fazenda}
      onFechar={() => setLancamento(null)}
      onGravado={() => {
        // Da "Nova atividade": o serviço começado abre (e pede a máquina); senão, volta ao painel do pasto.
        if (tela === "nova" || tela === "nova-servico") {
          // O serviço ainda não foi lido: abre pelo tipo.
          const tipoId = String(lancamento?.tipoId || "");
          setPainel(lancamento?.iniciar ? "auto" : "fechada");
          setAnim("empurrar");
          setTela(lancamento?.iniciar && tipoId ? { andamento: tipoId } : "quadros");
        }
      }}
    />
  ) : null;

  if (typeof tela === "object" && "lancada" in tela && tela.lancada) {
    return (
      <>
        <TelaDaLancada
          item={tela.lancada}
          dados={dados}
          sub={nome}
          anim={anim}
          onVoltar={() => ir(voltarDaLancada, "voltar")}
          onEditar={(item) => {
            setLancamento(lancamentoDeEdicao(item, dados.tipos, hoje));
            ir("lancadas", "voltar");
          }}
        />
        {lancamentoAberto}
      </>
    );
  }

  if (tela === "lancadas") {
    return (
      <>
        <CascaDetalhe titulo={t("activities.lancadas", "Lançadas")} sub={nome} onVoltar={() => ir("quadros", "voltar")} chaveTela="lancadas" anim={anim} data-testid="atividade-tela-lancadas">
          <ListaDeLancadas mais={dados.mais} itens={lancadas} filtro={filtro} onFiltro={setFiltro} onAbrir={(i) => ir({ lancada: i }, "empurrar")} carregando={dados.carregandoProcessos} filtros={FILTROS_ORIGEM} falhou={dados.falhouLancadas} onTentarDeNovo={dados.tentarDeNovo} />
        </CascaDetalhe>
        {lancamentoAberto}
      </>
    );
  }

  const tamanho =
    Number(area.tamanho_hectares) ||
    (dados.areas || []).map((/** @type {any} */ a) => (String(a.id) === areaId ? Number(a.tamanho_hectares) : 0)).find(Boolean) ||
    null;
  const tipoPorId = (/** @type {unknown} */ id) => (dados.tipos || []).find((/** @type {any} */ t) => String(t.id) === String(id)) || null;

  /** @type {import("@/components/lancar-atividade/servicosDoPasto").LigacoesDosServicos} */
  const ligacoes = { escala: servico.escala, diario: servico.diario, conclusoes: servico.conclusoes };
  const idsDoPlanejamento = new Set(lancadas.filter((l) => l.origem === "planejamento").map((l) => String(l.id)));

  /** Os serviços sem planejamento em andamento (o tipo, o nome e as lançadas de cada um). */
  const semPlanejamento = servicosSemPlanejamentoEmAndamento(dados.avulsos, areaId, tamanho, hoje, {
    ...ligacoes,
    conclusoes: servico.conclusoes.filter((/** @type {any} */ c) => !idsDoPlanejamento.has(String(c.servico_id))),
  }).map((s) => {
    const tipo = tipoPorId(s.tipoId);
    return {
      ...s,
      chave: s.servicoId,
      tipo,
      planejado: false,
      nome: String(tipo?.nome || s.tipoNome || "Atividade").toUpperCase(),
      itens: lancadas.filter((l) => l.origem === "avulsa" && s.ids.includes(String(l.id))),
      idsDoFeito: s.servicosIds,
    };
  });

  // As etapas do planejamento: a que tem serviço em andamento e as outras, planejadas. A etapa que já saiu das pendentes
  // (feita, ou de planejamento fechado) com máquina ainda no serviço continua em andamento até ser concluída.
  const pendentesDeEtapa = new Set(etapas.map((i) => String(i.etapa.id)));
  const encerradas = (dados.processos || [])
    .filter((/** @type {any} */ p) => String(p.area_id ?? "") === areaId)
    .flatMap((/** @type {any} */ p) => (p.etapas || []).filter((/** @type {any} */ e) => !pendentesDeEtapa.has(String(e.id))).map((/** @type {any} */ etapa) => ({ chave: `${p.id}:${etapa.id}`, processo: p, etapa, encerrada: true })));
  const comServico = permissoes.planejamento.lancar ? [...etapas, ...encerradas].map((i) => ({ i, s: servicoDaEtapa(i.etapa, ligacoes, i.encerrada === true) })).filter(({ s }) => s) : [];
  const emServico = new Set(comServico.map(({ i }) => String(i.etapa.id)));
  const etapasPlanejadas = permissoes.planejamento.lancar ? etapas.filter((i) => !emServico.has(String(i.etapa.id))) : [];
  /** As etapas em andamento como serviços (o alvo é a área trabalhada do planejamento ou o pasto). */
  const doPlanejamento = comServico.map(({ i, s }) => {
    const itens = lancadas.filter((l) => l.origem === "planejamento" && String(l.etapa?.id) === String(i.etapa.id));
    const total = Math.round(itens.reduce((soma, l) => soma + (Number(l.quantidade) || 0), 0) * 100) / 100;
    const ultimo = [...itens].sort((x, y) => (String(x.data) < String(y.data) ? 1 : -1))[0] || null;
    const alvo = Number(i.processo?.area_trabalhada_ha) || tamanho || 0;
    return {
      chave: `etapa:${i.etapa.id}`,
      tipoId: String(i.etapa.tipo_atividade_id ?? ""),
      servicoId: s?.servicoId || "",
      servicosIds: s?.servicosIds || [],
      planejado: true,
      frase: i.encerrada ? { texto: t("activities.feita2", "Feita"), atrasada: false } : fraseDaEtapa(i, hoje),
      item: i,
      tipo: tipoPorId(i.etapa.tipo_atividade_id),
      nome: nomeDaEtapa(i.etapa),
      itens,
      total,
      alvo,
      pct: alvo ? Math.round((total / alvo) * 100) : 0,
      ultimo: ultimo ? { ...ultimo, medido_em: ultimo.medido_em || i.etapa.medido_em } : { medido_em: i.etapa.medido_em || "HA" },
      ids: itens.map((l) => String(l.id)),
      // O feito é o da etapa inteira, com o que já foi concluído nela.
      idsDoFeito: itens.map((l) => String(l.id)),
    };
  });

  /** A área feita pelas máquinas dos serviços (o diário) e os dias lançados nele. @param {string[]} servicosIds */
  const doDiario = (servicosIds) => {
    const maquinas = new Set(servico.escala.filter((/** @type {any} */ m) => servicosIds.includes(String(m.servico_id))).map((/** @type {any} */ m) => String(m.id)));
    const registros = servico.diario.filter((/** @type {any} */ r) => maquinas.has(String(r.maquina_servico_id)));
    return {
      area: registros.reduce((/** @type {number} */ s, /** @type {any} */ r) => s + areaFeita(r), 0),
      datas: registros.map((/** @type {any} */ r) => String(r.data || "").slice(0, 10)).filter(Boolean),
    };
  };
  /** O serviço com o que as máquinas fizeram somado. @param {any} s */
  const comDiario = (s) => {
    const diario = doDiario(s.idsDoFeito);
    const total = Math.round((s.total + diario.area) * 100) / 100;
    return { ...s, total, pct: s.alvo ? Math.round((total / s.alvo) * 100) : 0, datasDiario: diario.datas };
  };
  const concluidos = new Map(servico.conclusoes.map((/** @type {any} */ c) => [String(c.servico_id), c]));
  /** @type {any[]} */
  const servicosSemPlanejamento = semPlanejamento.map(comDiario);
  /** @type {any[]} */
  const servicosDoPlanejamento = doPlanejamento.map(comDiario);
  const servicos = [...servicosDoPlanejamento, ...servicosSemPlanejamento];
  /**
   * O serviço da tela: pela chave, por um lançamento dele (a chave muda se ele ganha máquina em outro lançamento) ou,
   * recém-começado, pelo tipo.
   * @param {string} chave
   */
  const acharServico = (chave) => servicos.find((s) => s.chave === chave) || servicos.find((s) => s.ids.includes(chave)) || servicosSemPlanejamento.find((s) => s.tipoId === chave) || null;

  // Um serviço só em andamento: o painel abre direto nele (uma vez, depois de ler o planejamento, os lançamentos sem
  // planejamento e as máquinas dos serviços).
  if (!jaDecidiuAbertura && tela === "quadros" && !dados.carregandoProcessos && !lendoAvulsos && !servico.carregando) {
    setJaDecidiuAbertura(true);
    if (servicos.length === 1 && animInicial) {
      setAnim("empurrar");
      setPainel("fechada");
      setTela({ andamento: servicos[0].chave });
    }
  }

  const descanso = descansoDoPasto(
    [
      ...lancadas,
      ...servico.conclusoes
        .filter((/** @type {any} */ c) => String(c.area_id) === areaId)
        .map((/** @type {any} */ c) => ({ tipo_id: c.tipo_atividade_id, data: c.data, quantidade: 1 })),
    ],
    dados.tipos,
    hoje,
  );

  /** "ROÇADA · PASTO 2" do serviço (para dizer onde a máquina está em uso). @param {unknown} servicoId */
  const nomeDoServico = (servicoId) => {
    const id = String(servicoId || "");
    for (const p of dados.processos || []) {
      for (const e of p.etapas || []) {
        if ((e.apontamentos || []).some((/** @type {any} */ a) => String(a.id) === id)) return `${String(e.tipo_atividade_nome || "").toUpperCase()} · ${p.area_nome || ""}`;
      }
    }
    const avulso = (dados.avulsos || []).find((/** @type {any} */ a) => String(a.id) === id);
    return avulso ? `${String(avulso.tipo_atividade_nome || "").toUpperCase()} · ${avulso.area_nome || ""}` : t("activities.outroServico", "outro serviço");
  };
  /** O lançamento sem planejamento do tipo, no pasto (travado). @param {any} tipo */
  const lancamentoDoTipo = (tipo) =>
    lancamentoSemPlanejamento({ area: { id: areaId, nome, tamanho_hectares: area.tamanho_hectares }, tipo, pastoFixo: true }, dados.avulsos, hoje);

  if (typeof tela === "object" && "andamento" in tela && tela.andamento) {
    const atual = acharServico(tela.andamento);
    if (atual) {
      return (
        <ServicoEmAndamento
          atual={atual}
          areaId={areaId}
          nome={nome}
          setor={setor}
          dados={dados}
          hoje={hoje}
          usuario={usuario}
          servico={servico}
          podeLancar={permissoes.lancar}
          permissoes={permissoes}
          fazenda={fazenda}
          painel={painel}
          setPainel={setPainel}
          erro={erro}
          setErro={setErro}
          anim={anim}
          concluidos={concluidos}
          nomeDoServico={nomeDoServico}
          onLancar={setLancamento}
          lancamentoDoTipo={lancamentoDoTipo}
          onVoltar={() => ir("quadros", "voltar")}
          onAbrirLancada={(item) => {
            setVoltarDaLancada({ andamento: atual.chave });
            ir({ lancada: item }, "empurrar");
          }}
          lancamentoAberto={lancamentoAberto}
        />
      );
    }
  }

  if (tela === "nova" || tela === "nova-servico") {
    const grupos = tiposPorGrupo(tiposEmOrdem(dados.tipos), area.tipo_cultura);
    const busca = semAcento(escolha.busca).trim();
    const servicoDoTipo = (/** @type {any} */ tipo) => servicos.find((s) => String(s.tipo?.id || s.tipoId) === String(tipo.id));
    /** Começa o serviço do tipo, ou abre o que já está aberto no pasto. @param {any} tipo */
    const comecar = (tipo) => {
      const aberto = servicoDoTipo(tipo);
      if (aberto) {
        notifySuccess(t("activities.jaEstaEmAndamento", "Já está em andamento"), t("activities.esteServicoJaEstaAbertoNestePasto", "Este serviço já está aberto neste pasto: abrindo ele."));
        setPainel("fechada");
        ir({ andamento: aberto.chave }, "empurrar");
        return;
      }
      setLancamento({ ...lancamentoDoTipo(tipo), iniciar: true });
    };

    if (tela === "nova") {
      const lista = gruposDaPesquisa(grupos, busca);
      const confirmar = () => {
        const tipos = grupos.get(String(escolha.grupo)) || [];
        if (tipos.length === 1) {
          comecar(tipos[0]);
          return;
        }
        setEscolha((e) => ({ ...e, tipo: null, busca: "" }));
        ir("nova-servico", "empurrar");
      };
      return (
        <>
          <CascaDetalhe
            titulo={t("activities.novaAtividade", "Nova atividade")}
            sub={nome}
            onVoltar={() => ir("quadros", "voltar")}
            chaveTela="nova"
            anim={anim}
            rodape={<RodapeBotoes itens={[{ chave: "confirmar", rotulo: t("common.confirmar", "Confirmar"), tom: "verde", desabilitado: !escolha.grupo || !grupos.has(String(escolha.grupo)), onClick: confirmar }]} />}
            data-testid="atividade-tela-nova"
          >
            <div className="mk-atp">
              <div className="mk-atp__pergunta">{t("activities.oQueFoiFeito", "O que foi feito?")}</div>
              <input
                className="mk-atp__busca"
                type="search"
                placeholder={t("common.pesquisar2", "Pesquisar")}
                value={escolha.busca}
                onChange={(e) => setEscolha((x) => ({ ...x, busca: e.target.value }))}
                aria-label={t("activities.buscarOperacao", "Buscar operação")}
              />
              {lista.length ? (
                <div className="mk-atp__lista" role="radiogroup" aria-label={t("activities.operacao", "Operação")}>
                  {lista.map(([grupo, tipos]) => (
                    <button
                      key={grupo}
                      type="button"
                      role="radio"
                      aria-checked={escolha.grupo === grupo}
                      className="mk-atp__linha mk-atp__opcao"
                      onClick={() => setEscolha((x) => ({ ...x, grupo }))}
                      data-testid="atividade-operacao"
                    >
                      <span className="mk-atp__radio" aria-hidden />
                      <span className="mk-atp__linha-txt">
                        <strong>{nomeDoGrupo(grupo)}</strong>
                        <small>
                          {tipos
                            .slice(0, 3)
                            .map((t) => String(t.nome).toLowerCase())
                            .join(", ")}
                          {tipos.length > 3 ? "…" : ""}
                        </small>
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="mk-atp__vazio">{t("activities.nadaEncontrado", "Nada encontrado.")}</div>
              )}
            </div>
          </CascaDetalhe>
          {lancamentoAberto}
        </>
      );
    }

    const tiposDoGrupo = (grupos.get(String(escolha.grupo)) || []).filter((t) => !busca || semAcento(t.nome).includes(busca));
    const escolhido = tiposDoGrupo.find((t) => String(t.id) === escolha.tipo) || null;
    return (
      <>
        <CascaDetalhe
          titulo={nomeDoGrupo(String(escolha.grupo || t("activities.novaAtividade", "Nova atividade")))}
          sub={nome}
          onVoltar={() => {
            setEscolha((x) => ({ ...x, busca: "" }));
            ir("nova", "voltar");
          }}
          chaveTela="nova-servico"
          anim={anim}
          rodape={<RodapeBotoes itens={[{ chave: "confirmar", rotulo: t("common.confirmar", "Confirmar"), tom: "verde", desabilitado: !escolhido, onClick: () => (escolhido ? comecar(escolhido) : null) }]} />}
          data-testid="atividade-tela-servico"
        >
          <div className="mk-atp">
            <div className="mk-atp__pergunta">{t("activities.qualServico", "Qual serviço?")}</div>
            <div className="mk-atp__lista" role="radiogroup" aria-label={t("activities.servico", "Serviço")}>
              {tiposDoGrupo.map((tt) => (
                <button
                  key={tt.id}
                  type="button"
                  role="radio"
                  aria-checked={escolha.tipo === String(tt.id)}
                  className="mk-atp__linha mk-atp__opcao"
                  onClick={() => setEscolha((x) => ({ ...x, tipo: String(tt.id) }))}
                  data-testid="atividade-quadro-tipo"
                >
                  <span className="mk-atp__radio" aria-hidden />
                  <span className="mk-atp__linha-txt">
                    <strong>
                      {nomeDoGrupo(String(tt.nome || ""))}
                      {servicoDoTipo(tt) ? <span className="mk-atp__pilula mk-atp__pilula--mini">{t("activities.emAndamento", "Em andamento")}</span> : null}
                    </strong>
                    <small>{detalheDoTipo(tt)}</small>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </CascaDetalhe>
        {lancamentoAberto}
      </>
    );
  }

  // ─── o painel do pasto ───────────────────────────────────────────────────
  const emAndamento = servicos.length;
  const ultima = lancadas.length ? [...lancadas].sort((x, y) => (String(x.data) < String(y.data) ? 1 : -1))[0] : null;
  const diasSem = diasSemAtividade(ultima, hoje);
  const ano = String(hoje || "").slice(0, 4);
  const doAno = lancadas.filter((l) => String(l.data || "").startsWith(ano));
  const custoDoAno = custoDoAnoDasLancadas(lancadas, ano);
  const abas = [
    { id: "resumo", rotulo: t("common.resumo", "Resumo") },
    { id: "andamento", rotulo: t("activities.emAndamento", "Em andamento"), badge: emAndamento },
    ...(etapasPlanejadas.length ? [{ id: "planejadas", rotulo: t("activities.planejadas", "Planejadas"), badge: etapasPlanejadas.length }] : []),
    { id: "historico", rotulo: t("common.historico", "Histórico"), badge: lancadas.length },
  ];
  const abaAtiva = abas.some((a) => a.id === aba) ? aba : "resumo";
  const abrirServico = (/** @type {string} */ chave) => {
    setPainel("fechada");
    ir({ andamento: chave }, "empurrar");
  };

  const listaEmAndamento = (
    <div className="mk-atp__lista">
      {servicosDoPlanejamento.map((s) => (
        <button key={s.chave} type="button" className="mk-atp__linha" onClick={() => abrirServico(s.chave)} data-testid="atividade-quadro-andamento">
          <span className="mk-atp__ic">
            <IconeDaEtapa size={20} aria-hidden />
          </span>
          <span className="mk-atp__linha-txt">
            <strong>{s.nome}</strong>
            <small className={s.frase.atrasada ? "is-alerta" : ""}>{tn("activities.doPlanejamento", "Do planejamento · {{texto}}", { texto: s.frase.texto })}</small>
          </span>
          <Seta size={18} aria-hidden />
        </button>
      ))}
      {servicosSemPlanejamento.map((s) => (
        <button key={s.chave} type="button" className="mk-atp__linha" onClick={() => abrirServico(s.chave)} data-testid="atividade-quadro-andamento">
          <span className="mk-atp__ic">
            <IconeDaAtividade size={20} aria-hidden />
          </span>
          <span className="mk-atp__linha-txt">
            <strong>{s.nome}</strong>
            <small>
              {tn("activities.deHaUltimoEm", "{{total}} de {{alvo}} ha · último em {{data}}", { total: numeroComCasas(s.total), alvo: numeroComCasas(s.alvo), data: diaBr(s.ultimo?.data) })}
            </small>
            <span className="mk-atp__barra">
              <i style={{ width: `${Math.min(100, s.pct)}%` }} />
            </span>
          </span>
          <span className="mk-atp__linha-val">{s.pct}%</span>
          <Seta size={18} aria-hidden />
        </button>
      ))}
    </div>
  );
  const nadaEmAndamento = <div className="mk-atp__vazio">{t("activities.nadaEmAndamentoNestePasto", "Nada em andamento neste pasto.")}</div>;

  const pilulas = [
    ...(permissoes.lancar
      ? [
          {
            chave: "nova",
            rotulo: t("activities.novaAtividade", "Nova atividade"),
            icone: Mais,
            principal: true,
            onClick: () => {
              setEscolha({ grupo: null, tipo: null, busca: "" });
              ir("nova", "empurrar");
            },
            testId: "atividade-nova",
          },
        ]
      : []),
    { chave: "historico", rotulo: t("common.historico", "Histórico"), icone: IconeDoHistorico, selo: lancadas.length, onClick: () => setAba("historico"), testId: "atividade-quadro-lancadas" },
  ];

  return (
    <>
      <CascaDetalhe
        titulo={nome}
        sub={t("activities.atividades", "Atividades")}
        onVoltar={onSair}
        chaveTela="atividades"
        anim={anim}
        cabecalhoDoCorpo={<Abas abas={abas} ativa={abaAtiva} onMudar={setAba} rotulo={t("activities.secoesDasAtividadesDoPasto", "Seções das atividades do pasto")} />}
        rodape={<RodapePilulas itens={pilulas} rotulo={t("activities.acoesDasAtividades", "Ações das atividades")} />}
        data-testid="atividade-tela-quadros"
      >
        <div className="mk-atp mk-atp--detalhe">
          {dados.carregandoProcessos ? <Nota>{t("activities.lendoOPlanejamento", "Lendo o planejamento…")}</Nota> : null}
          {dados.falhouLancadas ? <ErroDeLeitura texto={t("activities.naoDeuParaLerAsAtividadesConfira", "Não deu para ler as atividades. Confira a internet.")} onTentarDeNovo={dados.tentarDeNovo} /> : null}
          {abaAtiva === "resumo" ? (
            <>
              <Kpis
                colunas={4}
                textoAutomatico
                itens={[
                  { chave: "and", rotulo: t("activities.emAndamento", "Em andamento"), valor: String(emAndamento) },
                  { chave: "plan", rotulo: t("activities.planejadas", "Planejadas"), valor: String(etapasPlanejadas.length) },
                  { chave: "ano", rotulo: t("activities.lancadasEm", "Lançadas em {{ano}}", { ano }), valor: String(doAno.length) },
                  { chave: "dias", rotulo: t("activities.diasSemAtividade", "Dias sem atividade"), valor: diasSem === null ? "—" : String(diasSem), cor: diasSem !== null && diasSem > 90 ? COR_DE_PERIGO : null },
                ]}
              />
              {descanso ? (
                <div className="mk-atp__descanso" data-testid="atividade-descanso">
                  <strong>{tn("activities.pastoEmDescansoAte", "Pasto em descanso até {{ate}}", { ate: diaBr(descanso.ate) })}</strong>
                  <span>
                    {tn("activities.faltamDiasEmDias", { one: "Faltam {{count}} dia · {{tipoNome}} em {{data}} ({{dias}} dias)", other: "Faltam {{count}} dias · {{tipoNome}} em {{data}} ({{dias}} dias)" }, { count: descanso.faltam, tipoNome: descanso.tipoNome.toUpperCase(), data: diaBr(descanso.data), dias: descanso.dias })}
                  </span>
                  <small>{t("activities.prazoCadastradoPelaFazendaNoTipoDa", "Prazo cadastrado pela fazenda no tipo da atividade. Não é carência de bula.")}</small>
                </div>
              ) : null}
              <SecaoDetalhe titulo={t("activities.ultimaAtividade", "Última atividade")}>
                {ultima ? (
                  <Cartao
                    icone={IconeDaAtividade}
                    titulo={String(ultima.tipo_nome || "").toUpperCase()}
                    sub={ultima.origem === "planejamento" ? t("activities.doPlanejamento2", "Do planejamento") : t("activities.semPlanejamento", "Sem planejamento")}
                    chip={<Chip tom="neutro">{diaBr(ultima.data)}</Chip>}
                  >
                    <Grade>
                      <Celula textoAutomatico rotulo={t("activities.feito", "Feito")} valor={ultima.quantidade != null ? `${numeroComCasas(ultima.quantidade)} ${unidadeCurta(ultima.medido_em)}` : "—"} />
                      <Celula textoAutomatico rotulo={t("activities.custo", "Custo")} valor={Number(ultima.custo?.total) ? comSimbolo(numeroComCasas(ultima.custo.total, casasDaEmpresa())) : "—"} />
                      <Celula textoAutomatico rotulo={t("activities.operador", "Operador")} valor={operadorDaLancada(ultima)} />
                    </Grade>
                  </Cartao>
                ) : (
                  <div className="mk-atp__vazio">{t("activities.nadaLancadoNestePastoAinda", "Nada lançado neste pasto ainda.")}</div>
                )}
              </SecaoDetalhe>
              <SecaoDetalhe titulo={t("activities.emAndamento", "Em andamento")}>{emAndamento > 0 ? listaEmAndamento : nadaEmAndamento}</SecaoDetalhe>
              <SecaoDetalhe titulo={t("activities.custoEm", "Custo em {{ano}}", { ano })}>
                <Kpis
                  colunas={2}
                  itens={[
                    { chave: "c", rotulo: t("activities.total", "Total"), valor: custoDoAno ? comSimbolo(numeroComCasas(custoDoAno, casasDaEmpresa())) : "—" },
                    { chave: "ha", rotulo: t("activities.porHectare", "Por hectare"), valor: custoDoAno && tamanho ? comSimbolo(numeroComCasas(custoDoAno / tamanho, casasDaEmpresa())) : "—" },
                  ]}
                />
              </SecaoDetalhe>
            </>
          ) : null}
          {abaAtiva === "andamento" ? (emAndamento > 0 ? listaEmAndamento : nadaEmAndamento) : null}
          {abaAtiva === "planejadas" ? (
            <div className="mk-atp__lista">
              {etapasPlanejadas.map((i) => {
                const frase = fraseDaEtapa(i, hoje);
                return (
                  <button key={i.chave} type="button" className="mk-atp__linha" onClick={() => setLancamento(lancamentoDoPlanejamento(i, hoje))} data-testid="atividade-quadro-etapa">
                    <span className="mk-atp__ic">
                      <IconeDaEtapa size={20} aria-hidden />
                    </span>
                    <span className="mk-atp__linha-txt">
                      <strong>{nomeDaEtapa(i.etapa)}</strong>
                      <small className={frase.atrasada ? "is-alerta" : ""}>{tn("activities.iniciar", "Iniciar · {{texto}}", { texto: frase.texto })}</small>
                    </span>
                    <Seta size={18} aria-hidden />
                  </button>
                );
              })}
            </div>
          ) : null}
          {abaAtiva === "historico" ? (
            <ListaDeLancadas
              mais={dados.mais}
              itens={lancadas}
              filtro={filtro}
              onFiltro={setFiltro}
              onAbrir={(i) => {
                setVoltarDaLancada("quadros");
                ir({ lancada: i }, "empurrar");
              }}
              carregando={dados.carregandoProcessos}
              filtros={FILTROS_ORIGEM}
              falhou={dados.falhouLancadas}
              onTentarDeNovo={dados.tentarDeNovo}
            />
          ) : null}
        </div>
      </CascaDetalhe>
      {lancamentoAberto}
    </>
  );
}

/**
 * O serviço em andamento no pasto e as telas das máquinas dele (colocar máquina, a máquina, o dia, o deslocamento, a
 * troca de implemento, os insumos, o abastecimento, a manutenção e a conclusão). Quem grava é `servico` (as máquinas
 * do serviço da fazenda, `useMaquinasDoServico`).
 * @param {{
 *   atual: any, areaId: string, nome: string, setor: string, dados: any, hoje: string, usuario: any, servico: any, podeLancar: boolean,
 *   permissoes: ReturnType<typeof usePermissoesDeAtividade>, fazenda: string,
 *   painel: PainelDasMaquinas, setPainel: (p: PainelDasMaquinas) => void, erro: string|null, setErro: (e: string|null) => void,
 *   anim: "empurrar" | "voltar" | null, concluidos: Map<string, any>, nomeDoServico: (id: unknown) => string,
 *   onLancar: (lancamento: any) => void, lancamentoDoTipo: (tipo: any) => any, onVoltar: () => void, onAbrirLancada: (item: any) => void,
 *   lancamentoAberto: React.ReactNode,
 * }} props
 */
function ServicoEmAndamento({
  atual,
  areaId,
  nome,
  setor,
  dados,
  hoje,
  usuario,
  servico,
  podeLancar,
  permissoes,
  fazenda,
  painel,
  setPainel,
  erro,
  setErro,
  anim,
  concluidos,
  nomeDoServico,
  onLancar,
  lancamentoDoTipo,
  onVoltar,
  onAbrirLancada,
  lancamentoAberto,
}) {
  const datas = [...atual.itens.map((/** @type {any} */ l) => String(l.data || "").slice(0, 10)), ...(atual.datasDiario || [])].filter(Boolean).sort();
  const custo = custoDasLancadas(atual.itens);
  const unidade = unidadeCurta(atual.ultimo?.medido_em);
  // `servicoId` é onde se grava; `servicosIds`, todos os lançamentos deste serviço que têm máquina, diário ou conclusão.
  const servicoId = String(atual.servicoId || "");
  const doServico = (/** @type {unknown} */ id) => atual.servicosIds.includes(String(id));
  const pedeMaquina = atual.tipo?.pede_maquina !== false;
  const op = opcoesDoServico(dados, usuario);
  const maquinas = servico.escala.filter((/** @type {any} */ m) => doServico(m.servico_id) && m.ativo !== false);
  // D-PROD-643: as que saíram do serviço continuam visíveis (só leitura), com os dias delas.
  const saidas = servico.escala.filter((/** @type {any} */ m) => doServico(m.servico_id) && m.ativo === false);
  const diasDaMaquina = (/** @type {any} */ m) =>
    servico.diario
      .filter((/** @type {any} */ r) => String(r.maquina_servico_id) === String(m.id))
      .sort((/** @type {any} */ x, /** @type {any} */ y) => (String(x.data) < String(y.data) ? 1 : -1));
  const subDaMaquina = `${atual.nome} · ${nome}`;
  const perdas = servico.diario
    .filter((/** @type {any} */ r) => (tipoDoRegistro(r) === "perda" || tipoDoRegistro(r) === "descarte") && doServico(r.origem_servico_id || ""))
    .reduce((/** @type {number} */ s, /** @type {any} */ r) => s + (Number(String(r.litros || "").replace(",", ".")) || 0), 0);
  const p = /** @type {any} */ (painel);
  const maquina = (typeof painel === "object" && [...maquinas, ...saidas].find((/** @type {any} */ m) => String(m.id) === String(p.maquina))) || null;

  if (pedeMaquina && podeLancar && (painel === "aberta" || (painel === "auto" && !maquinas.length))) {
    return (
      <TelaAdicionarMaquina
        emUso={
          new Map(
            servico.escala
              .filter((/** @type {any} */ m) => m.ativo !== false && !doServico(m.servico_id) && !concluidos.has(String(m.servico_id)))
              .map((/** @type {any} */ m) => [String(m.bem_id), nomeDoServico(m.servico_id)]),
          )
        }
        sub={[setor, nome].filter(Boolean).join(" · ")}
        op={op}
        enviando={servico.escalar.isPending}
        onConfirmar={(/** @type {any} */ escolhida) =>
          servico.escalar.mutate({ ...escolhida, servico_id: servicoId, area_id: areaId, tipo_atividade_id: atual.tipoId }, { onSuccess: () => setPainel("fechada") })
        }
        onVoltar={() => setPainel("fechada")}
        onDepois={maquinas.length ? null : () => setPainel("fechada")}
      />
    );
  }

  const cadastro = (maquina && (dados.maquinas ?? []).find((/** @type {any} */ m) => String(m.id) === String(maquina.bem_id))) || null;
  const voltarParaMaquina = () => {
    setErro(null);
    setPainel({ maquina: maquina.id });
  };
  /**
   * D-PROD-643: o servidor recusou com o salto do medidor: pergunta se a leitura está certa (`true` = gravar mesmo assim).
   * @param {unknown} e @returns {Promise<boolean>}
   */
  const confirmarSalto = (e) =>
    /** @type {any} */ (e)?.details?.reason === "salto_grande"
      ? confirmar({ titulo: t("activities.confirmarALeitura", "Confirmar a leitura?"), descricao: getApiErrorMessage(e, t("activities.oUsoPassaDoSaltoMaximoDo", "O uso passa do salto máximo do medidor.")), textoConfirmar: t("common.confirmar", "Confirmar"), textoCancelar: t("activities.corrigir", "Corrigir") })
      : Promise.resolve(false);
  /** Grava o registro do diário e volta para a máquina (a troca de implemento já troca na máquina do serviço, no mesmo envio). @param {any} registro */
  const gravarEVoltar = (registro) => {
    setErro(null);
    servico.lancarDia.mutate(
      { ...registro, maquina_servico_id: maquina.id, operation_id: novoOperationIdDoDiario() },
      {
        onSuccess: () => {
          voltarParaMaquina();
        },
        onError: (/** @type {unknown} */ e) =>
          // D-PROD-643: o uso acima do salto máximo do medidor volta para a pessoa confirmar a leitura.
          confirmarSalto(e).then((ok) => (ok ? gravarEVoltar({ ...registro, confirmar_salto: true }) : setErro(getApiErrorMessage(e, t("activities.naoFoiPossivelGravar", "Não foi possível gravar."))))),
      },
    );
  };

  if (maquina && p.dia) {
    const dia = diasDaMaquina(maquina).find((/** @type {any} */ r) => String(r.id) === String(p.dia));
    const voltarParaODia = () => {
      setErro(null);
      setPainel({ maquina: maquina.id, dia: p.dia });
    };
    // D-PROD-644: a correção sem estorno (o próprio registro muda; o estoque é ajustado por dentro).
    if (dia && p.corrigir && permissoes.editar) {
      /** @param {Record<string, any>} campos @param {boolean} confirmado */
      const corrigirComo = (campos, confirmado) =>
        servico.corrigirRegistro.mutate(
          { id: String(dia.id), campos, confirmarSalto: confirmado },
          {
            onSuccess: voltarParaODia,
            onError: (/** @type {unknown} */ e) =>
              confirmarSalto(e).then((ok) => (ok ? corrigirComo(campos, true) : setErro(getApiErrorMessage(e, t("activities.naoFoiPossivelCorrigir", "Não foi possível corrigir."))))),
          },
        );
      return (
        <TelaCorrigirRegistro
          registro={dia}
          op={op}
          cadastro={cadastro}
          sub={subDaMaquina}
          hoje={hoje}
          enviando={servico.corrigirRegistro.isPending}
          erro={erro}
          onVoltar={voltarParaODia}
          onGravar={(/** @type {Record<string, any>} */ campos) => {
            setErro(null);
            corrigirComo(campos, false);
          }}
        />
      );
    }
    if (dia) {
      return (
        <TelaDiaLancado
          dia={dia}
          op={op}
          cadastro={cadastro}
          produtos={dados.produtos ?? []}
          sub={subDaMaquina}
          onVoltar={voltarParaMaquina}
          excluindo={servico.excluirRegistro.isPending}
          onCorrigir={permissoes.editar && !dia._aguardando ? () => setPainel({ maquina: maquina.id, dia: dia.id, corrigir: true }) : null}
          onExcluir={
            permissoes.excluir
              ? async () => {
                  const ok = await confirmarExclusao(t("activities.oRegistroSaiDoDiarioOQue", "O registro sai do diário. O que saiu do estoque volta sozinho."), { titulo: t("activities.excluirORegistro", "Excluir o registro?"), textoConfirmar: t("common.excluir", "Excluir") });
                  if (ok) {
                    servico.excluirRegistro.mutate(String(dia.id), {
                      onSuccess: voltarParaMaquina,
                      onError: (/** @type {unknown} */ e) => setErro(getApiErrorMessage(e, t("common.naoFoiPossivelExcluir", "Não foi possível excluir."))),
                    });
                  }
                }
              : null
          }
        />
      );
    }
  }
  if (maquina && (p.acao === "deslocamento" || p.acao === "fechar-deslocamento")) {
    return (
      <TelaDeslocamento
        item={maquina}
        aberto={deslocamentoAberto(diasDaMaquina(maquina))}
        op={op}
        cadastro={cadastro}
        sub={subDaMaquina}
        hoje={hoje}
        enviando={servico.lancarDia.isPending || servico.fecharDesloc.isPending}
        erro={erro}
        onVoltar={voltarParaMaquina}
        onGravar={(/** @type {any} */ r) => {
          if (!r.fechar) return gravarEVoltar(r);
          setErro(null);
          const fecharComo = (/** @type {boolean} */ confirmado) =>
            servico.fecharDesloc.mutate(
              { id: r.id, horaFim: r.horaFim, leituraFim: r.leituraFim, confirmarSalto: confirmado },
              {
                onSuccess: voltarParaMaquina,
                onError: (/** @type {unknown} */ e) =>
                  confirmarSalto(e).then((ok) => (ok ? fecharComo(true) : setErro(getApiErrorMessage(e, t("activities.naoFoiPossivelFechar", "Não foi possível fechar."))))),
              },
            );
          return fecharComo(false);
        }
        }
      />
    );
  }
  if (maquina && p.acao === "trocar-implemento") {
    return <TelaTrocarImplemento item={maquina} op={op} sub={subDaMaquina} hoje={hoje} enviando={servico.lancarDia.isPending} erro={erro} onVoltar={voltarParaMaquina} onGravar={gravarEVoltar} />;
  }
  if (maquina && p.lancarDia) {
    const finais = servico.diario
      .filter((/** @type {any} */ r) => String(r.maquina_servico_id) === String(maquina.id))
      .map((/** @type {any} */ r) => Number(String(r.horimetro_final ?? "").replace(",", ".")))
      .filter((/** @type {number} */ n) => Number.isFinite(n) && n > 0);
    return (
      <TelaLancarDia
        item={maquina}
        ultimoFinal={finais.length ? Math.max(...finais) : null}
        falta={atual.alvo ? Math.max(0, Math.round((atual.alvo - atual.total) * 100) / 100) : null}
        op={op}
        cadastro={cadastro}
        sub={subDaMaquina}
        hoje={hoje}
        enviando={servico.lancarDia.isPending}
        erro={erro}
        onVoltar={voltarParaMaquina}
        onGravar={gravarEVoltar}
      />
    );
  }
  /** Grava o registro dos insumos e fica na tela (ela segue para o passo seguinte). @param {any} registro @param {(() => void)} [depois] */
  const gravarEFicar = (registro, depois) => {
    setErro(null);
    servico.lancarDia.mutate(
      { ...registro, maquina_servico_id: maquina.id, operation_id: novoOperationIdDoDiario() },
      { onSuccess: () => depois?.(), onError: (/** @type {unknown} */ e) => setErro(getApiErrorMessage(e, t("activities.naoFoiPossivelGravar", "Não foi possível gravar."))) },
    );
  };
  if (maquina && p.acao === "calda") {
    return (
      <TelaInsumos
        item={maquina}
        servicoId={String(maquina.servico_id)}
        nomeDoServico={nomeDoServico}
        registros={servico.diario}
        escala={servico.escala}
        op={op}
        implementosCadastro={dados.implementos ?? []}
        produtos={dados.produtos ?? []}
        depositos={dados.depositos ?? []}
        hoje={hoje}
        sub={subDaMaquina}
        enviando={servico.lancarDia.isPending}
        erro={erro}
        onGravar={gravarEFicar}
        onVoltar={voltarParaMaquina}
      />
    );
  }
  if (maquina && p.acao === "abastecimento") {
    return (
      <TelaAbastecimento
        item={maquina}
        fazenda={fazenda}
        sub={subDaMaquina}
        hoje={hoje}
        onGravado={() => {
          servico.reler();
          voltarParaMaquina();
        }}
        onVoltar={voltarParaMaquina}
      />
    );
  }
  // D-PROD-644: a manutenção do bem (com as peças do estoque e o plano de preventiva), lançada daqui com a máquina do serviço.
  if (maquina && p.acao === "manutencao" && permissoes.manutencao.ver) {
    return (
      <ManutencaoDoBem
        bem={bemDasTelas({ ...(cadastro || {}), id: maquina.bem_id, nome: cadastro?.nome || maquina.bem_nome || "" })}
        fazenda={fazenda}
        hoje={hoje}
        produtos={dados.produtos ?? []}
        depositos={dados.depositos ?? []}
        permissoes={permissoes.manutencao}
        maquinaServicoId={String(maquina.id)}
        sub={subDaMaquina}
        onVoltar={voltarParaMaquina}
        onHistorico={permissoes.ver ? () => setPainel({ maquina: maquina.id, acao: "historico" }) : null}
      />
    );
  }
  // D-PROD-643: o histórico da máquina (em todos os serviços, inclusive os que ela saiu).
  if (maquina && p.acao === "historico" && permissoes.ver) {
    return (
      <TelaHistoricoDaMaquina
        bemId={String(maquina.bem_id)}
        nome={nomesDaMaquina(maquina, op).maq}
        fazenda={fazenda}
        hoje={hoje}
        op={op}
        sub={subDaMaquina}
        onVoltar={voltarParaMaquina}
      />
    );
  }
  if (painel === "concluir") {
    return (
      <TelaConcluirServico
        servico={atual}
        op={op}
        usuario={usuario}
        sub={subDaMaquina}
        hoje={hoje}
        enviando={servico.concluir.isPending}
        erro={erro}
        onVoltar={() => {
          setErro(null);
          setPainel("fechada");
        }}
        onGravar={(/** @type {any} */ conclusao) =>
          servico.concluir.mutate(
            { ...conclusao, servico_id: servicoId, servicos_ids: atual.servicosIds, area_id: areaId, tipo_atividade_id: atual.tipoId },
            {
              onSuccess: () => {
                // As máquinas saem do serviço na própria conclusão, no servidor.
                setPainel("fechada");
                onVoltar();
              },
              onError: (/** @type {unknown} */ e) => setErro(getApiErrorMessage(e, t("activities.naoFoiPossivelConcluir", "Não foi possível concluir."))),
            },
          )
        }
      />
    );
  }
  if (maquina) {
    return (
      <TelaMaquinaDoServico
        saldoTanque={saldoDoTanque(String(maquina.implemento_bem_id || ""), servico.diario, servico.escala).saldo}
        item={maquina}
        dias={diasDaMaquina(maquina)}
        op={op}
        cadastro={cadastro}
        sub={subDaMaquina}
        podeLancar={podeLancar && maquina.ativo !== false}
        podeManutencao={permissoes.manutencao.ver}
        podeHistorico={permissoes.ver}
        onVoltar={() => setPainel("fechada")}
        onAcao={(/** @type {string} */ acao) => setPainel(acao === "dia" ? { maquina: maquina.id, lancarDia: true } : { maquina: maquina.id, acao })}
        onAbrirDia={(/** @type {any} */ dia) => setPainel({ maquina: maquina.id, dia: dia.id })}
        onTirar={async () => {
          const ok = await confirmarExclusao(t("activities.osDiasJaLancadosContinuamNoDiario", "Os dias já lançados continuam no diário."), { titulo: t("activities.tirarAMaquinaDoServico", "Tirar a máquina do serviço?"), textoConfirmar: t("activities.tirar", "Tirar") });
          if (ok) servico.editar.mutate({ id: maquina.id, dados: { ativo: false } }, { onSuccess: () => setPainel("fechada") });
        }}
      />
    );
  }

  // ─── o serviço ───────────────────────────────────────────────────────────
  const semMaquinas = maquinas.length > 0;
  const lancarOQueFoiFeito = () => {
    if (atual.planejado) onLancar({ ...lancamentoDoPlanejamento(atual.item, hoje), semMaquinas });
    else if (atual.tipo) onLancar({ ...lancamentoDoTipo(atual.tipo), semMaquinas });
  };
  const podeAgir = podeLancar && Boolean(atual.tipo || atual.planejado);
  /** @type {import("@/components/mapa/detalhes-lote/blocos").BotaoRodape[]} */
  const botoes = !podeAgir
    ? []
    : pedeMaquina
      ? [{ chave: "maquina", rotulo: t("activities.adicionarMaquina", "Adicionar máquina"), tom: maquinas.length ? "branco" : "verde", onClick: () => setPainel("aberta") }]
      : [{ chave: "continuar", rotulo: t("activities.lancarOQueFoiFeito", "Lançar o que foi feito"), tom: "verde", onClick: lancarOQueFoiFeito }];
  if (podeAgir) botoes.push({ chave: "concluir", rotulo: t("common.concluir", "Concluir"), tom: atual.pct >= PCT_DE_CHEGOU ? "verde" : "branco", onClick: () => setPainel("concluir") });

  return (
    <>
      <CascaDetalhe
        titulo={atual.nome}
        sub={nome}
        onVoltar={onVoltar}
        chaveTela={`andamento-${atual.planejado ? atual.chave : atual.tipoId}`}
        anim={anim}
        rodape={botoes.length ? <RodapeBotoes itens={botoes} /> : null}
        data-testid="atividade-tela-andamento"
      >
        <div className="mk-atp">
          <div className="mk-atp__situacao">
            <span className="mk-atp__pilula">{t("activities.emAndamento", "Em andamento")}</span>
            <span className={atual.frase?.atrasada ? "is-alerta" : ""}>{atual.planejado ? t("activities.doPlanejamento", "Do planejamento · {{texto}}", { texto: atual.frase?.texto || "" }) : t("activities.semPlanejamento", "Sem planejamento")}</span>
          </div>
          {atual.pct >= PCT_DE_CHEGOU ? (
            <div className="mk-atp__aviso" data-testid="servico-chegou">
              <strong>
                {tn("activities.chegouNoTamanhoDoPastoDe", "Chegou no tamanho do pasto ({{total}} de {{alvo}} {{unidade}}).", { total: numeroComCasas(atual.total), alvo: numeroComCasas(atual.alvo), unidade })}
              </strong>
              <span>{t("activities.seTerminouToqueEmConcluir", "Se terminou, toque em \"Concluir\".")}</span>
            </div>
          ) : null}
          <ResumoDoServico>
            <div className="mk-atp__progresso">
              <div className="mk-atp__barra">
                <i style={{ width: `${Math.min(100, atual.pct)}%` }} />
              </div>
              <span>
                {tn("activities.doPastoFaltam", "{{pct}}% do pasto · faltam {{alvo}} {{unidade}}", { pct: atual.pct, alvo: numeroComCasas(Math.max(0, atual.alvo - atual.total)), unidade })}
              </span>
            </div>
            <DadoDoResumo rotulo={t("activities.inicioDaTarefa", "Início")} valor={diaBr(datas[0])} />
            <DadoDoResumo rotulo={t("activities.ultimoLancamento", "Último lançamento")} valor={diaBr(datas[datas.length - 1])} />
            <DadoDoResumo rotulo={t("activities.feito", "Feito")} valor={t("activities.feitoDeAlvo", "{{total}} de {{alvo}} {{unidade}}", { total: numeroComCasas(atual.total), alvo: numeroComCasas(atual.alvo), unidade })} />
            <DadoDoResumo rotulo={t("activities.custo", "Custo")} valor={custo ? comSimbolo(numeroComCasas(custo, casasDaEmpresa())) : "—"} />
            {perdas ? <DadoDoResumo rotulo={t("activities.perdasDeCalda", "Perdas de calda")} valor={`${numeroComCasas(Math.round(perdas))} L`} /> : null}
          </ResumoDoServico>
          {pedeMaquina ? (
            <MaquinasEmAndamento
              itens={maquinas}
              diario={servico.diario}
              op={op}
              podeLancar={false}
              onAbrir={(/** @type {any} */ m) => setPainel({ maquina: m.id })}
              onAdicionar={() => setPainel("aberta")}
            />
          ) : null}
          {pedeMaquina && saidas.length ? (
            <MaquinasEmAndamento
              titulo={t("activities.sairamDoServico", "Saíram do serviço")}
              itens={saidas}
              diario={servico.diario}
              op={op}
              podeLancar={false}
              onAbrir={(/** @type {any} */ m) => setPainel({ maquina: m.id })}
              onAdicionar={() => setPainel("aberta")}
            />
          ) : null}
        </div>
        <div className="mk-atp">
          {pedeMaquina ? null : (
            <>
              <div className="mk-atp__titulo">{t("activities.lancamentos", "Lançamentos")}</div>
              <div className="mk-atp__lista">
                {atual.itens.map((/** @type {any} */ l) => (
                  <button key={l.chave} type="button" className="mk-atp__linha" onClick={() => onAbrirLancada(l)} data-testid="atividade-andamento-lancamento">
                    <span className="mk-atp__linha-txt">
                      <strong>{diaBr(l.data)}</strong>
                      <small>
                        {l.operador_nome || l.apontamento?.operador_nome || l.usuario_nome || "—"}
                        {l.observacao ? ` · ${l.observacao}` : ""}
                      </small>
                    </span>
                    <span className="mk-atp__linha-val">{l.quantidade != null ? `${numeroComCasas(l.quantidade)} ${unidadeCurta(l.medido_em)}` : "—"}</span>
                    <Seta size={18} aria-hidden />
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </CascaDetalhe>
      {lancamentoAberto}
    </>
  );
}

/**
 * O detalhe de uma lançada (tela empilhada): os dados e o rodapé Excluir / Editar (cada um com a ação da tela
 * Atividades). A volta é a seta do topo (D-PROD-568). Excluir volta à lista; Editar abre o lançamento por cima.
 * @param {{ item: any, dados: any, sub: string, anim?: "empurrar" | "voltar" | null, onVoltar: () => void, onEditar: (item: any) => void }} props
 */
export function TelaDaLancada({ item, dados, sub, anim = null, onVoltar, onEditar }) {
  // D-PROD-567: a lançada do planejamento segue a permissão da tela Planejamento (a guarda da rota dela).
  const permissoes = permissoesDoLancamento(usePermissoesDeAtividade(), item);
  const [erro, setErro] = useState(/** @type {string|null} */ (null));
  const excluindo = dados.excluir.isPending;
  /** @type {import("@/components/mapa/detalhes-lote/blocos").BotaoRodape[]} */
  const botoes = [];
  if (permissoes.excluir) {
    botoes.push({
      chave: "excluir",
      rotulo: excluindo ? t("activities.excluindo", "Excluindo…") : t("common.excluir", "Excluir"),
      tom: "branco",
      desabilitado: excluindo,
      onClick: async () => {
        // D-PROD-567: excluir devolve os produtos ao estoque: pergunta antes (a caixa do sistema no iPhone).
        const tipo = String(item?.tipo_nome || "atividade").toUpperCase();
        const produtos = Array.isArray(item?.produtos) && item.produtos.length ? ` ${t("activities.osProdutosVoltamParaOEstoque", "Os produtos voltam para o estoque.")}` : "";
        const ok = await confirmarExclusao((item?.data ? t("activities.excluirOLancamentoDeDe", "Excluir o lançamento de {{tipo}} de {{data}}?{{produtos}}", { tipo, data: diaBr(item.data), produtos }) : t("activities.excluirOLancamentoDe", "Excluir o lançamento de {{tipo}}?{{produtos}}", { tipo, produtos })));
        if (!ok) return;
        setErro(null);
        dados.excluir.mutate(item, { onSuccess: onVoltar, onError: (/** @type {unknown} */ e) => setErro(getApiErrorMessage(e, t("common.naoFoiPossivelExcluir", "Não foi possível excluir."))) });
      },
    });
  }
  // D-PROD-771: o que prende a atividade (só a que já está no servidor).
  if (permissoes.excluir && item?.id && !item._aguardando) {
    botoes.push({
      chave: "vinculos",
      rotulo: t("common.vinculos", "Vínculos"),
      tom: "branco",
      desabilitado: excluindo,
      onClick: () => abrirVinculos({ entidade: "ApontamentoAtividade", id: String(item.id), nome: item?.tipo_nome ?? null }),
    });
  }
  // D-PROD-691: o que espera envio só se exclui; para mudar, exclui e lança de novo.
  if (permissoes.editar && !item._aguardando) botoes.push({ chave: "editar", rotulo: t("common.editar", "Editar"), tom: "verde", desabilitado: excluindo, onClick: () => onEditar(item) });
  return (
    <CascaDetalhe titulo={t("activities.lancamento", "Lançamento")} sub={sub} onVoltar={onVoltar} chaveTela={`lancada-${item.chave}`} anim={anim} rodape={botoes.length ? <RodapeBotoes itens={botoes} /> : null} data-testid="atividade-tela-lancada">
      <DetalheDaLancada item={item} erro={erro} mais={dados.mais} />
    </CascaDetalhe>
  );
}

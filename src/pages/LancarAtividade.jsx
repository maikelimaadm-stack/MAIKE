import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEmpresaRealSelecionadaId } from "@/hooks/useGestaoSessao";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { notifyError, notifySuccess } from "@/lib/maikeNotify";
import { hojeNoFuso } from "@/lib/diaCivil";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { DialogoLancarEtapa } from "@/components/processos-area/DialogosEtapa";
import { BOTAO_TOQUE, algumTemCusto } from "@/components/processos-area/opcoesProcessoArea";
import PlanejamentoPendentes from "@/components/lancar-atividade/PlanejamentoPendentes";
import DialogoEscolherAvulsa from "@/components/lancar-atividade/DialogoEscolherAvulsa";
import HistoricoLancamentos from "@/components/lancar-atividade/HistoricoLancamentos";
import {
  agruparEtapasPendentes,
  ultimoAvulsoDoPastoETipo,
  ultimoLancamentoDaEtapa,
} from "@/domain/atividades/lancarAtividadeLogica";
import {
  editarApontamento,
  editarAvulso,
  excluirApontamento,
  excluirAvulso,
  lancarApontamento,
  lancarAvulso,
  listarAreasDaFazenda,
  listarAvulsos,
  listarDepositosParaProcesso,
  listarFuncionariosParaProcesso,
  listarImplementosParaProcesso,
  listarMaquinasParaProcesso,
  listarProcessosArea,
  listarProdutosParaProcesso,
  listarTiposAtividade,
  lerLeituraDaMaquina,
} from "@/services/tarefaCadastroService";

const BOTAO = `tb-btn ${BOTAO_TOQUE}`;
const RAIZ = "lancar-atividade";

/** O planejamento com o "hoje" da fazenda (o da lista; sem ele, o do aparelho). @param {any} processo */
const comHoje = (processo) => ({ ...processo, hoje: processo?.hoje || hojeNoFuso(null) || "" });

/** A etapa do formulário para um lançamento avulso: não tem ordem nem terminou; pede produto, máquina e mão de obra. @param {{nome: string, medido_em?: string}} tipo */
const etapaAvulsa = (tipo) => ({
  ordem: null,
  tipo_atividade_nome: tipo?.nome || "",
  pede_produto: true,
  pede_maquina: true,
  pede_mao_de_obra: true,
  medido_em: tipo?.medido_em || "HA",
  produtos_previstos: [],
});

/**
 * ATIVIDADES-G1 (D-PROD-508) — "Lançar atividade" (menu Manejo). Duas maneiras de lançar, no topo:
 *  - "Do planejamento": as etapas pendentes de todos os planejamentos abertos, em Atrasadas, Hoje e Próximas;
 *  - "Avulsa": pasto + tipo + o mesmo formulário, sem planejamento (depende da migration pendente do GO).
 * Abaixo, a aba "Histórico": os lançamentos da fazenda, filtráveis; tocar abre editar ou excluir.
 * Tudo só com internet, pelos mesmos serviços das telas do Planejamento e da Atividade avulsa.
 */
export default function LancarAtividade() {
  const queryClient = useQueryClient();
  const empresaId = useEmpresaRealSelecionadaId();
  const fazenda = empresaId ? String(empresaId) : "";
  const [aba, setAba] = useState(/** @type {"lancar"|"historico"} */ ("lancar"));
  const [modo, setModo] = useState(/** @type {"planejamento"|null} */ ("planejamento"));
  const [escolhendoAvulsa, setEscolhendoAvulsa] = useState(false);
  const [dialogo, setDialogo] = useState(/** @type {any} */ (null));
  const [acaoItem, setAcaoItem] = useState(/** @type {any} */ (null));
  const [erroDialogo, setErroDialogo] = useState(/** @type {string|null} */ (null));

  const { data: processos = [], isLoading: carregandoProcessos } = useQuery({
    queryKey: [RAIZ, "processos", fazenda],
    queryFn: () => listarProcessosArea(fazenda),
    enabled: Boolean(fazenda),
  });
  const avulsosQuery = useQuery({
    queryKey: [RAIZ, "avulsos", fazenda],
    queryFn: () => listarAvulsos({ empresaId: fazenda }),
    enabled: Boolean(fazenda),
    retry: false,
  });
  const avulsos = avulsosQuery.data ?? [];
  const avisoAvulsos = avulsosQuery.error ? getApiErrorMessage(avulsosQuery.error, "tente de novo mais tarde.") : null;

  const { data: areas = [] } = useQuery({ queryKey: [RAIZ, "areas", fazenda], queryFn: () => listarAreasDaFazenda(fazenda), enabled: Boolean(fazenda) });
  const { data: tipos = [] } = useQuery({
    queryKey: [RAIZ, "tipos"],
    queryFn: async () => ((await listarTiposAtividade()) ?? []).filter((t) => t.ativo !== false),
  });
  const { data: depositos = [] } = useQuery({ queryKey: [RAIZ, "depositos"], queryFn: () => listarDepositosParaProcesso(), enabled: Boolean(fazenda) });
  const { data: produtos = [] } = useQuery({ queryKey: [RAIZ, "produtos", fazenda], queryFn: () => listarProdutosParaProcesso(fazenda), enabled: Boolean(fazenda) });
  const { data: maquinas = [] } = useQuery({ queryKey: [RAIZ, "maquinas", fazenda], queryFn: () => listarMaquinasParaProcesso(fazenda), enabled: Boolean(fazenda) });
  const { data: implementos = [] } = useQuery({ queryKey: [RAIZ, "implementos", fazenda], queryFn: () => listarImplementosParaProcesso(fazenda), enabled: Boolean(fazenda) });
  const { data: funcionarios = [] } = useQuery({ queryKey: [RAIZ, "funcionarios", fazenda], queryFn: () => listarFuncionariosParaProcesso(fazenda), enabled: Boolean(fazenda) });

  const grupos = useMemo(() => agruparEtapasPendentes(processos, hojeNoFuso(null) || ""), [processos]);
  const mostrarCusto = algumTemCusto(processos) || avulsos.some((a) => Boolean(a.custo));

  const invalidar = () => queryClient.invalidateQueries({ queryKey: [RAIZ] });

  /** Grava o lançamento (novo ou editado) do planejamento ou o avulso. */
  const salvar = useMutation({
    mutationFn: (/** @type {any} */ vars) => {
      const { origem, tipo, dados } = vars;
      if (origem === "planejamento") {
        if (tipo === "lancar") return lancarApontamento({ processoId: vars.processoId, etapaId: vars.etapaId, dados });
        return editarApontamento({ processoId: vars.processoId, apontamentoId: vars.apontamentoId, dados });
      }
      if (tipo === "lancar") return lancarAvulso({ ...dados, empresa_id: fazenda, area_id: vars.areaId, tipo_atividade_id: vars.tipoId });
      return editarAvulso({ id: vars.apontamentoId, dados });
    },
    onMutate: () => setErroDialogo(null),
    onSuccess: () => {
      setDialogo(null);
      invalidar();
      notifySuccess("Sucesso", "Lançamento gravado.");
    },
    onError: (err) => setErroDialogo(getApiErrorMessage(err, "Não foi possível gravar o lançamento.")),
  });

  const excluir = useMutation({
    mutationFn: (/** @type {any} */ item) => (item.origem === "planejamento" ? excluirApontamento({ processoId: item.processo.id, apontamentoId: item.id }) : excluirAvulso(item.id)),
    onSuccess: () => {
      setAcaoItem(null);
      invalidar();
      notifySuccess("Sucesso", "Lançamento excluído.");
    },
    onError: (err) => notifyError("Não foi possível excluir", getApiErrorMessage(err, "Tente de novo.")),
  });

  const lancarDoPlanejamento = (item) => {
    setErroDialogo(null);
    setDialogo({
      tipo: "lancar",
      origem: "planejamento",
      chave: `lancar-${item.chave}`,
      processo: comHoje(item.processo),
      etapa: item.etapa,
      processoId: item.processo.id,
      etapaId: item.etapa.id,
      ultimo: ultimoLancamentoDaEtapa(item.etapa),
    });
  };

  const continuarAvulsa = ({ area, tipo }) => {
    setEscolhendoAvulsa(false);
    setErroDialogo(null);
    setDialogo({
      tipo: "lancar",
      origem: "avulsa",
      chave: `avulsa-${area.id}-${tipo.id}-${Date.now()}`,
      processo: { area_nome: area.nome, hoje: hojeNoFuso(null) || "", area_trabalhada_ha: null },
      etapa: etapaAvulsa(tipo),
      areaId: String(area.id),
      tipoId: String(tipo.id),
      ultimo: ultimoAvulsoDoPastoETipo(avulsos, String(area.id), String(tipo.id)),
    });
  };

  /** Abrir a ação de um item do histórico: editar pelo formulário ou excluir. */
  const editarItem = (item) => {
    setAcaoItem(null);
    setErroDialogo(null);
    if (item.origem === "planejamento") {
      setDialogo({
        tipo: "editar",
        origem: "planejamento",
        chave: `editar-${item.chave}`,
        processo: comHoje(item.processo),
        etapa: item.etapa,
        apontamento: item.apontamento,
        processoId: item.processo.id,
        apontamentoId: item.id,
      });
      return;
    }
    const tipo = tipos.find((t) => String(t.id) === String(item.tipo_id)) ?? { nome: item.tipo_nome, medido_em: item.medido_em };
    setDialogo({
      tipo: "editar",
      origem: "avulsa",
      chave: `editar-${item.chave}`,
      processo: { area_nome: item.area_nome, hoje: hojeNoFuso(null) || "", area_trabalhada_ha: null },
      etapa: etapaAvulsa(tipo),
      apontamento: item.apontamento,
      apontamentoId: item.id,
    });
  };

  const fechar = () => {
    if (!salvar.isPending) setDialogo(null);
  };

  if (!fazenda) {
    return (
      <div className="p-4 text-[14px]" data-testid="lancar-atividade-sem-fazenda">
        Escolha uma fazenda para lançar atividades.
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 p-3" data-testid="lancar-atividade">
      <h1 className="text-[18px] font-semibold">Lançar atividade</h1>

      <div role="tablist" className="flex gap-2" aria-label="Lançar ou ver o histórico">
        <button
          type="button"
          role="tab"
          aria-selected={aba === "lancar"}
          className={`${BOTAO} ${aba === "lancar" ? "tb-btn-green" : ""}`}
          onClick={() => setAba("lancar")}
          data-testid="lancar-atividade-aba-lancar"
        >
          Lançar
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={aba === "historico"}
          className={`${BOTAO} ${aba === "historico" ? "tb-btn-green" : ""}`}
          onClick={() => setAba("historico")}
          data-testid="lancar-atividade-aba-historico"
        >
          Histórico
        </button>
      </div>

      {aba === "lancar" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              className="rounded-xl border-2 border-[var(--mg-divider,#cbd5e1)] p-4 text-left text-[16px] font-semibold max-lg:min-h-[64px]"
              aria-pressed={modo === "planejamento"}
              onClick={() => setModo(modo === "planejamento" ? null : "planejamento")}
              data-testid="lancar-atividade-do-planejamento"
            >
              Do planejamento
              <span className="mt-1 block text-[12px] font-normal text-[var(--mg-text-2,#475569)]">As etapas pendentes dos planejamentos abertos</span>
            </button>
            <button
              type="button"
              className="rounded-xl border-2 border-[var(--mg-divider,#cbd5e1)] p-4 text-left text-[16px] font-semibold max-lg:min-h-[64px]"
              onClick={() => setEscolhendoAvulsa(true)}
              data-testid="lancar-atividade-avulsa"
            >
              Avulsa
              <span className="mt-1 block text-[12px] font-normal text-[var(--mg-text-2,#475569)]">Pasto e tipo, sem planejamento</span>
            </button>
          </div>
          {modo === "planejamento" ? (
            <PlanejamentoPendentes grupos={grupos} carregando={carregandoProcessos} onLancar={lancarDoPlanejamento} />
          ) : null}
        </div>
      ) : (
        <HistoricoLancamentos
          planejamentos={processos}
          avulsos={avulsos}
          areas={areas}
          tipos={tipos}
          funcionarios={funcionarios}
          maquinas={maquinas}
          mostrarCusto={mostrarCusto}
          avisoAvulsos={avisoAvulsos}
          onAbrir={(item) => setAcaoItem(item)}
        />
      )}

      <DialogoEscolherAvulsa aberto={escolhendoAvulsa} areas={areas} tipos={tipos} onFechar={() => setEscolhendoAvulsa(false)} onContinuar={continuarAvulsa} />

      {dialogo ? (
        <DialogoLancarEtapa
          key={dialogo.chave}
          aberto
          processo={dialogo.processo}
          etapa={dialogo.etapa}
          avulsa={dialogo.origem === "avulsa"}
          empresaId={fazenda}
          ultimoLancamento={dialogo.tipo === "lancar" ? dialogo.ultimo : null}
          apontamento={dialogo.tipo === "editar" ? dialogo.apontamento : null}
          produtosDaFazenda={produtos}
          depositos={depositos}
          maquinasDaFazenda={maquinas}
          implementos={implementos}
          funcionarios={funcionarios}
          lerLeitura={lerLeituraDaMaquina}
          enviando={salvar.isPending}
          erro={erroDialogo}
          onFechar={fechar}
          onConfirmar={(dados) => salvar.mutate({ ...dialogo, dados })}
        />
      ) : null}

      <B1Janela
        aberto={Boolean(acaoItem)}
        onFechar={() => !excluir.isPending && setAcaoItem(null)}
        titulo="Lançamento"
        descricao={acaoItem ? `${String(acaoItem.area_nome || "").toUpperCase()} · ${String(acaoItem.tipo_nome || "").toUpperCase()}` : ""}
        testId="lancar-historico-acao"
        rodape={
          <>
            <button type="button" className={BOTAO} onClick={() => setAcaoItem(null)} disabled={excluir.isPending}>
              Voltar
            </button>
            <button type="button" className={`${BOTAO} ds-botao--perigo`} onClick={() => excluir.mutate(acaoItem)} disabled={excluir.isPending} data-testid="lancar-historico-excluir">
              Excluir
            </button>
            <button type="button" className={`${BOTAO} tb-btn-green`} onClick={() => editarItem(acaoItem)} disabled={excluir.isPending} data-testid="lancar-historico-editar">
              Editar
            </button>
          </>
        }
      >
        <p className="text-[13px]">A exclusão é lógica: o lançamento some das telas e das contas, e o estoque volta ao que era.</p>
      </B1Janela>
    </div>
  );
}

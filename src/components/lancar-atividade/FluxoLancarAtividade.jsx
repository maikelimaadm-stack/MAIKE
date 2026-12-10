import React, { useState } from "react";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { useEmpresaRealSelecionadaId } from "@/hooks/useGestaoSessao";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { DialogoLancarEtapa } from "@/components/processos-area/DialogosEtapa";
import { BOTAO_TOQUE } from "@/components/processos-area/opcoesProcessoArea";
import { lerLeituraDaMaquina } from "@/services/tarefaCadastroService";
import PlanejamentoPendentes from "@/components/lancar-atividade/PlanejamentoPendentes";
import DialogoEscolherAvulsa from "@/components/lancar-atividade/DialogoEscolherAvulsa";
import { useLancarAtividadeDados } from "@/components/lancar-atividade/useLancarAtividadeDados";
import { lancamentoDeEdicao, lancamentoDoPlanejamento, lancamentoSemPlanejamento } from "@/components/lancar-atividade/montarLancamento";
import { pendentesDoPasto } from "@/domain/atividades/lancarAtividadeLogica";

const BOTAO = `tb-btn ${BOTAO_TOQUE}`;

/**
 * ATIVIDADES-G1 (D-PROD-510) — o fluxo de lançar atividade, reutilizável (a tela Atividades e, depois, o Mapa Geral).
 * Monte o componente para abrir o fluxo; desmonte-o (pelo `onFechar`) para fechar:
 *  - sem opções: "Nova atividade" pergunta "Do planejamento" ou "Sem planejamento";
 *  - `areaId` (e `areaNome`, para mostrar): abre direto em "Sem planejamento", com o pasto já escolhido;
 *  - `planejamentoDoPasto` (com `areaId`): abre direto em "Do planejamento", só com as etapas pendentes desse pasto;
 *  - `edicao` (um lançamento da lista): abre direto o formulário para editar.
 * Gravou (ou fechou) → `onFechar()`. O formulário é o mesmo de sempre (`DialogoLancarEtapa`).
 *
 * @param {{ areaId?: string|null, areaNome?: string|null, planejamentoDoPasto?: boolean, edicao?: any, onFechar: () => void }} props
 */
export default function FluxoLancarAtividade({ areaId = null, areaNome = null, planejamentoDoPasto = false, edicao = null, onFechar }) {
  const empresaId = useEmpresaRealSelecionadaId();
  const fazenda = empresaId ? String(empresaId) : "";
  const dados = useLancarAtividadeDados(fazenda);

  // Passo da escolha: "escolha" (duas maneiras), "planejamento" (as etapas pendentes) ou "avulsa" (pasto + tipo).
  const [passo, setPasso] = useState(/** @type {"escolha"|"planejamento"|"avulsa"|null} */ (edicao ? null : planejamentoDoPasto ? "planejamento" : areaId ? "avulsa" : "escolha"));
  // Lançamento novo (do planejamento ou sem planejamento), montado ao escolher.
  const [novo, setNovo] = useState(/** @type {any} */ (null));
  const [erro, setErro] = useState(/** @type {string|null} */ (null));

  // Editar: o lançamento vem da lista (a prop); novo: o que foi escolhido.
  const lancamento = edicao ? lancamentoDeEdicao(edicao, dados.tipos) : novo;

  const escolheuNovo = (montado) => {
    setErro(null);
    setNovo(montado);
    setPasso(null);
  };

  /** Voltar da lista do pasto: fecha (não há escolha de volta). */
  const voltarDoPlanejamento = () => (planejamentoDoPasto ? onFechar() : setPasso("escolha"));

  /** Voltar do "Sem planejamento": à escolha, se ela existe; senão, fecha. */
  const voltarDaAvulsa = () => (areaId ? onFechar() : setPasso("escolha"));

  const gravar = (dadosDoForm) => {
    setErro(null);
    dados.salvar.mutate(
      { ...lancamento, dados: dadosDoForm },
      {
        onSuccess: () => onFechar(),
        onError: (err) => setErro(getApiErrorMessage(err, "Não foi possível gravar o lançamento.")),
      },
    );
  };

  const fechar = () => {
    if (!dados.salvar.isPending) onFechar();
  };

  if (lancamento) {
    return (
      <DialogoLancarEtapa
        key={lancamento.chave}
        aberto
        processo={lancamento.processo}
        etapa={lancamento.etapa}
        avulsa={lancamento.origem === "avulsa"}
        empresaId={fazenda}
        ultimoLancamento={lancamento.tipo === "lancar" ? lancamento.ultimo : null}
        apontamento={lancamento.tipo === "editar" ? lancamento.apontamento : null}
        produtosDaFazenda={dados.produtos}
        depositos={dados.depositos}
        maquinasDaFazenda={dados.maquinas}
        implementos={dados.implementos}
        funcionarios={dados.funcionarios}
        lerLeitura={lerLeituraDaMaquina}
        enviando={dados.salvar.isPending}
        erro={erro}
        onFechar={fechar}
        onConfirmar={gravar}
      />
    );
  }

  if (passo === "planejamento") {
    return (
      <B1Janela
        aberto
        onFechar={onFechar}
        titulo="Do planejamento"
        descricao={
          planejamentoDoPasto
            ? `As etapas pendentes do pasto ${String(areaNome || "").toUpperCase()}: atrasadas primeiro.`
            : "As etapas pendentes dos planejamentos abertos: atrasadas primeiro."
        }
        testId="lancar-do-planejamento"
        rodape={
          <button type="button" className={BOTAO} onClick={voltarDoPlanejamento}>
            Voltar
          </button>
        }
      >
        <PlanejamentoPendentes
          grupos={planejamentoDoPasto ? pendentesDoPasto(dados.grupos, areaId) : dados.grupos}
          carregando={dados.carregandoProcessos}
          onLancar={(item) => escolheuNovo(lancamentoDoPlanejamento(item))}
        />
      </B1Janela>
    );
  }

  if (passo === "avulsa") {
    return (
      <DialogoEscolherAvulsa
        aberto
        areas={dados.areas}
        tipos={dados.tipos}
        areaIdInicial={areaId}
        areaNome={areaNome}
        onFechar={voltarDaAvulsa}
        onContinuar={(escolha) => escolheuNovo(lancamentoSemPlanejamento(escolha, dados.avulsos))}
      />
    );
  }

  // Passo "escolha" (e o caso sem passo nem lançamento, que não acontece: volta para a escolha).
  return (
    <B1Janela
      aberto
      onFechar={onFechar}
      titulo="Nova atividade"
      descricao="Como você quer lançar?"
      testId="lancar-escolha"
      rodape={
        <button type="button" className={BOTAO} onClick={onFechar}>
          Fechar
        </button>
      }
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          type="button"
          className="rounded-xl border-2 border-[var(--mg-divider,#cbd5e1)] p-4 text-left text-[16px] font-semibold max-lg:min-h-[64px]"
          onClick={() => setPasso("planejamento")}
          data-testid="lancar-escolha-do-planejamento"
        >
          Do planejamento
          <span className="mt-1 block text-[12px] font-normal text-[var(--mg-text-2,#475569)]">As etapas pendentes dos planejamentos abertos</span>
        </button>
        <button
          type="button"
          className="rounded-xl border-2 border-[var(--mg-divider,#cbd5e1)] p-4 text-left text-[16px] font-semibold max-lg:min-h-[64px]"
          onClick={() => setPasso("avulsa")}
          data-testid="lancar-escolha-sem-planejamento"
        >
          Sem planejamento
          <span className="mt-1 block text-[12px] font-normal text-[var(--mg-text-2,#475569)]">Pasto e tipo, sem planejamento</span>
        </button>
      </div>
    </B1Janela>
  );
}

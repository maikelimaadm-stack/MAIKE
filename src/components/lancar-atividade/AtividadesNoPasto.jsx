import React, { useMemo, useState } from "react";
import { CalendarCheck, History, Plus, Sprout } from "lucide-react";
import "@/styles/lancar-atividade.css";
import "@/styles/atividades-pasto.css";
import AcoesDoLote from "@/components/mapa/AcoesDoLote";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { RodapeBotoes, RodapePilulas } from "@/components/mapa/detalhes-lote/blocos";
import AbaDetalhesDaArea from "@/components/mapa/detalhes-area/AbaDetalhesDaArea";
import { Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { hojeNoFuso } from "@/lib/diaCivil";
import { historicoDeLancamentos, pendentesDoPasto } from "@/domain/atividades/lancarAtividadeLogica";
import { lancamentoDeEdicao, lancamentoDoPlanejamento, lancamentoSemPlanejamento } from "@/components/lancar-atividade/montarLancamento";
import { permissoesDoLancamento, usePermissoesDeAtividade } from "@/components/lancar-atividade/useEstoqueDaAtividade";
import ErroDeLeitura from "@/components/lancar-atividade/ErroDeLeitura";
import EmAndamento from "@/components/lancar-atividade/EmAndamento";
import { emAndamentoDoPasto } from "@/domain/atividades/atividadesEmAndamento";
import { confirmarExclusao } from "@/lib/maikeConfirmar";
import TelaLancarAtividade from "@/components/lancar-atividade/TelaLancarAtividade";
import ListaDeLancadas, { DetalheDaLancada } from "@/components/lancar-atividade/ListaDeLancadas";
import { FILTROS_ORIGEM, diaBr, etapaComecada, fraseDaEtapa, fraseDoTipo, nomeDaEtapa, tiposEmOrdem } from "@/components/lancar-atividade/regrasDaTela";

/**
 * D-PROD-540 — as Atividades de UM pasto (desenho aprovado), empilhadas nos Detalhes da Área (e na tela Atividades
 * do menu, depois de escolher o pasto): os quadros no modelo dos Manejos do lote (`AcoesDoLote`) em três grupos —
 * "Do planejamento" (as etapas do pasto, pela data; frase em vermelho quando atrasada; Iniciar ou Continuar), "Nova
 * atividade" (os tipos ativos em ordem alfabética, cada um com a frase curta; abre o lançamento com o tipo e o pasto)
 * e "Histórico › Lançadas" (a lista do pasto, com o filtro). O lançamento abre por cima, em tela cheia.
 *
 * @param {{ area: { id: string|number, nome?: string }, dados: any, fazenda: string, onSair: (() => void) | null, animInicial?: "empurrar" | null }} props
 */
export default function AtividadesNoPasto({ area, dados, fazenda, onSair, animInicial = "empurrar" }) {
  const permissoes = usePermissoesDeAtividade();
  const [tela, setTela] = useState(/** @type {"quadros" | "nova" | "lancadas" | { lancada: any }} */ ("quadros"));
  const [anim, setAnim] = useState(/** @type {"empurrar" | "voltar" | null} */ (animInicial));
  const [lancamento, setLancamento] = useState(/** @type {any} */ (null));
  const [filtro, setFiltro] = useState("todas");
  // D-PROD-567: o "hoje" da fazenda (o do servidor), não o do aparelho.
  const hoje = dados.hoje || hojeNoFuso(null) || "";
  const areaId = String(area.id);

  const lancadas = useMemo(
    () => historicoDeLancamentos(dados.processos, dados.avulsos).filter((i) => String(i.area_id ?? "") === areaId),
    [dados.processos, dados.avulsos, areaId],
  );
  const pendentes = pendentesDoPasto(dados.grupos, areaId);
  // D-PROD-573: o que está em andamento neste pasto vem no topo, com Continuar e Finalizar.
  const emAndamento = useMemo(() => emAndamentoDoPasto(dados.processos, dados.avulsos, areaId), [dados.processos, dados.avulsos, areaId]);
  const comecadas = useMemo(() => new Set(emAndamento.planejamento.map((i) => i.chave)), [emAndamento]);
  const etapas = [...pendentes.atrasadas, ...pendentes.hoje, ...pendentes.proximas].filter((i) => !comecadas.has(i.chave));
  const ir = (/** @type {"quadros" | "nova" | "lancadas" | { lancada: any }} */ t, /** @type {"empurrar" | "voltar"} */ a) => {
    setAnim(a);
    setTela(t);
  };
  const nome = area.nome || "";
  const lancamentoAberto = lancamento ? <TelaLancarAtividade lancamento={lancamento} dados={dados} fazenda={fazenda} onFechar={() => setLancamento(null)} /> : null;
  /** Continuar (D-PROD-573): reabre o lançamento da etapa ou do avulso, com o pasto e o tipo. @param {any} item */
  const continuarEmAndamento = (item) => {
    if (item.origem === "planejamento") {
      setLancamento(lancamentoDoPlanejamento(item, hoje));
      return;
    }
    const tipo = (dados.tipos ?? []).find((/** @type {any} */ t) => String(t.id) === String(item.tipo_atividade_id));
    if (!tipo) return;
    setLancamento(lancamentoSemPlanejamento({ area: { id: areaId, nome, tamanho_hectares: /** @type {any} */ (area).tamanho_hectares }, tipo, onde: "com_areas" }, dados.avulsos, hoje));
  };
  /** Finalizar (D-PROD-573): a etapa abre com "Terminou a etapa"; o avulso é marcado como finalizado. @param {any} item */
  const finalizarEmAndamento = (item) => {
    if (item.origem === "planejamento") {
      setLancamento({ ...lancamentoDoPlanejamento(item, hoje), terminou: true });
      return;
    }
    dados.finalizar.mutate(item.ids);
  };

  if (tela !== "quadros" && typeof tela === "object") {
    return (
      <>
        <TelaDaLancada
          item={tela.lancada}
          dados={dados}
          sub={nome}
          anim={anim}
          onVoltar={() => ir("lancadas", "voltar")}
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
        <CascaDetalhe titulo="Lançadas" sub={nome} onVoltar={() => ir("quadros", "voltar")} chaveTela="lancadas" anim={anim} data-testid="atividade-tela-lancadas">
          <ListaDeLancadas itens={lancadas} filtro={filtro} onFiltro={setFiltro} onAbrir={(i) => ir({ lancada: i }, "empurrar")} carregando={dados.carregandoProcessos} filtros={FILTROS_ORIGEM} falhou={dados.falhouLancadas} onTentarDeNovo={dados.tentarDeNovo} />
        </CascaDetalhe>
        {lancamentoAberto}
      </>
    );
  }

  if (tela === "nova") {
    // Nova atividade (como nos lotes): os tipos ativos em ordem alfabética; cada um abre o lançamento com o pasto.
    const tipos = [{
      titulo: "Nova atividade",
      itens: tiposEmOrdem(dados.tipos).map((/** @type {any} */ t) => ({
        chave: String(t.id),
        nome: String(t.nome || "").toUpperCase(),
        frase: fraseDoTipo(t),
        Icone: Sprout,
        onClick: () => setLancamento(lancamentoSemPlanejamento({ area: { id: areaId, nome, tamanho_hectares: /** @type {any} */ (area).tamanho_hectares }, tipo: t }, dados.avulsos, hoje)),
        testId: "atividade-quadro-tipo",
      })),
    }];
    return (
      <>
        <CascaDetalhe titulo="Nova atividade" sub={nome} onVoltar={() => ir("quadros", "voltar")} corpo="lista" chaveTela="nova" anim={anim} data-testid="atividade-tela-nova">
          <AcoesDoLote grupos={tipos} />
        </CascaDetalhe>
        {lancamentoAberto}
      </>
    );
  }

  const grupos = [];
  // D-PROD-567: o lançamento do planejamento é guardado no servidor pela tela Planejamento (`pec-processos`).
  if (permissoes.planejamento.lancar && etapas.length) {
    grupos.push({
      titulo: "Do planejamento",
      manterOrdem: true,
      itens: etapas.map((i) => {
        const f = fraseDaEtapa(i, hoje);
        return {
          chave: i.chave,
          nome: nomeDaEtapa(i.etapa),
          rotulo: `${etapaComecada(i.etapa) ? "Continuar" : "Iniciar"} ${nomeDaEtapa(i.etapa)}`,
          frase: `${etapaComecada(i.etapa) ? "Continuar" : "Iniciar"} · ${f.texto}`,
          fraseAlerta: f.atrasada,
          Icone: CalendarCheck,
          onClick: () => setLancamento(lancamentoDoPlanejamento(i, hoje)),
          testId: "atividade-quadro-etapa",
        };
      }),
    });
  }
  grupos.push({
    titulo: "Histórico",
    itens: [
      {
        nome: "Lançadas",
        frase: lancadas.length ? `${lancadas.length} ${lancadas.length === 1 ? "lançamento" : "lançamentos"}` : dados.falhouLancadas ? "Não deu para ler" : "Nada lançado ainda",
        Icone: History,
        onClick: () => ir("lancadas", "empurrar"),
        testId: "atividade-quadro-lancadas",
      },
    ],
  });

  return (
    <>
      <CascaDetalhe
        titulo="Atividades"
        sub={nome}
        onVoltar={onSair}
        corpo="lista"
        chaveTela="atividades"
        anim={anim}
        rodape={permissoes.lancar ? <RodapePilulas itens={[{ chave: "nova", rotulo: "Nova atividade", icone: Plus, principal: true, onClick: () => ir("nova", "empurrar"), testId: "atividade-botao-nova" }]} rotulo="Ações do pasto" /> : null}
        data-testid="atividade-tela-quadros"
      >
        <div className="mk-atv-pasto">
        <AbaDetalhesDaArea area={area} />
        {dados.carregandoProcessos ? <Nota>Lendo o planejamento…</Nota> : null}
        {dados.falhouLancadas ? <ErroDeLeitura texto="Não deu para ler as atividades. Confira a internet." onTentarDeNovo={dados.tentarDeNovo} /> : null}
        {permissoes.lancar ? (
          emAndamento.total ? (
            <EmAndamento itens={emAndamento} onContinuar={continuarEmAndamento} onFinalizar={finalizarEmAndamento} finalizando={dados.finalizar.isPending} />
          ) : (
            <Cartao titulo="Em andamento" testId="atividade-em-andamento-vazio"><Nota>Nenhuma atividade em andamento neste pasto.</Nota></Cartao>
          )
        ) : null}
        {permissoes.planejamento.lancar && !etapas.length && !dados.carregandoProcessos ? (
          <Cartao titulo="Do planejamento" testId="atividade-planejamento-vazio"><Nota>Nenhuma etapa planejada para este pasto.</Nota></Cartao>
        ) : null}
        <AcoesDoLote grupos={grupos} />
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
      rotulo: excluindo ? "Excluindo…" : "Excluir",
      tom: "branco",
      desabilitado: excluindo,
      onClick: async () => {
        // D-PROD-567: excluir devolve os produtos ao estoque: pergunta antes (a caixa do sistema no iPhone).
        const tipo = String(item?.tipo_nome || "atividade").toUpperCase();
        const produtos = Array.isArray(item?.produtos) && item.produtos.length ? " Os produtos voltam para o estoque." : "";
        const ok = await confirmarExclusao(`Excluir o lançamento de ${tipo}${item?.data ? ` de ${diaBr(item.data)}` : ""}?${produtos}`);
        if (!ok) return;
        setErro(null);
        dados.excluir.mutate(item, { onSuccess: onVoltar, onError: (/** @type {unknown} */ e) => setErro(getApiErrorMessage(e, "Não foi possível excluir.")) });
      },
    });
  }
  if (permissoes.editar) botoes.push({ chave: "editar", rotulo: "Editar", tom: "verde", desabilitado: excluindo, onClick: () => onEditar(item) });
  return (
    <CascaDetalhe titulo="Lançamento" sub={sub} onVoltar={onVoltar} chaveTela={`lancada-${item.chave}`} anim={anim} rodape={botoes.length ? <RodapeBotoes itens={botoes} /> : null} data-testid="atividade-tela-lancada">
      <DetalheDaLancada item={item} erro={erro} />
    </CascaDetalhe>
  );
}

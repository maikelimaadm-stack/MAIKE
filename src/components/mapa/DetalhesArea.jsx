import React from "react";
import { useQuery } from "@tanstack/react-query";
import { ClipboardList, History } from "lucide-react";
import HistoricoAbateCurral from "./HistoricoAbateCurral";
import HistoricoMovimentacoes from "../lotes/HistoricoMovimentacoes";
import { LancLoteDialogo } from "../lotes/LancamentoLoteUi";
import { ehCurral, podeMedirForragemNaArea, podeVerHistoricoDaArea } from "@/domain/mapa/cliqueArea";
import CascaDetalhe from "./detalhes-lote/CascaDetalhe";
import AbaDetalhesDaArea from "./detalhes-area/AbaDetalhesDaArea";
import PainelForragemArea from "@/components/pastagem/PainelForragemArea";
import { Abas, RodapePilulas, idsDaAba } from "./detalhes-lote/blocos";
import AtividadesDaArea, { usePendentesDoPasto } from "./detalhes-area/AtividadesDaArea";
import { t } from "@/lib/i18n";

/**
 * Detalhes da área no Mapa Geral (D-PROD-94a, D-PROD-220, D-PROD-254), no desenho do Detalhes do Lote: cabeçalho com o
 * nome da área e o setor, abas, corpo que rola e rodapé de pílulas; no celular, a folha de tela cheia do diálogo.
 *
 * - Detalhes: o cartão da área e, com a chave `medir_forragem` (D-PROD-219, fora da infraestrutura), a aba Forragem.
 * - Curral: a aba Abate de antes (`HistoricoAbateCurral`), à parte: são fatos de natureza diferente.
 * - Rodapé: "Histórico completo" (com a permissão de histórico de movimentação) é o Histórico de Movimentação, com o
 *   "Excluir movimentação" do administrador (D-PROD-110), num diálogo por cima.
 * - D-PROD-383: as atividades saíram (para recomeçar do zero) e, com elas, as abas Manejos e Custos, os registros de campo
 *   ("Já feito") e a pílula "Manejos" que abria o Diário das atividades.
 *
 * - D-PROD-540: com `podeAtividades` (a tela Atividades do menu Manejo), a pílula "Atividades" (com o número de etapas
 *   pendentes do pasto; vermelho com alguma atrasada) empilha a tela "Atividades" do pasto (`AtividadesDaArea`): os
 *   quadros Do planejamento, Nova atividade e Histórico › Lançadas. Sem a permissão, a pílula não aparece.
 *
 * @param {{ area: any, permissions?: Record<string, any>, setorNome?: string, eventosSuplementacao?: any[] | null, areas?: Array<{ id?: string, nome?: string }>, ocupada?: boolean | null, podeAtividades?: boolean, podeForragem?: boolean }} props
 *   `eventosSuplementacao` e `areas` seguem na assinatura por compatibilidade (o histórico completo lê o servidor).
 */
export default function DetalhesArea({ area, permissions, setorNome = "", ocupada = null, podeAtividades = false, podeForragem = true }) {
  const curral = ehCurral(area);
  const historicoDaArea = podeVerHistoricoDaArea(permissions);
  // D-PROD-642: a medição de forragem só na aba Áreas do mapa (`podeForragem`); o lançamento de atividades
  // (`podeAtividades`) só pela aba Atividades.
  const forragem = podeForragem && podeMedirForragemNaArea(permissions, area);
  const [aba, setAba] = React.useState("detalhes");
  const [anim, setAnim] = React.useState(/** @type {"aba-dir" | "aba-esq" | "empurrar" | "voltar" | null} */ (null));
  const [completoAberto, setCompletoAberto] = React.useState(false);
  const [telaAtividades, setTelaAtividades] = React.useState(false);
  const pendentes = usePendentesDoPasto(area?.id ?? "", podeAtividades && Boolean(area?.id));

  if (!area?.id) return null;

  // D-PROD-540: a tela "Atividades" do pasto, empilhada como as telas do detalhe (‹ volta aos Detalhes).
  if (telaAtividades && podeAtividades) {
    return (
      <AtividadesDaArea
        area={area}
        onSair={() => {
          setAnim("voltar");
          setTelaAtividades(false);
        }}
      />
    );
  }

  const abas = [
    { id: "detalhes", rotulo: t("maps.detalhes", "Detalhes") },
    ...(forragem ? [{ id: "forragem", rotulo: t("maps.forragem", "Forragem") }] : []),
    ...(curral ? [{ id: "abate", rotulo: t("maps.abate", "Abate") }] : []),
  ];
  const abaAtual = abas.some((a) => a.id === aba) ? aba : "detalhes";
  const ordem = abas.map((a) => a.id);
  /** @param {string} nova */
  const irAba = (nova) => {
    if (nova === abaAtual) return;
    setAnim(ordem.indexOf(nova) > ordem.indexOf(abaAtual) ? "aba-dir" : "aba-esq");
    setAba(nova);
  };

  /** @type {import("./detalhes-lote/blocos").Pilula[]} */
  const pilulas = [];
  if (podeAtividades) {
    pilulas.push({
      chave: "atividades",
      rotulo: t("maps.atividades", "Atividades"),
      icone: ClipboardList,
      principal: true,
      selo: pendentes.pendentes || null,
      seloAlerta: pendentes.atrasada,
      onClick: () => {
        setAnim("empurrar");
        setTelaAtividades(true);
      },
      title: area.nome ? t("maps.atividadesDoPasto2", "Atividades do pasto {{nome}}", { nome: area.nome }) : t("maps.atividadesDoPasto", "Atividades do pasto"),
      testId: "area-pilula-atividades",
    });
  }
  if (historicoDaArea) {
    pilulas.push({
      chave: "completo",
      rotulo: t("maps.historicoCompleto", "Histórico completo"),
      icone: History,
      onClick: () => setCompletoAberto(true),
      title: area.nome ? t("maps.historicoCompletoDaArea2", "Histórico completo da área: {{nome}}", { nome: area.nome }) : t("maps.historicoCompletoDaArea", "Histórico completo da área"),
    });
  }
  const rodape = pilulas.length ? <RodapePilulas itens={pilulas} rotulo={t("maps.acoesDaArea", "Ações da área")} /> : null;

  // Histórico completo da área (movimentação de animais, com o "Excluir movimentação" do administrador), por cima.
  const completo = historicoDaArea ? (
    <LancLoteDialogo open={completoAberto} onOpenChange={setCompletoAberto} titulo={t("maps.historicoDaArea", "Histórico da Área")} largo somenteLeitura>
      {/* Sem condição: fechado, o Radix não monta o conteúdo (nem consulta). */}
      <HistoricoMovimentacoes lotes={[]} areaId={area.id} />
    </LancLoteDialogo>
  ) : null;

  const idBase = `area-${area.id}`;
  const ids = idsDaAba(idBase, abaAtual);
  let corpo;
  if (abaAtual === "forragem") corpo = <PainelForragemArea area={area} />;
  else if (abaAtual === "abate") corpo = <HistoricoAbateCurral areaId={area.id} />;
  else corpo = <AbaDetalhesDaArea area={area} ocupada={ocupada} />;

  return (
    <>
      <CascaDetalhe
        titulo={area.nome || t("maps.detalhesDaArea", "Detalhes da Área")}
        sub={setorNome}
        chaveTela={`aba:${abaAtual}`}
        anim={anim}
        rodape={rodape}
        cabecalhoDoCorpo={abas.length > 1 ? <Abas abas={abas} ativa={abaAtual} onMudar={irAba} idBase={idBase} rotulo={t("maps.secoesDaArea", "Seções da área")} /> : null}
        propsDoCorpo={abas.length > 1 ? { role: "tabpanel", id: ids.painel, "aria-labelledby": ids.aba } : undefined}
      >
        {corpo}
      </CascaDetalhe>
      {completo}
    </>
  );
}

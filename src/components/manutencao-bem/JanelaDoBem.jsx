import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { LancLoteDialogo } from "@/components/lotes/LancamentoLoteUi";
import { RAIZ_ATIVIDADES } from "@/components/lancar-atividade/useLancarAtividadeDados";
import { useHojeDaFazenda } from "@/components/lancar-atividade/useHojeDaFazenda";
import { usePermissoesDeAtividade } from "@/components/lancar-atividade/useEstoqueDaAtividade";
import { detalharBem } from "@/services/bemPatrimonialService";
import { listarDepositosParaProcesso, listarProdutosParaProcesso } from "@/services/tarefaCadastroService";
import ManutencaoDoBem from "./ManutencaoDoBem";
import TelaHistoricoDaMaquina from "./TelaHistoricoDaMaquina";
import { bemDasTelas } from "./regrasDaManutencao";
import { t } from "@/lib/i18n";

/**
 * D-PROD-644 / D-PROD-643 — a janela do bem aberta pelo cadastro do Patrimônio: o histórico da máquina ou as
 * manutenções (com o plano de preventiva). Tela cheia no celular e no app; diálogo no computador (o mesmo
 * `LancLoteDialogo` do Lançar atividade). Os produtos e os depósitos são as mesmas opções (e as mesmas chaves de
 * consulta) do lançamento de atividades: o depósito da peça mostra só os que têm o produto.
 *
 * @param {{ aberta: "historico" | "manutencao" | null, bem: any, fazenda: string, onFechar: () => void }} props
 */
export default function JanelaDoBem({ aberta, bem, fazenda, onFechar }) {
  return (
    <LancLoteDialogo open={Boolean(aberta && bem)} onOpenChange={(v) => (v ? null : onFechar())} titulo={aberta === "historico" ? t("machinery.historicoDaMaquina", "Histórico da máquina") : t("machinery.manutencoes", "Manutenções")} telaCheia largo>
      {aberta && bem ? <CorpoDaJanela key={`${aberta}-${bem.id}`} inicio={aberta} bem={bem} fazenda={fazenda} onFechar={onFechar} /> : null}
    </LancLoteDialogo>
  );
}

/** @param {{ inicio: "historico" | "manutencao", bem: any, fazenda: string, onFechar: () => void }} props */
function CorpoDaJanela({ inicio, bem, fazenda, onFechar }) {
  const [tela, setTela] = useState(inicio);
  const { hoje } = useHojeDaFazenda(fazenda);
  const permissoes = usePermissoesDeAtividade().manutencao;
  const ligado = tela === "manutencao" && Boolean(fazenda);
  const { data: produtos = [] } = useQuery({ queryKey: [RAIZ_ATIVIDADES, "produtos", fazenda], queryFn: () => listarProdutosParaProcesso(fazenda), enabled: ligado, retry: false });
  const { data: depositos = [] } = useQuery({ queryKey: [RAIZ_ATIVIDADES, "depositos"], queryFn: () => listarDepositosParaProcesso(), enabled: ligado, retry: false });
  // A linha da lista traz o resumo do bem: sem o medidor, lê o detalhe (a mesma consulta do cadastro de Bens).
  const semMedidor = bem && !("medidor" in bem) && !("medidor_tipo" in bem);
  const { data: detalhe = null } = useQuery({
    queryKey: ["bens-patrimoniais", "detalhe", fazenda, String(bem?.id ?? "")],
    queryFn: () => detalharBem(fazenda, String(bem.id)),
    enabled: Boolean(semMedidor && fazenda && bem?.id),
    retry: false,
    staleTime: 30 * 1000,
  });
  const doBem = bemDasTelas(detalhe ?? bem);
  const nome = doBem.nome.toUpperCase();

  if (tela === "historico") {
    // Do histórico aberto pelas manutenções, o ‹ volta para elas; aberto direto, fecha.
    return <TelaHistoricoDaMaquina bemId={doBem.id} nome={nome} fazenda={fazenda} hoje={hoje} sub={t("machinery.historicoDaMaquina", "Histórico da máquina")} onVoltar={inicio === "historico" ? onFechar : () => setTela("manutencao")} />;
  }
  return (
    <ManutencaoDoBem
      bem={doBem}
      fazenda={fazenda}
      hoje={hoje}
      produtos={/** @type {any[]} */ (produtos)}
      depositos={/** @type {any[]} */ (depositos)}
      permissoes={permissoes}
      sub={nome}
      onVoltar={onFechar}
      onHistorico={() => setTela("historico")}
    />
  );
}

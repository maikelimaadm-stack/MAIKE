import React, { useState } from "react";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { RodapeBotoes } from "@/components/mapa/detalhes-lote/blocos";
import { CardData, Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import { textoDeLinha } from "@/components/cadastro/base1/B1Linhas";
import CampoEscolha from "@/components/lancar-atividade/CampoEscolha";
import { Dado } from "@/components/lancar-atividade/TelasDosItens";
import { CampoTexto, ResumoDoServico } from "./pecas";
import { nomesDaMaquina } from "./regrasDoServico";
import { t } from "@/lib/i18n";

/** O valor do campo enquanto nenhum implemento foi escolhido ("NENHUM" é uma escolha: id ""). */
const NADA_ESCOLHIDO = "__nenhum_escolhido";

/**
 * "Trocar implemento" da máquina do serviço (artefato: Xve): o implemento de agora, a data, o implemento novo (pode
 * ser "NENHUM") e o motivo. "Trocar" grava o registro `troca_implemento` no diário (quem chama troca também o
 * implemento da máquina no serviço).
 *
 * Props (as mesmas do artefato): `item` (a máquina do serviço), `op` (as opções do serviço), `sub`, `hoje`,
 * `enviando`, `erro`, `onVoltar()` e `onGravar({ tipo: "troca_implemento", data, implemento_bem_id,
 * motivo_troca_implemento, operador_id, operador_nome })`.
 *
 * @param {{ item: any, op: import("./regrasDoServico").OpcoesDoServico, sub: string, hoje: string, enviando: boolean, erro: string|null,
 *   onGravar: (dados: Record<string, any>) => void, onVoltar: () => void }} props
 */
export default function TelaTrocarImplemento({ item, op, sub, hoje, enviando, erro, onGravar, onVoltar }) {
  const [form, setForm] = useState({ data: hoje || "", implemento_bem_id: /** @type {string|null} */ (null), motivo: "" });
  const [erros, setErros] = useState(/** @type {string[]} */ ([]));
  const { imp } = nomesDaMaquina(item, op);
  const outros = op.implementos.filter((i) => i.id !== String(item.implemento_bem_id || ""));
  const limparErro = (/** @type {string} */ campo) => setErros((e) => e.filter((x) => x !== campo));

  const gravar = () => {
    const faltas = [form.data ? "" : "data", form.implemento_bem_id === null ? "implemento" : "", form.motivo.trim() ? "" : "motivo"].filter(Boolean);
    setErros(faltas);
    if (faltas.length) return;
    onGravar({
      tipo: "troca_implemento",
      data: form.data,
      implemento_bem_id: form.implemento_bem_id || "",
      motivo_troca_implemento: form.motivo,
      operador_id: item.operador_id,
      operador_nome: item.operador_nome,
    });
  };

  return (
    <CascaDetalhe
      titulo={t("common.trocarImplemento", "Trocar implemento")}
      sub={sub}
      onVoltar={onVoltar}
      chaveTela={`troca-${item.id}`}
      anim="empurrar"
      rodape={<RodapeBotoes itens={[{ chave: "gravar", rotulo: enviando ? t("machinery.gravando", "Gravando…") : t("machinery.trocar", "Trocar"), tom: "verde", desabilitado: enviando, onClick: gravar }]} />}
      data-testid="atividade-tela-trocar-implemento"
    >
      <div className="mk-atp mk-atp--form">
        <ResumoDoServico>
          <Dado rotulo={t("machinery.implementoDeAgora", "Implemento de agora")}>{imp ? textoDeLinha(imp) : t("machinery.nenhum", "Nenhum")}</Dado>
        </ResumoDoServico>
        <CardData rotulo={t("machinery.data", "Data")} value={form.data} max={hoje || undefined} onChange={(v) => setForm((f) => ({ ...f, data: v }))} />
        <Cartao titulo={t("machinery.troca", "Troca")}>
          <CampoEscolha
            rotulo={t("machinery.implementoNovo", "Implemento novo")}
            obrigatorio
            valor={form.implemento_bem_id ?? NADA_ESCOLHIDO}
            opcoes={outros}
            onEscolher={(v) => {
              setForm((f) => ({ ...f, implemento_bem_id: v }));
              limparErro("implemento");
            }}
            vazio={t("machinery.escolherOImplemento", "Escolher o implemento")}
            erro={erros.includes("implemento")}
            testId="troca-implemento"
            dica={t("machinery.pesquisarImplemento", "Pesquisar implemento…")}
          />
          <CampoTexto
            rotulo={t("machinery.motivo", "Motivo")}
            valor={form.motivo}
            onMudar={(v) => {
              setForm((f) => ({ ...f, motivo: v }));
              limparErro("motivo");
            }}
            erro={erros.includes("motivo")}
            testId="troca-motivo"
            placeholder={t("machinery.exQuebrouOBico", "Ex.: quebrou o bico")}
          />
        </Cartao>
        {erro ? <Nota alerta>{erro}</Nota> : null}
      </div>
    </CascaDetalhe>
  );
}

import React, { useState } from "react";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { CardData, CardObservacoes, Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import { BotaoDeTexto, CampoNumero } from "@/components/lancar-atividade/TelasDosItens";
import { CampoTexto, rodapeDeGravar } from "@/components/lancar-atividade/maquinas-servico/pecas";
import { faltasDoPlano, formDoPlano, medidorDoBem } from "./regrasDaManutencao";
import { t } from "@/lib/i18n";

/**
 * D-PROD-644 — o PLANO DE PREVENTIVA do bem (novo ou alterar): o nome, o intervalo pelo medidor (na unidade do cadastro
 * do bem: h, km ou ciclos) e/ou em dias (pelo menos um), e a última vez que foi feito (leitura e data, de onde a conta
 * parte). O ✓ grava; na alteração, "Excluir o plano" (com confirmação de quem chama) fica embaixo.
 *
 * @param {{ plano?: any, bem: { medidor_tipo?: string|null, medidor_unidade?: string|null }, hoje: string, sub?: string, enviando: boolean, erro: string|null,
 *   onGravar: (dados: ReturnType<typeof formDoPlano>) => void, onExcluir?: (() => void) | null, onVoltar: () => void }} props
 */
export default function TelaPlanoManutencao({ plano = null, bem, hoje, sub = "", enviando, erro, onGravar, onExcluir = null, onVoltar }) {
  // O plano novo conta a partir de hoje (a pessoa muda se a última vez foi outro dia).
  const [form, setForm] = useState(() => (plano ? formDoPlano(plano) : { ...formDoPlano(null), ultima_data: hoje || "" }));
  const [faltas, setFaltas] = useState(/** @type {string[]} */ ([]));
  const mudar = (/** @type {Partial<typeof form>} */ m) => setForm((f) => ({ ...f, ...m }));
  const medidor = medidorDoBem(bem);

  const gravar = () => {
    const lista = faltasDoPlano(form, Boolean(medidor));
    setFaltas(lista);
    if (lista.length) return;
    onGravar(medidor ? form : { ...form, intervalo_medidor: "", ultima_leitura: "" });
  };

  return (
    <CascaDetalhe
      titulo={plano ? t("machinery.planoDePreventiva", "Plano de preventiva") : t("machinery.novoPlanoDePreventiva", "Novo plano de preventiva")}
      sub={sub}
      onVoltar={onVoltar}
      chaveTela={`plano-${plano?.id || "novo"}`}
      anim="empurrar"
      rodape={rodapeDeGravar({ rotulo: t("machinery.gravar", "Gravar"), enviando, onClick: gravar })}
      data-testid="tela-plano-manutencao"
    >
      <div className="mk-atp mk-atp--form">
        <Cartao titulo={t("machinery.plano", "Plano")}>
          <CampoTexto rotulo={t("common.nome", "Nome")} valor={form.nome} onMudar={(v) => mudar({ nome: v })} erro={faltas.includes("nome")} testId="plano-nome" placeholder={t("machinery.exTrocaDeOleoDoMotor", "Ex.: troca de óleo do motor")} />
        </Cartao>
        <Cartao titulo={t("machinery.fazerACada", "Fazer a cada")}>
          {medidor ? (
            <CampoNumero
              rotulo={t("machinery.intervalo", "Intervalo ({{unidade}})", { unidade: medidor.unidade })}
              placeholder={t("machinery.ex250", "Ex.: 250")}
              valor={form.intervalo_medidor}
              onMudar={(v) => mudar({ intervalo_medidor: v })}
              erro={faltas.includes("intervalo_medidor") || faltas.includes("intervalo")}
              testId="plano-intervalo-medidor"
            />
          ) : null}
          <CampoNumero
            rotulo={t("machinery.intervaloDias", "Intervalo (dias)")}
            placeholder={t("machinery.ex180", "Ex.: 180")}
            valor={form.intervalo_dias}
            onMudar={(v) => mudar({ intervalo_dias: v.replace(/\D/g, "") })}
            erro={faltas.includes("intervalo_dias") || faltas.includes("intervalo")}
            testId="plano-intervalo-dias"
          />
          {faltas.includes("intervalo") ? (
            <Nota alerta>{medidor ? t("machinery.informeOIntervaloEmEmDiasOu", "Informe o intervalo em {{unidade}}, em dias, ou os dois.", { unidade: medidor.unidade }) : t("machinery.informeOIntervaloEmDias", "Informe o intervalo em dias.")}</Nota>
          ) : (
            <Nota>{medidor ? t("machinery.comOsDoisVenceOQueChegar", "Com os dois, vence o que chegar primeiro.") : t("machinery.esteBemNaoTemMedidorNoCadastro2", "Este bem não tem medidor no cadastro: o plano é só por dias.")}</Nota>
          )}
        </Cartao>
        <CardData rotulo={t("machinery.ultimaVezFeitoEm", "Última vez feito em")} value={form.ultima_data} max={hoje || undefined} onChange={(v) => mudar({ ultima_data: v })}>
          {medidor ? (
            <CampoNumero rotulo={t("machinery.leituraNaUltimaVez", "Leitura na última vez ({{unidade}})", { unidade: medidor.unidade })} placeholder={t("machinery.opcional", "Opcional")} valor={form.ultima_leitura} onMudar={(v) => mudar({ ultima_leitura: v })} testId="plano-ultima-leitura" />
          ) : null}
          <Nota>{t("machinery.aContaDoProximoParteDaquiA", "A conta do próximo parte daqui. A preventiva que cumpre o plano atualiza sozinha.")}</Nota>
        </CardData>
        <CardObservacoes value={form.observacao} onChange={(v) => mudar({ observacao: v })} />
        {erro ? <Nota alerta>{erro}</Nota> : null}
        {onExcluir ? (
          <BotaoDeTexto classeNoComputador="mk-atp__link" tom="erro" onClick={onExcluir} testId="plano-excluir">
            {t("machinery.excluirOPlano", "Excluir o plano")}
          </BotaoDeTexto>
        ) : null}
      </div>
    </CascaDetalhe>
  );
}

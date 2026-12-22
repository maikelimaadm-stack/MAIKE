import React, { useState } from "react";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { CardData, Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import CampoEscolha from "@/components/lancar-atividade/CampoEscolha";
import { CampoNumero, Dado } from "@/components/lancar-atividade/TelasDosItens";
import { numeroNoCampo } from "@/components/lancar-atividade/regrasDaTela";
import { CampoTexto, ResumoDoServico, rodapeDeGravar } from "./pecas";
import { DESTINOS_DA_SOBRA, litrosBr, numeroDe } from "./regrasDoServico";
import { t, tn } from "@/lib/i18n";

/**
 * "Destino da sobra" (artefato: qve): o que fazer com a calda que está no tanque — passar para outro implemento,
 * descartar ou perda (os dois últimos com o motivo, e contam no serviço de origem). Os litros vão de 1 ao saldo.
 *
 * Props (as mesmas do artefato):
 * - `saldo`: os litros no tanque. `impId`: o implemento de agora (fica fora da lista de destino).
 * - `op`: as opções do serviço (os implementos). `sub`, `hoje`, `enviando`, `erro`, `onVoltar()`.
 * - `onGravar({ data, tipo, litros, destino_implemento_id, motivo })`.
 *
 * @param {{ saldo: number, impId: string, op: import("./regrasDoServico").OpcoesDoServico, sub: string, hoje: string, enviando: boolean,
 *   erro: string|null, onVoltar: () => void, onGravar: (dados: Record<string, any>) => void }} props
 */
export default function TelaDestinoDaSobra({ saldo, impId, op, sub, hoje, enviando, erro, onVoltar, onGravar }) {
  const [form, setForm] = useState({ data: hoje || "", tipo: "", destino_implemento_id: "", litros: numeroNoCampo(saldo), motivo: "" });
  const [erros, setErros] = useState(/** @type {string[]} */ ([]));
  const mudar = (/** @type {Partial<typeof form>} */ m) => setForm((f) => ({ ...f, ...m }));
  const implementos = op.implementos.filter((i) => i.id && i.id !== impId);
  const pedeMotivo = form.tipo === "perda" || form.tipo === "descarte";

  const gravar = () => {
    const litros = numeroDe(form.litros);
    const faltas = [
      form.tipo ? "" : "tipo",
      !(litros !== null && litros > 0) || litros > saldo ? "litros" : "",
      form.tipo === "transferencia" && !form.destino_implemento_id ? "destino" : "",
      pedeMotivo && !form.motivo.trim() ? "motivo" : "",
    ].filter(Boolean);
    setErros(faltas);
    if (faltas.length) return;
    onGravar({
      data: form.data,
      tipo: form.tipo,
      litros: form.litros,
      destino_implemento_id: form.tipo === "transferencia" ? form.destino_implemento_id : null,
      motivo: form.motivo,
    });
  };

  return (
    <CascaDetalhe titulo={t("machinery.destinoDaSobra", "Destino da sobra")} sub={sub} onVoltar={onVoltar} chaveTela="destino" anim="empurrar" rodape={rodapeDeGravar({ rotulo: t("common.confirmar", "Confirmar"), enviando, onClick: gravar })} data-testid="atividade-tela-destino">
      <div className="mk-atp mk-atp--form">
        <ResumoDoServico>
          <Dado rotulo={t("machinery.noTanque", "No tanque")}>{litrosBr(saldo)}</Dado>
        </ResumoDoServico>
        <CardData rotulo={t("machinery.data", "Data")} value={form.data} max={hoje || undefined} onChange={(v) => mudar({ data: v })} />
        <Cartao titulo={t("machinery.paraOndeVai", "Para onde vai")}>
          <CampoEscolha
            rotulo={t("machinery.destino", "Destino")}
            obrigatorio
            valor={form.tipo}
            opcoes={[...DESTINOS_DA_SOBRA]}
            onEscolher={(v) => mudar({ tipo: v })}
            vazio={t("machinery.escolherODestino", "Escolher o destino")}
            erro={erros.includes("tipo")}
            testId="destino-tipo"
            semPesquisa
          />
          {form.tipo === "transferencia" ? (
            <CampoEscolha
              rotulo={t("machinery.implemento", "Implemento")}
              obrigatorio
              valor={form.destino_implemento_id}
              opcoes={implementos}
              onEscolher={(v) => mudar({ destino_implemento_id: v })}
              vazio={t("machinery.escolherOImplemento", "Escolher o implemento")}
              erro={erros.includes("destino")}
              testId="destino-implemento"
            />
          ) : null}
          <CampoNumero rotulo={t("machinery.litros", "Litros")} valor={form.litros} onMudar={(v) => mudar({ litros: v })} erro={erros.includes("litros")} testId="destino-litros" />
          {erros.includes("litros") ? <Nota alerta>{tn("machinery.de1A", "De 1 a {{saldo}}.", { saldo: litrosBr(saldo) })}</Nota> : null}
          {pedeMotivo ? (
            <CampoTexto
              rotulo={t("machinery.motivo", "Motivo")}
              valor={form.motivo}
              onMudar={(v) => mudar({ motivo: v })}
              erro={erros.includes("motivo")}
              testId="destino-motivo"
              placeholder={t("machinery.exImplementoQuebrouEACaldaEstragou", "Ex.: implemento quebrou e a calda estragou")}
            />
          ) : null}
        </Cartao>
        {erro ? <Nota alerta>{erro}</Nota> : null}
      </div>
    </CascaDetalhe>
  );
}

import React, { useState } from "react";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { CardData, Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import { CampoNumero } from "@/components/lancar-atividade/TelasDosItens";
import { rodapeDeGravar } from "./pecas";
import { litrosBr, numeroDe } from "./regrasDoServico";
import { t } from "@/lib/i18n";

/**
 * "Sobrou no tanque" (artefato: Lve): a data e os litros que ficaram no tanque do implemento (de 1 até a capacidade).
 * A sobra fica no implemento; no próximo serviço com ele, o sistema pergunta se vai usar.
 *
 * Props (as mesmas do artefato): `capacidade` (litros, ou `null`), `sub`, `hoje`, `enviando`, `erro`, `onVoltar()` e
 * `onGravar({ data, litros })`.
 *
 * @param {{ capacidade: number|null, sub: string, hoje: string, enviando: boolean, erro: string|null, onVoltar: () => void,
 *   onGravar: (dados: { data: string, litros: string }) => void }} props
 */
export default function TelaSobra({ capacidade, sub, hoje, enviando, erro, onVoltar, onGravar }) {
  const [data, setData] = useState(hoje || "");
  const [litros, setLitros] = useState("");
  const [invalido, setInvalido] = useState(false);

  const gravar = () => {
    const n = numeroDe(litros);
    const errado = !(n !== null && n > 0) || (capacidade !== null && n > capacidade);
    setInvalido(errado);
    if (!errado) onGravar({ data, litros });
  };

  return (
    <CascaDetalhe titulo={t("machinery.sobrouNoTanque", "Sobrou no tanque")} sub={sub} onVoltar={onVoltar} chaveTela="sobra" anim="empurrar" rodape={rodapeDeGravar({ rotulo: t("machinery.anotarASobra", "Anotar a sobra"), enviando, onClick: gravar })} data-testid="atividade-tela-sobra">
      <div className="mk-atp mk-atp--form">
        <CardData rotulo={t("machinery.data", "Data")} value={data} max={hoje || undefined} onChange={setData} />
        <Cartao titulo={t("machinery.sobra", "Sobra")}>
          <CampoNumero rotulo={t("machinery.litrosNoTanque", "Litros no tanque")} valor={litros} onMudar={setLitros} erro={invalido} testId="sobra-litros" />
          {invalido ? (
            <Nota alerta>{capacidade ? t("machinery.informeDe1A", "Informe de 1 a {{capacidade}}.", { capacidade: litrosBr(capacidade) }) : t("machinery.informeOsLitros", "Informe os litros.")}</Nota>
          ) : (
            <Nota>{t("machinery.aSobraFicaNoImplementoNoProximo", "A sobra fica no implemento. No próximo serviço com ele, o sistema pergunta se vai usar.")}</Nota>
          )}
        </Cartao>
        {erro ? <Nota alerta>{erro}</Nota> : null}
      </div>
    </CascaDetalhe>
  );
}

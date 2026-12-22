import React from "react";
import { B1Switch } from "@/components/cadastro/base1/Base1Ui";
import { CampoSelect } from "@/components/gestao/GestaoFormParts";
import { Botao, Cartao, Linha, Linhas, Nota } from "./PecasDoStudio";
import { ROTULO_DA_ACAO_OFFLINE, ROTULO_DA_PLATAFORMA, ROTULO_DO_FUNCIONAMENTO, semEntradaDoAplicativo } from "@/domain/makStudio/textosDoStudio";
import { notifyWarning } from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";
import { PLATAFORMAS } from "../../../compartilhado/makStudio/aplicativo.js";
import { politicaOffline } from "../../../compartilhado/makStudio/definicao.js";

const ACOES = /** @type {const} */ (["consultar", "criar", "editar", "excluir", "confirmar", "anexos", "gps"]);

/** Onde o aplicativo aparece e o que dá para fazer sem internet. @param {{ mesa: import("./useMesaDoStudio").MesaDoStudio }} props */
export default function AbaAplicativo({ mesa }) {
  const { modulo, aplicativo: app } = mesa;
  const mudar = async (/** @type {"modulo"|"aplicativo"} */ tipo, /** @type {any[]} */ alteracoes) => {
    const problema = await mesa.mudar(tipo, alteracoes);
    if (problema) notifyWarning(t("studio.naoDeu", "Não deu para mudar"), problema);
  };
  const criar = async () => {
    mesa.comecar((c, m) => c.comAplicativo(m));
    const r = await mesa.guardar();
    if (!r.lancado) notifyWarning(t("studio.naoDeu", "Não deu para mudar"), r.mensagem);
  };
  const plataformas = /** @type {string[]} */ (app?.plataformas ?? []);
  const offline = modulo ? politicaOffline(modulo) : null;
  return (
    <>
      {app ? (
        <>
        <Cartao titulo={t("studio.aplicativo", "Aplicativo")}>
          <div className="b1 mg-b1-form-grid" style={/** @type {any} */ ({ "--b1-colunas": 1 })}>
            <CampoSelect
              label={t("studio.comoFunciona", "Como funciona")}
              value={app.funcionamento}
              onChange={(v) => mudar("aplicativo", [{ op: "definir_dados", dados: { funcionamento: v } }])}
              options={Object.keys(ROTULO_DO_FUNCIONAMENTO).map((k) => ({ value: k, label: ROTULO_DO_FUNCIONAMENTO[k] }))}
              readOnly={mesa.guardando}
              span={12}
            />
          </div>
          <Nota>{semEntradaDoAplicativo()}</Nota>
        </Cartao>
        <Cartao titulo={t("studio.ondeAparece", "Onde aparece")} testId="studio-aplicativo">
          <Linhas>
            {PLATAFORMAS.map((p) => (
              <Linha
                key={p}
                nome={ROTULO_DA_PLATAFORMA[p]}
                lado={<B1Switch checked={plataformas.includes(p)} ariaLabel={ROTULO_DA_PLATAFORMA[p]} disabled={mesa.guardando || (plataformas.length === 1 && plataformas[0] === p)} onChange={(/** @type {boolean} */ v) => mudar("aplicativo", [{ op: "definir_dados", dados: { plataformas: PLATAFORMAS.filter((x) => (x === p ? v : plataformas.includes(x))) } }])} />}
              />
            ))}
          </Linhas>
        </Cartao>
        </>
      ) : (
        <Cartao titulo={t("studio.aplicativo", "Aplicativo")} acao={<Botao comMais rotulo={t("studio.criarOAplicativo", "Criar o aplicativo")} onClick={criar} disabled={mesa.guardando || !modulo} testId="studio-criar-aplicativo" />}>
          <Nota>{t("studio.semAplicativo", "Este módulo ainda não tem um aplicativo. Com ele, quem está no campo abre direto no lançamento.")}</Nota>
        </Cartao>
      )}
      {offline ? (
        <Cartao titulo={t("studio.semInternet", "Sem internet")} testId="studio-sem-internet">
          <Linhas>
            {ACOES.map((k) => (
              <Linha key={k} nome={ROTULO_DA_ACAO_OFFLINE[k]} lado={<B1Switch checked={offline[k] === true} ariaLabel={ROTULO_DA_ACAO_OFFLINE[k]} disabled={mesa.guardando} onChange={(/** @type {boolean} */ v) => mudar("modulo", [{ op: "definir_offline", offline: { [k]: v } }])} />} />
            ))}
          </Linhas>
        </Cartao>
      ) : null}
    </>
  );
}

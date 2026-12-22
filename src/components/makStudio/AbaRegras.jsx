import React, { useState } from "react";
import { B1Switch } from "@/components/cadastro/base1/Base1Ui";
import JanelaDoLimite, { camposDeNumero } from "./JanelaDoLimite";
import { Botao, Cartao, Linha, Linhas, Nota } from "./PecasDoStudio";
import { aprovacaoEmPalavras, condicaoEmPalavras, nomeDoEfeito } from "@/domain/makStudio/textosDoStudio";
import { notifyWarning } from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";

/** Aprovação, avisos e o que o módulo faz em outros módulos. @param {{ mesa: import("./useMesaDoStudio").MesaDoStudio }} props */
export default function AbaRegras({ mesa }) {
  const def = /** @type {Record<string, any>} */ (mesa.modulo);
  const [janela, setJanela] = useState(/** @type {null|"aprovacao"|"regra"} */ (null));
  const temNumero = camposDeNumero(def).length > 0;
  const aprovacao = aprovacaoEmPalavras(def);
  const mudar = async (/** @type {any[]} */ alteracoes) => {
    const problema = await mesa.mudar("modulo", alteracoes);
    if (problema) notifyWarning(t("studio.naoDeu", "Não deu para mudar"), problema);
  };
  const semAprovacao = () => mudar([{ op: "definir_fluxo", fluxo: null }, { op: "definir_fluxo", fluxo: { confirmacao: true } }]);
  const integracoes = /** @type {any[]} */ (def.integracoes ?? []);
  return (
    <>
      <Cartao titulo={t("studio.confirmacaoEAprovacao", "Confirmação e aprovação")} acao={temNumero ? <Botao rotulo={t("studio.pedirAprovacao", "Pedir aprovação")} onClick={() => setJanela("aprovacao")} disabled={mesa.guardando} /> : null}>
        <Linhas>
          <Linha
            nome={t("studio.confirmarRegistro", "Confirmar o registro")}
            detalhe={t("studio.confirmarRegistroNota", "Depois de confirmado, só se muda cancelando.")}
            lado={<B1Switch checked={def.fluxo?.confirmacao === true} onChange={(/** @type {boolean} */ v) => mudar(v ? [{ op: "definir_fluxo", fluxo: { confirmacao: true } }] : [{ op: "definir_fluxo", fluxo: null }])} disabled={mesa.guardando} ariaLabel={t("studio.confirmarRegistro", "Confirmar o registro")} />}
          />
          {aprovacao ? <Linha nome={t("studio.aprovacao", "Aprovação")} detalhe={aprovacao} lado={<Botao rotulo={t("studio.retirar", "Retirar")} onClick={semAprovacao} disabled={mesa.guardando} />} testId="studio-aprovacao" /> : null}
        </Linhas>
      </Cartao>
      <Cartao titulo={t("studio.avisosERecusas", "Avisos e recusas")} acao={temNumero ? <Botao comMais rotulo={t("studio.novaRegra", "Nova regra")} onClick={() => setJanela("regra")} disabled={mesa.guardando} /> : null}>
        {def.regras?.length ? (
          <Linhas>
            {def.regras.map((/** @type {any} */ r) => (
              <Linha
                key={r.id}
                nome={r.mensagem}
                detalhe={`${r.entao === "avisar" ? t("studio.avisaQuando", "Avisa quando") : t("studio.recusaQuando", "Não deixa salvar quando")}: ${condicaoEmPalavras(r.quando, def.campos ?? [])}`}
                lado={<Botao rotulo={t("studio.retirar", "Retirar")} onClick={() => mudar([{ op: "remover_regra", id: r.id }])} disabled={mesa.guardando} />}
              />
            ))}
          </Linhas>
        ) : <Nota>{temNumero ? t("studio.nenhumaRegra", "Nenhuma regra ainda.") : t("studio.regraPedeNumero", "Para criar uma regra, o módulo precisa de um campo de número.")}</Nota>}
      </Cartao>
      {integracoes.length ? (
        <Cartao titulo={t("studio.emOutrosModulos", "Em outros módulos")} testId="studio-efeitos">
          <Linhas>
            {integracoes.map((x) => (
              <Linha
                key={x.id}
                nome={nomeDoEfeito(x.tipo)}
                detalhe={t("studio.soSimuladaNota", "Só simulada: nada é lançado de verdade. Desligue para publicar para todos.")}
                lado={<B1Switch checked={x.ativa !== false} onChange={(/** @type {boolean} */ v) => mudar([{ op: "definir_integracao", item: { ...x, ativa: v } }])} disabled={mesa.guardando} ariaLabel={nomeDoEfeito(x.tipo)} />}
              />
            ))}
          </Linhas>
        </Cartao>
      ) : null}
      {janela ? <JanelaDoLimite definicao={def} uso={janela} salvar={(a) => mesa.mudar("modulo", a)} aoFechar={() => setJanela(null)} /> : null}
    </>
  );
}

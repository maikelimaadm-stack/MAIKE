import React, { useState } from "react";
import { B1Switch } from "@/components/cadastro/base1/Base1Ui";
import CartaoDasEtapas from "./CartaoDasEtapas";
import JanelaDoEfeito from "./JanelaDoEfeito";
import JanelaDoLimite, { comAprovacao } from "./JanelaDoLimite";
import { Botao, Cartao, Linha, Linhas, Nota } from "./PecasDoStudio";
import { camposDaCondicao } from "@/domain/makStudio/montagem";
import { aprovacaoEmPalavras, condicaoEmPalavras, efeitosLigados, nomeDoEfeito } from "@/domain/makStudio/textosDoStudio";
import { confirmar } from "@/lib/maikeConfirmar";
import { notifyWarning } from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";

/** Aprovação, avisos e o que o módulo faz em outros módulos. @param {{ mesa: import("./useMesaDoStudio").MesaDoStudio }} props */
export default function AbaRegras({ mesa }) {
  const def = /** @type {Record<string, any>} */ (mesa.modulo);
  const [janela, setJanela] = useState(/** @type {null|{ uso: "aprovacao"|"regra", item?: any }} */ (null));
  const temCampo = camposDaCondicao(def).length > 0;
  const aprovacao = aprovacaoEmPalavras(def);
  const mudar = async (/** @type {any[]} */ alteracoes) => {
    const problema = await mesa.mudar("modulo", alteracoes);
    if (problema) notifyWarning(t("studio.naoDeu", "Não deu para mudar"), problema);
  };
  const semAprovacao = () => mudar(comAprovacao(def));
  /** A aprovação e o que o módulo faz em outros módulos acontecem na confirmação: sem ela, saem junto, e a pessoa fica sabendo antes. */
  const desligarConfirmacao = async () => {
    const ligados = efeitosLigados(def);
    const sai = [
      aprovacao ? t("studio.perdeAprovacao", "O pedido de aprovação se perde: {{quando}}.", { quando: aprovacao }) : "",
      ligados.length ? t("studio.desligaEfeitos", "Também fica desligado: {{efeitos}}.", { efeitos: ligados.map((x) => nomeDoEfeito(x.tipo)).join(", ") }) : "",
    ].filter(Boolean).join(" ");
    if (sai && !(await confirmar({ titulo: t("studio.desligarConfirmacao", "Desligar a confirmação?"), descricao: sai, textoConfirmar: t("studio.desligar", "Desligar"), perigo: true }))) return;
    await mudar([{ op: "definir_fluxo", fluxo: null }, ...ligados.map((x) => ({ op: "definir_integracao", item: { ...x, ativa: false } }))]);
  };
  const ligarEfeito = (/** @type {any} */ x, /** @type {boolean} */ ativa) => mudar([...(ativa && def.fluxo?.confirmacao !== true ? [{ op: "definir_fluxo", fluxo: { confirmacao: true } }] : []), { op: "definir_integracao", item: { ...x, ativa } }]);
  const retirarEfeito = async (/** @type {any} */ x) => {
    const nome = nomeDoEfeito(x.tipo);
    const ok = await confirmar({ titulo: t("studio.retirarEfeito", "Retirar {{nome}}?", { nome }), descricao: t("studio.retirarEfeitoNota", "Este módulo deixa de fazer isso ao confirmar um registro. O que já foi feito continua como está."), textoConfirmar: t("studio.retirar", "Retirar"), perigo: true });
    if (ok) await mudar([{ op: "remover_integracao", id: x.id }]);
  };
  const integracoes = /** @type {any[]} */ (def.integracoes ?? []);
  const deVerdade = mesa.efeitosLigados;
  const [efeito, setEfeito] = useState(/** @type {{ tipo: string, item?: any }|null} */ (null));
  const novos = deVerdade.filter((tipo) => !integracoes.some((x) => x.tipo === tipo));
  return (
    <>
      <Cartao titulo={t("studio.confirmacaoEAprovacao", "Confirmação e aprovação")} acao={<Botao rotulo={aprovacao ? t("studio.mudarAprovacao", "Mudar a aprovação") : t("studio.pedirAprovacao", "Pedir aprovação")} onClick={() => setJanela({ uso: "aprovacao" })} disabled={mesa.guardando} />}>
        <Linhas>
          <Linha
            nome={t("studio.confirmarRegistro", "Confirmar o registro")}
            detalhe={t("studio.confirmarRegistroNota", "Depois de confirmado, só se muda cancelando.")}
            lado={<B1Switch checked={def.fluxo?.confirmacao === true} onChange={(/** @type {boolean} */ v) => (v ? mudar([{ op: "definir_fluxo", fluxo: { confirmacao: true } }]) : desligarConfirmacao())} disabled={mesa.guardando} ariaLabel={t("studio.confirmarRegistro", "Confirmar o registro")} />}
          />
          {aprovacao ? <Linha nome={t("studio.aprovacao", "Aprovação")} detalhe={aprovacao} lado={<Botao rotulo={t("studio.retirar", "Retirar")} onClick={semAprovacao} disabled={mesa.guardando} />} testId="studio-aprovacao" /> : null}
        </Linhas>
      </Cartao>
      <CartaoDasEtapas mesa={mesa} />
      <Cartao titulo={t("studio.avisosERecusas", "Avisos e recusas")} acao={temCampo ? <Botao comMais rotulo={t("studio.novaRegra", "Nova regra")} onClick={() => setJanela({ uso: "regra" })} disabled={mesa.guardando} /> : null}>
        {def.regras?.length ? (
          <Linhas>
            {def.regras.map((/** @type {any} */ r) => (
              <Linha
                key={r.id} testId={`studio-regra-${r.id}`}
                nome={r.mensagem}
                detalhe={`${r.entao === "avisar" ? t("studio.avisaQuando", "Avisa quando") : t("studio.recusaQuando", "Não deixa salvar quando")}: ${condicaoEmPalavras(r.quando, def.campos ?? [])}`}
                itens={[
                  { id: "mudar", titulo: t("studio.mudar", "Mudar"), simbolo: "pencil", desativado: mesa.guardando, fazer: () => setJanela({ uso: "regra", item: r }) },
                  { id: "retirar", titulo: t("studio.retirar", "Retirar"), simbolo: "trash", destrutivo: true, desativado: mesa.guardando, fazer: () => mudar([{ op: "remover_regra", id: r.id }]) },
                ]}
                rotuloDoMenu={t("studio.opcoesDaRegra", "Opções da regra {{mensagem}}", { mensagem: r.mensagem })}
              />
            ))}
          </Linhas>
        ) : <Nota>{temCampo ? t("studio.nenhumaRegra", "Nenhuma regra ainda.") : t("studio.regraPedeCampo", "Para criar uma regra, inclua antes um campo no módulo.")}</Nota>}
      </Cartao>
      {integracoes.length || novos.length ? (
        <Cartao
          titulo={t("studio.emOutrosModulos", "Em outros módulos")}
          testId="studio-efeitos"
          acao={novos.map((tipo) => <Botao key={tipo} comMais rotulo={nomeDoEfeito(tipo)} onClick={() => setEfeito({ tipo })} disabled={mesa.guardando} testId={`studio-novo-efeito-${tipo}`} />)}
        >
          {integracoes.length ? null : <Nota>{t("studio.nenhumEfeito", "Ao confirmar um registro, este módulo ainda não faz nada em outro módulo.")}</Nota>}
          <Linhas>
            {integracoes.map((x) => (
              <Linha
                key={x.id}
                nome={nomeDoEfeito(x.tipo)}
                detalhe={deVerdade.includes(x.tipo) ? t("studio.ficaPronta", "Ao confirmar o registro, fica pronta para alguém conferir e confirmar.") : t("studio.soSimuladaNota", "Ainda não está ligada no MAIKE: nada é lançado. Ao pôr em uso, ela fica desligada neste módulo.")}
                itens={[
                  ...(deVerdade.includes(x.tipo) ? [{ id: "mudar", titulo: t("studio.mudarCampos", "Mudar os campos"), simbolo: "pencil", fazer: () => setEfeito({ tipo: x.tipo, item: x }) }] : []),
                  { id: "retirar", titulo: t("studio.retirar", "Retirar"), simbolo: "trash", destrutivo: true, desativado: mesa.guardando, fazer: () => retirarEfeito(x) },
                ]}
                rotuloDoMenu={nomeDoEfeito(x.tipo)}
                lado={<B1Switch checked={x.ativa !== false} onChange={(/** @type {boolean} */ v) => ligarEfeito(x, v)} disabled={mesa.guardando} ariaLabel={nomeDoEfeito(x.tipo)} />}
              />
            ))}
          </Linhas>
        </Cartao>
      ) : null}
      {efeito ? <JanelaDoEfeito definicao={def} tipo={efeito.tipo} item={efeito.item} salvar={(a) => mesa.mudar("modulo", a)} aoFechar={() => setEfeito(null)} /> : null}
      {janela ? <JanelaDoLimite definicao={def} uso={janela.uso} item={janela.item} salvar={(a) => mesa.mudar("modulo", a)} aoFechar={() => setJanela(null)} /> : null}
    </>
  );
}

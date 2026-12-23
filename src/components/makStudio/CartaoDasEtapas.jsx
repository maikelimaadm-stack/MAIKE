import React, { useState } from "react";
import { JanelaDaEtapa, JanelaDaPassagem, JanelaDeEtapas } from "./JanelasDasEtapas";
import { SeloDaCor } from "./SelosDaOpcao";
import { Botao, Cartao, Linha, Linhas, Nota } from "./PecasDoStudio";
import { etapasNaTela, moverEtapa, passagemEmPalavras, retirarPassagem, temEtapas } from "@/domain/makStudio/etapas";
import { confirmar } from "@/lib/maikeConfirmar";
import { notifyWarning } from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";

/** @typedef {import("@/domain/makStudio/etapas").Passagem} Passagem */

/**
 * D-PROD-785 — as etapas do processo: por onde cada registro passa, na ordem, e quem passa cada uma.
 * @param {{ mesa: import("./useMesaDoStudio").MesaDoStudio }} props
 */
export default function CartaoDasEtapas({ mesa }) {
  const def = /** @type {Record<string, any>} */ (mesa.modulo);
  const [janela, setJanela] = useState(/** @type {null|{ qual: "criar" }|{ qual: "etapa", id: string }|{ qual: "passagem", passagem: Passagem|null }} */ (null));
  const parado = mesa.guardando;
  const e = etapasNaTela(def);
  const salvar = (/** @type {any[]} */ a) => mesa.mudar("modulo", a);
  const mudar = async (/** @type {any[]} */ alteracoes) => {
    const problema = await salvar(alteracoes);
    if (problema) notifyWarning(t("studio.naoDeu", "Não deu para mudar"), problema);
  };
  const retirar = async () => {
    const ok = await confirmar({ titulo: t("studio.retirarEtapasPergunta", "Retirar as etapas?"), descricao: t("studio.retirarEtapasNota", "O campo continua no módulo, como uma lista comum. Os registros não mudam."), textoConfirmar: t("studio.retirar", "Retirar"), perigo: true });
    if (ok) await mudar([{ op: "definir_etapas", etapas: null }]);
  };
  const titulo = t("studio.etapasDoProcesso", "Etapas do processo");
  const fechar = () => setJanela(null);
  if (!e) {
    return (
      <>
        <Cartao
          titulo={titulo} testId="studio-etapas"
          acao={temEtapas(def)
            ? <Botao rotulo={t("studio.retirar", "Retirar")} onClick={() => void mudar([{ op: "definir_etapas", etapas: null }])} disabled={parado} />
            : <Botao comMais rotulo={t("studio.criarEtapas", "Criar etapas")} onClick={() => setJanela({ qual: "criar" })} disabled={parado} testId="studio-criar-etapas" />}
        >
          <Nota>{temEtapas(def) ? t("studio.etapasSemCampo", "O campo das etapas foi retirado do módulo. Retire as etapas ou traga o campo de volta.") : t("studio.etapasNota", "Diga por onde cada registro passa, como Pedido, Cortado e Entregue. A lista ganha um quadro com uma coluna para cada etapa.")}</Nota>
        </Cartao>
        {janela ? <JanelaDeEtapas definicao={def} salvar={salvar} aoFechar={fechar} /> : null}
      </>
    );
  }
  const nome = (/** @type {string} */ id) => String(e.opcoes.find((o) => o.id === id)?.rotulo ?? "");
  const detalhe = (/** @type {any} */ o) => [
    o.id === e.inicial ? t("studio.comecaAqui", "Começa aqui") : "", e.fim.includes(o.id) ? t("studio.encerraOProcesso", "Encerra o processo") : "", o.inativa === true ? t("studio.etapaDesligada", "Desligada: não recebe mais registros") : "",
  ].filter(Boolean).join(" · ");
  return (
    <>
      <Cartao titulo={titulo} testId="studio-etapas" acao={<Botao comMais rotulo={t("studio.etapa", "Etapa")} onClick={() => setJanela({ qual: "etapa", id: "" })} disabled={parado} testId="studio-nova-etapa" />}>
        <Linhas>
          {e.opcoes.map((o, i) => (
            <Linha
              key={o.id} testId={`studio-etapa-${o.id}`} nome={<SeloDaCor cor={o.cor} rotulo={o.rotulo} />} detalhe={detalhe(o)} rotuloDoMenu={t("studio.opcoesDaEtapa", "Opções da etapa {{nome}}", { nome: o.rotulo })}
              itens={[
                { id: "mudar", titulo: t("common.editar", "Editar"), simbolo: "pencil", desativado: parado, fazer: () => setJanela({ qual: "etapa", id: o.id }) },
                { id: "comecar", titulo: t("studio.comecarPorEsta", "Começar por esta"), simbolo: "checkmark", desativado: parado || o.id === e.inicial || o.inativa === true || e.fim.includes(o.id), fazer: () => void mudar([{ op: "definir_etapas", etapas: { inicial: o.id } }]) },
                { id: "subir", titulo: t("studio.subir", "Subir"), simbolo: "arrow.up", desativado: parado || i === 0, fazer: () => void mudar(moverEtapa(def, o.id, -1)) },
                { id: "descer", titulo: t("studio.descer", "Descer"), simbolo: "arrow.down", desativado: parado || i === e.opcoes.length - 1, fazer: () => void mudar(moverEtapa(def, o.id, 1)) },
                { id: "desligar", titulo: o.inativa === true ? t("studio.ligar", "Ligar") : t("studio.desligar", "Desligar"), simbolo: "eye.slash", desativado: parado || o.id === e.inicial, fazer: () => void mudar([{ op: "alterar_opcao", campo: e.campo, opcao: o.id, dados: { inativa: o.inativa === true ? null : true } }]) },
              ]}
            />
          ))}
        </Linhas>
        <div className="mk-studio__cab" style={{ marginTop: 14 }}>
          <h3>{t("studio.passagens", "Passagens")}</h3>
          <Botao comMais rotulo={t("studio.passagem", "Passagem")} onClick={() => setJanela({ qual: "passagem", passagem: null })} disabled={parado} testId="studio-nova-passagem" />
        </div>
        {e.passagens ? (
          <Linhas>
            {e.passagens.map((p) => (
              <Linha
                key={`${p.de} ${p.para}`} testId={`studio-passagem-${p.de}-${p.para}`} nome={t("studio.dePara", "{{de}} para {{para}}", { de: nome(p.de), para: nome(p.para) })} detalhe={passagemEmPalavras(def, p)}
                itens={[
                  { id: "mudar", titulo: t("common.editar", "Editar"), simbolo: "pencil", desativado: parado, fazer: () => setJanela({ qual: "passagem", passagem: p }) },
                  { id: "retirar", titulo: t("studio.retirar", "Retirar"), simbolo: "trash", destrutivo: true, desativado: parado, fazer: () => void mudar(retirarPassagem(def, p)) },
                ]}
              />
            ))}
          </Linhas>
        ) : null}
        <Nota>{e.passagens ? t("studio.passagensNota", "Só se passa por estas. Sem nenhuma na lista, qualquer etapa passa para qualquer outra.") : t("studio.semPassagensNota", "Hoje qualquer etapa passa para qualquer outra, menos a que encerra. Crie uma passagem para dizer de qual para qual, quem pode e quando.")}</Nota>
        <Nota>{t("studio.etapaDepoisDeConfirmar", "A etapa continua andando depois de confirmar o registro. O que foi lançado nele não muda.")}</Nota>
        <Botao rotulo={t("studio.retirarEtapas", "Retirar as etapas")} onClick={() => void retirar()} disabled={parado} testId="studio-retirar-etapas" />
      </Cartao>
      {janela?.qual === "etapa" ? <JanelaDaEtapa definicao={def} id={janela.id} salvar={salvar} aoFechar={fechar} /> : null}
      {janela?.qual === "passagem" ? <JanelaDaPassagem definicao={def} passagem={janela.passagem} salvar={salvar} aoFechar={fechar} /> : null}
    </>
  );
}

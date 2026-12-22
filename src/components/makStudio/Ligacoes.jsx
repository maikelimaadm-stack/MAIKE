import React from "react";
import { Botao, Cartao, Linha, Linhas, Nota } from "./PecasDoStudio";
import { dadosQueFaltam, dadosTrazidos, ligacoesDe, trazerDado } from "@/domain/makStudio/montagem";
import { descricaoDoTipo } from "@/domain/makStudio/textosDoStudio";
import { t } from "@/lib/i18n";

/**
 * Com que cadastros e módulos este módulo conversa: cada ligação é um campo de escolha, e dela dá para trazer dados que
 * se preenchem sozinhos.
 * @param {{ def: Record<string, any>, modulos: ReadonlyMap<string, { nome: string }>, guardando: boolean, mudar: (a: any[]) => Promise<void>, aoLigar: () => void }} props
 */
export default function Ligacoes({ def, modulos, guardando, mudar, aoLigar }) {
  const ligacoes = ligacoesDe(def);
  return (
    <Cartao titulo={t("studio.ligacoes", "Ligado a outros cadastros e módulos")} testId="studio-ligacoes" acao={<Botao comMais rotulo={t("studio.novaLigacao", "Nova ligação")} onClick={aoLigar} disabled={guardando} testId="studio-nova-ligacao" />}>
      {ligacoes.length ? (
        <Linhas>
          {ligacoes.map((c) => {
            const [trazidos, faltam] = [dadosTrazidos(def, c), guardando ? [] : dadosQueFaltam(def, c)];
            return (
              <Linha
                key={c.id}
                testId={`studio-ligacao-${c.id}`}
                nome={descricaoDoTipo(c, /** @type {any} */ (modulos))}
                detalhe={[t("studio.noCampo", "no campo {{campo}}", { campo: c.rotulo }), trazidos.length ? t("studio.traz", "traz {{dados}}", { dados: trazidos.join(", ") }) : ""].filter(Boolean).join(" · ")}
                itens={faltam.map((d) => ({ id: d.id, titulo: t("studio.trazerDado", "Trazer {{dado}}", { dado: d.nome }), simbolo: "plus", fazer: () => void mudar(trazerDado(def, c, d)) }))}
                rotuloDoMenu={t("studio.trazerDados", "Trazer dados de {{campo}}", { campo: c.rotulo })}
              />
            );
          })}
        </Linhas>
      ) : <Nota>{t("studio.nenhumaLigacao", "Ligue a Produtos, Máquinas, Parceiros ou a outro módulo criado, para escolher em vez de digitar.")}</Nota>}
    </Cartao>
  );
}

import React, { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Botao, Cartao, Linha, Linhas, Nota } from "@/components/makStudio/PecasDoStudio";
import { CHAVE_DAS_AUTOMACOES } from "./useMesaDaAutomacao";
import { fraseDaRecusa, mudarSituacao, voltarParaVersao } from "@/services/makAutomacoesService";
import { confirmar } from "@/lib/maikeConfirmar";
import { notifySuccess, notifyWarning } from "@/lib/maikeNotify";
import { dataHoraNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

/** As versões publicadas, a volta a uma delas e tirar de uso. @param {{ mesa: import("./useMesaDaAutomacao").MesaDaAutomacao, empresaId: string, aoArquivar: () => void }} props */
export default function AbaVersoesDaAutomacao({ mesa, empresaId, aoArquivar }) {
  const cliente = useQueryClient();
  const [ocupado, setOcupado] = useState(false);
  const titulo = t("automation.versoes", "Versões");
  if (!mesa.gravada) return <Cartao titulo={titulo}><Nota>{t("automation.semVersoes", "As versões aparecem depois de publicar.")}</Nota></Cartao>;
  const { definicao, publicacao, versoes } = mesa.gravada;
  const travado = ocupado || mesa.pendente || Boolean(mesa.ocupada);
  const fazer = async (/** @type {() => Promise<unknown>} */ acao, /** @type {string} */ feito) => {
    setOcupado(true);
    try {
      await acao();
      notifySuccess(feito);
      return true;
    } catch (e) {
      notifyWarning(t("automation.naoDeu", "Não deu para mudar"), fraseDaRecusa(e, t("automation.confiraAInternet", "Confira a internet e tente de novo.")));
      return false;
    } finally {
      await cliente.invalidateQueries({ queryKey: [CHAVE_DAS_AUTOMACOES] });
      setOcupado(false);
    }
  };
  const voltar = async (/** @type {number} */ numero) => {
    const ok = await confirmar({ titulo: t("automation.voltarPara", "Voltar para a versão {{numero}}?", { numero }), descricao: t("automation.voltarNota", "O rascunho passa a ser o da versão {{numero}}. O que está rodando não muda até você publicar.", { numero }), textoConfirmar: t("common.voltar", "Voltar") });
    if (ok) await fazer(() => voltarParaVersao(definicao, numero, empresaId), t("automation.rascunhoTrocado", "Rascunho trocado pelo da versão {{numero}}", { numero }));
  };
  const tirar = async () => {
    const ok = await confirmar({ titulo: t("automation.tirarDeUsoPergunta", "Tirar {{nome}} de uso?", { nome: definicao.nome }), descricao: t("automation.tirarDeUsoNota", "Ela para em todas as fazendas. Publicar de novo a traz de volta."), textoConfirmar: t("automation.tirarDeUso", "Tirar de uso"), perigo: true });
    if (ok) await fazer(() => mudarSituacao(definicao, "desativado", empresaId), t("automation.foraDeUsoFeito", "Fora de uso"));
  };
  const arquivar = async () => {
    const ok = await confirmar({ titulo: t("automation.arquivarPergunta", "Arquivar {{nome}}?", { nome: definicao.nome }), descricao: t("automation.arquivarNota", "Ela para, sai da lista e não recebe mais versões. Os avisos já enviados continuam."), textoConfirmar: t("automation.arquivar", "Arquivar"), perigo: true });
    if (ok && (await fazer(() => mudarSituacao(definicao, "arquivado", empresaId), t("automation.arquivada", "Arquivada")))) aoArquivar();
  };
  return (
    <>
      <Cartao titulo={titulo} testId="automacao-versoes">
        {mesa.pendente ? <Nota>{t("automation.salveAntes", "Salve ou descarte as mudanças antes de mexer nas versões.")}</Nota> : null}
        {versoes.length && !publicacao.igual ? <Nota>{t("automation.rascunhoDiferente", "O rascunho tem mudanças que ainda não foram publicadas.")}</Nota> : null}
        {versoes.length ? (
          <Linhas>
            {versoes.map((v) => (
              <Linha
                key={v.numero} nome={t("automation.versaoNumero", "Versão {{numero}}", { numero: v.numero })}
                detalhe={[dataHoraNaTela(new Date(v.criado_em), { dateStyle: "short", timeStyle: "short" }), v.numero === definicao.versao_real && definicao.situacao === "publicado" ? t("automation.emUso", "em uso") : ""].filter(Boolean).join(" · ")}
                lado={<Botao rotulo={t("common.voltar", "Voltar")} onClick={() => voltar(v.numero)} disabled={travado || (v.numero === versoes[0].numero && publicacao.igual)} />}
              />
            ))}
          </Linhas>
        ) : <Nota>{t("automation.semVersoes", "As versões aparecem depois de publicar.")}</Nota>}
      </Cartao>
      <Cartao titulo={t("automation.uso", "Uso")}>
        <Linhas>
          {definicao.situacao === "publicado" && definicao.versao_real !== null ? <Linha nome={t("automation.tirarDeUso", "Tirar de uso")} detalhe={t("automation.tirarDeUsoDetalhe", "Para em todas as fazendas e continua na lista.")} lado={<Botao rotulo={t("automation.tirarDeUso", "Tirar de uso")} onClick={tirar} disabled={travado} />} /> : null}
          <Linha nome={t("automation.arquivar", "Arquivar")} detalhe={t("automation.arquivarDetalhe", "Para e sai da lista.")} lado={<Botao rotulo={t("automation.arquivar", "Arquivar")} onClick={arquivar} disabled={travado} />} />
        </Linhas>
      </Cartao>
    </>
  );
}

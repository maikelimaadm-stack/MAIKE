import React, { useState } from "react";
import { Botao, Cartao, Linha, Linhas, Nota } from "./PecasDoStudio";
import { confirmar } from "@/lib/maikeConfirmar";
import { notifySuccess, notifyWarning } from "@/lib/maikeNotify";
import { dataHoraNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

/**
 * As versões publicadas de uma definição que não é módulo (automação, relatório), a volta a uma delas e tirar de uso.
 * @param {{
 *   gravada: { definicao: any, publicacao: any, versoes: any[] }|null, pendente: boolean, travada: boolean, testId: string,
 *   porta: { voltar: (definicao: any, numero: number) => Promise<unknown>, situacao: (definicao: any, s: 'desativado'|'arquivado') => Promise<unknown>, frase: (e: unknown) => string },
 *   textos: { voltar: (numero: number) => string, tirar: string, tirarDetalhe: string, arquivar: string, arquivarDetalhe: string },
 *   aoMudar: () => Promise<unknown>, aoArquivar: () => void,
 * }} props
 */
export default function VersoesDaDefinicao({ gravada, pendente, travada, testId, porta, textos, aoMudar, aoArquivar }) {
  const [ocupado, setOcupado] = useState(false);
  const titulo = t("automation.versoes", "Versões");
  if (!gravada?.definicao) return <Cartao titulo={titulo}><Nota>{t("automation.semVersoes", "As versões aparecem depois de publicar.")}</Nota></Cartao>;
  const { definicao, publicacao, versoes } = gravada;
  const travado = ocupado || pendente || travada;
  const fazer = async (/** @type {() => Promise<unknown>} */ acao, /** @type {string} */ feito) => {
    setOcupado(true);
    try {
      await acao();
      notifySuccess(feito);
      return true;
    } catch (e) {
      notifyWarning(t("automation.naoDeu", "Não deu para mudar"), porta.frase(e));
      return false;
    } finally {
      await aoMudar();
      setOcupado(false);
    }
  };
  const voltar = async (/** @type {number} */ numero) => {
    const ok = await confirmar({ titulo: t("automation.voltarPara", "Voltar para a versão {{numero}}?", { numero }), descricao: textos.voltar(numero), textoConfirmar: t("common.voltar", "Voltar") });
    if (ok) await fazer(() => porta.voltar(definicao, numero), t("automation.rascunhoTrocado", "Rascunho trocado pelo da versão {{numero}}", { numero }));
  };
  const tirar = async () => {
    const ok = await confirmar({ titulo: t("automation.tirarDeUsoPergunta", "Tirar {{nome}} de uso?", { nome: definicao.nome }), descricao: textos.tirar, textoConfirmar: t("automation.tirarDeUso", "Tirar de uso"), perigo: true });
    if (ok) await fazer(() => porta.situacao(definicao, "desativado"), t("automation.foraDeUsoFeito", "Fora de uso"));
  };
  const arquivar = async () => {
    const ok = await confirmar({ titulo: t("automation.arquivarPergunta", "Arquivar {{nome}}?", { nome: definicao.nome }), descricao: textos.arquivar, textoConfirmar: t("automation.arquivar", "Arquivar"), perigo: true });
    if (ok && (await fazer(() => porta.situacao(definicao, "arquivado"), t("reports.arquivado", "Pronto, arquivado")))) aoArquivar();
  };
  return (
    <>
      <Cartao titulo={titulo} testId={testId}>
        {pendente ? <Nota>{t("automation.salveAntes", "Salve ou descarte as mudanças antes de mexer nas versões.")}</Nota> : null}
        {versoes.length && !publicacao.igual ? <Nota>{t("automation.rascunhoDiferente", "O rascunho tem mudanças que ainda não foram publicadas.")}</Nota> : null}
        {versoes.length ? (
          <Linhas>
            {versoes.map((v) => (
              <Linha
                key={v.numero} nome={t("automation.versaoNumero", "Versão {{numero}}", { numero: v.numero })}
                detalhe={[dataHoraNaTela(new Date(v.criado_em), { dateStyle: "short", timeStyle: "short" }), v.numero === definicao.versao_real && definicao.situacao === "publicado" ? t("automation.emUso", "em uso") : ""].filter(Boolean).join(" · ")}
                lado={<Botao rotulo={t("common.voltar", "Voltar")} onClick={() => void voltar(v.numero)} disabled={travado || (v.numero === versoes[0].numero && publicacao.igual)} />}
              />
            ))}
          </Linhas>
        ) : <Nota>{t("automation.semVersoes", "As versões aparecem depois de publicar.")}</Nota>}
      </Cartao>
      <Cartao titulo={t("automation.uso", "Uso")}>
        <Linhas>
          {definicao.situacao === "publicado" && definicao.versao_real !== null ? <Linha nome={t("automation.tirarDeUso", "Tirar de uso")} detalhe={textos.tirarDetalhe} lado={<Botao rotulo={t("automation.tirarDeUso", "Tirar de uso")} onClick={() => void tirar()} disabled={travado} />} /> : null}
          <Linha nome={t("automation.arquivar", "Arquivar")} detalhe={textos.arquivarDetalhe} lado={<Botao rotulo={t("automation.arquivar", "Arquivar")} onClick={() => void arquivar()} disabled={travado} />} />
        </Linhas>
      </Cartao>
    </>
  );
}

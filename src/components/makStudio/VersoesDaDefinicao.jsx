import React, { useState } from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { Botao, Cartao, Linha, Linhas, Mudancas, Nota } from "./PecasDoStudio";
import { compararVersoesDaPeca } from "@/services/makStudioService";
import { confirmar } from "@/lib/maikeConfirmar";
import { notifySuccess, notifyWarning } from "@/lib/maikeNotify";
import { useHoraDaFazenda } from "@/hooks/useFusoDaFazenda";
import { t } from "@/lib/i18n";

const TUDO = Object.freeze({ montar: true, publicar: true });

/**
 * As versões publicadas de uma definição que não é módulo (automação, relatório), a volta a uma delas e tirar de uso.
 * @param {{
 *   gravada: { definicao: any, publicacao: any, versoes: any[] }|null, pendente: boolean, travada: boolean, testId: string,
 *   porta: { voltar: (definicao: any, numero: number) => Promise<unknown>, situacao: (definicao: any, s: 'desativado'|'arquivado') => Promise<unknown>, frase: (e: unknown) => string },
 *   textos: { voltar: (numero: number) => string, tirar: string, tirarDetalhe: string, arquivar: string, arquivarDetalhe: string },
 *   aoMudar: () => Promise<unknown>, aoArquivar: () => void, empresaId: string, pode?: { montar: boolean, publicar: boolean },
 * }} props `pode`: quem só vê não ganha botão que o servidor recusaria
 */
export default function VersoesDaDefinicao({ gravada, pendente, travada, testId, porta, textos, aoMudar, aoArquivar, empresaId, pode = TUDO }) {
  const hora = useHoraDaFazenda(empresaId);
  const [ocupado, setOcupado] = useState(false);
  const [vendo, setVendo] = useState(/** @type {{ numero: number, mudancas: any[] }|null} */ (null));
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
  const ver = async (/** @type {number} */ numero) => {
    setOcupado(true);
    try { setVendo({ numero, mudancas: await compararVersoesDaPeca(/** @type {any} */ ({ definicao }), { de: numero }) }); } catch (e) { notifyWarning(t("studio.naoDeuParaComparar", "Não deu para comparar"), porta.frase(e)); } finally { setOcupado(false); }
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
                detalhe={[hora(v.criado_em), v.numero === definicao.versao_real && definicao.situacao === "publicado" ? t("automation.emUso", "em uso") : ""].filter(Boolean).join(" · ")}
                lado={(
                  <div className="flex gap-2">
                    <Botao rotulo={t("automation.oQueMudou", "O que mudou")} onClick={() => void ver(v.numero)} disabled={ocupado || (v.numero === versoes[0].numero && publicacao.igual)} />
                    {pode.montar ? <Botao rotulo={t("common.voltar", "Voltar")} onClick={() => void voltar(v.numero)} disabled={travado || (v.numero === versoes[0].numero && publicacao.igual)} /> : null}
                  </div>
                )}
              />
            ))}
          </Linhas>
        ) : <Nota>{t("automation.semVersoes", "As versões aparecem depois de publicar.")}</Nota>}
      </Cartao>
      {vendo ? (
        <B1Janela aberto onFechar={() => setVendo(null)} titulo={t("studio.mudouDesde", "O que mudou desde a versão {{numero}}", { numero: vendo.numero })} testId={`${testId}-mudancas`}>
          <Mudancas mudancas={vendo.mudancas} vazio={t("studio.nadaMudou", "Nada mudou.")} />
        </B1Janela>
      ) : null}
      {pode.publicar ? <Cartao titulo={t("automation.uso", "Uso")}>
        <Linhas>
          {definicao.situacao === "publicado" && definicao.versao_real !== null ? <Linha nome={t("automation.tirarDeUso", "Tirar de uso")} detalhe={textos.tirarDetalhe} lado={<Botao rotulo={t("automation.tirarDeUso", "Tirar de uso")} onClick={() => void tirar()} disabled={travado} />} /> : null}
          <Linha nome={t("automation.arquivar", "Arquivar")} detalhe={textos.arquivarDetalhe} lado={<Botao rotulo={t("automation.arquivar", "Arquivar")} onClick={() => void arquivar()} disabled={travado} />} />
        </Linhas>
      </Cartao> : null}
    </>
  );
}

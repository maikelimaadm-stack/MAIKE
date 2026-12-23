import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import SeloDaSituacao from "./SeloDaSituacao";
import { Botao, Cartao, Linha, Linhas, Nota } from "./PecasDoStudio";
import { CHAVE_DO_STUDIO } from "./useMesaDoStudio";
import { compararVersoesDaPeca, fraseDaRecusa, mudarSituacaoDoConjunto, voltarParaVersao } from "@/services/makStudioService";
import { soOAdministrador, soQuemTemOStudio } from "@/domain/makStudio/textosDoStudio";
import { CHAVES_DOS_MONTADORES } from "@/domain/makStudio/chaves";
import { CHAVE_DO_USO } from "@/services/usoDoStudioService";
import { urlDoModuloCriado } from "@/lib/menuConfig";
import { createPageUrl } from "@/utils";
import { dataHoraNaTela } from "@/lib/regional/formato";
import { confirmar } from "@/lib/maikeConfirmar";
import { notifySuccess, notifyWarning } from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";

/** @param {{ mudancas: any[], vazio: string }} props */
const Mudancas = ({ mudancas, vazio }) => (mudancas.length ? <Linhas>{mudancas.map((m, i) => <Linha key={i} nome={primeira(m.mensagem)} detalhe={m.nivel === "incompativel" ? t("studio.impedePublicar", "Impede publicar") : null} />)}</Linhas> : <Nota>{vazio}</Nota>);
const primeira = (/** @type {string} */ s) => s.charAt(0).toUpperCase() + s.slice(1);

/** O que está publicado, o que o rascunho muda e a volta a uma versão. @param {{ mesa: import("./useMesaDoStudio").MesaDoStudio|import("./useMesaDaExtensao").MesaDaExtensao, empresaId: string|null }} props */
export default function AbaVersoes({ mesa, empresaId }) {
  const cliente = useQueryClient();
  const navegar = useNavigate();
  const [vendo, setVendo] = useState(/** @type {{ numero: number, mudancas: any[] }|null} */ (null));
  const [ocupado, setOcupado] = useState(false);
  // D-PROD-749: campos criados num cadastro que já existe. Não têm teste nem registros próprios, e abrem na tela do cadastro.
  const cadastro = "cadastro" in mesa ? mesa.cadastro : null;
  const conjunto = mesa.conjunto;
  if (!conjunto) return <Cartao titulo={t("studio.versoes", "Versões")}><Nota>{cadastro ? t("studio.semVersoesDoCadastro", "As versões aparecem depois que você publicar.") : t("studio.semVersoesAinda", "As versões aparecem depois que você guardar o rascunho e tocar em Testar.")}</Nota></Cartao>;
  const peca = conjunto.pecas[0];
  const { definicao, publicacao, versoes } = peca;
  const travado = ocupado || mesa.pendente || mesa.guardando;

  const fazer = async (/** @type {() => Promise<unknown>} */ acao, /** @type {string} */ feito) => {
    setOcupado(true);
    try {
      await acao();
      notifySuccess(feito);
    } catch (e) {
      notifyWarning(t("studio.naoDeu", "Não deu para mudar"), fraseDaRecusa(e, t("studio.tenteDeNovo", "Confira a internet e tente de novo.")));
    } finally {
      await Promise.all([[CHAVE_DO_STUDIO], [CHAVE_DO_USO], ...CHAVES_DOS_MONTADORES].map((queryKey) => cliente.invalidateQueries({ queryKey })));
      setOcupado(false);
    }
  };
  const ver = async (/** @type {number} */ numero) => {
    setOcupado(true);
    try {
      setVendo({ numero, mudancas: await compararVersoesDaPeca(peca, { de: numero }) });
    } catch (e) {
      notifyWarning(t("studio.naoDeuParaComparar", "Não deu para comparar"), fraseDaRecusa(e, t("studio.tenteDeNovo", "Confira a internet e tente de novo.")));
    } finally {
      setOcupado(false);
    }
  };
  const voltar = async (/** @type {number} */ numero) => {
    const ok = await confirmar({
      titulo: t("studio.voltarPara", "Voltar para a versão {{numero}}?", { numero }), descricao: t("studio.voltarNota", "O rascunho de agora é trocado pelo da versão {{numero}}. O que está publicado não muda até você publicar de novo.", { numero }),
      textoConfirmar: t("common.voltar", "Voltar"),
    });
    if (ok) await fazer(() => voltarParaVersao(peca, numero, empresaId), t("studio.rascunhoTrocado", "Rascunho trocado pelo da versão {{numero}}", { numero }));
  };
  const situacao = async (/** @type {"publicado"|"desativado"|"arquivado"} */ para) => {
    const textos = {
      publicado: null,
      desativado: [t("studio.desativarPergunta", "Desativar {{nome}}?", { nome: conjunto.linha.nome }), cadastro ? t("studio.desativarCamposNota", "Os campos novos somem da ficha e da tabela. O que já foi preenchido continua guardado, e dá para ativar de novo.") : t("studio.desativarNota", "Ninguém lança mais por ele. Os registros continuam guardados, e dá para ativar de novo."), t("studio.desativar", "Desativar")],
      arquivado: [t("studio.arquivarPergunta", "Arquivar {{nome}}?", { nome: conjunto.linha.nome }), t("studio.arquivarNota", "Ele sai de uso e para de receber versões. Os registros continuam guardados."), t("studio.arquivar", "Arquivar")],
    }[para];
    if (textos && !(await confirmar({ titulo: textos[0], descricao: textos[1], textoConfirmar: textos[2], perigo: true }))) return;
    await fazer(() => mudarSituacaoDoConjunto(conjunto, para, empresaId), { publicado: t("studio.ativado", "Ativado"), desativado: t("studio.desativado", "Desativado"), arquivado: t("studio.arquivado", "Arquivado") }[para]);
  };
  const problemas = conjunto.pecas.flatMap((p) => p.publicacao.problemas).filter((x) => x.codigo !== "modulo_nao_publicado");
  return (
    <>
      <Cartao titulo={versoes.length ? t("studio.noRascunho", "No rascunho, desde a versão {{numero}}", { numero: versoes[0].numero }) : t("studio.rascunho", "Rascunho")} testId="studio-rascunho">
        {mesa.pendente ? <Nota>{t("studio.guardeAntes", "Há mudanças que ainda não foram guardadas.")}</Nota> : null}
        {versoes.length ? <Mudancas mudancas={publicacao.mudancas} vazio={t("studio.rascunhoIgual", "Igual à última versão.")} /> : <Nota>{cadastro ? t("studio.nuncaPublicado", "Ainda não foi publicado.") : t("studio.nuncaTestado", "Ainda não foi para teste.")}</Nota>}
        {problemas.length ? (
          <>
            <Nota>{t("studio.faltaParaPublicar", "Falta para publicar")}:</Nota>
            <Linhas>{problemas.map((p, i) => <Linha key={i} nome={primeira(p.mensagem)} />)}</Linhas>
          </>
        ) : null}
      </Cartao>
      {versoes.length ? (
        <Cartao titulo={t("studio.versoes", "Versões")} testId="studio-versoes">
          <Linhas>
            {versoes.map((v) => (
              <Linha
                key={v.numero}
                nome={t("studio.versaoNumero", "Versão {{numero}}", { numero: v.numero })}
                detalhe={dataHoraNaTela(new Date(v.criado_em), { dateStyle: "short", timeStyle: "short" })}
                lado={v.numero === definicao.versao_real ? <SeloDaSituacao situacao={definicao.situacao === "publicado" ? "publicado" : definicao.situacao} /> : v.numero === definicao.versao_teste ? <SeloDaSituacao situacao="teste" /> : null}
                rotuloDoMenu={t("studio.opcoesDaVersao", "Opções da versão {{numero}}", { numero: v.numero })}
                itens={[
                  { id: "ver", titulo: t("studio.verOQueMudou", "Ver o que mudou desde ela"), simbolo: "eye", desativado: ocupado, fazer: () => ver(v.numero) },
                  { id: "voltar", titulo: t("studio.voltarParaEsta", "Voltar para esta"), simbolo: "arrow.counterclockwise", desativado: travado, fazer: () => voltar(v.numero) },
                ]}
              />
            ))}
          </Linhas>
        </Cartao>
      ) : null}
      {versoes.length && definicao.situacao !== "arquivado" ? (
        <Cartao
          titulo={t("studio.emUso", "Em uso")}
          testId="studio-em-uso"
          acao={cadastro ? (definicao.situacao === "publicado" ? <Botao rotulo={t("studio.abrirCadastro", "Abrir {{nome}}", { nome: cadastro.nome })} onClick={() => navegar(createPageUrl(cadastro.pagina))} testId="studio-abrir-cadastro" /> : null) : mesa.modulo && definicao.situacao !== "desativado" ? (
            <div className="mk-studio__acoes">
              {definicao.versao_teste !== null && definicao.versao_teste !== definicao.versao_real ? <Botao rotulo={t("studio.usarEmTeste", "Usar em teste")} onClick={() => navegar(`${createPageUrl(urlDoModuloCriado(definicao.id))}&teste=1`)} testId="studio-usar-teste" /> : null}
              {definicao.versao_real !== null ? <Botao rotulo={t("studio.abrirModulo", "Abrir")} onClick={() => navegar(createPageUrl(urlDoModuloCriado(definicao.id)))} testId="studio-abrir-modulo" /> : null}
            </div>
          ) : null}
        >
          {definicao.situacao === "desativado" ? null : <Nota>{cadastro ? soQuemTemOStudio() : soOAdministrador()}</Nota>}
          <Linhas>
            <Linha
              nome={definicao.situacao === "desativado" ? t("studio.estaDesativado", "Está desativado") : t("studio.estaAtivo", "Está ativo")}
              detalhe={cadastro ? null : t("studio.registrosGuardados", { one: "{{count}} registro guardado", other: "{{count}} registros guardados" }, { count: conjunto.linha.registros })}
              itens={[
                definicao.situacao === "desativado"
                  ? { id: "ativar", titulo: t("studio.ativar", "Ativar"), simbolo: "checkmark", desativado: travado, fazer: () => situacao("publicado") }
                  : { id: "desativar", titulo: t("studio.desativar", "Desativar"), simbolo: "pause.circle", desativado: travado, fazer: () => situacao("desativado") },
                // Um cadastro só tem um conjunto de campos: arquivado, não daria para criar outro.
                ...(cadastro ? [] : [{ id: "arquivar", titulo: t("studio.arquivar", "Arquivar"), simbolo: "trash", destrutivo: true, desativado: travado, fazer: () => situacao("arquivado") }]),
              ]}
            />
          </Linhas>
        </Cartao>
      ) : null}
      {vendo ? (
        <B1Janela aberto onFechar={() => setVendo(null)} titulo={t("studio.mudouDesde", "O que mudou desde a versão {{numero}}", { numero: vendo.numero })} testId="studio-janela-mudancas">
          <Mudancas mudancas={vendo.mudancas} vazio={t("studio.nadaMudou", "Nada mudou.")} />
        </B1Janela>
      ) : null}
    </>
  );
}

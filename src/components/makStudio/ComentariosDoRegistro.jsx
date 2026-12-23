import React, { useMemo, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import B1Field from "@/components/cadastro/base1/B1Field";
import B1MultiSelecao from "@/components/cadastro/base1/B1MultiSelecao";
import { CampoTextoLongo } from "@/components/patrimonio/PatrimonioFormParts";
import { Botao, Cartao, Linha, Linhas, Nota } from "./PecasDoStudio";
import { useEnvioUnico } from "./useEnvioUnico";
import { CHAVE_DO_USO, apagarComentario, comentar, comentariosDoRegistro, pessoasDoModulo } from "@/services/usoDoStudioService";
import { confirmarExclusao } from "@/lib/maikeConfirmar";
import { dataHoraNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";
import { LIMITES } from "../../../compartilhado/makStudio/constantes.js";

/** @typedef {import("../../../compartilhado/makStudio/servico/comentarios.js").Comentario} Comentario @typedef {import("../../../compartilhado/makStudio/servico/comentarios.js").PessoaDoComentario} PessoaDoComentario */
const nomeDe = (/** @type {PessoaDoComentario} */ p) => p.nome ?? t("studio.pessoaQueSaiu", "Pessoa que saiu da conta");

/** Um comentário: quem, quando, o texto como foi escrito e quem foi marcado. @param {{ comentario: Comentario, aoApagar: (() => void)|null }} props */
function UmComentario({ comentario: { autor, em, apagado, texto, marcados }, aoApagar }) {
  return (
    <Linha
      testId="uso-comentario" nome={nomeDe(autor)}
      detalhe={(
        <>
          {dataHoraNaTela(new Date(em), { dateStyle: "short", timeStyle: "short" })}
          {(apagado ? t("studio.comentarioApagado", "Comentário apagado") : String(texto)).split("\n").map((x, i) => <React.Fragment key={i}><br /><span style={{ overflowWrap: "anywhere" }}>{x}</span></React.Fragment>)}
          {marcados.length ? <><br />{t("studio.marcou", "Marcou: {{pessoas}}", { pessoas: marcados.map(nomeDe).join(", ") })}</> : null}
        </>
      )}
      itens={aoApagar ? [{ id: "apagar", titulo: t("studio.apagar", "Apagar"), destrutivo: true, fazer: aoApagar }] : []}
      rotuloDoMenu={t("studio.opcoesDoComentario", "Opções do comentário")}
    />
  );
}

/**
 * Os comentários do registro aberto: quem o vê lê e escreve, e só o autor apaga o seu. Não mexe no registro. No servidor que ainda
 * não tem a tabela, nada aparece.
 * @param {{ modulo: import("@/services/usoDoStudioService").Disponivel, quem: import("@/services/usoDoStudioService").Quem, registro: any, online: boolean }} props
 */
export default function ComentariosDoRegistro({ modulo, quem, registro, online }) {
  const cliente = useQueryClient();
  const [texto, setTexto] = useState("");
  const [marcados, setMarcados] = useState(/** @type {string[]} */ ([]));
  const { enviando, enviar } = useEnvioUnico(modulo.documento);
  const onde = useMemo(() => ({ modulo_id: modulo.id, empresa_id: quem.empresa_id, ambiente: quem.ambiente }), [modulo.id, quem.empresa_id, quem.ambiente]);
  const chave = [CHAVE_DO_USO, "comentarios", registro.id];
  const { data, isError, isFetching, hasNextPage, fetchNextPage, refetch } = useInfiniteQuery({
    queryKey: chave, queryFn: ({ pageParam }) => comentariosDoRegistro({ ...onde, registro_id: registro.id, cursor: pageParam }),
    initialPageParam: /** @type {string|null} */ (null), getNextPageParam: (/** @type {any} */ p) => p.proximo, enabled: online, staleTime: 0, retry: false,
  });
  const disponivel = data?.pages[0].disponivel === true;
  const pessoas = useQuery({ queryKey: [CHAVE_DO_USO, "pessoas", ...Object.values(onde)], queryFn: () => pessoasDoModulo(onde), enabled: online && disponivel, staleTime: 5 * 60_000, retry: false }).data ?? [];
  if (data ? !disponivel : online && !isError) return null;

  const comentarios = (data?.pages ?? []).flatMap((p) => p.comentarios);
  const recarregar = () => cliente.invalidateQueries({ queryKey: chave });
  const mandar = async () => {
    if (!(await enviar(t("studio.naoComentou", "O comentário não foi enviado"), { ...onde, registro_id: registro.id, texto: texto.trim(), marcados }, comentar))) return;
    setTexto(""); setMarcados([]);
    await recarregar();
  };
  const apagar = async (/** @type {string} */ comentario_id) => {
    if (!(await confirmarExclusao(t("studio.apagarComentarioPergunta", "O texto some para todos, e fica a marca de que houve um comentário."), { titulo: t("studio.apagarComentario", "Apagar o comentário?"), textoConfirmar: t("studio.apagar", "Apagar") }))) return;
    if (await enviar(t("studio.naoApagou", "Não foi apagado"), { ...onde, registro_id: registro.id, comentario_id }, apagarComentario)) await recarregar();
  };
  return (
    <Cartao titulo={t("studio.comentarios", "Comentários")} testId="uso-comentarios">
      {!online ? <Nota>{t("studio.comentarSemInternet", "Comentar precisa de internet.")}</Nota> : disponivel ? (
        <>
          <div className="b1 mg-b1-form-grid" style={/** @type {any} */ ({ "--b1-colunas": 1 })}>
            <CampoTextoLongo label={t("studio.escreverComentario", "Escrever um comentário")} value={texto} onChange={setTexto} maxLength={LIMITES.letrasDoComentario} readOnly={enviando} />
            {pessoas.length ? (
              <B1Field label={t("studio.marcarPessoas", "Marcar pessoas")} span={12} hasValue={marcados.length > 0} disabled={enviando}>
                <B1MultiSelecao rotulo={t("studio.marcarPessoas", "Marcar pessoas")} opcoes={pessoas.map((p) => ({ value: p.id, label: p.nome }))} valor={marcados} onChange={setMarcados} disabled={enviando} maximo={LIMITES.marcadosNoComentario} maiusculas={false} />
              </B1Field>
            ) : null}
          </div>
          <div className="mk-studio__acoes" style={{ marginTop: 10 }}><Botao rotulo={enviando ? t("common.enviando", "Enviando") : t("studio.comentar", "Comentar")} onClick={() => void mandar()} disabled={enviando || !texto.trim()} testId="uso-comentar" /></div>
        </>
      ) : null}
      {comentarios.length ? <Linhas>{comentarios.map((c) => <UmComentario key={c.id} comentario={c} aoApagar={online && c.meu && !c.apagado ? () => void apagar(c.id) : null} />)}</Linhas> : null}
      {!online ? null : isError ? <><Nota>{t("studio.comentariosNaoVieram", "Não deu para trazer os comentários. Confira a internet e tente de novo.")}</Nota><Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => void refetch()} /></>
        : hasNextPage ? <Botao rotulo={t("studio.verMais", "Ver mais")} onClick={() => void fetchNextPage()} disabled={isFetching} testId="uso-comentarios-mais" />
          : comentarios.length ? null : <Nota>{t("studio.semComentarios", "Nenhum comentário ainda.")}</Nota>}
    </Cartao>
  );
}

import React, { useEffect, useRef, useState } from "react";
import { Camera, Loader2, Mic, Send, Square, Trash2, X } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import VisualizadorDeFotos from "@/components/tarefas/VisualizadorDeFotos";
import useGravadorDeAudio from "@/hooks/useGravadorDeAudio";
import { podeAgirNaTarefa } from "@/lib/tarefas/permissoesDaTarefa";
import { comentarTarefa, excluirAnexoTarefa, listarComentariosTarefa } from "@/services/tarefasAcoesService";
import { eventosDaFilaDeEnvio } from "@/services/sincronizacaoService";
import { confirmarExclusao } from "@/lib/maikeConfirmar";
import { reduzirFoto } from "@/lib/imagens/reduzirFoto";
import { LIMITE_DAS_FOTOS_NA_TAREFA, avisoDeFotosDemais, conferirFotoEscolhida, tamanhoNaTarefa } from "@/lib/imagens/fotosDaTarefa";
import { mensagemDaRecusa } from "./AcoesTarefa";
import { diaEMesNaTela, horaNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

/*
 * D-PROD-398 (Fatia 3) — comentários da tarefa: texto, foto e áudio.
 *
 * Lista: quem escreveu, quando, o texto, as fotos (miniatura que abre em tela cheia) e o áudio (tocador). O que foi
 * escrito sem internet aparece com "Aguardando envio" e sobe sozinho depois.
 * Escrever: só quem gerencia ou um dos responsáveis (a regra do servidor). Até 3 anexos por comentário; a foto é
 * conferida e reduzida como no formulário da tarefa; o áudio é toque para começar e toque para parar, até 3 minutos.
 * Excluir um anexo: o autor ou quem gerencia, e só com internet.
 *
 * Etapa 1b do SQLite: a foto e o áudio vão para o comentário como ARQUIVO (o Blob) — não são lidos para virar `data:`
 * aqui. Guardado sem internet, o arquivo fica no aparelho; só o envio o transforma no formato do servidor. A prévia
 * na tela é um endereço local do arquivo (solto quando o anexo sai).
 */

export const CHAVE_COMENTARIOS = "comentarios-tarefa";
/** Espera depois de um evento da fila para reler os comentários (os eventos seguidos viram uma releitura). */
const ESPERA_DOS_EVENTOS_MS = 200;
export const MAX_ANEXOS_POR_COMENTARIO = 3;

/** Endereço local para mostrar o arquivo antes de enviar ("" onde o navegador não cria). @param {Blob} arquivo */
const urlDaPrevia = (arquivo) => (typeof URL !== "undefined" && typeof URL.createObjectURL === "function" ? URL.createObjectURL(arquivo) : "");
/** @param {string} url */
const soltarPrevia = (url) => {
  if (url && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(url);
};

/**
 * Os anexos cabem num comentário? Mesma conta das fotos da tarefa (o envio tem o mesmo limite de 4 MB no servidor).
 * @param {number[]} tamanhos bytes de cada arquivo
 */
const cabemNoComentario = (tamanhos) => {
  const total = tamanhos.reduce((soma, b) => soma + tamanhoNaTarefa(b), 0);
  return { cabe: total <= LIMITE_DAS_FOTOS_NA_TAREFA, total };
};

/** "1:05" @param {number} s */
export const relogio = (s) => {
  const total = Math.max(0, Math.floor(Number(s) || 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

/** "12/12 às 14:05" @param {unknown} valor */
const quando = (valor) => {
  if (!valor) return "";
  const d = new Date(/** @type {any} */ (valor));
  if (Number.isNaN(d.getTime())) return "";
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return t("activities.as3", "{{dia}} às {{hora}}", { dia: diaEMesNaTela(dd, mm), hora: horaNaTela(d, { hour: "2-digit", minute: "2-digit" }) });
};

const useOnline = () => {
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine !== false);
  useEffect(() => {
    const atualizar = () => setOnline(navigator.onLine !== false);
    window.addEventListener("online", atualizar);
    window.addEventListener("offline", atualizar);
    return () => {
      window.removeEventListener("online", atualizar);
      window.removeEventListener("offline", atualizar);
    };
  }, []);
  return online;
};

/**
 * @typedef {{ chave: string, tipo: 'foto'|'audio', arquivo: Blob, previa: string, nome?: string, duracao_segundos?: number, tamanho_bytes?: number, mime?: string, tamanhoBlob: number }} AnexoNovo
 *   `previa`: endereço local do arquivo, só para mostrar antes de enviar
 */

/**
 * @param {{ tarefa: any, acesso: any, onComentou?: (estado: 'enviado'|'aguardando') => void }} props
 *   `acesso`: o `useAcessoATarefas()` de quem monta a tela.
 *   `onComentou`: avisa quem monta (para reler o histórico da tarefa).
 */
export default function ComentariosTarefa({ tarefa, acesso, onComentou }) {
  const tarefaId = tarefa?.id;
  const queryClient = useQueryClient();
  const online = useOnline();
  const podeEscrever = Boolean(tarefa) && podeAgirNaTarefa(tarefa, acesso);

  const { data: comentarios = [], isLoading, isError, refetch } = useQuery({
    queryKey: [CHAVE_COMENTARIOS, tarefaId],
    queryFn: async () => {
      const lista = await listarComentariosTarefa(tarefaId);
      return Array.isArray(lista) ? lista : [];
    },
    enabled: Boolean(tarefaId),
    staleTime: 30 * 1000,
  });

  // O que estava na fila subiu (ou a internet voltou): lê de novo para tirar o "Aguardando envio". Eventos seguidos (uma
  // passada avisa várias vezes) viram UMA releitura, ESPERA_DOS_EVENTOS_MS depois do último.
  useEffect(() => {
    if (!tarefaId) return undefined;
    /** @type {ReturnType<typeof setTimeout> | null} */
    let agendada = null;
    const reler = () => {
      if (agendada) clearTimeout(agendada);
      agendada = setTimeout(() => {
        agendada = null;
        queryClient.invalidateQueries({ queryKey: [CHAVE_COMENTARIOS, tarefaId] });
      }, ESPERA_DOS_EVENTOS_MS);
    };
    let eventos = ["online"];
    try {
      eventos = [...eventosDaFilaDeEnvio(), "online"];
    } catch {
      /* só a volta da internet */
    }
    eventos.forEach((e) => window.addEventListener(e, reler));
    return () => {
      if (agendada) clearTimeout(agendada);
      eventos.forEach((e) => window.removeEventListener(e, reler));
    };
  }, [queryClient, tarefaId]);

  const [texto, setTexto] = useState("");
  const [anexos, setAnexos] = useState(/** @type {AnexoNovo[]} */ ([]));
  const [enviando, setEnviando] = useState(false);
  const [excluindo, setExcluindo] = useState(/** @type {string | null} */ (null));
  const [fotosAbertas, setFotosAbertas] = useState(/** @type {{ fotos: string[], indice: number } | null} */ (null));
  const entradaFoto = useRef(/** @type {HTMLInputElement | null} */ (null));
  const contador = useRef(0);
  const novaChave = () => `a${(contador.current += 1)}`;

  const cheio = anexos.length >= MAX_ANEXOS_POR_COMENTARIO;

  // As prévias dos anexos que ainda não foram enviados saem com a tela.
  const anexosRef = useRef(anexos);
  anexosRef.current = anexos;
  useEffect(() => () => anexosRef.current.forEach((a) => soltarPrevia(a.previa)), []);

  /** @param {AnexoNovo} anexo */
  const juntarAnexo = (anexo) => {
    if (anexos.length >= MAX_ANEXOS_POR_COMENTARIO) {
      toast.error(t("activities.noMaximoAnexosPorComentario", "No máximo {{MAX_ANEXOS_POR_COMENTARIO}} anexos por comentário.", { MAX_ANEXOS_POR_COMENTARIO }));
      return;
    }
    setAnexos((antes) => [...antes, anexo].slice(0, MAX_ANEXOS_POR_COMENTARIO));
  };

  const audioPronto = async (/** @type {any} */ audio) => {
    if (!audio?.blob) return;
    const cabe = cabemNoComentario([...anexos.map((a) => a.tamanhoBlob), Number(audio.tamanho_bytes) || 0]);
    if (!cabe.cabe) {
      toast.error(t("activities.oAudioNaoCabeJuntoComOs", "O áudio não cabe junto com os outros anexos. Envie em outro comentário."));
      return;
    }
    juntarAnexo({
      chave: novaChave(),
      tipo: "audio",
      arquivo: audio.blob,
      previa: urlDaPrevia(audio.blob),
      nome: "Áudio",
      duracao_segundos: audio.duracao_segundos,
      tamanho_bytes: audio.tamanho_bytes,
      mime: audio.mime,
      tamanhoBlob: audio.tamanho_bytes,
    });
  };

  const gravador = useGravadorDeAudio({
    maxSegundos: 180,
    maxBytes: 2 * 1024 * 1024,
    aoTerminarSozinho: (audio) => {
      if (audio) toast.info(t("activities.aGravacaoParouSozinhaNoLimiteDe", "A gravação parou sozinha no limite de 3 minutos."));
      audioPronto(audio);
    },
  });

  const tocarMicrofone = async () => {
    if (gravador.gravando) {
      const audio = await gravador.parar();
      await audioPronto(audio);
      return;
    }
    if (cheio) {
      toast.error(t("activities.noMaximoAnexosPorComentario", "No máximo {{MAX_ANEXOS_POR_COMENTARIO}} anexos por comentário.", { MAX_ANEXOS_POR_COMENTARIO }));
      return;
    }
    await gravador.iniciar();
  };

  const escolherFotos = async (/** @type {React.ChangeEvent<HTMLInputElement>} */ e) => {
    const escolhidas = Array.from(e.target.files || []);
    e.target.value = "";
    if (!escolhidas.length) return;
    /** @type {AnexoNovo[]} */
    const aceitas = [];
    for (const arquivo of escolhidas) {
      if (anexos.length + aceitas.length >= MAX_ANEXOS_POR_COMENTARIO) {
        toast.error(t("activities.noMaximoAnexosPorComentario", "No máximo {{MAX_ANEXOS_POR_COMENTARIO}} anexos por comentário.", { MAX_ANEXOS_POR_COMENTARIO }));
        break;
      }
      const conferida = conferirFotoEscolhida(arquivo);
      if (conferida.ok === false) {
        toast.error(conferida.motivo);
        continue;
      }
      const reduzida = await reduzirFoto(conferida.arquivo);
      const cabe = cabemNoComentario([...[...anexos, ...aceitas].map((a) => a.tamanhoBlob), reduzida.size]);
      if (!cabe.cabe) {
        toast.error(avisoDeFotosDemais(cabe.total));
        break;
      }
      aceitas.push({
        chave: novaChave(),
        tipo: "foto",
        arquivo: reduzida,
        previa: urlDaPrevia(reduzida),
        nome: String(/** @type {any} */ (reduzida).name || "Foto"),
        tamanho_bytes: reduzida.size,
        mime: reduzida.type || "image/jpeg",
        tamanhoBlob: reduzida.size,
      });
    }
    if (aceitas.length) setAnexos((antes) => [...antes, ...aceitas].slice(0, MAX_ANEXOS_POR_COMENTARIO));
  };

  const enviar = async () => {
    const limpo = texto.trim();
    if (enviando || gravador.gravando || (!limpo && !anexos.length)) return;
    setEnviando(true);
    try {
      const resposta = await comentarTarefa(tarefa, {
        ...(limpo ? { texto: limpo } : {}),
        ...(anexos.length
          ? {
              anexos: anexos.map(({ tipo, arquivo, nome, duracao_segundos, tamanho_bytes, mime }) => ({
                tipo,
                arquivo,
                ...(nome ? { nome } : {}),
                ...(duracao_segundos != null ? { duracao_segundos } : {}),
                ...(tamanho_bytes != null ? { tamanho_bytes } : {}),
                ...(mime ? { mime } : {}),
              })),
            }
          : {}),
      });
      const estado = resposta?.estado === "aguardando" ? "aguardando" : "enviado";
      toast.success(estado === "aguardando" ? t("activities.salvoNoAparelhoEnviaQuandoTiverInternet", "Salvo no aparelho, envia quando tiver internet") : t("activities.feito", "Feito"));
      setTexto("");
      anexos.forEach((a) => soltarPrevia(a.previa));
      setAnexos([]);
      await queryClient.invalidateQueries({ queryKey: [CHAVE_COMENTARIOS, tarefaId] });
      onComentou?.(estado);
    } catch (erro) {
      toast.error(mensagemDaRecusa(erro, t("activities.naoDeuParaEnviarTenteDeNovo", "Não deu para enviar. Tente de novo.")));
    } finally {
      setEnviando(false);
    }
  };

  /** @param {any} anexo @param {any} comentario */
  const podeExcluirAnexo = (anexo, comentario) => {
    if (!anexo?.id || comentario?._aguardando || comentario?._atencao) return false;
    if (acesso?.gerencia) return true;
    const autor = anexo.autor_id ?? comentario?.autor_id;
    return Boolean(acesso?.usuarioId) && autor === acesso.usuarioId;
  };

  /** @param {any} anexo */
  const excluirAnexo = async (anexo) => {
    if (excluindo) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      toast.error(t("activities.semInternetSoDaParaExcluirCom", "Sem internet: só dá para excluir com internet."));
      return;
    }
    const ok = await confirmarExclusao(anexo?.tipo === "audio" ? t("activities.excluirEsteAudio", "Excluir este áudio?") : t("activities.excluirEstaFoto", "Excluir esta foto?"));
    if (!ok) return;
    setExcluindo(String(anexo.id));
    try {
      await excluirAnexoTarefa(tarefaId, anexo.id);
      toast.success(t("activities.feito", "Feito"));
      await queryClient.invalidateQueries({ queryKey: [CHAVE_COMENTARIOS, tarefaId] });
      onComentou?.("enviado");
    } catch (erro) {
      toast.error(mensagemDaRecusa(erro, t("activities.naoDeuParaExcluirTenteDeNovo", "Não deu para excluir. Tente de novo.")));
    } finally {
      setExcluindo(null);
    }
  };

  /** @param {any} anexo @param {any} comentario */
  const botaoExcluir = (anexo, comentario) =>
    podeExcluirAnexo(anexo, comentario) ? (
      <button
        type="button"
        onClick={() => excluirAnexo(anexo)}
        disabled={!online || excluindo != null}
        title={!online ? t("activities.semInternetSoDaParaExcluirCom", "Sem internet: só dá para excluir com internet.") : undefined}
        aria-label={anexo.tipo === "audio" ? t("activities.excluirAudio", "Excluir áudio") : t("activities.excluirFoto", "Excluir foto")}
        className="ds-botao ds-botao--icone ds-botao--perigo flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--ds-superficie)] text-[var(--ds-erro)] shadow-[var(--ds-s1)] disabled:opacity-40"
      >
        {excluindo === String(anexo.id) ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Trash2 className="h-4 w-4" aria-hidden />}
      </button>
    ) : null;

  const nomeDoAutor = (/** @type {any} */ c) =>
    String(c?.autor_nome || "").trim() || (c?._aguardando || (acesso?.usuarioId && c?.autor_id === acesso.usuarioId) ? acesso?.nomeUsuario || t("activities.voce", "Você") : t("activities.semNome", "Sem nome"));

  let lista;
  if (isLoading) {
    lista = (
      <p role="status" className="px-1 py-2 text-sm text-[var(--ds-texto-3)]">
        {t("activities.carregandoComentarios", "Carregando comentários...")}
      </p>
    );
  } else if (isError && !comentarios.length) {
    lista = (
      <div role="alert" className="flex items-center justify-between gap-2 px-1 py-2 text-sm text-[var(--ds-texto-2)]">
        <span>{t("activities.naoFoiPossivelCarregarOsComentarios", "Não foi possível carregar os comentários.")}</span>
        <button type="button" onClick={() => refetch()} className="font-semibold text-[var(--ds-acento-texto)] underline">
          {t("activities.tentarDeNovo", "Tentar de novo")}
        </button>
      </div>
    );
  } else if (!comentarios.length) {
    lista = <p className="px-1 py-2 text-sm text-[var(--ds-texto-3)]">{t("activities.nenhumComentarioAinda", "Nenhum comentário ainda.")}</p>;
  } else {
    lista = (
      <ul className="flex flex-col gap-2" aria-label={t("activities.comentariosDaTarefa", "Comentários da tarefa")}>
        {comentarios.map((c, i) => {
          const anexosDoComentario = Array.isArray(c?.anexos) ? c.anexos : [];
          const fotos = anexosDoComentario.filter((a) => a?.tipo === "foto" && a?.url);
          const audios = anexosDoComentario.filter((a) => a?.tipo === "audio" && a?.url);
          return (
            <li key={c?.id ?? `c-${i}`} className="rounded-[var(--ds-r-card)] bg-[var(--ds-superficie)] p-3 shadow-[var(--ds-s1)]" data-mk-comentario="" data-aguardando={c?._aguardando ? "" : undefined}>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--ds-texto-3)]">
                <span className="text-sm font-semibold text-[var(--ds-texto)]">{nomeDoAutor(c)}</span>
                <span>{quando(c?.created_date || c?.createdAt)}</span>
                {c?._aguardando || c?._atencao ? (
                  <span className="rounded-full bg-[var(--ds-aviso-fundo)] px-2 py-0.5 text-xs font-semibold text-[var(--ds-aviso-texto)]">{c?._atencao ? t("activities.precisaDeAtencao", "Precisa de atenção") : t("activities.aguardandoEnvio", "Aguardando envio")}</span>
                ) : null}
              </div>
              {c?.texto ? <p className="mt-1 whitespace-pre-line break-words text-[15px] text-[var(--ds-texto)]">{c.texto}</p> : null}
              {fotos.length ? (
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {fotos.map((f, j) => (
                    <div key={f.id ?? `f-${j}`} className="relative aspect-square">
                      <button
                        type="button"
                        onClick={() => setFotosAbertas({ fotos: fotos.map((x) => x.url), indice: j })}
                        aria-label={t("activities.abrirFotoDoComentario", "Abrir foto {{j}} do comentário", { j: j + 1 })}
                        className="h-full w-full overflow-hidden rounded-[var(--ds-r-campo)] bg-[var(--ds-superficie-2)]"
                      >
                        <img src={f.url} alt={f.nome || t("activities.foto2", "Foto {{j}}", { j: j + 1 })} className="h-full w-full object-cover" />
                      </button>
                      <div className="absolute right-1 top-1">{botaoExcluir(f, c)}</div>
                    </div>
                  ))}
                </div>
              ) : null}
              {audios.map((a, j) => (
                <div key={a.id ?? `a-${j}`} className="mt-2 flex items-center gap-2">
                  <audio controls preload="none" src={a.url} className="h-10 min-w-0 flex-1" aria-label={(a.duracao_segundos ? t("activities.audioDe", "Áudio de {{duracao_segundos}}", { duracao_segundos: relogio(a.duracao_segundos) }) : t("activities.audio2", "Áudio"))}>
                    <track kind="captions" />
                  </audio>
                  {a.duracao_segundos ? <span className="text-xs text-[var(--ds-texto-3)]">{relogio(a.duracao_segundos)}</span> : null}
                  {botaoExcluir(a, c)}
                </div>
              ))}
            </li>
          );
        })}
      </ul>
    );
  }

  const podeEnviar = !enviando && !gravador.gravando && (texto.trim().length > 0 || anexos.length > 0);

  return (
    // A regra de quem pode é a do servidor (responsável, autor ou quem gerencia), fora da leitura do texto do botão.
    <div className="flex flex-col gap-2" data-permissao-explicita="" data-mk-comentarios-tarefa="">
      {lista}

      {podeEscrever ? (
        <div className="flex flex-col gap-2 rounded-[var(--ds-r-card)] bg-[var(--ds-superficie)] p-2 shadow-[var(--ds-s1)]">
          <textarea
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            rows={2}
            aria-label={t("activities.escrevaUmComentario", "Escreva um comentário")}
            placeholder={t("activities.escrevaAqui", "Escreva aqui")}
            className="w-full resize-y rounded-[var(--ds-r-campo)] border border-[var(--ds-borda)] bg-[var(--ds-superficie)] p-2 text-base text-[var(--ds-texto)] focus:border-[var(--ds-acento)] focus:outline-none"
          />

          {anexos.length ? (
            <ul className="flex flex-wrap gap-2" aria-label={t("activities.anexosDoComentario", "Anexos do comentário")}>
              {anexos.map((a) => (
                <li key={a.chave} className="relative">
                  {a.tipo === "foto" ? (
                    <img src={a.previa || undefined} alt={t("activities.fotoParaEnviar", "Foto para enviar")} className="h-16 w-16 rounded-[var(--ds-r-campo)] border border-[var(--ds-borda)] object-cover" />
                  ) : (
                    <span className="flex h-16 items-center gap-1 rounded-[var(--ds-r-campo)] bg-[var(--ds-superficie-2)] px-3 text-sm text-[var(--ds-texto)]">
                      <Mic className="h-4 w-4" aria-hidden />
                      {t("activities.audio", "Áudio {{duracao_segundos}}", { duracao_segundos: relogio(a.duracao_segundos ?? 0) })}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      soltarPrevia(a.previa);
                      setAnexos((antes) => antes.filter((x) => x.chave !== a.chave));
                    }}
                    aria-label={a.tipo === "foto" ? t("activities.tirarAFoto2", "Tirar a foto") : t("activities.tirarOAudio", "Tirar o áudio")}
                    className="absolute -right-1.5 -top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-[var(--ds-erro)] text-[var(--ds-superficie)] shadow-[var(--ds-s1)]"
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          {gravador.erro ? (
            <p role="alert" className="text-sm font-medium text-[var(--ds-erro)]">
              {gravador.erro}
            </p>
          ) : null}

          <input ref={entradaFoto} type="file" accept="image/*" multiple className="hidden" onChange={escolherFotos} aria-label={t("activities.escolherFotoDoComentario", "Escolher foto do comentário")} />
          <div className="flex items-stretch gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => entradaFoto.current?.click()}
              disabled={enviando || gravador.gravando || cheio}
              aria-label={t("activities.foto", "Foto")}
              className="ds-botao--icone h-14 w-14 shrink-0 rounded-full [&_svg]:size-6"
            >
              <Camera aria-hidden />
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={tocarMicrofone}
              disabled={enviando || (!gravador.gravando && cheio)}
              aria-label={gravador.gravando ? t("activities.pararGravacao", "Parar gravação {{segundos}}", { segundos: relogio(gravador.segundos) }) : t("activities.gravarAudio", "Gravar áudio")}
              aria-pressed={gravador.gravando}
              className={
                gravador.gravando
                  ? "ds-botao--perigo h-14 shrink-0 rounded-[var(--ds-r-pill)] px-4 text-base font-bold [&_svg]:size-5"
                  : "ds-botao--icone h-14 w-14 shrink-0 rounded-full [&_svg]:size-6"
              }
            >
              {gravador.gravando ? (
                <>
                  <Square aria-hidden />
                  <span>{relogio(gravador.segundos)}</span>
                </>
              ) : (
                <Mic aria-hidden />
              )}
            </Button>
            <Button
              type="button"
              onClick={enviar}
              disabled={!podeEnviar}
              className="h-14 flex-1 rounded-[var(--ds-r-pill)] text-lg font-bold [&_svg]:size-5"
            >
              {enviando ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />}
              <span>{t("activities.enviar", "Enviar")}</span>
            </Button>
          </div>
          {gravador.gravando ? (
            <div className="flex items-center justify-between text-sm text-[var(--ds-texto-2)]">
              <span>{t("activities.gravandoToqueNoQuadradoParaParar", "Gravando... toque no quadrado para parar.")}</span>
              <button type="button" onClick={gravador.cancelar} className="font-semibold text-[var(--ds-texto-3)] underline">
                {t("activities.descartar", "Descartar")}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <VisualizadorDeFotos fotos={fotosAbertas?.fotos ?? []} indice={fotosAbertas ? fotosAbertas.indice : null} onMudar={(i) => setFotosAbertas((a) => (a ? { ...a, indice: i } : a))} onFechar={() => setFotosAbertas(null)} />
    </div>
  );
}

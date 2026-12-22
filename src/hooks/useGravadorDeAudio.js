import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "@/lib/i18n";

/**
 * D-PROD-398 (Fatia 3) — gravar áudio no celular para o comentário da tarefa.
 *
 * Usa o microfone do aparelho (`getUserMedia`) e o gravador do navegador (`MediaRecorder`).
 * Toca para começar e toca para parar (segurar o dedo por minutos é difícil no campo). Para sozinho
 * em `maxSegundos` (180 s, o limite do servidor) ou quando o áudio chega perto de `maxBytes` (2 MB).
 *
 * No app Android o pedido do microfone passa pela ponte do app (ela pede a permissão RECORD_AUDIO ao
 * sistema quando a página pede o microfone); o manifesto do app declara RECORD_AUDIO e MODIFY_AUDIO_SETTINGS.
 *
 * O resultado de `parar()`: `{ blob, duracao_segundos, mime, tamanho_bytes }` (ou `null` se não gravou nada). O
 * áudio fica como Blob (etapa 1b do SQLite: o comentário guarda o arquivo, e só a hora de enviar o transforma no
 * formato do servidor). Quando para sozinho, o resultado vai para `aoTerminarSozinho` (se foi passado); sem ele, fica guardado
 * para o próximo `parar()`.
 */

/** Tipos de áudio, do preferido ao último recurso. */
export const TIPOS_DE_AUDIO = Object.freeze(["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus", "audio/ogg"]);

export const MENSAGEM_SEM_PERMISSAO = "Libere o microfone nas configurações do celular";
export const MENSAGEM_SEM_SUPORTE = "Este aparelho não grava áudio aqui. Atualize o app.";
export const MENSAGEM_SEM_MICROFONE = "Não achei o microfone deste aparelho.";
export const MENSAGEM_FALHOU = "Não deu para gravar. Tente de novo.";
export const MENSAGEM_GRANDE_DEMAIS = "O áudio ficou grande demais. Grave um mais curto.";

/** Qualidade de voz: 32 kbit/s dá uns 720 KB em 3 minutos (cabe nos 2 MB). */
const BITS_POR_SEGUNDO = 32000;

/** O aparelho tem microfone e gravador nesta tela? */
export const gravacaoSuportada = () =>
  typeof window !== "undefined" &&
  typeof window.MediaRecorder === "function" &&
  typeof navigator !== "undefined" &&
  typeof navigator.mediaDevices?.getUserMedia === "function";

/**
 * O primeiro tipo de áudio que o gravador aceita ("" = deixa o gravador escolher).
 * @param {any} [Gravador]
 */
export const escolherTipoDeAudio = (Gravador = typeof window !== "undefined" ? window.MediaRecorder : undefined) => {
  if (typeof Gravador?.isTypeSupported !== "function") return "";
  return TIPOS_DE_AUDIO.find((t) => {
    try {
      return Gravador.isTypeSupported(t);
    } catch {
      return false;
    }
  }) || "";
};

/**
 * Mensagem simples para o erro do pedido do microfone.
 * @param {any} erro
 */
export const mensagemDoErroDoMicrofone = (erro) => {
  const nome = String(erro?.name || "");
  if (nome === "NotAllowedError" || nome === "PermissionDeniedError" || nome === "SecurityError") return t("common.libereOMicrofoneNasConfiguracoesDoCelular", "Libere o microfone nas configurações do celular");
  if (nome === "NotFoundError" || nome === "DevicesNotFoundError" || nome === "OverconstrainedError") return t("common.naoAcheiOMicrofoneDesteAparelho", "Não achei o microfone deste aparelho.");
  if (nome === "NotSupportedError" || nome === "TypeError") return t("common.esteAparelhoNaoGravaAudioAquiAtualize", "Este aparelho não grava áudio aqui. Atualize o app.");
  return t("common.naoDeuParaGravarTenteDeNovo", "Não deu para gravar. Tente de novo.");
};

/**
 * @typedef {{ blob: Blob, duracao_segundos: number, mime: string, tamanho_bytes: number }} AudioGravado
 */

/**
 * @param {{ maxSegundos?: number, maxBytes?: number, aoTerminarSozinho?: (audio: AudioGravado | null) => void }} [opcoes]
 */
export default function useGravadorDeAudio({ maxSegundos = 180, maxBytes = 2 * 1024 * 1024, aoTerminarSozinho } = {}) {
  const [suportado] = useState(gravacaoSuportada);
  const [gravando, setGravando] = useState(false);
  const [segundos, setSegundos] = useState(0);
  const [erro, setErro] = useState(/** @type {string | null} */ (null));

  /** Tudo da gravação em andamento (não precisa redesenhar a tela). */
  const atual = useRef(
    /** @type {{ gravador: any, fluxo: any, pedacos: Blob[], bytes: number, inicio: number, relogio: any, mime: string, terminar: ((a: AudioGravado | null) => void) | null, promessa: Promise<AudioGravado | null> | null, sozinho: boolean, descartar: boolean } | null} */ (null)
  );
  /** Resultado de quando parou sozinho, entregue no próximo `parar()`. */
  const guardado = useRef(/** @type {AudioGravado | null} */ (null));
  const aoTerminarRef = useRef(aoTerminarSozinho);
  aoTerminarRef.current = aoTerminarSozinho;
  const montado = useRef(true);
  /** O número do último pedido de microfone (quem volta com outro número chegou tarde). */
  const pedidoDoMicrofone = useRef(0);

  const desligarMicrofone = (/** @type {any} */ g) => {
    if (!g) return;
    clearInterval(g.relogio);
    try {
      g.fluxo?.getTracks?.().forEach((/** @type {any} */ t) => t.stop());
    } catch {
      /* já desligado */
    }
  };

  /** Pede ao gravador para parar; a promessa resolve quando o áudio estiver pronto. */
  const pedirParada = useCallback((/** @type {{ sozinho?: boolean, descartar?: boolean }} */ { sozinho = false, descartar = false } = {}) => {
    const g = atual.current;
    if (!g) return Promise.resolve(null);
    g.sozinho = g.sozinho || sozinho;
    g.descartar = g.descartar || descartar;
    if (g.gravador?.state !== "inactive") {
      try {
        g.gravador.stop();
      } catch {
        g.terminar?.(null);
      }
    }
    return g.promessa || Promise.resolve(null);
  }, []);

  const iniciar = useCallback(async () => {
    if (atual.current) return true;
    setErro(null);
    guardado.current = null;
    if (!gravacaoSuportada()) {
      setErro(t("common.esteAparelhoNaoGravaAudioAquiAtualize", "Este aparelho não grava áudio aqui. Atualize o app."));
      return false;
    }
    // Um pedido de microfone por vez; se a tela fechar (ou outro pedido entrar) enquanto o celular pergunta a
    // permissão, o microfone que chegar é desligado na hora — nada fica gravando sem tela.
    const pedido = (pedidoDoMicrofone.current += 1);
    let fluxo;
    try {
      fluxo = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      if (montado.current && pedidoDoMicrofone.current === pedido) setErro(mensagemDoErroDoMicrofone(e));
      return false;
    }
    if (!montado.current || pedidoDoMicrofone.current !== pedido || atual.current) {
      desligarMicrofone({ fluxo });
      return false;
    }
    const mime = escolherTipoDeAudio(window.MediaRecorder);
    let gravador;
    try {
      gravador = new window.MediaRecorder(fluxo, mime ? { mimeType: mime, audioBitsPerSecond: BITS_POR_SEGUNDO } : { audioBitsPerSecond: BITS_POR_SEGUNDO });
    } catch {
      try {
        gravador = new window.MediaRecorder(fluxo);
      } catch (e) {
        desligarMicrofone({ fluxo });
        setErro(mensagemDoErroDoMicrofone(e));
        return false;
      }
    }

    /** @type {any} */
    const g = { gravador, fluxo, pedacos: [], bytes: 0, inicio: Date.now(), relogio: null, mime, terminar: null, promessa: null, sozinho: false, descartar: false };
    g.promessa = new Promise((resolve) => {
      g.terminar = resolve;
    });
    atual.current = g;

    gravador.ondataavailable = (/** @type {any} */ e) => {
      if (!e?.data || !(e.data.size > 0)) return;
      g.pedacos.push(e.data);
      g.bytes += e.data.size;
      // Perto do limite do servidor: para sozinho (folga para o último pedaço).
      if (g.bytes >= maxBytes * 0.95) pedirParada({ sozinho: true });
    };
    gravador.onstop = () => {
      desligarMicrofone(g);
      if (atual.current === g) atual.current = null;
      if (montado.current) setGravando(false);
      /** @type {AudioGravado | null} */
      let audio = null;
      if (!g.descartar && g.pedacos.length) {
        const tipo = String(gravador.mimeType || g.mime || "audio/webm");
        const blob = new Blob(g.pedacos, { type: tipo });
        if (blob.size > maxBytes) {
          if (montado.current) setErro(t("common.oAudioFicouGrandeDemaisGraveUm", "O áudio ficou grande demais. Grave um mais curto."));
        } else {
          const duracao = Math.min(maxSegundos, Math.max(1, Math.round((Date.now() - g.inicio) / 1000)));
          audio = { blob, duracao_segundos: duracao, mime: tipo, tamanho_bytes: blob.size };
        }
      }
      g.terminar?.(audio);
      if (g.sozinho && !g.descartar) {
        // Com quem receba na hora, entrega uma vez só; sem, fica para o próximo `parar()`.
        if (montado.current && aoTerminarRef.current) aoTerminarRef.current(audio);
        else guardado.current = audio;
      }
    };
    gravador.onerror = () => {
      if (montado.current) setErro(t("common.naoDeuParaGravarTenteDeNovo", "Não deu para gravar. Tente de novo."));
      pedirParada({ descartar: true });
    };

    try {
      // Entrega pedaços a cada segundo: dá para conferir o tamanho enquanto grava.
      gravador.start(1000);
    } catch (e) {
      desligarMicrofone(g);
      atual.current = null;
      setErro(mensagemDoErroDoMicrofone(e));
      return false;
    }
    setSegundos(0);
    setGravando(true);
    g.relogio = setInterval(() => {
      const passados = Math.floor((Date.now() - g.inicio) / 1000);
      if (montado.current) setSegundos(Math.min(passados, maxSegundos));
      if (passados >= maxSegundos) pedirParada({ sozinho: true });
    }, 250);
    return true;
  }, [maxBytes, maxSegundos, pedirParada]);

  /** Para e devolve o áudio (ou o que parou sozinho antes). */
  const parar = useCallback(async () => {
    if (!atual.current) {
      const pronto = guardado.current;
      guardado.current = null;
      return pronto;
    }
    const audio = await pedirParada();
    guardado.current = null;
    return audio;
  }, [pedirParada]);

  /** Para e joga fora. */
  const cancelar = useCallback(() => {
    guardado.current = null;
    setSegundos(0);
    pedirParada({ descartar: true });
  }, [pedirParada]);

  // Saiu da tela gravando: desliga o microfone e descarta.
  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
      const g = atual.current;
      if (g) {
        g.descartar = true;
        try {
          if (g.gravador?.state !== "inactive") g.gravador.stop();
        } catch {
          /* nada */
        }
        desligarMicrofone(g);
      }
    };
  }, []);

  return { suportado, gravando, segundos, erro, iniciar, parar, cancelar };
}

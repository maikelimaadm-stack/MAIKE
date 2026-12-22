/**
 * D-PROD-639 — conversa ao vivo com o MAK IA (Realtime por WebRTC, piloto restrito).
 *
 * O app cria a oferta SDP com o microfone e um canal de dados, o servidor negocia com a OpenAI (a chave fica lá) e
 * devolve a resposta SDP. A voz dela chega pelo áudio da conexão; dá para interromper falando (o servidor corta a
 * resposta). Para não cobrar silêncio, a conversa fecha sozinha depois de `parada_seg` sem ninguém falar, e sempre
 * no prazo da sessão. Fecha também ao sair do painel, trocar de fazenda ou desmontar.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import { abrirConversaAoVivoNaFazenda, conversaAoVivoDisponivel, encerrarConversaAoVivoNoServidor } from '@/services/assistenteService';
import { t } from '@/lib/i18n';

/** @typedef {'parada'|'conectando'|'ouvindo'|'falando'} EstadoAoVivo */

/** Eventos do canal que contam como "alguém falando" (zera o relógio de parada). */
const FALA_DA_PESSOA = new Set(['input_audio_buffer.speech_started']);
const FALA_DELA_COMECA = new Set(['output_audio_buffer.started', 'response.created']);
const FALA_DELA_ACABA = new Set(['output_audio_buffer.stopped', 'response.done']);

/** Há WebRTC e microfone neste navegador? */
export const temConversaAoVivo = () =>
  typeof window !== 'undefined' && typeof window.RTCPeerConnection === 'function' && !!globalThis.navigator?.mediaDevices?.getUserMedia;

/**
 * @param {{ empresaId: string|null, ativo: boolean }} p `ativo` = painel aberto (fechar o painel encerra)
 */
export default function useConversaAoVivo({ empresaId, ativo }) {
  const [disponivel, setDisponivel] = useState(false);
  const [estado, setEstado] = useState(/** @type {EstadoAoVivo} */ ('parada'));
  const [erro, setErro] = useState('');
  const ref = useRef(/** @type {{ abrindo: boolean, pc: RTCPeerConnection|null, stream: MediaStream|null, audio: HTMLAudioElement|null, id: string|null, relogio: any, prazo: any, ultimo: number, paradaMs: number, falando: boolean }} */ ({ abrindo: false, pc: null, stream: null, audio: null, id: null, relogio: null, prazo: null, ultimo: 0, paradaMs: 30_000, falando: false }));

  // Só pergunta ao servidor uma vez por fazenda; erro ou sem WebRTC = não mostra.
  useEffect(() => {
    let vivo = true;
    if (!empresaId || !temConversaAoVivo()) {
      setDisponivel(false);
      return undefined;
    }
    conversaAoVivoDisponivel()
      .then((r) => {
        if (!vivo) return;
        setDisponivel(r?.disponivel === true);
        if (Number.isFinite(r?.parada_seg)) ref.current.paradaMs = Number(r.parada_seg) * 1000;
      })
      .catch(() => vivo && setDisponivel(false));
    return () => {
      vivo = false;
    };
  }, [empresaId]);

  const encerrar = useCallback((/** @type {string} */ motivo = 'x') => {
    const s = ref.current;
    s.abrindo = false;
    if (s.relogio) clearInterval(s.relogio);
    if (s.prazo) clearTimeout(s.prazo);
    s.relogio = null;
    s.prazo = null;
    try {
      s.stream?.getTracks().forEach((t) => t.stop());
    } catch {
      /* já parado */
    }
    try {
      s.pc?.close();
    } catch {
      /* já fechado */
    }
    if (s.audio) {
      s.audio.srcObject = null;
    }
    const id = s.id;
    s.pc = null;
    s.stream = null;
    s.id = null;
    s.falando = false;
    if (id) encerrarConversaAoVivoNoServidor(id, typeof motivo === 'string' ? motivo : 'x');
    setEstado('parada');
  }, []);

  const iniciar = useCallback(async () => {
    // D-PROD-640: trava na hora do toque. Antes, um segundo toque enquanto o aparelho pedia o microfone abria
    // outra sessão (e cada abertura conta no teto).
    if (!empresaId || ref.current.pc || ref.current.abrindo) return false;
    ref.current.abrindo = true;
    setErro('');
    setEstado('conectando');
    const s = ref.current;
    // O elemento de áudio nasce e toca já no toque (o iPhone só deixa tocar som que começou num toque).
    if (!s.audio) {
      s.audio = new Audio();
      s.audio.autoplay = true;
      s.audio.setAttribute?.('playsinline', 'true');
    }
    try {
      s.audio.muted = false;
      s.audio.play?.()?.catch?.(() => {});
    } catch {
      /* sem áudio liberado: segue */
    }
    try {
      s.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      const pc = new RTCPeerConnection();
      s.pc = pc;
      pc.ontrack = (e) => {
        if (s.audio) {
          s.audio.srcObject = e.streams[0];
          s.audio.play?.().catch(() => {});
        }
      };
      s.stream.getTracks().forEach((t) => pc.addTrack(t, /** @type {MediaStream} */ (s.stream)));
      const canal = pc.createDataChannel('oai-events');
      s.ultimo = Date.now();
      canal.onmessage = (m) => {
        let tipo = '';
        try {
          tipo = JSON.parse(String(m.data))?.type ?? '';
        } catch {
          return;
        }
        if (FALA_DA_PESSOA.has(tipo)) {
          s.ultimo = Date.now();
          setEstado('ouvindo');
        } else if (FALA_DELA_COMECA.has(tipo)) {
          s.falando = true;
          s.ultimo = Date.now();
          setEstado('falando');
        } else if (FALA_DELA_ACABA.has(tipo)) {
          s.falando = false;
          s.ultimo = Date.now();
          setEstado('ouvindo');
        }
      };
      // D-PROD-640: "disconnected" passa sozinho em rede móvel; só cai de vez em "failed"/"closed".
      pc.onconnectionstatechange = () => {
        if (['failed', 'closed'].includes(pc.connectionState) && s.pc === pc) {
          setErro(t("common.aConversaAoVivoCaiu", "A conversa ao vivo caiu."));
          encerrar('caiu');
        }
      };
      const oferta = await pc.createOffer();
      await pc.setLocalDescription(oferta);
      const r = await abrirConversaAoVivoNaFazenda(empresaId, String(oferta.sdp ?? ''));
      if (s.pc !== pc) {
        encerrarConversaAoVivoNoServidor(r.sessao_id);
        return false;
      }
      s.id = r.sessao_id;
      await pc.setRemoteDescription({ type: 'answer', sdp: r.sdp });
      s.abrindo = false;
      setEstado('ouvindo');
      // D-PROD-640: ela cumprimenta ao abrir, para a pessoa ouvir na hora que o som está funcionando.
      const cumprimentar = () => {
        try {
          canal.send(JSON.stringify({ type: 'response.create', response: { instructions: "Cumprimente em uma frase curta e diga que pode falar." } }));
        } catch {
          /* canal fechado: segue sem cumprimento */
        }
      };
      if (canal.readyState === 'open') cumprimentar();
      else canal.onopen = cumprimentar;
      // Parada: sem ninguém falar por `paradaMs`, fecha (não paga silêncio). Prazo da sessão: fecha também.
      s.relogio = setInterval(() => {
        if (!s.falando && Date.now() - s.ultimo > s.paradaMs) {
          setErro(t("common.encerreiAConversaAoVivoPorqueFicou", "Encerrei a conversa ao vivo porque ficou parada."));
          encerrar('parada');
        }
      }, 1000);
      const fim = new Date(r.expira_em).getTime() - Date.now();
      s.prazo = setTimeout(() => {
        setErro(t("common.aConversaAoVivoChegouAoTempo", "A conversa ao vivo chegou ao tempo máximo."));
        encerrar('prazo');
      }, Math.max(5_000, Number.isFinite(fim) ? fim : 5 * 60_000));
      return true;
    } catch (e) {
      const codigo = /** @type {any} */ (e)?.code ?? '';
      setErro(
        /permission|notallowed/i.test(String(/** @type {any} */ (e)?.name ?? '')) ? t("common.libereOMicrofoneParaConversarAoVivo", "Libere o microfone para conversar ao vivo.") : (codigo === 'ASSISTENTE_TETO_MENSAL' || codigo === 'ASSISTENTE_LIMITE_DIARIO') ? t("common.oLimiteDeUsoDoMakIa", "O limite de uso do MAK IA foi atingido.") : t("common.aConversaAoVivoNaoConectouAgora", "A conversa ao vivo não conectou agora."),
      );
      if (codigo === 'ASSISTENTE_REALTIME_FORA_DO_PILOTO' || codigo === 'ASSISTENTE_REALTIME_DESLIGADO') setDisponivel(false);
      encerrar('erro');
      return false;
    }
  }, [empresaId, encerrar]);

  // Fechar o painel ou trocar de fazenda encerra; desmontar também.
  useEffect(() => {
    if (!ativo) encerrar('painel');
  }, [ativo, encerrar]);
  useEffect(() => () => encerrar('painel'), [empresaId, encerrar]);

  return { disponivel, estado, ativa: estado !== 'parada', erro, limparErro: () => setErro(''), iniciar, encerrar: () => encerrar('x') };
}

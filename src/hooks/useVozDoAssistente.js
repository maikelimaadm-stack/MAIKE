import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { isAppNativo } from '@/config/runtimeConfig';
import { vozNaturalDaResposta } from '@/services/assistenteService';
import { API_ERROR_CODES } from '@/apis/_core/ApiError';
import { t } from '@/lib/i18n';

/**
 * D-PROD-598 — falar com o MAK IA e ouvir a resposta.
 *
 * Ouvir (fala → texto):
 *  - no app Android, o plugin do próprio app `VozDoAssistente` (o reconhecedor de voz do Android; a WebView não tem o
 *    do navegador);
 *  - no navegador, o `SpeechRecognition` (Chrome, Edge e Safari).
 *  Sem nenhum dos dois (APK antigo, Firefox), o botão do microfone não aparece.
 *
 * Falar (texto → voz): o plugin no Android (`TextToSpeech`) ou o `speechSynthesis` do navegador. Lê só o texto da
 * resposta, sem markdown, e para quando a pessoa toca em parar, fecha o chat ou fala de novo.
 *
 * Nada é gravado nem enviado como áudio: só o texto transcrito vai para o servidor, como uma pergunta escrita.
 *
 * D-PROD-601 — três jeitos de falar:
 *  - tocar no microfone: ouve até a pessoa parar de falar;
 *  - segurar o microfone (como áudio do WhatsApp): ouve enquanto segura e envia ao soltar (`ouvir({ segurando: true })`
 *    e `terminarDeOuvir()`);
 *  - modo conversa: o chat ouve de novo sozinho depois de responder. Para dar para interromper falando, ele ouve
 *    também enquanto fala (`ouvir({ manterFala: true })`): o que o microfone pega da própria voz do assistente (eco)
 *    é descartado; palavras novas calam a fala e viram a próxima pergunta.
 * Uma escuta presa (o navegador que não avisa o fim) é encerrada sozinha depois de um tempo.
 *
 * D-PROD-605 — voz natural: antes da voz do aparelho, `falar` pede ao servidor o áudio da resposta numa voz neural
 * (`POST /assistente/voz`, MP3) e toca no próprio WebView ou navegador (`Audio`), no app e no site. Se o servidor não
 * tem a chave (ASSISTENTE_VOZ_NAO_CONFIGURADA), a voz natural fica desligada até o app abrir de novo; se falhar só
 * daquela vez (rede, prazo, o aparelho não deixou tocar), aquela fala sai pela voz do aparelho, como antes. Sem
 * internet, nem tenta. O eco (`falandoTexto`/`ultimaFala`), o número da fala e o `terminou` valem igual nos dois.
 */

/** @type {any} */
const VozNativa = registerPlugin('VozDoAssistente');

export const MENSAGEM_SEM_PERMISSAO_VOZ = 'Libere o microfone para falar com o MAK IA.';
export const MENSAGEM_NAO_OUVI = 'Não ouvi nada. Toque no microfone e fale de novo.';
export const MENSAGEM_SEM_INTERNET_VOZ = 'Sem internet para entender a fala agora.';
export const MENSAGEM_VOZ_FALHOU = 'Não deu para ouvir agora. Tente de novo ou escreva.';

/** Tamanho máximo do que é lido em voz alta (o resto fica na tela). */
const MAX_FALA = 700;
/** Escuta de um toque: encerra sozinha depois disto (alguns navegadores não avisam o fim). */
export const PRAZO_ESCUTA_MS = 20000;
/** Segurando o botão: limite de uma "mensagem de áudio". */
export const PRAZO_SEGURANDO_MS = 60000;

/** Palavras de um texto, sem acento nem pontuação. @param {unknown} t */
export const palavrasDe = (t) =>
  String(t ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

/** Palavras de 3+ letras do que foi ouvido que NÃO estão no que foi falado. @param {string} ouvido @param {string} falado */
export const palavrasNovas = (ouvido, falado) => {
  const doFalado = new Set(palavrasDe(falado));
  const todas = palavrasDe(ouvido).filter((p) => p.length >= 3);
  return { todas: todas.length, novas: todas.filter((p) => !doFalado.has(p)).length };
};

/**
 * O que o microfone ouviu é só o eco da fala do assistente? Eco = nenhuma palavra nova, ou uma só no meio de uma
 * frase repetida (o reconhecedor errou uma palavra do eco). "Tchau" sozinho não é eco.
 * @param {string} ouvido @param {string} falado
 */
export const ehEco = (ouvido, falado) => {
  const { todas, novas } = palavrasNovas(ouvido, falado);
  if (!todas || !novas) return true;
  return novas === 1 && todas >= 3;
};

const vozNativaDisponivel = () => {
  try {
    return isAppNativo() && Capacitor.isPluginAvailable('VozDoAssistente');
  } catch {
    return false;
  }
};

/** @returns {any} */
const reconhecedorDoNavegador = () => {
  if (typeof window === 'undefined') return null;
  return /** @type {any} */ (window).SpeechRecognition || /** @type {any} */ (window).webkitSpeechRecognition || null;
};

/** D-PROD-605: a voz natural segue ligada nesta sessão do app (desliga quando o servidor diz que não tem a chave). */
let vozNaturalLigada = true;

/** Só testes: religa a voz natural. */
export const religarVozNatural = () => {
  vozNaturalLigada = true;
};

const podeTocarAudio = () => typeof window !== 'undefined' && typeof window.Audio === 'function';
const semInternet = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/**
 * D-PROD-636 — iPhone (Safari) e WebViews só deixam tocar som que começou num toque da pessoa. A resposta chega
 * segundos depois do toque no microfone, então o áudio era bloqueado e nada tocava (nem a voz do aparelho).
 * No toque, um elemento de áudio e a fala do navegador são "liberados" com um som mudo; a resposta usa esse mesmo
 * elemento depois.
 */
const SILENCIO = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAABErAAABAAgAZGF0YQAAAAA=';
/** @type {HTMLAudioElement | null} */
let audioLiberado = null;

/** Só testes: esquece o áudio liberado. */
export const esquecerAudioLiberado = () => {
  audioLiberado = null;
};

/** Chamar dentro de um toque (antes de qualquer await). Não faz nada se já liberou. */
/** iPhone/iPad (Safari ou app): onde o som fora do toque é bloqueado. */
export const ehIOS = () => {
  if (typeof navigator === 'undefined') return false;
  const ua = String(navigator.userAgent ?? '');
  return /iP(hone|ad|od)/.test(ua) || (navigator.platform === 'MacIntel' && Number(navigator.maxTouchPoints) > 1);
};

export const liberarAudio = () => {
  if (audioLiberado || !ehIOS() || typeof window === 'undefined' || typeof window.Audio !== 'function') return;
  try {
    const a = new window.Audio();
    a.src = SILENCIO;
    const tocando = a.play();
    audioLiberado = a;
    Promise.resolve(tocando).then(
      () => undefined,
      () => {
        if (audioLiberado === a) audioLiberado = null;
      },
    );
  } catch {
    audioLiberado = null;
  }
  try {
    const s = falaDoNavegador();
    if (s) {
      const u = new window.SpeechSynthesisUtterance(' ');
      u.volume = 0;
      s.speak(u);
    }
  } catch {
    /* sem fala do navegador */
  }
};

const falaDoNavegador = () => (typeof window !== 'undefined' && window.speechSynthesis && typeof window.SpeechSynthesisUtterance === 'function' ? window.speechSynthesis : null);

/**
 * O texto da resposta como se fala: sem markdown, sem tabelas, sem links, em uma linha.
 * @param {unknown} texto
 */
export const textoParaFalar = (texto) => {
  let tt = String(texto ?? '');
  tt = tt.replace(/```[\s\S]*?```/g, ' ');
  tt = tt
    .split('\n')
    .filter((l) => !/^\s*\|?\s*:?-{3,}/.test(l))
    .map((l) => l.replace(/\|/g, ', '))
    .join('\n');
  tt = tt.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  tt = tt.replace(/^\s{0,3}#{1,6}\s+/gm, '').replace(/^\s*[-*+]\s+/gm, '').replace(/^\s*\d+[.)]\s+/gm, '');
  tt = tt.replace(/[*_`~>#]/g, '');
  tt = tt.replace(/\s*\n+\s*/g, '. ').replace(/\s{2,}/g, ' ').replace(/(\.\s*){2,}/g, '. ').replace(/^[.,\s]+/, '').trim();
  if (tt.length > MAX_FALA) {
    const corte = tt.lastIndexOf('. ', MAX_FALA);
    tt = t("settings.oRestoEstaNaTela", "{{valor}} O resto está na tela.", { valor: tt.slice(0, corte > 200 ? corte + 1 : MAX_FALA) });
  }
  return tt;
};

/** @param {string} codigo erro do reconhecedor (navegador ou plugin) */
export const mensagemDoErroDeVoz = (codigo) => {
  if (codigo === 'not-allowed' || codigo === 'service-not-allowed' || codigo === 'sem_permissao') return t("settings.libereOMicrofoneParaFalarComO", "Libere o microfone para falar com o MAK IA.");
  if (codigo === 'no-speech' || codigo === 'nao_ouvi') return t("settings.naoOuviNadaToqueNoMicrofoneE", "Não ouvi nada. Toque no microfone e fale de novo.");
  if (codigo === 'network' || codigo === 'sem_internet') return t("settings.semInternetParaEntenderAFalaAgora", "Sem internet para entender a fala agora.");
  if (codigo === 'aborted' || codigo === 'cancelado' || codigo === 'eco') return null;
  return t("settings.naoDeuParaOuvirAgoraTenteDe", "Não deu para ouvir agora. Tente de novo ou escreva.");
};

/**
 * @param {{ aoOuvir: (texto: string) => void, aoNaoOuvir?: (codigo: string) => void }} opcoes `aoOuvir` recebe a frase
 *   final (não vazia); `aoNaoOuvir` recebe o código quando a escuta acaba sem frase (silêncio, eco, erro).
 */
export default function useVozDoAssistente({ aoOuvir, aoNaoOuvir }) {
  const [nativa] = useState(vozNativaDisponivel);
  const [podeOuvir] = useState(() => nativa || Boolean(reconhecedorDoNavegador()));
  const [podeFalar] = useState(() => nativa || Boolean(falaDoNavegador()));
  const [ouvindo, setOuvindo] = useState(false);
  const [parcial, setParcial] = useState('');
  const [falando, setFalando] = useState(false);
  const [erro, setErro] = useState(/** @type {string|null} */ (null));

  const aoOuvirRef = useRef(aoOuvir);
  aoOuvirRef.current = aoOuvir;
  const aoNaoOuvirRef = useRef(aoNaoOuvir);
  aoNaoOuvirRef.current = aoNaoOuvir;
  /** O texto que está sendo falado agora (para reconhecer o eco). */
  const falandoTexto = useRef('');
  /** O último texto falado e quando acabou: o eco pode chegar um pouco depois. */
  const ultimaFala = useRef({ texto: '', ate: 0 });
  /** Prazo da escuta atual. */
  const prazo = useRef(/** @type {ReturnType<typeof setTimeout>|null} */ (null));
  /** `calar` e `terminarDeOuvir` para quem é criado antes deles. */
  const calarRef = useRef(() => undefined);
  const terminarRef = useRef(() => undefined);
  /** Espelho de `ouvindo` para quem não pode esperar o render. */
  const ouvindoRef = useRef(false);
  const limparPrazo = () => {
    if (prazo.current) clearTimeout(prazo.current);
    prazo.current = null;
  };
  /** @param {boolean} v */
  const marcarOuvindo = (v) => {
    ouvindoRef.current = v;
    setOuvindo(v);
  };
  const montado = useRef(true);
  /** Reconhecedor do navegador em uso. @type {React.MutableRefObject<any>} */
  const rec = useRef(null);
  /** Número da escuta atual: resultado de uma escuta antiga é ignorado. */
  const escuta = useRef(0);
  /** Número da fala atual. */
  const fala = useRef(0);
  /** D-PROD-605: o pedido da voz natural em andamento e o jeito de parar o áudio que está tocando. */
  const buscaVoz = useRef(/** @type {AbortController|null} */ (null));
  const pararAudio = useRef(/** @type {(() => void)|null} */ (null));
  const calarVozNatural = () => {
    buscaVoz.current?.abort();
    buscaVoz.current = null;
    pararAudio.current?.();
  };

  const calar = useCallback(() => {
    fala.current += 1;
    if (falandoTexto.current) ultimaFala.current = { texto: falandoTexto.current, ate: Date.now() + 2500 };
    falandoTexto.current = '';
    setFalando(false);
    calarVozNatural();
    if (nativa) VozNativa.calar().catch(() => undefined);
    else falaDoNavegador()?.cancel();
  }, [nativa]);

  const pararDeOuvir = useCallback(() => {
    escuta.current += 1;
    limparPrazo();
    marcarOuvindo(false);
    setParcial('');
    if (nativa) VozNativa.parar().catch(() => undefined);
    else {
      try {
        rec.current?.abort();
      } catch {
        /* já parou */
      }
      rec.current = null;
    }
  }, [nativa]);

  /** O eco que ainda pode chegar: a fala em andamento ou a que acabou há pouco. */
  const ecoAtual = () => falandoTexto.current || (Date.now() < ultimaFala.current.ate ? ultimaFala.current.texto : '');

  const falhar = useCallback((/** @type {number} */ minha, /** @type {string} */ codigo) => {
    if (!montado.current || escuta.current !== minha) return;
    escuta.current += 1;
    limparPrazo();
    marcarOuvindo(false);
    setParcial('');
    setErro(mensagemDoErroDeVoz(codigo));
    aoNaoOuvirRef.current?.(codigo);
  }, []);

  const entregar = useCallback(
    (/** @type {number} */ minha, /** @type {string} */ texto) => {
      if (!montado.current || escuta.current !== minha) return;
      const t = String(texto ?? '').trim();
      if (!t) return falhar(minha, 'no-speech');
      const eco = ecoAtual();
      if (eco && ehEco(t, eco)) return falhar(minha, 'eco');
      escuta.current += 1;
      limparPrazo();
      marcarOuvindo(false);
      setParcial('');
      // Falou por cima: a fala do assistente para.
      if (falandoTexto.current) calarRef.current();
      aoOuvirRef.current?.(t.slice(0, 1000));
    },
    [falhar],
  );

  /** Parcial que chegou: mostra e, se for fala nova (não eco) com o assistente falando, cala para ouvir. */
  const aoParcial = (/** @type {number} */ minha, /** @type {string} */ texto) => {
    if (!montado.current || escuta.current !== minha) return;
    const eco = ecoAtual();
    if (eco && ehEco(texto, eco)) return;
    setParcial(texto);
    // Interromper falando: duas palavras novas já calam (uma só pode ser erro do reconhecedor).
    if (falandoTexto.current && palavrasNovas(texto, falandoTexto.current).novas >= 2) calarRef.current();
  };

  const ouvir = useCallback(
    async (/** @type {{ segurando?: boolean, manterFala?: boolean }} */ { segurando = false, manterFala = false } = {}) => {
      if (!podeOuvir || ouvindoRef.current) return;
      // D-PROD-636: ainda dentro do toque no microfone, libera o som para a resposta poder tocar no iPhone.
      liberarAudio();
      if (!manterFala) calar();
      setErro(null);
      setParcial('');
      const minha = (escuta.current += 1);
      marcarOuvindo(true);
      // Escuta presa: encerra sozinha (com o que tiver chegado).
      limparPrazo();
      prazo.current = setTimeout(() => terminarRef.current(), segurando ? PRAZO_SEGURANDO_MS : PRAZO_ESCUTA_MS);
      if (nativa) {
        let ouvinte = null;
        try {
          ouvinte = await VozNativa.addListener('parcial', (/** @type {any} */ d) => {
            if (typeof d?.texto === 'string') aoParcial(minha, d.texto);
          });
          const r = await VozNativa.ouvir({ idioma: 'pt-BR', longo: segurando });
          entregar(minha, r?.texto);
        } catch (e) {
          falhar(minha, String(/** @type {any} */ (e)?.code ?? /** @type {any} */ (e)?.message ?? ''));
        } finally {
          ouvinte?.remove?.();
        }
        return;
      }
      const Reconhecedor = reconhecedorDoNavegador();
      let r;
      try {
        r = new Reconhecedor();
      } catch {
        falhar(minha, 'falhou');
        return;
      }
      rec.current = r;
      r.lang = 'pt-BR';
      r.interimResults = true;
      r.continuous = segurando;
      r.maxAlternatives = 1;
      let final = '';
      let ultimoParcial = '';
      let erroDaEscuta = '';
      r.onresult = (/** @type {any} */ ev) => {
        let provisorio = '';
        final = '';
        for (let i = 0; i < ev.results.length; i += 1) {
          const pedaco = ev.results[i]?.[0]?.transcript ?? '';
          if (ev.results[i].isFinal) final += pedaco;
          else provisorio += pedaco;
        }
        ultimoParcial = `${final}${provisorio}`.trim();
        aoParcial(minha, ultimoParcial);
      };
      r.onerror = (/** @type {any} */ ev) => {
        erroDaEscuta = String(ev?.error ?? 'falhou');
      };
      r.onend = () => {
        if (rec.current === r) rec.current = null;
        // Parado no meio (soltou o botão, prazo): vale o que já tinha sido entendido.
        const frase = final.trim() || (erroDaEscuta ? '' : ultimoParcial);
        if (frase) entregar(minha, frase);
        else falhar(minha, erroDaEscuta || 'no-speech');
      };
      try {
        r.start();
      } catch {
        rec.current = null;
        falhar(minha, 'falhou');
      }
    },
    [podeOuvir, nativa, calar, entregar, falhar],
  );

  /** Para de ouvir e ENVIA o que já foi entendido (soltar o botão, prazo da escuta). */
  const terminarDeOuvir = useCallback(() => {
    limparPrazo();
    if (!ouvindoRef.current) return;
    const minha = escuta.current;
    if (nativa) {
      VozNativa.terminar().catch(() => undefined);
      // APK sem `terminar` ou reconhecedor que não responde: encerra pelo que já apareceu.
      prazo.current = setTimeout(() => {
        if (escuta.current === minha && ouvindoRef.current) {
          VozNativa.parar().catch(() => undefined);
          falhar(minha, 'no-speech');
        }
      }, 4000);
      return;
    }
    const r = rec.current;
    if (!r) return falhar(minha, 'no-speech');
    try {
      r.stop();
    } catch {
      falhar(minha, 'no-speech');
      return;
    }
    // Navegador que não chama onend depois do stop: não deixa o botão preso.
    prazo.current = setTimeout(() => {
      if (escuta.current === minha && ouvindoRef.current) {
        try {
          r.abort();
        } catch {
          /* já parou */
        }
        falhar(minha, 'no-speech');
      }
    }, 3000);
  }, [nativa, falhar]);
  terminarRef.current = terminarDeOuvir;

  /**
   * D-PROD-605 — fala `t` com a voz natural. Resolve `true` quando a fala foi resolvida por aqui (tocou até o fim,
   * foi calada no meio ou durante o pedido) e `false` quando quem chamou deve falar com a voz do aparelho.
   * @param {number} minha número da fala @param {string} t
   * @returns {Promise<boolean>}
   */
  const falarComVozNatural = async (minha, t) => {
    if (!vozNaturalLigada || !podeTocarAudio() || semInternet()) return false;
    const pedido = new AbortController();
    buscaVoz.current = pedido;
    /** @type {{ audio?: unknown, tipo?: unknown } | null} */
    let resultado = null;
    try {
      resultado = await vozNaturalDaResposta(t, { signal: pedido.signal });
    } catch (e) {
      if (/** @type {any} */ (e)?.code === API_ERROR_CODES.ASSISTENTE_VOZ_NAO_CONFIGURADA) vozNaturalLigada = false;
      // Calado enquanto esperava: nada de falar com a outra voz.
      return fala.current !== minha || !montado.current;
    } finally {
      if (buscaVoz.current === pedido) buscaVoz.current = null;
    }
    if (fala.current !== minha || !montado.current) return true;
    const base64 = typeof resultado?.audio === 'string' ? resultado.audio : '';
    if (!base64) return false;
    const tipo = typeof resultado?.tipo === 'string' && /^audio\/[a-z0-9.+-]+$/.test(resultado.tipo) ? resultado.tipo : 'audio/mpeg';
    /** @type {HTMLAudioElement} */
    let audio;
    try {
      if (audioLiberado) {
        audio = audioLiberado;
        audio.src = `data:${tipo};base64,${base64}`;
      } else {
        audio = new window.Audio(`data:${tipo};base64,${base64}`);
      }
    } catch {
      return false;
    }
    return new Promise((resolver) => {
      let tocou = false;
      let acabou = false;
      /** @param {boolean} resolvida */
      const fim = (resolvida) => {
        if (acabou) return;
        acabou = true;
        audio.onended = null;
        audio.onerror = null;
        audio.onpause = null;
        if (pararAudio.current === parar) pararAudio.current = null;
        resolver(resolvida);
      };
      const parar = () => {
        try {
          audio.pause();
        } catch {
          /* já parou */
        }
        fim(true);
      };
      pararAudio.current = parar;
      audio.onended = () => fim(true);
      // Pausado pelo sistema (ligação, outro app tocando): a fala acaba ali, sem ficar presa em "falando".
      audio.onpause = () => {
        if (tocou) fim(true);
      };
      // Falhou antes de tocar: a voz do aparelho fala. No meio da fala: para ali (não repete do começo).
      audio.onerror = () => fim(tocou || fala.current !== minha);
      /** @type {Promise<void> | undefined} */
      let tocando;
      try {
        tocando = audio.play();
      } catch {
        fim(fala.current !== minha);
        return;
      }
      Promise.resolve(tocando).then(
        () => {
          tocou = true;
        },
        // O aparelho não deixou tocar (sem toque recente, por exemplo): a voz do aparelho fala.
        () => fim(fala.current !== minha),
      );
    });
  };

  /** Fala o texto e resolve quando acabar (ou for calado). */
  const falar = useCallback(
    async (/** @type {unknown} */ texto) => {
      if (!podeFalar) return;
      const t = textoParaFalar(texto);
      if (!t) return;
      calar();
      const minha = (fala.current += 1);
      falandoTexto.current = t;
      setFalando(true);
      const terminou = () => {
        if (fala.current !== minha) return;
        ultimaFala.current = { texto: t, ate: Date.now() + 2500 };
        falandoTexto.current = '';
        if (montado.current) setFalando(false);
      };
      // D-PROD-605: primeiro a voz natural; se não deu, a voz do aparelho, como antes.
      if (await falarComVozNatural(minha, t)) return terminou();
      if (fala.current !== minha || !montado.current) return;
      if (nativa) {
        try {
          await VozNativa.falar({ texto: t, idioma: 'pt-BR' });
        } catch {
          /* sem voz: a resposta continua na tela */
        }
        terminou();
        return;
      }
      const sintese = falaDoNavegador();
      if (!sintese) return terminou();
      await new Promise((resolver) => {
        const u = new window.SpeechSynthesisUtterance(t);
        u.lang = 'pt-BR';
        u.rate = 1.05;
        const voz = (sintese.getVoices?.() ?? []).find((v) => /^pt[-_]BR/i.test(v.lang)) ?? (sintese.getVoices?.() ?? []).find((v) => /^pt/i.test(v.lang));
        if (voz) u.voice = voz;
        const fim = () => {
          clearInterval(vigia);
          terminou();
          resolver(undefined);
        };
        u.onend = fim;
        u.onerror = fim;
        // Calado por outro caminho (ou navegador que não avisa o fim): não fica esperando para sempre.
        const vigia = setInterval(() => {
          if (fala.current !== minha || !sintese.speaking) fim();
        }, 500);
        sintese.speak(u);
      });
    },
    [podeFalar, nativa, calar],
  );
  calarRef.current = calar;

  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
      escuta.current += 1;
      fala.current += 1;
      limparPrazo();
      calarVozNatural();
      try {
        rec.current?.abort();
      } catch {
        /* já parou */
      }
      if (vozNativaDisponivel()) {
        VozNativa.parar().catch(() => undefined);
        VozNativa.calar().catch(() => undefined);
      } else falaDoNavegador()?.cancel();
    };
  }, []);

  return { podeOuvir, podeFalar, ouvindo, parcial, falando, erro, limparErro: () => setErro(null), ouvir, terminarDeOuvir, pararDeOuvir, falar, calar };
}

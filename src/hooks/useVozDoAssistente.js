import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { isAppNativo } from '@/config/runtimeConfig';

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
 */

/** @type {any} */
const VozNativa = registerPlugin('VozDoAssistente');

export const MENSAGEM_SEM_PERMISSAO_VOZ = 'Libere o microfone para falar com o MAK IA.';
export const MENSAGEM_NAO_OUVI = 'Não ouvi nada. Toque no microfone e fale de novo.';
export const MENSAGEM_SEM_INTERNET_VOZ = 'Sem internet para entender a fala agora.';
export const MENSAGEM_VOZ_FALHOU = 'Não deu para ouvir agora. Tente de novo ou escreva.';

/** Tamanho máximo do que é lido em voz alta (o resto fica na tela). */
const MAX_FALA = 700;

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

const falaDoNavegador = () => (typeof window !== 'undefined' && window.speechSynthesis && typeof window.SpeechSynthesisUtterance === 'function' ? window.speechSynthesis : null);

/**
 * O texto da resposta como se fala: sem markdown, sem tabelas, sem links, em uma linha.
 * @param {unknown} texto
 */
export const textoParaFalar = (texto) => {
  let t = String(texto ?? '');
  t = t.replace(/```[\s\S]*?```/g, ' ');
  t = t
    .split('\n')
    .filter((l) => !/^\s*\|?\s*:?-{3,}/.test(l))
    .map((l) => l.replace(/\|/g, ', '))
    .join('\n');
  t = t.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  t = t.replace(/^\s{0,3}#{1,6}\s+/gm, '').replace(/^\s*[-*+]\s+/gm, '').replace(/^\s*\d+[.)]\s+/gm, '');
  t = t.replace(/[*_`~>#]/g, '');
  t = t.replace(/\s*\n+\s*/g, '. ').replace(/\s{2,}/g, ' ').replace(/(\.\s*){2,}/g, '. ').replace(/^[.,\s]+/, '').trim();
  if (t.length > MAX_FALA) {
    const corte = t.lastIndexOf('. ', MAX_FALA);
    t = `${t.slice(0, corte > 200 ? corte + 1 : MAX_FALA)} O resto está na tela.`;
  }
  return t;
};

/** @param {string} codigo erro do reconhecedor (navegador ou plugin) */
export const mensagemDoErroDeVoz = (codigo) => {
  if (codigo === 'not-allowed' || codigo === 'service-not-allowed' || codigo === 'sem_permissao') return MENSAGEM_SEM_PERMISSAO_VOZ;
  if (codigo === 'no-speech' || codigo === 'nao_ouvi') return MENSAGEM_NAO_OUVI;
  if (codigo === 'network' || codigo === 'sem_internet') return MENSAGEM_SEM_INTERNET_VOZ;
  if (codigo === 'aborted' || codigo === 'cancelado') return null;
  return MENSAGEM_VOZ_FALHOU;
};

/**
 * @param {{ aoOuvir: (texto: string) => void }} opcoes `aoOuvir` recebe a frase final (não vazia).
 */
export default function useVozDoAssistente({ aoOuvir }) {
  const [nativa] = useState(vozNativaDisponivel);
  const [podeOuvir] = useState(() => nativa || Boolean(reconhecedorDoNavegador()));
  const [podeFalar] = useState(() => nativa || Boolean(falaDoNavegador()));
  const [ouvindo, setOuvindo] = useState(false);
  const [parcial, setParcial] = useState('');
  const [falando, setFalando] = useState(false);
  const [erro, setErro] = useState(/** @type {string|null} */ (null));

  const aoOuvirRef = useRef(aoOuvir);
  aoOuvirRef.current = aoOuvir;
  const montado = useRef(true);
  /** Reconhecedor do navegador em uso. @type {React.MutableRefObject<any>} */
  const rec = useRef(null);
  /** Número da escuta atual: resultado de uma escuta antiga é ignorado. */
  const escuta = useRef(0);
  /** Número da fala atual. */
  const fala = useRef(0);

  const calar = useCallback(() => {
    fala.current += 1;
    setFalando(false);
    if (nativa) VozNativa.calar().catch(() => undefined);
    else falaDoNavegador()?.cancel();
  }, [nativa]);

  const pararDeOuvir = useCallback(() => {
    escuta.current += 1;
    setOuvindo(false);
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

  const entregar = useCallback((/** @type {number} */ minha, /** @type {string} */ texto) => {
    if (!montado.current || escuta.current !== minha) return;
    setOuvindo(false);
    setParcial('');
    const t = String(texto ?? '').trim();
    if (t) aoOuvirRef.current?.(t.slice(0, 1000));
    else setErro(MENSAGEM_NAO_OUVI);
  }, []);

  const falhar = useCallback((/** @type {number} */ minha, /** @type {string} */ codigo) => {
    if (!montado.current || escuta.current !== minha) return;
    setOuvindo(false);
    setParcial('');
    setErro(mensagemDoErroDeVoz(codigo));
  }, []);

  const ouvir = useCallback(async () => {
    if (!podeOuvir || ouvindo) return;
    calar();
    setErro(null);
    setParcial('');
    const minha = (escuta.current += 1);
    setOuvindo(true);
    if (nativa) {
      let ouvinte = null;
      try {
        ouvinte = await VozNativa.addListener('parcial', (/** @type {any} */ d) => {
          if (montado.current && escuta.current === minha && typeof d?.texto === 'string') setParcial(d.texto);
        });
        const r = await VozNativa.ouvir({ idioma: 'pt-BR' });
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
    r.continuous = false;
    r.maxAlternatives = 1;
    let final = '';
    let erroDaEscuta = '';
    r.onresult = (/** @type {any} */ ev) => {
      let provisorio = '';
      final = '';
      for (let i = 0; i < ev.results.length; i += 1) {
        const pedaco = ev.results[i]?.[0]?.transcript ?? '';
        if (ev.results[i].isFinal) final += pedaco;
        else provisorio += pedaco;
      }
      if (montado.current && escuta.current === minha) setParcial(`${final}${provisorio}`.trim());
    };
    r.onerror = (/** @type {any} */ ev) => {
      erroDaEscuta = String(ev?.error ?? 'falhou');
    };
    r.onend = () => {
      if (rec.current === r) rec.current = null;
      if (final.trim()) entregar(minha, final);
      else falhar(minha, erroDaEscuta || 'no-speech');
    };
    try {
      r.start();
    } catch {
      rec.current = null;
      falhar(minha, 'falhou');
    }
  }, [podeOuvir, ouvindo, nativa, calar, entregar, falhar]);

  const falar = useCallback(
    async (/** @type {unknown} */ texto) => {
      if (!podeFalar) return;
      const t = textoParaFalar(texto);
      if (!t) return;
      calar();
      const minha = (fala.current += 1);
      setFalando(true);
      const terminou = () => {
        if (montado.current && fala.current === minha) setFalando(false);
      };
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
      const u = new window.SpeechSynthesisUtterance(t);
      u.lang = 'pt-BR';
      u.rate = 1.05;
      const voz = (sintese.getVoices?.() ?? []).find((v) => /^pt[-_]BR/i.test(v.lang)) ?? (sintese.getVoices?.() ?? []).find((v) => /^pt/i.test(v.lang));
      if (voz) u.voice = voz;
      u.onend = terminou;
      u.onerror = terminou;
      sintese.speak(u);
    },
    [podeFalar, nativa, calar],
  );

  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
      escuta.current += 1;
      fala.current += 1;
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

  return { podeOuvir, podeFalar, ouvindo, parcial, falando, erro, limparErro: () => setErro(null), ouvir, pararDeOuvir, falar, calar };
}

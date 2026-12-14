/**
 * Apresentação compartilhada de toque/teclado. Não cria cliques, não muda valores,
 * não chama bridges e não escreve dados. Os hápticos existentes continuam com seu dono.
 */
import { aplicarAdaptadorDs, garantirThemeColor, ligarAtalhosDoHost } from './adaptadores';
import { lerPerfilDeInteracaoDoHost } from '@/config/runtimeConfig';
import { movimentoReduzido } from './movimento';

/** @typedef {'web'|'ios'|'android'|'windows'} PerfilInteracao */
/** @typedef {{ elemento: HTMLElement, animacao: Animation, x: number, y: number, deslocamento: string, tolerancia: number }} Pressao */
/** @type {WeakMap<Document, () => void>} */
const instancias = new WeakMap();
const SELETOR = '[data-ds-interaction="button"],[data-ds-interaction="switch"]';

/**
 * O perfil explícito serve à prévia local; o aplicativo usa o resolver central.
 * Windows vem do resolver (host Windows no navegador) ou da prévia; muda só hover/foco/atalhos.
 * @param {{documento?: Document|null, perfil?: PerfilInteracao, habilitado?: boolean}} [opcoes]
 * @returns {() => void}
 */
export function ligarInteracoesAdaptativas({
  documento = typeof document === 'undefined' ? null : document,
  perfil = lerPerfilDeInteracaoDoHost(),
  habilitado = true,
} = {}) {
  if (!documento || !habilitado) return () => {};
  const existente = instancias.get(documento);
  if (existente) return existente;
  const janela = documento.defaultView;
  if (!janela || typeof janela.matchMedia !== 'function') return () => {};
  const raiz = documento.documentElement;
  const restaurarTokens = aplicarAdaptadorDs(raiz, perfil);
  const anterior = raiz.getAttribute('data-ds-interacao-host');
  const desfazerAtalhos = ligarAtalhosDoHost({ documento, perfil });
  const desfazerThemeColor = perfil === 'android' ? garantirThemeColor(documento) : () => {};
  raiz.setAttribute('data-ds-interacao-host', perfil);
  const reduzido = janela.matchMedia('(prefers-reduced-motion: reduce)');
  const calmo = () => reduzido.matches || movimentoReduzido(janela);
  /** Tokens lidos uma vez por perfil (cache); invalida se o perfil do host mudar. @type {{perfil: string|null, duracao: number, retorno: number, curva: string, deslocamento: string, tolerancia: number}|null} */
  let cache = null;
  const tokens = () => {
    const atual = raiz.getAttribute('data-ds-interacao-host');
    if (cache && cache.perfil === atual) return cache;
    const estilo = janela.getComputedStyle(raiz);
    const num = (nome, padrao) => { const n = parseFloat(estilo.getPropertyValue(nome)); return Number.isFinite(n) ? n : padrao; };
    cache = {
      perfil: atual,
      duracao: num('--ds-motion-press-duration', 0),
      retorno: num('--ds-motion-return-duration', 0),
      curva: estilo.getPropertyValue('--ds-motion-return-curve').trim() || 'ease-out',
      deslocamento: estilo.getPropertyValue('--ds-motion-press-offset').trim() || '0px',
      tolerancia: num('--ds-motion-drag-tolerance', 8),
    };
    return cache;
  };
  /** @type {Map<string, Pressao>} */
  const pressoes = new Map();
  /** @type {Set<Animation>} */
  const animacoes = new Set();
  let encerrado = false;

  /** @param {EventTarget|null} alvo */
  const encontrar = (alvo) => {
    if (!(alvo instanceof Element)) return null;
    const elemento = alvo.closest(SELETOR);
    if (!(elemento instanceof HTMLElement)) return null;
    if (elemento.matches(':disabled') || elemento.closest('[inert]') ||
        elemento.getAttribute('aria-disabled') === 'true' ||
        elemento.getAttribute('aria-readonly') === 'true' ||
        elemento.hasAttribute('readonly') || elemento.getAttribute('aria-busy') === 'true') return null;
    return elemento;
  };

  /** @param {HTMLElement} elemento @param {Keyframe[]} quadros @param {KeyframeAnimationOptions} opcoes */
  const animar = (elemento, quadros, opcoes) => {
    if (typeof elemento.animate !== 'function') return null;
    try {
      const animacao = elemento.animate(quadros, opcoes);
      animacoes.add(animacao);
      void animacao.finished.then(() => animacoes.delete(animacao), () => animacoes.delete(animacao));
      return animacao;
    } catch {
      // Motor antigo: preserva os estados CSS existentes e a ação do componente.
      return null;
    }
  };

  /** @param {string} chave @param {boolean} [retornar] */
  const terminar = (chave, retornar = false) => {
    const pressao = pressoes.get(chave);
    if (!pressao) return;
    pressoes.delete(chave);
    pressao.animacao.cancel();
    animacoes.delete(pressao.animacao);
    if (!retornar || encerrado || calmo() || !pressao.elemento.isConnected || !encontrar(pressao.elemento)) return;
    const t = tokens();
    if (t.retorno <= 0) return;
    animar(pressao.elemento, [{ translate: `0 ${pressao.deslocamento}` }, { translate: '0 0' }], {
      duration: t.retorno, easing: t.curva,
    });
  };

  /** @param {string} chave @param {HTMLElement} elemento @param {number} x @param {number} y */
  const iniciar = (chave, elemento, x, y) => {
    if (encerrado || calmo() || pressoes.has(chave)) return;
    if (janela.CSS?.supports && !janela.CSS.supports('translate', '0 1px')) return;
    const t = tokens();
    const { duracao, deslocamento } = t;
    if (duracao <= 0 || parseFloat(deslocamento) === 0) return;
    for (const [outra, pressao] of pressoes) if (pressao.elemento === elemento) terminar(outra);
    const animacao = animar(elemento, [{ translate: '0 0' }, { translate: `0 ${deslocamento}` }], {
      duration: duracao, easing: 'ease-out', fill: 'forwards',
    });
    if (animacao) pressoes.set(chave, {
      elemento, animacao, x, y, deslocamento,
      tolerancia: t.tolerancia,
    });
  };

  /** @param {PointerEvent} evento */
  const aoPressionar = (evento) => {
    if (evento.button !== 0 || evento.isPrimary === false) return;
    const elemento = encontrar(evento.target);
    if (elemento) iniciar(`p:${evento.pointerId}`, elemento, evento.clientX, evento.clientY);
  };
  /** @param {PointerEvent} evento */
  const aoMover = (evento) => {
    const chave = `p:${evento.pointerId}`, pressao = pressoes.get(chave);
    if (pressao && Math.hypot(evento.clientX - pressao.x, evento.clientY - pressao.y) > pressao.tolerancia) terminar(chave);
  };
  /** @param {PointerEvent} evento */
  const aoSoltar = (evento) => terminar(`p:${evento.pointerId}`, true);
  /** @param {PointerEvent} evento */
  const aoCancelar = (evento) => terminar(`p:${evento.pointerId}`);
  /** @param {KeyboardEvent} evento */
  const aoTeclar = (evento) => {
    if (evento.repeat || (evento.key !== ' ' && evento.key !== 'Enter')) return;
    const elemento = encontrar(evento.target);
    // Enter não alterna checkbox/switch Radix: só o Espaço aciona, então só ele anima.
    if (elemento && evento.key === 'Enter' && elemento.matches('[role="checkbox"],[role="switch"][data-state]')) return;
    if (elemento) iniciar(`k:${evento.key}`, elemento, 0, 0);
  };
  /** @param {KeyboardEvent} evento */
  const aoSoltarTecla = (evento) => terminar(`k:${evento.key}`, true);
  const cancelarTudo = () => {
    for (const chave of [...pressoes.keys()]) terminar(chave);
    for (const animacao of animacoes) animacao.cancel();
    animacoes.clear();
  };

  documento.addEventListener('pointerdown', aoPressionar, { capture: true, passive: true });
  documento.addEventListener('pointermove', aoMover, { capture: true, passive: true });
  documento.addEventListener('pointerup', aoSoltar, true);
  documento.addEventListener('pointercancel', aoCancelar, true);
  documento.addEventListener('keydown', aoTeclar, true);
  documento.addEventListener('keyup', aoSoltarTecla, true);
  /** Só cancela quando o scroll é do documento ou de um ancestral do alvo pressionado. @param {Event} evento */
  const aoRolar = (evento) => {
    const alvo = evento.target;
    for (const [chave, pressao] of [...pressoes]) {
      if (alvo === documento || (alvo instanceof Node && alvo.contains(pressao.elemento))) terminar(chave);
    }
  };
  documento.addEventListener('scroll', aoRolar, { capture: true, passive: true });
  janela.addEventListener('blur', cancelarTudo);
  if (reduzido.addEventListener) reduzido.addEventListener('change', cancelarTudo);
  else reduzido.addListener?.(cancelarTudo);

  const desligar = () => {
    if (encerrado) return;
    encerrado = true;
    cancelarTudo();
    documento.removeEventListener('pointerdown', aoPressionar, true);
    documento.removeEventListener('pointermove', aoMover, true);
    documento.removeEventListener('pointerup', aoSoltar, true);
    documento.removeEventListener('pointercancel', aoCancelar, true);
    documento.removeEventListener('keydown', aoTeclar, true);
    documento.removeEventListener('keyup', aoSoltarTecla, true);
    documento.removeEventListener('scroll', aoRolar, true);
    janela.removeEventListener('blur', cancelarTudo);
    if (reduzido.removeEventListener) reduzido.removeEventListener('change', cancelarTudo);
    else reduzido.removeListener?.(cancelarTudo);
    if (anterior === null) raiz.removeAttribute('data-ds-interacao-host');
    else raiz.setAttribute('data-ds-interacao-host', anterior);
    desfazerAtalhos();
    desfazerThemeColor();
    restaurarTokens();
    instancias.delete(documento);
  };
  instancias.set(documento, desligar);
  return desligar;
}

/** O Lab reinicia somente o controlador do seu documento isolado, nunca o host. @param {Document} documento */
export function desligarInteracoesDoDocumento(documento) {
  instancias.get(documento)?.();
}

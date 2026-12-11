/** Adaptadores de apresentação: nenhum deles altera domínio, rotas ou identificação do host.
 * Unidades: pressionar/retornar/superficie em milissegundos (número); deslocar em px (string com unidade).
 * Os tokens CSS gravados levam sempre unidade (ms/px), igual a ds-tokens.css. */
/** @typedef {'web'|'ios'|'android'|'windows'} PlataformaDs */
import { lerPerfilDeInteracaoDoHost } from '@/config/runtimeConfig';
import { camadaDoTopo, ligarBotaoVoltar } from '@/lib/app/botaoVoltar';

const perfil = (pressionar, retornar, deslocar, curva, superficie, referencia) => Object.freeze({
  pressionar, retornar, deslocar, curva, superficie, referencia,
});
export const ADAPTADORES_DS = Object.freeze({
  web: perfil(75, 130, '.5px', 'ease-out', 160, 'Web acessível'),
  ios: perfil(110, 220, '1.25px', 'cubic-bezier(.2,.9,.3,1.15)', 240, 'UIKit e recursos confirmados do host'),
  android: perfil(75, 150, '.8px', 'cubic-bezier(.2,0,0,1)', 200, 'Material Design 3 — referência de comportamento'),
  windows: perfil(80, 140, '.5px', 'cubic-bezier(.1,.9,.2,1)', 160, 'Fluent 2 — referência de comportamento'),
});
/** @param {string} plataforma */
export function adaptadorDs(plataforma) {
  return ADAPTADORES_DS[plataforma] || ADAPTADORES_DS.web;
}
/** Instala somente tokens de movimento e devolve restauração exata; perfis explícitos pertencem ao Lab.
 * @param {HTMLElement} raiz @param {string} plataforma @param {number} [velocidade] */
export function aplicarAdaptadorDs(raiz, plataforma, velocidade = 1) {
  const a = adaptadorDs(plataforma);
  const fator = Number.isFinite(velocidade) ? Math.max(0, Math.min(4, velocidade)) : 1;
  const tokens = {
    '--ds-motion-press-duration': `${a.pressionar * fator}ms`,
    '--ds-motion-return-duration': `${a.retornar * fator}ms`,
    '--ds-motion-press-offset': fator === 0 ? '0px' : a.deslocar,
    '--ds-motion-return-curve': a.curva,
    '--ds-motion-surface-duration': `${a.superficie * fator}ms`,
  };
  const anteriores = Object.keys(tokens).map((k) => [k, raiz.style.getPropertyValue(k), raiz.style.getPropertyPriority(k)]);
  for (const [k, v] of Object.entries(tokens)) raiz.style.setProperty(k, v);
  return () => anteriores.forEach(([k, v, p]) => v ? raiz.style.setProperty(k, v, p) : raiz.style.removeProperty(k));
}

/* ───────────── Plataformas (Tarefa B): voltar do Android, theme-color e atalhos de apoio ─────────────
 * O marcador de host é `data-ds-interacao-host` no <html> (gravado por ligarInteracoesAdaptativas). Qualquer outra
 * camada de aparência/comportamento por aparelho (ex.: a branch ios-cara-nativa) deve reutilizá-lo em vez de criar
 * uma classe própria como `plataforma-ios`. */

/** A raiz do roteador não tem para onde voltar: `idx` é o contador de entradas do React Router. */
const haHistoricoDoRoteador = (janela) => Number(janela.history?.state?.idx) > 0;

/**
 * Botão voltar do hardware, só no host Android nativo. Reaproveita o tratamento existente (D-PROD-427,
 * `botaoVoltar.js`): fecha a camada de cima (Esc), depois o passo da tela; sem nenhum dos dois, volta no histórico do
 * roteador e só sai do app (minimiza) na raiz. Nunca registra um segundo ouvinte de `backButton`.
 * @param {{ App?: { addListener: Function, minimizeApp: () => Promise<void> }, plataforma?: string, janela?: Window }} [opcoes]
 * @returns {boolean} true se ligou
 */
export function ligarVoltarAndroidDs({ App, plataforma = lerPerfilDeInteracaoDoHost(), janela = typeof window === 'undefined' ? undefined : window } = {}) {
  if (plataforma !== 'android' || !App || !janela) return false;
  const AppComHistorico = {
    addListener: (...a) => App.addListener(...a),
    minimizeApp: () => {
      if (haHistoricoDoRoteador(janela)) { janela.history.back(); return Promise.resolve(); }
      return App.minimizeApp();
    },
  };
  ligarBotaoVoltar({ App: AppComHistorico });
  return true;
}

/** Barras do sistema (Android): garante a meta theme-color sem trocar a cor que já existe.
 * @param {Document} documento @returns {() => void} */
export function garantirThemeColor(documento) {
  if (documento.querySelector('meta[name="theme-color"]')) return () => {};
  const meta = documento.createElement('meta');
  meta.setAttribute('name', 'theme-color');
  meta.setAttribute('content', documento.defaultView?.getComputedStyle(documento.documentElement).getPropertyValue('--ds-acento').trim() || '#0f9d58');
  documento.head.append(meta);
  return () => meta.remove();
}

const CAMPOS = 'input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="combobox"],[role="searchbox"]';
const BUSCAS = 'input[type="search"],[role="searchbox"]';

/** @param {Element} el @param {Window} janela */
const buscaUtilizavel = (el, janela) => {
  if (!(el instanceof HTMLElement) || el.matches(':disabled') || el.hasAttribute('readonly')) return false;
  if (el.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
  for (let a = /** @type {HTMLElement|null} */ (el); a; a = a.parentElement) {
    const e = janela.getComputedStyle(a);
    if (e.display === 'none' || e.visibility === 'hidden') return false;
  }
  return true;
};

/**
 * Atalho de apoio mínimo para web/windows: "/" foca a busca visível quando nenhum campo está focado.
 * Nunca dispara com modificadores, em campos, com texto sendo composto ou com janela aberta que não contenha a busca.
 * @param {{ documento?: Document, perfil?: string }} [opcoes] @returns {() => void}
 */
export function ligarAtalhosDoHost({ documento = document, perfil = lerPerfilDeInteracaoDoHost() } = {}) {
  const janela = documento.defaultView;
  if (!janela || (perfil !== 'web' && perfil !== 'windows')) return () => {};
  /** @param {KeyboardEvent} e */
  const aoTeclar = (e) => {
    if (e.key !== '/' || e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    const alvo = e.target instanceof Element ? e.target : documento.activeElement;
    if (alvo?.closest?.(CAMPOS) || /** @type {any} */ (alvo)?.isContentEditable) return;
    const ativo = documento.activeElement;
    if (ativo && ativo !== documento.body && ativo.matches?.(CAMPOS)) return;
    const topo = camadaDoTopo(documento);
    const busca = Array.from((topo ?? documento).querySelectorAll(BUSCAS)).find((el) => buscaUtilizavel(el, janela));
    if (!(busca instanceof HTMLElement)) return;
    e.preventDefault();
    busca.focus();
  };
  documento.addEventListener('keydown', aoTeclar);
  return () => documento.removeEventListener('keydown', aoTeclar);
}

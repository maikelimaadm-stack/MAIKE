import React from 'react';
import { readFileSync } from 'node:fs';
import postcss from 'postcss';
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ligarVoltarAndroidDs, ligarAtalhosDoHost, garantirThemeColor } from '@/lib/designSystem/adaptadores';
import { validarContrato } from '@/lib/designSystem/contratos';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const css = readFileSync('src/styles/ds-plataformas.css', 'utf8');
const raiz = postcss.parse(css);
const HOST = /^(?::where\()?html(?::is\()?\[data-ds-interacao-host="(ios|android|windows|web)"\]/;
const MEDIAS = [/^\(hover:\s*hover\)$/, /^\(prefers-reduced-motion:\s*reduce\)$/, /^\(max-width:\s*\d+px\)$/];

describe('ds-plataformas.css: só seletores sob o host', () => {
  const regras = [];
  raiz.walkRules((r) => { if (r.parent?.type !== 'atrule' || !/keyframes$/.test(r.parent.name)) regras.push(r); });
  it('tem regras', () => expect(regras.length).toBeGreaterThan(10));
  it('cada seletor começa por html[data-ds-interacao-host=...]', () => {
    for (const r of regras) for (const s of r.selectors) expect(s.trim(), s).toMatch(HOST);
  });
  it('@media só hover:hover, prefers-reduced-motion ou largura; nada de @supports/@import', () => {
    raiz.walkAtRules((a) => {
      expect(['media', 'keyframes'], a.name).toContain(a.name);
      if (a.name === 'media') for (const q of a.params.split(/\s+and\s+/)) expect(MEDIAS.some((m) => m.test(q.trim())), q).toBe(true);
    });
  });
  it('hover só dentro de (hover: hover)', () => {
    raiz.walkRules((r) => {
      if (!r.selector.includes(':hover')) return;
      expect(r.parent.type === 'atrule' && /hover:\s*hover/.test(r.parent.params)).toBe(true);
    });
  });
  it('sem cor literal nem !important', () => {
    expect(css.replace(/#ds-g3/g, '')).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\brgba?\(|\bhsla?\(/);
    expect(css).not.toContain('!important');
  });
  it('o iOS não vaza para as outras plataformas e vice-versa (ripple só Android, opacidade só iOS)', () => {
    for (const r of regras) {
      if (r.selector.includes('::after') && r.selector.includes('radial')) continue;
      const hosts = new Set([...r.selector.matchAll(/data-ds-interacao-host="(\w+)"/g)].map((m) => m[1]));
      if (r.nodes.some((n) => n.prop === 'opacity' && n.value.includes('pressed'))) expect([...hosts]).toEqual(['ios']);
      if (r.nodes.some((n) => /ripple/.test(n.value))) expect([...hosts]).toEqual(['android']);
    }
  });
  it('o site comum não ganha regra nova fora dos itens pedidos: web só tem foco e cursor sob hover', () => {
    const web = regras.filter((r) => r.selectors.some((s) => s.includes('"web"') && !s.includes('"ios"')));
    for (const r of web) for (const n of r.nodes) expect(['outline', 'outline-offset', 'cursor', '--ds-plat-anel']).toContain(n.prop);
  });
});

/** Contraste WCAG 2.x */
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contraste = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
describe('contraste do anel de foco (WCAG ≥ 3:1)', () => {
  const tokens = readFileSync('src/styles/ds-tokens.css', 'utf8');
  const escuro = tokens.slice(tokens.indexOf('[data-tema="escuro"]{'));
  const claro = tokens.slice(0, tokens.indexOf('[data-tema="escuro"]{'));
  const cor = (bloco, nome) => bloco.match(new RegExp(`--${nome}:\\s*(#[0-9A-Fa-f]{6})`))[1];
  it('função de contraste confere valores conhecidos', () => {
    expect(contraste('#000000', '#FFFFFF')).toBeCloseTo(21, 0);
    expect(contraste('#777777', '#FFFFFF')).toBeGreaterThan(4.4);
  });
  it.each([['claro', claro], ['escuro', escuro]])('anel sobre bg e superfície no tema %s', (_, bloco) => {
    const anel = cor(bloco, 'ds-acento-texto');
    for (const fundo of ['ds-bg', 'ds-superficie']) expect(contraste(anel, cor(bloco, fundo)), fundo).toBeGreaterThanOrEqual(3);
  });
  it('o anel usa a cor existente do tema', () => expect(css).toContain('--ds-plat-anel: var(--ds-acento-texto)'));
});

describe('botão voltar do Android', () => {
  let ouvinte, App;
  beforeEach(() => {
    ouvinte = null;
    App = { addListener: vi.fn(async (_, fn) => { ouvinte = fn; return { remove() {} }; }), minimizeApp: vi.fn(async () => {}) };
    vi.resetModules();
  });
  afterEach(() => { document.body.innerHTML = ''; vi.useRealTimers(); });
  const carregar = async () => (await import('@/lib/designSystem/adaptadores')).ligarVoltarAndroidDs;
  it('só liga no host android', async () => {
    const ligar = await carregar();
    expect(ligar({ App, plataforma: 'ios' })).toBe(false);
    expect(ligar({ App, plataforma: 'web' })).toBe(false);
    expect(App.addListener).not.toHaveBeenCalled();
  });
  it('lê o host por Capacitor.getPlatform quando não informado', async () => {
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
    try {
      const ligar = await carregar();
      expect(ligar({ App })).toBe(true);
      expect(App.addListener).toHaveBeenCalledWith('backButton', expect.any(Function));
    } finally { delete window.Capacitor; }
  });
  it('fecha primeiro a superfície aberta (Escape), sem sair do app', async () => {
    const ligar = await carregar();
    ligar({ App, plataforma: 'android' });
    const d = document.createElement('div'); d.setAttribute('role', 'dialog'); document.body.append(d);
    const esc = vi.fn(); d.addEventListener('keydown', (e) => e.key === 'Escape' && esc());
    ouvinte({ canGoBack: false });
    expect(esc).toHaveBeenCalledTimes(1);
    expect(App.minimizeApp).not.toHaveBeenCalled();
  });
  it('sem superfície: history.back() se o roteador tem histórico; senão sai (minimiza) na raiz', async () => {
    const ligar = await carregar();
    ligar({ App, plataforma: 'android' });
    const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
    window.history.replaceState({ idx: 2 }, '');
    ouvinte({}); expect(back).toHaveBeenCalledTimes(1); expect(App.minimizeApp).not.toHaveBeenCalled();
    window.history.replaceState({ idx: 0 }, '');
    ouvinte({}); expect(App.minimizeApp).toHaveBeenCalledTimes(1);
  });
  it('registra um único ouvinte', async () => {
    const ligar = await carregar();
    ligar({ App, plataforma: 'android' }); ligar({ App, plataforma: 'android' });
    expect(App.addListener).toHaveBeenCalledTimes(1);
  });
});

describe('theme-color', () => {
  it('não troca a cor existente e cria só quando falta', () => {
    const doc = document.implementation.createHTMLDocument();
    const m = doc.createElement('meta'); m.name = 'theme-color'; m.content = '#0f9d58'; doc.head.append(m);
    garantirThemeColor(doc)(); expect(doc.querySelectorAll('meta[name="theme-color"]')).toHaveLength(1);
    expect(doc.querySelector('meta[name="theme-color"]').content).toBe('#0f9d58');
    m.remove(); const desfazer = garantirThemeColor(doc);
    expect(doc.querySelectorAll('meta[name="theme-color"]')).toHaveLength(1); desfazer();
    expect(doc.querySelector('meta[name="theme-color"]')).toBeNull();
  });
});

describe('atalho "/" (web e windows)', () => {
  let desligar;
  const tecla = (alvo, extra = {}) => { const e = new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true, ...extra }); alvo.dispatchEvent(e); return e; };
  beforeEach(() => { document.body.innerHTML = '<button id="b">x</button><input id="q" type="search"><input id="t" type="text"><textarea id="a"></textarea>'; });
  afterEach(() => { desligar?.(); document.body.innerHTML = ''; });
  it('foca a busca quando nenhum campo está focado', () => {
    desligar = ligarAtalhosDoHost({ perfil: 'windows' });
    const e = tecla(document.getElementById('b'));
    expect(document.activeElement.id).toBe('q'); expect(e.defaultPrevented).toBe(true);
  });
  it.each(['t', 'a', 'q'])('não dispara dentro de #%s', (id) => {
    desligar = ligarAtalhosDoHost({ perfil: 'web' });
    const campo = document.getElementById(id); campo.focus();
    const e = tecla(campo);
    expect(e.defaultPrevented).toBe(false); expect(document.activeElement).toBe(campo);
  });
  it('ignora modificadores, busca oculta e perfis nativos', () => {
    desligar = ligarAtalhosDoHost({ perfil: 'web' });
    expect(tecla(document.getElementById('b'), { ctrlKey: true }).defaultPrevented).toBe(false);
    document.getElementById('q').hidden = true;
    expect(tecla(document.getElementById('b')).defaultPrevented).toBe(false);
    desligar(); document.getElementById('q').hidden = false;
    for (const p of ['ios', 'android']) { ligarAtalhosDoHost({ perfil: p })(); expect(tecla(document.getElementById('b')).defaultPrevented).toBe(false); }
  });
  it('com janela aberta só usa a busca de dentro dela', () => {
    desligar = ligarAtalhosDoHost({ perfil: 'web' });
    const d = document.createElement('div'); d.setAttribute('role', 'dialog'); document.body.append(d);
    expect(tecla(document.getElementById('b')).defaultPrevented).toBe(false);
    d.innerHTML = '<input type="search" id="q2">'; tecla(document.getElementById('b'));
    expect(document.activeElement.id).toBe('q2');
  });
});

describe('migração do legado: atributos G4 presentes', () => {
  afterEach(cleanup);
  it('input e textarea', () => {
    const { container } = render(<><Input /><Textarea /></>);
    for (const el of container.querySelectorAll('input,textarea')) expect(validarContrato('field-ui', el).ok).toBe(true);
  });
  it('tooltip, sheet, alert-dialog e select', () => {
    render(<TooltipProvider><Tooltip open><TooltipTrigger>t</TooltipTrigger><TooltipContent>dica</TooltipContent></Tooltip></TooltipProvider>);
    expect(validarContrato('tooltip', document.body).ok).toBe(true);
    cleanup();
    render(<Sheet open><SheetContent><SheetTitle>t</SheetTitle><SheetDescription>d</SheetDescription></SheetContent></Sheet>);
    expect(validarContrato('sheet', document.body).ok).toBe(true);
    expect(document.querySelector('[data-ds-surface="backdrop"]')).not.toBeNull();
    cleanup();
    render(<AlertDialog open><AlertDialogContent><AlertDialogTitle>t</AlertDialogTitle><AlertDialogDescription>d</AlertDialogDescription></AlertDialogContent></AlertDialog>);
    expect(validarContrato('alert-dialog', document.body).ok).toBe(true);
    expect(document.querySelector('[data-ds-surface="backdrop"]')).not.toBeNull();
    cleanup();
    render(<Select open><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="a">A</SelectItem></SelectContent></Select>);
    expect(validarContrato('select-ui', document.body).ok).toBe(true);
  });
});

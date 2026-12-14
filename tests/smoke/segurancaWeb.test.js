/**
 * Segurança da casca web: cabeçalhos do vercel.json, robots.txt (robôs de IA fora,
 * buscadores comuns nas páginas públicas) e a lista de robôs da API igual à do robots.txt.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

import { ROBOS_DE_IA } from '../../backend/src/shared/http/bloqueioRobos.js';

const config = JSON.parse(readFileSync('vercel.json', 'utf8'));
const robots = readFileSync('public/robots.txt', 'utf8');

const grupos = () => {
  const mapa = new Map();
  let atuais = [];
  let lendoAgentes = false;
  for (const bruta of robots.split('\n')) {
    const linha = bruta.trim();
    if (!linha || linha.startsWith('#')) continue;
    const [chave, ...resto] = linha.split(':');
    const valor = resto.join(':').trim();
    if (chave.toLowerCase() === 'user-agent') {
      if (!lendoAgentes) atuais = [];
      atuais.push(valor);
      lendoAgentes = true;
      for (const a of atuais) if (!mapa.has(a)) mapa.set(a, []);
    } else {
      lendoAgentes = false;
      for (const a of atuais) mapa.get(a).push(`${chave.toLowerCase()}:${valor}`);
    }
  }
  return mapa;
};

const cab = (regra) => Object.fromEntries(regra.headers.map((h) => [h.key, h.value]));

describe('vercel.json — cabeçalhos de segurança', () => {
  const regras = config.headers;
  it('as regras novas vêm ANTES das específicas (app-versao, app-atualizacao, sw.js, offline.html)', () => {
    const fontes = regras.map((r) => r.source);
    const geral = fontes.indexOf('/(.*)');
    expect(geral).toBe(0);
    for (const s of ['/app-versao.json', '/app-atualizacao/(.*)', '/sw.js']) expect(fontes.indexOf(s)).toBeGreaterThan(geral);
  });

  it('regra geral: HSTS, nosniff, Referrer-Policy, Permissions-Policy, X-Frame-Options e CSP só Report-Only', () => {
    const h = cab(regras[0]);
    expect(h['Strict-Transport-Security']).toMatch(/max-age=63072000; includeSubDomains/);
    expect(h['X-Content-Type-Options']).toBe('nosniff');
    expect(h['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(h['X-Frame-Options']).toBe('DENY');
    expect(h['Content-Security-Policy']).toBeUndefined();
    const csp = h['Content-Security-Policy-Report-Only'];
    for (const parte of ["frame-ancestors 'none'", "worker-src 'self'", "manifest-src 'self'", "object-src 'none'"]) expect(csp).toContain(parte);
    // O app usa localização, câmera (foto) e microfone (áudio): nada disso pode ser bloqueado.
    const pp = h['Permissions-Policy'];
    for (const recurso of ['geolocation', 'camera', 'microphone']) expect(pp).toContain(`${recurso}=(self)`);
  });

  it('X-Robots-Tag: páginas públicas só noai; app autenticado e /api com noindex', () => {
    const porFonte = (s) => cab(regras.find((r) => r.source === s) ?? { headers: [] });
    expect(porFonte('/')['X-Robots-Tag']).toBe('noai, noimageai');
    expect(porFonte('/api/(.*)')['X-Robots-Tag']).toBe('noindex, nofollow, noai, noimageai');
    const app = regras.find((r) => cab(r)['X-Robots-Tag']?.startsWith('noindex') && r.source !== '/api/(.*)');
    const re = new RegExp(`^${app.source}$`);
    for (const publica of ['/login', '/privacidade', '/termos', '/suporte', '/excluir-conta', '/assets/x.js', '/robots.txt']) {
      expect(re.test(publica), publica).toBe(false);
    }
    for (const privada of ['/MapaGeral', '/Rebanho', '/ConfiguracoesGerais']) expect(re.test(privada), privada).toBe(true);
    const publicas = regras.find((r) => r.source.startsWith('/(login|privacidade'));
    expect(cab(publicas)['X-Robots-Tag']).toBe('noai, noimageai');
  });

  it('regras específicas existentes seguem (CORS * em app-atualizacao, Service-Worker-Allowed no sw.js)', () => {
    expect(cab(regras.find((r) => r.source === '/app-atualizacao/(.*)'))['Access-Control-Allow-Origin']).toBe('*');
    expect(cab(regras.find((r) => r.source === '/sw.js'))['Service-Worker-Allowed']).toBe('/');
    expect(cab(regras.find((r) => r.source === '/app-versao.json'))['Cache-Control']).toBe('no-store');
    // Nenhuma regra nova mexe em CORS.
    for (const r of regras.slice(0, 5)) expect(cab(r)['Access-Control-Allow-Origin']).toBeUndefined();
  });

  it('nenhum rewrite engole /robots.txt', () => {
    for (const r of config.rewrites) expect(['/robots.txt', '/ai.txt', '/llms.txt', '/(.*)']).not.toContain(r.source);
  });
});

describe('robots.txt', () => {
  const g = grupos();
  it('bloqueia por completo todos os robôs de IA/coletores da lista da API', () => {
    for (const bot of ROBOS_DE_IA) {
      const nome = [...g.keys()].find((k) => k.toLowerCase() === bot.toLowerCase());
      expect(nome, `${bot} ausente do robots.txt`).toBeTruthy();
      expect(g.get(nome)).toEqual(['disallow:/']);
    }
  });

  it('libera buscadores comuns nas páginas públicas e nega /api/', () => {
    for (const bot of ['*', 'Googlebot', 'Bingbot', 'DuckDuckBot', 'Applebot']) {
      const regras = g.get(bot);
      expect(regras, bot).toContain('allow:/$');
      expect(regras).toContain('allow:/privacidade');
      expect(regras).toContain('disallow:/api/');
    }
  });

  it('existem ai.txt e llms.txt negando uso por IA', () => {
    expect(readFileSync('public/ai.txt', 'utf8')).toMatch(/Disallow: \//);
    expect(readFileSync('public/llms.txt', 'utf8')).toMatch(/não podem ser usados para treinar/);
  });
});

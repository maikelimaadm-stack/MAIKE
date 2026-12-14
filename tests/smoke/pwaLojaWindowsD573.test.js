/**
 * D-PROD-573 — o manifesto do site está pronto para virar pacote da loja do Windows:
 * nome, início, modo de janela, ícones (incluindo 512 e 1024), ícones "maskable" e capturas de tela,
 * todos apontando para arquivos que existem em public/.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const raiz = path.resolve(__dirname, '../..');
const manifesto = JSON.parse(fs.readFileSync(path.join(raiz, 'public/manifest.webmanifest'), 'utf8'));
const arquivo = (src) => path.join(raiz, 'public', src.split('?')[0]);

describe('D-PROD-573 — manifesto pronto para a loja do Windows', () => {
  it('tem os campos que o empacotador exige', () => {
    expect(manifesto.name).toBeTruthy();
    expect(manifesto.short_name).toBeTruthy();
    expect(manifesto.id).toBe('/');
    expect(manifesto.start_url).toBe('/');
    expect(manifesto.display).toBe('standalone');
    expect(manifesto.description).toBeTruthy();
    expect(manifesto.background_color).toMatch(/^#/);
    expect(manifesto.theme_color).toMatch(/^#/);
  });

  it('tem ícones de 512 e 1024 e ícone maskable, todos existentes', () => {
    const tamanhos = manifesto.icons.map((i) => i.sizes);
    expect(tamanhos).toContain('512x512');
    expect(tamanhos).toContain('1024x1024');
    expect(manifesto.icons.some((i) => i.purpose === 'maskable')).toBe(true);
    for (const i of manifesto.icons) expect(fs.existsSync(arquivo(i.src)), i.src).toBe(true);
  });

  it('tem capturas de tela com descrição, todas existentes', () => {
    expect(manifesto.screenshots.length).toBeGreaterThan(0);
    for (const s of manifesto.screenshots) {
      expect(s.label).toBeTruthy();
      expect(s.sizes).toMatch(/^\d+x\d+$/);
      expect(fs.existsSync(arquivo(s.src)), s.src).toBe(true);
    }
  });

  it('o service worker e a página sem internet existem', () => {
    expect(fs.existsSync(path.join(raiz, 'public/sw.js'))).toBe(true);
    expect(fs.existsSync(path.join(raiz, 'public/offline.html'))).toBe(true);
  });
});

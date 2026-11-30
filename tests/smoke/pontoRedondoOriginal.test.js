import { describe, expect, it } from 'vitest';
import { REDONDO_ORIGINAL_SVG, ENCAIXE_FIGURA } from '@/assets/icones/pontos/redondo';
import { criarSvgCocho } from '@/assets/icones/cocho-descoberto';
import { PONTEIRA_MOLDURA_SVG } from '@/assets/icones/lotes/quadradinho';
import { criarSvgDeposito } from '@/assets/icones/deposito-sal';
const xml = svg => new DOMParser().parseFromString(svg, 'image/svg+xml');

describe('Moldura redonda independente para cocho e depósito', () => {
  it('mantém enquadramento e encaixe, com contorno cinza e ponta alongada dentro da mesma caixa', () => {
    const original = xml(REDONDO_ORIGINAL_SVG);
    expect(original.documentElement.getAttribute('viewBox')).toBe('145.57914202365706 -108.00162320146532 116.5598968897234 124.12796131751702');
    expect(ENCAIXE_FIGURA).toEqual({ x: 171.859075, y: -73.130875, width: 64, height: 47 });
    for (const gerar of [criarSvgCocho, criarSvgDeposito]) {
      const doc = xml(gerar(.5, true));
      expect(doc.querySelector('parsererror')).toBeNull();
      expect(doc.documentElement.getAttribute('viewBox')).toBe(original.documentElement.getAttribute('viewBox'));
      const contorno = doc.querySelector('[data-contorno-ponto]');
      expect(contorno.getAttribute('stroke')).toBe('#94a3b8');
      expect(contorno.getAttribute('fill')).toBe('#ffffff');
      expect(contorno.getAttribute('stroke-width')).toBe(String(87 * .05 / .95));
      expect(doc.querySelector('[data-ponteira-ponto]').getAttribute('fill')).toBe('#94a3b8');
      const figura = doc.querySelector('[data-figura-ponto]');
      for (const [a, valor] of Object.entries(ENCAIXE_FIGURA)) expect(figura.getAttribute(a)).toBe(String(valor));
    }
  });
  it('mantém a moldura quando o nível muda e os subícones ficam sem moldura', () => {
    for (const gerar of [criarSvgCocho, criarSvgDeposito]) {
      const fundos = [0, .2, .5, 1].map(n => xml(gerar(n, true)).querySelector('[data-fundo-ponto]').outerHTML);
      expect(new Set(fundos).size).toBe(1);
      expect(xml(gerar(.5)).querySelector('[data-fundo-ponto]')).toBeNull();
    }
  });
});

// Compara os caminhos efetivamente renderizados, em vez de manter três desenhos parecidos à mão.
it('a ponteira do lote e a dos pontos têm o mesmo ângulo e acabamento', () => {
  const lote = xml(`<svg xmlns="http://www.w3.org/2000/svg">${PONTEIRA_MOLDURA_SVG}</svg>`).querySelector('path');
  const ponto = xml(criarSvgCocho(.5, true)).querySelector('[data-ponteira-ponto]');
  const numeros = (p) => p.getAttribute('d').match(/-?\d+(?:\.\d+)?/g).map(Number);
  const normalizar = (v) => {
    const centro = v[4];
    const base = v[1];
    const escala = v[8] - v[0];
    return v.map((n, i) => (n - (i % 2 ? base : centro)) / escala);
  };
  const a = normalizar(numeros(lote)), b = normalizar(numeros(ponto));
  expect(a).toHaveLength(b.length);
  a.forEach((n, i) => expect(n).toBeCloseTo(b[i], 8));
});

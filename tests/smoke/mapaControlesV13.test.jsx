// @vitest-environment jsdom
/**
 * D-PROD-285 — controles do Mapa Geral v13 (aprovados pelo proprietário):
 *  MC-1. faixa branca acima do mapa com UM trilho: Filtros (só ícone) · Lotes · Áreas · Pontos ·
 *        Visualização (só ícone), nessa ordem, com rótulos acessíveis (D-PROD-642: Áreas e Pontos são abas
 *        diferentes);
 *  MC-2. Lotes/Áreas/Pontos com aria-pressed no foco atual; o toque troca o foco;
 *  MC-3. Mover fora da faixa, sem Atualizar (D-PROD-385); Minha localização à parte, liga/desliga, com o
 *        botão de centralizar só quando ligada;
 *  MC-4. o CSS v13 vale nos três tamanhos (celular, tablet, computador) com o
 *        controle de 36 px dentro de 3 px e a pílula/resumo embaixo.
 */
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

vi.mock('@/components/mapa/MapaFiltrosPainel', () => ({ default: ({ open, children }) => (open ? <div role="dialog">{children}</div> : null) }));
const { default: MapaControlesMobile, MapaBotoesLocalizacao } = await import('@/components/mapa/MapaControlesMobile');

afterEach(cleanup);

const montar = (props = {}) => render(
  <div className="mk-mapa mk-mapa--v13">
    <MapaControlesMobile mapType="roadmap" setMapType={() => {}} onToggleDrag={() => {}}
      focosPermitidos={['lotes', 'areas', 'pontos']} foco="lotes" showMoverButton {...props} />
  </div>,
);

describe('MC-1 — faixa com um trilho', () => {
  it('Filtros · Lotes · Áreas · Pontos · Visualização, na ordem, dentro da faixa branca', () => {
    montar();
    const faixa = /** @type {HTMLElement} */ (document.querySelector('.mk-mapa-faixa'));
    expect(faixa).not.toBeNull();
    const barra = within(faixa).getByRole('toolbar', { name: 'Mapa' });
    const nomes = within(barra).getAllByRole('button').map((b) => b.getAttribute('aria-label') || b.textContent);
    expect(nomes).toEqual(['Filtros', 'Lotes', 'Áreas', 'Pontos', 'Visualização do mapa: Mapa']);
    // Filtro e Visualização só com ícone (sem texto visível).
    expect(within(barra).getByRole('button', { name: 'Filtros' }).textContent).toBe('');
    expect(within(barra).getByRole('button', { name: /Visualização do mapa/ }).textContent).toBe('');
  });
});

describe('MC-2 — foco Lotes/Áreas/Pontos', () => {
  it('aria-pressed no foco atual e o toque troca', () => {
    const onFoco = vi.fn();
    montar({ onFoco });
    expect(screen.getByRole('button', { name: 'Lotes' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Áreas' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Pontos' }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Áreas' }));
    expect(onFoco).toHaveBeenLastCalledWith('areas');
    fireEvent.click(screen.getByRole('button', { name: 'Pontos' }));
    expect(onFoco).toHaveBeenLastCalledWith('pontos');
  });

  it('o segmento mostra o próprio rótulo da aba: Pontos é a aba dos pontos, não mais a das áreas', () => {
    montar({ foco: 'pontos' });
    expect(screen.getByRole('button', { name: 'Pontos' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Áreas' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Pastos' })).toBeNull();
  });
});

describe('MC-3 — coluna de baixo e localização em cima (D-PROD-385)', () => {
  it('só Mover na coluna de baixo, fora da faixa; sem Atualizar nem Localização ali; arrasto ligado fica destacado', () => {
    montar({ dragEnabled: true });
    const pilha = /** @type {HTMLElement} */ (document.querySelector('.mk-mapa-dir .mk-mapa-pilha'));
    expect(pilha.closest('.mk-mapa-faixa')).toBeNull();
    const nomes = within(pilha).getAllByRole('button').map((b) => b.getAttribute('aria-label'));
    expect(nomes).toEqual(['Arrasto ativo']);
    expect(within(pilha).getByRole('button', { name: 'Arrasto ativo' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('button', { name: 'Atualizar mapa' })).toBeNull();
  });

  it('sem a permissão de mover, a coluna não tem a pílula', () => {
    montar({ showMoverButton: false });
    expect(document.querySelector('.mk-mapa-dir .mk-mapa-pilha')).toBeNull();
  });

  it('Minha localização liga e desliga; o botão de centralizar só existe com ela ligada', () => {
    const onAlternar = vi.fn();
    const onCentralizar = vi.fn();
    const { rerender } = render(<MapaBotoesLocalizacao ligada={false} onAlternar={onAlternar} onCentralizar={onCentralizar} />);
    const liga = () => screen.getByRole('button', { name: 'Minha localização' });
    expect(liga().getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Centralizar na minha localização' })).toBeNull();
    fireEvent.click(liga());
    expect(onAlternar).toHaveBeenCalledTimes(1);
    rerender(<MapaBotoesLocalizacao ligada onAlternar={onAlternar} onCentralizar={onCentralizar} />);
    expect(liga().getAttribute('aria-pressed')).toBe('true');
    expect(liga().className).toContain('is-on');
    fireEvent.click(screen.getByRole('button', { name: 'Centralizar na minha localização' }));
    expect(onCentralizar).toHaveBeenCalledTimes(1);
    expect(onAlternar).toHaveBeenCalledTimes(1);
  });

  it('ligado é o verde do sistema, não o escuro; a localização fica no alto do mapa', () => {
    const css = fs.readFileSync(path.resolve('src/styles/mapa-controles-v13.css'), 'utf8');
    const ligado = css.slice(css.indexOf('.mk-mapa--v13 .mk13-btn[aria-pressed="true"]:not(#mk13a),'));
    expect(ligado.slice(0, ligado.indexOf('}'))).toContain('background: var(--mk-action-positive-bg, var(--ds-acento));');
    const local = css.slice(css.indexOf('.mk-mapa--v13 .mk-mapa-local {'));
    expect(local.slice(0, local.indexOf('}'))).toMatch(/top: 10px;[\s\S]*right:/);
  });
});

describe('MC-4 — CSS v13 nos três tamanhos', () => {
  const css = fs.readFileSync(path.resolve('src/styles/mapa-controles-v13.css'), 'utf8');
  it('controle de 36 px em trilho de 3 px; pílula vertical e resumo embaixo', () => {
    expect(css).toMatch(/--mk13-botao:\s*36px/);
    expect(css).toMatch(/--mk13-folga:\s*3px/);
    expect(css).toMatch(/\.mk-mapa-dir \.mk13-pilha[^{]*\{[^}]*flex-direction:\s*column/);
    expect(css).toMatch(/\.mk-mapa-dir:not[^{]*\{[^}]*bottom:/);
    expect(css).toMatch(/\.mk-mapa-resumo:not[^{]*\{[^}]*bottom:/);
  });
  it('celular: trilho na largura toda; tablet: 290 px; computador: 300 px', () => {
    expect(css).toMatch(/@media \(max-width: 767px\)[\s\S]*?width:\s*100%/);
    expect(css).toMatch(/@media \(min-width: 768px\) and \(max-width: 1023px\)[\s\S]*?width:\s*290px/);
    expect(css).toMatch(/width:\s*300px/);
  });
});

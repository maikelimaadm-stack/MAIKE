/**
 * D-PROD-836 — o botão do MAK IA dá o lugar a quem já mora no canto de baixo à direita.
 *  R1. A pilha das listas no celular avisa enquanto está na tela (lista, seleção, recolhida) e desfaz ao sair.
 *  R2. O Mapa Geral avisa enquanto está à vista; escondido, não.
 *  R3. Uma lista por cima do mapa vale; ao fechar, volta a valer o mapa.
 *  R4. O CSS tira o botão do canto em todos os casos, e o botão leva a classe que o CSS move.
 * O toque de verdade em cada botão é conferido no navegador (tests/visual/botaoMakIa.spec.mjs).
 */
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import CadastroMobileDial from '@/components/cadastro/base1/CadastroMobileDial';
import { useCantoDoMakIa } from '@/hooks/useCantoDoMakIa';

const ler = (/** @type {string} */ arquivo) => fs.readFileSync(path.resolve(process.cwd(), arquivo), 'utf8');
const canto = () => document.documentElement.getAttribute('data-mk-canto');
const NOVO = [{ key: 'novo', label: 'Novo', icon: <span />, onSelect: () => {} }];
const Ocupa = ({ quem }) => {
  useCantoDoMakIa(quem);
  return null;
};

afterEach(cleanup);

describe('D-PROD-836 — o canto do botão do MAK IA', () => {
  it('R1: a pilha da lista avisa, sobe com a seleção e desfaz ao sair', () => {
    const { rerender, unmount } = render(<CadastroMobileDial acoes={NOVO} />);
    expect(canto()).toBe('lista');
    rerender(<CadastroMobileDial acoes={NOVO} acimaDaSelecao />);
    expect(canto()).toBe('selecao');
    rerender(<CadastroMobileDial acoes={[]} />);
    expect(canto()).toBeNull();
    rerender(<CadastroMobileDial acoes={[]} extras={<button type="button">Pesquisar</button>} />);
    expect(canto()).toBe('lista');
    unmount();
    expect(canto()).toBeNull();
  });

  it('R1: rolando para baixo some junto com a pilha, e volta com ela', () => {
    render(<div><div data-testid="corpo" /><CadastroMobileDial acoes={NOVO} /></div>);
    const corpo = screen.getByTestId('corpo');
    corpo.scrollTop = 300;
    fireEvent.scroll(corpo);
    expect(canto()).toBe('recolhido');
    corpo.scrollTop = 250;
    fireEvent.scroll(corpo);
    expect(canto()).toBe('lista');
  });

  it('R2 e R3: o mapa vale à vista; a lista por cima dele vence e, ao fechar, devolve', () => {
    const { rerender } = render(<Ocupa key="mapa" quem="mapa" />);
    expect(canto()).toBe('mapa');
    rerender(<><Ocupa key="mapa" quem="mapa" /><Ocupa key="lista" quem="lista" /></>);
    expect(canto()).toBe('lista');
    rerender(<><Ocupa key="mapa" quem="mapa" /></>);
    expect(canto()).toBe('mapa');
    rerender(<><Ocupa key="mapa" quem={null} /></>);
    expect(canto()).toBeNull();
    expect(ler('src/pages/MapaGeral.jsx')).toContain('useCantoDoMakIa(ativo ? "mapa" : null)');
  });

  it('R4: o CSS tira o botão do canto na lista, na seleção, na rolagem e no mapa', () => {
    expect(ler('src/components/assistente/AssistenteFlutuante.jsx')).toMatch(/data-testid="assistente-botao"[\s\S]{0,200}className=\{`mk-ia-botao /);
    const css = ler('src/styles/base1-design-ajustes.css');
    expect(css).toMatch(/html\[data-mk-canto\] \.mk-ia-botao \{\s*right: auto;\s*left: max\(14px/);
    expect(css).toMatch(/html\[data-mk-canto="selecao"\] \.mk-ia-botao \{\s*bottom: calc\(132px/);
    expect(css).toMatch(/html\[data-mk-canto="recolhido"\] \.mk-ia-botao \{[^}]*visibility: hidden/);
    expect(css).toMatch(/min-width: 768px\) \{\s*html\[data-mk-canto="mapa"\] \.mk-ia-botao \{\s*right: 88px/);
  });
});

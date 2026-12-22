/**
 * UX-MOBILE-V3 (D-PROD-91): seleção que "às vezes não abria", Sistema
 * Produtivo sobrepondo, botões Base1 iguais em todos os tamanhos e tablet.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import React from 'react';
import { semTraducao } from './helpers/semTraducao';

beforeEach(() => cleanup());

describe('V3 — AutocompleteGenerico no desktop', () => {
  const montar = async (items) => {
    const { default: AutocompleteGenerico } = await import('@/components/financeiro/AutocompleteGenerico');
    const Caso = () => {
      const [v, setV] = React.useState('');
      return <AutocompleteGenerico items={items} value={v} onChange={setV} placeholder="BUSCAR SETOR..." />;
    };
    render(<Caso />);
    return screen.getByPlaceholderText('BUSCAR SETOR...');
  };

  it('V3-1 — lista vazia avisa em vez de não abrir nada', async () => {
    const campo = await montar([]);
    await act(async () => fireEvent.click(campo));
    expect(await screen.findByText('Nenhuma opção disponível')).toBeInTheDocument();
  });

  it('V3-2 — depois de escolher, um novo clique no campo reabre a lista (D-PROD-106: painel abaixo do campo)', async () => {
    const campo = await montar([{ id: 'a', nome: 'Setor Norte' }, { id: 'b', nome: 'Setor Sul' }]);
    await act(async () => fireEvent.click(campo));
    await act(async () => fireEvent.click(screen.getByRole('option', { name: 'Setor Sul' })));
    // Fechou: o texto só existe como valor do campo, não como opção.
    expect(screen.queryByRole('option', { name: 'Setor Sul' })).toBeNull();
    await act(async () => fireEvent.click(campo));
    // Reabriu com a escolhida marcada.
    expect(screen.getByRole('option', { name: 'Setor Sul' })).toHaveAttribute('aria-selected', 'true');
  });
});

describe('V3 — formulário e estilos', () => {
  const css = () => semTraducao(readFileSync('src/styles/maike-mobile-shell.css', 'utf8'));

  it('V3-3 — Sistema Produtivo é campo de marcar vários que abre a janela de opções (D-PROD-164)', () => {
    const lote = semTraducao(readFileSync('src/components/lotes/FormularioLote.jsx', 'utf8'));
    expect(lote).toMatch(/type: "multiselect"/);
    expect(lote).toMatch(/<B1MultiSelecao rotulo="Sistema Produtivo"/);
    expect(lote).not.toMatch(/className="b1-multi"/);
  });

  it('V3-4 — datas nativas alinhadas à esquerda dentro do campo (Safari do iPhone)', () => {
    expect(css()).toMatch(/::-webkit-date-and-time-value \{\s*margin: 0;\s*text-align: left;/);
  });

  it('V3-5 — ações só com ícone são círculos em todos os tamanhos', () => {
    expect(css()).toMatch(/\.cadastro-b1 \.tb-btn\.mg-act-ic \{\s*width: auto !important;\s*min-width: 0 !important;\s*aspect-ratio: 1 \/ 1;/);
  });
});

describe('V3 — tablet', () => {
  it('V3-6 — tablet (768 a 1023px) usa o mesmo cabeçalho e o mesmo menu lateral do computador (D-PROD-641)', () => {
    const layout = semTraducao(readFileSync('src/Layout.jsx', 'utf8'));
    const lateral = semTraducao(readFileSync('src/components/navigation/NavegacaoLateral.jsx', 'utf8'));
    expect(layout).not.toMatch(/className="mk-thdr hidden md:flex lg:hidden"/);
    expect(layout).not.toMatch(/className="mk-rail hidden md:flex lg:hidden"/);
    expect(layout).toMatch(/className="mk-topo hidden md:flex"/);
    expect(lateral).toMatch(/className=\{`mk-ml hidden md:flex/);
  });
});

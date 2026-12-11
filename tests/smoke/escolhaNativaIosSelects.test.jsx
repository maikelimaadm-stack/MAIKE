/**
 * Selects (B1Select, MgSelect) no celular e a folha de ações nativa do iPhone.
 *
 * D-PROD-494: campo de escolha NUNCA abre a folha de ações (a folhinha no meio da tela), nem com poucas opções.
 * A lista abre inteira: no app do iPhone, a lista do sistema (`listaDoSistemaD485.test.jsx`); sem ela, a folha da
 * página na altura grande. D-PROD-495: a folha de ações saiu do produto inteiro (menus e filtros também abrem na
 * folha da página); o arquivo que a abria não existe mais.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import React from 'react';

const plataforma = { v: 'web' };
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => plataforma.v, isNativePlatform: () => plataforma.v !== 'web' } }));

const opcoes = [
  { value: 'a', label: 'Alfa' },
  { value: 'b', label: 'Beta' },
];

beforeEach(() => {
  cleanup();
  window.matchMedia = vi.fn().mockImplementation((q) => ({
    matches: /max-width:\s*639px/.test(q),
    media: q,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }));
});

describe('B1Select', () => {
  const montar = async (extra = {}) => {
    const { default: B1Select } = await import('@/components/cadastro/base1/B1Select');
    const onChange = vi.fn();
    render(
      <B1Select value="" onChange={onChange} aria-label="Campo" {...extra}>
        <option value="">Selecione</option>
        <option value="a">Alfa</option>
        <option value="b">Beta</option>
      </B1Select>,
    );
    return onChange;
  };

  // D-PROD-535: a lista curta (sem pesquisa) abre presa ao campo, no pop-up da página (sem o pop-up do sistema).
  it('celular: lista curta abre presa ao campo (D-PROD-535), nunca na folha, e a escolha grava', async () => {
    plataforma.v = 'ios';
    const onChange = await montar();
    await act(async () => {
      fireEvent.click(screen.getByRole('combobox'));
    });
    expect(document.querySelector('.mk-sheet')).toBeNull();
    expect(screen.getByRole('menu', { name: 'Campo' })).toBeTruthy();
    expect(screen.getAllByRole('menuitemradio').map((o) => o.textContent)).toEqual(['Alfa', 'Beta']);
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Beta' }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ target: { value: 'b' } }));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('celular: fechar sem escolher (Esc) não muda nada', async () => {
    plataforma.v = 'ios';
    const onChange = await montar();
    await act(async () => {
      fireEvent.click(screen.getByRole('combobox'));
    });
    await act(async () => {
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('iOS: desabilitado não abre lista nenhuma', async () => {
    plataforma.v = 'ios';
    await montar({ disabled: true });
    await act(async () => {
      fireEvent.click(screen.getByRole('combobox'));
    });
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('web: o pop-up da página abre, sem folha nativa', async () => {
    plataforma.v = 'web';
    await montar();
    await act(async () => {
      fireEvent.click(screen.getByRole('combobox'));
    });
    expect(screen.getByRole('menu')).toBeTruthy();
  });
});

describe('MgSelect', () => {
  const montar = async () => {
    const { MgSelect } = await import('@/components/cadastro/base1/MgSelect');
    const onChange = vi.fn();
    render(<MgSelect value="" onChange={onChange} options={opcoes} ariaLabel="Tipo" />);
    return onChange;
  };

  it('iOS: lista curta abre PELA METADE (D-PROD-501), nunca na folha de ações, e a escolha grava', async () => {
    plataforma.v = 'ios';
    const onChange = await montar();
    await act(async () => {
      fireEvent.click(screen.getByRole('combobox'));
    });
    expect(document.querySelector('.mk-sheet')?.getAttribute('data-detent')).toBe('medium');
    fireEvent.click(screen.getByRole('option', { name: 'Alfa' }));
    expect(onChange).toHaveBeenCalledWith('a');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('web: o painel próprio abre', async () => {
    plataforma.v = 'web';
    await montar();
    await act(async () => {
      fireEvent.click(screen.getByRole('combobox'));
    });
    expect(screen.getAllByRole('option').length).toBeGreaterThan(0);
  });
});

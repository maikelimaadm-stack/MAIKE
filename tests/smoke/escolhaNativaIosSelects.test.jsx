/**
 * Selects (B1Select, MgSelect) no celular e a folha de ações nativa do iPhone.
 *
 * D-PROD-494: campo de escolha NUNCA abre a folha de ações (a folhinha no meio da tela), nem com poucas opções.
 * A lista abre inteira: no app do iPhone, a lista do sistema (`listaDoSistemaD485.test.jsx`); sem ela, a folha da
 * página na altura grande. A folha de ações segue só nos menus de ação que ainda a usam (`abrirEscolhaNativaIos`).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import React from 'react';

const plataforma = { v: 'web' };
const showActions = vi.hoisted(() => vi.fn());
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => plataforma.v, isNativePlatform: () => plataforma.v !== 'web' } }));
vi.mock('@capacitor/action-sheet', () => ({
  ActionSheet: { showActions },
  ActionSheetButtonStyle: { Default: 'DEFAULT', Destructive: 'DESTRUCTIVE', Cancel: 'CANCEL' },
}));

const opcoes = [
  { value: 'a', label: 'Alfa' },
  { value: 'b', label: 'Beta' },
];

beforeEach(() => {
  cleanup();
  showActions.mockReset();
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

  it('iOS: lista curta abre INTEIRA, nunca na folha de ações, e a escolha grava (D-PROD-494)', async () => {
    plataforma.v = 'ios';
    showActions.mockResolvedValue({ index: 1 });
    const onChange = await montar();
    await act(async () => {
      fireEvent.click(screen.getByRole('combobox'));
    });
    expect(showActions).not.toHaveBeenCalled();
    expect(document.querySelector('.mk-sheet')?.getAttribute('data-detent')).toBe('large');
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Alfa', 'Beta']);
    fireEvent.click(screen.getByRole('option', { name: 'Beta' }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ target: { value: 'b' } }));
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('iOS: fechar sem escolher não muda nada', async () => {
    plataforma.v = 'ios';
    const onChange = await montar();
    await act(async () => {
      fireEvent.click(screen.getByRole('combobox'));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('iOS: desabilitado não abre lista nenhuma', async () => {
    plataforma.v = 'ios';
    await montar({ disabled: true });
    await act(async () => {
      fireEvent.click(screen.getByRole('combobox'));
    });
    expect(showActions).not.toHaveBeenCalled();
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('web: o painel próprio abre, sem folha nativa', async () => {
    plataforma.v = 'web';
    await montar();
    await act(async () => {
      fireEvent.click(screen.getByRole('combobox'));
    });
    expect(showActions).not.toHaveBeenCalled();
    expect(screen.getByRole('listbox')).toBeTruthy();
  });
});

describe('MgSelect', () => {
  const montar = async () => {
    const { MgSelect } = await import('@/components/cadastro/base1/MgSelect');
    const onChange = vi.fn();
    render(<MgSelect value="" onChange={onChange} options={opcoes} ariaLabel="Tipo" />);
    return onChange;
  };

  it('iOS: lista curta abre INTEIRA, nunca na folha de ações, e a escolha grava (D-PROD-494)', async () => {
    plataforma.v = 'ios';
    showActions.mockResolvedValue({ index: 0 });
    const onChange = await montar();
    await act(async () => {
      fireEvent.click(screen.getByRole('combobox'));
    });
    expect(showActions).not.toHaveBeenCalled();
    expect(document.querySelector('.mk-sheet')?.getAttribute('data-detent')).toBe('large');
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
    expect(showActions).not.toHaveBeenCalled();
    expect(screen.getAllByRole('option').length).toBeGreaterThan(0);
  });
});

describe('abrirEscolhaNativaIos (filtros rápidos e Ordenar, D-PROD-461)', () => {
  const pedir = async (extra = {}) => {
    const { abrirEscolhaNativaIos } = await import('@/lib/nativo/useEscolhaNativaIos');
    const onEscolher = vi.fn();
    let abriu = false;
    await act(async () => {
      abriu = abrirEscolhaNativaIos({ titulo: 'Situação', opcoes: [{ valor: 'a', rotulo: 'Ativos' }, { valor: 'i', rotulo: 'Inativos' }], onEscolher, ...extra });
    });
    return { abriu, onEscolher };
  };

  it('iOS: abre a lista do sistema e aplica a escolha', async () => {
    plataforma.v = 'ios';
    showActions.mockResolvedValue({ index: 1 });
    const { abriu, onEscolher } = await pedir();
    expect(abriu).toBe(true);
    expect(showActions.mock.calls[0][0].title).toBe('Situação');
    expect(onEscolher).toHaveBeenCalledWith('i');
  });

  it('iOS: cancelar não aplica nada', async () => {
    plataforma.v = 'ios';
    showActions.mockResolvedValue({ index: 2 });
    const { abriu, onEscolher } = await pedir();
    expect(abriu).toBe(true);
    expect(onEscolher).not.toHaveBeenCalled();
  });

  it('site e Android: não abre (a janela própria segue)', async () => {
    for (const p of ['web', 'android']) {
      plataforma.v = p;
      const { abriu } = await pedir();
      expect(abriu).toBe(false);
    }
    expect(showActions).not.toHaveBeenCalled();
  });

  it('lista acima do máximo ou desabilitada: não abre', async () => {
    plataforma.v = 'ios';
    expect((await pedir({ max: 1 })).abriu).toBe(false);
    expect((await pedir({ disabled: true })).abriu).toBe(false);
    expect(showActions).not.toHaveBeenCalled();
  });
});

/**
 * Folha de ações nativa do iPhone nos selects (B1Select, MgSelect): no iOS o toque abre a folha e aplica o
 * valor; na web o comportamento de sempre (o painel próprio abre).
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

  it('iOS: toque abre a folha nativa e aplica o valor', async () => {
    plataforma.v = 'ios';
    showActions.mockResolvedValue({ index: 1 });
    const onChange = await montar();
    await act(async () => {
      fireEvent.click(screen.getByRole('combobox'));
    });
    expect(showActions).toHaveBeenCalledTimes(1);
    expect(showActions.mock.calls[0][0].title).toBe('Campo');
    expect(showActions.mock.calls[0][0].options.map((o) => o.title)).toEqual(['Alfa', 'Beta', 'Cancelar']);
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ target: { value: 'b' } }));
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('iOS: cancelar não muda nada', async () => {
    plataforma.v = 'ios';
    showActions.mockResolvedValue({ index: 2 });
    const onChange = await montar();
    await act(async () => {
      fireEvent.click(screen.getByRole('combobox'));
    });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('iOS: desabilitado não abre a folha', async () => {
    plataforma.v = 'ios';
    await montar({ disabled: true });
    await act(async () => {
      fireEvent.click(screen.getByRole('combobox'));
    });
    expect(showActions).not.toHaveBeenCalled();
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

  it('iOS: toque abre a folha nativa e aplica o valor', async () => {
    plataforma.v = 'ios';
    showActions.mockResolvedValue({ index: 0 });
    const onChange = await montar();
    await act(async () => {
      fireEvent.click(screen.getByRole('combobox'));
    });
    expect(showActions.mock.calls[0][0].title).toBe('Tipo');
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

/**
 * D-PROD-701 — a tela sob demanda que não veio (o sinal caiu) abre em "Tentar de novo", sem recarregar a página.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { FronteiraDeErroDaTela } from '@/components/common/ErroDaTela';
import { componenteSobDemanda } from '@/lib/paginaSobDemanda.jsx';

vi.mock('@/lib/app/errosDoApp', () => ({ registrarErroDoApp: vi.fn() }));

const comInternet = (/** @type {boolean} */ v) => Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: v });
let erros;
beforeEach(() => {
  erros = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  comInternet(true);
  erros.mockRestore();
});

describe('D-PROD-701 — tela sob demanda e queda de sinal', () => {
  it('TD-01 sem internet dá erro com saída; com a internet de volta, "Tentar de novo" abre a tela', async () => {
    comInternet(false);
    const carregar = vi.fn(async () => {
      if (navigator.onLine === false) throw new TypeError('Failed to fetch dynamically imported module');
      return { default: () => <p>o mapa</p> };
    });
    const Tela = componenteSobDemanda(carregar);
    render(<FronteiraDeErroDaTela><Tela /></FronteiraDeErroDaTela>);
    expect(await screen.findByTestId('erro-da-tela')).toBeInTheDocument();
    expect(carregar).toHaveBeenCalledTimes(1);

    comInternet(true);
    await act(async () => { fireEvent.click(screen.getByTestId('erro-da-tela-tentar')); });
    expect(await screen.findByText('o mapa')).toBeInTheDocument();
    expect(carregar).toHaveBeenCalledTimes(2);
  });
});

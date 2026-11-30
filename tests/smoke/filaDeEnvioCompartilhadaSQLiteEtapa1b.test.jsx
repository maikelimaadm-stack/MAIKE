/**
 * SQLite no app — etapa 1b: a fila de envio na tela é UMA leitura para todos.
 *
 * O hook `useFilaDeEnvio` fica montado em vários lugares (menu, botão, aviso, janela). No TESTE 42 cada evento da fila
 * fazia cada um ler a fila inteira (com as fotos) e redesenhar mesmo sem mudança.
 *
 *  FC-01 quatro montados + vários eventos seguidos = UMA leitura (depois da espera); todos veem o mesmo resultado
 *  FC-02 leitura com o mesmo resultado não redesenha ninguém; resultado novo redesenha
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, cleanup } from '@testing-library/react';

const lerFilaDeEnvio = vi.fn();
vi.mock('@/services/sincronizacaoService', () => ({
  lerFilaDeEnvio: (...a) => lerFilaDeEnvio(...a),
  eventosDaFilaDeEnvio: () => ['maike:fila-de-envio', 'maike:fila-antiga', 'maike:fotos-de-tarefa'],
}));

const { useFilaDeEnvio, reiniciarFilaDeEnvioDeTeste, ESPERA_DA_FILA_MS } = await import('@/hooks/useFilaDeEnvio');

const desenhos = /** @type {Record<string, number>} */ ({});

function Contador({ nome }) {
  const fila = useFilaDeEnvio();
  desenhos[nome] = (desenhos[nome] ?? 0) + 1;
  return <span data-testid={nome}>{fila.carregado ? fila.aguardando : '-'}</span>;
}

const resultado = (aguardando) => ({ aguardando, atencao: 0, enviando: false, itens: [], outrosAguardando: 0 });
const passar = (ms) => act(async () => {
  await vi.advanceTimersByTimeAsync(ms);
});

beforeEach(() => {
  reiniciarFilaDeEnvioDeTeste();
  lerFilaDeEnvio.mockReset();
  for (const k of Object.keys(desenhos)) delete desenhos[k];
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const NOMES = ['menu', 'botao', 'aviso', 'janela'];

describe('etapa 1b — fila de envio compartilhada na tela', () => {
  it('FC-01 quatro montados e vários eventos seguidos: uma leitura só, o mesmo número para todos', async () => {
    lerFilaDeEnvio.mockResolvedValue(resultado(1));
    render(<>{NOMES.map((n) => <Contador key={n} nome={n} />)}</>);
    await passar(0);
    expect(lerFilaDeEnvio).toHaveBeenCalledTimes(1);
    expect(NOMES.map((n) => screen.getByTestId(n).textContent)).toEqual(['1', '1', '1', '1']);

    lerFilaDeEnvio.mockResolvedValue(resultado(2));
    act(() => {
      window.dispatchEvent(new CustomEvent('maike:fila-de-envio'));
      window.dispatchEvent(new CustomEvent('maike:fotos-de-tarefa'));
      window.dispatchEvent(new Event('online'));
      window.dispatchEvent(new CustomEvent('maike:fila-de-envio'));
    });
    await passar(ESPERA_DA_FILA_MS - 50);
    expect(lerFilaDeEnvio).toHaveBeenCalledTimes(1); // ainda esperando juntar os eventos
    await passar(100);
    expect(lerFilaDeEnvio).toHaveBeenCalledTimes(2);
    expect(NOMES.map((n) => screen.getByTestId(n).textContent)).toEqual(['2', '2', '2', '2']);
  });

  it('FC-02 o mesmo resultado não redesenha; resultado novo redesenha', async () => {
    lerFilaDeEnvio.mockResolvedValue(resultado(3));
    render(<>{NOMES.map((n) => <Contador key={n} nome={n} />)}</>);
    await passar(0);
    const antes = { ...desenhos };

    act(() => window.dispatchEvent(new CustomEvent('maike:fila-de-envio')));
    await passar(ESPERA_DA_FILA_MS + 10);
    expect(lerFilaDeEnvio).toHaveBeenCalledTimes(2);
    expect(desenhos).toEqual(antes);

    lerFilaDeEnvio.mockResolvedValue(resultado(4));
    act(() => window.dispatchEvent(new CustomEvent('maike:fila-antiga')));
    await passar(ESPERA_DA_FILA_MS + 10);
    expect(NOMES.every((n) => desenhos[n] === antes[n] + 1)).toBe(true);
    expect(screen.getByTestId('janela').textContent).toBe('4');
  });
});

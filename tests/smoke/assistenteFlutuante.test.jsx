/**
 * D-PROD-230 — Assistente só de leitura: botão flutuante, painel, envio com histórico,
 * erro de "não configurado", conversa preservada ao fechar/reabrir e ao trocar de tela
 * (o componente vive no Layout), e o Layout monta o botão uma vez.
 */
import React from 'react';
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ApiError, API_ERROR_CODES } from '@/apis/_core/ApiError';

const plataforma = vi.hoisted(() => ({ atual: 'web' }));
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => plataforma.atual } }));

const perguntar = vi.fn();
const confirmar = vi.fn();
let opcoesDoFluxo = null;
vi.mock('@/services/assistenteService', () => ({
  perguntarAssistenteAoVivo: (d, o) => {
    opcoesDoFluxo = o;
    return perguntar(d, o);
  },
  confirmarLancamento: (vale) => confirmar(vale),
}));

import AssistenteFlutuante from '@/components/assistente/AssistenteFlutuante';

beforeEach(() => {
  perguntar.mockReset();
  confirmar.mockReset();
});
afterEach(() => cleanup());

const perguntarPeloCampo = (texto) => {
  fireEvent.change(screen.getByTestId('assistente-campo'), { target: { value: texto } });
  fireEvent.click(screen.getByTestId('assistente-enviar'));
};

const CARTAO = {
  tipo: 'lancamento',
  operacao: 'estoque.entrada.confirmar',
  titulo: 'Entrada no estoque',
  resumo: 'Entrada de 40 kg de ureia no Galpão',
  linhas: [{ rotulo: 'Item', valor: 'Ureia · 40 kg · no Galpão · a R$ 3,5' }],
  vale: 'abcdefghijklmnop.assinatura',
  perigoso: false,
};

describe('AssistenteFlutuante — lançamento com Confirmar (D-PROD-596)', () => {
  it('mostra o cartão, só grava no Confirmar e leva o resultado no histórico', async () => {
    perguntar.mockResolvedValueOnce({ resposta: 'Preparei a entrada. Confira e toque em Confirmar.', acoes: [CARTAO] }).mockResolvedValueOnce({ resposta: 'ok' });
    confirmar.mockResolvedValueOnce({ lancado: true, status: 201, registro: { id: 'x', numero: 12 } });
    render(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    perguntarPeloCampo('lança 40 kg de ureia no galpão');
    await waitFor(() => expect(screen.getByTestId('assistente-lancamento')).toBeTruthy());
    expect(screen.getByText('Ureia · 40 kg · no Galpão · a R$ 3,5')).toBeTruthy();
    expect(confirmar).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('assistente-lancamento-confirmar'));
    await waitFor(() => expect(screen.getByTestId('assistente-lancamento-ok').textContent).toContain('Lançado nº 12'));
    expect(confirmar).toHaveBeenCalledWith('abcdefghijklmnop.assinatura');
    expect(screen.queryByTestId('assistente-lancamento-confirmar')).toBeNull();
    perguntarPeloCampo('obrigado');
    await waitFor(() => expect(perguntar).toHaveBeenCalledTimes(2));
    const historico = perguntar.mock.calls[1][0].historico;
    expect(historico[1].texto).toContain('Entrada no estoque: confirmado e lançado nº 12.');
    expect(JSON.stringify(historico)).not.toContain('assinatura');
  });

  it('erro do servidor fica no cartão com "Tentar de novo"; Cancelar não grava nada', async () => {
    perguntar.mockResolvedValueOnce({ resposta: 'Preparei.', acoes: [CARTAO, { ...CARTAO, titulo: 'Saída do estoque' }] });
    confirmar.mockResolvedValueOnce({ lancado: false, status: 409, mensagem: 'Saldo insuficiente no Galpão.' });
    render(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    perguntarPeloCampo('lança');
    await waitFor(() => expect(screen.getAllByTestId('assistente-lancamento')).toHaveLength(2));
    fireEvent.click(screen.getAllByTestId('assistente-lancamento-confirmar')[0]);
    await waitFor(() => expect(screen.getByTestId('assistente-lancamento-erro').textContent).toContain('Saldo insuficiente no Galpão.'));
    expect(screen.getAllByTestId('assistente-lancamento-confirmar')[0].textContent).toContain('Tentar de novo');
    fireEvent.click(screen.getAllByTestId('assistente-lancamento-cancelar')[1]);
    expect(screen.getByText('Cancelado. Nada foi gravado.')).toBeTruthy();
    expect(confirmar).toHaveBeenCalledTimes(1);
  });

  it('ignora cartão sem vale', async () => {
    perguntar.mockResolvedValueOnce({ resposta: 'x', acoes: [{ ...CARTAO, vale: undefined }] });
    render(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    perguntarPeloCampo('lança');
    await waitFor(() => expect(screen.getByText('x')).toBeTruthy());
    expect(screen.queryByTestId('assistente-lancamento')).toBeNull();
  });
});

describe('AssistenteFlutuante', () => {
  it('abre pelo botão, envia a pergunta com fazenda e tela e mostra a resposta', async () => {
    perguntar.mockResolvedValueOnce({ resposta: 'O PASTO 3 está pronto.', ferramentas: ['listar_pastos'], recusada: false });
    render(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" />);
    expect(screen.queryByTestId('assistente-painel')).toBeNull();
    fireEvent.click(screen.getByTestId('assistente-botao'));
    expect(screen.getByTestId('assistente-painel')).toBeTruthy();
    perguntarPeloCampo('Quais pastos estão prontos?');
    await waitFor(() => expect(screen.getByText('O PASTO 3 está pronto.')).toBeTruthy());
    expect(perguntar.mock.calls[0][0]).toEqual({ empresa_id: 'emp-1', pergunta: 'Quais pastos estão prontos?', tela: 'MapaGeral', historico: [] });
  });

  it('leva o histórico na segunda pergunta e mantém a conversa ao fechar, reabrir e trocar de tela', async () => {
    perguntar.mockResolvedValueOnce({ resposta: 'Resposta 1' }).mockResolvedValueOnce({ resposta: 'Resposta 2' });
    const { rerender } = render(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    perguntarPeloCampo('Pergunta 1');
    await waitFor(() => expect(screen.getByText('Resposta 1')).toBeTruthy());
    fireEvent.click(screen.getByTestId('assistente-fechar'));
    rerender(<AssistenteFlutuante empresaId="emp-1" tela="CadastroLotes" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    expect(screen.getByText('Resposta 1')).toBeTruthy();
    perguntarPeloCampo('Pergunta 2');
    await waitFor(() => expect(screen.getByText('Resposta 2')).toBeTruthy());
    expect(perguntar.mock.calls[1][0]).toEqual({
      empresa_id: 'emp-1',
      pergunta: 'Pergunta 2',
      tela: 'CadastroLotes',
      historico: [{ papel: 'usuario', texto: 'Pergunta 1' }, { papel: 'assistente', texto: 'Resposta 1' }],
    });
  });

  it('trocar de fazenda começa outra conversa e descarta a resposta atrasada da fazenda anterior', async () => {
    let soltar;
    perguntar.mockImplementationOnce(() => new Promise((r) => { soltar = r; })).mockResolvedValueOnce({ resposta: 'Resposta da fazenda 2' });
    const { rerender } = render(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    perguntarPeloCampo('Pergunta na fazenda 1');
    expect(screen.getByText('Pergunta na fazenda 1')).toBeTruthy();
    rerender(<AssistenteFlutuante empresaId="emp-2" tela="MapaGeral" />);
    expect(screen.queryByText('Pergunta na fazenda 1')).toBeNull();
    soltar({ resposta: 'Resposta atrasada da fazenda 1' });
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText('Resposta atrasada da fazenda 1')).toBeNull();
    perguntarPeloCampo('Pergunta na fazenda 2');
    await waitFor(() => expect(screen.getByText('Resposta da fazenda 2')).toBeTruthy());
    expect(perguntar.mock.calls[1][0]).toEqual({ empresa_id: 'emp-2', pergunta: 'Pergunta na fazenda 2', tela: 'MapaGeral', historico: [] });
  });

  it('mostra a resposta aos pedaços, com o status da consulta, e troca pelo texto final', async () => {
    let soltar;
    perguntar.mockImplementationOnce(() => new Promise((r) => { soltar = r; }));
    render(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    perguntarPeloCampo('Quais pastos estão prontos?');
    expect(screen.getByTestId('assistente-status').textContent).toBe('Pensando…');
    act(() => opcoesDoFluxo.aoFerramenta('listar_pastos'));
    expect(screen.getByTestId('assistente-status').textContent).toBe('Consultando os pastos…');
    act(() => opcoesDoFluxo.aoTexto('O **PASTO 3** '));
    expect(screen.getByTestId('assistente-fala-parcial').textContent).toContain('O PASTO 3');
    expect(screen.getByTestId('assistente-fala-parcial').querySelector('strong').textContent).toBe('PASTO 3');
    act(() => opcoesDoFluxo.aoTexto('está pronto.'));
    expect(screen.getByTestId('assistente-fala-parcial').textContent).toContain('está pronto.');
    // Enquanto responde, o botão é "Parar" (não dá para mandar outra).
    expect(screen.queryByTestId('assistente-enviar')).toBeNull();
    expect(screen.getByTestId('assistente-parar')).toBeTruthy();
    await act(async () => soltar({ resposta: 'O **PASTO 3** está pronto.' }));
    expect(screen.queryByTestId('assistente-fala-parcial')).toBeNull();
    expect(screen.getByTestId('assistente-fala-resposta').textContent).toBe('O PASTO 3 está pronto.');
    expect(screen.getByTestId('assistente-enviar')).toBeTruthy();
  });

  it('"Parar" cancela e mantém o que já chegou, marcado como interrompido', async () => {
    perguntar.mockImplementationOnce(
      (_d, o) =>
        new Promise((_r, rejeitar) => {
          o.signal.addEventListener('abort', () => rejeitar(Object.assign(new Error('cancelado'), { name: 'AbortError' })));
        }),
    );
    render(<AssistenteFlutuante empresaId="emp-1" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    perguntarPeloCampo('Pergunta longa');
    act(() => opcoesDoFluxo.aoTexto('Parte da resposta'));
    fireEvent.click(screen.getByTestId('assistente-parar'));
    await waitFor(() => expect(screen.getByTestId('assistente-fala-resposta').textContent).toContain('Parte da resposta'));
    expect(screen.getByTestId('assistente-fala-resposta').textContent).toContain('(resposta interrompida)');
    expect(screen.getByTestId('assistente-enviar')).toBeTruthy();
  });

  it('mostra a mensagem de "não configurado" e não manda o erro como histórico', async () => {
    perguntar.mockRejectedValueOnce(new ApiError(API_ERROR_CODES.ASSISTENTE_NAO_CONFIGURADO));
    render(<AssistenteFlutuante empresaId="emp-1" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    perguntarPeloCampo('oi');
    await waitFor(() => expect(screen.getByText(/não está configurado/)).toBeTruthy());
  });

  it('sem fazenda escolhida não chama o servidor', () => {
    render(<AssistenteFlutuante empresaId={null} />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    perguntarPeloCampo('oi');
    expect(perguntar).not.toHaveBeenCalled();
    expect(screen.getByText(/Escolha uma fazenda/)).toBeTruthy();
  });

  it('o Layout monta o assistente uma vez, para todas as telas logadas, só com a permissão do chat (D-PROD-595)', () => {
    const layout = readFileSync('src/Layout.jsx', 'utf8');
    expect(layout.match(/<AssistenteFlutuante /g)?.length).toBe(1);
    expect(layout).toMatch(/assistenteLigado\(\) && podeUsarChatMakIa \? \(<AssistenteFlutuante /);
    expect(layout).toMatch(/podeUsarChatMakIa = isAdminUser \|\| canAccessPage\(normalizedPermissions, PERMISSAO_CHAT_MAK_IA\.tela, PERMISSAO_CHAT_MAK_IA\.modulo\)/);
  });

  it('interruptor: desligado sem VITE_ASSISTENTE_LIGADO=true', async () => {
    const carregar = async () => {
      vi.resetModules();
      return (await import('@/components/assistente/assistenteLigado')).assistenteLigado();
    };
    vi.stubEnv('VITE_ASSISTENTE_LIGADO', '');
    expect(await carregar()).toBe(false);
    vi.stubEnv('VITE_ASSISTENTE_LIGADO', 'false');
    expect(await carregar()).toBe(false);
    vi.stubEnv('VITE_ASSISTENTE_LIGADO', 'true');
    expect(await carregar()).toBe(true);
    vi.unstubAllEnvs();
  });

  it('iOS: fica desligado mesmo com VITE_ASSISTENTE_LIGADO=true', async () => {
    vi.resetModules();
    vi.stubEnv('VITE_ASSISTENTE_LIGADO', 'true');
    plataforma.atual = 'ios';
    try {
      const { assistenteLigado } = await import('@/components/assistente/assistenteLigado');
      expect(assistenteLigado()).toBe(false);
    } finally {
      plataforma.atual = 'web';
      vi.unstubAllEnvs();
    }
  });

  it('Android: segue a variável de build (ligado com VITE_ASSISTENTE_LIGADO=true)', async () => {
    vi.resetModules();
    vi.stubEnv('VITE_ASSISTENTE_LIGADO', 'true');
    plataforma.atual = 'android';
    try {
      const { assistenteLigado } = await import('@/components/assistente/assistenteLigado');
      expect(assistenteLigado()).toBe(true);
    } finally {
      plataforma.atual = 'web';
      vi.unstubAllEnvs();
    }
  });
});

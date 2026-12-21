/**
 * D-PROD-639 — conversa ao vivo (Realtime) no chat: só aparece para quem o servidor libera, conecta pelo servidor
 * (a chave nunca vem para o app), fecha sozinha quando fica parada e fecha no X.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ApiError, API_ERROR_CODES } from '@/apis/_core/ApiError';

vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => 'web', isPluginAvailable: () => false }, registerPlugin: () => ({}) }));

const estado = vi.fn();
const abrir = vi.fn();
const encerrar = vi.fn(() => Promise.resolve({ encerrada: true }));
vi.mock('@/services/assistenteService', () => ({
  perguntarAssistenteAoVivo: vi.fn(),
  confirmarLancamento: vi.fn(),
  cancelarLancamento: vi.fn(() => Promise.resolve({ cancelado: true })),
  listarAvisos: () => new Promise(() => {}),
  carregarConversa: () => new Promise(() => {}),
  vozNaturalDaResposta: () => Promise.reject(new ApiError(API_ERROR_CODES.ASSISTENTE_VOZ_NAO_CONFIGURADA)),
  conversaAoVivoDisponivel: () => estado(),
  abrirConversaAoVivoNaFazenda: (e, s) => abrir(e, s),
  encerrarConversaAoVivoNoServidor: (id, motivo) => encerrar(id, motivo),
}));

import AssistenteFlutuante from '@/components/assistente/AssistenteFlutuante';

let canal;
let pcAtual;
let parouMic;
class PcFalso {
  constructor() {
    this.connectionState = 'new';
    this.fechada = false;
  }
  addTrack() {}
  createDataChannel() {
    canal = { onmessage: null, readyState: 'open', send: vi.fn() };
    pcAtual = this;
    return canal;
  }
  async createOffer() {
    return { type: 'offer', sdp: 'v=0 oferta' };
  }
  async setLocalDescription() {}
  async setRemoteDescription(d) {
    this.remota = d;
  }
  close() {
    this.fechada = true;
  }
}

beforeEach(() => {
  estado.mockReset();
  abrir.mockReset();
  encerrar.mockClear();
  parouMic = vi.fn();
  window.RTCPeerConnection = /** @type {any} */ (PcFalso);
  // o jsdom não toca áudio
  window.HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve());
  Object.defineProperty(globalThis.navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: parouMic }] })) },
  });
  // reconhecimento de fala do navegador, para o botão de conversa aparecer
  window.SpeechRecognition = /** @type {any} */ (function SR() {});
  window.speechSynthesis = /** @type {any} */ ({ speak: vi.fn(), cancel: vi.fn(), getVoices: () => [] });
  window.SpeechSynthesisUtterance = /** @type {any} */ (function U() {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('D-PROD-639 — conversa ao vivo', () => {
  it('conecta pelo servidor, mostra "Pode falar" e o X encerra (microfone solto e sessão encerrada)', async () => {
    estado.mockResolvedValue({ disponivel: true, limite_min: 5, parada_seg: 30 });
    abrir.mockResolvedValue({ sessao_id: 's1', sdp: 'v=0 resposta', expira_em: new Date(Date.now() + 300_000).toISOString(), modelo: 'gpt-realtime-mini', limite_min: 5 });
    render(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    await waitFor(() => expect(estado).toHaveBeenCalled());
    fireEvent.click(await screen.findByTestId('assistente-conversar'));
    await waitFor(() => expect(screen.getByTestId('assistente-ao-vivo-estado').textContent).toBe('Pode falar'));
    expect(abrir).toHaveBeenCalledWith('emp-1', 'v=0 oferta');
    act(() => canal.onmessage({ data: JSON.stringify({ type: 'output_audio_buffer.started' }) }));
    expect(screen.getByTestId('assistente-ao-vivo-estado').textContent).toContain('Falando');
    fireEvent.click(screen.getByTestId('assistente-ao-vivo-sair'));
    expect(encerrar).toHaveBeenCalledWith('s1', 'x');
    expect(parouMic).toHaveBeenCalled();
    expect(screen.queryByTestId('assistente-ao-vivo')).toBeNull();
  });

  it('fecha sozinha quando ninguém fala pelo tempo de parada', async () => {
    estado.mockResolvedValue({ disponivel: true, limite_min: 5, parada_seg: 10 });
    abrir.mockResolvedValue({ sessao_id: 's2', sdp: 'v=0 resposta', expira_em: new Date(Date.now() + 300_000).toISOString(), modelo: 'gpt-realtime-mini', limite_min: 5 });
    render(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    fireEvent.click(await screen.findByTestId('assistente-conversar'));
    await waitFor(() => expect(screen.getByTestId('assistente-ao-vivo')).toBeTruthy());
    const real = Date.now();
    const agora = vi.spyOn(Date, 'now').mockImplementation(() => real + 12_000);
    await waitFor(() => expect(encerrar).toHaveBeenCalledWith('s2', 'parada'), { timeout: 2500 });
    agora.mockRestore();
    expect(screen.getByTestId('assistente-ao-vivo-aviso').textContent).toContain('ficou parada');
  });

  it('D-PROD-640: dois toques seguidos abrem uma sessão só; ela cumprimenta; "disconnected" passageiro não fecha', async () => {
    estado.mockResolvedValue({ disponivel: true, limite_min: 5, parada_seg: 30 });
    let soltar;
    abrir.mockImplementation(() => new Promise((r) => { soltar = r; }));
    render(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    const botao = await screen.findByTestId('assistente-conversar');
    fireEvent.click(botao);
    fireEvent.click(botao);
    await waitFor(() => expect(abrir).toHaveBeenCalledTimes(1));
    await act(async () => soltar({ sessao_id: 's3', sdp: 'v=0 resposta', expira_em: new Date(Date.now() + 300_000).toISOString(), modelo: 'gpt-realtime-mini', limite_min: 5 }));
    await waitFor(() => expect(screen.getByTestId('assistente-ao-vivo-estado').textContent).toBe('Pode falar'));
    expect(abrir).toHaveBeenCalledTimes(1);
    expect(JSON.parse(canal.send.mock.calls[0][0]).type).toBe('response.create');
    pcAtual.connectionState = 'disconnected';
    act(() => pcAtual.onconnectionstatechange());
    expect(encerrar).not.toHaveBeenCalled();
    expect(screen.getByTestId('assistente-ao-vivo')).toBeTruthy();
  });

  it('fora do piloto o botão segue na conversa em turnos (servidor não é chamado para abrir)', async () => {
    estado.mockResolvedValue({ disponivel: false, limite_min: 5, parada_seg: 30 });
    render(<AssistenteFlutuante empresaId="emp-1" tela="MapaGeral" />);
    fireEvent.click(screen.getByTestId('assistente-botao'));
    await waitFor(() => expect(estado).toHaveBeenCalled());
    const botao = screen.queryByTestId('assistente-conversar');
    if (botao) fireEvent.click(botao);
    expect(abrir).not.toHaveBeenCalled();
    expect(screen.queryByTestId('assistente-ao-vivo')).toBeNull();
  });
});

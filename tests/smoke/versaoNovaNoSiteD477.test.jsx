/**
 * D-PROD-477 — o site percebe que saiu versão nova e avisa, com "Atualizar agora".
 *
 * A janela do site confere `/app-versao.json` (sem cache) contra a versão que carregou ao abrir. Versão igual:
 * nada. Versão diferente: o aviso. Sem internet: nada, sem erro. "Atualizar agora" recarrega; nunca sozinho.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, fireEvent, cleanup } from '@testing-library/react';
import { readFileSync } from 'node:fs';

const toastCustom = vi.fn();
const toastDismiss = vi.fn();
vi.mock('sonner', () => ({ toast: { custom: (...a) => toastCustom(...a), dismiss: (...a) => toastDismiss(...a) } }));

const fila = { esperando: false, sincronizar: vi.fn(async () => {}) };
vi.mock('@/lib/offline/sincronizacao/gatilhosDeSincronizacao', () => ({
  temAlgoEsperando: async () => fila.esperando,
  sincronizarTudo: (...a) => fila.sincronizar(...a),
}));
const confirmacao = { resposta: true, pedidos: /** @type {any[]} */ ([]) };
vi.mock('@/lib/maikeConfirmar', () => ({
  confirmar: async (pedido) => {
    confirmacao.pedidos.push(pedido);
    return confirmacao.resposta;
  },
}));
const notifyWarning = vi.fn();
vi.mock('@/lib/maikeNotify', () => ({ notifyWarning: (...a) => notifyWarning(...a) }));
const aplicar = vi.fn(async () => true);
vi.mock('@/lib/app/atualizacaoAutomatica', () => ({
  EVENTO_VERSAO_BAIXADA: 'maike:versao-baixada',
  EVENTO_APP_ATUALIZADO: 'maike:app-atualizado',
  aplicarVersaoBaixada: () => aplicar(),
  pegarAvisoDeAtualizacao: () => null,
  versaoBaixadaEsperando: () => null,
}));

/** O servidor: a versão publicada agora (ou sem resposta). */
const servidor = { versao: /** @type {string|null} */ ('v1'), leituras: 0 };
const internet = { ligada: true };

const prepararServidor = () =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, opcoes) => {
      if (url !== '/app-versao.json') return { ok: false };
      servidor.leituras += 1;
      expect(opcoes).toMatchObject({ cache: 'no-store' });
      if (!internet.ligada) throw new TypeError('Failed to fetch');
      if (servidor.versao === null) return { ok: false };
      return { ok: true, json: async () => ({ versao: servidor.versao, nativoMinimo: 5 }) };
    })
  );

/** A janela do site recém-aberta, já com a versão dela lida. */
const abrirJanela = async () => {
  vi.resetModules();
  const modulo = await import('@/lib/app/versaoDoSite');
  desligar.push(modulo.iniciarConferenciaDeVersaoDoSite());
  await vi.advanceTimersByTimeAsync(0);
  return modulo;
};
/** Cada teste abre a sua janela: a anterior é desligada no fim. @type {Array<() => void>} */
const desligar = [];
const voltarParaAJanela = async () => {
  await vi.advanceTimersByTimeAsync(61_000);
  window.dispatchEvent(new Event('focus'));
  await vi.advanceTimersByTimeAsync(0);
};

/** @type {string[]} */
let avisos = [];
const ouvir = (/** @type {any} */ e) => avisos.push(e.detail.versao);

beforeEach(() => {
  vi.useFakeTimers();
  servidor.versao = 'v1';
  servidor.leituras = 0;
  internet.ligada = true;
  fila.esperando = false;
  fila.sincronizar.mockClear();
  confirmacao.resposta = true;
  confirmacao.pedidos = [];
  avisos = [];
  toastCustom.mockClear();
  toastDismiss.mockClear();
  notifyWarning.mockClear();
  aplicar.mockClear();
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => internet.ligada });
  prepararServidor();
  window.addEventListener('maike:versao-nova-no-site', ouvir);
});
afterEach(() => {
  window.removeEventListener('maike:versao-nova-no-site', ouvir);
  desligar.splice(0).forEach((fn) => fn());
  cleanup();
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('D-PROD-477 — a janela do site confere a versão publicada', () => {
  it('SV-01 versão igual: não avisa', async () => {
    const { versaoNovaDoSite } = await abrirJanela();
    await voltarParaAJanela();
    expect(servidor.leituras).toBe(2);
    expect(avisos).toEqual([]);
    expect(versaoNovaDoSite()).toBeNull();
  });

  it('SV-02 versão diferente ao voltar para a janela: avisa, e não lê o servidor de novo depois', async () => {
    const { versaoNovaDoSite } = await abrirJanela();
    servidor.versao = 'v2';
    await voltarParaAJanela();
    expect(avisos).toEqual(['v2']);
    expect(versaoNovaDoSite()).toBe('v2');
    // de volta outra vez: só lembra (quem mostra decide se repete), sem outra leitura
    await voltarParaAJanela();
    expect(servidor.leituras).toBe(2);
    expect(avisos).toEqual(['v2', 'v2']);
  });

  it('SV-03 de tempos em tempos, com a janela à vista, também percebe', async () => {
    await abrirJanela();
    servidor.versao = 'v2';
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(avisos).toEqual(['v2']);
  });

  it('SV-04 voltar várias vezes em seguida lê no máximo uma vez por minuto', async () => {
    await abrirJanela();
    for (let i = 0; i < 5; i += 1) window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(0);
    expect(servidor.leituras).toBe(1);
  });

  it('SV-05 sem internet: não lê, não avisa e não acusa erro', async () => {
    const { conferirVersaoDoSite } = await abrirJanela();
    servidor.versao = 'v2';
    internet.ligada = false;
    await voltarParaAJanela();
    expect(servidor.leituras).toBe(1);
    expect(await conferirVersaoDoSite({ agora: true })).toBe('sem-internet');
    expect(avisos).toEqual([]);
    // a internet volta: aí percebe
    internet.ligada = true;
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(avisos).toEqual(['v2']);
  });

  it('SV-06 o servidor não responde (rede caiu no meio, arquivo fora do ar): nada, sem erro', async () => {
    const { conferirVersaoDoSite } = await abrirJanela();
    servidor.versao = null;
    expect(await conferirVersaoDoSite({ agora: true })).toBe('sem-resposta');
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await conferirVersaoDoSite({ agora: true })).toBe('sem-resposta');
    expect(avisos).toEqual([]);
  });

  it('SV-07 abriu sem resposta: a primeira leitura que responde vira a versão da janela (não é aviso)', async () => {
    servidor.versao = null;
    const { conferirVersaoDoSite } = await abrirJanela();
    servidor.versao = 'v1';
    expect(await conferirVersaoDoSite({ agora: true })).toBe('igual');
    servidor.versao = 'v2';
    expect(await conferirVersaoDoSite({ agora: true })).toBe('nova');
    expect(avisos).toEqual(['v2']);
  });

  it('SV-08 um arquivo da tela não veio do servidor: confere na hora, sem esperar o minuto', async () => {
    await abrirJanela();
    servidor.versao = 'v2';
    const { avisarArquivoNaoVeio } = await import('@/lib/app/arquivoNaoVeio');
    avisarArquivoNaoVeio();
    await vi.advanceTimersByTimeAsync(0);
    expect(avisos).toEqual(['v2']);
  });

  it('SV-09 no app (ninguém liga a conferência): não lê nem avisa', async () => {
    vi.resetModules();
    const { conferirVersaoDoSite } = await import('@/lib/app/versaoDoSite');
    const { avisarArquivoNaoVeio } = await import('@/lib/app/arquivoNaoVeio');
    avisarArquivoNaoVeio();
    window.dispatchEvent(new Event('focus'));
    expect(await conferirVersaoDoSite({ agora: true })).toBe('desligada');
    expect(servidor.leituras).toBe(0);
    expect(avisos).toEqual([]);
  });

  it('SV-10 só o site liga: o main.jsx liga fora do app, e o build do site publica o app-versao.json', () => {
    expect(readFileSync('src/main.jsx', 'utf8')).toMatch(/if \(!isAppNativo\(\)\) iniciarConferenciaDeVersaoDoSite\(\)/);
    const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));
    expect(vercel.buildCommand).toMatch(/npm run build && node scripts\/app\/versao-do-pacote\.mjs dist && npm run app:pacote/);
    expect(vercel.headers).toContainEqual({ source: '/app-versao.json', headers: [{ key: 'Cache-Control', value: 'no-store' }] });
  });
});

describe('D-PROD-477 — "Atualizar agora"', () => {
  const digitar = (atributos = {}) => {
    const campo = document.createElement('input');
    Object.entries(atributos).forEach(([k, v]) => campo.setAttribute(k, v));
    document.body.appendChild(campo);
    fireEvent.input(campo, { target: { value: 'Pasto 12' } });
    return campo;
  };
  const carregar = async () => {
    vi.resetModules();
    const { ligarCamposMexidos, temCampoMexido } = await import('@/lib/app/camposMexidos');
    ligarCamposMexidos();
    const { atualizarSiteAgora } = await import('@/lib/app/atualizarSiteAgora');
    return { atualizarSiteAgora, temCampoMexido };
  };

  it('AA-01 recarrega a página', async () => {
    const { atualizarSiteAgora } = await carregar();
    const recarregar = vi.fn();
    expect(await atualizarSiteAgora({ recarregar })).toBe('recarregou');
    expect(recarregar).toHaveBeenCalledTimes(1);
    expect(confirmacao.pedidos).toEqual([]);
  });

  it('AA-02 sem internet: não recarrega (a página não abriria de novo) e explica', async () => {
    const { atualizarSiteAgora } = await carregar();
    internet.ligada = false;
    fila.esperando = true;
    const recarregar = vi.fn();
    expect(await atualizarSiteAgora({ recarregar })).toBe('sem-internet');
    expect(recarregar).not.toHaveBeenCalled();
    expect(notifyWarning).toHaveBeenCalledTimes(1);
  });

  it('AA-03 algo digitado e não salvo: pergunta antes; "Voltar" não recarrega', async () => {
    const { atualizarSiteAgora } = await carregar();
    digitar();
    confirmacao.resposta = false;
    const recarregar = vi.fn();
    expect(await atualizarSiteAgora({ recarregar })).toBe('desistiu');
    expect(recarregar).not.toHaveBeenCalled();
    expect(confirmacao.pedidos[0]).toMatchObject({ titulo: 'Há dados não salvos', textoConfirmar: 'Atualizar assim mesmo' });
    confirmacao.resposta = true;
    expect(await atualizarSiteAgora({ recarregar })).toBe('recarregou');
    expect(recarregar).toHaveBeenCalledTimes(1);
  });

  it('AA-04 formulário salvo ou fechado (o campo saiu da tela), campo vazio e campo de busca não contam', async () => {
    const { atualizarSiteAgora, temCampoMexido } = await carregar();
    const campo = digitar();
    expect(temCampoMexido()).toBe(true);
    campo.remove();
    expect(temCampoMexido()).toBe(false);
    const apagado = digitar();
    fireEvent.input(apagado, { target: { value: '' } });
    digitar({ placeholder: 'Pesquisar pasto…' });
    digitar({ type: 'search' });
    expect(temCampoMexido()).toBe(false);
    const recarregar = vi.fn();
    expect(await atualizarSiteAgora({ recarregar })).toBe('recarregou');
    expect(confirmacao.pedidos).toEqual([]);
  });

  it('AA-05 com itens na fila e internet: envia antes de recarregar', async () => {
    const { atualizarSiteAgora } = await carregar();
    fila.esperando = true;
    const ordem = [];
    fila.sincronizar.mockImplementation(async () => {
      ordem.push('enviou');
    });
    await atualizarSiteAgora({ recarregar: () => ordem.push('recarregou') });
    expect(ordem).toEqual(['enviou', 'recarregou']);
    expect(fila.sincronizar).toHaveBeenCalledWith({ jaEmVoltaDaRede: true });
  });
});

describe('D-PROD-477 — o aviso na tela', () => {
  const montar = async () => {
    vi.resetModules();
    const atualizarSiteAgora = vi.fn(async () => 'recarregou');
    vi.doMock('@/lib/app/atualizarSiteAgora', () => ({ atualizarSiteAgora }));
    const { default: AvisoDeVersao } = await import('@/components/offline/AvisoDeVersao');
    render(<AvisoDeVersao />);
    return { atualizarSiteAgora };
  };
  const avisarVersaoNova = () => act(() => window.dispatchEvent(new CustomEvent('maike:versao-nova-no-site', { detail: { versao: 'v2' } })));
  afterEach(() => vi.doUnmock('@/lib/app/atualizarSiteAgora'));

  it('AV-01 versão nova: "Saiu uma versão nova", com "Atualizar agora"; fica na tela e não empilha', async () => {
    const { atualizarSiteAgora } = await montar();
    expect(toastCustom).not.toHaveBeenCalled();
    avisarVersaoNova();
    avisarVersaoNova();
    expect(toastCustom).toHaveBeenCalledTimes(1);
    expect(toastCustom.mock.calls[0][1]).toMatchObject({ id: 'maike-versao-nova-no-site', duration: Infinity });
    const { container, getByTestId } = render(toastCustom.mock.calls[0][0]('t1'));
    expect(container).toHaveTextContent('Saiu uma versão nova');
    expect(getByTestId('aviso-versao-site-atualizar')).toHaveTextContent('Atualizar agora');
    // mostrar o aviso não recarrega nada
    expect(atualizarSiteAgora).not.toHaveBeenCalled();
  });

  it('AV-02 clicar em "Atualizar agora" atualiza', async () => {
    const { atualizarSiteAgora } = await montar();
    avisarVersaoNova();
    const { getByTestId } = render(toastCustom.mock.calls[0][0]('t1'));
    fireEvent.click(getByTestId('aviso-versao-site-atualizar'));
    expect(atualizarSiteAgora).toHaveBeenCalledTimes(1);
  });

  it('AV-03 fechar no X não atualiza; o aviso volta depois de 30 minutos', async () => {
    const { atualizarSiteAgora } = await montar();
    avisarVersaoNova();
    const { getByLabelText } = render(toastCustom.mock.calls[0][0]('t1'));
    fireEvent.click(getByLabelText('Fechar'));
    expect(toastDismiss).toHaveBeenCalledWith('t1');
    expect(atualizarSiteAgora).not.toHaveBeenCalled();
    avisarVersaoNova();
    expect(toastCustom).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(31 * 60_000);
    avisarVersaoNova();
    expect(toastCustom).toHaveBeenCalledTimes(2);
  });

  it('AV-04 a versão nova percebida antes de a tela montar (login, abertura) aparece quando ela monta', async () => {
    vi.resetModules();
    const { iniciarConferenciaDeVersaoDoSite, conferirVersaoDoSite } = await import('@/lib/app/versaoDoSite');
    desligar.push(iniciarConferenciaDeVersaoDoSite());
    await vi.advanceTimersByTimeAsync(0);
    servidor.versao = 'v2';
    await conferirVersaoDoSite({ agora: true });
    const { default: AvisoDeVersao } = await import('@/components/offline/AvisoDeVersao');
    render(<AvisoDeVersao />);
    expect(toastCustom).toHaveBeenCalledTimes(1);
    expect(toastCustom.mock.calls[0][1]).toMatchObject({ id: 'maike-versao-nova-no-site' });
  });

  it('AV-05 no app, o aviso que ele já tem continua um só, e fechar no X não troca a versão', async () => {
    await montar();
    act(() => window.dispatchEvent(new CustomEvent('maike:versao-baixada', { detail: { versao: 'v2', id: 'id-v2' } })));
    expect(toastCustom).toHaveBeenCalledTimes(1);
    expect(toastCustom.mock.calls[0][1]).toMatchObject({ id: 'maike-versao-baixada' });
    const { getByLabelText, getByTestId } = render(toastCustom.mock.calls[0][0]('t1'));
    fireEvent.click(getByLabelText('Fechar'));
    expect(aplicar).not.toHaveBeenCalled();
    fireEvent.click(getByTestId('aviso-versao-atualizar'));
    expect(aplicar).toHaveBeenCalledTimes(1);
  });
});

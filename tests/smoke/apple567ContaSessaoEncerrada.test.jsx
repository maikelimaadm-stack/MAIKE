/**
 * D-PROD-567 (auditoria 07, item 4) — sessão encerrada pelo servidor.
 *  - `nativeHttpClient`: 401 `TENANT_CONTEXT_REQUIRED` numa chamada autenticada comum dispara `sessao-encerrada`;
 *    nunca em `/auth/*`, sem token, com token de etapa, sem rede ou com a sessão já trocada.
 *  - `AuthContext`: ver `apple567ContaSessaoAuth.test.jsx`.
 *  - o login mostra "Sua sessão terminou. Entre de novo." (mesmo aviso da exclusão).
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';

const API = 'https://backend.exemplo.invalido';
const CTX = { operation: 'teste', resource: 'Teste' };
const EVENTO = 'sessao-encerrada';

const respostaDe = (status, corpo) => vi.fn(async () => ({ ok: status < 400, status, text: async () => JSON.stringify(corpo) }));

describe('nativeHttpClient — 401 avisa sessão encerrada', () => {
  let ouvidos = 0;
  const ouvir = () => { ouvidos += 1; };
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('VITE_MAIKE_API_URL', API);
    window.sessionStorage.clear();
    window.localStorage.clear();
    ouvidos = 0;
    window.addEventListener(EVENTO, ouvir);
  });
  afterEach(() => {
    window.removeEventListener(EVENTO, ouvir);
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  const autenticar = async () => {
    const { setNativeToken } = await import('@/lib/auth/nativeTokenStorage');
    setNativeToken('token-da-sessao');
  };

  it('chamada autenticada comum com 401 TENANT_CONTEXT_REQUIRED: avisa uma vez e lança o mesmo erro', async () => {
    vi.stubGlobal('fetch', respostaDe(401, { code: 'TENANT_CONTEXT_REQUIRED' }));
    await autenticar();
    const { nativeRequest } = await import('@/apis/_core/nativeHttpClient.js');
    const erro = await nativeRequest('/lotes', { method: 'POST', body: {}, autenticado: true }, CTX).catch((e) => e);
    expect(erro.code).toBe('TENANT_CONTEXT_REQUIRED');
    expect(ouvidos).toBe(1);
  });

  it('não avisa em /auth/* (entrar, confirmar, renovar, trocar senha)', async () => {
    vi.stubGlobal('fetch', respostaDe(401, { code: 'TENANT_CONTEXT_REQUIRED' }));
    await autenticar();
    const { nativeRequest } = await import('@/apis/_core/nativeHttpClient.js');
    await nativeRequest('/auth/contexto', { autenticado: true }, CTX).catch(() => undefined);
    await nativeRequest('/auth/renovar', { method: 'POST', body: {}, autenticado: true }, CTX).catch(() => undefined);
    await nativeRequest('/auth/login', { method: 'POST', body: {} }, CTX).catch(() => undefined);
    expect(ouvidos).toBe(0);
  });

  it('não avisa sem token, com token de etapa, com outro erro ou sem rede', async () => {
    const { nativeRequest } = await import('@/apis/_core/nativeHttpClient.js');
    vi.stubGlobal('fetch', respostaDe(401, { code: 'TENANT_CONTEXT_REQUIRED' }));
    await nativeRequest('/lotes', { autenticado: true }, CTX).catch(() => undefined);
    await nativeRequest('/x', { method: 'POST', body: {}, tokenDeEtapa: 'etapa' }, CTX).catch(() => undefined);
    await autenticar();
    vi.stubGlobal('fetch', respostaDe(403, { code: 'TENANT_ADMIN_REQUIRED' }));
    await nativeRequest('/lotes', { method: 'POST', body: {}, autenticado: true }, CTX).catch(() => undefined);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('rede caiu'); }));
    await nativeRequest('/lotes', { method: 'POST', body: {}, autenticado: true }, CTX).catch(() => undefined);
    expect(ouvidos).toBe(0);
  });

  it('não avisa quando a sessão já trocou enquanto o pedido viajava', async () => {
    await autenticar();
    const { setNativeToken } = await import('@/lib/auth/nativeTokenStorage');
    vi.stubGlobal('fetch', vi.fn(async () => {
      setNativeToken('token-de-outra-sessao');
      return { ok: false, status: 401, text: async () => JSON.stringify({ code: 'TENANT_CONTEXT_REQUIRED' }) };
    }));
    const { nativeRequest } = await import('@/apis/_core/nativeHttpClient.js');
    await nativeRequest('/lotes', { method: 'POST', body: {}, autenticado: true }, CTX).catch(() => undefined);
    expect(ouvidos).toBe(0);
  });
});

describe('login — mostra o aviso', () => {
  it('"Sua sessão terminou. Entre de novo." aparece no formulário de login', async () => {
    vi.resetModules();
    window.sessionStorage.clear();
    const { guardarAvisoDeSessaoEncerrada } = await import('@/services/contaService');
    guardarAvisoDeSessaoEncerrada();
    const { MemoryRouter } = await import('react-router-dom');
    const { default: NativeLoginForm } = await import('@/components/auth/NativeLoginForm');
    render(<MemoryRouter><NativeLoginForm entrar={vi.fn()} onAutenticado={vi.fn()} /></MemoryRouter>);
    expect(await screen.findByText('Sua sessão terminou. Entre de novo.')).toBeInTheDocument();
  });
});

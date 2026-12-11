/**
 * D-PROD-534 — Minha conta: a troca da própria senha e o "Sair dos outros aparelhos" gravam o token novo DESTE
 * aparelho, mantendo o "Manter conectado" que já valia. Cadeia real `nativeSessionApi → nativeHttpClient`, com
 * `fetch` substituído.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const API = 'https://backend.exemplo.invalido';
const CHAVE = 'maike_native_access_token';

const respostaJson = (status, corpo) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => (corpo === undefined ? '' : JSON.stringify(corpo)),
});
const b64 = (obj) => btoa(JSON.stringify(obj)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const jwt = (marca) => `${b64({ alg: 'HS256' })}.${b64({ exp: Math.floor((Date.now() + 30 * 24 * 3600 * 1000) / 1000), marca })}.assinatura`;
const LOGIN = (token) => ({ token, usuario: { id: 'usr_1', login: 'joao', nome: 'João' }, cliente_id: 'cli_1' });
const CONTEXTO_OK = { cliente_id: 'cli_1', usuario_id: 'usr_1', login: 'joao' };

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API);
  window.sessionStorage.clear();
  window.localStorage.clear();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const entrar = async ({ lembrar, token }) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(respostaJson(200, LOGIN(token))).mockResolvedValueOnce(respostaJson(200, CONTEXTO_OK)));
  const sessao = await import('@/apis/session/nativeSessionApi');
  await sessao.login({ login: 'joao', senha: 's3nh4', lembrar });
  return sessao;
};

describe('D-PROD-534 — token deste aparelho', () => {
  it('alterarSenha: POST /auth/alterar-senha com a atual, a nova duas vezes e o lembrar; grava o token novo', async () => {
    const antigo = jwt('antigo');
    const novo = jwt('novo');
    const { alterarSenha } = await entrar({ lembrar: true, token: antigo });
    const fetchMock = vi.fn().mockResolvedValue(respostaJson(200, { senha_alterada: true, outras_sessoes_encerradas: true, token: novo }));
    vi.stubGlobal('fetch', fetchMock);

    expect(await alterarSenha({ senhaAtual: 'atual-123', novaSenha: 'nova-12345', confirmacao: 'nova-12345' })).toEqual({ tokenTrocado: true });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${API}/api/native/auth/alterar-senha`);
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization ?? init.headers.authorization).toBe(`Bearer ${antigo}`);
    expect(JSON.parse(init.body)).toEqual({ senha_atual: 'atual-123', nova_senha: 'nova-12345', confirmacao_senha: 'nova-12345', lembrar: true });
    expect(window.localStorage.getItem(CHAVE)).toBe(novo);
  });

  it('sairDosOutrosAparelhos: sessão só da aba continua só da aba, com o token novo', async () => {
    const novo = jwt('novo');
    const { sairDosOutrosAparelhos } = await entrar({ lembrar: false, token: jwt('antigo') });
    const fetchMock = vi.fn().mockResolvedValue(respostaJson(200, { outras_sessoes_encerradas: true, token: novo }));
    vi.stubGlobal('fetch', fetchMock);

    expect(await sairDosOutrosAparelhos()).toEqual({ tokenTrocado: true });
    expect(fetchMock.mock.calls[0][0]).toBe(`${API}/api/native/auth/sair-outros-aparelhos`);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ lembrar: false });
    expect(window.sessionStorage.getItem(CHAVE)).toBe(novo);
    expect(window.localStorage.getItem(CHAVE)).toBeNull();
  });

  it('resposta sem token: tokenTrocado false (a tela manda entrar de novo); recusa sobe como erro', async () => {
    const antigo = jwt('antigo');
    const { alterarSenha } = await entrar({ lembrar: true, token: antigo });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respostaJson(200, { senha_alterada: true })));
    expect(await alterarSenha({ senhaAtual: 'a', novaSenha: 'nova-12345', confirmacao: 'nova-12345' })).toEqual({ tokenTrocado: false });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respostaJson(403, { code: 'USUARIO_SENHA_ATUAL_INVALIDA', message: 'senha atual incorreta' })));
    await expect(alterarSenha({ senhaAtual: 'errada', novaSenha: 'nova-12345', confirmacao: 'nova-12345' })).rejects.toMatchObject({ code: 'USUARIO_SENHA_ATUAL_INVALIDA' });
    expect(window.localStorage.getItem(CHAVE)).toBe(antigo);
  });
});

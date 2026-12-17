/**
 * D-PROD-604 — a pergunta leva o que a tela mostrava: tela, filtros do assistente na URL, fuso e instante;
 * registro e seleção só quando a própria tela publicou. Sem fazenda, nada de contexto.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { montarContextoDaTela, publicarContextoDaTela } from '@/domain/assistente/contextoDaTela';

const API = 'https://backend.exemplo.invalido';
const agora = new Date('2026-12-17T12:00:00Z');

describe('contexto da tela (D-PROD-604)', () => {
  afterEach(() => publicarContextoDaTela(null));

  it('tela, filtros da URL, fuso e instante', () => {
    const search = `?af=${encodeURIComponent(JSON.stringify({ setores: ['KM'], peso_min: 300 }))}`;
    expect(montarContextoDaTela({ empresaId: 'emp-1', tela: 'MapaGeral', search, fuso: 'America/Cuiaba', agora })).toEqual({
      empresa_id: 'emp-1', capturado_em: '2026-12-17T12:00:00.000Z', tela: 'MapaGeral', fuso: 'America/Cuiaba', filtros: { setores: ['KM'], peso_min: 300 },
    });
  });

  it('sem fazenda: nada; filtro quebrado na URL: ignorado', () => {
    expect(montarContextoDaTela({ empresaId: '', tela: 'MapaGeral', agora })).toBeNull();
    expect(montarContextoDaTela({ empresaId: 'emp-1', tela: 'MapaGeral', search: '?af=%7Bquebrado', agora }).filtros).toBeUndefined();
  });

  it('registro e seleção só da tela que publicou, com teto e ids válidos', () => {
    publicarContextoDaTela({ tela: 'Estoque', registro: { tipo: 'produto', id: 'p-1' }, selecao: { tipo: 'produto', ids: ['a', 'a', 'b c', ...Array.from({ length: 60 }, (_, i) => `x${i}`)] } });
    const aqui = montarContextoDaTela({ empresaId: 'emp-1', tela: 'Estoque', agora });
    expect(aqui.registro).toEqual({ tipo: 'produto', id: 'p-1' });
    expect(aqui.selecao.ids).toHaveLength(50);
    expect(aqui.selecao.ids[0]).toBe('a');
    expect(montarContextoDaTela({ empresaId: 'emp-1', tela: 'MapaGeral', agora }).registro).toBeUndefined();
  });
});

describe('o serviço manda o contexto junto da pergunta', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('VITE_MAIKE_API_URL', API);
    window.sessionStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('corpo com contexto da mesma fazenda', async () => {
    const { setNativeToken } = await import('@/lib/auth/nativeTokenStorage');
    setNativeToken('jwt.teste');
    const { perguntarAssistente } = await import('@/services/assistenteService');
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => JSON.stringify({ resposta: 'ok', ferramentas: [], recusada: false }) });
    vi.stubGlobal('fetch', fetchMock);
    await perguntarAssistente({ empresa_id: 'emp-1', pergunta: 'oi', tela: 'Estoque' });
    const corpo = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(corpo.contexto.empresa_id).toBe('emp-1');
    expect(corpo.contexto.tela).toBe('Estoque');
    expect(Number.isFinite(Date.parse(corpo.contexto.capturado_em))).toBe(true);
    vi.unstubAllGlobals();
  });
});

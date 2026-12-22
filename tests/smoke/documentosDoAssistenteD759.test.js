/**
 * D-PROD-759 — o arquivo da conversa sem internet fica no aparelho também para quem entrou sem "Manter conectado", e
 * uma pessoa não vê o da outra.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const cofre = vi.hoisted(() => ({ fotos: /** @type {Array<{ chave: string, nome: string, id: number }>} */ ([]) }));
const estado = vi.hoisted(() => vi.fn());
vi.mock('@/components/offline/IndexedDBManager', () => ({
  saveTarefaImageOffline: async (/** @type {string} */ chave, /** @type {File} */ f) => cofre.fotos.push({ chave, nome: f.name, id: cofre.fotos.length + 1 }),
  getTarefaImagesOffline: async (/** @type {string} */ chave) => cofre.fotos.filter((f) => f.chave === chave).map((f) => ({ _imgId: f.id, name: f.nome, type: 'image/jpeg', buffer: new Uint8Array([1]) })),
  deleteTarefaImageOffline: async () => undefined,
}));
vi.mock('@/services/sessionService', () => ({ sessaoNativaGuardada: () => null }));
vi.mock('@/apis/assistente', () => ({ estadoDosDocumentos: estado, enviarDocumentoAoAssistente: vi.fn(), lerDocumentosNoAssistente: vi.fn(), removerDocumentoDoAssistente: vi.fn() }));

import { API_ERROR_CODES, ApiError } from '@/apis/_core/ApiError';
import { definirSessaoDaFila } from '@/lib/offline/sincronizacao/motorDeSincronizacao';
import { guardadosNoAparelho, guardarNoAparelho, podeAnexar } from '@/services/documentosDoAssistenteService';

const foto = () => new File([new Uint8Array([1])], 'nota.jpg', { type: 'image/jpeg' });
const entrar = (/** @type {string} */ usuario) => definirSessaoDaFila({ cliente_id: 'c1', usuario_id: usuario });

beforeEach(() => { cofre.fotos.length = 0; localStorage.clear(); estado.mockReset(); });
afterEach(() => definirSessaoDaFila(null));

describe('D-PROD-759 — arquivos da conversa guardados no aparelho', () => {
  it('guarda com a sessão aberta, sem "Manter conectado", e só para a mesma pessoa e fazenda', async () => {
    entrar('u1');
    expect(await guardarNoAparelho('e1', foto(), 'nota.jpg')).toBe(1);
    expect((await guardadosNoAparelho('e1')).map((g) => g.nome)).toEqual(['nota.jpg']);
    expect(await guardadosNoAparelho('e2')).toEqual([]);
    entrar('u2');
    expect(await guardadosNoAparelho('e1')).toEqual([]);
  });

  it('fora da sessão não guarda nem mostra', async () => {
    expect(await guardarNoAparelho('e1', foto(), 'nota.jpg')).toBeNull();
    expect(await guardadosNoAparelho('e1')).toEqual([]);
  });

  it('sem rede, o clipe continua só para quem o servidor já liberou', async () => {
    entrar('u1');
    estado.mockResolvedValueOnce({ disponivel: true });
    expect(await podeAnexar()).toBe(true);
    estado.mockRejectedValue(new ApiError(API_ERROR_CODES.PROVIDER_UNAVAILABLE));
    expect(await podeAnexar()).toBe(true);
    entrar('u2');
    expect(await podeAnexar()).toBe(false);
  });
});

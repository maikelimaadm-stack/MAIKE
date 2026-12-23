/**
 * D-PROD-701 — a linha dos 30 dias do Início vem numa ida só ao servidor (`GET /rebanho/saldos?datas=`).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const http = vi.hoisted(() => ({ nativeRequest: vi.fn() }));
vi.mock('@/apis/_core/nativeHttpClient', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), nativeRequest: http.nativeRequest }));

import { API_ERROR_CODES, ApiError } from '@/apis/_core/ApiError';
import { consultarSaldosRebanhoPorDatasServidor } from '@/apis/lotes';
import { lerSerieDoRebanho } from '@/services/inicioService';

const HOJE = new Date(2026, 11, 9);
const DATAS = ['2026-11-09', '2026-11-14', '2026-11-19', '2026-11-24', '2026-11-29', '2026-12-04', '2026-12-09'];
const caminhos = () => http.nativeRequest.mock.calls.map(([c]) => new URL(c, 'http://x'));

beforeEach(() => {
  http.nativeRequest.mockReset();
});

describe('D-PROD-701 — série do Início', () => {
  it('SI-01 uma ida só, com as 7 datas na ordem', async () => {
    http.nativeRequest.mockResolvedValue({ totais: DATAS.map((data, i) => ({ data, total: 100 + i })) });
    expect(await lerSerieDoRebanho('emp-1', HOJE)).toEqual(DATAS.map((data, i) => ({ data, total: 100 + i })));
    expect(http.nativeRequest).toHaveBeenCalledTimes(1);
    expect(caminhos()[0].pathname).toBe('/rebanho/saldos');
    expect(caminhos()[0].searchParams.get('empresa_id')).toBe('emp-1');
    expect(caminhos()[0].searchParams.get('datas')).toBe(DATAS.join(','));
    expect(caminhos()[0].searchParams.has('data')).toBe(false);
  });

  it('SI-02 total que não é número fica de fora; zero fica', async () => {
    http.nativeRequest.mockResolvedValue({ totais: [{ data: DATAS[0], total: 0 }, { data: DATAS[1], total: null }, { data: DATAS[2], total: 'x' }, { data: DATAS[3], total: 9 }] });
    expect(await lerSerieDoRebanho('emp-1', HOJE)).toEqual([{ data: DATAS[0], total: 0 }, { data: DATAS[3], total: 9 }]);
  });

  it.each([
    ['recusa o pedido', () => { throw new ApiError(API_ERROR_CODES.OPERATION_FAILED, { operation: 'x', resource: 'x' }); }],
    ['responde sem a lista', () => ({ total: 5 })],
  ])('SI-03 servidor antigo que %s: lê data a data, como antes', async (_nome, aoPedirVarias) => {
    http.nativeRequest.mockImplementation(async (c) => (c.includes('datas=') ? aoPedirVarias() : { total: 7 }));
    expect(await lerSerieDoRebanho('emp-1', HOJE)).toEqual(DATAS.map((data) => ({ data, total: 7 })));
    expect(caminhos().slice(1).map((u) => u.searchParams.get('data'))).toEqual(DATAS);
  });

  it('SI-04 servidor fora do ar: a falha sobe (a tela diz que não leu), sem repetir 7 vezes', async () => {
    http.nativeRequest.mockRejectedValue(new ApiError(API_ERROR_CODES.PROVIDER_UNAVAILABLE, { operation: 'x', resource: 'x' }));
    await expect(lerSerieDoRebanho('emp-1', HOJE)).rejects.toMatchObject({ code: API_ERROR_CODES.PROVIDER_UNAVAILABLE });
    expect(http.nativeRequest).toHaveBeenCalledTimes(1);
  });

  it('SI-04b sem permissão do rebanho: null, numa ida só; data a data com tudo falhando, a falha sobe', async () => {
    http.nativeRequest.mockRejectedValue(new ApiError(API_ERROR_CODES.ACAO_NAO_PERMITIDA, { operation: 'x', resource: 'x' }));
    expect(await lerSerieDoRebanho('emp-1', HOJE)).toBeNull();
    expect(http.nativeRequest).toHaveBeenCalledTimes(1);
    http.nativeRequest.mockRejectedValue(new ApiError(API_ERROR_CODES.OPERATION_FAILED, { operation: 'x', resource: 'x' }));
    await expect(lerSerieDoRebanho('emp-1', HOJE)).rejects.toMatchObject({ code: API_ERROR_CODES.OPERATION_FAILED });
  });

  it('SI-05 pedido fora do contrato (vazio, repetido, mais de 31, data torta) nem sai do aparelho', async () => {
    const trinta = Array.from({ length: 32 }, (_, i) => `2026-0${1 + Math.floor(i / 28)}-${String((i % 28) + 1).padStart(2, '0')}`);
    for (const datas of [[], ['2026-12-01', '2026-12-01'], trinta, ['01/12/2026']]) {
      await expect(consultarSaldosRebanhoPorDatasServidor('emp-1', datas)).rejects.toMatchObject({ code: API_ERROR_CODES.INVALID_ARGUMENT });
    }
    expect(http.nativeRequest).not.toHaveBeenCalled();
  });
});

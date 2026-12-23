/** Um registro guardado atrás de outro que o servidor recusou não sobe sozinho, nem com internet: a tela diz isso, e não "sem internet". */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
const servidor = vi.hoisted(() => ({ registrarManejoRebanho: vi.fn(), registrarBaixaRebanho: vi.fn(), registrarTransferenciaLedger: vi.fn(), registrarIdentificadorRebanho: vi.fn() }));
vi.mock('@/services/loteManejoService', () => servidor);
vi.mock('@/services/suplementacaoService', () => ({ aplicarFechamentoSeAindaAberto: vi.fn() }));
const rede = (v) => Object.defineProperty(window.navigator, 'onLine', { value: v, configurable: true });
let motor; let fila; let svc; let relogio;
beforeEach(async () => {
  vi.resetModules();
  Object.values(servidor).forEach((f) => f.mockReset());
  relogio = Date.parse('2026-12-03T12:00:00Z');
  motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
  fila = (await import('@/lib/offline/sincronizacao/filaDeEnvio')).criarFilaEmMemoria();
  motor.configurarMotorDeSincronizacao({ porta: fila, agora: () => relogio, online: () => navigator.onLine !== false });
  motor.definirSessaoDaFila({ cliente_id: 'cli_A', usuario_id: 'usr_1' });
  svc = await import('@/services/manejoRebanhoService');
});
const baixa = (area, tela) => svc.registrarComandoDoRebanho('baixa', { tipo: 'Morte', empresa_id: 'e1', area_id: area, linhas: [] }, { empresaId: 'e1', tela });
const aviso = (r) => [svc.tomDoGuardadoNoAparelho(r.motivoDaEspera), svc.mensagemDeGuardadoNoAparelho('Morte', r.motivoDaEspera)];
/** Uma baixa no pasto A recusada pelo servidor, em "precisa de atenção". */
const comRecusadaNoPastoA = async () => {
  rede(false);
  await baixa('A');
  rede(true);
  servidor.registrarBaixaRebanho.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'API_OPERATION_FAILED', cause: { code: 'BAIXA_SALDO_INSUFICIENTE' } }));
  await motor.sincronizar();
  expect((await fila.listar())[0].estado).toBe('atencao');
  servidor.registrarBaixaRebanho.mockResolvedValue({});
};

describe('o motivo da espera', () => {
  it('com internet, atrás do recusado do mesmo pasto: pede atenção e não promete subir sozinho', async () => {
    await comRecusadaNoPastoA();
    const r = await baixa('A');
    expect([r.aguardandoEnvio, r.motivoDaEspera]).toEqual([true, 'atencao']);
    const [tom, texto] = aviso(r);
    expect(tom).toBe('warning');
    expect(texto).toMatch(/precisa de atenção: resolva em Sincronização/);
    expect(texto).not.toMatch(/sem internet|sozinho/);
    // Resolvido o recusado, o que esperava sobe.
    await motor.tentarDeNovo((await fila.listar()).find((i) => i.estado === 'atencao').id);
    relogio += 3600_000;
    await motor.sincronizar();
    expect(await motor.situacaoNaFila(r.operationId)).toBe('enviado');
  });

  it('atrás de quem está atrás do recusado: o mesmo motivo; sem internet também', async () => {
    await comRecusadaNoPastoA();
    expect((await baixa('B', { areas: ['A', 'B'] })).motivoDaEspera).toBe('atencao');
    expect((await baixa('B')).motivoDaEspera).toBe('atencao');
    rede(false);
    expect((await baixa('A')).motivoDaEspera).toBe('atencao');
  });

  it('outro pasto não é afetado: com internet vai direto; sem internet, a mensagem de sempre', async () => {
    await comRecusadaNoPastoA();
    expect((await baixa('C')).aguardandoEnvio).toBe(false);
    rede(false);
    const r = await baixa('C');
    expect(r.motivoDaEspera).toBe('sem_internet');
    expect(aviso(r)).toEqual(['info', expect.stringMatching(/sem internet, ficou guardado neste aparelho e sobe sozinho/)]);
  });

  it('com internet, mas sem resposta do servidor: sobe sozinho, sem dizer "sem internet"', async () => {
    rede(true);
    servidor.registrarBaixaRebanho.mockRejectedValue(Object.assign(new Error('rede'), { code: 'API_PROVIDER_UNAVAILABLE' }));
    const r = await baixa('A');
    expect(r.motivoDaEspera).toBe('na_vez');
    expect(aviso(r)[1]).toMatch(/sobe sozinho/);
    expect(aviso(r)[1]).not.toMatch(/sem internet/);
  });
});

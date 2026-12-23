/** A foto de tarefa guardada no aparelho é da conta que a tirou: a outra conta que entra no mesmo celular não a vê, não a envia e não a exclui. */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
const srv = vi.hoisted(() => ({ atualizar: vi.fn(), anexo: vi.fn() }));
vi.mock('@/services/tarefasMapaService', () => ({ atualizarTarefa: (...a) => srv.atualizar(...a), enviarAnexo: (...a) => srv.anexo(...a), registrarFotosQueSubiram: () => {}, criarTarefa: vi.fn() }));
const { setOfflineTenant } = await import('@/lib/offline/offlineTenant');
const idb = await import('@/components/offline/IndexedDBManager');
const fotos = await import('@/services/fotosDeTarefaAguardandoService');
const fila = await import('@/services/sincronizacaoService');
const { ApiError, API_ERROR_CODES } = await import('@/apis/_core/ApiError');

const foto = () => Object.assign(new File([new Uint8Array([1, 2, 3])], 'cerca.jpg', { type: 'image/jpeg' }), { arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer });
const naoEncontrada = () => new ApiError(API_ERROR_CODES.OPERATION_FAILED, { operation: 'x', resource: 'y', cause: { code: 'LANCAMENTO_TAREFA_NOT_FOUND' } });
const daFila = async () => (await fila.lerFilaDeEnvio()).itens.filter((i) => i.origem === 'foto');
beforeEach(async () => {
  for (const f of await idb.getAllPendingTarefaImages()) await idb.deleteTarefaImageOffline(f._imgId);
  srv.atualizar.mockReset().mockResolvedValue({ id: 'tarefa-A' });
  srv.anexo.mockReset().mockResolvedValue({ file_url: 'data:x' });
});

describe('foto com a conta dona', () => {
  it('a outra conta não vê, não envia e não exclui; quando a dona volta, sobe sozinha', async () => {
    setOfflineTenant('conta-A');
    await fotos.guardarFotosDaTarefa('tarefa-A', [foto()]);
    const chave = (await fotos.listarFotosAguardandoEnvio())[0].chave;

    setOfflineTenant('conta-B');
    expect(await fotos.temFotosDeTarefaGuardadas()).toBe(false);
    for (let i = 0; i < 4; i += 1) await fotos.enviarFotosDeTarefasGuardadas();
    await fila.tentarEnviarDeNovo('foto:tarefa-A');
    expect([srv.anexo.mock.calls.length, srv.atualizar.mock.calls.length]).toEqual([0, 0]);
    expect(await daFila()).toEqual([]);
    expect(await fotos.fotosAguardandoDaTarefa('tarefa-A')).toBe(0);
    await fotos.excluirFotoGuardada(chave);
    await fotos.excluirFotosGuardadasDaTarefa('tarefa-A');
    await fila.descartarRegistroNaoEnviado('foto:tarefa-A');

    setOfflineTenant('conta-A');
    expect(await fotos.fotosAguardandoDaTarefa('tarefa-A')).toBe(1);
    expect((await daFila())[0].estado).toBe('aguardando');
    expect((await fotos.enviarFotosDeTarefasGuardadas()).enviadas).toBe(1);
    expect(srv.atualizar).toHaveBeenCalledWith('tarefa-A', expect.objectContaining({ fotos_adicionar: ['data:x'] }));
    expect(await fotos.fotosAguardandoDaTarefa('tarefa-A')).toBe(0);
  });

  it('a conta trocou enquanto a foto subia: a tarefa não é gravada com o login da outra, e a foto fica', async () => {
    setOfflineTenant('conta-A');
    await fotos.guardarFotosDaTarefa('tarefa-A', [foto(), foto()]);
    srv.anexo.mockImplementation(async () => { setOfflineTenant('conta-B'); return { file_url: 'data:x' }; });
    await fotos.enviarFotosDeTarefasGuardadas();
    expect([srv.anexo.mock.calls.length, srv.atualizar.mock.calls.length]).toEqual([1, 0]);
    setOfflineTenant('conta-A');
    const lista = await fotos.listarFotosAguardandoEnvio();
    expect(lista.map((f) => [f.situacao, f.tentativas])).toEqual([['aguardando', 0], ['aguardando', 0]]);
  });
});

describe('foto antiga, sem conta', () => {
  const guardarAntiga = () => idb.saveTarefaImageOffline('tarefa:tarefa-A', foto()); // como a versão anterior guardava

  it('fica retida: não sobe sozinha e pede a pessoa, com o motivo', async () => {
    await guardarAntiga();
    setOfflineTenant('conta-B');
    expect(await fotos.temFotosDeTarefaGuardadas()).toBe(false);
    await fotos.enviarFotosDeTarefasGuardadas();
    expect(srv.anexo).not.toHaveBeenCalled();
    const [item] = await daFila();
    expect([item.estado, item.podeTentar]).toEqual(['atencao', true]);
    expect(item.motivo).toMatch(/sem dizer de qual conta é/);
    expect(item.avisoAoExcluir).toMatch(/podem ser de outra conta/);
  });

  it('liberada na conta errada e recusada pelo servidor: volta a ficar retida, e a dona ainda a envia', async () => {
    await guardarAntiga();
    setOfflineTenant('conta-B');
    srv.atualizar.mockRejectedValueOnce(naoEncontrada());
    await fila.tentarEnviarDeNovo('foto:tarefa-A');
    expect(srv.atualizar).toHaveBeenCalledTimes(1);
    await fotos.enviarFotosDeTarefasGuardadas();
    expect(srv.atualizar).toHaveBeenCalledTimes(1);
    setOfflineTenant('conta-A');
    expect((await daFila())[0].estado).toBe('atencao');
    await fila.tentarEnviarDeNovo('foto:tarefa-A');
    expect(srv.atualizar).toHaveBeenCalledTimes(2);
    expect(await daFila()).toEqual([]);
  });

  it('a pessoa exclui', async () => {
    await guardarAntiga();
    setOfflineTenant('conta-B');
    await fila.descartarRegistroNaoEnviado('foto:tarefa-A');
    expect(await idb.getAllPendingTarefaImages()).toEqual([]);
  });
});

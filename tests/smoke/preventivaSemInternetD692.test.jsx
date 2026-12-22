/**
 * D-PROD-692 — a manutenção preventiva sem internet, pela tela (serviço, porta e motor de envio reais sobre um servidor
 * falso): lança com o plano e a peça, o plano deixa de aparecer vencido, o detalhe mostra os nomes, sobe uma vez só; e a
 * conta do plano é a mesma do servidor.
 */
import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { somarDias } from '@/lib/diaCivil';
import { situacaoDoPlano } from '../../backend/src/modules/manutencao/planoManutencaoService.js';

const avisos = vi.hoisted(() => ({ sucesso: vi.fn() }));
// O cliente do banco só existe gerado; aqui a conta do servidor precisa apenas do Decimal dele.
vi.mock('@prisma/client', async () => ({ PrismaClient: class {}, Prisma: { Decimal: /** @type {any} */ (await import('@prisma/client/runtime/library')).Decimal } }));
vi.mock('@/lib/maikeNotify', async (orig) => ({ .../** @type {any} */ (await orig()), notifySuccess: avisos.sucesso, notifyInfo: vi.fn(), notifyError: vi.fn() }));
vi.mock('@/lib/maikeConfirmar', async (orig) => ({ .../** @type {any} */ (await orig()), confirmarExclusao: vi.fn(async () => true) }));

const API = 'https://backend.exemplo.invalido';
const HOJE = '2026-12-22';
const BEM = { id: 'b1', nome: 'TRATOR 01', medidor_tipo: 'HORIMETRO', medidor_unidade: 'h' };
const PRODUTOS = [{ id: 'p1', nome: 'Filtro de óleo', unidade_estoque: 'UN', locais_estoque_ids: ['d1'] }];
const DEPOSITOS = [{ id: 'd1', nome: 'Oficina' }];
/** Fotografado quando a internet caiu, dez dias atrás: 5 dias para vencer, que hoje já passaram. */
const PLANO = {
  id: 'pl1', nome: 'Graxa', bem_id: 'b1', intervalo_medidor: '100.0000', intervalo_dias: 30, medidor_unidade: 'h', ultima_leitura: '900.0000',
  ultima_data: '2026-11-17', leitura_atual: '990.0000', proxima_leitura: '1000.0000', proxima_data: '2026-12-17', faltam_medidor: '10.0000', faltam_dias: 5, situacao: 'PROXIMO', ativo: true,
};
const respostaJson = (/** @type {any} */ corpo) => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(corpo) });

let online = true;
/** @type {any[]} */
let enviados = [];
/** @type {any} */
let motor;

beforeEach(async () => {
  online = true;
  enviados = [];
  avisos.sucesso.mockClear();
  vi.stubEnv('VITE_MAIKE_API_URL', API);
  window.localStorage.clear();
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
  vi.stubGlobal('fetch', vi.fn(async (/** @type {any} */ url, /** @type {any} */ init = {}) => {
    if (!online) throw new TypeError('Failed to fetch');
    const caminho = String(url).replace(`${API}/api/native`, '').split('?')[0];
    if (init.method === 'POST') {
      enviados.push(JSON.parse(init.body));
      return respostaJson({ id: 'srv-1' });
    }
    if (caminho === '/planos-manutencao-bem') return respostaJson([PLANO]);
    if (caminho === '/parceiros') return respostaJson({ items: [{ id: 'o1', nome: 'Oficina Central' }], total: 1 });
    return respostaJson([]);
  }));
  const conta = `cli_${Math.random().toString(36).slice(2, 8)}`;
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.sintetico', { lembrar: true });
  (await import('@/lib/offline/offlineTenant')).setOfflineTenant(conta);
  motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
  motor.definirSessaoDaFila({ cliente_id: conta, usuario_id: 'u1' });
});
afterEach(() => {
  motor.definirSessaoDaFila(null);
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const abrir = async () => {
  const { ManutencaoDoBem } = await import('@/components/manutencao-bem');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={cliente}>
      <ManutencaoDoBem bem={BEM} fazenda="emp-1" hoje={HOJE} produtos={PRODUTOS} depositos={DEPOSITOS} permissoes={{ ver: true, criar: true, editar: true, excluir: true }} onVoltar={() => {}} />
    </QueryClientProvider>,
  );
};
const escolher = async (/** @type {string} */ testId, /** @type {RegExp} */ rotulo) => {
  fireEvent.click(screen.getByTestId(testId));
  const lista = await screen.findByTestId(`${testId}-lista`);
  fireEvent.click(/** @type {HTMLElement} */ (within(lista).getByText(rotulo).closest('button')));
};

describe('D-PROD-692 — preventiva sem internet', () => {
  it('lança com plano, oficina e peça; o plano fica em dia; o detalhe tem os nomes; sobe uma vez só', async () => {
    (await abrir()).unmount(); // com internet: guarda a cópia
    await abrir();
    await waitFor(async () => expect((await screen.findByTestId('plano-linha')).textContent).toMatch(/GRAXA.*Vencido.*passou 5 dias/));
    online = false;
    cleanup();
    await abrir();
    expect((await screen.findByTestId('plano-linha')).textContent).toMatch(/Vencido.*passou 5 dias/);

    fireEvent.click(screen.getByRole('button', { name: 'Lançar manutenção' }));
    await escolher('manutencao-tipo', /PREVENTIVA/i);
    await escolher('manutencao-plano', /GRAXA/i);
    await waitFor(() => expect(screen.getByTestId('manutencao-oficina')).toBeTruthy());
    await escolher('manutencao-oficina', /OFICINA CENTRAL/i);
    fireEvent.change(screen.getByTestId('manutencao-descricao'), { target: { value: 'ENGRAXAR' } });
    fireEvent.change(screen.getByTestId('manutencao-leitura'), { target: { value: '995' } });
    fireEvent.click(screen.getByTestId('manutencao-adicionar-peca'));
    await escolher('manutencao-peca-0-produto', /FILTRO/i);
    await escolher('manutencao-peca-0-deposito', /OFICINA/i);
    fireEvent.change(screen.getByTestId('manutencao-peca-0-quantidade'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: /^Lançar/ }));

    const linha = await screen.findByTestId('manutencao-linha');
    expect(linha.textContent).toMatch(/Preventiva.*Aguardando envio/);
    await waitFor(() => expect(screen.getByTestId('plano-linha').textContent).toMatch(/Em dia.*faltam 100 h · faltam 30 dias/));
    expect(enviados).toEqual([]);

    fireEvent.click(linha);
    const detalhe = await screen.findByTestId('tela-manutencao-detalhe');
    expect(detalhe.textContent).toMatch(/GRAXA/i);
    expect(detalhe.textContent).toMatch(/OFICINA CENTRAL/i);
    expect(within(detalhe).getByTestId('manutencao-detalhe-peca').textContent).toMatch(/FILTRO DE ÓLEO.*Saiu de OFICINA.*1 UN/);

    online = true;
    await act(async () => { await motor.sincronizar(); await motor.sincronizar(); });
    expect(enviados).toHaveLength(1);
    expect(enviados[0]).toMatchObject({ tipo: 'PREVENTIVA', plano_id: 'pl1', oficina_id: 'o1', leitura: '995' });
    expect(enviados[0]).not.toHaveProperty('tela');
  });

  it('excluir a que ainda não subiu: o plano volta a vencido e o aviso não fala em estoque', async () => {
    const { lancarManutencaoDoBem } = await import('@/services/manutencaoBemService');
    await abrir();
    await screen.findByTestId('plano-linha');
    cleanup();
    online = false;
    await lancarManutencaoDoBem({ empresa_id: 'emp-1', bem_id: 'b1', operation_id: 'manut-teste-692', tipo: 'PREVENTIVA', descricao: 'ENGRAXAR', data: HOJE, data_conclusao: HOJE, plano_id: 'pl1', itens: [] });
    await abrir();
    await waitFor(() => expect(screen.getByTestId('plano-linha').textContent).toMatch(/faltam 30 dias/));
    fireEvent.click(await screen.findByTestId('manutencao-linha'));
    fireEvent.click(await screen.findByTestId('manutencao-excluir'));
    await waitFor(() => expect(screen.getByTestId('plano-linha').textContent).toMatch(/Vencido/));
    expect(avisos.sucesso).toHaveBeenLastCalledWith('Sucesso', 'Manutenção excluída deste aparelho.');
    expect((await motor.resumoDaFila()).itens).toEqual([]);
  });

  it('a conta do plano no aparelho é a do servidor, dia a dia, antes e depois da preventiva', async () => {
    const { planoNoAparelho } = await import('@/components/manutencao-bem/regrasDaManutencao');
    const feita = { _aguardando: true, plano_id: 'pl1', data: '2026-12-22', data_conclusao: '2026-12-22', leitura: '995' };
    const dia = (/** @type {string} */ d) => new Date(`${d}T00:00:00.000Z`);
    for (let n = 0; n <= 40; n += 1) {
      const hoje = somarDias('2026-12-05', n);
      const doServidor = situacaoDoPlano({ ...PLANO, ultima_data: dia('2026-11-17') }, { leituraAtual: '990.0000', hoje });
      expect(planoNoAparelho(PLANO, [], hoje)).toMatchObject({ situacao: doServidor.situacao, faltam_dias: doServidor.faltam_dias, proxima_data: doServidor.proxima_data });
      const depois = situacaoDoPlano({ ...PLANO, ultima_leitura: '995', ultima_data: dia('2026-12-22') }, { leituraAtual: '995', hoje });
      const noAparelho = planoNoAparelho(PLANO, [feita], hoje);
      expect(noAparelho).toMatchObject({ situacao: depois.situacao, faltam_dias: depois.faltam_dias });
      expect(noAparelho.faltam_medidor).toBe(Number(depois.faltam_medidor));
    }
  });
});

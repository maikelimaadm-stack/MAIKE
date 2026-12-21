/**
 * D-PROD-691 — tela Abastecimentos sem sinal (página, motor Base1, serviço, porta e motor de sincronização reais sobre o
 * backend falso): guarda no aparelho no lugar da revisão, mostra "Aguardando envio" e sobe uma vez só.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { abrirNovo, chamadasDe, montar, permissaoCom, preencherTrator, prepararAmbiente } from './fixtures/abastecimentosTela.jsx';

const sessao = vi.hoisted(() => ({ permissao: /** @type {any} */ (null) }));
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: 'cli-1', user: { id: 'u1' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()),
  getCurrentUser: vi.fn(async () => ({ login: 'operador', cliente_id: 'cli-1' })),
  carregarPermissaoEfetiva: vi.fn(async () => sessao.permissao),
}));
vi.mock('@/services/mapaCacheService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), refreshMapaCacheEntry: vi.fn(async () => []) }));

/** @type {any} */
let amb;
/** `prepararAmbiente` recarrega os módulos: o motor é o da tela montada. @type {typeof import('@/lib/offline/sincronizacao/motorDeSincronizacao')} */
let motor;
let online = true;
const confirmacoes = () => chamadasDe(amb.backend, 'POST', '/patrimonio-abastecimentos');
const previas = () => chamadasDe(amb.backend, 'POST', '/patrimonio-abastecimentos-previa');

beforeEach(async () => {
  online = true;
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
  sessao.permissao = permissaoCom({ novo: true });
  amb = await prepararAmbiente(vi);
  motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
  motor.definirSessaoDaFila({ cliente_id: `cli_${Math.random().toString(36).slice(2, 8)}`, usuario_id: 'u1' });
});
afterEach(() => {
  motor.definirSessaoDaFila(null);
  cleanup();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('D-PROD-691 — abastecer sem sinal', () => {
  it('sem internet: "Revisar" guarda no aparelho, fecha o formulário e a lista mostra "Aguardando envio"; ao voltar, um envio só', async () => {
    await montar();
    const form = await abrirNovo();
    await preencherTrator(form);
    online = false;
    await act(async () => fireEvent.click(within(form).getByTestId('abastecimento-previa')));
    await screen.findByText('Aguardando envio', {}, { timeout: 8000 });
    expect(previas()).toEqual([]);
    expect(confirmacoes()).toEqual([]);
    expect((await motor.resumoDaFila()).itens[0].rotulo).toMatch(/^Abastecimento · TP-02/);

    online = true;
    await act(async () => {
      await motor.sincronizar();
    });
    expect(confirmacoes()).toHaveLength(1);
    expect((await motor.resumoDaFila()).aguardando).toBe(0);
  });

  it('sinal fraco (o servidor não responde à revisão): pergunta e, com "Guardar", fica no aparelho; excluir pela lista tira da fila', async () => {
    const perguntas = /** @type {string[]} */ ([]);
    const { registrarHostDeAvisos } = await import('@/lib/maikeConfirmar');
    const soltar = registrarHostDeAvisos(async (/** @type {any} */ p) => {
      perguntas.push(p.titulo);
      online = false; // o sinal cai de vez logo depois
      return true;
    });
    await montar();
    const form = await abrirNovo();
    await preencherTrator(form);
    amb.falhar = (/** @type {any} */ req) => {
      if (req.method === 'POST') throw new TypeError('Failed to fetch');
    };
    await act(async () => fireEvent.click(within(form).getByTestId('abastecimento-previa')));
    const linha = await screen.findByText('Aguardando envio', {}, { timeout: 8000 });
    expect(perguntas).toEqual(['Sem resposta do servidor']);
    fireEvent.doubleClick(/** @type {Element} */ (linha.closest('tr')));
    await waitFor(() => expect(perguntas).toEqual(['Sem resposta do servidor', 'Aguardando envio']));
    await waitFor(async () => expect((await motor.resumoDaFila()).itens).toEqual([]));
    soltar();
  });
});

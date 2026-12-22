/**
 * D-PROD-691 — tela Abastecimentos sem sinal (página, motor Base1, serviço, porta e motor de sincronização reais sobre o
 * backend falso): guarda no aparelho, mostra "Aguardando envio" e sobe uma vez só.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { abrirNovo, chamadasDe, montar, permissaoCom, preencherTrator, prepararAmbiente, salvar } from './fixtures/abastecimentosTela.jsx';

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
  it('sem internet: o ✓ guarda no aparelho, fecha o formulário e a lista mostra "Aguardando envio"; ao voltar, um envio só', async () => {
    await montar();
    const form = await abrirNovo();
    await preencherTrator(form);
    online = false;
    await salvar(form);
    await screen.findByText('Aguardando envio', {}, { timeout: 8000 });
    expect(confirmacoes()).toEqual([]);
    expect((await motor.resumoDaFila()).itens[0].rotulo).toMatch(/^Abastecimento · TP-02/);

    online = true;
    await act(async () => {
      await motor.sincronizar();
    });
    expect(confirmacoes()).toHaveLength(1);
    expect((await motor.resumoDaFila()).aguardando).toBe(0);
  });

  it('sinal fraco (o servidor não responde): fica no aparelho, não se exclui sem resposta e sobe uma vez só, com o MESMO código', async () => {
    const perguntas = /** @type {string[]} */ ([]);
    const codigos = /** @type {string[]} */ ([]);
    const { registrarHostDeAvisos } = await import('@/lib/maikeConfirmar');
    const soltar = registrarHostDeAvisos(async (/** @type {any} */ p) => {
      perguntas.push(p.titulo);
      return true;
    });
    await montar();
    const form = await abrirNovo();
    await preencherTrator(form);
    amb.falhar = (/** @type {any} */ req) => {
      if (req.method !== 'POST') return undefined;
      codigos.push(req.body.operation_id);
      online = false; // o sinal cai de vez logo depois
      throw new TypeError('Failed to fetch');
    };
    await salvar(form);
    const linha = await screen.findByText('Aguardando envio', {}, { timeout: 8000 });
    expect(perguntas).toEqual([]);
    expect((await motor.resumoDaFila()).itens.map((/** @type {any} */ i) => i.id)).toEqual(codigos);
    // Pode ter chegado ao servidor: excluir é recusado até haver resposta.
    fireEvent.doubleClick(/** @type {Element} */ (linha.closest('tr')));
    await waitFor(() => expect(perguntas).toEqual(['Aguardando envio']));
    expect(await screen.findByText(/já está sendo enviado/)).toBeTruthy();
    // O sinal volta: sobe com o mesmo código, uma vez só.
    amb.falhar = null;
    online = true;
    await act(async () => {
      await motor.liberarEsperaDeRede();
      await motor.sincronizar();
    });
    expect(confirmacoes().at(-1).body.operation_id).toBe(codigos[0]);
    expect(amb.estado.abastecimentos).toHaveLength(1);
    soltar();
  });
});

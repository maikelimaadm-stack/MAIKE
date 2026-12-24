/**
 * D-PROD-775 — a saída de estoque que um registro do MAK Studio deixa pronta: ligar pela aba Regras, publicar, conferir e
 * confirmar pela tela. Páginas, motores e portas reais, com o serviço real do Studio por trás. Dados inventados.
 */
import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { irParaParte } from '../apoio/telasDoStudio.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';
import { definirEfeito, escolhasDoEfeito, faltaParaOEfeito, informacoesDoEfeito } from '@/domain/makStudio/efeitos';

const estado = vi.hoisted(() => ({ rede: true, conta: 'cli-1' }));
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: estado.conta, user: { id: 'u1', nome: 'Dono' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), getCurrentUser: vi.fn(async () => ({ login: 'dono', cliente_id: 'cli-1', role: 'admin' })), carregarPermissaoEfetiva: vi.fn(async () => null), getCachedUser: () => ({ id: 'u1', login: 'dono', mak_studio: true, administrador_fazenda: true }) }));
vi.mock('@/services/empresaService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), listEmpresas: async () => [{ id: 'emp-1', apelido: 'Demonstração', fuso_horario: 'America/Cuiaba' }] }));

const cadastros = {
  produto: { p1: { id: 'p1', rotulo: 'Sal mineral', ativo: true, dados: {}, listas: {} } },
  local_estoque: { d1: { id: 'd1', rotulo: 'Galpão', ativo: true, dados: {}, listas: {} } },
};
const CAMPOS = [
  { id: 'c_data', tipo: 'data', rotulo: 'Data', obrigatorio: true }, { id: 'c_produto', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto', obrigatorio: true },
  { id: 'c_deposito', tipo: 'vinculo', alvo: 'local_estoque', rotulo: 'Depósito', obrigatorio: true }, { id: 'c_peso', tipo: 'peso', unidade: 'kg', rotulo: 'Quanto usou', obrigatorio: true },
];
const uso = (mais = {}) => [{ chave: 'modulo', documento: { formato: 1, tipo: 'modulo', nome: 'Uso de insumo', nome_plural: 'Usos de insumo', categoria: 'operacao', titulo: ['c_produto'], campos: CAMPOS, ...mais } }];
const LIGADO = { fluxo: { confirmacao: true }, integracoes: [{ id: 'i_saida', tipo: 'estoque.saida', liga: { produto: { campo: 'c_produto' }, deposito: { campo: 'c_deposito' }, quantidade: { campo: 'c_peso' }, data: { campo: 'c_data' } } }] };
let servidor;
const preparar = (efeitosLigados) => {
  servidor = criarServidorDoStudio({ cadastros, efeitosLigados });
  instalarBackendFake(async (req) => { if (!estado.rede) throw new TypeError('Failed to fetch'); return (await servidor.responder(req)) ?? undefined; });
};

beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear(); window.sessionStorage.clear();
  estado.rede = true; estado.conta = `cli-${Math.random().toString(36).slice(2, 9)}`;
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => estado.rede });
  Element.prototype.scrollIntoView = vi.fn();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', estado.conta);
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste', { lembrar: true });
  (await import('@/lib/offline/offlineTenant')).setOfflineTenant(estado.conta);
  const motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
  motor.configurarMotorDeSincronizacao({ porta: (await import('@/lib/offline/sincronizacao/filaDeEnvio')).criarFilaEmMemoria(), online: () => estado.rede, sorteio: () => 0 });
  motor.definirSessaoDaFila({ cliente_id: estado.conta, usuario_id: 'u1' });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const clicar = (el) => act(async () => { fireEvent.click(el); });
const abrir = async (pagina, endereco) => {
  const Pagina = pagina === 'MakStudio' ? (await import('@/pages/MakStudio')).default : (await import('@/pages/ModuloCriado')).default;
  const { default: ConfirmacaoHost } = await import('@/components/common/MaikeAvisosHost');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, networkMode: 'always' } } });
  await act(async () => { render(<MemoryRouter initialEntries={[endereco]}><QueryClientProvider client={cliente}><Pagina /><ConfirmacaoHost /></QueryClientProvider></MemoryRouter>); });
};
const abrirRegras = async (id) => { await abrir('MakStudio', `/makstudio?definicao=${id}`); await screen.findByTestId('studio-detalhe'); await irParaParte('Regras'); };
const semear = async (mais, ate) => (await servidor.semear({ pecas: uso(mais), ate, alterado_em: '2026-11-16T12:00:00.000Z' }))[0];
const lancar = async (id) => {
  const base = { modulo_id: id, versao_definicao: 1, empresa_id: 'emp-1', ambiente: 'real', registro_id: crypto.randomUUID() };
  const { registro } = await servidor.registros.executar(servidor.EU, { ...base, operation_id: crypto.randomUUID(), acao: 'criar', valores: { c_data: '2026-11-15', c_produto: { id: 'p1', rotulo: 'Sal mineral' }, c_deposito: { id: 'd1', rotulo: 'Galpão' }, c_peso: '10' } });
  return (await servidor.registros.executar(servidor.EU, { ...base, operation_id: crypto.randomUUID(), acao: 'confirmar', versao_registro: registro.versao })).registro;
};
const abrirLinha = async () => {
  const linha = (await screen.findByText('Sal mineral')).closest('tr');
  await act(async () => { fireEvent.doubleClick(linha); });
};

describe('o que vira a definição', () => {
  it('só oferece campos que servem, diz o que falta e liga a confirmação junto', () => {
    const def = { campos: CAMPOS };
    const infos = informacoesDoEfeito(def, 'estoque.saida');
    const escolhas = escolhasDoEfeito(infos);
    expect([escolhas.produto, escolhas.deposito, escolhas.quantidade, escolhas.data, escolhas.motivo]).toEqual(['c_produto', 'c_deposito', 'c_peso', 'c_data', '']);
    const [fluxo, { item }] = definirEfeito(def, 'estoque.saida', { ...escolhas, motivo: ' Uso na lavoura ' });
    expect(fluxo).toEqual({ op: 'definir_fluxo', fluxo: { confirmacao: true } });
    expect(item).toMatchObject({ tipo: 'estoque.saida', ativa: true, liga: { produto: { campo: 'c_produto' }, motivo: { fixo: 'Uso na lavoura' } } });
    expect(escolhasDoEfeito(infos, item).motivo).toBe('Uso na lavoura');
    expect(definirEfeito({ ...def, fluxo: { confirmacao: true } }, 'estoque.saida', escolhas, item)).toHaveLength(1);
    expect(faltaParaOEfeito(informacoesDoEfeito({ campos: CAMPOS.slice(0, 2) }, 'estoque.saida'))).toEqual(['Depósito', 'Quantidade']);
  });
});

describe('montar no Studio', () => {
  it('com o destino ligado: liga a saída pela aba Regras, e a tela diz que ela fica pronta', async () => {
    preparar(['estoque.saida']);
    const id = await semear({}, 'rascunho');
    await abrirRegras(id);
    await clicar(await screen.findByTestId('studio-novo-efeito-estoque.saida'));
    const janela = within(await screen.findByTestId('studio-janela-efeito'));
    expect(janela.getByText(/nada muda até alguém conferir/)).toBeInTheDocument();
    await act(async () => { fireEvent.submit(document.getElementById('studio-efeito')); });
    await waitFor(() => expect(screen.queryByTestId('studio-janela-efeito')).toBeNull());
    expect(screen.getByTestId('studio-efeitos')).toHaveTextContent('fica pronta para alguém conferir');
    expect(screen.queryByTestId('studio-novo-efeito-estoque.saida')).toBeNull();
  });
  it('com o destino desligado: nada aparece em módulo sem ligação, e a já ligada continua dita como desligada no MAIKE', async () => {
    preparar([]);
    await abrirRegras(await semear({}, 'rascunho'));
    expect(screen.queryByTestId('studio-efeitos')).toBeNull();
    cleanup();
    await abrirRegras(await semear(LIGADO, 'rascunho'));
    expect(await screen.findByTestId('studio-efeitos')).toHaveTextContent('Ainda não está ligada no MAIKE');
  });
});

describe('usar', () => {
  it('o registro confirmado diz que a saída está pronta; conferir e confirmar deixa lançada', async () => {
    preparar(['estoque.saida']);
    const id = await semear(LIGADO, 'todos');
    await lancar(id);
    await abrir('ModuloCriado', `/modulocriado?m=${id}`);
    expect(await screen.findByTestId('automacao-esperando')).toHaveTextContent('1 lançamento pronto espera a sua confirmação.');
    await abrirLinha();
    expect(screen.queryByTestId('automacao-esperando')).toBeNull();
    expect(await screen.findByTestId('uso-efeito')).toHaveTextContent('pronta, esperando alguém confirmar');
    await clicar(screen.getByTestId('uso-conferir-efeito'));
    const proposta = await screen.findByTestId('automacao-proposta');
    expect(proposta).toHaveTextContent('Uso de insumo nº 1');
    expect(proposta).toHaveTextContent('Galpão');
    expect(servidor.propostas[0].estado).toBe('proposto');
    await clicar(within(proposta).getByRole('button', { name: /Confirmar e lançar/ }));
    await waitFor(() => expect(servidor.propostas[0].estado).toBe('lancado'));
    await waitFor(() => expect(screen.getByTestId('uso-efeito')).toHaveTextContent('lançada'));
    expect(screen.queryByTestId('uso-conferir-efeito')).toBeNull();
  });
  it('a saída que foi excluída no Estoque depois de lançada é dita no registro, sem botão de conferir', async () => {
    preparar(['estoque.saida']);
    const id = await semear(LIGADO, 'todos');
    await lancar(id);
    servidor.propostas[0].estado = 'desfeito';
    await abrir('ModuloCriado', `/modulocriado?m=${id}`);
    await abrirLinha();
    expect(await screen.findByTestId('uso-efeito')).toHaveTextContent('foi lançada e depois excluída; não vale mais');
    expect(screen.queryByTestId('uso-conferir-efeito')).toBeNull();
  });
  it('D-PROD-869: o registro mostra o número do que entrou no Estoque, e sem número diz só a situação', async () => {
    preparar(['estoque.saida']);
    const id = await semear(LIGADO, 'todos');
    await lancar(id);
    Object.assign(servidor.propostas[0], { estado: 'lancado', destino: { id: 's1', numero: '57' } });
    await abrir('ModuloCriado', `/modulocriado?m=${id}`);
    await abrirLinha();
    expect(await screen.findByTestId('uso-efeito')).toHaveTextContent('Saída no Estoque nº 57: lançada');
    expect(screen.getByTestId('uso-efeito')).toHaveClass('is-feito');
    cleanup();
    servidor.propostas[0].destino.numero = null;
    await abrir('ModuloCriado', `/modulocriado?m=${id}`);
    await abrirLinha();
    expect(await screen.findByTestId('uso-efeito')).not.toHaveTextContent('nº 57');
  });
  it('com a saída já lançada, cancelar o registro é recusado e a tela diz o que fazer antes', async () => {
    preparar(['estoque.saida']);
    const id = await semear(LIGADO, 'todos');
    const registro = await lancar(id);
    servidor.propostas[0].estado = 'lancado';
    const { usoDoStudio } = await import('@/services/usoDoStudioService');
    const quem = { empresa_id: 'emp-1', ambiente: 'real', hoje: '2026-11-16', usuario: { id: 'u1', rotulo: 'Dono' } };
    const [modulo] = await usoDoStudio.disponiveis(quem);
    const r = await usoDoStudio.salvar(modulo, quem, { acao: 'cancelar', registro, motivo: 'errei' });
    expect([r.ok, r.mensagem]).toEqual([false, 'Exclua antes a saída no Estoque.']);
  });
  it('com o destino desligado, o registro não fala de estoque', async () => {
    preparar([]);
    const id = await semear(LIGADO, 'todos');
    await lancar(id);
    await abrir('ModuloCriado', `/modulocriado?m=${id}`);
    await abrirLinha();
    await screen.findByTestId('uso-registro');
    expect(screen.queryByTestId('uso-efeito')).toBeNull();
    expect(servidor.propostas).toEqual([]);
  });
});

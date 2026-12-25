/**
 * D-PROD-880 — campos criados no MAK Studio dentro de Atividades: o lançamento, a correção, a lista das lançadas, o filtro, o
 * registro aberto e os lançamentos do planejamento. O serviço do Studio é o real, em memória; a borda das atividades é mockada.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';

const HOJE = new Date().toISOString().slice(0, 10);
const mocks = vi.hoisted(() => ({
  studio: true, processos: /** @type {any[]} */ ([]), avulsos: /** @type {any[]} */ ([]),
  lancarAvulso: vi.fn(async (/** @type {any} */ _d) => ({ id: 'novo' })), editarAvulso: vi.fn(async (/** @type {any} */ _d) => ({ id: 'av1' })), editarApontamento: vi.fn(async (/** @type {any} */ _d) => ({ id: 'ap1' })),
}));
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: 'cli-1', user: { id: 'u-1', nome: 'Ana Lima' } }) }));
vi.mock('@/hooks/useGestaoSessao', async (orig) => ({ .../** @type {any} */ (await orig()), useEmpresaRealSelecionadaId: () => 'e1' }));
vi.mock('@/services/sessionService', async (orig) => {
  const eu = () => ({ id: 'u-1', login: 'dono@exemplo.test', nome: 'DONO', cliente_id: 'cli-1', administrador_fazenda: true, mak_studio: mocks.studio });
  return { .../** @type {any} */ (await orig()), getCachedUser: eu, getCurrentUser: vi.fn(async () => eu()), carregarPermissaoEfetiva: vi.fn(async () => null) };
});
vi.mock('@/services/estoqueConsultaService', async (orig) => ({ .../** @type {any} */ (await orig()), listarSaldoEstoque: vi.fn(async () => ({ items: [] })), listarLotesDisponiveis: vi.fn(async () => ({ lotes: [] })) }));
vi.mock('@/services/tarefaCadastroService', async (orig) => {
  const vazia = vi.fn(async () => []);
  return {
    .../** @type {any} */ (await orig()),
    listarProcessosArea: vi.fn(async () => mocks.processos), listarAvulsos: vi.fn(async () => mocks.avulsos),
    listarAreasDaFazenda: vi.fn(async () => [{ id: 'a1', nome: 'PASTO 1', tamanho_hectares: 20 }]),
    listarTiposAtividade: vi.fn(async () => [{ id: 't1', nome: 'ROÇADA', ativo: true, medido_em: 'HA', pede_maquina: false }]),
    listarDepositosParaProcesso: vazia, listarProdutosParaProcesso: vazia, listarMaquinasParaProcesso: vazia, listarImplementosParaProcesso: vazia, listarFuncionariosParaProcesso: vazia,
    lerLeituraDaMaquina: vi.fn(async () => null), lancarAvulso: mocks.lancarAvulso, editarAvulso: mocks.editarAvulso, editarApontamento: mocks.editarApontamento,
  };
});
const { default: LancarAtividade } = await import('@/pages/LancarAtividade');
const { default: EtapasDoProcesso } = await import('@/components/processos-area/EtapasDoProcesso');
const { prepararMaisCampos } = await import('@/components/makStudio/maisCampos');
const { corpoDoAvulso, corpoDaEdicaoDoAvulso, corpoDaEdicaoDoApontamento } = await import('@/apis/tarefas/processoAreaNativePort');

const CAMPOS = [
  { id: 'c_equipe', tipo: 'texto_curto', rotulo: 'Equipe' },
  { id: 'c_clima', tipo: 'lista', rotulo: 'Clima no dia', opcoes: [{ id: 'o_sol', rotulo: 'Sol' }, { id: 'o_chuva', rotulo: 'Chuva' }] },
  { id: 'c_altura', tipo: 'texto_curto', rotulo: 'Altura do capim' },
];
const vazios = { produtos: [], maquinas: [], mao_de_obra: [] };
const AVULSA = { id: 'av1', area_id: 'a1', area_nome: 'PASTO 1', tipo_atividade_id: 't1', tipo_atividade_nome: 'ROÇADA', data: HOJE, quantidade: 4, medido_em: 'HA', operador_id: 'u-1', operador_nome: 'ANA LIMA', ...vazios };
const LANCADA = { id: 'ap1', data: HOJE, quantidade: 6, medido_em: 'HA', ...vazios };
const PROCESSO = {
  id: 'pr1', situacao: 'CONCLUIDO', area_nome: 'PASTO 1', area_id: 'a1', data_inicio: HOJE,
  etapas: [{ id: 'e1', ordem: 1, tipo_atividade_nome: 'ROÇADA', tipo_atividade_id: 't1', situacao: 'FEITA', dias_apos_anterior: 0, medido_em: 'HA', apontamentos: [LANCADA] }],
};
const com = (/** @type {any} */ l, /** @type {any} */ extras) => ({ ...l, extras, extras_versao: 1 });
/** @type {ReturnType<typeof criarServidorDoStudio>} */ let servidor;
/** @type {any} */ let backend;
beforeEach(async () => {
  Object.assign(mocks, { studio: true, processos: [], avulsos: [com(AVULSA, { c_equipe: 'EQUIPE 2', c_clima: 'o_sol' })] });
  for (const f of [mocks.lancarAvulso, mocks.editarAvulso, mocks.editarApontamento]) f.mockClear();
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear();
  window.matchMedia = /** @type {any} */ ((/** @type {string} */ q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }));
  Element.prototype.scrollIntoView = vi.fn();
  const { setNativeToken } = await import('@/lib/auth/nativeTokenStorage');
  setNativeToken('jwt.teste');
  servidor = criarServidorDoStudio();
  backend = instalarBackendFake((req) => servidor.responder(req));
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); });

const semear = (campos = CAMPOS) => servidor.semearExtensao('atividade', 'Atividades', campos);
const montar = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><LancarAtividade /></QueryClientProvider>);
const clicar = (/** @type {any} */ el) => act(async () => { fireEvent.click(el); });
const escrever = (/** @type {any} */ el, /** @type {string} */ value) => act(async () => { fireEvent.change(el, { target: { value } }); });
const abrirEdicao = async (qual = 0) => {
  await clicar((await screen.findAllByTestId('atividade-lancada'))[qual]);
  const tela = await screen.findByTestId('atividade-tela-lancada');
  await clicar(within(tela).getByRole('button', { name: 'Editar' }));
  return screen.findByTestId('atividade-lancar');
};
const campo = async (/** @type {string} */ rotulo) => within(await screen.findByTestId('atividade-mais-campos')).getByLabelText(rotulo);
const salvar = () => clicar(screen.getByRole('button', { name: 'Salvar' }));

describe('campos criados em Atividades', () => {
  it('sem o Studio ligado, a tela é a de antes e nada é perguntado ao servidor', async () => {
    mocks.studio = false;
    await semear();
    montar();
    await abrirEdicao();
    expect(screen.queryByTestId('atividade-mais-campos')).toBeNull();
    expect(screen.queryByText('EQUIPE 2')).toBeNull();
    expect(backend.chamadas.some((/** @type {any} */ c) => c.path.startsWith('/studio'))).toBe(false);
  });

  it('na lista, os valores vêm na linha e o campo de escolha vira filtro', async () => {
    mocks.avulsos.push({ ...com(AVULSA, { c_equipe: 'EQUIPE 5', c_clima: 'o_chuva' }), id: 'av2' }, { ...AVULSA, id: 'av3' });
    await semear();
    montar();
    await waitFor(() => expect(screen.getAllByTestId('atividade-lancada-criado').map((x) => x.textContent)).toEqual(expect.arrayContaining(['EQUIPE 2', 'Sol', 'EQUIPE 5', 'Chuva'])));
    expect(screen.getAllByTestId('atividade-lancada')).toHaveLength(3);
    await clicar(screen.getByRole('button', { name: 'Clima no dia' }));
    await clicar(await screen.findByRole('option', { name: 'Chuva' }));
    await waitFor(() => expect(screen.getAllByTestId('atividade-lancada')).toHaveLength(1));
    expect(screen.getByTestId('atividade-lancada')).toHaveTextContent('EQUIPE 5');
    await clicar(screen.getByRole('button', { name: 'Clima no dia' }));
    await clicar(await screen.findByRole('option', { name: 'Todos' }));
    await waitFor(() => expect(screen.getAllByTestId('atividade-lancada')).toHaveLength(3));
  });

  it('o registro aberto mostra só os preenchidos', async () => {
    await semear();
    montar();
    await screen.findByText('EQUIPE 2');
    await clicar(screen.getByTestId('atividade-lancada'));
    const tela = await screen.findByTestId('atividade-tela-lancada');
    expect(tela).toHaveTextContent('Equipe');
    expect(tela).toHaveTextContent('EQUIPE 2');
    expect(tela).not.toHaveTextContent('Altura do capim');
  });

  it('corrigir só o campo criado manda só ele, sem quantidade, produto nem máquina', async () => {
    await semear();
    montar();
    await screen.findByText('EQUIPE 2');
    await abrirEdicao();
    expect(await campo('Equipe')).toHaveValue('EQUIPE 2');
    await escrever(await campo('Equipe'), 'EQUIPE 9');
    await salvar();
    await waitFor(() => expect(mocks.editarAvulso).toHaveBeenCalledTimes(1));
    const { id, dados } = mocks.editarAvulso.mock.calls[0][0];
    expect(id).toBe('av1');
    expect(corpoDaEdicaoDoAvulso(dados)).toEqual({ extras: { c_equipe: 'EQUIPE 9' }, extras_versao: 1 });
  });

  it('num planejamento terminado, a correção do campo criado também sai sozinha', async () => {
    Object.assign(mocks, { avulsos: [], processos: [{ ...PROCESSO, etapas: [{ ...PROCESSO.etapas[0], apontamentos: [com(LANCADA, {})] }] }] });
    await semear();
    montar();
    await clicar(await screen.findByTestId('atividade-lancada'));
    const editar = within(await screen.findByTestId('atividade-tela-lancada')).getByRole('button', { name: 'Editar' });
    await clicar(editar);
    await escrever(await campo('Equipe'), 'EQUIPE 1');
    await salvar();
    await waitFor(() => expect(mocks.editarApontamento).toHaveBeenCalledTimes(1));
    expect(corpoDaEdicaoDoApontamento(mocks.editarApontamento.mock.calls[0][0].dados)).toEqual({ extras: { c_equipe: 'EQUIPE 1' }, extras_versao: 1 });
  });

  it('mudando também a área, os dois vão juntos; sem mexer no campo, ele não vai', async () => {
    await semear();
    montar();
    await screen.findByText('EQUIPE 2');
    let form = await abrirEdicao();
    await campo('Equipe');
    await escrever(within(form).getByTestId('atividade-area'), '5');
    await salvar();
    await waitFor(() => expect(mocks.editarAvulso).toHaveBeenCalledTimes(1));
    const corpo = corpoDaEdicaoDoAvulso(mocks.editarAvulso.mock.calls[0][0].dados);
    expect(corpo.quantidade).toBeTruthy();
    expect(corpo).not.toHaveProperty('extras');
    cleanup();
    montar();
    await screen.findByText('EQUIPE 2');
    form = await abrirEdicao();
    await escrever(await campo('Altura do capim'), '40 CM');
    await escrever(within(form).getByTestId('atividade-area'), '6');
    await salvar();
    await waitFor(() => expect(mocks.editarAvulso).toHaveBeenCalledTimes(2));
    expect(corpoDaEdicaoDoAvulso(mocks.editarAvulso.mock.calls[1][0].dados)).toMatchObject({ extras: { c_altura: '40 CM' }, extras_versao: 1 });
  });

  it('o obrigatório vazio fica vermelho e não grava', async () => {
    mocks.avulsos = [AVULSA];
    await semear([{ ...CAMPOS[0], obrigatorio: true }]);
    montar();
    await abrirEdicao();
    await campo('Equipe');
    await escrever(screen.getByTestId('atividade-area'), '5');
    await salvar();
    await waitFor(() => expect(screen.getByTestId('atividade-mais-campos').querySelector('.is-invalid')).not.toBeNull());
    expect(mocks.editarAvulso).not.toHaveBeenCalled();
  });

  it('no lançamento novo, o cartão vem no fim, guarda o digitado ao abrir outra tela e vai no mesmo envio', async () => {
    await semear();
    montar();
    await clicar(await screen.findByTestId('lancar-atividade-nova'));
    const pasto = await screen.findByText(/PASTO 1/, { selector: '[data-testid="lancar-atividade-escolher-pasto"] *' }).catch(() => null);
    await clicar(pasto ?? (await screen.findAllByTestId('lancar-atividade-escolher-pasto'))[0]);
    await clicar(await screen.findByRole('button', { name: 'Lançar o que foi feito' }));
    await screen.findByTestId('atividade-lancar');
    await escrever(await campo('Equipe'), 'EQUIPE 3');
    await escrever(screen.getByTestId('atividade-area'), '2');
    await clicar(screen.getByTestId('atividade-add-produto'));
    await screen.findByTestId('atividade-tela-produto');
    await clicar(screen.getAllByRole('button', { name: 'Voltar' })[0]);
    expect(await campo('Equipe')).toHaveValue('EQUIPE 3');
    await clicar(screen.getByRole('button', { name: 'Lançar' }));
    await waitFor(() => expect(mocks.lancarAvulso).toHaveBeenCalledTimes(1));
    expect(corpoDoAvulso(mocks.lancarAvulso.mock.calls[0][0])).toMatchObject({ area_id: 'a1', extras: { c_equipe: 'EQUIPE 3' }, extras_versao: 1 });
  });

  it('o corpo do lançamento novo leva os campos; sem eles, é o de antes', () => {
    const dados = { empresa_id: 'e1', area_id: 'a1', tipo_atividade_id: 't1', data: HOJE, quantidade: 2, ...vazios };
    expect(corpoDoAvulso(dados)).not.toHaveProperty('extras');
    expect(corpoDoAvulso({ ...dados, extras: { c_equipe: 'EQUIPE 1' }, extras_versao: 3 })).toEqual({ ...corpoDoAvulso(dados), extras: { c_equipe: 'EQUIPE 1' }, extras_versao: 3 });
  });

  it('na etapa do planejamento, cada lançamento diz o campo e o valor', async () => {
    await semear();
    const r = /** @type {any} */ (await servidor.responder({ method: 'GET', path: '/studio/disponiveis', query: new URLSearchParams(), body: null }));
    const mais = prepararMaisCampos(r.body.definicoes.find((/** @type {any} */ d) => d.documento?.alvo === 'atividade'));
    const processo = { ...PROCESSO, etapas: [{ ...PROCESSO.etapas[0], apontamentos: [com(LANCADA, { c_equipe: 'EQUIPE 2', c_clima: 'o_sol' }), com({ ...LANCADA, id: 'ap2' }, {})] }] };
    render(<EtapasDoProcesso processo={processo} mais={mais} />);
    expect(screen.getAllByText('Equipe: EQUIPE 2 · Clima no dia: Sol')).toHaveLength(1);
    cleanup();
    render(<EtapasDoProcesso processo={processo} />);
    expect(screen.queryByText(/Equipe:/)).toBeNull();
  });
});

/**
 * D-PROD-841 — o relatório cruzado na tela: um dos grupos vira colunas. A conferência e a conta são as reais, em memória; o
 * caminho contra o banco está em plataformaRelatorios e plataformaRelatoriosCruzado.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, escolherOpcao, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDosRelatorios } from '../apoio/servidorDosRelatorios.js';
import { documentoPronto } from '@/domain/makRelatorios/prontos';
import EXISTE from '../apoio/montadorDasAutomacoes.js';
import { aplicarNoRelatorio, conferirRelatorio, montarRelatorio, relatorioVazio } from '../../compartilhado/plataforma/relatorios/index.js';
import { agruparPor, cabeOutraColuna, camposParaCruzar, contasDa, cruzarPor, incluirColuna, opcoesDeOrdem, porQueNaoCruza, tirarColuna, trocarConta } from '@/domain/makRelatorios/editor';
import { celulaNaTela, colunasDoPlano, comTitulos, notasDoRelatorio } from '@/domain/makRelatorios/valores';
import TabelaDoRelatorio, { textosDaLinha } from '@/components/makRelatorios/TabelaDoRelatorio';

vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: 'cli-1', user: { id: 'u1', nome: 'DONO' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({ ...(await importOriginal()), getCurrentUser: vi.fn(async () => ({ login: 'dono', cliente_id: 'cli-1', role: 'admin' })), carregarPermissaoEfetiva: vi.fn(async () => null) }));

let servidor; let backend;
beforeEach(async () => {
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', 'cli-1');
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste');
  servidor = criarServidorDosRelatorios();
  backend = instalarBackendFake(async (req) => {
    if (req.path === '/empresas') return { status: 200, body: [{ id: 'emp-1', nome: 'FAZENDA BOA VISTA', ativo: true }] };
    if (req.path === '/bens-patrimoniais') return { status: 200, body: { items: [{ id: 'bem-1', nome: 'TRATOR 01' }], has_more: false, next_cursor: null } };
    const r = await servidor.responder(req);
    return r ?? undefined;
  });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const clicar = (el) => act(async () => { fireEvent.click(el); });
const Endereco = () => { const ir = useNavigate(); return <><output data-testid="endereco">{useLocation().search}</output><button type="button" data-testid="voltar-do-aparelho" onClick={() => ir(-1)} /></>; };
const abrirTela = async (endereco = '/makstudio?parte=relatorios') => {
  const { default: MakStudio } = await import('@/pages/MakStudio');
  const { default: AvisosHost } = await import('@/components/common/MaikeAvisosHost');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  render(<MemoryRouter initialEntries={[endereco]}><QueryClientProvider client={cliente}><MakStudio /><AvisosHost /><Endereco /></QueryClientProvider></MemoryRouter>);
};
const endereco = () => screen.getByTestId('endereco').textContent;
const naLista = async (nome) => (await screen.findByText(nome)).closest('tr');
const texto = (el) => el.textContent.replace(/\s/g, ' ').trim();



const existe = /** @type {any} */ (EXISTE);
const fazer = (doc, a) => { const r = /** @type {any} */ (aplicarNoRelatorio(doc, a)); if (!r.ok) throw new Error(JSON.stringify(r)); return r.definicao; };
const FONTE = 'patrimonio.abastecimentos';
const DOC = fazer(relatorioVazio('Gasto'), [
  { op: 'escolher_dados', fonte: FONTE }, { op: 'definir_periodo', periodo: { tipo: 'ano_ate_hoje' } }, { op: 'agrupar', grupos: [{ campo: 'bem' }] },
  { op: 'definir_colunas', colunas: [{ id: 'custo', nome: 'Custo', conta: 'soma', campo: 'custo' }] }, { op: 'ordenar', por: [{ coluna: 'custo', sentido: 'decresce' }] },
]);
const linha = (bem, data, custo) => ({ bem, data, custo, quantidade: '1', unidade: 'L', tipo_bem: 'MAQUINA', combustivel: 'DIESEL S10' });

describe('do toque para o rascunho', () => {
  const porMes = fazer(DOC, cruzarPor(DOC, existe, 'data'));
  it('escolher um campo novo põe ele no agrupamento e vira coluna; escolher um que já juntava só cruza', () => {
    expect([porMes.grupos, porMes.cruzar]).toEqual([[{ campo: 'bem' }, { campo: 'data', por: 'mes' }], 'data_mes']);
    expect(conferirRelatorio(porMes, { existe }).problemas).toEqual([]);
    const dois = fazer(DOC, [{ op: 'agrupar', grupos: [{ campo: 'bem' }, { campo: 'combustivel' }] }, { op: 'mostrar', subtotais: true }]);
    expect(cruzarPor(dois, existe, 'combustivel')).toEqual([{ op: 'cruzar', grupo: 'combustivel' }]);
    expect(fazer(dois, cruzarPor(dois, existe, 'combustivel')).subtotais).toBe(false);
  });
  it('trocar mês por ano, trocar a linha e trocar a coluna não desmancham; sem linha, a coluna volta a ser linha', () => {
    const comGrupos = (doc, g) => fazer(doc, agruparPor(doc, existe, g));
    expect(comGrupos(porMes, [{ campo: 'bem' }, { campo: 'data', por: 'ano' }]).cruzar).toBe('data_ano');
    expect(comGrupos(porMes, [{ campo: 'combustivel' }, { campo: 'data', por: 'mes' }]).cruzar).toBe('data_mes');
    const outra = fazer(porMes, cruzarPor(porMes, existe, 'combustivel'));
    expect([outra.grupos, outra.cruzar]).toEqual([[{ campo: 'bem' }, { campo: 'combustivel' }], 'combustivel']);
    expect('cruzar' in comGrupos(porMes, [{ campo: 'data', por: 'mes' }])).toBe(false);
    const solto = fazer(porMes, cruzarPor(porMes, existe, ''));
    expect([solto.grupos, solto.cruzar]).toEqual([[{ campo: 'bem' }], undefined]);
    expect([cruzarPor(porMes, existe, 'data'), cruzarPor(DOC, existe, '')]).toEqual([[], []]);
  });
  it('litro entra com a unidade, que não vira linha sozinha', () => {
    const litros = fazer(DOC, [{ op: 'agrupar', grupos: [{ campo: 'bem' }, { campo: 'unidade' }] }, { op: 'definir_colunas', colunas: [{ id: 'q', conta: 'soma', campo: 'quantidade' }] }]);
    const cruzado = fazer(litros, cruzarPor(litros, existe, 'data'));
    expect([cruzado.cruzar, cruzado.grupos.map((g) => g.campo)]).toEqual(['data_mes', ['bem', 'data', 'unidade']]);
    expect('cruzar' in fazer(cruzado, agruparPor(cruzado, existe, [{ campo: 'data', por: 'mes' }]))).toBe(false);
  });
  it('a unidade que a pessoa pôs nas colunas é dela: trocar a linha ou tirar a quantidade não a esconde', () => {
    const litros = fazer(DOC, [{ op: 'agrupar', grupos: [{ campo: 'bem' }, { campo: 'unidade' }] }, { op: 'definir_colunas', colunas: [{ id: 'q', conta: 'soma', campo: 'quantidade' }, { id: 'n', conta: 'contagem' }] }]);
    const porUnidade = fazer(litros, cruzarPor(litros, existe, 'unidade'));
    expect(porUnidade.cruzar).toBe('unidade');
    const outraLinha = fazer(porUnidade, agruparPor(porUnidade, existe, [{ campo: 'combustivel' }, { campo: 'unidade' }]));
    expect([outraLinha.grupos.map((g) => g.campo), outraLinha.cruzar]).toEqual([['combustivel', 'unidade'], 'unidade']);
    const semQuantidade = fazer(porUnidade, tirarColuna(porUnidade, existe, 'q').alteracoes);
    expect([semQuantidade.grupos.map((g) => g.campo), semQuantidade.cruzar]).toEqual([['bem', 'unidade'], 'unidade']);
  });
  it('custo por cabeça e desvio não se somam: custo por cabeça entra pela média das cabeças (D-PROD-856)', () => {
    const compras = { ...relatorioVazio('x'), fonte: 'rebanho.entradas', grupos: [{ campo: 'fornecedor' }], colunas: [{ id: 'n', conta: 'contagem' }] };
    for (const campo of ['custo_por_cabeca', 'custo_por_arroba']) expect(fazer(compras, incluirColuna(compras, existe, campo)).colunas.at(-1)).toMatchObject({ campo, conta: 'media_ponderada', peso: campo === 'custo_por_cabeca' ? 'cabecas' : 'arrobas' });
  });
  it('só oferece o que cabe: três números, sem acumulado, sem ordenar pelo que virou coluna', () => {
    expect(camposParaCruzar(DOC, existe).map((o) => o.value)).not.toContain('bem');
    expect(camposParaCruzar(relatorioVazio('x'), existe)).toEqual([]);
    expect(contasDa(DOC, existe, DOC.colunas[0])).toContain('acumulado');
    expect(contasDa(porMes, existe, porMes.colunas[0])).not.toContain('acumulado');
    expect(opcoesDeOrdem(porMes, existe).map((o) => o.value)).toEqual(['bem', 'custo']);
    const tres = fazer(porMes, [{ op: 'definir_colunas', colunas: [{ id: 'custo', conta: 'soma', campo: 'custo' }, { id: 'media', conta: 'media', campo: 'custo' }, { id: 'n', conta: 'contagem' }] }]);
    const [soma, media, quantos] = tres.colunas.map((c) => contasDa(tres, existe, c));
    expect([soma.includes('percentual'), media.includes('percentual'), quantos.includes('percentual')], 'a parte da média sai da soma que já está ali').toEqual([false, true, false]);
    for (const c of tres.colunas) for (const conta of contasDa(tres, existe, c)) expect(conferirRelatorio(fazer(tres, trocarConta(tres, existe, c.id, conta)), { existe }).problemas, `${c.id} ${conta}`).toEqual([]);
    expect([porQueNaoCruza(DOC), porQueNaoCruza({ colunas: [1, 2, 3, 4] }), porQueNaoCruza({ colunas: [{ acumulado: 'custo' }] })]).toEqual([null, 'colunas', 'acumulado']);
    expect([cabeOutraColuna(porMes), cabeOutraColuna({ ...porMes, colunas: [1, 2, 3] })]).toEqual([true, false]);
  });
});

describe('como se lê', () => {
  const doc = fazer(DOC, cruzarPor(DOC, existe, 'data'));
  const montar = (d, linhas) => { const r = montarRelatorio(d, { linhas, anteriores: null }, { existe, hoje: '2026-11-16' }); return { ...r, colunas: comTitulos(r.colunas) }; };
  it('o título é o mês, o último é o total, e com mais de um número diz qual', () => {
    const linhas = [linha('PÁ', '2026-10-02', '10'), linha('PÁ', null, '5')];
    expect(montar(doc, linhas).colunas.map((c) => c.nome)).toEqual(['Máquina ou veículo', '10/2026', 'Sem data', 'Total']);
    const dois = montar(fazer(doc, [{ op: 'coluna', coluna: { id: 'n', nome: 'Vezes', conta: 'contagem' } }]), linhas.slice(0, 1));
    expect(dois.colunas.map((c) => c.nome)).toEqual(['Máquina ou veículo', '10/2026: Custo', '10/2026: Vezes', 'Total: Custo', 'Total: Vezes']);
    expect(textosDaLinha(dois.colunas)(dois.total).map((x) => x.replace(/\s/g, ' '))).toEqual(['Total', 'R$ 10,00', '1', 'R$ 10,00', '1']);
  });
  it('no celular, cada célula diz de que mês é, também quando é uma data', () => {
    vi.stubGlobal('innerWidth', 390);
    vi.stubGlobal('matchMedia', (q) => ({ matches: /max-width/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
    const r = montar(fazer(doc, [{ op: 'definir_colunas', colunas: [{ id: 'ultima', nome: 'Última', conta: 'maximo', campo: 'data' }] }]), [linha('PÁ', '2026-10-02', '1'), linha('PÁ', '2026-11-12', '1')]);
    render(<TabelaDoRelatorio {...r} />);
    const [primeira] = screen.getAllByTestId('relatorio-linha');
    expect(primeira.querySelector('b').textContent).toBe('PÁ');
    expect([...primeira.querySelectorAll('.mk-rel__meses > span')].map(texto)).toEqual(['10/2026: 02/10/2026', '11/2026: 12/11/2026', 'Total: 12/11/2026']);
  });
  it('compra sem preço não entra na conta do custo por cabeça', () => {
    const compra = (cabecas, custo) => ({ data: '2026-10-02', motivo: 'Compra', fornecedor: 'JOÃO', cabecas, custo, custo_por_cabeca: custo && String(custo / cabecas) });
    const r = montar(documentoPronto('compras-de-animais'), [compra('20', '50000'), compra('30', null), compra('80', '240000')]);
    expect(textosDaLinha(r.colunas)(r.linhas[0]).map((x) => x.replace(/\s/g, ' '))).toEqual(['JOÃO', '130', 'R$ 290.000,00', 'R$ 2.900,00/cab']);
  });
  it('o gráfico lê as colunas de antes de cruzar, e a nota fala da conta, uma vez só', () => {
    const r = montar(doc, [linha('PÁ', '2026-10-02', null), linha('PÁ', '2026-11-02', null), linha('PÁ', '2026-11-03', '4')]);
    expect(colunasDoPlano(r.colunas).map((c) => [c.id, c.nome])).toEqual([['bem', 'Máquina ou veículo'], ['data_mes', expect.any(String)], ['custo', 'Custo']]);
    expect(notasDoRelatorio(r)).toEqual(['Registros sem valor ficaram fora da conta: Custo (2).']);
    expect(celulaNaTela(r.colunas[1], r.linhas[0])).toBe('');
  });
});

describe('na tela', () => {
  const comecar = async () => {
    await abrirTela();
    await clicar(await screen.findByRole('button', { name: /^Ver os \d+ prontos$/ }));
    await clicar(await within(await screen.findByTestId('relatorio-janela-prontos')).findByText('Combustível mês a mês'));
    return screen.findByTestId('relatorio-detalhe');
  };
  const cabecalho = () => within(screen.getByTestId('relatorio-tabela')).getAllByRole('columnheader').map(texto);
  it('o pronto abre cruzado; em Ver, uma coluna por mês e o total no fim', async () => {
    await comecar();
    await clicar(screen.getByRole('tab', { name: 'Mudar' }));
    expect(texto(screen.getByTestId('relatorio-cruzado'))).toMatch(/^Uma coluna para cada.*por mês/);
    expect(screen.queryByTestId('relatorio-cruzar')).toBeNull();
    await clicar(screen.getByRole('tab', { name: 'Ver' }));
    await screen.findByTestId('relatorio-tabela');
    expect(cabecalho().filter(Boolean)).toEqual(['Máquina ou veículo', '06/2026', '07/2026', '08/2026', '09/2026', '10/2026', '11/2026', 'Total']);
  });
  it('tirar a coluna do mês e pôr de novo', async () => {
    await comecar();
    await clicar(screen.getByRole('tab', { name: 'Mudar' }));
    await clicar(within(screen.getByTestId('relatorio-cruzado')).getByRole('button', { name: /^Tirar/ }));
    await waitFor(() => expect(screen.queryByTestId('relatorio-cruzado')).toBeNull());
    await clicar(screen.getByTestId('relatorio-cruzar'));
    await clicar(await within(await screen.findByTestId('relatorio-cruzar-itens')).findByText('Combustível'));
    expect(texto(await screen.findByTestId('relatorio-cruzado'))).toContain('Combustível');
  });
});

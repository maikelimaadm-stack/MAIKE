/**
 * D-PROD-848 — o número com cor no relatório: a faixa mais perto dele, nas linhas e nunca no total. A conferência e a conta são as reais, em memória; o
 * caminho contra o banco está em plataformaRelatorios.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, escolherOpcao, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDosRelatorios } from '../apoio/servidorDosRelatorios.js';
import EXISTE from '../apoio/montadorDasAutomacoes.js';
import { aplicarNoRelatorio, conferirRelatorio, corDoNumero, montarRelatorio, paraQuemAbre, relatorioVazio, resumirRelatorio } from '../../compartilhado/plataforma/relatorios/index.js';
import { agruparPor, levarDestaques, trocarConta } from '@/domain/makRelatorios/editor';
import TabelaDoRelatorio from '@/components/makRelatorios/TabelaDoRelatorio';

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
const abrirTela = async (endereco = '/makstudio?parte=relatorios&tabela=1') => {
  const { default: MakStudio } = await import('@/pages/MakStudio');
  const { default: AvisosHost } = await import('@/components/common/MaikeAvisosHost');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  render(<MemoryRouter initialEntries={[endereco]}><QueryClientProvider client={cliente}><MakStudio /><AvisosHost /><Endereco /></QueryClientProvider></MemoryRouter>);
};
const endereco = () => screen.getByTestId('endereco').textContent;
const aba = (nome) => clicar(screen.getByRole('tab', { name: nome }));
const naLista = async (nome) => (await screen.findByText(nome)).closest('tr');
const texto = (el) => el.textContent.replace(/\s/g, ' ').trim();



const existe = /** @type {any} */ (EXISTE);
const fazer = (doc, a) => { const r = /** @type {any} */ (aplicarNoRelatorio(doc, a)); if (!r.ok) throw new Error(JSON.stringify(r)); return r.definicao; };
const FAIXAS = [{ coluna: 'custo', quando: 'a_partir', valor: '1000', cor: 'amarelo' }, { coluna: 'custo', quando: 'a_partir', valor: '5000', cor: 'vermelho' }, { coluna: 'custo', quando: 'abaixo', valor: '100', cor: 'verde' }];
const DOC = fazer(relatorioVazio('Gasto'), [
  { op: 'escolher_dados', fonte: 'patrimonio.abastecimentos' }, { op: 'definir_periodo', periodo: { tipo: 'ano_ate_hoje' } }, { op: 'agrupar', grupos: [{ campo: 'bem' }] },
  { op: 'definir_colunas', colunas: [{ id: 'custo', nome: 'Custo', conta: 'soma', campo: 'custo' }, { id: 'quantos', nome: 'Quantos', conta: 'contagem' }] }, { op: 'destacar', destaques: FAIXAS },
]);
const problemas = (doc) => conferirRelatorio(doc, { existe }).problemas.map((p) => [p.codigo, p.impede]);
const linha = (bem, data, custo) => ({ bem, data, custo, custo__moeda: 'BRL', moeda: 'BRL' });
const LINHAS = [linha('TRATOR 01', '2026-03-10', '6000'), linha('TRATOR 02', '2026-03-11', '1000'), linha('TRATOR 02', '2026-04-11', '500'), linha('MOTO 03', '2026-04-12', '99.99'), linha('CARRO 04', '2026-04-12', '400')];
const montar = (doc) => montarRelatorio(doc, { linhas: LINHAS, anteriores: null }, { existe, hoje: '2026-12-24' });
const pintados = () => [...document.querySelectorAll('.mk-rel__cor')].map((x) => `${texto(x)} ${x.className.split('is-')[1]}`);

describe('a cor de um número', () => {
  it('a faixa mais perto dele, com o limite dentro de "a partir de" e fora de "abaixo de"', () => {
    const cor = (v) => corDoNumero(/** @type {any} */ (FAIXAS), 'custo', v);
    expect(['12000', '5000', '4999.99', '1000', '999.99', '100', '99.999', '-3', null, ''].map(cor)).toEqual(['vermelho', 'vermelho', 'amarelo', 'amarelo', null, null, 'verde', 'verde', null, null]);
    expect(corDoNumero(/** @type {any} */ (FAIXAS), 'quantos', '12000')).toBeNull();
    expect(corDoNumero(undefined, 'custo', '1')).toBeNull();
  });
});

describe('o documento', () => {
  it('passa como está, diz em palavras e recusa o que não é destaque', () => {
    expect(problemas(DOC)).toEqual([]);
    expect(resumirRelatorio(DOC, existe).find((l) => l.rotulo === 'Destaca')?.valor).toBe('Custo a partir de 1.000 em amarelo, Custo a partir de 5.000 em vermelho e Custo abaixo de 100 em verde');
    const com = (d) => ({ ...DOC, destaques: [{ ...FAIXAS[0], ...d }] });
    for (const d of [{ cor: 'azul' }, { quando: 'igual' }, { valor: 10 }, { valor: '1.000,5' }, { outro: 1 }]) expect(problemas(com(d))).toEqual([['formato', 'rascunho']]);
    expect(problemas(com({ coluna: 'nao_ha' }))).toEqual([['campo_desconhecido', 'publicacao']]);
    expect(problemas(com({ coluna: 'bem' }))).toEqual([['campo_desconhecido', 'publicacao']]);
    expect(problemas({ ...DOC, destaques: [FAIXAS[0], { ...FAIXAS[0], valor: '1000.0', cor: 'verde' }] })).toEqual([['repetido', 'publicacao']]);
  });

  it('a coluna que sai leva os destaques dela; trocar de lista tira todos; quem não vê a coluna não recebe', () => {
    expect(fazer(DOC, [{ op: 'remover_coluna', id: 'custo' }]).destaques).toBeUndefined();
    expect(fazer(DOC, [{ op: 'escolher_dados', fonte: 'financeiro.titulos' }]).destaques).toBeUndefined();
    expect(fazer(DOC, [{ op: 'destacar', destaques: [] }]).destaques).toBeUndefined();
    expect(fazer(DOC, agruparPor(DOC, existe, [{ campo: 'bem' }, { campo: 'data', por: 'mes' }])).destaques).toEqual(FAIXAS);
    const f = existe.fontes['patrimonio.abastecimentos'];
    const sem = { ...existe, fontes: { ...existe.fontes, 'patrimonio.abastecimentos': { ...f, campos: f.campos.filter((c) => c.id !== 'custo') } } };
    const { doc } = paraQuemAbre(DOC, sem);
    expect(doc.destaques).toEqual([]);
    expect(conferirRelatorio(doc, { existe: sem }).ok).toBe(true);
  });
});

describe('a cor segue a conta', () => {
  const mudar = (doc, a) => { const depois = fazer(doc, a); const { alteracoes, saiu } = levarDestaques(doc, depois, existe); return { doc: alteracoes.length ? fazer(depois, alteracoes) : depois, saiu }; };
  it('trocada por parte do total, a cor vai com os reais para a coluna da soma, e nunca vale como porcentagem', () => {
    const r = mudar(DOC, trocarConta(DOC, existe, 'custo', 'percentual'));
    const soma = r.doc.colunas.find((c) => c.conta === 'soma');
    expect([soma.id === 'custo', r.doc.destaques.map((d) => d.coluna), r.saiu]).toEqual([false, [soma.id, soma.id, soma.id], []]);
    expect(problemas(r.doc)).toEqual([]);
  });
  it('trocada por outra conta de dinheiro, fica; virando data, sai e diz', () => {
    expect(mudar(DOC, trocarConta(DOC, existe, 'custo', 'media')).doc.destaques).toEqual(FAIXAS);
    const datas = fazer(DOC, [{ op: 'coluna', coluna: { id: 'dias', conta: 'contagem_distinta', campo: 'data' } }, { op: 'destacar', destaques: [{ ...FAIXAS[0], coluna: 'dias', valor: '5' }] }]);
    const r = mudar(datas, trocarConta(datas, existe, 'dias', 'maximo'));
    expect([r.doc.destaques, r.saiu.length, problemas(r.doc)]).toEqual([undefined, 1, []]);
  });
  it('juntar a lista muda o número: a cor sai e a tela diz; tirar a coluna não avisa', () => {
    const lista = fazer(relatorioVazio('L'), [{ op: 'escolher_dados', fonte: 'patrimonio.abastecimentos' }, { op: 'definir_periodo', periodo: { tipo: 'mes_ate_hoje' } }, { op: 'definir_colunas', colunas: [{ id: 'custo', campo: 'custo' }, { id: 'data', campo: 'data' }] }, { op: 'destacar', destaques: FAIXAS }]);
    expect(mudar(lista, agruparPor(lista, existe, [{ campo: 'bem' }]))).toEqual({ doc: expect.not.objectContaining({ destaques: expect.anything() }), saiu: ['Custo'] });
    expect(mudar(lista, [{ op: 'remover_coluna', id: 'custo' }]).saiu).toEqual([]);
    expect(mudar(lista, [{ op: 'destacar', destaques: FAIXAS.slice(1) }])).toMatchObject({ doc: { destaques: FAIXAS.slice(1) }, saiu: [] });
    expect(mudar(DOC, agruparPor(DOC, existe, [{ campo: 'combustivel' }])).doc.destaques).toEqual(FAIXAS);
  });
});

describe('a tabela', () => {
  const mostrar = (doc) => { const r = montar(doc); render(<TabelaDoRelatorio colunas={r.colunas} linhas={r.linhas} total={r.total} destaques={doc.destaques} />); };
  it('pinta as linhas, e nunca o total', () => {
    mostrar({ ...DOC, totais: true });
    expect(pintados().sort()).toEqual(['R$ 1.500,00 (Amarelo) amarelo', 'R$ 6.000,00 (Vermelho) vermelho', 'R$ 99,99 (Verde) verde']);
    expect(texto(screen.getByTestId('relatorio-total'))).toContain('R$ 7.999,99');
  });
  it('no cruzado, cada célula pela conta dela, sem a coluna de total', () => {
    mostrar(fazer({ ...DOC, totais: true }, [{ op: 'agrupar', grupos: [{ campo: 'bem' }, { campo: 'data', por: 'mes' }] }, { op: 'cruzar', grupo: 'data_mes' }]));
    expect(pintados().sort()).toEqual(['R$ 1.000,00 (Amarelo) amarelo', 'R$ 6.000,00 (Vermelho) vermelho', 'R$ 99,99 (Verde) verde']);
  });
});

describe('na tela', () => {
  const { destaques: _d, ...DOC_SEM } = DOC;
  it('cria pela janela da coluna, com valor e cor, e some ao tirar', async () => {
    await servidor.semear(DOC_SEM, 'so_eu');
    await abrirTela();
    const item = await naLista('Gasto');
    await act(async () => { fireEvent.doubleClick(item); });
    await screen.findByTestId('relatorio-tabela');
    await aba('Mudar');
    await clicar(within((await screen.findAllByTestId('relatorio-coluna'))[0]).getByTitle('Mudar o título'));
    const janela = await screen.findByTestId('relatorio-janela-coluna');
    await clicar(within(janela).getByTestId('relatorio-destacar'));
    const valor = await within(janela).findByTestId('relatorio-destaque-valor');
    const entrada = valor.matches('input') ? valor : valor.querySelector('input');
    await act(async () => { fireEvent.change(entrada, { target: { value: '1.000' } }); });
    await escolherOpcao(within(janela).getByRole('combobox', { name: 'Cor' }), 'Verde');
    await waitFor(() => expect(document.querySelectorAll('.mk-rel__previa .mk-rel__cor.is-verde').length).toBeGreaterThan(0));
    // Apagar tudo e sair devolve o número de antes, e não o último algarismo.
    await act(async () => { fireEvent.blur(entrada); });
    for (const value of ['1.00', '1', '']) await act(async () => { fireEvent.change(entrada, { target: { value } }); });
    await act(async () => { fireEvent.blur(entrada); });
    expect(entrada.value).toBe('1.000');
    await escolherOpcao(within(janela).getByRole('combobox', { name: 'Cor' }), 'Tirar');
    await waitFor(() => expect(document.querySelectorAll('.mk-rel__cor')).toHaveLength(0));
    expect(within(janela).queryByTestId('relatorio-destaque-valor')).toBeNull();
  });
});

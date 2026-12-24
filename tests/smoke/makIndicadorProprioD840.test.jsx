/**
 * D-PROD-840 — o indicador que a pessoa cria: nasce do total de um relatório, com meta, e aparece na lista de indicadores e nas
 * automações. O serviço, a conferência e a conta são os reais, em memória; o caminho contra o banco está em
 * plataformaIndicadorDaPessoa.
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
import { aplicarNoRelatorio, conferirRelatorio, paraQuemAbre, relatorioVazio, resumirRelatorio } from '../../compartilhado/plataforma/relatorios/index.js';
import { aplicarNaAutomacao, automacaoVazia, conferirAutomacao } from '../../compartilhado/plataforma/automacoes/index.js';
import { agruparPor, escolherDados, mudarIndicador, mudarMeta, opcoesDeIndicador, virarIndicador } from '@/domain/makRelatorios/editor';
import { metaNaTela, parteDaMeta, relatorioDoIndicador, sentidoDaMeta } from '@/domain/makRelatorios/indicador';
import { escolherOlhar } from '@/domain/makAutomacoes/editor';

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

/** Contas a pagar e a receber só se somam com um lado escolhido. */
const soAPagar = (d) => fazer(d, [{ op: 'definir_condicao', condicao: { campo: 'direcao', op: 'igual', valor: 'PAGAR' } }]);
describe('do toque para o rascunho', () => {
  it('o relatório agrupado usa o primeiro total; a lista ganha a soma do primeiro número', () => {
    const agrupado = documentoPronto('combustivel');
    expect(virarIndicador(agrupado, existe)).toEqual([{ op: 'definir_indicador', indicador: { coluna: opcoesDeIndicador(agrupado, existe)[0].value } }]);
    const vazio = relatorioVazio('Contas');
    const lista = soAPagar(fazer(vazio, escolherDados(vazio, existe, 'financeiro.titulos')));
    const com = fazer(lista, virarIndicador(lista, existe));
    expect(com.colunas.find((c) => c.id === com.indicador.coluna).total).toBe('soma');
    expect(conferirRelatorio(com, { existe }).problemas).toEqual([]);
  });
  it('quem está criando um indicador continua criando ao trocar de lista; a meta entra e sai', () => {
    const novo = { ...relatorioVazio('Novo indicador'), indicador: { coluna: '' } };
    const d = fazer(novo, escolherDados(novo, existe, 'patrimonio.abastecimentos'));
    expect(d.indicador.coluna).not.toBe('');
    expect(conferirRelatorio(d, { existe }).problemas).toEqual([]);
    const comMeta = fazer(d, mudarIndicador(d, { meta: { valor: '5000', quando: 'ate' } }));
    expect(comMeta.indicador).toEqual({ coluna: d.indicador.coluna, meta: { valor: '5000', quando: 'ate' } });
    expect(fazer(comMeta, mudarIndicador(comMeta, { meta: null })).indicador).toEqual(d.indicador);
  });
  it('a meta de um indicador que já vem pronto: entra, muda, sai, e vai embora com ele (D-PROD-854)', () => {
    const d = documentoPronto('combustivel');
    const [a, b] = d.indicadores;
    let x = fazer(d, mudarMeta(d, a, { valor: '20000', quando: 'ate' }));
    x = fazer(x, mudarMeta(x, b, { valor: '9', quando: 'a_partir' }));
    expect(x.metas).toEqual({ [a]: { valor: '20000', quando: 'ate' }, [b]: { valor: '9', quando: 'a_partir' } });
    expect(conferirRelatorio(x, { existe }).problemas).toEqual([]);
    expect(resumirRelatorio(x, existe).find((l) => l.rotulo === 'No alto').valor).toContain('(meta: até 20.000)');
    // Tirar o indicador leva a meta dele; trocar só a lista não mexe nas outras.
    const semA = fazer(x, [{ op: 'escolher_indicadores', ids: [b] }]);
    expect(semA.metas).toEqual({ [b]: { valor: '9', quando: 'a_partir' } });
    expect('metas' in fazer(semA, mudarMeta(semA, b, null))).toBe(false);
    expect('metas' in fazer(x, escolherDados(x, existe, 'financeiro.titulos'))).toBe(false);
    // Uma meta nova não apaga a das outras, e quem não vê o indicador não lê a meta dele.
    expect(fazer(semA, [{ op: 'escolher_indicadores', ids: [a, b], metas: { [a]: { valor: '1', quando: 'ate' } } }]).metas).toEqual({ [a]: { valor: '1', quando: 'ate' }, [b]: { valor: '9', quando: 'a_partir' } });
    expect(resumirRelatorio(x, { ...existe, indicadores: {} }).find((l) => l.rotulo === 'No alto').valor).not.toContain('meta');
    // Quem não vê o indicador abre o relatório sem ele e sem a meta dele.
    const { [a]: _fora, ...indicadores } = existe.indicadores;
    const { doc } = paraQuemAbre(x, { ...existe, indicadores });
    expect([doc.indicadores.includes(a), doc.metas]).toEqual([false, { [b]: { valor: '9', quando: 'a_partir' } }]);
    expect(conferirRelatorio(x, { existe }).ok && conferirRelatorio({ ...x, metas: { nada: { valor: '1', quando: 'ate' } } }, { existe }).guardavel).toBe(false);
  });
  it('o aplicativo instalado que ainda não conhece uma parte nova abre e guarda; o servidor continua recusando o que não conhece', () => {
    const doc = { ...documentoPronto('combustivel'), parte_de_amanha: { a: 1 } };
    expect(conferirRelatorio(doc, { existe }).guardavel).toBe(false);
    expect(conferirRelatorio(doc, { existe, daTela: true }).ok).toBe(true);
    const dentro = { ...documentoPronto('combustivel'), metas: { [doc.indicadores[0]]: { valor: '1', quando: 'ate', cor: 'x' } }, destaques: [{ coluna: 'total_custo', quando: 'a_partir', valor: '1', cor: 'verde', icone: 'x' }] };
    dentro.grafico = { ...dentro.grafico, empilhar: true };
    expect(conferirRelatorio(dentro, { existe }).problemas.map((p) => p.caminho.split(/[.[]/)[0]).sort()).toEqual(['destaques', 'grafico', 'metas']);
    expect(conferirRelatorio(dentro, { existe, daTela: true }).problemas).toEqual([]);
    const regra = { ...automacaoVazia('Regra'), parte_de_amanha: 1 };
    const acusa = (o) => conferirAutomacao(regra, { existe, ...o }).problemas.some((p) => p.caminho === 'parte_de_amanha');
    expect([acusa({}), acusa({ daTela: true })]).toEqual([true, false]);
  });
  it('a tela põe a meta no indicador do alto', async () => {
    const d = documentoPronto('combustivel');
    const mudar = vi.fn();
    const { EtapaOrdem } = await import('@/components/makRelatorios/EtapasDoRelatorio');
    const mesa = (doc) => /** @type {any} */ ({ doc, existe, campos: existe.fontes[doc.fonte].campos, mudar });
    const { rerender } = render(<EtapaOrdem mesa={mesa(d)} />);
    const [a] = d.indicadores;
    await clicar(screen.getByTestId('relatorio-mais-meta'));
    await clicar(await within(await screen.findByTestId('relatorio-mais-meta-itens')).findByText(existe.indicadores[a].nome));
    expect(mudar).toHaveBeenLastCalledWith(mudarMeta(d, a, { valor: '0', quando: 'ate' }));
    const com = fazer(d, mudarMeta(d, a, { valor: '20000', quando: 'ate' }));
    rerender(<EtapaOrdem mesa={mesa(com)} />);
    expect(screen.getByText(`Meta de ${existe.indicadores[a].nome}`)).toBeTruthy();
    const campo = screen.getByTestId(`relatorio-meta-${a}`);
    await act(async () => { fireEvent.change(campo.matches('input') ? campo : within(campo).getByRole('textbox'), { target: { value: '15.000' } }); });
    expect(mudar).toHaveBeenLastCalledWith(mudarMeta(com, a, { valor: '15000', quando: 'ate' }));
  });
  it('agrupar e desagrupar levam o indicador e a meta para a coluna que mede o mesmo', () => {
    const vazio = relatorioVazio('Gasto');
    let d = soAPagar(fazer(vazio, escolherDados(vazio, existe, 'financeiro.titulos')));
    d = fazer(d, virarIndicador(d, existe));
    d = fazer(d, mudarIndicador(d, { meta: { valor: '100', quando: 'ate' } }));
    const campo = d.colunas.find((c) => c.id === d.indicador.coluna).campo;
    const grupo = fazer(d, agruparPor(d, existe, [{ campo: 'parceiro' }]));
    expect(grupo.colunas.find((c) => c.id === grupo.indicador?.coluna)).toMatchObject({ conta: 'soma', campo });
    expect(grupo.indicador.meta).toEqual({ valor: '100', quando: 'ate' });
    const devolta = fazer(grupo, agruparPor(grupo, existe, []));
    expect(devolta.colunas.find((c) => c.id === devolta.indicador?.coluna)).toMatchObject({ total: 'soma', campo });
    expect(devolta.indicador.meta).toEqual({ valor: '100', quando: 'ate' });
    for (const x of [grupo, devolta]) expect(conferirRelatorio(x, { existe }).problemas).toEqual([]);
    expect(agruparPor({ ...d, indicador: undefined }, existe, [{ campo: 'parceiro' }]).some((a) => a.op === 'definir_indicador')).toBe(false);
  });
  it('a meta em palavras, e a cor só onde o sentido é certo', () => {
    const i = (quando, bateu) => ({ moeda: 'BRL', casas: 2, meta: { valor: '5000', quando, percentual: '82.0', bateu } });
    expect([metaNaTela(i('ate', true)).replace(/\s/g, ' '), parteDaMeta(i('ate', true))]).toEqual(['Até R$ 5.000,00', '82,0%']);
    expect([['ate', true], ['ate', false], ['a_partir', true], ['a_partir', false]].map(([q, b]) => sentidoDaMeta(i(q, b)))).toEqual(['bom', 'ruim', 'bom', null]);
    expect([relatorioDoIndicador({ relatorio: { de: 'salvo', id: 'x' } }), relatorioDoIndicador({ relatorio: { de: 'publicado', id: 'y' } }), relatorioDoIndicador({})]).toEqual(['g:x', 'd:y', null]);
  });
  it('a automação que olha para ele começa no período dele, e compara com a meta', () => {
    const meu = { ...existe, indicadores: { ...existe.indicadores, 'proprio.d_1': { nome: 'Gasto', modulo: 'financeiro', tipo: 'decimal', casas: 2, grandeza: { dinheiro: 1 }, com_periodo: true, recortes: [], proprio: true, periodo_padrao: { tipo: 'ano_atual' }, meta: { valor: '5000', quando: 'ate' } } } };
    const alteracoes = escolherOlhar(automacaoVazia('Regra'), meu, 'i:proprio.d_1');
    expect(alteracoes).toEqual([{ op: 'olhar_indicador', indicador: 'proprio.d_1', periodo: { tipo: 'ano_atual' } }]);
    const r = /** @type {any} */ (aplicarNaAutomacao(automacaoVazia('Regra'), [{ op: 'no_horario', hora: 7 }, ...alteracoes, { op: 'definir_condicao', condicao: { campo: 'valor', op: 'maior', valor: { campo: 'meta' } } }, { op: 'avisar', aviso: { categoria: 'financeiro', prioridade: 'normal', titulo: 'Passou', texto: '{valor}' } }]));
    expect(conferirAutomacao(r.definicao, { existe: meu }).problemas).toEqual([]);
  });
});

describe('na tela', () => {
  it('Novo, na lista de indicadores, começa um; guardado, aparece na lista com a meta e abre o relatório', async () => {
    await abrirTela('/makstudio?parte=relatorios&ver=indicadores');
    await naLista('Custo de combustível');
    expect(screen.queryByText('Meta')).toBeNull();
    await clicar((await screen.findAllByRole('button', { name: /Novo/ }))[0]);
    await screen.findByTestId('relatorio-detalhe');
    await escolherOpcao(screen.getByRole('combobox', { name: 'Olhar' }), 'Abastecimentos');
    expect(screen.getByRole('switch', { name: 'Usar como indicador' })).toBeChecked();
    await escolherOpcao(screen.getByRole('combobox', { name: 'Meta' }), 'Não passar de');
    await act(async () => { fireEvent.change(screen.getByRole('textbox', { name: /Valor da meta/ }), { target: { value: '5.000' } }); });
    expect(screen.getByTestId('relatorio-em-palavras')).toHaveTextContent(/com meta: até 5\.000/);
    await clicar(screen.getByRole('button', { name: /[Ss]ó para mim/ }));
    await waitFor(() => expect(servidor.gravacoes.length).toBe(1));
    await clicar(screen.getByTestId('voltar-do-aparelho'));
    const linha = await naLista('Novo indicador');
    expect(linha).toHaveTextContent(/Até/);
    expect(linha.querySelector('.is-bom, .is-ruim')).not.toBeNull();
    await act(async () => { fireEvent.doubleClick(linha); });
    expect(texto(await screen.findByTestId('indicador-janela'))).toContain('Meta');
    await clicar(screen.getByTestId('indicador-relatorio'));
    await screen.findByTestId('relatorio-detalhe');
    expect(endereco()).toContain('relatorio=g');
    expect(backend.chamadas.find((c) => c.path === '/plataforma/indicadores').query).toMatchObject({ empresa_id: 'emp-1' });
  });
  it('o relatório que não responde fica sem valor, e os do sistema continuam; a busca não refaz as colunas', async () => {
    const pronto = documentoPronto('combustivel');
    await servidor.semear({ ...pronto, nome: 'Meu gasto', indicador: { coluna: opcoesDeIndicador(pronto, existe)[0].value, meta: { valor: '-100', quando: 'a_partir' } } }, 'todos');
    const { responder } = servidor;
    servidor.responder = (req) => (req.path === '/plataforma/indicadores/valores' && String(req.query).includes('proprio.') ? { status: 500, body: {} } : responder(req));
    await abrirTela('/makstudio?parte=relatorios&ver=indicadores');
    expect(await naLista('Custo de combustível')).toHaveTextContent(/R\$/);
    expect(within(await naLista('Meu gasto')).getByRole('img', { name: /dados demais/ })).toBeTruthy();
    const meta = () => screen.getAllByText('Meta').length;
    expect(meta()).toBeGreaterThan(0);
    await clicar(screen.getByRole('button', { name: 'Abrir pesquisa' }));
    await act(async () => { fireEvent.change(await screen.findByPlaceholderText(/Buscar indicadores/), { target: { value: 'custo de comb' } }); });
    await act(async () => { fireEvent.keyDown(screen.getByPlaceholderText(/Buscar indicadores/), { key: 'Enter' }); });
    await waitFor(() => expect(screen.queryByText('Meu gasto')).toBeNull());
    expect(meta()).toBeGreaterThan(0);
  });
  it('a meta pode ser negativa: o saldo que não pode cair mais', async () => {
    const pronto = documentoPronto('combustivel');
    const chave = await servidor.semear({ ...pronto, indicador: { coluna: opcoesDeIndicador(pronto, existe)[0].value, meta: { valor: '5', quando: 'a_partir' } } }, 'todos');
    await abrirTela(`/makstudio?parte=relatorios&relatorio=${encodeURIComponent(chave)}`);
    await screen.findByTestId('relatorio-detalhe');
    await clicar(screen.getByRole('tab', { name: 'Montar' }));
    await act(async () => { fireEvent.change(screen.getByRole('textbox', { name: /Valor da meta/ }), { target: { value: '-100' } }); });
    expect(screen.getByTestId('relatorio-em-palavras')).toHaveTextContent(/a partir de -100/);
  });
  it('desligar tira o indicador, e o relatório continua', async () => {
    const pronto = documentoPronto('combustivel');
    const chave = await servidor.semear({ ...pronto, indicador: { coluna: opcoesDeIndicador(pronto, existe)[0].value } }, 'todos');
    await abrirTela(`/makstudio?parte=relatorios&relatorio=${encodeURIComponent(chave)}`);
    await screen.findByTestId('relatorio-detalhe');
    await clicar(screen.getByRole('tab', { name: 'Montar' }));
    await clicar(screen.getByRole('switch', { name: 'Usar como indicador' }));
    expect(screen.queryByRole('combobox', { name: 'O total de' })).toBeNull();
    expect(texto(screen.getByTestId('relatorio-em-palavras'))).not.toContain('Indicador');
  });
});

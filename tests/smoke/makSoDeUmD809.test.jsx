/** D-PROD-809 — a automação e o relatório de uma máquina, de um produto ou de um depósito só: escolhe na lista, e o código entra no recorte. */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import EXISTE from '../apoio/montadorDasAutomacoes.js';
import { gerarRelatorio, nomeNoCadastro, paginaDoCadastro } from '@/services/makRelatoriosService';
import * as estoque from '@/apis/estoque-consulta';
import EtapaSe from '@/components/makAutomacoes/EtapaSe';
import SoDeUm, { separaPor } from '@/components/makRelatorios/SoDeUm';
import { acertarAcoes, escolherOlhar } from '@/domain/makAutomacoes/editor';
import { aplicarNaAutomacao, automacaoVazia, camposDaRegra, conferirAutomacao } from '../../compartilhado/plataforma/automacoes/index.js';

const PRODUTOS = [{ id: 'p1', nome: 'DIESEL', locais_estoque_ids: ['l1'] }, { id: 'p2', nome: 'SAL', locais_estoque_ids: ['l2'] }];
const DEPOSITOS = [{ id: 'l1', nome: 'GALPÃO' }, { id: 'l2', nome: 'CURRAL' }];
const pagina = (itens) => ({ itens, has_more: false, next_cursor: null });
vi.mock('@/services/bemPatrimonialService', async (original) => ({ ...(await original()), listarBensPagina: vi.fn(async () => ({ items: [{ id: 'b1', nome: 'TRATOR 01' }], has_more: false, next_cursor: null })) }));
// As listas de quem só vê o estoque: as de lançar pediriam a permissão de entrada ou de saída.
vi.mock('@/apis/estoque-consulta', async (original) => ({
  ...(await original()), listOpcoesProdutosEstoque: vi.fn(async () => pagina(PRODUTOS)), listOpcoesLocaisEstoque: vi.fn(async () => pagina(DEPOSITOS)),
  listSaldoEstoque: vi.fn(async (f) => pagina(DEPOSITOS.filter((d) => PRODUTOS.find((x) => x.id === f.produto_id)?.locais_estoque_ids.includes(d.id)).map((d) => ({ produto_id: f.produto_id, local_estoque_id: d.id, local_estoque_nome: d.nome, quantidade: '0' })))),
}));
vi.mock('@/services/makRelatoriosService', async (original) => ({ ...(await original()), nomeNoCadastro: vi.fn(async (_e, campo) => ({ bem_id: 'CAMINHÃO', produto_id: 'SAL' })[campo] ?? ''), paginaDoCadastro: vi.fn(async () => pagina([{ id: 'p7', nome: 'MILHO' }])) }));

const existe = /** @type {any} */ (EXISTE);
const fazer = (doc, alteracoes) => { const r = /** @type {any} */ (aplicarNaAutomacao(doc, alteracoes)); if (!r.ok) throw new Error(JSON.stringify(r)); return r.definicao; };
const olhando = (escolha) => { const d = fazer(automacaoVazia('Teste'), [{ op: 'no_horario', hora: 7 }]); const e = fazer(d, escolherOlhar(d, existe, escolha)); return fazer(e, acertarAcoes(e, existe)); };
const clicar = (el) => act(async () => { fireEvent.click(el); });
const comConsultas = (filho) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{filho}</QueryClientProvider>);
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe('na automação', () => {
  let doc;
  const Tela = ({ inicio }) => {
    const [d, setD] = React.useState(inicio);
    doc = d;
    return <EtapaSe mesa={/** @type {any} */ ({ doc: d, existe, campos: camposDaRegra(d, existe), pessoas: [], empresaId: 'e1' })} mudar={(a) => { if (a.length) setD(fazer(d, a)); }} />;
  };
  const escolher = async (qual, nome) => {
    await clicar(screen.getByTestId('automacao-so-de-mais'));
    await clicar(await within(await screen.findByTestId('automacao-so-de-mais-itens')).findByText(qual));
    await clicar(await screen.findByTestId('automacao-so-de-bem_id'));
    await clicar(await screen.findByText(nome));
  };
  it('o indicador de uma máquina só: o recorte entra, o período fica, e limpar tira', async () => {
    comConsultas(<Tela inicio={olhando('i:patrimonio.custo_combustivel')} />);
    const { periodo } = doc.olhar;
    await escolher('Máquina ou bem', 'TRATOR 01');
    expect(doc.olhar).toEqual({ indicador: 'patrimonio.custo_combustivel', periodo, recorte: { bem_id: 'b1' } });
    expect(conferirAutomacao(doc, { existe }).problemas.filter((p) => p.caminho.startsWith('olhar'))).toEqual([]);
    expect(screen.getByTestId('automacao-so-de-bem_id')).toHaveTextContent('TRATOR 01');
    await clicar(screen.getByRole('button', { name: /Limpar/ }));
    expect('recorte' in doc.olhar).toBe(false);
  });
  it('a lista de abastecimentos também; a de tarefas não oferece', async () => {
    comConsultas(<Tela inicio={olhando('f:patrimonio.abastecimentos')} />);
    await escolher('Máquina ou bem', 'TRATOR 01');
    expect(doc.olhar.recorte).toEqual({ bem_id: 'b1' });
    cleanup();
    comConsultas(<Tela inicio={olhando('f:tarefas.lancamentos')} />);
    expect(screen.queryByTestId('automacao-so-de-mais')).toBeNull();
  });
  it('reaberta, mostra o nome lido do cadastro', async () => {
    const d = olhando('i:patrimonio.custo_combustivel');
    comConsultas(<Tela inicio={fazer(d, [{ op: 'olhar_indicador', ...d.olhar, recorte: { bem_id: 'b9' } }])} />);
    await waitFor(() => expect(screen.getByTestId('automacao-so-de-bem_id')).toHaveTextContent('CAMINHÃO'));
    expect(nomeNoCadastro).toHaveBeenCalledWith('e1', 'bem_id', 'b9');
  });
});

describe('produto e depósito juntos', () => {
  let recorte;
  const Tela = ({ inicio = {} }) => { const [r, setR] = React.useState(inicio); recorte = r; return <SoDeUm sempre aceitos={['produto_id', 'local_id']} recorte={r} empresaId="e1" onChange={setR} testId="x" />; };
  it('com o produto escolhido, só os depósitos que têm aquele produto; trocar o produto tira o depósito que não o tem', async () => {
    comConsultas(<Tela />);
    await clicar(screen.getByTestId('x-produto_id'));
    await clicar(await screen.findByText('DIESEL'));
    await clicar(screen.getByTestId('x-local_id'));
    await clicar(await screen.findByText('GALPÃO'));
    expect(screen.queryByText('CURRAL')).toBeNull();
    expect(recorte).toEqual({ produto_id: 'p1', local_id: 'l1' });
    expect(estoque.listOpcoesLocaisEstoque).not.toHaveBeenCalled();
    await clicar(screen.getByTestId('x-produto_id'));
    await clicar(await screen.findByText('SAL'));
    expect(recorte).toEqual({ produto_id: 'p2' });
  });
  it('reaberto só com o código do produto, a lista de depósitos continua a dele', async () => {
    comConsultas(<Tela inicio={{ produto_id: 'p2' }} />);
    await waitFor(() => expect(screen.getByTestId('x-produto_id')).toHaveTextContent('SAL'));
    await clicar(screen.getByTestId('x-local_id'));
    expect(await screen.findByText('CURRAL')).toBeInTheDocument();
    // Os que têm registro do produto, mesmo com saldo zero.
    expect(vi.mocked(estoque.listSaldoEstoque).mock.calls.at(-1)[0]).toMatchObject({ empresa_id: 'e1', produto_id: 'p2', somente_com_saldo: 'false' });
  });
  it('quem vê Produtos mas não o Estoque escolhe da lista do cadastro; com outro erro, não', async () => {
    const recusado = Object.assign(new Error('x'), { cause: { code: 'ACAO_NAO_PERMITIDA' } });
    vi.mocked(estoque.listOpcoesProdutosEstoque).mockRejectedValue(recusado);
    comConsultas(<Tela />);
    await clicar(screen.getByTestId('x-produto_id'));
    await clicar(await screen.findByText('MILHO'));
    expect(recorte).toEqual({ produto_id: 'p7' });
    expect(vi.mocked(paginaDoCadastro).mock.calls[0].slice(0, 2)).toEqual(['e1', 'produto_id']);
    // Com o produto escolhido, a lista de depósitos nunca vem inteira.
    vi.mocked(estoque.listSaldoEstoque).mockRejectedValueOnce(recusado);
    await clicar(screen.getByTestId('x-local_id'));
    await waitFor(() => expect(estoque.listSaldoEstoque).toHaveBeenCalled());
    expect(vi.mocked(paginaDoCadastro).mock.calls.every((c) => c[1] === 'produto_id')).toBe(true);
    vi.mocked(estoque.listOpcoesProdutosEstoque).mockResolvedValue(pagina(PRODUTOS));
  });
  it('só separa pelo que a lista ou o indicador aceita', () => {
    expect(separaPor(['bem_id', 'parceiro_id'])).toEqual(['bem_id']);
    expect(separaPor(undefined)).toEqual([]);
    expect(typeof gerarRelatorio).toBe('function');
  });
});

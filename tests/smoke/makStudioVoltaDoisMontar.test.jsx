/** Segunda volta da revisão do MAK Studio, nas telas de montar: abrir e salvar sem mexer, o que se perde enquanto outra coisa grava, e o que falta para publicar. Dados inventados. */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';
import JanelaDaLista from '@/components/makStudio/JanelaDaLista';
import JanelaDoCampo from '@/components/makStudio/JanelaDoCampo';
import JanelaDoCampoDoItem from '@/components/makStudio/JanelaDoCampoDoItem';
import JanelaDoEfeito from '@/components/makStudio/JanelaDoEfeito';
import JanelaDoNome from '@/components/makStudio/JanelaDoNome';
import { JanelaDaPassagem } from '@/components/makStudio/JanelasDasEtapas';
import { useMesaDoStudio } from '@/components/makStudio/useMesaDoStudio';
import { comTotaisEmDia } from '@/domain/makStudio/listaDeItens';
import { oQueFalta } from '@/domain/makStudio/oQueFalta';
import { listarDoStudio } from '@/services/makStudioService';
import * as S from '../../compartilhado/makStudio/index.js';
import { OPERACOES_DO_MODULO, aplicarNaDefinicao } from '../../compartilhado/makStudio/alteracoes.js';
import { duplicarCampo } from '../../compartilhado/makStudio/copia.js';
import { conferirModulo } from '../../compartilhado/makStudio/definicao.js';
import { CATALOGO_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/maike.js';
import { MODELOS_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/modelos/index.js';
import { pecasDoModelo } from '../../compartilhado/makStudio/modelos.js';

vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: 'cli-1', user: { id: 'u1', nome: 'DONO' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({ ...(await importOriginal()), getCurrentUser: vi.fn(async () => ({ login: 'dono', cliente_id: 'cli-1', role: 'admin' })), carregarPermissaoEfetiva: vi.fn(async () => null) }));

let servidor; let segurar;
beforeEach(async () => {
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear(); window.sessionStorage.clear();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', 'cli-1');
  Element.prototype.scrollIntoView = vi.fn();
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste');
  segurar = null;
  servidor = criarServidorDoStudio();
  instalarBackendFake(async (req) => { if (segurar && req.method !== 'GET') await segurar; return (await servidor.responder(req)) ?? undefined; });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const clicar = (el) => act(async () => { fireEvent.click(el); });
const salvarA = async (Janela, props) => {
  const salvar = vi.fn(async () => null);
  const aoFechar = vi.fn();
  render(<Janela modulos={new Map()} secoes={[]} salvar={salvar} aoFechar={aoFechar} {...props} />);
  return { salvar, aoFechar, tocar: () => clicar(screen.getByRole('button', { name: 'Salvar' })) };
};
const abrirESalvar = async (Janela, props) => { const j = await salvarA(Janela, props); await j.tocar(); return j; };
const modulo = (campos, mais = {}) => ({ ...S.moduloVazio('Frete'), campos, ...mais });
const VEZES_MIL = { op: 'multiplicar', args: [{ campo: 'c_t' }, { valor: '1000' }] };
const TONELADAS = { id: 'c_t', tipo: 'peso', rotulo: 'Toneladas', unidade: 't' };

describe('a medida da conta', () => {
  it('o total em dinheiro do modelo Saída de madeira continua dinheiro ao abrir e salvar', async () => {
    const def = pecasDoModelo(MODELOS_DO_MAIKE[0]).find((p) => p.documento.tipo === 'modulo').documento;
    const { salvar, aoFechar } = await abrirESalvar(JanelaDoCampo, { definicao: def, campo: def.campos.find((c) => c.id === 'c_total') });
    expect(salvar).not.toHaveBeenCalled();
    expect(aoFechar).toHaveBeenCalled();
  });
  it('campo em kg com a conta × 1000 continua em kg ao mudar o nome, e também ao mudar a conta sem tirar a conversão', async () => {
    const campo = { id: 'c_kg', tipo: 'formula', rotulo: 'Quilos', grandeza: 'massa', unidade: 'kg', formula: VEZES_MIL };
    const definicao = modulo([TONELADAS, campo]);
    let j = await salvarA(JanelaDoCampo, { definicao, campo });
    fireEvent.change(screen.getByTestId('studio-campo-nome'), { target: { value: 'Peso' } });
    await j.tocar();
    expect(j.salvar.mock.calls[0][0]).toEqual([{ op: 'alterar_campo', campo: 'c_kg', dados: { rotulo: 'Peso' } }]);
    cleanup();
    j = await salvarA(JanelaDoCampo, { definicao, campo });
    await clicar(screen.getByRole('switch', { name: 'Campo sem preencher vale zero' }));
    await j.tocar();
    expect(Object.keys(j.salvar.mock.calls[0][0][0].dados)).toEqual(['formula']);
  });
  it('sem o fator, a unidade segue a da conta: é o que conserta o campo que não publica', async () => {
    const campo = { id: 'c_kg', tipo: 'formula', rotulo: 'Quilos', grandeza: 'massa', unidade: 'kg', formula: { campo: 'c_t' } };
    const { salvar } = await abrirESalvar(JanelaDoCampo, { definicao: modulo([TONELADAS, campo]), campo });
    expect(salvar.mock.calls[0][0][0].dados).toEqual({ unidade: 't' });
  });
  it('no item também, e o total da lista não troca de unidade', async () => {
    const campo = { id: 'i_kg', tipo: 'formula', rotulo: 'Quilos', grandeza: 'massa', unidade: 'kg', formula: { op: 'multiplicar', args: [{ campo: 'i_t' }, { valor: '1000' }] } };
    const lista = { id: 'c_itens', tipo: 'subtabela', rotulo: 'Itens', campos: [{ ...TONELADAS, id: 'i_t' }, campo] };
    const def = modulo([lista, { id: 'c_total', tipo: 'totalizador', rotulo: 'Total', grandeza: 'massa', unidade: 'kg', total: { itens: 'c_itens', campo: 'i_kg', operacao: 'soma' } }]);
    const { salvar, tocar } = await salvarA(JanelaDoCampoDoItem, { lista, campo, publicado: false });
    fireEvent.change(screen.getByTestId('studio-item-nome'), { target: { value: 'Peso' } });
    await tocar();
    expect(comTotaisEmDia(def, salvar.mock.calls[0][0], [])).toEqual([{ op: 'alterar_campo_do_item', lista: 'c_itens', campo: 'i_kg', dados: { rotulo: 'Peso' } }]);
  });
});

describe('abrir e salvar', () => {
  it('mudar os campos de uma ligação desligada não a liga', async () => {
    const def = modulo([
      { id: 'c_p', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto' }, { id: 'c_d', tipo: 'vinculo', alvo: 'local_estoque', rotulo: 'Depósito' }, { id: 'c_q', tipo: 'quantidade', rotulo: 'Quantidade', grandeza: 'massa', unidade: 'kg' },
    ], { fluxo: {} });
    const item = { id: 'i_s', tipo: 'estoque.saida', ativa: false, liga: { produto: { campo: 'c_p' }, deposito: { campo: 'c_d' }, quantidade: { campo: 'c_q' }, motivo: { fixo: 'Uso' } } };
    let j = await abrirESalvar(JanelaDoEfeito, { definicao: { ...def, integracoes: [item] }, tipo: 'estoque.saida', item });
    expect(j.salvar).not.toHaveBeenCalled();
    cleanup();
    j = await salvarA(JanelaDoEfeito, { definicao: { ...def, integracoes: [item] }, tipo: 'estoque.saida', item });
    fireEvent.change(screen.getByDisplayValue('Uso'), { target: { value: 'Lavoura' } });
    await j.tocar();
    expect(j.salvar.mock.calls[0][0]).toEqual([{ op: 'definir_integracao', item: { ...item, liga: { ...item.liga, motivo: { fixo: 'Lavoura' } } } }]);
  });
  it('o nome, a categoria e o ícone sem mudança não mandam nada, nem põem categoria em quem não tem', async () => {
    const { categoria: _c, ...semCategoria } = modulo([TONELADAS]);
    const mudarJuntos = vi.fn(async () => null);
    const aoFechar = vi.fn();
    render(<JanelaDoNome mesa={{ modulo: semCategoria, aplicativo: null, guardando: false, mudarJuntos }} aoFechar={aoFechar} />);
    await clicar(screen.getByRole('button', { name: 'Salvar' }));
    expect(mudarJuntos).not.toHaveBeenCalled();
    expect(aoFechar).toHaveBeenCalled();
  });
  it('mudar uma passagem a deixa no lugar dela', async () => {
    const def = pecasDoModelo(MODELOS_DO_MAIKE.find((m) => m.nome === 'Ordem de serviço')).find((p) => p.documento.tipo === 'modulo').documento;
    const { passagens } = def.fluxo.etapas;
    const { salvar } = await abrirESalvar(JanelaDaPassagem, { definicao: def, passagem: passagens[0] });
    expect(salvar.mock.calls.flatMap((c) => c[0]).at(-1)?.etapas.passagens ?? passagens).toEqual(passagens);
  });
  it('"hoje" escrito como valor inicial de um texto é recusado na janela, e não só ao publicar', async () => {
    const campo = { id: 'c_x', tipo: 'texto_curto', rotulo: 'Quando', padrao: 'ontem' };
    const { salvar, tocar } = await salvarA(JanelaDoCampo, { definicao: modulo([campo]), campo });
    await clicar(screen.getByTestId('studio-mais-ajustes'));
    fireEvent.change(screen.getByTestId('studio-ajuste-valor'), { target: { value: 'hoje' } });
    await tocar();
    expect(salvar).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toMatch(/O valor inicial não serve/);
  });
});

describe('nomes iguais nos itens', () => {
  it('a lista nova não nasce com dois campos do mesmo nome', async () => {
    const { salvar, tocar } = await salvarA(JanelaDaLista, { def: modulo([TONELADAS]) });
    const [nome, campos] = screen.getAllByRole('textbox');
    fireEvent.change(nome, { target: { value: 'Itens' } });
    fireEvent.change(campos, { target: { value: 'Peso\npeso' } });
    await tocar();
    expect(salvar).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toMatch(/Já existe o campo "peso"/);
  });
  it('a lista de opções de um item também não aceita a mesma opção duas vezes', async () => {
    const campo = { id: 'i_t', tipo: 'lista', rotulo: 'Tipo', opcoes: [{ id: 'o_1', rotulo: 'Saco' }] };
    const { salvar, tocar } = await salvarA(JanelaDoCampoDoItem, { lista: { id: 'c_itens', tipo: 'subtabela', rotulo: 'Itens', campos: [campo] }, campo, publicado: false });
    fireEvent.change(screen.getByDisplayValue('Saco'), { target: { value: 'Saco\nsaco' } });
    await tocar();
    expect(salvar).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toMatch(/A opção "saco" está repetida/i);
  });
  it('duplicar uma lista de itens não leva o campo já retirado dela', () => {
    const lista = { id: 'c_itens', tipo: 'subtabela', rotulo: 'Itens', campos: [{ id: 'i_a', tipo: 'texto_curto', rotulo: 'A' }, { id: 'i_b', tipo: 'texto_curto', rotulo: 'B', aposentado: true }] };
    const [a] = duplicarCampo(modulo([lista]), 'c_itens', 'Cópia de Itens');
    expect(a.campo.campos.map((c) => c.id)).toEqual(['i_a']);
  });
});

describe('enquanto outra mudança grava', () => {
  const mesaDe = async (documento) => {
    const [id] = await servidor.semear({ pecas: [{ chave: 'modulo', documento }], alterado_em: '2026-11-16T12:00:00.000Z' });
    const { linhas, modulos } = await listarDoStudio();
    const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const linha = linhas.find((l) => l.id === id);
    const { result } = renderHook(() => useMesaDoStudio({ linha, modulos, empresaId: 'emp-1', aoGuardar: () => {} }), { wrapper: ({ children }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider> });
    await waitFor(() => expect(result.current.modulo?.nome).toBe('Frete'));
    return { id, mesa: result };
  };
  const A = { id: 'c_a1', tipo: 'texto_curto', rotulo: 'A' };
  it('o que se pede na conversa enquanto a tela grava continua na mesa, e dá para salvar depois', async () => {
    const { id, mesa } = await mesaDe(modulo([A]));
    let soltar; segurar = new Promise((r) => { soltar = r; });
    let gravando;
    await act(async () => { gravando = mesa.current.mudar('modulo', [{ op: 'alterar_campo', campo: 'c_a1', dados: { rotulo: 'B' } }]); });
    await act(async () => { mesa.current.dizer('adicione o campo Observação'); });
    expect(mesa.current.modulo.campos).toHaveLength(2);
    await act(async () => { soltar(); segurar = null; await gravando; await new Promise((r) => setTimeout(r, 30)); });
    expect(mesa.current.modulo.campos.map((c) => c.rotulo)).toEqual(['B', 'Observação']);
    expect(mesa.current.pendente).toBe(true);
    let feito; await act(async () => { feito = await mesa.current.guardar(); });
    expect(feito).toMatchObject({ lancado: true });
    expect((await servidor.defs.abrir(servidor.EU, id)).definicao.rascunho.campos.map((c) => c.rotulo)).toEqual(['B', 'Observação']);
  });
  it('e o que se pede enquanto vai para teste também: a versão nova não o joga fora', async () => {
    const { id, mesa } = await mesaDe(modulo([A]));
    let soltar; segurar = new Promise((r) => { soltar = r; });
    let publicando;
    await act(async () => { publicando = mesa.current.publicar('teste'); });
    await act(async () => { mesa.current.dizer('adicione o campo Observação'); });
    await act(async () => { soltar(); segurar = null; await publicando; await new Promise((r) => setTimeout(r, 30)); });
    expect(mesa.current.modulo.campos.map((c) => c.rotulo)).toEqual(['A', 'Observação']);
    let feito; await act(async () => { feito = await mesa.current.guardar(); });
    expect(feito).toMatchObject({ lancado: true });
    expect((await servidor.defs.abrir(servidor.EU, id)).definicao.rascunho.campos).toHaveLength(2);
  });
  it('se outra pessoa mudou o módulo, vale o que está lá', async () => {
    const { id, mesa } = await mesaDe(modulo([A]));
    await act(async () => { mesa.current.dizer('adicione o campo Observação'); });
    await servidor.defs.alterar(servidor.EU, { operation_id: 'outra', id, versao: (await servidor.defs.abrir(servidor.EU, id)).definicao.versao, alteracoes: [{ op: 'alterar_campo', campo: 'c_a1', dados: { rotulo: 'Z' } }] });
    await act(async () => { await mesa.current.tentarDeNovo(); });
    await waitFor(() => expect(mesa.current.modulo.campos.map((c) => c.rotulo)).toEqual(['Z']));
  });
  it('as partes do formulário esperam a gravação: mudar uma não desfaz o que estava na fila', async () => {
    const { default: AbaCampos } = await import('@/components/makStudio/AbaCampos');
    const campo = (r) => ({ id: `c_${r}1`, tipo: 'texto_curto', rotulo: r.toUpperCase() });
    const def = modulo(['a', 'b', 'c', 'd'].map(campo), { telas: { formulario: { secoes: [{ id: 's_a', rotulo: 'Um', grupos: [['c_a1'], ['c_b1'], ['c_c1'], ['c_d1']] }, { id: 's_b', rotulo: 'Dois', grupos: [] }] } } });
    const [id] = await servidor.semear({ pecas: [{ chave: 'modulo', documento: def }], alterado_em: '2026-11-16T12:00:00.000Z' });
    const linha = (await listarDoStudio()).linhas.find((l) => l.id === id);
    const nada = () => {};
    const SEM = [];
    const Tela = () => { const mesa = useMesaDoStudio({ linha, modulos: SEM, empresaId: 'emp-1', aoGuardar: nada }); return mesa.modulo ? <><output data-testid="parado">{String(mesa.guardando)}</output><AbaCampos mesa={mesa} /></> : null; };
    render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Tela /></QueryClientProvider></MemoryRouter>);
    const menu = async (rotulo, item) => { await clicar(await screen.findByRole('button', { name: rotulo })); await clicar(await screen.findByRole('menuitem', { name: item })); };
    let soltar; segurar = new Promise((r) => { soltar = r; });
    await menu('Opções de A', 'Descer');
    await menu('Opções de D', 'Subir');
    await menu('Opções da parte Um', 'Descer');
    await act(async () => { soltar(); segurar = null; });
    await waitFor(() => expect(screen.getByTestId('parado')).toHaveTextContent('false'));
    const { secoes } = (await servidor.defs.abrir(servidor.EU, id)).definicao.rascunho.telas.formulario;
    expect(secoes.find((s) => s.id === 's_a').grupos.flat()).toEqual(['c_b1', 'c_a1', 'c_d1', 'c_c1']);
  });
});

describe('o que falta para publicar para todos', () => {
  it('diz a informação que o destino ligado exige, a mesma que o servidor recusa', () => {
    const def = modulo([{ id: 'c_v', tipo: 'monetario', rotulo: 'Valor' }, { id: 'c_d', tipo: 'data', rotulo: 'Data' }], {
      fluxo: { confirmacao: true }, integracoes: [{ id: 'i_r', tipo: 'financeiro.receita', liga: { valor: { campo: 'c_v' }, data: { campo: 'c_d' } } }],
    });
    expect(conferirModulo(def, { catalogo: CATALOGO_DO_MAIKE }).problemas).toEqual([]);
    const falta = oQueFalta({ pecas: [{ chave: 'modulo', documento: def }], modulos: new Map(), efeitosLigados: ['financeiro.receita'] });
    expect(falta.map((x) => x.texto).join(' ')).toMatch(/Parceiro.*Categoria financeira/);
    expect(falta.every((x) => x.soParaTodos && x.aba === 'regras')).toBe(true);
  });
  it('diz a ligação obrigatória com um módulo que ainda está só em teste', async () => {
    const [outro] = await servidor.semear({ pecas: [{ chave: 'modulo', documento: { ...modulo([{ id: 'c_a1', tipo: 'texto_curto', rotulo: 'A' }]), nome: 'Lote' } }], alterado_em: '2026-11-16T12:00:00.000Z' });
    await servidor.defs.publicar(servidor.EU, { operation_id: 'p1', id: outro, versao: (await servidor.defs.abrir(servidor.EU, outro)).definicao.versao, para: 'teste' });
    const { modulos } = await listarDoStudio();
    const def = modulo([{ id: 'c_l', tipo: 'vinculo', alvo: `modulo:${outro}`, rotulo: 'Lote', obrigatorio: true }]);
    const mapa = new Map(modulos.map(({ id, ...m }) => [id, m]));
    const falta = oQueFalta({ pecas: [{ chave: 'modulo', documento: def }], modulos: mapa });
    expect(falta).toEqual([expect.objectContaining({ aba: 'campos', alvo: 'studio-campo-c_l', soParaTodos: true })]);
    expect(oQueFalta({ pecas: [{ chave: 'modulo', documento: modulo([{ ...def.campos[0], obrigatorio: undefined }]) }], modulos: mapa })).toEqual([]);
  });
});

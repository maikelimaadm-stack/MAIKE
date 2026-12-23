/** D-PROD-783 — montar uma lista de itens e o total dela pela tela, e preencher. Páginas reais, com o serviço real do Studio em memória. Dados inventados. */
import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';

const estado = vi.hoisted(() => ({ conta: 'cli-1', largura: 1280, online: true }));
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: estado.conta, user: { id: 'u1', nome: 'Dono' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({
  ...(await importOriginal()), getCurrentUser: async () => ({ login: 'dono', cliente_id: estado.conta, role: 'admin' }), carregarPermissaoEfetiva: async () => null,
  getCachedUser: () => ({ id: 'u1', login: 'dono', mak_studio: true, administrador_fazenda: true }),
}));
vi.mock('@/services/empresaService', async (importOriginal) => ({ ...(await importOriginal()), listEmpresas: async () => [{ id: 'emp-1', apelido: 'Demonstração', fuso_horario: 'America/Cuiaba' }] }));

const cadastro = (id, rotulo, combustiveis) => ({ id, rotulo, ativo: true, dados: {}, listas: combustiveis ? { combustiveis } : {} });
const cadastros = {
  produto: { p1: cadastro('p1', 'Diesel S10'), p2: cadastro('p2', 'Gasolina') },
  bem_patrimonial: { m1: cadastro('m1', 'Trator azul', ['p1']), m2: cadastro('m2', 'Moto', ['p2']) },
  usuario: { u1: cadastro('u1', 'Dono') },
};
let servidor; let backend; let motor;
beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear(); window.sessionStorage.clear();
  Object.assign(estado, { conta: `cli-${Math.random().toString(36).slice(2, 9)}`, largura: 1280, online: true });
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => estado.online });
  window.matchMedia = (q) => {
    const [min, max] = [/min-width:\s*(\d+)/.exec(q)?.[1], /max-width:\s*(\d+)/.exec(q)?.[1]];
    return { matches: (!min || estado.largura >= Number(min)) && (!max || estado.largura <= Number(max)) && Boolean(min || max), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
  };
  Element.prototype.scrollIntoView = vi.fn();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', estado.conta);
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste', { lembrar: true });
  (await import('@/lib/offline/offlineTenant')).setOfflineTenant(estado.conta);
  motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
  motor.configurarMotorDeSincronizacao({ porta: (await import('@/lib/offline/sincronizacao/filaDeEnvio')).criarFilaEmMemoria(), online: () => estado.online, sorteio: () => 0 });
  motor.definirSessaoDaFila({ cliente_id: estado.conta, usuario_id: 'u1' });
  servidor = criarServidorDoStudio({ cadastros });
  backend = instalarBackendFake(async (req) => { if (!estado.online) throw new TypeError('Failed to fetch'); return (await servidor.responder(req)) ?? undefined; });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const clicar = (el) => act(async () => { fireEvent.click(el); });
const abrir = async (pagina, endereco) => {
  const { default: Pagina } = await import(`../../src/pages/${pagina}.jsx`);
  const { default: ConfirmacaoHost } = await import('@/components/common/MaikeAvisosHost');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, networkMode: 'always' } } });
  await act(async () => { render(<MemoryRouter initialEntries={[endereco]}><QueryClientProvider client={cliente}><Pagina /><ConfirmacaoHost /></QueryClientProvider></MemoryRouter>); });
};
const semear = async (campos, ate = 'rascunho', mais = {}) => (await servidor.semear({ pecas: [{ chave: 'm', documento: { formato: 1, tipo: 'modulo', nome: 'Carga', nome_plural: 'Cargas', categoria: 'operacao', titulo: [], campos, ...mais } }], ate, alterado_em: '2026-11-16T12:00:00.000Z' }))[0];
const TEXTO = (id, rotulo, o = {}) => ({ id, tipo: 'texto_curto', rotulo, ...o });

describe('montar', () => {
  const lido = async (id) => (await servidor.defs.abrir(servidor.EU, id)).definicao;
  const rascunho = async (id) => (await lido(id)).rascunho;
  const itensDe = async (id) => (await rascunho(id)).campos.find((c) => c.tipo === 'subtabela').campos;
  const abrirCampos = async (id) => { await abrir('MakStudio', `/makstudio?definicao=${id}`); await clicar(await screen.findByRole('tab', { name: 'Campos' })); };
  const menu = async (rotulo, item) => { await clicar(screen.getByRole('button', { name: rotulo })); await clicar(await screen.findByRole('menuitem', { name: item })); };
  const escolher = async (janela, rotulo, opcao) => { await clicar(within(janela).getByRole('combobox', { name: rotulo })); await clicar(estado.largura < 700 ? await screen.findByRole('menuitemradio', { name: opcao }) : await screen.findByRole('option', { name: opcao })); };
  const salvar = async (janela, testId) => { await clicar(within(janela).getByRole('button', { name: 'Salvar' })); await waitFor(() => expect(screen.queryByTestId(testId)).toBeNull()); };
  const campoDoItem = async (nome, ajustar = async () => {}) => {
    await clicar(screen.getByRole('button', { name: /Campo do item/ }));
    const j = await screen.findByTestId('studio-janela-item');
    fireEvent.change(within(j).getByTestId('studio-item-nome'), { target: { value: nome } });
    await ajustar(j);
    await salvar(j, 'studio-janela-item');
  };

  it('a lista, a conta do item, o total e a conta do módulo, só pela tela; a prévia calcula', async () => {
    const id = await semear([TEXTO('c_nome', 'Nome'), { id: 'c_frete', tipo: 'monetario', rotulo: 'Frete' }]);
    await abrirCampos(id);
    await clicar(screen.getByTestId('studio-nova-lista'));
    const j = await screen.findByTestId('studio-janela-lista');
    await clicar(within(j).getByRole('button', { name: 'Salvar' }));
    expect(within(j).getByRole('alert')).toHaveTextContent('Diga o nome da lista.');
    fireEvent.change(within(j).getByTestId('studio-lista-nome'), { target: { value: 'nome' } });
    fireEvent.change(within(j).getByLabelText('O que cada item tem, um por linha'), { target: { value: 'Item\nQuantidade\nPreço' } });
    await clicar(within(j).getByRole('button', { name: 'Salvar' }));
    expect(within(j).getByRole('alert')).toHaveTextContent('Já existe o campo "Nome"');
    fireEvent.change(within(j).getByTestId('studio-lista-nome'), { target: { value: 'Produtos' } });
    await salvar(j, 'studio-janela-lista');
    expect(await screen.findByTestId('studio-item-i_quantidade')).toHaveTextContent('Quantidade');

    await campoDoItem('Valor do item', async (janela) => {
      await escolher(janela, 'Tipo', 'Campo calculado');
      await escolher(janela, 'Primeiro valor', 'Quantidade');
      await escolher(janela, 'Valor 2', 'Preço');
    });
    expect(screen.getByTestId('studio-item-i_valor_do_item')).toHaveTextContent('Quantidade × Preço');
    expect((await itensDe(id)).at(-1)).toMatchObject({ id: 'i_valor_do_item', tipo: 'formula', grandeza: 'dinheiro' });

    await clicar(screen.getByRole('button', { name: /^Total/ }));
    const total = await screen.findByTestId('studio-janela-total');
    expect(within(total).getByTestId('studio-total-nome')).toHaveValue('Soma de Valor do item');
    fireEvent.change(within(total).getByTestId('studio-total-nome'), { target: { value: 'Valor da carga' } });
    await salvar(total, 'studio-janela-total');
    expect(await screen.findByTestId('studio-total-c_valor_da_carga')).toHaveTextContent('Total · Soma de Valor do item');
    expect((await rascunho(id)).campos.at(-1)).toEqual({ id: 'c_valor_da_carga', tipo: 'totalizador', rotulo: 'Valor da carga', grandeza: 'dinheiro', casas: 2, total: { itens: 'c_produtos', campo: 'i_valor_do_item', operacao: 'soma' } });

    // O total numa conta do módulo, pela janela de sempre.
    await clicar(screen.getAllByRole('button', { name: /Novo campo/ })[0]);
    const campo = await screen.findByTestId('studio-janela-campo');
    fireEvent.change(within(campo).getByTestId('studio-campo-nome'), { target: { value: 'A pagar' } });
    await escolher(campo, 'Tipo', 'Campo calculado');
    await escolher(campo, 'Primeiro valor', 'Valor da carga');
    await escolher(campo, 'Conta', '+ mais');
    await escolher(campo, 'Valor 2', 'Frete');
    await salvar(campo, 'studio-janela-campo');

    await clicar(screen.getByRole('tab', { name: 'Prévia' }));
    const previa = await screen.findByTestId('studio-previa');
    const digitar = (rotulo, i, value) => act(async () => { const c = within(previa).getAllByLabelText(rotulo, { selector: 'input' })[i]; fireEvent.focus(c); fireEvent.change(c, { target: { value } }); fireEvent.blur(c); });
    await clicar(within(previa).getByRole('button', { name: /Item/ }));
    await digitar('Quantidade', 0, '3');
    await digitar('Preço', 0, '2,5');
    await clicar(within(previa).getByRole('button', { name: 'Duplicar o item 1' }));
    await digitar('Frete', 0, '1');
    expect(within(previa).getByLabelText('Valor da carga')).toHaveValue('R$\u00a015,00');
    expect(within(previa).getByLabelText('A pagar')).toHaveValue('R$\u00a016,00');
    expect(within(previa).getAllByLabelText('Quantidade', { selector: 'input' }).map((x) => x.value)).toEqual(['3', '3']);
    await clicar(within(previa).getByRole('button', { name: 'Tirar o item 1' }));
    expect(within(previa).getByLabelText('A pagar')).toHaveValue('R$\u00a08,50');
  }, 40000);

  it('ordem, alterar, retirar e trazer de volta: o publicado se aposenta, o novo some de vez', async () => {
    const id = await semear([{ id: 'c_itens', tipo: 'subtabela', rotulo: 'Itens', campos: [TEXTO('i_a', 'Nome'), { id: 'i_p', tipo: 'peso', rotulo: 'Peso' }, TEXTO('i_c', 'Marca')] }], 'teste');
    await abrirCampos(id);
    await menu('Opções de Marca, em Itens', 'Subir');
    await waitFor(async () => expect((await itensDe(id)).map((c) => c.id)).toEqual(['i_a', 'i_c', 'i_p']));
    await campoDoItem('Cor');
    await menu('Opções de Cor, em Itens', 'Retirar');
    expect((await screen.findAllByText(/some de vez e não dá para trazer de volta/)).length).toBeGreaterThan(0);
    await clicar(screen.getAllByRole('button', { name: 'Retirar' }).at(-1));
    await waitFor(async () => expect(await itensDe(id)).toHaveLength(3));
    await menu('Opções de Marca, em Itens', 'Retirar');
    await screen.findByText(/O que já foi gravado nele continua guardado, e dá para trazer de volta/);
    await clicar(screen.getAllByRole('button', { name: 'Retirar' }).at(-1));
    await waitFor(async () => expect((await itensDe(id)).find((c) => c.id === 'i_c').aposentado).toBe(true));
    await clicar(await screen.findByRole('button', { name: 'Trazer de volta' }));
    await waitFor(async () => expect((await itensDe(id)).find((c) => c.id === 'i_c').aposentado).toBeUndefined());
    await menu('Opções de Peso, em Itens', 'Editar');
    const j = await screen.findByTestId('studio-janela-item');
    // Já usado: a unidade não muda, o resto sim.
    expect(within(j).getByRole('combobox', { name: 'Unidade' })).toBeDisabled();
    await escolher(j, 'Casas decimais', '1');
    await clicar(within(j).getByRole('switch', { name: /Obrigatório/ }));
    await salvar(j, 'studio-janela-item');
    expect((await itensDe(id)).find((c) => c.id === 'i_p')).toEqual({ id: 'i_p', tipo: 'peso', rotulo: 'Peso', casas: 1, obrigatorio: true });
  }, 40000);

  it('no celular: o cadastro do item que depende de outro do mesmo item', async () => {
    estado.largura = 390;
    const id = await semear([{ id: 'c_itens', tipo: 'subtabela', rotulo: 'Itens', campos: [{ id: 'i_m', tipo: 'vinculo', alvo: 'bem_patrimonial', rotulo: 'Trator' }] }]);
    await abrirCampos(id);
    await campoDoItem('Combustível', async (j) => { await escolher(j, 'Só mostrar o que serve para', /^Trator: Combustíveis aceitos/i); });
    expect((await itensDe(id)).at(-1)).toEqual({ id: 'i_combustivel', tipo: 'vinculo', alvo: 'produto', rotulo: 'Combustível', restrito_por: { vinculo: 'i_m', lista: 'combustiveis' } });
    expect(screen.getByTestId('studio-item-i_combustivel')).toHaveTextContent('Produto · só o que serve para Trator');
  }, 40000);
});

describe('usar', () => {
  const ITENS = { id: 'c_itens', tipo: 'subtabela', rotulo: 'Produtos', campos: [
    TEXTO('i_nome', 'Item', { obrigatorio: true }), { id: 'i_q', tipo: 'quantidade', rotulo: 'Quantidade' }, { id: 'i_p', tipo: 'monetario', rotulo: 'Preço' },
    { id: 'i_v', tipo: 'formula', rotulo: 'Valor', grandeza: 'dinheiro', formula: { op: 'multiplicar', args: [{ campo: 'i_q' }, { campo: 'i_p' }] } },
  ] };
  const TOTAL = { id: 'c_total', tipo: 'totalizador', rotulo: 'Total', grandeza: 'dinheiro', total: { itens: 'c_itens', campo: 'i_v', operacao: 'soma' } };
  const campos = (rotulo) => screen.getAllByLabelText(rotulo, { selector: 'input' });
  const digitar = (rotulo, value, i = 0) => act(async () => { const c = campos(rotulo)[i]; fireEvent.focus(c); fireEvent.change(c, { target: { value } }); fireEvent.blur(c); });
  const enviar = () => act(async () => { fireEvent.submit(screen.getByTestId('uso-formulario')); });
  const gravados = () => backend.chamadas.filter((c) => c.method === 'POST' && c.path === '/studio/registros');
  const botao = async (nome) => clicar((await screen.findAllByRole('button', { name: nome }))[0]);

  for (const largura of [1280, 390]) {
    it(`preencher, duplicar e tirar item, com o erro no item certo e o total do servidor (${largura}px)`, async () => {
      estado.largura = largura;
      const id = await semear([TEXTO('c_nome', 'Nome'), ITENS, TOTAL], 'todos');
      await abrir('ModuloCriado', `/modulocriado?m=${id}`);
      await botao('Nova carga');
      await digitar('Nome', 'Ana');
      await botao(/^Item$/);
      // A vírgula com casas demais: continua à vista enquanto se mexe no resto, e não some calada.
      await digitar('Quantidade', '2,123456');
      await digitar('Preço', '10');
      expect(campos('Quantidade')[0]).toHaveValue('2,123456');
      await enviar();
      expect(gravados()).toHaveLength(0);
      expect(screen.getByText('Item é obrigatório')).toBeInTheDocument();
      expect(screen.getByText('Quantidade deve ser um número')).toBeInTheDocument();
      await digitar('Quantidade', '2');
      await digitar('Item', 'Sal');
      expect(campos('Valor')[0]).toHaveValue('R$\u00a020,00');
      await clicar(screen.getByRole('button', { name: 'Duplicar o item 1' }));
      await digitar('Quantidade', '3', 1);
      await clicar(screen.getByRole('button', { name: 'Duplicar o item 2' }));
      expect(campos('Total')[0]).toHaveValue('R$\u00a080,00');
      await clicar(screen.getByRole('button', { name: 'Tirar o item 2' }));
      expect(campos('Total')[0]).toHaveValue('R$\u00a050,00');
      await enviar();
      await waitFor(() => expect(gravados()).toHaveLength(1));
      const { registros: [r] } = await servidor.registros.listar(servidor.EU, { modulo_id: id, empresa_id: 'emp-1', ambiente: 'real', limite: 5, situacoes: [], filtros: [], ordem: null });
      expect([r.valores.c_total, r.valores.c_itens.map((l) => l.valores.i_v), new Set(r.valores.c_itens.map((l) => l.linha_id)).size]).toEqual(['50', ['20', '30'], 2]);
    }, 40000);
  }

  it('escolher outra máquina no item tira o combustível que não serve, e a lista só mostra o que serve', async () => {
    const id = await semear([TEXTO('c_nome', 'Nome'), { id: 'c_itens', tipo: 'subtabela', rotulo: 'Abastecidas', campos: [
      { id: 'i_m', tipo: 'vinculo', alvo: 'bem_patrimonial', rotulo: 'Máquina' }, { id: 'i_c', tipo: 'vinculo', alvo: 'produto', rotulo: 'Combustível', restrito_por: { vinculo: 'i_m', lista: 'combustiveis' } },
    ] }], 'todos');
    await abrir('ModuloCriado', `/modulocriado?m=${id}`);
    await botao('Nova carga');
    await botao(/^Item$/);
    const seletor = (rotulo) => document.querySelector(`[data-testid^="uso-"][data-testid$=".${rotulo}"]`);
    const opcoesDe = async (campo) => { await clicar(seletor(campo)); await waitFor(() => expect(screen.getAllByRole('option').length).toBeGreaterThan(0)); return screen.getAllByRole('option'); };
    await clicar((await opcoesDe('i_m')).find((o) => /Trator azul/i.test(o.textContent)));
    const doTrator = await opcoesDe('i_c');
    expect(doTrator.map((o) => o.textContent).filter((x) => /Diesel|Gasolina/i.test(x))).toHaveLength(1);
    await clicar(doTrator.find((o) => /Diesel/i.test(o.textContent)));
    expect(seletor('i_c').textContent + (seletor('i_c').value ?? '')).toMatch(/Diesel/i);
    await clicar((await opcoesDe('i_m')).find((o) => /Moto/i.test(o.textContent)));
    await waitFor(() => expect(seletor('i_c').textContent + (seletor('i_c').value ?? '')).not.toMatch(/Diesel/i));
    await enviar();
    await waitFor(() => expect(gravados()).toHaveLength(1));
    expect(gravados()[0].body.valores.c_itens[0].valores).toEqual({ i_m: { id: 'm2', rotulo: 'Moto' }, i_c: null });
  }, 40000);

  it('sem internet: a lista mostra o total na hora, e o que sobe depois é o mesmo', async () => {
    const id = await semear([TEXTO('c_nome', 'Nome'), ITENS, TOTAL], 'todos');
    await abrir('ModuloCriado', `/modulocriado?m=${id}`);
    await screen.findAllByRole('button', { name: 'Nova carga' });
    estado.online = false;
    await act(async () => { window.dispatchEvent(new Event('offline')); });
    await botao('Nova carga');
    await digitar('Nome', 'Beto');
    await botao(/^Item$/);
    await digitar('Item', 'Sal');
    await digitar('Quantidade', '4');
    await digitar('Preço', '1,25');
    await enviar();
    expect((await screen.findByText('Beto')).closest('tr')).toHaveTextContent('R$ 5,00');
    estado.online = true;
    await act(async () => { await motor.sincronizar(); });
    await waitFor(async () => expect((await servidor.registros.listar(servidor.EU, { modulo_id: id, empresa_id: 'emp-1', ambiente: 'real', limite: 5, situacoes: [], filtros: [], ordem: null })).registros.map((r) => r.valores.c_total)).toEqual(['5']));
  }, 40000);

  it('digitar um nome com espaço, letra a letra, não junta as palavras; no item também, e a linha nova do texto longo fica', async () => {
    const id = await semear([TEXTO('c_nome', 'Nome'), { id: 'c_obs', tipo: 'observacoes', rotulo: 'Recado' }, { id: 'c_itens', tipo: 'subtabela', rotulo: 'Produtos', campos: [TEXTO('i_nome', 'Item')] }], 'todos');
    await abrir('ModuloCriado', `/modulocriado?m=${id}`);
    await botao('Nova carga');
    await botao(/^Item$/);
    const teclar = async (campo, texto) => { for (const letra of texto) await act(async () => { fireEvent.change(campo(), { target: { value: campo().value + letra } }); }); };
    await teclar(() => campos('Nome')[0], 'João da Silva ');
    await teclar(() => campos('Item')[0], 'Sal mineral');
    await teclar(() => screen.getByLabelText('Recado', { selector: 'textarea' }), 'a\nb');
    expect([campos('Nome')[0].value, campos('Item')[0].value]).toEqual(['João da Silva ', 'Sal mineral']);
    await enviar();
    await waitFor(() => expect(gravados()).toHaveLength(1));
    const { registros: [r] } = await servidor.registros.listar(servidor.EU, { modulo_id: id, empresa_id: 'emp-1', ambiente: 'real', limite: 5, situacoes: [], filtros: [], ordem: null });
    expect([r.valores.c_nome, r.valores.c_itens[0].valores.i_nome, r.valores.c_obs]).toEqual(['João da Silva', 'Sal mineral', 'a\nb']);
  }, 40000);
  it('o que a condição escondeu num item volta ao desfazer a escolha, mesmo mexendo em outro campo no meio', async () => {
    const itens = [{ id: 'i_n', tipo: 'inteiro', rotulo: 'Nota' }, TEXTO('i_por', 'Motivo', { visivel_se: { campo: 'i_n', op: 'menor', valor: '5' } }), TEXTO('i_obs', 'Obs')];
    const id = await semear([TEXTO('c_nome', 'Nome'), { id: 'c_itens', tipo: 'subtabela', rotulo: 'Notas', campos: itens }], 'todos');
    await abrir('ModuloCriado', `/modulocriado?m=${id}`);
    await botao('Nova carga');
    await botao(/^Item$/);
    await digitar('Nota', '3');
    await digitar('Motivo', 'quebrou');
    await digitar('Nota', '8');
    expect(screen.queryByLabelText('Motivo', { selector: 'input' })).toBeNull();
    await digitar('Obs', 'x');
    await digitar('Nota', '2');
    expect(campos('Motivo')[0]).toHaveValue('quebrou');
  }, 40000);
  it('com a lista cheia, não dá para incluir nem duplicar', async () => {
    const { default: FormularioDoModulo } = await import('@/components/makStudio/FormularioDoModulo');
    const itens = Array.from({ length: 200 }, (_, i) => ({ linha_id: `l${i}`, valores: {}, campos: [] }));
    render(<FormularioDoModulo tela={{ secoes: [{ id: 's', rotulo: 'S', grupos: [[{ id: 'c', rotulo: 'Itens', editavel: true, itens }]] }], valores: {} }} secao="s" aoMudarSecao={() => {}} por={() => {}} testId="f" />);
    expect(screen.getByRole('button', { name: 'Item' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Duplicar o item 7' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Tirar o item 7' })).toBeEnabled();
  }, 40000);
});

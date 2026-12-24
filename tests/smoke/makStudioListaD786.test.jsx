/**
 * D-PROD-786 — a aba "Lista" de quem monta e a lista de quem usa, com as páginas reais e o serviço real do Studio em memória.
 * Mocks só da borda: sessão e empresas. Dados inventados.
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
import { CONSTRUTOR_DO_MODULO } from '../../compartilhado/makStudio/construtor.js';
import { CATALOGO_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/maike.js';
import { camposParaONome, camposParaSomar, colunasDaLista, ligarNaLista, mudarLista, opcoesDaOrdem } from '@/domain/makStudio/lista';
import { listaDeExemplo } from '@/domain/makStudio/listaDeExemplo';

const estado = vi.hoisted(() => ({ largura: 1280, conta: 'cli-1' }));
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: estado.conta, user: { id: 'u1', nome: 'Dono' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()), getCachedUser: () => ({ id: 'u1', login: 'dono', mak_studio: true, administrador_fazenda: true }),
  getCurrentUser: vi.fn(async () => ({ login: 'dono', cliente_id: estado.conta, role: 'admin' })), carregarPermissaoEfetiva: vi.fn(async () => null),
}));
vi.mock('@/services/empresaService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), listEmpresas: async () => [{ id: 'emp-1', apelido: 'Demonstração', fuso_horario: 'America/Cuiaba' }] }));

const avisos = vi.hoisted(() => []);
vi.mock('@/lib/maikeNotify', async (o) => ({ .../** @type {any} */ (await o()), notifyWarning: (...a) => { avisos.push(a.join(' | ')); } }));

let servidor; let n = 0;
beforeEach(async () => {
  vi.resetModules(); avisos.length = 0;
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear(); window.sessionStorage.clear();
  estado.largura = 1280; estado.conta = `cli-${Math.random().toString(36).slice(2, 9)}`;
  window.matchMedia = /** @type {any} */ ((q) => {
    const [min, max] = [/min-width:\s*(\d+)/.exec(q)?.[1], /max-width:\s*(\d+)/.exec(q)?.[1]];
    return { matches: (!min || estado.largura >= Number(min)) && (!max || estado.largura <= Number(max)) && Boolean(min || max), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
  });
  Element.prototype.scrollIntoView = vi.fn();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', estado.conta);
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste', { lembrar: true });
  (await import('@/lib/offline/offlineTenant')).setOfflineTenant(estado.conta);
  const motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
  motor.configurarMotorDeSincronizacao({ porta: (await import('@/lib/offline/sincronizacao/filaDeEnvio')).criarFilaEmMemoria(), online: () => true, sorteio: () => 0 });
  motor.definirSessaoDaFila({ cliente_id: estado.conta, usuario_id: 'u1' });
  servidor = criarServidorDoStudio();
  instalarBackendFake(async (req) => (await servidor.responder(req)) ?? undefined);
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const TIPOS = { o_pinus: 'Pinus', o_teca: 'Teca' };
const CAMPOS = [
  { id: 'c_dia', tipo: 'data', rotulo: 'Dia', filtro: true },
  { id: 'c_motorista', tipo: 'texto_curto', rotulo: 'Motorista' },
  { id: 'c_especie', tipo: 'lista', rotulo: 'Espécie', opcoes: Object.entries(TIPOS).map(([id, rotulo]) => ({ id, rotulo })) },
  { id: 'c_peso', tipo: 'decimal', rotulo: 'Peso', casas: 1 },
  { id: 'c_custo', tipo: 'monetario', rotulo: 'Custo', grupo_acesso: 'g_valores' },
  { id: 'c_apelido', tipo: 'texto_curto', rotulo: 'Apelido', grupo_acesso: 'g_valores' },
  { id: 'c_foto', tipo: 'foto', rotulo: 'Foto' },
  { id: 'c_obs', tipo: 'observacoes', rotulo: 'Observações' },
];
const documento = (mais = {}) => ({ formato: 1, tipo: 'modulo', nome: 'Carga', categoria: 'outros', titulo: [], grupos_acesso: [{ id: 'g_valores', nome: 'Valores' }], campos: CAMPOS, ...mais });
const doc = (mais) => [{ chave: 'modulo', documento: documento(mais) }];
const semear = async (pecas, o = {}) => (await servidor.semear({ pecas, alterado_em: '2026-11-16T12:00:00.000Z', ...o }))[0];
const lido = async (id) => (await servidor.defs.abrir(servidor.EU, id)).definicao;
const rascunho = async (id) => (await lido(id)).rascunho;
const publicar = async (id) => { for (const para of ['teste', 'todos']) await servidor.defs.publicar(servidor.EU, { operation_id: `publica-${(n += 1)}`, id, versao: (await lido(id)).versao, para }); };
const lancar = (id, versao, valores) => servidor.registros.executar(servidor.EU, { operation_id: `uso-lista-${(n += 1)}`, acao: 'criar', modulo_id: id, versao_definicao: versao, empresa_id: 'emp-1', ambiente: 'real', registro_id: crypto.randomUUID(), valores });

const clicar = (el) => act(async () => { fireEvent.click(el); });
const abrir = async (pagina, endereco) => {
  const { default: Pagina } = await (pagina === 'MakStudio' ? import('@/pages/MakStudio') : import('@/pages/ModuloCriado'));
  const { default: ConfirmacaoHost } = await import('@/components/common/MaikeAvisosHost');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, networkMode: 'always' } } });
  await act(async () => { render(<MemoryRouter initialEntries={[endereco]}><QueryClientProvider client={cliente}><Pagina /><ConfirmacaoHost /></QueryClientProvider></MemoryRouter>); });
};
const abrirLista = async (id) => { await abrir('MakStudio', `/makstudio?definicao=${id}`); await irParaParte('Lista'); };
const abrirUso = (id) => abrir('ModuloCriado', `/modulocriado?m=${id}`);
const gravou = () => waitFor(() => expect(screen.getAllByRole('switch')[0]).toBeEnabled());
const menu = async (rotulo, item) => { await clicar(screen.getByRole('button', { name: rotulo })); await clicar(await screen.findByRole('menuitem', { name: item })); await gravou(); };
const escolher = async (rotulo, opcao) => { await clicar(screen.getByRole('combobox', { name: rotulo })); await clicar(await screen.findByRole('option', { name: opcao })); await gravou(); };
const ligar = async (nome) => { await clicar(screen.getByRole('switch', { name: nome })); await gravou(); };
const colunasNaAba = () => screen.getAllByTestId(/^studio-coluna-/).map((x) => x.querySelector('b').textContent);
const cabecalhos = () => screen.getAllByRole('columnheader').map((x) => x.textContent.trim()).filter(Boolean);
const naTela = () => screen.getAllByTestId('b1-row').map((x) => ['Ana', 'Bruno', 'Caio'].find((nome) => x.textContent.includes(nome)));

describe('a aba Lista', () => {
  it('sem lista definida mostra a de hoje; a primeira mudança grava a lista inteira', async () => {
    const id = await semear(doc());
    await abrirLista(id);
    expect(colunasNaAba()).toEqual(['Dia', 'Motorista', 'Espécie', 'Peso', 'Custo', 'Apelido']);
    expect(within(screen.getByTestId('studio-coluna-c_custo')).getByText(/só quem tem acesso vê/)).toBeInTheDocument();
    await menu('Opções de Espécie', 'Subir');
    await menu('Opções de Apelido', 'Tirar');
    expect(colunasNaAba()).toEqual(['Dia', 'Espécie', 'Motorista', 'Peso', 'Custo']);
    expect((await rascunho(id)).telas.listagem.colunas).toEqual(['c_dia', 'c_especie', 'c_motorista', 'c_peso', 'c_custo'].map((campo) => ({ campo })));
    // A prévia acompanha; o que foi tirado volta a ser oferecido, e foto e texto longo nunca são.
    expect(cabecalhos()).toEqual(['Dia', 'Espécie', 'Motorista', 'Peso', 'Custo', 'Situação']);
    await clicar(screen.getByRole('combobox', { name: 'Mostrar um campo' }));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Apelido']);
    await clicar(screen.getByRole('option', { name: 'Apelido' }));
    await waitFor(() => expect(colunasNaAba().at(-1)).toBe('Apelido'));
  });

  it('a última coluna não sai', async () => {
    const id = await semear(doc({ telas: { listagem: { colunas: [{ campo: 'c_dia' }] } } }));
    await abrirLista(id);
    await clicar(screen.getByRole('button', { name: 'Opções de Dia' }));
    expect(await screen.findByRole('menuitem', { name: 'Tirar' })).toBeDisabled();
  });

  it('nome do registro: escolhe, ordena e para em quatro; campo restrito não entra', async () => {
    const extras = ['Um', 'Dois', 'Tres'].map((r, i) => ({ id: `c_x${i}`, tipo: 'texto_curto', rotulo: r }));
    const id = await semear(doc({ campos: [...CAMPOS, ...extras] }));
    await abrirLista(id);
    expect(screen.getByText(/se chama pelo nome do módulo e o número dele/)).toBeInTheDocument();
    await clicar(screen.getByRole('combobox', { name: 'Usar no nome' }));
    const nomes = screen.getAllByRole('option').map((o) => o.textContent);
    expect(nomes).toEqual(['Dia', 'Motorista', 'Espécie', 'Um', 'Dois', 'Tres']);
    await clicar(screen.getByRole('option', { name: 'Motorista' })); await gravou();
    for (const x of ['Dia', 'Um', 'Dois']) await escolher('Usar no nome', x);
    expect(screen.queryByRole('combobox', { name: 'Usar no nome' })).toBeNull();
    expect(screen.getByText('O nome usa até 4 campos. Tire um para usar outro.')).toBeInTheDocument();
    await menu('Opções de Dia no nome', 'Subir');
    expect((await rascunho(id)).titulo).toEqual(['c_dia', 'c_motorista', 'c_x0', 'c_x1']);
  });

  it('ordem, filtro e soma em palavras; o campo que passa a buscar é marcado junto, e o módulo se publica', async () => {
    const id = await semear(doc());
    await abrirLista(id);
    await escolher('Ordenar por', 'Quando foi lançado');
    expect(screen.getByRole('combobox', { name: 'Em que ordem' })).toHaveTextContent('Mais novo primeiro');
    expect((await rascunho(id)).telas.listagem.ordem).toEqual({ campo: 'criado_em', direcao: 'desc' });
    await escolher('Ordenar por', 'Motorista');
    await escolher('Em que ordem', 'Z a A');
    await ligar('Filtrar por Espécie');
    await ligar('Somar Peso');
    const d = await rascunho(id);
    expect(d.telas.listagem).toEqual({ ordem: { campo: 'c_motorista', direcao: 'desc' }, filtros_rapidos: ['c_especie'], totais: ['c_peso'] });
    expect(d.campos.filter((c) => c.filtro || c.ordenavel).map((c) => [c.id, c.filtro, c.ordenavel])).toEqual([['c_dia', true, undefined], ['c_motorista', undefined, true], ['c_especie', true, undefined], ['c_peso', undefined, true]]);
    const previa = screen.getByTestId('studio-previa-lista');
    expect(previa).toHaveTextContent('Filtros rápidos: Espécie');
    expect(previa).toHaveTextContent('Soma: Peso 60,0');
    expect(within(previa).getAllByTestId('b1-row').map((x) => /Motorista \d/.exec(x.textContent)[0])).toEqual(['Motorista 3', 'Motorista 2', 'Motorista 1']);
    await ligar('Filtrar por Espécie');
    expect((await rascunho(id)).telas.listagem.filtros_rapidos).toEqual([]);
    await publicar(id);
  });

  it('no limite, diz o que fazer e não grava nada; desligar um abre lugar', async () => {
    const muitos = Array.from({ length: 17 }, (_, i) => ({ id: `c_f${i}`, tipo: 'texto_curto', rotulo: `Campo ${i}`, ...(i < 16 ? { filtro: true } : {}) }));
    const id = await semear(doc({ campos: muitos, telas: { listagem: { filtros_rapidos: muitos.slice(0, 16).map((c) => c.id) } } }));
    await abrirLista(id);
    const antes = await rascunho(id);
    await clicar(screen.getByRole('switch', { name: 'Filtrar por Campo 16' }));
    expect(avisos.join()).toMatch(/aceita até 16 campos .* Para usar Campo 16, desligue um filtro ou uma soma\./);
    expect(await rascunho(id)).toEqual(antes);
    await ligar('Filtrar por Campo 3');
    await ligar('Filtrar por Campo 16');
    const d = await rascunho(id);
    expect(d.telas.listagem.filtros_rapidos).toEqual([...muitos.map((c) => c.id).filter((x) => x !== 'c_f3')]);
    expect(d.campos.filter((c) => c.filtro).map((c) => c.id)).not.toContain('c_f3');
    await publicar(id);
  });

  it('retirar um campo em Campos o tira da lista, do nome, da ordem e dos filtros', async () => {
    const id = await semear(doc({ titulo: ['c_motorista'], campos: CAMPOS.map((c) => (c.id === 'c_motorista' ? { ...c, filtro: true } : c)), telas: { listagem: { colunas: [{ campo: 'c_dia' }, { campo: 'c_motorista' }], filtros_rapidos: ['c_motorista'], ordem: { campo: 'c_motorista', direcao: 'asc' } } } }));
    await servidor.defs.alterar(servidor.EU, { operation_id: `tira-${(n += 1)}`, id, versao: (await lido(id)).versao, alteracoes: [{ op: 'remover_campo', campo: 'c_motorista' }] });
    await abrirLista(id);
    expect(colunasNaAba()).toEqual(['Dia']);
    expect(screen.queryByTestId('studio-nome-c_motorista')).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Ordenar por' })).toHaveTextContent('Número do registro');
    await publicar(id);
  });

  it('agrupar só aparece com os cartões, e sai junto com eles', async () => {
    const id = await semear(doc());
    await abrirLista(id);
    expect(screen.queryByRole('combobox', { name: 'Agrupar por' })).toBeNull();
    await escolher('Abrir em', 'Cartões');
    await escolher('Agrupar por', 'Espécie');
    expect((await rascunho(id)).telas.listagem).toEqual({ modo: 'cartoes', agrupar: 'c_especie' });
    expect(within(screen.getByTestId('studio-previa-lista')).getByText('Teca')).toBeInTheDocument();
    await escolher('Abrir em', 'Tabela');
    expect((await rascunho(id)).telas.listagem).toEqual({});
  });

  it('no celular: a prévia vira linhas e as mudanças são as mesmas', async () => {
    estado.largura = 390;
    const id = await semear(doc({ titulo: ['c_motorista'] }));
    await abrirLista(id);
    expect(screen.queryByRole('columnheader')).toBeNull();
    expect(screen.getAllByTestId('studio-previa-linha').map((x) => x.querySelector('b').textContent)).toEqual(['Motorista 3', 'Motorista 2', 'Motorista 1']);
    await clicar(screen.getByRole('button', { name: 'Opções de Motorista' }));
    await clicar(await screen.findByRole('menuitem', { name: 'Subir' }));
    await gravou();
    expect((await rascunho(id)).telas.listagem.colunas.map((c) => c.campo).slice(0, 2)).toEqual(['c_motorista', 'c_dia']);
  });

  it('módulo em branco: diz para incluir campos, sem quebrar', async () => {
    const id = await semear(doc({ campos: [], grupos_acesso: undefined }));
    await abrirLista(id);
    expect(screen.getByText(/Ainda não há campos/)).toBeInTheDocument();
  });
});

describe('a lista em uso', () => {
  const comTres = async (listagem) => {
    const id = await semear(doc({ ...(listagem ? { telas: { listagem } } : {}) }), { ate: 'todos' });
    const { versao_real: v } = await lido(id);
    await lancar(id, v, { c_dia: '2026-11-10', c_motorista: 'Bruno', c_especie: 'o_teca', c_peso: '9' });
    await lancar(id, v, { c_dia: '2026-11-12', c_motorista: 'Ana', c_especie: 'o_pinus', c_peso: '100.5' });
    await lancar(id, v, { c_dia: '2026-11-11', c_motorista: 'Caio', c_especie: 'o_teca', c_peso: '20' });
    return id;
  };
  it('quem já tinha aberto a lista vê as colunas, a ordem, o filtro e a soma novos depois de publicar', async () => {
    const id = await comTres();
    await abrirUso(id);
    await screen.findByText('Bruno');
    expect(naTela()).toEqual(['Caio', 'Ana', 'Bruno']);
    expect(cabecalhos().slice(0, 3)).toEqual(['Dia', 'Motorista', 'Espécie']);
    cleanup();
    await abrirLista(id);
    await menu('Opções de Peso', 'Subir');
    await menu('Opções de Dia', 'Tirar');
    await menu('Opções de Espécie', 'Tirar');
    await escolher('Ordenar por', 'Peso');
    await ligar('Filtrar por Espécie');
    await ligar('Somar Peso');
    await publicar(id);
    cleanup();
    await abrirUso(id);
    await screen.findByText('Bruno');
    expect(cabecalhos()).toEqual(['Motorista', 'Peso', 'Custo', 'Apelido', 'Situação']);
    expect(naTela()).toEqual(['Ana', 'Caio', 'Bruno']);
    await waitFor(() => expect(document.querySelector('.b1-sum__extra')).toHaveTextContent('Peso 129,5'));
    // Filtro de um campo que não é coluna: a pílula está na faixa mesmo assim.
    expect(document.querySelector('.b1-fr')).toHaveTextContent('Espécie');
  });
  it('ordena por quando foi lançado e por campo fora das colunas', async () => {
    const id = await comTres({ colunas: [{ campo: 'c_motorista' }], ordem: { campo: 'c_dia', direcao: 'asc' } });
    await abrirUso(id);
    await screen.findByText('Bruno');
    expect(naTela()).toEqual(['Bruno', 'Caio', 'Ana']);
    cleanup();
    await servidor.defs.alterar(servidor.EU, { operation_id: `ordem-${(n += 1)}`, id, versao: (await lido(id)).versao, alteracoes: mudarLista(await rascunho(id), { ordem: { campo: 'criado_em', direcao: 'asc' } }).alteracoes });
    await publicar(id);
    await abrirUso(id);
    await screen.findByText('Bruno');
    expect(naTela()).toEqual(['Bruno', 'Ana', 'Caio']);
  });
  it('abre em cartões agrupados, com os grupos em ordem alfabética e a ordem do módulo dentro deles', async () => {
    const id = await comTres({ modo: 'cartoes', agrupar: 'c_especie', ordem: { campo: 'numero', direcao: 'desc' } });
    await abrirUso(id);
    await screen.findAllByText('Bruno');
    expect(screen.getAllByTestId('b1-card-separador').map((x) => x.textContent)).toEqual(['Pinus', 'Teca']);
    expect(screen.getAllByTestId('b1-card').map((x) => ['Ana', 'Bruno', 'Caio'].find((nome) => x.textContent.includes(nome)))).toEqual(['Ana', 'Caio', 'Bruno']);
  });
  it('no celular os grupos também aparecem', async () => {
    estado.largura = 390;
    const id = await comTres({ modo: 'cartoes', agrupar: 'c_especie' });
    await abrirUso(id);
    await screen.findAllByTestId('uso-linha-celular');
    expect(screen.getAllByTestId('b1-card-separador').map((x) => x.textContent)).toEqual(['Pinus', 'Teca']);
  });
});

describe('as contas da aba', () => {
  it('tudo o que a aba oferece passa na conferência de publicar', () => {
    const def = documento();
    const conferir = (alteracoes) => { const r = CONSTRUTOR_DO_MODULO.aplicar(def, alteracoes, {}); return CONSTRUTOR_DO_MODULO.conferir(r.definicao, { catalogo: CATALOGO_DO_MAIKE }).problemas; };
    for (const o of opcoesDaOrdem(def)) expect(conferir(mudarLista(def, { ordem: { campo: o.value, direcao: 'asc' } }).alteracoes)).toEqual([]);
    for (const c of camposParaSomar(def)) expect(conferir(ligarNaLista(def, 'totais', c.id, true).alteracoes)).toEqual([]);
    for (const c of camposParaONome(def)) expect(conferir([{ op: 'definir_titulo', campos: [c.id] }])).toEqual([]);
  });
  it('mudar a ordem não congela as colunas de hoje; os modelos prontos têm prévia', async () => {
    expect(mudarLista(documento(), { ordem: { campo: 'numero', direcao: 'asc' } }).alteracoes).toEqual([{ op: 'definir_telas', telas: { listagem: { ordem: { campo: 'numero', direcao: 'asc' } } } }]);
    for (const m of ['saida-de-madeira', 'checklist-de-maquinas']) {
      const def = servidor.doModelo(m)[0].documento;
      const { registros } = listaDeExemplo(def, { hoje: '2026-11-16', usuario: { id: 'u1', rotulo: 'Dono' } });
      expect(registros).toHaveLength(3);
      expect(colunasDaLista(def).length).toBeGreaterThan(3);
    }
  });
});

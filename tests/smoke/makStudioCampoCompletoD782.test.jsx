/**
 * D-PROD-782 — o campo completo pela tela e quem vê cada campo: a janela do campo, o uso com o que ela gravou e a tela Permissões, com as
 * páginas reais e o serviço real do Studio em memória. Mocks só da borda: sessão e empresas. Dados inventados.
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
import * as S from '../../compartilhado/makStudio/index.js';
import { CATALOGO_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/maike.js';
import { ajustesNaTela, alteracoesDaLista, arrumarOpcoes, dadosDosAjustes, entraNaBusca, grupoNovo, opcoesNaTela, quemVeDepois, retirarGrupo, trazerDeVolta, unidadesDoCampo } from '@/domain/makStudio/campoCompleto';
import { linhaDoCelular } from '@/domain/makStudio/usoNaTela';

const estado = vi.hoisted(() => ({ largura: 1280, conta: 'cli-1', online: true }));
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: estado.conta, user: { id: 'u1', nome: 'Dono' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()), getCachedUser: () => ({ id: 'u1', login: 'dono', mak_studio: true, administrador_fazenda: true }),
  getCurrentUser: vi.fn(async () => ({ login: 'dono', cliente_id: estado.conta, role: 'admin' })), carregarPermissaoEfetiva: vi.fn(async () => null),
}));
vi.mock('@/services/empresaService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), listEmpresas: async () => [{ id: 'emp-1', apelido: 'Demonstração', fuso_horario: 'America/Cuiaba' }] }));

const cadastros = { usuario: Object.fromEntries([['u1', 'Dono'], ['u2', 'Bia'], ['u3', 'Caio']].map(([id, rotulo]) => [id, { id, rotulo, ativo: true, dados: {}, listas: {} }])) };
let servidor; let backend; let n = 0;
beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear(); window.sessionStorage.clear();
  estado.largura = 1280; estado.conta = `cli-${Math.random().toString(36).slice(2, 9)}`; estado.online = true;
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => estado.online });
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
  motor.configurarMotorDeSincronizacao({ porta: (await import('@/lib/offline/sincronizacao/filaDeEnvio')).criarFilaEmMemoria(), online: () => estado.online, sorteio: () => 0 });
  motor.definirSessaoDaFila({ cliente_id: estado.conta, usuario_id: 'u1' });
  servidor = criarServidorDoStudio({ cadastros });
  backend = instalarBackendFake(async (req) => (await servidor.responder(req)) ?? undefined);
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const CAMPOS = [
  { id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome' },
  { id: 'c_especie', tipo: 'lista', rotulo: 'Espécie', opcoes: [{ id: 'o_pinus', rotulo: 'Pinus' }, { id: 'o_teca', rotulo: 'Teca' }, { id: 'o_ipe', rotulo: 'Ipê' }] },
  { id: 'c_peso', tipo: 'peso', rotulo: 'Peso' },
  { id: 'c_preco', tipo: 'monetario', rotulo: 'Preço' },
  { id: 'c_total', tipo: 'formula', rotulo: 'Total', grandeza: 'dinheiro', formula: { op: 'multiplicar', args: [{ campo: 'c_preco' }, { valor: '2' }] } },
];
const documento = (campos = CAMPOS, mais = {}) => ({ formato: 1, tipo: 'modulo', nome: 'Carga', categoria: 'outros', titulo: [], campos, ...mais });
const semear = async (campos, mais, o = {}) => (await servidor.semear({ pecas: [{ chave: 'modulo', documento: documento(campos, mais) }], alterado_em: '2026-11-16T12:00:00.000Z', ...o }))[0];
const lido = async (id) => (await servidor.defs.abrir(servidor.EU, id)).definicao;
const campoDe = async (id, campo) => (await lido(id)).rascunho.campos.find((c) => c.id === campo);

const clicar = (el) => act(async () => { fireEvent.click(el); });
const abrir = async (pagina, endereco) => {
  const { default: Pagina } = await (pagina === 'MakStudio' ? import('@/pages/MakStudio') : import('@/pages/ModuloCriado'));
  const { default: ConfirmacaoHost } = await import('@/components/common/MaikeAvisosHost');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, networkMode: 'always' } } });
  await act(async () => { render(<MemoryRouter initialEntries={[endereco]}><QueryClientProvider client={cliente}><Pagina /><ConfirmacaoHost /></QueryClientProvider></MemoryRouter>); });
};
const abrirCampos = async (id) => { await abrir('MakStudio', `/makstudio?definicao=${id}`); await irParaParte('Campos'); };
const menu = async (rotulo, item) => { await clicar(screen.getByRole('button', { name: rotulo })); await clicar(await screen.findByRole('menuitem', { name: item })); };
const janela = () => within(screen.getByTestId('studio-janela-campo'));
const editar = async (nome) => { await menu(`Opções de ${nome}`, 'Editar'); await screen.findByTestId('studio-janela-campo'); };
const ajustar = () => clicar(janela().getByRole('button', { name: 'Mais ajustes' }));
const escolher = async (rotulo, opcao) => { await clicar(janela().getByRole('combobox', { name: rotulo })); await clicar(await screen.findByRole('option', { name: opcao })); };
const ligar = (nome) => clicar(janela().getByRole('switch', { name: nome }));
const digitar = (testId, value) => act(async () => { fireEvent.change(janela().getByTestId(testId), { target: { value } }); });
const guardar = () => clicar(janela().getByRole('button', { name: 'Salvar' }));
const salvar = async () => { await guardar(); await waitFor(() => expect(screen.queryByTestId('studio-janela-campo')).toBeNull()); };

describe('a janela do campo', () => {
  it('número: começa com, limites, casas e unidade; e o que não serve é dito antes de gravar', async () => {
    const id = await semear();
    await abrirCampos(id);
    await editar('Peso'); await ajustar();
    await escolher('Começa com', 'Um valor fixo');
    await digitar('studio-ajuste-valor', '5');
    await digitar('studio-ajuste-minimo', '10');
    await guardar();
    expect(janela().getByRole('alert')).toHaveTextContent('O valor inicial não serve para este campo.');
    await digitar('studio-ajuste-maximo', '8');
    await guardar();
    expect(janela().getByRole('alert')).toHaveTextContent('O mínimo é maior que o máximo.');
    await digitar('studio-ajuste-valor', '12,5');
    await digitar('studio-ajuste-maximo', '30');
    await escolher('Casas decimais', '1');
    await escolher('Unidade', 't');
    await salvar();
    expect(await campoDe(id, 'c_peso')).toEqual({ id: 'c_peso', tipo: 'peso', rotulo: 'Peso', padrao: '12.5', minimo: '10', maximo: '30', casas: 1, unidade: 't' });
    // Abrir e salvar sem mexer não muda nada.
    const { versao } = await lido(id);
    await editar('Peso'); await ajustar(); await salvar();
    expect((await lido(id)).versao).toBe(versao);
  });

  it('campo já publicado não troca de unidade, nem passa a aceitar vários', async () => {
    const id = await semear([...CAMPOS, { id: 'c_quem', tipo: 'vinculo', alvo: 'usuario', rotulo: 'Quem' }], {}, { ate: 'teste' });
    await abrirCampos(id);
    await editar('Peso'); await ajustar();
    expect(janela().getByText(/números guardados mudariam de sentido/)).toBeInTheDocument();
    await clicar(janela().getByRole('button', { name: 'Cancelar' }));
    await editar('Quem'); await ajustar();
    expect(janela().queryByRole('switch', { name: 'Aceita várias escolhas' })).toBeNull();
  });

  it('opções: renomear mantém a mesma opção; cor, ordem, retirar e trazer de volta', async () => {
    const id = await semear();
    await abrirCampos(id);
    await editar('Espécie');
    await menu('Opções de Teca', 'Nome e cor');
    await digitar('studio-opcao-nome', 'Teca nobre');
    await escolher('Cor', 'Verde');
    await menu('Opções de Teca nobre', 'Subir');
    await menu('Opções de Ipê', 'Retirar');
    await clicar(janela().getByTestId('studio-nova-opcao'));
    await digitar('studio-opcao-nome', 'pinus');
    await guardar();
    expect(janela().getByRole('alert')).toHaveTextContent('está repetida');
    await digitar('studio-opcao-nome', 'Cedro');
    await salvar();
    expect((await campoDe(id, 'c_especie')).opcoes).toEqual([{ id: 'o_teca', rotulo: 'Teca nobre', cor: 'verde' }, { id: 'o_pinus', rotulo: 'Pinus' }, { id: 'o_ipe', rotulo: 'Ipê', inativa: true }, { id: 'o_cedro', rotulo: 'Cedro' }]);
    await editar('Espécie');
    await clicar(within(janela().getByTestId('studio-opcao-o_ipe')).getByRole('button', { name: 'Trazer de volta' }));
    await salvar();
    expect((await campoDe(id, 'c_especie')).opcoes[2]).toEqual({ id: 'o_ipe', rotulo: 'Ipê' });
  });

  it('lista nova: escreve uma por linha, dá cor e escolhe com qual começa', async () => {
    const id = await semear();
    await abrirCampos(id);
    await clicar(screen.getByRole('button', { name: 'Novo campo' }));
    await screen.findByTestId('studio-janela-campo');
    await digitar('studio-campo-nome', 'Turno');
    await act(async () => { fireEvent.change(janela().getByRole('textbox', { name: 'Opções, uma por linha' }), { target: { value: 'Manhã\nTarde' } }); });
    await clicar(janela().getByTestId('studio-dar-cor'));
    await menu('Opções de Tarde', 'Nome e cor');
    await escolher('Cor', 'Azul');
    await ajustar();
    await escolher('Começa com', 'Tarde');
    await ligar('Filtro rápido na lista');
    await salvar();
    const d = (await lido(id)).rascunho;
    expect(d.campos.at(-1)).toMatchObject({ rotulo: 'Turno', tipo: 'lista', padrao: 'o_2', filtro: true, opcoes: [{ id: 'o_1', rotulo: 'Manhã' }, { id: 'o_2', rotulo: 'Tarde', cor: 'azul' }] });
    expect(d.telas.listagem.filtros_rapidos).toEqual([d.campos.at(-1).id]);
    expect(S.conferirModulo(d, { catalogo: CATALOGO_DO_MAIKE }).problemas).toEqual([]);
  });

  it('obrigatório em alguns casos, só leitura e quem vê, com um grupo novo que alcança a conta', async () => {
    const id = await semear();
    await abrirCampos(id);
    await editar('Nome'); await ajustar();
    await ligar('Só leitura');
    await guardar();
    expect(janela().getByRole('alert')).toHaveTextContent('Um campo só leitura precisa de um valor inicial.');
    await ligar('Só leitura');
    await escolher('Obrigatório em alguns casos', 'Só quando…');
    await guardar();
    expect(janela().getByRole('alert')).toHaveTextContent('Complete quando o campo é obrigatório.');
    await escolher('Quando o campo', 'Espécie');
    await escolher('Valor', 'Teca');
    await salvar();
    expect((await campoDe(id, 'c_nome')).obrigatorio_se).toEqual({ campo: 'c_especie', op: 'igual', valor: 'o_teca' });
    expect(screen.getByTestId('studio-campo-c_nome')).toHaveTextContent('obrigatório quando: Espécie é Teca');

    await editar('Preço'); await ajustar();
    await escolher('Quem vê', 'Um grupo novo…');
    await digitar('studio-ajuste-grupo', 'Valores');
    await salvar();
    const d = (await lido(id)).rascunho;
    const [grupo] = d.grupos_acesso;
    expect(grupo.nome).toBe('Valores');
    expect(d.campos.filter((c) => c.grupo_acesso === grupo.id).map((c) => c.id)).toEqual(['c_preco', 'c_total']);
    expect(S.conferirModulo(d, { catalogo: CATALOGO_DO_MAIKE }).problemas).toEqual([]);
    expect(screen.getByTestId(`studio-grupo-${grupo.id}`)).toHaveTextContent('Preço, Total');
    // A conta usa um valor restrito: não se abre sozinha.
    await editar('Total'); await ajustar();
    await escolher('Quem vê', 'Todos');
    await guardar();
    expect(janela().getByRole('alert')).toHaveTextContent('Este campo usa um valor restrito, e não pode ser visto por todos.');
  });

  it('os grupos: renomear, e retirar diz quais campos se abrem', async () => {
    const id = await semear(CAMPOS.map((c) => (['c_preco', 'c_total'].includes(c.id) ? { ...c, grupo_acesso: 'g_valores' } : c)), { grupos_acesso: [{ id: 'g_valores', nome: 'Valores' }] });
    await abrirCampos(id);
    await menu('Opções do grupo Valores', 'Renomear');
    const doGrupo = await screen.findByTestId('studio-grupo-nome');
    await act(async () => { fireEvent.change(doGrupo, { target: { value: 'Custos' } }); });
    await clicar(within(screen.getByTestId('studio-janela-grupo')).getByRole('button', { name: 'Salvar' }));
    await waitFor(async () => expect((await lido(id)).rascunho.grupos_acesso).toEqual([{ id: 'g_valores', nome: 'Custos' }]));
    await waitFor(() => expect(screen.queryByTestId('studio-janela-grupo')).toBeNull());
    await menu('Opções do grupo Custos', 'Retirar');
    await screen.findByText(/passam a ver: Preço, Total/);
    await clicar(screen.getAllByRole('button', { name: 'Retirar' }).at(-1));
    await waitFor(async () => expect((await lido(id)).rascunho.grupos_acesso).toEqual([]));
    expect((await lido(id)).rascunho.campos.some((c) => c.grupo_acesso)).toBe(false);
  });

  it('num cadastro do sistema: os mesmos ajustes, sem o que é da lista de um módulo', async () => {
    await abrir('MakStudio', '/makstudio?cadastro=produto');
    await clicar((await screen.findAllByRole('button', { name: 'Novo campo' }))[0]);
    await screen.findByTestId('studio-janela-campo');
    await digitar('studio-campo-nome', 'Registro no ministério');
    await ajustar();
    expect(janela().queryByRole('switch', { name: 'Filtro rápido na lista' })).toBeNull();
    await digitar('studio-ajuste-letras', '12');
    await escolher('Quem vê', 'Um grupo novo…');
    await digitar('studio-ajuste-grupo', 'Compras');
    await salvar();
    const [extensao] = (await servidor.defs.listar(servidor.EU, {})).filter((d) => d.tipo === 'extensao');
    const d = (await lido(extensao.id)).rascunho;
    expect(d.campos[0]).toMatchObject({ max_caracteres: 12, grupo_acesso: d.grupos_acesso[0].id });
    expect(S.conferirExtensao(d, { catalogo: CATALOGO_DO_MAIKE }).problemas).toEqual([]);
  });
});

describe('em uso, vale o que a janela ofereceu', () => {
  const VISITA = [
    { id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome', max_caracteres: 10, ajuda: 'Como a pessoa é chamada' },
    { id: 'c_dia', tipo: 'data', rotulo: 'Dia', padrao: 'hoje', somente_leitura: true },
    { id: 'c_hora', tipo: 'data_hora', rotulo: 'Lançado às', padrao: 'agora', somente_leitura: true },
    { id: 'c_grau', tipo: 'lista', rotulo: 'Grau', padrao: 'o_alto', opcoes: [{ id: 'o_alto', rotulo: 'Alto', cor: 'vermelho' }, { id: 'o_baixo', rotulo: 'Baixo' }] },
    { id: 'c_turma', tipo: 'vinculo', alvo: 'usuario', multiplo: true, rotulo: 'Turma', padrao: 'usuario_atual', filtro: true, ajuda: 'Quem foi junto' },
    { id: 'c_motivo', tipo: 'texto_curto', rotulo: 'Motivo', obrigatorio_se: { campo: 'c_grau', op: 'igual', valor: 'o_alto' } },
  ];
  const gravados = () => backend.chamadas.filter((c) => c.method === 'POST' && c.path === '/studio/registros');
  const campo = (rotulo) => screen.getByLabelText(rotulo, { exact: false, selector: 'input' });
  const escrever = (rotulo, v) => act(async () => { const c = campo(rotulo); fireEvent.focus(c); fireEvent.change(c, { target: { value: v } }); fireEvent.blur(c); });
  const enviar = () => act(async () => { fireEvent.submit(screen.getByTestId('uso-formulario')); });
  for (const online of [true, false]) {
    it(`${online ? 'com' : 'sem'} internet: começa preenchido, cobra só no caso, grava vários e mostra a cor`, async () => {
      const id = await semear(VISITA, {}, { ate: 'todos' });
      await abrir('ModuloCriado', `/modulocriado?m=${id}`);
      const nova = await screen.findAllByRole('button', { name: /^nov[ao] /i });
      if (!online) { await act(async () => { estado.online = false; window.dispatchEvent(new Event('offline')); }); }
      await clicar(nova[0]);
      expect(await screen.findByText('Como a pessoa é chamada')).toBeInTheDocument();
      if (online) expect(await screen.findByText('Quem foi junto')).toBeInTheDocument();
      await escrever('Nome', 'Ana');
      // O relógio andou entre abrir e salvar: a hora que vale é a do envio, e o campo só leitura não recusa.
      await act(async () => { await new Promise((r) => { setTimeout(r, 20); }); });
      await enviar();
      expect(screen.getByTestId('uso-formulario')).toHaveTextContent('Motivo é obrigatório');
      await escrever('Motivo', 'Chuva');
      await enviar();
      await waitFor(() => expect(screen.queryByTestId('uso-formulario')).toBeNull());
      if (online) {
        await waitFor(() => expect(gravados()).toHaveLength(1));
        const { registros } = await servidor.registros.listar(servidor.EU, { modulo_id: id, empresa_id: 'emp-1', ambiente: 'real', limite: 10, situacoes: [], filtros: [{ campo: 'c_turma', op: 'igual', valor: 'u1' }] });
        expect(registros[0].valores).toMatchObject({ c_nome: 'Ana', c_grau: 'o_alto', c_turma: [{ id: 'u1', rotulo: 'Dono' }], c_motivo: 'Chuva', c_dia: '2026-11-16' });
      }
      const selo = (await screen.findAllByText('Alto'))[0];
      expect(selo.className).toContain('--ds-erro');
    });
  }

  it('no celular: a janela tem os mesmos ajustes, e a linha da lista mostra a cor', async () => {
    estado.largura = 390;
    const id = await semear(VISITA, { titulo: ['c_nome'] }, { ate: 'todos' });
    await servidor.registros.executar(servidor.EU, { operation_id: `cel-${(n += 1)}-operacao`, acao: 'criar', modulo_id: id, versao_definicao: 1, empresa_id: 'emp-1', ambiente: 'real', registro_id: crypto.randomUUID(), valores: { c_nome: 'Ana', c_motivo: 'Chuva' } });
    await abrir('ModuloCriado', `/modulocriado?m=${id}`);
    const linha = await screen.findByTestId('uso-linha-celular');
    expect(within(linha).getByText('Alto').className).toContain('--ds-erro');
    await act(async () => { fireEvent.doubleClick(linha); });
    expect(await within(await screen.findByTestId('uso-registro')).findByText('Alto')).toBeInTheDocument();
    cleanup();
    await abrirCampos(id);
    await editar('Grau'); await ajustar();
    expect(janela().getByTestId('studio-opcao-o_alto')).toBeInTheDocument();
    expect(janela().getByText('Quem vê')).toBeInTheDocument();
  });

  it('na linha do celular, o selo sai do texto', () => {
    const r = { numero: 1, valores: { c_nome: 'Ana', c_grau: 'o_alto', c_turma: [{ id: 'u1', rotulo: 'Dono' }, { id: 'u2', rotulo: 'Bia' }] } };
    const def = documento(VISITA);
    expect(linhaDoCelular(def, S.listaDoModulo(def, null).colunas, r)).toEqual({ titulo: 'Carga 1', detalhe: 'Ana · Dono, Bia', selos: ['c_grau'] });
  });

  it('quem só vê o grupo cria com o valor inicial, e não com outro', () => {
    const def = documento([{ id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome' }, { id: 'c_taxa', tipo: 'decimal', rotulo: 'Taxa', padrao: '3', grupo_acesso: 'g_v' }], { grupos_acesso: [{ id: 'g_v', nome: 'Valores' }] });
    const ctx = { hoje: '2026-11-16', agora: '2026-11-16T12:00:00.000Z', grupos: { g_v: 'ver' } };
    expect(S.prepararRegistro(def, { ...S.entradaInicial(def, ctx), c_nome: 'A' }, ctx)).toMatchObject({ ok: true, valores: { c_taxa: '3' } });
    expect(S.prepararRegistro(def, { c_taxa: '4' }, ctx).erros[0].codigo).toBe('sem_permissao_campo');
    expect(S.mudancasSemPermissao(def, { c_taxa: '3' }, null, { g_v: 'ver' }, def)).toEqual([]);
    expect(S.mudancasSemPermissao(def, { c_taxa: '3' }, null, { g_v: 'ver' }, documento([{ ...def.campos[1], grupo_acesso: undefined }]))).toHaveLength(1);
  });
});

describe('por trás da janela', () => {
  const aplicar = (d, alteracoes, publicados = []) => { const r = S.aplicarAlteracoes(d, alteracoes, { publicados }); expect(r.problemas).toBeUndefined(); return r.definicao; };
  const conferir = (d) => S.conferirModulo(d, { catalogo: CATALOGO_DO_MAIKE }).problemas.map((p) => p.codigo);

  it('unidade: a do tipo não se escreve; número puro ganha uma; a que veio da conversa continua', () => {
    const trocar = (c, unidade) => dadosDosAjustes(c, { ...ajustesNaTela(c, null), unidade }, []).dados;
    expect(trocar({ tipo: 'peso' }, 'massa:kg')).toEqual({});
    expect(trocar({ tipo: 'peso', unidade: 't' }, 'massa:kg')).toEqual({ unidade: null });
    expect(trocar({ tipo: 'volume' }, 'volume:m3')).toEqual({ unidade: 'm³' });
    expect(trocar({ tipo: 'quantidade' }, 'cabecas:cab')).toEqual({ grandeza: 'cabecas', unidade: 'cab' });
    expect(trocar({ tipo: 'quantidade', grandeza: 'massa', unidade: 't' }, '')).toEqual({ grandeza: null, unidade: null });
    expect(trocar({ tipo: 'duracao' }, 'tempo:h')).toEqual({ unidade: 'h' });
    expect(unidadesDoCampo({ tipo: 'quantidade', grandeza: 'massa', unidade: 'saca' }).at(-1).label).toBe('saca');
    expect([unidadesDoCampo({ tipo: 'monetario' }), unidadesDoCampo({ tipo: 'texto_curto' })]).toEqual([[], []]);
    for (const c of [{ tipo: 'duracao', unidade: 'h' }, { tipo: 'quantidade', grandeza: 'cabecas', unidade: 'cab' }, { tipo: 'volume', unidade: 'm³' }]) expect(conferir(documento([{ id: 'c_x', rotulo: 'X', ...c }]))).toEqual([]);
  });

  it('retirar a opção com que o campo começa tira o valor inicial junto', () => {
    const c = { ...CAMPOS[1], padrao: 'o_teca' };
    const opcoes = arrumarOpcoes(opcoesNaTela(c).map((o) => (o.id === 'o_teca' ? { ...o, inativa: true } : o)), false).opcoes;
    expect(dadosDosAjustes(c, ajustesNaTela(c, null), opcoes).dados).toEqual({ padrao: null });
  });
  it('opção nova com o nome de uma retirada traz a mesma de volta', () => {
    const c = { ...CAMPOS[1], opcoes: [{ id: 'o_a', rotulo: 'A' }, { id: 'o_b', rotulo: 'Ipê', inativa: true }] };
    expect(arrumarOpcoes([...opcoesNaTela(c), { chave: '#3', rotulo: 'ipe', cor: 'azul' }], false).opcoes.map(({ id, rotulo, cor, inativa }) => [id, rotulo, cor, inativa])).toEqual([['o_a', 'A', undefined, undefined], ['o_b', 'ipe', 'azul', undefined]]);
  });

  it('busca: tirar um, marcar um número e desmarcar o único marcado', () => {
    const def = documento();
    const mudar = (d, id, busca) => aplicar(d, alteracoesDaLista(d, id, { ...ajustesNaTela(d.campos.find((c) => c.id === id), d), busca }).alteracoes);
    const naBusca = (d) => d.campos.filter((c) => entraNaBusca(d, c)).map((c) => c.id);
    expect(naBusca(def)).toEqual(['c_nome', 'c_especie']);
    expect(naBusca(mudar(def, 'c_nome', false))).toEqual(['c_especie']);
    const comPeso = mudar(def, 'c_peso', true);
    expect(naBusca(comPeso)).toEqual(['c_nome', 'c_especie', 'c_peso']);
    const so = documento(CAMPOS.map((c) => (c.id === 'c_nome' ? { ...c, pesquisa: true } : c)));
    expect(naBusca(mudar(so, 'c_nome', false))).toEqual(['c_especie']);
  });

  it('filtro e ordem respeitam o máximo de campos prontos para procurar', () => {
    const muitos = Array.from({ length: 17 }, (_, i) => ({ id: `c_f${i}`, tipo: 'texto_curto', rotulo: `Campo ${i}`, ...(i < 16 ? { filtro: true } : {}) }));
    const def = documento(muitos, { telas: { listagem: { filtros_rapidos: muitos.slice(0, 16).map((c) => c.id) } } });
    expect(alteracoesDaLista(def, 'c_f16', { ...ajustesNaTela(muitos[16], def), ordem: true }).problema).toMatch(/aceita até 16 campos/);
    const livre = documento();
    const d = aplicar(livre, alteracoesDaLista(livre, 'c_peso', { ...ajustesNaTela(CAMPOS[2], livre), ordem: true, filtro: true }).alteracoes);
    expect(d.telas.listagem).toEqual({ filtros_rapidos: ['c_peso'], ordem: { campo: 'c_peso', direcao: 'desc' } });
    expect(conferir(d)).toEqual([]);
  });

  it('quem vê: trocar o grupo leva quem o usa; abrir não abre os outros; nome do registro e mistura são recusados', () => {
    const grupos_acesso = [{ id: 'g_a', nome: 'A' }, { id: 'g_b', nome: 'B' }];
    const [nome, especie, peso, preco, total] = CAMPOS;
    const def = documento([nome, especie, peso, { ...preco, grupo_acesso: 'g_a' }, { ...total, grupo_acesso: 'g_a' }, { ...total, id: 'c_dobro', rotulo: 'Dobro', grupo_acesso: 'g_a', formula: { op: 'multiplicar', args: [{ campo: 'c_total' }, { valor: '2' }] } }], { grupos_acesso });
    expect(quemVeDepois(def, preco, 'g_b', 'g_a')).toEqual({ grupo: 'g_b', outros: { c_total: 'g_b', c_dobro: 'g_b' } });
    expect(quemVeDepois(def, preco, '', 'g_a')).toEqual({ grupo: '', outros: {} });
    expect(quemVeDepois(documento(), preco, 'g_a', '')).toEqual({ grupo: 'g_a', outros: { c_total: 'g_a' } });
    expect(quemVeDepois(documento(CAMPOS, { titulo: ['c_nome'] }), nome, 'g_a', '').problema).toMatch(/faz parte do nome do registro/);
    const condicional = { ...nome, obrigatorio_se: { campo: 'c_preco', op: 'nao_vazio' } };
    expect(quemVeDepois(documento([condicional, preco]), preco, 'g_a', '')).toEqual({ grupo: 'g_a', outros: { c_nome: 'g_a' } });
    const outro = { ...peso, grupo_acesso: 'g_b' };
    expect(quemVeDepois(documento([outro, preco, { ...total, formula: { op: 'dividir', args: [{ campo: 'c_preco' }, { campo: 'c_peso' }] }, grupo_acesso: 'g_b' }], { grupos_acesso }), preco, 'g_a', '').problema).toMatch(/grupos de acesso diferentes/);
  });

  it('campo restrito retirado não se abre quando o grupo some, e volta com o grupo', () => {
    const def = documento([CAMPOS[0], { ...CAMPOS[3], grupo_acesso: 'g_a' }], { grupos_acesso: [{ id: 'g_a', nome: 'A' }] });
    let d = aplicar(def, [{ op: 'remover_campo', campo: 'c_preco' }], ['c_preco']);
    d = aplicar(d, retirarGrupo(d, 'g_a'));
    const c = d.campos.find((x) => x.id === 'c_preco');
    expect(c).toMatchObject({ aposentado: true, grupo_acesso: 'g_a' });
    d = aplicar(d, trazerDeVolta(d, c));
    expect([conferir(d), S.podeVerCampo(d.campos[1], {})]).toEqual([[], false]);
  });
  it('dois grupos não têm o mesmo nome, e o id de um retirado não volta', () => {
    const def = documento(CAMPOS, { grupos_acesso: [{ id: 'g_valores', nome: 'Valores' }] });
    expect(grupoNovo(def, ' valores ').problema).toMatch(/Já existe o grupo/);
    const [a, b] = [grupoNovo(documento(), 'Valores').item, grupoNovo(documento(), 'Valores').item];
    expect([S.idValido(a.id), a.id === b.id]).toEqual([true, false]);
  });
});

describe('Permissões', () => {
  it('dá a cada pessoa o módulo, as ações e o grupo de campos, na forma que o servidor lê', async () => {
    const restritos = CAMPOS.map((c) => (['c_preco', 'c_total'].includes(c.id) ? { ...c, grupo_acesso: 'g_valores' } : c));
    const id = await semear(restritos, { grupos_acesso: [{ id: 'g_valores', nome: 'Valores' }] }, { ate: 'todos' });
    const { default: PermissoesDoStudio } = await import('@/components/usuarios/PermissoesDoStudio');
    let atual;
    const Tela = () => { const [d, setD] = React.useState({ modulos_permitidos: ['mapa'], permissoes_telas: [{ tela_id: 'pec-lotes', visualizar: true }] }); atual = d; return <PermissoesDoStudio formData={d} onChange={(campo, v) => setD((x) => ({ ...x, [campo]: v }))} />; };
    await act(async () => { render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, networkMode: 'always' } } })}><Tela /></QueryClientProvider>); });
    const linha = () => atual.permissoes_telas.find((l) => l.tela_id === `studio:${id}`);
    const caixa = (nome) => within(screen.getByTestId(`permissao-studio-${id}`)).getByRole('checkbox', { name: nome });
    await screen.findByTestId(`permissao-studio-${id}`);
    expect(caixa('Ver')).toBeDisabled();
    await clicar(caixa('Usar Carga')); await clicar(caixa('Criar'));
    expect(within(screen.getByRole('group', { name: 'Valores' })).getByText('Preço, Total')).toBeInTheDocument();
    await clicar(caixa('Ver e alterar'));
    expect(linha()).toMatchObject({ modulo_id: 'mak-studio', visualizar: true, novo: true, grupos: { g_valores: 'editar' } });
    await clicar(caixa('Ver e alterar'));
    expect(linha().grupos).toEqual({ g_valores: 'ver' });
    await clicar(caixa('Ver'));
    expect(linha().grupos).toEqual({});
    expect(atual.modulos_permitidos).toEqual(['mapa', 'mak-studio']);
    expect(atual.permissoes_telas[0]).toEqual({ tela_id: 'pec-lotes', visualizar: true });
    expect(screen.queryByRole('checkbox', { name: 'Aprovar' })).toBeNull();
  });
});

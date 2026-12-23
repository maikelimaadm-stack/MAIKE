/**
 * D-PROD-146 — tela Parceiros montada de verdade (página, motor Base1, service,
 * API, porta e nativeHttpClient reais). Mocks só da borda: `fetch` (backend
 * falso) e a sessão (usuário/permissão efetiva, tenant do JWT).
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, within, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { API_FAKE, envelope, erroServidor, escolherOpcao, instalarBackendFake } from './fixtures/gestaoBackendFake.js';

/** O id gerado no aparelho vai na criação: o mesmo em toda tentativa do formulário. */
const ID_DO_APARELHO = expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f-]{27}$/);

const sessao = vi.hoisted(() => ({ permissao: /** @type {any} */ (null), clienteId: 'cli-1' }));

vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: sessao.clienteId, user: { id: 'u1' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({
  ...(await importOriginal()),
  getCurrentUser: vi.fn(async () => ({ login: 'operador', cliente_id: sessao.clienteId })),
  carregarPermissaoEfetiva: vi.fn(async () => sessao.permissao),
}));

const linhaTela = (tela, acoes) => ({
  tela_id: tela,
  visualizar: true,
  novo: false,
  salvar: false,
  editar: false,
  excluir: false,
  importar: false,
  exportar: false,
  ...acoes,
});
const permissaoCom = (acoes) => ({
  user_email: 'operador',
  modulos_permitidos: ['gestao-rural'],
  permissoes_telas: [linhaTela('ges-parceiros', acoes)],
});

const PJ = {
  id: 'p1', empresa_id: 'emp-1', numero_cadastro: '7', tipo_pessoa: 'Jurídica', nome: 'AGRO SOL', razao_social: 'AGRO SOL LTDA',
  cpf: null, cnpj: '11222333000181', rg: null, data_nascimento: null, inscricao_estadual: '123', nome_responsavel: null,
  telefone: '6533334444', email: null, endereco: null, cidade: 'CUIABA', codigo_ibge: null, estado: 'MT', cep: null, observacoes: null,
  papeis: ['fornecedor'], tipos_legados: [], ativo: true, created_date: '2026-01-01T00:00:00Z', updated_date: '2026-01-01T00:00:00Z',
};
const LEGADO = { ...PJ, id: 'p2', numero_cadastro: '8', nome: 'FAZENDA VELHA', papeis: [], tipos_legados: ['Vendedor de gado'] };

const empresaSelecionada = (id) => {
  window.localStorage.setItem('empresa_selecionada_id', id);
  window.localStorage.setItem('empresa_selecionada_cliente_id', sessao.clienteId);
};

const montar = async () => {
  const { default: Parceiros } = await import('@/pages/Parceiros');
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <Toaster />
      <Parceiros />
    </QueryClientProvider>,
  );
  return { queryClient };
};

/** As guias têm número (D-PROD-774), que muda com os papéis: aqui vale o nome. */
const acharGuia = (form, nome) => within(form).getAllByRole('tab').find((x) => x.textContent.trim().replace(/^\d+\. /, '') === nome) ?? null;
const abrirRegistro = async (nome) => {
  const celula = await screen.findByText(nome);
  fireEvent.doubleClick(celula);
  await waitFor(() => expect(screen.getByTestId('b1-form')).toBeTruthy());
};

let backend;
let registros;
let proximaResposta;
/** @type {Promise<void> | null} PATCH segurado até o teste liberar (resposta atrasada). */
let segurarPatch;

beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear();
  window.sessionStorage.clear();
  const { setNativeToken } = await import('@/lib/auth/nativeTokenStorage');
  setNativeToken('jwt.teste');
  sessao.permissao = permissaoCom({ novo: true, editar: true });
  registros = { 'emp-1': [PJ, LEGADO], 'emp-2': [{ ...PJ, id: 'p9', empresa_id: 'emp-2', nome: 'OUTRA EMPRESA SA' }] };
  proximaResposta = null;
  segurarPatch = null;
  backend = instalarBackendFake(async ({ method, path, query, body }) => {
    if (proximaResposta && method !== 'GET') {
      const r = proximaResposta;
      proximaResposta = null;
      return r;
    }
    if (method === 'GET' && path === '/parceiros') return { status: 200, body: envelope(registros[query.get('empresa_id')] ?? []) };
    if (method === 'POST' && path === '/parceiros') return { status: 201, body: { ...PJ, ...body, id: 'novo1', numero_cadastro: '9', tipos_legados: [] } };
    const m = path.match(/^\/parceiros\/([^/]+)$/);
    if (method === 'PATCH' && m) {
      if (segurarPatch) await segurarPatch;
      const atual = Object.values(registros).flat().find((r) => r.id === m[1]);
      return { status: 200, body: { ...atual, ...body } };
    }
    return undefined;
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});


/**
 * PR #339: as seções do formulário viraram guias laterais (Base1PanelTabs); só a guia ativa
 * fica visível. Abre a guia pelo papel `tab` e confere que ela ficou selecionada.
 */
async function abrirGuia(form, nome) {
  const guia = acharGuia(form, nome);
  await act(async () => fireEvent.click(guia));
  expect(guia).toHaveAttribute('aria-selected', 'true');
}

/** D-PROD-168: os papéis são marcados na lista do campo "Papéis do parceiro" (a caixa de marcar fica à direita), na guia Papéis. */
async function marcarPapel(form, nome) {
  if (acharGuia(form, 'Papéis').getAttribute('aria-selected') !== 'true') await abrirGuia(form, 'Papéis');
  const campo = within(form).getByRole('combobox', { name: /Papéis do parceiro/ });
  if (campo.getAttribute('aria-expanded') !== 'true') fireEvent.click(campo);
  fireEvent.click(await screen.findByRole('checkbox', { name: nome }));
}

describe('Parceiros — empresa', () => {
  it('sem empresa real (fallback = clienteId) avisa, não lista e não oferece gravação', async () => {
    empresaSelecionada('cli-1');
    await montar();
    expect(await screen.findByTestId('gestao-sem-empresa')).toHaveTextContent(/Selecione uma empresa/);
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(screen.queryByRole('button', { name: 'Novo' })).toBeNull();
    expect(backend.chamadas.filter((c) => c.path.startsWith('/parceiros'))).toEqual([]);
  });

  it('troca de empresa limpa a lista anterior e relê com a nova empresa', async () => {
    empresaSelecionada('emp-1');
    await montar();
    expect(await screen.findByText('AGRO SOL')).toBeTruthy();
    const { persistirEmpresaSelecionada } = await import('@/hooks/useEmpresaSelecionadaId');
    act(() => persistirEmpresaSelecionada('emp-2', 'cli-1'));
    expect(await screen.findByText('OUTRA EMPRESA SA')).toBeTruthy();
    expect(screen.queryByText('AGRO SOL')).toBeNull();
    const listagens = backend.chamadas.filter((c) => c.method === 'GET' && c.path === '/parceiros');
    expect(listagens.map((c) => c.query.empresa_id)).toEqual(expect.arrayContaining(['emp-1', 'emp-2']));
    expect(listagens.every((c) => c.query.ativo === 'true')).toBe(true);
  });
});

describe('Parceiros — resposta atrasada depois de trocar de empresa (revisão R2)', () => {
  it('PATCH da empresa A que chega depois de abrir um registro da empresa B não substitui o registro de B', async () => {
    empresaSelecionada('emp-1');
    await montar();
    await abrirRegistro('AGRO SOL');
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    fireEvent.change(within(screen.getByTestId('b1-form')).getByLabelText(/^Telefone/), { target: { value: '65911112222' } });
    /** @type {() => void} */
    let liberar = () => {};
    segurarPatch = new Promise((r) => {
      liberar = r;
    });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(backend.chamadas.some((c) => c.method === 'PATCH')).toBe(true));
    const { persistirEmpresaSelecionada } = await import('@/hooks/useEmpresaSelecionadaId');
    act(() => persistirEmpresaSelecionada('emp-2', 'cli-1'));
    await abrirRegistro('OUTRA EMPRESA SA');
    await act(async () => {
      liberar();
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(await screen.findByText('Gravação concluída')).toBeTruthy();
    const nome = /** @type {HTMLInputElement} */ (within(screen.getByTestId('b1-form')).getByLabelText(/^Nome/));
    expect(nome.value).toBe('OUTRA EMPRESA SA');
    const patch = backend.chamadas.find((c) => c.method === 'PATCH');
    expect(patch).toMatchObject({ path: '/parceiros/p1', body: { empresa_id: 'emp-1', telefone: '65911112222' } });
  });
});

describe('Parceiros — permissões espelham o servidor', () => {
  it('só visualizar: lista, abre registro somente leitura, sem Novo/Editar/Excluir', async () => {
    empresaSelecionada('emp-1');
    sessao.permissao = permissaoCom({});
    await montar();
    await abrirRegistro('AGRO SOL');
    expect(screen.queryByRole('button', { name: 'Novo' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Excluir/ })).toBeNull();
  });

  it('salvar sozinho libera criar e editar (novo|salvar, editar|salvar)', async () => {
    empresaSelecionada('emp-1');
    sessao.permissao = permissaoCom({ salvar: true });
    await montar();
    await screen.findByText('AGRO SOL');
    expect(screen.getByRole('button', { name: 'Novo' })).toBeTruthy();
    fireEvent.click(screen.getByText('AGRO SOL'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Editar' })).toBeTruthy());
  });

  it('sem linha da tela (padrão não-admin) nada aparece e nada é listado', async () => {
    empresaSelecionada('emp-1');
    sessao.permissao = { user_email: 'operador', modulos_permitidos: ['gestao-rural'], permissoes_telas: [] };
    await montar();
    expect(await screen.findByTestId('gestao-sem-permissao')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Novo' })).toBeNull();
    expect(backend.chamadas.filter((c) => c.path === '/parceiros')).toEqual([]);
  });
});

describe('Parceiros — formulário', () => {
  it('cria Pessoa Física com CPF/RG/nascimento e papéis múltiplos (sem campos de PJ)', async () => {
    empresaSelecionada('emp-1');
    await montar();
    await screen.findByText('AGRO SOL');
    fireEvent.click(screen.getByRole('button', { name: 'Novo' }));
    const form = await screen.findByTestId('b1-form');
    await escolherOpcao(within(form).getByLabelText(/Tipo de pessoa/), 'Pessoa física');
    expect(within(form).queryByLabelText(/CNPJ/)).toBeNull();
    fireEvent.change(within(form).getByLabelText(/^Nome/), { target: { value: 'joão da silva' } });
    fireEvent.change(within(form).getByLabelText(/^CPF/), { target: { value: '529.982.247-25' } });
    fireEvent.change(within(form).getByLabelText(/^RG/), { target: { value: '1234' } });
    fireEvent.change(within(form).getByLabelText(/Data de nascimento/), { target: { value: '1980-05-02' } });
    await marcarPapel(form, 'Cliente');
    await marcarPapel(form, 'Transportador');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await screen.findByText('Parceiro criado');
    const post = backend.chamadas.find((c) => c.method === 'POST');
    expect(post.body).toEqual({
      id: ID_DO_APARELHO, empresa_id: 'emp-1', tipo_pessoa: 'Física', nome: 'JOÃO DA SILVA', cpf: '529.982.247-25', rg: '1234',
      data_nascimento: '1980-05-02', papeis: ['cliente', 'transportador'],
    });
  });

  it('sem resposta do servidor, salvar de novo manda o mesmo id; o formulário novo seguinte leva outro', async () => {
    empresaSelecionada('emp-1');
    await montar();
    await screen.findByText('AGRO SOL');
    const preencher = async (nome) => {
      fireEvent.click(screen.getByRole('button', { name: 'Novo' }));
      const form = await screen.findByTestId('b1-form');
      await waitFor(() => expect(within(form).getByLabelText(/^Nome/)).toHaveValue(''));
      fireEvent.change(within(form).getByLabelText(/^Nome/), { target: { value: nome } });
      await marcarPapel(form, 'Transportador');
    };
    const posts = () => backend.chamadas.filter((c) => c.method === 'POST').map((c) => c.body);
    await preencher('Transportes X');
    proximaResposta = { status: 503, body: {} };
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Salvar' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await screen.findByText('Parceiro criado');
    expect(posts()).toHaveLength(2);
    expect(posts()[1]).toEqual(posts()[0]);
    expect(posts()[0].id).toEqual(ID_DO_APARELHO);
    expect(backend.chamadas.some((c) => c.method === 'PATCH')).toBe(false);
    await preencher('Transportes Y');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(posts()).toHaveLength(3));
    expect(posts()[2].id).not.toBe(posts()[0].id);
  });

  it('cria Pessoa Jurídica com razão social e CNPJ', async () => {
    empresaSelecionada('emp-1');
    await montar();
    await screen.findByText('AGRO SOL');
    fireEvent.click(screen.getByRole('button', { name: 'Novo' }));
    const form = await screen.findByTestId('b1-form');
    expect(within(form).queryByLabelText(/^CPF/)).toBeNull();
    fireEvent.change(within(form).getByLabelText(/^Nome/), { target: { value: 'Transportes X' } });
    fireEvent.change(within(form).getByLabelText(/Razão social/), { target: { value: 'TRANSPORTES X LTDA' } });
    fireEvent.change(within(form).getByLabelText(/^CNPJ/), { target: { value: '11.222.333/0001-81' } });
    // R2/B4: sem papel não grava (a API também recusa).
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await within(form).findByTestId('parceiro-papeis-obrigatorio')).toBeTruthy();
    expect(backend.chamadas.some((c) => c.method === 'POST')).toBe(false);
    await marcarPapel(form, 'Transportador');
    expect(within(form).queryByTestId('parceiro-papeis-obrigatorio')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await screen.findByText('Parceiro criado');
    const post = backend.chamadas.find((c) => c.method === 'POST');
    expect(post.body).toMatchObject({ tipo_pessoa: 'Jurídica', nome: 'TRANSPORTES X', razao_social: 'TRANSPORTES X LTDA', cnpj: '11.222.333/0001-81', papeis: ['transportador'] });
    expect(post.body).not.toHaveProperty('cpf');
  });

  it('PATCH envia só os campos alterados (e empresa_id de escopo)', async () => {
    empresaSelecionada('emp-1');
    await montar();
    await abrirRegistro('AGRO SOL');
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    const form = screen.getByTestId('b1-form');
    fireEvent.change(within(form).getByLabelText(/^Telefone/), { target: { value: '65999990000' } });
    await marcarPapel(form, 'Prestador de serviço');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await screen.findByText('Parceiro atualizado');
    const patch = backend.chamadas.find((c) => c.method === 'PATCH');
    expect(patch.path).toBe('/parceiros/p1');
    expect(patch.body).toEqual({ empresa_id: 'emp-1', telefone: '65999990000', papeis: ['fornecedor', 'prestador_servico'] });
  });

  it('legado com papeis=[] aparece; tipos antigos ficam como somente leitura', async () => {
    empresaSelecionada('emp-1');
    await montar();
    await abrirRegistro('FAZENDA VELHA');
    expect(screen.getByTestId('parceiro-papeis-legados')).toHaveTextContent('Papéis antigos preservados: Vendedor de gado');
    // Nenhum papel marcado: o campo de lista "Papéis do parceiro" fica vazio (D-PROD-168).
    await abrirGuia(screen.getByTestId('b1-form'), 'Papéis');
    expect(screen.getByRole('combobox', { name: /Papéis do parceiro/ })).toHaveValue('');
  });

  it('R2/B4: legado sem papel continua editável sem forçar papel (PATCH não envia papeis)', async () => {
    empresaSelecionada('emp-1');
    await montar();
    await abrirRegistro('FAZENDA VELHA');
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    const form = screen.getByTestId('b1-form');
    fireEvent.change(within(form).getByLabelText(/^Telefone/), { target: { value: '65988887777' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await screen.findByText('Parceiro atualizado');
    const patch = backend.chamadas.find((c) => c.method === 'PATCH');
    expect(patch.body).toEqual({ empresa_id: 'emp-1', telefone: '65988887777' });
  });

  it('inativar pela barra pede confirmação e envia ativo=false', async () => {
    empresaSelecionada('emp-1');
    await montar();
    fireEvent.click(await screen.findByText('AGRO SOL'));
    fireEvent.click(await screen.findByRole('button', { name: 'Excluir' }));
    const dialogo = await screen.findByRole('dialog');
    expect(dialogo).toHaveTextContent(/Inativar este parceiro/);
    expect(backend.chamadas.some((c) => c.method === 'PATCH')).toBe(false);
    fireEvent.click(within(dialogo).getByRole('button', { name: /Inativar/ }));
    await screen.findByText('Parceiro inativado');
    expect(backend.chamadas.find((c) => c.method === 'PATCH').body).toEqual({ empresa_id: 'emp-1', ativo: false });
  });

  it('inativar pelo switch da Situação pede confirmação; cancelar não grava', async () => {
    empresaSelecionada('emp-1');
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await montar();
    await abrirRegistro('AGRO SOL');
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    await abrirGuia(screen.getByTestId('b1-form'), 'Situação');
    fireEvent.click(within(screen.getByTestId('b1-form')).getByRole('switch'));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(confirmSpy).toHaveBeenCalled());
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(backend.chamadas.some((c) => c.method === 'PATCH')).toBe(false);
  });
});

describe('Parceiros — papel Funcionário (D-PROD-208)', () => {
  const FUNC = {
    ...PJ, id: 'p3', numero_cadastro: '10', tipo_pessoa: 'Física', nome: 'JOSÉ SILVA', razao_social: null, cnpj: null, cpf: null,
    inscricao_estadual: null, papeis: ['funcionario'], funcionario_tipo: 'MENSALISTA', funcionario_cargo: 'TRATORISTA',
    funcionario_custo_hora: '20.0000', funcionario_custo_diaria: '160.0000',
  };

  it('D-PROD-209: a escolha do tipo do funcionário é Mensalista, Diarista ou Terceirizado (TERCEIRIZADO no lugar de TAREFEIRO)', async () => {
    const { TIPOS_FUNCIONARIO, rotuloTipoFuncionario } = await import('@/services/parceiroService');
    expect(TIPOS_FUNCIONARIO.map((t) => [t.value, t.label])).toEqual([['MENSALISTA', 'Mensalista'], ['DIARISTA', 'Diarista'], ['TERCEIRIZADO', 'Terceirizado']]);
    expect(rotuloTipoFuncionario('TAREFEIRO')).toBe('');
  });

  it('o papel Funcionário está na lista; os dados do funcionário só aparecem com ele; tipo obrigatório; POST com os custos em texto', async () => {
    empresaSelecionada('emp-1');
    await montar();
    await screen.findByText('AGRO SOL');
    fireEvent.click(screen.getByRole('button', { name: 'Novo' }));
    const form = await screen.findByTestId('b1-form');
    await escolherOpcao(within(form).getByLabelText(/Tipo de pessoa/), 'Pessoa física');
    fireEvent.change(within(form).getByLabelText(/^Nome/), { target: { value: 'josé silva' } });
    // Sem o papel, nada do funcionário na tela.
    expect(within(form).queryByLabelText(/Tipo do funcionário/)).toBeNull();
    expect(within(form).queryByTestId('parceiro-funcionario-custo-hora')).toBeNull();
    expect(acharGuia(form, 'Funcionário')).toBeNull();
    await marcarPapel(form, 'Funcionário');
    await abrirGuia(form, 'Funcionário');
    expect(within(form).getByLabelText(/Tipo do funcionário/)).toBeTruthy();
    expect(within(form).getByLabelText(/^Cargo/)).toBeTruthy();
    expect(within(form).getByTestId('parceiro-funcionario-custo-hora')).toBeTruthy();
    expect(within(form).getByTestId('parceiro-funcionario-custo-diaria')).toBeTruthy();
    // Tipo do funcionário obrigatório: sem ele, nada vai.
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(backend.chamadas.some((c) => c.method === 'POST')).toBe(false);
    await escolherOpcao(within(form).getByLabelText(/Tipo do funcionário/), /Diarista/i);
    fireEvent.change(within(form).getByLabelText(/^Cargo/), { target: { value: 'tratorista' } });
    fireEvent.change(within(form).getByTestId('parceiro-funcionario-custo-hora'), { target: { value: '20,5' } });
    fireEvent.change(within(form).getByTestId('parceiro-funcionario-custo-diaria'), { target: { value: '150' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await screen.findByText('Parceiro criado');
    const post = backend.chamadas.find((c) => c.method === 'POST');
    expect(post.body).toEqual({
      id: ID_DO_APARELHO, empresa_id: 'emp-1', tipo_pessoa: 'Física', nome: 'JOSÉ SILVA', papeis: ['funcionario'],
      funcionario_tipo: 'DIARISTA', funcionario_cargo: 'TRATORISTA', funcionario_custo_hora: '20.5', funcionario_custo_diaria: '150',
    });
    expect(typeof post.body.funcionario_custo_hora).toBe('string');
  });

  it('custo com mais de 4 casas é recusado no campo; tirar o papel esconde os dados do funcionário e eles não vão', async () => {
    empresaSelecionada('emp-1');
    await montar();
    await screen.findByText('AGRO SOL');
    fireEvent.click(screen.getByRole('button', { name: 'Novo' }));
    const form = await screen.findByTestId('b1-form');
    fireEvent.change(within(form).getByLabelText(/^Nome/), { target: { value: 'Empreiteira Rocha' } });
    await marcarPapel(form, 'Funcionário');
    await abrirGuia(form, 'Funcionário');
    await escolherOpcao(within(form).getByLabelText(/Tipo do funcionário/), /Terceirizado/i);
    fireEvent.change(within(form).getByTestId('parceiro-funcionario-custo-hora'), { target: { value: '12,34567' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await within(form).findByText(/no máximo 4 casas decimais/)).toBeTruthy();
    expect(backend.chamadas.some((c) => c.method === 'POST')).toBe(false);
    // Tirar o papel: os campos somem e não vão (nem o tipo já escolhido).
    await marcarPapel(form, 'Funcionário');
    await marcarPapel(form, 'Prestador de serviço');
    expect(acharGuia(form, 'Funcionário')).toBeNull();
    expect(within(form).queryByLabelText(/Tipo do funcionário/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await screen.findByText('Parceiro criado');
    const post = backend.chamadas.find((c) => c.method === 'POST');
    expect(post.body.papeis).toEqual(['prestador_servico']);
    for (const campo of ['funcionario_tipo', 'funcionario_cargo', 'funcionario_custo_hora', 'funcionario_custo_diaria']) expect(post.body, campo).not.toHaveProperty(campo);
  });

  it('editar: lê os dados gravados; custo igual pelo valor não é alteração; desmarcar o papel não envia os campos (o servidor limpa)', async () => {
    registros['emp-1'] = [PJ, LEGADO, FUNC];
    empresaSelecionada('emp-1');
    await montar();
    await abrirRegistro('JOSÉ SILVA');
    let form = screen.getByTestId('b1-form');
    await abrirGuia(form, 'Funcionário');
    expect(within(form).getByLabelText(/^Cargo/)).toHaveValue('TRATORISTA');
    expect(within(form).getByTestId('parceiro-funcionario-custo-hora')).toHaveValue('20');
    expect(within(form).getByTestId('parceiro-funcionario-custo-diaria')).toHaveValue('160');
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    form = screen.getByTestId('b1-form');
    if (acharGuia(form, 'Funcionário').getAttribute('aria-selected') !== 'true') await abrirGuia(form, 'Funcionário');
    fireEvent.change(within(form).getByLabelText(/^Cargo/), { target: { value: 'operador' } });
    fireEvent.change(within(form).getByTestId('parceiro-funcionario-custo-diaria'), { target: { value: '170' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await screen.findByText('Parceiro atualizado');
    let patch = backend.chamadas.filter((c) => c.method === 'PATCH').at(-1);
    expect(patch.body).toEqual({ empresa_id: 'emp-1', funcionario_cargo: 'OPERADOR', funcionario_custo_diaria: '170' });

    cleanup();
    await montar();
    await abrirRegistro('JOSÉ SILVA');
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    form = screen.getByTestId('b1-form');
    await marcarPapel(form, 'Outros');
    await marcarPapel(form, 'Funcionário');
    expect(acharGuia(form, 'Funcionário')).toBeNull();
    expect(within(form).queryByTestId('parceiro-funcionario-custo-hora')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await screen.findByText('Parceiro atualizado');
    patch = backend.chamadas.filter((c) => c.method === 'PATCH').at(-1);
    expect(patch.body).toEqual({ empresa_id: 'emp-1', papeis: ['outros'] });
  });
});

describe('Parceiros — mensagens por código do servidor (nunca sucesso falso)', () => {
  const casos = [
    [erroServidor(409, 'PARCEIRO_DOCUMENTO_DUPLICADO', { details: { numero_cadastro: '42' }, field: 'cnpj' }), /Já existe um parceiro com este CNPJ nesta empresa \(cadastro nº 42\)/],
    [erroServidor(400, 'PARCEIRO_DOCUMENTO_INVALIDO', { details: { field: 'cnpj' } }), /CNPJ inválido/],
    [erroServidor(403, 'ACAO_NAO_PERMITIDA'), /não tem permissão para esta ação/],
    [erroServidor(404, 'EMPRESA_NOT_FOUND', { details: { field: 'empresa_id' } }), /Empresa não encontrada/],
    [erroServidor(404, 'PARCEIRO_NOT_FOUND'), /Parceiro não encontrado nesta empresa/],
    [erroServidor(400, 'REQUEST_VALIDATION_FAILED', { details: { field: 'email' } }), /Dados inválidos no campo "email"/],
    [erroServidor(422, 'PARCEIRO_FUNCIONARIO_SEM_PAPEL', { details: { field: 'funcionario_tipo', reason: 'exige_papel_funcionario' } }), /só valem com o papel Funcionário marcado/],
  ];
  it.each(casos)('%#: mostra a mensagem do código', async (falha, mensagem) => {
    empresaSelecionada('emp-1');
    await montar();
    await abrirRegistro('AGRO SOL');
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    fireEvent.change(within(screen.getByTestId('b1-form')).getByLabelText(/^CNPJ/), { target: { value: '11.111.111/1111-11' } });
    proximaResposta = falha;
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText(mensagem)).toBeTruthy();
    expect(screen.queryByText('Parceiro atualizado')).toBeNull();
  });
});

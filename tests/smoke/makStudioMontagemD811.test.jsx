/** D-PROD-811 — duplicar, arquivo, desfazer e refazer, o que falta, e a categoria e o ícone: a página real, com o serviço real do Studio em memória. */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { comecarPor, irParaParte } from '../apoio/telasDoStudio.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';

vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: 'cli-1', user: { id: 'u1', nome: 'DONO' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({ ...(await importOriginal()), getCurrentUser: vi.fn(async () => ({ login: 'dono', cliente_id: 'cli-1', role: 'admin' })), carregarPermissaoEfetiva: vi.fn(async () => null) }));
const avisos = vi.hoisted(() => []);
vi.mock('@/lib/maikeNotify', async (o) => { const m = await o(); const g = (n) => (...a) => { avisos.push([n, ...a].join(' | ')); }; return { ...m, notifySuccess: g('ok'), notifyWarning: g('atencao') }; });
const baixados = vi.hoisted(() => []);
vi.mock('@/lib/baixarArquivo', () => ({ baixarArquivo: (...a) => { baixados.push(a); } }));
const nativo = vi.hoisted(() => ({ app: false }));
vi.mock('@/lib/nativo/imprimirEExportar', () => ({ podeImprimirEExportar: () => !nativo.app }));

let servidor; let backend; let cairAGravacao; let conta = 0;
beforeEach(async () => {
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear(); window.sessionStorage.clear();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', 'cli-1');
  Element.prototype.scrollIntoView = vi.fn();
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste');
  avisos.length = 0; baixados.length = 0; nativo.app = false; cairAGravacao = false;
  servidor = criarServidorDoStudio();
  backend = instalarBackendFake(async (req) => {
    const r = await servidor.responder(req);
    if (r && cairAGravacao && req.method !== 'GET') { cairAGravacao = false; throw new TypeError('Failed to fetch'); }
    return r ?? undefined;
  });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const clicar = (el) => act(async () => { fireEvent.click(el); });
const Endereco = () => <output data-testid="endereco">{useLocation().search}</output>;
const abrirTela = async (endereco = '/makstudio') => {
  const { default: MakStudio } = await import('@/pages/MakStudio');
  const { default: AssistenteFlutuante } = await import('@/components/assistente/AssistenteFlutuante');
  const { default: ConfirmacaoHost } = await import('@/components/common/MaikeAvisosHost');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  render(<MemoryRouter initialEntries={[endereco]}><QueryClientProvider client={cliente}><MakStudio /><AssistenteFlutuante empresaId="emp-1" tela="MakStudio" /><ConfirmacaoHost /><Endereco /></QueryClientProvider></MemoryRouter>);
};
const TEXTOS = ['A', 'B', 'C'].map((r) => ({ id: `c_${r.toLowerCase()}1`, tipo: 'texto_curto', rotulo: `Campo ${r}` }));
const doc = (campos, mais = {}) => [{ chave: 'modulo', documento: { formato: 1, tipo: 'modulo', nome: 'Frete', categoria: 'outros', titulo: [], campos, ...mais } }];
const semear = async (pecas, o = {}) => (await servidor.semear({ pecas, alterado_em: '2026-11-16T12:00:00.000Z', ...o }))[0];
const lido = async (id) => (await servidor.defs.abrir(servidor.EU, id)).definicao;
const rotulos = async (id) => (await lido(id)).rascunho.campos.filter((c) => !c.aposentado).map((c) => c.rotulo);
const lista = () => servidor.defs.listar(servidor.EU);
const gravacoes = () => backend.chamadas.filter((c) => c.method !== 'GET');
const aba = irParaParte;
const abrirCampos = async (id) => { await abrirTela(`/makstudio?definicao=${id}`); await aba('Campos'); };
const menu = async (rotulo, item) => { await clicar(await screen.findByRole('button', { name: rotulo })); await clicar(await screen.findByRole('menuitem', { name: item })); };
const livre = () => waitFor(() => expect(screen.getByTestId('studio-publicar')).toBeEnabled());
const passo = async (qual) => { await livre(); await clicar(screen.getByTestId(`studio-${qual}`)); await livre(); };
const outraPessoa = async (id, alteracoes) => servidor.defs.alterar(servidor.EU, { operation_id: `outra-${(conta += 1)}-x`, id, versao: (await lido(id)).versao, alteracoes });
const marcar = async (nome) => { const linha = (await screen.findByText(nome)).closest('tr'); await clicar(within(linha).getAllByRole('checkbox')[0]); };
const novo = async (item) => { await clicar(await screen.findByRole('button', { name: /Novo/ })); await clicar(await screen.findByRole('menuitem', { name: item })); };

describe('desfazer e refazer', () => {
  it('volta e refaz as mudanças guardadas, uma a uma, pela tela e pelo teclado', async () => {
    const id = await semear(doc(TEXTOS));
    await abrirCampos(id);
    expect(screen.getByTestId('studio-desfazer')).toBeDisabled();
    await menu('Opções de Campo A', 'Descer'); await livre();
    await menu('Opções de Campo C', 'Duplicar'); await livre();
    expect(await rotulos(id)).toEqual(['Campo B', 'Campo A', 'Campo C', 'Cópia de Campo C']);
    await passo('desfazer');
    expect(await rotulos(id)).toEqual(['Campo B', 'Campo A', 'Campo C']);
    expect(screen.queryByText('Cópia de Campo C')).toBeNull();
    const tecla = (o) => act(async () => { fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true, ...o }); });
    await tecla({}); await livre();
    expect(await rotulos(id)).toEqual(['Campo A', 'Campo B', 'Campo C']);
    expect(screen.getByTestId('studio-desfazer')).toBeDisabled();
    await tecla({ shiftKey: true, key: 'Z' }); await livre();
    await passo('refazer');
    expect(await rotulos(id)).toEqual(['Campo B', 'Campo A', 'Campo C', 'Cópia de Campo C']);
    expect(screen.getByTestId('studio-refazer')).toBeDisabled();
    await passo('desfazer');
    // Uma mudança nova depois de desfazer: o que foi desfeito não volta mais por cima dela.
    await menu('Opções de Campo A', 'Subir'); await livre();
    expect(screen.getByTestId('studio-refazer')).toBeDisabled();
    expect(avisos).toEqual([]);
  });

  it('com o cursor num campo de texto, Ctrl+Z é do texto', async () => {
    const id = await semear(doc(TEXTOS));
    await abrirCampos(id);
    await menu('Opções de Campo A', 'Descer'); await livre();
    await menu('Opções de Campo B', 'Editar');
    await act(async () => { fireEvent.keyDown(screen.getByTestId('studio-campo-nome'), { key: 'z', ctrlKey: true }); });
    await act(async () => { fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true }); });
    expect(await rotulos(id)).toEqual(['Campo B', 'Campo A', 'Campo C']);
  });

  it('outra pessoa mudou depois: não passa por cima, avisa e esvazia a pilha', async () => {
    const id = await semear(doc(TEXTOS));
    await abrirCampos(id);
    await menu('Opções de Campo A', 'Descer'); await livre();
    await outraPessoa(id, [{ op: 'adicionar_campo', campo: { tipo: 'texto_curto', rotulo: 'De outra pessoa' } }]);
    // A tela ainda não sabe: o servidor recusa pela versão, e ela relê.
    await passo('desfazer');
    expect(avisos.at(-1)).toMatch(/Não deu para desfazer \| Outra pessoa mudou/);
    expect(await rotulos(id)).toContain('De outra pessoa');
    await screen.findByText('De outra pessoa');
    await passo('desfazer');
    expect(avisos.at(-1)).toMatch(/Isto mudou depois, por outra pessoa/);
    expect(await rotulos(id)).toEqual(['Campo B', 'Campo A', 'Campo C', 'De outra pessoa']);
    expect(screen.getByTestId('studio-desfazer')).toBeDisabled();
  });

  it('retirar um campo já publicado e desfazer: ele volta no lugar; incluir, testar e desfazer: ele se aposenta e o passo de antes continua valendo', async () => {
    const id = await semear(doc(TEXTOS), { ate: 'teste' });
    await abrirCampos(id);
    await menu('Opções de Campo B', 'Retirar');
    await clicar((await screen.findAllByRole('button', { name: 'Retirar' })).at(-1)); await livre();
    expect(await rotulos(id)).toEqual(['Campo A', 'Campo C']);
    await passo('desfazer');
    expect((await lido(id)).rascunho.campos).toEqual(TEXTOS);
    await menu('Opções de Campo A', 'Descer'); await livre();
    await menu('Opções de Campo C', 'Duplicar'); await livre();
    const { versao } = await lido(id);
    await servidor.defs.publicar(servidor.EU, { operation_id: 'publica-fora', id, versao, para: 'teste' });
    await passo('desfazer'); // a versão andou: a tela relê
    await passo('desfazer');
    expect((await lido(id)).rascunho.campos.map((c) => [c.rotulo, c.aposentado === true])).toEqual([['Campo B', false], ['Campo A', false], ['Campo C', false], ['Cópia de Campo C', true]]);
    await passo('desfazer');
    expect(await rotulos(id)).toEqual(['Campo A', 'Campo B', 'Campo C']);
    await passo('refazer'); await passo('refazer');
    expect(await rotulos(id)).toEqual(['Campo B', 'Campo A', 'Campo C', 'Cópia de Campo C']);
  });

  it('o que ainda não foi guardado volta só na tela, sem ir ao servidor', async () => {
    // O que veio da conversa espera o Confirmar dela; o que se muda na tela enquanto isso entra na mesma proposta.
    await abrirTela('/makstudio?novo=1');
    await clicar(await screen.findByTestId('assistente-botao'));
    const fala = await screen.findByTestId('assistente-campo');
    await act(async () => { fireEvent.change(fala, { target: { value: 'Crie um controle de chuva' } }); });
    await act(async () => { fireEvent.submit(fala.closest('form')); });
    await aba('Campos');
    await menu('Opções de Setor', 'Subir');
    await menu('Opções de Teve granizo', 'Duplicar');
    expect(await screen.findByText('Cópia de Teve granizo')).toBeInTheDocument();
    await passo('desfazer');
    expect(screen.queryByText('Cópia de Teve granizo')).toBeNull();
    await passo('desfazer');
    expect(screen.getByTestId('studio-desfazer')).toBeDisabled();
    await passo('refazer'); await passo('refazer');
    expect(gravacoes()).toEqual([]);
    await clicar(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(screen.getByTestId('endereco')).toHaveTextContent('definicao='));
    // Nasceu no servidor: o que era antes disso não se desfaz mais.
    await waitFor(() => expect(screen.getByTestId('studio-desfazer')).toBeDisabled());
    expect(await rotulos((await lista()).find((d) => d.tipo === 'modulo').id)).toContain('Cópia de Teve granizo');
  });

  it('num cadastro que já existe, também', async () => {
    const id = await servidor.semearExtensao('produto', 'Produtos', TEXTOS);
    await abrirTela(`/makstudio?definicao=${id}`);
    await screen.findByTestId('studio-extensao');
    await menu('Opções de Campo A', 'Descer'); await livre();
    await menu('Opções de Campo C', 'Duplicar'); await livre();
    expect(await rotulos(id)).toEqual(['Campo B', 'Campo A', 'Campo C', 'Cópia de Campo C']);
    await passo('desfazer'); await passo('desfazer');
    expect(await rotulos(id)).toEqual(['Campo A', 'Campo B', 'Campo C']);
    await passo('refazer');
    expect(await rotulos(id)).toEqual(['Campo B', 'Campo A', 'Campo C']);
    await outraPessoa(id, [{ op: 'alterar_campo', campo: 'c_b1', dados: { rotulo: 'Mudado fora' } }]);
    await passo('desfazer'); await passo('desfazer');
    expect(await rotulos(id)).toEqual(['Mudado fora', 'Campo A', 'Campo C']);
  });
});

describe('duplicar um módulo', () => {
  it('pela lista: pede o nome, mostra a cópia, e só grava quando a pessoa salva', async () => {
    const id = await semear(servidor.doModelo('frete'), { ate: 'todos', registros: 5 });
    await abrirTela('/makstudio?tabela=1');
    await marcar('Frete');
    await clicar(await screen.findByRole('button', { name: 'Duplicar' }));
    expect(await screen.findByTestId('studio-copia-nome')).toHaveValue('Cópia de Frete');
    fireEvent.change(screen.getByTestId('studio-copia-nome'), { target: { value: 'Frete de gado' } });
    await clicar(within(screen.getByTestId('studio-janela-copia')).getByRole('button', { name: 'Duplicar' }));
    await waitFor(() => expect(screen.getByTestId('endereco')).toHaveTextContent('?novo=1'));
    expect(gravacoes()).toEqual([]);
    await clicar(await screen.findByTestId('studio-guardar'));
    await waitFor(() => expect(screen.getByTestId('endereco')).toHaveTextContent('definicao='));
    const todas = await lista();
    expect(todas.map((d) => [d.nome, d.tipo, d.situacao, d.registros]).slice(2)).toEqual([['Frete de gado', 'modulo', 'rascunho', 0], ['Frete de gado', 'aplicativo', 'rascunho', 0]]);
    expect(todas[3].modulos).toEqual([todas[2].id]);
    expect((await lido(id)).rascunho.nome).toBe('Frete');
  });

  it('um que já existe serve de modelo na janela de começo; campos de cadastro não entram', async () => {
    await semear(doc(TEXTOS));
    await servidor.semearExtensao('produto', 'Produtos', TEXTOS);
    await abrirTela();
    await comecarPor('modelos');
    const janela = await screen.findByTestId('studio-janela-modelos');
    expect(janela).toHaveTextContent('A partir de um que já existe');
    expect(within(janela).queryByRole('button', { name: /^Produtos/ })).toBeNull();
    await clicar(within(janela).getByRole('button', { name: /^Frete ?Montando/ }));
    expect(await screen.findByTestId('studio-copia-nome')).toHaveValue('Cópia de Frete');
  });
});

describe('arquivo', () => {
  const escolher = (conteudo) => act(async () => { fireEvent.change(screen.getByTestId('studio-arquivo'), { target: { files: [new File([conteudo], 'x.json', { type: 'application/json' })] } }); });

  it('guarda, e traz de volta escolhendo o módulo que se ligava', async () => {
    const lotes = await semear([{ chave: 'modulo', documento: { ...doc(TEXTOS)[0].documento, nome: 'Lotes' } }]);
    await semear(doc([...TEXTOS, { id: 'c_lote', tipo: 'vinculo', alvo: `modulo:${lotes}`, rotulo: 'Lote' }, { id: 'c_quem', tipo: 'vinculo', alvo: 'parceiro', rotulo: 'Quem', padrao: { id: 'p1', rotulo: 'Maria' } }]));
    await abrirTela('/makstudio?tabela=1');
    await marcar('Frete');
    await clicar(screen.getAllByRole('button', { name: 'Mais opções' })[0]);
    await clicar(await screen.findByRole('menuitem', { name: 'Guardar em arquivo' }));
    await waitFor(() => expect(baixados).toHaveLength(1));
    const [nome, , texto] = baixados[0];
    expect(nome).toBe('frete.json');
    expect(texto).not.toMatch(/Maria|mod_|"p1"/);
    expect((await screen.findAllByText(/O cadastro que já vinha escolhido em "Quem"/)).length).toBeGreaterThan(0);
    await clicar(screen.getAllByRole('button', { name: /OK|Entendi|Fechar/i }).at(-1));

    await novo('Trazer de um arquivo');
    const janela = await screen.findByTestId('studio-janela-arquivo');
    await escolher('nada disso');
    expect(await within(janela).findByRole('alert')).toHaveTextContent('Este arquivo não é de um módulo do MAK Studio.');
    await escolher(texto);
    expect(await screen.findByTestId('studio-arquivo-nome')).toHaveValue('Frete 2');
    expect(janela).toHaveTextContent('Vão entrar: 5 campos. Só entra em uso quando você tocar em Usar agora.');
    expect(janela).toHaveTextContent('O campo "Lote", ligado a um módulo que ficou de fora.');
    await clicar(within(janela).getByRole('combobox', { name: /Que módulo daqui é "Lotes"/ }));
    await clicar(await screen.findByRole('option', { name: 'Lotes' }));
    expect(janela).not.toHaveTextContent('ficou de fora');
    await clicar(within(janela).getByRole('button', { name: 'Trazer' }));
    await clicar(await screen.findByTestId('studio-guardar'));
    await waitFor(() => expect(screen.getByTestId('endereco')).toHaveTextContent('definicao='));
    const novoModulo = (await lista()).find((d) => d.nome === 'Frete 2');
    expect((await lido(novoModulo.id)).rascunho.campos.find((c) => c.id === 'c_lote').alvo).toBe(`modulo:${lotes}`);
  });

  it('no aplicativo do aparelho não há como salvar arquivo, e o botão não aparece; trazer continua', async () => {
    nativo.app = true;
    await semear(doc(TEXTOS));
    await abrirTela('/makstudio?tabela=1');
    await marcar('Frete');
    await clicar(screen.getAllByRole('button', { name: 'Mais opções' })[0]);
    expect(await screen.findByRole('menuitem', { name: 'Nome, categoria e ícone' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Guardar em arquivo' })).toBeNull();
  });
});

describe('o que falta para publicar', () => {
  it('a faixa conta, a janela lista, e o botão leva à linha certa', async () => {
    const id = await semear(doc([...TEXTOS, { id: 'c_dono', tipo: 'vinculo', rotulo: 'Dono' }], { regras: [{ id: 'r_x', quando: { campo: 'c_a1', op: 'nao_vazio' }, entao: 'avisar', mensagem: '' }] }));
    await abrirTela(`/makstudio?definicao=${id}`);
    expect(await screen.findByTestId('studio-falta')).toHaveTextContent('Faltam 2 coisas para usar.');
    // Testar abre a lista em vez de receber uma recusa por vez.
    await clicar(screen.getByTestId('studio-testar'));
    const janela = await screen.findByTestId('studio-janela-falta');
    expect(gravacoes()).toEqual([]);
    await clicar(within(janela).getByRole('button', { name: /^Mostrar onde: Dono/ }));
    expect(document.getElementById('studio-corpo')).toHaveAttribute('data-parte', 'campos');
    await waitFor(() => expect(screen.getByTestId('studio-campo-c_dono').contains(document.activeElement)).toBe(true));
    await clicar(screen.getByTestId('studio-ver-falta'));
    await clicar(await screen.findByRole('button', { name: /^Mostrar onde: .*mensagem/i }));
    await waitFor(() => expect(screen.getByTestId('studio-regra-r_x').contains(document.activeElement)).toBe(true));
  });
  it('sem nada faltando não há faixa', async () => {
    await abrirTela(`/makstudio?definicao=${await semear(doc(TEXTOS))}`);
    await screen.findByTestId('studio-montar');
    expect(screen.queryByTestId('studio-falta')).toBeNull();
  });
});

describe('categoria e ícone', () => {
  it('pela lista e por dentro do módulo; o aplicativo tem o dele', async () => {
    const id = await semear(servidor.doModelo('frete'));
    await abrirTela('/makstudio?tabela=1');
    await marcar('Frete');
    await clicar(screen.getAllByRole('button', { name: 'Mais opções' })[0]);
    await clicar(await screen.findByRole('menuitem', { name: 'Nome, categoria e ícone' }));
    const janela = await screen.findByTestId('studio-nome-campo').then(() => screen.getByTestId('studio-janela-nome'));
    await clicar(within(janela).getByRole('combobox', { name: 'Categoria' }));
    await clicar(await screen.findByRole('option', { name: 'Financeiro' }));
    await clicar(within(within(janela).getByRole('radiogroup', { name: 'Ícone' })).getByRole('radio', { name: 'Dinheiro' }));
    await clicar(within(within(janela).getByRole('radiogroup', { name: 'Ícone do aplicativo' })).getByRole('radio', { name: 'Gado' }));
    await clicar(within(janela).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(screen.queryByTestId('studio-janela-nome')).toBeNull());
    const [m, a] = await lista();
    expect((await lido(id)).rascunho).toMatchObject({ nome: 'Frete', nome_plural: 'Fretes', categoria: 'financeiro', icone: 'gestao-rural' });
    expect(m.categoria).toBe('financeiro');
    expect((await lido(a.id)).rascunho).toMatchObject({ nome: 'Frete', icone: 'manejo' });
  });
});

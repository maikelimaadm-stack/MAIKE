/** D-PROD-787 — montar um módulo sem perder, travar nem enganar. Página real, com o serviço real do Studio em memória. Dados inventados. */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { comecarPor, irParaParte } from '../apoio/telasDoStudio.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';
import * as S from '../../compartilhado/makStudio/index.js';
import { condicaoPronta } from '@/components/makStudio/CondicaoDoCampo';
import { contaPronta } from '@/components/makStudio/ContaDoCampo';
import { alteracoesDoCampo } from '@/components/makStudio/JanelaDoCampo';
import { arrumarOpcoes, opcoesNaTela } from '@/domain/makStudio/campoCompleto';
import { lerNumero, lerNumeroDoCampo } from '@/domain/makStudio/lerNumero';
import { gruposHerdados } from '@/domain/makStudio/montagem';

vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: 'cli-1', user: { id: 'u1', nome: 'DONO' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({ ...(await importOriginal()), getCurrentUser: vi.fn(async () => ({ login: 'dono', cliente_id: 'cli-1', role: 'admin' })), carregarPermissaoEfetiva: vi.fn(async () => null) }));

const avisos = vi.hoisted(() => []);
vi.mock('@/lib/maikeNotify', async (o) => { const m = await o(); const g = (n) => (...a) => { avisos.push([n, ...a].join(' | ')); }; return { ...m, notifySuccess: g('ok'), notifyWarning: g('atencao') }; });
let servidor; let segurar;
const preparar = (o) => {
  servidor = criarServidorDoStudio(o);
  instalarBackendFake(async (req) => {
    if (segurar && req.method !== 'GET') await segurar;
    return (await servidor.responder(req)) ?? undefined;
  });
};
beforeEach(async () => {
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear(); window.sessionStorage.clear();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', 'cli-1');
  Element.prototype.scrollIntoView = vi.fn();
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste');
  segurar = null; avisos.length = 0;
  preparar();
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const clicar = (el) => act(async () => { fireEvent.click(el); });
/** O botão aparece antes de o módulo abrir, e desligado não ouve o toque. */
const clicarQuandoLigar = async (testId) => { await waitFor(() => expect(screen.getByTestId(testId)).toBeEnabled()); await clicar(screen.getByTestId(testId)); };
const Endereco = () => { const ir = useNavigate(); return <><output data-testid="endereco">{useLocation().search}</output><button type="button" data-testid="voltar-do-aparelho" onClick={() => ir(-1)} /></>; };
const abrirTela = async (endereco = '/makstudio') => {
  const { default: MakStudio } = await import('@/pages/MakStudio');
  const { default: AssistenteFlutuante } = await import('@/components/assistente/AssistenteFlutuante');
  const { default: ConfirmacaoHost } = await import('@/components/common/MaikeAvisosHost');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  render(<MemoryRouter initialEntries={[endereco]}><QueryClientProvider client={cliente}><MakStudio /><AssistenteFlutuante empresaId="emp-1" tela="MakStudio" /><ConfirmacaoHost /><Endereco /></QueryClientProvider></MemoryRouter>);
};
const doc = (campos, mais = {}) => [{ chave: 'modulo', documento: { formato: 1, tipo: 'modulo', nome: 'Frete', categoria: 'outros', titulo: [], campos, ...mais } }];
const semear = async (pecas, o = {}) => (await servidor.semear({ pecas, alterado_em: '2026-11-16T12:00:00.000Z', ...o }))[0];
const lido = async (id) => (await servidor.defs.abrir(servidor.EU, id)).definicao;
const daLista = async (nome) => { const linha = await screen.findByText(nome); await act(async () => { fireEvent.doubleClick(linha); }); };
const aba = irParaParte;
const abrirCampos = async (id) => { await abrirTela(`/makstudio?definicao=${id}`); await aba('Campos'); };
const menu = async (rotulo, item) => { await clicar(screen.getByRole('button', { name: rotulo })); await clicar(await screen.findByRole('menuitem', { name: item })); };
const escolher = async (janela, rotulo, opcao) => { await clicar(within(janela).getByRole('combobox', { name: rotulo })); await clicar(await screen.findByRole('option', { name: opcao })); };
const janelaDoCampo = () => screen.findByTestId('studio-janela-campo');
const digitar = (janela, testId, value) => fireEvent.change(within(janela).getByTestId(testId), { target: { value } });
const salvar = async (janela, testId = 'studio-janela-campo') => { await clicar(within(janela).getByRole('button', { name: 'Salvar' })); await waitFor(() => expect(screen.queryByTestId(testId)).toBeNull()); };
const emBranco = async (nome) => {
  await abrirTela();
  await comecarPor('branco');
  fireEvent.change(await screen.findByTestId('studio-branco-nome'), { target: { value: nome } });
  await clicar(screen.getByRole('button', { name: 'Começar' }));
  await irParaParte('Campos');
};
const novoCampo = async (nome) => {
  await clicar(screen.getAllByRole('button', { name: /Novo campo/ })[0]);
  const j = await janelaDoCampo();
  digitar(j, 'studio-campo-nome', nome);
  await salvar(j);
};
const TEXTOS = ['A', 'B', 'C', 'D'].map((r) => ({ id: `c_${r.toLowerCase()}1`, tipo: 'texto_curto', rotulo: `Campo ${r}` }));

describe('MAK Studio: montar um módulo', () => {
  it('retirar campo que nunca foi para teste avisa que ele some de vez', async () => {
    const id = await semear(doc(TEXTOS));
    await abrirCampos(id);
    await menu('Opções de Campo A', 'Retirar');
    await screen.findAllByText(/some de vez e não dá para trazer de volta/);
    await clicar(screen.getAllByRole('button', { name: 'Retirar' }).at(-1));
    await waitFor(() => expect(screen.queryByTestId('studio-campo-c_a1')).toBeNull());
    expect(screen.queryByRole('button', { name: 'Trazer de volta' })).toBeNull();
  });

  it('trazer um campo de volta o devolve para a parte e a coluna de onde saiu', async () => {
    const id = await semear(servidor.doModelo('saida-de-madeira'), { ate: 'teste' });
    await abrirCampos(id);
    await menu('Opções de Destino', 'Retirar');
    await clicar((await screen.findAllByRole('button', { name: 'Retirar' })).at(-1));
    await clicar(await screen.findByRole('button', { name: 'Trazer de volta' }));
    await waitFor(async () => expect((await lido(id)).rascunho.campos.find((c) => c.id === 'c_destino').aposentado).toBeUndefined());
    const { telas } = (await lido(id)).rascunho;
    expect(telas.listagem.colunas.map((c) => c.campo)).toContain('c_destino');
    expect(telas.formulario.secoes[0].grupos.flat()).toContain('c_destino');
  });

  it('retirar um campo usado numa conta diz onde ele é usado', async () => {
    const id = await semear(servidor.doModelo('saida-de-madeira'));
    await abrirCampos(id);
    await menu('Opções de Quantidade (m³)', 'Retirar');
    const caixa = (await screen.findAllByRole('alertdialog').catch(() => screen.findAllByRole('dialog'))).at(-1);
    expect(caixa).toHaveTextContent('Ele é usado em: "Valor total", a regra "Carga acima de 60 m³". Mude isso também');
  });

  it('depois de retirar um campo em uso, Testar diz quem ficou sem ele, sem falar em código', async () => {
    const id = await semear(servidor.doModelo('saida-de-madeira'));
    await abrirCampos(id);
    await menu('Opções de Quantidade (m³)', 'Retirar');
    await clicar((await screen.findAllByRole('button', { name: 'Retirar' })).at(-1));
    await waitFor(() => expect(screen.queryByTestId('studio-campo-c_quantidade')).toBeNull());
    await waitFor(() => expect(screen.getByTestId('studio-testar')).toBeEnabled());
    await clicar(screen.getByTestId('studio-testar'));
    // Tudo de uma vez, numa lista só (D-PROD-811).
    const falta = await screen.findByTestId('studio-janela-falta');
    expect(falta).toHaveTextContent('A conta de "Valor total" usa um campo que foi retirado.');
    expect(falta).not.toHaveTextContent('c_quantidade');
  });

  it('integração desligada não prende o módulo; desligar a confirmação diz antes que a aprovação se perde', async () => {
    const id = await semear(servidor.doModelo('saida-de-madeira'));
    await abrirTela(`/makstudio?definicao=${id}`);
    await aba('Regras');
    const livre = () => waitFor(() => expect(screen.getByTestId('studio-testar')).toBeEnabled());
    await clicar(screen.getByRole('switch', { name: 'Receita no Financeiro' })); await livre();
    await clicar(screen.getByRole('switch', { name: 'Confirmar o registro' }));
    await screen.findByText('O pedido de aprovação se perde: Valor total acima de R$ 10.000,00.');
    await clicar(screen.getByRole('button', { name: 'Cancelar' }));
    expect((await lido(id)).rascunho.fluxo.aprovacao).toBeDefined();
    await clicar(screen.getByRole('switch', { name: 'Confirmar o registro' }));
    await clicar(await screen.findByRole('button', { name: 'Desligar' })); await livre();
    expect((await lido(id)).rascunho.fluxo).toBeUndefined();
    expect((await lido(id)).rascunho.integracoes[0].ativa).toBe(false);
    await clicar(screen.getByTestId('studio-testar'));
    await waitFor(async () => expect((await lido(id)).versao_teste).toBe(1));
  });

  it('integração desligada não prende o módulo nem depois de retirar o campo que ela usava', async () => {
    const id = await semear(servidor.doModelo('saida-de-madeira'));
    await abrirTela(`/makstudio?definicao=${id}`);
    const livre = () => waitFor(() => expect(screen.getByTestId('studio-testar')).toBeEnabled());
    await aba('Regras');
    await clicar(screen.getByRole('switch', { name: 'Receita no Financeiro' })); await livre();
    await clicar(within(screen.getByTestId('studio-aprovacao')).getByRole('button', { name: 'Retirar' })); await livre();
    await aba('Campos');
    await menu('Opções de Valor total', 'Retirar');
    await clicar((await screen.findAllByRole('button', { name: 'Retirar' })).at(-1)); await livre();
    await clicar(screen.getByTestId('studio-testar'));
    await waitFor(async () => expect((await lido(id)).versao_teste).toBe(1));
  });

  it('conta nova sobre um valor restrito fica restrita também, e o módulo vai para teste', async () => {
    const id = await semear(servidor.doModelo('saida-de-madeira'));
    await abrirCampos(id);
    await clicar(screen.getAllByRole('button', { name: /Novo campo/ })[2]);
    const j = await janelaDoCampo();
    digitar(j, 'studio-campo-nome', 'Total em dobro');
    await escolher(j, 'Tipo', /^campo calculado$/i);
    await escolher(j, 'Primeiro valor', /^valor total$/i);
    await escolher(j, 'Conta', /mais/i);
    await escolher(j, 'Valor 2', /^valor total$/i);
    await salvar(j);
    await waitFor(() => expect(screen.getByTestId('studio-testar')).toBeEnabled());
    expect((await lido(id)).rascunho.campos.at(-1)).toMatchObject({ rotulo: 'Total em dobro', grupo_acesso: 'g_valores' });
    expect(screen.getByTestId('studio-campo-c_total_em_dobro')).toHaveTextContent('acesso restrito');
    await clicar(screen.getByTestId('studio-testar'));
    await waitFor(async () => expect((await lido(id)).versao_teste).toBe(1));
  });

  it('mudar o nome do módulo muda também o nome que o menu mostra', async () => {
    const id = await semear(servidor.doModelo('saida-de-madeira'));
    await abrirCampos(id);
    await clicar(screen.getByRole('button', { name: 'Alterar' }));
    const j = await screen.findByTestId('studio-janela-nome');
    digitar(j, 'studio-nome-campo', 'Venda de eucalipto');
    await salvar(j, 'studio-janela-nome');
    const { rascunho } = await lido(id);
    expect(rascunho.nome).toBe('Venda de eucalipto');
    expect(rascunho.nome_plural || rascunho.nome).toBe('Venda de eucalipto');
  });

  it('mudar a ordem das opções fica salvo', async () => {
    const id = await semear(servidor.doModelo('saida-de-madeira'));
    await abrirCampos(id);
    await menu('Opções de Espécie', 'Editar');
    const j = await janelaDoCampo();
    await menu('Opções de Teca', 'Descer');
    await salvar(j);
    expect((await lido(id)).rascunho.campos.find((c) => c.id === 'c_especie').opcoes.map((o) => o.rotulo)).toEqual(['Eucalipto', 'Teca', 'Pinus', 'Outra']);
  });

  it('corrigir o nome depois de escrever as opções não joga as opções fora', async () => {
    const id = await semear(doc(TEXTOS));
    await abrirCampos(id);
    await clicar(screen.getAllByRole('button', { name: /Novo campo/ })[0]);
    const j = await janelaDoCampo();
    digitar(j, 'studio-campo-nome', 'Tipo');
    fireEvent.change(j.querySelector('textarea'), { target: { value: 'Teca\nPinus' } });
    digitar(j, 'studio-campo-nome', 'Madeira');
    await salvar(j);
    await waitFor(async () => expect((await lido(id)).rascunho.campos).toHaveLength(5));
    expect((await lido(id)).rascunho.campos.at(-1).opcoes?.map((o) => o.rotulo)).toEqual(['Teca', 'Pinus']);
  });

  it('criar o aplicativo deixa a pessoa na aba Aplicativo', async () => {
    const id = await semear(doc(TEXTOS));
    await abrirTela(`/makstudio?definicao=${id}`);
    await aba('Aplicativo');
    await clicar(screen.getByTestId('studio-criar-aplicativo'));
    await waitFor(async () => expect(await servidor.defs.listar(servidor.EU)).toHaveLength(2));
    await waitFor(() => expect(document.getElementById('studio-corpo')).toHaveAttribute('data-parte', 'aplicativo'));
  });

  it('o módulo novo se guarda sozinho e deixa a pessoa na parte em que estava', async () => {
    await emBranco('Controle');
    await novoCampo('Data');
    await waitFor(() => expect(screen.getByTestId('endereco')).toHaveTextContent('definicao='));
    await waitFor(() => expect(document.getElementById('studio-corpo')).toHaveAttribute('data-parte', 'campos'));
    expect(screen.queryByTestId('studio-pendente')).toBeNull();
  });

  it('campo ligado à saída de estoque que foi retirado precisa ser escolhido de novo', async () => {
    preparar({ efeitosLigados: ['estoque.saida'] });
    const id = await semear(doc([
      { id: 'c_produto', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto' }, { id: 'c_deposito', tipo: 'vinculo', alvo: 'local_estoque', rotulo: 'Depósito' }, { id: 'c_peso', tipo: 'peso', rotulo: 'Peso' }, { id: 'c_sacos', tipo: 'quantidade', rotulo: 'Sacos' },
    ], { fluxo: { confirmacao: true }, integracoes: [{ id: 'i_saida', tipo: 'estoque.saida', liga: { produto: { campo: 'c_produto' }, deposito: { campo: 'c_deposito' }, quantidade: { campo: 'c_peso' } } }] }));
    await abrirCampos(id);
    await menu('Opções de Peso', 'Retirar');
    await clicar((await screen.findAllByRole('button', { name: 'Retirar' })).at(-1));
    await waitFor(() => expect(screen.queryByTestId('studio-campo-c_peso')).toBeNull());
    await waitFor(() => expect(screen.getByTestId('studio-testar')).toBeEnabled());
    await aba('Regras');
    await menu('Saída no Estoque', 'Mudar os campos');
    const j = await screen.findByTestId('studio-janela-efeito');
    await clicar(within(j).getByRole('button', { name: 'Salvar' }));
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(screen.getByTestId('studio-janela-efeito')).toHaveTextContent('Escolha o campo de Quantidade');
  });

  it('publicar um módulo desativado diz que ele está desativado', async () => {
    const id = await semear(doc(TEXTOS), { ate: 'todos' });
    await servidor.defs.mudarSituacao(servidor.EU, { operation_id: 'desativa', id, versao: (await lido(id)).versao, situacao: 'desativado' });
    await abrirTela(`/makstudio?definicao=${id}`);
    await clicarQuandoLigar('studio-publicar');
    await screen.findAllByText('Frete está desativado');
    expect(screen.getByText('Para voltar a usar, abra "Voltar ao que era antes" e ative.')).toBeInTheDocument();
    expect(avisos).toEqual([]);
    expect((await lido(id)).situacao).toBe('desativado');
  });

  it('cadastro existente: retirar o único campo publicado e publicar tira o campo da ficha', async () => {
    const id = await servidor.semearExtensao('produto', 'Produtos', [{ id: 'c_cor', tipo: 'texto_curto', rotulo: 'Cor da embalagem' }]);
    await abrirTela(`/makstudio?definicao=${id}`);
    await screen.findByTestId('studio-extensao');
    await menu('Opções de Cor da embalagem', 'Retirar');
    await screen.findAllByText(/Quando a mudança entrar em uso, ele sai da ficha/);
    await clicar(screen.getAllByRole('button', { name: 'Retirar' }).at(-1));
    await waitFor(() => expect(screen.getByTestId('studio-publicar')).toBeEnabled());
    await clicar(screen.getByTestId('studio-publicar'));
    await clicar((await screen.findAllByRole('button', { name: 'Usar agora' })).at(-1));
    await waitFor(() => expect(screen.getByTestId('studio-publicar')).toBeEnabled());
    expect((await lido(id)).versao_real).toBe(2);
  });

  it('com a conversa aberta, o que se montou na tela tem onde salvar', async () => {
    await abrirTela();
    await clicar(await screen.findByTestId('assistente-botao'));
    await screen.findByTestId('assistente-painel');
    await comecarPor('branco');
    fireEvent.change(await screen.findByTestId('studio-branco-nome'), { target: { value: 'Controle' } });
    await clicar(screen.getByRole('button', { name: 'Começar' }));
    await irParaParte('Campos');
    await novoCampo('Data');
    // Com a conversa aberta também se guarda sozinho: não sobra nada para salvar.
    await waitFor(async () => expect((await servidor.defs.listar(servidor.EU)).map((d) => d.nome)).toEqual(['Controle']));
  });

  it('a condição não oferece o campo que já depende deste', async () => {
    const id = await semear(doc([{ id: 'c_x1', tipo: 'sim_nao', rotulo: 'Pago' }, { id: 'c_y1', tipo: 'sim_nao', rotulo: 'Entregue', visivel_se: { campo: 'c_x1', op: 'igual', valor: true } }, { id: 'c_z1', tipo: 'sim_nao', rotulo: 'Pesado' }]));
    await abrirCampos(id);
    await menu('Opções de Pago', 'Editar');
    const j = await janelaDoCampo();
    await escolher(j, 'Aparece', /só quando/i);
    await clicar(within(j).getByRole('combobox', { name: 'Quando o campo' }));
    expect((await screen.findAllByRole('option')).map((o) => o.textContent.toLowerCase()).filter((x) => x !== 'escolha')).toEqual(['pesado']);
  });

  it('"Novo campo" em "Outros dados" cria ali', async () => {
    const id = await semear(doc(TEXTOS, { telas: { formulario: { secoes: [{ id: 's_1', rotulo: 'Carga', grupos: [['c_a1'], ['c_b1']] }] } } }));
    await abrirCampos(id);
    await clicar(screen.getAllByRole('button', { name: /Novo campo/ })[1]);
    const j = await janelaDoCampo();
    digitar(j, 'studio-campo-nome', 'Placa');
    await salvar(j);
    await waitFor(async () => expect((await lido(id)).rascunho.campos).toHaveLength(5));
    expect((await lido(id)).rascunho.telas.formulario.secoes[0].grupos.flat()).not.toContain('c_placa');
  });

  it('campo que aceita número negativo aceita regra com limite negativo', async () => {
    const id = await semear(doc([{ id: 'c_t1', tipo: 'decimal', rotulo: 'Temperatura' }]));
    await abrirTela(`/makstudio?definicao=${id}`); await aba('Regras');
    await clicar(screen.getByRole('button', { name: /Nova regra/ }));
    const j = await screen.findByTestId('studio-janela-limite');
    fireEvent.change(within(j).getByTestId('studio-condicao-valor'), { target: { value: '-5' } });
    await clicar(within(j).getByRole('button', { name: 'Salvar' }));
    await waitFor(async () => expect((await lido(id)).rascunho.regras?.[0]?.quando.valor).toBe('-5'));
  });

  it('número negativo no formulário entra na conta', async () => {
    const id = await semear(doc([{ id: 'c_t1', tipo: 'decimal', rotulo: 'Temperatura' }, { id: 'c_d1', tipo: 'formula', rotulo: 'Dobro', formula: { op: 'multiplicar', args: [{ campo: 'c_t1' }, { valor: '2' }] } }]));
    await abrirTela(`/makstudio?definicao=${id}`);
    await aba('Prévia');
    fireEvent.change(await screen.findByTestId('previa-c_t1'), { target: { value: '-5,5' } });
    await waitFor(() => expect(screen.getByTestId('previa-c_d1').value).toMatch(/-11/));
  });

  it('a conversa com cartão à espera não ganha uma segunda faixa de salvar', async () => {
    await abrirTela('/makstudio?novo=1');
    await clicar(await screen.findByTestId('assistente-botao'));
    const campo = await screen.findByTestId('assistente-campo');
    await act(async () => { fireEvent.change(campo, { target: { value: 'Crie um checklist de máquinas' } }); });
    await act(async () => { fireEvent.submit(campo.closest('form')); });
    expect(await screen.findByRole('button', { name: 'Confirmar' })).toBeInTheDocument();
    expect(screen.queryByTestId('studio-guardar')).toBeNull();
  });

  it('a integração pode ser retirada, e religada liga a confirmação junto', async () => {
    const id = await semear(doc([{ id: 'c_valor', tipo: 'monetario', rotulo: 'Valor' }, { id: 'c_data', tipo: 'data', rotulo: 'Data' }], { integracoes: [{ id: 'i_r', tipo: 'financeiro.receita', ativa: false, liga: { valor: { campo: 'c_valor' }, data: { campo: 'c_data' } } }] }));
    await abrirTela(`/makstudio?definicao=${id}`);
    await aba('Regras');
    await clicar(screen.getByRole('switch', { name: 'Receita no Financeiro' }));
    await waitFor(async () => expect((await lido(id)).rascunho).toMatchObject({ fluxo: { confirmacao: true }, integracoes: [{ ativa: true }] }));
    await waitFor(() => expect(screen.getByTestId('studio-testar')).toBeEnabled());
    await menu('Receita no Financeiro', 'Retirar');
    await clicar((await screen.findAllByRole('button', { name: 'Retirar' })).at(-1));
    await waitFor(async () => expect((await lido(id)).rascunho.integracoes).toEqual([]));
  });

  it('dois campos com o mesmo nome são recusados na janela, e ao trazer um de volta', async () => {
    const id = await semear(doc(TEXTOS), { ate: 'teste' });
    await abrirCampos(id);
    await clicar(screen.getAllByRole('button', { name: /Novo campo/ })[0]);
    const j = await janelaDoCampo();
    digitar(j, 'studio-campo-nome', 'campo  á');
    await clicar(within(j).getByRole('button', { name: 'Salvar' }));
    expect(within(j).getByRole('alert')).toHaveTextContent('Já existe o campo "Campo A". Dê outro nome.');
    await clicar(within(j).getByRole('button', { name: 'Cancelar' }));
    await menu('Opções de Campo A', 'Retirar');
    await clicar((await screen.findAllByRole('button', { name: 'Retirar' })).at(-1));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Trazer de volta' })).toBeEnabled());
    await novoCampo('Campo A');
    await clicar(screen.getByRole('button', { name: 'Trazer de volta' }));
    expect(avisos.join()).toMatch(/Já existe o campo "Campo A"/);
    expect((await lido(id)).rascunho.campos[0].aposentado).toBe(true);
  });

  it('Testar diz qual lista está sem opções', async () => {
    const id = await semear(doc([{ id: 'c_turno', tipo: 'lista', rotulo: 'Turno' }]));
    await abrirTela(`/makstudio?definicao=${id}`);
    await clicarQuandoLigar('studio-testar');
    expect(await screen.findByText(/"Turno" precisa de pelo menos uma opção/)).toBeInTheDocument();
  });

  it('a prévia mostra os avisos e as recusas das regras', async () => {
    const quando = (op, valor) => ({ campo: 'c_p1', op, valor });
    const id = await semear(doc([{ id: 'c_p1', tipo: 'peso', rotulo: 'Peso' }], { regras: [{ id: 'r_a', quando: quando('maior', '10'), entao: 'avisar', mensagem: 'Carga pesada' }, { id: 'r_b', quando: quando('maior', '20'), entao: 'recusar', mensagem: 'Passou do limite' }] }));
    await abrirTela(`/makstudio?definicao=${id}`);
    await aba('Prévia');
    const peso = await screen.findByTestId('previa-c_p1');
    fireEvent.change(peso, { target: { value: '15' } });
    expect(await screen.findByText('Avisa: Carga pesada')).toBeInTheDocument();
    expect(screen.queryByText(/Passou do limite/)).toBeNull();
    fireEvent.change(peso, { target: { value: '25' } });
    expect(await screen.findByText('Recusa: Passou do limite')).toHaveClass('is-erro');
  });

  it('sair com o Salvar em andamento não traz a pessoa de volta', async () => {
    await emBranco('Controle');
    let soltar; segurar = new Promise((r) => { soltar = r; });
    await clicar(screen.getAllByRole('button', { name: /Novo campo/ })[0]);
    const j = await janelaDoCampo();
    digitar(j, 'studio-campo-nome', 'Data');
    await clicar(within(j).getByRole('button', { name: 'Salvar' }));
    await clicar(screen.getByTestId('voltar-do-aparelho'));
    await clicar(await screen.findByRole('button', { name: 'Sair' }));
    await act(async () => { soltar(); segurar = null; });
    await waitFor(async () => expect(await servidor.defs.listar(servidor.EU)).toHaveLength(1));
    await act(async () => { await new Promise((r) => setTimeout(r, 80)); });
    expect(screen.getByTestId('endereco')).toHaveTextContent(/^$/);
    expect(screen.queryByTestId('studio-detalhe')).toBeNull();
  });

  it('o que termina de gravar depois de a pessoa abrir outro módulo não mexe nele', async () => {
    const [um, outro] = [await semear(doc(TEXTOS)), await semear(doc([{ id: 'c_n1', tipo: 'texto_curto', rotulo: 'Nota' }, { id: 'c_d1', tipo: 'texto_curto', rotulo: 'Doca' }], { nome: 'Visita' }))];
    await abrirTela('/makstudio?tabela=1');
    await daLista('Frete');
    await aba('Campos');
    let soltar; segurar = new Promise((r) => { soltar = r; });
    await menu('Opções de Campo A', 'Descer');
    // Esta espera a vez, e o outro módulo tem um campo de mesmo código.
    await menu('Opções de Campo D', 'Retirar');
    await clicar((await screen.findAllByRole('button', { name: 'Retirar' })).at(-1));
    await clicar(screen.getByTestId('voltar-do-aparelho'));
    await clicar(await screen.findByRole('button', { name: 'Sair' }));
    await daLista('Visita');
    await aba('Campos');
    await act(async () => { soltar(); segurar = null; });
    await waitFor(async () => expect((await lido(um)).rascunho.campos[0].rotulo).toBe('Campo B'));
    await act(async () => { await new Promise((r) => setTimeout(r, 80)); });
    expect(screen.getByTestId('endereco')).toHaveTextContent(outro);
    expect(screen.getByTestId('studio-campo-c_n1')).toHaveTextContent('Nota');
    expect(screen.queryByTestId('studio-campo-c_b1')).toBeNull();
    expect((await lido(outro)).rascunho.campos).toHaveLength(2);
  });
});

describe('MAK Studio: as regras por trás da montagem', () => {
  const aplicar = (d, alteracoes, publicados) => S.aplicarAlteracoes(d, alteracoes, { publicados });
  const especies = { id: 'c_e', tipo: 'lista', rotulo: 'Espécie', opcoes: [{ id: 'o_a', rotulo: 'A' }, { id: 'o_b', rotulo: 'B', inativa: true }, { id: 'o_c', rotulo: 'C' }] };
  const modulo = (campos, mais) => doc(campos, mais)[0].documento;

  it('a ordem das opções vai inteira: faltando, repetindo ou inventando opção, é recusada', () => {
    for (const d of [modulo([especies]), { formato: 1, tipo: 'extensao', alvo: 'produto', nome: 'Produtos', campos: [especies] }]) {
      const ordenar = (ordem) => aplicar(d, [{ op: 'ordenar_opcoes', campo: 'c_e', ordem }]);
      expect(ordenar(['o_c', 'o_b', 'o_a']).definicao.campos[0].opcoes.map((o) => o.id)).toEqual(['o_c', 'o_b', 'o_a']);
      expect([['o_c', 'o_a'], ['o_c', 'o_c', 'o_a'], ['o_c', 'o_b', 'o_x'], undefined].map((o) => ordenar(o).problemas[0].codigo)).toEqual(['ordem_incompleta', 'ordem_incompleta', 'nao_encontrado', 'formato']);
    }
  });
  it('a ordem escrita vale com opção nova no meio, e a inativa fica onde estava', () => {
    const [a, b, c] = opcoesNaTela(especies);
    const prontas = (lista) => arrumarOpcoes(lista, false).opcoes;
    const f = { rotulo: 'Espécie', tipo: 'lista', obrigatorio: false, ajuda: '', opcoes: prontas([c, b, { chave: 'n', rotulo: 'Nova' }, a]), secao: '' };
    const { definicao } = aplicar(modulo([especies]), alteracoesDoCampo(especies, f, undefined));
    expect(definicao.campos[0].opcoes.map((o) => o.rotulo)).toEqual(['C', 'B', 'Nova', 'A']);
    expect(alteracoesDoCampo(especies, { ...f, opcoes: prontas([a, b, c]) }, undefined)).toEqual([]);
  });
  it('campo aposentado guarda o lugar sem impedir publicar nem aparecer', () => {
    const d = modulo(TEXTOS, { telas: { formulario: { secoes: [{ id: 's_1', rotulo: 'Carga', grupos: [['c_a1', 'c_b1'], ['c_c1'], ['c_d1']] }] }, listagem: { colunas: [{ campo: 'c_a1' }, { campo: 'c_b1' }] } } });
    const r = aplicar(d, [{ op: 'remover_campo', campo: 'c_a1' }], ['c_a1']).definicao;
    expect(S.conferirDefinicao(r).problemas).toEqual([]);
    expect(S.listaDoModulo(r, null).colunas.map((c) => c.id)).toEqual(['c_b1']);
    expect(S.formularioDoRegistro(r, { contexto: { hoje: '2026-12-23', agora: '2026-12-23T12:00:00.000Z' }, acoes: ['novo'] }).secoes[0].grupos.flat().map((c) => c.id)).toEqual(['c_b1', 'c_c1', 'c_d1']);
    expect(aplicar(r, [{ op: 'reativar_campo', campo: 'c_a1' }]).definicao).toEqual(d);
    expect(aplicar(d, [{ op: 'remover_campo', campo: 'c_a1' }]).definicao.telas.listagem.colunas).toEqual([{ campo: 'c_b1' }]);
  });
  it('quem usa valor restrito fica restrito, e quem dependia dele também; o que não dá é dito', () => {
    const conta = (id, ...de) => ({ id, tipo: 'formula', rotulo: id, formula: { op: 'somar', args: de.map((campo) => ({ campo })) } });
    const n = (id, grupo_acesso) => ({ id, tipo: 'decimal', rotulo: id, ...(grupo_acesso ? { grupo_acesso } : {}) });
    const campos = [n('c_livre'), n('c_custo', 'g_um'), n('c_frete', 'g_dois'), conta('c_soma', 'c_livre', 'c_livre'), conta('c_fim', 'c_soma', 'c_livre')];
    expect(gruposHerdados(modulo(campos), conta('c_soma', 'c_livre', 'c_custo'))).toEqual({ grupos: { c_soma: 'g_um', c_fim: 'g_um' } });
    expect(gruposHerdados(modulo(campos), conta('c_soma', 'c_livre', 'c_livre'))).toEqual({ grupos: {} });
    expect(gruposHerdados(modulo(campos), conta('c_soma', 'c_custo', 'c_frete')).problema).toMatch(/grupos de acesso diferentes/);
    expect(gruposHerdados(modulo(campos, { titulo: ['c_fim'] }), conta('c_soma', 'c_livre', 'c_custo')).problema).toMatch(/"c_fim" faz parte do nome do registro/);
  });
  it('o número lido é um só: com sinal, e o negativo só onde o campo aceita', () => {
    expect(['-5,5', '−1.234', ' - 2', '-0', '5', '--5', '-', 'x'].map((v) => lerNumero(v, 4))).toEqual(['-5.5', '-1234', '-2', '0', '5', null, null, null]);
    const le = (c) => lerNumeroDoCampo(c, '-5');
    expect([le({ tipo: 'decimal' }), le({ tipo: 'formula' }), le({ tipo: 'peso' }), le({ tipo: 'peso', minimo: '-10' }), le({ tipo: 'decimal', minimo: '0' })]).toEqual(['-5', '-5', null, '-5', null]);
    expect(contaPronta([{ sinal: '', campo: 'c_x', numero: '' }, { sinal: 'multiplicar', campo: '#numero', numero: '-1,5' }])[1].numero).toBe('-1.5');
    expect(condicaoPronta({ campo: 'c_x', op: 'menor', valor: '-1' }, [{ id: 'c_x', tipo: 'decimal', rotulo: 'X' }])).toEqual({ campo: 'c_x', op: 'menor', valor: '-1' });
  });
  it('conta em círculo é dita pelos nomes, e campo aposentado pelo nome dele', () => {
    const conta = (id, rotulo, campo) => ({ id, tipo: 'formula', rotulo, formula: { op: 'somar', args: [{ campo }, { valor: '1' }] } });
    const frases = (campos) => S.conferirDefinicao(modulo(campos)).problemas.map((p) => p.mensagem);
    expect(frases([conta('c_x1', 'Ida', 'c_y1'), conta('c_y1', 'Volta', 'c_x1')])).toEqual([expect.stringMatching(/: (Ida → Volta → Ida|Volta → Ida → Volta)$/)]);
    expect(frases([{ id: 'c_v1', tipo: 'decimal', rotulo: 'Preço', aposentado: true }, conta('c_x1', 'Total', 'c_v1')])).toEqual(['a conta de "Total" usa "Preço", que foi retirado']);
  });
});

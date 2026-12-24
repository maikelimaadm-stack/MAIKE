/**
 * D-PROD-737 — as automações dentro do MAK Studio, da lista ao lançamento confirmado: tela, service, porta HTTP e o serviço real
 * das definições por trás (em memória). Mocks só da borda: sessão. O caminho contra o banco está em plataformaAutomacoes. Dados inventados.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, escolherOpcao, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDasAutomacoes } from '../apoio/servidorDasAutomacoes.js';
import EXISTE from '../apoio/montadorDasAutomacoes.js';
import { acertarAcoes, camposParaEscolher, escolherFatos, escolherOlhar, juntarAvisos, operadoresDaTela, periodoDoOlhar, podeSoDoFato, regraEmPalavras, regraNova, trocarGatilho, trocarOperador } from '@/domain/makAutomacoes/editor';
import { nomeDaOpcao } from '@/domain/makAutomacoes/palavras';
import { documentoPronto } from '@/domain/makAutomacoes/prontas';

vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: 'cli-1', user: { id: 'u1', nome: 'DONO' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({ ...(await importOriginal()), getCurrentUser: vi.fn(async () => ({ login: 'dono', cliente_id: 'cli-1', role: 'admin' })), carregarPermissaoEfetiva: vi.fn(async () => null) }));

const SIMULACAO = { agora: { total: 2, exemplos: ['Diesel: 40 L', 'Milho: 0 kg'], aviso: { titulo: 'Produtos para repor', texto: 'Diesel: 40 L\nMilho: 0 kg' } }, historico: { dias: 7, fatos: null, avisos: 3, cortado: false }, avisos: [] };
const PROPOSTA = { id: 'prop-1', titulo: 'Revisão de Trator 02', operacao_nome: 'Manutenção de máquina', vence_em: '2026-11-23T13:00:00.000Z', linhas: [{ rotulo: 'Máquina', valor: 'Trator 02' }, { rotulo: 'Tipo', valor: 'PREVENTIVA' }] };
let servidor; let backend; let cair; let segurar; let recusar;
const ligarServidor = (o) => { servidor = criarServidorDasAutomacoes(o); };
beforeEach(async () => {
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', 'cli-1');
  Element.prototype.scrollIntoView = vi.fn();
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste');
  ligarServidor({ simulacao: SIMULACAO });
  cair = null;
  recusar = null;
  segurar = null;
  backend = instalarBackendFake(async (req) => {
    if (req.path === '/empresas') return { status: 200, body: [{ id: 'emp-1', nome: 'FAZENDA BOA VISTA', ativo: true }] };
    const recusa = recusar?.(req);
    if (recusa) { recusar = null; return recusa; }
    const r = await servidor.responder(req);
    await segurar?.(req);
    if (cair?.(req)) { cair = null; throw new TypeError('Failed to fetch'); }
    return r ?? undefined;
  });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const clicar = (el) => act(async () => { fireEvent.click(el); });
const digitar = (el, value) => act(async () => { fireEvent.change(el, { target: { value } }); });
const Endereco = () => { const ir = useNavigate(); return <><output data-testid="endereco">{useLocation().search}</output><button type="button" data-testid="voltar-do-aparelho" onClick={() => ir(-1)} /></>; };
let consultas;
const abrirTela = async (endereco = '/makstudio?parte=automacoes') => {
  const { default: MakStudio } = await import('@/pages/MakStudio');
  const { default: AvisosHost } = await import('@/components/common/MaikeAvisosHost');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  consultas = cliente;
  render(<MemoryRouter initialEntries={[endereco]}><QueryClientProvider client={cliente}><MakStudio /><AvisosHost /><Endereco /></QueryClientProvider></MemoryRouter>);
};
const endereco = () => screen.getByTestId('endereco').textContent;
const noDialogo = async (nome) => clicar(within(await screen.findByRole('alertdialog')).getByRole('button', { name: nome }));
const comecar = async (pronta) => {
  await clicar(await screen.findByRole('button', { name: pronta ? /^Ver os \d+ prontos$/ : 'Criar do zero' }));
  if (pronta) await clicar(await within(await screen.findByTestId('automacao-janela-prontas')).findByText(pronta));
  return screen.findByTestId('automacao-detalhe');
};
/** A que já existe, ou uma pronta, abre em palavras; as etapas abrem em "Mudar". */
const mudar = async () => { await clicar(await screen.findByTestId('automacao-mudar')); await screen.findByTestId('automacao-nome'); };
/** A que nunca foi ligada liga num toque. */
const ligar = async () => clicar(await screen.findByTestId('automacao-publicar'));
/** A que já está em uso pergunta antes de trocar o que está valendo. */
const publicar = async () => {
  await ligar();
  const janela = await screen.findByTestId('automacao-janela-publicar');
  await clicar(within(janela).getByTestId('automacao-confirmar-publicar'));
};

describe('a lista', () => {
  it('mostra o que está ligado, parado e em rascunho, com a barra do Studio em cima, e abre pelo endereço', async () => {
    const id = await servidor.semear(documentoPronto('ponto-de-reposicao'), { publicada: true, linha: { ativo: true, ultima_em: '2026-11-16T10:00:00.000Z', valendo_agora: 4 } });
    await servidor.semear(documentoPronto('abastecimento-grande'), { publicada: true, linha: { ativo: false, falhas: 8, ultimo_erro: 'a fonte não existe mais' } });
    await servidor.semear(documentoPronto('tarefa-atrasada'));
    await abrirTela('/makstudio?parte=automacoes&tabela=1');
    const linha = (await screen.findByText('Produto no ponto de reposição')).closest('tr');
    expect(within(screen.getByTestId('studio-partes')).getByRole('button', { name: 'Automações' })).toHaveAttribute('aria-current', 'page');
    for (const x of ['Todo dia, às 6h', 'Avisa', 'Ligada', '4']) expect(linha).toHaveTextContent(x);
    expect(screen.getByText('Abastecimento acima de 300 litros').closest('tr')).toHaveTextContent('Parou');
    expect(screen.getByText('Tarefa atrasada').closest('tr')).toHaveTextContent('Falta ligar');
    expect(screen.queryByTestId('automacao-esperando')).toBeNull();
    await act(async () => { fireEvent.doubleClick(linha); });
    await screen.findByTestId('automacao-detalhe');
    expect(endereco()).toContain('parte=automacoes');
    expect(endereco()).toContain(`automacao=${id}`);
    expect(servidor.gravacoes).toEqual([]);
  });

  it('duplicar começa outra igual, com outro nome, sem gravar nada até salvar', async () => {
    await servidor.semear(documentoPronto('ponto-de-reposicao'), { publicada: true, linha: { ativo: true } });
    await abrirTela('/makstudio?parte=automacoes&tabela=1');
    await clicar((await screen.findByText('Produto no ponto de reposição')).closest('tr'));
    await clicar((await screen.findAllByRole('button', { name: /Mais opções/ }))[0]);
    await clicar(await screen.findByText('Duplicar'));
    const tela = await screen.findByTestId('automacao-detalhe');
    expect(within(tela).getByRole('heading', { name: 'Produto no ponto de reposição (cópia)' })).toBeTruthy();
    expect(endereco()).toContain('nova=1');
    expect(servidor.gravacoes).toEqual([]);
    await mudar();
    await clicar(screen.getByTestId('automacao-salvar'));
    await waitFor(() => expect(servidor.gravacoes).toEqual(['POST /studio/definicoes']));
  });

  it('lançamento pronto: o que foi recusado continua com o motivo, e confirmar tira da lista', async () => {
    ligarServidor({ propostas: [{ ...PROPOSTA, recusa: 'a máquina está inativa' }, { ...PROPOSTA, id: 'prop-2', titulo: 'Revisão de Trator 03' }] });
    await abrirTela();
    const faixa = await screen.findByTestId('automacao-esperando');
    expect(faixa).toHaveTextContent('2 lançamentos prontos esperam a sua confirmação.');
    await clicar(within(faixa).getByRole('button', { name: 'Ver' }));
    const janela = await screen.findByTestId('automacao-janela-propostas');
    const [primeira, segunda] = await within(janela).findAllByTestId('automacao-proposta');
    expect(primeira).toHaveTextContent('TipoPreventiva');
    await clicar(within(primeira).getByRole('button', { name: 'Confirmar e lançar' }));
    expect(await within(janela).findByRole('alert')).toHaveTextContent('a máquina está inativa');
    await clicar(within(segunda).getByRole('button', { name: 'Confirmar e lançar' }));
    await waitFor(() => expect(within(janela).getAllByTestId('automacao-proposta')).toHaveLength(1));
    await clicar(within(janela).getByRole('button', { name: 'Recusar' }));
    await noDialogo('Recusar');
    await within(janela).findByText('Nenhum lançamento esperando.');
    expect(servidor.gravacoes.map((g) => g.split('/').slice(-2).join('/'))).toEqual(['prop-1/confirmar', 'prop-2/confirmar', 'prop-1/recusar']);
  });

  it('corrigir antes de confirmar: os campos com o que a automação pôs, e vai só o que mudou (D-PROD-844)', async () => {
    const corrigir = [
      { id: 'itens.0.quantidade', nome: 'Quantidade', especie: 'numero', obrigatorio: true, casas: 4, valor: '12.5' }, { id: 'descricao', nome: 'Descrição', especie: 'texto', obrigatorio: false, valor: 'REVISÃO' },
      { id: 'c_frete', nome: 'Frete', especie: 'opcao', obrigatorio: false, opcoes: [{ id: 'o_nosso', nome: 'Nosso' }, { id: 'o_deles', nome: 'Do cliente' }], valor: 'o_nosso' }, { id: 'c_urgente', nome: 'Urgente', especie: 'logico', obrigatorio: true, valor: null },
      { id: 'c_nota', nome: 'Nota', especie: 'texto', longo: true, maximo: 400, automatico: 'Sem nota', obrigatorio: false, valor: 'linha um\nlinha dois' },
    ];
    ligarServidor({ propostas: [{ ...PROPOSTA, linhas: [...PROPOSTA.linhas, { rotulo: 'Quantidade', valor: '12,5 L' }], linhas_fixas: PROPOSTA.linhas, visto: '2026-11-16T10:00:00.000Z', corrigir, recusa: 'falta saldo' }, { ...PROPOSTA, id: 'prop-2', titulo: 'Do registro' }] });
    await abrirTela();
    await clicar(within(await screen.findByTestId('automacao-esperando')).getByRole('button', { name: 'Ver' }));
    const janela = await screen.findByTestId('automacao-janela-propostas');
    const [p, semCorrecao] = await within(janela).findAllByTestId('automacao-proposta');
    expect(within(semCorrecao).queryByRole('button', { name: /Corrigir/ })).toBeNull();
    await clicar(within(p).getByRole('button', { name: /Corrigir/ }));
    expect(within(p).getByTestId('previa-corrigir-itens.0.quantidade')).toHaveValue('12,5');
    expect(p).toHaveTextContent('Trator 02');
    expect(p).not.toHaveTextContent('12,5 L');
    await digitar(within(p).getByTestId('previa-corrigir-itens.0.quantidade'), '15,25');
    expect(within(p).getByTestId('previa-corrigir-c_nota')).toHaveValue('linha um\nlinha dois');
    expect(p).toHaveTextContent('Em branco, entra Sem nota.');
    await escolherOpcao(within(p).getByRole('combobox', { name: /Frete/ }), 'Do cliente');
    await escolherOpcao(within(p).getByRole('combobox', { name: /Urgente/ }), 'Sim');
    await clicar(within(p).getByRole('button', { name: 'Confirmar e lançar' }));
    expect(await within(p).findByRole('alert')).toHaveTextContent('falta saldo');
    expect(servidor.correcoes).toEqual([[{ id: 'itens.0.quantidade', valor: '15.25' }, { id: 'c_frete', valor: 'o_deles' }, { id: 'c_urgente', valor: true }]]);
    // O que não se lê como número vai como foi escrito, para o servidor recusar: nunca vira "em branco".
    await digitar(within(p).getByTestId('previa-corrigir-itens.0.quantidade'), '7,45678');
    await clicar(within(p).getByRole('button', { name: 'Confirmar e lançar' }));
    await waitFor(() => expect(servidor.correcoes.at(-1)[0]).toEqual({ id: 'itens.0.quantidade', valor: '7,45678' }));
    await digitar(within(p).getByTestId('previa-corrigir-itens.0.quantidade'), '15,25');
    // Recusado, o que ela digitou continua ali; desistir volta ao que a automação deixou.
    expect(within(p).getByTestId('previa-corrigir-itens.0.quantidade')).toHaveValue('15,25');
    await clicar(within(p).getByRole('button', { name: 'Deixar como estava' }));
    expect(p).toHaveTextContent('12,5 L');
    await clicar(within(p).getByRole('button', { name: 'Confirmar e lançar' }));
    await waitFor(() => expect(servidor.correcoes.at(-1)).toEqual([]));
    // Ficou no meio de uma confirmação: volta sem ter o que corrigir, e a janela continua de pé.
    await clicar(within(p).getByRole('button', { name: /Corrigir/ }));
    servidor.pendentes[0] = { ...servidor.pendentes[0], corrigir: undefined, linhas_fixas: undefined };
    await clicar(within(p).getByRole('button', { name: 'Confirmar e lançar' }));
    await waitFor(() => expect(within(janela).getAllByTestId('automacao-proposta')[0]).toHaveTextContent('12,5 L'));
    expect(within(janela).queryByRole('button', { name: /Deixar como estava/ })).toBeNull();
  });
});

describe('montar', () => {
  it('de uma pronta: simular não grava, publicar grava, testa, publica para todos e liga nesta fazenda', async () => {
    await abrirTela();
    await comecar('Produto no ponto de reposição');
    // Quem escolhe uma pronta vê logo o que ela acharia, sem pedir.
    const simulada = await screen.findByTestId('automacao-simulacao');
    await waitFor(() => expect(simulada).toHaveTextContent('Se rodasse agora, acharia 2 casos.'));
    expect(simulada).toHaveTextContent('Nos últimos 7 dias, teria avisado 3 vezes.');
    expect(simulada).toHaveTextContent('Diesel: 40 L');
    expect(servidor.gravacoes).toEqual([]);
    await ligar();
    await waitFor(() => expect(endereco()).toContain('automacao=aut_1'));
    await waitFor(() => expect(screen.getByTestId('automacao-ligar')).toHaveAttribute('aria-checked', 'true'));
    expect(servidor.gravacoes).toEqual(['POST /studio/definicoes', 'POST /studio/definicoes/aut_1/publicar', 'POST /studio/definicoes/aut_1/publicar', 'POST /plataforma/automacoes/ligar']);
    // Salvar não é sair: ninguém pergunta se quer perder o que já foi guardado.
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.queryByTestId('automacao-pendente')).toBeNull();
    expect((await servidor.defs.abrir(servidor.EU, 'aut_1')).definicao).toMatchObject({ situacao: 'publicado', versao_real: 1 });
  });

  it('em branco: escolher os dados já escreve um aviso que serve; a condição vira a regra guardada', async () => {
    await abrirTela();
    const tela = await comecar(null);
    await escolherOpcao(screen.getByRole('combobox', { name: /Olhar/ }), 'Saldo do estoque por lote');
    // Com dados e sem condição, ela avisaria de tudo: a tela não deixa publicar.
    await clicar(screen.getByTestId('automacao-publicar'));
    await noDialogo(/Ok|Entendi|Fechar/i);
    expect(screen.queryByTestId('automacao-janela-publicar')).toBeNull();
    await digitar(screen.getByTestId('automacao-nome'), 'Saldo alto');
    await clicar(screen.getByTestId('automacao-condicao-mais'));
    await escolherOpcao(screen.getByRole('combobox', { name: /Campo/ }), 'Saldo');
    await escolherOpcao(screen.getByRole('combobox', { name: /Comparação/ }), 'maior que');
    await digitar(within(screen.getByTestId('automacao-condicao')).getByRole('textbox'), '10,5');
    expect(tela).toHaveTextContent('SeSaldo maior que 10,5');
    await clicar(screen.getByTestId('automacao-salvar'));
    await waitFor(() => expect(endereco()).toContain('automacao=aut_1'));
    const { rascunho, situacao } = (await servidor.defs.abrir(servidor.EU, 'aut_1')).definicao;
    expect(situacao).toBe('rascunho');
    expect(rascunho).toMatchObject({ nome: 'Saldo alto', quando: { tipo: 'horario', hora: 7 }, olhar: { fonte: 'estoque.camadas' }, se: { campo: 'quantidade', op: 'maior', valor: '10.5' }, entao: [{ tipo: 'avisar', titulo: 'Saldo alto', texto: '{produto}: {quantidade}, {validade}' }] });
  });

  it('um módulo criado no MAK Studio serve de dados, com a situação e a escolha em palavras (D-PROD-773)', async () => {
    await abrirTela();
    await comecar(null);
    await escolherOpcao(screen.getByRole('combobox', { name: /Olhar/ }), 'Saídas de madeira');
    await clicar(screen.getByTestId('automacao-condicao-mais'));
    await escolherOpcao(screen.getByRole('combobox', { name: /Campo/ }), 'Espécie');
    await escolherOpcao(within(screen.getByTestId('automacao-condicao')).getAllByRole('combobox').at(-1), 'Teca');
    await digitar(screen.getByTestId('automacao-nome'), 'Saiu teca');
    await clicar(screen.getByTestId('automacao-salvar'));
    await waitFor(() => expect(endereco()).toContain('automacao=aut_1'));
    const { rascunho } = (await servidor.defs.abrir(servidor.EU, 'aut_1')).definicao;
    expect(rascunho).toMatchObject({ olhar: { fonte: 'studio.mod_madeira', periodo: { tipo: 'ontem', campo: 'c_data' } }, se: { campo: 'c_especie_nome', op: 'igual', valor: 'Teca' }, entao: [{ texto: '{c_responsavel_nome}: {c_quantidade}, {c_data}' }] });
  });

  it('enquanto salva, nada muda; o que foi salvo é o que fica', async () => {
    await abrirTela();
    await comecar('Tarefa atrasada');
    await mudar();
    let soltar = () => {};
    segurar = (req) => (req.method === 'POST' && req.path === '/studio/definicoes' ? new Promise((r) => { soltar = r; }) : null);
    await digitar(screen.getByTestId('automacao-nome'), 'Nome um');
    await clicar(screen.getByTestId('automacao-salvar'));
    await waitFor(() => expect(screen.getByTestId('automacao-nome').closest('[inert]')).not.toBeNull());
    await digitar(screen.getByTestId('automacao-nome'), 'Nome dois');
    await act(async () => { soltar(); });
    await waitFor(() => expect(endereco()).toContain('automacao=aut_1'));
    // Salva, ela volta a se ler em palavras.
    await mudar();
    expect(screen.getByTestId('automacao-nome').closest('[inert]')).toBeNull();
    expect(screen.getByTestId('automacao-nome')).toHaveValue('Nome um');
    await digitar(screen.getByTestId('automacao-nome'), 'Nome dois');
    expect(screen.getByTestId('automacao-nome')).toHaveValue('Nome dois');
  });

  it('o lançamento que veio da conversa, com a máquina escolhida, não some ao trocar o que ela olha', () => {
    const existe = EXISTE;
    const proposta = { id: 'p1', tipo: 'propor', titulo: 'Olhar o tanque', operacao: 'manutencao.confirmar', corpo: { bem_id: 'maq-1', tipo: 'CORRETIVA', descricao: 'Olhar o tanque', data: { hoje: true } } };
    const doc = { ...documentoPronto('tarefa-atrasada'), olhar: { fonte: 'estoque.camadas' }, se: null, entao: [proposta] };
    expect(acertarAcoes(doc, existe)).toEqual([]);
    const cita = { ...proposta, corpo: { ...proposta.corpo, descricao: { texto: 'Olhar {nao_existe}' } } };
    expect(acertarAcoes({ ...doc, entao: [cita] }, existe).map((a) => a.op)).toEqual(['remover_acao', 'avisar']);
  });

  it('a internet cai depois de guardar: publicar de novo não cria duas', async () => {
    await abrirTela();
    await comecar('Tarefa atrasada');
    cair = (req) => req.method === 'POST' && req.path === '/studio/definicoes';
    await ligar();
    await noDialogo(/Ok|Entendi|Fechar/i);
    await ligar();
    await waitFor(() => expect(endereco()).toContain('automacao='));
    expect(await servidor.defs.listar(servidor.EU)).toHaveLength(1);
    expect(backend.chamadas.filter((c) => c.path === '/studio/definicoes' && c.method === 'POST')).toHaveLength(2);
  });

  it('sair com mudança pergunta; ficar mantém o que foi mexido, sair não grava', async () => {
    const id = await servidor.semear(documentoPronto('tarefa-atrasada'), { publicada: true, linha: { ativo: true } });
    await abrirTela('/makstudio?parte=automacoes&tabela=1');
    const linha = (await screen.findByText('Tarefa atrasada')).closest('tr');
    await act(async () => { fireEvent.doubleClick(linha); });
    await mudar();
    await digitar(await screen.findByTestId('automacao-nome'), 'Tarefa muito atrasada');
    await screen.findByTestId('automacao-pendente');
    await clicar(screen.getByTestId('voltar-do-aparelho'));
    await noDialogo('Cancelar');
    await waitFor(() => expect(endereco()).toContain(id));
    expect(screen.getByRole('heading', { name: 'Tarefa muito atrasada' })).toBeInTheDocument();
    await clicar(screen.getByTestId('voltar-do-aparelho'));
    await noDialogo('Sair');
    await screen.findByText('Tarefa atrasada');
    expect(servidor.gravacoes).toEqual([]);
  });
});

describe('depois de publicada', () => {
  it('versões: voltar traz o rascunho antigo, tirar de uso para, arquivar sai da lista', async () => {
    const id = await servidor.semear(documentoPronto('tarefa-atrasada'), { publicada: true, linha: { ativo: true } });
    await abrirTela(`/makstudio?parte=automacoes&automacao=${id}`);
    await mudar();
    await digitar(await screen.findByTestId('automacao-nome'), 'Outro nome');
    await publicar();
    await waitFor(() => expect(screen.queryByTestId('automacao-janela-publicar')).toBeNull());
    await clicar(screen.getByRole('tab', { name: 'Versões' }));
    const versoes = await screen.findByTestId('automacao-versoes');
    await waitFor(() => expect(versoes).toHaveTextContent('Versão 2'));
    // A última é igual ao que está na tela: não há o que comparar.
    expect(within(versoes).getAllByRole('button', { name: 'O que mudou' })[0]).toBeDisabled();
    await clicar(within(versoes).getAllByRole('button', { name: 'O que mudou' })[1]);
    expect(await screen.findByTestId('automacao-versoes-mudancas')).toHaveTextContent('Muda o nome');
    await clicar(within(screen.getByTestId('automacao-versoes-mudancas')).getByRole('button', { name: /Fechar/ }));
    await clicar(within(versoes).getAllByRole('button', { name: 'Voltar' })[1]);
    await noDialogo('Voltar');
    await screen.findByText('O rascunho tem mudanças que ainda não foram publicadas.');
    expect((await servidor.defs.abrir(servidor.EU, id)).definicao).toMatchObject({ versao_real: 2, rascunho: { nome: 'Tarefa atrasada' } });
    await clicar(screen.getByRole('button', { name: 'Tirar de uso' }));
    await noDialogo('Tirar de uso');
    await waitFor(() => expect(screen.getByTestId('automacao-situacao')).toHaveTextContent('Fora de uso'));
    await clicar(screen.getByRole('button', { name: 'Arquivar' }));
    await noDialogo('Arquivar');
    await screen.findByText('Do que você quer ser avisado?');
    expect(screen.queryByTestId('studio-meus')).toBeNull();
    expect(endereco()).toBe('?parte=automacoes');
  });

  it('histórico diz o que ela fez e por que não rodou; a chave desliga', async () => {
    const id = await servidor.semear(documentoPronto('ponto-de-reposicao'), { publicada: true, linha: { ativo: true, falhas: 1, ultimo_erro: 'a consulta demorou demais' }, rodadas: [{ em: '2026-11-16T10:00:00.000Z', resultado: 'FALHOU', erro: 'a consulta demorou demais' }, { em: '2026-11-15T10:00:00.000Z', avisos: 1, propostas: 2 }] });
    await abrirTela(`/makstudio?parte=automacoes&automacao=${id}`);
    expect(await screen.findByTestId('automacao-erro')).toHaveTextContent('A última vez não rodou: a consulta demorou demais');
    await clicar(screen.getByRole('tab', { name: 'Histórico' }));
    const historico = await screen.findByTestId('automacao-historico');
    expect(historico).toHaveTextContent('Não rodou');
    expect(historico).toHaveTextContent('1 aviso · 2 lançamentos prontos');
    await clicar(screen.getByTestId('automacao-ligar'));
    await waitFor(() => expect(screen.getByTestId('automacao-ligar')).toHaveAttribute('aria-checked', 'false'));
  });
});

describe('nada do que a pessoa montou se perde (D-PROD-778)', () => {
  const deOutraPessoa = async (id, mudanca) => {
    const { definicao } = await servidor.defs.abrir(servidor.EU, id);
    await servidor.defs.trocarRascunho(servidor.EU, { operation_id: `outra-${mudanca.nome}`, id, versao: definicao.versao, documento: { ...definicao.rascunho, ...mudanca } });
  };
  const semeada = async (o) => { const id = await servidor.semear(documentoPronto('tarefa-atrasada'), o); await abrirTela(`/makstudio?parte=automacoes&automacao=${id}`); await screen.findByTestId('automacao-detalhe'); await mudar(); return id; };
  const nome = () => screen.getByTestId('automacao-nome');
  const guardado = async (id) => (await servidor.defs.abrir(servidor.EU, id)).definicao;

  it('outra pessoa guardou antes: a recusa não apaga o montado, e dá para carregar o de agora', async () => {
    const id = await semeada();
    await digitar(nome(), 'O meu nome');
    await deOutraPessoa(id, { nome: 'O nome dela' });
    await clicar(screen.getByTestId('automacao-salvar'));
    await noDialogo(/Ok|Entendi|Fechar/i);
    const aviso = await screen.findByTestId('automacao-mudou-por-fora');
    expect(nome()).toHaveValue('O meu nome');
    expect((await guardado(id)).rascunho.nome).toBe('O nome dela');
    await clicar(within(aviso).getByRole('button', { name: 'Carregar a versão atual' }));
    await noDialogo('Carregar');
    expect(nome()).toHaveValue('O nome dela');
    expect(screen.queryByTestId('automacao-pendente')).toBeNull();
  });
  it('ou ficar com a dela: aí salvar vale', async () => {
    const id = await semeada();
    await digitar(nome(), 'O meu nome');
    await deOutraPessoa(id, { nome: 'O nome dela' });
    await act(async () => { await consultas.invalidateQueries({ queryKey: ['mak-automacoes'] }); });
    await clicar(within(await screen.findByTestId('automacao-mudou-por-fora')).getByRole('button', { name: 'Ficar com a minha' }));
    await clicar(await screen.findByTestId('automacao-salvar'));
    await waitFor(async () => expect((await guardado(id)).rascunho.nome).toBe('O meu nome'));
    await waitFor(() => expect(screen.queryByTestId('automacao-pendente')).toBeNull());
  });
  it('sem mudança dela a tela acompanha o que a conversa fez, e publicar não leva o que ela não viu', async () => {
    const id = await semeada();
    await deOutraPessoa(id, { nome: 'Pela conversa' });
    await act(async () => { await consultas.invalidateQueries({ queryKey: ['mak-automacoes'] }); });
    await waitFor(() => expect(nome()).toHaveValue('Pela conversa'));
    await deOutraPessoa(id, { nome: 'Trocada escondido' });
    await ligar();
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Alguém mudou esta automação');
    expect((await guardado(id)).situacao).toBe('rascunho');
  });
  it('a resposta de criar se perde e a pessoa muda algo: salvar de novo não cria duas', async () => {
    await abrirTela();
    await comecar('Tarefa atrasada');
    await mudar();
    cair = (req) => req.method === 'POST' && req.path === '/studio/definicoes';
    await clicar(screen.getByTestId('automacao-salvar'));
    await noDialogo(/Ok|Entendi|Fechar/i);
    await digitar(nome(), 'Outro nome');
    await clicar(screen.getByTestId('automacao-salvar'));
    await waitFor(() => expect(endereco()).toContain('automacao=aut_1'));
    expect(await servidor.defs.listar(servidor.EU)).toHaveLength(1);
    expect((await guardado('aut_1')).rascunho.nome).toBe('Outro nome');
  });
  it.each([['muitos pedidos', 429, 'RATE_LIMITED'], ['erro do servidor', 500, 'INTERNAL_ERROR']])('e se a repetição também é recusada (%s), nem assim cria duas', async (_nome, status, code) => {
    await abrirTela();
    await comecar('Tarefa atrasada');
    await mudar();
    const deCriar = (req) => req.method === 'POST' && req.path === '/studio/definicoes';
    cair = deCriar;
    await clicar(screen.getByTestId('automacao-salvar'));
    await noDialogo(/Ok|Entendi|Fechar/i);
    await digitar(nome(), 'Outro nome');
    recusar = (req) => (deCriar(req) ? { status, body: { code, message: 'x' } } : null);
    await clicar(screen.getByTestId('automacao-salvar'));
    await noDialogo(/Ok|Entendi|Fechar/i);
    await clicar(screen.getByTestId('automacao-salvar'));
    await waitFor(() => expect(endereco()).toContain('automacao=aut_1'));
    expect(await servidor.defs.listar(servidor.EU)).toHaveLength(1);
  });
  it('salvou e a releitura caiu: fica o que foi salvo, e dá para continuar e salvar de novo', async () => {
    const id = await semeada();
    await digitar(nome(), 'O meu nome');
    cair = (req) => req.method === 'GET' && req.path === `/studio/definicoes/${id}`;
    await clicar(screen.getByTestId('automacao-salvar'));
    await waitFor(async () => expect((await guardado(id)).rascunho.nome).toBe('O meu nome'));
    await waitFor(() => expect(nome().closest('[inert]')).toBeNull());
    expect(nome()).toHaveValue('O meu nome');
    expect(screen.queryByTestId('automacao-pendente')).toBeNull();
    await digitar(nome(), 'O meu nome novo');
    await clicar(screen.getByTestId('automacao-salvar'));
    await waitFor(async () => expect((await guardado(id)).rascunho.nome).toBe('O meu nome novo'));
    expect(screen.queryByTestId('automacao-mudou-por-fora')).toBeNull();
  });
  it('trocar para Deixar pronto e voltar traz o aviso como estava', async () => {
    await abrirTela();
    await comecar('Revisão de máquina vencida');
    await mudar();
    await clicar(within(screen.getByTestId('automacao-acao')).getByRole('radio', { name: 'Avisar' }));
    await digitar(screen.getByTestId('automacao-titulo'), 'Escrevi este aviso');
    await clicar(within(screen.getByTestId('automacao-acao')).getByRole('radio', { name: 'Deixar pronto' }));
    expect(screen.getByTestId('automacao-descricao').value).toMatch(/^Revisão de \{.+\}$/);
    await clicar(within(screen.getByTestId('automacao-acao')).getByRole('radio', { name: 'Avisar' }));
    expect(screen.getByTestId('automacao-titulo')).toHaveValue('Escrevi este aviso');
  });
  it('a lista não veio: a publicada não vira rascunho, e publicar espera saber se está ligada', async () => {
    const semLista = { ligada: true };
    const id = await servidor.semear(documentoPronto('tarefa-atrasada'), { publicada: true, linha: { ativo: false } });
    const original = segurar;
    segurar = async (req) => { await original?.(req); if (semLista.ligada && req.method === 'GET' && req.path === '/plataforma/automacoes') throw new TypeError('Failed to fetch'); };
    await abrirTela(`/makstudio?parte=automacoes&automacao=${id}`);
    const aviso = await screen.findByTestId('automacao-sem-lista');
    expect(screen.queryByText('Falta ligar')).toBeNull();
    await mudar();
    await digitar(nome(), 'Outro nome');
    await clicar(screen.getByTestId('automacao-publicar'));
    await noDialogo(/Ok|Entendi|Fechar/i);
    expect(screen.queryByTestId('automacao-janela-publicar')).toBeNull();
    semLista.ligada = false;
    await clicar(within(aviso).getByRole('button', { name: 'Tentar novamente' }));
    await waitFor(() => expect(screen.getByTestId('automacao-ligar')).toHaveAttribute('aria-checked', 'false'));
    await clicar(screen.getByTestId('automacao-publicar'));
    expect(within(await screen.findByTestId('automacao-janela-publicar')).getByRole('switch')).toHaveAttribute('aria-checked', 'false');
  });
  it('recusa com motivo do sistema não manda conferir a internet', async () => {
    await abrirTela();
    await comecar('Tarefa atrasada');
    const { fraseDaRecusa } = await import('@/services/makAutomacoesService');
    const { ApiError } = await import('@/apis/_core/ApiError');
    expect(fraseDaRecusa(new ApiError('API_PROVIDER_UNAVAILABLE', {}), 'Confira a internet')).toBe('Confira a internet');
    expect(fraseDaRecusa(new ApiError('ACAO_NAO_PERMITIDA', {}), 'Confira a internet')).not.toMatch(/internet/i);
  });
});

describe('do toque para a regra (D-PROD-778)', () => {
  const horario = { quando: { tipo: 'horario', hora: 7 } };
  const fato = (...fatos) => ({ quando: { tipo: 'fato', fatos } });
  const modulo = { nome: 'Cargas', modulo: 'studio', natureza: 'cadastro', data: null, datas: ['criado_em_dia', 'c_saida'], periodo_livre: true, registro: null, chave: ['registro_id'], campos: [{ id: 'criado_em_dia', nome: 'Criado em', tipo: 'data' }, { id: 'c_saida', nome: 'Saída', tipo: 'data' }, { id: 'criado_em', nome: 'Criado (hora)', tipo: 'instante' }, { id: 'c_tipo', nome: 'Tipo', tipo: 'opcao', opcoes: ['PAGAR'], opcoes_da_pessoa: true }] };
  const existe = { ...EXISTE, fontes: { ...EXISTE.fontes, 'studio.cargas': modulo } };

  it('de manhã ela olha ontem; o que vence, para a frente; no fato, hoje', () => {
    const periodo = (doc, fonte) => escolherOlhar(doc, existe, `f:${fonte}`)[0].periodo;
    expect(periodo(horario, 'patrimonio.abastecimentos')).toEqual({ tipo: 'ontem' });
    expect(periodo(horario, 'financeiro.titulos')).toEqual({ tipo: 'proximos_dias', dias: 3 });
    expect(periodo(fato('manutencao.lancada'), 'patrimonio.abastecimentos')).toEqual({ tipo: 'hoje' });
    expect(trocarGatilho({ ...fato('manutencao.lancada'), olhar: { fonte: 'patrimonio.abastecimentos', periodo: { tipo: 'hoje' } } }, existe, 'horario').at(-1)).toMatchObject({ op: 'olhar_dados', periodo: { tipo: 'ontem' } });
  });
  it('sair do registro do fato lê a mesma lista de novo, sem perder a máquina escolhida', () => {
    const doc = { ...fato('abastecimento.confirmado'), olhar: { fonte: 'patrimonio.abastecimentos', so_do_fato: true, recorte: { bem_id: 'b1' } } };
    expect(trocarGatilho(doc, existe, 'horario').find((o) => o.op === 'olhar_dados')).toEqual({ op: 'olhar_dados', fonte: 'patrimonio.abastecimentos', periodo: { tipo: 'ontem' }, recorte: { bem_id: 'b1' } });
    expect(escolherFatos(doc, existe, ['manutencao.lancada']).at(-1)).toEqual({ op: 'olhar_dados', fonte: 'patrimonio.abastecimentos', periodo: { tipo: 'hoje' }, recorte: { bem_id: 'b1' } });
  });
  it('contas que vencem em 3 dias pega o terceiro dia', () => expect(documentoPronto('contas-a-vencer').olhar.periodo).toEqual({ tipo: 'proximos_dias', dias: 4 }));
  it('o fato que desfaz, sozinho, não oferece só o que acabou de ser lançado', () => {
    expect(podeSoDoFato(fato('abastecimento.confirmado'), existe, 'patrimonio.abastecimentos')).toBe(true);
    expect(podeSoDoFato(fato('abastecimento.cancelado'), existe, 'patrimonio.abastecimentos')).toBe(false);
  });
  it('módulo criado sem data obrigatória ainda deixa escolher o período, e por qual data; o período preso dá para tirar', () => {
    const p = periodoDoOlhar({ ...horario, olhar: { fonte: 'studio.cargas' } }, existe);
    expect([p.tem, p.livre, p.datas.map((d) => d.id)]).toEqual([true, true, ['criado_em_dia', 'c_saida']]);
    const semData = { ...existe, fontes: { 'studio.cargas': { ...modulo, datas: [] } } };
    expect(periodoDoOlhar({ ...horario, olhar: { fonte: 'studio.cargas', periodo: { tipo: 'hoje', campo: 'c_saida' } } }, semData)).toMatchObject({ tem: true, livre: true });
  });
  it('data com hora só pergunta se está preenchida; data nova já nasce com Hoje', () => {
    expect(operadoresDaTela('instante')).toEqual(['nao_vazio', 'vazio']);
    expect(regraNova(camposParaEscolher(modulo.campos).find((c) => c.tipo === 'instante'))).toEqual({ campo: 'criado_em', op: 'nao_vazio' });
    expect(trocarOperador({ campo: 'c_saida', op: 'vazio' }, 'menor', 'data')).toEqual({ campo: 'c_saida', op: 'menor', valor: { hoje: true } });
  });
  it('um aviso só não fica com o código do campo no título', () => {
    const doc = { nome: 'Minha regra' };
    expect(juntarAvisos(doc, { titulo: 'Olhar {bem}' }, true)).toEqual({ juntar: true, titulo: 'Minha regra' });
    expect(juntarAvisos(doc, { titulo: 'Olhar' }, true)).toEqual({ juntar: true });
    expect(juntarAvisos(doc, { titulo: 'Olhar {bem}' }, false)).toEqual({ juntar: false });
  });
  it('a opção que a pessoa escreveu fica como ela escreveu', () => {
    expect(nomeDaOpcao('PAGAR')).toBe('A pagar');
    expect(nomeDaOpcao('PAGAR', { opcoes_da_pessoa: true })).toBe('PAGAR');
    expect(regraEmPalavras({ campo: 'c_tipo', op: 'igual', valor: 'PAGAR' }, modulo.campos)).toContain('PAGAR');
  });
  it('o número pode ser negativo onde faz sentido', async () => {
    const { default: CamposDaRegra } = await import('@/components/makAutomacoes/CamposDaRegra');
    const mudou = vi.fn();
    render(<CamposDaRegra regra={{ campo: 'saldo', op: 'menor', valor: '' }} campos={[{ id: 'saldo', nome: 'Saldo', tipo: 'decimal', casas: 2 }]} onChange={mudou} />);
    await digitar(screen.getByTestId('automacao-valor'), '-1.500,5');
    expect(mudou).toHaveBeenLastCalledWith({ campo: 'saldo', op: 'menor', valor: '-1500.5' });
  });
});

describe('os casos que a simulação achou (D-PROD-853)', () => {
  it('aparecem quando o aviso ao lado não os mostra', async () => {
    const { casosDaSimulacao } = await import('@/components/makAutomacoes/PainelDaAutomacao');
    const agora = { total: 5, exemplos: ['Estoque baixo:\nDiesel: 40 L', 'Milho: 0 kg', 'Milho: 0 kg'], aviso: null };
    const avisa = (juntar) => ({ entao: [{ tipo: 'avisar', juntar }] });
    expect(casosDaSimulacao({ agora }, { entao: [{ tipo: 'propor' }] })).toEqual(['Estoque baixo: · Diesel: 40 L', 'Milho: 0 kg']);
    const comAviso = { agora: { ...agora, aviso: { titulo: 'x', texto: 'y' } } };
    expect(casosDaSimulacao(comAviso, avisa(true))).toEqual([]);
    expect(casosDaSimulacao(comAviso, avisa(false))).toHaveLength(2);
    expect(casosDaSimulacao({ agora: null }, avisa(false))).toEqual([]);
  });
});

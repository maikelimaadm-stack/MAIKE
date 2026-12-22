/**
 * D-PROD-159, lançamento único da D-PROD-760 — tela Abastecimentos montada de verdade (página, motor Base1, service,
 * API, porta, fila de envio e nativeHttpClient reais) sobre o backend falso `abastecimentosFakeCore` (códigos/field/
 * reason reais, decimais como texto, idempotência por `operation_id`). Mocks só da borda: sessão e o cache do Mapa.
 *
 *  FE1 estados: sem empresa (nada lido), carregando, sem `ver`, sem fuso, vazio, erro;
 *  FE2 lista: filtros com a query EXATA de A1, "Carregar mais" (cursor), detalhe, totais por unidade;
 *  FE3 formulário: a ordem dos campos, uma escolha puxa a outra (máquina → atividade → setor, área e responsável;
 *      combustível → depósito), setor antes de área, leitura só em contador, validação no campo;
 *  FE4 gravar: corpo EXATO (sem tanque), um envio por vez, sem janela de revisão, o que é invalidado, a recusa no campo;
 *  FE5 perguntas: medidor quebrado, leitura muito acima, abastecimento parecido;
 *  FE6 corrigir no próprio registro: ✓ e ✕ da barra, só o que mudou, mesma chave ao repetir;
 *  consumo L/h, kg/h e "unidades misturadas".
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, waitFor, within, act, cleanup } from '@testing-library/react';
import { erroServidor, escolherOpcao, rotulosDasOpcoes } from './fixtures/gestaoBackendFake.js';
import { acrescentarProduto, semearAbastecimento } from './fixtures/abastecimentosFakeCore.js';
import { abrirNovo, chamadasDe, digitar, escolher, escolherNoSeletor, montar, permissaoCom, preencherTrator, prepararAmbiente, salvar, seletor } from './fixtures/abastecimentosTela.jsx';

const sessao = vi.hoisted(() => ({ permissao: /** @type {any} */ (null), clienteId: 'cli-1', pendente: false }));

vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: sessao.clienteId, user: { id: 'u1' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({
  ...(await importOriginal()),
  getCurrentUser: vi.fn(async () => ({ login: 'operador', cliente_id: sessao.clienteId })),
  carregarPermissaoEfetiva: vi.fn(() => (sessao.pendente ? new Promise(() => {}) : Promise.resolve(sessao.permissao))),
}));
vi.mock('@/services/mapaCacheService', async (importOriginal) => ({
  ...(await importOriginal()),
  refreshMapaCacheEntry: vi.fn(async () => []),
}));

let amb;

beforeEach(async () => {
  sessao.permissao = permissaoCom({ novo: true });
  sessao.pendente = false;
  amb = await prepararAmbiente(vi);
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const listagens = () => chamadasDe(amb.backend, 'GET', '/patrimonio-abastecimentos');
const confirmacoes = () => chamadasDe(amb.backend, 'POST', '/patrimonio-abastecimentos');
const correcoes = () => amb.backend.chamadas.filter((c) => c.method === 'PATCH' && c.path.startsWith('/patrimonio-abastecimentos/'));
const esperar = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

const semearTrator = (extra = {}) =>
  semearAbastecimento(amb.estado, {
    bem_id: 'b1', tanque_id: 'tq1', produto_id: 'p1', local_estoque_id: 'l1',
    data_operacional: '2026-06-10', quantidade: '10', medidor_leitura: '1530.5', tanque_cheio: false, ...extra,
  });
/** Produto em KG aceito pelo tanque do trator (500 kg no local l1). */
const aceitarKgNoTrator = () => acrescentarProduto(amb.estado, 'p6', 'Diesel pesado (kg)', { unidade: 'KG', lote: '500.0000', custo: '4.0000', tanques: [['b1', 'tq1']] });

describe('D-PROD-771: o abastecimento tocado na janela Vínculos', () => {
  it('abre na consulta dele, achado pelo número', async () => {
    const a = await semearTrator();
    const { pedirRegistro, registroPedido } = await import('@/lib/vinculos/vinculosBus');
    const { destinoDoVinculo } = await import('@/lib/vinculos/textosDosVinculos');
    const { tela, ...registro } = destinoDoVinculo({ tipo_registro: 'AbastecimentoBem', id: a.id, numero: a.numero, titulo: 'TRATOR 01' }, null);
    expect(tela).toBe('Abastecimentos');
    expect(registro.busca).toBe(String(a.numero));
    pedirRegistro(registro);
    await montar();
    await waitFor(() => expect(amb.backend.chamadas.some((c) => c.method === 'GET' && c.path === `/patrimonio-abastecimentos/${a.id}`)).toBe(true));
    expect(registroPedido(['AbastecimentoBem'])).toBeNull();
  });
});

describe('FE1 — estados da tela', () => {
  it('sem empresa real: aviso e nada é lido (nem Novo; o botão "Fatores kg/L" não existe mais)', async () => {
    window.localStorage.setItem('empresa_selecionada_id', 'cli-1');
    await montar();
    expect(await screen.findByTestId('abastecimento-sem-empresa')).toHaveTextContent('Selecione uma fazenda para ver e lançar abastecimentos.');
    await esperar();
    expect(amb.backend.chamadas.filter((c) => c.path.startsWith('/patrimonio-'))).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Novo abastecimento' })).toBeNull();
    expect(screen.queryByTestId('abastecimento-fatores')).toBeNull();
  });

  it('permissão ainda carregando: aviso próprio e nenhuma listagem', async () => {
    sessao.pendente = true;
    await montar();
    expect(await screen.findByTestId('abastecimento-carregando')).toBeTruthy();
    await esperar();
    expect(listagens()).toEqual([]);
  });

  it('sem a linha pat-abastecimentos (negado por padrão): sem lista, sem Novo', async () => {
    sessao.permissao = { user_email: 'operador', modulos_permitidos: ['patrimonio'], permissoes_telas: [{ tela_id: 'pat-bens-patrimoniais', visualizar: true, novo: true, salvar: true, editar: true, inativar: true }] };
    await montar();
    expect(await screen.findByTestId('abastecimento-sem-permissao')).toHaveTextContent('Você não tem permissão para ver os abastecimentos desta fazenda.');
    await esperar();
    expect(listagens()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Novo abastecimento' })).toBeNull();
    expect(screen.queryByTestId('abastecimento-fatores')).toBeNull();
  });

  it('só visualizar: lista, mas sem Novo', async () => {
    sessao.permissao = permissaoCom({});
    await semearTrator();
    await montar();
    expect(await screen.findByTestId('abastecimento-bem-ab-1')).toHaveTextContent('TP-02 — Trator TP-02');
    expect(screen.queryByRole('button', { name: 'Novo abastecimento' })).toBeNull();
  });

  it('fazenda sem fuso: aviso e Novo indisponível', async () => {
    amb.estado.fuso = null;
    await montar();
    expect(await screen.findByTestId('abastecimento-sem-fuso')).toHaveTextContent('Configure o fuso horário da fazenda (Empresa → Fuso horário) antes de lançar abastecimentos.');
    expect(screen.queryByRole('button', { name: 'Novo abastecimento' })).toBeNull();
  });

  it('lista vazia com aviso; erro de lista com "Tentar novamente" que relê', async () => {
    await montar();
    expect(await screen.findByTestId('abastecimento-lista-vazia')).toHaveTextContent('Nenhum abastecimento encontrado com estes filtros.');
    cleanup();
    amb.falhar = (req) => (req.method === 'GET' && req.path === '/patrimonio-abastecimentos' ? erroServidor(500, 'INTERNAL_ERROR') : null);
    await montar();
    const tentar = await screen.findByRole('button', { name: 'Tentar novamente' });
    amb.falhar = null;
    await semearTrator();
    fireEvent.click(tentar);
    expect(await screen.findByTestId('abastecimento-bem-ab-1')).toBeTruthy();
  });
});

describe('FE2 — lista, filtros e detalhe', () => {
  it('filtros mandam a query EXATA de A1 e "Carregar mais" segue o cursor', async () => {
    await semearTrator({ data_operacional: '2026-06-05', medidor_leitura: '1525.0' });
    await semearTrator({ data_operacional: '2026-06-08', medidor_leitura: '1530.0' });
    await semearTrator({ data_operacional: '2026-06-10', medidor_leitura: '1535.0' });
    amb.estado.paginaLista = 2;
    await montar();
    await screen.findByTestId('abastecimento-bem-ab-3');
    expect(screen.queryByTestId('abastecimento-bem-ab-1')).toBeNull();
    expect(listagens()[0].query).toEqual({ empresa_id: 'emp-1', limit: expect.any(String) });
    const [carregarMais] = await screen.findAllByLabelText('Carregar mais registros');
    await act(async () => fireEvent.click(carregarMais));
    expect(await screen.findByTestId('abastecimento-bem-ab-1')).toBeTruthy();
    expect(listagens().at(-1).query.cursor).toBe('2');

    amb.estado.paginaLista = null;
    const filtros = screen.getByTestId('abastecimento-filtros');
    await escolherNoSeletor(filtros, 'abastecimento-filtro-bem', /Trator TP-02/);
    fireEvent.change(within(filtros).getByTestId('abastecimento-filtro-de'), { target: { value: '2026-06-06' } });
    fireEvent.change(within(filtros).getByTestId('abastecimento-filtro-ate'), { target: { value: '2026-06-30' } });
    await escolherOpcao(screen.getByRole('combobox', { name: 'Filtrar por situação' }), 'Confirmados');
    await waitFor(() =>
      expect(listagens().at(-1).query).toEqual({ empresa_id: 'emp-1', bem_id: 'b1', status: 'CONFIRMADO', data_de: '2026-06-06', data_ate: '2026-06-30', limit: expect.any(String) }),
    );
    await waitFor(() => expect(screen.queryByTestId('abastecimento-bem-ab-1')).toBeNull());
    expect(screen.getByTestId('abastecimento-bem-ab-2')).toBeTruthy();
    // Período invertido: a tela avisa e não pede a lista ao servidor.
    const antes = listagens().length;
    fireEvent.change(within(screen.getByTestId('abastecimento-filtros')).getByTestId('abastecimento-filtro-de'), { target: { value: '2026-07-10' } });
    expect(await screen.findByTestId('abastecimento-periodo-invertido')).toBeTruthy();
    await esperar();
    expect(listagens().length).toBe(antes);
  });

  it('abre o DETALHE com empresa_id: quantidade + unidade, custo FIFO por L, lotes, movimento e leitura; sem tipo nem fator', async () => {
    await semearTrator({ quantidade: '80', medidor_leitura: '1550.5', tanque_cheio: true });
    await montar();
    fireEvent.doubleClick(await screen.findByTestId('abastecimento-bem-ab-1'));
    const consulta = await screen.findByTestId('abastecimento-consulta');
    expect(chamadasDe(amb.backend, 'GET', '/patrimonio-abastecimentos/ab-1')[0].query).toEqual({ empresa_id: 'emp-1' });
    expect(within(consulta).getByTestId('consulta-quantidade')).toHaveTextContent('80,0000 L');
    // 50 L × 5,20 + 30 L × 5,50 = 425,00 → 5,3125 por litro.
    expect(within(consulta).getByTestId('consulta-custo').textContent).toMatch(/R\$\s425,00 \(R\$\s5,3125\/L\)/);
    const fatias = within(consulta).getByTestId('consulta-fatias');
    expect(within(fatias).getAllByRole('row')).toHaveLength(3);
    expect(within(fatias).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Ordem', 'Lote de', 'Quantidade (L)', 'Custo/L', 'Valor']);
    expect(within(consulta).getByTestId('consulta-movimento')).toHaveTextContent(/Saída de estoque nº 41/);
    expect(within(consulta).getByTestId('consulta-movimento').textContent).toMatch(/80,0000 L × R\$\s5,3125\/L = R\$\s425,00/);
    for (const id of ['consulta-tipo', 'consulta-fator', 'consulta-kg', 'consulta-litros']) expect(within(consulta).queryByTestId(id)).toBeNull();
    expect(consulta).not.toHaveTextContent(/kg\/L|Tipo de combustível|Fator/);
    expect(within(consulta).getByTestId('consulta-leitura')).toHaveTextContent('1.550,5 h');
    expect(within(consulta).getByTestId('abastecimento-consumo')).toHaveTextContent('Dados insuficientes');
    expect(within(consulta).getByTestId('abastecimento-consumo')).toHaveTextContent('não há abastecimento anterior com tanque cheio.');
    // Sem a ação `cancelar`: o botão não existe.
    expect(within(consulta).queryByTestId('abastecimento-cancelar')).toBeNull();
  });

  it('totais da lista sem float e POR UNIDADE: 0,1 L + 0,2 L = 0,3000 L; os quilos à parte (nunca se somam com litros)', async () => {
    aceitarKgNoTrator();
    await semearTrator({ quantidade: '0.1', medidor_leitura: '1525.0' });
    await semearTrator({ quantidade: '0.2', medidor_leitura: '1526.0' });
    await semearTrator({ produto_id: 'p6', quantidade: '45.5', medidor_leitura: '1527.0' });
    await montar();
    expect(await screen.findByTestId('abastecimento-totais')).toHaveTextContent('Confirmados na lista: 3 · 0,3000 L · 45,5000 kg');
    // A coluna Quantidade mostra o número com a unidade de CADA abastecimento.
    expect(screen.getByTestId('abastecimento-bem-ab-3').closest('tr')).toHaveTextContent('45,5000 kg');
    expect(screen.getByTestId('abastecimento-bem-ab-1').closest('tr')).toHaveTextContent('0,1000 L');
    expect(0.1 + 0.2).not.toBe(0.3);
  });
});

/** Responde às perguntas da tela e guarda os títulos. @param {(p: any) => boolean | Promise<boolean>} responder */
const comPerguntas = async (responder) => {
  const { registrarHostDeAvisos } = await import('@/lib/maikeConfirmar');
  const titulos = [];
  registrarHostDeAvisos(async (p) => {
    titulos.push(p.titulo);
    return responder(p);
  });
  return titulos;
};
const texto = (form, rotulo) => seletor(form, rotulo).textContent;

describe('FE3 — formulário (D-PROD-760)', () => {
  it('a ordem dos campos: data, responsável, máquina, atividade, setor, área; depois combustível, saiu de, litros, tanque, observação', async () => {
    await montar();
    const form = await abrirNovo();
    const rotulos = [...form.querySelectorAll('.mg-field__label')].map((l) => l.textContent.replace(/\s*\*$/, '').trim());
    expect(rotulos).toEqual(['Data', 'Responsável', 'Máquina', 'Atividade', 'Setor', 'Área', 'Combustível', 'Saiu de', 'Litros (L)', 'Completou o tanque', 'Observação']);
    expect(within(form).getByRole('switch', { name: 'Completou o tanque' })).toBeTruthy();
    // Tudo veio num pedido só, sem as leituras por etapa do formulário antigo.
    expect(chamadasDe(amb.backend, 'GET', '/patrimonio-abastecimentos-opcoes/formulario')).toHaveLength(1);
    for (const rota of ['tanques', 'produtos-do-bem', 'locais']) expect(chamadasDe(amb.backend, 'GET', `/patrimonio-abastecimentos-opcoes/${rota}`)).toEqual([]);
  });

  it('a máquina com uma atividade aberta traz a atividade, o setor, a área e o responsável; a última leitura aparece embaixo do horímetro', async () => {
    await montar();
    const form = await abrirNovo();
    expect(within(form).queryByTestId('lancamento-leitura')).toBeNull();
    await escolher(form, 'Máquina', /TP-02/);
    expect(texto(form, 'Atividade')).toMatch(/ROÇADA · PASTO 12 A/i);
    expect(texto(form, 'Setor')).toMatch(/RETIRO NORTE/i);
    expect(texto(form, 'Área')).toMatch(/PASTO 12 A/i);
    expect(texto(form, 'Responsável')).toMatch(/ANA LIMA/i);
    // O lugar é o da atividade: fica travado.
    expect(seletor(form, 'Setor')).toBeDisabled();
    expect(seletor(form, 'Área')).toBeDisabled();
    expect(await within(form).findByText('Última leitura: 1.520,5 h em 01/06/2026')).toBeTruthy();
    // Outra máquina, sem atividade: o lugar que veio da atividade sai com ela.
    await escolher(form, 'Máquina', /UT-04/);
    expect(texto(form, 'Setor')).not.toMatch(/RETIRO/i);
    expect(within(form).getByText('Odômetro (km)')).toBeTruthy();
  });

  it('sem atividade: primeiro o setor, depois só as áreas dele; trocar o setor limpa a área; nenhum dos dois é obrigatório', async () => {
    await montar();
    const form = await abrirNovo();
    expect(seletor(form, 'Área')).toBeDisabled();
    await escolher(form, 'Setor', /RETIRO NORTE/i);
    expect(await rotulosDasOpcoes(seletor(form, 'Área'))).toEqual([expect.stringMatching(/PASTO 12 A/i), expect.stringMatching(/PASTO 02 C/i)]);
    await escolher(form, 'Área', /PASTO 02 C/i);
    await escolher(form, 'Setor', /RETIRO SUL/i);
    expect(texto(form, 'Área')).not.toMatch(/PASTO/i);
    await salvar(form);
    expect(within(form).queryByText(/Escolha o setor\.|Escolha a área/)).toBeNull();
  });

  it('o depósito é só o do combustível: único já vem escolhido (mesmo com saldo zero); em dois, a pessoa escolhe; combustível em quilos pede quilos', async () => {
    amb.estado.lotes.push({ id: 'lote-Z', produto: 'p2', local: 'l1', dia: '2026-06-02', disponivel: '0.0000', custo: '6.0000' });
    acrescentarProduto(amb.estado, 'p6', 'Diesel pesado', { unidade: 'KG' });
    await montar();
    const form = await abrirNovo();
    await escolher(form, 'Combustível', /Diesel S10 granel/i);
    expect(texto(form, 'Saiu de')).toMatch(/Tanque diesel sede/i);
    await escolher(form, 'Combustível', /Gasolina/i);
    expect(await rotulosDasOpcoes(seletor(form, 'Saiu de'))).toHaveLength(2);
    await escolher(form, 'Combustível', /Diesel pesado/i);
    expect(within(form).getByText('Quilos (kg)')).toBeTruthy();
  });

  it('o que falta aparece no campo e nada é enviado', async () => {
    await montar();
    const form = await abrirNovo();
    await salvar(form);
    for (const frase of ['Escolha quem abasteceu.', 'Escolha a máquina ou veículo.', 'Escolha o combustível.', 'Informe a quantidade abastecida.']) expect(await within(form).findByText(frase)).toBeTruthy();
    await preencherTrator(form, { quantidade: '0', leitura: '1.400' });
    await salvar(form);
    expect(await within(form).findByText('Informe uma quantidade maior que zero.')).toBeTruthy();
    expect(within(form).getByText('Menor que a última leitura (1.520,5 h em 01/06/2026).')).toBeTruthy();
    expect(within(form).queryByText('Escolha quem abasteceu.')).toBeNull();
    expect(confirmacoes()).toEqual([]);
  });
});

describe('FE4 — gravar (D-PROD-760)', () => {
  it('grava direto, sem janela de revisão: corpo EXATO sem tanque, um envio só, abre a consulta e invalida estoque, Mapa e bem', async () => {
    const { refreshMapaCacheEntry } = await import('@/services/mapaCacheService');
    let soltar;
    amb.estado.atraso = new Promise((r) => {
      soltar = r;
    });
    const qc = await montar();
    qc.setQueryData(['bens-patrimoniais', 'detalhe', 'emp-1', 'b1'], { id: 'b1', versao: 4 });
    qc.setQueryData(['saldo-deposito', 'emp-1'], []);
    const form = await abrirNovo();
    await preencherTrator(form);
    await salvar(form);
    await salvar(form);
    await act(async () => {
      soltar();
      amb.estado.atraso = null;
    });
    const consulta = await screen.findByTestId('abastecimento-consulta');
    expect(confirmacoes()).toHaveLength(1);
    expect(confirmacoes()[0].body).toEqual({
      empresa_id: 'emp-1', bem_id: 'b1', produto_id: 'p1', local_estoque_id: 'l1', data_operacional: amb.estado.hoje, quantidade: '80', medidor_leitura: '1550.5',
      tanque_cheio: true, observacao: null, maquina_servico_id: 'ms1', responsavel_id: 'f1', setor_id: 's1', area_id: 'a1', operation_id: expect.any(String),
    });
    expect(chamadasDe(amb.backend, 'POST', '/patrimonio-abastecimentos-previa')).toEqual([]);
    expect(await screen.findByText('Nº 1: 80,0000 L.')).toBeTruthy();
    expect(within(consulta).getByTestId('consulta-responsavel')).toHaveTextContent('ANA LIMA');
    expect(within(consulta).getByTestId('consulta-atividade')).toHaveTextContent('ROÇADA');
    expect(within(consulta).getByTestId('consulta-lugar')).toHaveTextContent('RETIRO NORTE · PASTO 12 A');
    expect(refreshMapaCacheEntry).toHaveBeenCalledWith('estoqueLotes', 'emp-1', { force: true });
    expect(qc.getQueryState(['bens-patrimoniais', 'detalhe', 'emp-1', 'b1']).isInvalidated).toBe(true);
    expect(qc.getQueryState(['saldo-deposito', 'emp-1']).isInvalidated).toBe(true);
    // 80 L pelos lotes, do mais antigo: 50 do A + 30 do B.
    expect(amb.estado.lotes.filter((l) => l.produto === 'p1').map((l) => l.disponivel)).toEqual(['0.0000', '70.0000']);
  });

  it('máquina sem medidor e sem tanque cadastrado: não pede leitura e grava sem tanque; quantidade em pt-BR (0,1 → "0.1")', async () => {
    amb.estado.tanques.b3 = [];
    await montar();
    const form = await abrirNovo();
    await escolher(form, 'Máquina', /GR-01/);
    await escolher(form, 'Responsável', /BRUNO/i);
    await escolher(form, 'Combustível', /Diesel S10 granel/i);
    expect(within(form).queryByTestId('lancamento-leitura')).toBeNull();
    digitar(form, 'lancamento-quantidade', '0,1');
    await salvar(form);
    const consulta = await screen.findByTestId('abastecimento-consulta');
    expect(confirmacoes()[0].body).toMatchObject({ bem_id: 'b3', responsavel_id: 'f2', quantidade: '0.1', medidor_leitura: null, maquina_servico_id: null, setor_id: null, area_id: null });
    // O que o registro não tem não vira linha com traço.
    for (const rotulo of ['Tanque', 'Referência externa', 'Centro de custo']) expect(within(consulta).queryByText(rotulo)).toBeNull();
  });

  it('a recusa do servidor aparece no campo, o que foi digitado fica e nada é gravado', async () => {
    await montar();
    const form = await abrirNovo();
    await preencherTrator(form, { quantidade: '160' });
    await salvar(form);
    expect(await within(form).findByText(/Saldo insuficiente/)).toBeTruthy();
    expect(within(form).getByTestId('lancamento-quantidade')).toHaveValue('160');
    expect(amb.estado.abastecimentos).toEqual([]);
    // Corrigida, grava com um código novo.
    digitar(form, 'lancamento-quantidade', '100');
    await salvar(form);
    await screen.findByTestId('abastecimento-consulta');
    expect(amb.estado.abastecimentos).toHaveLength(1);
  });
});

describe('FE5 — o que pede certeza vira pergunta (D-PROD-760)', () => {
  it('sem a leitura: pergunta se o medidor está quebrado; "Voltar" marca o campo; confirmando, grava com sem_leitura', async () => {
    let resposta = false;
    const titulos = await comPerguntas(() => resposta);
    await montar();
    const form = await abrirNovo();
    await preencherTrator(form, { leitura: null });
    await salvar(form);
    expect(titulos).toEqual(['Gravar sem a leitura?']);
    expect(await within(form).findByText('Informe a leitura do medidor.')).toBeTruthy();
    expect(confirmacoes()).toEqual([]);
    resposta = true;
    await salvar(form);
    await screen.findByTestId('abastecimento-consulta');
    expect(confirmacoes()[0].body).toMatchObject({ medidor_leitura: null, sem_leitura: true });
  });

  it('leitura muito acima e abastecimento parecido: cada confirmação volta com a marca dela, e só uma vez grava', async () => {
    await semearTrator({ data_operacional: amb.estado.hoje, quantidade: '80', medidor_leitura: '1530.5' });
    amb.estado.saltoAcimaDe = '100';
    amb.estado.lotes.find((l) => l.id === 'lote-B').disponivel = '500.0000';
    amb.estado.produtos.find((p) => p.id === 'p1').estoque_atual = '500.0000';
    const titulos = await comPerguntas(() => true);
    await montar();
    const form = await abrirNovo();
    await preencherTrator(form, { leitura: '2.000' });
    await salvar(form);
    await waitFor(() => expect(amb.estado.abastecimentos).toHaveLength(2));
    expect(titulos).toEqual(['Leitura muito acima da última', 'Já há um abastecimento parecido']);
    expect(confirmacoes().map((c) => [c.body.confirmar_salto, c.body.confirmar_repetido])).toEqual([[undefined, undefined], [true, undefined], [true, true]]);
  });

  it('dizer que não: nada é gravado e o formulário fica como estava', async () => {
    amb.estado.saltoAcimaDe = '100';
    await comPerguntas(() => false);
    await montar();
    const form = await abrirNovo();
    await preencherTrator(form, { leitura: '2.000' });
    await salvar(form);
    expect(amb.estado.abastecimentos).toEqual([]);
    expect(within(form).getByTestId('lancamento-leitura')).toHaveValue('2.000');
  });
});

describe('FE6 — corrigir no próprio registro (D-PROD-760)', () => {
  const abrirCorrecao = async () => {
    sessao.permissao = permissaoCom({ novo: true, cancelar: true });
    await semearAbastecimento(amb.estado, {
      bem_id: 'b1', produto_id: 'p1', local_estoque_id: 'l1', data_operacional: '2026-06-10', quantidade: '80', medidor_leitura: '1550.5', responsavel_id: 'f1', maquina_servico_id: 'ms1', setor_id: 's1', area_id: 'a1',
    });
    await montar();
    fireEvent.doubleClick(await screen.findByTestId('abastecimento-bem-ab-1'));
    fireEvent.click(await screen.findByRole('button', { name: 'Corrigir abastecimento' }));
    return screen.findByTestId('lancamento-abastecimento');
  };

  it('manda só o que mudou, com a versão; o registro é o mesmo e o saldo acompanha', async () => {
    const form = await abrirCorrecao();
    expect(within(form).getByTestId('lancamento-quantidade')).toHaveValue('80');
    digitar(form, 'lancamento-quantidade', '85');
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'Salvar' })[0]));
    await waitFor(() => expect(screen.getByTestId('consulta-quantidade')).toHaveTextContent('85,0000 L'));
    expect(correcoes().map((c) => [c.path, c.body])).toEqual([['/patrimonio-abastecimentos/ab-1', { empresa_id: 'emp-1', versao: 1, quantidade: '85', operation_id: expect.stringMatching(/^corrigir-/) }]]);
    expect(amb.estado.abastecimentos).toHaveLength(1);
    expect(amb.estado.lotes.filter((l) => l.produto === 'p1').map((l) => l.disponivel)).toEqual(['0.0000', '65.0000']);
  });

  it('o ✕ da barra volta à consulta sem gravar; sem mudar nada, o ✓ não manda nada', async () => {
    const form = await abrirCorrecao();
    await salvar(form);
    expect(await screen.findByText('O abastecimento continua como estava.')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Corrigir abastecimento' }));
    digitar(await screen.findByTestId('lancamento-abastecimento'), 'lancamento-quantidade', '99');
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'Cancelar' })[0]));
    expect(await screen.findByTestId('consulta-quantidade')).toHaveTextContent('80,0000 L');
    expect(correcoes()).toEqual([]);
  });

  it('sem resposta: repetir a mesma correção usa a MESMA chave (não corrige duas vezes)', async () => {
    const form = await abrirCorrecao();
    digitar(form, 'lancamento-quantidade', '85');
    amb.estado.proxima = 'gravar-e-perder';
    await salvar(form);
    await salvar(form);
    await waitFor(() => expect(screen.getByTestId('consulta-quantidade')).toHaveTextContent('85,0000 L'));
    expect(correcoes()).toHaveLength(2);
    expect(correcoes()[1].body).toEqual(correcoes()[0].body);
    expect(amb.estado.abastecimentos[0].versao).toBe(2);
  });

  it('sem a ação cancelar não há "Corrigir"; o registro antigo do posto externo também não se corrige', async () => {
    await semearTrator();
    await montar();
    fireEvent.doubleClick(await screen.findByTestId('abastecimento-bem-ab-1'));
    await screen.findByTestId('abastecimento-consulta');
    expect(screen.queryByRole('button', { name: 'Corrigir abastecimento' })).toBeNull();
    cleanup();
    sessao.permissao = permissaoCom({ novo: true, cancelar: true });
    await semearAbastecimento(amb.estado, { bem_id: 'b1', tanque_id: 'tq1', produto_id: 'p1', origem: 'EXTERNO', custo_total: '100', data_operacional: '2026-06-11', quantidade: '10', medidor_leitura: '1560.5' });
    await montar();
    fireEvent.doubleClick(await screen.findByTestId('abastecimento-bem-ab-2'));
    const consulta = await screen.findByTestId('abastecimento-consulta');
    expect(within(consulta).getByTestId('consulta-origem')).toHaveTextContent('Posto externo');
    expect(screen.queryByRole('button', { name: 'Corrigir abastecimento' })).toBeNull();
  });
});

describe('Consumo do bem (D-PROD-162, P-03: métrica pela unidade do Produto)', () => {
  it('horímetro TP-02 em L: 3º abastecimento 5 L/h; 1º e 2º com "dados insuficientes"; painel com metodologia', async () => {
    amb.estado.lotes.find((l) => l.id === 'lote-B').disponivel = '500.0000';
    amb.estado.produtos.find((p) => p.id === 'p1').estoque_atual = '550.0000';
    await semearTrator({ data_operacional: '2026-06-05', medidor_leitura: '1530.5', quantidade: '100', tanque_cheio: true });
    await semearTrator({ data_operacional: '2026-06-08', medidor_leitura: '1540.5', quantidade: '40', tanque_cheio: false });
    await semearTrator({ data_operacional: '2026-06-10', medidor_leitura: '1550.5', quantidade: '60', tanque_cheio: true });
    await montar();
    fireEvent.doubleClick(await screen.findByTestId('abastecimento-bem-ab-3'));
    const consulta = await screen.findByTestId('abastecimento-consulta');
    expect(within(consulta).getByTestId('abastecimento-consumo')).toHaveTextContent('Consumo: 5 L/h');
    expect(within(consulta).getByTestId('abastecimento-consumo')).toHaveTextContent('100,0000 L em 20 h desde o tanque cheio anterior.');
    fireEvent.click(within(consulta).getByTestId('abastecimento-ver-consumo-bem'));
    const painel = await screen.findByTestId('painel-consumo-bem');
    const linhas = await within(painel).findAllByRole('row');
    expect(linhas.map((l) => l.textContent)).toEqual([
      expect.stringMatching(/Tanque.*Quantidade/),
      expect.stringMatching(/10\/06\/2026.*20 h.*100,0000 L.*5 L\/h/),
      expect.stringMatching(/05\/06\/2026.*dados insuficientes/),
    ]);
    expect(within(painel).getByTestId('consumo-metodologia')).toHaveTextContent('Método do tanque cheio');
  });

  it('Produto em KG: kg/h no horímetro; intervalo com L e kg misturados → "dados insuficientes" (nunca soma litro com quilo)', async () => {
    aceitarKgNoTrator();
    await semearTrator({ produto_id: 'p6', data_operacional: '2026-06-05', medidor_leitura: '1530.5', quantidade: '100', tanque_cheio: true });
    await semearTrator({ produto_id: 'p6', data_operacional: '2026-06-10', medidor_leitura: '1550.5', quantidade: '60', tanque_cheio: true });
    await semearTrator({ data_operacional: '2026-06-11', medidor_leitura: '1555.5', quantidade: '10', tanque_cheio: false });
    await semearTrator({ produto_id: 'p6', data_operacional: '2026-06-12', medidor_leitura: '1560.5', quantidade: '20', tanque_cheio: true });
    await montar();
    fireEvent.doubleClick(await screen.findByTestId('abastecimento-bem-ab-2'));
    let consulta = await screen.findByTestId('abastecimento-consulta');
    expect(within(consulta).getByTestId('consulta-quantidade')).toHaveTextContent('60,0000 kg');
    expect(within(consulta).getByTestId('abastecimento-consumo')).toHaveTextContent('Consumo: 3 kg/h');
    expect(within(consulta).getByTestId('abastecimento-consumo')).toHaveTextContent('60,0000 kg em 20 h desde o tanque cheio anterior.');
    fireEvent.click(within(consulta).getByTestId('abastecimento-ver-consumo-bem'));
    const painel = await screen.findByTestId('painel-consumo-bem');
    const linhas = await within(painel).findAllByRole('row');
    expect(linhas.map((l) => l.textContent)).toEqual([
      expect.stringMatching(/Tanque.*Quantidade/),
      expect.stringMatching(/12\/06\/2026.*10 h.*dados insuficientes/),
      expect.stringMatching(/10\/06\/2026.*20 h.*60,0000 kg.*3 kg\/h/),
      expect.stringMatching(/05\/06\/2026.*dados insuficientes/),
    ]);
    fireEvent.click(within(painel).getByRole('button', { name: 'Fechar' }));
    await waitFor(() => expect(screen.queryByTestId('painel-consumo-bem')).toBeNull());
    cleanup();
    await montar();
    fireEvent.doubleClick(await screen.findByTestId('abastecimento-bem-ab-4'));
    consulta = await screen.findByTestId('abastecimento-consulta');
    expect(within(consulta).getByTestId('abastecimento-consumo')).toHaveTextContent('Dados insuficientes');
    expect(within(consulta).getByTestId('abastecimento-consumo')).toHaveTextContent('o intervalo tem abastecimentos em litros e em quilos, que não se somam');
  });

  it('bem sem medidor: consumo não se aplica', async () => {
    await semearAbastecimento(amb.estado, { bem_id: 'b3', tanque_id: 'tq3', produto_id: 'p1', local_estoque_id: 'l1', data_operacional: '2026-06-10', quantidade: '10', tanque_cheio: true });
    await montar();
    fireEvent.doubleClick(await screen.findByTestId('abastecimento-bem-ab-1'));
    const consulta = await screen.findByTestId('abastecimento-consulta');
    expect(within(consulta).getByTestId('abastecimento-consumo')).toHaveTextContent('Consumo não se aplica');
    fireEvent.click(within(consulta).getByTestId('abastecimento-ver-consumo-bem'));
    expect(await screen.findByTestId('consumo-nao-aplica')).toHaveTextContent('Consumo não se aplica a este medidor.');
  });
});

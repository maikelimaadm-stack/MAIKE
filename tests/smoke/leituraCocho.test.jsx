/**
 * D-PROD-205 — Leitura de cocho e farol do cocho.
 *
 *  - domínio puro: VAZIO → vermelho, ADEQUADO → verde, CHEIO → azul; sem leitura
 *    ou com mais de 2 dias → cinza "Sem leitura recente" (hoje, ontem e anteontem
 *    valem); a última leitura é a do dia mais recente (empate: a registrada
 *    depois); avisos de estrutura vêm da última leitura, mesmo vencida (o "Acesso ruim" saiu
 *    na fatia 5b);
 *  - formulário (D-PROD-441): data padrão = hoje da fazenda e não depois dele; a sobra (kg)
 *    obrigatória com a dica do esperado; o que o cocho precisa; motivo só fora da tolerância;
 *    escore e estrutura pela conta, sem acesso; grava no cache do mapa;
 *  - porta: o POST leva só os campos que o servidor aceita (o replay offline traz mais); sem
 *    acesso desde a fatia 5b, salvo a leitura antiga que sai da fila como foi guardada;
 *  - detalhe do cocho: botão "Leitura" com `lancar_suplementacao`, seção "Leitura do
 *    cocho" com o farol, os avisos e as últimas leituras, e excluir com confirmação.
 *    D-PROD-220 (desenho v12): cada leitura é uma linha — a data à esquerda, a
 *    observação embaixo dela e "ESCORE · ESTRUTURA" à direita (o acesso saiu na fatia 5b).
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { farolDoCocho, leiturasDoPonto, ultimaLeituraDoPonto, avisosDaLeitura, descreverFarol } from '@/domain/suplementacao/leituraCocho';
import { corpoDaLeitura, corpoDaLeituraDaFila } from '@/apis/leituras-cocho/leituraCochoNativePort';

const EMP = 'emp-1';
const dados = vi.hoisted(() => ({ cache: {}, empresas: [] }));
const servico = vi.hoisted(() => ({ registrar: vi.fn(), excluir: vi.fn() }));
const avisos = vi.hoisted(() => ({ warning: vi.fn(), success: vi.fn(), error: vi.fn(), confirmar: vi.fn() }));

vi.mock('@/hooks/useEmpresaSelecionadaId', () => ({ useEmpresaSelecionadaId: () => 'emp-1' }));
vi.mock('@/services/mapaCacheService', () => ({
  getMapaCachedData: vi.fn(async (chave) => dados.cache[chave] || []),
  refreshMapaCacheEntry: vi.fn(async (chave) => dados.cache[chave] || []),
  updateMapaCachedData: vi.fn(async (chave, _e, fn) => {
    dados.cache[chave] = fn(dados.cache[chave] || []);
    return dados.cache[chave];
  }),
}));
vi.mock('@/services/estoqueMapaService', () => ({ listarTodosProdutos: vi.fn(async () => []) }));
vi.mock('@/services/empresaService', () => ({ listEmpresas: vi.fn(async () => dados.empresas) }));
vi.mock('@/services/leituraCochoService', () => ({
  registrarLeituraCocho: (...a) => servico.registrar(...a),
  excluirLeituraCocho: (...a) => servico.excluir(...a),
}));
vi.mock('@/lib/maikeNotify', () => ({
  notifyWarning: (...a) => avisos.warning(...a),
  notifySuccess: (...a) => avisos.success(...a),
  notifyError: (...a) => avisos.error(...a),
  notifyInfo: vi.fn(),
}));
vi.mock('@/lib/maikeConfirmar', () => ({ confirmarExclusao: (...a) => avisos.confirmar(...a), confirmar: vi.fn(), avisar: vi.fn() }));
vi.mock('@/components/suplementacao/FormularioLancamentoSuplementacao', () => ({ default: () => null }));
vi.mock('@/components/suplementacao/HistoricoSuplementacaoPonto', () => ({ default: () => null }));
vi.mock('@/components/mapa/DetalhesDepositoSuplementacao', () => ({ default: () => null }));

const L = (id, data_leitura, escore, extra = {}) => ({
  id, empresa_id: EMP, ponto_suplementacao_id: 'c1', data_leitura, escore, estrutura: 'BOA',
  created_date: `${data_leitura}T12:00:00.000Z`, registrado_por_nome: 'JOÃO', ...extra,
});

describe('D-PROD-205 — farol do cocho (puro)', () => {
  const HOJE = '2026-11-12';
  it('as três cores pela última leitura; sem leitura, cinza', () => {
    expect(farolDoCocho({ leituras: [L('a', HOJE, 'VAZIO')], pontoId: 'c1', hoje: HOJE })).toMatchObject({ cor: 'vermelho', rotulo: 'Cocho vazio', idadeDias: 0, vencida: false });
    expect(farolDoCocho({ leituras: [L('a', HOJE, 'ADEQUADO')], pontoId: 'c1', hoje: HOJE })).toMatchObject({ cor: 'verde', rotulo: 'Cocho adequado' });
    expect(farolDoCocho({ leituras: [L('a', HOJE, 'CHEIO')], pontoId: 'c1', hoje: HOJE })).toMatchObject({ cor: 'azul', rotulo: 'Cocho cheio', hex: '#2563eb' });
    expect(farolDoCocho({ leituras: [], pontoId: 'c1', hoje: HOJE })).toMatchObject({ cor: 'cinza', rotulo: 'Sem leitura recente', leitura: null });
    expect(farolDoCocho({ leituras: [L('a', HOJE, 'CHEIO', { ponto_suplementacao_id: 'outro' })], pontoId: 'c1', hoje: HOJE }).cor, 'leitura de outro cocho não conta').toBe('cinza');
  });

  it('vence depois de 2 dias: anteontem ainda vale, 3 dias atrás é cinza; diasValidade ajustável', () => {
    expect(farolDoCocho({ leituras: [L('a', '2026-11-10', 'VAZIO')], pontoId: 'c1', hoje: HOJE })).toMatchObject({ cor: 'vermelho', idadeDias: 2 });
    expect(farolDoCocho({ leituras: [L('a', '2026-11-09', 'VAZIO')], pontoId: 'c1', hoje: HOJE })).toMatchObject({ cor: 'cinza', idadeDias: 3, vencida: true });
    expect(farolDoCocho({ leituras: [L('a', '2026-11-09', 'VAZIO')], pontoId: 'c1', hoje: HOJE, diasValidade: 3 }).cor).toBe('vermelho');
    expect(farolDoCocho({ leituras: [L('a', HOJE, 'VAZIO')], pontoId: 'c1', hoje: null }).cor, 'sem hoje, sem farol').toBe('cinza');
  });

  it('a última é a do dia mais recente; no mesmo dia, a registrada depois', () => {
    const lista = [L('a', '2026-11-11', 'CHEIO'), L('b', HOJE, 'VAZIO', { created_date: '2026-11-12T08:00:00.000Z' }), L('c', HOJE, 'ADEQUADO', { created_date: '2026-11-12T17:00:00.000Z' })];
    expect(ultimaLeituraDoPonto(lista, 'c1').id).toBe('c');
    expect(leiturasDoPonto(lista, 'c1').map((l) => l.id)).toEqual(['c', 'b', 'a']);
  });

  it('avisos de estrutura vêm da última leitura, mesmo vencida; o texto do marcador junta tudo; o acesso não gera aviso (fatia 5b)', () => {
    // Fatia 5b: uma leitura antiga ainda guardada no aparelho com acesso RUIM não dá mais o aviso "Acesso ruim".
    expect(avisosDaLeitura(L('a', HOJE, 'VAZIO', { acesso: 'RUIM', estrutura: 'QUEBRADA' })).map((a) => a.texto)).toEqual(['Estrutura quebrada']);
    expect(avisosDaLeitura(L('a', HOJE, 'VAZIO', { acesso: 'RUIM' }))).toEqual([]);
    expect(avisosDaLeitura(L('a', HOJE, 'VAZIO', { estrutura: 'REPARO' })).map((a) => a.texto)).toEqual(['Estrutura precisa de reparo']);
    const vencida = farolDoCocho({ leituras: [L('a', '2026-11-01', 'CHEIO', { estrutura: 'REPARO' })], pontoId: 'c1', hoje: HOJE });
    expect(vencida.cor).toBe('cinza');
    expect(vencida.avisos.map((a) => a.tipo)).toEqual(['estrutura']);
    expect(descreverFarol(vencida)).toBe('Leitura: Sem leitura recente · Estrutura precisa de reparo');
  });

  it('a porta envia só os campos da leitura (o replay offline acrescenta created_date, updated_date…); sem acesso (fatia 5b)', () => {
    expect(corpoDaLeitura({ empresa_id: EMP, ponto_suplementacao_id: 'c1', data_leitura: HOJE, escore: 'VAZIO', acesso: 'BOM', estrutura: 'BOA', observacoes: null, created_date: 'x', updated_date: 'y', _isOffline: true, cliente_id: 'z' }))
      .toEqual({ empresa_id: EMP, ponto_suplementacao_id: 'c1', data_leitura: HOJE, escore: 'VAZIO', estrutura: 'BOA', observacoes: null });
  });

  it('fatia 5b: a leitura que sai da fila do aparelho leva o acesso só se foi guardada com ele (versão antiga do app)', () => {
    const base = { empresa_id: EMP, ponto_suplementacao_id: 'c1', data_leitura: HOJE, escore: 'VAZIO', estrutura: 'BOA', observacoes: null };
    expect(corpoDaLeituraDaFila({ ...base, acesso: 'RUIM', created_date: 'x', _isOffline: true })).toEqual({ ...base, acesso: 'RUIM' });
    expect(corpoDaLeituraDaFila({ ...base, created_date: 'x' })).toEqual(base);
    expect(corpoDaLeituraDaFila({ ...base, acesso: null })).toEqual(base);
  });

  it('D-PROD-437: a porta envia também a sobra estimada/esperada, o desvio, o motivo e o que o cocho precisa', () => {
    const novos = { sobra_estimada_kg: 8, sobra_esperada_kg: 10, desvio_percentual: -20, motivo_desvio: 'MAIS_ANIMAIS', cocho_precisa: 'CONSERTAR' };
    expect(corpoDaLeitura({ empresa_id: EMP, ponto_suplementacao_id: 'c1', data_leitura: HOJE, escore: 'VAZIO', ...novos, created_date: 'x', _isOffline: true }))
      .toEqual({ empresa_id: EMP, ponto_suplementacao_id: 'c1', data_leitura: HOJE, escore: 'VAZIO', ...novos });
  });
});

const PONTO = { id: 'c1', empresa_id: EMP, nome_ponto: 'COCHO c1', categoria_ponto: 'COCHO', status: 'Ativo', area_vinculada_id: 'a1', area_vinculada_ids: ['a1'] };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-12T15:00:00.000Z'));
  servico.registrar.mockReset();
  servico.excluir.mockReset();
  for (const f of Object.values(avisos)) f.mockReset();
  dados.empresas = [{ id: EMP, nome: 'FAZENDA', fuso_horario: 'America/Sao_Paulo' }];
  dados.cache = { areas: [{ id: 'a1', empresa_id: EMP, nome: 'PASTO 1' }], pontosSuplementacao: [PONTO], eventosSuplementacao: [], leiturasCocho: [] };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('D-PROD-205 / D-PROD-441 — formulário de leitura', () => {
  const montar = async (onSaved = vi.fn(), hoje = '2026-11-12') => {
    const { default: FormularioLeituraCocho } = await import('@/components/suplementacao/FormularioLeituraCocho');
    render(<FormularioLeituraCocho ponto={PONTO} hoje={hoje} onCancel={vi.fn()} onSaved={onSaved} />);
    await act(async () => {});
    return onSaved;
  };
  const enviar = async () => {
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Registrar Leitura' }));
    });
  };
  const sobra = async (valor) => {
    await act(async () => { fireEvent.change(screen.getByLabelText(/Como está a sobra/), { target: { value: valor } }); });
  };
  const escolherMotivo = async (nome) => {
    await act(async () => { fireEvent.click(screen.getByLabelText(/Motivo da diferença/)); });
    await act(async () => { fireEvent.click(screen.getByRole('option', { name: nome })); });
  };
  const ultimoCorpo = () => servico.registrar.mock.calls.at(-1)[0];
  // Ciclo aberto (L1): base 462 kg em 09/11, um grupo de ritmo 62,8 kg/dia; 12/11 = dia 3 → esperado 273,6.
  const EVENTO_ABERTO = {
    id: 'ev-1', empresa_id: EMP, ponto_suplementacao_id: 'c1', data_lancamento: '2026-11-09', quantidade_total_kg: 462, sobra_kg: 0,
    consumo_esperado_pv_kg: 62.8, ritmo_trechos: [{ de: '2026-11-09', ritmo_kg_dia: 62.8 }],
    saldo_ponto: { dia: '2026-11-09', kg: 462, origem: 'abastecimento' }, created_date: '2026-11-09T10:00:00.000Z',
  };
  const devolveComId = () => servico.registrar.mockImplementation(async (corpo) => ({ leitura: { ...corpo, id: 'l-1', registrado_por_nome: 'JOÃO' }, aguardandoEnvio: false }));

  it('a tela pede data, sobra (obrigatória), o que o cocho precisa (Nada já marcado) e observação — sem escore, acesso e estrutura', async () => {
    await montar();
    expect(screen.getByLabelText(/Data da Leitura/)).toHaveValue('12/11/2026'); // calendário Base1 (D-PROD-448)
    for (const n of ['Nada', 'Limpar', 'Consertar']) expect(screen.getByRole('radio', { name: n })).toHaveAttribute('aria-checked', n === 'Nada' ? 'true' : 'false');
    for (const n of ['Vazio', 'Adequado', 'Cheio', 'Bom', 'Ruim', 'Boa']) expect(screen.queryByRole('radio', { name: n })).toBeNull();
    expect(screen.queryByText(/Motivo da diferença/)).toBeNull();
    await enviar();
    expect(servico.registrar).not.toHaveBeenCalled();
    expect(avisos.warning).toHaveBeenCalledWith('Atenção', 'Informe a sobra no cocho (kg).');
    await sobra('abc');
    await enviar();
    expect(avisos.warning).toHaveBeenLastCalledWith('Atenção', 'A sobra precisa ser um número maior ou igual a zero.');
    expect(servico.registrar).not.toHaveBeenCalled();
  });

  it('data depois de hoje não vale (o calendário tem max = hoje; a tela confere de novo no envio)', async () => {
    await montar();
    await sobra('10');
    const campo = screen.getByLabelText(/Data da Leitura/);
    expect(campo).toHaveAttribute('data-max', '2026-11-12');
    // D-PROD-448: o calendário Base1 não aceita o dia depois do limite — volta a hoje ao sair do campo.
    fireEvent.change(campo, { target: { value: '13112026' } });
    fireEvent.blur(campo);
    expect(campo).toHaveValue('12/11/2026');
  });

  it('sem ciclo aberto: salva só a sobra (sem esperado nem motivo), escore pela sobra, estrutura pelo que o cocho precisa, sem acesso; grava no cache e avisa', async () => {
    devolveComId();
    const onSaved = await montar();
    expect(screen.queryByTestId('leitura-esperado')).toBeNull();
    await sobra('12,5');
    fireEvent.click(screen.getByRole('radio', { name: 'Limpar' }));
    fireEvent.change(screen.getByLabelText(/Observação/), { target: { value: '  cocho sujo  ' } });
    expect(screen.queryByTestId('leitura-da-para')).toBeNull();
    await enviar();
    expect(servico.registrar).toHaveBeenCalledWith({
      empresa_id: EMP, ponto_suplementacao_id: 'c1', data_leitura: '2026-11-12', escore: 'ADEQUADO', estrutura: 'BOA', observacoes: 'cocho sujo',
      sobra_estimada_kg: 12.5, sobra_esperada_kg: null, desvio_percentual: null, motivo_desvio: null, cocho_precisa: 'LIMPAR',
    }, { rotulo: expect.stringMatching(/^Leitura · /) });
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ id: 'l-1' })));
    expect(dados.cache.leiturasCocho.map((l) => l.id)).toEqual(['l-1']);
    expect(avisos.success).toHaveBeenCalledWith('Leitura registrada');
  });

  it('sem ciclo aberto, sobra 0 → escore VAZIO; Consertar → estrutura REPARO', async () => {
    devolveComId();
    await montar();
    await sobra('0');
    fireEvent.click(screen.getByRole('radio', { name: 'Consertar' }));
    await enviar();
    expect(ultimoCorpo()).toMatchObject({ escore: 'VAZIO', estrutura: 'REPARO', cocho_precisa: 'CONSERTAR', sobra_estimada_kg: 0 });
    expect(ultimoCorpo()).not.toHaveProperty('acesso');
  });

  it('L1 dentro (250): dica "esperado ~273,6 kg", sem motivo, dá para 3 dias; grava o esperado e o desvio, escore ADEQUADO', async () => {
    dados.cache.eventosSuplementacao = [EVENTO_ABERTO];
    devolveComId();
    await montar();
    expect(screen.getByTestId('leitura-esperado')).toHaveTextContent('esperado ~273,6 kg');
    await sobra('250');
    expect(screen.queryByText(/Motivo da diferença/)).toBeNull();
    expect(screen.getByTestId('leitura-da-para')).toHaveTextContent('Dá para 3 dias · volte até 15/11');
    await enviar();
    expect(ultimoCorpo()).toMatchObject({
      escore: 'ADEQUADO', estrutura: 'BOA', sobra_estimada_kg: 250, sobra_esperada_kg: 273.6, desvio_percentual: -5.108, motivo_desvio: null, cocho_precisa: 'NADA',
    });
  });

  it('L1 menos (150): motivo obrigatório da lista de "menos sal"; dá para 2 dias; com Pasto fraco envia', async () => {
    dados.cache.eventosSuplementacao = [EVENTO_ABERTO];
    devolveComId();
    await montar();
    await sobra('150');
    expect(screen.getByText(/Motivo da diferença/)).toBeTruthy();
    expect(screen.getByTestId('leitura-da-para')).toHaveTextContent('Dá para 2 dias · volte até 14/11');
    await enviar();
    expect(servico.registrar).not.toHaveBeenCalled();
    expect(avisos.warning).toHaveBeenCalledWith('Atenção', 'Escolha o motivo da diferença.');
    await act(async () => { fireEvent.click(screen.getByLabelText(/Motivo da diferença/)); });
    expect(screen.getAllByRole('option').map((o) => o.textContent).filter(Boolean)).toEqual(expect.arrayContaining(['Mais animais', 'Pasto fraco', 'Chuva/perda', 'Outro']));
    expect(screen.queryByRole('option', { name: 'Pasto bom' })).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole('option', { name: 'Pasto fraco' })); });
    await enviar();
    expect(ultimoCorpo()).toMatchObject({ escore: 'ADEQUADO', sobra_estimada_kg: 150, sobra_esperada_kg: 273.6, desvio_percentual: -26.753, motivo_desvio: 'PASTO_FRACO' });
  });

  it('L1 mais (400): motivo da lista de "mais sal" e escore CHEIO; o motivo escolhido do outro lado não vale', async () => {
    dados.cache.eventosSuplementacao = [EVENTO_ABERTO];
    devolveComId();
    await montar();
    await sobra('150');
    await escolherMotivo('Pasto fraco');
    await sobra('400');
    await enviar();
    expect(servico.registrar).not.toHaveBeenCalled();
    expect(avisos.warning).toHaveBeenCalledWith('Atenção', 'Escolha o motivo da diferença.');
    await escolherMotivo('Água longe');
    await enviar();
    expect(ultimoCorpo()).toMatchObject({ escore: 'CHEIO', sobra_estimada_kg: 400, motivo_desvio: 'AGUA_LONGE' });
  });

  it('L2: a leitura de 150 no dia 3 (fora, ainda não refletida no evento em cache) vira o ponto: no dia 5 o esperado é 24,4', async () => {
    dados.cache.eventosSuplementacao = [EVENTO_ABERTO];
    dados.cache.leiturasCocho = [L('aguardando:op-9', '2026-11-12', 'ADEQUADO', { sobra_estimada_kg: 150, desvio_percentual: -26.753, motivo_desvio: 'PASTO_FRACO', _aguardandoEnvio: true })];
    await montar(vi.fn(), '2026-11-14');
    expect(screen.getByTestId('leitura-esperado')).toHaveTextContent('esperado ~24,4 kg');
    cleanup();
    // Leitura DENTRO não muda o ponto: a conta segue da base (462 − 5 × 62,8 = 148).
    dados.cache.leiturasCocho = [L('l-8', '2026-11-12', 'ADEQUADO', { sobra_estimada_kg: 250, desvio_percentual: -5.108 })];
    await montar(vi.fn(), '2026-11-14');
    expect(screen.getByTestId('leitura-esperado')).toHaveTextContent('esperado ~148,0 kg');
  });

  it('a leitura do mesmo dia do abastecimento não vira ponto (a regra do servidor): a conta segue da base', async () => {
    dados.cache.eventosSuplementacao = [EVENTO_ABERTO];
    dados.cache.leiturasCocho = [L('l-7', '2026-11-09', 'VAZIO', { sobra_estimada_kg: 20, desvio_percentual: -90 })];
    await montar();
    expect(screen.getByTestId('leitura-esperado')).toHaveTextContent('esperado ~273,6 kg');
  });

  it('D-PROD-296 sem internet: a leitura fica no aparelho ("aguardando envio"), entra no cache e nenhum aviso de "sem conexão"', async () => {
    servico.registrar.mockImplementation(async (corpo) => ({ leitura: { ...corpo, id: 'aguardando:op-1', _aguardandoEnvio: true, _operationId: 'op-1' }, aguardandoEnvio: true }));
    await montar();
    await sobra('30');
    await enviar();
    await waitFor(() => expect(avisos.success).toHaveBeenCalledWith('Leitura registrada'));
    expect(dados.cache.leiturasCocho.map((l) => l.id)).toEqual(['aguardando:op-1']);
  });
});

describe('D-PROD-205 — detalhe do cocho', () => {
  const renderizar = async (permissions = {}) => {
    const { default: DetalhesPontoSuplementacao } = await import('@/components/mapa/DetalhesPontoSuplementacao');
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <DetalhesPontoSuplementacao ponto={PONTO} permissions={permissions} onClose={() => {}} />
      </QueryClientProvider>,
    );
    await screen.findByRole('region', { name: 'Leitura do cocho' });
    await act(async () => {});
  };
  const secao = () => screen.getByRole('region', { name: 'Leitura do cocho' });

  it('botão "Leitura" só com lancar_suplementacao; sem leitura, farol cinza', async () => {
    await renderizar({ lancar_suplementacao: false });
    expect(screen.queryByRole('button', { name: 'Leitura' })).toBeNull();
    expect(within(secao()).getByTestId('farol-cocho')).toHaveAttribute('data-cor', 'cinza');
    expect(within(secao()).getByText('Nenhuma leitura registrada.')).toBeTruthy();
    cleanup();
    await renderizar({});
    expect(screen.getByRole('button', { name: 'Leitura' })).toBeTruthy();
  });

  it('mostra o farol da última leitura, quem leu, os avisos e as últimas leituras; excluir pede confirmação', async () => {
    dados.cache.leiturasCocho = [
      L('l-1', '2026-11-11', 'CHEIO'),
      // Fatia 5b: a leitura antiga guardada no aparelho ainda pode ter `acesso`; a tela não o mostra mais.
      L('l-2', '2026-11-12', 'VAZIO', { acesso: 'RUIM', estrutura: 'QUEBRADA', observacoes: 'cocho virado' }),
    ];
    await renderizar({});
    await waitFor(() => expect(within(secao()).getByTestId('farol-cocho')).toHaveAttribute('data-cor', 'vermelho'));
    expect(within(secao()).getByText('Cocho vazio')).toBeTruthy();
    expect(within(secao()).getByText(/JOÃO/)).toBeTruthy();
    // v13: a situação é o título, a etiqueta leva data · quem leu e escore · estrutura vão em grade (sem faixas repetidas).
    const linhaFarol = within(secao()).getByTestId('farol-cocho').closest('.mk-dp-linha');
    expect(linhaFarol.querySelector('.mk-dp-linha__sub')).toBeNull();
    expect(linhaFarol.querySelector('.mk-dp-linha__val')?.textContent).toBe('12/11/2026 · JOÃO');
    const grade = within(secao()).getByTestId('leitura-cocho-grade');
    expect([...grade.querySelectorAll('.mk-dp-cel')].map((c) => `${c.querySelector('dt')?.textContent}=${c.querySelector('dd')?.textContent}`))
      .toEqual(['Escore=Vazio', 'Estrutura=Quebrada']);
    expect(within(secao()).queryAllByTestId('aviso-leitura-cocho')).toHaveLength(0);
    expect(within(secao()).queryByRole('list')).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole('tab', { name: 'Histórico' })); });
    const itens = within(screen.getByRole('list', { name: 'Últimas leituras' })).getAllByRole('listitem');
    expect(itens).toHaveLength(2);
    // A mais recente primeiro: data, escore · estrutura e a observação.
    expect(within(itens[0]).getByText('12/11/2026')).toBeTruthy();
    expect(within(itens[0]).getByText('VAZIO · QUEBRADA')).toBeTruthy();
    expect(within(itens[0]).getByText('cocho virado')).toBeTruthy();
    expect(within(itens[1]).getByText('11/11/2026')).toBeTruthy();
    expect(within(itens[1]).getByText('CHEIO · BOA')).toBeTruthy();

    avisos.confirmar.mockResolvedValueOnce(false);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Excluir a leitura de 12/11/2026' }));
    });
    expect(servico.excluir).not.toHaveBeenCalled();

    avisos.confirmar.mockResolvedValueOnce(true);
    servico.excluir.mockResolvedValueOnce(undefined);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Excluir a leitura de 12/11/2026' }));
    });
    expect(servico.excluir).toHaveBeenCalledWith(expect.objectContaining({ id: 'l-2' }));
    // O farol fica na aba Detalhes: volta a ela e confere a nova última leitura (11/11, CHEIO).
    await act(async () => { fireEvent.click(screen.getByRole('tab', { name: 'Detalhes' })); });
    await waitFor(() => expect(within(secao()).getByTestId('farol-cocho')).toHaveAttribute('data-cor', 'azul'));
  });

  it('D-PROD-441 e fatia 5b: nenhuma leitura mostra o acesso, nem a nova (com a sobra em kg) nem a antiga guardada com ele', async () => {
    dados.cache.leiturasCocho = [
      L('l-1', '2026-11-11', 'CHEIO', { acesso: 'RUIM' }),
      L('l-2', '2026-11-12', 'ADEQUADO', { estrutura: 'REPARO', sobra_estimada_kg: 250, desvio_percentual: -5.108, cocho_precisa: 'CONSERTAR' }),
    ];
    await renderizar({});
    await waitFor(() => expect(within(secao()).getByTestId('farol-cocho')).toHaveAttribute('data-cor', 'verde'));
    const grade = within(secao()).getByTestId('leitura-cocho-grade');
    expect([...grade.querySelectorAll('.mk-dp-cel')].map((c) => `${c.querySelector('dt')?.textContent}=${c.querySelector('dd')?.textContent}`))
      .toEqual(['Escore=Adequado', 'Estrutura=Precisa de reparo']);
    await act(async () => { fireEvent.click(screen.getByRole('tab', { name: 'Histórico' })); });
    const itens = within(screen.getByRole('list', { name: 'Últimas leituras' })).getAllByRole('listitem');
    expect(within(itens[0]).getByText('ADEQUADO · REPARO')).toBeTruthy();
    expect(within(itens[0]).getByText('Adequado · estrutura precisa de reparo')).toBeTruthy();
    expect(within(itens[1]).getByText('CHEIO · BOA')).toBeTruthy();
    expect(within(itens[1]).queryByText(/RUIM|acesso/i)).toBeNull();
  });

  it('sem lancar_suplementacao não há "Excluir" nas leituras', async () => {
    dados.cache.leiturasCocho = [L('l-1', '2026-11-12', 'ADEQUADO')];
    await renderizar({ lancar_suplementacao: false });
    await waitFor(() => expect(within(secao()).getByTestId('farol-cocho')).toHaveAttribute('data-cor', 'verde'));
    expect(within(secao()).queryByRole('button', { name: /Excluir/ })).toBeNull();
  });
});

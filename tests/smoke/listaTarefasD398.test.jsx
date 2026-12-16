/**
 * D-PROD-398 (Fatia 3, frente C) — a lista de tarefas e o formulário.
 *
 * Lista (ResumoTarefasMapa):
 *  LT-01 abas Pendentes · Andamento (com as pausadas, selo "Pausada") · Concluídas · Todas, cada uma com o número
 *  LT-02 busca pelo título e pela descrição (sem ligar para acento)
 *  LT-03 "Minhas tarefas" / "Todas" (`ehMinhaTarefa`); sem a conta de quem usa, a escolha não aparece
 *  LT-04 selo ATRASADA que conta a hora do prazo; prazo com hora
 *  LT-05 número de comentários e de anexos só quando há; "aguardando envio" continua
 *  LT-06 a aba e o filtro ficam guardados no aparelho; sem o armazenamento a lista funciona igual
 * Formulário (FormularioTarefaMapa):
 *  FT-01 hora do prazo só com data → `hora_prevista`; tirar a data tira a hora
 *  FT-02 vários responsáveis (nomes com ✕) → `responsaveis_ids`, e `responsavel_id` = o primeiro
 *  FT-03 editar carrega `responsaveis` e `hora_prevista`; o status não vai
 *  FT-04 tarefa antiga sem a lista: a edição não mexe nos responsáveis se a pessoa não mexer
 *  FT-05 ida e volta do mapa (marcar o ponto) leva os responsáveis e a hora
 * Painel (TarefasMapaPanel):
 *  PT-01 a tarefa nova nasce Pendente; a edição não manda status
 *
 * Os módulos de regras e de permissões da tarefa (frente A) entram aqui com mock, seguindo o contrato.
 */
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/lib/tarefas/regrasDaTarefa', () => {
  const STATUS_TAREFA = { PENDENTE: 'Pendente', EM_ANDAMENTO: 'Em Andamento', PAUSADA: 'Pausada', CONCLUIDA: 'Concluída', CANCELADA: 'Cancelada' };
  const normalizarStatus = (s) => {
    const t = String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[_\s]+/g, ' ').trim();
    return { pendente: 'Pendente', 'em andamento': 'Em Andamento', pausada: 'Pausada', concluida: 'Concluída', cancelada: 'Cancelada' }[t] || s;
  };
  const prazoMs = (t) => {
    const dia = String(t?.data_prevista || '').slice(0, 10);
    if (!dia) return null;
    return Date.parse(`${dia}T${t?.hora_prevista ? `${t.hora_prevista}:00` : '23:59:59'}-03:00`);
  };
  return {
    STATUS_TAREFA,
    normalizarStatus,
    estaAtrasada: (t, agoraMs) => {
      const s = normalizarStatus(t?.status);
      if (s === 'Concluída' || s === 'Cancelada') return false;
      const p = prazoMs(t);
      return p != null && agoraMs > p;
    },
    textoDoPrazo: (t) => {
      const m = String(t?.data_prevista || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (!m) return '';
      return t?.hora_prevista ? `${m[3]}/${m[2]} às ${t.hora_prevista}` : `${m[3]}/${m[2]}`;
    },
  };
});
const acesso = vi.hoisted(() => ({ valor: { usuarioId: 'u-1', nomeUsuario: 'MAIKE', gerencia: true, podeCriar: true, podeExcluir: true } }));
vi.mock('@/lib/tarefas/permissoesDaTarefa', () => ({
  useAcessoATarefas: () => acesso.valor,
  ehMinhaTarefa: (t, id) => Boolean(id) && ((t?.responsaveis || []).some((r) => r.usuario_id === id) || t?.responsavel_id === id),
  podeAgirNaTarefa: () => true,
}));

const servidor = vi.hoisted(() => ({ criar: vi.fn(), atualizar: vi.fn() }));
vi.mock('@/services/tarefasMapaService', () => ({
  listarTarefasDaEmpresa: vi.fn(async () => []),
  criarTarefa: (...a) => servidor.criar(...a),
  atualizarTarefa: (...a) => servidor.atualizar(...a),
  enviarAnexo: vi.fn(),
  listarTodosTipos: vi.fn(async () => []),
  listarUsuarios: vi.fn(async () => [
    { id: 'u-1', email: 'maike', nome: 'Maike', responsavel_elegivel: true },
    { id: 'u-2', email: 'joao', nome: 'João', responsavel_elegivel: true },
    { id: 'u-3', email: 'pedro', nome: 'Pedro', responsavel_elegivel: true },
  ]),
  listarPermissoes: vi.fn(async () => []),
}));
vi.mock('@/services/sessionService', () => ({ getCurrentUser: vi.fn(async () => ({ id: 'u-1', nome: 'MAIKE' })) }));
vi.mock('@/hooks/useEmpresaSelecionadaId', () => ({ useEmpresaSelecionadaId: () => 'emp-1' }));
vi.mock('@/hooks/useSetorAreas', () => ({
  default: () => ({
    setores: [{ id: 's-1', nome: 'SETOR 1' }],
    areas: [{ id: 'a-3', nome: 'PASTO 3', setor_id: 's-1', setor_nome: 'SETOR 1' }],
    getAreasBySetor: () => [{ id: 'a-3', nome: 'PASTO 3', setor_id: 's-1', setor_nome: 'SETOR 1' }],
  }),
}));
vi.mock('@/hooks/useFotosGuardadasDaTarefa', () => ({ default: () => [] }));
vi.mock('@/services/fotosDeTarefaAguardandoService', () => ({
  guardarFotosDaTarefa: vi.fn(async () => 0),
  excluirFotoGuardada: vi.fn(),
  enviarOuSepararFotos: vi.fn(async () => ({ urls: [], paraGuardar: [] })),
  avisoDeFotosQueNaoCouberam: () => null,
  EVENTO_TAREFA_COM_FOTOS_ENVIADAS: 'maike:tarefa-com-fotos-enviadas',
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));

// O jsdom não tem `scrollIntoView` (o formulário rola até o campo que falta).
Element.prototype.scrollIntoView = vi.fn();

const { default: ResumoTarefasMapa, CHAVE_PREFERENCIA_LISTA } = await import('@/components/tarefas/ResumoTarefasMapa');
const { default: FormularioTarefaMapa, normalizeTaskPriority } = await import('@/components/mapa/FormularioTarefaMapa');
const { default: TarefasMapaPanel } = await import('@/components/mapa/TarefasMapaPanel');

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  acesso.valor = { usuarioId: 'u-1', nomeUsuario: 'MAIKE', gerencia: true, podeCriar: true, podeExcluir: true };
});

// 26/11/2026 às 15:00 em Brasília.
const AGORA = Date.parse('2026-11-26T15:00:00-03:00');
const TAREFAS = [
  { id: 'p1', titulo: 'Limpar bebedouro', descricao: 'Tirar o lodo do cocho de água', status: 'Pendente', prioridade: 'Média', area_nome: 'PASTO 1', data_prevista: '2026-11-26', hora_prevista: '14:00', responsaveis: [{ usuario_id: 'u-2', nome: 'JOÃO' }], qtd_comentarios: 2, qtd_anexos: 0 },
  { id: 'p2', titulo: 'Arrumar cerca', status: 'Pendente', prioridade: 'Alta', area_nome: 'PASTO 3', data_prevista: '2026-11-26', responsaveis: [{ usuario_id: 'u-1', nome: 'MAIKE' }, { usuario_id: 'u-2', nome: 'JOÃO' }], qtd_anexos: 3 },
  { id: 'a1', titulo: 'Trocar bóia', status: 'Em Andamento', prioridade: 'Baixa', area_nome: 'PASTO 2', responsavel_id: 'u-1', responsavel: 'MAIKE' },
  { id: 'a2', titulo: 'Roçada', status: 'Pausada', prioridade: 'Média', area_nome: 'PASTO 7' },
  { id: 'c1', titulo: 'Vacinar', status: 'Concluída', prioridade: 'Alta', data_conclusao: '2026-11-20' },
  { id: 'c2', titulo: 'Comprar sal', status: 'Cancelada', prioridade: 'Média' },
];

const montarLista = (props = {}) => {
  const onAbrir = vi.fn();
  render(<ResumoTarefasMapa tarefas={TAREFAS} agora={AGORA} usuarioId="u-1" prioridadeDe={normalizeTaskPriority} onAbrir={onAbrir} onNova={() => {}} {...props} />);
  return { onAbrir };
};
const nomes = () => {
  const lista = screen.queryByRole('list');
  return lista ? within(lista).getAllByRole('listitem').map((li) => li.querySelector('.mk-dp-item__nome')?.textContent) : [];
};
const item = (nome) => within(screen.getByRole('list')).getAllByRole('listitem').find((li) => li.querySelector('.mk-dp-item__nome')?.textContent === nome);
const aba = (nome) => screen.getByRole('tab', { name: nome });

describe('LT — lista de tarefas', () => {
  it('LT-01 abas com o número; Andamento junta as pausadas com selo; Concluídas junta as canceladas', () => {
    montarLista();
    for (const n of ['Pendentes (2)', 'Andamento (2)', 'Concluídas (2)', 'Todas (6)']) expect(aba(n), n).toBeTruthy();
    expect(aba('Pendentes (2)').getAttribute('aria-selected')).toBe('true');
    expect(nomes()).toEqual(['Limpar bebedouro', 'Arrumar cerca']); // a atrasada (14:00 já passou) vem primeiro
    fireEvent.click(aba('Andamento (2)'));
    expect(nomes().sort()).toEqual(['Roçada', 'Trocar bóia']);
    expect(within(item('Roçada')).getByText('Pausada').className).toContain('mk-dp-chip');
    fireEvent.click(aba('Concluídas (2)'));
    expect(nomes()).toEqual(['Vacinar', 'Comprar sal']);
    fireEvent.click(aba('Todas (6)'));
    expect(nomes()).toHaveLength(6);
    expect(nomes().slice(-2)).toEqual(['Vacinar', 'Comprar sal']);
  });

  it('LT-02 busca pelo título e pela descrição, sem ligar para acento', () => {
    montarLista();
    fireEvent.click(aba('Todas (6)'));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar tarefa pelo nome' }), { target: { value: 'boia' } });
    expect(nomes()).toEqual(['Trocar bóia']);
    expect(aba('Todas (1)')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'LODO' } });
    expect(nomes()).toEqual(['Limpar bebedouro']);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'nada disso' } });
    expect(nomes()).toEqual([]);
    expect(screen.getByText('Nenhuma tarefa com esse nome.')).toBeTruthy();
  });

  it('LT-03 "Minhas tarefas" mostra só as da pessoa; sem a conta, a escolha não aparece', () => {
    montarLista();
    fireEvent.click(aba('Todas (6)'));
    fireEvent.click(screen.getByRole('button', { name: 'Minhas tarefas' }));
    expect(nomes().sort()).toEqual(['Arrumar cerca', 'Trocar bóia']);
    expect(aba('Pendentes (1)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Todas' }));
    expect(nomes()).toHaveLength(6);
    cleanup();
    montarLista({ usuarioId: null });
    expect(screen.queryByRole('button', { name: 'Minhas tarefas' })).toBeNull();
  });

  it('LT-04 ATRASADA conta a hora do prazo; o prazo mostra a hora', () => {
    montarLista();
    // 14:00 de hoje já passou (são 15:00); a do fim do dia ainda não.
    const bebedouro = item('Limpar bebedouro');
    expect(bebedouro.querySelector('[data-mk-selo="atrasada"]')?.textContent).toBe('ATRASADA');
    expect(bebedouro.textContent).toContain('PASTO 1 · Prazo 26/11 às 14:00 · JOÃO');
    const cerca = item('Arrumar cerca');
    expect(cerca.querySelector('[data-mk-selo="atrasada"]')).toBeNull();
    expect(cerca.textContent).toContain('Prazo 26/11 · MAIKE, JOÃO');
    expect([...document.querySelectorAll('.mk-dp-kpi')].map((k) => k.textContent)).toEqual(['Pendentes2', 'Andamento2', 'Atrasadas1']);
    // concluída nunca atrasa
    cleanup();
    montarLista({ tarefas: [{ ...TAREFAS[0], status: 'Concluída' }] });
    fireEvent.click(aba('Concluídas (1)'));
    expect(document.querySelector('[data-mk-selo="atrasada"]')).toBeNull();
  });

  it('LT-05 comentários e anexos só quando há; "aguardando envio" continua', () => {
    montarLista({ tarefas: [...TAREFAS, { id: 'n', titulo: 'Nova no campo', status: 'Pendente', prioridade: 'Média', _isOffline: true }] });
    const bebedouro = item('Limpar bebedouro');
    expect(within(bebedouro).getByLabelText('2 comentários')).toBeTruthy();
    expect(within(bebedouro).queryByLabelText(/anexos/)).toBeNull();
    expect(within(item('Arrumar cerca')).getByLabelText('3 anexos')).toBeTruthy();
    expect(within(item('Arrumar cerca')).queryByLabelText(/comentários/)).toBeNull();
    expect(item('Nova no campo').textContent).toContain('aguardando envio');
  });

  it('LT-06 a aba e o filtro ficam guardados; sem o armazenamento a lista funciona igual', () => {
    montarLista();
    fireEvent.click(aba('Concluídas (2)'));
    fireEvent.click(screen.getByRole('button', { name: 'Minhas tarefas' }));
    expect(JSON.parse(window.localStorage.getItem(CHAVE_PREFERENCIA_LISTA))).toEqual({ aba: 'concluidas', quem: 'minhas' });
    cleanup();
    montarLista();
    expect(aba('Concluídas (0)').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('button', { name: 'Minhas tarefas' }).getAttribute('aria-pressed')).toBe('true');
    cleanup();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('bloqueado'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('bloqueado'); });
    montarLista();
    expect(aba('Pendentes (2)').getAttribute('aria-selected')).toBe('true');
    fireEvent.click(aba('Todas (6)'));
    expect(nomes()).toHaveLength(6);
  });

  it('tocar numa tarefa abre os detalhes', () => {
    const { onAbrir } = montarLista();
    fireEvent.click(within(item('Arrumar cerca')).getByRole('button'));
    expect(onAbrir).toHaveBeenCalledWith(TAREFAS[1]);
  });
});

const comCliente = (no) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{no}</QueryClientProvider>);
};
const montarFormulario = (props = {}) => {
  const onSubmit = vi.fn();
  comCliente(<FormularioTarefaMapa areaId="a-3" areaNome="PASTO 3" onSubmit={onSubmit} onCancel={() => {}} {...props} />);
  return { onSubmit };
};
const enviar = async (onSubmit) => {
  fireEvent.submit(document.querySelector('form'));
  await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
  return onSubmit.mock.calls[0][0];
};
const escolherResponsavel = async (nome) => {
  fireEvent.click(screen.getByRole('combobox', { name: 'Adicionar responsável' }));
  fireEvent.click(await screen.findByRole('option', { name: nome }));
};
/** O calendário Base1 (D-PROD-448): AAAA-MM-DD colado vale na hora; apagar vale ao sair do campo. */
const dataDoPrazo = () => document.querySelector('input.mg-dp-field');

describe('FT — formulário da tarefa', () => {
  it('FT-01 a hora do prazo só aparece com a data e vai como hora_prevista', async () => {
    const { onSubmit } = montarFormulario();
    fireEvent.change(screen.getByPlaceholderText(/^EX: CERCA QUEBRADA NA DIVISA$/i), { target: { value: 'cerca' } });
    expect(screen.queryByLabelText('Hora do prazo')).toBeNull();
    fireEvent.change(dataDoPrazo(), { target: { value: '2026-12-12' } });
    fireEvent.change(screen.getByLabelText('Hora do prazo'), { target: { value: '14:00' } });
    const dados = await enviar(onSubmit);
    expect(dados).toMatchObject({ data_prevista: '2026-12-12', hora_prevista: '14:00' });
    expect('status' in dados).toBe(false);
  });

  it('FT-01b tirar a data tira a hora', async () => {
    const { onSubmit } = montarFormulario({ tarefa: { id: 't-1', titulo: 'X', data_prevista: '2026-12-12', hora_prevista: '08:30' } });
    expect(screen.getByLabelText('Hora do prazo').value).toBe('08:30');
    fireEvent.change(dataDoPrazo(), { target: { value: '' } });
    fireEvent.blur(dataDoPrazo());
    expect(screen.queryByLabelText('Hora do prazo')).toBeNull();
    const dados = await enviar(onSubmit);
    expect(dados.hora_prevista).toBeNull();
  });

  it('FT-02 vários responsáveis com ✕; o primeiro vai também como responsavel_id', async () => {
    const { onSubmit } = montarFormulario();
    fireEvent.change(screen.getByPlaceholderText(/^EX: CERCA QUEBRADA NA DIVISA$/i), { target: { value: 'cerca' } });
    await escolherResponsavel('JOÃO');
    await escolherResponsavel('PEDRO');
    await escolherResponsavel('MAIKE');
    const escolhidos = screen.getByLabelText('Responsáveis escolhidos');
    expect(within(escolhidos).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Tirar João dos responsáveis', 'Tirar Pedro dos responsáveis', 'Tirar Maike dos responsáveis',
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Tirar Pedro dos responsáveis' }));
    const dados = await enviar(onSubmit);
    expect(dados.responsaveis_ids).toEqual(['u-2', 'u-1']);
    expect(dados).toMatchObject({ responsavel_id: 'u-2', responsavel: 'João' });
  });

  it('FT-03 editar carrega os responsáveis e a hora; o status não vai', async () => {
    const { onSubmit } = montarFormulario({
      tarefa: { id: 't-1', titulo: 'X', status: 'Em Andamento', data_prevista: '2026-12-12', hora_prevista: '07:15', responsaveis: [{ usuario_id: 'u-3', nome: 'PEDRO' }, { usuario_id: 'u-2', nome: 'JOÃO' }], responsavel_id: 'u-3' },
    });
    expect(await screen.findByRole('button', { name: 'Tirar Pedro dos responsáveis' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tirar João dos responsáveis' })).toBeTruthy();
    const dados = await enviar(onSubmit);
    expect(dados.responsaveis_ids).toEqual(['u-3', 'u-2']);
    expect(dados.hora_prevista).toBe('07:15');
    expect('status' in dados).toBe(false);
  });

  it('FT-04 tarefa antiga (sem a lista): a edição só mexe nos responsáveis se a pessoa mexer', async () => {
    const antiga = { id: 't-9', titulo: 'X', responsavel_id: 'u-2', responsavel: 'JOÃO' };
    const primeiro = montarFormulario({ tarefa: antiga });
    expect(await screen.findByRole('button', { name: 'Tirar João dos responsáveis' })).toBeTruthy();
    const dados = await enviar(primeiro.onSubmit);
    expect('responsaveis_ids' in dados).toBe(false);
    expect(dados).toMatchObject({ responsavel_id: 'u-2', responsavel: 'JOÃO' });
    cleanup();
    const segundo = montarFormulario({ tarefa: antiga });
    await escolherResponsavel('PEDRO');
    const mexido = await enviar(segundo.onSubmit);
    expect(mexido.responsaveis_ids).toEqual(['u-2', 'u-3']);
  });

  it('FT-05 marcar o ponto no mapa leva os responsáveis e a hora, e eles voltam', async () => {
    const onRequestSelectLocation = vi.fn();
    montarFormulario({ onRequestSelectLocation });
    fireEvent.change(screen.getByPlaceholderText(/^EX: CERCA QUEBRADA NA DIVISA$/i), { target: { value: 'cerca' } });
    fireEvent.change(dataDoPrazo(), { target: { value: '2026-12-12' } });
    fireEvent.change(screen.getByLabelText('Hora do prazo'), { target: { value: '09:00' } });
    await escolherResponsavel('PEDRO');
    fireEvent.click(screen.getByRole('button', { name: /Marcar ponto no mapa/ }));
    const rascunho = onRequestSelectLocation.mock.calls[0][0];
    expect(rascunho).toMatchObject({ hora_prevista: '09:00', responsaveis: [{ usuario_id: 'u-3', nome: 'Pedro' }], _fotosNovas: [], _original: null });
    cleanup();
    const { onSubmit } = montarFormulario({ initialDraft: { ...rascunho, coordenadas: { lat: -15, lng: -47 } } });
    expect(screen.getByRole('button', { name: 'Tirar Pedro dos responsáveis' })).toBeTruthy();
    const dados = await enviar(onSubmit);
    expect(dados).toMatchObject({ hora_prevista: '09:00', responsaveis_ids: ['u-3'], coordenadas: { lat: -15, lng: -47 } });
    expect('_mandarResponsaveis' in dados).toBe(false);
  });
});

describe('PT — painel das tarefas', () => {
  it('PT-01 a tarefa nova nasce Pendente; a edição não manda status', async () => {
    servidor.criar.mockImplementation(async (d) => ({ id: 'novo', ...d }));
    servidor.atualizar.mockImplementation(async (id, d) => ({ id, ...d }));
    comCliente(<TarefasMapaPanel formulario={{ tarefa: null, voltarParaLista: false }} onFormularioChange={() => {}} onClose={() => {}} />);
    fireEvent.change(screen.getByPlaceholderText(/^EX: CERCA QUEBRADA NA DIVISA$/i), { target: { value: 'cerca' } });
    await act(async () => { fireEvent.submit(document.querySelector('form')); });
    await waitFor(() => expect(servidor.criar).toHaveBeenCalledTimes(1));
    expect(servidor.criar.mock.calls[0][0]).toMatchObject({ status: 'Pendente', historico_evento: 'Criação', responsaveis_ids: [] });
    cleanup();

    const existente = { id: 't-1', titulo: 'CERCA', status: 'Em Andamento', updated_date: '2026-11-26T10:00:00.000Z', responsaveis: [], coordenadas: { lat: -15, lng: -47 } };
    comCliente(<TarefasMapaPanel formulario={{ tarefa: existente, voltarParaLista: true }} onFormularioChange={() => {}} onClose={() => {}} />);
    await act(async () => { fireEvent.submit(document.querySelector('form')); });
    await waitFor(() => expect(servidor.atualizar).toHaveBeenCalledTimes(1));
    const [id, corpo] = servidor.atualizar.mock.calls[0];
    expect(id).toBe('t-1');
    expect('status' in corpo).toBe(false);
    expect(corpo).toMatchObject({ historico_evento: 'Edição', versao_esperada: '2026-11-26T10:00:00.000Z' });
  });
});

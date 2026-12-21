/**
 * Máquinas do serviço — a porta nativa (`maquinasServicoNativePort`): caminhos, métodos e corpos como o modelo aprovado
 * monta (decimais em texto com ponto, textos em maiúsculas, `operation_id` no diário, só os campos que o servidor aceita).
 * Só o HTTP é falso: `nativeRequest` grava cada chamada. Dados sintéticos.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const http = vi.hoisted(() => ({ chamadas: /** @type {any[]} */ ([]) }));

vi.mock('@/apis/_core/nativeHttpClient.js', async (orig) => ({
  ...(await orig()),
  nativeRequest: vi.fn(async (caminho, opcoes, contexto) => {
    http.chamadas.push({ caminho, opcoes, contexto });
    return { ok: true };
  }),
}));

const porta = await import('@/apis/tarefas/maquinasServicoNativePort.js');

const ultima = () => http.chamadas[http.chamadas.length - 1];

beforeEach(() => {
  http.chamadas.length = 0;
});

describe('máquinas do serviço — porta nativa', () => {
  it('as leituras levam a fazenda na query', async () => {
    await porta.listarMaquinasDoServico('e1');
    expect(ultima().caminho).toBe('/processos-area/maquinas-servico?empresa_id=e1&incluir_inativas=true');
    await porta.listarDiarioDasMaquinas('e1');
    expect(ultima().caminho).toBe('/processos-area/diario-maquina?empresa_id=e1');
    await porta.listarServicosConcluidos('e1');
    expect(ultima().caminho).toBe('/processos-area/servicos-concluidos?empresa_id=e1');
    expect(ultima().opcoes.method).toBeUndefined();
    expect(ultima().contexto).toEqual({ operation: 'listarServicosConcluidos', resource: 'MaquinaDoServico' });
  });

  it('colocar a máquina no serviço: POST com o pasto nulo no "Sem áreas" e o operador em maiúsculas', async () => {
    await porta.escalarMaquina({ servico_id: 's1', area_id: '', tipo_atividade_id: 't1', bem_id: 'm1', implemento_bem_id: '', operador_id: 'u1', operador_nome: ' ana lima ' });
    expect(ultima().caminho).toBe('/processos-area/maquinas-servico');
    expect(ultima().opcoes.method).toBe('POST');
    expect(ultima().opcoes.body).toEqual({
      servico_id: 's1', area_id: null, tipo_atividade_id: 't1', bem_id: 'm1', implemento_bem_id: null, operador_id: 'u1', operador_nome: 'ANA LIMA',
    });
  });

  it('editar e tirar a máquina: PATCH com o corpo como veio', async () => {
    await porta.editarMaquinaDoServico('ms/1', { ativo: false });
    expect(ultima().caminho).toBe('/processos-area/maquinas-servico/ms%2F1');
    expect(ultima().opcoes).toMatchObject({ method: 'PATCH', body: { ativo: false } });
  });

  it('o dia da máquina: decimais em texto com ponto, parada só com motivo quando parou, operation_id', async () => {
    await porta.lancarDiaDaMaquina({
      maquina_servico_id: 'ms1', data: '2026-12-10', operador_id: 'u1', operador_nome: 'ana',
      horimetro_inicial: '1.234,5', horimetro_final: 1240, area_feita: '6,25', parou: false, motivo_parada: 'chuva',
      observacao: 'tudo certo', operation_id: 'diario-123456789',
    });
    expect(ultima().caminho).toBe('/processos-area/diario-maquina');
    expect(ultima().opcoes.method).toBe('POST');
    expect(ultima().opcoes.body).toEqual({
      maquina_servico_id: 'ms1', tipo: 'dia', hora_inicio: null, hora_fim: null, data: '2026-12-10', operador_id: 'u1', operador_nome: 'ANA',
      implemento_bem_id: null, motivo_troca_implemento: null, horimetro_inicial: '1234.5', horimetro_final: '1240', horas_deslocamento: null,
      area_feita: '6.25', parou: false, motivo_parada: null, observacao: 'TUDO CERTO', operation_id: 'diario-123456789',
    });
  });

  it('parou: leva o motivo em maiúsculas', () => {
    const corpo = porta.corpoDoDiario({ maquina_servico_id: 'ms1', data: '2026-12-10', operador_id: 'u1', parou: true, motivo_parada: 'quebra', operation_id: 'diario-1' });
    expect(corpo.parou).toBe(true);
    expect(corpo.motivo_parada).toBe('QUEBRA');
  });

  it('insumos (calda): só os campos preenchidos e a receita com produto, quantidade e unidade', () => {
    const corpo = porta.corpoDoDiario({
      maquina_servico_id: 'ms1', tipo: 'insumos', data: '2026-12-10', operador_id: 'u1', operation_id: 'diario-2',
      volume_l: '2000', local_estoque_id: 'd1', motivo: '',
      produtos: [{ produto_id: 'p1', quantidade: '1,5', unidade: 'L' }, { produto_id: 'p2', quantidade: '' }, { produto_id: '', quantidade: '3' }],
    });
    expect(corpo.tipo).toBe('insumos');
    expect(corpo.volume_l).toBe('2000');
    expect(corpo.local_estoque_id).toBe('d1');
    expect(corpo).not.toHaveProperty('motivo');
    expect(corpo).not.toHaveProperty('litros');
    expect(corpo.produtos).toEqual([{ produto_id: 'p1', quantidade: '1.5', unidade: 'L' }]);
  });

  it('os subtipos da tela gravam no tipo insumos do servidor; o descarte leva a marca no motivo', () => {
    const base = { maquina_servico_id: 'ms1', data: '2026-12-10', operador_id: 'u1', operation_id: 'diario-9' };
    for (const tipo of ['calda', 'carga', 'sobra', 'uso_sobra', 'transferencia', 'descarte', 'perda']) {
      expect(porta.corpoDoDiario({ ...base, tipo, litros: '10' }).tipo, tipo).toBe('insumos');
    }
    expect(porta.corpoDoDiario({ ...base, tipo: 'descarte', litros: '10', motivo: 'venceu', origem_servico_id: 's0' })).toMatchObject({ tipo: 'insumos', motivo: 'DESCARTE: VENCEU', origem_servico_id: 's0' });
    expect(porta.corpoDoDiario({ ...base, tipo: 'perda', litros: '10', motivo: 'vazou' }).motivo).toBe('VAZOU');
    expect(porta.corpoDoDiario({ ...base, tipo: 'abastecimento', litros: '10' }).tipo).toBe('abastecimento');
  });

  it('abastecimento e manutenção: decimais com ponto e descrição em maiúsculas', () => {
    const abast = porta.camposDosInsumos({ produto_id: 'p9', litros: '120,5', local_estoque_id: 'd2', leitura: '1500' });
    expect(abast).toEqual({ produto_id: 'p9', litros: '120.5', local_estoque_id: 'd2', leitura: '1500' });
    const manut = porta.camposDosInsumos({ tipo_manutencao: 'corretiva', descricao: 'troca de correia', horas_parada: '2,5', custo: '350' });
    expect(manut).toEqual({ tipo_manutencao: 'corretiva', descricao: 'TROCA DE CORREIA', horas_parada: '2.5', custo: '350' });
  });

  it('deslocamento e troca de implemento', () => {
    const desloc = porta.corpoDoDiario({ maquina_servico_id: 'ms1', tipo: 'deslocamento', hora_inicio: '07:00', data: '2026-12-10', operador_id: 'u1', operation_id: 'diario-3' });
    expect(desloc).toMatchObject({ tipo: 'deslocamento', hora_inicio: '07:00', hora_fim: null });
    const troca = porta.corpoDoDiario({ maquina_servico_id: 'ms1', tipo: 'troca_implemento', implemento_bem_id: 'i2', motivo_troca_implemento: 'outra largura', data: '2026-12-10', operador_id: 'u1', operation_id: 'diario-4' });
    expect(troca).toMatchObject({ implemento_bem_id: 'i2', motivo_troca_implemento: 'OUTRA LARGURA' });
  });

  it('fechar o deslocamento: PATCH com a hora e/ou a leitura do medidor na chegada (D-PROD-643)', async () => {
    await porta.fecharDeslocamento('d1', { horaFim: '09:30' });
    expect(ultima().caminho).toBe('/processos-area/diario-maquina/d1');
    expect(ultima().opcoes).toMatchObject({ method: 'PATCH', body: { hora_fim: '09:30' } });
    await porta.fecharDeslocamento('d1', { horaFim: '09:30', leituraFim: '1.250,5', confirmarSalto: true });
    expect(ultima().opcoes.body).toEqual({ hora_fim: '09:30', horimetro_final: '1250.5', confirmar_salto: true });
  });

  it('o histórico da máquina: GET com a fazenda e o período (D-PROD-643)', async () => {
    await porta.historicoDaMaquina('b1', 'e1', { de: '2027-01-01' });
    expect(ultima().caminho).toBe('/processos-area/maquinas/b1/historico?empresa_id=e1&de=2027-01-01');
    expect(ultima().opcoes.method).toBeUndefined();
  });

  it('concluir o serviço: POST em servicos-concluidos', async () => {
    await porta.concluirServico({ servico_id: 's1', area_id: 'a1', tipo_atividade_id: 't1', data: '2026-12-12', por_id: 'u1', por_nome: 'ana', observacao: '' });
    expect(ultima().caminho).toBe('/processos-area/servicos-concluidos');
    expect(ultima().opcoes.method).toBe('POST');
    expect(ultima().opcoes.body).toEqual({ servico_id: 's1', area_id: 'a1', tipo_atividade_id: 't1', data: '2026-12-12', por_id: 'u1', por_nome: 'ANA', observacao: null });
  });

  it('o operation_id novo passa no padrão do servidor', () => {
    expect(porta.novoOperationIdDoDiario()).toMatch(/^[A-Za-z0-9_.:-]{8,128}$/);
  });
});

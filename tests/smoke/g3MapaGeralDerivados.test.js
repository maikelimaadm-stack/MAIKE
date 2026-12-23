/**
 * G3 — Mapa Geral: regras puras dos dados derivados (src/domain/mapa/mapaGeralDerivados.js)
 * e a marca de "buscar no servidor" do helper de invalidação.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  bebedouroDoPonto,
  calcularSituacaoPasto,
  categoriaPrincipal,
  corDaUaPorHectare,
  loteNaFaixaDePeso,
  pesoMedioDosLotes,
  filtrarLotesPorArea,
  filtrarPontosSuplementacaoPorArea,
  filtrarTarefasPorArea,
  filtroDeAreaAtivo,
  statusOcupacaoDaArea,
  statusOcupacaoPorArea,
} from '@/domain/mapa/mapaGeralDerivados';
import { invalidarCachesDoMapa, mapaPrecisaBuscarNoServidor } from '@/components/mapa/invalidarCachesMapa';

describe('id 34/58 — bebedouro do ponto: só por ponto_referencia_id', () => {
  const P1 = { id: 'P1', tipo: 'BEBEDOURO', nome: 'BEB CURRAL', numero_ponto: '1', sigla: 'B1' };
  it('"BEBEDOURO 12" vem antes na lista e contém "1", mas o ponto P1 abre o bebedouro ligado a ele', () => {
    const lista = [
      { id: 'b12', nome: 'BEBEDOURO 12', codigo_interno: 'B10', ponto_referencia_id: 'P12' },
      { id: 'b1', nome: 'BEBEDOURO 1', ponto_referencia_id: 'P1' },
    ];
    expect(bebedouroDoPonto(P1, lista)?.id).toBe('b1');
  });
  it('sem vínculo por id não casa por nome, sigla, número nem coordenada', () => {
    const lista = [
      { id: 'x', nome: 'BEB CURRAL', codigo_interno: 'B1', ponto_referencia_id: 'OUTRO', coordenadas: P1.coordenadas },
      { id: 'y', nome: 'BEB PASTO 1', codigo_interno: '1' },
    ];
    expect(bebedouroDoPonto(P1, lista)).toBeNull();
  });
  it('prefere o ativo quando há mais de um ligado ao ponto', () => {
    const lista = [{ id: 'v', ponto_referencia_id: 'P1', ativo: false }, { id: 'a', ponto_referencia_id: 'P1' }];
    expect(bebedouroDoPonto(P1, lista)?.id).toBe('a');
  });
});

describe('id 56/23 — filtros de área esconderam a área: o que está nela some junto', () => {
  const visiveis = new Set(['a1']);
  const ctxPastagem = { filtroSetor: 'todos', filtroTipoCultura: 'todas', filtroTipoPastagem: ['MOMBACA'] };

  it('tipo de pastagem liga o filtro de área (antes só setor ligava)', () => {
    expect(filtroDeAreaAtivo(ctxPastagem)).toBe(true);
    expect(filtroDeAreaAtivo({ filtroSetor: 'todos', filtroTipoCultura: ['Pastagem'], filtroTipoPastagem: 'todas' })).toBe(true);
    expect(filtroDeAreaAtivo({ filtroSetor: 'todos', filtroTipoCultura: 'todas', filtroTipoPastagem: [] })).toBe(false);
  });

  it('lotes de área escondida saem', () => {
    const lotes = [{ id: 'l1', area_atual_id: 'a1' }, { id: 'l2', area_atual_id: 'a2' }];
    expect(filtrarLotesPorArea(lotes, { filtroAreaAtivo: true, areaIdsFiltrados: visiveis }).map((l) => l.id)).toEqual(['l1']);
    expect(filtrarLotesPorArea(lotes, { filtroAreaAtivo: false, areaIdsFiltrados: visiveis })).toHaveLength(2);
  });

  it('cochos de área escondida saem; depósito (sem área) continua quando só o tipo filtra', () => {
    const pontos = [
      { id: 'c1', categoria_ponto: 'COCHO', area_vinculada_ids: ['a1'] },
      { id: 'c2', categoria_ponto: 'COCHO', area_vinculada_ids: ['a2'] },
      { id: 'd1', categoria_ponto: 'DEPOSITO', area_vinculada_ids: [], setor_id: 's1' },
    ];
    const r = filtrarPontosSuplementacaoPorArea(pontos, { filtroSetor: 'todos', filtroAreaAtivo: true, areaIdsFiltrados: visiveis });
    expect(r.map((p) => p.id)).toEqual(['c1', 'd1']);
  });

  it('filtro de setor: depósito do setor aparece, de outro setor não; antigo sem setor aparece se abastece cocho visível', () => {
    const pontos = [
      { id: 'c1', categoria_ponto: 'COCHO', area_vinculada_ids: ['a1'], deposito_origem_id: 'dAntigo' },
      { id: 'd1', categoria_ponto: 'DEPOSITO', setor_id: 's1' },
      { id: 'd2', categoria_ponto: 'DEPOSITO', setor_id: 's2' },
      { id: 'dAntigo', categoria_ponto: 'DEPOSITO' },
      { id: 'dSolto', categoria_ponto: 'DEPOSITO' },
    ];
    const r = filtrarPontosSuplementacaoPorArea(pontos, { filtroSetor: ['s1'], filtroAreaAtivo: true, areaIdsFiltrados: visiveis });
    expect(r.map((p) => p.id)).toEqual(['c1', 'd1', 'dAntigo']);
  });

  it('tarefas de área escondida saem; setor_nome só vale com filtro de setor', () => {
    const tarefas = [
      { id: 't1', area_id: 'a1' },
      { id: 't2', area_id: 'a2', setor_nome: 'RETIRO 1' },
      { id: 't3', setor_nome: 'RETIRO 1' },
      { id: 't4' },
    ];
    const nomesSetores = new Set(['RETIRO 1']);
    const soPastagem = filtrarTarefasPorArea(tarefas, { ...ctxPastagem, areaIdsFiltrados: visiveis, nomesSetores: new Set() });
    expect(soPastagem.map((t) => t.id)).toEqual(['t1', 't3', 't4']);
    const soSetor = filtrarTarefasPorArea(tarefas, { filtroSetor: ['s1'], filtroTipoCultura: 'todas', filtroTipoPastagem: 'todas', areaIdsFiltrados: visiveis, nomesSetores });
    expect(soSetor.map((t) => t.id)).toEqual(['t1', 't2', 't3']);
  });
});

describe('ocupação pelos lotes do mapa (69 áreas com lote ativo apareciam "Disponível")', () => {
  it('área gravada "Disponível" com lote ativo dentro não fica Disponível', () => {
    const area = { id: 'a1', status_ocupacao: 'Disponível' };
    expect(statusOcupacaoDaArea(area, [{ quantidade_cabecas: 30 }])).not.toBe('Disponível');
  });
  it('área gravada "Alto" sem lote no mapa fica Disponível', () => {
    expect(statusOcupacaoDaArea({ id: 'a1', status_ocupacao: 'Alto' }, [])).toBe('Disponível');
  });
  it('com capacidade (UA) e peso: faixas de 70% e 110%', () => {
    const area = { id: 'a1', capacidade_maxima: 100 };
    const lote = (cab) => ({ quantidade_cabecas: cab, peso_medio_kg: 450 });
    expect(statusOcupacaoDaArea(area, [lote(50)])).toBe('Médio');
    expect(statusOcupacaoDaArea(area, [lote(100)])).toBe('Alto');
    expect(statusOcupacaoDaArea(area, [lote(150)])).toBe('Sobrepastoreado');
  });
  it('por área, a partir de area_atual_id', () => {
    const m = statusOcupacaoPorArea([{ id: 'a1' }, { id: 'a2' }], [{ area_atual_id: 'a1', quantidade_cabecas: 10 }]);
    expect(m).toEqual({ a1: 'Médio', a2: 'Disponível' });
  });
});

describe('situação do pasto: as datas do servidor, contadas por todo manejo', () => {
  const hoje = '2026-12-23';
  const areas = [{ id: 'P2' }, { id: 'P3' }];
  const calc = (extra) => calcularSituacaoPasto({ areas, lotes: [], hoje, ...extra });

  it('ocupado desde a data_entrada da posição: 10 cabeças em 01/10, +20 em 10/12 e venda de 10 em 15/12 são 83 dias', () => {
    const lotes = [{ id: 'pos-2', area_atual_id: 'P2', quantidade_cabecas: 20, data_entrada: '2026-10-01' }];
    // as transferências do aparelho não mudam a conta: o servidor já olhou todas as saídas e chegadas
    const movimentacoes = [{ tipo: 'Transferência de Área', area_destino_id: 'P2', data_movimentacao: '2026-12-10', lote_ids: ['pos-2'], linhas: [{ destino_posicao_id: 'pos-2', quantidade: 20 }] }];
    expect(calc({ lotes, movimentacoes }).P2).toEqual({ tipo: 'ocupado', dias: 83 });
  });

  it('com vários grupos vale a chegada mais antiga; sem data, hoje', () => {
    const grupo = (id, data_entrada) => ({ id, area_atual_id: 'P2', data_entrada });
    expect(calc({ lotes: [grupo('a', '2026-12-20'), grupo('b', '2026-12-13')] }).P2.dias).toBe(10);
    expect(calc({ lotes: [grupo('a', null)] }).P2).toEqual({ tipo: 'ocupado', dias: 0 });
  });

  it('esvaziado por venda, abate ou morte: descanso desde a última saída da leitura; sem linha, sem histórico', () => {
    const m = calc({ descansos: [{ area_id: 'P2', ocupada: false, ultima_saida: '2026-12-13' }] });
    expect(m.P2).toEqual({ tipo: 'descanso', dias: 10 });
    expect(m.P3).toEqual({ tipo: 'vazia', dias: null });
  });

  it('a leitura ainda diz ocupado, mas o gado saiu no aparelho (espera envio): descanso começando agora', () => {
    expect(calc({ descansos: [{ area_id: 'P2', ocupada: true, ultima_saida: null }] }).P2).toEqual({ tipo: 'descanso', dias: 0 });
  });
});

describe('números e cores dos lotes no mapa', () => {
  const lote = (quantidade_cabecas, peso_medio_kg, categoria = 'Boi') => ({ quantidade_cabecas, peso_medio_kg, categoria });

  it('F-06: o peso médio conta só as cabeças com peso (30 com 400 kg e 20 sem peso são 400 kg)', () => {
    expect(pesoMedioDosLotes([lote(30, 400), lote(20, null)])).toBe(400);
    expect(pesoMedioDosLotes([lote(30, 400), lote(10, 200), lote(20, 0)])).toBe(350);
    expect(pesoMedioDosLotes([lote(20, null)])).toBe(0);
    expect(pesoMedioDosLotes([])).toBe(0);
  });

  it('F-07: gado sem peso não é "Sem gado"; as faixas de UA/ha continuam', () => {
    expect(corDaUaPorHectare({ ua: 0, cabecas: 50 }, 10)).toBe('#94a3b8');
    expect(corDaUaPorHectare(undefined, 10)).toBe('#d1d5db');
    expect(corDaUaPorHectare({ ua: 15, cabecas: 20 }, 0)).toBe('#94a3b8');
    expect([5, 10, 15, 20, 30].map((ua) => corDaUaPorHectare({ ua, cabecas: 20 }, 10))).toEqual(['#86efac', '#22c55e', '#3b82f6', '#f59e0b', '#ef4444']);
  });

  it('F-08: a categoria do pasto é a que tem mais cabeças, somando os grupos', () => {
    expect(categoriaPrincipal([lote(5, 80, 'Bezerro'), lote(200, 450, 'Vaca')])).toBe('Vaca');
    expect(categoriaPrincipal([lote(60, 400, 'Vaca'), lote(40, 300, 'Boi'), lote(30, 300, 'Boi')])).toBe('Boi');
    expect(categoriaPrincipal([])).toBe('');
  });

  it('F-09: lote sem peso fica fora com o mínimo e com o máximo; sem filtro, aparece', () => {
    const semPeso = lote(10, null);
    expect(loteNaFaixaDePeso(semPeso, { minimo: null, maximo: null })).toBe(true);
    expect(loteNaFaixaDePeso(semPeso, { minimo: 200, maximo: null })).toBe(false);
    expect(loteNaFaixaDePeso(semPeso, { minimo: null, maximo: 300 })).toBe(false);
    expect([250, 300, 301].map((p) => loteNaFaixaDePeso(lote(1, p), { minimo: 250, maximo: 300 }))).toEqual([true, true, false]);
  });
});

describe('invalidarCachesDoMapa marca a próxima leitura de cada chave para ir ao servidor', () => {
  it('uma vez por chave e por invalidação', async () => {
    // estado inicial do módulo pode ter gerações de outros testes: consome
    mapaPrecisaBuscarNoServidor('areas');
    mapaPrecisaBuscarNoServidor('linhas');
    expect(mapaPrecisaBuscarNoServidor('areas')).toBe(false);
    const qc = { invalidateQueries: vi.fn(async () => {}) };
    await invalidarCachesDoMapa(qc, ['areas']);
    expect(mapaPrecisaBuscarNoServidor('areas')).toBe(true);
    expect(mapaPrecisaBuscarNoServidor('areas')).toBe(false);
    // só a chave afetada: linhas não foi tocada por este cadastro
    expect(mapaPrecisaBuscarNoServidor('linhas')).toBe(false);
    const { predicate } = qc.invalidateQueries.mock.calls[0][0];
    expect(predicate({ queryKey: ['mapa-cache', 'areas', 'e', 'default'] })).toBe(true);
    expect(predicate({ queryKey: ['areas', 'e'] })).toBe(true);
    expect(predicate({ queryKey: ['lotes'] })).toBe(false);
  });
});

describe('revisão — a marca de geração vale só para as chaves afetadas', () => {
  const todas = ['areas', 'pontos', 'pontosSuplementacao', 'linhas', 'lotes', 'icones', 'categoriasManejo',
    'eventosSuplementacao', 'leiturasCocho', 'estoqueLotes', 'produtos', 'tarefas', 'movimentacoes'];
  const consumir = () => todas.filter((k) => mapaPrecisaBuscarNoServidor(k));

  it('transferência de depósito força só pontosSuplementacao, estoqueLotes e produtos (não as 13 chaves)', async () => {
    consumir();
    const qc = { invalidateQueries: vi.fn(async () => {}) };
    await invalidarCachesDoMapa(qc, ['estoque-lotes-transferencia', 'saldo-deposito', 'cochos-vinculados-deposito', 'lotes-nota-suplementacao', 'mapa-pontos-supl', 'movimentacoes', 'produtos', 'historico-deposito', 'movimentacoes-deposito-detalhe']);
    expect(consumir().sort()).toEqual(['estoqueLotes', 'pontosSuplementacao', 'produtos']);
  });

  it('sem prefixo do mapa não força nada (só invalida o React Query)', async () => {
    consumir();
    const qc = { invalidateQueries: vi.fn(async () => {}) };
    await invalidarCachesDoMapa(qc);
    await invalidarCachesDoMapa(qc, ['historico-deposito']);
    expect(consumir()).toEqual([]);
    expect(qc.invalidateQueries).toHaveBeenCalledTimes(2);
  });

  it('a marca de uma chave não é consumida pela leitura de outra', async () => {
    consumir();
    const qc = { invalidateQueries: vi.fn(async () => {}) };
    await invalidarCachesDoMapa(qc, ['linhas']);
    await invalidarCachesDoMapa(qc, ['areas']);
    expect(consumir().sort()).toEqual(['areas', 'linhas']);
  });
});

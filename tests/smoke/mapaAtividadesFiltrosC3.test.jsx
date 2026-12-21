/**
 * D-PROD-646 (C3 do plano do Mapa Geral) — filtros e resumo da aba Atividades.
 *
 * ATV-01 grupo e tipo de atividade (o grupo vem do tipo; sem grupo = "Outras")
 * ATV-02 operador (o do lançamento e o de cada máquina; "Sem operador")
 * ATV-03 máquina (bem_id das máquinas do lançamento)
 * ATV-04 período (dias para trás contando hoje; vários marcados = o maior)
 * ATV-05 situação da execução: em andamento (serviço com máquina não concluído ou etapa em andamento) · feita · sem
 * ATV-06 última atividade (faixas e "sem atividade") e o resumo de baixo
 * ATV-07 opções dos filtros tiradas do que a aba já leu
 * ATV-08 lista da aba: lançamentos e serviços filtrados; com filtro de área, só os dos pastos do mapa
 * ATV-09 preferência: os campos são salvos por aba (só a aba Atividades os mostra e aplica)
 * ATV-10 painel: "Filtros de atividades" só na aba Atividades; o Limpar zera os filtros da aba
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  SEM_GRUPO, SEM_OPERADOR, atividadesDosPastos, chaveDoOperador, diasDoPeriodo, etapasEmAndamento, filtrarLancamentosDoMapa,
  filtrarServicosDoMapa, filtroDaListaDeAtividades, filtroDeAtividadeLigado, filtroDePastoLigado, opcoesDosFiltrosDeAtividade,
  pastoPassaNosFiltros, resumoDasAtividades, servicosEmAndamento, tiposPorId,
} from '@/domain/atividades/filtrosAtividadesMapa';
import { painelDoFoco } from '@/lib/mapaFoco';
import { CAMPOS_DO_PAINEL_FILTROS, PADRAO_FILTROS_MAPA, normalizarFiltrosMapa, preferenciaAplicada } from '@/lib/mapaGeralFiltrosStorage';
import MapaFiltrosAvancados from '@/components/mapa/MapaFiltrosAvancados';
import { MapaFiltrosHeaderRightCtx } from '@/components/mapa/MapaFiltrosPainel';

afterEach(() => cleanup());

const HOJE = '2026-12-21';
const TIPOS = tiposPorId([
  { id: 'rc', nome: 'Roçada', grupo_atividade_nome: 'Manutenção de pasto' },
  { id: 'ad', nome: 'Adubação', grupo_atividade_nome: 'Fertilidade' },
  { id: 'cx', nome: 'Conserto' },
]);
const L = [
  { chave: 'l1', area_id: 'a1', tipo_id: 'rc', tipo_nome: 'Roçada', data: '2026-12-20', operador_id: 'p1', operador_nome: 'Zé', maquinas: [{ bem_id: 'b1', bem_nome: 'Trator' }] },
  { chave: 'l2', area_id: 'a2', tipo_id: 'ad', tipo_nome: 'Adubação', data: '2026-11-01', operador_id: null, operador_nome: '', maquinas: [{ bem_id: 'b2', operador_id: 'p2', operador_nome: 'Ana' }] },
  { chave: 'l3', area_id: 'a2', tipo_id: 'cx', tipo_nome: 'Conserto', data: '2026-06-01', operador_id: null, operador_nome: '', maquinas: [] },
  { chave: 'l4', area_id: null, centro_custo_id: 'cc', tipo_id: 'rc', tipo_nome: 'Roçada', data: '2026-12-15', operador_id: 'p1', operador_nome: 'Zé', maquinas: [] },
];
const chaves = (lista) => lista.map((i) => i.chave);
const filtra = (f) => chaves(filtrarLancamentosDoMapa(L, f, { hoje: HOJE, tipos: TIPOS }));

describe('D-PROD-646 — filtros da aba Atividades (puro)', () => {
  it('ATV-01 grupo e tipo', () => {
    expect(filtrarLancamentosDoMapa(L, {}, { hoje: HOJE, tipos: TIPOS }), 'sem filtro: a mesma lista').toBe(L);
    expect(filtra({ filtroAtividadeGrupo: ['Manutenção de pasto'] })).toEqual(['l1', 'l4']);
    expect(filtra({ filtroAtividadeGrupo: [SEM_GRUPO] }), 'tipo sem grupo').toEqual(['l3']);
    expect(filtra({ filtroAtividadeTipo: ['ad', 'cx'] })).toEqual(['l2', 'l3']);
    expect(filtra({ filtroAtividadeGrupo: ['Fertilidade'], filtroAtividadeTipo: ['rc'] }), 'os filtros somam').toEqual([]);
  });

  it('ATV-01b tipo desativado depois de usado continua no grupo dele', () => {
    const tipos = tiposPorId([{ id: 'rc', nome: 'Roçada', grupo_atividade_nome: 'Manutenção de pasto', ativo: false }]);
    const so = chaves(filtrarLancamentosDoMapa(L, { filtroAtividadeGrupo: ['Manutenção de pasto'] }, { hoje: HOJE, tipos }));
    expect(so).toEqual(['l1', 'l4']);
  });
  it('ATV-02 operador: o do lançamento ou o de uma máquina; "Sem operador"', () => {
    expect(chaveDoOperador('p1', 'Zé')).toBe('id:p1');
    expect(chaveDoOperador('', 'zé')).toBe('nome:ZÉ');
    expect(chaveDoOperador(null, '')).toBe(SEM_OPERADOR);
    expect(filtra({ filtroAtividadeOperador: ['id:p1'] })).toEqual(['l1', 'l4']);
    expect(filtra({ filtroAtividadeOperador: ['id:p2'] }), 'o operador da máquina conta').toEqual(['l2']);
    expect(filtra({ filtroAtividadeOperador: [SEM_OPERADOR] })).toEqual(['l3']);
  });

  it('ATV-03 máquina', () => {
    expect(filtra({ filtroAtividadeMaquina: ['b2'] })).toEqual(['l2']);
    expect(filtra({ filtroAtividadeMaquina: ['b1', 'b2'] })).toEqual(['l1', 'l2']);
  });

  it('ATV-04 período', () => {
    expect(diasDoPeriodo('todos')).toBeNull();
    expect(diasDoPeriodo(['7', '90'])).toBe(90);
    expect(filtra({ filtroAtividadePeriodo: ['7'] }), 'hoje e os 6 dias antes').toEqual(['l1', 'l4']);
    expect(filtra({ filtroAtividadePeriodo: ['7', '90'] })).toEqual(['l1', 'l2', 'l4']);
    expect(chaves(filtrarLancamentosDoMapa(L, { filtroAtividadePeriodo: ['7'] }, { hoje: '', tipos: TIPOS })), 'sem o hoje da fazenda não há como contar').toEqual([]);
  });

  it('ATV-05 situação: em andamento · feita · sem atividade', () => {
    const escala = [
      { servico_id: 's1', area_id: 'a3', tipo_atividade_id: 'rc', bem_id: 'b1', operador_id: 'p1', ativo: true },
      { servico_id: 's2', area_id: 'a1', tipo_atividade_id: 'rc', bem_id: 'b1', operador_id: 'p1', ativo: true },
      { servico_id: 's3', area_id: 'a4', tipo_atividade_id: 'rc', bem_id: 'b1', operador_id: 'p1', ativo: false },
    ];
    const servicos = servicosEmAndamento(escala, [{ servico_id: 's2' }]);
    expect(servicos.map((m) => m.servico_id), 'o concluído e o tirado saem').toEqual(['s1']);
    expect(filtrarServicosDoMapa(servicos, { filtroAtividadeTipo: ['ad'] }, TIPOS)).toEqual([]);
    expect(filtrarServicosDoMapa(servicos, { filtroAtividadeOperador: ['id:p1'], filtroAtividadeMaquina: ['b1'] }, TIPOS)).toHaveLength(1);
    const processos = [
      { situacao: 'ABERTO', area_id: 'a4', etapas: [{ situacao: 'EM_ANDAMENTO', tipo_atividade_id: 'ad' }, { situacao: 'PENDENTE', tipo_atividade_id: 'rc' }] },
      { situacao: 'FECHADO', area_id: 'a5', etapas: [{ situacao: 'EM_ANDAMENTO', tipo_atividade_id: 'ad' }] },
    ];
    expect(etapasEmAndamento(processos, {}, TIPOS)).toEqual([{ area_id: 'a4', tipo_id: 'ad' }]);
    expect(etapasEmAndamento(processos, { filtroAtividadeOperador: ['id:p1'] }, TIPOS), 'a etapa não diz o operador').toEqual([]);
    const areas = ['a1', 'a2', 'a3', 'a4', 'a5'].map((id) => ({ id }));
    const { porArea } = atividadesDosPastos({ areas, lancamentos: L, servicos, etapas: etapasEmAndamento(processos, {}, TIPOS), hoje: HOJE });
    expect([...porArea.entries()].map(([id, v]) => [id, v.situacao])).toEqual([
      ['a1', 'feita'], ['a2', 'feita'], ['a3', 'em_andamento'], ['a4', 'em_andamento'], ['a5', 'sem_atividade'],
    ]);
    expect(porArea.get('a2')?.ultima?.tipo_nome, 'a última do pasto').toBe('ADUBAÇÃO');
    expect(pastoPassaNosFiltros(porArea.get('a3'), { filtroAtividadeSituacao: ['em_andamento'] })).toBe(true);
    expect(pastoPassaNosFiltros(porArea.get('a1'), { filtroAtividadeSituacao: ['em_andamento', 'sem_atividade'] })).toBe(false);
  });

  it('ATV-06 última atividade e o resumo de baixo', () => {
    const areas = ['a1', 'a2', 'a3'].map((id) => ({ id }));
    const { porArea } = atividadesDosPastos({ areas, lancamentos: L, hoje: HOJE });
    expect(pastoPassaNosFiltros(porArea.get('a1'), { filtroAtividadeUltima: ['recente'] })).toBe(true);
    expect(pastoPassaNosFiltros(porArea.get('a2'), { filtroAtividadeUltima: ['media'] }), '50 dias').toBe(true);
    expect(pastoPassaNosFiltros(porArea.get('a3'), { filtroAtividadeUltima: ['sem'] })).toBe(true);
    expect(pastoPassaNosFiltros(porArea.get('a3'), { filtroAtividadeUltima: ['recente', 'media', 'antiga'] }), '"com atividade"').toBe(false);
    expect(filtroDePastoLigado({ filtroAtividadeUltima: 'todas' })).toBe(false);
    expect(filtroDePastoLigado({ filtroAtividadeSituacao: ['feita'] })).toBe(true);
    expect(filtroDeAtividadeLigado({ filtroAtividadeMaquina: ['b1'] })).toBe(true);
    expect(filtroDeAtividadeLigado({})).toBe(false);
    // Com o filtro de tipo "Conserto" (só no A2, há mais de 90 dias): a1 sem atividade.
    const soConserto = atividadesDosPastos({ areas, lancamentos: filtrarLancamentosDoMapa(L, { filtroAtividadeTipo: ['cx'] }, { hoje: HOJE, tipos: TIPOS }), hoje: HOJE });
    expect(soConserto.porArea.get('a2')?.ultima?.faixa).toBe('antiga');
    expect(resumoDasAtividades(areas, soConserto.porArea)).toEqual({ emAndamento: 0, feitas: 1, semAtividade: 2 });
    expect(resumoDasAtividades([], soConserto.porArea)).toEqual({ emAndamento: 0, feitas: 0, semAtividade: 0 });
  });

  it('ATV-07 opções dos filtros', () => {
    const op = opcoesDosFiltrosDeAtividade({
      tipos: [{ id: 'rc', nome: 'Roçada', grupo_atividade_nome: 'Manutenção de pasto' }, { id: 'cx', nome: 'Conserto' }],
      lancamentos: L,
      servicos: [{ tipo_atividade_id: 'rc', bem_id: 'b9', bem_nome: 'Grade', operador_id: 'p9', operador_nome: 'Lia' }],
    });
    expect(op.grupos).toEqual([{ value: 'Manutenção de pasto', label: 'Manutenção de pasto' }, { value: SEM_GRUPO, label: 'Outras' }]);
    expect(op.tipos.map((t) => t.label)).toEqual(['Adubação', 'Conserto', 'Roçada']);
    expect(op.operadores).toEqual([
      { value: 'id:p2', label: 'ANA' }, { value: 'id:p9', label: 'LIA' }, { value: 'id:p1', label: 'ZÉ' }, { value: SEM_OPERADOR, label: 'Sem operador' },
    ]);
    expect(op.maquinas).toEqual([{ value: 'b9', label: 'GRADE' }, { value: 'b2', label: 'Máquina' }, { value: 'b1', label: 'TRATOR' }]);
  });

  it('ATV-08 lista da aba', () => {
    const semArea = filtroDaListaDeAtividades({ filtros: {}, hoje: HOJE, tipos: TIPOS, areaIds: null });
    expect(semArea.ligado, 'nada ligado: a lista inteira').toBe(false);
    const porTipo = filtroDaListaDeAtividades({ filtros: { filtroAtividadeTipo: ['rc'] }, hoje: HOJE, tipos: TIPOS, areaIds: null });
    expect(porTipo.ligado).toBe(true);
    expect(chaves(porTipo.lancamentos(L)), 'sem filtro de área o sem-áreas fica').toEqual(['l1', 'l4']);
    const porArea = filtroDaListaDeAtividades({ filtros: { filtroAtividadeTipo: ['rc'] }, hoje: HOJE, tipos: TIPOS, areaIds: new Set(['a1']) });
    expect(chaves(porArea.lancamentos(L)), 'com filtro de área, só os pastos do mapa').toEqual(['l1']);
    expect(porArea.servicos([{ area_id: 'a1', tipo_atividade_id: 'rc' }, { area_id: 'a2', tipo_atividade_id: 'rc' }, { area_id: 'a1', tipo_atividade_id: 'ad' }])).toEqual([{ area_id: 'a1', tipo_atividade_id: 'rc' }]);
  });

  it('ATV-09 preferência por aba', () => {
    const campos = ['filtroAtividadeGrupo', 'filtroAtividadeTipo', 'filtroAtividadeOperador', 'filtroAtividadeMaquina', 'filtroAtividadePeriodo', 'filtroAtividadeSituacao', 'filtroAtividadeUltima'];
    for (const k of campos) {
      expect(CAMPOS_DO_PAINEL_FILTROS, k).toContain(k);
      expect(typeof PADRAO_FILTROS_MAPA[k], k).toBe('string');
    }
    const st = normalizarFiltrosMapa({ filtroAtividadeTipo: ['rc', 'rc', 'todos', ''], filtroAtividadeUltima: 'sem', filtroAtividadeMaquina: 5 });
    expect(st.filtroAtividadeTipo, 'lista sem repetidos nem o "todos"').toEqual(['rc']);
    expect(st.filtroAtividadeUltima, 'texto antigo vale').toBe('sem');
    expect(st.filtroAtividadeMaquina, 'tipo errado: padrão').toBe('todas');
    expect(normalizarFiltrosMapa({}).filtroAtividadeSituacao).toBe('todas');
    // Sem "Ver filtros e camadas", o mapa aplica o padrão (a preferência fica guardada).
    expect(preferenciaAplicada({ ...st, filtroAtividadeTipo: ['rc'] }, { podeFiltrar: false, podeColorir: false }).filtroAtividadeTipo).toBe('todos');
    // Só a aba Atividades mostra e aplica os filtros de atividade.
    for (const foco of ['lotes', 'areas', 'pontos', 'tarefas']) expect(painelDoFoco(foco).filtrosDeAtividade, foco).toBe(false);
    expect(painelDoFoco('atividades').filtrosDeAtividade).toBe(true);
  });
});

describe('D-PROD-646 — painel de filtros da aba Atividades', () => {
  const montar = (foco, extra = {}) => {
    const setters = {
      setFiltroAtividadeGrupo: vi.fn(), setFiltroAtividadeTipo: vi.fn(), setFiltroAtividadeOperador: vi.fn(),
      setFiltroAtividadeMaquina: vi.fn(), setFiltroAtividadePeriodo: vi.fn(), setFiltroAtividadeSituacao: vi.fn(),
      setFiltroAtividadeUltima: vi.fn(), setFiltroSetor: vi.fn(), setFiltroTarefaStatus: vi.fn(),
    };
    let acaoDireita = null;
    render(
      <MapaFiltrosHeaderRightCtx.Provider value={(no) => { acaoDireita = no; }}>
        <MapaFiltrosAvancados
          foco={foco}
          filtroSetor="todos"
          filtroTipoCultura="todas" filtroTipoPastagem="todas"
          filtroCategoria="todas" filtroSistema="todos" filtroIdentificador="todos" filtroStatus="todos" filtroAlertaTipo="todos"
          filtroTarefaStatus="todos" filtroTarefaPrioridade="todas" filtroTarefaResponsavel="todos" filtroTarefaPrazo="todos"
          opcoesAtividade={{ grupos: [{ value: 'G', label: 'G' }], tipos: [{ value: 'rc', label: 'Roçada' }], operadores: [], maquinas: [{ value: 'b1', label: 'TRATOR' }] }}
          mostrarCores={false}
          {...setters}
          {...extra}
        />
      </MapaFiltrosHeaderRightCtx.Provider>,
    );
    return { setters, acaoDireita: () => acaoDireita };
  };

  it('ATV-10 só na aba Atividades, com os sete filtros; o Limpar zera os da aba (e o setor)', () => {
    const { setters, acaoDireita } = montar('atividades', { filtroAtividadeTipo: ['rc'] });
    const grupo = document.querySelector('[data-mk-filtros-atividades]');
    expect(grupo).not.toBeNull();
    for (const rotulo of ['Grupo de atividade', 'Tipo de atividade', 'Operador', 'Máquina', 'Período', 'Situação', 'Última atividade']) {
      expect(screen.getByLabelText(rotulo), rotulo).toBeInTheDocument();
    }
    expect(document.querySelector('[data-mk-filtros-tarefas]'), 'nada da aba Tarefas').toBeNull();
    const limpar = acaoDireita();
    expect(limpar).not.toBeNull();
    render(limpar);
    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    expect(setters.setFiltroAtividadeTipo).toHaveBeenCalledWith('todos');
    expect(setters.setFiltroAtividadeMaquina).toHaveBeenCalledWith('todas');
    expect(setters.setFiltroAtividadeUltima).toHaveBeenCalledWith('todas');
    expect(setters.setFiltroSetor).toHaveBeenCalledWith('todos');
    expect(setters.setFiltroTarefaStatus, 'os da aba Tarefas não mudam').not.toHaveBeenCalled();
  });

  it('ATV-10b nas outras abas não aparecem e o Limpar não mexe neles', () => {
    for (const foco of ['lotes', 'areas', 'pontos', 'tarefas']) {
      const { setters } = montar(foco, { filtroSetor: ['s1'] });
      expect(document.querySelector('[data-mk-filtros-atividades]'), foco).toBeNull();
      cleanup();
      expect(setters.setFiltroAtividadeTipo).not.toHaveBeenCalled();
    }
  });

  it('ATV-11 visual: "Filtros de atividades" no mesmo desenho dos outros grupos, na ordem situação → quando → o quê → quem', () => {
    montar('atividades');
    const grupo = document.querySelector('[data-mk-filtros-atividades]');
    expect(grupo.className).toContain('mk-map-filter-section--fields');
    expect(grupo.querySelector('.mk-map-filter-heading').textContent).toBe('Filtros de atividades');
    expect([...grupo.querySelectorAll('label')].map((l) => l.textContent)).toEqual([
      'Situação', 'Última atividade', 'Período', 'Grupo de atividade', 'Tipo de atividade', 'Operador', 'Máquina',
    ]);
    expect(screen.queryByText('Filtros de Atividades')).toBeNull();
    expect(screen.queryByText('DEMARCAR ÁREAS POR'), 'sem o seletor de cor na aba').toBeNull();
  });
});

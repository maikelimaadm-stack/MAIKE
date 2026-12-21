/**
 * D-PROD-326 / D-PROD-642 — filtros e camadas por aba do Mapa Geral (Lotes · Áreas · Pontos · Tarefas · Atividades):
 * cada aba com as suas coisas; o Setor é o filtro geral e aparece em todas.
 *
 * ABA-01 `painelDoFoco`: camadas e grupos de filtro de cada aba (o mesmo objeto a cada chamada)
 * ABA-02 `filtrarTarefasDoMapa`: situação, prioridade, responsável (e "sem responsável") e "só atrasadas"
 * ABA-03 `responsaveisDasTarefas`: em ordem, sem repetir, "Sem responsável" no fim
 * ABA-04 preferências: os filtros de tarefa são salvos e voltam (lista ou texto antigo)
 * ABA-05 painel na aba Tarefas: só os filtros de tarefa (com o setor); o "limpar" não mexe nos filtros de lote
 * ABA-05b–e painel nas abas Pontos, Áreas e Lotes; o Setor em todas as abas
 * ABA-06 painel sem aba (uso solto): tudo, como antes
 * ABA-07 `filtrarPontosReferenciaPorArea`: pontos de referência seguem os filtros de área
 * ABA-08 `tipoDoPontoNoFiltro` e `opcoesDeTipoDePonto`: o filtro "Tipo de ponto" da aba Pontos
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { painelDoFoco } from '@/lib/mapaFoco';
import {
  filtrarTarefasDoMapa, responsaveisDasTarefas, SEM_RESPONSAVEL,
  filtrarPontosReferenciaPorArea, tipoDoPontoNoFiltro, opcoesDeTipoDePonto, TIPO_PONTO_COCHO, TIPO_PONTO_DEPOSITO,
} from '@/domain/mapa/mapaGeralDerivados';
import { normalizarFiltrosMapa, PADRAO_FILTROS_MAPA, CAMPOS_DO_PAINEL_FILTROS } from '@/lib/mapaGeralFiltrosStorage';
import MapaFiltrosAvancados from '@/components/mapa/MapaFiltrosAvancados';
import { MapaFiltrosHeaderRightCtx } from '@/components/mapa/MapaFiltrosPainel';

afterEach(() => cleanup());

describe('D-PROD-326 — filtros e camadas por aba', () => {
  it('ABA-01 cada aba com as suas camadas e os seus filtros (D-PROD-642: Lotes · Áreas · Pontos · Tarefas · Atividades)', () => {
    // Lotes: só o Setor dos filtros de área (cultura e pastagem foram para a aba Áreas)
    expect(painelDoFoco('lotes')).toMatchObject({ filtrosDeArea: 'setor', filtrosDeLote: true, filtrosDeTarefa: false, filtrosDePonto: false });
    expect(painelDoFoco('lotes').camadas).toEqual(['areas', 'nomes', 'hectares', 'pontos', 'linhas', 'lotes', 'alertas', 'localizacao']);
    // Áreas (antes "pastos"): todos os filtros de área, sem cochos e depósitos nas camadas
    expect(painelDoFoco('areas')).toMatchObject({ filtrosDeArea: 'todos', filtrosDeLote: false, filtrosDeTarefa: false, filtrosDePonto: false });
    expect(painelDoFoco('areas').camadas).toEqual(['areas', 'nomes', 'hectares', 'pontos', 'linhas', 'localizacao']);
    expect(painelDoFoco('pastos'), 'o id antigo vale como Áreas').toBe(painelDoFoco('areas'));
    // Pontos: o Setor e o tipo de ponto; cochos e depósitos nas camadas
    expect(painelDoFoco('pontos')).toMatchObject({ filtrosDeArea: 'setor', filtrosDeLote: false, filtrosDeTarefa: false, filtrosDePonto: true });
    expect(painelDoFoco('pontos').camadas).toEqual(['areas', 'nomes', 'pontos', 'linhas', 'cochos', 'depositos', 'localizacao']);
    expect(painelDoFoco('tarefas')).toMatchObject({ filtrosDeArea: 'setor', filtrosDeLote: false, filtrosDeTarefa: true, filtrosDePonto: false });
    expect(painelDoFoco('tarefas').camadas).toEqual(['areas', 'nomes', 'linhas', 'pontos', 'localizacao']);
    expect(painelDoFoco('atividades')).toMatchObject({ filtrosDeArea: 'setor', filtrosDeLote: false, filtrosDeTarefa: false, filtrosDePonto: false });
    expect(painelDoFoco('atividades').camadas).toEqual(['areas', 'nomes', 'hectares', 'linhas', 'pontos', 'localizacao']);
    for (const foco of ['lotes', 'areas', 'pontos', 'tarefas', 'atividades']) {
      expect(painelDoFoco(foco).camadas, foco).not.toContain('tarefas');
      expect(typeof painelDoFoco(foco).filtrosDePonto, foco).toBe('boolean');
    }
    expect(painelDoFoco('outro')).toBe(painelDoFoco('lotes'));
    expect(Object.isFrozen(painelDoFoco('tarefas'))).toBe(true);
  });

  it('ABA-02 filtros de tarefa', () => {
    const hoje = '2026-11-26';
    const T = [
      { id: 'a', status: 'Pendente', prioridade: 'Alta', responsavel: 'JOÃO', data_prevista: '2026-11-20' },
      { id: 'b', status: 'Em Andamento', prioridade: 'media', responsavel: 'MARIA', data_prevista: '2026-11-26' },
      { id: 'c', status: 'Pendente', prioridade: 'Baixa', responsavel: '', data_prevista: null },
    ];
    const ids = (f) => filtrarTarefasDoMapa(T, { hoje, ...f }).map((t) => t.id);
    expect(filtrarTarefasDoMapa(T, { filtroTarefaStatus: 'todos', filtroTarefaPrioridade: 'todas', filtroTarefaResponsavel: 'todos', filtroTarefaPrazo: 'todos' })).toBe(T);
    expect(ids({ filtroTarefaStatus: ['Em Andamento'] })).toEqual(['b']);
    expect(ids({ filtroTarefaPrioridade: ['Média'] }), 'a prioridade é normalizada').toEqual(['b']);
    expect(ids({ filtroTarefaResponsavel: ['JOÃO', SEM_RESPONSAVEL] })).toEqual(['a', 'c']);
    expect(ids({ filtroTarefaPrazo: ['atrasadas'] }), 'vencer hoje ainda não é atraso').toEqual(['a']);
    expect(ids({ filtroTarefaPrazo: 'atrasadas', filtroTarefaPrioridade: ['Baixa'] })).toEqual([]);
  });

  it('ABA-03 responsáveis das tarefas', () => {
    expect(responsaveisDasTarefas([{ responsavel: 'MARIA' }, { responsavel: ' JOÃO ' }, { responsavel: 'MARIA' }, {}])).toEqual([
      { valor: 'JOÃO', rotulo: 'JOÃO' },
      { valor: 'MARIA', rotulo: 'MARIA' },
      { valor: SEM_RESPONSAVEL, rotulo: 'Sem responsável' },
    ]);
    expect(responsaveisDasTarefas([])).toEqual([]);
  });

  it('ABA-04 preferências dos filtros de tarefa', () => {
    expect(PADRAO_FILTROS_MAPA).toMatchObject({ filtroTarefaStatus: 'todos', filtroTarefaPrioridade: 'todas', filtroTarefaResponsavel: 'todos', filtroTarefaPrazo: 'todos' });
    for (const k of ['filtroTarefaStatus', 'filtroTarefaPrioridade', 'filtroTarefaResponsavel', 'filtroTarefaPrazo']) expect(CAMPOS_DO_PAINEL_FILTROS, k).toContain(k);
    const st = normalizarFiltrosMapa({ filtroTarefaStatus: ['Pendente', 'Pendente', 'todos'], filtroTarefaPrioridade: 'Alta', filtroTarefaResponsavel: [], filtroTarefaPrazo: 7 });
    expect(st.filtroTarefaStatus).toEqual(['Pendente']);
    expect(st.filtroTarefaPrioridade).toBe('Alta');
    expect(st.filtroTarefaResponsavel).toBe('todos');
    expect(st.filtroTarefaPrazo).toBe('todos');
  });

  it('ABA-04b preferências novas da D-PROD-642: ocupação, tipo de ponto e a cor da aba Áreas', () => {
    expect(PADRAO_FILTROS_MAPA).toMatchObject({ filtroOcupacao: 'todas', filtroTipoPonto: 'todos', modoColoracaoAreas: 'padrao' });
    expect(CAMPOS_DO_PAINEL_FILTROS).toContain('filtroOcupacao');
    expect(CAMPOS_DO_PAINEL_FILTROS).toContain('filtroTipoPonto');
    const st = normalizarFiltrosMapa({ filtroOcupacao: ['ocupada', 'ocupada', 'todas'], filtroTipoPonto: ['Cocho', 'todos'] });
    expect(st.filtroOcupacao).toEqual(['ocupada']);
    expect(st.filtroTipoPonto).toEqual(['Cocho']);
    expect(normalizarFiltrosMapa({ filtroOcupacao: [], filtroTipoPonto: 5 })).toMatchObject({ filtroOcupacao: 'todas', filtroTipoPonto: 'todos' });
    // preferência antiga, sem a cor da aba Áreas: a cor que valia em todas as abas passa a valer também lá
    expect(normalizarFiltrosMapa({ modoColoracao: 'ocupacao' })).toMatchObject({ modoColoracao: 'ocupacao', modoColoracaoAreas: 'ocupacao' });
    // com as duas salvas, cada aba fica com a sua
    expect(normalizarFiltrosMapa({ modoColoracao: 'ua_ha', modoColoracaoAreas: 'forragem' })).toMatchObject({ modoColoracao: 'ua_ha', modoColoracaoAreas: 'forragem' });
    expect(normalizarFiltrosMapa({}).modoColoracaoAreas).toBe('padrao');
  });

  const montarPainel = (props) => {
    const setters = new Proxy({}, { get: (alvo, k) => (alvo[k] ||= vi.fn()) });
    let acao = null;
    render(
      <MapaFiltrosHeaderRightCtx.Provider value={(a) => { acao = a; }}>
        <MapaFiltrosAvancados
          showAreas showNomesAreas showHectaresAreas showPontos showLinhas showLotes showTarefas showCochos showDepositos showAlertas showUserLocation
          filtroCategoria={['BOI']} setFiltroCategoria={setters.setFiltroCategoria}
          filtroIdentificador="todos" setFiltroIdentificador={setters.setFiltroIdentificador}
          filtroStatus="todos" setFiltroStatus={setters.setFiltroStatus}
          filtroSistema="todos" setFiltroSistema={setters.setFiltroSistema}
          filtroAlertaTipo="todos" setFiltroAlertaTipo={setters.setFiltroAlertaTipo}
          filtroPesoMin={null} setFiltroPesoMin={setters.setFiltroPesoMin}
          filtroPesoMax={null} setFiltroPesoMax={setters.setFiltroPesoMax}
          filtroSetor="todos" setFiltroSetor={setters.setFiltroSetor}
          filtroTipoCultura="todas" setFiltroTipoCultura={setters.setFiltroTipoCultura}
          filtroTipoPastagem="todas" setFiltroTipoPastagem={setters.setFiltroTipoPastagem}
          setores={[{ id: 's1', nome: 'SETOR 1' }]}
          mostrarCores={false}
          {...props}
        />
      </MapaFiltrosHeaderRightCtx.Provider>
    );
    return { setters, acao: () => acao };
  };

  it('ABA-05 aba Tarefas: só os filtros de tarefa; o "limpar" não mexe no filtro de lote', () => {
    const setStatus = vi.fn();
    const { setters, acao } = montarPainel({ foco: 'tarefas', filtroTarefaStatus: ['Pendente'], setFiltroTarefaStatus: setStatus, responsaveisTarefa: [{ valor: 'JOÃO', rotulo: 'JOÃO' }] });
    expect(screen.getByText('Filtros de Tarefas')).toBeTruthy();
    for (const campo of ['Setor', 'Situação', 'Prioridade', 'Responsável', 'Prazo']) expect(screen.getByRole('combobox', { name: campo }), campo).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Tipo de Cultura' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Categoria' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Lotes' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Cochos' })).toBeNull();
    // D-PROD-642: o Setor é o filtro geral, no grupo "Filtros de Áreas", não mais dentro de "Filtros de Tarefas"
    const grupoTarefas = document.querySelector('[data-mk-filtros-tarefas]');
    expect(within(grupoTarefas).queryByRole('combobox', { name: 'Setor' })).toBeNull();
    expect(within(grupoTarefas).getByRole('combobox', { name: 'Situação' })).toBeTruthy();
    expect(screen.getByText('Filtros de Áreas')).toBeTruthy();

    // O filtro de lote ligado (BOI) não conta aqui; o de tarefa conta e o "limpar" só limpa os da aba.
    render(acao());
    const limpar = screen.getByRole('button', { name: 'Limpar filtros' });
    expect(limpar.hasAttribute('disabled')).toBe(false);
    fireEvent.click(limpar);
    expect(setStatus).toHaveBeenCalledWith('todos');
    expect(setters.setFiltroSetor).toHaveBeenCalledWith('todos');
    expect(setters.setFiltroCategoria).not.toHaveBeenCalled();
    expect(setters.setFiltroTipoCultura).not.toHaveBeenCalled();
  });

  it('ABA-05b aba Pontos: Setor e tipo de ponto; só o filtro de lote ligado não acende o "limpar"', () => {
    const { acao } = montarPainel({ foco: 'pontos', tiposPonto: [{ value: 'Cocho', label: 'Cocho' }, { value: 'Depósito', label: 'Depósito' }, { value: 'Bebedouro', label: 'Bebedouro' }] });
    expect(screen.queryByText('Filtros de Categorias de Manejo')).toBeNull();
    expect(screen.queryByText('Filtros de Tarefas')).toBeNull();
    expect(screen.getByRole('switch', { name: 'Cochos' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Depósitos' })).toBeTruthy();
    expect(screen.queryByRole('switch', { name: 'Lotes' })).toBeNull();
    expect(screen.getByText('Filtros de Áreas')).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Setor' })).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Tipo de Cultura' })).toBeNull();
    expect(screen.getByText('Filtros de Pontos')).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Tipo de ponto' })).toBeTruthy();
    render(acao());
    expect(screen.getByRole('button', { name: 'Limpar filtros' }).hasAttribute('disabled')).toBe(true);
  });

  it('ABA-05c aba Pontos: o tipo de ponto ligado acende o "limpar", que limpa o tipo e o setor e não mexe no lote', () => {
    const setTipo = vi.fn();
    const { setters, acao } = montarPainel({ foco: 'pontos', filtroTipoPonto: ['Cocho'], setFiltroTipoPonto: setTipo });
    render(acao());
    const limpar = screen.getByRole('button', { name: 'Limpar filtros' });
    expect(limpar.hasAttribute('disabled')).toBe(false);
    fireEvent.click(limpar);
    expect(setTipo).toHaveBeenCalledWith('todos');
    expect(setters.setFiltroSetor).toHaveBeenCalledWith('todos');
    expect(setters.setFiltroCategoria).not.toHaveBeenCalled();
    expect(setters.setFiltroTipoCultura).not.toHaveBeenCalled();
  });

  it('ABA-05d aba Áreas: setor, uso da área, pastagem e ocupação; o "limpar" limpa os quatro', () => {
    const setOcupacao = vi.fn();
    const { setters, acao } = montarPainel({ foco: 'areas', filtroOcupacao: ['livre'], setFiltroOcupacao: setOcupacao });
    for (const campo of ['Setor', 'Tipo de Cultura', 'Tipo de Pastagem', 'Ocupação']) expect(screen.getByRole('combobox', { name: campo }), campo).toBeTruthy();
    expect(screen.queryByText('Filtros de Categorias de Manejo')).toBeNull();
    expect(screen.queryByText('Filtros de Pontos')).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Cochos' })).toBeNull();
    render(acao());
    const limpar = screen.getByRole('button', { name: 'Limpar filtros' });
    expect(limpar.hasAttribute('disabled'), 'a ocupação ligada conta').toBe(false);
    fireEvent.click(limpar);
    expect(setOcupacao).toHaveBeenCalledWith('todas');
    expect(setters.setFiltroSetor).toHaveBeenCalledWith('todos');
    expect(setters.setFiltroTipoCultura).toHaveBeenCalledWith('todas');
    expect(setters.setFiltroTipoPastagem).toHaveBeenCalledWith('todas');
    expect(setters.setFiltroCategoria).not.toHaveBeenCalled();
  });

  it('ABA-05e aba Lotes: o Setor fica, cultura e pastagem saem; o Setor aparece em todas as abas', () => {
    const { setters, acao } = montarPainel({ foco: 'lotes', filtroSetor: ['s1'] });
    expect(screen.getByRole('combobox', { name: 'Setor' })).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Tipo de Cultura' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Tipo de Pastagem' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Ocupação' })).toBeNull();
    expect(screen.getByText('Filtros de Categorias de Manejo')).toBeTruthy();
    render(acao());
    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    expect(setters.setFiltroSetor).toHaveBeenCalledWith('todos');
    expect(setters.setFiltroTipoCultura).not.toHaveBeenCalled();
    cleanup();
    for (const foco of ['lotes', 'areas', 'pontos', 'tarefas', 'atividades']) {
      montarPainel({ foco });
      expect(screen.getByRole('combobox', { name: 'Setor' }), foco).toBeTruthy();
      cleanup();
    }
    // sem "Ver áreas", o Setor não aparece em aba nenhuma
    montarPainel({ foco: 'tarefas', permissions: { visualizar_areas: false } });
    expect(screen.queryByRole('combobox', { name: 'Setor' })).toBeNull();
  });

  it('ABA-06 sem aba: tudo, como antes', () => {
    montarPainel({});
    expect(screen.getByText('Filtros de Áreas')).toBeTruthy();
    expect(screen.getByText('Filtros de Categorias de Manejo')).toBeTruthy();
    expect(screen.queryByText('Filtros de Tarefas')).toBeNull();
    expect(screen.getByRole('switch', { name: 'Tarefas' })).toBeTruthy();
  });

  it('ABA-07 pontos de referência seguem os filtros de área, como os cochos', () => {
    const P = [
      { id: 'p1', area_vinculada_ids: ['a1', 'a2'] },
      { id: 'p2', area_vinculada_id: 'a3' },
      { id: 'p3', setor_id: 's1' },
      { id: 'p4', setor_id: 's2' },
      { id: 'p5' },
    ];
    const ids = (ctx) => filtrarPontosReferenciaPorArea(P, ctx).map((p) => p.id);
    // sem filtro de área: todos, a mesma lista
    expect(filtrarPontosReferenciaPorArea(P, { filtroSetor: 'todos', filtroAreaAtivo: false, areaIdsFiltrados: new Set() })).toBe(P);
    // com filtro de setor: ligado a pasto vale o pasto; sem pasto vale o setor do ponto; sem setor some
    expect(ids({ filtroSetor: ['s1'], filtroAreaAtivo: true, areaIdsFiltrados: new Set(['a2']) })).toEqual(['p1', 'p3']);
    // filtro de área sem setor (ex.: tipo de cultura): o ponto sem pasto fica
    expect(ids({ filtroSetor: 'todos', filtroAreaAtivo: true, areaIdsFiltrados: new Set(['a3']) })).toEqual(['p2', 'p3', 'p4', 'p5']);
  });

  it('ABA-08 tipo de ponto do filtro e as opções da aba Pontos', () => {
    expect(tipoDoPontoNoFiltro({ categoria_ponto: 'DEPOSITO' }, 'suplementacao')).toBe('Depósito');
    expect(tipoDoPontoNoFiltro({ categoria_ponto: 'COCHO' }, 'suplementacao')).toBe('Cocho');
    expect(tipoDoPontoNoFiltro({}, 'suplementacao')).toBe('Cocho');
    expect(tipoDoPontoNoFiltro({ tipo: 'BEBEDOURO' }, 'referencia')).toBe('Bebedouro');
    expect(tipoDoPontoNoFiltro({ tipo: '  porteira ' }, 'referencia')).toBe('Porteira');
    expect(tipoDoPontoNoFiltro({ tipo: '' }, 'referencia')).toBe('Outro');
    expect(tipoDoPontoNoFiltro(null, 'referencia')).toBe('Outro');
    // cocho e depósito primeiro; depois os outros tipos em ordem, sem repetir
    expect(opcoesDeTipoDePonto([{ tipo: 'porteira' }, { tipo: 'Bebedouro' }, { tipo: 'BEBEDOURO' }, { tipo: 'cocho' }, {}])).toEqual([
      { value: 'Cocho', label: 'Cocho' },
      { value: 'Depósito', label: 'Depósito' },
      { value: 'Bebedouro', label: 'Bebedouro' },
      { value: 'Outro', label: 'Outro' },
      { value: 'Porteira', label: 'Porteira' },
    ]);
    expect(opcoesDeTipoDePonto(undefined).map((o) => o.value)).toEqual([TIPO_PONTO_COCHO, TIPO_PONTO_DEPOSITO]);
  });
});

/**
 * D-PROD-398 — regras da tarefa no aparelho, conferidas contra as do servidor (D-PROD-392).
 *
 * TR-01 a tabela de transições é a mesma do servidor (cada estado × cada ação)
 * TR-02 as ações de cada estado, na ordem do botão principal
 * TR-03 o que cada ação pede de texto bate com o servidor (pausar: motivo opcional)
 * TR-04 o efeito de cada ação na tarefa é o mesmo que o servidor grava (datas, tempo trabalhado)
 * TR-05 tempo trabalhado e "atrasada" (com hora) iguais ao servidor
 * TR-06 textos da tela: duração, prazo, estado escrito de outro jeito
 * TR-07 quem pode agir: quem gerencia ou um responsável
 */
import { describe, it, expect } from 'vitest';
import {
  ACOES as ACOES_DO_SERVIDOR,
  ESTADOS as ESTADOS_DO_SERVIDOR,
  camposDaAcao,
  estaAtrasada as atrasadaNoServidor,
  transicaoPermitida as transicaoNoServidor,
} from '../../backend/src/modules/lancamentosTarefa/tarefaRegras.js';
import { tempoTrabalhadoAgora } from '../../backend/src/modules/lancamentosTarefa/tempoTrabalhadoTarefa.js';
import {
  ACOES_TAREFA,
  STATUS_TAREFA,
  acoesPossiveis,
  aplicarAcaoLocal,
  estaAtrasada,
  eventoDaAcao,
  exigenciaDaAcao,
  formatarDuracao,
  normalizarStatus,
  rotuloDaAcao,
  tempoTrabalhadoSegundos,
  textoDoPrazo,
  transicaoPermitida,
} from '@/lib/tarefas/regrasDaTarefa';
import { acessoATarefas, ehMinhaTarefa, podeAgirNaTarefa } from '@/lib/tarefas/permissoesDaTarefa';

describe('D-PROD-398 — regras da tarefa iguais às do servidor', () => {
  it('TR-01 a tabela de transições é a mesma do servidor', () => {
    expect(Object.values(STATUS_TAREFA)).toEqual([...ESTADOS_DO_SERVIDOR]);
    expect([...ACOES_TAREFA].sort()).toEqual(Object.keys(ACOES_DO_SERVIDOR).sort());
    for (const estado of ESTADOS_DO_SERVIDOR) {
      for (const acao of ACOES_TAREFA) {
        expect(transicaoPermitida(estado, acao), `${estado} → ${acao}`).toBe(transicaoNoServidor(estado, acao));
      }
    }
    for (const acao of ACOES_TAREFA) {
      expect(eventoDaAcao(acao)).toBe(ACOES_DO_SERVIDOR[acao].evento);
    }
  });

  it('TR-02 as ações de cada estado, na ordem do botão principal (e só as que o servidor aceita)', () => {
    expect(acoesPossiveis('Pendente')).toEqual(['iniciar', 'cancelar']);
    expect(acoesPossiveis('Em Andamento')).toEqual(['pausar', 'concluir', 'cancelar']);
    expect(acoesPossiveis('Pausada')).toEqual(['retomar', 'concluir', 'cancelar']);
    expect(acoesPossiveis('Concluída')).toEqual(['reabrir']);
    expect(acoesPossiveis('Cancelada')).toEqual([]);
    expect(acoesPossiveis('qualquer coisa')).toEqual([]);
    for (const estado of ESTADOS_DO_SERVIDOR) {
      const doServidor = ACOES_TAREFA.filter((a) => transicaoNoServidor(estado, a));
      expect([...acoesPossiveis(estado)].sort()).toEqual([...doServidor].sort());
    }
    expect(ACOES_TAREFA.map(rotuloDaAcao)).toEqual(['Iniciar', 'Pausar', 'Retomar', 'Concluir', 'Reabrir', 'Cancelar']);
  });

  it('TR-03 o texto que cada ação pede bate com o servidor', () => {
    expect(exigenciaDaAcao('iniciar')).toEqual({ campo: null, obrigatorio: false });
    expect(exigenciaDaAcao('retomar')).toEqual({ campo: null, obrigatorio: false });
    expect(exigenciaDaAcao('pausar')).toEqual({ campo: 'motivo', obrigatorio: false });
    expect(exigenciaDaAcao('concluir')).toEqual({ campo: 'observacao', obrigatorio: true });
    expect(exigenciaDaAcao('reabrir')).toEqual({ campo: 'motivo', obrigatorio: true });
    expect(exigenciaDaAcao('cancelar')).toEqual({ campo: 'motivo', obrigatorio: true });
    for (const acao of ACOES_TAREFA) {
      const exige = ACOES_DO_SERVIDOR[acao].exige;
      expect(exigenciaDaAcao(acao).obrigatorio).toBe(exige !== null);
      if (exige) expect(exigenciaDaAcao(acao).campo).toBe(exige);
    }
  });

  it('TR-04 o efeito de cada ação na tarefa é o mesmo que o servidor grava', () => {
    const evento = '2026-11-30T13:30:00.000Z';
    const dataEvento = new Date(evento);
    const casos = [
      { acao: 'iniciar', tarefa: { status: 'Pendente', data_inicio: null, trabalhado_segundos: 0, em_andamento_desde: null } },
      { acao: 'pausar', tarefa: { status: 'Em Andamento', data_inicio: '2026-11-30T12:00:00.000Z', trabalhado_segundos: 60, em_andamento_desde: '2026-11-30T13:00:00.000Z' } },
      { acao: 'retomar', tarefa: { status: 'Pausada', data_inicio: '2026-11-30T12:00:00.000Z', trabalhado_segundos: 1860, em_andamento_desde: null } },
      { acao: 'concluir', tarefa: { status: 'Em Andamento', data_inicio: '2026-11-30T12:00:00.000Z', trabalhado_segundos: 100, em_andamento_desde: '2026-11-30T13:10:00.000Z' } },
      { acao: 'reabrir', tarefa: { status: 'Concluída', data_inicio: '2026-11-30T12:00:00.000Z', data_conclusao: '2026-11-30', trabalhado_segundos: 500, em_andamento_desde: null } },
      { acao: 'cancelar', tarefa: { status: 'Em Andamento', data_inicio: '2026-11-30T12:00:00.000Z', trabalhado_segundos: 0, em_andamento_desde: '2026-11-30T13:29:00.000Z' } },
    ];
    for (const { acao, tarefa } of casos) {
      const doServidor = camposDaAcao(tarefa, acao, { dataEvento, diaDoEvento: '2026-11-30', observacao: 'Feito' });
      const local = aplicarAcaoLocal({ id: 't1', ...tarefa }, { acao, data_evento: evento, observacao: 'Feito' });
      for (const [campo, valor] of Object.entries(doServidor)) {
        const esperado = valor instanceof Date ? (campo === 'data_conclusao' ? valor.toISOString().slice(0, 10) : valor.toISOString()) : valor;
        expect(local[campo], `${acao}: ${campo}`).toEqual(esperado);
      }
    }
    // iniciar de novo não troca a data de início que a tarefa já tem
    expect(aplicarAcaoLocal({ status: 'Pendente', data_inicio: '2026-01-01T00:00:00.000Z' }, { acao: 'iniciar', data_evento: evento }).data_inicio).toBe('2026-01-01T00:00:00.000Z');
    // fotos somadas, sem repetir
    expect(aplicarAcaoLocal({ status: 'Em Andamento', fotos: ['a'] }, { acao: 'concluir', data_evento: evento, observacao: 'ok', fotos_adicionar: ['a', 'b'] }).fotos).toEqual(['a', 'b']);
    // conclusão às 01:00 UTC ainda é o dia anterior em São Paulo
    expect(aplicarAcaoLocal({ status: 'Pausada' }, { acao: 'concluir', data_evento: '2026-12-01T01:00:00.000Z', observacao: 'ok' }).data_conclusao).toBe('2026-11-30');
  });

  it('TR-05 tempo trabalhado e "atrasada" iguais ao servidor', () => {
    const agora = Date.parse('2026-11-30T15:00:00.000Z');
    const t = { trabalhado_segundos: 600, em_andamento_desde: '2026-11-30T14:30:00.000Z' };
    expect(tempoTrabalhadoSegundos(t, agora)).toBe(tempoTrabalhadoAgora(t, new Date(agora)));
    expect(tempoTrabalhadoSegundos(t, agora)).toBe(600 + 1800);
    expect(tempoTrabalhadoSegundos({ trabalhado_segundos: 42 }, agora)).toBe(42);
    expect(tempoTrabalhadoSegundos(null, agora)).toBe(0);

    // 15:00 UTC = 12:00 em São Paulo
    const casos = [
      { data_prevista: '2026-11-30', hora_prevista: '11:00', status: 'Pendente' },
      { data_prevista: '2026-11-30', hora_prevista: '13:00', status: 'Pendente' },
      { data_prevista: '2026-11-30', hora_prevista: null, status: 'Em Andamento' },
      { data_prevista: '2026-11-29', hora_prevista: null, status: 'Pausada' },
      { data_prevista: '2026-11-29', hora_prevista: null, status: 'Concluída' },
      { data_prevista: '2026-11-29', hora_prevista: '08:00', status: 'Cancelada' },
      { data_prevista: null, hora_prevista: '08:00', status: 'Pendente' },
    ];
    for (const c of casos) {
      expect(estaAtrasada(c, agora), JSON.stringify(c)).toBe(atrasadaNoServidor(c, new Date(agora)));
    }
    expect(casos.map((c) => estaAtrasada(c, agora))).toEqual([true, false, false, true, false, false, false]);
  });

  it('TR-06 textos da tela', () => {
    expect(formatarDuracao(0)).toBe('menos de 1 min');
    expect(formatarDuracao(59)).toBe('menos de 1 min');
    expect(formatarDuracao(45 * 60)).toBe('45 min');
    expect(formatarDuracao(2 * 3600)).toBe('2 h');
    expect(formatarDuracao(2 * 3600 + 15 * 60 + 30)).toBe('2 h 15 min');
    expect(textoDoPrazo({ data_prevista: '2026-12-12' })).toBe('12/12');
    expect(textoDoPrazo({ data_prevista: '2026-12-12T00:00:00.000Z', hora_prevista: '14:00' })).toBe('12/12 às 14:00');
    expect(textoDoPrazo({ data_prevista: null, hora_prevista: '14:00' })).toBe('');
    expect(normalizarStatus('Em andamento')).toBe('Em Andamento');
    expect(normalizarStatus('em_andamento')).toBe('Em Andamento');
    expect(normalizarStatus('CONCLUIDA')).toBe('Concluída');
    expect(normalizarStatus('pausada')).toBe('Pausada');
    expect(normalizarStatus('Outro')).toBe('Outro');
    expect(acoesPossiveis('em andamento')).toEqual(['pausar', 'concluir', 'cancelar']);
  });

  it('TR-07 quem pode agir: quem gerencia ou um responsável', () => {
    const peao = { id: 'u-peao', login: 'peao', administrador_fazenda: false };
    const permPeao = {
      user_email: 'peao', user_nome: 'Zé do Campo', modulos_permitidos: ['gestao-tarefas'],
      permissoes_telas: [{ tela_id: 'gt-lancamentos', visualizar: true, editar: false, novo: false, excluir: false }],
    };
    const acesso = acessoATarefas(peao, permPeao);
    expect(acesso).toEqual({ usuarioId: 'u-peao', nomeUsuario: 'Zé do Campo', gerencia: false, podeCriar: false, podeExcluir: false });

    const gerente = acessoATarefas({ id: 'u-g', login: 'g' }, {
      ...permPeao, user_email: 'g', user_nome: 'Gerente',
      permissoes_telas: [{ tela_id: 'gt-lancamentos', visualizar: true, editar: true, novo: true, excluir: false }],
    });
    expect(gerente).toMatchObject({ gerencia: true, podeCriar: true, podeExcluir: false });
    expect(acessoATarefas({ id: 'u-a', login: 'a', administrador_fazenda: true }, null)).toMatchObject({ gerencia: true, podeCriar: true, podeExcluir: true });

    const minha = { id: 't1', responsaveis: [{ usuario_id: 'u-peao', nome: 'Zé' }] };
    const doAntigo = { id: 't2', responsavel_id: 'u-peao' };
    const recemGravada = { id: 't3', responsaveis: [], responsaveis_ids: ['u-x', 'u-peao'] };
    const deOutro = { id: 't4', responsaveis: [{ usuario_id: 'u-outro', nome: 'Outro' }], responsavel_id: 'u-outro' };
    expect([minha, doAntigo, recemGravada, deOutro].map((t) => ehMinhaTarefa(t, 'u-peao'))).toEqual([true, true, true, false]);
    expect(podeAgirNaTarefa(deOutro, acesso)).toBe(false);
    expect(podeAgirNaTarefa(minha, acesso)).toBe(true);
    expect(podeAgirNaTarefa(deOutro, gerente)).toBe(true);
    expect(ehMinhaTarefa(minha, null)).toBe(false);
  });
});

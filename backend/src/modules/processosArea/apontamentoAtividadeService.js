/**
 * ATIVIDADES-D — Lançar a etapa: o apontamento do dia (o que foi FEITO naquele dia numa etapa do processo), a situação
 * de cada etapa e a conclusão/reabertura do processo.
 *
 * - Um comando por vez em cada processo: o processo é travado (FOR UPDATE) no começo da transação.
 * - O servidor mantém a situação da etapa (PENDENTE | EM_ANDAMENTO | FEITA | PULADA), a data de conclusão e a situação
 *   do processo (ABERTO | CONCLUIDO) na MESMA transação do apontamento. O app nunca manda a situação.
 * - empresa_id vem do processo; usuario_id/usuario_nome vêm da sessão; medido_em é a cópia do tipo de atividade.
 * - NÃO lança produto, dose, máquina nem mão de obra, NÃO mexe em estoque, NÃO calcula custo, NÃO trata carência.
 */

import { Prisma } from '@prisma/client';
import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { registrarEvento } from '../auditoria/auditService.js';
import {
  processoAreaNotFound,
  processoAreaInvalido,
  processoAreaAbertoConflito,
  apontamentoAtividadeNotFound,
} from '../../shared/errors/AppError.js';
import { hojeDaEmpresa } from '../rebanhoLedger/rebanhoLedgerTempo.js';
import {
  buscarProcessoArea,
  buscarAbertosDasAreas,
  atualizarProcessoAreaPorId,
  travarProcessoArea,
  buscarNomeDoUsuario,
  inserirApontamento,
  atualizarApontamentoPorId,
  excluirApontamentoPorId,
  atualizarEtapaPorId,
} from './processoAreaRepository.js';
import { comoProcessoAreaPublico, comoDataPura, paraBanco, arredondar, hojeParaMostrar, exigirProcessoAberto } from './processoAreaService.js';

/** @param {unknown} valor */
const textoOuNulo = (valor) => {
  if (typeof valor !== 'string') return null;
  const limpo = valor.trim();
  return limpo === '' ? null : limpo.toUpperCase();
};

/** Violação do índice único parcial ao reabrir (corrida): a mesma recusa da conferência. @param {unknown} erro */
const eAberturaDuplicada = (erro) => erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === 'P2002';

/** @param {Record<string, any>} processo @param {string} etapaId */
const etapaDoProcesso = (processo, etapaId) => {
  const etapa = (processo.etapas ?? []).find((e) => e.id === etapaId);
  if (!etapa) throw processoAreaNotFound('etapa não encontrada neste processo');
  return etapa;
};

/** @param {Record<string, any>} processo @param {string} apontamentoId */
const apontamentoDoProcesso = (processo, apontamentoId) => {
  for (const etapa of processo.etapas ?? []) {
    const apontamento = (etapa.apontamentos ?? []).find((a) => a.id === apontamentoId);
    if (apontamento) return { etapa, apontamento };
  }
  throw apontamentoAtividadeNotFound();
};

/**
 * As regras de um apontamento (novo ou editado) contra os OUTROS apontamentos da mesma etapa.
 * @param {{processo: Record<string, any>, etapa: Record<string, any>, outros: Array<Record<string, any>>, hoje: string,
 *   data: string, quantidade: number, concluiu: boolean, medidoEm: string}} p
 */
const validarApontamento = ({ processo, etapa, outros, hoje, data, quantidade, concluiu, medidoEm }) => {
  const onde = { etapa: etapa.ordem, etapa_id: etapa.id };
  const inicio = comoDataPura(processo.data_inicio);
  if (data > hoje) throw processoAreaInvalido('data_futura', { ...onde, data, hoje });
  if (inicio && data < inicio) throw processoAreaInvalido('data_antes_inicio', { ...onde, data, data_inicio: inicio });
  if (!Number.isFinite(quantidade) || quantidade <= 0) throw processoAreaInvalido('quantidade_invalida', onde);

  if (medidoEm === 'HA') {
    const area = Number(processo.area_trabalhada_ha);
    const jaFeito = arredondar(outros.filter((a) => a.medido_em === 'HA').reduce((soma, a) => soma + Number(a.quantidade), 0));
    if (jaFeito + quantidade > area + 1e-9) {
      throw processoAreaInvalido('quantidade_passou_area', {
        ...onde,
        area_trabalhada_ha: area,
        ja_lancado_ha: jaFeito,
        falta_ha: Math.max(0, arredondar(area - jaFeito)),
      });
    }
  }

  const concluinte = outros.find((a) => a.concluiu_etapa);
  const maiorOutra = outros.reduce((maior, a) => {
    const d = comoDataPura(a.data);
    return d && (maior === null || d > maior) ? d : maior;
  }, /** @type {string|null} */ (null));
  if (concluiu) {
    if (concluinte) throw processoAreaInvalido('concluinte_duplicado', onde);
    if (maiorOutra && data < maiorOutra) throw processoAreaInvalido('concluinte_nao_ultimo', onde);
  } else if (concluinte && data > comoDataPura(concluinte.data)) {
    throw processoAreaInvalido('concluinte_nao_ultimo', onde);
  }
};

/**
 * Situação de cada etapa a partir dos apontamentos gravados: sem apontamento → PENDENTE; com o que terminou → FEITA
 * (data de conclusão = a dele); senão EM_ANDAMENTO. PULADA fica como está (não tem apontamento).
 * Depois, a do processo: toda etapa FEITA ou PULADA e pelo menos 1 FEITA → CONCLUIDO; senão ABERTO. Voltar de
 * CONCLUIDO para ABERTO só se a área não tem outro processo aberto.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} processoId
 */
const recalcularSituacoes = async (tx, clienteId, processoId) => {
  const processo = await buscarProcessoArea(clienteId, processoId, tx);
  if (!processo) throw processoAreaNotFound();
  const situacoes = [];
  for (const etapa of processo.etapas) {
    let situacao = etapa.situacao;
    let dataConclusao = comoDataPura(etapa.data_conclusao);
    if (situacao !== 'PULADA') {
      const concluinte = etapa.apontamentos.find((a) => a.concluiu_etapa);
      if (etapa.apontamentos.length === 0) [situacao, dataConclusao] = ['PENDENTE', null];
      else if (concluinte) [situacao, dataConclusao] = ['FEITA', comoDataPura(concluinte.data)];
      else [situacao, dataConclusao] = ['EM_ANDAMENTO', null];
      if (situacao !== etapa.situacao || dataConclusao !== comoDataPura(etapa.data_conclusao)) {
        await atualizarEtapaPorId(tx, clienteId, etapa.id, { situacao, data_conclusao: dataConclusao ? paraBanco(dataConclusao) : null });
      }
    }
    situacoes.push(situacao);
  }

  if (processo.situacao === 'CANCELADO') return processo.situacao;
  const concluido = situacoes.length > 0 && situacoes.every((s) => s === 'FEITA' || s === 'PULADA') && situacoes.includes('FEITA');
  const desejada = concluido ? 'CONCLUIDO' : 'ABERTO';
  if (desejada !== processo.situacao) {
    if (desejada === 'ABERTO') {
      const outro = (await buscarAbertosDasAreas(tx, clienteId, [processo.area_id])).find((p) => p.id !== processo.id);
      if (outro) {
        throw processoAreaAbertoConflito({
          area: outro.area_nome,
          area_id: outro.area_id,
          processo_id: outro.id,
          modelo: outro.modelo_processo_nome,
          data_inicio: comoDataPura(outro.data_inicio),
        });
      }
    }
    await atualizarProcessoAreaPorId(tx, clienteId, processo.id, { situacao: desejada });
  }
  return desejada;
};

/**
 * O esqueleto de todo comando: trava o processo, lê, executa, recalcula as situações e devolve o processo público.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} processoId
 * @param {(p: {tx: import('@prisma/client').Prisma.TransactionClient, auth: import('../../shared/auth/authContext.js').AuthContext, processo: Record<string, any>}) => Promise<{entidade: string, entidadeId: string, acao: string, dadosAnteriores?: unknown, dadosNovos?: unknown}>} executar
 */
const comandoNoProcesso = async (contexto, processoId, executar) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  try {
    return await prisma.$transaction(async (tx) => {
      await travarProcessoArea(tx, auth.clienteId, processoId);
      const processo = await buscarProcessoArea(auth.clienteId, processoId, tx);
      if (!processo) throw processoAreaNotFound();
      const evento = await executar({ tx, auth, processo });
      const situacao = await recalcularSituacoes(tx, auth.clienteId, processoId);

      const hoje = await hojeParaMostrar(tx, auth.clienteId, processo.empresa_id);
      const publico = comoProcessoAreaPublico(await buscarProcessoArea(auth.clienteId, processoId, tx), hoje);
      await registrarEvento(contexto, evento, tx);
      if (situacao !== processo.situacao) {
        await registrarEvento(
          contexto,
          { acao: 'update', entidade: 'ProcessoArea', entidadeId: processoId, dadosAnteriores: { situacao: processo.situacao }, dadosNovos: { situacao } },
          tx
        );
      }
      return publico;
    });
  } catch (erro) {
    if (eAberturaDuplicada(erro)) throw processoAreaAbertoConflito();
    throw erro;
  }
};

/** @param {Record<string, any>} a */
const comoRetrato = (a) => ({
  id: a.id,
  data: comoDataPura(a.data),
  quantidade: Number(a.quantidade),
  medido_em: a.medido_em,
  concluiu_etapa: Boolean(a.concluiu_etapa),
  observacao: a.observacao ?? null,
});

/**
 * Lançar: o que foi feito num dia numa etapa PENDENTE ou EM_ANDAMENTO de processo ABERTO. Ordem livre entre as etapas.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} processoId @param {string} etapaId
 * @param {{data: string, quantidade: number, concluiu_etapa?: boolean, observacao?: string|null}} entrada
 */
export const lancar = async (contexto, processoId, etapaId, entrada) =>
  comandoNoProcesso(contexto, processoId, async ({ tx, auth, processo }) => {
    exigirProcessoAberto(processo);
    const etapa = etapaDoProcesso(processo, etapaId);
    if (etapa.situacao === 'FEITA') throw processoAreaInvalido('etapa_feita', { etapa: etapa.ordem, etapa_id: etapa.id });
    if (etapa.situacao === 'PULADA') throw processoAreaInvalido('etapa_pulada', { etapa: etapa.ordem, etapa_id: etapa.id });
    const { hoje } = await hojeDaEmpresa(tx, auth.clienteId, processo.empresa_id);
    const medidoEm = etapa.tipoAtividade?.medido_em ?? 'HA';
    const concluiu = entrada.concluiu_etapa === true;
    const quantidade = Number(entrada.quantidade);
    validarApontamento({ processo, etapa, outros: etapa.apontamentos, hoje, data: entrada.data, quantidade, concluiu, medidoEm });

    const usuario = await buscarNomeDoUsuario(tx, auth.clienteId, auth.usuarioId);
    const nome = String(usuario?.nome || usuario?.login || auth.login || auth.usuarioId).trim().slice(0, 255);
    const { id } = await inserirApontamento(tx, {
      cliente_id: auth.clienteId,
      empresa_id: processo.empresa_id,
      processo_area_etapa_id: etapa.id,
      data: paraBanco(entrada.data),
      quantidade,
      medido_em: medidoEm,
      concluiu_etapa: concluiu,
      observacao: textoOuNulo(entrada.observacao),
      usuario_id: auth.usuarioId,
      usuario_nome: nome,
    });
    return {
      acao: 'create',
      entidade: 'ApontamentoAtividade',
      entidadeId: id,
      dadosNovos: { processo_area_id: processo.id, etapa: etapa.ordem, data: entrada.data, quantidade, medido_em: medidoEm, concluiu_etapa: concluiu },
    };
  });

/**
 * Editar um apontamento (data, quantidade, observação, terminou) com o processo ABERTO. A situação da etapa é
 * recalculada.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} processoId @param {string} apontamentoId
 * @param {{data?: string, quantidade?: number, concluiu_etapa?: boolean, observacao?: string|null}} entrada
 */
export const editarApontamento = async (contexto, processoId, apontamentoId, entrada) =>
  comandoNoProcesso(contexto, processoId, async ({ tx, auth, processo }) => {
    exigirProcessoAberto(processo);
    const { etapa, apontamento } = apontamentoDoProcesso(processo, apontamentoId);
    const { hoje } = await hojeDaEmpresa(tx, auth.clienteId, processo.empresa_id);
    const data = entrada.data ?? comoDataPura(apontamento.data);
    const quantidade = entrada.quantidade !== undefined ? Number(entrada.quantidade) : Number(apontamento.quantidade);
    const concluiu = entrada.concluiu_etapa !== undefined ? entrada.concluiu_etapa === true : apontamento.concluiu_etapa;
    const outros = etapa.apontamentos.filter((a) => a.id !== apontamento.id);
    validarApontamento({ processo, etapa, outros, hoje, data, quantidade, concluiu, medidoEm: apontamento.medido_em });

    /** @type {Record<string, any>} */
    const campos = { data: paraBanco(data), quantidade, concluiu_etapa: concluiu };
    if (entrada.observacao !== undefined) campos.observacao = textoOuNulo(entrada.observacao);
    await atualizarApontamentoPorId(tx, auth.clienteId, apontamento.id, campos);
    return {
      acao: 'update',
      entidade: 'ApontamentoAtividade',
      entidadeId: apontamento.id,
      dadosAnteriores: comoRetrato(apontamento),
      dadosNovos: { ...comoRetrato(apontamento), data, quantidade, concluiu_etapa: concluiu, ...(entrada.observacao !== undefined ? { observacao: campos.observacao } : {}) },
    };
  });

/**
 * Excluir um apontamento (processo ABERTO ou CONCLUIDO). Sem apontamento a etapa volta a PENDENTE; sem o que terminou,
 * a EM_ANDAMENTO. Processo CONCLUIDO volta a ABERTO (se a área não tem outro aberto).
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} processoId @param {string} apontamentoId
 */
export const excluirApontamento = async (contexto, processoId, apontamentoId) =>
  comandoNoProcesso(contexto, processoId, async ({ tx, auth, processo }) => {
    if (processo.situacao === 'CANCELADO') throw processoAreaInvalido('cancelado');
    const { apontamento } = apontamentoDoProcesso(processo, apontamentoId);
    await excluirApontamentoPorId(tx, auth.clienteId, apontamento.id);
    return { acao: 'delete', entidade: 'ApontamentoAtividade', entidadeId: apontamento.id, dadosAnteriores: comoRetrato(apontamento) };
  });

/**
 * Reabrir uma etapa FEITA: tira o "terminou" do apontamento que a concluiu → EM_ANDAMENTO. Processo CONCLUIDO volta
 * a ABERTO (se a área não tem outro aberto).
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} processoId @param {string} etapaId
 */
export const reabrirEtapa = async (contexto, processoId, etapaId) =>
  comandoNoProcesso(contexto, processoId, async ({ tx, auth, processo }) => {
    if (processo.situacao === 'CANCELADO') throw processoAreaInvalido('cancelado');
    const etapa = etapaDoProcesso(processo, etapaId);
    const concluinte = etapa.apontamentos.find((a) => a.concluiu_etapa);
    if (etapa.situacao !== 'FEITA' || !concluinte) throw processoAreaInvalido('etapa_nao_feita', { etapa: etapa.ordem, etapa_id: etapa.id });
    await atualizarApontamentoPorId(tx, auth.clienteId, concluinte.id, { concluiu_etapa: false });
    return {
      acao: 'update',
      entidade: 'ProcessoAreaEtapa',
      entidadeId: etapa.id,
      dadosAnteriores: { situacao: 'FEITA', data_conclusao: comoDataPura(etapa.data_conclusao) },
      dadosNovos: { situacao: 'EM_ANDAMENTO', reaberta: true },
    };
  });

/**
 * Pular: só etapa PENDENTE (sem apontamento) de processo ABERTO, com motivo. Os dias dela não contam nas datas.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} processoId @param {string} etapaId @param {{motivo?: string|null}} entrada
 */
export const pularEtapa = async (contexto, processoId, etapaId, entrada) =>
  comandoNoProcesso(contexto, processoId, async ({ tx, auth, processo }) => {
    exigirProcessoAberto(processo);
    const etapa = etapaDoProcesso(processo, etapaId);
    const onde = { etapa: etapa.ordem, etapa_id: etapa.id };
    if (etapa.situacao !== 'PENDENTE' || etapa.apontamentos.length > 0) throw processoAreaInvalido('pular_nao_pendente', onde);
    const motivo = textoOuNulo(entrada?.motivo);
    if (!motivo) throw processoAreaInvalido('motivo_pulo_obrigatorio', onde);
    await atualizarEtapaPorId(tx, auth.clienteId, etapa.id, { situacao: 'PULADA', motivo_pulo: motivo, data_conclusao: null });
    return {
      acao: 'update',
      entidade: 'ProcessoAreaEtapa',
      entidadeId: etapa.id,
      dadosAnteriores: { situacao: 'PENDENTE' },
      dadosNovos: { situacao: 'PULADA', motivo_pulo: motivo },
    };
  });

/**
 * Desfazer o pulo: PULADA volta a PENDENTE. Processo CONCLUIDO volta a ABERTO (se a área não tem outro aberto).
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} processoId @param {string} etapaId
 */
export const desfazerPulo = async (contexto, processoId, etapaId) =>
  comandoNoProcesso(contexto, processoId, async ({ tx, auth, processo }) => {
    if (processo.situacao === 'CANCELADO') throw processoAreaInvalido('cancelado');
    const etapa = etapaDoProcesso(processo, etapaId);
    if (etapa.situacao !== 'PULADA') throw processoAreaInvalido('etapa_nao_pulada', { etapa: etapa.ordem, etapa_id: etapa.id });
    await atualizarEtapaPorId(tx, auth.clienteId, etapa.id, { situacao: 'PENDENTE', motivo_pulo: null });
    return {
      acao: 'update',
      entidade: 'ProcessoAreaEtapa',
      entidadeId: etapa.id,
      dadosAnteriores: { situacao: 'PULADA', motivo_pulo: etapa.motivo_pulo ?? null },
      dadosNovos: { situacao: 'PENDENTE' },
    };
  });

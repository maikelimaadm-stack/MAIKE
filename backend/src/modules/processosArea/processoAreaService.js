/**
 * Serviço do Processo na área (ATIVIDADES-C): um Modelo de processo aplicado num pasto, com a data de início.
 * É o planejamento: NÃO lança atividade, NÃO marca etapa feita, NÃO mexe em estoque, custo nem carência.
 *
 * - Aplicar 1 modelo em N áreas com 1 data de início cria 1 processo por área na MESMA transação: se uma área
 *   falhar, nenhum processo é criado.
 * - As etapas são COPIADAS do modelo (editar o modelo depois não muda o processo).
 * - Só 1 processo ABERTO por área (conferido aqui com a frase clara; o índice único parcial é a última barreira).
 * - As datas previstas são calculadas (datasPrevistas.js), nunca gravadas.
 * - `empresa_id` vem da área, nunca do corpo.
 */

import { Prisma } from '@prisma/client';
import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { processoAreaNotFound, processoAreaInvalido, processoAreaAbertoConflito } from '../../shared/errors/AppError.js';
import {
  listarProcessosArea,
  buscarProcessoArea,
  buscarModeloParaAplicar,
  buscarAreasParaAplicar,
  buscarTamanhoDaArea,
  buscarAbertosDasAreas,
  inserirProcessoArea,
  atualizarProcessoAreaPorId,
  excluirProcessoAreaPorId,
} from './processoAreaRepository.js';
import { datasPrevistasDasEtapas, fimPrevisto, proximaEtapa } from './datasPrevistas.js';

export const SITUACOES = Object.freeze(['ABERTO', 'CANCELADO']);

/** @param {unknown} valor */
const semAcento = (valor) =>
  String(valor ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toUpperCase();

/**
 * Uso compatível da área com o "Vale para" do modelo: pastagem aceita PASTAGEM ou AMBOS; agricultura aceita
 * LAVOURA ou AMBOS. Reserva, APP e infraestrutura não recebem processo.
 * @param {unknown} tipoCultura @param {string} valePara
 */
export const areaServeParaModelo = (tipoCultura, valePara) => {
  const cultura = semAcento(tipoCultura || 'Pastagem');
  if (cultura === 'PASTAGEM') return valePara === 'PASTAGEM' || valePara === 'AMBOS';
  if (cultura === 'AGRICULTURA' || cultura === 'LAVOURA') return valePara === 'LAVOURA' || valePara === 'AMBOS';
  return false;
};

/** @param {unknown} valor */
const textoOuNulo = (valor) => {
  if (typeof valor !== 'string') return valor === undefined ? undefined : null;
  const limpo = valor.trim();
  return limpo === '' ? null : limpo.toUpperCase();
};

/** @param {unknown} valor */
const numeroOuNulo = (valor) => {
  if (valor === null || valor === undefined) return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
};

/** Data pura do banco (`@db.Date`, meia-noite UTC) → `AAAA-MM-DD`. @param {unknown} valor */
const comoDataPura = (valor) => (valor instanceof Date ? valor.toISOString().slice(0, 10) : valor ? String(valor).slice(0, 10) : null);

/** `AAAA-MM-DD` → Date para o `@db.Date` (meia-noite UTC: sem fuso). @param {string} data */
const paraBanco = (data) => new Date(`${data}T00:00:00.000Z`);

/** @param {Record<string, any>} registro */
export const comoProcessoAreaPublico = (registro) => {
  const etapas = Array.isArray(registro.etapas) ? registro.etapas : [];
  const dataInicio = comoDataPura(registro.data_inicio);
  const datas = datasPrevistasDasEtapas(dataInicio, etapas);
  const aberto = registro.situacao === 'ABERTO';
  const proxima = aberto ? proximaEtapa(dataInicio, etapas) : null;
  return {
    id: registro.id,
    empresa_id: registro.empresa_id,
    area_id: registro.area_id,
    area_nome: registro.area_nome,
    setor_id: registro.area?.setor_id ?? null,
    setor_nome: registro.area?.setor_nome ?? null,
    area_tamanho_ha: numeroOuNulo(registro.area?.tamanho_hectares),
    modelo_processo_id: registro.modelo_processo_id,
    modelo_processo_nome: registro.modelo_processo_nome,
    data_inicio: dataInicio,
    area_trabalhada_ha: numeroOuNulo(registro.area_trabalhada_ha),
    situacao: registro.situacao,
    motivo_cancelamento: registro.motivo_cancelamento ?? null,
    observacao: registro.observacao ?? null,
    quantidade_etapas: etapas.length,
    fim_previsto: fimPrevisto(dataInicio, etapas),
    proxima_etapa: proxima
      ? { ordem: proxima.ordem, tipo_atividade_nome: proxima.tipo_atividade_nome, data_prevista: proxima.data_prevista }
      : null,
    etapas: etapas.map((etapa, indice) => ({
      id: etapa.id,
      ordem: etapa.ordem,
      tipo_atividade_id: etapa.tipo_atividade_id,
      tipo_atividade_nome: etapa.tipo_atividade_nome,
      dias_apos_anterior: etapa.dias_apos_anterior,
      observacao: etapa.observacao ?? null,
      data_prevista: datas[indice],
    })),
    created_date: registro.createdAt instanceof Date ? registro.createdAt.toISOString() : registro.createdAt,
    updated_date: registro.updatedAt instanceof Date ? registro.updatedAt.toISOString() : registro.updatedAt,
  };
};

/**
 * A área trabalhada: maior que zero e no máximo o tamanho do pasto.
 * @param {unknown} valor @param {unknown} tamanho @param {{area?: string|null, area_id?: string}} onde
 */
const exigirAreaTrabalhada = (valor, tamanho, onde) => {
  const n = Number(valor);
  const teto = Number(tamanho);
  if (!Number.isFinite(n) || n <= 0 || !Number.isFinite(teto) || n > teto + 1e-9) {
    throw processoAreaInvalido('area_trabalhada_invalida', onde);
  }
  return n;
};

/** Violação do índice único parcial (corrida entre duas pessoas): a mesma recusa da conferência. @param {unknown} erro */
const eAberturaDuplicada = (erro) => erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === 'P2002';

/**
 * @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{empresa_id?: string}} [filtros]
 */
export const listar = async (contexto, filtros = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const registros = await listarProcessosArea(auth.clienteId, { empresa_id: filtros.empresa_id });
  return registros.map(comoProcessoAreaPublico);
};

/**
 * Aplica o modelo nas áreas. Confere tudo antes de gravar e recusa dizendo QUAL etapa ou QUAL área.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{modelo_processo_id: string, area_ids: string[], data_inicio: string, area_trabalhada_ha?: number, observacao?: string|null}} entrada
 */
export const criar = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const areaIds = [...new Set(entrada.area_ids.map(String))];
  const temAreaTrabalhada = entrada.area_trabalhada_ha !== undefined && entrada.area_trabalhada_ha !== null;

  try {
    return await prisma.$transaction(async (tx) => {
      const modelo = await buscarModeloParaAplicar(tx, auth.clienteId, String(entrada.modelo_processo_id));
      if (!modelo) throw processoAreaInvalido('modelo_nao_encontrado');
      if (!modelo.ativo) throw processoAreaInvalido('modelo_inativo');
      if (modelo.etapas.length === 0) throw processoAreaInvalido('modelo_sem_etapas');
      const tipoInativo = modelo.etapas.find((etapa) => !etapa.tipoAtividade?.ativo);
      if (tipoInativo) throw processoAreaInvalido('tipo_inativo', { etapa: tipoInativo.ordem });

      if (temAreaTrabalhada && areaIds.length > 1) throw processoAreaInvalido('area_trabalhada_varias');

      const encontradas = new Map((await buscarAreasParaAplicar(tx, auth.clienteId, areaIds)).map((a) => [a.id, a]));
      const areas = areaIds.map((areaId) => {
        const area = encontradas.get(areaId);
        if (!area) throw processoAreaInvalido('area_nao_encontrada', { area_id: areaId });
        return area;
      });
      const empresaId = areas[0].empresa_id;
      for (const area of areas) {
        const onde = { area: area.nome, area_id: area.id };
        if (area.ativo === false) throw processoAreaInvalido('area_inativa', onde);
        if (area.empresa_id !== empresaId) throw processoAreaInvalido('area_outra_empresa', onde);
        if (!areaServeParaModelo(area.tipo_cultura, modelo.vale_para)) throw processoAreaInvalido('area_incompativel', onde);
        if (!(Number(area.tamanho_hectares) > 0)) throw processoAreaInvalido('area_sem_tamanho', onde);
        if (temAreaTrabalhada) exigirAreaTrabalhada(entrada.area_trabalhada_ha, area.tamanho_hectares, onde);
      }

      const abertos = await buscarAbertosDasAreas(tx, auth.clienteId, areaIds);
      if (abertos.length) {
        const [aberto] = abertos;
        throw processoAreaAbertoConflito({
          area: aberto.area_nome,
          area_id: aberto.area_id,
          processo_id: aberto.id,
          modelo: aberto.modelo_processo_nome,
          data_inicio: comoDataPura(aberto.data_inicio),
        });
      }

      // A cópia das etapas, igual para todas as áreas.
      const etapas = modelo.etapas.map((etapa) => ({
        ordem: etapa.ordem,
        tipo_atividade_id: etapa.tipo_atividade_id,
        tipo_atividade_nome: etapa.tipoAtividade?.nome ?? etapa.tipo_atividade_nome,
        dias_apos_anterior: etapa.ordem === 1 ? 0 : etapa.dias_apos_anterior,
        observacao: etapa.observacao ?? null,
      }));

      const criados = [];
      for (const area of areas) {
        const id = await inserirProcessoArea(
          tx,
          {
            cliente_id: auth.clienteId,
            empresa_id: area.empresa_id,
            area_id: area.id,
            area_nome: area.nome,
            modelo_processo_id: modelo.id,
            modelo_processo_nome: modelo.nome,
            data_inicio: paraBanco(entrada.data_inicio),
            area_trabalhada_ha: temAreaTrabalhada ? Number(entrada.area_trabalhada_ha) : area.tamanho_hectares,
            situacao: 'ABERTO',
            observacao: textoOuNulo(entrada.observacao) ?? null,
          },
          etapas
        );
        const publico = comoProcessoAreaPublico(await buscarProcessoArea(auth.clienteId, id, tx));
        await registrarEvento(contexto, { acao: 'create', entidade: 'ProcessoArea', entidadeId: id, dadosNovos: publico }, tx);
        criados.push(publico);
      }
      return criados;
    });
  } catch (erro) {
    if (eAberturaDuplicada(erro)) throw processoAreaAbertoConflito();
    throw erro;
  }
};

/**
 * Editar um processo ABERTO: só a data de início, a área trabalhada e a observação.
 * Mudar a data de início recalcula as datas previstas (elas não são gravadas).
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {string} id
 * @param {{data_inicio?: string, area_trabalhada_ha?: number, observacao?: string|null}} entrada
 */
export const atualizar = async (contexto, id, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    const anterior = await buscarProcessoArea(auth.clienteId, id, tx);
    if (!anterior) throw processoAreaNotFound();
    if (anterior.situacao !== 'ABERTO') throw processoAreaInvalido('cancelado');

    /** @type {Record<string, any>} */
    const campos = {};
    if (entrada.data_inicio !== undefined) campos.data_inicio = paraBanco(entrada.data_inicio);
    if (entrada.area_trabalhada_ha !== undefined) {
      const tamanho = (await buscarTamanhoDaArea(tx, auth.clienteId, anterior.area_id))?.tamanho_hectares;
      campos.area_trabalhada_ha = exigirAreaTrabalhada(entrada.area_trabalhada_ha, tamanho, { area: anterior.area_nome, area_id: anterior.area_id });
    }
    if (entrada.observacao !== undefined) campos.observacao = textoOuNulo(entrada.observacao) ?? null;
    await atualizarProcessoAreaPorId(tx, auth.clienteId, id, { ...campos, updatedAt: new Date() });

    const publico = comoProcessoAreaPublico(await buscarProcessoArea(auth.clienteId, id, tx));
    await registrarEvento(
      contexto,
      { acao: 'update', entidade: 'ProcessoArea', entidadeId: id, dadosAnteriores: comoProcessoAreaPublico(anterior), dadosNovos: publico },
      tx
    );
    return publico;
  });
};

/**
 * Cancelar: CANCELADO + motivo (obrigatório). Cancelado não volta nem é editado; a área fica livre para outro.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {string} id
 * @param {{motivo?: string|null}} entrada
 */
export const cancelar = async (contexto, id, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const motivo = textoOuNulo(entrada?.motivo);

  return prisma.$transaction(async (tx) => {
    const anterior = await buscarProcessoArea(auth.clienteId, id, tx);
    if (!anterior) throw processoAreaNotFound();
    if (anterior.situacao !== 'ABERTO') throw processoAreaInvalido('cancelado');
    if (!motivo) throw processoAreaInvalido('motivo_obrigatorio');
    await atualizarProcessoAreaPorId(tx, auth.clienteId, id, { situacao: 'CANCELADO', motivo_cancelamento: motivo });

    const publico = comoProcessoAreaPublico(await buscarProcessoArea(auth.clienteId, id, tx));
    await registrarEvento(
      contexto,
      { acao: 'update', entidade: 'ProcessoArea', entidadeId: id, dadosAnteriores: comoProcessoAreaPublico(anterior), dadosNovos: publico },
      tx
    );
    return publico;
  });
};

/** Excluir é permitido (aberto ou cancelado); as etapas saem junto (CASCADE). */
/** @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {string} id */
export const excluir = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();

  await prisma.$transaction(async (tx) => {
    const anterior = await buscarProcessoArea(auth.clienteId, id, tx);
    if (!anterior) throw processoAreaNotFound();
    await excluirProcessoAreaPorId(tx, auth.clienteId, id);
    await registrarEvento(
      contexto,
      { acao: 'delete', entidade: 'ProcessoArea', entidadeId: id, dadosAnteriores: comoProcessoAreaPublico(anterior) },
      tx
    );
  });
};

/**
 * Serviço de ModeloProcesso (ATIVIDADES-B): a "receita" de um serviço em várias etapas, cadastrada uma vez
 * (ex.: Reforma completa de pastagem). Só cadastro e regra: NÃO aplica em área, NÃO cria atividade nem
 * lançamento. Modelo e etapas salvam na MESMA transação; editar com `etapas` troca a lista inteira.
 * O modelo é só a atividade: nome, vale para, descrição, ativo e as etapas (tipo de atividade, dias depois da
 * anterior, observação). Sem produto e sem dose: os produtos previstos são digitados no planejamento.
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { registrarEvento } from '../auditoria/auditService.js';
import {
  modeloProcessoNotFound,
  modeloProcessoNomeConflito,
  modeloProcessoInvalido,
  modeloProcessoDeleteBlocked,
} from '../../shared/errors/AppError.js';
import {
  listarModelosProcesso,
  buscarModeloProcesso,
  existeModeloProcessoComNome,
  buscarTiposAtividadeDasEtapas,
  inserirModeloProcesso,
  atualizarModeloProcessoPorId,
  substituirEtapas,
  excluirModeloProcessoPorId,
} from './modeloProcessoRepository.js';
import { diasPrevistosDasEtapas, duracaoPrevista } from './diasPrevistos.js';
import { guardarNaLixeira } from '../lixeira/lixeiraGuardar.js';
import { vinculosQuePrendem } from '../vinculos/vinculosRegra.js';

export const VALE_PARA = Object.freeze(['PASTAGEM', 'LAVOURA', 'AMBOS']);
export const DIAS_APOS_ANTERIOR_MAX = 365;

/**
 * Uso compatível: modelo PASTAGEM aceita tipo PASTAGEM ou AMBOS; LAVOURA aceita LAVOURA ou AMBOS;
 * AMBOS aceita só AMBOS (o modelo vale para os dois, então cada etapa também tem de valer).
 * @param {string} valeParaModelo @param {string} valeParaTipo
 */
export const tipoServeParaModelo = (valeParaModelo, valeParaTipo) =>
  valeParaTipo === 'AMBOS' || (valeParaModelo !== 'AMBOS' && valeParaTipo === valeParaModelo);

/** @param {unknown} valor */
const textoOuNulo = (valor) => {
  if (typeof valor !== 'string') return valor === undefined ? undefined : null;
  const limpo = valor.trim();
  return limpo === '' ? null : limpo;
};

/** @param {unknown} valor */
const maiusculoOuNulo = (valor) => {
  const limpo = textoOuNulo(valor);
  return typeof limpo === 'string' ? limpo.toUpperCase() : limpo;
};

/** @param {Record<string, any>} registro */
export const comoModeloProcessoPublico = (registro) => {
  const etapas = Array.isArray(registro.etapas) ? registro.etapas : [];
  const dias = diasPrevistosDasEtapas(etapas);
  return {
    id: registro.id,
    nome: registro.nome,
    vale_para: registro.vale_para,
    descricao: registro.descricao ?? null,
    ativo: registro.ativo,
    quantidade_etapas: etapas.length,
    duracao_prevista: duracaoPrevista(etapas),
    etapas: etapas.map((etapa, indice) => ({
      id: etapa.id,
      ordem: etapa.ordem,
      tipo_atividade_id: etapa.tipo_atividade_id,
      tipo_atividade_nome: etapa.tipo_atividade_nome,
      tipo_atividade_ativo: etapa.tipoAtividade?.ativo ?? false,
      dias_apos_anterior: etapa.dias_apos_anterior,
      observacao: etapa.observacao ?? null,
      dia_previsto: dias[indice],
      pede_produto: Boolean(etapa.tipoAtividade?.pede_produto),
    })),
    created_date: registro.createdAt instanceof Date ? registro.createdAt.toISOString() : registro.createdAt,
    updated_date: registro.updatedAt instanceof Date ? registro.updatedAt.toISOString() : registro.updatedAt,
  };
};

/** Os domínios e os tipos já vêm conferidos pelo schema da rota; aqui só a forma de gravar. */
const CAMPOS_EDITAVEIS = Object.freeze({
  nome: maiusculoOuNulo,
  vale_para: (/** @type {unknown} */ v) => v,
  descricao: maiusculoOuNulo,
  ativo: (/** @type {unknown} */ v) => v,
});

/** @param {Record<string, unknown>} entrada @returns {Record<string, any>} */
const camposDe = (entrada) => {
  /** @type {Record<string, any>} */
  const saida = {};
  for (const [campo, tratar] of Object.entries(CAMPOS_EDITAVEIS)) {
    if (!Object.prototype.hasOwnProperty.call(entrada, campo)) continue;
    const valor = tratar(entrada[campo]);
    if (valor !== undefined) saida[campo] = valor;
  }
  return saida;
};

/**
 * Confere e monta as etapas a gravar, na ordem recebida: renumera 1..n sem buraco, força 0 dia na etapa 1,
 * exige tipo de atividade deste cliente (outro = inexistente, sem oráculo), ativo e compatível com o
 * "Vale para" do modelo. A recusa diz QUAL etapa. Se a etapa vier com `produtos` (app antigo), eles são ignorados:
 * só os campos da etapa são montados.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} valePara
 * @param {unknown} entrada
 */
export const etapasParaGravar = async (tx, clienteId, valePara, entrada) => {
  const lista = Array.isArray(entrada) ? entrada : [];
  if (lista.length === 0) throw modeloProcessoInvalido('sem_etapas');
  const ids = [...new Set(lista.map((etapa) => String(etapa?.tipo_atividade_id ?? '')))];
  const tipos = new Map((await buscarTiposAtividadeDasEtapas(tx, clienteId, ids)).map((tipo) => [tipo.id, tipo]));

  return lista.map((etapa, indice) => {
    const numero = indice + 1;
    const tipo = tipos.get(String(etapa?.tipo_atividade_id ?? ''));
    if (!tipo) throw modeloProcessoInvalido('nao_encontrado', numero);
    if (!tipo.ativo) throw modeloProcessoInvalido('inativo', numero);
    if (!tipoServeParaModelo(valePara, tipo.vale_para)) throw modeloProcessoInvalido('incompativel', numero);
    return {
      ordem: numero,
      tipo_atividade_id: tipo.id,
      tipo_atividade_nome: tipo.nome,
      dias_apos_anterior: numero === 1 ? 0 : Number(etapa?.dias_apos_anterior ?? 0),
      observacao: maiusculoOuNulo(etapa?.observacao) ?? null,
    };
  });
};

/** @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto */
export const listar = async (contexto) => {
  const auth = exigirAuthContext(contexto?.auth);
  const registros = await listarModelosProcesso(auth.clienteId);
  return registros.map(comoModeloProcessoPublico);
};

/** @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {Record<string, unknown>} entrada */
export const criar = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const campos = camposDe(entrada);

  return prisma.$transaction(async (tx) => {
    const nome = String(campos.nome);
    if (await existeModeloProcessoComNome(auth.clienteId, nome, undefined, tx)) throw modeloProcessoNomeConflito();
    const valePara = String(campos.vale_para ?? 'PASTAGEM');
    const etapas = await etapasParaGravar(tx, auth.clienteId, valePara, entrada.etapas);
    const { id } = await inserirModeloProcesso(tx, { ...campos, cliente_id: auth.clienteId, vale_para: valePara });
    await substituirEtapas(tx, auth.clienteId, id, etapas);
    const publico = comoModeloProcessoPublico(await buscarModeloProcesso(auth.clienteId, id, tx));
    await registrarEvento(contexto, { acao: 'create', entidade: 'ModeloProcesso', entidadeId: id, dadosNovos: publico }, tx);
    return publico;
  });
};

/**
 * Editar: com `etapas` no corpo, a lista inteira é trocada. Sem `etapas`, as etapas gravadas são conferidas
 * de novo no estado final (ex.: tipo que ficou inativo, ou "Vale para" que mudou) e a recusa diz QUAL etapa
 * trocar. Só ligar/desligar `ativo` não confere as etapas: inativar um modelo nunca fica preso.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {string} id @param {Record<string, unknown>} entrada
 */
export const atualizar = async (contexto, id, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    const anterior = await buscarModeloProcesso(auth.clienteId, id, tx);
    if (!anterior) throw modeloProcessoNotFound();

    const campos = camposDe(entrada);
    if (campos.nome !== undefined && campos.nome !== anterior.nome) {
      if (await existeModeloProcessoComNome(auth.clienteId, String(campos.nome), id, tx)) throw modeloProcessoNomeConflito();
    } else {
      delete campos.nome;
    }

    const soAtivo = Object.keys(entrada).every((chave) => chave === 'ativo');
    if (!soAtivo) {
      const valePara = String(campos.vale_para ?? anterior.vale_para);
      const entradaEtapas = Object.prototype.hasOwnProperty.call(entrada, 'etapas') ? entrada.etapas : anterior.etapas;
      const etapas = await etapasParaGravar(tx, auth.clienteId, valePara, entradaEtapas);
      await substituirEtapas(tx, auth.clienteId, id, etapas);
    }
    // updatedAt muda mesmo quando só as etapas mudaram (a lista ordena por ele).
    await atualizarModeloProcessoPorId(tx, auth.clienteId, id, { ...campos, updatedAt: new Date() });

    const publico = comoModeloProcessoPublico(await buscarModeloProcesso(auth.clienteId, id, tx));
    await registrarEvento(
      contexto,
      { acao: 'update', entidade: 'ModeloProcesso', entidadeId: id, dadosAnteriores: comoModeloProcessoPublico(anterior), dadosNovos: publico },
      tx
    );
    return publico;
  });
};

/**
 * Excluir: as etapas saem junto (CASCADE). ATIVIDADES-C: modelo já aplicado em área (processo aberto ou cancelado)
 * não sai — inative (o banco também segura: FK RESTRICT).
 */
/** @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {string} id */
export const excluir = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();

  await prisma.$transaction(async (tx) => {
    const anterior = await buscarModeloProcesso(auth.clienteId, id, tx);
    if (!anterior) throw modeloProcessoNotFound();
    if ((await vinculosQuePrendem(tx, auth.clienteId, 'ModeloProcesso', anterior)).length) throw modeloProcessoDeleteBlocked(); // D-PROD-740
    await guardarNaLixeira(contexto, tx, { entidade: 'ModeloProcesso', id });
    await excluirModeloProcessoPorId(tx, auth.clienteId, id);
    await registrarEvento(
      contexto,
      { acao: 'delete', entidade: 'ModeloProcesso', entidadeId: id, dadosAnteriores: comoModeloProcessoPublico(anterior) },
      tx
    );
  });
};

/**
 * Serviço de TipoAtividade (ATIVIDADES-A): o SERVIÇO feito na área, irmão do TipoTarefa debaixo do grupo.
 * Recomeço do zero depois da D-PROD-383. O cadastro diz só COMO o lançamento funciona (vale para, medido em,
 * o que pede e a carência); máquina, produto, dose, preço e fornecedor são do lançamento (fatia futura).
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { buscarGrupo } from '../gruposAtividade/grupoAtividadeRepository.js';
import {
  grupoAtividadeNotFound,
  tipoAtividadeNotFound,
  tipoAtividadeNomeConflito,
  tipoAtividadeDeleteBlocked,
  tipoAtividadeInvalido,
  tipoAtividadeUsadoEmModeloProcesso,
} from '../../shared/errors/AppError.js';
import { propagarNomeTipoAtividadeNasEtapas } from '../modelosProcesso/modeloProcessoRepository.js';
import {
  listarTiposAtividade,
  buscarTipoAtividade,
  existeTipoAtividadeComNomeNoGrupo,
  inserirTipoAtividade,
  atualizarTipoAtividadePorId,
  excluirTipoAtividadePorId,
  propagarNomeTipoAtividade,
} from './tipoAtividadeRepository.js';
import { guardarNaLixeira } from '../lixeira/lixeiraGuardar.js';
import { vinculosQuePrendem } from '../vinculos/vinculosRegra.js';

export const VALE_PARA = Object.freeze(['PASTAGEM', 'LAVOURA', 'AMBOS']);
export const MEDIDO_EM = Object.freeze(['HA', 'HORA', 'METRO', 'UNIDADE']);
export const DIAS_CARENCIA_MIN = 1;
export const DIAS_CARENCIA_MAX = 365;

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
export const comoTipoAtividadePublico = (registro) => ({
  id: registro.id,
  nome: registro.nome,
  grupo_atividade_id: registro.grupo_atividade_id,
  grupo_atividade_nome: registro.grupo_atividade_nome,
  vale_para: registro.vale_para,
  medido_em: registro.medido_em,
  pede_produto: registro.pede_produto,
  pede_maquina: registro.pede_maquina,
  pede_mao_de_obra: registro.pede_mao_de_obra,
  tem_carencia: registro.tem_carencia,
  dias_carencia: registro.dias_carencia ?? null,
  descricao: registro.descricao ?? null,
  ativo: registro.ativo,
  created_date: registro.createdAt instanceof Date ? registro.createdAt.toISOString() : registro.createdAt,
  updated_date: registro.updatedAt instanceof Date ? registro.updatedAt.toISOString() : registro.updatedAt,
});

/** Os domínios e os tipos já vêm conferidos pelo schema da rota; aqui só a forma de gravar. */
const CAMPOS_EDITAVEIS = Object.freeze({
  nome: maiusculoOuNulo,
  grupo_atividade_id: textoOuNulo,
  vale_para: (/** @type {unknown} */ v) => v,
  medido_em: (/** @type {unknown} */ v) => v,
  pede_produto: (/** @type {unknown} */ v) => v,
  pede_maquina: (/** @type {unknown} */ v) => v,
  pede_mao_de_obra: (/** @type {unknown} */ v) => v,
  tem_carencia: (/** @type {unknown} */ v) => v,
  dias_carencia: (/** @type {unknown} */ v) => v,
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
 * Carência: "não" grava os dias vazios (mesmo que venham preenchidos); "sim" exige os dias, de 1 a 365.
 * Recebe o estado FINAL (o gravado com o que veio por cima) e devolve os dias a gravar.
 * @param {boolean} temCarencia @param {unknown} dias
 * @returns {number|null}
 */
export const diasDeCarencia = (temCarencia, dias) => {
  if (!temCarencia) return null;
  if (dias === null || dias === undefined) throw tipoAtividadeInvalido('dias_carencia', 'obrigatorio');
  const n = Number(dias);
  if (!Number.isInteger(n) || n < DIAS_CARENCIA_MIN || n > DIAS_CARENCIA_MAX) {
    throw tipoAtividadeInvalido('dias_carencia', 'fora_da_faixa');
  }
  return n;
};

/**
 * O grupo do tipo: deste cliente (o de outro cliente é inexistente, sem oráculo) e ativo.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} grupoId
 */
const grupoAtivo = async (tx, clienteId, grupoId) => {
  const grupo = await buscarGrupo(clienteId, grupoId, tx);
  if (!grupo) throw grupoAtividadeNotFound();
  if (!grupo.ativo) throw tipoAtividadeInvalido('grupo_atividade_id', 'inativo');
  return grupo;
};

/** @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto */
export const listar = async (contexto) => {
  const auth = exigirAuthContext(contexto?.auth);
  const registros = await listarTiposAtividade(auth.clienteId);
  return registros.map(comoTipoAtividadePublico);
};

/** @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {Record<string, unknown>} entrada */
export const criar = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const campos = camposDe(entrada);

  return prisma.$transaction(async (tx) => {
    const grupoId = String(campos.grupo_atividade_id);
    const grupo = await grupoAtivo(tx, auth.clienteId, grupoId);
    const nome = String(campos.nome);
    if (await existeTipoAtividadeComNomeNoGrupo(auth.clienteId, grupoId, nome, undefined, tx)) {
      throw tipoAtividadeNomeConflito();
    }
    const temCarencia = campos.tem_carencia === true;
    const registro = await inserirTipoAtividade(tx, {
      ...campos,
      cliente_id: auth.clienteId,
      grupo_atividade_id: grupoId,
      grupo_atividade_nome: grupo.nome_grupo,
      tem_carencia: temCarencia,
      dias_carencia: diasDeCarencia(temCarencia, campos.dias_carencia),
    });
    const publico = comoTipoAtividadePublico(registro);
    await registrarEvento(contexto, { acao: 'create', entidade: 'TipoAtividade', entidadeId: registro.id, dadosNovos: publico }, tx);
    return publico;
  });
};

/** @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {string} id @param {Record<string, unknown>} entrada */
export const atualizar = async (contexto, id, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    const anterior = await buscarTipoAtividade(auth.clienteId, id, tx);
    if (!anterior) throw tipoAtividadeNotFound();

    const campos = camposDe(entrada);
    const grupoId = String(campos.grupo_atividade_id ?? anterior.grupo_atividade_id);
    const trocouGrupo = grupoId !== anterior.grupo_atividade_id;
    if (trocouGrupo) {
      const grupo = await grupoAtivo(tx, auth.clienteId, grupoId);
      campos.grupo_atividade_nome = grupo.nome_grupo;
    } else {
      delete campos.grupo_atividade_id;
    }

    const nome = campos.nome ? String(campos.nome) : anterior.nome;
    if (nome === anterior.nome) delete campos.nome;
    if ((campos.nome || trocouGrupo) && (await existeTipoAtividadeComNomeNoGrupo(auth.clienteId, grupoId, nome, id, tx))) {
      throw tipoAtividadeNomeConflito();
    }

    // A carência é conferida no estado final sempre que um dos dois campos vem no corpo.
    if ('tem_carencia' in campos || 'dias_carencia' in campos) {
      const temCarencia = 'tem_carencia' in campos ? campos.tem_carencia === true : anterior.tem_carencia;
      const dias = 'dias_carencia' in campos ? campos.dias_carencia : anterior.dias_carencia;
      campos.tem_carencia = temCarencia;
      campos.dias_carencia = diasDeCarencia(temCarencia, dias);
    }

    const registro = Object.keys(campos).length ? await atualizarTipoAtividadePorId(tx, auth.clienteId, id, campos) : anterior;
    if (registro.nome !== anterior.nome) {
      await propagarNomeTipoAtividade(tx, auth.clienteId, id, String(registro.nome));
      // ATIVIDADES-B: o nome também é cache nas etapas dos modelos de processo.
      await propagarNomeTipoAtividadeNasEtapas(tx, auth.clienteId, id, String(registro.nome));
    }

    const publico = comoTipoAtividadePublico(registro);
    await registrarEvento(
      contexto,
      { acao: 'update', entidade: 'TipoAtividade', entidadeId: id, dadosAnteriores: comoTipoAtividadePublico(anterior), dadosNovos: publico },
      tx
    );
    return publico;
  });
};

/** @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {string} id */
export const excluir = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();

  await prisma.$transaction(async (tx) => {
    const anterior = await buscarTipoAtividade(auth.clienteId, id, tx);
    if (!anterior) throw tipoAtividadeNotFound();
    // D-PROD-770: tipo de tarefa, modelo, planejamento e atividade (regra única dos vínculos).
    const [preso] = await vinculosQuePrendem(tx, auth.clienteId, 'TipoAtividade', anterior);
    if (preso?.chave === 'tipos_tarefa') throw tipoAtividadeDeleteBlocked();
    if (preso?.chave === 'modelos_planejamento') throw tipoAtividadeUsadoEmModeloProcesso();
    if (preso) throw tipoAtividadeDeleteBlocked(`este tipo de atividade já foi usado em ${preso.chave === 'planejamentos' ? 'planejamento' : 'atividade lançada'} e não pode ser excluído; inative-o`, { details: { motivo: preso.chave, quantidade: preso.quantidade } });
    await guardarNaLixeira(contexto, tx, { entidade: 'TipoAtividade', id });
    await excluirTipoAtividadePorId(tx, auth.clienteId, id);
    await registrarEvento(
      contexto,
      { acao: 'delete', entidade: 'TipoAtividade', entidadeId: id, dadosAnteriores: comoTipoAtividadePublico(anterior) },
      tx
    );
  });
};

/**
 * "Gera atividade" do Tipo de tarefa: o tipo de atividade tem de ser deste cliente (outro = inexistente, sem
 * oráculo) e ativo. Devolve o registro (o nome vai para o cache do tipo de tarefa).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} id
 */
export const tipoAtividadeAtivoParaTarefa = async (tx, clienteId, id) => {
  const tipo = await buscarTipoAtividade(clienteId, id, tx);
  if (!tipo) throw tipoAtividadeNotFound();
  if (!tipo.ativo) throw tipoAtividadeInvalido('tipo_atividade_id', 'inativo');
  return tipo;
};

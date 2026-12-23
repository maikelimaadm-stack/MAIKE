/**
 * Serviço de TipoTarefa (P5.0, D-PROD-45).
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { buscarGrupo } from '../gruposAtividade/grupoAtividadeRepository.js';
import {
  tipoTarefaNotFound,
  tipoTarefaNomeConflito,
  grupoAtividadeNotFound,
  grupoAtividadeDeleteBlocked,
} from '../../shared/errors/AppError.js';
import {
  listarTipos,
  buscarTipo,
  existeTipoComNomeNoGrupo,
  inserirTipo,
  atualizarTipoPorId,
  excluirTipoPorId,
} from './tipoTarefaRepository.js';
import {
  propagarTipoTarefa,
} from '../lancamentosTarefa/lancamentoTarefaRepository.js';
import { tipoAtividadeAtivoParaTarefa } from '../tiposAtividade/tipoAtividadeService.js';
import { criarComIdDoAparelho, foiExcluidoNoHistorico, idDoAparelhoDe } from '../../shared/idempotency/idDoAparelho.js';
import { guardarNaLixeira } from '../lixeira/lixeiraGuardar.js';
import { vinculosQuePrendem } from '../vinculos/vinculosRegra.js';

const textoOuNulo = (valor) => {
  if (typeof valor !== 'string') return valor === undefined ? undefined : null;
  const limpo = valor.trim();
  return limpo === '' ? null : limpo;
};

const normalizarNomeTipo = (valor) => {
  const limpo = textoOuNulo(valor);
  if (limpo === undefined || limpo === null) return limpo;
  return limpo.toUpperCase();
};

/** @param {Record<string, unknown>} registro */
export const comoTipoPublico = (registro) => ({
  id: registro.id,
  nome_tipo: registro.nome_tipo,
  grupo_atividade_id: registro.grupo_atividade_id,
  grupo_atividade_nome: registro.grupo_atividade_nome,
  ativo: registro.ativo,
  descricao: registro.descricao ?? null,
  tipo_atividade_id: registro.tipo_atividade_id ?? null,
  tipo_atividade_nome: registro.tipo_atividade_nome ?? null,
  created_date:
    registro.createdAt instanceof Date ? registro.createdAt.toISOString() : registro.createdAt,
  updated_date:
    registro.updatedAt instanceof Date ? registro.updatedAt.toISOString() : registro.updatedAt,
});

const CAMPOS_EDITAVEIS = Object.freeze({
  nome_tipo: (v) => normalizarNomeTipo(v),
  grupo_atividade_id: (v) => textoOuNulo(v),
  ativo: (v) => (v === undefined ? undefined : Boolean(v)),
  descricao: (v) => textoOuNulo(v),
  tipo_atividade_id: (v) => textoOuNulo(v),
});

/** @param {Record<string, unknown>} entrada */
const camposDe = (entrada) => {
  /** @type {Record<string, unknown>} */
  const saida = {};
  for (const [campo, tratar] of Object.entries(CAMPOS_EDITAVEIS)) {
    if (!Object.prototype.hasOwnProperty.call(entrada, campo)) continue;
    const valor = tratar(entrada[campo]);
    if (valor !== undefined) saida[campo] = valor;
  }
  return saida;
};

/**
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {string} grupoId
 */
const resolverGrupo = async (tx, clienteId, grupoId) => {
  const grupo = await buscarGrupo(clienteId, grupoId, tx);
  if (!grupo) throw grupoAtividadeNotFound();
  return grupo;
};

/**
 * ATIVIDADES-A — "Gera atividade": acerta o cache do nome. Só confere o tipo de atividade quando ele MUDA (o tipo
 * de tarefa que já gerava um tipo depois inativado continua salvando o resto como antes). null tira o vínculo.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId
 * @param {Record<string, unknown>} campos @param {string|null} [atual]
 */
const resolverGeraAtividade = async (tx, clienteId, campos, atual = null) => {
  if (!Object.prototype.hasOwnProperty.call(campos, 'tipo_atividade_id')) return;
  const novo = campos.tipo_atividade_id ?? null;
  if (novo === atual) {
    delete campos.tipo_atividade_id;
    return;
  }
  if (novo === null) {
    campos.tipo_atividade_nome = null;
    return;
  }
  const tipo = await tipoAtividadeAtivoParaTarefa(tx, clienteId, String(novo));
  campos.tipo_atividade_nome = tipo.nome;
};

/** @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto */
export const listar = async (contexto) => {
  const auth = exigirAuthContext(contexto?.auth);
  const registros = await listarTipos(auth.clienteId);
  return registros.map(comoTipoPublico);
};

/**
 * Id gerado no aparelho (D-PROD-308): repetir a MESMA criação (resposta perdida com o sinal fraco) devolve o registro
 * já criado — e não `TIPO_TAREFA_NAME_CONFLICT` com ele mesmo. Sem id do aparelho, o servidor gera o id, como antes.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {Record<string, unknown>} entrada
 */
export const criar = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const { registro } = await criarComIdDoAparelho({
    id: idDoAparelhoDe(entrada?.id),
    clienteId: auth.clienteId,
    entidade: 'TipoTarefa',
    buscar: async (id) => {
      const existente = await getPrismaClient().tipoTarefa.findUnique({ where: { id } });
      if (existente) return { cliente_id: existente.cliente_id, registro: existente.cliente_id === auth.clienteId ? comoTipoPublico(existente) : null };
      return (await foiExcluidoNoHistorico(auth.clienteId, 'TipoTarefa', id)) ? { cliente_id: auth.clienteId, excluido: true, registro: null } : null;
    },
    criar: (id) => criarComId(contexto, auth, entrada, id),
  });
  return registro;
};

/**
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {import('../../shared/auth/authContext.js').AuthContext} auth
 * @param {Record<string, unknown>} entrada @param {string|null} idDoAparelho
 */
const criarComId = async (contexto, auth, entrada, idDoAparelho) => {
  const prisma = getPrismaClient();
  const campos = camposDe(entrada);

  const criado = await prisma.$transaction(async (tx) => {
    const grupoId = String(campos.grupo_atividade_id);
    const grupo = await resolverGrupo(tx, auth.clienteId, grupoId);
    const nome = String(campos.nome_tipo);

    if (await existeTipoComNomeNoGrupo(auth.clienteId, grupoId, nome, undefined, tx)) {
      throw tipoTarefaNomeConflito();
    }
    await resolverGeraAtividade(tx, auth.clienteId, campos);

    const registro = await inserirTipo(tx, {
      ...(idDoAparelho ? { id: idDoAparelho } : {}),
      ...campos,
      cliente_id: auth.clienteId,
      grupo_atividade_id: grupoId,
      grupo_atividade_nome: grupo.nome_grupo,
    });

    const publico = comoTipoPublico(registro);

    await registrarEvento(
      contexto,
      {
        acao: 'create',
        entidade: 'TipoTarefa',
        entidadeId: registro.id,
        dadosNovos: publico,
      },
      tx
    );

    return publico;
  });

  return criado;
};

/** @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {string} id @param {Record<string, unknown>} entrada */
export const atualizar = async (contexto, id, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    const anterior = await buscarTipo(auth.clienteId, id, tx);
    if (!anterior) throw tipoTarefaNotFound();

    const campos = camposDe(entrada);
    await resolverGeraAtividade(tx, auth.clienteId, campos, anterior.tipo_atividade_id ?? null);
    const grupoId = String(campos.grupo_atividade_id ?? anterior.grupo_atividade_id);
    let nomeGrupo = anterior.grupo_atividade_nome;

    if (campos.grupo_atividade_id && campos.grupo_atividade_id !== anterior.grupo_atividade_id) {
      const grupo = await resolverGrupo(tx, auth.clienteId, grupoId);
      nomeGrupo = grupo.nome_grupo;
    }
    if (nomeGrupo !== anterior.grupo_atividade_nome) {
      campos.grupo_atividade_nome = nomeGrupo;
    }

    const nomeTipo = campos.nome_tipo ? String(campos.nome_tipo) : anterior.nome_tipo;
    if (
      (campos.nome_tipo && campos.nome_tipo !== anterior.nome_tipo) ||
      (campos.grupo_atividade_id && campos.grupo_atividade_id !== anterior.grupo_atividade_id)
    ) {
      if (await existeTipoComNomeNoGrupo(auth.clienteId, grupoId, nomeTipo, id, tx)) {
        throw tipoTarefaNomeConflito();
      }
    }

    const registro = Object.keys(campos).length
      ? await atualizarTipoPorId(tx, auth.clienteId, id, campos)
      : anterior;

    if (registro.nome_tipo !== anterior.nome_tipo || registro.grupo_atividade_id !== anterior.grupo_atividade_id) {
      await propagarTipoTarefa(tx, auth.clienteId, registro);
    }

    const publico = comoTipoPublico(registro);

    await registrarEvento(
      contexto,
      {
        acao: 'update',
        entidade: 'TipoTarefa',
        entidadeId: id,
        dadosAnteriores: comoTipoPublico(anterior),
        dadosNovos: publico,
      },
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
    const anterior = await buscarTipo(auth.clienteId, id, tx);
    if (!anterior) throw tipoTarefaNotFound();

    const presos = await vinculosQuePrendem(tx, auth.clienteId, 'TipoTarefa', anterior); // D-PROD-770
    if (presos.length) {
      throw grupoAtividadeDeleteBlocked('não é possível excluir tipo com lançamentos de tarefa vinculados');
    }

    await guardarNaLixeira(contexto, tx, { entidade: 'TipoTarefa', id });
    await excluirTipoPorId(tx, auth.clienteId, id);

    await registrarEvento(
      contexto,
      {
        acao: 'delete',
        entidade: 'TipoTarefa',
        entidadeId: id,
        dadosAnteriores: comoTipoPublico(anterior),
      },
      tx
    );
  });
};

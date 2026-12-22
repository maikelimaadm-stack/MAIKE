/**
 * D-PROD-392 — comentários e anexos (áudio) da tarefa.
 *
 *  - comentário: texto e/ou anexos (pelo menos um dos dois); o id pode vir do aparelho;
 *  - anexo solto na tarefa (áudio) ou dentro do comentário; as fotos da tarefa continuam em `fotos`;
 *  - limites: áudio até 180 s e 2 MB; até 10 anexos por tarefa (fora as fotos) e 3 por comentário → 400
 *    `TAREFA_ANEXO_LIMITE`, nada gravado;
 *  - comentar e anexar: quem gerencia ou um responsável; excluir anexo: o autor ou quem gerencia;
 *  - cada um grava a linha do histórico com o autor ("Comentário", "Anexo", "Anexo removido");
 *  - criar é idempotente pela `operation_id` (`tarefa.comentario`, `tarefa.anexo`).
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError, attachmentOwnerInvalid, tarefaAnexoLimite } from '../../shared/errors/AppError.js';
import { idDoAparelhoDe } from '../../shared/idempotency/idDoAparelho.js';
import { executarComIdempotencia, fingerprintDePayload } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { consultarMudancas } from '../../shared/sincronizacao/mudancasIncrementais.js';
import { carregarAutorizacao } from '../../shared/auth/autorizacaoTela.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { buscarLancamento, travarLancamento } from './lancamentoTarefaRepository.js';
import {
  SELECAO_ANEXO, SELECAO_COMENTARIO, buscarAnexoDaTarefa, buscarComentario, buscarComentarioPorIdEmQualquerTenant, contarAnexosDaTarefa,
  excluirAnexoPorId, inserirAnexo, inserirComentario, listarComentariosDaTarefa,
} from './tarefaComentarioRepository.js';
import { autorDoContexto, exigirPermissaoNaTarefa, gravarHistoricoTx } from './tarefaComum.js';
import { podeNaTarefa, tarefaSemPermissao } from './tarefaPermissoes.js';
import { guardarNaLixeira } from '../lixeira/lixeiraService.js';

export const TIPO_OPERACAO_COMENTARIO = 'tarefa.comentario';
export const TIPO_OPERACAO_ANEXO = 'tarefa.anexo';

export const TIPOS_ANEXO = Object.freeze(['foto', 'audio']);
export const LIMITES_ANEXO = Object.freeze({
  /** Áudio: até 3 minutos. */
  audioSegundos: 180,
  /** Áudio: até 2 MB. */
  audioBytes: 2 * 1024 * 1024,
  /** Anexos por tarefa (comentários + soltos; as fotos da tarefa ficam fora). */
  porTarefa: 10,
  /** Anexos por comentário. */
  porComentario: 3,
});

/** Tamanho do começo do texto do comentário que vai para o histórico. */
const TAMANHO_RESUMO = 80;

const iso = (v) => (v instanceof Date ? v.toISOString() : v);

/** @param {Record<string, any>} r */
export const comoAnexoPublico = (r) => ({
  id: r.id,
  empresa_id: r.empresa_id,
  tarefa_id: r.tarefa_id,
  comentario_id: r.comentario_id ?? null,
  tipo: r.tipo,
  url: r.url,
  nome: r.nome ?? null,
  duracao_segundos: r.duracao_segundos ?? null,
  tamanho_bytes: r.tamanho_bytes ?? null,
  mime: r.mime ?? null,
  autor_id: r.autor_id,
  autor_nome: r.autor_nome ?? null,
  created_date: iso(r.createdAt),
  updated_date: iso(r.updatedAt),
});

/** @param {Record<string, any>} r */
export const comoComentarioPublico = (r) => ({
  id: r.id,
  empresa_id: r.empresa_id,
  tarefa_id: r.tarefa_id,
  autor_id: r.autor_id,
  autor_nome: r.autor_nome ?? null,
  texto: r.texto ?? null,
  anexos: Array.isArray(r.anexos) ? r.anexos.map(comoAnexoPublico) : [],
  created_date: iso(r.createdAt),
  updated_date: iso(r.updatedAt),
});

/** @param {unknown} v */
const textoLimpo = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/**
 * Normaliza e confere um anexo do corpo (tipo, tamanho e duração do áudio).
 * @param {Record<string, any>} a
 */
const anexoValido = (a) => {
  const tipo = String(a?.tipo ?? '');
  if (!TIPOS_ANEXO.includes(tipo)) throw new AppError('REQUEST_VALIDATION_FAILED', 'tipo do anexo deve ser foto ou audio', { details: { field: 'tipo', reason: 'enum' } });
  const url = textoLimpo(a?.url);
  if (!url) throw new AppError('REQUEST_VALIDATION_FAILED', 'o anexo precisa do endereço (url)', { details: { field: 'url', reason: 'obrigatorio' } });
  const duracao = a?.duracao_segundos ?? null;
  const tamanho = a?.tamanho_bytes ?? null;
  if (tipo === 'audio') {
    if (duracao !== null && Number(duracao) > LIMITES_ANEXO.audioSegundos) {
      throw tarefaAnexoLimite('o áudio passa de 3 minutos (180 s); grave um mais curto', { field: 'duracao_segundos', limite: LIMITES_ANEXO.audioSegundos });
    }
    if (tamanho !== null && Number(tamanho) > LIMITES_ANEXO.audioBytes) {
      throw tarefaAnexoLimite('o áudio passa de 2 MB; grave um mais curto', { field: 'tamanho_bytes', limite: LIMITES_ANEXO.audioBytes });
    }
  }
  return {
    tipo,
    url,
    nome: textoLimpo(a?.nome),
    duracao_segundos: duracao === null ? null : Math.trunc(Number(duracao)),
    tamanho_bytes: tamanho === null ? null : Math.trunc(Number(tamanho)),
    mime: textoLimpo(a?.mime),
  };
};

/**
 * Confere o limite de anexos da tarefa (os que já existem + os novos).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} tarefaId @param {number} novos
 */
const exigirLimiteDaTarefa = async (tx, clienteId, tarefaId, novos) => {
  const existentes = await contarAnexosDaTarefa(tx, clienteId, tarefaId);
  if (existentes + novos > LIMITES_ANEXO.porTarefa) {
    throw tarefaAnexoLimite(`a tarefa já tem ${existentes} anexo(s); o limite é ${LIMITES_ANEXO.porTarefa} (as fotos da tarefa não contam)`, {
      limite: LIMITES_ANEXO.porTarefa, existentes,
    });
  }
};

/**
 * Lê a tarefa sob trava e confere a permissão da operação.
 * @param {any} contexto @param {import('@prisma/client').Prisma.TransactionClient} tx @param {any} auth @param {string} tarefaId @param {string} operacao
 */
const tarefaComPermissao = async (contexto, tx, auth, tarefaId, operacao) => {
  await travarLancamento(tx, auth.clienteId, tarefaId);
  const tarefa = await buscarLancamento(auth.clienteId, tarefaId, tx);
  if (!tarefa) throw attachmentOwnerInvalid('tarefa não encontrada');
  await exigirPermissaoNaTarefa(contexto, tx, auth, tarefa, operacao);
  return tarefa;
};

/**
 * Descrição do comentário no histórico: o começo do texto, ou "Áudio"/"Foto" quando só tem anexo.
 * @param {string|null} texto @param {Array<{tipo: string}>} anexos
 */
const resumoDoComentario = (texto, anexos) => {
  if (texto) return [...texto].length > TAMANHO_RESUMO ? `${[...texto].slice(0, TAMANHO_RESUMO).join('')}…` : texto;
  return anexos.some((a) => a.tipo === 'audio') ? 'Áudio' : 'Foto';
};

/** `GET /lancamentos-tarefa/:id/comentarios` — ver: quem está autenticado. @param {any} contexto @param {string} tarefaId */
export const listarComentarios = async (contexto, tarefaId) => {
  const auth = exigirAuthContext(contexto?.auth);
  const tarefa = await buscarLancamento(auth.clienteId, tarefaId);
  if (!tarefa) throw attachmentOwnerInvalid('tarefa não encontrada');
  const lista = await listarComentariosDaTarefa(auth.clienteId, tarefaId);
  return lista.map(comoComentarioPublico);
};

/**
 * `POST /lancamentos-tarefa/:id/comentarios`.
 * @param {any} contexto @param {string} tarefaId
 * @param {{ operation_id: string, id?: string, texto?: string|null, anexos?: Array<Record<string, any>> }} entrada
 */
export const criarComentario = async (contexto, tarefaId, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const fingerprint = fingerprintDePayload({ tarefa_id: tarefaId, ...entrada });
  const r = await prisma.$transaction(async (tx) =>
    executarComIdempotencia(tx, {
      clienteId: auth.clienteId,
      operationKey: String(entrada.operation_id),
      tipoOperacao: TIPO_OPERACAO_COMENTARIO,
      fingerprint,
      executar: async () => {
        const texto = textoLimpo(entrada.texto);
        const anexos = (Array.isArray(entrada.anexos) ? entrada.anexos : []).map(anexoValido);
        if (!texto && anexos.length === 0) {
          throw new AppError('REQUEST_VALIDATION_FAILED', 'escreva o comentário ou mande um anexo', { details: { field: 'texto', reason: 'obrigatorio' } });
        }
        if (anexos.length > LIMITES_ANEXO.porComentario) {
          throw tarefaAnexoLimite(`o comentário pode ter até ${LIMITES_ANEXO.porComentario} anexos`, { limite: LIMITES_ANEXO.porComentario });
        }
        const tarefa = await tarefaComPermissao(contexto, tx, auth, tarefaId, anexos.length > 0 ? 'anexar' : 'comentar');

        // Id gerado no aparelho: já existe neste tenant → devolve o mesmo; em outro → recusa (sem dizer de quem).
        const idDoAparelho = idDoAparelhoDe(entrada.id);
        if (idDoAparelho) {
          const existente = await buscarComentarioPorIdEmQualquerTenant(tx, idDoAparelho);
          if (existente) {
            if (existente.cliente_id !== auth.clienteId || existente.tarefa_id !== tarefaId) {
              throw new AppError('ID_DO_APARELHO_EM_USO', 'este id já está em uso; gere outro', { details: { id: idDoAparelho, entidade: 'ComentarioTarefa' } });
            }
            return { httpStatus: 201, body: comoComentarioPublico(existente) };
          }
        }
        if (anexos.length > 0) await exigirLimiteDaTarefa(tx, auth.clienteId, tarefaId, anexos.length);

        const autor = await autorDoContexto(tx, auth);
        const criado = await inserirComentario(tx, {
          ...(idDoAparelho ? { id: idDoAparelho } : {}),
          cliente_id: auth.clienteId,
          empresa_id: tarefa.empresa_id,
          tarefa_id: tarefaId,
          autor_id: autor.autor_id,
          autor_nome: autor.autor_nome,
          texto,
        });
        for (const a of anexos) {
          const anexo = await inserirAnexo(tx, {
            ...a,
            cliente_id: auth.clienteId,
            empresa_id: tarefa.empresa_id,
            tarefa_id: tarefaId,
            comentario_id: criado.id,
            autor_id: autor.autor_id,
            autor_nome: autor.autor_nome,
          });
          await registrarEvento(contexto, { acao: 'create', entidade: 'AnexoTarefa', entidadeId: anexo.id, dadosNovos: comoAnexoPublico(anexo) }, tx);
        }
        const comentario = /** @type {Record<string, any>} */ (await buscarComentario(tx, auth.clienteId, criado.id));
        const publico = comoComentarioPublico(comentario);
        await registrarEvento(contexto, { acao: 'create', entidade: 'ComentarioTarefa', entidadeId: criado.id, dadosNovos: publico }, tx);
        await gravarHistoricoTx(contexto, tx, auth, tarefa, { evento: 'Comentário', descricao: resumoDoComentario(texto, anexos), autor });
        return { httpStatus: 201, body: publico };
      },
    })
  );
  return r.body;
};

/**
 * `POST /lancamentos-tarefa/:id/anexos` — anexo solto na tarefa (ex.: áudio).
 * @param {any} contexto @param {string} tarefaId @param {{ operation_id: string, anexo: Record<string, any> }} entrada
 */
export const criarAnexo = async (contexto, tarefaId, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const fingerprint = fingerprintDePayload({ tarefa_id: tarefaId, ...entrada });
  const r = await prisma.$transaction(async (tx) =>
    executarComIdempotencia(tx, {
      clienteId: auth.clienteId,
      operationKey: String(entrada.operation_id),
      tipoOperacao: TIPO_OPERACAO_ANEXO,
      fingerprint,
      executar: async () => {
        const dados = anexoValido(entrada.anexo);
        const tarefa = await tarefaComPermissao(contexto, tx, auth, tarefaId, 'anexar');
        await exigirLimiteDaTarefa(tx, auth.clienteId, tarefaId, 1);
        const autor = await autorDoContexto(tx, auth);
        const anexo = await inserirAnexo(tx, {
          ...dados,
          cliente_id: auth.clienteId,
          empresa_id: tarefa.empresa_id,
          tarefa_id: tarefaId,
          autor_id: autor.autor_id,
          autor_nome: autor.autor_nome,
        });
        const publico = comoAnexoPublico(anexo);
        await registrarEvento(contexto, { acao: 'create', entidade: 'AnexoTarefa', entidadeId: anexo.id, dadosNovos: publico }, tx);
        await gravarHistoricoTx(contexto, tx, auth, tarefa, { evento: 'Anexo', descricao: dados.nome ?? (dados.tipo === 'audio' ? 'Áudio' : 'Foto'), autor });
        return { httpStatus: 201, body: publico };
      },
    })
  );
  return r.body;
};

/**
 * `DELETE /lancamentos-tarefa/:id/anexos/:anexoId` — o autor ou quem gerencia.
 * @param {any} contexto @param {string} tarefaId @param {string} anexoId
 */
export const excluirAnexo = async (contexto, tarefaId, anexoId) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  await prisma.$transaction(async (tx) => {
    await travarLancamento(tx, auth.clienteId, tarefaId);
    const tarefa = await buscarLancamento(auth.clienteId, tarefaId, tx);
    if (!tarefa) throw attachmentOwnerInvalid('tarefa não encontrada');
    const anexo = await buscarAnexoDaTarefa(tx, auth.clienteId, tarefaId, anexoId);
    if (!anexo) throw attachmentOwnerInvalid('anexo não encontrado nesta tarefa');
    const aut = await carregarAutorizacao(contexto, tx);
    if (!podeNaTarefa(aut, 'excluir_anexo', { ehAutor: anexo.autor_id === auth.usuarioId })) throw tarefaSemPermissao('excluir_anexo', tarefaId);
    await guardarNaLixeira(contexto, tx, { entidade: 'AnexoTarefa', id: anexoId });
    await excluirAnexoPorId(tx, auth.clienteId, anexoId);
    await registrarEvento(contexto, { acao: 'delete', entidade: 'AnexoTarefa', entidadeId: anexoId, dadosAnteriores: comoAnexoPublico(anexo) }, tx);
    const autor = await autorDoContexto(tx, auth);
    await gravarHistoricoTx(contexto, tx, auth, tarefa, { evento: 'Anexo removido', descricao: anexo.nome ?? (anexo.tipo === 'audio' ? 'Áudio' : 'Foto'), autor });
  });
};

/** `GET /comentarios-tarefa/mudancas`. @param {any} contexto @param {{desde?: string, cursor?: string, limite?: number}} query */
export const mudancasComentarios = async (contexto, query) => {
  const auth = exigirAuthContext(contexto?.auth);
  return consultarMudancas({
    clienteId: auth.clienteId, query, modelo: 'comentarioTarefa', entidadeAuditoria: 'ComentarioTarefa', publico: comoComentarioPublico, selecao: SELECAO_COMENTARIO,
  });
};

/** `GET /anexos-tarefa/mudancas`. @param {any} contexto @param {{desde?: string, cursor?: string, limite?: number}} query */
export const mudancasAnexos = async (contexto, query) => {
  const auth = exigirAuthContext(contexto?.auth);
  return consultarMudancas({
    clienteId: auth.clienteId, query, modelo: 'anexoTarefa', entidadeAuditoria: 'AnexoTarefa', publico: comoAnexoPublico, selecao: SELECAO_ANEXO,
  });
};

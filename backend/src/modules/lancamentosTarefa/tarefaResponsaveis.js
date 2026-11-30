/**
 * D-PROD-392 — os responsáveis da tarefa (0 a 10, usuários do tenant, nome lido do cadastro).
 *
 * Entrada: `responsaveis_ids` (app novo) ou `responsavel_id` (app antigo, vale como `[responsavel_id]`; o app antigo
 * reenviando o mesmo responsável que a tarefa já tem não mexe na lista). Até a fatia 2b, `responsavel_id` e
 * `responsavel` da tarefa acompanham o PRIMEIRO responsável (o app antigo lê esses dois). Incluir ou remover grava
 * "Responsável incluído"/"Responsável removido" no histórico (na edição).
 */

import { AppError } from '../../shared/errors/AppError.js';
import { buscarUsuariosDoTenant, inserirResponsaveis, listarResponsaveisDaTarefa, removerResponsaveis } from './tarefaComentarioRepository.js';
import { gravarHistoricoTx } from './tarefaComum.js';
import { MAX_RESPONSAVEIS } from './tarefaRegras.js';

const tem = (o, k) => Object.prototype.hasOwnProperty.call(o ?? {}, k);

/** @param {unknown} v */
const idLimpo = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/**
 * A lista pedida, ou null quando o corpo não mexe nos responsáveis.
 * @param {Record<string, unknown>} corpo @param {{ responsavel_id?: string|null }|null} [anterior] a tarefa antes (na edição)
 * @returns {string[]|null}
 */
export const responsaveisPedidos = (corpo, anterior = null) => {
  if (tem(corpo, 'responsaveis_ids')) {
    const lista = Array.isArray(corpo.responsaveis_ids) ? corpo.responsaveis_ids : [];
    const ids = lista.map(idLimpo).filter((x) => x !== null);
    const unicos = [...new Set(ids)];
    if (unicos.length > MAX_RESPONSAVEIS) {
      throw new AppError('REQUEST_VALIDATION_FAILED', `a tarefa pode ter até ${MAX_RESPONSAVEIS} responsáveis`, {
        details: { field: 'responsaveis_ids', reason: 'max_items', limite: MAX_RESPONSAVEIS },
      });
    }
    return /** @type {string[]} */ (unicos);
  }
  if (tem(corpo, 'responsavel_id')) {
    const id = idLimpo(corpo.responsavel_id);
    if (anterior && id === (anterior.responsavel_id ?? null)) return null;
    return id ? [id] : [];
  }
  return null;
};

/**
 * Grava a lista nova (dentro da transação de quem chama). Devolve os campos de compatibilidade (o primeiro).
 * @param {any} contexto @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {import('../../shared/auth/authContext.js').AuthContext} auth
 * @param {Record<string, any>} tarefa @param {string[]} idsNovos
 * @param {{ autor: { autor_id: string, autor_nome: string|null }, historico: boolean }} opcoes
 * @returns {Promise<{ mudou: boolean, compat: { responsavel_id: string|null, responsavel: string|null } }>}
 */
export const gravarResponsaveisTx = async (contexto, tx, auth, tarefa, idsNovos, { autor, historico }) => {
  const atuais = await listarResponsaveisDaTarefa(tx, auth.clienteId, tarefa.id);
  const idsAtuais = atuais.map((r) => r.usuario_id);
  const incluir = idsNovos.filter((id) => !idsAtuais.includes(id));
  const remover = atuais.filter((r) => !idsNovos.includes(r.usuario_id));

  /** @type {Map<string, string|null>} */
  const nomes = new Map();
  if (incluir.length > 0) {
    const usuarios = await buscarUsuariosDoTenant(tx, auth.clienteId, incluir);
    for (const u of usuarios) nomes.set(u.id, String(u.nome || u.login || '').trim().slice(0, 255) || null);
    const desconhecidos = incluir.filter((id) => !nomes.has(id));
    if (desconhecidos.length > 0) {
      throw new AppError('REQUEST_VALIDATION_FAILED', 'responsável não encontrado entre os usuários desta fazenda', {
        details: { field: 'responsaveis_ids', reason: 'usuario_inexistente', ids: desconhecidos },
      });
    }
  }

  if (remover.length > 0) await removerResponsaveis(tx, auth.clienteId, tarefa.id, remover.map((r) => r.usuario_id));
  if (incluir.length > 0) {
    // Ordem de inclusão: a hora de criação de cada linha anda 1 ms, na ordem pedida.
    const base = Date.now();
    await inserirResponsaveis(
      tx,
      incluir.map((id, i) => ({
        cliente_id: auth.clienteId,
        tarefa_id: tarefa.id,
        usuario_id: id,
        usuario_nome: nomes.get(id) ?? null,
        createdAt: new Date(base + i),
      }))
    );
  }

  const ficaram = [...atuais.filter((r) => idsNovos.includes(r.usuario_id)), ...incluir.map((id) => ({ usuario_id: id, usuario_nome: nomes.get(id) ?? null }))];
  const primeiro = ficaram[0] ?? null;
  const compat = { responsavel_id: primeiro?.usuario_id ?? null, responsavel: primeiro?.usuario_nome ?? null };

  if (historico) {
    for (const r of remover) await gravarHistoricoTx(contexto, tx, auth, { ...tarefa, ...compat }, { evento: 'Responsável removido', descricao: r.usuario_nome ?? r.usuario_id, autor });
    for (const id of incluir) await gravarHistoricoTx(contexto, tx, auth, { ...tarefa, ...compat }, { evento: 'Responsável incluído', descricao: nomes.get(id) ?? id, autor });
  }
  return { mudou: incluir.length > 0 || remover.length > 0, compat };
};

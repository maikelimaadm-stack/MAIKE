/**
 * D-PROD-730 — a lixeira: o que é excluído fica guardado por 30 dias e pode voltar.
 *
 * Cada serviço que exclui chama `guardarNaLixeira` DENTRO da própria transação, imediatamente antes de apagar: se a
 * exclusão falhar, nada fica na lixeira; se a cópia falhar, nada é apagado.
 *
 * O item guarda só o ID de quem excluiu e de quem restaurou; o nome é lido na hora (quem saiu da organização aparece
 * como "Usuário removido", igual ao resto do sistema).
 */

import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';

import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { acaoNaoPermitida, carregarAutorizacao } from '../../shared/auth/autorizacaoTela.js';
import { AppError } from '../../shared/errors/AppError.js';
import { emTransacao } from '../../shared/prisma/transacaoConcorrente.js';
import { registrarEvento, registrarEventoDeSistema } from '../auditoria/auditService.js';
import { decodificarCursor, codificarCursor } from '../../shared/pagination/keysetCursor.js';
import { STATUS_EXCLUIDO } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { devolverCopia, religar, sqlDaCopia } from './lixeiraCopia.js';
import { DIAS_NA_LIXEIRA, MODOS, TIPOS_DA_LIXEIRA, entidadesPermitidas, tipoDaLixeira } from './lixeiraTipos.js';
import { CONFERENCIAS, REFAZER } from './lixeiraRefazer.js';

const TX = Object.freeze({ maxWait: 5000, timeout: 20000, lockTimeoutMs: 8000 });
const DIA_MS = 24 * 60 * 60 * 1000;

const naoEncontrado = () => new AppError('LIXEIRA_ITEM_NOT_FOUND', 'este item não está mais na lixeira');

/**
 * Guarda na lixeira o registro que ESTA transação vai excluir. Chamar antes de apagar as linhas.
 *
 * @param {any} contexto
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {{ entidade: string, id: string, nome?: string|null, empresaId?: string|null, dados?: Record<string, unknown>|null,
 *   ligacoes?: import('./lixeiraCopia.js').Ligacao[] }} p
 *   `nome` e `empresaId`: só quando não saem das colunas da própria linha. `dados`: o que o REFAZER precisa além do
 *   documento que fica no banco.
 */
export const guardarNaLixeira = async (contexto, tx, { entidade, id, nome = null, empresaId = null, dados = null, ligacoes = [] }) => {
  const auth = exigirAuthContext(contexto?.auth);
  const tipo = tipoDaLixeira(entidade);
  if (!tipo) throw new Error(`entidade fora da lixeira: ${entidade}`);
  const raiz = tipo.tabelas?.[0]?.tabela ?? null;
  const copia = raiz ? sqlDaCopia(tipo.tabelas ?? [], auth.clienteId, id) : Prisma.sql`${dados ? JSON.stringify(dados) : null}::jsonb`;
  const doRegistro = (/** @type {string} */ coluna) => (raiz ? Prisma.sql`NULLIF(btrim(c.d->${raiz}::text->0->>${coluna}::text), '')` : Prisma.sql`NULL::text`);
  const nomes = [Prisma.sql`NULLIF(btrim(${nome}::text), '')`, ...(tipo.nome ?? []).map(doRegistro), Prisma.sql`${tipo.rotulo}::text`];
  const agora = new Date();
  const gravadas = await tx.$executeRaw`
    INSERT INTO "ItemLixeira" ("id", "cliente_id", "empresa_id", "entidade", "registro_id", "nome", "modo", "dados", "ligacoes", "excluido_em", "excluido_por_id", "expira_em", "createdAt", "updatedAt")
    SELECT ${randomUUID()}, ${auth.clienteId}, COALESCE(${empresaId}::text, ${doRegistro('empresa_id')}), ${entidade}, ${id}, left(COALESCE(${Prisma.join(nomes)}), 255), ${tipo.modo},
           c.d, ${ligacoes.length ? JSON.stringify(ligacoes) : null}::jsonb, ${agora}, ${auth.usuarioId}, ${new Date(agora.getTime() + DIAS_NA_LIXEIRA * DIA_MS)}, ${agora}, ${agora}
      FROM (SELECT ${copia} AS d) c
     WHERE ${raiz ? Prisma.sql`jsonb_array_length(c.d->${raiz}::text) = 1` : Prisma.sql`true`}`;
  if (gravadas !== 1) throw new Error(`nada a guardar na lixeira: ${entidade}`);
};

/** @param {any} contexto */
const autorizacaoDaLixeira = async (contexto) => {
  const aut = await carregarAutorizacao(contexto);
  const entidades = entidadesPermitidas(aut);
  if (entidades.length === 0) throw acaoNaoPermitida({ tela: 'lixeira', acao: 'visualizar' });
  return { aut, entidades };
};

const COMO = Object.freeze({ [MODOS.COPIA]: 'volta_igual', [MODOS.REFAZER]: 'lancado_de_novo', [MODOS.SEM_VOLTA]: 'sem_volta' });

const SELECAO = Object.freeze({
  id: true, empresa_id: true, entidade: true, registro_id: true, nome: true, modo: true, situacao: true, excluido_em: true, excluido_por_id: true,
  expira_em: true, restaurado_em: true, restaurado_por_id: true, restaurado_como_id: true,
});

/** @param {any} item @param {Map<string, string>} nomes @param {Date} agora */
const comoPublico = (item, nomes, agora) => {
  const tipo = tipoDaLixeira(item.entidade);
  const pessoa = (/** @type {string|null} */ id) => (id ? { id, nome: nomes.get(id) ?? 'Usuário removido' } : null);
  return {
    id: item.id,
    tipo: item.entidade,
    tipo_nome: tipo?.rotulo ?? item.entidade,
    registro_id: item.registro_id,
    nome: item.nome,
    empresa_id: item.empresa_id,
    situacao: item.situacao,
    como_volta: COMO[/** @type {keyof typeof COMO} */ (item.modo)] ?? 'sem_volta',
    pode_restaurar: item.situacao === 'NA_LIXEIRA' && item.modo !== MODOS.SEM_VOLTA && item.expira_em > agora,
    porque_nao_volta: item.modo === MODOS.SEM_VOLTA ? (tipo?.porque ?? null) : null,
    excluido_em: item.excluido_em.toISOString(),
    excluido_por: pessoa(item.excluido_por_id),
    expira_em: item.expira_em.toISOString(),
    dias_restantes: item.situacao === 'NA_LIXEIRA' ? Math.max(0, Math.ceil((item.expira_em.getTime() - agora.getTime()) / DIA_MS)) : null,
    restaurado_em: item.restaurado_em?.toISOString() ?? null,
    restaurado_por: pessoa(item.restaurado_por_id),
    restaurado_como_id: item.restaurado_como_id,
  };
};

/** Os nomes de hoje das pessoas dos itens. @param {any} db @param {string} clienteId @param {any[]} itens */
const nomesDasPessoas = async (db, clienteId, itens) => {
  const ids = [...new Set(itens.flatMap((i) => [i.excluido_por_id, i.restaurado_por_id]).filter(Boolean))];
  if (ids.length === 0) return new Map();
  const linhas = await db.usuario.findMany({ where: { cliente_id: clienteId, id: { in: ids } }, select: { id: true, nome: true } });
  return new Map(linhas.map((/** @type {any} */ u) => [u.id, u.nome]));
};

/**
 * `GET /lixeira` — o que saiu e ainda pode voltar (ou, com `situacao=restaurados`, o que já voltou), do mais recente ao
 * mais antigo, só dos tipos que a pessoa pode excluir. O vencido não aparece, mesmo antes de ser removido.
 * @param {any} contexto
 * @param {{ empresa_id?: string, tipo?: string, busca?: string, situacao?: 'na_lixeira'|'restaurados', cursor?: string, limite?: number }} [filtro]
 */
export const listar = async (contexto, filtro = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const { entidades } = await autorizacaoDaLixeira(contexto);
  const agora = new Date();
  const limite = Math.min(Math.max(Number(filtro.limite) || 50, 1), 100);
  const restaurados = filtro.situacao === 'restaurados';
  const campo = restaurados ? 'restaurado_em' : 'excluido_em';
  const cursor = filtro.cursor ? decodificarCursor(filtro.cursor) : null;
  if (filtro.cursor && !cursor) throw new AppError('VALIDATION_ERROR', 'cursor inválido');
  const pedidas = filtro.tipo ? entidades.filter((e) => e === filtro.tipo) : entidades;
  const busca = typeof filtro.busca === 'string' ? filtro.busca.trim() : '';
  const db = getPrismaClient();
  const linhas = await db.itemLixeira.findMany({
    where: {
      cliente_id: auth.clienteId,
      entidade: { in: pedidas },
      ...(restaurados ? { situacao: 'RESTAURADO' } : { situacao: 'NA_LIXEIRA', expira_em: { gt: agora } }),
      AND: [
        // Cadastro sem fazenda (da organização inteira) aparece em qualquer uma.
        ...(filtro.empresa_id ? [{ OR: [{ empresa_id: filtro.empresa_id }, { empresa_id: null }] }] : []),
        ...(busca ? [{ nome: { contains: busca, mode: /** @type {const} */ ('insensitive') } }] : []),
        ...(cursor ? [{ OR: [{ [campo]: { lt: cursor.createdAt } }, { [campo]: cursor.createdAt, id: { lt: cursor.id } }] }] : []),
      ],
    },
    orderBy: [{ [campo]: 'desc' }, { id: 'desc' }],
    take: limite + 1,
    select: SELECAO,
  });
  const pagina = linhas.slice(0, limite);
  const nomes = await nomesDasPessoas(db, auth.clienteId, pagina);
  const ultimo = /** @type {any} */ (pagina.at(-1));
  return {
    itens: pagina.map((i) => comoPublico(i, nomes, agora)),
    proximo_cursor: linhas.length > limite && ultimo ? codificarCursor({ createdAt: ultimo[campo], id: ultimo.id }) : null,
    dias: DIAS_NA_LIXEIRA,
    tipos: entidades.map((e) => ({ tipo: e, nome: TIPOS_DA_LIXEIRA[e].rotulo })),
  };
};

/** O item, travado até o fim da transação. @param {any} tx @param {string} clienteId @param {string} id */
const travarItem = async (tx, clienteId, id) => {
  await tx.$queryRaw`SELECT "id" FROM "ItemLixeira" WHERE "cliente_id" = ${clienteId} AND "id" = ${id} FOR UPDATE`;
  return tx.itemLixeira.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id } }, select: SELECAO });
};

/** Unique, chave estrangeira e regra de domínio do banco, também no SQL bruto (P2010). @param {unknown} erro */
const codigoDoBanco = (erro) => {
  const e = /** @type {any} */ (erro);
  if (e?.code === 'P2010') return String(e.meta?.code ?? '');
  return { P2002: '23505', P2003: '23503', P2004: '23514' }[/** @type {string} */ (e?.code)] ?? '';
};

/** @param {any} item @returns {(erro: unknown) => never} */
const traduzirVolta = (item) => (erro) => {
  const nome = String(item.nome);
  const codigo = erro instanceof AppError ? '' : codigoDoBanco(erro);
  if (codigo === '23505') {
    throw new AppError('LIXEIRA_NOME_EM_USO', `Já existe outro registro com o mesmo nome, número ou código de "${nome}". Mude o que está em uso e restaure de novo.`, { cause: erro });
  }
  if (codigo === '23503' || codigo === '23502' || codigo === '23514') {
    throw new AppError('LIXEIRA_SEM_VOLTA', `Não dá para restaurar "${nome}": o cadastro mudou depois da exclusão.`, { cause: erro });
  }
  throw erro;
};

/** Marca o item como restaurado e registra quem fez. @param {any} contexto @param {any} tx @param {any} item @param {string|null} comoId */
const concluir = async (contexto, tx, item, comoId) => {
  const auth = exigirAuthContext(contexto?.auth);
  const agora = new Date();
  const gravado = await tx.itemLixeira.update({
    where: { cliente_id_id: { cliente_id: auth.clienteId, id: item.id } },
    data: { situacao: 'RESTAURADO', restaurado_em: agora, restaurado_por_id: auth.usuarioId, restaurado_como_id: comoId, dados: Prisma.DbNull, ligacoes: Prisma.DbNull },
    select: SELECAO,
  });
  await registrarEvento(
    contexto,
    {
      acao: 'restaurar',
      entidade: tipoDaLixeira(item.entidade)?.trilha ?? item.entidade,
      entidadeId: item.registro_id,
      dadosNovos: { lixeira_id: item.id, nome: item.nome, empresa_id: item.empresa_id, excluido_em: item.excluido_em.toISOString(), restaurado_como_id: comoId },
    },
    tx
  );
  return gravado;
};

/** @param {any} contexto @param {any} item @param {{ avisos?: string[], repetido?: boolean }} [mais] */
const resposta = async (contexto, item, { avisos = [], repetido = false } = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  return { item: comoPublico(item, await nomesDasPessoas(getPrismaClient(), auth.clienteId, [item]), new Date()), avisos, repetido };
};

/**
 * `POST /lixeira/:id/restaurar` — devolve o registro. Repetir (toque duplo, resposta perdida) responde o mesmo item já
 * restaurado, sem fazer de novo.
 * @param {any} contexto @param {string} id
 */
export const restaurar = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const { aut } = await autorizacaoDaLixeira(contexto);
  const agora = new Date();
  /** @param {any} item */
  const conferir = (item) => {
    const tipo = item ? tipoDaLixeira(item.entidade) : null;
    if (!item || !tipo) throw naoEncontrado();
    if (!tipo.pode(aut)) throw acaoNaoPermitida({ tela: 'lixeira', acao: 'restaurar', tipo: item.entidade });
    if (item.situacao === 'RESTAURADO') return tipo;
    if (item.situacao !== 'NA_LIXEIRA' || item.expira_em <= agora) throw naoEncontrado();
    if (item.modo === MODOS.SEM_VOLTA) throw new AppError('LIXEIRA_SEM_VOLTA', tipo.porque ?? 'este registro não volta');
    return tipo;
  };

  const db = getPrismaClient();
  const pedido = await db.itemLixeira.findUnique({ where: { cliente_id_id: { cliente_id: auth.clienteId, id } }, select: SELECAO });
  const tipo = conferir(pedido);
  const item = /** @type {NonNullable<typeof pedido>} */ (pedido);
  if (item.situacao === 'RESTAURADO') return resposta(contexto, item, { repetido: true });

  if (item.modo === MODOS.REFAZER) {
    // O comando do módulo abre a própria transação; a chave fixa do item faz a repetição devolver o mesmo lançamento.
    const refeito = await REFAZER[item.entidade](contexto, item, `lixeira-${item.id}`);
    const final = await emTransacao(TX, async (tx) => {
      const atual = await travarItem(tx, auth.clienteId, id);
      return atual?.situacao === 'NA_LIXEIRA' ? concluir(contexto, tx, atual, refeito.id) : atual;
    });
    return resposta(contexto, final, { avisos: refeito.avisos ?? [] });
  }

  const feito = await emTransacao(TX, async (tx) => {
    const atual = await travarItem(tx, auth.clienteId, id);
    conferir(atual);
    if (atual.situacao === 'RESTAURADO') return { item: atual, avisos: [], repetido: true };
    await CONFERENCIAS[atual.entidade]?.(tx, auth.clienteId, atual);
    const { avisos } = await devolverCopia(tx, auth.clienteId, id, tipo);
    const comLigacoes = await tx.itemLixeira.findUnique({ where: { cliente_id_id: { cliente_id: auth.clienteId, id } }, select: { ligacoes: true } });
    await religar(tx, auth.clienteId, comLigacoes?.ligacoes);
    if (tipo.recibo) {
      await tx.operacaoIdempotente.updateMany({
        where: { cliente_id: auth.clienteId, tipo_operacao: tipo.recibo, status: STATUS_EXCLUIDO, response_json: { path: ['id'], equals: atual.registro_id } },
        data: { status: 'committed' },
      });
    }
    return { item: await concluir(contexto, tx, atual, null), avisos, repetido: false };
  }).catch(traduzirVolta(item));
  return resposta(contexto, feito.item, feito);
};

/** A remoção definitiva só roda com a variável ligada de propósito. */
export const remocaoLigada = (env = process.env) => String(env.LIXEIRA_REMOCAO_LIGADA ?? '').trim().toLowerCase() === 'true';

/**
 * Remove de vez a cópia do que venceu (todas as organizações), em lotes. Fica só o registro de que existiu, quem excluiu
 * e quando saiu; o nome e os dados somem. Documento de estoque, financeiro e rebanho continua no histórico do módulo.
 * @param {any} contexto @param {{ agora?: Date, limite?: number, env?: Record<string, string|undefined> }} [p]
 */
export const removerVencidos = async (contexto, { agora = new Date(), limite = 200, env = process.env } = {}) => {
  if (!remocaoLigada(env)) return { ligada: false, removidos: 0 };
  const db = getPrismaClient();
  const vencidos = await db.itemLixeira.findMany({
    where: { situacao: 'NA_LIXEIRA', expira_em: { lte: agora } }, orderBy: [{ expira_em: 'asc' }, { id: 'asc' }], take: limite,
    select: { id: true, cliente_id: true, entidade: true, registro_id: true },
  });
  let removidos = 0;
  for (const v of vencidos) {
    removidos += await db.$transaction(async (tx) => {
      // A mesma condição de novo: uma restauração que chegou antes ganha.
      const { count } = await tx.itemLixeira.updateMany({
        where: { cliente_id: v.cliente_id, id: v.id, situacao: 'NA_LIXEIRA', expira_em: { lte: agora } },
        data: { situacao: 'REMOVIDO', removido_em: agora, nome: tipoDaLixeira(v.entidade)?.rotulo ?? v.entidade, dados: Prisma.DbNull, ligacoes: Prisma.DbNull },
      });
      if (count) await registrarEventoDeSistema(contexto, v.cliente_id, { acao: 'lixeira.remover', entidade: tipoDaLixeira(v.entidade)?.trilha ?? v.entidade, entidadeId: v.registro_id, dadosNovos: { lixeira_id: v.id } }, tx);
      return count;
    });
  }
  return { ligada: true, removidos };
};

/**
 * As tabelas do importador. O cliente vem sempre da sessão, e quem abre uma importação confere antes a fazenda e a
 * permissão. Aqui não se grava cadastro nenhum: isso é da rota da operação.
 */
import { randomUUID } from 'node:crypto';

import { Prisma } from '@prisma/client';

import { getPrismaClient } from '../../database/prismaClient.js';
import { travarEscopo } from '../../modules/gestao/gestaoComum.js';
import { emGravacao } from './gravacao.js';

const BLOCO = 1000;
/** Quem grava tem a vez por este tempo: bem mais do que uma chamada dura. Se o servidor cair, a vez vence. */
const VEZ_MS = 2 * 60_000;
const ABERTAS = /** @type {const} */ (['LIDA', 'MAPEADA', 'SIMULADA']);
const onde = (/** @type {any} */ i) => ({ cliente_id_id: { cliente_id: i.cliente_id, id: i.id } });
const daImportacao = (/** @type {any} */ i) => ({ cliente_id: i.cliente_id, importacao_id: i.id });

/** O cadastro que a linha pronta vai mudar anda junto do corpo dela: a coluna do registro só se preenche depois de gravar. */
const ALVO = '$muda';
const comOAlvo = (/** @type {any} */ { alvo, ...l }) => (alvo ? { ...l, corpo: { ...l.corpo, [ALVO]: alvo } } : l);
const semOAlvo = (/** @type {any} */ l) => { const { [ALVO]: alvo = null, ...corpo } = l.corpo ?? {}; return { ...l, corpo: l.corpo && corpo, alvo }; };

export const importacoesNoBanco = Object.freeze({
  /**
   * Guarda a planilha lida. O mesmo envio repetido devolve a mesma importação. O limite de abertas é por cadastro (quem só
   * faz um não vê as dos outros), contado uma pessoa por vez, e a recusa desfaz o recibo: o mesmo envio vale depois que
   * alguém termina ou cancela.
   * @param {any} contexto
   * @param {{ operationId: string, separador: string|null, dados: any, linhas: Array<{ aba: number, numero: number, celulas: any[] }>, limite: { abertas: number, desde: Date, erro: () => Error } }} p `desde`: aberta antes disto já venceu
   * @returns {Promise<string>} o id
   */
  criar: async (contexto, { operationId, separador, dados, linhas, limite }) => (await emGravacao(contexto, ({ tx, acesso, umaVezSo, anotar }) => umaVezSo('importacao.ler', operationId, { empresa: dados.empresa_id, destino: dados.destino, arquivo: dados.arquivo_digest, nome: dados.arquivo_nome, separador }, async () => {
    await travarEscopo(tx, `importacao-abrir:${acesso.clienteId}:${dados.empresa_id}:${dados.destino}`);
    const abertas = await tx.importacao.count({ where: { cliente_id: acesso.clienteId, empresa_id: dados.empresa_id, destino: dados.destino, situacao: { in: [...ABERTAS] }, createdAt: { gte: limite.desde } } });
    if (abertas >= limite.abertas) throw limite.erro();
    const i = await tx.importacao.create({ data: { ...dados, cliente_id: acesso.clienteId, criado_por: acesso.usuarioId } });
    for (let n = 0; n < linhas.length; n += BLOCO) {
      await tx.importacaoLinha.createMany({ data: linhas.slice(n, n + BLOCO).map((l) => ({ ...l, ...daImportacao(i), recibo: randomUUID() })) });
    }
    await anotar({ acao: 'importacao.ler', entidade: 'Importacao', id: i.id, depois: { destino: i.destino, formato: i.arquivo_formato, bytes: i.arquivo_bytes, linhas: linhas.length } });
    return i.id;
  }), { demorada: true })).resposta,

  /** @param {{ clienteId: string }} pessoa @param {string} id @returns {Promise<any>} */
  abrir: (pessoa, id) => getPrismaClient().importacao.findUnique({ where: { cliente_id_id: { cliente_id: pessoa.clienteId, id } } }),
  /** @param {{ clienteId: string, usuarioId: string }} pessoa @param {string} empresaId @param {{ destinos: string[], so_minhas?: string[], limite: number, antes?: string|null }} o `so_minhas`: destes, só as que a própria pessoa enviou @returns {Promise<any[]>} */
  listar: async (pessoa, empresaId, { destinos, so_minhas = [], limite, antes = null }) => {
    const db = getPrismaClient();
    const de = antes ? await db.importacao.findUnique({ where: { cliente_id_id: { cliente_id: pessoa.clienteId, id: antes } }, select: { id: true, createdAt: true } }) : null;
    return db.importacao.findMany({
      where: { cliente_id: pessoa.clienteId, empresa_id: empresaId, destino: { in: destinos }, NOT: { destino: { in: so_minhas }, criado_por: { not: pessoa.usuarioId } }, ...(de ? { OR: [{ createdAt: { lt: de.createdAt } }, { createdAt: de.createdAt, id: { lt: de.id } }] } : {}) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limite,
    });
  },
  /** De cada aba deste mesmo arquivo já gravada neste cadastro, a última vez. @param {{ clienteId: string }} pessoa @param {{ empresa_id: string, destino: string, arquivo_digest: string }} p @returns {Promise<Array<{ aba: number|null, confirmado_em: Date|null }>>} */
  jaImportado: (pessoa, p) => getPrismaClient().importacao.findMany({ where: { cliente_id: pessoa.clienteId, ...p, situacao: { in: ['GRAVANDO', 'CONCLUIDA'] } }, orderBy: [{ aba: 'asc' }, { createdAt: 'desc' }], distinct: ['aba'], select: { id: true, aba: true, confirmado_em: true } }),

  /** As células de uma aba, na ordem da planilha. @param {any} i @param {number} aba @returns {Promise<any[]>} */
  celulas: (i, aba) => getPrismaClient().importacaoLinha.findMany({ where: { ...daImportacao(i), aba }, orderBy: { numero: 'asc' }, select: { id: true, numero: true, celulas: true, recibo: true } }),
  /** @param {any} i @param {{ situacoes?: readonly string[]|null, com_aviso?: string|null, depois?: number, limite: number }} o @returns {Promise<any[]>} */
  linhas: async (i, { situacoes = null, com_aviso = null, depois = 0, limite }) => (await getPrismaClient().importacaoLinha.findMany({
    where: { ...daImportacao(i), aba: i.aba ?? 0, numero: { gt: Math.max(depois, i.cabecalho ?? 0) }, ...(situacoes ? { situacao: { in: [...situacoes] } } : {}), ...(com_aviso ? { avisos: { array_contains: [{ codigo: com_aviso }] } } : {}) },
    orderBy: { numero: 'asc' }, take: limite, select: { id: true, numero: true, situacao: true, celulas: true, corpo: true, motivos: true, avisos: true, recibo: true, registro_id: true, tentativas: true },
  })).map(semOAlvo),
  /** Quantas linhas em cada situação, e os motivos que mais aparecem. @param {any} i */
  contar: async (i) => {
    const db = getPrismaClient();
    if (i.aba === null) return { por_situacao: {}, motivos: [] };
    const alvo = { ...daImportacao(i), aba: i.aba, numero: { gt: i.cabecalho } };
    const grupos = await db.importacaoLinha.groupBy({ by: ['situacao'], where: alvo, _count: { _all: true } });
    const motivos = /** @type {any[]} */ (await db.$queryRaw(Prisma.sql`
      SELECT l.situacao, m->>'codigo' AS codigo, m->>'campo' AS campo, count(*)::int AS linhas
        FROM "ImportacaoLinha" l CROSS JOIN LATERAL jsonb_array_elements(l.motivos) m
       WHERE l.cliente_id = ${i.cliente_id} AND l.importacao_id = ${i.id} AND l.aba = ${i.aba} AND l.numero > ${i.cabecalho}
       GROUP BY 1, 2, 3 ORDER BY 4 DESC, 1, 2, 3 LIMIT 30`));
    // A linha nova vira o registro do próprio recibo; a que mudou guarda o do cadastro que já existia.
    const [mudadas] = i.correspondencia?.atualizar ? /** @type {any[]} */ (await db.$queryRaw(Prisma.sql`
      SELECT count(*)::int AS atualizadas, count(*) FILTER (WHERE avisos @> '[{"codigo":"JA_IGUAL"}]'::jsonb)::int AS iguais
        FROM "ImportacaoLinha" WHERE cliente_id = ${i.cliente_id} AND importacao_id = ${i.id} AND aba = ${i.aba} AND situacao = 'GRAVADA' AND registro_id IS DISTINCT FROM recibo::text`)) : [{ atualizadas: 0, iguais: 0 }];
    const [voltou] = i.concluida_em ? /** @type {any[]} */ (await db.$queryRaw(Prisma.sql`
      SELECT count(*) FILTER (WHERE avisos @> '[{"codigo":"DESFEITA"}]'::jsonb)::int AS desfeitas, count(*) FILTER (WHERE avisos @> '[{"codigo":"FICOU"}]'::jsonb)::int AS ficaram
        FROM "ImportacaoLinha" WHERE cliente_id = ${i.cliente_id} AND importacao_id = ${i.id} AND aba = ${i.aba} AND situacao = 'GRAVADA'`)) : [{ desfeitas: 0, ficaram: 0 }];
    return { por_situacao: Object.fromEntries(grupos.map((g) => [g.situacao, g._count._all])), motivos, ...mudadas, ...voltou };
  },

  /** O mesmo de uma página do histórico, numa consulta só e sem os motivos. @param {{ clienteId: string }} pessoa @param {string[]} ids @returns {Promise<Map<string, Record<string, number>>>} */
  contarVarias: async (pessoa, ids) => {
    const grupos = await getPrismaClient().importacaoLinha.groupBy({ by: ['importacao_id', 'situacao'], where: { cliente_id: pessoa.clienteId, importacao_id: { in: ids }, situacao: { not: 'LIDA' } }, _count: { _all: true } });
    const m = new Map(ids.map((id) => [id, /** @type {Record<string, number>} */ ({})]));
    for (const g of grupos) /** @type {any} */ (m.get(g.importacao_id))[g.situacao] = g._count._all;
    return m;
  },

  /**
   * A correspondência que a pessoa confirmou. Começa a conferência do zero: a simulação anterior deixa de valer.
   * @param {any} contexto @param {any} i @param {{ aba: number, cabecalho: number, correspondencia: any }} p @returns {Promise<boolean>} `false`: já não está aberta
   */
  mapear: (contexto, i, p) => emGravacao(contexto, async ({ tx, anotar }) => {
    const { count } = await tx.importacao.updateMany({ where: { cliente_id: i.cliente_id, id: i.id, situacao: { in: [...ABERTAS] } }, data: { ...p, situacao: 'MAPEADA', simulacao: Prisma.DbNull, simulacao_digest: null, simulada_em: null } });
    if (!count) return false;
    await tx.importacaoLinha.updateMany({ where: { ...daImportacao(i), situacao: { not: 'LIDA' } }, data: { situacao: 'LIDA', corpo: Prisma.DbNull, motivos: [], avisos: [] } });
    await anotar({ acao: 'importacao.corresponder', entidade: 'Importacao', id: i.id, depois: { campos: p.correspondencia.colunas.map((/** @type {any} */ c) => c.campo) } });
    return true;
  }, { demorada: true }),

  /**
   * O resultado da simulação, linha por linha. Só entra se ninguém mudou a importação enquanto ela era conferida.
   * @param {any} contexto @param {any} i como foi lida antes de conferir @param {{ digest: string, simulacao: any, linhas: Array<{ id: string, situacao: string, corpo: any, alvo?: string|null, motivos: any[], avisos: any[] }> }} p @returns {Promise<boolean>}
   */
  guardarSimulacao: (contexto, i, { digest, simulacao, linhas }) => emGravacao(contexto, async ({ tx, anotar }) => {
    const { count } = await tx.importacao.updateMany({
      where: { cliente_id: i.cliente_id, id: i.id, situacao: { in: ['MAPEADA', 'SIMULADA'] }, simulacoes: i.simulacoes, updatedAt: i.updatedAt },
      data: { situacao: 'SIMULADA', simulacao, simulacao_digest: digest, simulacoes: { increment: 1 }, simulada_em: new Date() },
    });
    if (!count) return false;
    for (let n = 0; n < linhas.length; n += BLOCO) {
      await tx.$executeRaw(Prisma.sql`
        UPDATE "ImportacaoLinha" l SET situacao = d.situacao, corpo = NULLIF(d.corpo, 'null'::jsonb), motivos = d.motivos, avisos = d.avisos, "updatedAt" = now()
          FROM jsonb_to_recordset(${JSON.stringify(linhas.slice(n, n + BLOCO).map(comOAlvo))}::jsonb) AS d(id text, situacao text, corpo jsonb, motivos jsonb, avisos jsonb)
         WHERE l.cliente_id = ${i.cliente_id} AND l.importacao_id = ${i.id} AND l.id = d.id`);
    }
    await anotar({ acao: 'importacao.simular', entidade: 'Importacao', id: i.id, depois: simulacao.por_situacao });
    return true;
  }, { demorada: true }),

  /**
   * A vez de gravar: uma chamada por vez em cada cadastro da fazenda, senão duas planilhas iguais passariam juntas pela
   * conferência de repetição. A primeira vez é a confirmação da pessoa.
   * @param {any} contexto @param {any} i @param {string} digest @param {boolean} [doCliente] o cadastro vale para todas as fazendas @returns {Promise<{ vez: any }|{ motivo: 'outra_gravando'|'ja_gravando'|'mudou' }>}
   */
  pegarVez: (contexto, i, digest, doCliente = false) => emGravacao(contexto, async ({ tx, acesso, anotar }) => {
    await travarEscopo(tx, `importacao:${i.cliente_id}:${doCliente ? '*' : i.empresa_id}:${i.destino}`);
    const agora = new Date();
    const outra = await tx.importacao.findFirst({ where: { cliente_id: i.cliente_id, ...(doCliente ? {} : { empresa_id: i.empresa_id }), destino: i.destino, gravando_ate: { gt: agora } }, select: { id: true } });
    if (outra) return { motivo: outra.id === i.id ? 'ja_gravando' : 'outra_gravando' };
    const primeira = (await tx.importacao.findUnique({ where: onde(i), select: { confirmado_em: true } }))?.confirmado_em === null;
    const { count } = await tx.importacao.updateMany({
      where: { cliente_id: i.cliente_id, id: i.id, situacao: { in: ['SIMULADA', 'GRAVANDO'] }, simulacao_digest: digest },
      data: { situacao: 'GRAVANDO', gravando_ate: new Date(agora.getTime() + VEZ_MS), ...(primeira ? { confirmado_por: acesso.usuarioId, confirmado_em: agora } : {}) },
    });
    if (!count) return { motivo: 'mudou' };
    const vez = await tx.importacao.findUnique({ where: onde(i) });
    if (primeira) await anotar({ acao: 'importacao.confirmar', entidade: 'Importacao', id: i.id, depois: { destino: i.destino, linhas: vez.simulacao?.por_situacao?.PRONTA ?? 0 } });
    return { vez };
  }),
  /** Entrega a vez; sem nada por gravar, conclui. Quem perdeu a vez pelo tempo não mexe em nada. @param {any} contexto @param {any} vez como `pegarVez` devolveu */
  soltarVez: (contexto, vez) => emGravacao(contexto, async ({ tx, anotar }) => {
    const restam = await tx.importacaoLinha.count({ where: { ...daImportacao(vez), situacao: 'PRONTA' } });
    const { count } = await tx.importacao.updateMany({ where: { cliente_id: vez.cliente_id, id: vez.id, situacao: 'GRAVANDO', gravando_ate: vez.gravando_ate }, data: { gravando_ate: null, ...(restam ? {} : { situacao: 'CONCLUIDA', concluida_em: new Date() }) } });
    if (!count || restam) return;
    const grupos = await tx.importacaoLinha.groupBy({ by: ['situacao'], where: { ...daImportacao(vez), situacao: { not: 'LIDA' } }, _count: { _all: true } });
    await anotar({ acao: 'importacao.concluir', entidade: 'Importacao', id: vez.id, depois: Object.fromEntries(grupos.map((/** @type {any} */ g) => [g.situacao, g._count._all])) });
  }),
  /** Os recibos que podem já ter virado registro nesta importação. @param {any} i @returns {Promise<Set<string>>} */
  recibos: async (i) => new Set((await getPrismaClient().importacaoLinha.findMany({ where: { ...daImportacao(i), situacao: { in: ['PRONTA', 'GRAVADA'] } }, select: { recibo: true } })).map((l) => l.recibo)),
  /** Há uma planilha gravando neste cadastro agora? @param {any} i @param {boolean} doCliente o cadastro vale para todas as fazendas */
  alguemGravando: async (i, doCliente) => (await getPrismaClient().importacao.count({ where: { cliente_id: i.cliente_id, ...(doCliente ? {} : { empresa_id: i.empresa_id }), destino: i.destino, gravando_ate: { gt: new Date() } } })) > 0,
  /** Quantas desta página já foram desfeitas. @param {{ clienteId: string }} pessoa @param {string[]} ids @returns {Promise<Map<string, number>>} */
  desfeitas: async (pessoa, ids) => new Map((await getPrismaClient().importacaoLinha.groupBy({ by: ['importacao_id'], where: { cliente_id: pessoa.clienteId, importacao_id: { in: ids }, situacao: 'GRAVADA', avisos: { array_contains: [{ codigo: 'DESFEITA' }] } }, _count: { _all: true } })).map((g) => [g.importacao_id, g._count._all])),
  /** Quem desfez, e quanto. @param {any} contexto @param {any} i @param {{ desfeitas: number, ficaram: number }} depois */
  anotarDesfazer: (contexto, i, depois) => emGravacao(contexto, ({ anotar }) => anotar({ acao: 'importacao.desfazer', entidade: 'Importacao', id: i.id, depois: { destino: i.destino, ...depois } })),
  /** Uma linha, ou as que entraram juntas: todas de uma vez, para uma queda não deixar metade marcada. @param {any} i @param {string[]} ids @param {Record<string, any>} dados */
  marcarLinhas: async (i, ids, dados) => { await getPrismaClient().importacaoLinha.updateMany({ where: { ...daImportacao(i), id: { in: ids } }, data: dados }); },

  /**
   * Cancela. As linhas que não viraram registro são apagadas (podem ter documento de gente); as gravadas ficam no histórico.
   * Antes de apagar, procura no cadastro as que gravaram e não foram marcadas, porque o servidor caiu entre as duas coisas.
   * @param {any} contexto @param {any} i @param {(tx: any, linhas: Array<{ recibo: string, corpo: any }>) => Promise<Map<string, string>>} gravados destas linhas, o registro de cada recibo que já é um @returns {Promise<boolean>} `false`: já terminou, ou está gravando neste instante
   */
  cancelar: (contexto, i, gravados) => emGravacao(contexto, async ({ tx, anotar }) => {
    const { count } = await tx.importacao.updateMany({
      where: { cliente_id: i.cliente_id, id: i.id, situacao: { in: [...ABERTAS, 'GRAVANDO'] }, OR: [{ gravando_ate: null }, { gravando_ate: { lt: new Date() } }] },
      data: { situacao: 'CANCELADA', gravando_ate: null, concluida_em: new Date(), simulacao: Prisma.DbNull },
    });
    if (!count) return false;
    const talvez = await tx.importacaoLinha.findMany({ where: { ...daImportacao(i), situacao: { in: ['PRONTA', 'RECUSADA'] } }, select: { recibo: true, corpo: true } });
    const achados = await gravados(tx, talvez);
    if (achados.size) {
      await tx.$executeRaw(Prisma.sql`
        UPDATE "ImportacaoLinha" l SET situacao = 'GRAVADA', registro_id = f.registro, gravada_em = now(), motivos = '[]'::jsonb, "updatedAt" = now()
          FROM unnest(${[...achados.keys()]}::text[], ${[...achados.values()]}::text[]) AS f(recibo, registro)
         WHERE l.cliente_id = ${i.cliente_id} AND l.importacao_id = ${i.id} AND l.recibo = f.recibo`);
    }
    const { count: apagadas } = await tx.importacaoLinha.deleteMany({ where: { ...daImportacao(i), situacao: { not: 'GRAVADA' } } });
    await anotar({ acao: 'importacao.cancelar', entidade: 'Importacao', id: i.id, depois: { linhas_descartadas: apagadas, ...(achados.size ? { achadas_no_cadastro: achados.size } : {}) } });
    return true;
  }, { demorada: true }),

  modelos: Object.freeze({
    /** @param {{ clienteId: string }} pessoa @param {string[]} destinos @returns {Promise<any[]>} */
    listar: (pessoa, destinos) => getPrismaClient().modeloDeImportacao.findMany({ where: { cliente_id: pessoa.clienteId, destino: { in: destinos } }, orderBy: [{ nome: 'asc' }, { id: 'asc' }], take: 200 }),
    /** O mesmo nome no mesmo destino troca o modelo. @param {any} contexto @param {{ destino: string, nome: string, documento: any }} p @returns {Promise<any>} */
    salvar: (contexto, { destino, nome, documento }) => emGravacao(contexto, async ({ tx, acesso, anotar }) => {
      await travarEscopo(tx, `importacao-modelo:${acesso.clienteId}:${destino}:${nome}`);
      const m = await tx.modeloDeImportacao.upsert({
        where: { cliente_id_destino_nome: { cliente_id: acesso.clienteId, destino, nome } },
        create: { cliente_id: acesso.clienteId, destino, nome, documento, criado_por: acesso.usuarioId }, update: { documento },
      });
      await anotar({ acao: 'importacao.modelo_salvar', entidade: 'ModeloDeImportacao', id: m.id, depois: { destino } });
      return m;
    }),
    /** @param {any} contexto @param {string} id @param {string[]} destinos @returns {Promise<boolean>} */
    excluir: (contexto, id, destinos) => emGravacao(contexto, async ({ tx, acesso, anotar }) => {
      const { count } = await tx.modeloDeImportacao.deleteMany({ where: { cliente_id: acesso.clienteId, id, destino: { in: destinos } } });
      if (count) await anotar({ acao: 'importacao.modelo_excluir', entidade: 'ModeloDeImportacao', id });
      return count > 0;
    }),
  }),
});

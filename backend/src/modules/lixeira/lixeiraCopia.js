/**
 * D-PROD-730 — a cópia das linhas apagadas, feita e devolvida DENTRO do banco (`to_jsonb` / `jsonb_populate_recordset`):
 * nenhum valor passa pelo JavaScript, então quantidade, peso e dinheiro voltam com todas as casas.
 *
 * Nomes de tabela e coluna vêm só de `lixeiraTipos.js` e do catálogo do PostgreSQL, nunca da requisição.
 */

import { Prisma } from '@prisma/client';

import { AppError } from '../../shared/errors/AppError.js';
import { REFERENCIAS_SEM_CHAVE, TIPOS_DA_LIXEIRA } from './lixeiraTipos.js';

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Tx */
/** @typedef {import('./lixeiraTipos.js').TabelaDoTipo} TabelaDoTipo */

/** Em `dados`, ao lado das tabelas do registro (D-PROD-772): as que foram junto, na ordem de gravar, e os documentos que as linhas delas compõem. */
export const JUNTO = '_junto';
export const DOCUMENTOS_CITADOS = '_documentos';

/** @param {string} nome */
export const ident = (nome) => {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(nome)) throw new Error('nome de tabela ou coluna inválido');
  return Prisma.raw(`"${nome}"`);
};

/**
 * As linhas de uma tabela que saem junto com o registro.
 * @param {readonly TabelaDoTipo[]} tabelas @param {TabelaDoTipo} t @param {string} clienteId @param {string} id @returns {Prisma.Sql}
 */
const filtro = (tabelas, t, clienteId, id) => {
  if (!t.por) return Prisma.sql`x."cliente_id" = ${clienteId} AND x."id" = ${id}`;
  const mae = tabelas.find((m) => (t.de ? m.tabela === t.de : !m.por));
  if (!mae) throw new Error(`mãe de ${t.tabela} não declarada`);
  if (!mae.por) return Prisma.sql`x."cliente_id" = ${clienteId} AND x.${ident(t.por)} = ${id}`;
  return Prisma.sql`x."cliente_id" = ${clienteId} AND x.${ident(t.por)} IN (SELECT x."id" FROM ${ident(mae.tabela)} x WHERE ${filtro(tabelas, mae, clienteId, id)})`;
};

/**
 * O documento `{ "Tabela": [linhas] }` como expressão SQL.
 * @param {readonly TabelaDoTipo[]} tabelas @param {string} clienteId @param {string} id
 */
export const sqlDaCopia = (tabelas, clienteId, id) =>
  Prisma.sql`jsonb_build_object(${Prisma.join(
    tabelas.map((t) => Prisma.sql`${t.tabela}::text, (SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x."id"), '[]'::jsonb) FROM ${ident(t.tabela)} x WHERE ${filtro(tabelas, t, clienteId, id)})`)
  )})`;

/** `[{coluna, obrigatoria, mae, comChave}]` de uma tabela. @param {Tx} tx @param {string} tabela */
const referenciasDe = async (tx, tabela) => {
  // Chave composta (cliente_id, x_id) → (cliente_id, id): interessa a coluna que casa com o `id` da mãe.
  const comChave = /** @type {Array<{ coluna: string, obrigatoria: boolean, mae: string }>} */ (
    await tx.$queryRaw`
      SELECT a.attname::text AS coluna, a.attnotnull AS obrigatoria, m.relname::text AS mae
        FROM pg_catalog.pg_constraint c
        JOIN pg_catalog.pg_class f ON f.oid = c.conrelid
        JOIN pg_catalog.pg_namespace n ON n.oid = f.relnamespace AND n.nspname = current_schema()
        JOIN pg_catalog.pg_class m ON m.oid = c.confrelid
        JOIN LATERAL unnest(c.conkey, c.confkey) AS k(filha, mae) ON true
        JOIN pg_catalog.pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.filha
        JOIN pg_catalog.pg_attribute b ON b.attrelid = c.confrelid AND b.attnum = k.mae AND b.attname = 'id'
       WHERE c.contype = 'f' AND f.relname = ${tabela}`
  ).filter((r) => r.coluna !== 'cliente_id');
  const jaTem = new Set(comChave.map((r) => r.coluna));
  const semChave = /** @type {Array<{ coluna: string, obrigatoria: boolean }>} */ (
    await tx.$queryRaw`
      SELECT a.attname::text AS coluna, a.attnotnull AS obrigatoria
        FROM pg_catalog.pg_attribute a
        JOIN pg_catalog.pg_class f ON f.oid = a.attrelid AND f.relname = ${tabela}
        JOIN pg_catalog.pg_namespace n ON n.oid = f.relnamespace AND n.nspname = current_schema()
       WHERE a.attnum > 0 AND NOT a.attisdropped AND a.attname::text = ANY(${Object.keys(REFERENCIAS_SEM_CHAVE)}::text[])`
  )
    .filter((r) => !jaTem.has(r.coluna))
    .map((r) => ({ ...r, mae: REFERENCIAS_SEM_CHAVE[/** @type {keyof typeof REFERENCIAS_SEM_CHAVE} */ (r.coluna)], solta: true }));
  return [...comChave.map((r) => ({ ...r, solta: false })), ...semChave];
};

/** Tabela → entidade da lixeira (para dizer o que restaurar antes). */
const ENTIDADES_POR_TABELA = new Map(
  Object.entries(TIPOS_DA_LIXEIRA).flatMap(([entidade, t]) => (t.tabelas ? [[t.tabelas[0].tabela, entidade]] : []))
);

/** @param {string} erro @param {string} mensagem @param {Record<string, unknown>} [details] */
const naoVolta = (erro, mensagem, details) => new AppError(erro, mensagem, { details });

/** @param {{ id: string, nome: string, entidade: string }} item */
const restaureAntes = (item) =>
  naoVolta('LIXEIRA_RESTAURE_ANTES', `Restaure antes: ${(TIPOS_DA_LIXEIRA[item.entidade]?.rotulo ?? 'registro').toLowerCase()} "${item.nome}".`, { item_id: item.id, entidade: item.entidade });

/** @param {Tx} tx @param {string} tabela @returns {Promise<string[]>} */
const colunasDe = async (tx, tabela) =>
  /** @type {Array<{ coluna: string }>} */ (
    await tx.$queryRaw`
      SELECT a.attname::text AS coluna
        FROM pg_catalog.pg_attribute a
        JOIN pg_catalog.pg_class f ON f.oid = a.attrelid AND f.relname = ${tabela}
        JOIN pg_catalog.pg_namespace n ON n.oid = f.relnamespace AND n.nspname = current_schema()
       WHERE a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''`
  ).map((c) => c.coluna);

/** O item da lixeira que levou alguma destas linhas junto (D-PROD-772). @param {Tx} tx @param {string} clienteId @param {string} itemId o que está voltando @param {string} tabela @param {string[]} ids */
const quemLevou = async (tx, clienteId, itemId, tabela, ids) =>
  /** @type {Array<{ id: string, nome: string, entidade: string }>} */ (
    await tx.$queryRaw`
      SELECT i."id", i."nome", i."entidade" FROM "ItemLixeira" i
       WHERE i."cliente_id" = ${clienteId} AND i."id" <> ${itemId} AND i."situacao" = 'NA_LIXEIRA' AND i."expira_em" > (now() AT TIME ZONE 'UTC') AND i."dados" ? ${JUNTO}
         AND EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(i."dados"->${tabela}::text, '[]'::jsonb)) e(v) WHERE e.v->>'id' = ANY(${ids}::text[]))
       ORDER BY i."excluido_em" DESC LIMIT 1`
  )[0] ?? null;

/**
 * O lançamento só volta inteiro (D-PROD-772): se um cadastro na lixeira levou linhas dele, ou se o que foi guardado para
 * lançá-lo de novo cita um cadastro que está na lixeira, aquele volta antes.
 * @param {Tx} db @param {string} clienteId @param {{ id: string, registro_id: string }} item @param {readonly string[]} cadastros entidades
 */
export const exigirCadastrosDoLancamento = async (db, clienteId, item, cadastros) => {
  const [falta] = /** @type {Array<{ id: string, nome: string, entidade: string }>} */ (
    await db.$queryRaw`
      SELECT c."id", c."nome", c."entidade" FROM "ItemLixeira" c, "ItemLixeira" i
       WHERE i."cliente_id" = ${clienteId} AND i."id" = ${item.id} AND i."situacao" = 'NA_LIXEIRA'
         AND c."cliente_id" = ${clienteId} AND c."situacao" = 'NA_LIXEIRA' AND c."expira_em" > (now() AT TIME ZONE 'UTC') AND c."entidade" = ANY(${cadastros}::text[])
         AND (c."dados"->${DOCUMENTOS_CITADOS}::text @> to_jsonb(${item.registro_id}::text) OR position('"' || c."registro_id" || '"' in COALESCE(i."dados"::text, '')) > 0)
       ORDER BY c."excluido_em" DESC, c."id" LIMIT 1`
  );
  if (falta) throw restaureAntes(falta);
};

/**
 * Grava de volta as linhas guardadas no item, com os mesmos ids e `updatedAt` de agora (é o que faz o aparelho sem
 * internet receber o registro na próxima sincronização).
 *
 * Um cadastro usado pelo registro pode ter saído nesse meio-tempo: se ele está na lixeira, 409 pedindo para restaurá-lo
 * antes; se não está, o vínculo opcional volta vazio (com aviso) e o obrigatório impede a volta.
 *
 * @param {Tx} tx @param {string} clienteId @param {string} itemId
 * @param {import('./lixeiraTipos.js').TipoDaLixeira} tipo
 * @returns {Promise<{ avisos: string[], linhas: number }>}
 */
export const devolverCopia = async (tx, clienteId, itemId, tipo) => {
  const [{ junto }] = /** @type {Array<{ junto: string[] }>} */ (
    await tx.$queryRaw`SELECT COALESCE(i."dados"->${JUNTO}::text, '[]'::jsonb) AS junto FROM "ItemLixeira" i WHERE i."cliente_id" = ${clienteId} AND i."id" = ${itemId}`
  );
  const doTipo = tipo.tabelas ?? [];
  const tabelas = [...doTipo, ...junto.map((tabela) => ({ tabela }))];
  const avisos = /** @type {string[]} */ ([]);
  let linhas = 0;
  for (const [i, { tabela }] of tabelas.entries()) {
    const guardadas = Prisma.sql`(SELECT i."dados"->${tabela}::text FROM "ItemLixeira" i WHERE i."cliente_id" = ${clienteId} AND i."id" = ${itemId})`;
    let linha = Prisma.sql`(e.v || jsonb_build_object('updatedAt', now() AT TIME ZONE 'UTC'))`;
    if (i === 0 && tipo.campos) linha = Prisma.sql`(${linha} || ${JSON.stringify(tipo.campos)}::jsonb)`;

    for (const ref of await referenciasDe(tx, tabela)) {
      // A linha que foi junto é histórico: a coluna sem chave no banco (o depósito de um lote já zerado) pode ficar como estava.
      if (i >= doTipo.length && ref.solta) continue;
      const faltando = /** @type {Array<{ id: string }>} */ (
        await tx.$queryRaw`
          SELECT DISTINCT e.v->>${ref.coluna}::text AS id FROM jsonb_array_elements(COALESCE(${guardadas}, '[]'::jsonb)) e(v)
           WHERE e.v->>${ref.coluna}::text IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM ${ident(ref.mae)} m WHERE m."id" = e.v->>${ref.coluna}::text AND m."cliente_id" = ${clienteId})`
      ).map((r) => r.id);
      // O que falta pode estar vindo nesta mesma volta (a etapa do modelo, o comentário do anexo).
      const daPropriaVolta = tabelas.some((t) => t.tabela === ref.mae);
      const fora = daPropriaVolta
        ? /** @type {Array<{ id: string }>} */ (
            await tx.$queryRaw`
              SELECT f.id FROM unnest(${faltando}::text[]) f(id)
               WHERE NOT EXISTS (SELECT 1 FROM "ItemLixeira" i, jsonb_array_elements(COALESCE(i."dados"->${ref.mae}::text, '[]'::jsonb)) e(v)
                                  WHERE i."cliente_id" = ${clienteId} AND i."id" = ${itemId} AND e.v->>'id' = f.id)`
          ).map((r) => r.id)
        : faltando;
      if (fora.length === 0) continue;

      const entidade = ENTIDADES_POR_TABELA.get(ref.mae);
      const naLixeira = entidade
        ? await tx.itemLixeira.findFirst({
            where: { cliente_id: clienteId, entidade, registro_id: { in: fora }, situacao: 'NA_LIXEIRA', expira_em: { gt: new Date() } },
            select: { id: true, nome: true, entidade: true },
          })
        : null;
      const levado = naLixeira ?? (await quemLevou(tx, clienteId, itemId, ref.mae, fora));
      if (levado) throw restaureAntes(levado);
      const rotulo = entidade ? TIPOS_DA_LIXEIRA[entidade].rotulo : 'cadastro';
      if (ref.obrigatoria) {
        throw naoVolta('LIXEIRA_SEM_VOLTA', `Não dá para restaurar: ${rotulo.toLowerCase()} usado por este registro não existe mais.`, { entidade: entidade ?? null });
      }
      const vazio = JSON.stringify({ [ref.coluna]: null, ...(ref.solta ? { [ref.coluna.replace(/_id$/, '_nome')]: null } : {}) });
      linha = Prisma.sql`(CASE WHEN e.v->>${ref.coluna}::text = ANY(${fora}::text[]) THEN ${linha} || ${vazio}::jsonb ELSE ${linha} END)`;
      avisos.push(`Voltou sem o vínculo com ${rotulo.toLowerCase()}, que não existe mais.`);
    }

    // Coluna criada depois da exclusão fica com o padrão dela; coluna que saiu do banco é ignorada.
    const [{ chaves } = { chaves: [] }] = /** @type {Array<{ chaves: string[] }>} */ (
      await tx.$queryRaw`SELECT COALESCE(array_agg(DISTINCT k), '{}') AS chaves FROM jsonb_array_elements(COALESCE(${guardadas}, '[]'::jsonb)) e(v), jsonb_object_keys(e.v) k`
    );
    if (chaves.length === 0) continue;
    const colunas = Prisma.join((await colunasDe(tx, tabela)).filter((c) => chaves.includes(c)).map(ident));
    linhas += await tx.$executeRaw`
      INSERT INTO ${ident(tabela)} (${colunas})
      SELECT ${colunas} FROM jsonb_populate_recordset(NULL::${ident(tabela)}, (SELECT jsonb_agg(${linha}) FROM jsonb_array_elements(${guardadas}) e(v)))`;
  }
  return { avisos: [...new Set(avisos)], linhas };
};

/** Tabelas e colunas que a exclusão desliga em OUTROS registros e que a volta religa. */
const LIGACOES = Object.freeze({
  PontoSuplementacao: ['deposito_origem_id', 'deposito_origem_nome'],
  Bebedouro: ['ponto_referencia_id'],
  LocalEstoque: ['ativo'],
  AvisoInterno: ['automacao_id'],
  ManutencaoBem: ['servico_id', 'maquina_servico_id', 'plano_id'],
  AbastecimentoBem: ['servico_id', 'maquina_servico_id'],
});
/** @typedef {{ tabela: keyof typeof LIGACOES, ids: string[], de: Record<string, unknown>, para: Record<string, unknown> }} Ligacao */

/**
 * Religa o que a exclusão desligou, só onde ninguém mexeu depois (o valor atual ainda é o que a exclusão deixou).
 * @param {Tx} tx @param {string} clienteId @param {unknown} ligacoes
 */
export const religar = async (tx, clienteId, ligacoes) => {
  if (!Array.isArray(ligacoes)) return;
  for (const l of /** @type {Ligacao[]} */ (ligacoes)) {
    const permitidas = LIGACOES[l.tabela];
    if (!permitidas || !l.ids?.length) continue;
    const colunas = Object.keys(l.para).filter((c) => permitidas.includes(c));
    const t = ident(l.tabela);
    const novos = Prisma.join(colunas.map((c) => Prisma.sql`${ident(c)} = r.${ident(c)}`));
    const atuais = Prisma.join(Object.keys(l.de).filter((c) => permitidas.includes(c)).map((c) => Prisma.sql`t.${ident(c)} IS NOT DISTINCT FROM d.${ident(c)}`), ' AND ');
    await tx.$executeRaw`
      UPDATE ${t} t SET ${novos}, "updatedAt" = now() AT TIME ZONE 'UTC'
        FROM jsonb_populate_record(NULL::${t}, ${JSON.stringify(l.para)}::jsonb) r, jsonb_populate_record(NULL::${t}, ${JSON.stringify(l.de)}::jsonb) d
       WHERE t."cliente_id" = ${clienteId} AND t."id" = ANY(${l.ids}::text[]) AND ${atuais}`;
  }
};

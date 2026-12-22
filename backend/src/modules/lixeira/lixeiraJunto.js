/**
 * D-PROD-772 — as linhas de lançamentos já excluídos vão para a lixeira junto com o cadastro que elas citam.
 *
 * Excluir um lançamento desfaz o efeito e deixa o documento no banco como histórico, apontando para o produto, o depósito, a
 * máquina ou o tipo de atividade. A chave estrangeira (RESTRICT) seguraria o cadastro para sempre. Aqui, dentro da transação
 * que exclui o cadastro, essas linhas são copiadas para o item dele e saem do banco; restaurar o cadastro as devolve iguais.
 *
 * Só sai o que não vale mais, linha a linha (`excluida`, a mesma regra de `vinculos/vinculosVivos.js` em SQL). Uma linha em
 * vigor não é tocada: a exclusão é recusada. O livro do estoque só acompanha o PRODUTO, e sempre inteiro: o movimento e o
 * estorno dele somam zero, então saldo e custo não mudam. O depósito não leva movimento nenhum.
 *
 * Este arquivo não importa nenhum módulo do negócio.
 */

import { Prisma } from '@prisma/client';

import { AppError } from '../../shared/errors/AppError.js';
import { DOCUMENTOS_CITADOS, JUNTO, ident } from './lixeiraCopia.js';
import { TIPOS_DA_LIXEIRA } from './lixeiraTipos.js';

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Tx */

/** A mãe da linha `x` já foi excluída. @param {string} tabela @param {string} coluna @param {string} condicao sobre `m` */
const mae = (tabela, coluna, condicao) => `EXISTS (SELECT 1 FROM "${tabela}" m WHERE m."cliente_id" = x."cliente_id" AND m."id" = x."${coluna}" AND ${condicao})`;
const EXCLUIDO = 'm."excluido_em" IS NOT NULL';
const OPERACAO_EXCLUIDA = '(m."excluido_em" IS NOT NULL OR m."retificado_em" IS NOT NULL)';
/** O movimento que desfaz outro. @param {string} m */
const ehEstorno = (m) => `left(COALESCE(${m}."tipo_detalhado", ''), 8) = 'estorno_'`;

/**
 * Tabela → quando a linha `x` não vale mais. Texto fixo do programa, nunca da requisição.
 *   `sem`     colunas que apontam para o cadastro SEM chave estrangeira no banco;
 *   `soltar`  linha em vigor que cita algo que está saindo por uma ligação opcional: fica no banco sem a ligação, e a volta religa.
 */
export const LINHAS_DE_EXCLUIDO = /** @type {Readonly<Record<string, { excluida: string, sem?: Record<string, string>, soltar?: string[][] }>>} */ (Object.freeze({
  // A linha trocada numa edição da entrada (revisão encerrada) também não vale mais.
  EntradaEstoqueItem: { excluida: `(x."revisao_fim" IS NOT NULL OR ${mae('EntradaEstoque', 'entrada_id', `m."status" = 'EXCLUIDA'`)})` },
  SaidaEstoqueItem: { excluida: mae('SaidaEstoque', 'saida_id', `m."status" = 'EXCLUIDA'`) },
  AjusteEstoqueItem: { excluida: mae('AjusteEstoque', 'ajuste_id', `m."status" = 'EXCLUIDA'`) },
  OperacaoFinanceiraItem: { excluida: mae('OperacaoFinanceira', 'operacao_id', OPERACAO_EXCLUIDA) },
  OperacaoFinanceiraItemRateio: { excluida: mae('OperacaoFinanceira', 'operacao_id', OPERACAO_EXCLUIDA) },
  OperacaoFinanceiraConsumoLote: {
    excluida: `EXISTS (SELECT 1 FROM "OperacaoFinanceiraItem" i JOIN "OperacaoFinanceira" m ON m."cliente_id" = i."cliente_id" AND m."id" = i."operacao_id"
                        WHERE i."cliente_id" = x."cliente_id" AND i."id" = x."item_id" AND ${OPERACAO_EXCLUIDA})`,
  },
  ApontamentoAtividade: { excluida: 'x."excluido_em" IS NOT NULL' },
  // A linha de produto trocada na edição fica só com o estorno; a da atividade excluída também.
  ApontamentoAtividadeProduto: { excluida: 'x."movimentacao_estorno_id" IS NOT NULL' },
  ApontamentoAtividadeMaquina: { excluida: `(x."excluido_em" IS NOT NULL OR ${mae('ApontamentoAtividade', 'apontamento_atividade_id', EXCLUIDO)})` },
  ApontamentoAtividadeMaoObra: { excluida: `(x."excluido_em" IS NOT NULL OR ${mae('ApontamentoAtividade', 'apontamento_atividade_id', EXCLUIDO)})` },
  MaquinaServico: { excluida: mae('ApontamentoAtividade', 'servico_id', EXCLUIDO) },
  ServicoConcluido: { excluida: mae('ApontamentoAtividade', 'servico_id', EXCLUIDO) },
  DiarioMaquina: { excluida: `(x."excluido_em" IS NOT NULL OR ${mae('ApontamentoAtividade', 'servico_id', EXCLUIDO)})` },
  DiarioMaquinaProduto: { excluida: 'x."movimentacao_estorno_id" IS NOT NULL' },
  ManutencaoBem: { excluida: 'x."excluido_em" IS NOT NULL', soltar: [['servico_id', 'maquina_servico_id'], ['plano_id']] },
  ManutencaoBemItem: { excluida: 'x."movimentacao_estorno_id" IS NOT NULL' },
  PlanoManutencaoBem: { excluida: 'NOT x."ativo"' },
  // O produto que o tanque deixou de aceitar.
  TanqueBemProduto: { excluida: 'NOT x."ativo"' },
  AbastecimentoBem: { excluida: `x."status" = 'CANCELADO'`, soltar: [['servico_id', 'maquina_servico_id']] },
  AbastecimentoBemConsumoLote: { excluida: mae('AbastecimentoBem', 'abastecimento_id', `m."status" = 'CANCELADO'`) },
  // O par inteiro: o original 'Estornada' com o estorno dele, e o estorno de um original 'Estornada'.
  MovimentacaoEstoque: {
    sem: { produto_id: 'Produto' },
    excluida: `((x."status" = 'Estornada' AND EXISTS (SELECT 1 FROM "MovimentacaoEstoque" e WHERE e."cliente_id" = x."cliente_id" AND e."movimento_pai_id" = x."id" AND e."produto_id" = x."produto_id" AND ${ehEstorno('e')}))
             OR (${ehEstorno('x')} AND ${mae('MovimentacaoEstoque', 'movimento_pai_id', `m."produto_id" = x."produto_id" AND m."status" = 'Estornada'`)}))`,
  },
  EstoqueLoteNota: { sem: { produto_id: 'Produto' }, excluida: `(x."status" = 'Estornado' AND x."quantidade_disponivel" = 0)` },
}));

/** Os documentos que a linha é ou de que faz parte: restaurar um deles sozinho faltaria um pedaço. */
const DOCUMENTO_DA_LINHA = Object.freeze({
  // Só as linhas que a exclusão encerrou; a trocada numa edição não faz falta na volta da entrada.
  EntradaEstoqueItem: { coluna: 'entrada_id', se: 'EXISTS (SELECT 1 FROM "EntradaEstoque" m WHERE m."cliente_id" = x."cliente_id" AND m."id" = x."entrada_id" AND m."revisao" = x."revisao_fim")' },
  SaidaEstoqueItem: { coluna: 'saida_id' },
  AjusteEstoqueItem: { coluna: 'ajuste_id' },
  OperacaoFinanceiraItem: { coluna: 'operacao_id' },
  ApontamentoAtividade: { coluna: 'id' },
  MaquinaServico: { coluna: 'servico_id' },
  DiarioMaquina: { coluna: 'id' },
  ManutencaoBem: { coluna: 'id' },
  PlanoManutencaoBem: { coluna: 'id' },
  AbastecimentoBem: { coluna: 'id' },
});

/** As exclusões que levam linhas junto: os cadastros. A fazenda, não: qualquer registro dela a prende. */
export const LEVAM_JUNTO = Object.freeze(['Produto', 'LocalEstoque', 'TipoAtividade', 'BemPatrimonial', 'ProcessoArea']);

/** @typedef {{ mae: string, filha: string, coluna: string|null }} Chave `coluna`: a da filha que guarda o `id` da mãe; nula quando a chave usa outras colunas (só conta para a ordem). */

/** Todas as chaves estrangeiras do banco. @param {Tx} tx */
const chavesDoBanco = async (tx) =>
  /** @type {Chave[]} */ (
    await tx.$queryRaw`
      SELECT m.relname::text AS mae, f.relname::text AS filha,
             (SELECT a.attname::text FROM unnest(c.conkey, c.confkey) AS k(filha, mae)
                JOIN pg_catalog.pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.filha
                JOIN pg_catalog.pg_attribute b ON b.attrelid = c.confrelid AND b.attnum = k.mae AND b.attname = 'id') AS coluna
        FROM pg_catalog.pg_constraint c
        JOIN pg_catalog.pg_class f ON f.oid = c.conrelid
        JOIN pg_catalog.pg_namespace n ON n.oid = f.relnamespace AND n.nspname = current_schema()
        JOIN pg_catalog.pg_class m ON m.oid = c.confrelid
       WHERE c.contype = 'f' AND m.relname <> 'Cliente'
       ORDER BY 1, 2, 3`
  );

/** Alguém lançou com o cadastro depois da conferência (ou há um registro que a regra não conhece): nada sai. */
const emUso = (/** @type {string} */ tabela) =>
  new AppError('CONCURRENCY_CONFLICT', 'este cadastro acabou de ser usado em um lançamento; atualize e confira os vínculos. Nada foi alterado.', { details: { tabela } });

/**
 * A linha em vigor que cita, por ligação opcional, algo que está saindo (a manutenção de um serviço excluído) fica no banco
 * sem a ligação. Devolve o que a volta do cadastro religa.
 * @param {Tx} tx @param {string} clienteId @param {string} tabela @param {string[]} colunas @param {(tabela: string) => string[]} idsDe @param {Chave[]} chaves
 * @returns {Promise<import('./lixeiraCopia.js').Ligacao[]>}
 */
const soltar = async (tx, clienteId, tabela, colunas, idsDe, chaves) => {
  const cita = Prisma.join(colunas.map((c) => Prisma.sql`x.${ident(c)} = ANY(${chaves.filter((k) => k.filha === tabela && k.coluna === c).flatMap((k) => idsDe(k.mae))}::text[])`), ' OR ');
  const valores = Prisma.join(colunas.flatMap((c) => [Prisma.sql`${c}::text`, Prisma.sql`x.${ident(c)}`]));
  const grupos = /** @type {Array<{ para: Record<string, unknown>, ids: string[] }>} */ (await tx.$queryRaw`
    SELECT jsonb_build_object(${valores}) AS para, array_agg(x."id" ORDER BY x."id") AS ids
      FROM ${ident(tabela)} x WHERE x."cliente_id" = ${clienteId} AND (${cita}) AND NOT ${Prisma.raw(LINHAS_DE_EXCLUIDO[tabela].excluida)} GROUP BY 1 ORDER BY 1`);
  const vazias = Prisma.join(colunas.map((c) => Prisma.sql`${ident(c)} = NULL`));
  for (const g of grupos) await tx.$executeRaw`UPDATE ${ident(tabela)} x SET ${vazias}, "updatedAt" = now() AT TIME ZONE 'UTC' WHERE x."cliente_id" = ${clienteId} AND x."id" = ANY(${g.ids}::text[])`;
  return grupos.map((g) => ({ tabela: /** @type {any} */ (tabela), ids: g.ids, de: Object.fromEntries(colunas.map((c) => [c, null])), para: g.para }));
};

/**
 * Copia para o item e tira do banco as linhas de lançamentos já excluídos que citam o cadastro (e as que dependem delas).
 * Chamar depois de o item estar gravado com a cópia do cadastro, antes de apagar o cadastro.
 *
 * @param {Tx} tx @param {{ clienteId: string, itemId: string, entidade: string }} p
 * @returns {Promise<{ registros: Record<string, string[]>, ligacoes: number }|null>} os ids de cada tabela, para a trilha; null = nada foi junto
 */
export const levarJunto = async (tx, { clienteId, itemId, entidade }) => {
  if (!LEVAM_JUNTO.includes(entidade)) return null;
  const doCadastro = (TIPOS_DA_LIXEIRA[entidade].tabelas ?? []).map((t) => t.tabela);
  const chaves = await chavesDoBanco(tx);
  const semChave = Object.entries(LINHAS_DE_EXCLUIDO).flatMap(([filha, d]) => Object.entries(d.sem ?? {}).map(([coluna, mae]) => ({ mae, filha, coluna })));

  /** tabela → ids que estão saindo (os do cadastro e os que vão junto) */
  const saindo = /** @type {Map<string, Set<string>>} */ (new Map());
  const fila = /** @type {Array<{ tabela: string, ids: string[] }>} */ ([]);
  const somar = (/** @type {string} */ tabela, /** @type {string[]} */ ids) => {
    const conjunto = saindo.get(tabela) ?? new Set();
    const novos = ids.filter((id) => !conjunto.has(id));
    if (!novos.length) return;
    for (const id of novos) conjunto.add(id);
    saindo.set(tabela, conjunto);
    fila.push({ tabela, ids: novos });
  };
  for (const tabela of doCadastro) {
    const ids = /** @type {Array<{ id: string }>} */ (await tx.$queryRaw`
      SELECT e.v->>'id' AS id FROM "ItemLixeira" i, jsonb_array_elements(COALESCE(i."dados"->${tabela}::text, '[]'::jsonb)) e(v) WHERE i."cliente_id" = ${clienteId} AND i."id" = ${itemId}`);
    somar(tabela, ids.map((r) => r.id));
  }

  const ligacoes = /** @type {Map<string, { tabela: string, colunas: string[] }>} */ (new Map());
  while (fila.length) {
    const { tabela, ids } = /** @type {{ tabela: string, ids: string[] }} */ (fila.shift());
    for (const { filha, coluna } of [...chaves, ...semChave].filter((k) => k.mae === tabela && !doCadastro.includes(k.filha))) {
      if (!coluna) continue;
      const regra = Object.hasOwn(LINHAS_DE_EXCLUIDO, filha) ? LINHAS_DE_EXCLUIDO[filha] : null;
      const linhas = /** @type {Array<{ id: string, excluida: boolean }>} */ (await tx.$queryRaw`
        SELECT x."id", ${regra ? Prisma.raw(regra.excluida) : Prisma.sql`false`} AS excluida FROM ${ident(filha)} x WHERE x."cliente_id" = ${clienteId} AND x.${ident(coluna)} = ANY(${ids}::text[])`);
      if (linhas.some((l) => !l.excluida)) {
        const colunas = regra?.soltar?.find((c) => c.includes(coluna));
        if (!colunas) throw emUso(filha);
        ligacoes.set(`${filha}.${colunas}`, { tabela: filha, colunas });
      }
      somar(filha, linhas.filter((l) => l.excluida).map((l) => l.id));
    }
  }

  const junto = [...saindo.keys()].filter((t) => !doCadastro.includes(t));
  if (!junto.length) return null;
  const idsDe = (/** @type {string} */ t) => [...(saindo.get(t) ?? [])];
  // As mães antes das filhas: é a ordem de gravar de volta; apagar é ao contrário.
  const ordem = /** @type {string[]} */ ([]);
  const visitar = (/** @type {string} */ t) => {
    if (ordem.includes(t)) return;
    for (const k of chaves) if (k.filha === t && k.mae !== t && junto.includes(k.mae)) visitar(k.mae);
    ordem.push(t);
  };
  junto.forEach(visitar);

  const documentos = /** @type {string[]} */ ([]);
  for (const [tabela, { coluna, se }] of Object.entries(/** @type {Record<string, { coluna: string, se?: string }>} */ (DOCUMENTO_DA_LINHA))) {
    if (!junto.includes(tabela)) continue;
    documentos.push(.../** @type {Array<{ id: string }>} */ (await tx.$queryRaw`
      SELECT DISTINCT x.${ident(coluna)} AS id FROM ${ident(tabela)} x WHERE x."cliente_id" = ${clienteId} AND x."id" = ANY(${idsDe(tabela)}::text[]) ${se ? Prisma.raw(`AND ${se}`) : Prisma.empty}`).map((r) => r.id));
  }

  for (const tabela of ordem) {
    await tx.$executeRaw`
      UPDATE "ItemLixeira" i SET "dados" = i."dados" || jsonb_build_object(${tabela}::text, (SELECT jsonb_agg(to_jsonb(x) ORDER BY x."id") FROM ${ident(tabela)} x WHERE x."cliente_id" = ${clienteId} AND x."id" = ANY(${idsDe(tabela)}::text[])))
       WHERE i."cliente_id" = ${clienteId} AND i."id" = ${itemId}`;
  }
  const soltas = [];
  for (const l of ligacoes.values()) soltas.push(...(await soltar(tx, clienteId, l.tabela, l.colunas, idsDe, chaves)));
  await tx.$executeRaw`
    UPDATE "ItemLixeira" i
       SET "dados" = i."dados" || jsonb_build_object(${JUNTO}::text, ${JSON.stringify(ordem)}::jsonb, ${DOCUMENTOS_CITADOS}::text, ${JSON.stringify([...new Set(documentos)])}::jsonb),
           "ligacoes" = CASE WHEN ${soltas.length} = 0 THEN i."ligacoes" ELSE COALESCE(i."ligacoes", '[]'::jsonb) || ${JSON.stringify(soltas)}::jsonb END
     WHERE i."cliente_id" = ${clienteId} AND i."id" = ${itemId}`;

  for (const tabela of [...ordem].reverse()) {
    // A condição de novo, na hora de apagar: o que voltou a valer nesse meio-tempo não sai.
    const apagadas = await tx.$executeRaw`DELETE FROM ${ident(tabela)} x WHERE x."cliente_id" = ${clienteId} AND x."id" = ANY(${idsDe(tabela)}::text[]) AND ${Prisma.raw(LINHAS_DE_EXCLUIDO[tabela].excluida)}`;
    if (apagadas !== idsDe(tabela).length) throw emUso(tabela);
  }
  return { registros: Object.fromEntries(ordem.map((t) => [t, idsDe(t)])), ligacoes: soltas.length };
};

/**
 * D-PROD-703 — a linha do tempo de um registro: o que aconteceu com ele e com o que nasceu dele, do mais novo para o mais
 * antigo. SÓ LEITURA, sem tabela nova.
 *
 *   GET /registros-globais/:entidade/:registroId/linha-do-tempo?empresa_id=&cursor=&limite=
 *
 * Passo 1: a raiz é da fazenda pedida? A AuditLog não diz a fazenda; sem esta prova, uma fazenda leria a trilha de outra
 *   do mesmo cliente. Registro excluído de vez: vale a fazenda do retrato que a própria exclusão gravou. Senão, 404.
 * Passo 2: as linhas da trilha da raiz e dos registros ligados, mais os FATOS que não têm linha própria (movimento do
 *   estoque, parcela, baixa, partida do rebanho), por instante e id.
 *
 * Quem vê a tela do módulo vê quem, quando, o quê e o NOME dos campos. O antes e o depois só saem para quem tem acesso
 * total: a trilha guarda custo, e a tela esconde custo de quem não pode vê-lo. As linhas antigas passam pelo filtro de hoje
 * antes de sair, e retrato grande demais sai sem os valores (`valores_omitidos`).
 */

import { Prisma } from '@prisma/client';

import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { acessoTotal, acaoNaoPermitida, carregarAutorizacao, telaPermite } from '../../shared/auth/autorizacaoTela.js';
import { AppError } from '../../shared/errors/AppError.js';
import { criarCursorAssinado } from '../../shared/pagination/cursorAssinado.js';
import { linhaDoTempoDoGrupo, linhaDoTempoDoMovimento } from '../rebanhoLedger/rebanhoLedgerLinhaDoTempo.js';
import { entidadeDaLinhaDoTempo } from './linhaDoTempoEntidades.js';
import { sanitizarPayload } from './filtroDaTrilha.js';

export const LIMITE_PADRAO = 50;
export const LIMITE_MAXIMO = 200;
export const TAMANHO_MAXIMO_CURSOR = 512;
/** Retificações em cadeia que a leitura segue. */
export const MAXIMO_DA_CADEIA = 50;
/** Retrato maior que isto (como está no banco) sai sem os valores; e a página inteira tem um teto. */
const MAXIMO_POR_RETRATO = 64 * 1024;
const MAXIMO_POR_PAGINA = 2 * 1024 * 1024;

const VERSAO = 1;
const CURSOR = criarCursorAssinado({ sal: 'maike.auditoria.linha-do-tempo', rotulo: `cursor.v${VERSAO}`, tamanhoMaximo: TAMANHO_MAXIMO_CURSOR });

const naoEncontrado = () => new AppError('REGISTRO_GLOBAL_NOT_FOUND', 'registro não encontrado nesta fazenda');
const cursorInvalido = () => new AppError('REQUEST_VALIDATION_FAILED', 'cursor inválido', { details: { field: 'cursor', reason: 'invalido' } });

/** @typedef {{ db: any, cli: string, emp: string }} Escopo */
/** @typedef {{ entidade: string, id: string }} Ligado */

const semNulos = (/** @type {Array<string|null|undefined>} */ lista) => [...new Set(lista.filter((x) => typeof x === 'string' && x))].map(String);
const como = (/** @type {string} */ entidade, /** @type {Array<string|null|undefined>} */ ids) => semNulos(ids).map((id) => ({ entidade, id }));

/** Movimentos do estoque como fato: a linha é do documento, não do movimento. @param {Escopo} e @param {string[]} ids */
const fatosDosMovimentos = ({ cli, emp }, ids) => Prisma.sql`
  SELECT m."createdAt" AS em, m.id::text AS id, 'MovimentacaoEstoque' AS entidade, m.id::text AS registro_id, COALESCE(m.tipo_detalhado, m.tipo_movimentacao)::text AS acao, NULL::text AS usuario_id,
         jsonb_build_object('numero', m.numero_movimentacao, 'tipo', m.tipo_movimentacao, 'quantidade', m.quantidade, 'unidade', m.unidade_medida, 'status', m.status) AS depois
    FROM "MovimentacaoEstoque" m WHERE m.cliente_id = ${cli} AND m.empresa_id = ${emp} AND m.id = ANY(${ids}::text[])`;

/** O histórico próprio do documento do estoque, com o motivo. @param {'EntradaEstoque'|'SaidaEstoque'|'AjusteEstoque'} documento @param {string} coluna */
const familiaDoEstoque = (documento, coluna, comLote = true) => async (/** @type {Escopo} */ e, /** @type {string} */ id) => {
  const delegado = `${documento[0].toLowerCase()}${documento.slice(1)}Item`;
  const itens = /** @type {any[]} */ (await e.db[delegado].findMany({
    where: { cliente_id: e.cli, empresa_id: e.emp, [coluna]: id },
    select: { movimentacao_estoque_id: true, movimentacao_estorno_id: true, ...(comLote ? { estoque_lote_nota_id: true } : {}) },
  }));
  const movimentos = semNulos(itens.flatMap((i) => [i.movimentacao_estoque_id, i.movimentacao_estorno_id]));
  return {
    ligados: [...como('MovimentacaoEstoque', movimentos), ...como('EstoqueLoteNota', itens.map((i) => i.estoque_lote_nota_id))],
    fatos: [
      fatosDosMovimentos(e, movimentos),
      Prisma.sql`SELECT v."createdAt", v.id::text, ${`${documento}Evento`}::text, v.${Prisma.raw(`"${coluna}"`)}::text, lower(v.tipo)::text, v.usuario_id::text, jsonb_build_object('motivo', v.motivo)
        FROM ${Prisma.raw(`"${documento}Evento"`)} v WHERE v.cliente_id = ${e.cli} AND v.empresa_id = ${e.emp} AND v.${Prisma.raw(`"${coluna}"`)} = ${id}`,
    ],
  };
};

/**
 * Como cada família acha o que nasceu da raiz.
 * @type {Record<string, (e: Escopo, id: string) => Promise<{ raizes?: string[], cortada?: boolean, ligados: Ligado[], fatos: import('@prisma/client').Prisma.Sql[] }>>}
 */
const FAMILIAS = {
  simples: async () => ({ ligados: [], fatos: [] }),

  /** Compra ou venda: a cadeia de retificações, o estoque de cada item, as parcelas, as baixas e os estornos. */
  financeiro: async (e, id) => {
    const { db, cli, emp } = e;
    const cadeia = /** @type {Array<{ id: string }>} */ (await db.$queryRaw`
      WITH RECURSIVE cadeia(id) AS (
          SELECT ${id}::text
        UNION
          SELECT (CASE WHEN v.operacao_id = c.id THEN v.operacao_nova_id ELSE v.operacao_id END)::text
            FROM cadeia c JOIN "OperacaoFinanceiraEvento" v ON v.cliente_id = ${cli} AND v.empresa_id = ${emp}
             AND (v.operacao_id = c.id OR v.operacao_nova_id = c.id) AND v.operacao_nova_id IS NOT NULL
      ) SELECT id FROM cadeia LIMIT ${MAXIMO_DA_CADEIA + 1}::int`);
    const ids = cadeia.slice(0, MAXIMO_DA_CADEIA).map((c) => c.id);
    const daCadeia = { cliente_id: cli, empresa_id: emp, operacao_id: { in: ids } };
    const [itens, titulos] = await Promise.all([
      db.operacaoFinanceiraItem.findMany({ where: daCadeia, select: { movimentacao_estoque_id: true, movimentacao_estorno_id: true, estoque_lote_nota_id: true } }),
      db.tituloFinanceiro.findMany({ where: daCadeia, select: { id: true } }),
    ]);
    const movimentos = semNulos(itens.flatMap((/** @type {any} */ i) => [i.movimentacao_estoque_id, i.movimentacao_estorno_id]));
    const parcelas = titulos.map((/** @type {any} */ t) => t.id);
    return {
      raizes: ids,
      cortada: cadeia.length > MAXIMO_DA_CADEIA,
      ligados: [...como('MovimentacaoEstoque', movimentos), ...como('EstoqueLoteNota', itens.map((/** @type {any} */ i) => i.estoque_lote_nota_id))],
      fatos: [
        fatosDosMovimentos(e, movimentos),
        Prisma.sql`SELECT t."createdAt", t.id::text, 'TituloFinanceiro', t.id::text, 'parcela', NULL::text, jsonb_build_object('parcela', t.numero_parcela, 'status', t.status, 'operacao_id', t.operacao_id)
          FROM "TituloFinanceiro" t WHERE t.cliente_id = ${cli} AND t.empresa_id = ${emp} AND t.id = ANY(${parcelas}::text[])`,
        Prisma.sql`SELECT l."createdAt", l.id::text, 'LiquidacaoFinanceira', l.id::text, 'baixa', l.registrado_por_usuario_id::text, jsonb_build_object('titulo_id', l.titulo_id)
          FROM "LiquidacaoFinanceira" l WHERE l.cliente_id = ${cli} AND l.empresa_id = ${emp} AND l.titulo_id = ANY(${parcelas}::text[])`,
        Prisma.sql`SELECT x."createdAt", x.id::text, 'LiquidacaoFinanceiraEstorno', x.id::text, 'estorno_da_baixa', x.registrado_por_usuario_id::text, jsonb_build_object('liquidacao_id', x.liquidacao_id, 'motivo', x.motivo)
          FROM "LiquidacaoFinanceiraEstorno" x WHERE x.cliente_id = ${cli} AND x.empresa_id = ${emp} AND x.titulo_id = ANY(${parcelas}::text[])`,
        Prisma.sql`SELECT v."createdAt", v.id::text, 'OperacaoFinanceiraEvento', v.operacao_id::text, lower(v.tipo)::text, v.usuario_id::text, jsonb_build_object('motivo', v.motivo, 'operacao_nova_id', v.operacao_nova_id)
          FROM "OperacaoFinanceiraEvento" v WHERE v.cliente_id = ${cli} AND v.empresa_id = ${emp} AND v.operacao_id = ANY(${ids}::text[])`,
      ],
    };
  },

  abastecimento: async (e, id) => {
    // D-PROD-760: com as versões anteriores do registro corrigido (as saídas antigas e os estornos delas).
    const linhas = await e.db.abastecimentoBem.findMany({
      where: { cliente_id: e.cli, empresa_id: e.emp, OR: [{ id }, { versao_de_id: id }] },
      select: { movimentacao_estoque_id: true, movimentacao_estorno_id: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const movimentos = semNulos(linhas.flatMap((/** @type {any} */ a) => [a.movimentacao_estoque_id, a.movimentacao_estorno_id]));
    return { ligados: como('MovimentacaoEstoque', movimentos), fatos: [fatosDosMovimentos(e, movimentos)] };
  },

  entrada: familiaDoEstoque('EntradaEstoque', 'entrada_id'),
  saida: familiaDoEstoque('SaidaEstoque', 'saida_id', false),
  ajuste: familiaDoEstoque('AjusteEstoque', 'ajuste_id'),

  // As partidas só são lidas dentro do módulo do rebanho (gate:rebanho-ssot).
  movimentoDoRebanho: linhaDoTempoDoMovimento,
  grupoDoRebanho: linhaDoTempoDoGrupo,
};

/**
 * A raiz é desta fazenda? (o registro vivo decide; o excluído de vez, o retrato gravado na exclusão)
 * @param {Escopo} e @param {string} entidade @param {string} tabela @param {string} id
 */
const raizEhDaFazenda = async ({ db, cli, emp }, entidade, tabela, id) => {
  const [vivo] = /** @type {Array<{ empresa_id: string }>} */ (
    await db.$queryRaw`SELECT r.empresa_id::text AS empresa_id FROM ${Prisma.raw(`"${tabela}"`)} r WHERE r.cliente_id = ${cli} AND r.id = ${id}`
  );
  if (vivo) return vivo.empresa_id === emp;
  const [excluido] = /** @type {Array<{ empresa_id: string|null }>} */ (
    await db.$queryRaw`SELECT a."dados_anteriores"->>'empresa_id' AS empresa_id FROM "AuditLog" a
      WHERE a.cliente_id = ${cli} AND a.entidade = ${entidade} AND a.entidade_id = ${id}
        AND (a.acao IN ('delete', 'exclusao_definitiva') OR a.acao LIKE '%.descartar' OR a.acao LIKE '%.excluir')
      ORDER BY a."createdAt" DESC, a.id DESC LIMIT 1`
  );
  return excluido?.empresa_id === emp;
};

/** Os campos que mudaram: os que a linha declara ou, nas antigas, a comparação dos dois lados. */
const CAMPOS_DA_LINHA = Prisma.sql`CASE
  WHEN jsonb_typeof(x."dados_novos"->'campos_alterados') = 'array' THEN x."dados_novos"->'campos_alterados'
  WHEN jsonb_typeof(x."dados_novos") = 'object' AND jsonb_typeof(x."dados_anteriores") = 'object' THEN
    (SELECT COALESCE(jsonb_agg(k ORDER BY k), '[]'::jsonb) FROM jsonb_object_keys(x."dados_novos" || x."dados_anteriores") k
      WHERE k NOT IN ('updated_date', 'updatedAt', 'campos_alterados') AND x."dados_novos"->k IS DISTINCT FROM x."dados_anteriores"->k)
  ELSE NULL END`;

/** @param {{ em: string, id: string }|null} c @param {import('@prisma/client').Prisma.Sql} em @param {import('@prisma/client').Prisma.Sql} id */
const antesDoCursor = (c, em, id) => (c ? Prisma.sql`AND (${em}, ${id}) < (${c.em}::timestamp, ${c.id}::text)` : Prisma.empty);

/** @param {string} texto o que o cursor não leva, mas a que fica preso */
const lerCursor = (/** @type {string|undefined} */ bruto, texto) => {
  if (!bruto) return null;
  const c = CURSOR.abrir(bruto, texto);
  if (!c || typeof c.em !== 'string' || typeof c.id !== 'string' || !/^\d{4}-\d{2}-\d{2} [\d:.]+$/.test(c.em)) throw cursorInvalido();
  return { em: c.em, id: c.id };
};

/** @param {any} retrato @param {string[]|null} campos */
const soOsCampos = (retrato, campos) =>
  retrato && typeof retrato === 'object' && !Array.isArray(retrato) && campos ? Object.fromEntries(Object.entries(retrato).filter(([k]) => campos.includes(k))) : retrato;

/**
 * @param {{ auth: import('../../shared/auth/authContext.js').AuthContext|null }} contexto
 * @param {string} entidade @param {string} registroId
 * @param {{ empresa_id: string, cursor?: string, limite?: number }} query
 */
export const linhaDoTempo = async (contexto, entidade, registroId, query) => {
  const auth = exigirAuthContext(contexto?.auth);
  const alvo = entidadeDaLinhaDoTempo(entidade);
  if (!alvo) throw naoEncontrado();
  const aut = await carregarAutorizacao(contexto);
  if (!telaPermite(aut, alvo.tela, 'visualizar')) throw acaoNaoPermitida({ tela: alvo.tela.tela, acao: 'visualizar' });
  const verValores = acessoTotal(aut);
  const limite = Math.min(Math.max(Number(query.limite) || LIMITE_PADRAO, 1), LIMITE_MAXIMO);
  const e = { db: getPrismaClient(), cli: auth.clienteId, emp: String(query.empresa_id) };
  const amarra = JSON.stringify([VERSAO, e.cli, e.emp, entidade, registroId]);
  const cursor = lerCursor(query.cursor, amarra);
  if (!(await raizEhDaFazenda(e, entidade, alvo.tabela, registroId))) throw naoEncontrado();

  const { raizes = [registroId], cortada = false, ligados, fatos } = await FAMILIAS[alvo.familia](e, registroId);
  const rel = [...como(entidade, raizes), ...ligados];
  const valor = (/** @type {string} */ coluna) =>
    verValores ? Prisma.sql`CASE WHEN COALESCE(pg_column_size(x.${Prisma.raw(`"${coluna}"`)}), 0) <= ${MAXIMO_POR_RETRATO}::int THEN x.${Prisma.raw(`"${coluna}"`)} END` : Prisma.sql`NULL::jsonb`;
  const grande = Prisma.sql`(COALESCE(pg_column_size(x."dados_anteriores"), 0) > ${MAXIMO_POR_RETRATO}::int OR COALESCE(pg_column_size(x."dados_novos"), 0) > ${MAXIMO_POR_RETRATO}::int)`;
  const colunasDosFatos = Prisma.sql`f(em, id, entidade, registro_id, acao, usuario_id, depois)`;
  const linhas = /** @type {any[]} */ (await e.db.$queryRaw`
    WITH linhas AS (
      SELECT a.* FROM unnest(${rel.map((r) => r.entidade)}::text[], ${rel.map((r) => r.id)}::text[]) rel(entidade, registro_id) CROSS JOIN LATERAL (
        SELECT x."createdAt" AS em, x.id::text AS id, 'acao' AS tipo, x.entidade::text AS entidade, x.entidade_id::text AS registro_id, x.acao::text AS acao, x.usuario_id::text AS usuario_id,
               x.request_id::text AS request_id, ${CAMPOS_DA_LINHA} AS campos, ${valor('dados_anteriores')} AS antes, ${valor('dados_novos')} AS depois, ${grande} AS grande
          FROM "AuditLog" x WHERE x.cliente_id = ${e.cli} AND x.entidade = rel.entidade AND x.entidade_id = rel.registro_id ${antesDoCursor(cursor, Prisma.sql`x."createdAt"`, Prisma.sql`x.id`)}
         ORDER BY x."createdAt" DESC, x.id DESC LIMIT ${limite + 1}::int) a
      ${Prisma.join(
        [Prisma.empty, ...fatos.map((f) => Prisma.sql`SELECT f.em, f.id, 'fato', f.entidade, f.registro_id, f.acao, f.usuario_id, NULL::text, NULL::jsonb, NULL::jsonb, ${verValores ? Prisma.sql`f.depois` : Prisma.sql`NULL::jsonb`}, false
          FROM (${f}) ${colunasDosFatos} WHERE true ${antesDoCursor(cursor, Prisma.sql`f.em`, Prisma.sql`f.id`)}`)],
        ' UNION ALL '
      )}
    ), pagina AS (SELECT * FROM linhas ORDER BY em DESC, id DESC LIMIT ${limite + 1}::int)
    SELECT p.*, to_char(p.em, 'YYYY-MM-DD HH24:MI:SS.US') AS em_texto, u.nome AS usuario_nome, u.login AS usuario_login, u.excluido_em IS NOT NULL AS usuario_excluido,
           p.request_id IS NOT NULL AND p.entidade <> 'AssistenteCartao' AND EXISTS (
             SELECT 1 FROM "AuditLog" c WHERE c.cliente_id = ${e.cli} AND c.request_id = p.request_id AND c.entidade = 'AssistenteCartao') AS pelo_assistente
      FROM pagina p LEFT JOIN "Usuario" u ON u.cliente_id = ${e.cli} AND u.id = p.usuario_id
     ORDER BY p.em DESC, p.id DESC`);

  const pagina = linhas.slice(0, limite);
  const ultima = linhas.length > limite ? pagina[pagina.length - 1] : null;
  let gasto = 0;
  const itens = pagina.map((l) => {
    const campos = Array.isArray(l.campos) ? l.campos.map(String) : null;
    const item = {
      id: l.id,
      tipo: l.tipo,
      em: l.em.toISOString(),
      entidade: l.entidade,
      registro_id: l.registro_id,
      acao: l.acao,
      request_id: l.request_id,
      usuario: l.usuario_id ? { id: l.usuario_id, nome: l.usuario_excluido ? 'Usuário removido' : l.usuario_nome || l.usuario_login || null } : null,
      pelo_assistente: l.pelo_assistente === true,
      campos_alterados: campos,
    };
    if (!verValores) return item;
    const valores = {
      antes: sanitizarPayload(soOsCampos(l.antes, campos), l.entidade),
      depois: sanitizarPayload(soOsCampos(l.depois, campos), l.entidade),
    };
    const tamanho = JSON.stringify(valores).length;
    const omitir = l.grande === true || gasto + tamanho > MAXIMO_POR_PAGINA;
    if (!omitir) gasto += tamanho;
    return { ...item, ...(omitir ? { antes: null, depois: null, valores_omitidos: true } : valores) };
  });
  return {
    entidade,
    registro_id: registroId,
    empresa_id: e.emp,
    valores_visiveis: verValores,
    ...(cortada ? { cadeia_cortada: true } : {}),
    itens,
    next_cursor: ultima ? CURSOR.codificar({ em: ultima.em_texto, id: ultima.id }, amarra) : null,
  };
};

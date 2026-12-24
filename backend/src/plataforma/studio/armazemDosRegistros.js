/**
 * MAK Studio — o armazém dos registros no banco (D-PROD-741). Toda leitura e toda gravação levam o `cliente_id` da sessão.
 *
 * A busca, o filtro e a ordem chegam já conferidos pela definição (`consulta.js`): aqui os nomes de coluna saem de uma
 * tabela fechada e todo valor vai como parâmetro; nada do pedido vira texto de SQL. A lista anda pelo índice, com cursor
 * de posição, para a página 1.000 custar o mesmo que a primeira.
 */
import { textoLimpo } from '../../../../compartilhado/makStudio/index.js';
import { RecusaDoStudio } from '../../../../compartilhado/makStudio/servico/index.js';

/** Quem grava com a hora de começo e só aparece depois de confirmar não pode escapar da próxima sincronização. */
const MARGEM_MS = 60_000;
const DATAS = Object.freeze(['criado_em', 'alterado_em', 'excluido_em']);
const POR_VEZ = 1000;

const iso = (/** @type {Date|null} */ d) => d && d.toISOString();
/** @param {any} l @returns {import('../../../../compartilhado/makStudio/servico/porta.js').LinhaDoRegistro} */
const registro = ({ criado_em, alterado_em, excluido_em, ...l }) => ({ ...sem(l, ['createdAt', 'updatedAt', 'cliente_id']), indice: [], criado_em: iso(criado_em), alterado_em: iso(alterado_em), excluido_em: iso(excluido_em) });
const sem = (/** @type {Record<string, any>} */ o, /** @type {string[]} */ chaves) => /** @type {any} */ (Object.fromEntries(Object.entries(o).filter(([k]) => !chaves.includes(k))));
const comDatas = (/** @type {Record<string, any>} */ dados) => Object.fromEntries(Object.entries(dados).map(([k, v]) => [k, DATAS.includes(k) && v ? new Date(v) : v]));
const tentar = async (/** @type {() => Promise<any>} */ fn) => {
  try { return await fn(); } catch (e) {
    if (/** @type {any} */ (e)?.code === 'P2002') throw new RecusaDoStudio('id_em_uso', 'este registro já existe', {}, 'conflito');
    throw e;
  }
};

/** @returns {never} */
const semPosicao = () => { throw new RecusaDoStudio('cursor_invalido', 'a página pedida não existe mais; volte ao começo da lista'); };
/** O cursor leva a posição, não só o id: quem está entre uma página e outra não se perde se a linha mudar de lugar. */
export const guardarPosicao = (/** @type {Array<string|number|null>} */ p) => Buffer.from(JSON.stringify(p), 'utf8').toString('base64url');
/** @param {string|null} texto @returns {[any, any]|null} */
export const lerPosicao = (texto) => {
  if (!texto) return null;
  try {
    const p = JSON.parse(Buffer.from(texto, 'base64url').toString('utf8'));
    if (Array.isArray(p) && p.length === 2 && p.every((x) => x === null || (typeof x === 'string' ? textoLimpo(x) : Number.isInteger(x) && Math.abs(x) <= 2147483647))) return /** @type {[any, any]} */ (p);
  } catch { /* cai na recusa */ }
  return semPosicao();
};
export const instante = (/** @type {any} */ v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v) : semPosicao());
const decimal = (/** @type {any} */ v) => (typeof v === 'string' && /^-?\d{1,30}(\.\d{1,10})?$/.test(v) ? v : semPosicao());

/**
 * @param {any} tx @param {string} cliente_id
 * @param {{ sql: any, juntar: (partes: any[], separador?: string) => any, novoId: () => string }} o `sql` monta a instrução com os valores à parte
 */
export const criarArmazemDosRegistros = (tx, cliente_id, { sql, juntar, novoId }) => {
  const COLUNA = Object.freeze({ numero: sql`"numero"`, data: sql`"data"`, texto: sql`"texto"`, codigo: sql`"codigo"` });
  const DO_REGISTRO = Object.freeze({ numero: sql`r."numero"`, criado_em: sql`r."criado_em"`, atualizado_em: sql`r."alterado_em"` });
  const SENTIDO = Object.freeze({ asc: sql`ASC`, desc: sql`DESC` });
  /** @param {string} coluna @param {any} v */
  const valor = (coluna, v) => (coluna === 'numero' ? sql`${decimal(v)}::text::numeric` : coluna === 'data' ? sql`${instante(v)}` : sql`${String(v)}`);
  const e = (/** @type {any[]} */ partes) => juntar(partes, ' AND ');

  /** @param {any} apelido @param {{ definicao_id: string, empresa_id: string, ambiente: string }} f */
  const escopo = (apelido, f) => sql`${apelido}."cliente_id" = ${cliente_id} AND ${apelido}."definicao_id" = ${f.definicao_id} AND ${apelido}."empresa_id" = ${f.empresa_id} AND ${apelido}."ambiente" = ${f.ambiente}`;
  const [R, I, O] = [sql`r`, sql`i`, sql`o`];

  /** As condições de uma consulta sobre `r`. @param {any} f @returns {any[]} */
  const condicoes = (f) => {
    const { palavras, situacoes, filtros } = f.consulta;
    return [
      escopo(R, f), sql`r."excluido_em" IS NULL`,
      ...(situacoes.length ? [sql`r."situacao" IN (${juntar(situacoes)})`] : []),
      ...(f.sem_busca_em?.length ? [sql`r."versao_indice" NOT IN (${juntar(f.sem_busca_em)})`] : []),
      ...palavras.map((/** @type {string} */ p) => sql`r."busca" LIKE ${`%${p.replace(/[\\%_]/g, '\\$&')}%`}`),
      ...filtros.map((/** @type {any} */ x) => {
        const dono = sql`SELECT i."registro_id" FROM "RegistroStudioIndice" i WHERE ${escopo(I, f)} AND i."campo_id" = ${x.campo}`;
        if (x.op === 'vazio') return sql`NOT EXISTS (${dono} AND i."registro_id" = r."id")`;
        const c = sql`i.${COLUNA[/** @type {keyof typeof COLUNA} */ (x.coluna)]}`;
        const vs = x.valores.map((/** @type {string} */ v) => valor(x.coluna, v));
        return sql`r."id" IN (${dono} AND ${x.op === 'em' ? sql`${c} IN (${juntar(vs)})` : x.op === 'maior_igual' ? sql`${c} >= ${vs[0]}` : sql`${c} <= ${vs[0]}`})`;
      }),
    ];
  };
  /** @param {string[]} ids */
  const naOrdem = async (ids) => {
    if (!ids.length) return [];
    const linhas = new Map((await tx.registroStudio.findMany({ where: { cliente_id, id: { in: ids } } })).map((/** @type {any} */ l) => [l.id, registro(l)]));
    return ids.map((id) => linhas.get(id)).filter(Boolean);
  };

  /** Guarda as linhas de índice de um registro. @param {any} r @param {Array<Record<string, any>>} indice */
  const indexar = async (r, indice) => {
    if (!indice.length) return;
    await tx.registroStudioIndice.createMany({
      data: indice.map((l) => ({
        id: novoId(), cliente_id, registro_id: r.id, definicao_id: r.definicao_id, empresa_id: r.empresa_id, ambiente: r.ambiente, sequencia: r.numero,
        campo_id: l.campo_id, ordem: l.ordem, numero: l.numero, data: l.data && new Date(l.data), texto: l.texto, codigo: l.codigo,
      })),
    });
  };
  const reindexar = async (/** @type {string} */ id, /** @type {Array<Record<string, any>>} */ indice) => {
    const r = await tx.registroStudio.findFirst({ where: { cliente_id, id }, select: { id: true, definicao_id: true, empresa_id: true, ambiente: true, numero: true } });
    await tx.registroStudioIndice.deleteMany({ where: { cliente_id, registro_id: id } });
    await indexar(r, indice);
  };

  /** O que o aparelho guarda, como condição sobre `r`. @param {any} f */
  const recorte = async (f) => {
    if (f.nenhum) return sql`false`;
    const base = e([
      escopo(R, f), sql`r."excluido_em" IS NULL`,
      ...(f.mexido_desde === null ? [] : [f.pendentes.length ? sql`(r."alterado_em" >= ${new Date(f.mexido_desde)} OR r."situacao" IN (${juntar(f.pendentes)}))` : sql`r."alterado_em" >= ${new Date(f.mexido_desde)}`]),
      ...(f.criado_por === null ? [] : [sql`r."criado_por" = ${f.criado_por}`]),
    ]);
    const [limiar] = await tx.$queryRaw(sql`SELECT r."alterado_em" FROM "RegistroStudio" r WHERE ${base} ORDER BY r."alterado_em" DESC OFFSET ${f.maximo - 1} LIMIT 1`);
    return limiar ? sql`(${base} AND r."alterado_em" >= ${limiar.alterado_em})` : sql`(${base})`;
  };

  return {
    lerRegistros: naOrdem,
    lerRegistro: async (/** @type {string} */ id) => { const l = await tx.registroStudio.findFirst({ where: { cliente_id, id } }); return l && registro(l); },
    criarRegistro: async (/** @type {any} */ { indice, ...r }) => {
      await tentar(() => tx.registroStudio.create({ data: { ...comDatas(r), cliente_id } }));
      await indexar(r, indice);
    },
    alterarRegistro: async (/** @type {string} */ id, /** @type {number} */ esperada, /** @type {any} */ { indice, ...dados }) => {
      const { count } = await tx.registroStudio.updateMany({ where: { cliente_id, id, versao: esperada }, data: comDatas(dados) });
      if (count === 1 && indice) await reindexar(id, indice);
      return count === 1;
    },

    listarRegistros: async (/** @type {any} */ f) => {
      const { ordem } = f.consulta;
      const sentido = SENTIDO[/** @type {'asc'|'desc'} */ (ordem.direcao)];
      const passa = ordem.direcao === 'asc' ? sql`>` : sql`<`;
      const aqui = lerPosicao(f.cursor);
      if (aqui && !Number.isSafeInteger(aqui[1])) semPosicao();
      const quantos = f.limite + 1;
      /** @type {Array<{ id: string, k: any, n: number }>} */
      let achados = [];
      if (!ordem.coluna) {
        const k = DO_REGISTRO[/** @type {keyof typeof DO_REGISTRO} */ (ordem.campo)];
        const depois = aqui ? [sql`(${k}, r."numero") ${passa} (${ordem.campo === 'numero' ? sql`${aqui[1]}::int` : instante(aqui[0])}, ${aqui[1]}::int)`] : [];
        achados = await tx.$queryRaw(sql`SELECT r."id", ${k} AS k, r."numero" AS n FROM "RegistroStudio" r WHERE ${e([...condicoes(f), ...depois])} ORDER BY ${k} ${sentido}, r."numero" ${sentido} LIMIT ${quantos}`);
      } else {
        // Primeiro quem tem o valor, na ordem do índice; depois, por último em qualquer sentido, quem está sem ele.
        const c = sql`o.${COLUNA[/** @type {keyof typeof COLUNA} */ (ordem.coluna)]}`;
        const doCampo = sql`${escopo(O, f)} AND o."campo_id" = ${ordem.campo} AND o."ordem" = 0`;
        if (!aqui || aqui[0] !== null) {
          const depois = aqui ? [sql`(${c}, o."sequencia") ${passa} (${valor(ordem.coluna, aqui[0])}, ${aqui[1]}::int)`] : [];
          achados = await tx.$queryRaw(sql`SELECT r."id", ${c}${ordem.coluna === 'numero' ? sql`::text` : sql``} AS k, o."sequencia" AS n FROM "RegistroStudioIndice" o JOIN "RegistroStudio" r ON r."cliente_id" = o."cliente_id" AND r."id" = o."registro_id"
            WHERE ${e([doCampo, sql`${c} IS NOT NULL`, ...condicoes(f), ...depois])} ORDER BY ${c} ${sentido}, o."sequencia" ${sentido} LIMIT ${quantos}`);
        }
        if (achados.length < quantos) {
          const depois = aqui && aqui[0] === null ? [sql`r."numero" ${passa} ${aqui[1]}::int`] : [];
          achados.push(...await tx.$queryRaw(sql`SELECT r."id", NULL AS k, r."numero" AS n FROM "RegistroStudio" r
            WHERE ${e([...condicoes(f), sql`NOT EXISTS (SELECT 1 FROM "RegistroStudioIndice" o WHERE ${doCampo} AND ${c} IS NOT NULL AND o."registro_id" = r."id")`, ...depois])} ORDER BY r."numero" ${sentido} LIMIT ${quantos - achados.length}`));
        }
      }
      const pagina = achados.slice(0, f.limite);
      const ultimo = pagina[pagina.length - 1];
      return { registros: await naOrdem(pagina.map((x) => x.id)), proximo: achados.length > f.limite ? guardarPosicao([ultimo.k instanceof Date ? ultimo.k.toISOString() : ordem.campo === 'numero' ? null : ultimo.k, ultimo.n]) : null };
    },

    somarRegistros: async (/** @type {any} */ f) => {
      const { totais } = f.consulta;
      const onde = e(condicoes(f));
      const [{ quantos }] = await tx.$queryRaw(sql`SELECT count(*)::int AS quantos FROM "RegistroStudio" r WHERE ${onde}`);
      const somas = totais.length ? await tx.$queryRaw(sql`SELECT o."campo_id", trim_scale(sum(o."numero"))::text AS soma FROM "RegistroStudioIndice" o JOIN "RegistroStudio" r ON r."cliente_id" = o."cliente_id" AND r."id" = o."registro_id"
        WHERE ${escopo(O, f)} AND o."campo_id" IN (${juntar(totais)}) AND o."numero" IS NOT NULL AND r."situacao" <> 'cancelado' AND ${onde} GROUP BY o."campo_id"`) : [];
      return { quantidade: quantos, totais: Object.fromEntries(totais.map((/** @type {string} */ id) => [id, somas.find((/** @type {any} */ s) => s.campo_id === id)?.soma ?? '0'])) };
    },

    mudancasDosRegistros: async (/** @type {any} */ f) => {
      const cabe = await recorte(f);
      const aqui = lerPosicao(f.cursor);
      const achados = await tx.$queryRaw(sql`SELECT r."id", r."alterado_em" AS em, ${cabe} AS cabe FROM "RegistroStudio" r WHERE ${e([
        escopo(R, f), f.desde ? sql`r."alterado_em" >= ${new Date(instante(f.desde).getTime() - MARGEM_MS)}` : cabe,
        ...(aqui ? [sql`(r."alterado_em", r."id") > (${instante(aqui[0])}, ${String(aqui[1])})`] : []),
      ])} ORDER BY r."alterado_em" ASC, r."id" ASC LIMIT ${f.limite + 1}`);
      const pagina = achados.slice(0, f.limite);
      const ultimo = pagina[pagina.length - 1];
      return {
        registros: await naOrdem(pagina.filter((/** @type {any} */ x) => x.cabe).map((/** @type {any} */ x) => x.id)), excluidos: pagina.filter((/** @type {any} */ x) => !x.cabe).map((/** @type {any} */ x) => x.id),
        proximo: achados.length > f.limite ? guardarPosicao([ultimo.em.toISOString(), ultimo.id]) : null,
      };
    },
    registrosNoRecorte: async (/** @type {any} */ f) => (f.ids.length ? (await tx.$queryRaw(sql`SELECT r."id" FROM "RegistroStudio" r WHERE ${await recorte(f)} AND r."cliente_id" = ${cliente_id} AND r."id" IN (${juntar(f.ids)})`)).map((/** @type {any} */ x) => x.id) : []),

    versoesDoIndice: async (/** @type {string} */ definicao_id, /** @type {string} */ ambiente) => (await tx.registroStudio.groupBy({ by: ['versao_indice'], where: { cliente_id, definicao_id, ambiente, excluido_em: null } })).map((/** @type {any} */ x) => x.versao_indice),
    registrosPorVersao: async (/** @type {string} */ definicao_id, /** @type {string} */ ambiente, /** @type {number[]} */ versoes, /** @type {number} */ limite) => {
      const where = { cliente_id, definicao_id, ambiente, excluido_em: null, versao_indice: { in: versoes } };
      return { quantos: await tx.registroStudio.count({ where }), registros: limite > 0 ? (await tx.registroStudio.findMany({ where, orderBy: { id: 'asc' }, take: Math.min(limite, POR_VEZ) })).map(registro) : [] };
    },
    guardarIndice: async (/** @type {string} */ id, /** @type {number} */ versao, /** @type {any} */ { indice, ...dados }) => {
      // Mudou depois de lido: quem mudou já guardou o índice novo.
      const { count } = await tx.registroStudio.updateMany({ where: { cliente_id, id, versao }, data: dados });
      if (count === 1) await reindexar(id, indice);
    },

    efeitosDoRegistro: async (/** @type {string} */ registro_id) => (await tx.registroStudioEfeito.findMany({ where: { cliente_id, registro_id }, orderBy: [{ criado_em: 'asc' }, { chave: 'asc' }] }))
      .map((/** @type {any} */ x) => ({ chave: x.chave, registro_id: x.registro_id, integracao_id: x.integracao_id, tipo: x.tipo, modo: x.modo, estado: x.estado, pedido: x.pedido, criado_em: iso(x.criado_em), ...(x.destino_id ? { destino: { id: x.destino_id, numero: x.destino_numero } } : {}) })),
    criarEfeito: async (/** @type {any} */ x) => { await tx.registroStudioEfeito.createMany({ data: [{ ...x, id: novoId(), cliente_id, criado_em: new Date(x.criado_em) }], skipDuplicates: true }); },
    desfazerEfeito: async (/** @type {string} */ chave) => { await tx.registroStudioEfeito.updateMany({ where: { cliente_id, chave, modo: 'simulado' }, data: { estado: 'desfeito' } }); },

    /** O que a trilha do sistema guarda deste registro, do mais novo para o mais antigo. */
    trilhaDoRegistro: async (/** @type {string} */ id, /** @type {{ entidade: string, cursor: string|null, limite: number }} */ { entidade, cursor, limite }) => {
      const aqui = lerPosicao(cursor);
      const antes = aqui && { createdAt: instante(aqui[0]), id: String(aqui[1]) };
      const achadas = await tx.auditLog.findMany({
        where: { cliente_id, entidade, entidade_id: id, ...(antes ? { OR: [{ createdAt: { lt: antes.createdAt } }, { createdAt: antes.createdAt, id: { lt: antes.id } }] } : {}) },
        select: { id: true, acao: true, createdAt: true, dados_anteriores: true, dados_novos: true, usuario: { select: { nome: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limite + 1,
      });
      const pagina = achadas.slice(0, limite);
      const ultima = pagina[pagina.length - 1];
      return {
        linhas: pagina.map((/** @type {any} */ l) => ({ id: l.id, acao: l.acao, quem: l.usuario?.nome ?? null, em: iso(l.createdAt), antes: l.dados_anteriores, depois: l.dados_novos })),
        proximo: achadas.length > limite ? guardarPosicao([iso(ultima.createdAt), ultima.id]) : null,
      };
    },

    donoDoArquivo: async (/** @type {string} */ id) => (await tx.registroStudioArquivo.findFirst({ where: { cliente_id, id }, select: { registro_id: true } }))?.registro_id ?? null,
    lerArquivo: async (/** @type {string} */ id) => {
      const f = await tx.registroStudioArquivo.findFirst({ where: { cliente_id, id } });
      return f && { id: f.id, registro_id: f.registro_id, campo_id: f.campo_id, mime: f.mime, tamanho: f.tamanho, conteudo: Buffer.from(f.conteudo).toString('base64') };
    },
    criarArquivo: async (/** @type {any} */ f) => { await tentar(() => tx.registroStudioArquivo.create({ data: { ...f, cliente_id, conteudo: Buffer.from(f.conteudo, 'base64') } })); },
  };
};

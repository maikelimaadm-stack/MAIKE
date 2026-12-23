/**
 * D-PROD-255 (Estoque E1 + E2, P1-04) — consultas SOMENTE LEITURA do estoque.
 *
 *  - `saldo`: produto × depósito, derivado das CAMADAS (`EstoqueLoteNota`,
 *    status 'Disponivel'), a única fonte de saldo do motor (D-PROD-161). Nada é
 *    lido do cache `Produto.estoque_atual`. Quantidade na unidade de estoque do
 *    Produto ('L' para Produto em L; 'KG' para o resto, SACO incluso, que guarda
 *    kg). Custo = `Σ(disponível × custo da camada) ÷ Σ(disponível)`: custo
 *    médio PONDERADO das camadas que restam, só informativo (o motor continua
 *    FIFO por camada; custo médio como regra é decisão futura, D-PROD-255).
 *    Valor = `Σ(disponível × custo da camada)`. Decimais sempre como texto.
 *  - `movimentos`: kardex paginado por keyset `(data_movimentacao DESC, id DESC)`
 *    sobre o índice `MovimentacaoEstoque_keyset_empresa_idx` (D-PROD-185), com
 *    cursor ASSINADO (`estoqueConsultaCursor.js`). D-PROD-273 (fatia 2): o par excluído (original 'Estornada' +
 *    estorno) sai por padrão (`incluir_excluidos` o traz, com `excluido: true`) e o saldo exibido desconta os
 *    excluídos (`ajustesDeSaldoSemExcluidos`).
 *  - `movimento`: detalhe de um movimento (saldo antes/depois, custo, camadas
 *    consumidas, documento de origem, par original ↔ estorno).
 *  - opções de filtro (produtos e depósitos).
 *
 * O tenant vem SEMPRE do `auth_context`; `empresa_id` é obrigatória e conferida
 * contra o tenant (`exigirEmpresaDoTenant`). Nada é escrito, nem auditado.
 */
import { Prisma } from '@prisma/client';
import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { emTransacao } from '../../shared/prisma/transacaoConcorrente.js';
import { CASAS_CUSTO, CASAS_QUANTIDADE, dec } from '../financeiro/decimalFinanceiro.js';
import { unidadePublica } from '../produtos/unidadeLancamento.js';
import { SELECT_CONVERSOES, listarConversoesPublicas, unidadeEstoqueEfetiva } from '../produtos/produtoUnidadesConversao.js';
import { ORIGEM_SAIDA_ESTOQUE, ORIGEM_SISTEMA as ORIGEM_FINANCEIRO, TIPO_DOCUMENTO_POR_ORIGEM, loteVencido, lotesFifo, ordenarFefo } from '../estoqueFisico/estoqueFisicoMotor.js';
import { observacaoDoUsuario } from '../estoqueFisico/rateioObservacoes.js';
import { hojeDaEmpresa } from '../rebanhoLedger/rebanhoLedgerTempo.js';
import { MARCA_EXCLUSAO_RECALCULO } from '../estoqueRecalculo/estoqueReplay.js';
import { locaisComRegistroPorProduto } from '../estoqueFisico/locaisComRegistro.js';
import { exigirEmpresaDoTenant, invalido, textoDeBusca } from '../gestao/gestaoComum.js';
import { ehDiaValido, paginacaoOpcoes, paginarPorNome } from '../patrimonio/patrimonioComum.js';
import { escaparCuringasLike } from '../usuarios/usuarioRepository.js';
import { LIMITE_MAXIMO, LIMITE_PADRAO } from '../../shared/pagination/keysetCursor.js';
import { codificarCursorConsulta, decodificarCursorConsulta } from './estoqueConsultaCursor.js';

export const LIMITE_CONSULTA_PADRAO = LIMITE_PADRAO;
export const LIMITE_CONSULTA_MAXIMO = LIMITE_MAXIMO;

const LEITURA = Object.freeze({ maxWait: 2000, timeout: 9000, isolationLevel: /** @type {const} */ ('RepeatableRead') });

/** `origem_sistema` do motor: minúsculas e `_` (a lista de origens é do motor; origem sem movimento só devolve vazio). */
const ORIGEM_VALIDA = /^[a-z_]{1,32}$/;

/**
 * Unidade em que o motor expressa a quantidade do Produto (D-PROD-371): a unidade de estoque dele (KG, L, SC, UN...);
 * KG para o SACO legado (guarda kg) e para o vazio.
 */
export const unidadeDeEstoque = (unidadePrincipal) => unidadeEstoqueEfetiva({ unidade_principal_estoque: unidadePrincipal });

const texto = (valor, casas) => dec(valor ?? 0).toFixed(casas);
const textoOuNulo = (valor, casas) => (valor === null || valor === undefined ? null : dec(valor).toFixed(casas));
const instante = (d) => (d instanceof Date ? d.toISOString() : d ?? null);
const dia = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ?? null);

const limiteDe = (bruto) => {
  const n = Number(bruto);
  if (!Number.isInteger(n) || n < 1) return LIMITE_CONSULTA_PADRAO;
  return Math.min(n, LIMITE_CONSULTA_MAXIMO);
};

/** Busca literal (`%`/`_`/`\` escapados) para ILIKE; '' = sem busca. */
const buscaLiteral = (q) => escaparCuringasLike(textoDeBusca(q));

const exigirPeriodo = (de, ate) => {
  for (const [campo, valor] of [['data_de', de], ['data_ate', ate]]) {
    if (valor !== undefined && valor !== null && valor !== '' && !ehDiaValido(valor)) {
      throw invalido(`${campo} não é uma data válida (AAAA-MM-DD)`, { field: campo, reason: 'data_invalida' });
    }
  }
  if (de && ate && de > ate) throw invalido('o período está invertido: data_de é posterior a data_ate', { field: 'data_ate', reason: 'periodo_invertido' });
};

// ─── saldo (E1) ─────────────────────────────────────────────────────────────

/**
 * @param {any} contexto
 * @param {{ empresa_id?: string, produto_id?: string, local_estoque_id?: string, q?: string, somente_com_saldo?: boolean|string, limit?: number|string, cursor?: string }} query
 */
const SEM_CATEGORIA = 'Sem categoria';

/**
 * Categoria do produto → categoria PRINCIPAL (o pai no cadastro de Categorias), só para as que têm pai. Nome repetido
 * no cadastro: vale o primeiro que tem pai.
 * @param {any} tx @param {string} cli @param {any[]} linhas linhas com `categoria` @returns {Promise<Map<string, string>>}
 */
const paisDasCategorias = async (tx, cli, linhas) => {
  const nomes = [...new Set(linhas.map((r) => (typeof r.categoria === 'string' ? r.categoria.trim() : '')).filter(Boolean))];
  const cats = nomes.length
    ? await tx.categoria.findMany({ where: { cliente_id: cli, nome: { in: nomes } }, select: { nome: true, pai: { select: { nome: true } } }, orderBy: { id: 'asc' } })
    : [];
  /** @type {Map<string, string>} */
  const paiDe = new Map();
  for (const c of cats) if (c.pai?.nome && !paiDe.has(c.nome)) paiDe.set(c.nome, c.pai.nome);
  return paiDe;
};

/** A principal e a subcategoria de um produto. @param {unknown} categoria @param {Map<string, string>} paiDe */
const principalESub = (categoria, paiDe) => {
  const propria = typeof categoria === 'string' && categoria.trim() ? categoria.trim() : '';
  const pai = propria ? paiDe.get(propria) : undefined;
  return { categoria: pai ?? (propria || SEM_CATEGORIA), subcategoria: pai ? propria : null };
};

export const saldo = async (contexto, query = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const prisma = getPrismaClient();
  const empresaId = await exigirEmpresaDoTenant(prisma, cli, query.empresa_id);
  const limite = limiteDe(query.limit);
  const somenteComSaldo = !(query.somente_com_saldo === false || query.somente_com_saldo === 'false');
  const q = buscaLiteral(query.q);
  const produtoId = query.produto_id || null;
  const localId = query.local_estoque_id || null;

  const amarra = ['saldo', cli, empresaId, produtoId, localId, q, somenteComSaldo, limite];
  const posicao = query.cursor ? decodificarCursorConsulta(query.cursor, amarra) : null;
  if (posicao && (posicao.length !== 4 || posicao.some((v) => typeof v !== 'string'))) {
    throw invalido('cursor inválido; recomece a consulta sem cursor', { field: 'cursor', reason: 'cursor_invalido' });
  }

  const camadas = Prisma.sql`
    SELECT c.produto_id, c.local_estoque_id AS local_id,
           SUM(c.quantidade_disponivel) AS quantidade,
           SUM(c.quantidade_disponivel * c.custo_unitario) AS valor,
           COUNT(*) FILTER (WHERE c.quantidade_disponivel > 0) AS camadas
      FROM "EstoqueLoteNota" c
     WHERE c.cliente_id = ${cli} AND c.empresa_id = ${empresaId}
       AND c.status IN ('Disponivel', 'Esgotado')
       ${produtoId ? Prisma.sql`AND c.produto_id = ${produtoId}` : Prisma.empty}
       ${localId ? Prisma.sql`AND c.local_estoque_id = ${localId}` : Prisma.empty}
     GROUP BY c.produto_id, c.local_estoque_id
     ${somenteComSaldo ? Prisma.sql`HAVING SUM(c.quantidade_disponivel) > 0` : Prisma.empty}`;
  const busca = q
    ? Prisma.sql`AND (p.nome_produto ILIKE ${`%${q}%`} OR p.codigo_interno ILIKE ${`%${q}%`} OR l.nome ILIKE ${`%${q}%`})`
    : Prisma.empty;
  const juncao = Prisma.sql`
      FROM (${camadas}) g
      JOIN "Produto" p ON p.cliente_id = ${cli} AND p.id = g.produto_id
      JOIN "LocalEstoque" l ON l.cliente_id = ${cli} AND l.id = g.local_id
     WHERE TRUE ${busca}`;

  const [contagem, linhas, paiDe] = await emTransacao(LEITURA, async (tx) => {
    const c = await tx.$queryRaw(Prisma.sql`SELECT COUNT(*)::int AS total ${juncao}`);
    const l = await tx.$queryRaw(Prisma.sql`
      SELECT g.produto_id, g.local_id, g.quantidade, g.valor, g.camadas,
             p.nome_produto, p.codigo_interno, p.categoria, p.unidade_principal_estoque, p.controla_lote, p.controla_validade, l.nome AS local_nome
        ${juncao}
        ${posicao ? Prisma.sql`AND (p.nome_produto, l.nome, g.produto_id, g.local_id) > (${posicao[0]}, ${posicao[1]}, ${posicao[2]}, ${posicao[3]})` : Prisma.empty}
       ORDER BY p.nome_produto, l.nome, g.produto_id, g.local_id
       LIMIT ${limite + 1}`);
    // D-PROD-394: a categoria principal e a subcategoria, para os cartões agrupados.
    return [c, l, await paisDasCategorias(tx, cli, /** @type {any[]} */ (l))];
  });

  const total = Number(/** @type {any[]} */ (contagem)[0]?.total ?? 0);
  const brutas = /** @type {any[]} */ (linhas);
  const temMais = brutas.length > limite;
  const pagina = temMais ? brutas.slice(0, limite) : brutas;
  const ultimo = pagina[pagina.length - 1];
  return {
    items: pagina.map((r) => {
      const quantidade = dec(r.quantidade ?? 0);
      const valor = dec(r.valor ?? 0);
      return {
        chave: `${r.produto_id}:${r.local_id}`,
        produto_id: r.produto_id,
        produto_nome: r.nome_produto,
        produto_codigo: r.codigo_interno ?? null,
        ...principalESub(r.categoria, paiDe),
        local_estoque_id: r.local_id,
        local_estoque_nome: r.local_nome,
        unidade: unidadeDeEstoque(r.unidade_principal_estoque),
        quantidade: quantidade.toFixed(CASAS_QUANTIDADE),
        custo_medio: quantidade.gt(0) ? valor.div(quantidade).toFixed(CASAS_CUSTO) : null,
        valor: valor.toFixed(CASAS_CUSTO),
        camadas: Number(r.camadas ?? 0),
        // D-PROD-282: o produto controla lote (a tela abre o detalhe por lote, com validade).
        controla_lote: r.controla_lote === true,
        controla_validade: r.controla_validade === true,
      };
    }),
    next_cursor: temMais && ultimo ? codificarCursorConsulta(amarra, [ultimo.nome_produto, ultimo.local_nome, ultimo.produto_id, ultimo.local_id]) : null,
    has_more: temMais,
    total,
    limit: limite,
  };
};

// ─── relatório do estoque atual (D-PROD-386) ────────────────────────────────

/** Teto de produtos do relatório: acima disso o servidor recusa (422) em vez de cortar a lista em silêncio. */
export const LIMITE_RELATORIO_PRODUTOS = 5000;
/**
 * D-PROD-386 / D-PROD-388 — relatório "Estoque atual", impresso pelo "Imprimir" da aba Saldo COM OS FILTROS DA TABELA
 * (depósito, com/sem saldo e a busca). Cada produto (somando os depósitos do filtro) numa seção da sua CATEGORIA
 * PRINCIPAL, com a SUBCATEGORIA na linha: a categoria do produto que tem "categoria pai" no cadastro de Categorias é
 * a subcategoria, e o pai é a principal; sem pai, ela é a principal e a subcategoria fica vazia. Código, unidade de
 * estoque, saldo, custo médio e valor; subtotal por categoria, total geral e o cabeçalho da empresa. Mesma fonte e
 * mesma conta do Saldo (camadas `EstoqueLoteNota`; custo médio = valor ÷ saldo). Somente leitura.
 * @param {any} contexto
 * @param {{ empresa_id?: string, local_estoque_id?: string, q?: string, somente_com_saldo?: boolean|string }} query
 */
export const relatorioEstoqueAtual = async (contexto, query = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const prisma = getPrismaClient();
  const empresaId = await exigirEmpresaDoTenant(prisma, cli, query.empresa_id);
  const somenteComSaldo = !(query.somente_com_saldo === false || query.somente_com_saldo === 'false');
  const q = buscaLiteral(query.q);
  const localId = query.local_estoque_id || null;

  const [empresa, linhas, deposito, paiDe] = await emTransacao(LEITURA, async (tx) => {
    const e = await tx.empresa.findFirst({
      where: { cliente_id: cli, id: empresaId },
      select: { nome: true, apelido: true, endereco: true, cidade: true, estado: true, logotipo_url: true },
    });
    const l = /** @type {any[]} */ (await tx.$queryRaw(Prisma.sql`
      SELECT c.produto_id, SUM(c.quantidade_disponivel) AS quantidade, SUM(c.quantidade_disponivel * c.custo_unitario) AS valor,
             p.numero_produto, p.codigo_interno, p.nome_produto, p.categoria, p.unidade_principal_estoque
        FROM "EstoqueLoteNota" c
        JOIN "Produto" p ON p.cliente_id = ${cli} AND p.id = c.produto_id
        JOIN "LocalEstoque" l ON l.cliente_id = ${cli} AND l.id = c.local_estoque_id
       WHERE c.cliente_id = ${cli} AND c.empresa_id = ${empresaId} AND c.status IN ('Disponivel', 'Esgotado')
         ${localId ? Prisma.sql`AND c.local_estoque_id = ${localId}` : Prisma.empty}
         ${q ? Prisma.sql`AND (p.nome_produto ILIKE ${`%${q}%`} OR p.codigo_interno ILIKE ${`%${q}%`} OR l.nome ILIKE ${`%${q}%`})` : Prisma.empty}
       GROUP BY c.produto_id, p.numero_produto, p.codigo_interno, p.nome_produto, p.categoria, p.unidade_principal_estoque
       ${somenteComSaldo ? Prisma.sql`HAVING SUM(c.quantidade_disponivel) > 0` : Prisma.empty}
       ORDER BY p.nome_produto, c.produto_id
       LIMIT ${LIMITE_RELATORIO_PRODUTOS + 1}`));
    const d = localId ? await tx.localEstoque.findFirst({ where: { cliente_id: cli, id: localId }, select: { nome: true } }) : null;
    return [e, l, d, await paisDasCategorias(tx, cli, l)];
  });
  const brutas = linhas;
  if (brutas.length > LIMITE_RELATORIO_PRODUTOS) {
    throw invalido(`o relatório passa de ${LIMITE_RELATORIO_PRODUTOS} produtos`, { field: 'empresa_id', reason: 'relatorio_grande_demais' });
  }
  /** @type {Map<string, { categoria: string, itens: any[], valor: any }>} */
  const grupos = new Map();
  let total = dec(0);
  for (const r of brutas) {
    const quantidade = dec(r.quantidade ?? 0);
    const valor = dec(r.valor ?? 0);
    const { categoria, subcategoria } = principalESub(r.categoria, paiDe);
    if (!grupos.has(categoria)) grupos.set(categoria, { categoria, itens: [], valor: dec(0) });
    const g = /** @type {{ categoria: string, itens: any[], valor: any }} */ (grupos.get(categoria));
    g.itens.push({
      produto_id: r.produto_id,
      subcategoria,
      codigo: r.numero_produto ?? r.codigo_interno ?? null,
      nome: r.nome_produto,
      unidade: unidadeDeEstoque(r.unidade_principal_estoque),
      saldo: quantidade.toFixed(CASAS_QUANTIDADE),
      custo_medio: quantidade.gt(0) ? valor.div(quantidade).toFixed(CASAS_CUSTO) : null,
      valor: valor.toFixed(CASAS_CUSTO),
    });
    g.valor = g.valor.plus(valor);
    total = total.plus(valor);
  }
  // Categorias em ordem alfabética, "Sem categoria" por último; dentro, por subcategoria e nome.
  const ordem = (/** @type {string} */ x, /** @type {string} */ y) => x.localeCompare(y, 'pt-BR');
  const categorias = [...grupos.values()]
    .sort((a, b) => Number(a.categoria === SEM_CATEGORIA) - Number(b.categoria === SEM_CATEGORIA) || ordem(a.categoria, b.categoria))
    .map((g) => ({
      categoria: g.categoria,
      produtos: g.itens.length,
      valor: g.valor.toFixed(CASAS_CUSTO),
      itens: g.itens.sort((a, b) => ordem(a.subcategoria ?? '', b.subcategoria ?? '') || ordem(a.nome, b.nome)),
    }));
  return {
    empresa: {
      nome: empresa?.nome ?? null,
      apelido: empresa?.apelido ?? null,
      endereco: empresa?.endereco ?? null,
      cidade: empresa?.cidade ?? null,
      estado: empresa?.estado ?? null,
      logotipo_url: empresa?.logotipo_url ?? null,
    },
    gerado_em: new Date().toISOString(),
    filtros: { deposito: deposito?.nome ?? null, busca: q ? String(query.q).trim() : null, somente_com_saldo: somenteComSaldo },
    categorias,
    total: { categorias: categorias.length, produtos: brutas.length, valor: total.toFixed(CASAS_CUSTO) },
  };
};

// ─── lotes disponíveis (D-PROD-282) ─────────────────────────────────────────

/** D-PROD-282: aviso "vence em até N dias" na tela (a regra é só de exibição). */
export const DIAS_AVISO_VENCIMENTO = 30;

/**
 * D-PROD-282 — lotes (camadas Disponivel com saldo) de um produto num depósito, JÁ NA ORDEM FEFO (a sugestão da
 * saída): validade, saldo, custo da camada (o custo da nota, no produto com lote), vencido e dias até vencer, pelo dia
 * de hoje da fazenda. Somente leitura; tenant de `auth_context`; produto e depósito de outro tenant = 404.
 * @param {{ auth: any }} contexto
 * @param {{ empresa_id?: string, produto_id?: string, local_estoque_id?: string }} query
 */
export const lotesDisponiveis = async (contexto, query = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const prisma = getPrismaClient();
  const empresaId = await exigirEmpresaDoTenant(prisma, cli, query.empresa_id);
  return emTransacao(LEITURA, async (tx) => {
    const produto = await tx.produto.findFirst({
      where: { cliente_id: cli, empresa_id: empresaId, id: String(query.produto_id ?? '') },
      select: { id: true, nome_produto: true, unidade_principal_estoque: true, controla_lote: true, controla_validade: true },
    });
    if (!produto) throw new AppError('PRODUTO_NOT_FOUND', 'produto não encontrado nesta fazenda');
    const local = await tx.localEstoque.findFirst({ where: { cliente_id: cli, id: String(query.local_estoque_id ?? '') }, select: { id: true, nome: true } });
    if (!local) throw new AppError('ESTOQUE_LOCAL_INVALIDO', 'local de estoque não encontrado', { details: { field: 'local_estoque_id', reason: 'local_inexistente' } });
    const { hoje } = await hojeDaEmpresa(tx, cli, empresaId);
    const camadas = ordenarFefo(await lotesFifo(tx, cli, empresaId, produto.id, local.id));
    const diaMs = 24 * 60 * 60 * 1000;
    const hojeMs = new Date(`${hoje}T00:00:00.000Z`).getTime();
    return {
      produto_id: produto.id,
      local_estoque_id: local.id,
      unidade: unidadeDeEstoque(produto.unidade_principal_estoque),
      controla_lote: produto.controla_lote,
      controla_validade: produto.controla_validade,
      hoje,
      dias_aviso: DIAS_AVISO_VENCIMENTO,
      lotes: camadas.map((l) => {
        const validade = l.data_validade ? l.data_validade.toISOString().slice(0, 10) : null;
        return {
          id: l.id,
          lote_fabricante: l.lote_fabricante ?? null,
          data_validade: validade,
          data_documento: dia(l.data_documento),
          quantidade_disponivel: dec(l.quantidade_disponivel).toFixed(CASAS_QUANTIDADE),
          custo_unitario: dec(l.custo_unitario).toFixed(CASAS_CUSTO),
          vencido: loteVencido(l.data_validade, hoje),
          vence_em_dias: l.data_validade ? Math.round((l.data_validade.getTime() - hojeMs) / diaMs) : null,
        };
      }),
    };
  });
};

// ─── movimentos (E2, P1-04) ─────────────────────────────────────────────────

/**
 * D-PROD-273 (fatia 2, "o excluído some das telas") — o PAR EXCLUÍDO: o movimento original 'Estornada' e o estorno
 * dele (`tipo_detalhado` 'estorno_*' com `movimento_pai_id` = o original), no mesmo tenant, empresa e produto. Os
 * dois saem do kardex por padrão e continuam no banco (auditoria); `incluir_excluidos` os traz de volta marcados
 * (`excluido: true`). Só o par COMPLETO conta: 'Estornada' sem estorno e estorno sem pai 'Estornada' aparecem
 * normalmente; movimento ativo nunca some. A transferência excluída são dois pares (S ↔ E_o, R ↔ E_d): a saída S
 * guarda R em `movimento_filho_id` (há uma coluna de filho só), por isso o par é achado sempre pelo lado do estorno
 * (`movimento_pai_id` → a chave do original), nunca pelo filho. CTE materializada uma vez por consulta (os estornos da
 * empresa, ou do produto filtrado, e o original pela chave) e usada como conjunto hash (`NOT IN`; ids nunca nulos).
 * @param {string} cli @param {string} empresaId @param {string|null} [produtoId]
 */
const paresExcluidosCte = (cli, empresaId, produtoId = null) => Prisma.sql`WITH pares AS MATERIALIZED (
    SELECT o.id AS o_id, e.id AS e_id
      FROM "MovimentacaoEstoque" e
      JOIN "MovimentacaoEstoque" o
        ON o.cliente_id = e.cliente_id AND o.id = e.movimento_pai_id AND o.status = 'Estornada'
       AND o.empresa_id = e.empresa_id AND o.produto_id = e.produto_id
     WHERE e.cliente_id = ${cli} AND e.empresa_id = ${empresaId}
       ${produtoId ? Prisma.sql`AND e.produto_id = ${produtoId}` : Prisma.empty}
       AND left(COALESCE(e.tipo_detalhado, ''), 8) = 'estorno_')`;
/** Ids do par excluído (os dois lados), sobre a CTE `pares`. */
const IDS_EXCLUIDOS = Prisma.sql`(SELECT o_id FROM pares UNION ALL SELECT e_id FROM pares)`;
/** D-PROD-581 — só o lado que desfaz o saldo (o 'estorno_*'), que a tela nunca mostra. */
const IDS_ESTORNOS_DA_EXCLUSAO = Prisma.sql`(SELECT e_id FROM pares)`;

/** Número do motor (numérico) para a ordem canônica; legado não numérico desempata por `createdAt`, `id`. */
const NUMERO_CANONICO = /^\d{1,18}$/;
const chaveDeOrdem = (numero, criado, id) => ({
  n: typeof numero === 'string' && NUMERO_CANONICO.test(numero) ? BigInt(numero) : null,
  t: criado instanceof Date ? criado.getTime() : new Date(criado ?? 0).getTime(),
  id: String(id),
});
/** `a` foi lançado antes de `b` (D-PROD-273 §1.3: `numero_movimentacao` numérico; empate/legado por `createdAt`, `id`). */
const lancadoAntes = (a, b) => {
  if (a.n !== null && b.n !== null && a.n !== b.n) return a.n < b.n;
  if (a.t !== b.t) return a.t < b.t;
  return a.id < b.id;
};
/** Depósito cujo saldo o movimento gravou (`saldo_antes/depois` do motor): Entrada → destino; Saída → origem. */
const depositoDoSaldo = (tipo, origem, destino) => (tipo === 'Entrada' ? destino ?? null : tipo === 'Saída' ? origem ?? null : null);
/** Efeito do movimento no saldo do depósito: Entrada +q, Saída −q (outro tipo: sem efeito conhecido). */
const efeitoNoSaldo = (tipo, quantidade) => (tipo === 'Entrada' ? dec(quantidade ?? 0) : tipo === 'Saída' ? dec(quantidade ?? 0).neg() : null);

/**
 * D-PROD-273 (fatia 2) — saldo EXIBIDO sem os excluídos. O kardex mostra o `saldo_antes/depois` gravado pelo motor;
 * escondido o par, o saldo de um movimento lançado ENTRE o original e o estorno ainda conteria o original. O saldo de
 * cada movimento ativo passa a ser o gravado menos o efeito dos movimentos excluídos do MESMO produto e depósito
 * lançados antes dele (ordem canônica): um par inteiro antes soma zero (o estorno anula o original). Vale com o
 * filtro ligado ou não (o saldo de um movimento ativo não muda ao mostrar os excluídos) e no detalhe; o movimento
 * excluído, quando mostrado, fica com o saldo gravado. D-PROD-273 (fatia 4): o par excluído COM recálculo (marca
 * `exclusao_recalculo:<original>`) fica fora do ajuste — o recálculo já regravou os saldos sem ele. Nada é gravado. Uma leitura dos pares dos produtos da página
 * (índice `cliente_id, produto_id`).
 * @param {any} tx @param {string} cli @param {string} empresaId
 * @param {any[]} linhas movimentos com `excluido`, `produto_id`, `tipo_movimentacao`, locais, `numero_movimentacao`, `createdAt`, `id`
 * @returns {Promise<Map<string, any>>} id → ajuste em Decimal (só os ≠ 0)
 */
const ajustesDeSaldoSemExcluidos = async (tx, cli, empresaId, linhas) => {
  const ativos = linhas.filter((m) => !m.excluido && depositoDoSaldo(m.tipo_movimentacao, m.local_estoque_origem, m.local_estoque_destino));
  /** @type {Map<string, any>} */
  const ajustes = new Map();
  if (!ativos.length) return ajustes;
  const produtos = [...new Set(ativos.map((m) => m.produto_id))];
  const pares = /** @type {any[]} */ (await tx.$queryRaw(Prisma.sql`
    SELECT e.produto_id,
           e.id AS e_id, e.numero_movimentacao AS e_numero, e."createdAt" AS e_criado, e.tipo_movimentacao AS e_tipo,
           e.local_estoque_origem AS e_origem, e.local_estoque_destino AS e_destino, e.quantidade AS e_qtd,
           o.id AS o_id, o.numero_movimentacao AS o_numero, o."createdAt" AS o_criado, o.tipo_movimentacao AS o_tipo,
           o.local_estoque_origem AS o_origem, o.local_estoque_destino AS o_destino, o.quantidade AS o_qtd
      FROM "MovimentacaoEstoque" e
      JOIN "MovimentacaoEstoque" o
        ON o.cliente_id = e.cliente_id AND o.id = e.movimento_pai_id AND o.status = 'Estornada'
       AND o.empresa_id = e.empresa_id AND o.produto_id = e.produto_id
     WHERE e.cliente_id = ${cli} AND e.empresa_id = ${empresaId} AND e.produto_id IN (${Prisma.join(produtos)})
       AND left(COALESCE(e.tipo_detalhado, ''), 8) = 'estorno_'
       -- D-PROD-273 (fatia 4): o par excluído COM recálculo não desconta nada — os saldos depois dele já foram regravados sem ele.
       AND COALESCE(o.movimentacao_grupo_id, '') <> ${MARCA_EXCLUSAO_RECALCULO} || o.id`));
  if (!pares.length) return ajustes;
  // Os excluídos por produto × depósito (o original uma vez só, mesmo com dois estornos).
  const vistos = new Set();
  /** @type {Map<string, any[]>} */
  const porPoco = new Map();
  for (const p of pares) {
    for (const lado of ['o', 'e']) {
      const id = p[`${lado}_id`];
      if (vistos.has(id)) continue;
      vistos.add(id);
      const deposito = depositoDoSaldo(p[`${lado}_tipo`], p[`${lado}_origem`], p[`${lado}_destino`]);
      const efeito = efeitoNoSaldo(p[`${lado}_tipo`], p[`${lado}_qtd`]);
      if (!deposito || !efeito) continue;
      const chave = `${p.produto_id}\u0000${deposito}`;
      if (!porPoco.has(chave)) porPoco.set(chave, []);
      porPoco.get(chave)?.push({ efeito, ordem: chaveDeOrdem(p[`${lado}_numero`], p[`${lado}_criado`], id) });
    }
  }
  for (const m of ativos) {
    const doPoco = porPoco.get(`${m.produto_id}\u0000${depositoDoSaldo(m.tipo_movimentacao, m.local_estoque_origem, m.local_estoque_destino)}`);
    if (!doPoco) continue;
    const ordem = chaveDeOrdem(m.numero_movimentacao, m.createdAt, m.id);
    const ajuste = doPoco.reduce((total, x) => (lancadoAntes(x.ordem, ordem) ? total.plus(x.efeito) : total), dec(0));
    if (!ajuste.isZero()) ajustes.set(m.id, ajuste);
  }
  return ajustes;
};

/** Saldo gravado menos o ajuste (nulo continua nulo). */
const semAjuste = (valor, ajuste) => (valor === null || valor === undefined || !ajuste ? valor : dec(valor).minus(ajuste));

const comoMovimentoResumo = (m, ajuste = null) => ({
  id: m.id,
  numero: m.numero_movimentacao,
  data: dia(m.data_movimentacao),
  tipo: m.tipo_movimentacao,
  tipo_detalhado: m.tipo_detalhado ?? null,
  origem_sistema: m.origem_sistema,
  status: m.status,
  estorno: typeof m.tipo_detalhado === 'string' && m.tipo_detalhado.startsWith('estorno'),
  excluido: m.excluido === true,
  produto_id: m.produto_id,
  produto_nome: m.produto_nome ?? null,
  produto_codigo: m.produto_codigo ?? null,
  // D-PROD-390: a categoria (como o nome e o código) é a do CADASTRO de hoje; o movimento guarda só a cópia do dia.
  produto_categoria: m.produto_categoria ?? null,
  quantidade: texto(m.quantidade, CASAS_QUANTIDADE),
  unidade: m.unidade_medida,
  valor_unitario: textoOuNulo(m.valor_unitario, CASAS_CUSTO),
  valor_total: textoOuNulo(m.valor_total, CASAS_CUSTO),
  local_origem_id: m.local_estoque_origem ?? null,
  local_origem: m.local_origem ?? null,
  local_destino_id: m.local_estoque_destino ?? null,
  local_destino: m.local_destino ?? null,
  saldo_antes: textoOuNulo(semAjuste(m.saldo_antes, ajuste), CASAS_QUANTIDADE),
  saldo_depois: textoOuNulo(semAjuste(m.saldo_depois, ajuste), CASAS_QUANTIDADE),
  movimento_pai_id: m.movimento_pai_id ?? null,
  movimento_filho_id: m.movimento_filho_id ?? null,
  // D-PROD-382: o documento de origem (entrada, saída ou ajuste do estoque), para as ações da linha.
  lancamento_origem_id: m.lancamento_origem_id ?? null,
  // D-PROD-550: a unidade de estoque e o lote do CADASTRO de hoje (a edição da transferência abre com eles; nulo no detalhe).
  produto_unidade_estoque: m.produto_unidade_estoque ? unidadeDeEstoque(m.produto_unidade_estoque) : null,
  produto_controla_lote: typeof m.produto_controla_lote === 'boolean' ? m.produto_controla_lote : null,
  // D-PROD-313: a unidade em que a quantidade foi digitada (D-PROD-310), a quantidade digitada e o fator; nulas = sem conversão.
  ...unidadePublica(m),
  // O que a edição da transferência precisa e o movimento da lista não traz (`dadosDaEdicaoDeTransferencia`); só nela.
  ...(m.edicao ?? {}),
});

/**
 * Colunas lidas na listagem (nada de JSON de camadas nem observações); `createdAt` só para a ordem canônica.
 * D-PROD-390: nome, código e categoria do produto vêm do CADASTRO atual (`p`, ver `JUNCAO_PRODUTO`); a cópia gravada
 * no movimento só vale se o produto não existir mais. Quantidade, unidade e valores continuam os do lançamento.
 */
const COLUNAS_RESUMO = Prisma.sql`m.id, m.numero_movimentacao, m.data_movimentacao, m.tipo_movimentacao, m.tipo_detalhado, m.origem_sistema,
  m.status, m.produto_id, COALESCE(p.nome_produto, m.produto_nome) AS produto_nome,
  COALESCE(NULLIF(p.codigo_interno, ''), NULLIF(p.codigo_barras, ''), m.produto_codigo) AS produto_codigo,
  COALESCE(p.categoria, m.produto_categoria) AS produto_categoria, m.quantidade, m.unidade_medida, m.valor_unitario, m.valor_total,
  m.local_estoque_origem, m.local_origem, m.local_estoque_destino, m.local_destino, m.saldo_antes, m.saldo_depois,
  m.movimento_pai_id, m.movimento_filho_id, m.lancamento_origem_id, m.unidade_lancamento, m.quantidade_lancamento, m.fator_lancamento, m."createdAt",
  p.unidade_principal_estoque AS produto_unidade_estoque, p.controla_lote AS produto_controla_lote`;

/** D-PROD-390: o produto do movimento, pelo cadastro de hoje (mesmo tenant). */
const JUNCAO_PRODUTO = Prisma.sql`LEFT JOIN "Produto" p ON p.cliente_id = m.cliente_id AND p.id = m.produto_id`;

/**
 * O depósito do movimento, como o produto, aparece com o nome do CADASTRO de hoje (o Saldo já mostra assim); o nome
 * gravado no movimento só vale se o depósito não existir mais. Só as linhas da página, por id.
 * @param {any} tx @param {string} cli @param {any[]} linhas
 */
const comNomeAtualDoDeposito = async (tx, cli, linhas) => {
  const ids = [...new Set(linhas.flatMap((l) => [l.local_estoque_origem, l.local_estoque_destino]).filter(Boolean))];
  if (!ids.length) return linhas;
  const nomes = new Map((await tx.localEstoque.findMany({ where: { cliente_id: cli, id: { in: ids } }, select: { id: true, nome: true } })).map((/** @type {any} */ l) => [l.id, l.nome]));
  for (const l of linhas) {
    l.local_origem = nomes.get(l.local_estoque_origem) ?? l.local_origem;
    l.local_destino = nomes.get(l.local_estoque_destino) ?? l.local_destino;
  }
  return linhas;
};

/**
 * O que "Editar" e "Duplicar" uma transferência ativa precisam além da linha: a observação da pessoa, os lotes de onde
 * saiu (perna de saída; a de entrada aponta para ela em `movimento_pai_id`) e as unidades do cadastro de hoje. Lido só
 * para as transferências da página, por id. Põe em `edicao` de cada linha.
 * @param {any} tx @param {string} cli @param {any[]} linhas
 */
const dadosDaEdicaoDeTransferencia = async (tx, cli, linhas) => {
  const pares = linhas
    .filter((l) => l.status === 'Ativa' && (l.tipo_detalhado === 'transferencia_enviada' || (l.tipo_detalhado === 'transferencia_recebida' && l.movimento_pai_id)))
    .map((l) => ({ linha: l, saidaId: l.tipo_detalhado === 'transferencia_enviada' ? l.id : l.movimento_pai_id }));
  if (!pares.length) return;
  const saidas = new Map((await tx.movimentacaoEstoque.findMany({
    where: { cliente_id: cli, id: { in: [...new Set(pares.map((p) => p.saidaId))] } },
    select: { id: true, produto_id: true, observacoes: true, lotes_consumidos: true },
  })).map((/** @type {any} */ s) => [s.id, s]));
  const produtos = new Map((await tx.produto.findMany({
    where: { cliente_id: cli, id: { in: [...new Set([...saidas.values()].map((s) => s.produto_id).filter(Boolean))] } },
    select: { id: true, controla_lote: true, peso_por_saco_kg: true, unidade_principal_estoque: true, unidadesConversao: SELECT_CONVERSOES },
  })).map((/** @type {any} */ p) => [p.id, p]));
  const fatiasDe = (/** @type {any} */ s) => (produtos.get(s.produto_id)?.controla_lote === true && Array.isArray(s.lotes_consumidos) ? s.lotes_consumidos : []).filter((/** @type {any} */ f) => typeof f?.lote_id === 'string');
  const loteIds = [...new Set([...saidas.values()].flatMap((s) => fatiasDe(s).map((/** @type {any} */ f) => f.lote_id)))];
  const camadas = new Map((loteIds.length
    ? await tx.estoqueLoteNota.findMany({ where: { cliente_id: cli, id: { in: loteIds } }, select: { id: true, lote_fabricante: true, data_validade: true } })
    : []).map((/** @type {any} */ c) => [c.id, c]));
  for (const { linha, saidaId } of pares) {
    const s = saidas.get(saidaId);
    if (!s) continue;
    linha.edicao = {
      observacao: observacaoDoUsuario(s.observacoes),
      lotes: fatiasDe(s).map((/** @type {any} */ f) => ({
        lote_id: f.lote_id, lote_fabricante: camadas.get(f.lote_id)?.lote_fabricante ?? null, data_validade: dia(camadas.get(f.lote_id)?.data_validade ?? null), quantidade: texto(f.quantidade, CASAS_QUANTIDADE),
      })),
      produto_unidades_conversao: listarConversoesPublicas(produtos.get(s.produto_id)).filter((/** @type {any} */ c) => c.ativa !== false),
      produto_peso_por_saco_kg: textoOuNulo(produtos.get(s.produto_id)?.peso_por_saco_kg, CASAS_QUANTIDADE),
    };
  }
};

/** Campos do parente no detalhe. */
const SELECT_RESUMO = Object.freeze({
  id: true, numero_movimentacao: true, data_movimentacao: true, tipo_movimentacao: true, tipo_detalhado: true, status: true,
  quantidade: true, unidade_medida: true,
});

/** Instante para comparar com a coluna `timestamp(3)` (sem fuso; o Prisma grava em UTC). @param {Date} d */
const comoTimestamp = (d) => Prisma.sql`${d.toISOString().slice(0, 23)}::timestamp`;

/** `incluir_excluidos` da querystring (boolean do schema; texto se chamado direto). */
const ehVerdade = (v) => v === true || v === 'true';

/**
 * @param {any} contexto
 * @param {{ empresa_id?: string, produto_id?: string, local_estoque_id?: string, origem_sistema?: string, tipo_movimentacao?: string,
 *   data_de?: string, data_ate?: string, q?: string, incluir_excluidos?: boolean|string, limit?: number|string, cursor?: string }} query
 */
export const movimentos = async (contexto, query = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const prisma = getPrismaClient();
  const empresaId = await exigirEmpresaDoTenant(prisma, cli, query.empresa_id);
  const limite = limiteDe(query.limit);
  const de = query.data_de || null;
  const ate = query.data_ate || null;
  exigirPeriodo(de, ate);
  if (query.origem_sistema && !ORIGEM_VALIDA.test(query.origem_sistema)) {
    throw invalido('origem_sistema desconhecida', { field: 'origem_sistema', reason: 'origem_desconhecida' });
  }
  const q = buscaLiteral(query.q);
  const incluirExcluidos = ehVerdade(query.incluir_excluidos);

  const amarra = ['movimentos', cli, empresaId, query.produto_id ?? null, query.local_estoque_id ?? null, query.origem_sistema ?? null,
    query.tipo_movimentacao ?? null, de, ate, q, limite, incluirExcluidos];
  const posicao = query.cursor ? decodificarCursorConsulta(query.cursor, amarra) : null;
  const cursorData = posicao && posicao.length === 2 && typeof posicao[0] === 'string' && typeof posicao[1] === 'string' ? new Date(posicao[0]) : null;
  if (posicao && (!cursorData || Number.isNaN(cursorData.getTime()))) {
    throw invalido('cursor inválido; recomece a consulta sem cursor', { field: 'cursor', reason: 'cursor_invalido' });
  }

  // Tenant e empresa primeiro (keyset `MovimentacaoEstoque_keyset_empresa_idx`, D-PROD-185).
  const filtros = [Prisma.sql`m.cliente_id = ${cli}`, Prisma.sql`m.empresa_id = ${empresaId}`];
  if (query.produto_id) filtros.push(Prisma.sql`m.produto_id = ${query.produto_id}`);
  if (query.local_estoque_id) filtros.push(Prisma.sql`(m.local_estoque_origem = ${query.local_estoque_id} OR m.local_estoque_destino = ${query.local_estoque_id})`);
  if (query.origem_sistema) filtros.push(Prisma.sql`m.origem_sistema = ${query.origem_sistema}`);
  if (query.tipo_movimentacao) filtros.push(Prisma.sql`m.tipo_movimentacao = ${query.tipo_movimentacao}`);
  if (de) filtros.push(Prisma.sql`m.data_movimentacao >= ${comoTimestamp(new Date(`${de}T00:00:00.000Z`))}`);
  if (ate) filtros.push(Prisma.sql`m.data_movimentacao < ${comoTimestamp(new Date(new Date(`${ate}T00:00:00.000Z`).getTime() + 24 * 60 * 60 * 1000))}`);
  if (q) {
    const padrao = `%${q}%`;
    filtros.push(Prisma.sql`(m.numero_movimentacao ILIKE ${padrao} OR m.produto_nome ILIKE ${padrao} OR p.nome_produto ILIKE ${padrao} OR m.numero_documento ILIKE ${padrao} OR m.motivo_movimentacao ILIKE ${padrao})`);
  }
  // D-PROD-581: o registro interno que desfaz o saldo (o lado 'estorno_*' do par) nunca aparece, nem com
  // "Mostrar excluídos": ali só volta o movimento excluído, marcado "Excluído".
  filtros.push(incluirExcluidos ? Prisma.sql`m.id NOT IN ${IDS_ESTORNOS_DA_EXCLUSAO}` : Prisma.sql`m.id NOT IN ${IDS_EXCLUIDOS}`);
  const where = Prisma.join(filtros, ' AND ');
  const depoisDoCursor = cursorData
    ? Prisma.sql`AND (m.data_movimentacao, m.id) < (${comoTimestamp(cursorData)}, ${/** @type {string} */ (posicao?.[1])})`
    : Prisma.empty;

  const pares = paresExcluidosCte(cli, empresaId, query.produto_id || null);
  const [contagem, registros, ajustes] = await emTransacao(LEITURA, async (tx) => {
    const c = await tx.$queryRaw(Prisma.sql`${pares} SELECT COUNT(*)::int AS total FROM "MovimentacaoEstoque" m ${JUNCAO_PRODUTO} WHERE ${where}`);
    const r = /** @type {any[]} */ (await tx.$queryRaw(Prisma.sql`${pares}
      SELECT ${COLUNAS_RESUMO}, ${incluirExcluidos ? Prisma.sql`(m.id IN ${IDS_EXCLUIDOS})` : Prisma.sql`false`} AS excluido
        FROM "MovimentacaoEstoque" m ${JUNCAO_PRODUTO}
       WHERE ${where} ${depoisDoCursor}
       ORDER BY m.data_movimentacao DESC, m.id DESC
       LIMIT ${limite + 1}`));
    const pagina = r.length > limite ? r.slice(0, limite) : r;
    await comNomeAtualDoDeposito(tx, cli, pagina);
    await dadosDaEdicaoDeTransferencia(tx, cli, pagina);
    return [c, r, await ajustesDeSaldoSemExcluidos(tx, cli, empresaId, pagina)];
  });
  const total = Number(/** @type {any[]} */ (contagem)[0]?.total ?? 0);
  const temMais = registros.length > limite;
  const pagina = temMais ? registros.slice(0, limite) : registros;
  const ultimo = pagina[pagina.length - 1];
  return {
    items: pagina.map((m) => comoMovimentoResumo(m, ajustes.get(m.id) ?? null)),
    next_cursor: temMais && ultimo ? codificarCursorConsulta(amarra, [instante(ultimo.data_movimentacao), ultimo.id]) : null,
    has_more: temMais,
    total,
    limit: limite,
  };
};

// ─── movimentos por DOCUMENTO (D-PROD-418) ──────────────────────────────────

/**
 * A chave do documento de cada movimento: a entrada, a saída manual e o ajuste do estoque pelo id do documento
 * (`lancamento_origem_id`, gravado pelo motor); a transferência pela perna de saída (a de entrada aponta para ela em
 * `movimento_pai_id`); o resto (atividade, cocho, financeiro, abastecimento…) é um documento por movimento.
 */
const ORIGENS_DOCUMENTO = Object.keys(TIPO_DOCUMENTO_POR_ORIGEM);
/** @param {string} tipo 'entrada' | 'saida' | 'ajuste' */
const origemDoTipo = (tipo) => /** @type {string} */ (ORIGENS_DOCUMENTO.find((o) => /** @type {any} */ (TIPO_DOCUMENTO_POR_ORIGEM)[o] === tipo));
const CHAVE_DOCUMENTO = Prisma.sql`CASE
    WHEN m.origem_sistema IN (${Prisma.join(ORIGENS_DOCUMENTO)}) AND m.lancamento_origem_id IS NOT NULL
      THEN m.origem_sistema || ':' || m.lancamento_origem_id
    -- D-PROD-675 (J9): a compra/venda da Central (os movimentos de efeito, não os estornos) é um documento só por lançamento.
    WHEN m.origem_sistema = ${ORIGEM_FINANCEIRO} AND m.tipo_detalhado IN ('compra_financeiro', 'venda_financeiro') AND m.lancamento_origem_id IS NOT NULL
      THEN 'fin:' || m.lancamento_origem_id
    -- D-PROD-421: a transferência de vários produtos (o grupo em lancamento_origem_id) é um documento só.
    WHEN m.tipo_detalhado IN ('transferencia_enviada', 'transferencia_recebida') AND m.lancamento_origem_id IS NOT NULL THEN 'trf:' || m.lancamento_origem_id
    WHEN m.tipo_detalhado = 'transferencia_enviada' THEN 'trf:' || m.id
    WHEN m.tipo_detalhado = 'transferencia_recebida' AND m.movimento_pai_id IS NOT NULL THEN 'trf:' || m.movimento_pai_id
    ELSE 'mov:' || m.id
  END`;

/** @param {string} chave */
const tipoDoDocumento = (chave) => {
  if (chave.startsWith('trf:')) return 'transferencia';
  if (chave.startsWith('fin:')) return 'financeiro'; // D-PROD-675 (J9)
  const origem = chave.slice(0, chave.indexOf(':'));
  return /** @type {Record<string, string>} */ (TIPO_DOCUMENTO_POR_ORIGEM)[origem] ?? 'outro';
};

/**
 * D-PROD-418 — Movimentos agrupados por DOCUMENTO (uma linha por entrada, saída, ajuste ou transferência, com os
 * produtos dentro). Os mesmos filtros e a mesma regra dos excluídos de `movimentos`; um documento entra se ALGUM
 * movimento dele passa nos filtros, e vem com TODOS os produtos dele. A transferência mostra só a perna de saída (o
 * produto que foi), com a origem e o destino. Ordem: data mais recente primeiro; keyset (data, chave). Só leitura.
 * @param {any} contexto
 * @param {{ empresa_id?: string, produto_id?: string, local_estoque_id?: string, origem_sistema?: string, tipo_movimentacao?: string,
 *   data_de?: string, data_ate?: string, q?: string, incluir_excluidos?: boolean|string, limit?: number|string, cursor?: string }} query
 */
export const documentos = async (contexto, query = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const prisma = getPrismaClient();
  const empresaId = await exigirEmpresaDoTenant(prisma, cli, query.empresa_id);
  const limite = limiteDe(query.limit);
  const de = query.data_de || null;
  const ate = query.data_ate || null;
  exigirPeriodo(de, ate);
  if (query.origem_sistema && !ORIGEM_VALIDA.test(query.origem_sistema)) {
    throw invalido('origem_sistema desconhecida', { field: 'origem_sistema', reason: 'origem_desconhecida' });
  }
  const q = buscaLiteral(query.q);
  const incluirExcluidos = ehVerdade(query.incluir_excluidos);
  const amarra = ['documentos', cli, empresaId, query.produto_id ?? null, query.local_estoque_id ?? null, query.origem_sistema ?? null,
    query.tipo_movimentacao ?? null, de, ate, q, limite, incluirExcluidos];
  const posicao = query.cursor ? decodificarCursorConsulta(query.cursor, amarra) : null;
  const cursorData = posicao && posicao.length === 2 && typeof posicao[0] === 'string' && typeof posicao[1] === 'string' ? new Date(posicao[0]) : null;
  if (posicao && (!cursorData || Number.isNaN(cursorData.getTime()))) {
    throw invalido('cursor inválido; recomece a consulta sem cursor', { field: 'cursor', reason: 'cursor_invalido' });
  }

  // Filtros de cada movimento (o documento passa se algum movimento dele passar).
  const filtros = [];
  if (query.produto_id) filtros.push(Prisma.sql`m.produto_id = ${query.produto_id}`);
  if (query.local_estoque_id) filtros.push(Prisma.sql`(m.local_estoque_origem = ${query.local_estoque_id} OR m.local_estoque_destino = ${query.local_estoque_id})`);
  if (query.origem_sistema) filtros.push(Prisma.sql`m.origem_sistema = ${query.origem_sistema}`);
  if (query.tipo_movimentacao) filtros.push(Prisma.sql`m.tipo_movimentacao = ${query.tipo_movimentacao}`);
  if (de) filtros.push(Prisma.sql`m.data_movimentacao >= ${comoTimestamp(new Date(`${de}T00:00:00.000Z`))}`);
  if (ate) filtros.push(Prisma.sql`m.data_movimentacao < ${comoTimestamp(new Date(new Date(`${ate}T00:00:00.000Z`).getTime() + 24 * 60 * 60 * 1000))}`);
  if (q) {
    const padrao = `%${q}%`;
    filtros.push(Prisma.sql`(m.numero_movimentacao ILIKE ${padrao} OR m.produto_nome ILIKE ${padrao} OR p.nome_produto ILIKE ${padrao} OR m.numero_documento ILIKE ${padrao} OR m.motivo_movimentacao ILIKE ${padrao})`);
  }
  const passa = filtros.length ? Prisma.join(filtros, ' AND ') : Prisma.sql`TRUE`;
  const semExcluidos = incluirExcluidos ? Prisma.sql`AND m.id NOT IN ${IDS_ESTORNOS_DA_EXCLUSAO}` : Prisma.sql`AND m.id NOT IN ${IDS_EXCLUIDOS}`; // D-PROD-581
  const pares = paresExcluidosCte(cli, empresaId, null);
  const base = Prisma.sql`base AS (
      SELECT m.id, m.data_movimentacao, ${CHAVE_DOCUMENTO} AS chave, (${passa}) AS passa, ${incluirExcluidos ? Prisma.sql`(m.id NOT IN ${IDS_EXCLUIDOS})` : Prisma.sql`true`} AS vale
        FROM "MovimentacaoEstoque" m ${JUNCAO_PRODUTO}
       WHERE m.cliente_id = ${cli} AND m.empresa_id = ${empresaId} ${semExcluidos}),
    -- O documento que tem algum movimento valendo conta só por eles (os trocados na edição não dizem a data nem passam no filtro).
    docs AS (SELECT chave, COALESCE(MAX(data_movimentacao) FILTER (WHERE vale), MAX(data_movimentacao)) AS data FROM base
              GROUP BY chave HAVING COALESCE(bool_or(passa) FILTER (WHERE vale), bool_or(passa)))`;
  const depoisDoCursor = cursorData
    ? Prisma.sql`WHERE (d.data, d.chave) < (${comoTimestamp(cursorData)}, ${/** @type {string} */ (posicao?.[1])})`
    : Prisma.empty;

  const [contagem, pagina, linhas] = await emTransacao(LEITURA, async (tx) => {
    const c = await tx.$queryRaw(Prisma.sql`${pares}, ${base} SELECT COUNT(*)::int AS total FROM docs`);
    const d = /** @type {any[]} */ (await tx.$queryRaw(Prisma.sql`${pares}, ${base}
      SELECT d.chave, d.data FROM docs d ${depoisDoCursor} ORDER BY d.data DESC, d.chave DESC LIMIT ${limite + 1}`));
    const chaves = d.slice(0, limite).map((x) => x.chave);
    const l = chaves.length
      ? /** @type {any[]} */ (await tx.$queryRaw(Prisma.sql`${pares}
        SELECT ${COLUNAS_RESUMO}, m.motivo_movimentacao, ${CHAVE_DOCUMENTO} AS chave,
               ${incluirExcluidos ? Prisma.sql`(m.id IN ${IDS_EXCLUIDOS})` : Prisma.sql`false`} AS excluido,
               COALESCE(ee.numero, se.numero, ae.numero, ofi.numero) AS documento_numero,
               ${incluirExcluidos ? Prisma.sql`(SELECT e.numero_movimentacao FROM "MovimentacaoEstoque" e WHERE e.cliente_id = m.cliente_id AND e.id = m.movimento_filho_id)` : Prisma.sql`NULL`} AS estorno_numero
          FROM "MovimentacaoEstoque" m ${JUNCAO_PRODUTO}
          LEFT JOIN "EntradaEstoque" ee ON m.origem_sistema = ${origemDoTipo('entrada')} AND ee.cliente_id = m.cliente_id AND ee.id = m.lancamento_origem_id
          LEFT JOIN "SaidaEstoque" se ON m.origem_sistema = ${origemDoTipo('saida')} AND se.cliente_id = m.cliente_id AND se.id = m.lancamento_origem_id
          LEFT JOIN "AjusteEstoque" ae ON m.origem_sistema = ${origemDoTipo('ajuste')} AND ae.cliente_id = m.cliente_id AND ae.id = m.lancamento_origem_id
          LEFT JOIN "OperacaoFinanceira" ofi ON m.origem_sistema = ${ORIGEM_FINANCEIRO} AND m.tipo_detalhado IN ('compra_financeiro', 'venda_financeiro')
            AND ofi.cliente_id = m.cliente_id AND ofi.id = m.lancamento_origem_id
         WHERE m.cliente_id = ${cli} AND m.empresa_id = ${empresaId} ${semExcluidos}
           AND ${CHAVE_DOCUMENTO} IN (${Prisma.join(chaves)})
         ORDER BY m.numero_movimentacao::text, m.id`))
      : [];
    await comNomeAtualDoDeposito(tx, cli, l);
    await dadosDaEdicaoDeTransferencia(tx, cli, l);
    return [c, d, l];
  });

  const temMais = pagina.length > limite;
  const doPagina = temMais ? pagina.slice(0, limite) : pagina;
  /** @type {Map<string, any[]>} */
  const porChave = new Map();
  for (const l of linhas) porChave.set(l.chave, [...(porChave.get(l.chave) ?? []), l]);
  const items = doPagina.map((d) => comoDocumento(d.chave, porChave.get(d.chave) ?? []));
  const ultimo = doPagina[doPagina.length - 1];
  return {
    items,
    next_cursor: temMais && ultimo ? codificarCursorConsulta(amarra, [instante(ultimo.data), ultimo.chave]) : null,
    has_more: temMais,
    total: Number(/** @type {any[]} */ (contagem)[0]?.total ?? 0),
    limit: limite,
  };
};

/**
 * Os movimentos da última versão de um documento todo excluído: a edição estorna a versão antiga ANTES de lançar a nova,
 * então foi trocado o movimento cujo estorno tem número menor que o de outro movimento do documento.
 * @param {any[]} linhas
 */
const ultimaVersao = (linhas) => {
  const maior = Math.max(...linhas.map((l) => Number(l.numero_movimentacao)));
  const ultimas = linhas.filter((l) => l.estorno_numero == null || !(Number(l.estorno_numero) < maior));
  return ultimas.length ? ultimas : linhas;
};

/**
 * O documento (a linha de cima) e os produtos (a subtabela). Na transferência, os produtos são a perna de saída.
 * Com os excluídos à vista, o documento que ainda vale mostra e soma só o que vale: os movimentos trocados por uma edição
 * não são outro produto dele (na lista por produto eles aparecem, marcados). Todo excluído, mostra a última versão.
 * @param {string} chave @param {any[]} todas
 */
const comoDocumento = (chave, todas) => {
  const tipo = tipoDoDocumento(chave);
  const valendo = todas.filter((l) => l.excluido !== true);
  const linhas = valendo.length ? valendo : tipo === 'transferencia' ? todas : ultimaVersao(todas);
  const itens = (tipo === 'transferencia' ? linhas.filter((l) => l.tipo_detalhado !== 'transferencia_recebida') : linhas)
    .sort((a, b) => Number(a.numero_movimentacao) - Number(b.numero_movimentacao) || String(a.id).localeCompare(String(b.id)));
  const lista = itens.length ? itens : linhas;
  const primeiro = lista[0] ?? {};
  const recebida = linhas.find((l) => l.tipo_detalhado === 'transferencia_recebida');
  const valor = lista.reduce((t, l) => (l.valor_total === null || l.valor_total === undefined ? t : t.plus(dec(l.valor_total))), dec(0));
  const comValor = lista.some((l) => l.valor_total !== null && l.valor_total !== undefined);
  const resumo = comoMovimentoResumo(primeiro);
  return {
    // A transferência e o movimento avulso usam o id do movimento (as ações e o detalhe partem dele).
    // D-PROD-675: o lançamento da Central também (o detalhe do movimento; a tela não abre o lançamento por aqui).
    id: tipo === 'transferencia' || tipo === 'outro' || tipo === 'financeiro' ? String(primeiro.id) : chave,
    chave,
    tipo_documento: tipo,
    numero: primeiro.documento_numero ?? primeiro.numero_movimentacao,
    data: dia(primeiro.data_movimentacao),
    tipo: primeiro.tipo_movimentacao,
    tipo_detalhado: primeiro.tipo_detalhado ?? null,
    origem_sistema: primeiro.origem_sistema,
    status: lista.every((l) => l.status === 'Ativa') ? 'Ativa' : primeiro.status,
    estorno: lista.every((l) => typeof l.tipo_detalhado === 'string' && l.tipo_detalhado.startsWith('estorno')),
    excluido: lista.every((l) => l.excluido === true),
    motivo: primeiro.motivo_movimentacao ?? null,
    lancamento_origem_id: primeiro.lancamento_origem_id ?? null,
    // D-PROD-421: a transferência de vários produtos (as ações agem no grupo inteiro).
    ...(primeiro.edicao ? { observacao: primeiro.edicao.observacao } : {}),
    transferencia_grupo_id: tipo === 'transferencia' && primeiro.lancamento_origem_id ? String(primeiro.lancamento_origem_id) : null,
    movimento_id: String(primeiro.id ?? ''),
    local_origem_id: primeiro.local_estoque_origem ?? null,
    local_origem: primeiro.local_origem ?? null,
    local_destino_id: primeiro.local_estoque_destino ?? recebida?.local_estoque_destino ?? null,
    local_destino: primeiro.local_destino ?? recebida?.local_destino ?? null,
    // Um produto só: os dados dele no documento (a transferência abre a edição com eles).
    produto_id: resumo.produto_id,
    produto_nome: lista.length === 1 ? resumo.produto_nome : null,
    quantidade: lista.length === 1 ? resumo.quantidade : null,
    unidade: lista.length === 1 ? resumo.unidade : null,
    itens_quantidade: lista.length,
    valor_total: comValor ? valor.toFixed(CASAS_CUSTO) : null,
    itens: lista.map((l) => comoMovimentoResumo(l)),
  };
};

/** Documento de origem do movimento (para o link da tela), pela FK do documento ou pelo vínculo do motor. */
const documentoDeOrigem = async (tx, cli, m) => {
  const porMovimento = { OR: [{ movimentacao_estoque_id: m.id }, { movimentacao_estorno_id: m.id }] };
  if (m.origem_sistema === 'operacao_financeira') {
    const item = await tx.operacaoFinanceiraItem.findFirst({
      where: { cliente_id: cli, ...porMovimento },
      select: { operacao: { select: { id: true, numero: true, descricao: true, parceiro_nome: true } } },
    });
    return item ? { tipo: 'LANCAMENTO_FINANCEIRO', id: item.operacao.id, numero: item.operacao.numero, rotulo: `Lançamento nº ${item.operacao.numero}`, pagina: 'LancamentosFinanceiros' } : null;
  }
  if (m.origem_sistema === 'abastecimento_patrimonio') {
    // D-PROD-760: a saída antiga de um abastecimento corrigido leva ao registro como ele está hoje.
    const achado = await tx.abastecimentoBem.findFirst({ where: { cliente_id: cli, ...porMovimento }, select: { id: true, numero: true, versaoDe: { select: { id: true, numero: true } } } });
    const ab = achado?.versaoDe ?? achado;
    return ab ? { tipo: 'ABASTECIMENTO', id: ab.id, numero: ab.numero, rotulo: `Abastecimento nº ${ab.numero}`, pagina: 'Abastecimentos' } : null;
  }
  // D-PROD-259: a entrada manual (e o estorno dela), achada pela FK do item; a tela abre o detalhe dela na mesma tela
  // (sem página própria: a aba Entradas saiu). A origem não é citada aqui (P7: só o motor a conhece).
  const entrada = await tx.entradaEstoqueItem.findFirst({
    where: { cliente_id: cli, ...porMovimento },
    select: { entrada: { select: { id: true, numero: true, motivoCadastro: { select: { nome: true } } } } },
  });
  if (entrada?.entrada) {
    const e = entrada.entrada;
    return { tipo: 'ENTRADA_ESTOQUE', id: e.id, numero: e.numero, rotulo: `Entrada nº ${e.numero}${e.motivoCadastro?.nome ? ` — ${e.motivoCadastro.nome}` : ''}`, pagina: null };
  }
  // D-PROD-264: a saída manual (e o estorno dela), achada pela FK do item; a tela abre o detalhe dela na mesma tela.
  const saida = await tx.saidaEstoqueItem.findFirst({
    where: { cliente_id: cli, ...porMovimento },
    select: { saida: { select: { id: true, numero: true, motivo: { select: { nome: true } } } } },
  });
  // D-PROD-271: a linha substituída pela edição da saída é apagada (o evento guarda o snapshot); o movimento
  // antigo e o estorno dele ainda levam o id da saída em `lancamento_origem_id` (gravado pelo motor).
  const s = saida?.saida
    ?? (m.origem_sistema === ORIGEM_SAIDA_ESTOQUE && m.lancamento_origem_id
      ? await tx.saidaEstoque.findFirst({ where: { cliente_id: cli, id: m.lancamento_origem_id }, select: { id: true, numero: true, motivo: { select: { nome: true } } } })
      : null);
  if (s) return { tipo: 'SAIDA_ESTOQUE', id: s.id, numero: s.numero, rotulo: `Saída nº ${s.numero}${s.motivo?.nome ? ` — ${s.motivo.nome}` : ''}`, pagina: null };
  // D-PROD-272: o ajuste de inventário (sobra, falta e os estornos), achado pela FK do item.
  const ajuste = await tx.ajusteEstoqueItem.findFirst({ where: { cliente_id: cli, ...porMovimento }, select: { ajuste: { select: { id: true, numero: true } } } });
  if (ajuste?.ajuste) return { tipo: 'AJUSTE_ESTOQUE', id: ajuste.ajuste.id, numero: ajuste.ajuste.numero, rotulo: `Ajuste de inventário nº ${ajuste.ajuste.numero}`, pagina: null };
  return null;
};

const comoParente = (m) =>
  m ? { id: m.id, numero: m.numero_movimentacao, tipo: m.tipo_movimentacao, tipo_detalhado: m.tipo_detalhado ?? null, status: m.status, data: dia(m.data_movimentacao), quantidade: texto(m.quantidade, CASAS_QUANTIDADE), unidade: m.unidade_medida } : null;

/**
 * @param {any} contexto
 * @param {string} id
 * @param {{ empresa_id?: string }} query
 */
export const movimento = async (contexto, id, query = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  return emTransacao(LEITURA, async (tx) => {
    const empresaId = await exigirEmpresaDoTenant(tx, cli, query.empresa_id);
    const m = await tx.movimentacaoEstoque.findFirst({ where: { cliente_id: cli, empresa_id: empresaId, id } });
    if (!m) throw new AppError('MOVIMENTACAO_ESTOQUE_NOT_FOUND', 'MovimentacaoEstoque não encontrado');
    // D-PROD-273 (fatia 2): o detalhe diz se o movimento é de um par excluído e mostra o mesmo saldo da lista.
    const [marca] = /** @type {any[]} */ (await tx.$queryRaw(Prisma.sql`${paresExcluidosCte(cli, empresaId, m.produto_id)} SELECT (${m.id} IN ${IDS_EXCLUIDOS}) AS excluido`));
    // D-PROD-390: nome, código e categoria pelo cadastro de hoje (a cópia do movimento só vale sem o produto).
    const atual = m.produto_id
      ? await tx.produto.findFirst({ where: { cliente_id: cli, id: m.produto_id }, select: { nome_produto: true, codigo_interno: true, codigo_barras: true, categoria: true } })
      : null;
    const [comDeposito] = await comNomeAtualDoDeposito(tx, cli, [{ ...m }]);
    const comMarca = {
      ...comDeposito,
      produto_nome: atual?.nome_produto ?? m.produto_nome,
      produto_codigo: atual?.codigo_interno || atual?.codigo_barras || m.produto_codigo,
      produto_categoria: atual ? atual.categoria : m.produto_categoria,
      excluido: marca?.excluido === true,
    };
    const ajuste = (await ajustesDeSaldoSemExcluidos(tx, cli, empresaId, [comMarca])).get(m.id) ?? null;
    const ids = [m.movimento_pai_id, m.movimento_filho_id].filter(Boolean);
    const parentes = ids.length
      ? await tx.movimentacaoEstoque.findMany({ where: { cliente_id: cli, empresa_id: empresaId, id: { in: /** @type {string[]} */ (ids) } }, select: { ...SELECT_RESUMO } })
      : [];
    const parente = (pid) => comoParente(parentes.find((p) => p.id === pid));
    const consumidas = Array.isArray(m.lotes_consumidos) ? /** @type {any[]} */ (m.lotes_consumidos) : [];
    const loteIds = [...new Set(consumidas.map((f) => f?.lote_id).filter((v) => typeof v === 'string'))];
    const lotes = loteIds.length
      ? await tx.estoqueLoteNota.findMany({ where: { cliente_id: cli, empresa_id: empresaId, id: { in: loteIds } }, select: { id: true, numero_documento: true, fornecedor_nome: true, data_documento: true } })
      : [];
    const documento = await documentoDeOrigem(tx, cli, m);
    const unidade = m.unidade_medida;
    return {
      ...comoMovimentoResumo(comMarca, ajuste),
      custo_medio_antes: textoOuNulo(m.custo_medio_antes, CASAS_CUSTO),
      custo_medio_depois: textoOuNulo(m.custo_medio_depois, CASAS_CUSTO),
      motivo: m.motivo_movimentacao ?? null,
      observacoes: m.observacoes ?? null,
      responsavel: m.usuario_responsavel ?? m.responsavel ?? null,
      fornecedor_nome: m.fornecedor_nome ?? null,
      tipo_documento: m.tipo_documento ?? null,
      numero_documento: m.numero_documento ?? null,
      data_documento: dia(m.data_documento),
      vinculos: {
        area: m.area_vinculada_nome ?? null,
        lote: m.lote_vinculado_nome ?? null,
        maquina: m.maquina_vinculada_nome ?? null,
        centro_custo: m.centro_custo_nome ?? null,
        safra: m.safra_nome ?? null,
      },
      documento,
      camadas_consumidas: consumidas.map((f) => {
        const lote = lotes.find((l) => l.id === f?.lote_id);
        return {
          lote_id: f?.lote_id ?? null,
          quantidade: textoOuNulo(f?.quantidade, CASAS_QUANTIDADE),
          custo_unitario: textoOuNulo(f?.custo_unitario, CASAS_CUSTO),
          numero_documento: lote?.numero_documento ?? null,
          fornecedor_nome: lote?.fornecedor_nome ?? null,
          data_documento: dia(lote?.data_documento),
          unidade,
        };
      }),
      pai: m.movimento_pai_id ? parente(m.movimento_pai_id) : null,
      filho: m.movimento_filho_id ? parente(m.movimento_filho_id) : null,
      criado_em: instante(m.createdAt),
    };
  });
};

// ─── opções dos filtros ─────────────────────────────────────────────────────

/** Produtos da empresa (filtro de produto): `{itens, has_more, next_cursor}`, por nome. */
export const opcoesProdutos = async (contexto, query = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const prisma = getPrismaClient();
  const empresaId = await exigirEmpresaDoTenant(prisma, cli, query.empresa_id);
  const { limit, cursor, q } = paginacaoOpcoes(query);
  /** @type {any[]} */
  const filtros = [{ cliente_id: cli, empresa_id: empresaId }];
  if (q) filtros.push({ OR: [{ nome_produto: { contains: q, mode: 'insensitive' } }, { codigo_interno: { contains: q, mode: 'insensitive' } }] });
  return paginarPorNome(prisma.produto, {
    where: { AND: filtros },
    campoNome: 'nome_produto',
    select: { id: true, nome_produto: true, codigo_interno: true },
    limit,
    cursor,
    mapear: async (linhas) => {
      // D-PROD-531: os depósitos com registro do produto (mesmo com saldo zero): com produto escolhido, o filtro de
      // depósito dos Movimentos mostra só estes (`src/lib/depositosDoProduto.js`).
      const registros = await locaisComRegistroPorProduto(prisma, cli, empresaId, linhas.map((p) => p.id));
      return linhas.map((p) => ({ id: p.id, nome: p.nome_produto, codigo: p.codigo_interno ?? null, locais_estoque_ids: registros.get(p.id) ?? [] }));
    },
  });
};

/** Depósitos (locais de estoque) do tenant: `{itens, has_more, next_cursor}`. */
export const opcoesLocais = async (contexto, query = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const { limit, cursor, q } = paginacaoOpcoes(query);
  /** @type {any[]} */
  const filtros = [{ cliente_id: auth.clienteId }];
  if (q) filtros.push({ nome: { contains: q, mode: 'insensitive' } });
  return paginarPorNome(prisma.localEstoque, {
    where: { AND: filtros },
    campoNome: 'nome',
    select: { id: true, nome: true },
    limit,
    cursor,
    mapear: (linhas) => linhas.map((l) => ({ id: l.id, nome: l.nome })),
  });
};


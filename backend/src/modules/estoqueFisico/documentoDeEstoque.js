/**
 * D-PROD-261 (R-DEDUPE) — o documento de uma mercadoria que entra no estoque é único na fazenda,
 * entre as duas portas: a entrada manual (Estoque → Novo movimento → Entrada) e o lançamento da
 * Central COM produtos (mercadoria). Um lançamento SEM produtos (só o pagamento) não mexe no
 * estoque e não conflita.
 *
 *  - Identidade: o número do documento sem espaços nas pontas e em maiúsculas, por fazenda
 *    (a entrada normaliza com `chaveDoDocumento` das regras dela; a Central já grava
 *    `documento_referencia` assim), junto com o fornecedor (D-PROD-579): a NF 10 de um fornecedor
 *    não conflita com a NF 10 de outro. Sem fornecedor de um dos lados, vale só o número (não dá para
 *    saber se é o mesmo documento, então bloqueia, como antes).
 *  - Trava: as duas portas tomam a MESMA trava consultiva do documento antes de consultar
 *    (`travarDocumentoDeEstoque`), depois das travas de produto; assim uma entrada e uma compra com
 *    o mesmo documento em paralelo nunca passam as duas.
 */
import { travarEscopo } from '../gestao/gestaoComum.js';
import { AppError } from '../../shared/errors/AppError.js';

/** @param {any} tx @param {string} cli @param {string} empresaId @param {string} chave */
export const travarDocumentoDeEstoque = (tx, cli, empresaId, chave) => travarEscopo(tx, `estoque:documento:${cli}:${empresaId}:${chave}`);

/**
 * Entrada manual CONFIRMADA da fazenda com este documento. D-PROD-271: `ignorar` = a própria entrada em edição.
 * D-PROD-579: `fornecedorId` = o fornecedor do documento; só conflita entrada do mesmo fornecedor ou sem fornecedor
 * (e, sem fornecedor aqui, qualquer entrada com o número).
 * @param {any} tx @param {string} cli @param {string} empresaId @param {string} chave @param {string|null} [ignorar] @param {string|null} [fornecedorId]
 * @returns {Promise<{id: string, numero: string}|null>}
 */
export const entradaManualComDocumento = async (tx, cli, empresaId, chave, ignorar = null, fornecedorId = null) => {
  const r = /** @type {any[]} */ (await tx.$queryRaw`SELECT id, numero FROM "EntradaEstoque" WHERE cliente_id = ${cli} AND empresa_id = ${empresaId}
    AND status = 'CONFIRMADA' AND upper(btrim(documento_numero)) = ${chave} AND id IS DISTINCT FROM ${ignorar}::text
    AND (fornecedor_id IS NULL OR ${fornecedorId}::text IS NULL OR fornecedor_id = ${fornecedorId}::text) ORDER BY numero LIMIT 1`);
  return r[0] ?? null;
};

/**
 * Lançamento CONFIRMADO da Central, na fazenda, com este documento e com mercadoria (mexe no estoque).
 * D-PROD-579: com `fornecedorId`, só o lançamento desse parceiro; sem ele, qualquer parceiro.
 * @param {any} tx @param {string} cli @param {string} empresaId @param {string} chave @param {string|null} [ignorar] @param {string|null} [fornecedorId]
 * @returns {Promise<{id: string, numero: string, direcao: string}|null>}
 */
export const lancamentoComEstoqueComDocumento = (tx, cli, empresaId, chave, ignorar = null, fornecedorId = null) =>
  tx.operacaoFinanceira.findFirst({
    where: {
      cliente_id: cli, empresa_id: empresaId, status: 'CONFIRMADO', documento_chave_ativa: chave,
      ...(fornecedorId ? { parceiro_id: fornecedorId } : {}),
      itens: { some: { cliente_id: cli, tipo_item: 'MERCADORIA' } },
      ...(ignorar ? { NOT: { id: ignorar } } : {}),
    },
    select: { id: true, numero: true, direcao: true },
  });

// ─── D-PROD-671 (Estoque × Financeiro, etapa 05): direção, chave normalizada e aviso de semelhantes ──────────────

/**
 * Chave NORMALIZADA do documento (J10): maiúsculas, tudo que não é letra A–Z ou dígito fora (espaços, pontos, traços,
 * barras) e, depois, os zeros à esquerda de cada número. "NF-000.123", "nf 123" e "NF123" dão "NF123".
 * Serve SÓ para o aviso de semelhantes (nunca bloqueia): o bloqueio continua no número exato (aparado, maiúsculas).
 * A mesma conta em SQL está em `SQL_CHAVE_NORMALIZADA` (os dois lados precisam dar o mesmo texto).
 * @param {unknown} t
 * @returns {string|null}
 */
export const chaveNormalizadaDoDocumento = (t) => {
  if (typeof t !== 'string') return null;
  const k = t.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(^|[^0-9])0+([0-9])/g, '$1$2');
  return k ? [...k].slice(0, 64).join('') : null;
};

/**
 * A mesma normalização em SQL, para o número de um registro sem `documento_chave` (entradas anteriores à D-PROD-671)
 * e para o `documento_chave_ativa` dos lançamentos da Central (que não guardam a chave normalizada).
 * @param {string} coluna  identificador (constante do código, nunca vindo do corpo)
 */
export const sqlChaveNormalizada = (coluna) =>
  `left(regexp_replace(regexp_replace(upper(${coluna}), '[^A-Z0-9]', '', 'g'), '(^|[^0-9])0+([0-9])', '\\1\\2', 'g'), 64)`;

/** Direção da Central que corresponde a cada lado do Estoque (J10: a compra só conflita com entrada; a venda, com saída). */
export const DIRECAO_DO_LADO = Object.freeze({ ENTRADA: 'PAGAR', SAIDA: 'RECEBER' });

/**
 * D-PROD-671 (J11): saída manual CONFIRMADA da fazenda com este documento (número exato, aparado e em maiúsculas).
 * A saída não tem parceiro: qualquer saída com o número conflita (como a entrada sem fornecedor).
 * @param {any} tx @param {string} cli @param {string} empresaId @param {string} chave @param {string|null} [ignorar]
 * @returns {Promise<{id: string, numero: string}|null>}
 */
export const saidaManualComDocumento = async (tx, cli, empresaId, chave, ignorar = null) => {
  const r = /** @type {any[]} */ (await tx.$queryRaw`SELECT id, numero FROM "SaidaEstoque" WHERE cliente_id = ${cli} AND empresa_id = ${empresaId}
    AND status = 'CONFIRMADA' AND upper(btrim(documento_numero)) = ${chave} AND id IS DISTINCT FROM ${ignorar}::text ORDER BY numero LIMIT 1`);
  return r[0] ?? null;
};

/**
 * D-PROD-671: lançamento CONFIRMADO da Central, na fazenda, com este documento, com mercadoria, NA DIREÇÃO do lado do
 * Estoque (J10) e que MEXE no estoque (efeito GERA, ou nulo = documento anterior, que sempre mexeu). Um lançamento
 * VINCULADO a outro documento do Estoque não mexeu no estoque e não conflita por aqui (o documento dele já conflita).
 * @param {any} tx @param {string} cli @param {string} empresaId @param {'ENTRADA'|'SAIDA'} lado @param {string} chave
 * @param {string|null} [parceiroId]
 * @returns {Promise<{id: string, numero: string, direcao: string}|null>}
 */
export const lancamentoQueMexeNoEstoque = (tx, cli, empresaId, lado, chave, parceiroId = null) =>
  tx.operacaoFinanceira.findFirst({
    where: {
      cliente_id: cli, empresa_id: empresaId, status: 'CONFIRMADO', documento_chave_ativa: chave, direcao: DIRECAO_DO_LADO[lado],
      OR: [{ efeito_estoque: null }, { efeito_estoque: 'GERA' }],
      ...(parceiroId ? { parceiro_id: parceiroId } : {}),
      itens: { some: { cliente_id: cli, tipo_item: 'MERCADORIA' } },
    },
    select: { id: true, numero: true, direcao: true },
  });

/** Teto de semelhantes devolvidos no aviso (o aviso é para conferir, não uma listagem). */
export const MAX_SEMELHANTES = 5;

/**
 * D-PROD-671 (J10) — AVISO de documentos semelhantes (nunca bloqueia): outros documentos CONFIRMADOS do mesmo lado,
 * na fazenda, cuja chave normalizada é igual à deste e cujo número exato é DIFERENTE (o igual já é bloqueado ou é de
 * outro fornecedor). Entrada: outras entradas (do mesmo fornecedor ou sem fornecedor de um dos lados) e compras da
 * Central com mercadoria; saída: outras saídas e vendas da Central com mercadoria.
 * @param {any} tx @param {string} cli @param {string} empresaId
 * @param {{ lado: 'ENTRADA'|'SAIDA', documento: string|null|undefined, ignorar?: string|null, parceiroId?: string|null }} a
 * @returns {Promise<Array<{origem: 'entrada'|'saida'|'lancamento', id: string, numero: string, documento: string}>>}
 */
export const documentosSemelhantes = async (tx, cli, empresaId, a) => {
  const chave = chaveNormalizadaDoDocumento(a.documento ?? null);
  if (!chave) return [];
  const exato = typeof a.documento === 'string' ? a.documento.trim().toUpperCase() : '';
  const parceiro = a.parceiroId ?? null;
  const ignorar = a.ignorar ?? null;
  const entrada = a.lado === 'ENTRADA';
  // Entrada: o mesmo fornecedor ou sem fornecedor de um dos lados (D-PROD-579). Saída: não tem parceiro.
  const doEstoque = /** @type {any[]} */ (await tx.$queryRawUnsafe(
    `SELECT id, numero, documento_numero AS documento FROM ${entrada ? '"EntradaEstoque"' : '"SaidaEstoque"'}
      WHERE cliente_id = $1 AND empresa_id = $2 AND status = 'CONFIRMADA' AND documento_numero IS NOT NULL
        AND (documento_chave = $3 OR (documento_chave IS NULL AND ${sqlChaveNormalizada('documento_numero')} = $3))
        AND upper(btrim(documento_numero)) <> $4 AND id IS DISTINCT FROM $5::text
        ${entrada ? 'AND (fornecedor_id IS NULL OR $6::text IS NULL OR fornecedor_id = $6::text)' : ''}
      ORDER BY numero LIMIT ${MAX_SEMELHANTES}`,
    ...[cli, empresaId, chave, exato, ignorar, ...(entrada ? [parceiro] : [])],
  ));
  const daCentral = /** @type {any[]} */ (await tx.$queryRawUnsafe(
    `SELECT o.id, o.numero, o.documento_referencia AS documento FROM "OperacaoFinanceira" o
      WHERE o.cliente_id = $1 AND o.empresa_id = $2 AND o.status = 'CONFIRMADO' AND o.direcao = $5 AND o.documento_chave_ativa IS NOT NULL
        AND ${sqlChaveNormalizada('o.documento_chave_ativa')} = $3 AND o.documento_chave_ativa <> $4
        AND ($6::text IS NULL OR o.parceiro_id = $6::text)
        AND EXISTS (SELECT 1 FROM "OperacaoFinanceiraItem" i WHERE i.cliente_id = o.cliente_id AND i.operacao_id = o.id AND i.tipo_item = 'MERCADORIA')
      ORDER BY o.numero LIMIT ${MAX_SEMELHANTES}`,
    cli, empresaId, chave, exato, DIRECAO_DO_LADO[a.lado], parceiro,
  ));
  const origem = a.lado === 'ENTRADA' ? 'entrada' : 'saida';
  return [
    ...doEstoque.map((r) => ({ origem: /** @type {'entrada'|'saida'} */ (origem), id: r.id, numero: r.numero, documento: r.documento })),
    ...daCentral.map((r) => ({ origem: /** @type {'lancamento'} */ ('lancamento'), id: r.id, numero: r.numero, documento: r.documento })),
  ].slice(0, MAX_SEMELHANTES);
};

/**
 * O aviso como vai na resposta (`avisos`), ou nada. @param {Awaited<ReturnType<typeof documentosSemelhantes>>} lista
 * @returns {any[]}
 */
export const avisoDeSemelhantes = (lista) => (lista.length
  ? [{ codigo: 'documento_semelhante', mensagem: 'há documento parecido com este já lançado; confira se não é a mesma nota (o lançamento foi gravado)', semelhantes: lista }]
  : []);

/**
 * D-PROD-674 (etapa 07) — a edição da entrada/saída manual LIGADA a um lançamento confirmado da Central mantém o que o
 * vínculo exige: cada produto de mercadoria do lançamento continua nas linhas novas e, na entrada, o fornecedor (quando
 * informado) é o do lançamento. Quantidades podem mudar (o lançamento só avisa a diferença). Sem vínculo ativo, nada
 * muda. 409 `ENTRADA_ESTOQUE_VINCULADA` / `SAIDA_ESTOQUE_VINCULADA`, nada gravado.
 * @param {any} tx @param {string} cli @param {any} atual o documento travado
 * @param {{ lado: 'entrada'|'saida', produtoIds: string[], fornecedorId?: string|null }} novo
 */
export const exigirLancamentoLigadoNaEdicao = async (tx, cli, atual, { lado, produtoIds, fornecedorId = null }) => {
  if (!atual.operacao_financeira_id) return;
  const op = await tx.operacaoFinanceira.findUnique({ where: { cliente_id_id: { cliente_id: cli, id: atual.operacao_financeira_id } }, select: { numero: true, status: true, parceiro_id: true } });
  if (!op || op.status !== 'CONFIRMADO') return;
  const codigo = lado === 'entrada' ? 'ENTRADA_ESTOQUE_VINCULADA' : 'SAIDA_ESTOQUE_VINCULADA';
  const rotulo = lado === 'entrada' ? 'esta entrada' : 'esta saída';
  if (lado === 'entrada' && fornecedorId && fornecedorId !== op.parceiro_id) {
    throw new AppError(codigo, `${rotulo} está ligada ao lançamento financeiro nº ${op.numero}, de outro fornecedor; desligue o lançamento antes; nada foi gravado`, {
      details: { field: 'fornecedor_id', reason: 'outro_parceiro_do_lancamento', lancamento_numero: op.numero },
    });
  }
  const itens = await tx.operacaoFinanceiraItem.findMany({ where: { cliente_id: cli, operacao_id: atual.operacao_financeira_id, tipo_item: 'MERCADORIA' }, select: { produto_id: true, ordem: true } });
  const novos = new Set(produtoIds);
  const fora = itens.find((i) => !novos.has(i.produto_id));
  if (fora) {
    throw new AppError(codigo, `${rotulo} está ligada ao lançamento financeiro nº ${op.numero}, que tem um produto que sairia dela; desligue o lançamento antes; nada foi gravado`, {
      details: { field: 'itens', reason: 'produto_do_lancamento_removido', lancamento_numero: op.numero, produto_id: fora.produto_id },
    });
  }
};

/**
 * D-PROD-675 — o lançamento da Central ligado ao documento do Estoque, no detalhe da entrada/saída: número, situação e
 * a situação financeira pelos títulos (sem valores: quem só tem o Estoque não vê o financeiro). Sem vínculo: null.
 * @param {any} db @param {string} cli @param {string|null|undefined} operacaoId
 */
export const lancamentoLigadoResumo = async (db, cli, operacaoId) => {
  if (!operacaoId) return null;
  const op = await db.operacaoFinanceira.findUnique({ where: { cliente_id_id: { cliente_id: cli, id: operacaoId } }, select: { id: true, numero: true, status: true, direcao: true } });
  if (!op) return null;
  const titulos = await db.tituloFinanceiro.findMany({ where: { cliente_id: cli, operacao_id: operacaoId }, select: { status: true } });
  const vivos = titulos.filter((t) => t.status !== 'CANCELADO');
  const quitados = vivos.filter((t) => t.status === 'QUITADO').length;
  const situacao = op.status !== 'CONFIRMADO' ? 'SEM_FINANCEIRO' : !vivos.length || quitados === vivos.length ? 'QUITADO' : quitados || vivos.some((t) => t.status === 'PARCIAL') ? 'PARCIAL' : 'EM_ABERTO';
  return { id: op.id, numero: op.numero, status: op.status, direcao: op.direcao, situacao_financeira: situacao, parcelas: vivos.length, parcelas_quitadas: quitados };
};

/**
 * D-PROD-677: o filtro `sem_lancamento=true` da lista de entradas/saídas — o que a tela oferece para ligar a um
 * lançamento da Central: só CONFIRMADA, sem lançamento CONFIRMADO ligado (o mesmo que o vínculo recusa como
 * `documento_ja_vinculado`) e, na entrada, fora o saldo de implantação (`saldo_de_implantacao`). Devolve as
 * cláusulas NOT do `where` (o `AND` é da busca e da paginação).
 * @param {any} db @param {'entrada'|'saida'} lado @param {string} cli @param {string} empresaId
 */
export const filtroSemLancamento = async (db, lado, cli, empresaId) => {
  const ligados = /** @type {{ id: string }[]} */ (lado === 'entrada'
    ? await db.$queryRaw`SELECT d.id FROM "EntradaEstoque" d JOIN "OperacaoFinanceira" o ON o.cliente_id = d.cliente_id AND o.id = d.operacao_financeira_id
        WHERE d.cliente_id = ${cli} AND d.empresa_id = ${empresaId} AND o.status = 'CONFIRMADO'`
    : await db.$queryRaw`SELECT d.id FROM "SaidaEstoque" d JOIN "OperacaoFinanceira" o ON o.cliente_id = d.cliente_id AND o.id = d.operacao_financeira_id
        WHERE d.cliente_id = ${cli} AND d.empresa_id = ${empresaId} AND o.status = 'CONFIRMADO'`);
  /** @type {any[]} */
  const NOT = [{ status: { not: 'CONFIRMADA' } }];
  if (ligados.length) NOT.push({ id: { in: ligados.map((l) => l.id) } });
  if (lado === 'entrada') NOT.push({ motivo: 'SALDO_IMPLANTACAO' });
  return NOT;
};

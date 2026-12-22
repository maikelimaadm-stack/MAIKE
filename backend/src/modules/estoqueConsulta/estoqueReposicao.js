/**
 * MAIKE-ESTOQUE-REPOSICAO — ponto de reposição do produto em cada depósito da fazenda.
 *
 * Uma linha por fazenda × produto × depósito (`ProdutoReposicaoLocal`):
 *   - `ponto_reposicao`: com o saldo do depósito NO ponto ou abaixo dele, o depósito pede reposição;
 *   - `estoque_maximo` (opcional, maior que o ponto): até quanto repor.
 * O saldo é o mesmo da aba Saldo (camadas `Disponivel`/`Esgotado` do depósito). Repor = máximo − saldo (sem máximo,
 * ponto − saldo), só quando pede reposição; nunca abaixo de zero.
 *
 * Regra do dono para listas de depósito: só entram os depósitos que já têm o produto (mesmo com saldo zero). Por isso
 * o ponto só se grava num depósito com camada daquele produto na fazenda. O produto em geral (`Produto.estoque_minimo`)
 * continua como está; este é o ponto de cada depósito. O tenant vem só do `auth_context`.
 */
import { Prisma } from '@prisma/client';
import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { CASAS_QUANTIDADE, dec } from '../financeiro/decimalFinanceiro.js';
import { exigirEmpresaDoTenant, invalido } from '../gestao/gestaoComum.js';
import { guardarNaLixeira } from '../lixeira/lixeiraGuardar.js';

export const ENTIDADE_REPOSICAO = 'ProdutoReposicaoLocal';
/** Teto da quantidade: cabe em DECIMAL(14,4). */
export const QUANTIDADE_MAXIMA = 9999999999;
const TETO_LISTA = 1000;

const texto = (/** @type {any} */ v) => (v === null || v === undefined ? null : dec(v).toFixed(CASAS_QUANTIDADE));
const naoEncontrado = () => new AppError('REPOSICAO_NOT_FOUND', 'ponto de reposição não encontrado');

/** Quantidade do corpo (número ou texto decimal), de 0 ao teto, até 4 casas. @param {unknown} v @param {string} campo */
export const lerQuantidade = (v, campo) => {
  const bruto = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim().replace(',', '.') : '';
  if (!/^\d+(\.\d+)?$/.test(bruto)) throw invalido(`${campo} precisa ser um número maior ou igual a zero`, { field: campo, reason: 'numero_invalido' });
  const n = dec(bruto);
  if (n.decimalPlaces() > CASAS_QUANTIDADE) throw invalido(`${campo} aceita até ${CASAS_QUANTIDADE} casas decimais`, { field: campo, reason: 'casas' });
  if (n.greaterThan(QUANTIDADE_MAXIMA)) throw invalido(`${campo} é grande demais`, { field: campo, reason: 'grande_demais' });
  return n;
};

/**
 * Situação de uma linha: pede reposição quando o saldo está no ponto ou abaixo; repor até o máximo (ou o ponto).
 * @param {{ponto: any, maximo: any, saldo: any}} l
 */
export const situacaoReposicao = ({ ponto, maximo, saldo }) => {
  const s = dec(saldo ?? 0);
  const p = dec(ponto ?? 0);
  const pede = s.lessThanOrEqualTo(p);
  const alvo = maximo === null || maximo === undefined ? p : dec(maximo);
  const repor = pede ? (alvo.minus(s).greaterThan(0) ? alvo.minus(s) : dec(0)) : dec(0);
  return { pede_reposicao: pede, repor };
};

const comoLinha = (/** @type {any} */ r) => {
  const { pede_reposicao, repor } = situacaoReposicao({ ponto: r.ponto_reposicao, maximo: r.estoque_maximo, saldo: r.saldo });
  return {
    id: r.id,
    produto_id: r.produto_id,
    produto_nome: r.produto_nome,
    unidade: r.unidade,
    local_estoque_id: r.local_estoque_id,
    local_nome: r.local_nome,
    ponto_reposicao: texto(r.ponto_reposicao),
    estoque_maximo: texto(r.estoque_maximo),
    saldo: texto(r.saldo ?? 0),
    pede_reposicao,
    repor: texto(repor),
  };
};

/**
 * Os pontos de reposição com o saldo, numa conexão já aberta (a plataforma lê dentro da transação dela).
 * @param {any} db @param {{ clienteId: string, empresaId: string, produtoId?: string|null, localId?: string|null, limite?: number }} f
 */
export const lerReposicao = async (db, { clienteId, empresaId, produtoId = null, localId = null, limite = TETO_LISTA }) => {
  const linhas = await db.$queryRaw(Prisma.sql`
    SELECT r.id, r.produto_id, r.local_estoque_id, r.ponto_reposicao, r.estoque_maximo,
           p.nome_produto AS produto_nome, p.unidade_principal_estoque AS unidade, l.nome AS local_nome,
           (SELECT COALESCE(SUM(c.quantidade_disponivel), 0)
              FROM "EstoqueLoteNota" c
             WHERE c.cliente_id = r.cliente_id AND c.empresa_id = r.empresa_id
               AND c.produto_id = r.produto_id AND c.local_estoque_id = r.local_estoque_id
               AND c.status IN ('Disponivel', 'Esgotado')) AS saldo
      FROM "ProdutoReposicaoLocal" r
      JOIN "Produto" p ON p.cliente_id = r.cliente_id AND p.id = r.produto_id
      JOIN "LocalEstoque" l ON l.cliente_id = r.cliente_id AND l.id = r.local_estoque_id
     WHERE r.cliente_id = ${clienteId} AND r.empresa_id = ${empresaId}
       ${produtoId ? Prisma.sql`AND r.produto_id = ${produtoId}` : Prisma.empty}
       ${localId ? Prisma.sql`AND r.local_estoque_id = ${localId}` : Prisma.empty}
     ORDER BY p.nome_produto, l.nome, r.id
     LIMIT ${limite}`);
  return /** @type {any[]} */ (linhas).map(comoLinha);
};

/**
 * Lista os pontos de reposição da fazenda, com o saldo de cada depósito. Os que pedem reposição vêm primeiro.
 * Filtros: `produto_id`, `local_estoque_id` e `so_pedindo=true`.
 * @param {any} contexto @param {Record<string, any>} [query]
 */
export const listarReposicao = async (contexto, query = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const prisma = getPrismaClient();
  const empresaId = await exigirEmpresaDoTenant(prisma, cli, query.empresa_id);
  const produtoId = query.produto_id || null;
  const localId = query.local_estoque_id || null;
  let items = await lerReposicao(prisma, { clienteId: cli, empresaId, produtoId, localId });
  if (query.so_pedindo === true || query.so_pedindo === 'true') items = items.filter((i) => i.pede_reposicao);
  items.sort((a, b) => Number(b.pede_reposicao) - Number(a.pede_reposicao));
  return { items, pedindo: items.filter((i) => i.pede_reposicao).length };
};

/**
 * Grava (cria ou troca) o ponto de reposição de um produto num depósito da fazenda.
 * @param {any} contexto @param {Record<string, any>} corpo
 */
export const gravarReposicao = async (contexto, corpo) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const prisma = getPrismaClient();
  const ponto = lerQuantidade(corpo?.ponto_reposicao, 'ponto_reposicao');
  const maximo = corpo?.estoque_maximo === null || corpo?.estoque_maximo === undefined || corpo?.estoque_maximo === ''
    ? null
    : lerQuantidade(corpo.estoque_maximo, 'estoque_maximo');
  if (maximo && !maximo.greaterThan(ponto)) {
    throw invalido('o estoque máximo precisa ser maior que o ponto de reposição', { field: 'estoque_maximo', reason: 'maximo_menor_ou_igual_ao_ponto' });
  }

  return prisma.$transaction(async (tx) => {
    const empresaId = await exigirEmpresaDoTenant(tx, cli, corpo?.empresa_id);
    const produto = await tx.produto.findUnique({
      where: { cliente_id_id: { cliente_id: cli, id: String(corpo?.produto_id ?? '') } },
      select: { id: true, empresa_id: true },
    });
    if (!produto || produto.empresa_id !== empresaId) throw new AppError('PRODUTO_NOT_FOUND', 'produto não encontrado nesta fazenda', { details: { field: 'produto_id' } });
    const local = await tx.localEstoque.findUnique({
      where: { cliente_id_id: { cliente_id: cli, id: String(corpo?.local_estoque_id ?? '') } },
      select: { id: true },
    });
    if (!local) throw new AppError('LOCAL_ESTOQUE_NOT_FOUND', 'depósito não encontrado', { details: { field: 'local_estoque_id' } });
    // Regra do dono: o depósito só aparece (e só recebe o ponto) quando já tem o produto, mesmo com saldo zero.
    const temProduto = await tx.estoqueLoteNota.findFirst({
      where: { cliente_id: cli, empresa_id: empresaId, produto_id: produto.id, local_estoque_id: local.id },
      select: { id: true },
    });
    if (!temProduto) {
      throw invalido('este depósito ainda não tem este produto; o ponto de reposição vale para os depósitos que já têm o produto', {
        field: 'local_estoque_id', reason: 'deposito_sem_o_produto',
      });
    }

    const chave = { cliente_id_empresa_id_produto_id_local_estoque_id: { cliente_id: cli, empresa_id: empresaId, produto_id: produto.id, local_estoque_id: local.id } };
    const anterior = await tx.produtoReposicaoLocal.findUnique({ where: chave });
    const dados = { ponto_reposicao: ponto, estoque_maximo: maximo };
    const gravado = anterior
      ? await tx.produtoReposicaoLocal.update({ where: { id: anterior.id }, data: dados })
      : await tx.produtoReposicaoLocal.create({ data: { cliente_id: cli, empresa_id: empresaId, produto_id: produto.id, local_estoque_id: local.id, ...dados } });
    const publico = (/** @type {any} */ r) => ({
      id: r.id, empresa_id: r.empresa_id, produto_id: r.produto_id, local_estoque_id: r.local_estoque_id,
      ponto_reposicao: texto(r.ponto_reposicao), estoque_maximo: texto(r.estoque_maximo),
    });
    await registrarEvento(contexto, {
      acao: anterior ? 'reposicao_local.editar' : 'reposicao_local.criar',
      entidade: ENTIDADE_REPOSICAO,
      entidadeId: gravado.id,
      ...(anterior ? { dadosAnteriores: publico(anterior) } : {}),
      dadosNovos: publico(gravado),
    }, tx);
    return publico(gravado);
  });
};

/** Tira o ponto de reposição (o depósito deixa de pedir reposição deste produto). @param {any} contexto @param {string} id @param {Record<string, any>} query */
export const excluirReposicao = async (contexto, id, query = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const prisma = getPrismaClient();
  await prisma.$transaction(async (tx) => {
    const empresaId = await exigirEmpresaDoTenant(tx, cli, query.empresa_id);
    const anterior = await tx.produtoReposicaoLocal.findUnique({ where: { cliente_id_id: { cliente_id: cli, id } } });
    if (!anterior || anterior.empresa_id !== empresaId) throw naoEncontrado();
    const [produto, local] = await Promise.all([
      tx.produto.findUnique({ where: { cliente_id_id: { cliente_id: cli, id: anterior.produto_id } }, select: { nome_produto: true } }),
      tx.localEstoque.findUnique({ where: { cliente_id_id: { cliente_id: cli, id: anterior.local_estoque_id } }, select: { nome: true } }),
    ]);
    await guardarNaLixeira(contexto, tx, { entidade: 'ProdutoReposicaoLocal', id, nome: [produto?.nome_produto, local?.nome].filter(Boolean).join(' · ') });
    await tx.produtoReposicaoLocal.delete({ where: { id: anterior.id } });
    await registrarEvento(contexto, {
      acao: 'reposicao_local.excluir',
      entidade: ENTIDADE_REPOSICAO,
      entidadeId: anterior.id,
      dadosAnteriores: { produto_id: anterior.produto_id, local_estoque_id: anterior.local_estoque_id, ponto_reposicao: texto(anterior.ponto_reposicao), estoque_maximo: texto(anterior.estoque_maximo) },
    }, tx);
  });
};

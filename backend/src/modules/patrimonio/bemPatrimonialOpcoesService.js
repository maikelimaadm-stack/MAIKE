/**
 * D-PROD-157 (A3) / D-PROD-162 — opções dos seletores do formulário do bem que
 * dependem da EMPRESA: responsáveis, parceiros, centros de custo e os
 * Produtos que um tanque pode aceitar. As de catálogo (tipos) são do tenant e
 * ficam no service do tipo (`opcoes`). D-PROD-169: a tela de Bens deixou de
 * mostrar Área, e as opções de áreas saíram (sem consumidor; o `area_id` já
 * gravado não é apagado e o servidor continua aceitando o campo).
 *
 * Só ATIVOS, keyset (nome, id) crescente, busca literal no servidor e
 * envelope `{ itens, has_more, next_cursor }` (limite padrão 50, máx. 100).
 * `empresa_id` é obrigatório e validado no tenant; os responsáveis são
 * usuários ATIVOS do tenant (a empresa é só escopo) e saem SÓ com
 * `{id, nome}` — o login é credencial e nunca aparece.
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { exigirEmpresaDoTenant } from '../gestao/gestaoComum.js';
import { paginacaoOpcoes, paginarPorNome } from './patrimonioComum.js';
import { SIGLAS_DE_LITRO, UNIDADES_PRODUTO_TANQUE } from './patrimonioDominio.js';

/**
 * Escopo comum: tenant da sessão, empresa validada, paginação e busca.
 * @param {any} contexto @param {Record<string, any>} query
 */
const escopo = async (contexto, query) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const empresaId = await exigirEmpresaDoTenant(prisma, auth.clienteId, query.empresa_id);
  return { prisma, clienteId: auth.clienteId, empresaId, ...paginacaoOpcoes(query) };
};

/** Responsáveis: usuários ATIVOS do tenant, `{id, nome}`. */
export const opcoesResponsaveis = async (contexto, query = {}) => {
  const { prisma, clienteId, limit, cursor, q } = await escopo(contexto, query);
  /** @type {any[]} */
  const filtros = [{ cliente_id: clienteId, ativo: true }];
  if (q) filtros.push({ nome: { contains: q, mode: 'insensitive' } });
  return paginarPorNome(prisma.usuario, {
    where: { AND: filtros },
    select: { id: true, nome: true },
    limit,
    cursor,
    mapear: (linhas) => linhas.map((u) => ({ id: u.id, nome: u.nome })),
  });
};

/** Parceiros (proprietário ou fornecedor) ATIVOS da empresa, `{id, nome}`. */
export const opcoesParceiros = async (contexto, query = {}) => {
  const { prisma, clienteId, empresaId, limit, cursor, q } = await escopo(contexto, query);
  /** @type {any[]} */
  const filtros = [{ cliente_id: clienteId, empresa_id: empresaId, ativo: true }];
  if (q) filtros.push({ OR: [{ nome: { contains: q, mode: 'insensitive' } }, { razao_social: { contains: q, mode: 'insensitive' } }, { numero_cadastro: { contains: q } }] });
  return paginarPorNome(prisma.fornecedor, {
    where: { AND: filtros },
    select: { id: true, nome: true },
    limit,
    cursor,
    mapear: (linhas) => linhas.map((p) => ({ id: p.id, nome: p.nome })),
  });
};

/** Centros de custo ATIVOS da empresa, `{id, numero, nome}`. */
export const opcoesCentrosCusto = async (contexto, query = {}) => {
  const { prisma, clienteId, empresaId, limit, cursor, q } = await escopo(contexto, query);
  /** @type {any[]} */
  const filtros = [{ cliente_id: clienteId, empresa_id: empresaId, ativo: true }];
  if (q) filtros.push({ OR: [{ nome: { contains: q, mode: 'insensitive' } }, { numero: { contains: q } }] });
  return paginarPorNome(prisma.centroCusto, {
    where: { AND: filtros },
    select: { id: true, numero: true, nome: true },
    limit,
    cursor,
    mapear: (linhas) => linhas.map((c) => ({ id: c.id, numero: c.numero, nome: c.nome })),
  });
};

/**
 * D-PROD-162 / D-PROD-169 — Produtos que o tanque pode ACEITAR: ATIVOS, da
 * empresa, em QUALQUER unidade do cadastro de Produtos (L, KG ou SACO; nunca
 * outra fazenda ou outro tenant), por nome e id; `q` em nome ou código
 * interno; `unidade` (L|KG|SACO) filtra (achado D8).
 * Sem preço, saldo ou custo: `{id, nome, codigo_interno, unidade_principal_estoque}`.
 */
export const opcoesProdutosParaTanque = async (contexto, query = {}) => {
  const { prisma, clienteId, empresaId, limit, cursor, q } = await escopo(contexto, query);
  // D-PROD-760: o filtro "L" traz todo produto em litro (L, LT, LITRO).
  const pedidas = query.unidade === 'L' ? [...SIGLAS_DE_LITRO] : [query.unidade];
  const unidades = UNIDADES_PRODUTO_TANQUE.includes(query.unidade) ? pedidas : [...UNIDADES_PRODUTO_TANQUE];
  /** @type {any[]} */
  const filtros = [{ cliente_id: clienteId, empresa_id: empresaId, ativo: true, unidade_principal_estoque: { in: unidades } }];
  if (q) filtros.push({ OR: [{ nome_produto: { contains: q, mode: 'insensitive' } }, { codigo_interno: { contains: q, mode: 'insensitive' } }] });
  return paginarPorNome(prisma.produto, {
    where: { AND: filtros },
    campoNome: 'nome_produto',
    select: { id: true, nome_produto: true, codigo_interno: true, unidade_principal_estoque: true },
    limit,
    cursor,
    mapear: (linhas) =>
      linhas.map((p) => ({ id: p.id, nome: p.nome_produto, codigo_interno: p.codigo_interno ?? null, unidade_principal_estoque: p.unidade_principal_estoque })),
  });
};

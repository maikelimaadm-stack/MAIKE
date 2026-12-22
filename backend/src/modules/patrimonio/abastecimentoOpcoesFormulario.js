/**
 * D-PROD-760 (abastecimento único) — o que a tela do lançamento escolhe, numa resposta só, para funcionar sem internet:
 * as máquinas (com ou sem tanque), quem pode ter abastecido, as atividades abertas de cada máquina, os setores com as
 * áreas, e os combustíveis com os depósitos. Só leitura, sem valores.
 *
 * Os depósitos seguem a regra do dono: só os que têm registro do produto, mesmo com saldo zero (D-PROD-531).
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { CASAS_QUANTIDADE, dec } from '../financeiro/decimalFinanceiro.js';
import { PAPEL_FUNCIONARIO, lerPapeis } from '../fornecedores/fornecedorDominio.js';
import { exigirEmpresaDoTenant } from '../gestao/gestaoComum.js';
import { locaisComRegistroPorProduto } from '../estoqueFisico/locaisComRegistro.js';
import { ehContador, leituraVigente, pisoOperacional, pontoDoCadastro } from './abastecimentoMedidor.js';
import { NATUREZAS_COM_TANQUE } from './abastecimentoPlano.js';
import { diaDe } from './patrimonioComum.js';
import { UNIDADES_PRODUTO_TANQUE, unidadeEfetivaDoEstoque } from './patrimonioDominio.js';

/** Os combustíveis pelo nome do produto (a regra que o lançamento do mapa já usa na tela). */
const COMBUSTIVEL = /DIESEL|GASOLINA|ETANOL|ARLA/i;

const PORNOME = Object.freeze([{ nome: /** @type {const} */ ('asc') }, { id: /** @type {const} */ ('asc') }]);

/** @param {any} contexto @param {Record<string, any>} query */
const inicio = async (contexto, query) => {
  const cli = exigirAuthContext(contexto?.auth).clienteId;
  const prisma = getPrismaClient();
  return { cli, prisma, daFazenda: { cliente_id: cli, empresa_id: await exigirEmpresaDoTenant(prisma, cli, query.empresa_id) } };
};

/** Os combustíveis da fazenda (sem nenhum com nome de combustível, todo produto em litro ou quilo), com os depósitos. */
const combustiveis = async (/** @type {any} */ prisma, /** @type {string} */ cli, /** @type {{ cliente_id: string, empresa_id: string }} */ daFazenda) => {
  const todos = await prisma.produto.findMany({
    where: { ...daFazenda, ativo: true, unidade_principal_estoque: { in: [...UNIDADES_PRODUTO_TANQUE] } },
    orderBy: [{ nome_produto: 'asc' }, { id: 'asc' }],
    select: { id: true, nome_produto: true, unidade_principal_estoque: true, controla_lote: true },
  });
  const pelonome = todos.filter((/** @type {any} */ p) => COMBUSTIVEL.test(p.nome_produto));
  const produtos = pelonome.length ? pelonome : todos;
  const ids = produtos.map((/** @type {any} */ p) => p.id);
  if (!ids.length) return [];
  const [registro, saldos, locais] = await Promise.all([
    locaisComRegistroPorProduto(prisma, cli, daFazenda.empresa_id, ids),
    prisma.estoqueLoteNota.groupBy({
      by: ['produto_id', 'local_estoque_id'],
      where: { ...daFazenda, produto_id: { in: ids }, status: 'Disponivel', quantidade_disponivel: { gt: 0 } },
      _sum: { quantidade_disponivel: true },
    }),
    prisma.localEstoque.findMany({ where: { cliente_id: cli, ativo: true }, orderBy: [...PORNOME], select: { id: true, nome: true } }),
  ]);
  const saldo = new Map(saldos.map((/** @type {any} */ s) => [`${s.produto_id}:${s.local_estoque_id}`, s._sum.quantidade_disponivel]));
  return produtos.map((/** @type {any} */ p) => {
    const comRegistro = new Set(registro.get(p.id) ?? []);
    return {
      id: p.id,
      nome: p.nome_produto,
      unidade: unidadeEfetivaDoEstoque(p.unidade_principal_estoque),
      controla_lote: p.controla_lote === true,
      depositos: locais
        .filter((/** @type {any} */ l) => comRegistro.has(l.id))
        .map((/** @type {any} */ l) => ({ id: l.id, nome: l.nome, disponivel: dec(saldo.get(`${p.id}:${l.id}`) ?? 0).toFixed(CASAS_QUANTIDADE) })),
    };
  });
};

/** As atividades abertas em que cada máquina está, com o setor e a área. */
const atividadesAbertas = async (/** @type {any} */ prisma, /** @type {{ cliente_id: string, empresa_id: string }} */ daFazenda, /** @type {Map<string, any>} */ areas) => {
  const maquinas = await prisma.maquinaServico.findMany({
    where: { ...daFazenda, ativo: true, servico: { is: { excluido_em: null, servicoConcluido: { none: {} } } } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true, servico_id: true, bem_id: true, tipo_atividade_nome: true, area_id: true, area_nome: true, operador_id: true, operador_nome: true, servico: { select: { data: true } } },
  });
  return maquinas.map((/** @type {any} */ m) => {
    const area = m.area_id ? areas.get(m.area_id) : null;
    return {
      maquina_servico_id: m.id,
      servico_id: m.servico_id,
      bem_id: m.bem_id,
      nome: m.tipo_atividade_nome,
      inicio: diaDe(m.servico.data),
      setor_id: area?.setor_id ?? null,
      setor_nome: area?.setor_nome ?? null,
      area_id: m.area_id ?? null,
      area_nome: m.area_nome ?? null,
      operador_id: m.operador_id,
      operador_nome: m.operador_nome,
    };
  });
};

/** @param {any} contexto @param {Record<string, any>} [query] */
export const opcoesFormulario = async (contexto, query = {}) => {
  const { cli, prisma, daFazenda } = await inicio(contexto, query);
  const [bens, parceiros, setores, areas] = await Promise.all([
    prisma.bemPatrimonial.findMany({
      where: { ...daFazenda, ativo: true, natureza: { in: [...NATUREZAS_COM_TANQUE] } },
      orderBy: [...PORNOME],
      select: { id: true, numero: true, codigo_frota: true, nome: true, natureza: true, medidor_tipo: true, medidor_unidade: true },
    }),
    prisma.fornecedor.findMany({ where: { ...daFazenda, ativo: true }, orderBy: [...PORNOME], select: { id: true, nome: true, tipos: true } }),
    prisma.setor.findMany({ where: { ...daFazenda, ativo: true }, orderBy: [...PORNOME], select: { id: true, nome: true } }),
    prisma.areaPastagem.findMany({ where: { ...daFazenda, ativo: true }, orderBy: [...PORNOME], select: { id: true, nome: true, setor_id: true, setor_nome: true } }),
  ]);
  return {
    maquinas: bens.map((b) => ({
      id: b.id, numero: b.numero, codigo_frota: b.codigo_frota ?? null, nome: b.nome, natureza: b.natureza,
      medidor: { tipo: b.medidor_tipo ?? null, unidade: b.medidor_unidade ?? null },
    })),
    responsaveis: parceiros.filter((p) => lerPapeis(p.tipos).papeis.includes(PAPEL_FUNCIONARIO)).map((p) => ({ id: p.id, nome: p.nome })),
    atividades: await atividadesAbertas(prisma, daFazenda, new Map(areas.map((a) => [a.id, a]))),
    setores,
    areas: areas.map((a) => ({ id: a.id, nome: a.nome, setor_id: a.setor_id })),
    combustiveis: await combustiveis(prisma, cli, daFazenda),
  };
};

/** A última leitura do medidor da máquina (cadastro, abastecimento, atividade, diário e manutenção). @param {any} contexto @param {Record<string, any>} [query] */
export const opcoesMedidor = async (contexto, query = {}) => {
  const { cli, prisma, daFazenda } = await inicio(contexto, query);
  const bem = await prisma.bemPatrimonial.findFirst({
    where: { ...daFazenda, id: query.bem_id },
    select: { id: true, medidor_tipo: true, medidor_unidade: true, medidor_leitura_atual: true, medidor_data_leitura: true },
  });
  if (!bem) throw new AppError('BEM_PATRIMONIAL_NAO_ENCONTRADO', 'bem patrimonial não encontrado nesta fazenda', { details: { field: 'bem_id', reason: 'bem_inexistente' } });
  const leitura = ehContador(bem.medidor_tipo) ? leituraVigente(pontoDoCadastro(bem), await pisoOperacional(prisma, cli, bem.id, bem.medidor_tipo)) : null;
  return { bem_id: bem.id, tipo: bem.medidor_tipo ?? null, unidade: bem.medidor_unidade ?? null, leitura: leitura?.leitura ?? null, data: leitura?.data ?? null };
};

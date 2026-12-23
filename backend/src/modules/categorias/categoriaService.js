/**
 * Serviço de Categoria (P5.2, D-PROD-48).
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { reservarNumero, ESCOPO_TENANT } from '../sequencias/entidadeCodigoService.js';
import {
  categoriaNotFound,
  categoriaPaiNotFound,
  categoriaDeleteBlocked,
} from '../../shared/errors/AppError.js';
import { AppError } from '../../shared/errors/AppError.js';
import {
  listarCategorias,
  buscarCategoria,
  inserirCategoria,
  atualizarCategoriaPorId,
  excluirCategoriaPorId,
  propagarNomePaiParaFilhas,
} from './categoriaRepository.js';
import { criarComIdDoAparelho, foiExcluidoNoHistorico, idDoAparelhoDe } from '../../shared/idempotency/idDoAparelho.js';
import { guardarNaLixeira } from '../lixeira/lixeiraGuardar.js';
import { vinculosQuePrendem } from '../vinculos/vinculosRegra.js';
import { renomearCategoriaNosProdutos } from '../produtos/nomesNoProduto.js';

export const ENTIDADE_SEQUENCIA = 'Categoria';
export const escopoDaNumeracao = () => ESCOPO_TENANT;

const textoOuNulo = (valor) => {
  if (typeof valor !== 'string') return valor === undefined ? undefined : null;
  const limpo = valor.trim();
  return limpo === '' ? null : limpo;
};

const inteiroOuNulo = (valor) => {
  if (valor === undefined) return undefined;
  if (valor === null || valor === '') return null;
  const n = Number(valor);
  return Number.isFinite(n) ? Math.trunc(n) : null;
};

/** @param {Record<string, unknown>} registro */
export const comoCategoriaPublica = (registro) => ({
  id: registro.id,
  numero_categoria: registro.numero_categoria,
  nome: registro.nome,
  categoria_pai_id: registro.categoria_pai_id ?? null,
  categoria_pai_nome: registro.categoria_pai_nome ?? null,
  descricao: registro.descricao ?? null,
  ordem: registro.ordem ?? null,
  ativo: registro.ativo,
  created_date:
    registro.createdAt instanceof Date ? registro.createdAt.toISOString() : registro.createdAt,
  updated_date:
    registro.updatedAt instanceof Date ? registro.updatedAt.toISOString() : registro.updatedAt,
});

const CAMPOS_EDITAVEIS = Object.freeze({
  nome: (v) => textoOuNulo(v),
  categoria_pai_id: (v) => textoOuNulo(v),
  descricao: (v) => textoOuNulo(v),
  ordem: (v) => inteiroOuNulo(v),
  ativo: (v) => (v === undefined ? undefined : Boolean(v)),
});

/** @param {Record<string, unknown>} entrada */
const camposDe = (entrada) => {
  /** @type {Record<string, unknown>} */
  const saida = {};
  for (const [campo, tratar] of Object.entries(CAMPOS_EDITAVEIS)) {
    if (!Object.prototype.hasOwnProperty.call(entrada, campo)) continue;
    const valor = tratar(entrada[campo]);
    if (valor !== undefined) saida[campo] = valor;
  }
  return saida;
};

const hierarquiaInvalida = (message) =>
  new AppError('REQUEST_VALIDATION_FAILED', message || 'hierarquia de categoria inválida');

/**
 * Rejeita auto-parentesco, descendência invertida e ciclos na cadeia de ancestrais.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {import('../../shared/auth/authContext.js').AuthContext} auth
 * @param {string} categoriaId registro sendo editado
 * @param {string | null} novoPaiId
 */
const validarNovaHierarquia = async (tx, auth, categoriaId, novoPaiId) => {
  if (!novoPaiId) return;
  if (novoPaiId === categoriaId) throw hierarquiaInvalida();

  const visitados = new Set();
  let atual = novoPaiId;
  while (atual) {
    if (atual === categoriaId) throw hierarquiaInvalida();
    if (visitados.has(atual)) throw hierarquiaInvalida();
    visitados.add(atual);
    const registro = await buscarCategoria(auth.clienteId, atual, tx);
    if (!registro) throw categoriaPaiNotFound();
    atual = registro.categoria_pai_id ?? null;
  }
};

const resolverPai = async (tx, auth, paiId, categoriaIdEmEdicao) => {
  if (!paiId) return { categoria_pai_id: null, categoria_pai_nome: null };
  if (categoriaIdEmEdicao) {
    await validarNovaHierarquia(tx, auth, categoriaIdEmEdicao, paiId);
  }
  const pai = await buscarCategoria(auth.clienteId, paiId, tx);
  if (!pai) throw categoriaPaiNotFound();
  return { categoria_pai_id: pai.id, categoria_pai_nome: pai.nome };
};

/** @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto */
export const listar = async (contexto) => {
  const auth = exigirAuthContext(contexto?.auth);
  const registros = await listarCategorias(auth.clienteId);
  return registros.map(comoCategoriaPublica);
};

/**
 * Id gerado no aparelho (D-PROD-308): repetir a MESMA criação (resposta perdida com o sinal fraco) devolve o registro
 * já criado. Sem id do aparelho, o servidor gera o id, como antes.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {Record<string, unknown>} entrada
 */
export const criar = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const { registro } = await criarComIdDoAparelho({
    id: idDoAparelhoDe(entrada?.id),
    clienteId: auth.clienteId,
    entidade: 'Categoria',
    buscar: async (id) => {
      const existente = await getPrismaClient().categoria.findUnique({ where: { id } });
      if (existente) return { cliente_id: existente.cliente_id, registro: existente.cliente_id === auth.clienteId ? comoCategoriaPublica(existente) : null };
      return (await foiExcluidoNoHistorico(auth.clienteId, 'Categoria', id)) ? { cliente_id: auth.clienteId, excluido: true, registro: null } : null;
    },
    criar: (id) => criarComId(contexto, auth, entrada, id),
  });
  return registro;
};

/**
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {import('../../shared/auth/authContext.js').AuthContext} auth
 * @param {Record<string, unknown>} entrada @param {string|null} idDoAparelho
 */
const criarComId = async (contexto, auth, entrada, idDoAparelho) => {
  const prisma = getPrismaClient();
  const campos = camposDe(entrada);

  const criada = await prisma.$transaction(async (tx) => {
    const pai = await resolverPai(tx, auth, campos.categoria_pai_id ?? null, null);
    const numero = await reservarNumero(tx, {
      clienteId: auth.clienteId,
      entidade: ENTIDADE_SEQUENCIA,
      escopoTipo: escopoDaNumeracao(),
    });

    const registro = await inserirCategoria(tx, {
      ...(idDoAparelho ? { id: idDoAparelho } : {}),
      ...campos,
      ...pai,
      cliente_id: auth.clienteId,
      numero_categoria: String(numero),
      nome: String(campos.nome),
    });

    const publica = comoCategoriaPublica(registro);
    await registrarEvento(
      contexto,
      { acao: 'create', entidade: 'Categoria', entidadeId: registro.id, dadosNovos: publica },
      tx
    );
    return publica;
  });

  return criada;
};

/** @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {string} id @param {Record<string, unknown>} entrada */
export const atualizar = async (contexto, id, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    const anterior = await buscarCategoria(auth.clienteId, id, tx);
    if (!anterior) throw categoriaNotFound();

    const campos = camposDe(entrada);
    if (Object.prototype.hasOwnProperty.call(campos, 'categoria_pai_id')) {
      const pai = await resolverPai(tx, auth, campos.categoria_pai_id ?? null, id);
      Object.assign(campos, pai);
    }

    const nomeAlterado =
      Object.prototype.hasOwnProperty.call(campos, 'nome') &&
      campos.nome !== undefined &&
      campos.nome !== anterior.nome;

    const registro = Object.keys(campos).length
      ? await atualizarCategoriaPorId(tx, auth.clienteId, id, campos)
      : anterior;

    if (nomeAlterado && registro.nome) {
      await propagarNomePaiParaFilhas(tx, auth.clienteId, id, registro.nome);
      await renomearCategoriaNosProdutos(tx, auth.clienteId, { de: anterior.nome, para: registro.nome });
    }

    const publica = comoCategoriaPublica(registro);
    await registrarEvento(
      contexto,
      {
        acao: 'update',
        entidade: 'Categoria',
        entidadeId: id,
        dadosAnteriores: comoCategoriaPublica(anterior),
        dadosNovos: publica,
      },
      tx
    );
    return publica;
  });
};

/** @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {string} id */
export const excluir = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();

  await prisma.$transaction(async (tx) => {
    const anterior = await buscarCategoria(auth.clienteId, id, tx);
    if (!anterior) throw categoriaNotFound();

    // D-PROD-770: subcategoria ou produto que usa a categoria (regra única dos vínculos).
    const [preso] = await vinculosQuePrendem(tx, auth.clienteId, 'Categoria', anterior);
    if (preso?.chave === 'subcategorias') throw categoriaDeleteBlocked();
    if (preso) throw categoriaDeleteBlocked('não é possível excluir categoria usada em produtos; troque a categoria dos produtos ou inative-a', { details: { id, vinculo: 'produtos', quantidade: preso.quantidade } });

    await guardarNaLixeira(contexto, tx, { entidade: 'Categoria', id });
    await excluirCategoriaPorId(tx, auth.clienteId, id);
    await registrarEvento(
      contexto,
      {
        acao: 'delete',
        entidade: 'Categoria',
        entidadeId: id,
        dadosAnteriores: comoCategoriaPublica(anterior),
      },
      tx
    );
  });
};

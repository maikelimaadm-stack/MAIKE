/**
 * Serviço de LocalEstoque (P5.2, D-PROD-48).
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { exigirVersaoEsperada, separarVersaoEsperada, travarParaEditar } from '../../shared/sincronizacao/versaoDoRegistro.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { reservarNumero, ESCOPO_TENANT } from '../sequencias/entidadeCodigoService.js';
import { AppError, localEstoqueDeleteBlocked, localEstoqueNotFound } from '../../shared/errors/AppError.js';
import {
  listarLocais,
  listarLocaisPagina,
  contarLocais,
  buscarLocal,
  inserirLocal,
  atualizarLocalPorId,
  excluirLocalPorId,
} from './localEstoqueRepository.js';
import {
  decodificarCursor,
  normalizarLimite,
  montarEnvelopeKeyset,
} from '../../shared/pagination/keysetCursor.js';
import { criarComIdDoAparelho, foiExcluidoNoHistorico, idDoAparelhoDe } from '../../shared/idempotency/idDoAparelho.js';
import { extrasParaGravar } from '../../plataforma/porta/camposExtras.js';
import { guardarNaLixeira } from '../lixeira/lixeiraGuardar.js';
import { vinculosQuePrendem } from '../vinculos/vinculosRegra.js';

export const ENTIDADE_SEQUENCIA = 'LocalEstoque';
export const escopoDaNumeracao = () => ESCOPO_TENANT;

const textoOuNulo = (valor) => {
  if (typeof valor !== 'string') return valor === undefined ? undefined : null;
  const limpo = valor.trim();
  return limpo === '' ? null : limpo;
};

/** @param {Record<string, unknown>} registro */
export const comoLocalPublico = (registro) => ({
  id: registro.id,
  numero_local: registro.numero_local,
  nome: registro.nome,
  descricao: registro.descricao ?? null,
  capacidade: registro.capacidade ?? null,
  ativo: registro.ativo,
  created_date:
    registro.createdAt instanceof Date ? registro.createdAt.toISOString() : registro.createdAt,
  updated_date:
    registro.updatedAt instanceof Date ? registro.updatedAt.toISOString() : registro.updatedAt,
});

const CAMPOS_EDITAVEIS = Object.freeze({
  nome: (v) => textoOuNulo(v),
  descricao: (v) => textoOuNulo(v),
  capacidade: (v) => textoOuNulo(v),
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

/** @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto */
export const listar = async (contexto) => {
  const auth = exigirAuthContext(contexto?.auth);
  const registros = await listarLocais(auth.clienteId);
  return registros.map(comoLocalPublico);
};

/**
 * Listagem paginada keyset — motor Base1 (D-PROD-55). Escopo tenant (sem empresa_id).
 * @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {Record<string, unknown>} query
 */
export const listarPagina = async (contexto, query = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const limit = normalizarLimite(query.limit);
  const q = typeof query.q === 'string' ? query.q : null;
  let ativo = null;
  if (query.ativo === true || query.ativo === 'true' || query.ativo === '1') ativo = true;
  if (query.ativo === false || query.ativo === 'false' || query.ativo === '0') ativo = false;

  const cursorBruto = typeof query.cursor === 'string' ? query.cursor : null;
  const cursor = cursorBruto ? decodificarCursor(cursorBruto) : null;
  if (cursorBruto && !cursor) {
    throw new AppError('REQUEST_VALIDATION_FAILED', 'cursor inválido', { details: { field: 'cursor', reason: 'cursor_invalido' } });
  }

  const filtro = { q, ativo, cursor, limit };
  const [registros, total] = await Promise.all([
    listarLocaisPagina(auth.clienteId, filtro),
    contarLocais(auth.clienteId, { q, ativo }),
  ]);

  return montarEnvelopeKeyset({
    registros,
    limit,
    total,
    mapItem: comoLocalPublico,
  });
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
    entidade: 'LocalEstoque',
    buscar: async (id) => {
      const existente = await getPrismaClient().localEstoque.findUnique({ where: { id } });
      if (existente) return { cliente_id: existente.cliente_id, registro: existente.cliente_id === auth.clienteId ? comoLocalPublico(existente) : null };
      return (await foiExcluidoNoHistorico(auth.clienteId, 'LocalEstoque', id)) ? { cliente_id: auth.clienteId, excluido: true, registro: null } : null;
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

  const criado = await prisma.$transaction(async (tx) => {
    const extras = await extrasParaGravar(tx, contexto, 'local_estoque', entrada, {});
    const numero = await reservarNumero(tx, {
      clienteId: auth.clienteId,
      entidade: ENTIDADE_SEQUENCIA,
      escopoTipo: escopoDaNumeracao(),
    });

    const registro = await inserirLocal(tx, {
      ...(idDoAparelho ? { id: idDoAparelho } : {}),
      ...campos,
      ...extras.dados,
      cliente_id: auth.clienteId,
      numero_local: String(numero),
      nome: String(campos.nome),
    });

    const publico = comoLocalPublico(registro);
    await registrarEvento(
      contexto,
      { acao: 'create', entidade: 'LocalEstoque', entidadeId: registro.id, dadosNovos: { ...publico, ...extras.depois } },
      tx
    );
    return publico;
  });

  return criado;
};

/** @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {string} id @param {Record<string, unknown>} entrada */
export const atualizar = async (contexto, id, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    const { versaoEsperada, resto } = separarVersaoEsperada(entrada);
    await travarParaEditar(tx, 'LocalEstoque', auth.clienteId, id);
    const anterior = await buscarLocal(auth.clienteId, id, tx);
    if (!anterior) throw localEstoqueNotFound();

    const campos = camposDe(resto);
    await exigirVersaoEsperada(tx, { clienteId: auth.clienteId, entidade: 'LocalEstoque', registro: anterior, versaoEsperada, rotulo: 'o local de estoque', pedido: campos });
    const extras = await extrasParaGravar(tx, contexto, 'local_estoque', entrada, { id });
    const dados = { ...campos, ...extras.dados };
    const registro = Object.keys(dados).length
      ? await atualizarLocalPorId(tx, auth.clienteId, id, dados)
      : anterior;

    const publico = comoLocalPublico(registro);
    await registrarEvento(
      contexto,
      {
        acao: 'update',
        entidade: 'LocalEstoque',
        entidadeId: id,
        dadosAnteriores: { ...comoLocalPublico(anterior), ...extras.antes },
        dadosNovos: { ...publico, ...extras.depois },
      },
      tx
    );
    return publico;
  });
};

/** grupo da regra de vínculos → `details.motivo` da recusa (nomes do contrato) */
const LOCAL_PRESO_POR = Object.freeze(/** @type {Record<string, string>} */ ({
  produtos: 'produtos_vinculados',
  movimentacoes_estoque: 'movimentacoes_vinculadas',
  saldo_estoque: 'saldo_em_estoque',
  lancamentos_financeiros: 'lancamentos_financeiros_vinculados',
}));

/** @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {string} id */
export const excluir = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();

  await prisma.$transaction(async (tx) => {
    const anterior = await buscarLocal(auth.clienteId, id, tx);
    if (!anterior) throw localEstoqueNotFound();

    const [preso] = await vinculosQuePrendem(tx, auth.clienteId, 'LocalEstoque', anterior); // D-PROD-770
    if (preso) throw localEstoqueDeleteBlocked(LOCAL_PRESO_POR[preso.chave] ?? preso.chave, { details: { id } });

    // D-PROD-578: o ponto de reposição dos produtos neste depósito é do cadastro: sai junto.
    await guardarNaLixeira(contexto, tx, { entidade: 'LocalEstoque', id });
    await tx.produtoReposicaoLocal.deleteMany({ where: { cliente_id: auth.clienteId, local_estoque_id: id } });
    await excluirLocalPorId(tx, auth.clienteId, id);
    await registrarEvento(
      contexto,
      {
        acao: 'delete',
        entidade: 'LocalEstoque',
        entidadeId: id,
        dadosAnteriores: comoLocalPublico(anterior),
      },
      tx
    );
  });
};

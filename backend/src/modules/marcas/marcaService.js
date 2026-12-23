/**
 * Serviço de Marca (P4.4-Marcas, D-PROD-42).
 *
 * Tenant do `auth_context`; numeração por `EntidadeCodigoSequencia` na mesma
 * transação da criação; nome normalizado em maiúsculas para paridade com o
 * cadastro Base1.
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { exigirVersaoEsperada, separarVersaoEsperada, travarParaEditar } from '../../shared/sincronizacao/versaoDoRegistro.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { reservarNumero, ESCOPO_TENANT } from '../sequencias/entidadeCodigoService.js';
import { marcaNotFound, marcaNomeConflito } from '../../shared/errors/AppError.js';
import {
  listarMarcasPagina,
  contarMarcas,
  buscarMarca,
  existeMarcaComNome,
  inserirMarca,
  atualizarMarcaPorId,
  excluirMarcaPorId,
} from './marcaRepository.js';
import {
  decodificarCursor,
  normalizarLimite,
  montarEnvelopeKeyset,
} from '../../shared/pagination/keysetCursor.js';
import { AppError } from '../../shared/errors/AppError.js';
import { criarComIdDoAparelho, foiExcluidoNoHistorico, idDoAparelhoDe } from '../../shared/idempotency/idDoAparelho.js';
import { exigirEmpresaDoCadastro, exigirEmpresaSeMudou } from '../gestao/gestaoComum.js';
import { guardarNaLixeira } from '../lixeira/lixeiraGuardar.js';
import { vinculosQuePrendem } from '../vinculos/vinculosRegra.js';
import { renomearMarcaNosProdutos } from '../produtos/nomesNoProduto.js';

export const ENTIDADE_SEQUENCIA = 'Marca';

export const escopoDaNumeracao = () => ESCOPO_TENANT;

const textoOuNulo = (valor) => {
  if (typeof valor !== 'string') return valor === undefined ? undefined : null;
  const limpo = valor.trim();
  return limpo === '' ? null : limpo;
};

/** Nome de negócio: maiúsculas, sem espaços nas pontas. */
const normalizarNome = (valor) => {
  const limpo = textoOuNulo(valor);
  if (limpo === undefined || limpo === null) return limpo;
  return limpo.toUpperCase();
};

/** @param {Record<string, unknown>} registro */
export const comoMarcaPublica = (registro) => ({
  id: registro.id,
  empresa_id: registro.empresa_id,
  numero_marca: registro.numero_marca,
  nome: registro.nome,
  descricao: registro.descricao ?? null,
  ativo: registro.ativo,
  created_date:
    registro.createdAt instanceof Date ? registro.createdAt.toISOString() : registro.createdAt,
  updated_date:
    registro.updatedAt instanceof Date ? registro.updatedAt.toISOString() : registro.updatedAt,
});

const CAMPOS_EDITAVEIS = Object.freeze({
  empresa_id: (v) => textoOuNulo(v),
  nome: (v) => normalizarNome(v),
  descricao: (v) => {
    const limpo = textoOuNulo(v);
    if (limpo === undefined) return undefined;
    if (limpo === null) return null;
    return limpo.toUpperCase();
  },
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

/**
 * Lista paginada por keyset (D-PROD-54).
 *
 * @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {Record<string, unknown>} [query]
 * @returns {Promise<{
 *   items: ReturnType<typeof comoMarcaPublica>[],
 *   next_cursor: string|null,
 *   has_more: boolean,
 *   total: number,
 *   limit: number,
 * }>}
 */
export const listar = async (contexto, query = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const limit = normalizarLimite(query.limit);
  const empresaId =
    typeof query.empresa_id === 'string' && query.empresa_id.trim()
      ? query.empresa_id.trim()
      : null;
  const q = typeof query.q === 'string' ? query.q : null;
  let ativo = null;
  if (query.ativo === true || query.ativo === 'true' || query.ativo === '1') ativo = true;
  if (query.ativo === false || query.ativo === 'false' || query.ativo === '0') ativo = false;

  const cursorBruto = typeof query.cursor === 'string' ? query.cursor : null;
  const cursor = cursorBruto ? decodificarCursor(cursorBruto) : null;
  if (cursorBruto && !cursor) {
    throw new AppError('REQUEST_VALIDATION_FAILED', 'cursor inválido', { details: { field: 'cursor', reason: 'cursor_invalido' } });
  }

  const filtro = { empresaId, q, ativo, cursor, limit };
  const [registros, total] = await Promise.all([
    listarMarcasPagina(auth.clienteId, filtro),
    // total ignora cursor — tamanho do conjunto filtrado
    contarMarcas(auth.clienteId, { empresaId, q, ativo }),
  ]);

  return montarEnvelopeKeyset({
    registros,
    limit,
    total,
    mapItem: comoMarcaPublica,
  });
};

/**
 * Id gerado no aparelho (D-PROD-308): repetir a MESMA criação (resposta perdida com o sinal fraco) devolve a marca já
 * criada — e não `MARCA_NOME_CONFLITO` com ela mesma. Sem id do aparelho, o servidor gera o id, como antes.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {Record<string, unknown>} entrada
 */
export const criar = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const { registro } = await criarComIdDoAparelho({
    id: idDoAparelhoDe(entrada?.id),
    clienteId: auth.clienteId,
    entidade: 'Marca',
    buscar: async (id) => {
      const existente = await getPrismaClient().marca.findUnique({ where: { id } });
      if (existente) return { cliente_id: existente.cliente_id, registro: existente.cliente_id === auth.clienteId ? comoMarcaPublica(existente) : null };
      return (await foiExcluidoNoHistorico(auth.clienteId, 'Marca', id)) ? { cliente_id: auth.clienteId, excluido: true, registro: null } : null;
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
    const empresaId = await exigirEmpresaDoCadastro(tx, auth.clienteId, campos.empresa_id);
    const nome = String(campos.nome);
    if (await existeMarcaComNome(auth.clienteId, empresaId, nome, undefined, tx)) {
      throw marcaNomeConflito();
    }

    const numero = await reservarNumero(tx, {
      clienteId: auth.clienteId,
      entidade: ENTIDADE_SEQUENCIA,
      escopoTipo: escopoDaNumeracao(),
    });

    const registro = await inserirMarca(tx, {
      ...(idDoAparelho ? { id: idDoAparelho } : {}),
      ...campos,
      cliente_id: auth.clienteId,
      numero_marca: String(numero),
    });

    const publica = comoMarcaPublica(registro);

    await registrarEvento(
      contexto,
      {
        acao: 'create',
        entidade: 'Marca',
        entidadeId: registro.id,
        dadosNovos: publica,
      },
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
    const { versaoEsperada, resto } = separarVersaoEsperada(entrada);
    await travarParaEditar(tx, 'Marca', auth.clienteId, id);
    const anterior = await buscarMarca(auth.clienteId, id, tx);
    if (!anterior) throw marcaNotFound();

    const campos = camposDe(resto);
    await exigirVersaoEsperada(tx, { clienteId: auth.clienteId, entidade: 'Marca', registro: anterior, versaoEsperada, rotulo: 'a marca', pedido: campos });
    await exigirEmpresaSeMudou(tx, auth.clienteId, campos.empresa_id, anterior.empresa_id);
    if (campos.nome && campos.nome !== anterior.nome) {
      const empresa = String(campos.empresa_id ?? anterior.empresa_id);
      const nome = String(campos.nome);
      if (await existeMarcaComNome(auth.clienteId, empresa, nome, id, tx)) {
        throw marcaNomeConflito();
      }
    }

    const registro = Object.keys(campos).length
      ? await atualizarMarcaPorId(tx, auth.clienteId, id, campos)
      : anterior;
    // A marca que mudou de fazenda não leva os produtos da fazenda antiga.
    if (registro.nome !== anterior.nome && registro.empresa_id === anterior.empresa_id) {
      await renomearMarcaNosProdutos(tx, auth.clienteId, { empresaId: anterior.empresa_id, de: anterior.nome, para: registro.nome });
    }

    const publica = comoMarcaPublica(registro);

    await registrarEvento(
      contexto,
      {
        acao: 'update',
        entidade: 'Marca',
        entidadeId: id,
        dadosAnteriores: comoMarcaPublica(anterior),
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
    const anterior = await buscarMarca(auth.clienteId, id, tx);
    if (!anterior) throw marcaNotFound();
    // D-PROD-770: a marca usada em produto da fazenda não sai (o produto guarda o nome dela).
    const [preso] = await vinculosQuePrendem(tx, auth.clienteId, 'Marca', anterior);
    if (preso) throw new AppError('MARCA_DELETE_BLOCKED', 'não é possível excluir marca usada em produtos; troque a marca dos produtos ou inative-a', { details: { id, vinculo: 'produtos', quantidade: preso.quantidade } });

    await guardarNaLixeira(contexto, tx, { entidade: 'Marca', id });
    await excluirMarcaPorId(tx, auth.clienteId, id);

    await registrarEvento(
      contexto,
      {
        acao: 'delete',
        entidade: 'Marca',
        entidadeId: id,
        dadosAnteriores: comoMarcaPublica(anterior),
      },
      tx
    );
  });
};

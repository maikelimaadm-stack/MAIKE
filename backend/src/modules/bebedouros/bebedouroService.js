/**
 * Serviço de Bebedouro (P5.4).
 */
import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { exigirVersaoEsperada, separarVersaoEsperada, travarParaEditar } from '../../shared/sincronizacao/versaoDoRegistro.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { exigirSomenteColunasGravaveis } from '../../shared/prisma/colunasGravaveis.js';
import { criarComIdDoAparelho, foiExcluidoNoHistorico, idDoAparelhoDe } from '../../shared/idempotency/idDoAparelho.js';
import {
  listarRegistros,
  buscarRegistro,
  inserirRegistro,
  atualizarRegistroPorId,
  excluirRegistroPorId,
  motivosHistoricoBebedouro,
} from './bebedouroRepository.js';
import { exigirEmpresaDoCadastro, exigirEmpresaSeMudou } from '../gestao/gestaoComum.js';
import { exigirPontoDoMapaDaFazenda, exigirSetorEPastosDaFazenda } from '../gestao/ligacoesDaFazenda.js';
import { guardarNaLixeira } from '../lixeira/lixeiraGuardar.js';

const erroNaoEncontrado = () => new AppError('BEBEDOURO_NOT_FOUND', 'Bebedouro não encontrado');

/**
 * Recusa de exclusão: o bebedouro tem lançamentos ou avaliações de sanidade
 * (`details.motivos`). Inative em vez de excluir; nada é apagado.
 * @param {string} id @param {string[]} motivos
 */
export const erroBebedouroComHistorico = (id, motivos) =>
  new AppError(
    'BEBEDOURO_COM_HISTORICO',
    'não é possível excluir o bebedouro: ele tem lançamentos ou avaliações de sanidade',
    { details: { id, motivos } }
  );

/** @param {Record<string, unknown>} registro */
export const comoPublico = (registro) => {
  // eslint-disable-next-line no-unused-vars -- tenant não exposto na API pública
  const { createdAt, updatedAt, cliente_id, ...resto } = registro;
  return {
    ...resto,
    created_date: createdAt instanceof Date ? createdAt.toISOString() : createdAt,
    updated_date: updatedAt instanceof Date ? updatedAt.toISOString() : updatedAt,
  };
};

/** @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto */
export const listar = async (contexto, filtros = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const registros = await listarRegistros(auth.clienteId, filtros);
  return registros.map(comoPublico);
};

/** Nome e tipo são obrigatórios no banco; sem um deles, a recusa diz qual. @param {Record<string, unknown>} dados */
const exigirNomeETipo = (dados) => {
  const campo = ['nome', 'tipo'].find((c) => dados[c] === undefined || dados[c] === null);
  if (campo) throw new AppError('REQUEST_VALIDATION_FAILED', `informe o ${campo} do bebedouro`, { details: { entidade: 'Bebedouro', field: campo, reason: 'obrigatorio' } });
};

/**
 * Id gerado no aparelho (D-PROD-308): repetir a MESMA criação (resposta perdida com o sinal fraco) devolve o bebedouro
 * já criado. Sem id do aparelho (ou com id que não é UUID, descartado como eco do servidor), o servidor gera o id.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {Record<string, unknown>} entrada
 */
export const criar = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const { registro } = await criarComIdDoAparelho({
    id: idDoAparelhoDe(entrada?.id),
    clienteId: auth.clienteId,
    entidade: 'Bebedouro',
    buscar: async (id) => {
      const existente = await getPrismaClient().bebedouro.findUnique({ where: { id } });
      if (existente) return { cliente_id: existente.cliente_id, registro: existente.cliente_id === auth.clienteId ? comoPublico(existente) : null };
      return (await foiExcluidoNoHistorico(auth.clienteId, 'Bebedouro', id)) ? { cliente_id: auth.clienteId, excluido: true, registro: null } : null;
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
  const criado = await prisma.$transaction(async (tx) => {
    /** @type {Record<string, unknown>} */
    const dados = { ...exigirSomenteColunasGravaveis('Bebedouro', entrada), cliente_id: auth.clienteId };
    exigirNomeETipo(dados);
    await exigirEmpresaDoCadastro(tx, auth.clienteId, dados.empresa_id);
    await exigirSetorEPastosDaFazenda(tx, auth.clienteId, { dados, campoDoPasto: 'pasto_id' });
    await exigirPontoDoMapaDaFazenda(tx, auth.clienteId, { dados });

    const registro = await inserirRegistro(tx, idDoAparelho ? { ...dados, id: idDoAparelho } : dados);
    await registrarEvento(
      contexto,
      { acao: 'create', entidade: 'Bebedouro', entidadeId: registro.id, dadosNovos: comoPublico(registro) },
      tx
    );
    return registro;
  });
  return comoPublico(criado);
};

export const atualizar = async (contexto, id, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const atualizado = await prisma.$transaction(async (tx) => {
    const { versaoEsperada, resto } = separarVersaoEsperada(entrada);
    await travarParaEditar(tx, 'Bebedouro', auth.clienteId, id);
    const existente = await buscarRegistro(auth.clienteId, id, tx);
    if (!existente) throw erroNaoEncontrado();
    const dados = exigirSomenteColunasGravaveis('Bebedouro', resto);
    await exigirVersaoEsperada(tx, { clienteId: auth.clienteId, entidade: 'Bebedouro', registro: existente, versaoEsperada, rotulo: 'o bebedouro', pedido: dados });
    await exigirEmpresaSeMudou(tx, auth.clienteId, dados.empresa_id, existente.empresa_id);
    await exigirSetorEPastosDaFazenda(tx, auth.clienteId, { dados, campoDoPasto: 'pasto_id', existente });
    await exigirPontoDoMapaDaFazenda(tx, auth.clienteId, { dados, existente });
    const registro = await atualizarRegistroPorId(tx, auth.clienteId, id, dados);
    await registrarEvento(
      contexto,
      {
        acao: 'update',
        entidade: 'Bebedouro',
        entidadeId: id,
        dadosAnteriores: comoPublico(existente),
        dadosNovos: comoPublico(registro),
      },
      tx
    );
    return registro;
  });
  return comoPublico(atualizado);
};

/** Elegibilidade de exclusão (só leitura): `{ id, pode_excluir, motivos }`. */
export const elegibilidadeExclusao = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const existente = await buscarRegistro(auth.clienteId, id);
  if (!existente) throw erroNaoEncontrado();
  const motivos = await motivosHistoricoBebedouro(getPrismaClient(), auth.clienteId, id);
  return { id, pode_excluir: motivos.length === 0, motivos };
};

export const excluir = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  await prisma.$transaction(async (tx) => {
    const existente = await buscarRegistro(auth.clienteId, id, tx);
    if (!existente) throw erroNaoEncontrado();
    const motivos = await motivosHistoricoBebedouro(tx, auth.clienteId, id);
    if (motivos.length) throw erroBebedouroComHistorico(id, motivos);
    await guardarNaLixeira(contexto, tx, { entidade: 'Bebedouro', id });
    await excluirRegistroPorId(tx, auth.clienteId, id);
    await registrarEvento(
      contexto,
      { acao: 'delete', entidade: 'Bebedouro', entidadeId: id, dadosAnteriores: comoPublico(existente) },
      tx
    );
  });
};

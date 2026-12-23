/**
 * Serviço de BebedouroHistorico (P5.5).
 *
 * D-PROD-137 (frente M4a) — duas regras que antes viviam só no navegador:
 *  - BEB-03: todo lançamento pertence a um Bebedouro CADASTRADO do tenant
 *    (auth_context) e da mesma empresa do documento. Sem isso o "Lançar" de um
 *    ponto BEBEDOURO sem cadastro gravava um histórico órfão — que nenhuma tela
 *    mostra (ambas filtram por `bebedouro_id`) — e a tela dizia "registrado";
 *  - BEB-02: só o lançamento mais RECENTE de um bebedouro pode ser excluído,
 *    a mesma regra da linha do tempo (só o índice 0 tem "Excluir"). Apagar um
 *    antigo reescrevia o passado (e a "próxima limpeza/inspeção" calculada).
 *
 * D-PROD-691: com `operation_id`, a criação é idempotente (`OperacaoIdempotente`): o reenvio do aparelho que ficou sem
 * internet devolve o MESMO lançamento. O código não entra no documento. Sem ele (app antigo), cria como antes. Excluir
 * marca o recibo: o reenvio recebe 409 `IDEMPOTENCY_EFEITO_EXCLUIDO` em vez de trazer o lançamento de volta.
 */
import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { STATUS_EXCLUIDO, executarComIdempotencia, fingerprintDePayload } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { documentoComoPublico, montarDocumento } from '../../shared/jsonDocument/jsonDocumentPublic.js';
import { exigirEmpresaDoDocumentoEditado, exigirEmpresaDosDocumentos } from '../../shared/jsonDocument/empresaDoDocumento.js';
import { buscarRegistro as buscarBebedouro } from '../bebedouros/bebedouroRepository.js';
import {
  listarRegistros,
  buscarRegistro,
  inserirRegistro,
  atualizarRegistroPorId,
  excluirRegistroPorId,
  buscarLancamentoPosterior,
} from './bebedouroHistoricoRepository.js';
import { guardarNaLixeira } from '../lixeira/lixeiraGuardar.js';
import { hojeOuReserva } from '../rebanhoLedger/rebanhoLedgerTempo.js';

const ENTIDADE = 'BebedouroHistorico';
const TIPO_OPERACAO_CRIAR = 'bebedouro_historico_criar';
const erroNaoEncontrado = () => new AppError('BEBEDOUROHISTORICO_NOT_FOUND', 'BebedouroHistorico não encontrado');
// Inexistente, de outro tenant ou de outra empresa: a MESMA resposta (sem oráculo de existência).
const erroBebedouroNaoEncontrado = () => new AppError('BEBEDOURO_NOT_FOUND', 'bebedouro não encontrado nesta fazenda');
const erroSomenteUltimo = (bebedouroId) =>
  new AppError('BEBEDOUROHISTORICO_SOMENTE_ULTIMO', 'só o lançamento mais recente do bebedouro pode ser excluído', {
    details: { bebedouro_id: bebedouroId },
  });

/**
 * BEB-03: o documento (já montado, com `empresa_id` da coluna) cita um
 * Bebedouro do tenant e da mesma empresa. O nome gravado passa a ser o do
 * cadastro — o corpo do cliente não decide a qual bebedouro o lançamento "diz"
 * pertencer.
 * @template {{ empresa_id: string, dados: Record<string, unknown> }} T
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {T} documento
 * @returns {Promise<T>}
 */
const exigirBebedouroDoDocumento = async (tx, clienteId, documento) => {
  const bruto = documento.dados?.bebedouro_id;
  if (typeof bruto !== 'string' || !bruto.trim()) {
    throw new AppError('REQUEST_VALIDATION_FAILED', 'bebedouro_id é obrigatório: o lançamento precisa de um bebedouro cadastrado', {
      details: { field: 'bebedouro_id', reason: typeof bruto === 'string' || bruto === undefined || bruto === null ? 'required' : 'invalid' },
    });
  }
  const bebedouro = await buscarBebedouro(clienteId, bruto.trim(), tx);
  if (!bebedouro || bebedouro.empresa_id !== documento.empresa_id) throw erroBebedouroNaoEncontrado();
  return /** @type {T} */ ({ ...documento, dados: { ...documento.dados, bebedouro_id: bebedouro.id, bebedouro_nome: bebedouro.nome } });
};

const CAMPOS_SEM_NEGATIVO = Object.freeze({ custo: 'o custo', quantidade_utilizada: 'a quantidade', escore_agua: 'o escore da água' });
const valorInvalido = (field, reason, mensagem, extra = {}) =>
  new AppError('REQUEST_VALIDATION_FAILED', `${mensagem}; nada foi gravado`, { details: { field, reason, ...extra } });

/**
 * Custo, quantidade e escore não são negativos, e só entra lançamento já feito (até hoje na fazenda). Na edição confere só
 * o que mudou: o registro antigo continua editável nos outros campos.
 * @param {any} tx @param {string} clienteId @param {{ empresa_id: string, dados: Record<string, any> }} documento @param {Record<string, any>} [antes]
 */
const conferirValores = async (tx, clienteId, { empresa_id, dados }, antes = {}) => {
  for (const [campo, nome] of Object.entries(CAMPOS_SEM_NEGATIVO)) {
    if (dados?.[campo] !== antes?.[campo] && Number(dados?.[campo]) < 0) throw valorInvalido(campo, 'negativo', `${nome} não pode ser negativo`);
  }
  const diaDe = (/** @type {any} */ v) => String(v ?? '').slice(0, 10);
  const dia = diaDe(dados?.data_lancamento);
  if (!dia || dia === diaDe(antes?.data_lancamento)) return;
  const { hoje } = await hojeOuReserva(tx, clienteId, empresa_id);
  if (dia > hoje) throw valorInvalido('data_lancamento', 'data_futura', `a data ${dia} é posterior a hoje (${hoje}) na fazenda`, { hoje });
};

export const listar = async (contexto, filtros = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const registros = await listarRegistros(auth.clienteId, filtros);
  return registros.map(documentoComoPublico);
};

/** @param {import('@prisma/client').Prisma.TransactionClient} tx @param {any} contexto @param {string} clienteId @param {Record<string, unknown>} entrada */
const gravarNovo = async (tx, contexto, clienteId, entrada) => {
  const documento = montarDocumento(clienteId, entrada);
  await exigirEmpresaDosDocumentos(tx, clienteId, [documento]);
  const dados = await exigirBebedouroDoDocumento(tx, clienteId, documento);
  await conferirValores(tx, clienteId, dados);
  const registro = await inserirRegistro(tx, dados);
  await registrarEvento(
    contexto,
    { acao: 'create', entidade: ENTIDADE, entidadeId: registro.id, dadosNovos: documentoComoPublico(registro) },
    tx
  );
  return documentoComoPublico(registro);
};

export const criar = async (contexto, corpo) => {
  const auth = exigirAuthContext(contexto?.auth);
  const { operation_id: codigo, ...entrada } = /** @type {Record<string, unknown>} */ (corpo ?? {});
  const prisma = getPrismaClient();
  if (codigo === undefined || codigo === null) return prisma.$transaction((tx) => gravarNovo(tx, contexto, auth.clienteId, entrada));
  if (typeof codigo !== 'string' || !/^[A-Za-z0-9:_-]{8,128}$/.test(codigo)) {
    throw new AppError('REQUEST_VALIDATION_FAILED', 'operation_id inválido', { details: { field: 'operation_id', reason: 'format' } });
  }
  const idem = await prisma.$transaction((tx) =>
    executarComIdempotencia(tx, {
      clienteId: auth.clienteId,
      operationKey: codigo,
      tipoOperacao: TIPO_OPERACAO_CRIAR,
      // A ordem das chaves não pode mudar o resultado: o aparelho guarda e reenvia o mesmo conteúdo.
      fingerprint: fingerprintDePayload(Object.entries(entrada).sort(([x], [y]) => (x < y ? -1 : 1))),
      executar: async () => ({ httpStatus: 201, body: /** @type {Record<string, unknown>} */ (await gravarNovo(tx, contexto, auth.clienteId, entrada)) }),
    })
  );
  return idem.body;
};

export const criarEmLote = async (contexto, registros) => {
  const auth = exigirAuthContext(contexto?.auth);
  if (!Array.isArray(registros) || registros.length === 0) {
    throw new AppError('REQUEST_VALIDATION_FAILED', 'lista vazia');
  }
  const prisma = getPrismaClient();
  const criados = await prisma.$transaction(async (tx) => {
    const saida = [];
    const documentos = registros.map((entrada) => montarDocumento(auth.clienteId, entrada));
    await exigirEmpresaDosDocumentos(tx, auth.clienteId, documentos);
    for (const documento of documentos) {
      const dados = await exigirBebedouroDoDocumento(tx, auth.clienteId, documento);
      await conferirValores(tx, auth.clienteId, dados);
      const registro = await inserirRegistro(tx, dados);
      saida.push(registro);
    }
    return saida;
  });
  return criados.map(documentoComoPublico);
};

export const atualizar = async (contexto, id, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const atualizado = await prisma.$transaction(async (tx) => {
    const existente = await buscarRegistro(auth.clienteId, id, tx);
    if (!existente) throw erroNaoEncontrado();
    let patch = montarDocumento(auth.clienteId, { ...documentoComoPublico(existente), ...entrada }, { atualizacao: true, id, dadosAnteriores: existente.dados });
    await exigirEmpresaDoDocumentoEditado(tx, auth.clienteId, patch, existente);
    // BEB-03: o PATCH não pode religar o lançamento a um bebedouro alheio (ou
    // a nenhum). Registro legado sem vínculo continua editável nos demais campos.
    const tinhaVinculo = typeof /** @type {any} */ (existente.dados)?.bebedouro_id === 'string';
    const entradaObj = /** @type {Record<string, unknown>} */ (entrada ?? {});
    if ('bebedouro_id' in entradaObj || ('empresa_id' in entradaObj && tinhaVinculo)) {
      patch = await exigirBebedouroDoDocumento(tx, auth.clienteId, patch);
    }
    await conferirValores(tx, auth.clienteId, /** @type {any} */ (patch), /** @type {any} */ (existente.dados) ?? {});
    const registro = await atualizarRegistroPorId(tx, auth.clienteId, id, patch);
    await registrarEvento(
      contexto,
      {
        acao: 'update',
        entidade: ENTIDADE,
        entidadeId: id,
        dadosAnteriores: documentoComoPublico(existente),
        dadosNovos: documentoComoPublico(registro),
      },
      tx
    );
    return registro;
  });
  return documentoComoPublico(atualizado);
};

export const excluir = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  await prisma.$transaction(async (tx) => {
    const existente = await buscarRegistro(auth.clienteId, id, tx);
    if (!existente) throw erroNaoEncontrado();
    // BEB-02: só o último do bebedouro (mesma ordem da listagem). Um órfão
    // legado (sem `bebedouro_id`) não está em linha do tempo nenhuma: pode ser
    // limpo sem reescrever a história de bebedouro algum.
    const bebedouroId = /** @type {any} */ (existente.dados)?.bebedouro_id;
    if (typeof bebedouroId === 'string' && bebedouroId) {
      const posterior = await buscarLancamentoPosterior(tx, auth.clienteId, existente, bebedouroId);
      if (posterior) throw erroSomenteUltimo(bebedouroId);
    }
    await guardarNaLixeira(contexto, tx, { entidade: ENTIDADE, id });
    await excluirRegistroPorId(tx, auth.clienteId, id);
    await tx.operacaoIdempotente.updateMany({
      where: { cliente_id: auth.clienteId, tipo_operacao: TIPO_OPERACAO_CRIAR, status: 'committed', response_json: { path: ['id'], equals: id } },
      data: { status: STATUS_EXCLUIDO },
    });
    await registrarEvento(
      contexto,
      { acao: 'delete', entidade: ENTIDADE, entidadeId: id, dadosAnteriores: documentoComoPublico(existente) },
      tx
    );
  });
};

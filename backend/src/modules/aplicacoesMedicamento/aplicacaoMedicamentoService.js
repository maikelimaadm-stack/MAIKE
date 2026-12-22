/**
 * Serviço de AplicacaoMedicamento (P5.5).
 */
import { exigirLotesDosDocumentos } from '../../shared/lotes/loteVivo.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { documentoComoPublico, montarDocumento } from '../../shared/jsonDocument/jsonDocumentPublic.js';
import { exigirEmpresaDoDocumentoEditado, exigirEmpresaDosDocumentos } from '../../shared/jsonDocument/empresaDoDocumento.js';
import { conferirVersaoDoDocumento, travarDocumento } from '../../shared/jsonDocument/versaoDoDocumento.js';
import {
  listarRegistros,
  buscarRegistro,
  inserirRegistro,
  atualizarRegistroPorId,
  excluirRegistroPorId,
} from './aplicacaoMedicamentoRepository.js';
import { guardarNaLixeira } from '../lixeira/lixeiraGuardar.js';

const ENTIDADE = 'AplicacaoMedicamento';
const erroNaoEncontrado = () => new AppError('APLICACAOMEDICAMENTO_NOT_FOUND', 'AplicacaoMedicamento não encontrado');

export const listar = async (contexto, filtros = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const registros = await listarRegistros(auth.clienteId, filtros);
  return registros.map(documentoComoPublico);
};

export const criar = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const criado = await prisma.$transaction(async (tx) => {
    const dados = montarDocumento(auth.clienteId, entrada);
    await exigirEmpresaDosDocumentos(tx, auth.clienteId, [dados]);
    // Lote excluído do cadastro não recebe registro novo (MAIKE-LOTES-R1).
    await exigirLotesDosDocumentos(tx, auth.clienteId, [dados.dados], { origens: true });
    const registro = await inserirRegistro(tx, dados);
    await registrarEvento(
      contexto,
      { acao: 'create', entidade: ENTIDADE, entidadeId: registro.id, dadosNovos: documentoComoPublico(registro) },
      tx
    );
    return registro;
  });
  return documentoComoPublico(criado);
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
    for (const dados of documentos) {
      // Lote excluído do cadastro não recebe registro novo (MAIKE-LOTES-R1).
      await exigirLotesDosDocumentos(tx, auth.clienteId, [dados.dados], { origens: true });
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
    // A linha travada antes de ler: a versão conferida é a que vai ser sobrescrita.
    await travarDocumento(tx, ENTIDADE, auth.clienteId, id);
    const existente = await buscarRegistro(auth.clienteId, id, tx);
    if (!existente) throw erroNaoEncontrado();
    // `versao_esperada` (o `updated_date` que a pessoa viu): outra edição depois dela → 409, nada gravado.
    const pedido = await conferirVersaoDoDocumento(tx, { clienteId: auth.clienteId, entidade: ENTIDADE, existente, entrada, rotulo: 'o registro da aplicação de medicamento' });
    const patch = montarDocumento(auth.clienteId, { ...documentoComoPublico(existente), ...pedido }, { atualizacao: true, id, dadosAnteriores: existente.dados });
    await exigirEmpresaDoDocumentoEditado(tx, auth.clienteId, patch, existente);
    await exigirLotesDosDocumentos(tx, auth.clienteId, [patch.dados], { origens: true });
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
    await guardarNaLixeira(contexto, tx, { entidade: ENTIDADE, id });
    await excluirRegistroPorId(tx, auth.clienteId, id);
    await registrarEvento(
      contexto,
      { acao: 'delete', entidade: ENTIDADE, entidadeId: id, dadosAnteriores: documentoComoPublico(existente) },
      tx
    );
  });
};

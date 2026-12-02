/**
 * Serviço de MovimentacaoPecuaria (P5.5).
 */
import { exigirLotesDosDocumentos } from '../../shared/lotes/loteVivo.js';
import { exigirFatoGenericoForaDoLedger } from '../rebanhoLedger/rebanhoLedgerGuardaGenerica.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { documentoComoPublico, montarDocumento } from '../../shared/jsonDocument/jsonDocumentPublic.js';
import { movimentoExigeCancelamento, rejeitarCamposReservados } from '../../shared/operacional/protecaoOperacional.js';
import {
  listarRegistros,
  buscarRegistro,
  inserirRegistro,
} from './movimentacaoPecuariaRepository.js';

const ENTIDADE = 'MovimentacaoPecuaria';
const erroNaoEncontrado = () => new AppError('MOVIMENTACAOPECUARIA_NOT_FOUND', 'MovimentacaoPecuaria não encontrado');

export const listar = async (contexto, filtros = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const registros = await listarRegistros(auth.clienteId, filtros);
  return registros.map(documentoComoPublico);
};

export const criar = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  rejeitarCamposReservados(entrada);
  const prisma = getPrismaClient();
  const criado = await prisma.$transaction(async (tx) => {
    const dados = montarDocumento(auth.clienteId, entrada);
    // PR174-R2 + sobras 3C/5 (D-PROD-416): todo documento de MovimentacaoPecuaria é fato material (a renomeação
    // informativa é só de MovimentacaoMapa) → 409 antes de gravar/auditar: com ledger, só comando certificado; sem
    // ledger, inativo. A rota fica para responder o motivo; nada mais entra por ela.
    await exigirFatoGenericoForaDoLedger(tx, auth.clienteId, [dados], 'MovimentacaoPecuaria');
    // Lote excluído do cadastro não recebe registro novo (MAIKE-LOTES-R1).
    await exigirLotesDosDocumentos(tx, auth.clienteId, [dados.dados]);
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

/**
 * R2A (D-PROD-99): movimento do mapa muda saldo/posição de lote. Não se reescreve
 * por PATCH — o caminho é `POST /movimentacoes-mapa/:id/cancelamento`.
 * Outro tenant continua recebendo 404 (sem revelar existência).
 */
export const atualizar = async (contexto, id, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  void entrada;
  const existente = await buscarRegistro(auth.clienteId, id);
  if (!existente) throw erroNaoEncontrado();
  throw movimentoExigeCancelamento(ENTIDADE);
};

/** R2A (D-PROD-99): idem para DELETE — nada é removido. */
export const excluir = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const existente = await buscarRegistro(auth.clienteId, id);
  if (!existente) throw erroNaoEncontrado();
  throw movimentoExigeCancelamento(ENTIDADE);
};


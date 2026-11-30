/**
 * D-PROD-392 — ações da tarefa: iniciar, pausar, retomar, concluir, reabrir e cancelar.
 *
 * `POST /lancamentos-tarefa/:id/acoes` — idempotente pela `operation_id` (a mesma ação repetida devolve a mesma
 * resposta; a mesma chave com outro corpo é 409). Tudo numa transação: trava a tarefa, confere a permissão (quem
 * gerencia ou um responsável), a versão (quando vem), a transição, grava os campos (datas e tempo trabalhado) e a linha
 * do histórico com o autor.
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError, attachmentOwnerInvalid, tarefaMotivoObrigatorio, tarefaObservacaoObrigatoria, tarefaTransicaoInvalida } from '../../shared/errors/AppError.js';
import { executarComIdempotencia, fingerprintDePayload } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { exigirVersaoEsperada } from '../../shared/sincronizacao/versaoDoRegistro.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { agoraDoServidor } from '../rebanhoLedger/rebanhoLedgerTempo.js';
import { atualizarLancamentoPorId, buscarLancamento, travarLancamento } from './lancamentoTarefaRepository.js';
import {
  autorDoContexto, camposDaAcaoNaFazenda, comoLancamentoPublico, eventoDaAcao, exigirPermissaoNaTarefa, gravarHistoricoTx, publicaComFuso,
} from './tarefaComum.js';
import { ACOES, dataDoEvento, transicaoPermitida } from './tarefaRegras.js';

/** Tipo da operação idempotente (recibo em OperacaoIdempotente). */
export const TIPO_OPERACAO_ACAO = 'tarefa.acao';

/** @param {unknown} v */
const textoLimpo = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/**
 * Valida o que a ação exige e a data do evento (antes de qualquer escrita).
 * @param {Record<string, any>} entrada @param {Date} agora
 * @returns {{ acao: string, dataEvento: Date, motivo: string|null, observacao: string|null, fotos: string[] }}
 */
const validarEntrada = (entrada, agora) => {
  const acao = String(entrada.acao);
  const regra = ACOES[acao];
  if (!regra) {
    throw new AppError('REQUEST_VALIDATION_FAILED', 'ação desconhecida', { details: { field: 'acao', reason: 'enum' } });
  }
  const data = dataDoEvento(entrada.data_evento, agora);
  if (data === null) throw new AppError('REQUEST_VALIDATION_FAILED', 'data_evento inválida', { details: { field: 'data_evento', reason: 'formato' } });
  if (data === 'futuro') {
    throw new AppError('REQUEST_VALIDATION_FAILED', 'a data do evento está no futuro: confira o relógio do aparelho', {
      details: { field: 'data_evento', reason: 'data_futura' },
    });
  }
  const motivo = textoLimpo(entrada.motivo);
  const observacao = textoLimpo(entrada.observacao);
  if (regra.exige === 'motivo' && !motivo) throw tarefaMotivoObrigatorio(acao);
  if (regra.exige === 'observacao' && !observacao) throw tarefaObservacaoObrigatoria();
  const fotos = Array.isArray(entrada.fotos_adicionar) ? entrada.fotos_adicionar.map(String) : [];
  return { acao, dataEvento: data, motivo, observacao, fotos };
};

/**
 * Aplica a ação na tarefa JÁ TRAVADA (dentro da transação de quem chama): confere a transição, grava os campos, a
 * auditoria e o histórico. Usada pelo endpoint e pela conversão do PATCH do app antigo.
 * @param {any} contexto @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {import('../../shared/auth/authContext.js').AuthContext} auth
 * @param {Record<string, any>} anterior a tarefa lida sob a trava
 * @param {{ acao: string, dataEvento: Date, motivo?: string|null, observacao?: string|null, fotos?: string[],
 *   autor: { autor_id: string, autor_nome: string|null },
 *   historico?: { evento: string, descricao: string|null, data_evento: Date } | null }} p
 *   `historico`: a linha que o app antigo mandou junto (vale no lugar da linha padrão da ação).
 * @returns {Promise<Record<string, any>>} a tarefa como ficou
 */
export const aplicarAcaoTx = async (contexto, tx, auth, anterior, p) => {
  if (!transicaoPermitida(anterior.status, p.acao)) throw tarefaTransicaoInvalida(anterior.status, p.acao);
  const campos = await camposDaAcaoNaFazenda(tx, auth.clienteId, anterior, p.acao, { dataEvento: p.dataEvento, observacao: p.observacao ?? null });
  if (p.fotos && p.fotos.length > 0) {
    const atuais = Array.isArray(anterior.fotos) ? anterior.fotos.map(String) : [];
    campos.fotos = [...new Set([...atuais, ...p.fotos])];
  }
  const registro = await atualizarLancamentoPorId(tx, auth.clienteId, anterior.id, campos);
  await registrarEvento(
    contexto,
    {
      acao: 'update',
      entidade: 'LancamentoTarefa',
      entidadeId: anterior.id,
      dadosAnteriores: comoLancamentoPublico(anterior),
      dadosNovos: comoLancamentoPublico(registro),
    },
    tx
  );
  const descricaoPadrao = p.acao === 'concluir' ? p.observacao ?? null : p.motivo ?? null;
  await gravarHistoricoTx(contexto, tx, auth, registro, {
    evento: p.historico?.evento ?? eventoDaAcao(p.acao),
    descricao: p.historico ? p.historico.descricao : descricaoPadrao,
    data_evento: p.historico?.data_evento ?? p.dataEvento,
    autor: p.autor,
  });
  return registro;
};

/**
 * `POST /lancamentos-tarefa/:id/acoes`.
 * @param {any} contexto @param {string} id
 * @param {{ operation_id: string, acao: string, data_evento?: string, motivo?: string, observacao?: string,
 *   fotos_adicionar?: string[], versao_esperada?: string }} entrada
 */
export const executarAcao = async (contexto, id, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const { versao_esperada: versaoEsperada, ...semVersao } = entrada ?? {};
  // A versão esperada fica fora da impressão do corpo: repetir com ela ainda é a mesma operação.
  const fingerprint = fingerprintDePayload({ tarefa_id: id, ...semVersao });
  const resultado = await prisma.$transaction(async (tx) =>
    executarComIdempotencia(tx, {
      clienteId: auth.clienteId,
      operationKey: String(entrada.operation_id),
      tipoOperacao: TIPO_OPERACAO_ACAO,
      fingerprint,
      executar: async () => {
        const dados = validarEntrada(semVersao, agoraDoServidor());
        await travarLancamento(tx, auth.clienteId, id);
        const anterior = await buscarLancamento(auth.clienteId, id, tx);
        if (!anterior) throw attachmentOwnerInvalid('tarefa não encontrada');
        await exigirPermissaoNaTarefa(contexto, tx, auth, anterior, 'agir');
        if (versaoEsperada) {
          await exigirVersaoEsperada(tx, { clienteId: auth.clienteId, entidade: 'LancamentoTarefa', registro: anterior, versaoEsperada, rotulo: 'A tarefa', pedido: {} });
        }
        const autor = await autorDoContexto(tx, auth);
        await aplicarAcaoTx(contexto, tx, auth, anterior, { ...dados, autor });
        const atual = await buscarLancamento(auth.clienteId, id, tx);
        return { httpStatus: 200, body: await publicaComFuso(tx, auth.clienteId, /** @type {any} */ (atual)) };
      },
    })
  );
  return resultado.body;
};

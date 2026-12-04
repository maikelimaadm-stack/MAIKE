/**
 * Comando transacional: evento de suplementação + lotes rateados (ESTAB-P0-01).
 *
 * D-PROD-268 — endurecido para o cancelamento do lançamento: transação curta com a trava do
 * cocho ANTES de inserir (serializa com o cancelamento e o PATCH de fechamento); campos
 * reservados no evento ou nos lotes → 400 `CAMPO_RESERVADO_CANCELAMENTO`; `evento_anterior_id`
 * (opcional, para não quebrar abas antigas) tem de ser o último lançamento ATIVO do cocho (ou
 * null sem nenhum) — senão 409 `LANCAMENTO_DESATUALIZADO`. Qualquer erro desfaz a transação
 * inteira, inclusive a reserva do recibo: o reenvio com a MESMA chave e o payload novo é aceito.
 *
 * Replay de um lançamento JÁ CANCELADO (a resposta se perdeu, outra tela cancelou, a aba reenvia a
 * mesma chave): o recibo continua 'committed' (reconciliação e bloqueio da exclusão da compra o
 * leem), mas devolver 201 com o retrato antigo diria ao operador que o trato está registrado e
 * baixado — o estoque já voltou. Recusa 409 `SUPLEMENTACAO_REGISTRO_CANCELADO` com
 * `details.evento_id`; nada é gravado (o mesmo precedente de IDEMPOTENCY_EFEITO_EXCLUIDO).
 *
 * D-PROD-437 (fatia 1) — gravação única e datas:
 *  - os campos da sobra do lançamento passam por `normalizarSobraDoLancamento` (400 com
 *    `details { field, reason }`; `sobra_kg` pela conta quando faltou);
 *  - `evento.data_lancamento` depois de hoje no fuso da fazenda (sem fuso: o de reserva da leitura
 *    de cocho) → 400 `data_futura`; com cocho, anterior ao último lançamento ATIVO dele → 409
 *    `DATA_ANTERIOR_AO_ULTIMO_ABASTECIMENTO` (conferido sob a trava do cocho, antes de inserir);
 *  - corpo opcional `fechamento_anterior { evento_id, patch_evento, patches_lote }`: o fechamento do
 *    período anterior entra na MESMA transação do lançamento, com as regras dos PATCHs do evento e
 *    do lote e a origem forçada pelo servidor (`fechado_por_tipo = 'lancamento'`,
 *    `fechado_por_evento_id` = o evento novo). Qualquer erro desfaz tudo, o lançamento inclusive.
 *    Anterior já fechado → não mexe. A resposta diz `fechamento: 'feito' | 'ja_fechado' | 'nenhum'`.
 *    O fingerprint continua `{ evento, lotes }`: no replay o fechamento é ignorado.
 *
 * D-PROD-438 (fatia 2) — fator do grupo: quando o fechamento do anterior é FEITO agora, na mesma
 * transação, cada grupo (posição do rebanho das linhas ativas do anterior) presente no fechamento
 * aprende o fator pela relação do farol (`fatorDoGrupoCocho.js`); o evento fechado guarda
 * `fatores_aprendidos [{ posicao_id, antes, depois }]` e a resposta devolve a mesma lista ([] sem
 * aprendizado). O replay devolve a resposta gravada (não reaprende).
 */
import { exigirLotesDosDocumentos } from '../../shared/lotes/loteVivo.js';
import { TRANSACAO_CURTA, emTransacao } from '../../shared/prisma/transacaoConcorrente.js';
import {
  diaDoLancamento,
  documentoCancelado,
  lerParaAtualizar,
  rejeitarReservadosDaSuplementacao,
  textoOuNulo,
  travarCocho,
  ultimoEventoAtivoDoCocho,
} from './suplementacaoCocho.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { executarComIdempotencia, fingerprintDePayload } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { documentoComoPublico, montarDocumento } from '../../shared/jsonDocument/jsonDocumentPublic.js';
import { buscarRegistro as buscarEmpresa } from '../empresas/empresaRepository.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { inserirRegistro as inserirEvento } from './suplementacaoEventoRepository.js';
import { inserirRegistros as inserirLotesSuplementacao } from '../suplementacaoLotes/suplementacaoLoteRepository.js';
import { normalizarSobraDoLancamento } from './camposSobraLancamento.js';
import { CAMPO_FECHADO_POR_EVENTO, CAMPO_FECHADO_POR_TIPO } from './camposFechamentoEvento.js';
import { CAMPO_FATORES_APRENDIDOS, aprenderFatoresNoFechamento } from './fatorDoGrupoCocho.js';
import { aplicarPatchDoEvento } from './suplementacaoEventoService.js';
import { exigirCamposDoPatchDoLote, gravarPatchDoLote } from '../suplementacaoLotes/suplementacaoLoteService.js';
import { FUSO_RESERVA } from '../leiturasCocho/leituraCochoService.js';
import { agoraDoServidor, diaNoFuso, normalizarFusoIana } from '../rebanhoLedger/rebanhoLedgerTempo.js';

const TIPO = 'lancamento_suplementacao';

/** @param {string} operationId */
const exigirOperationId = (operationId) => {
  const chave = typeof operationId === 'string' ? operationId.trim() : '';
  if (chave.length < 8 || chave.length > 128) {
    throw new AppError('REQUEST_VALIDATION_FAILED', 'operation_id inválido', {
      details: { field: 'operation_id', reason: 'format' },
    });
  }
  return chave;
};

/** @param {string} field @param {string} reason @param {string} mensagem @param {Record<string, unknown>} [extra] */
const invalido = (field, reason, mensagem, extra = {}) =>
  new AppError('REQUEST_VALIDATION_FAILED', mensagem, { details: { field, reason, ...extra } });

/** @param {unknown} v */
const objetoSimples = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** @param {unknown} v */
const nulo = (v) => v === null || v === undefined;

const DIA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * D-PROD-437 — o dia do lançamento (AAAA-MM-DD; ISO com hora vira o dia), conferido no calendário.
 * Ausente (registro antigo, sem data) → null: as regras de data não se aplicam.
 * @param {unknown} valor
 * @returns {string|null}
 */
const diaInformadoDoLancamento = (valor) => {
  if (nulo(valor) || valor === '') return null;
  const dia = typeof valor === 'string' ? valor.slice(0, 10) : '';
  const d = DIA.test(dia) ? new Date(`${dia}T00:00:00.000Z`) : null;
  if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== dia) {
    throw invalido('data_lancamento', 'data_invalida', 'data_lancamento deve ser uma data válida (AAAA-MM-DD)');
  }
  return dia;
};

/** AAAA-MM-DD → DD/MM/AAAA. @param {string} dia */
const diaBrasileiro = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;

/**
 * @typedef {{ evento_id: string, patch_evento: Record<string, unknown>, patches_lote: Array<{id: string, patch: Record<string, unknown>}> }} FechamentoAnterior
 */

/**
 * D-PROD-437 — forma do `fechamento_anterior` (antes de abrir a transação). Ausente ou null → null
 * (apps antigos: o PATCH separado continua existindo). Exige o anterior conferido
 * (`evento_anterior_id` presente e igual a `evento_id`) e o cocho no evento; senão 400
 * `fechamento_sem_anterior`.
 * @param {Record<string, unknown>} entrada
 * @param {{ conferirAnterior: boolean, anteriorInformado: string|null, ponto: string|null }} opcoes
 * @returns {FechamentoAnterior|null}
 */
const lerFechamentoAnterior = (entrada, { conferirAnterior, anteriorInformado, ponto }) => {
  const bruto = entrada.fechamento_anterior;
  if (nulo(bruto)) return null;
  const campo = 'fechamento_anterior';
  if (!objetoSimples(bruto)) throw invalido(campo, 'type', 'fechamento_anterior deve ser um objeto');
  const f = /** @type {Record<string, any>} */ (bruto);
  const eventoId = textoOuNulo(f.evento_id);
  if (!eventoId) throw invalido(`${campo}.evento_id`, 'required', 'fechamento_anterior.evento_id é obrigatório');
  if (!objetoSimples(f.patch_evento)) throw invalido(`${campo}.patch_evento`, 'type', 'fechamento_anterior.patch_evento deve ser um objeto');
  const listaBruta = nulo(f.patches_lote) ? [] : f.patches_lote;
  if (!Array.isArray(listaBruta)) throw invalido(`${campo}.patches_lote`, 'type', 'fechamento_anterior.patches_lote deve ser uma lista');
  const vistos = new Set();
  const patchesLote = listaBruta.map((item, i) => {
    const id = objetoSimples(item) ? textoOuNulo(item.id) : null;
    if (!id || !objetoSimples(item.patch)) {
      throw invalido(`${campo}.patches_lote`, 'type', 'cada item de patches_lote é { id, patch }', { indice: i });
    }
    if (vistos.has(id)) throw invalido(`${campo}.patches_lote`, 'duplicado', 'o mesmo lote apareceu duas vezes em patches_lote', { id });
    vistos.add(id);
    return { id, patch: /** @type {Record<string, unknown>} */ (item.patch) };
  });
  if (!ponto || !conferirAnterior || !anteriorInformado || anteriorInformado !== eventoId) {
    throw invalido(campo, 'fechamento_sem_anterior', 'o fechamento do período anterior exige o cocho e evento_anterior_id igual a fechamento_anterior.evento_id; nada foi gravado', {
      evento_anterior_id: anteriorInformado,
      evento_id: eventoId,
    });
  }
  return { evento_id: eventoId, patch_evento: f.patch_evento, patches_lote: patchesLote };
};

/**
 * D-PROD-437 — fecha o período anterior dentro da transação do lançamento (trava do cocho já
 * tomada; o anterior já foi conferido como o último ATIVO do cocho). Mesmas regras dos PATCHs:
 * o evento por `aplicarPatchDoEvento` (lista fechada, tipos e `exigirFechamentoCoerente`) com a
 * origem forçada; cada lote por `exigirCamposDoPatchDoLote` + `gravarPatchDoLote`. D-PROD-438: no
 * fechamento feito, os grupos aprendem o fator (`aprenderFatoresNoFechamento`) e a lista vai no evento.
 * @param {any} tx @param {any} contexto @param {string} cli
 * @param {FechamentoAnterior} fechamento
 * @param {string} novoEventoId
 * @returns {Promise<{ situacao: 'feito'|'ja_fechado', fatores: import('./fatorDoGrupoCocho.js').FatorAprendido[] }>}
 */
const fecharPeriodoAnterior = async (tx, contexto, cli, fechamento, novoEventoId) => {
  const anterior = await lerParaAtualizar(tx, 'SuplementacaoEvento', cli, fechamento.evento_id);
  if (!anterior || documentoCancelado(anterior.dados)) {
    throw new AppError('LANCAMENTO_DESATUALIZADO', 'o lançamento anterior não está mais ativo; recarregue; nada foi gravado', {
      details: { field: 'evento_anterior_id', evento_anterior_id: fechamento.evento_id },
    });
  }
  // Já fechado (outra tela, a fila do app, a movimentação do gado): não mexe.
  if (!nulo(anterior.dados?.dias_periodo)) return { situacao: 'ja_fechado', fatores: [] };

  const patch = fechamento.patch_evento;
  const dias = patch.dias_periodo;
  if (nulo(dias)) throw invalido('dias_periodo', 'required', 'o fechamento do período exige dias_periodo');
  if (typeof dias !== 'number' || !Number.isFinite(dias)) throw invalido('dias_periodo', 'type', 'dias_periodo deve ser número');
  if (dias <= 0) throw invalido('dias_periodo', 'range', 'dias_periodo deve ser maior que zero');
  if (nulo(patch.sobra_kg)) throw invalido('sobra_kg', 'required', 'o fechamento do período exige sobra_kg (a sobra do lançamento novo)');
  // D-PROD-438: o fator de cada grupo aprende com a relação do farol (mesma transação: qualquer erro adiante desfaz).
  const fatores = await aprenderFatoresNoFechamento(tx, contexto, cli, anterior, patch);
  // O servidor diz quem fechou (o que vier no patch é trocado): o lançamento que acabou de entrar.
  await aplicarPatchDoEvento(tx, contexto, cli, anterior, {
    ...patch,
    [CAMPO_FECHADO_POR_TIPO]: 'lancamento',
    [CAMPO_FECHADO_POR_EVENTO]: novoEventoId,
  }, { [CAMPO_FATORES_APRENDIDOS]: fatores });

  // Em ordem de id: dois escritores nunca prendem os mesmos lotes em ordens diferentes.
  const lotes = [...fechamento.patches_lote].sort((a, b) => a.id.localeCompare(b.id));
  for (const { id, patch: patchLote } of lotes) {
    const lote = await lerParaAtualizar(tx, 'SuplementacaoLote', cli, id);
    if (!lote || textoOuNulo(lote.dados?.suplementacao_evento_id) !== anterior.id || documentoCancelado(lote.dados)) {
      throw invalido('fechamento_anterior.patches_lote', 'lote_fora_do_anterior', 'o lote não é um rateio ativo do lançamento anterior; nada foi gravado', { id });
    }
    exigirCamposDoPatchDoLote(lote, patchLote);
    await gravarPatchDoLote(tx, contexto, cli, lote, patchLote);
  }
  return { situacao: 'feito', fatores };
};

/**
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {Record<string, unknown>} entrada
 */
export const comandoLancamentoComLotes = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const operationKey = exigirOperationId(String(entrada.operation_id ?? ''));
  const evento = /** @type {Record<string, unknown>} */ (entrada.evento);
  const lotes = Array.isArray(entrada.lotes) ? entrada.lotes : [];

  if (!evento || typeof evento !== 'object') {
    throw new AppError('REQUEST_VALIDATION_FAILED', 'evento é obrigatório', {
      details: { field: 'evento', reason: 'required' },
    });
  }

  rejeitarReservadosDaSuplementacao(evento);
  for (const lote of lotes) rejeitarReservadosDaSuplementacao(lote);
  const conferirAnterior = Object.prototype.hasOwnProperty.call(entrada, 'evento_anterior_id');
  const anteriorInformado = conferirAnterior ? textoOuNulo(entrada.evento_anterior_id) : null;

  // D-PROD-437: sobra conferida (e sobra_kg pela conta), dia do lançamento e forma do fechamento — antes da transação.
  const eventoGravado = normalizarSobraDoLancamento(evento);
  const diaLancamento = diaInformadoDoLancamento(evento.data_lancamento);
  const fechamento = lerFechamentoAnterior(entrada, {
    conferirAnterior,
    anteriorInformado,
    ponto: textoOuNulo(evento.ponto_suplementacao_id),
  });

  // Fingerprint inalterado (evento + lotes, como chegaram): os recibos antigos continuam dando replay.
  const fingerprint = fingerprintDePayload({ evento, lotes });

  const resultado = await emTransacao(TRANSACAO_CURTA, async (tx) => {
    const idem = await executarComIdempotencia(tx, {
      clienteId: auth.clienteId,
      operationKey,
      tipoOperacao: TIPO,
      fingerprint,
      executar: async () => {
        const empresaId = String(evento.empresa_id || '').trim();
        const empresa = await buscarEmpresa(auth.clienteId, empresaId, tx);
        if (!empresa) throw new AppError('EMPRESA_NOT_FOUND', 'Empresa não encontrada neste tenant');

        // D-PROD-437: só lançamento já feito — o dia não passa de hoje no fuso da fazenda.
        if (diaLancamento) {
          const fuso = normalizarFusoIana(empresa.fuso_horario) || FUSO_RESERVA;
          const hoje = diaNoFuso(agoraDoServidor(), fuso);
          if (diaLancamento > hoje) {
            throw invalido('data_lancamento', 'data_futura', `a data ${diaLancamento} é posterior a hoje (${hoje}) na fazenda: só lançamento já feito; nada foi gravado`, { hoje });
          }
        }

        const ponto = textoOuNulo(evento.ponto_suplementacao_id);
        if (ponto) {
          await travarCocho(tx, auth.clienteId, empresaId, ponto);
          const ultimo = await ultimoEventoAtivoDoCocho(tx, auth.clienteId, empresaId, ponto);
          if (conferirAnterior && (ultimo?.id ?? null) !== anteriorInformado) {
            throw new AppError('LANCAMENTO_DESATUALIZADO', 'o cocho mudou: um lançamento foi cancelado ou registrado em outra tela; recarregue; nada foi gravado', {
              details: { field: 'evento_anterior_id', evento_anterior_id: ultimo?.id ?? null, informado: anteriorInformado },
            });
          }
          // D-PROD-437: o lançamento não entra antes do último abastecimento ativo do cocho (a cadeia de períodos
          // ficaria fora de ordem). Mesma data ou posterior passa (posterior no passado = lançamento atrasado).
          const ultimaData = ultimo ? diaDoLancamento(ultimo.dados?.data_lancamento) : '';
          if (diaLancamento && ultimaData && ultimaData > diaLancamento) {
            throw new AppError('DATA_ANTERIOR_AO_ULTIMO_ABASTECIMENTO', `Já existe abastecimento em ${diaBrasileiro(ultimaData)}. Para corrigir, edite aquele lançamento.`, {
              details: { field: 'data_lancamento', reason: 'data_anterior_ao_ultimo_abastecimento', ultimo_evento_id: ultimo.id, ultima_data: ultimaData },
            });
          }
        }

        // D-PROD-335: o código da operação fica no lançamento. O app que tentou enviar sem receber a resposta
        // (sinal fraco) confere por ele se o lançamento já está na lista do servidor — sem isso o lançamento sumia da
        // tela e a pessoa lançava de novo. Fica fora do fingerprint (o replay não muda).
        const dadosEvento = montarDocumento(auth.clienteId, { ...eventoGravado, operation_id: operationKey });
        const registroEvento = await inserirEvento(tx, dadosEvento);
        const eventoPublico = documentoComoPublico(registroEvento);

        if (lotes.length) {
          const linhas = lotes.map((lote) => {
            const doc = montarDocumento(auth.clienteId, {
              ...lote,
              suplementacao_evento_id: registroEvento.id,
            });
            return doc;
          });
          // Lote excluído do cadastro não recebe rateio novo (MAIKE-LOTES-R1).
          await exigirLotesDosDocumentos(tx, auth.clienteId, linhas.map((l) => l.dados), { origens: true });
          await inserirLotesSuplementacao(tx, linhas);
        }

        await registrarEvento(
          contexto,
          {
            acao: 'create',
            entidade: 'SuplementacaoEvento',
            entidadeId: registroEvento.id,
            dadosNovos: eventoPublico,
          },
          tx
        );

        // D-PROD-437: o fechamento do período anterior, na mesma transação (qualquer erro desfaz o lançamento também).
        const fechou = fechamento ? await fecharPeriodoAnterior(tx, contexto, auth.clienteId, fechamento, registroEvento.id) : { situacao: 'nenhum', fatores: [] };

        const body = {
          committed: true,
          operation_id: operationKey,
          replay: false,
          evento: eventoPublico,
          lotes_gravados: lotes.length,
          fechamento: fechou.situacao,
          // D-PROD-438: o que o fechamento ensinou ao fator de cada grupo ([] quando ninguém aprendeu).
          fatores_aprendidos: fechou.fatores,
        };
        return { httpStatus: 201, body };
      },
    });
    if (idem.replay) {
      const eventoId = textoOuNulo(/** @type {any} */ (idem.body)?.evento?.id);
      const atual = eventoId
        ? await tx.suplementacaoEvento.findUnique({ where: { cliente_id_id: { cliente_id: auth.clienteId, id: eventoId } }, select: { dados: true } })
        : null;
      if (atual && documentoCancelado(atual.dados)) {
        throw new AppError('SUPLEMENTACAO_REGISTRO_CANCELADO', 'este lançamento foi gravado e depois cancelado em outra tela; o estoque já voltou ao depósito; nada foi gravado agora', {
          details: { field: 'operation_id', reason: 'lancamento_cancelado', evento_id: eventoId, operation_id: operationKey },
        });
      }
    }
    return idem;
  });

  if (resultado.replay) return { ...resultado.body, replay: true };
  return resultado.body;
};

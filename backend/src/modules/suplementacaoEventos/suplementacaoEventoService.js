/**
 * Serviço de SuplementacaoEvento (P5.5).
 */
import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { consultarMudancas } from '../../shared/sincronizacao/mudancasIncrementais.js';
import { AppError } from '../../shared/errors/AppError.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { criarComIdDoAparelho, idDoAparelhoDe } from '../../shared/idempotency/idDoAparelho.js';
import { documentoComoPublico, montarDocumento } from '../../shared/jsonDocument/jsonDocumentPublic.js';
import { exigirEmpresaDosDocumentos } from '../../shared/jsonDocument/empresaDoDocumento.js';
import { exigirSomenteCamposPermitidos, movimentoExigeCancelamento } from '../../shared/operacional/protecaoOperacional.js';
import { CAMPOS_PATCH_PERMITIDOS, CAMPO_FECHADO_POR_EVENTO, CAMPO_FECHADO_POR_TIPO, exigirTiposDoFechamento } from './camposFechamentoEvento.js';
import { normalizarSobraDoLancamento } from './camposSobraLancamento.js';
import {
  CAMPOS_EVENTO_FECHAMENTO_PASSAGENS,
  CAMPOS_LINHA_FECHAMENTO_PASSAGENS,
  CAMPO_FATORES_APRENDIDOS,
  desfazerFatoresAprendidos,
} from './fatorDoGrupoCocho.js';
import { sincronizarPassagensDoCiclo } from './passagensCocho.js';
import { desfazerReajusteDoAbastecimento } from './reajusteCocho.js';
import { TRANSACAO_CURTA, emTransacao, MENSAGEM_CONFLITO_SEM_CHAVE } from '../../shared/prisma/transacaoConcorrente.js';
import {
  documentoCancelado,
  eventosAtivosDoCocho,
  lerParaAtualizar,
  rejeitarReservadosDaSuplementacao,
  textoOuNulo,
  travarCocho,
} from './suplementacaoCocho.js';
import {
  listarRegistros,
  buscarRegistro,
  inserirRegistro,
  atualizarRegistroPorId,
  buscarEventoPorIdEmQualquerTenant,
} from './suplementacaoEventoRepository.js';

const ENTIDADE = 'SuplementacaoEvento';
const erroNaoEncontrado = () => new AppError('SUPLEMENTACAOEVENTO_NOT_FOUND', 'SuplementacaoEvento não encontrado');

export const listar = async (contexto, filtros = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const registros = await listarRegistros(auth.clienteId, filtros);
  return registros.map(documentoComoPublico);
};

/**
 * D-PROD-309 — o que mudou nos lançamentos de cocho desde a última sincronização do aparelho.
 * O cancelado sai da lista (D-PROD-268): vem em `excluidos`.
 * @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{desde?: string, cursor?: string, limite?: number}} query
 */
export const mudancas = async (contexto, query) => {
  const auth = exigirAuthContext(contexto?.auth);
  return consultarMudancas({
    clienteId: auth.clienteId,
    query,
    modelo: 'suplementacaoEvento',
    entidadeAuditoria: ENTIDADE,
    publico: documentoComoPublico,
    excluido: (r) => String(/** @type {any} */ (r).dados?.situacao ?? '') === 'cancelado',
  });
};

/**
 * POST genérico (legado: o evento automático da chegada do gado, `DetalhesLote.jsx`). D-PROD-268:
 * recusa os campos reservados (400 `CAMPO_RESERVADO_CANCELAMENTO`) e, com cocho, toma a trava dele
 * antes de inserir (serializa com o cancelamento, o fechamento e o lançamento).
 */
export const criar = async (contexto, entradaBruta) => {
  const auth = exigirAuthContext(contexto?.auth);
  rejeitarReservadosDaSuplementacao(entradaBruta);
  // D-PROD-437: os campos da sobra passam pela mesma conferência do comando (sobra_kg pela conta quando faltou).
  const entrada = normalizarSobraDoLancamento(entradaBruta);
  // D-PROD-319 (Etapa 5a): id gerado no aparelho — repetir a criação (resposta perdida, app fechado no meio)
  // devolve o mesmo evento em vez de gravar outro (que dobraria o consumo do cocho). O evento nunca é apagado:
  // o cancelado conta como excluído (não é recriado).
  const { registro } = await criarComIdDoAparelho({
    id: idDoAparelhoDe(/** @type {any} */ (entrada)?.id),
    clienteId: auth.clienteId,
    entidade: ENTIDADE,
    buscar: async (id) => {
      const existente = await buscarEventoPorIdEmQualquerTenant(id);
      if (!existente) return null;
      const cancelado = String(/** @type {any} */ (existente).dados?.situacao ?? '') === 'cancelado';
      return { cliente_id: existente.cliente_id, excluido: cancelado, registro: documentoComoPublico(existente) };
    },
    criar: (id) => criarNaTransacao(contexto, auth, entrada, id),
  });
  return registro;
};

/**
 * @param {any} contexto @param {import('../../shared/auth/authContext.js').AuthContext} auth
 * @param {Record<string, unknown>} entrada @param {string|null} idDoAparelho
 */
const criarNaTransacao = async (contexto, auth, entrada, idDoAparelho) => {
  const criado = await emTransacao(TRANSACAO_CURTA, async (tx) => {
    const dados = montarDocumento(auth.clienteId, entrada);
    await exigirEmpresaDosDocumentos(tx, auth.clienteId, [dados]);
    const ponto = textoOuNulo(dados.dados.ponto_suplementacao_id);
    if (ponto) await travarCocho(tx, auth.clienteId, dados.empresa_id, ponto);
    const registro = await inserirRegistro(tx, idDoAparelho ? { ...dados, id: idDoAparelho } : dados);
    await registrarEvento(
      contexto,
      { acao: 'create', entidade: ENTIDADE, entidadeId: registro.id, dadosNovos: documentoComoPublico(registro) },
      tx
    );
    return registro;
  }, {}, MENSAGEM_CONFLITO_SEM_CHAVE);
  return documentoComoPublico(criado);
};

export const criarEmLote = async (contexto, registros) => {
  const auth = exigirAuthContext(contexto?.auth);
  if (!Array.isArray(registros) || registros.length === 0) {
    throw new AppError('REQUEST_VALIDATION_FAILED', 'lista vazia');
  }
  for (const entrada of registros) rejeitarReservadosDaSuplementacao(entrada);
  // D-PROD-437: cada evento passa pela conferência da sobra antes de qualquer gravação.
  const normalizados = registros.map((entrada) => normalizarSobraDoLancamento(entrada));
  const prisma = getPrismaClient();
  const criados = await prisma.$transaction(async (tx) => {
    const saida = [];
    const documentos = normalizados.map((entrada) => montarDocumento(auth.clienteId, entrada));
    await exigirEmpresaDosDocumentos(tx, auth.clienteId, documentos);
    for (const dados of documentos) {
      const registro = await inserirRegistro(tx, dados);
      saida.push(registro);
    }
    return saida;
  });
  return criados.map(documentoComoPublico);
};

/**
 * R2A (D-PROD-99): o evento compõe saída de estoque e rateio por lote. PATCH só
 * aceita o que o fechamento/reabertura do período grava — as métricas do período
 * (sobra, dias, consumo diário do grupo) e, desde a D-PROD-212, os campos do
 * fechamento do consumo (farol, %PV, custo, peso médio, sobra herdada), cada um
 * com o seu tipo (`camposFechamentoEvento.js`). Nada disso mexe em saldo;
 * qualquer outro campo → REGISTRO_OPERACIONAL_IMUTAVEL, nada gravado.
 */
export { CAMPOS_PATCH_PERMITIDOS };

/** @param {unknown} v */
const nulo = (v) => v === null || v === undefined;

/** 409 do fechamento que não é mais verdade no cocho (cancelado, desatualizado, fora de ordem). */
const fechamentoInvalido = (reason, extra = {}) =>
  new AppError('LANCAMENTO_DESATUALIZADO', `o fechamento do período não confere com o cocho agora (${reason}); recarregue; nada foi gravado`, {
    details: { field: CAMPO_FECHADO_POR_TIPO, reason, ...extra },
  });

/**
 * D-PROD-268 — o fechamento (transição `dias_periodo` nulo → preenchido) diz QUEM fechou:
 *  - `'lancamento'`: `fechado_por_evento_id` é um evento ATIVO do mesmo cocho e empresa, o evento
 *    fechado é o predecessor ATIVO imediato dele e `sobra_kg` do patch é a sobra dele (D-PROD-439:
 *    a sobra MEDIDA, `sobra_medida_kg`, quando ele a tem; senão `sobra_kg`);
 *  - `'movimentacao_gado'`: sem evento; o evento fechado é o ÚLTIMO ativo do cocho. D-PROD-440 (fatia 4): a
 *    movimentação do gado não fecha mais o ciclo (fecha só as passagens de quem saiu, no servidor); o PATCH de
 *    fechamento com `'movimentacao_gado'` vem de um app antigo → 409 `LANCAMENTO_DESATUALIZADO` (reason
 *    `app_desatualizado`, "Atualize o app"); a movimentação já gravada não se perde.
 * Fora da transição, `fechado_por_*` só passa se for igual ao gravado. Evento sem cocho (legado,
 * sem cadeia de períodos e sem cancelamento) fecha como antes. Senão 409, nada gravado.
 * Assim um PATCH atrasado (fila offline, aba antiga) não fecha o período em nome de um
 * lançamento já cancelado.
 * @param {any} tx @param {string} cli @param {any} existente @param {Record<string, unknown>} entrada
 */
const exigirFechamentoCoerente = async (tx, cli, existente, entrada) => {
  const dados = existente.dados ?? {};
  const fechando = Object.prototype.hasOwnProperty.call(entrada, 'dias_periodo') && !nulo(entrada.dias_periodo) && nulo(dados.dias_periodo);
  const temOrigem = Object.prototype.hasOwnProperty.call(entrada, CAMPO_FECHADO_POR_TIPO) || Object.prototype.hasOwnProperty.call(entrada, CAMPO_FECHADO_POR_EVENTO);
  if (!fechando) {
    if (!temOrigem) return;
    const igual = (c) => !Object.prototype.hasOwnProperty.call(entrada, c) || (entrada[c] ?? null) === (dados[c] ?? null);
    if (!igual(CAMPO_FECHADO_POR_TIPO) || !igual(CAMPO_FECHADO_POR_EVENTO)) throw fechamentoInvalido('origem_fora_do_fechamento');
    return;
  }
  const ponto = textoOuNulo(dados.ponto_suplementacao_id);
  // Evento sem cocho (legado): não há cadeia de períodos a proteger nem cancelamento possível.
  if (!ponto) {
    if (temOrigem) throw fechamentoInvalido('evento_sem_cocho');
    return;
  }
  const tipo = entrada[CAMPO_FECHADO_POR_TIPO];
  if (tipo !== 'lancamento' && tipo !== 'movimentacao_gado') throw fechamentoInvalido('fechado_por_ausente');
  const ativos = await eventosAtivosDoCocho(tx, cli, existente.empresa_id, ponto);
  const posicao = ativos.findIndex((e) => e.id === existente.id);
  if (posicao < 0) throw fechamentoInvalido('evento_inativo');
  if (tipo === 'movimentacao_gado') {
    // D-PROD-440: só um app antigo fecha o ciclo pela movimentação (a passagem de quem saiu já fechou no servidor).
    throw new AppError('LANCAMENTO_DESATUALIZADO', 'Atualize o app: a movimentação do gado não fecha mais o consumo do cocho (o sistema fecha sozinho a parte de quem saiu); a movimentação já gravada continua valendo; nada foi gravado no cocho', {
      details: { field: CAMPO_FECHADO_POR_TIPO, reason: 'app_desatualizado', evento_id: existente.id },
    });
  }
  const fechadorId = textoOuNulo(entrada[CAMPO_FECHADO_POR_EVENTO]);
  const fechador = fechadorId ? ativos.find((e) => e.id === fechadorId) : null;
  if (!fechador) throw fechamentoInvalido('lancamento_inexistente_ou_cancelado', { fechado_por_evento_id: fechadorId });
  if (ativos[ativos.indexOf(fechador) - 1]?.id !== existente.id) throw fechamentoInvalido('nao_e_o_predecessor', { fechado_por_evento_id: fechadorId });
  // D-PROD-439: o ciclo fecha com a sobra MEDIDA do lançamento novo (descarte e devolução não são
  // consumo); o lançamento antigo, sem a medida, fecha com a sobra dele (`sobra_kg`), como antes.
  const sobraPatch = Number(entrada.sobra_kg);
  const medida = fechador.dados?.sobra_medida_kg;
  const sobraNova = Number(nulo(medida) ? fechador.dados?.sobra_kg ?? 0 : medida);
  if (!Number.isFinite(sobraPatch) || Math.abs(sobraPatch - sobraNova) > 1e-9) throw fechamentoInvalido('sobra_divergente', { fechado_por_evento_id: fechadorId });
};

/**
 * PATCH do fechamento/reabertura do período. D-PROD-268: numa transação curta, com a trava do
 * cocho e a linha `FOR UPDATE`; documento cancelado → 409 `SUPLEMENTACAO_REGISTRO_CANCELADO`;
 * a transição de fechamento passa por `exigirFechamentoCoerente`.
 */
export const atualizar = async (contexto, id, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const atualizado = await emTransacao(TRANSACAO_CURTA, async (tx) => {
    const previa = await buscarRegistro(cli, id, tx);
    if (!previa) throw erroNaoEncontrado();
    const ponto = textoOuNulo(previa.dados?.ponto_suplementacao_id);
    if (ponto) await travarCocho(tx, cli, previa.empresa_id, ponto);
    const existente = await lerParaAtualizar(tx, 'SuplementacaoEvento', cli, id);
    if (!existente) throw erroNaoEncontrado();
    if (textoOuNulo(existente.dados?.ponto_suplementacao_id) !== ponto) {
      throw new AppError('CONCURRENCY_CONFLICT', MENSAGEM_CONFLITO_SEM_CHAVE);
    }
    if (documentoCancelado(existente.dados)) {
      throw new AppError('SUPLEMENTACAO_REGISTRO_CANCELADO', 'este lançamento de suplementação foi cancelado e não aceita alteração', { details: { entidade: ENTIDADE, id } });
    }
    return aplicarPatchDoEvento(tx, contexto, cli, existente, entrada);
  }, {}, MENSAGEM_CONFLITO_SEM_CHAVE);
  return documentoComoPublico(atualizado);
};

/**
 * As regras do PATCH de fechamento/reabertura sobre um evento JÁ travado (trava do cocho e linha
 * `FOR UPDATE`, não cancelado): lista fechada de campos, tipos, coerência do fechamento, gravação e
 * auditoria. Usada pelo PATCH e, desde a D-PROD-437, pelo fechamento do período anterior dentro do
 * comando `lancamento-com-lotes` (mesma transação do lançamento).
 *
 * D-PROD-438 (cocho, fatia 2): `doServidor` são campos que só o servidor grava, juntados DEPOIS da lista fechada
 * (o comando põe `fatores_aprendidos` no evento que fechou). Na REABERTURA (`dias_periodo` preenchido → null), o que o
 * fechamento ensinou ao fator do grupo é desfeito (cada posição volta ao `antes` se ainda está no `depois`) e
 * `fatores_aprendidos` sai do evento.
 *
 * D-PROD-440 (fatia 4): na reabertura saem também a base e a sobra medida do fechamento pelas passagens; as passagens
 * que o fechamento fechou voltam a ficar abertas e as do ciclo são reconstruídas (`sincronizarPassagensDoCiclo`).
 * @param {any} tx @param {any} contexto @param {string} cli @param {any} existente @param {Record<string, unknown>} entrada
 * @param {Record<string, unknown>} [doServidor]
 */
export const aplicarPatchDoEvento = async (tx, contexto, cli, existente, entrada, doServidor = {}) => {
  const id = existente.id;
  exigirSomenteCamposPermitidos(entrada, CAMPOS_PATCH_PERMITIDOS, { entidade: ENTIDADE, empresaAtual: existente.empresa_id });
  exigirTiposDoFechamento(entrada, ENTIDADE);
  await exigirFechamentoCoerente(tx, cli, existente, entrada);
  const reabrindo = Object.prototype.hasOwnProperty.call(entrada, 'dias_periodo') && nulo(entrada.dias_periodo) && !nulo(existente.dados?.dias_periodo);
  const desfazer = reabrindo ? await desfazerFatoresAprendidos(tx, cli, existente) : { auditorias: [] };
  const patch = montarDocumento(cli, { ...documentoComoPublico(existente), ...entrada, ...doServidor }, { atualizacao: true, id, dadosAnteriores: existente.dados });
  if (reabrindo) {
    delete patch.dados[CAMPO_FATORES_APRENDIDOS];
    for (const c of CAMPOS_EVENTO_FECHAMENTO_PASSAGENS) delete patch.dados[c];
  }
  let registro = await atualizarRegistroPorId(tx, cli, id, patch);
  for (const auditoria of desfazer.auditorias) await registrarEvento(contexto, auditoria, tx);
  if (reabrindo) registro = await reabrirPassagensDoCiclo(tx, contexto, cli, existente, registro);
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
};

/**
 * D-PROD-440 — reabertura por PATCH: as passagens que o fechamento do ciclo fechou (`passagem_fim =
 * 'fechamento_ciclo'`, fechadas pelo lançamento que fechou o período) voltam a ficar abertas, e as passagens do ciclo
 * são reconstruídas pela linha do tempo do rebanho. Devolve o evento relido (o resumo das passagens mudou nele).
 * @param {any} tx @param {any} contexto @param {string} cli @param {any} existente o evento antes da reabertura
 * @param {any} registro o evento reaberto
 */
const reabrirPassagensDoCiclo = async (tx, contexto, cli, existente, registro) => {
  const ponto = textoOuNulo(existente.dados?.ponto_suplementacao_id);
  if (!ponto) return registro;
  const fechouPor = textoOuNulo(existente.dados?.[CAMPO_FECHADO_POR_EVENTO]);
  const linhas = /** @type {any[]} */ (await tx.$queryRaw`SELECT id, cliente_id, empresa_id, dados, "createdAt", "updatedAt" FROM "SuplementacaoLote"
    WHERE cliente_id = ${cli} AND dados->>'suplementacao_evento_id' = ${existente.id} ORDER BY id FOR UPDATE`);
  for (const linha of linhas) {
    const d = linha.dados ?? {};
    if (documentoCancelado(d) || d.passagem_fim !== 'fechamento_ciclo') continue;
    if (fechouPor && d.passagem_fechada_por?.id && d.passagem_fechada_por.id !== fechouPor) continue;
    const dados = { ...d };
    for (const c of CAMPOS_LINHA_FECHAMENTO_PASSAGENS) dados[c] = null;
    const novo = await tx.suplementacaoLote.update({ where: { cliente_id_id: { cliente_id: cli, id: linha.id } }, data: { dados } });
    await registrarEvento(contexto, {
      acao: 'update', entidade: 'SuplementacaoLote', entidadeId: linha.id,
      dadosAnteriores: documentoComoPublico(linha), dadosNovos: { ...documentoComoPublico(novo), comando: 'reabrir_passagem' },
    }, tx);
  }
  // O reajuste que o abastecimento que fechou fez (medição no pasto vazio) é desfeito com o ciclo reaberto.
  if (fechouPor) await desfazerReajusteDoAbastecimento(tx, contexto, { lancamentoId: fechouPor });
  const reaberto = await lerParaAtualizar(tx, ENTIDADE, cli, existente.id);
  await sincronizarPassagensDoCiclo(tx, contexto, { evento: reaberto, origem: { tipo: 'lancamento', id: fechouPor ?? existente.id } });
  return (await lerParaAtualizar(tx, ENTIDADE, cli, existente.id)) ?? registro;
};

/** R2A (D-PROD-99): DELETE desmontaria o evento sem devolver estoque — nada é removido. */
export const excluir = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const existente = await buscarRegistro(auth.clienteId, id);
  if (!existente) throw erroNaoEncontrado();
  throw movimentoExigeCancelamento(ENTIDADE);
};


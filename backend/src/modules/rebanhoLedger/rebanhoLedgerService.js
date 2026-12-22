/**
 * Ledger do rebanho por posição — R2E-P1/R1 (D-PROD-107).
 *
 * Numa empresa ATIVADA (`RebanhoLedgerAtivacao`), a fonte de verdade do saldo
 * operacional é o ledger: `EventoRebanho` (fato com dia operacional) +
 * `PartidaRebanho` (delta por posição) + `PesoRebanho` (série de peso).
 * `PosicaoRebanho` é a projeção. `Lote` é só o cadastro de ENTRADA: nenhum
 * manejo cria ou altera Lote numa empresa ativada.
 *
 * Este arquivo: ativação da fazenda nova, entrada pelo cadastro, transferência,
 * cancelamento de qualquer fato do ledger, guarda do cancelamento legado e
 * leituras. Os demais manejos estão em `rebanhoLedgerManejos.js`. As
 * primitivas (motor temporal, série de peso, travas) em `rebanhoLedgerNucleo.js`.
 *
 * Etapa 3B-1 (D-PROD-410): só existe o modelo pasto × categoria (D-PROD-400).
 * Cada comando daqui chama direto a implementação dele
 * (`rebanhoLedgerPastoCategoria.js`); o modelo por origem e a troca de modelo
 * (simulação, ativação do modelo novo e volta) saíram do código.
 *
 * Ativação (etapa 3C): só a da fazenda NOVA, vazia, na criação dela (`ativarEmpresaNova`). A fazenda sem ledger, a
 * ativação de fazenda antiga (saldo de abertura e reconstrução pelas entradas) e o cutover saíram do código.
 */

import { Prisma } from '@prisma/client';

import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { agoraDoServidor, hojeDaEmpresa } from './rebanhoLedgerTempo.js';
import { executarComIdempotencia, fingerprintDePayload } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { emTransacao, instrucaoCancelada } from '../../shared/prisma/transacaoConcorrente.js';
import {
  COMANDO_LEDGER,
  MODELO_PASTO_CATEGORIA,
  ativacaoDaEmpresa,
  ativacaoParaLeitura,
  ativacaoTravadaDaEmpresa,
  comoData,
  dataOperacionalValida,
  diaDe,
  diaDoBanco,
  invalido,
  pesoNum,
  primeirosSaldosNegativos,
  recusa,
  texto,
  travarAreas,
  violacoesDePrecondicao,
} from './rebanhoLedgerNucleo.js';
import { posicoesDaOrigem, primeirosSaldosNegativosPorOrigem } from './rebanhoLedgerOrigem.js';
import {
  cancelarEntradaParaExclusaoPastoCategoria,
  cancelarMovimentoPastoCategoria,
  executarTransferenciaPastoCategoria,
  registrarEntradaPastoCategoria,
} from './rebanhoLedgerPastoCategoria.js';
import { listarPosicoesPastoCategoria } from './rebanhoLedgerLeituraModeloNovo.js';
import { travarCochosDasAreas } from '../suplementacaoEventos/passagensCocho.js';

export { COMANDO_LEDGER, ativacaoDaEmpresa, dataOperacionalValida, diaDe } from './rebanhoLedgerNucleo.js';
export { definirFalhaInjetadaLedger } from './rebanhoLedgerNucleo.js';

export const TIPO_OPERACAO_TRANSFERENCIA = 'rebanho_ledger_transferencia';
export const MAX_ITENS_TRANSFERENCIA = 50;

// ─── Ativação da empresa ───────────────────────────────────────────────────

/**
 * Etapa 3C: a ÚNICA ativação é a da fazenda NOVA, na mesma transação que a cria (`empresaService`). Toda fazenda
 * nasce no ledger, no modelo pasto × categoria: não existe mais fazenda "sem ledger" (cadastro com saldo no
 * cabeçalho), nem ativação de fazenda antiga (saldo de abertura, reconstrução pelas entradas) nem cutover.
 * A fazenda tem de estar vazia (sem entrada de animais nem grupo): nenhum fato é criado; a data de corte é só
 * informativa (o hoje da fazenda; sem fuso ainda, o dia do servidor).
 * @param {any} tx
 * @param {{auth: any, requestId: string}} contexto
 * @param {string} empresaId
 */
export const ativarEmpresaNova = async (tx, contexto, empresaId) => {
  const auth = exigirAuthContext(contexto?.auth);
  // PR174-R2: trava a Empresa (o POST genérico usa FOR SHARE nela antes de ler a ativação).
  const [empresa] = /** @type {Array<{id: string, fuso_horario: string|null}>} */ (await tx.$queryRaw`SELECT id, fuso_horario FROM "Empresa" WHERE cliente_id = ${auth.clienteId} AND id = ${empresaId} FOR UPDATE`);
  if (!empresa) throw new AppError('EMPRESA_NOT_FOUND', 'empresa não encontrada');
  if (await ativacaoDaEmpresa(tx, auth.clienteId, empresaId)) throw recusa('REBANHO_LEDGER_JA_ATIVO', 'o ledger já está ativo nesta empresa');
  const [ocupada] = /** @type {Array<{entradas: number, grupos: number}>} */ (await tx.$queryRaw`
    SELECT (SELECT count(*) FROM "CADANIMAIS" l WHERE l.cliente_id = ${auth.clienteId} AND l.empresa_id = ${empresaId})::int AS entradas,
           (SELECT count(*) FROM "PosicaoRebanho" p WHERE p.cliente_id = ${auth.clienteId} AND p.empresa_id = ${empresaId})::int AS grupos`);
  if (ocupada?.entradas || ocupada?.grupos) {
    throw recusa('REBANHO_ATIVACAO_EMPRESA_NAO_VAZIA', 'só a fazenda nova, sem entrada de animais nem grupo, é ativada', { entradas: ocupada.entradas, grupos: ocupada.grupos });
  }
  const dia = empresa.fuso_horario ? (await hojeDaEmpresa(tx, auth.clienteId, empresaId)).hoje : agoraDoServidor().toISOString().slice(0, 10);
  await tx.rebanhoLedgerAtivacao.create({
    data: {
      cliente_id: auth.clienteId, empresa_id: empresaId, data_corte: comoData(dia), modo: MODO_ATIVACAO_FAZENDA_NOVA, ativado_por_usuario_id: auth.usuarioId,
      modelo: MODELO_PASTO_CATEGORIA, modelo_ativado_em: new Date(), modelo_ativado_por_usuario_id: auth.usuarioId ?? null,
    },
  });
  await registrarEvento(contexto, { acao: 'create', entidade: 'RebanhoLedgerAtivacao', entidadeId: empresaId, dadosNovos: { empresa_id: empresaId, modo: MODO_ATIVACAO_FAZENDA_NOVA, modelo: MODELO_PASTO_CATEGORIA, data_corte: dia, posicoes: 0, total: 0, eventos: [] } }, tx);
  return { empresa_id: empresaId, modo: MODO_ATIVACAO_FAZENDA_NOVA, modelo: MODELO_PASTO_CATEGORIA, data_corte: dia };
};

/** O `modo` gravado na ativação da fazenda nova (o mesmo valor de sempre: as entradas vêm depois, uma a uma). */
export const MODO_ATIVACAO_FAZENDA_NOVA = 'entradas';

/**
 * Ordem de travas do ledger é ÁREA → LOTE/POSIÇÃO. A exclusão do cadastro trava
 * o Lote (FOR UPDATE); numa empresa ativada ela chama isto ANTES (deadlock 40P01
 * visto em teste: transferência segura a área e pede KEY SHARE no Lote).
 */
export const travarAreasDoLoteNoLedger = async (tx, clienteId, loteId) => {
  const lote = await tx.entradaAnimais.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: loteId } }, select: { empresa_id: true } });
  const ativacao = lote ? await ativacaoTravadaDaEmpresa(tx, clienteId, lote.empresa_id) : null;
  if (!lote || !ativacao) return;
  // As posições da entrada são os grupos com partidas desta origem.
  await travarAreas(tx, clienteId, lote.empresa_id, (await posicoesDaOrigem(tx, clienteId, loteId)).map((p) => p.area_id));
};

/**
 * Cadastro da entrada: trava empresa → área → cocho ANTES da primeira gravação, a mesma ordem dos outros manejos.
 * Sem isto o cadastro gravava a entrada, pegava a numeração (uma linha por organização, segurada até o fim da
 * transação) e só então pedia a área: um manejo com a área na mão e esperando a numeração fechava o ciclo (40P01).
 * Empresa sem ativação: nada a travar aqui (`registrarEntrada` recusa a entrada inteira).
 */
export const travarAreaDaEntradaNoLedger = async (tx, clienteId, empresaId, areaId) => {
  if (!areaId || !(await ativacaoTravadaDaEmpresa(tx, clienteId, empresaId))) return;
  await travarAreas(tx, clienteId, empresaId, [areaId]);
  await travarCochosDasAreas(tx, clienteId, [areaId]);
};

// ─── Entrada (cadastro de lote numa empresa ativada) ───────────────────────

/**
 * Cadastro da entrada = ENTRADA no ledger, na mesma transação do INSERT da entrada. Etapa 3C: toda fazenda está no
 * ledger — sem a ativação, a entrada é recusada inteira (nada é gravado).
 */
export const registrarEntrada = async (tx, contexto, lote) => {
  const auth = exigirAuthContext(contexto?.auth);
  // PR174-R6: serializa com a ativação (que trava a Empresa FOR UPDATE).
  const ativacao = await ativacaoTravadaDaEmpresa(tx, auth.clienteId, lote.empresa_id);
  if (!ativacao) throw recusa('REBANHO_LEDGER_INATIVO', 'o ledger de posições não está ativo nesta empresa', { empresa_id: lote.empresa_id });
  // Etapa 2: a entrada pode ter várias categorias — cada linha vira o seu grupo no pasto, todas no MESMO evento de
  // entrada e com a mesma origem (a entrada).
  return registrarEntradaPastoCategoria(tx, contexto, lote, ativacao);
};

/**
 * Exclusão do cadastro numa empresa ativada: só se as posições do lote não
 * têm NENHUM fato ativo além da própria entrada/abertura. Então a entrada é
 * cancelada (partidas e pesos inativos, posições zeradas) e o chamador marca
 * o tombstone. Histórico nunca é apagado.
 */
export const cancelarEntradaParaExclusao = async (tx, contexto, lote) => {
  const auth = exigirAuthContext(contexto?.auth);
  const ativacao = await ativacaoTravadaDaEmpresa(tx, auth.clienteId, lote.empresa_id);
  if (!ativacao) return { ativo: false, desfeito: null };
  return cancelarEntradaParaExclusaoPastoCategoria(tx, contexto, lote, ativacao);
};

// ─── Transferência (multi-posição, retroativa) ─────────────────────────────

export const lerEntradaTransferencia = (entrada) => {
  const operationKey = texto(entrada?.operation_id);
  const empresaId = texto(entrada?.empresa_id);
  const areaDestinoId = texto(entrada?.area_destino_id);
  const data = texto(entrada?.data_movimentacao);
  if (!operationKey || !empresaId || !areaDestinoId || !data) throw invalido('operation_id, empresa_id, area_destino_id, data_movimentacao e itens são obrigatórios');
  if (!dataOperacionalValida(data)) throw invalido('data_movimentacao inválida', { field: 'data_movimentacao' });
  const brutos = entrada?.itens;
  if (!Array.isArray(brutos) || brutos.length < 1 || brutos.length > MAX_ITENS_TRANSFERENCIA) throw invalido(`itens deve ter de 1 a ${MAX_ITENS_TRANSFERENCIA} posições`, { field: 'itens' });
  const itens = brutos.map((it, i) => {
    const posicaoId = texto(it?.posicao_id);
    if (!posicaoId) throw invalido('posicao_id obrigatório', { field: `itens[${i}].posicao_id` });
    if (!Number.isInteger(it?.quantidade) || it.quantidade <= 0) throw invalido('quantidade deve ser inteiro positivo', { field: `itens[${i}].quantidade` });
    return { posicao_id: posicaoId, quantidade: it.quantidade };
  });
  if (new Set(itens.map((i) => i.posicao_id)).size !== itens.length) throw invalido('posição repetida em itens', { field: 'itens' });
  const observacoes = typeof entrada?.observacoes === 'string' ? entrada.observacoes.trim() || null : null;
  return { operationKey, empresaId, areaDestinoId, data, dia: diaDe(data), itens, observacoes };
};

/**
 * Núcleo da transferência, dentro da transação/idempotência do chamador
 * (o comando de transferência do rebanho).
 */
export const executarTransferencia = async (tx, contexto, e) => {
  const auth = exigirAuthContext(contexto?.auth);
  const ativacao = await ativacaoTravadaDaEmpresa(tx, auth.clienteId, e.empresaId);
  if (!ativacao) throw recusa('REBANHO_LEDGER_INATIVO', 'o ledger de posições não está ativo nesta empresa');
  return executarTransferenciaPastoCategoria(tx, contexto, e, ativacao);
};

export const transferir = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const e = lerEntradaTransferencia(entrada);
  const fingerprint = fingerprintDePayload({ comando: COMANDO_LEDGER, ...e, operationKey: undefined });
  const prisma = getPrismaClient();
  const r = await prisma.$transaction(async (tx) =>
    executarComIdempotencia(tx, {
      clienteId: auth.clienteId,
      operationKey: e.operationKey,
      tipoOperacao: TIPO_OPERACAO_TRANSFERENCIA,
      fingerprint,
      executar: async () => {
        const empresa = await tx.empresa.findUnique({ where: { cliente_id_id: { cliente_id: auth.clienteId, id: e.empresaId } }, select: { id: true } });
        if (!empresa) throw new AppError('EMPRESA_NOT_FOUND', 'empresa não encontrada');
        return executarTransferencia(tx, contexto, e);
      },
    })
  );
  return { status: r.httpStatus, body: { ...r.body, replay: r.replay } };
};

// ─── Cancelamento (chamado pelo endpoint único de cancelamento) ─────────────

/** Movimento do mapa gravado pelo ledger? */
export const ehMovimentoDoLedger = (mov) => mov?.dados?.efeito_servidor?.comando === COMANDO_LEDGER;

/**
 * Numa empresa ATIVADA, movimento legado (anterior ao ledger) não é desfeito
 * pelo caminho antigo — mexeria em `Lote` e abriria duas verdades (drift
 * reproduzido no RED B). O histórico continua consultável; a correção é um
 * fato novo no ledger.
 */
export const exigirCancelamentoLegadoPermitido = async (tx, clienteId, mov) => {
  if (ehMovimentoDoLedger(mov)) return;
  if (await ativacaoDaEmpresa(tx, clienteId, mov.empresa_id)) {
    throw recusa(
      'REBANHO_LEDGER_CANCELAMENTO_LEGADO',
      'esta empresa usa o ledger de posições: movimentos anteriores à ativação ficam no histórico e não são desfeitos pelo modelo antigo; registre a correção como um novo manejo',
      { movimentacao_id: mov.id }
    );
  }
};

/**
 * PR174-R6 — vínculos CAUSAIS de outros módulos (cancelamento do ledger).
 * Só por ID estável, nunca por nome ou data:
 *  - documento que cita o próprio movimento (`dados.movimentacao_id`);
 *  - documento que cita uma posição que NASCEU deste evento (a primeira
 *    partida ativa dela, na ordem (data, registrado_em, id), é deste evento):
 *    sem o movimento a posição não existiria, logo o documento depende dele.
 * Posição que já existia antes (o movimento só somou cabeças) não gera
 * vínculo aqui: saldo e peso dela já são protegidos pela linha do tempo.
 * Consultas limitadas ao tenant + empresa e a no máximo 20 bloqueadores.
 */
export const FONTES_JSON_CAUSAIS = Object.freeze(['MovimentacaoPecuaria', 'SuplementacaoEvento', 'SuplementacaoLote', 'AplicacaoMedicamento', 'EventoSanitario', 'ManejoTecnicoRebanho']);
export const vinculosCausaisDoMovimento = async (tx, clienteId, evento, movimentacaoId) => {
  const nascidas = /** @type {Array<{posicao_id: string}>} */ (await tx.$queryRaw`
    SELECT DISTINCT p.posicao_id FROM "PartidaRebanho" p
     WHERE p.cliente_id = ${clienteId} AND p.evento_id = ${evento.id} AND p.delta > 0
       AND NOT EXISTS (
         SELECT 1 FROM "PartidaRebanho" q JOIN "EventoRebanho" e2 ON e2.cliente_id = q.cliente_id AND e2.id = q.evento_id
          WHERE q.cliente_id = ${clienteId} AND q.posicao_id = p.posicao_id AND q.ativa AND q.evento_id <> ${evento.id}
            AND (e2.data_operacional, e2.registrado_em, e2.id) < (${evento.data_operacional}::date, ${evento.registrado_em}::timestamptz, ${evento.id}))`).map((r) => r.posicao_id);
  const bloqueadores = [];
  if (nascidas.length) {
    const tarefas = await tx.lancamentoTarefa.findMany({ where: { cliente_id: clienteId, empresa_id: evento.empresa_id, posicao_id: { in: nascidas } }, select: { id: true, posicao_id: true, data_inicio: true, data_pedido: true }, take: 20, orderBy: { id: 'asc' } });
    for (const t of tarefas) bloqueadores.push({ tipo: 'LancamentoTarefa', id: t.id, posicao_id: t.posicao_id, data: (t.data_inicio ?? t.data_pedido)?.toISOString?.().slice(0, 10) ?? null });
  }
  for (const tabela of FONTES_JSON_CAUSAIS) {
    if (bloqueadores.length >= 20) break;
    const linhas = /** @type {Array<{id: string, data: string|null}>} */ (await tx.$queryRawUnsafe(
      `SELECT t.id, COALESCE(t.dados->>'data', t.dados->>'data_aplicacao', t.dados->>'data_evento', t.dados->>'data_movimentacao') AS data
         FROM "${tabela}" t
        WHERE t.cliente_id = $1 AND t.empresa_id = $2
          AND COALESCE(t.dados->>'situacao', '') <> 'cancelado'
          -- D-PROD-440: a passagem do cocho que o servidor gravou pela movimentação não é vínculo (é efeito dela).
          AND NOT (t.dados ? 'passagem_chave' AND t.dados->>'passagem_chave' <> ('l:' || t.id))
          AND (t.dados->>'movimentacao_id' = $3
               OR t.dados->>'posicao_id' = ANY($4::text[]) OR t.dados->>'lote_id' = ANY($4::text[])
               OR (jsonb_typeof(t.dados->'posicao_ids') = 'array' AND t.dados->'posicao_ids' ?| $4::text[])
               OR (jsonb_typeof(t.dados->'lote_ids') = 'array' AND t.dados->'lote_ids' ?| $4::text[]))
        ORDER BY t.id LIMIT 20`,
      clienteId, evento.empresa_id, movimentacaoId, nascidas,
    ));
    for (const l of linhas) bloqueadores.push({ tipo: tabela, id: l.id, data: l.data ?? null });
  }
  return bloqueadores;
};

/**
 * D-PROD-311 — regra do proprietário (substitui a parte "causal, não cronológico" da
 * D-PROD-110): uma movimentação só sai se NADA aconteceu DEPOIS dela em nenhuma posição que
 * ela tocou — origem, destinos, lote principal da junção, origem da baixa. Bloqueia:
 *  - outro fato do rebanho posterior na linha do tempo (movimentação, junção, baixa, pesagem),
 *    pela ordem do ledger (data operacional, registrado_em, id);
 *  - documento de outro módulo não cancelado que cite a posição (nutrição/suplementação,
 *    sanidade, medicamento, manejo técnico, movimentação pecuária) ou tarefa, com data de
 *    negócio posterior ao dia do movimento (ou no mesmo dia e registrado depois; sem data,
 *    registrado depois).
 * Exclui-se sempre o mais recente primeiro. No máximo 20 bloqueadores.
 */
export const registrosPosterioresDoMovimento = async (tx, clienteId, evento) => {
  const tocadas = /** @type {Array<{posicao_id: string}>} */ (await tx.$queryRaw`
    SELECT DISTINCT posicao_id FROM "PartidaRebanho" WHERE cliente_id = ${clienteId} AND evento_id = ${evento.id}
    UNION
    SELECT DISTINCT posicao_id FROM "PesoRebanho" WHERE cliente_id = ${clienteId} AND evento_id = ${evento.id}`).map((r) => r.posicao_id);
  if (!tocadas.length) return [];
  const bloqueadores = [];
  const fatos = /** @type {Array<{id: string, movimentacao_id: string|null, tipo: string, data: Date, posicao_id: string|null}>} */ (await tx.$queryRaw`
    SELECT DISTINCT e2.id, e2.movimentacao_id, e2.tipo, e2.data_operacional AS data, e2.registrado_em,
           (SELECT MIN(q2.posicao_id) FROM "PartidaRebanho" q2
             WHERE q2.cliente_id = ${clienteId} AND q2.evento_id = e2.id AND q2.ativa AND q2.posicao_id = ANY(${tocadas}::text[])) AS posicao_id
      FROM "EventoRebanho" e2
     WHERE e2.cliente_id = ${clienteId} AND e2.id <> ${evento.id} AND e2.situacao <> 'cancelado'
       AND (e2.data_operacional, e2.registrado_em, e2.id) > (${evento.data_operacional}::date, ${evento.registrado_em}::timestamptz, ${evento.id})
       AND (EXISTS (SELECT 1 FROM "PartidaRebanho" q WHERE q.cliente_id = ${clienteId} AND q.evento_id = e2.id AND q.ativa AND q.posicao_id = ANY(${tocadas}::text[]))
         OR EXISTS (SELECT 1 FROM "PesoRebanho" w WHERE w.cliente_id = ${clienteId} AND w.evento_id = e2.id AND w.ativa AND w.posicao_id = ANY(${tocadas}::text[])))
     ORDER BY e2.data_operacional, e2.registrado_em, e2.id
     LIMIT 20`);
  for (const f of fatos) {
    bloqueadores.push({ tipo: 'EventoRebanho', evento_tipo: f.tipo, id: f.movimentacao_id ?? f.id, data: diaDoBanco(f.data), posicao_id: f.posicao_id ?? null });
  }
  const dia = diaDoBanco(evento.data_operacional);
  const registradoEm = evento.registrado_em instanceof Date ? evento.registrado_em : new Date(evento.registrado_em);
  if (bloqueadores.length < 20) {
    const tarefas = await tx.lancamentoTarefa.findMany({
      where: { cliente_id: clienteId, empresa_id: evento.empresa_id, posicao_id: { in: tocadas } },
      select: { id: true, posicao_id: true, data_inicio: true, data_pedido: true, createdAt: true },
      take: 200,
      orderBy: { id: 'asc' },
    });
    for (const t of tarefas) {
      const d = (t.data_inicio ?? t.data_pedido)?.toISOString?.().slice(0, 10) ?? null;
      const depois = d ? d > dia || (d === dia && t.createdAt > registradoEm) : t.createdAt > registradoEm;
      if (depois && bloqueadores.length < 20) bloqueadores.push({ tipo: 'LancamentoTarefa', id: t.id, posicao_id: t.posicao_id, data: d });
    }
  }
  for (const tabela of FONTES_JSON_CAUSAIS) {
    if (bloqueadores.length >= 20) break;
    const linhas = /** @type {Array<{id: string, data: string|null}>} */ (await tx.$queryRawUnsafe(
      `SELECT x.id, x.data FROM (
         SELECT t.id, t."createdAt" AS criado,
                NULLIF(LEFT(COALESCE(t.dados->>'data_lancamento', t.dados->>'data', t.dados->>'data_aplicacao', t.dados->>'data_evento', t.dados->>'data_movimentacao'), 10), '') AS data
           FROM "${tabela}" t
          WHERE t.cliente_id = $1 AND t.empresa_id = $2
            AND COALESCE(t.dados->>'situacao', '') <> 'cancelado'
            -- D-PROD-440: a passagem do cocho que o servidor gravou pelas movimentações não é registro posterior (o
            -- fato que a abriu já é); a linha do lançamento (chave l:<id>) continua contando.
            AND NOT (t.dados ? 'passagem_chave' AND t.dados->>'passagem_chave' <> ('l:' || t.id))
            AND (t.dados->>'posicao_id' = ANY($3::text[]) OR t.dados->>'lote_id' = ANY($3::text[])
                 OR (jsonb_typeof(t.dados->'posicao_ids') = 'array' AND t.dados->'posicao_ids' ?| $3::text[])
                 OR (jsonb_typeof(t.dados->'lote_ids') = 'array' AND t.dados->'lote_ids' ?| $3::text[]))
       ) x
       WHERE (x.data IS NOT NULL AND (x.data > $4 OR (x.data = $4 AND x.criado > $5::timestamptz)))
          OR (x.data IS NULL AND x.criado > $5::timestamptz)
       ORDER BY x.id LIMIT 20`,
      clienteId, evento.empresa_id, tocadas, dia, registradoEm.toISOString(),
    ));
    for (const l of linhas) if (bloqueadores.length < 20) bloqueadores.push({ tipo: tabela, id: l.id, data: l.data ?? null });
  }
  return bloqueadores;
};

/**
 * PR178-R2 (D-PROD-110) — recibo idempotente EXATO que gerou o fato.
 *
 * A chave única de `OperacaoIdempotente` é (cliente, operation_key,
 * tipo_operacao): a mesma chave pode existir em tipos diferentes. O recibo de
 * origem é o único `committed` do tenant com a chave do evento, de um dos
 * comandos que gravam fatos do ledger no mapa, cuja resposta guardada cita
 * ESTE evento e ESTE movimento. Zero ou mais de um → não comprovado (409),
 * nada é alterado. Nunca `findFirst` arbitrário.
 *
 * Literais (não importados) para não criar ciclo com os comandos; o teste
 * `exclusaoMovimentacaoLedger` confere que batem com as constantes deles.
 */
export const TIPOS_OPERACAO_ORIGEM_LEDGER = Object.freeze([
  'rebanho_ledger_transferencia',
  'manejo_mapa_lote',
  'manejo_mapa_rebanho',
  'manejo_mapa_juncao_lotes',
  'manejo_mapa_baixa_rebanho',
]);
/** `status`: o da exclusão já feita, na volta da lixeira (D-PROD-730). */
export const reciboDeOrigemDoFato = async (tx, clienteId, evento, movimentacaoId, status = 'committed') => {
  const recibos = /** @type {Array<{id: string, tipo_operacao: string}>} */ (await tx.$queryRaw`
    SELECT o.id, o.tipo_operacao FROM "OperacaoIdempotente" o
     WHERE o.cliente_id = ${clienteId} AND o.operation_key = ${evento.operation_id} AND o.status = ${status}
       AND o.tipo_operacao = ANY(${[...TIPOS_OPERACAO_ORIGEM_LEDGER]}::text[])
       AND o.response_json->'evento'->>'id' = ${evento.id}
       AND o.response_json->'movimentacao'->>'id' = ${movimentacaoId}
     LIMIT 2`);
  if (recibos.length !== 1) {
    throw recusa('CANCELAMENTO_EFEITO_NAO_COMPROVADO', recibos.length
      ? 'há mais de um recibo confirmado para este fato; a origem é ambígua (nada foi alterado)'
      : 'a operação que gerou o evento não foi confirmada (nada foi alterado)');
  }
  return recibos[0];
};

/**
 * Cancela o EVENTO do ledger ligado ao movimento (qualquer manejo, inclusive os anteriores à migração da etapa 3A):
 * desativa partidas e pesos, revalida a linha do tempo de todas as posições tocadas (posição e origem) e reprojeta.
 * O original fica, marcado `cancelado`. Implementação: `cancelarMovimentoPastoCategoria`.
 */
export const cancelarMovimentoDoLedger = async (tx, contexto, mov, motivo, operationKey) => {
  const auth = exigirAuthContext(contexto?.auth);
  const ativacao = await ativacaoTravadaDaEmpresa(tx, auth.clienteId, mov.empresa_id);
  return cancelarMovimentoPastoCategoria(tx, contexto, mov, motivo, operationKey, ativacao);
};

// ─── Leituras ──────────────────────────────────────────────────────────────

/** Posições atuais da empresa (o mapa lê daqui quando o ledger está ativo). */
export const listarPosicoes = async (contexto, { empresa_id: empresaId, incluir_vazias: incluirVazias }) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const ativacao = await ativacaoParaLeitura(prisma, auth.clienteId, empresaId);
  if (!ativacao) return { ativo: false, modo: null, data_corte: null, itens: [] };
  return listarPosicoesPastoCategoria(contexto, { empresa_id: empresaId, incluir_vazias: incluirVazias }, ativacao);
};

/** Saldo e peso em uma data (fim do dia) por posição, a partir das partidas e pesos ativos. */
export const saldosNaData = async (contexto, { empresa_id: empresaId, data, area_id: areaId }) => {
  const auth = exigirAuthContext(contexto?.auth);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(data ?? '')) || !dataOperacionalValida(data)) throw invalido('data deve ser AAAA-MM-DD de calendário real', { field: 'data' });
  const prisma = getPrismaClient();
  if (!(await ativacaoParaLeitura(prisma, auth.clienteId, empresaId))) throw recusa('REBANHO_LEDGER_INATIVO', 'o ledger de posições não está ativo nesta empresa');
  // Etapa 3B-2: a posição não tem mais entrada própria (a origem mora em cada partida); `lote_entrada_id` fica nulo na
  // resposta, para o contrato de sempre.
  const linhas = /** @type {Array<{posicao_id: string, area_id: string, area_nome: string, nome: string, lote_operacional_id: string|null, lote_operacional_nome: string|null, categoria: string|null, sexo: string|null, lote_entrada_id: string|null, saldo: number, peso: any}>} */ (
    await prisma.$queryRaw`
      SELECT p.id AS posicao_id, p.area_id, a.nome AS area_nome, p.nome,
             p.lote_operacional_id, lo.nome AS lote_operacional_nome,
             p.categoria, p.sexo, NULL::text AS lote_entrada_id,
             COALESCE((SELECT SUM(x.delta) FROM "PartidaRebanho" x WHERE x.cliente_id = p.cliente_id AND x.posicao_id = p.id AND x.ativa AND x.data_operacional <= ${data}::date), 0)::int AS saldo,
             (SELECT w.peso_medio_kg FROM "PesoRebanho" w WHERE w.cliente_id = p.cliente_id AND w.posicao_id = p.id AND w.ativa AND w.data_operacional <= ${data}::date
               ORDER BY w.data_operacional DESC, w."createdAt" DESC, w.id DESC LIMIT 1) AS peso
        FROM "PosicaoRebanho" p
        JOIN "AreaPastagem" a ON a.cliente_id = p.cliente_id AND a.id = p.area_id
        LEFT JOIN "LoteOperacional" lo ON lo.cliente_id = p.cliente_id AND lo.empresa_id = p.empresa_id AND lo.id = p.lote_operacional_id
       WHERE p.cliente_id = ${auth.clienteId} AND p.empresa_id = ${empresaId}
         ${areaId ? Prisma.sql`AND p.area_id = ${areaId}` : Prisma.empty}
       ORDER BY p.area_id, p.id`
  );
  const comSaldo = linhas.filter((l) => l.saldo !== 0).map((l) => ({ ...l, peso_medio_kg: pesoNum(l.peso), peso: undefined }));
  const porArea = {};
  for (const l of comSaldo) porArea[l.area_id] = { area_id: l.area_id, area_nome: l.area_nome, total: (porArea[l.area_id]?.total ?? 0) + l.saldo };
  return { data, posicoes: comSaldo, areas: Object.values(porArea), total: comSaldo.reduce((t, l) => t + l.saldo, 0) };
};

/** Máximo de datas num pedido de totais. */
export const MAX_DATAS_DOS_TOTAIS = 31;

/**
 * O total de cabeças da fazenda (ou de uma área) no fim de cada dia pedido, na ordem do pedido, numa consulta só. É o
 * `total` de `saldosNaData`, sem posições nem peso: o gráfico do Início pedia um dia por vez para usar só ele.
 * @param {any} contexto
 * @param {{ empresa_id: string, datas: string, area_id?: string }} filtros `datas`: dias AAAA-MM-DD separados por vírgula
 */
export const totaisNasDatas = async (contexto, { empresa_id: empresaId, datas, area_id: areaId }) => {
  const auth = exigirAuthContext(contexto?.auth);
  const dias = String(datas ?? '').split(',');
  if (dias.length > MAX_DATAS_DOS_TOTAIS) throw invalido(`peça no máximo ${MAX_DATAS_DOS_TOTAIS} datas`, { field: 'datas' });
  if (dias.some((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d) || !dataOperacionalValida(d))) {
    throw invalido('datas deve ter dias AAAA-MM-DD de calendário real, separados por vírgula', { field: 'datas' });
  }
  if (new Set(dias).size !== dias.length) throw invalido('a mesma data foi pedida mais de uma vez', { field: 'datas' });
  const prisma = getPrismaClient();
  if (!(await ativacaoParaLeitura(prisma, auth.clienteId, empresaId))) throw recusa('REBANHO_LEDGER_INATIVO', 'o ledger de posições não está ativo nesta empresa');
  const linhas = /** @type {Array<{dia: string, total: number}>} */ (
    await prisma.$queryRaw`
      WITH movimento AS MATERIALIZED (
        SELECT x.data_operacional, SUM(x.delta) AS delta
          FROM "PartidaRebanho" x
          JOIN "PosicaoRebanho" p ON p.cliente_id = x.cliente_id AND p.id = x.posicao_id
         WHERE x.cliente_id = ${auth.clienteId} AND x.ativa AND p.empresa_id = ${empresaId}
           ${areaId ? Prisma.sql`AND p.area_id = ${areaId}` : Prisma.empty}
         GROUP BY x.data_operacional
      )
      SELECT d.dia, (SELECT COALESCE(SUM(m.delta), 0) FROM movimento m WHERE m.data_operacional <= d.dia::date)::int AS total
        FROM unnest(${dias}::text[]) AS d(dia)`
  );
  const porDia = new Map(linhas.map((l) => [l.dia, l.total]));
  return { totais: dias.map((data) => ({ data, total: porDia.get(data) ?? 0 })) };
};

/** Pré-condições violadas listadas por padrão, e o máximo que um pedido pode querer. */
export const LIMITE_DA_VERIFICACAO = 100;
export const LIMITE_MAXIMO_DA_VERIFICACAO = 500;
const LEITURA_DA_VERIFICACAO = Object.freeze({ maxWait: 2000, timeout: 20000, isolationLevel: /** @type {const} */ ('RepeatableRead') });
const INSTRUCAO_MAXIMA_MS = 15000;
const VERIFICACAO_SEM_PRAZO = 'a verificação do rebanho não terminou no prazo; tente de novo num horário de menos uso; nada foi gravado';

/**
 * Transação só de leitura (o PostgreSQL recusa qualquer escrita nela) com tempo máximo por instrução.
 * @template T @param {(tx: any) => Promise<T>} fn @returns {Promise<T>}
 */
const lerComPrazo = async (fn) => {
  try {
    return await emTransacao(LEITURA_DA_VERIFICACAO, async (tx) => {
      await tx.$queryRaw`SET TRANSACTION READ ONLY`;
      await tx.$queryRaw`SELECT set_config('statement_timeout', ${`${INSTRUCAO_MAXIMA_MS}ms`}, true)`;
      return fn(tx);
    }, {}, VERIFICACAO_SEM_PRAZO);
  } catch (erro) {
    if (instrucaoCancelada(erro)) throw new AppError('CONCURRENCY_CONFLICT', VERIFICACAO_SEM_PRAZO, { cause: erro });
    throw erro;
  }
};

/**
 * Reconciliação read-only: projeção × partidas, fins de dia negativos, peso
 * projetado × última observação, e conservação (entradas + nascimentos −
 * mortes/abates = saldo total) e pré-condições de fatos sem delta (R3).
 *
 * D-PROD-702: roda numa transação só leitura com tempo máximo por instrução (a fazenda grande demais responde 409, sem
 * prender o banco). Quem já tem a sua transação de leitura a passa em `tx`. `limite` é o teto das pré-condições
 * listadas; `limite` itens na resposta = pode haver mais.
 * @param {any} contexto @param {{ empresa_id: string }} filtros
 * @param {{ tx?: any, limite?: number }} [opcoes]
 */
export const verificarLedger = async (contexto, { empresa_id: empresaId }, { tx, limite = LIMITE_DA_VERIFICACAO } = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  if (!tx) return lerComPrazo((leitura) => verificarLedger(contexto, { empresa_id: empresaId }, { tx: leitura, limite }));
  const prisma = tx;
  const divergentes = /** @type {Array<{posicao_id: string, projecao: number, ledger: number}>} */ (
    await prisma.$queryRaw`
      SELECT p.id AS posicao_id, p.quantidade_cabecas AS projecao, COALESCE(SUM(x.delta) FILTER (WHERE x.ativa), 0)::int AS ledger
        FROM "PosicaoRebanho" p LEFT JOIN "PartidaRebanho" x ON x.cliente_id = p.cliente_id AND x.posicao_id = p.id
       WHERE p.cliente_id = ${auth.clienteId} AND p.empresa_id = ${empresaId}
       GROUP BY p.id HAVING p.quantidade_cabecas <> COALESCE(SUM(x.delta) FILTER (WHERE x.ativa), 0)`
  );
  const pesosDivergentes = /** @type {Array<{posicao_id: string}>} */ (
    await prisma.$queryRaw`
      SELECT p.id AS posicao_id FROM "PosicaoRebanho" p
       WHERE p.cliente_id = ${auth.clienteId} AND p.empresa_id = ${empresaId}
         AND EXISTS (SELECT 1 FROM "PesoRebanho" w WHERE w.cliente_id = p.cliente_id AND w.posicao_id = p.id)
         AND p.peso_medio_kg IS DISTINCT FROM (SELECT w.peso_medio_kg FROM "PesoRebanho" w JOIN "EventoRebanho" ev ON ev.cliente_id = w.cliente_id AND ev.id = w.evento_id
                                                WHERE w.cliente_id = p.cliente_id AND w.posicao_id = p.id AND w.ativa
                                               ORDER BY w.data_operacional DESC, ev.registrado_em DESC, ev.id DESC, w."createdAt" DESC, w.id DESC LIMIT 1)`
  );
  const [conservacao] = /** @type {Array<{entradas: number, nascimentos: number, saidas: number, internos: number, saldo: number}>} */ (
    await prisma.$queryRaw`
      SELECT COALESCE(SUM(x.delta) FILTER (WHERE e.tipo IN ('SALDO_ABERTURA','ENTRADA')), 0)::int AS entradas,
             COALESCE(SUM(x.delta) FILTER (WHERE e.tipo = 'NASCIMENTO'), 0)::int AS nascimentos,
             COALESCE(SUM(x.delta) FILTER (WHERE e.tipo IN ('MORTE','ABATE')), 0)::int AS saidas,
             COALESCE(SUM(x.delta) FILTER (WHERE e.tipo IN ('TRANSFERENCIA','MUDANCA_CATEGORIA','JUNCAO','PESAGEM')), 0)::int AS internos,
             COALESCE(SUM(x.delta), 0)::int AS saldo
        FROM "PartidaRebanho" x JOIN "EventoRebanho" e ON e.cliente_id = x.cliente_id AND e.id = x.evento_id
       WHERE x.cliente_id = ${auth.clienteId} AND x.empresa_id = ${empresaId} AND x.ativa`
  );
  const ids = (await prisma.posicaoRebanho.findMany({ where: { cliente_id: auth.clienteId, empresa_id: empresaId }, select: { id: true } })).map((p) => p.id);
  const negativos = await primeirosSaldosNegativos(prisma, auth.clienteId, ids);
  // As pré-condições olham só os eventos do modelo pasto × categoria (os anteriores à migração da etapa 3A citam
  // posições antigas, cujas partidas foram para os grupos). Modelo antigo com saldo → 409 (`ativacaoParaLeitura`).
  await ativacaoParaLeitura(prisma, auth.clienteId, empresaId);
  // PR174-R3: fatos sem delta (pesagem/nascimento) cuja pré-condição não vale mais na data deles.
  const precondicoesVioladas = await violacoesDePrecondicao(prisma, auth.clienteId, { empresaId, limite });
  const conserva = !!conservacao && conservacao.internos === 0 && conservacao.entradas + conservacao.nascimentos + conservacao.saidas === conservacao.saldo;
  // Etapa 3B-1 (D-PROD-410): QUALQUER partida ativa sem origem quebra a integridade (a 3B-2 torna a coluna NOT NULL),
  // e nenhuma origem pode ter fim de dia negativo.
  const [semOrigem] = /** @type {Array<{n: number}>} */ (await prisma.$queryRaw`
    SELECT count(*)::int AS n FROM "PartidaRebanho" x
     WHERE x.cliente_id = ${auth.clienteId} AND x.empresa_id = ${empresaId} AND x.ativa AND x.origem_id IS NULL`);
  const negativosPorOrigem = (await primeirosSaldosNegativosPorOrigem(prisma, auth.clienteId, ids)).map((n) => ({ ...n, dia: diaDoBanco(n.dia) }));
  const partidasSemOrigem = semOrigem?.n ?? 0;
  return {
    modelo: MODELO_PASTO_CATEGORIA,
    posicoes: ids.length,
    divergentes,
    pesos_divergentes: pesosDivergentes,
    negativos: negativos.map((n) => ({ ...n, dia: diaDoBanco(n.dia) })),
    negativos_por_origem: negativosPorOrigem,
    partidas_sem_origem: partidasSemOrigem,
    conservacao: { ...conservacao, conserva },
    precondicoes_violadas: precondicoesVioladas,
    integro: !divergentes.length && !negativos.length && !pesosDivergentes.length && conserva && !precondicoesVioladas.length && !negativosPorOrigem.length && !partidasSemOrigem,
  };
};

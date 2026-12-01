/**
 * Ledger do rebanho por posição — R2E-P1/R1 (D-PROD-107).
 *
 * Numa empresa ATIVADA (`RebanhoLedgerAtivacao`), a fonte de verdade do saldo
 * operacional é o ledger: `EventoRebanho` (fato com dia operacional) +
 * `PartidaRebanho` (delta por posição) + `PesoRebanho` (série de peso).
 * `PosicaoRebanho` é a projeção. `Lote` é só o cadastro de ENTRADA: nenhum
 * manejo cria ou altera Lote numa empresa ativada.
 *
 * Este arquivo: ativação (dois modos), entrada pelo cadastro, transferência,
 * cancelamento de qualquer fato do ledger, guarda do cancelamento legado e
 * leituras. Os demais manejos estão em `rebanhoLedgerManejos.js`. As
 * primitivas (motor temporal, série de peso, travas) em `rebanhoLedgerNucleo.js`.
 *
 * Etapa 3B-1 (D-PROD-410): só existe o modelo pasto × categoria (D-PROD-400).
 * Cada comando daqui chama direto a implementação dele
 * (`rebanhoLedgerPastoCategoria.js`); o modelo por origem e a troca de modelo
 * (simulação, ativação do modelo novo e volta) saíram do código.
 *
 * Ativação (a empresa já nasce no modelo pasto × categoria, `modelo` gravado):
 *  - `saldo_abertura`: o saldo atual de cada lote legado vira ABERTURA no dia
 *    do corte, no GRUPO (área atual × classificação × identificador do lote);
 *    fatos antes do corte são recusados (passado não reconstruído). A origem da
 *    partida é a entrada rastreada: lote derivado legado (origem MOVIMENTAÇÃO)
 *    segue a movimentação certificada que o criou até a entrada original; sem
 *    prova (ou nascimento legado), a origem é o próprio lote;
 *  - `entradas`: empresa sem histórico legado ativo e com cada lote no estado
 *    da própria entrada — cada cadastro vira a ENTRADA dele (a mesma do
 *    cadastro de uma entrada nova) na sua data de entrada, e a linha do tempo
 *    inteira fica disponível para lançamentos retroativos.
 */

import { Prisma } from '@prisma/client';

import { comEntradaDasLinhas } from '../lotes/entradaDasLinhas.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { exigirAdminTenant } from '../../shared/auth/exigirAdminTenant.js';
import { AppError } from '../../shared/errors/AppError.js';
import { agoraDoServidor, exigirDiaNaoFuturo, hojeDaEmpresa } from './rebanhoLedgerTempo.js';
import { executarComIdempotencia, fingerprintDePayload } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { registrarEvento } from '../auditoria/auditService.js';
import {
  COMANDO_LEDGER,
  TIPOS_EVENTO,
  MODELO_PASTO_CATEGORIA,
  ativacaoDaEmpresa,
  ativacaoParaLeitura,
  ativacaoTravadaDaEmpresa,
  combinarPesos,
  comoData,
  criarEvento,
  dataOperacionalValida,
  diaDe,
  diaDoBanco,
  invalido,
  normal,
  pesoNum,
  primeirosSaldosNegativos,
  recusa,
  registrarPeso,
  texto,
  travarAreas,
  violacoesDePrecondicao,
} from './rebanhoLedgerNucleo.js';
import { posicaoDoGrupo } from './rebanhoLedgerGrupo.js';
import { inserirPartidasComOrigem, posicoesDaOrigem, primeirosSaldosNegativosPorOrigem, validarEReprojetarPorOrigem } from './rebanhoLedgerOrigem.js';
import {
  cancelarEntradaParaExclusaoPastoCategoria,
  cancelarMovimentoPastoCategoria,
  executarTransferenciaPastoCategoria,
  registrarEntradaPastoCategoria,
} from './rebanhoLedgerPastoCategoria.js';
import { listarPosicoesPastoCategoria } from './rebanhoLedgerLeituraModeloNovo.js';

export { COMANDO_LEDGER, ativacaoDaEmpresa, dataOperacionalValida, diaDe } from './rebanhoLedgerNucleo.js';
export { definirFalhaInjetadaLedger } from './rebanhoLedgerNucleo.js';

export const TIPO_OPERACAO_TRANSFERENCIA = 'rebanho_ledger_transferencia';
export const TIPO_OPERACAO_ATIVACAO = 'rebanho_ledger_ativacao';
export const MODOS_ATIVACAO = Object.freeze(['saldo_abertura', 'entradas']);
export const MAX_ITENS_TRANSFERENCIA = 50;
/** Origens de Lote que não são entrada no rebanho (mesma lista de `loteOrigem.js`, sem acento/caixa). */
const ORIGENS_DERIVADAS = Object.freeze(['MOVIMENTACAO', 'REVERSAO MOVIMENTACAO', 'MUDANCA DE CATEGORIA', 'EDICAO MOVIMENTACAO']);
const ehDerivado = (lote) => ORIGENS_DERIVADAS.includes(normal(lote.origem));
const ehNascimentoLegado = (lote) => normal(lote.origem) === 'NASCIMENTO';

// ─── Ativação da empresa ───────────────────────────────────────────────────

/**
 * Linhagem de um lote legado: entrada (o próprio cadastro), derivado
 * rastreado (movimentação certificada que o criou → lote de origem,
 * recursivamente até uma entrada) ou sem prova. Nunca por nome. A origem da
 * partida é `lote_entrada_id` e, sem ele, o próprio lote (`raiz` do sem prova).
 */
const linhagemLegada = async (tx, clienteId, empresaId, lote, porId, profundidade = 0) => {
  if (!ehDerivado(lote)) {
    if (ehNascimentoLegado(lote)) return { origem: `nascimento-legado:${lote.id}`, lote_entrada_id: null, classe: 'nascimento_legado', raiz: lote };
    return { origem: lote.id, lote_entrada_id: lote.id, classe: 'entrada', raiz: lote };
  }
  if (profundidade > 20) return { origem: `legado:${lote.id}`, lote_entrada_id: null, classe: 'derivado_sem_prova', raiz: lote };
  // Movimentação certificada (efeito_servidor reservado) que CRIOU este lote.
  const [mov] = /** @type {Array<{lote_id: string|null, tipo: string|null, efeitos: any}>} */ (
    await tx.$queryRaw`
      SELECT m.dados->>'lote_id' AS lote_id, m.dados->>'tipo' AS tipo, m.dados->'efeito_servidor'->'efeitos' AS efeitos
        FROM "MovimentacaoMapa" m
       WHERE m.cliente_id = ${clienteId} AND m.empresa_id = ${empresaId}
         AND COALESCE(m.dados->>'situacao', '') <> 'cancelado'
         AND jsonb_typeof(m.dados->'efeito_servidor'->'efeitos') = 'array'
         AND EXISTS (SELECT 1 FROM jsonb_array_elements(m.dados->'efeito_servidor'->'efeitos') e
                      WHERE e->>'lote_id' = ${lote.id} AND (e->>'criado')::boolean IS TRUE)
       ORDER BY m."createdAt" LIMIT 1`
  );
  const origemId = mov && Array.isArray(mov.efeitos) ? mov.efeitos.find((x) => x && x.criado !== true && x.lote_id !== lote.id)?.lote_id ?? mov.lote_id : null;
  const origem = origemId && origemId !== lote.id ? porId.get(origemId) ?? (await tx.entradaAnimais.findFirst({ where: { cliente_id: clienteId, empresa_id: empresaId, id: origemId } })) : null;
  if (!origem) return { origem: `legado:${lote.id}`, lote_entrada_id: null, classe: 'derivado_sem_prova', raiz: lote };
  const r = await linhagemLegada(tx, clienteId, empresaId, origem, porId, profundidade + 1);
  return { ...r, classe: r.classe === 'entrada' ? 'derivado_rastreado' : r.classe };
};

/**
 * Ativa o ledger numa empresa (ver modos no topo do arquivo), já no modelo
 * pasto × categoria. Nada é apagado nem alterado em `Lote`; o histórico legado
 * continua consultável.
 *
 * Núcleo da ativação, na transação do chamador (API, cutover e criação de
 * empresa — PR174-R5). Mesmas travas e validações; quem chama decide a
 * autorização e a idempotência.
 * @param {any} tx
 * @param {{auth: any, requestId: string}} contexto
 * @param {{empresaId: string, modo: string, dataCorte: string|null, operationKey?: string}} p
 *   `operationKey` ancora os eventos de abertura/entrada (padrão: `ativacao:<empresa>`,
 *   única porque a empresa só é ativada uma vez).
 */
export const ativarEmpresaNaTransacao = async (tx, contexto, { empresaId, modo, dataCorte, operationKey = `ativacao:${empresaId}` }) => {
  const auth = exigirAuthContext(contexto?.auth);
  // PR174-R2: trava a Empresa (o POST genérico usa FOR SHARE nela antes de ler a ativação).
  const [empresa] = /** @type {Array<{id: string}>} */ (await tx.$queryRaw`SELECT id FROM "Empresa" WHERE cliente_id = ${auth.clienteId} AND id = ${empresaId} FOR UPDATE`);
  if (!empresa) throw new AppError('EMPRESA_NOT_FOUND', 'empresa não encontrada');
  if (await ativacaoDaEmpresa(tx, auth.clienteId, empresaId)) throw recusa('REBANHO_LEDGER_JA_ATIVO', 'o ledger já está ativo nesta empresa');
  // D-PROD-122: o "hoje" da fazenda decide o corte e as entradas. Sem fuso, falha
  // fechado — exceto a empresa SEM nenhuma entrada no modo entradas (empresa nova):
  // ali nenhum fato é criado e a data de corte é só informativa (o modo entradas
  // não aplica corte). Todo fato posterior passa pela guarda e exige o fuso.
  const fusoConfigurado = (await tx.empresa.findUnique({ where: { cliente_id_id: { cliente_id: auth.clienteId, id: empresaId } }, select: { fuso_horario: true } }))?.fuso_horario ?? null;
  const exigirReferencia = () => hojeDaEmpresa(tx, auth.clienteId, empresaId);
  // Trava todas as áreas e lotes da empresa: nenhum manejo legado corre durante a ativação.
  const areas = await tx.areaPastagem.findMany({ where: { cliente_id: auth.clienteId, empresa_id: empresaId }, select: { id: true } });
  const mapaAreas = await travarAreas(tx, auth.clienteId, empresaId, areas.map((a) => a.id));
  await tx.$queryRaw`SELECT id FROM "CADANIMAIS" WHERE cliente_id = ${auth.clienteId} AND empresa_id = ${empresaId} ORDER BY id FOR UPDATE`;
  // Etapa 3B-2: o que entrou vem das linhas (`quantidade_entrada` etc. calculados delas).
  const todos = (await tx.entradaAnimais.findMany({
    where: { cliente_id: auth.clienteId, empresa_id: empresaId, excluido_em: null }, orderBy: { id: 'asc' },
    include: { linhas: { orderBy: { ordem: 'asc' } } },
  })).map(comEntradaDasLinhas);
  const porId = new Map(todos.map((l) => [l.id, l]));

  const [hist] = /** @type {Array<{ativos: number, depois: number}>} */ (
    await tx.$queryRaw`
      SELECT COUNT(*) FILTER (WHERE COALESCE(m.dados->>'situacao', '') <> 'cancelado')::int AS ativos,
             COUNT(*) FILTER (WHERE COALESCE(m.dados->>'situacao', '') <> 'cancelado'
                                AND COALESCE(NULLIF(left(m.dados->>'data_movimentacao', 10), ''), to_char(m."createdAt", 'YYYY-MM-DD')) > ${dataCorte ?? '9999-12-31'})::int AS depois
        FROM "MovimentacaoMapa" m WHERE m.cliente_id = ${auth.clienteId} AND m.empresa_id = ${empresaId}`
  );
  const ativos = todos.filter((l) => l.status === 'Ativo' && l.quantidade_cabecas > 0);
  const semArea = ativos.filter((l) => !l.area_atual_id || !mapaAreas.has(l.area_atual_id));
  if (semArea.length) throw recusa('REBANHO_ATIVACAO_LOTE_SEM_AREA', 'há lote ativo com cabeças e sem área válida nesta empresa; corrija antes de ativar', { lote_ids: semArea.map((l) => l.id) });

  let dataCorteEfetiva = dataCorte;
  const resumo = { entradas: 0, derivados_rastreados: 0, derivados_sem_prova: 0, nascimentos_legados: 0 };
  /** Etapa 3B-1 (D-PROD-410): a ativação nasce no modelo pasto × categoria, antes dos fatos (que a leem). */
  const gravarAtivacao = (dia) => tx.rebanhoLedgerAtivacao.create({
    data: {
      cliente_id: auth.clienteId, empresa_id: empresaId, data_corte: comoData(dia), modo, ativado_por_usuario_id: auth.usuarioId,
      modelo: MODELO_PASTO_CATEGORIA, modelo_ativado_em: new Date(), modelo_ativado_por_usuario_id: auth.usuarioId ?? null,
    },
  });
  const eventos = [];
  const posicaoIds = new Set();
  let total = 0;

  if (modo === 'saldo_abertura') {
    exigirDiaNaoFuturo(await exigirReferencia(), dataCorte);
    if (hist?.depois) throw recusa('REBANHO_ATIVACAO_CORTE_ANTERIOR_AO_HISTORICO', 'há movimentação legada ativa depois da data de corte; escolha um corte igual ou posterior', { quantidade: hist.depois });
    await gravarAtivacao(dataCorte);
    /** @type {Array<{posicao_id: string, origem_id: string, delta: number}>} */
    const partidas = [];
    /** Pares (cabeças, peso) por grupo: o peso do grupo é a média ponderada (desconhecido contamina). */
    const pesosPorGrupo = new Map();
    for (const l of ativos) {
      const lin = await linhagemLegada(tx, auth.clienteId, empresaId, l, porId);
      if (lin.classe === 'derivado_rastreado') resumo.derivados_rastreados += 1;
      else if (lin.classe === 'derivado_sem_prova') resumo.derivados_sem_prova += 1;
      else if (lin.classe === 'nascimento_legado') resumo.nascimentos_legados += 1;
      else resumo.entradas += 1;
      const { posicao } = await posicaoDoGrupo(tx, auth.clienteId, empresaId, l.area_atual_id, {
        categoria: l.categoria ?? null, sexo: l.sexo ?? null, categoria_manejo_id: l.categoria_manejo_id ?? null, categoria_manejo_nome: l.categoria_manejo_nome ?? null,
        identificador_nome: l.identificador_nome ?? null, identificador_sigla: l.identificador_sigla ?? null, identificador_cor: l.identificador_cor ?? null,
      }, { areaNome: mapaAreas.get(l.area_atual_id)?.nome ?? null, dia: dataCorte });
      // A origem é sempre um cadastro em `Lote`: a entrada rastreada ou, sem prova, o próprio lote.
      partidas.push({ posicao_id: posicao.id, origem_id: lin.lote_entrada_id ?? l.id, delta: l.quantidade_cabecas });
      if (!pesosPorGrupo.has(posicao.id)) pesosPorGrupo.set(posicao.id, []);
      pesosPorGrupo.get(posicao.id).push([l.quantidade_cabecas, pesoNum(l.peso_medio_kg)]);
      posicaoIds.add(posicao.id);
      total += l.quantidade_cabecas;
    }
    if (partidas.length) {
      const evento = await criarEvento(tx, {
        clienteId: auth.clienteId, empresaId, tipo: TIPOS_EVENTO.ABERTURA, dia: dataCorte, usuarioId: auth.usuarioId, operationKey: `${operationKey}:${dataCorte}`,
        dados: { origem: 'saldo_atual_do_modelo_legado', modo, ativacao: operationKey, modelo: MODELO_PASTO_CATEGORIA },
      });
      await inserirPartidasComOrigem(tx, { clienteId: auth.clienteId, empresaId, eventoId: evento.id, dia: dataCorte, partidas });
      for (const [posicaoId, pares] of [...pesosPorGrupo.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        if (pares.every(([, w]) => w === null)) continue;
        await registrarPeso(tx, { clienteId: auth.clienteId, empresaId, eventoId: evento.id, posicaoId, dia: dataCorte, peso: combinarPesos(pares) });
      }
      // `dados.origens` (a mesma forma dos manejos do modelo novo): Σ por (grupo, origem).
      const origens = new Map();
      for (const x of partidas) {
        const k = `${x.posicao_id}\u0000${x.origem_id}`;
        origens.set(k, { posicao_id: x.posicao_id, origem_id: x.origem_id, delta: (origens.get(k)?.delta ?? 0) + x.delta });
      }
      await tx.eventoRebanho.update({ where: { cliente_id_id: { cliente_id: auth.clienteId, id: evento.id } }, data: { dados: { ...evento.dados, origens: [...origens.values()] } } });
      await validarEReprojetarPorOrigem(tx, auth.clienteId, [...posicaoIds], 'REBANHO_SALDO_HISTORICO_NEGATIVO', 'a abertura deixaria saldo negativo', (n) => n);
      eventos.push(evento.id);
    }
  } else {
    // Reconstrução pelas ENTRADAS: só quando o passado é exatamente as entradas.
    if (hist?.ativos) throw recusa('REBANHO_ATIVACAO_ENTRADAS_COM_HISTORICO', 'há movimentação legada ativa; cancele-a (ou use o reset de dados de teste) antes de reconstruir pelas entradas', { movimentacoes_ativas: hist.ativos });
    const problemas = [];
    for (const l of todos) {
      const vivo = l.status === 'Ativo' && l.quantidade_cabecas > 0;
      if (ehDerivado(l)) {
        if (vivo) problemas.push({ lote_id: l.id, motivo: 'lote_derivado_ativo' });
        continue;
      }
      if (!vivo) continue;
      if (l.quantidade_cabecas !== l.quantidade_entrada || (l.area_atual_id ?? null) !== (l.area_entrada_id ?? l.area_atual_id ?? null) || !l.data_entrada) {
        problemas.push({ lote_id: l.id, motivo: !l.data_entrada ? 'sem_data_de_entrada' : 'estado_diferente_da_entrada' });
      }
    }
    if (problemas.length) throw recusa('REBANHO_ATIVACAO_ENTRADAS_COM_HISTORICO', 'há lote cujo estado não é a própria entrada; use saldo de abertura ou o reset de dados de teste', { lotes: problemas });
    // D-PROD-122: nenhuma entrada do conjunto pode ser futura (checado antes de qualquer escrita).
    const referencia = ativos.length || fusoConfigurado ? await exigirReferencia() : null;
    if (referencia) {
      const futuras = ativos.map((l) => ({ lote_id: l.id, data: diaDoBanco(l.data_entrada) })).filter((x) => x.data > referencia.hoje).sort((a, b) => a.data.localeCompare(b.data) || a.lote_id.localeCompare(b.lote_id));
      if (futuras.length) exigirDiaNaoFuturo(referencia, futuras[0].data, { lotes: futuras.slice(0, 20) });
    }
    for (const l of ativos) {
      const dia = diaDoBanco(l.data_entrada);
      if (!dataCorteEfetiva || dia < dataCorteEfetiva) dataCorteEfetiva = dia;
    }
    // Sem nenhuma entrada: corte informativo = hoje da fazenda; sem fuso (empresa
    // nova ainda não configurada), o dia do servidor — não decide nenhuma regra.
    dataCorteEfetiva = dataCorteEfetiva ?? referencia?.hoje ?? agoraDoServidor().toISOString().slice(0, 10);
    const ativacao = await gravarAtivacao(dataCorteEfetiva);
    // Cada lote vira a ENTRADA dele, pela mesma função do cadastro de uma entrada nova (grupo, origem, peso).
    const emOrdem = [...ativos].sort((a, b) => diaDoBanco(a.data_entrada).localeCompare(diaDoBanco(b.data_entrada)) || a.id.localeCompare(b.id));
    for (const l of emOrdem) {
      const r = await registrarEntradaPastoCategoria(tx, contexto, l, ativacao);
      resumo.entradas += 1;
      if (!r) continue;
      eventos.push(r.evento_id);
      for (const id of r.posicao_ids) posicaoIds.add(id);
      total += l.quantidade_entrada;
    }
  }

  await registrarEvento(contexto, { acao: 'create', entidade: 'RebanhoLedgerAtivacao', entidadeId: empresaId, dadosNovos: { empresa_id: empresaId, modo, modelo: MODELO_PASTO_CATEGORIA, data_corte: dataCorteEfetiva, posicoes: posicaoIds.size, total, eventos, ...resumo } }, tx);
  return { httpStatus: 201, body: { empresa_id: empresaId, modo, modelo: MODELO_PASTO_CATEGORIA, data_corte: dataCorteEfetiva, posicoes: posicaoIds.size, total_cabecas: total, eventos, ...resumo } };
};

export const ativarLedger = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const operationKey = texto(entrada?.operation_id);
  const empresaId = texto(entrada?.empresa_id);
  const modo = texto(entrada?.modo) ?? 'saldo_abertura';
  const dataCorte = texto(entrada?.data_corte);
  if (!operationKey || !empresaId) throw invalido('operation_id e empresa_id são obrigatórios');
  if (!MODOS_ATIVACAO.includes(modo)) throw invalido('modo deve ser saldo_abertura ou entradas', { field: 'modo' });
  if (modo === 'saldo_abertura' && (!dataCorte || !/^\d{4}-\d{2}-\d{2}$/.test(dataCorte) || !dataOperacionalValida(dataCorte))) {
    throw invalido('data_corte deve ser AAAA-MM-DD de calendário real', { field: 'data_corte' });
  }
  if (modo === 'entradas' && dataCorte) throw invalido('no modo entradas não há data de corte: a linha do tempo começa em cada entrada', { field: 'data_corte' });
  const fingerprint = fingerprintDePayload({ empresaId, modo, dataCorte });
  const prisma = getPrismaClient();
  const r = await prisma.$transaction(async (tx) => {
    await exigirAdminTenant(contexto, tx);
    return executarComIdempotencia(tx, {
      clienteId: auth.clienteId,
      operationKey,
      tipoOperacao: TIPO_OPERACAO_ATIVACAO,
      fingerprint,
      executar: () => ativarEmpresaNaTransacao(tx, contexto, { empresaId, modo, dataCorte, operationKey }),
    });
  });
  return { status: r.httpStatus, body: { ...r.body, replay: r.replay } };
};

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

// ─── Entrada (cadastro de lote numa empresa ativada) ───────────────────────

/** Cadastro de lote = ENTRADA no ledger, na mesma transação do INSERT do Lote. */
export const registrarEntradaSeAtivo = async (tx, contexto, lote) => {
  const auth = exigirAuthContext(contexto?.auth);
  // PR174-R6: serializa com a ativação/cutover (que trava a Empresa FOR UPDATE).
  // Sem isto, um lote criado durante o cutover leria "não ativada" e ficaria sem posição.
  const ativacao = await ativacaoTravadaDaEmpresa(tx, auth.clienteId, lote.empresa_id);
  if (!ativacao) return null;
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
  if (!ativacao) return { ativo: false };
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
export const reciboDeOrigemDoFato = async (tx, clienteId, evento, movimentacaoId) => {
  const recibos = /** @type {Array<{id: string, tipo_operacao: string}>} */ (await tx.$queryRaw`
    SELECT o.id, o.tipo_operacao FROM "OperacaoIdempotente" o
     WHERE o.cliente_id = ${clienteId} AND o.operation_key = ${evento.operation_id} AND o.status = 'committed'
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
  const linhas = /** @type {Array<{posicao_id: string, area_id: string, area_nome: string, nome: string, categoria: string|null, sexo: string|null, lote_entrada_id: string|null, saldo: number, peso: any}>} */ (
    await prisma.$queryRaw`
      SELECT p.id AS posicao_id, p.area_id, a.nome AS area_nome, p.nome, p.categoria, p.sexo, NULL::text AS lote_entrada_id,
             COALESCE((SELECT SUM(x.delta) FROM "PartidaRebanho" x WHERE x.cliente_id = p.cliente_id AND x.posicao_id = p.id AND x.ativa AND x.data_operacional <= ${data}::date), 0)::int AS saldo,
             (SELECT w.peso_medio_kg FROM "PesoRebanho" w WHERE w.cliente_id = p.cliente_id AND w.posicao_id = p.id AND w.ativa AND w.data_operacional <= ${data}::date
               ORDER BY w.data_operacional DESC, w."createdAt" DESC, w.id DESC LIMIT 1) AS peso
        FROM "PosicaoRebanho" p
        JOIN "AreaPastagem" a ON a.cliente_id = p.cliente_id AND a.id = p.area_id
       WHERE p.cliente_id = ${auth.clienteId} AND p.empresa_id = ${empresaId}
         ${areaId ? Prisma.sql`AND p.area_id = ${areaId}` : Prisma.empty}
       ORDER BY p.area_id, p.id`
  );
  const comSaldo = linhas.filter((l) => l.saldo !== 0).map((l) => ({ ...l, peso_medio_kg: pesoNum(l.peso), peso: undefined }));
  const porArea = {};
  for (const l of comSaldo) porArea[l.area_id] = { area_id: l.area_id, area_nome: l.area_nome, total: (porArea[l.area_id]?.total ?? 0) + l.saldo };
  return { data, posicoes: comSaldo, areas: Object.values(porArea), total: comSaldo.reduce((t, l) => t + l.saldo, 0) };
};

/**
 * Reconciliação read-only: projeção × partidas, fins de dia negativos, peso
 * projetado × última observação, e conservação (entradas + nascimentos −
 * mortes/abates = saldo total) e pré-condições de fatos sem delta (R3).
 */
export const verificarLedger = async (contexto, { empresa_id: empresaId }) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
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
  const precondicoesVioladas = await violacoesDePrecondicao(prisma, auth.clienteId, { empresaId, limite: 100 });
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

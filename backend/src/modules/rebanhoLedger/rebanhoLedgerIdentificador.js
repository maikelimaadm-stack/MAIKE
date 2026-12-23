/**
 * Rebanho por pasto × categoria, etapa 4 — o comando do IDENTIFICADOR (`POST /rebanho/comandos/identificador`).
 *
 * Modelo `pasto_categoria`, o único desde a etapa 3B-1 (desenho: docs/engineering/REBANHO-ETAPA3A-DESENHO.md). Pôr, trocar
 * ou tirar o identificador de N cabeças de um grupo é um MOVIMENTO entre dois grupos do mesmo pasto e da mesma
 * categoria: sai do grupo de origem e chega ao grupo com o identificador novo (`null` = tirar → grupo sem
 * identificador). Decisão do proprietário (2026-12-01): quem está no campo nunca escolhe a origem; a origem é só
 * rastreio automático, repartida pela regra proporcional na data do fato.
 *
 * Contrato (o mesmo dos outros comandos do modelo novo, `rebanhoLedgerPastoCategoria.js`):
 *  - trava da empresa primeiro (`ativacaoTravadaDaEmpresa`); fazenda sem ledger → 409 REBANHO_LEDGER_INATIVO;
 *    depois área → posições (ordem de id);
 *  - posição antiga → `exigirPosicoesDoModelo` (409 REBANHO_POSICAO_MIGRADA);
 *  - mesmo identificador (normalizado) → 409 REBANHO_IDENTIFICADOR_IGUAL;
 *  - saída proporcional entre as origens imediatamente ANTES do fato (`saldosPorOrigemNaData` + `repartirSaida`);
 *  - destino = `posicaoDoGrupo(moldeDoGrupo(fonte, identificador novo))`; o peso acompanha a fonte (peso derivado,
 *    como na mudança de categoria);
 *  - evento `MUDANCA_CATEGORIA` com `dados.modelo`, `dados.comando = 'identificador'` e `dados.origens`; ponte
 *    `MovimentacaoMapa` com `tipo: 'Identificador'` e `linhas[].partes` na MESMA forma da mudança de categoria (a
 *    o cancelamento pareia sem mudança);
 *  - idempotência por `operation_id` no tipo de operação do comando do rebanho (`manejo_mapa_rebanho`), que o
 *    cancelamento já reconhece como origem certificada de um fato do ledger;
 *  - fechamento: `validarEReprojetarPorOrigem` + `verificarDependenciasTemporaisModeloNovo`, auditoria.
 *
 * Resposta 201: `{ evento, movimentacao, posicoes, lotes, replay }` — `posicoes` na forma de `comoPosicaoPublicaGrupo`.
 */

import { rotuloDaOrigem } from '../lotes/entradaDasLinhas.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { documentoComoPublico } from '../../shared/jsonDocument/jsonDocumentPublic.js';
import { executarComIdempotencia, fingerprintDePayload } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { compararOrigens } from './proporcional.js';
import {
  COMANDO_LEDGER,
  TIPOS_EVENTO,
  ativacaoTravadaDaEmpresa,
  auditarPosicoes,
  criarEvento,
  criarPonteMovimentacao,
  dataOperacionalValida,
  detalheSaldo,
  diaDe,
  diaDoBanco,
  exigirDiaNoLedger,
  garantirPesoBase,
  invalido,
  ponto,
  recusa,
  registrarPesosDerivados,
  saldoNaData,
  texto,
  travarAreas,
  travarPosicoes,
} from './rebanhoLedgerNucleo.js';
import { MODELO_PASTO_CATEGORIA, chaveDoGrupo, comoPosicaoPublicaGrupo, identificadorNormalizado, moldeDoGrupo, posicaoDoGrupo } from './rebanhoLedgerGrupo.js';
import {
  exigirPosicoesDoModelo,
  inserirPartidasComOrigem,
  repartirSaida,
  saldosPorOrigemNaData,
  validarEReprojetarPorOrigem,
  verificarDependenciasTemporaisModeloNovo,
} from './rebanhoLedgerOrigem.js';
import { misturarFatoresDoFato, sincronizarCochosDasAreas, travarCochosDasAreas } from '../suplementacaoEventos/passagensCocho.js';

/** Tipo de operação da idempotência: o do comando do rebanho (o cancelamento o aceita como recibo do fato). */
export const TIPO_OPERACAO_IDENTIFICADOR = 'manejo_mapa_rebanho';
export const COMANDO_IDENTIFICADOR = 'identificador';
/** Tipo do movimento na ponte de histórico (o que a lista de movimentações mostra). */
export const TIPO_MOVIMENTO_IDENTIFICADOR = 'Identificador';

/**
 * @typedef {{ nome: string|null, sigla: string|null, cor: string|null }} Identificador
 * @typedef {{ operationKey: string, empresaId: string, posicaoId: string, quantidade: number, dataMovimentacao: string,
 *   dia: string, identificador: Identificador|null, observacoes: string|null }} EntradaIdentificador
 */

/** Texto aparado ou null (aceita null explícito). */
const opcional = (v) => (typeof v === 'string' ? v.trim() || null : null);

/**
 * Valida e normaliza o corpo. `identificador: null` (ou sem sigla e sem nome) = tirar o identificador.
 * @param {Record<string, any>} entrada
 * @returns {EntradaIdentificador}
 */
export const lerEntradaIdentificador = (entrada) => {
  const operationKey = texto(entrada?.operation_id);
  const empresaId = texto(entrada?.empresa_id);
  const posicaoId = texto(entrada?.posicao_id);
  const data = texto(entrada?.data_movimentacao);
  if (!operationKey || !empresaId || !posicaoId || !data) throw invalido('operation_id, empresa_id, posicao_id, quantidade e data_movimentacao são obrigatórios');
  if (!dataOperacionalValida(data)) throw invalido('data_movimentacao inválida', { field: 'data_movimentacao' });
  if (!Number.isInteger(entrada?.quantidade) || entrada.quantidade <= 0) throw invalido('quantidade deve ser inteiro positivo', { field: 'quantidade' });
  const bruto = entrada?.identificador;
  if (bruto !== null && bruto !== undefined && (typeof bruto !== 'object' || Array.isArray(bruto))) throw invalido('identificador deve ser objeto ou null', { field: 'identificador' });
  const nome = opcional(bruto?.nome);
  const sigla = opcional(bruto?.sigla);
  // Sem sigla e sem nome não há identificador (a cor sozinha não identifica).
  const identificador = nome || sigla ? { nome, sigla, cor: opcional(bruto?.cor) } : null;
  return {
    operationKey, empresaId, posicaoId, quantidade: entrada.quantidade, dataMovimentacao: data, dia: diaDe(data), identificador,
    observacoes: opcional(entrada?.observacoes),
  };
};

/** Identificador de uma posição de grupo, na forma pública. */
const identificadorDa = (p) => (identificadorNormalizado(p) ? { nome: p.identificador_nome ?? null, sigla: p.identificador_sigla ?? null, cor: p.identificador_cor ?? null } : null);

/** Partidas somadas por (posição, origem), sem zeros — a forma de `dados.origens` dos eventos do modelo novo. */
const origensDasPartidas = (partidas) => {
  /** @type {Map<string, {posicao_id: string, origem_id: string, delta: number}>} */
  const m = new Map();
  for (const p of partidas) {
    const k = `${p.posicao_id}\u0000${p.origem_id}`;
    const atual = m.get(k);
    if (atual) atual.delta += p.delta;
    else m.set(k, { ...p });
  }
  return [...m.values()].filter((p) => p.delta !== 0);
};

/**
 * Formas públicas das posições tocadas, com `origens[]` (saldo atual > 0 por origem, na ordem de desempate) e o
 * `sistema_produtivo` da origem com mais cabeças — os mesmos campos das respostas dos outros comandos do modelo novo.
 */
const publicasDosGrupos = async (tx, clienteId, posicoes, areaNome) => {
  const ids = posicoes.map((p) => p.id);
  const loteIds = [...new Set(posicoes.map((p) => p.lote_operacional_id).filter(Boolean))];
  const lotesOp = loteIds.length
    ? await tx.loteOperacional.findMany({ where: { cliente_id: clienteId, id: { in: loteIds } }, select: { id: true, nome: true } })
    : [];
  const nomesLote = new Map(lotesOp.map((l) => [l.id, l.nome]));
  const linhas = /** @type {Array<{posicao_id: string, origem_id: string, cabecas: number, numero_entrada: string|null, tipo: string|null, data_entrada: Date|null, fornecedor_nome: string|null, cidade_origem: string|null, estado_origem: string|null, sistema_produtivo: string|null}>} */ (await tx.$queryRaw`
    SELECT x.posicao_id, x.origem_id, SUM(x.delta)::int AS cabecas, l.numero_entrada, l.tipo, l.data_entrada, l.fornecedor_nome, l.cidade_origem, l.estado_origem, l.sistema_produtivo
      FROM "PartidaRebanho" x
      LEFT JOIN "CADANIMAIS" l ON l.cliente_id = x.cliente_id AND l.id = x.origem_id
     WHERE x.cliente_id = ${clienteId} AND x.posicao_id = ANY(${ids}::text[]) AND x.ativa AND x.origem_id IS NOT NULL
     GROUP BY x.posicao_id, x.origem_id, l.numero_entrada, l.tipo, l.data_entrada, l.fornecedor_nome, l.cidade_origem, l.estado_origem, l.sistema_produtivo
    HAVING SUM(x.delta) > 0`);
  const chave = (o) => ({ origem_id: o.origem_id, saldo: o.cabecas, data_entrada: o.data_entrada, numero_entrada: o.numero_entrada });
  return posicoes.map((p) => {
    const os = linhas.filter((l) => l.posicao_id === p.id).map((l) => ({
      origem_id: l.origem_id, cabecas: l.cabecas, numero_entrada: l.numero_entrada ?? null, tipo: l.tipo ?? null,
      data_entrada: l.data_entrada ? diaDoBanco(l.data_entrada) : null, rotulo: rotuloDaOrigem({ ...l, data_entrada: l.data_entrada ? diaDoBanco(l.data_entrada) : null }), sistema_produtivo: l.sistema_produtivo ?? null,
    })).sort((a, b) => compararOrigens(chave(a), chave(b)));
    const maior = os.reduce((m, o) => (!m || o.cabecas > m.cabecas ? o : m), /** @type {(typeof os)[number]|null} */ (null));
    return comoPosicaoPublicaGrupo(p, {
      areaNome,
      loteNome: p.lote_operacional_id ? (nomesLote.get(p.lote_operacional_id) ?? null) : null,
      origens: os.map((o) => ({ origem_id: o.origem_id, cabecas: o.cabecas, numero_entrada: o.numero_entrada, tipo: o.tipo, data_entrada: o.data_entrada, rotulo: o.rotulo })),
      sistema_produtivo: maior?.sistema_produtivo ?? null,
    });
  });
};

/**
 * Núcleo do comando, dentro da transação e da idempotência do chamador.
 * @param {any} tx
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {EntradaIdentificador} e
 * @returns {Promise<{httpStatus: number, body: Record<string, unknown>}>}
 */
export const executarIdentificador = async (tx, contexto, e) => {
  const auth = exigirAuthContext(contexto?.auth);
  const clienteId = auth.clienteId;
  const empresa = await tx.empresa.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: e.empresaId } }, select: { id: true } });
  if (!empresa) throw new AppError('EMPRESA_NOT_FOUND', 'empresa não encontrada');
  // Trava da empresa ANTES de tudo (a ativação do ledger trava a Empresa `FOR UPDATE`).
  const ativacao = await ativacaoTravadaDaEmpresa(tx, clienteId, e.empresaId);
  if (!ativacao) throw recusa('REBANHO_LEDGER_INATIVO', 'o ledger de posições não está ativo nesta empresa', { empresa_id: e.empresaId });
  await exigirDiaNoLedger(tx, clienteId, ativacao, e.dia);
  // Leitura sem trava só para saber a área; a trava vem em seguida, na ordem área → posição.
  const previa = await tx.posicaoRebanho.findFirst({ where: { cliente_id: clienteId, id: e.posicaoId }, select: { id: true, area_id: true, empresa_id: true } });
  if (!previa || previa.empresa_id !== e.empresaId) throw new AppError('POSICAO_REBANHO_NOT_FOUND', 'posição não encontrada nesta empresa', { details: { posicao_id: e.posicaoId } });
  const areas = await travarAreas(tx, clienteId, e.empresaId, [previa.area_id]);
  await travarCochosDasAreas(tx, clienteId, [previa.area_id]); // D-PROD-440: área → cocho → posição
  const area = areas.get(previa.area_id);
  if (!area) throw new AppError('AREA_NOT_FOUND', 'área não encontrada nesta empresa');
  // Todas as posições do pasto (o destino, se já existe, fica travado na mesma ordem de id).
  const daArea = await tx.posicaoRebanho.findMany({ where: { cliente_id: clienteId, empresa_id: e.empresaId, area_id: area.id }, select: { id: true } });
  const posicoes = await travarPosicoes(tx, clienteId, [...daArea.map((p) => p.id), e.posicaoId]);
  const fonte = posicoes.get(e.posicaoId);
  if (!fonte || fonte.empresa_id !== e.empresaId || fonte.area_id !== area.id) throw new AppError('POSICAO_REBANHO_NOT_FOUND', 'posição não encontrada nesta empresa', { details: { posicao_id: e.posicaoId } });
  await exigirPosicoesDoModelo(tx, clienteId, [fonte]);

  const novo = e.identificador;
  const molde = moldeDoGrupo(fonte, { identificador_nome: novo?.nome ?? null, identificador_sigla: novo?.sigla ?? null, identificador_cor: novo?.cor ?? null });
  if (chaveDoGrupo(molde) === fonte.chave_identidade) {
    throw recusa('REBANHO_IDENTIFICADOR_IGUAL', 'as cabeças já estão com este identificador (nada foi gravado)', { posicao_id: fonte.id, identificador: identificadorNormalizado(molde) });
  }
  const disponivel = await saldoNaData(tx, clienteId, fonte.id, e.dia);
  if (disponivel < e.quantidade) {
    throw recusa('MANEJO_SALDO_INSUFICIENTE', 'o grupo não tinha cabeças suficientes na data (nada foi gravado)', { posicao_id: fonte.id, data: e.dia, disponivel, pedido: e.quantidade });
  }
  ponto('apos_validar');

  const anterior = identificadorDa(fonte);
  const evento = await criarEvento(tx, {
    clienteId, empresaId: e.empresaId, tipo: TIPOS_EVENTO.MUDANCA_CATEGORIA, dia: e.dia, usuarioId: auth.usuarioId, operationKey: e.operationKey,
    dados: {
      tipo: TIPO_MOVIMENTO_IDENTIFICADOR, comando: COMANDO_IDENTIFICADOR, area_id: area.id, posicao_id: fonte.id, quantidade: e.quantidade,
      identificador_anterior: anterior, identificador_novo: novo, ...(e.observacoes ? { observacoes: e.observacoes } : {}), modelo: MODELO_PASTO_CATEGORIA,
    },
  });
  // Retrato das posições antes do fato (auditoria: o destino criado agora não está nele → auditoria de criação).
  const antes = new Map(posicoes);
  const { posicao: destino } = await posicaoDoGrupo(tx, clienteId, e.empresaId, area.id, molde, { areaNome: area.nome, dia: e.dia });
  posicoes.set(destino.id, destino);
  // Proporcional entre as origens da fonte, imediatamente antes deste fato.
  const saldos = await saldosPorOrigemNaData(tx, clienteId, [fonte.id], e.dia, { antesDe: evento });
  const porOrigem = repartirSaida(saldos.get(fonte.id) ?? [], e.quantidade, {
    codigoSemSaldo: 'MANEJO_SALDO_INSUFICIENTE', detalhes: { posicao_id: fonte.id, data: e.dia, area_id: area.id, area_nome: area.nome, nome: fonte.nome },
  });
  const partidas = porOrigem.flatMap((pt) => [
    { posicao_id: fonte.id, origem_id: pt.origem_id, delta: -pt.quantidade },
    { posicao_id: destino.id, origem_id: pt.origem_id, delta: pt.quantidade },
  ]);
  await travarPosicoes(tx, clienteId, [fonte.id, destino.id]);
  // Peso: o destino recebe o peso da fonte na data (média ponderada com o que já tinha; desconhecido contamina).
  await garantirPesoBase(tx, clienteId, destino);
  await garantirPesoBase(tx, clienteId, fonte);
  await registrarPesosDerivados(tx, { clienteId, empresaId: e.empresaId, evento, dia: e.dia, destinos: new Map([[destino.id, [{ q: e.quantidade, posicao_id: fonte.id, peso_informado: null }]]]) });
  await inserirPartidasComOrigem(tx, { clienteId, empresaId: e.empresaId, eventoId: evento.id, dia: e.dia, partidas });
  ponto('apos_primeira_partida');
  // `dados.origens` depois do peso (que grava `pesos_derivados` no mesmo `dados` e no objeto do evento).
  const dados = { ...(evento.dados && typeof evento.dados === 'object' ? evento.dados : {}), modelo: MODELO_PASTO_CATEGORIA, origens: origensDasPartidas(partidas) };
  await tx.eventoRebanho.update({ where: { cliente_id_id: { cliente_id: clienteId, id: evento.id } }, data: { dados } });
  evento.dados = dados;

  const envolvidas = [fonte.id, destino.id];
  await validarEReprojetarPorOrigem(tx, clienteId, envolvidas, 'REBANHO_SALDO_HISTORICO_NEGATIVO', 'o identificador deixaria saldo negativo numa data; nada foi gravado',
    detalheSaldo(posicoes, areas, new Map([[fonte.id, e.quantidade]]), e.dia));
  await verificarDependenciasTemporaisModeloNovo(tx, clienteId, envolvidas, e.dia, { exceto: evento.id });
  await misturarFatoresDoFato(tx, contexto, { pares: [{ fonteId: fonte.id, destinoId: destino.id, quantidade: e.quantidade }], antes, eventoId: evento.id });
  // D-PROD-440: troca de grupo dentro do mesmo cocho → as passagens fecham `troca_no_cocho` e reabrem no grupo novo.
  await sincronizarCochosDasAreas(tx, contexto, { areaIds: [area.id], dias: [e.dia], origem: { tipo: 'evento_rebanho', id: evento.id } });
  ponto('apos_validar_manejo');

  const parte = { modo: e.quantidade === disponivel ? 'total' : 'parcial', quantidade: e.quantidade, de_posicao_id: fonte.id, para_posicao_id: destino.id, origens: porOrigem };
  const mov = await criarPonteMovimentacao(tx, contexto, {
    clienteId, empresaId: e.empresaId, evento, operationKey: e.operationKey, usuarioId: auth.usuarioId,
    dados: {
      tipo: TIPO_MOVIMENTO_IDENTIFICADOR,
      lote: fonte.nome,
      lote_id: fonte.id,
      lote_ids: [...new Set([fonte.id, destino.id, ...porOrigem.map((p) => p.origem_id)])],
      quantidade_animais: e.quantidade,
      data_movimentacao: e.dataMovimentacao,
      area_origem_id: area.id,
      area_origem_nome: area.nome,
      categoria_animal: fonte.categoria ?? null,
      identificador_anterior: anterior,
      identificador_novo: novo,
      // A mesma forma das linhas da mudança de categoria (categoria igual dos dois lados).
      linhas: [{
        quantidade: e.quantidade, categoria_atual: fonte.categoria ?? null, categoria_nova: fonte.categoria ?? null, categoria_manejo_nome: fonte.categoria_manejo_nome ?? null,
        identificador_anterior: anterior, identificador_novo: novo, partes: [parte],
      }],
      ...(e.observacoes ? { observacoes: e.observacoes } : {}),
    },
  });
  ponto('antes_auditoria_manejo');
  const depois = await auditarPosicoes(contexto, tx, clienteId, envolvidas, antes);
  const publicas = await publicasDosGrupos(tx, clienteId, envolvidas.map((id) => depois.get(id)).filter(Boolean), area.nome);
  return {
    httpStatus: 201,
    body: { evento: { id: evento.id, tipo: evento.tipo, data_operacional: e.dia }, movimentacao: documentoComoPublico(mov), lotes: publicas, posicoes: publicas },
  };
};

/**
 * `POST /rebanho/comandos/identificador`: uma transação, idempotente por `operation_id`.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {Record<string, any>} entrada
 * @returns {Promise<{status: number, body: Record<string, unknown>}>}
 */
export const executarComandoIdentificador = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const e = lerEntradaIdentificador(entrada);
  const fingerprint = fingerprintDePayload({ comando: `${COMANDO_LEDGER}:${COMANDO_IDENTIFICADOR}`, ...e, operationKey: undefined });
  const prisma = getPrismaClient();
  const r = await prisma.$transaction(async (tx) =>
    executarComIdempotencia(tx, {
      clienteId: auth.clienteId,
      operationKey: e.operationKey,
      tipoOperacao: TIPO_OPERACAO_IDENTIFICADOR,
      fingerprint,
      executar: () => executarIdentificador(tx, contexto, e),
    })
  );
  return { status: r.httpStatus, body: { ...r.body, replay: r.replay } };
};

/**
 * Rebanho por pasto × categoria, etapa 3A (D-PROD-400) — as PRIMITIVAS POR ORIGEM do modelo novo.
 *
 * No modelo `pasto_categoria` cada partida leva a origem das cabeças (`PartidaRebanho.origem_id`, o id da entrada em
 * `Lote`, inclusive a origem NASCIMENTO). Saldo por origem = Σ delta das partidas ATIVAS da posição com aquela origem.
 * Estas primitivas são o par por origem das de `rebanhoLedgerNucleo.js` (que continuam valendo por posição):
 *
 *  - `saldosPorOrigemNaData`          saldo de cada (posição, origem) no fim de um dia, ou imediatamente antes de um
 *                                     fato (ordem data → registrado_em → id), com os dados de desempate da origem;
 *  - `repartirSaida`                  o proporcional (maiores restos) sobre esses saldos → partes por origem;
 *  - `inserirPartidasComOrigem`       grava partidas com origem (soma as repetidas; recusa origem vazia);
 *  - `primeirosSaldosNegativosPorOrigem`  window SUM por dia com PARTITION BY posição, origem;
 *  - `validarEReprojetarPorOrigem`    saldo por posição (409 do chamador) + saldo por origem (409
 *                                     REBANHO_SALDO_ORIGEM_NEGATIVO) e reprojeta;
 *  - `verificarDependenciasTemporaisModeloNovo`  a guarda temporal única só sobre os eventos do modelo novo;
 *  - `exigirPosicoesDoModelo`         recusa posição antiga numa fazenda migrada (409 REBANHO_POSICAO_MIGRADA, com
 *                                     `posicao_nova_id`).
 *
 * Nada aqui escreve em `Lote`. A ordem de travas continua área → posição (quem chama trava).
 */

import { Prisma } from '@prisma/client';

import { AppError } from '../../shared/errors/AppError.js';
import { colunasDaCopia, comoData, diaDoBanco, primeirosSaldosNegativos, recusa, reprojetar, verificarDependenciasTemporais } from './rebanhoLedgerNucleo.js';
import { ehPosicaoDoGrupo } from './rebanhoLedgerGrupo.js';
import { compararOrigens, repartirProporcional } from './proporcional.js';

/**
 * @typedef {{ posicao_id: string, origem_id: string|null, saldo: number, data_entrada: string|null, numero_entrada: string|null, tipo: string|null }} SaldoDaOrigem
 */

/**
 * Saldo de cada (posição, origem) com saldo diferente de zero, por posição, na ordem de desempate do proporcional.
 *  - sem `antesDe`: fim do dia `dia` (partidas ativas com data ≤ dia), opcionalmente sem as partidas de `semEventoId`;
 *  - com `antesDe` (o evento do fato, já criado): imediatamente ANTES dele — data anterior, ou mesmo dia e
 *    (registrado_em, id) menor —, sem as partidas dele (o mesmo corte de `saldoAntesDoEvento`).
 * Origem sem cadastro (partida sem `origem_id`) aparece com `origem_id: null` (dado inconsistente: quem reparte recusa).
 * @param {any} tx
 * @param {string} clienteId
 * @param {string[]} posicaoIds
 * @param {string} dia AAAA-MM-DD
 * @param {{semEventoId?: string|null, antesDe?: {id: string}|null}} [opcoes]
 * @returns {Promise<Map<string, SaldoDaOrigem[]>>}
 */
export const saldosPorOrigemNaData = async (tx, clienteId, posicaoIds, dia, { semEventoId = null, antesDe = null } = {}) => {
  const ids = [...new Set(posicaoIds.filter(Boolean))];
  /** @type {Map<string, SaldoDaOrigem[]>} */
  const porPosicao = new Map(ids.map((id) => [id, []]));
  if (!ids.length) return porPosicao;
  const corte = antesDe
    ? Prisma.sql`AND x.evento_id <> ${antesDe.id}
        AND (x.data_operacional < ${comoData(dia)}::date
             OR (x.data_operacional = ${comoData(dia)}::date
                 AND (ev.registrado_em, ev.id) < (SELECT r.registrado_em, r.id FROM "EventoRebanho" r WHERE r.cliente_id = ${clienteId} AND r.id = ${antesDe.id})))`
    : Prisma.sql`AND x.data_operacional <= ${comoData(dia)}::date AND (${semEventoId}::text IS NULL OR x.evento_id <> ${semEventoId})`;
  const linhas = /** @type {Array<{posicao_id: string, origem_id: string|null, saldo: number, data_entrada: Date|null, numero_entrada: string|null, tipo: string|null}>} */ (
    await tx.$queryRaw`
      SELECT x.posicao_id, x.origem_id, SUM(x.delta)::int AS saldo, l.data_entrada, l.numero_entrada, l.tipo
        FROM "PartidaRebanho" x
        JOIN "EventoRebanho" ev ON ev.cliente_id = x.cliente_id AND ev.id = x.evento_id
        LEFT JOIN "CADANIMAIS" l ON l.cliente_id = x.cliente_id AND l.id = x.origem_id
       WHERE x.cliente_id = ${clienteId} AND x.posicao_id = ANY(${ids}::text[]) AND x.ativa
         ${corte}
       GROUP BY x.posicao_id, x.origem_id, l.data_entrada, l.numero_entrada, l.tipo
      HAVING SUM(x.delta) <> 0`
  );
  for (const l of linhas) {
    porPosicao.get(l.posicao_id)?.push({
      posicao_id: l.posicao_id,
      origem_id: l.origem_id ?? null,
      saldo: l.saldo,
      data_entrada: l.data_entrada ? diaDoBanco(l.data_entrada) : null,
      numero_entrada: l.numero_entrada ?? null,
      tipo: l.tipo ?? null,
    });
  }
  for (const lista of porPosicao.values()) lista.sort((a, b) => compararOrigens({ ...a, origem_id: a.origem_id ?? '' }, { ...b, origem_id: b.origem_id ?? '' }));
  return porPosicao;
};

/**
 * O proporcional sobre os saldos de UMA posição (seção 2 do plano). Devolve só as origens que perdem cabeças
 * (quantidade > 0), na ordem de desempate. Erros do proporcional viram 409 estáveis:
 *  - saldo insuficiente → `codigoSemSaldo` (padrão REBANHO_SALDO_HISTORICO_NEGATIVO) com disponível e pedido;
 *  - saldo negativo ou partida sem origem → REBANHO_SALDO_ORIGEM_NEGATIVO (a linha do tempo por origem está quebrada).
 * @param {SaldoDaOrigem[]} saldos
 * @param {number} quantidade
 * @param {{codigoSemSaldo?: string, mensagem?: string, detalhes?: Record<string, unknown>}} [opcoes]
 * @returns {Array<{origem_id: string, quantidade: number}>}
 */
export const repartirSaida = (saldos, quantidade, { codigoSemSaldo = 'REBANHO_SALDO_HISTORICO_NEGATIVO', mensagem = 'não há cabeças suficientes na data do fato; nada foi gravado', detalhes = {} } = {}) => {
  const lista = Array.isArray(saldos) ? saldos : [];
  const quebrada = lista.find((s) => !s.origem_id || s.saldo < 0);
  if (quebrada) {
    throw recusa('REBANHO_SALDO_ORIGEM_NEGATIVO', 'a posição tem saldo por origem inconsistente na data do fato; nada foi gravado', {
      ...detalhes, posicao_id: quebrada.posicao_id ?? null, origem_id: quebrada.origem_id ?? null, saldo: quebrada.saldo,
    });
  }
  try {
    return repartirProporcional(lista.map((s) => ({ origem_id: /** @type {string} */ (s.origem_id), saldo: s.saldo, data_entrada: s.data_entrada, numero_entrada: s.numero_entrada })), quantidade)
      .filter((p) => p.quantidade > 0)
      .map((p) => ({ origem_id: p.origem_id, quantidade: p.quantidade }));
  } catch (e) {
    const codigo = /** @type {any} */ (e)?.codigo;
    if (codigo === 'PROPORCIONAL_SALDO_INSUFICIENTE') {
      throw recusa(codigoSemSaldo, mensagem, { ...detalhes, disponivel: lista.reduce((t, s) => t + s.saldo, 0), pedido: quantidade });
    }
    if (codigo === 'PROPORCIONAL_QUANTIDADE_INVALIDA') throw new AppError('REQUEST_VALIDATION_FAILED', 'quantidade deve ser inteiro positivo', { details: { ...detalhes, quantidade } });
    throw e;
  }
};

/**
 * Grava partidas COM origem (uma por (posição, origem); repetidas são somadas, soma zero não grava). Origem vazia é
 * defeito de programação no modelo novo → 500.
 * @param {any} tx
 * @param {{clienteId: string, empresaId: string, eventoId: string, dia: string, partidas: Array<{posicao_id: string, origem_id: string, delta: number}>}} p
 */
export const inserirPartidasComOrigem = async (tx, { clienteId, empresaId, eventoId, dia, partidas }) => {
  /** @type {Map<string, {posicao_id: string, origem_id: string, delta: number}>} */
  const somadas = new Map();
  for (const p of partidas) {
    if (!p.origem_id) throw new AppError('INTERNAL_ERROR', 'partida do modelo pasto × categoria sem origem');
    if (!Number.isInteger(p.delta)) throw new AppError('INTERNAL_ERROR', 'delta da partida não é inteiro');
    const k = `${p.posicao_id}\u0000${p.origem_id}`;
    const atual = somadas.get(k);
    if (atual) atual.delta += p.delta;
    else somadas.set(k, { posicao_id: p.posicao_id, origem_id: p.origem_id, delta: p.delta });
  }
  const data = [...somadas.values()].filter((p) => p.delta !== 0).map((p) => ({
    cliente_id: clienteId, empresa_id: empresaId, evento_id: eventoId, posicao_id: p.posicao_id, origem_id: p.origem_id, data_operacional: comoData(dia), delta: p.delta,
  }));
  if (data.length) await tx.partidaRebanho.createMany({ data });
  return data.length;
};

/**
 * D-PROD-730 — as partidas de um fato que volta da lixeira, com os mesmos ids. Mora aqui porque toda partida é gravada
 * neste arquivo e nenhuma entra sem origem.
 * @param {any} tx @param {Prisma.Sql} copia o retrato guardado (jsonb) @param {any[]} partidas as linhas dele, já lidas
 */
export const devolverPartidas = async (tx, copia, partidas) => {
  if (!partidas.length) return;
  if (partidas.some((p) => !p.origem_id)) throw new AppError('INTERNAL_ERROR', 'partida do modelo pasto × categoria sem origem');
  const colunas = await colunasDaCopia(tx, 'PartidaRebanho', partidas);
  await tx.$executeRaw`
    INSERT INTO "PartidaRebanho" (${colunas})
    SELECT ${colunas} FROM jsonb_populate_recordset(NULL::"PartidaRebanho", (
      SELECT jsonb_agg(e.v || jsonb_build_object('updatedAt', now() AT TIME ZONE 'UTC')) FROM jsonb_array_elements(${copia}->'PartidaRebanho') e(v)))`;
};

/**
 * Primeiro fim de dia negativo de cada (posição, origem) — só partidas ativas. Mesma conta de
 * `primeirosSaldosNegativos`, com PARTITION BY posição E origem.
 * @returns {Promise<Array<{posicao_id: string, origem_id: string|null, dia: Date, saldo: number}>>}
 */
export const primeirosSaldosNegativosPorOrigem = async (tx, clienteId, posicaoIds) => {
  const ids = [...new Set(posicaoIds.filter(Boolean))];
  if (!ids.length) return [];
  return /** @type {Array<{posicao_id: string, origem_id: string|null, dia: Date, saldo: number}>} */ (
    await tx.$queryRaw`
      WITH por_dia AS (
        SELECT posicao_id, origem_id, data_operacional AS dia, SUM(delta)::int AS s
          FROM "PartidaRebanho"
         WHERE cliente_id = ${clienteId} AND posicao_id = ANY(${ids}::text[]) AND ativa
         GROUP BY posicao_id, origem_id, data_operacional
      ), acumulado AS (
        SELECT posicao_id, origem_id, dia, (SUM(s) OVER (PARTITION BY posicao_id, origem_id ORDER BY dia))::int AS saldo FROM por_dia
      )
      SELECT DISTINCT ON (posicao_id, origem_id) posicao_id, origem_id, dia, saldo
        FROM acumulado WHERE saldo < 0 ORDER BY posicao_id, origem_id, dia`
  );
};

/**
 * Valida a linha do tempo das posições — por posição (409 `codigo` do chamador, com `detalhar`, igual a
 * a de saldo do motor) e por origem (409 REBANHO_SALDO_ORIGEM_NEGATIVO: "recusar com aviso", os rateios já feitos não
 * mudam) — e reprojeta. A transação do chamador desfaz tudo.
 * @param {(neg: {posicao_id: string, dia: string, saldo: number}) => Record<string, unknown>} detalhar
 */
export const validarEReprojetarPorOrigem = async (tx, clienteId, posicaoIds, codigo, mensagem, detalhar) => {
  const negativos = await primeirosSaldosNegativos(tx, clienteId, posicaoIds);
  if (negativos.length) {
    const primeiro = [...negativos].sort((a, b) => diaDoBanco(a.dia).localeCompare(diaDoBanco(b.dia)))[0];
    throw recusa(codigo, mensagem, detalhar({ posicao_id: primeiro.posicao_id, dia: diaDoBanco(primeiro.dia), saldo: primeiro.saldo }));
  }
  const porOrigem = await primeirosSaldosNegativosPorOrigem(tx, clienteId, posicaoIds);
  if (porOrigem.length) {
    const primeiro = [...porOrigem].sort((a, b) => diaDoBanco(a.dia).localeCompare(diaDoBanco(b.dia)) || String(a.posicao_id).localeCompare(String(b.posicao_id)))[0];
    const origem = primeiro.origem_id
      ? await tx.entradaAnimais.findFirst({ where: { cliente_id: clienteId, id: primeiro.origem_id }, select: { numero_entrada: true, tipo: true, data_entrada: true } })
      : null;
    throw recusa('REBANHO_SALDO_ORIGEM_NEGATIVO', 'o fato deixaria o saldo de uma origem negativo numa data; os rateios já feitos não mudam (nada foi gravado)', {
      data: diaDoBanco(primeiro.dia),
      posicao_id: primeiro.posicao_id,
      origem_id: primeiro.origem_id ?? null,
      numero_entrada: origem?.numero_entrada ?? null,
      tipo: origem?.tipo ?? null,
      data_entrada: origem?.data_entrada ? diaDoBanco(origem.data_entrada) : null,
      saldo_resultante: primeiro.saldo,
    });
  }
  await reprojetar(tx, clienteId, posicaoIds);
};

/**
 * A guarda temporal única (peso causal dos fatos derivados + pré-condições de pesagem e nascimento) só sobre os
 * eventos do modelo novo (`dados.modelo`).
 */
export const verificarDependenciasTemporaisModeloNovo = (tx, clienteId, posicaoIds, diaMin, { exceto = null } = {}) =>
  verificarDependenciasTemporais(tx, clienteId, posicaoIds, diaMin, { exceto });

/**
 * O comando só aceita GRUPOS. Etapa 3B-2: as posições antigas (anteriores ao modelo pasto × categoria) saíram do banco;
 * esta conferência fica como defesa — uma posição que não é grupo → 409 REBANHO_POSICAO_MIGRADA, para a tela recarregar.
 * @param {any} _tx
 * @param {string} _clienteId
 * @param {Iterable<any>} posicoes posições já lidas (com `id` e `chave_identidade`)
 */
export const exigirPosicoesDoModelo = async (_tx, _clienteId, posicoes) => {
  const antiga = [...posicoes].find((p) => p && !ehPosicaoDoGrupo(p));
  if (!antiga) return;
  throw recusa('REBANHO_POSICAO_MIGRADA', 'esta posição é do modelo antigo do rebanho; recarregue o mapa (nada foi gravado)', {
    posicao_id: antiga.id,
    posicao_nova_id: null,
  });
};

/**
 * Posições (grupos) que têm ou tiveram cabeças de uma origem — qualquer partida, ativa ou não, com `origem_id`. Serve
 * às travas da exclusão e da correção da entrada no modelo novo (no lugar de `PosicaoRebanho.lote_entrada_id`).
 * @param {any} tx
 * @param {string} clienteId
 * @param {string} origemId
 * @returns {Promise<Array<{id: string, area_id: string}>>}
 */
export const posicoesDaOrigem = async (tx, clienteId, origemId) =>
  /** @type {Array<{id: string, area_id: string}>} */ (await tx.$queryRaw`
    SELECT DISTINCT p.id, p.area_id
      FROM "PartidaRebanho" x
      JOIN "PosicaoRebanho" p ON p.cliente_id = x.cliente_id AND p.id = x.posicao_id
     WHERE x.cliente_id = ${clienteId} AND x.origem_id = ${origemId}
     ORDER BY p.id`);

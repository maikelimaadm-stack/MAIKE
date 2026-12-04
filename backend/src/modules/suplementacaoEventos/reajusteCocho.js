// @ts-check
/**
 * D-PROD-440 (cocho, fatia 4, regra 4) — REAJUSTE POR MEDIÇÃO NO PASTO VAZIO, no banco.
 *
 * Quando a leitura (com a sobra em kg) ou o abastecimento seguinte mede o cocho DEPOIS que o gado saiu e ANTES de
 * entrar outro, a medição diz quanto o grupo que saiu comeu de fato (`reajustePorMedicao.js`, domínio puro):
 *  - fora da tolerância (|sobra medida − saldo estimado| > 15% da base) → a passagem de quem saiu passa a ter
 *    consumo = (último saldo medido ou base) − sobra medida − outros consumos já fechados no período; várias que
 *    saíram antes da mesma medição dividem a diferença pelo esperado × dias; o custo segue o custo do ciclo;
 *  - dentro → mantém o estimado (`mantido`);
 *  - a passagem guarda `passagem_reajuste { de_kg, para_kg, diferenca_kg, dia, por, ref_id }` (uma vez só: a
 *    reajustada não é alvo de novo) e o grupo APRENDE o fator com essa passagem (relação = consumo ÷ esperado × dias;
 *    α pela presença: dias da passagem ÷ dias de consumo do ciclo até a medição). O fator ANDA COM O GADO:
 *     · TRANSFERÊNCIA: a posição de DESTINO dos animais que saíram (o fato que fechou a passagem →
 *       `itens[].destino_posicao_id`) aprende. fator aprendido = aprenderFator(fator do grupo na saída — o retrato da
 *       passagem —, relação, α); o destino recebe a diferença na proporção das cabeças que chegaram:
 *       destino novo = fator atual do destino + (cabeças que chegaram ÷ cabeças do destino no fim do dia da chegada)
 *       × (fator aprendido − fator na saída). Destino já sem cabeças → não aprende. Vale também para o pasto de outro
 *       cocho (o fator é do grupo, não do cocho);
 *     · a posição de ORIGEM, se ainda existe nesta fazenda com cabeças, aprende com o fator dela (as duas podem);
 *     · não aprende ninguém: saída por morte ou abate (venda e consumo interno são abate com destino), cocho
 *       compartilhado (outro cocho com ciclo aberto do mesmo produto numa das mesmas áreas), passagem sem esperado.
 *    O fator é gravado SÓ por `rebanhoLedgerFatorConsumo.js` (com auditoria) e o que mudou fica na linha
 *    (`passagem_reajuste_fator [{ posicao_id, antes, depois, papel: 'origem'|'destino' }]`) para desfazer.
 *
 * "Último saldo medido": a última leitura que é PONTO MEDIDO do ciclo antes desta (D-PROD-441: com kg e FORA da
 * tolerância; a última de cada dia, como as passagens a leem) — só quando nenhuma passagem atravessa o dia dela e
 * todas as que serão reajustadas começaram depois dela; senão, a base do ciclo, e os "outros consumos" são os de todas
 * as passagens fechadas do ciclo que não são alvo. A MEDIÇÃO que dispara o reajuste continua sendo qualquer leitura
 * com kg (ou o abastecimento seguinte): só o ponto de partida mudou na fatia 5.
 *
 * Desfazer (`desfazerReajustePor`): a passagem volta ao consumo estimado (e custo), sai o reajuste, e o fator volta ao
 * `antes` se o atual ainda é o `depois` (senão alguém aprendeu depois e fica). Ciclo já FECHADO → 409
 * `LEITURA_COCHO_REAJUSTE_EM_CICLO_FECHADO` (desfazer mexeria num fechamento); nada é gravado.
 *
 * Quem chama segura a trava do cocho (`travarCocho`/`travarCochosDasAreas`): a ordem é cocho → evento → posição.
 */
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { TIPOS_EVENTO, comoPosicaoPublica, fatorConsumoNum, normal, travarPosicoes } from '../rebanhoLedger/rebanhoLedgerNucleo.js';
import { gravarFatorConsumo } from '../rebanhoLedger/rebanhoLedgerFatorConsumo.js';
import { saldosNoFimDoDia } from '../rebanhoLedger/rebanhoLedgerPassagens.js';
import { aprenderFator } from './contasDoCocho.js';
import { passagensDoCiclo } from './passagensCocho.js';
import { baseDoEvento, medicoesDasLeituras } from './passagensDoCocho.js';
import {
  diasDaPassagemReajustada,
  dividirReajuste,
  medicaoNoPastoVazio,
  reajusteDaPassagem,
  relacaoDaPassagem,
} from './reajustePorMedicao.js';
import { presencaNoCiclo, saldoEstimadoNoDia } from './saldoDoCocho.js';
import { SITUACAO_CANCELADO, compararLancamentos, diaDoLancamento, documentoCancelado, lerParaAtualizar, textoOuNulo } from './suplementacaoCocho.js';

/** Campo da linha com o que o reajuste ensinou ao fator (só o servidor grava; o desfazer lê). */
export const CAMPO_REAJUSTE_FATOR = 'passagem_reajuste_fator';
/** Saídas que não ensinam o fator (o gado não existe mais): morte e abate (venda e consumo interno = abate com destino). */
const SAIDAS_SEM_APRENDER = new Set(/** @type {string[]} */ ([TIPOS_EVENTO.MORTE, TIPOS_EVENTO.ABATE]));

const DIA = /^\d{4}-\d{2}-\d{2}$/;

/** @typedef {import('./passagensDoCocho.js').Passagem} Passagem */
/** @typedef {{ tipo: string, id: string }} Origem */
/** @typedef {{ linhaId: string, deKg: number, paraKg: number, diferencaKg: number }} Reajustada */

/** @param {unknown} v */
const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
/** @param {number} v @param {number} casas */
const arred = (v, casas) => Number(v.toFixed(casas));
/** Documento achatado: `{ id, ...dados }`. @param {any} r */
const achatado = (r) => ({ ...(r?.dados && typeof r.dados === 'object' ? r.dados : {}), id: r?.id });
/** Áreas do lançamento: `area_ids` ou, sem ela, `area_id`. @param {Record<string, any>} dados @returns {string[]} */
const areasDoEvento = (dados) => {
  const lista = Array.isArray(dados?.area_ids) ? dados.area_ids.filter((/** @type {unknown} */ a) => typeof a === 'string' && a) : [];
  if (lista.length) return [...new Set(/** @type {string[]} */ (lista))];
  const unica = textoOuNulo(dados?.area_id);
  return unica ? [unica] : [];
};
/** Custo do kg do ciclo (≥ 0) ou null. @param {Record<string, any>} dados */
const custoDoCiclo = (dados) => {
  const c = num(dados?.custo_unitario_kg);
  return c !== null && c >= 0 ? c : null;
};
/** Ciclo fechado? @param {Record<string, any>} dados */
const cicloFechado = (dados) => num(dados?.dias_periodo) !== null;

/**
 * O último PONTO MEDIDO por leitura no ciclo, de (inicio, dia], sem a leitura `excetoId`: D-PROD-441 (fatia 5) — só a
 * leitura com kg FORA da tolerância (`leituraEhPontoMedido`; a da fatia 4, sem desvio gravado, continua ponto), a
 * última do dia mais recente (`medicoesDasLeituras`, a mesma regra com que as passagens e o nível leem as leituras).
 * É só o PONTO DE PARTIDA do reajuste: a medição que dispara o reajuste no pasto vazio continua sendo QUALQUER leitura
 * com kg (a tolerância do próprio reajuste decide).
 * @param {any} tx @param {string} clienteId @param {string} pontoId @param {string} inicio @param {string} dia
 * @param {string|null} excetoId
 * @returns {Promise<{ dia: string, kg: number }|null>}
 */
const ultimaMedicaoAntes = async (tx, clienteId, pontoId, inicio, dia, excetoId) => {
  if (!pontoId) return null;
  const leituras = await tx.leituraCocho.findMany({
    where: {
      cliente_id: clienteId,
      ponto_suplementacao_id: pontoId,
      sobra_estimada_kg: { not: null },
      data_leitura: { gt: new Date(`${inicio}T00:00:00.000Z`), lte: new Date(`${dia}T00:00:00.000Z`) },
      ...(excetoId ? { id: { not: excetoId } } : {}),
    },
    orderBy: [{ data_leitura: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    select: { data_leitura: true, sobra_estimada_kg: true, desvio_percentual: true },
  });
  const pontos = medicoesDasLeituras(leituras.map((/** @type {any} */ l) => ({
    dia: l.data_leitura.toISOString().slice(0, 10),
    sobra_estimada_kg: num(l.sobra_estimada_kg),
    desvio_percentual: num(l.desvio_percentual),
  })));
  const l = pontos.length ? pontos[pontos.length - 1] : null;
  return l ? { dia: l.dia, kg: Math.max(0, l.kg) } : null;
};

/**
 * Consumo de uma passagem fechada para "outros consumos já fechados": o gravado (estimado ou reajustado); sem ele
 * (troca dentro do cocho), o esperado × fator × dias.
 * @param {Passagem} p
 */
const consumoDaFechada = (p) => {
  if (p.consumoKg !== null && p.consumoKg !== undefined) return Math.max(0, p.consumoKg);
  return Math.max(0, (p.esperadoKgDia ?? 0) * (p.fator ?? 1) * diasDaPassagemReajustada(p));
};

/**
 * Cocho compartilhado (fatia 2, decisão 6: ninguém aprende): outro cocho da fazenda com ciclo ABERTO do mesmo produto
 * (mesmo `produto_id`; sem id de um dos lados, mesmo nome) numa das mesmas áreas.
 * @param {any} tx @param {string} clienteId @param {any} ev
 */
const cochoCompartilhado = async (tx, clienteId, ev) => {
  const dados = ev.dados ?? {};
  const areas = areasDoEvento(dados);
  const pontoId = textoOuNulo(dados.ponto_suplementacao_id);
  if (!areas.length || !pontoId) return false;
  const outros = /** @type {any[]} */ (await tx.$queryRaw`SELECT id, dados, "createdAt" FROM "SuplementacaoEvento"
    WHERE cliente_id = ${clienteId} AND empresa_id = ${ev.empresa_id}
      AND COALESCE(dados->>'situacao', '') <> ${SITUACAO_CANCELADO}
      AND COALESCE(dados->>'ponto_suplementacao_id', '') NOT IN ('', ${pontoId})
      AND ((jsonb_typeof(dados->'area_ids') = 'array' AND dados->'area_ids' ?| ${areas}::text[]) OR dados->>'area_id' = ANY(${areas}::text[]))`);
  if (!outros.length) return false;
  /** @type {Map<string, any>} */
  const ultimoPorCocho = new Map();
  for (const o of outros.sort(compararLancamentos)) ultimoPorCocho.set(String(o.dados?.ponto_suplementacao_id), o);
  const meuId = textoOuNulo(dados.produto_id);
  const meuNome = normal(dados.produto);
  return [...ultimoPorCocho.values()].some((o) => {
    if (cicloFechado(o.dados ?? {})) return false;
    const id = textoOuNulo(o.dados?.produto_id);
    if (meuId && id) return meuId === id;
    const nome = normal(o.dados?.produto);
    return Boolean(meuNome) && meuNome === nome;
  });
};

/**
 * Os fatos do rebanho que fecharam as passagens (tipo e dados: morte/abate não ensinam; a transferência diz o destino).
 * @param {any} tx @param {string} clienteId @param {Passagem[]} alvos
 * @returns {Promise<Map<string, { tipo: string, dados: any }>>}
 */
const fatosDasSaidas = async (tx, clienteId, alvos) => {
  const ids = [...new Set(alvos.filter((p) => p.fechadaPor?.tipo === 'evento_rebanho').map((p) => /** @type {any} */ (p.fechadaPor).id))];
  if (!ids.length) return new Map();
  const fatos = await tx.eventoRebanho.findMany({ where: { cliente_id: clienteId, id: { in: ids } }, select: { id: true, tipo: true, dados: true } });
  return new Map(fatos.map((f) => [f.id, { tipo: f.tipo, dados: f.dados }]));
};

/**
 * Para onde foram os animais da passagem que saiu por TRANSFERÊNCIA: `[{ posicaoId, cabecas }]` (as cabeças que
 * chegaram em cada destino, no máximo as da passagem). Outros fatos → [].
 * @param {Passagem} alvo @param {{ tipo: string, dados: any }|null} fato
 * @returns {Array<{ posicaoId: string, cabecas: number }>}
 */
const destinosDaSaida = (alvo, fato) => {
  if (!fato || fato.tipo !== TIPOS_EVENTO.TRANSFERENCIA || !alvo.posicaoId) return [];
  const itens = Array.isArray(fato.dados?.itens) ? fato.dados.itens : [];
  /** @type {Map<string, number>} */
  const porDestino = new Map();
  for (const it of itens) {
    const destino = textoOuNulo(it?.destino_posicao_id);
    const qtd = num(it?.quantidade);
    if (textoOuNulo(it?.origem_posicao_id) !== alvo.posicaoId || !destino || destino === alvo.posicaoId || qtd === null || !(qtd > 0)) continue;
    porDestino.set(destino, (porDestino.get(destino) ?? 0) + qtd);
  }
  let restam = Math.max(0, alvo.cabecas);
  const r = [];
  for (const [posicaoId, qtd] of [...porDestino.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const cabecas = Math.min(qtd, restam);
    if (!(cabecas > 0)) continue;
    restam -= cabecas;
    r.push({ posicaoId, cabecas });
  }
  return r;
};

/**
 * Regra 4 — a medição do dia `dia` (sobra em kg) reajusta a passagem de quem saiu se o pasto estava vazio e a sobra
 * ficou fora da tolerância. Ciclo fechado, sem base, sem passagens ou sem alvo: nada muda.
 * @param {any} tx
 * @param {any} contexto auth_context da requisição (`contexto.auth`)
 * @param {{ evento: any, dia: string, sobraMedidaKg: unknown, origem: Origem }} p
 * @returns {Promise<{ reajustadas: Reajustada[], mantido: boolean }>}
 */
export const reajustarSeMedicaoNoPastoVazio = async (tx, contexto, { evento, dia, sobraMedidaKg, origem }) => {
  const clienteId = exigirAuthContext(contexto?.auth).clienteId;
  const nada = { reajustadas: /** @type {Reajustada[]} */ ([]), mantido: false };
  const sobra = num(sobraMedidaKg);
  if (!evento?.id || sobra === null || sobra < 0 || !DIA.test(String(dia ?? ''))) return nada;
  const ev = await lerParaAtualizar(tx, 'SuplementacaoEvento', clienteId, String(evento.id));
  if (!ev || documentoCancelado(ev.dados) || cicloFechado(ev.dados ?? {})) return nada;
  const dados = ev.dados ?? {};
  const inicio = diaDoLancamento(dados.data_lancamento);
  if (!DIA.test(inicio) || dia < inicio) return nada;
  const base = baseDoEvento(achatado(ev));
  if (base === null || !(base > 0)) return nada;

  const passagens = await passagensDoCiclo(tx, clienteId, ev.id);
  const { elegivel, alvos: alvosBrutos } = medicaoNoPastoVazio({ passagens, dia });
  /** @type {Passagem[]} */
  const alvos = alvosBrutos.filter((/** @type {Passagem} */ a) => Boolean(a.id));
  if (!elegivel || !alvos.length) return nada;

  const porLeitura = origem?.tipo === 'leitura';
  const ponto = await ultimaMedicaoAntes(tx, clienteId, textoOuNulo(dados.ponto_suplementacao_id) ?? '', inicio, dia, porLeitura ? origem.id : null);
  const { saldoKg: saldoEstimadoKg } = saldoEstimadoNoDia({ baseKg: base, pontoMedido: ponto, passagens, dia });

  // O ponto medido vale de referência se ninguém atravessa o dia dele e todos os alvos começaram depois dele.
  const usaPonto = ponto !== null
    && alvos.every((a) => a.de >= ponto.dia)
    && !passagens.some((p) => p.cabecas > 0 && p.de < ponto.dia && (p.ate === null || p.ate > ponto.dia));
  const desde = usaPonto && ponto ? ponto.dia : inicio;
  const chavesAlvo = new Set(alvos.map((a) => a.chave));
  const outrosFechadosKg = passagens
    .filter((p) => !chavesAlvo.has(p.chave) && p.ate !== null && p.ate <= dia && p.de >= desde)
    .reduce((t, p) => t + consumoDaFechada(p), 0);
  const consumoEstimadoKg = alvos.reduce((t, a) => t + Math.max(0, a.consumoKg ?? 0), 0);

  const r = reajusteDaPassagem({
    baseKg: base,
    pontoMedidoKg: usaPonto && ponto ? ponto.kg : null,
    sobraMedidaKg: sobra,
    saldoEstimadoKg,
    outrosFechadosKg: arred(outrosFechadosKg, 4),
    consumoEstimadoKg: arred(consumoEstimadoKg, 4),
  });
  if (!r.reajusta) return { reajustadas: [], mantido: true };

  const partes = dividirReajuste({ alvos, consumoNovoKg: r.consumoNovoKg });
  const custoKg = custoDoCiclo(dados);
  const por = porLeitura ? 'leitura' : 'abastecimento';

  // O fator anda com o gado: o destino da transferência e a origem (se ainda tem cabeças), salvo morte/abate e
  // cocho compartilhado. Todas as posições travadas de uma vez, em ordem de id.
  const compartilhado = await cochoCompartilhado(tx, clienteId, ev);
  const fatos = compartilhado ? new Map() : await fatosDasSaidas(tx, clienteId, alvos);
  const { diasConsumo } = presencaNoCiclo({ passagens, inicio, fim: dia });
  /** @param {Passagem} a */
  const fatoDe = (a) => (a.fechadaPor?.tipo === 'evento_rebanho' ? fatos.get(a.fechadaPor.id) ?? null : null);
  const destinosPorAlvo = new Map(alvos.map((a) => [a.chave, destinosDaSaida(a, fatoDe(a))]));
  const posicaoIds = compartilhado ? [] : [...new Set([
    ...alvos.map((a) => a.posicaoId),
    ...[...destinosPorAlvo.values()].flat().map((d) => d.posicaoId),
  ].filter((id) => typeof id === 'string' && id))].sort();
  const posicoes = await travarPosicoes(tx, clienteId, /** @type {string[]} */ (posicaoIds));
  /** Cabeças de cada destino no fim do dia da chegada (o dia em que a passagem fechou). */
  const cabecasDoDestino = new Map();
  for (const a of alvos) {
    const ids = (destinosPorAlvo.get(a.chave) ?? []).map((d) => d.posicaoId);
    if (!ids.length || !a.ate) continue;
    const saldos = await saldosNoFimDoDia(tx, clienteId, ids, a.ate);
    for (const id of ids) cabecasDoDestino.set(`${a.chave}\u0000${id}`, saldos.get(id) ?? 0);
  }

  /**
   * Grava o fator novo de uma posição (só se mudou), com auditoria.
   * @param {any} pos @param {number} depois @param {'origem'|'destino'} papel
   * @returns {Promise<{ posicao_id: string, antes: number|null, depois: number, papel: string }|null>}
   */
  const gravarFator = async (pos, depois, papel) => {
    const antes = fatorConsumoNum(pos.fator_consumo);
    if (antes !== null && Math.abs(antes - depois) <= 1e-9) return null;
    const gravada = await gravarFatorConsumo(tx, clienteId, pos.id, depois);
    await registrarEvento(contexto, {
      acao: 'update',
      entidade: 'PosicaoRebanho',
      entidadeId: pos.id,
      dadosAnteriores: comoPosicaoPublica(pos),
      dadosNovos: { ...comoPosicaoPublica(gravada), comando: 'aprender_fator_consumo_reajuste', papel, suplementacao_evento_id: ev.id, origem },
    }, tx);
    posicoes.set(pos.id, gravada);
    return { posicao_id: pos.id, antes, depois, papel };
  };

  /** @type {Reajustada[]} */
  const reajustadas = [];
  for (const parte of [...partes].sort((a, b) => String(a.alvo.id).localeCompare(String(b.alvo.id)))) {
    /** @type {Passagem} */
    const alvo = parte.alvo;
    const linha = await lerParaAtualizar(tx, 'SuplementacaoLote', clienteId, String(alvo.id));
    if (!linha || documentoCancelado(linha.dados)) continue;

    /** @type {Array<{ posicao_id: string, antes: number|null, depois: number, papel: string }>} */
    const fatoresAprendidos = [];
    const fato = fatoDe(alvo);
    const relacao = relacaoDaPassagem({ consumoKg: parte.paraKg, passagem: alvo });
    const diasPresente = diasDaPassagemReajustada(alvo);
    const ensina = !compartilhado && relacao !== null && !SAIDAS_SEM_APRENDER.has(String(fato?.tipo ?? ''));
    if (ensina) {
      // Destino da transferência: a diferença do fator aprendido na proporção das cabeças que chegaram.
      const fatorNaSaida = alvo.fator ?? 1;
      const aprendido = aprenderFator({ fator: fatorNaSaida, relacao, diasPresente, diasConsumo });
      for (const d of destinosPorAlvo.get(alvo.chave) ?? []) {
        const pos = posicoes.get(d.posicaoId);
        const cabDestino = cabecasDoDestino.get(`${alvo.chave}\u0000${d.posicaoId}`) ?? 0;
        if (!pos || pos.empresa_id !== ev.empresa_id || !(pos.quantidade_cabecas > 0) || !(cabDestino > 0)) continue;
        const atual = fatorConsumoNum(pos.fator_consumo) ?? 1;
        const parteDasCabecas = Math.min(1, d.cabecas / cabDestino);
        const depois = arred(atual + parteDasCabecas * (aprendido - fatorNaSaida), 4);
        const g = await gravarFator(pos, depois, 'destino');
        if (g) fatoresAprendidos.push(g);
      }
      // Origem que ainda tem cabeças: aprende com o fator dela.
      const pos = alvo.posicaoId ? posicoes.get(alvo.posicaoId) : null;
      if (pos && pos.empresa_id === ev.empresa_id && pos.quantidade_cabecas > 0) {
        const depois = aprenderFator({ fator: fatorConsumoNum(pos.fator_consumo), relacao, diasPresente, diasConsumo });
        const g = await gravarFator(pos, depois, 'origem');
        if (g) fatoresAprendidos.push(g);
      }
    }

    const reajuste = { de_kg: parte.deKg, para_kg: parte.paraKg, diferenca_kg: parte.diferencaKg, dia, por, ref_id: origem?.id ?? null };
    const novos = {
      passagem_consumo_kg: parte.paraKg,
      passagem_custo_kg_total: custoKg === null ? null : arred(parte.paraKg * custoKg, 4),
      passagem_reajuste: reajuste,
      [CAMPO_REAJUSTE_FATOR]: fatoresAprendidos.length ? fatoresAprendidos : null,
    };
    await tx.suplementacaoLote.update({
      where: { cliente_id_id: { cliente_id: clienteId, id: linha.id } },
      data: { dados: { ...(linha.dados ?? {}), ...novos } },
    });
    await registrarEvento(contexto, {
      acao: 'update',
      entidade: 'SuplementacaoLote',
      entidadeId: linha.id,
      dadosAnteriores: {
        passagem_consumo_kg: linha.dados?.passagem_consumo_kg ?? null,
        passagem_custo_kg_total: linha.dados?.passagem_custo_kg_total ?? null,
        passagem_reajuste: linha.dados?.passagem_reajuste ?? null,
      },
      dadosNovos: {
        comando: 'reajustar_passagem_por_medicao', origem, suplementacao_evento_id: ev.id,
        sobra_medida_kg: sobra, saldo_estimado_kg: saldoEstimadoKg, limite_kg: r.limiteKg, ...novos,
      },
    }, tx);
    reajustadas.push({ linhaId: linha.id, deKg: parte.deKg, paraKg: parte.paraKg, diferencaKg: parte.diferencaKg });
  }
  return { reajustadas, mantido: false };
};

/**
 * O mesmo reajuste, chamado pelo fechamento do ciclo no abastecimento seguinte (`fecharPeriodoAnterior`): a origem é
 * o lançamento novo (`por = 'abastecimento'`, `ref_id` = o id dele).
 * @param {any} tx @param {any} contexto
 * @param {{ evento: any, dia: string, sobraMedidaKg: unknown, origem: Origem }} p
 */
export const reajustarNoAbastecimento = (tx, contexto, { evento, dia, sobraMedidaKg, origem }) =>
  reajustarSeMedicaoNoPastoVazio(tx, contexto, { evento, dia, sobraMedidaKg, origem: { tipo: 'abastecimento', id: origem?.id } });

/**
 * Desfaz os reajustes feitos por uma medição (`por` 'leitura' | 'abastecimento', `refId` = a leitura ou o lançamento):
 * a passagem volta ao consumo estimado (e custo), sai o reajuste e o fator volta ao `antes` se o atual ainda é o
 * `depois`. Ciclo já fechado → 409 (nada é gravado). Sem reajuste dessa medição: nada muda.
 * @param {any} tx @param {any} contexto
 * @param {{ por: 'leitura'|'abastecimento', refId: string }} p
 * @returns {Promise<{ desfeitas: string[], eventos: string[] }>}
 */
export const desfazerReajustePor = async (tx, contexto, { por, refId }) => {
  const clienteId = exigirAuthContext(contexto?.auth).clienteId;
  if (!refId) return { desfeitas: [], eventos: [] };
  const linhas = /** @type {any[]} */ (await tx.$queryRaw`SELECT id, dados FROM "SuplementacaoLote"
    WHERE cliente_id = ${clienteId}
      AND dados->'passagem_reajuste'->>'ref_id' = ${refId}
      AND dados->'passagem_reajuste'->>'por' = ${por}
      AND COALESCE(dados->>'situacao', '') <> ${SITUACAO_CANCELADO}
    ORDER BY id FOR UPDATE`);
  if (!linhas.length) return { desfeitas: [], eventos: [] };

  // Todos os ciclos conferidos antes de gravar qualquer coisa.
  const eventoIds = [...new Set(linhas.map((l) => textoOuNulo(l.dados?.suplementacao_evento_id)).filter((id) => id !== null))].sort();
  for (const eventoId of /** @type {string[]} */ (eventoIds)) {
    const ev = await lerParaAtualizar(tx, 'SuplementacaoEvento', clienteId, eventoId);
    if (ev && !documentoCancelado(ev.dados) && cicloFechado(ev.dados ?? {})) {
      throw new AppError(
        'LEITURA_COCHO_REAJUSTE_EM_CICLO_FECHADO',
        por === 'leitura'
          ? 'esta leitura corrigiu o consumo do gado que saiu do pasto e o ciclo do cocho já foi fechado pelo abastecimento seguinte; para excluí-la, cancele antes esse abastecimento; nada foi apagado'
          : 'o abastecimento corrigiu o consumo do gado que saiu do pasto num ciclo que continua fechado; reabra o ciclo antes; nada foi alterado',
        { details: { suplementacao_evento_id: eventoId, por, ref_id: refId } },
      );
    }
  }

  const comFator = linhas.flatMap((l) => fatoresDoReajuste(l.dados));
  const posicoes = await travarPosicoes(tx, clienteId, comFator.map((f) => f.posicao_id));
  const desfeitas = [];
  for (const l of linhas) {
    const dados = l.dados ?? {};
    const reajuste = dados.passagem_reajuste ?? {};
    const deKg = num(reajuste.de_kg);
    const ev = await tx.suplementacaoEvento.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: String(dados.suplementacao_evento_id) } }, select: { dados: true } });
    const custoKg = custoDoCiclo(/** @type {any} */ (ev?.dados) ?? {});

    // Na ordem inversa da gravação (a mesma posição pode ter aprendido duas vezes).
    for (const f of [...fatoresDoReajuste(dados)].reverse()) {
      const p = posicoes.get(f.posicao_id);
      const atual = p ? fatorConsumoNum(p.fator_consumo) : null;
      const depois = num(f.depois);
      // Alguém aprendeu depois (outro reajuste, um fechamento, uma mistura): o fator atual fica.
      if (p && atual !== null && depois !== null && Math.abs(atual - depois) < 1e-9) {
        const antes = num(f.antes);
        const gravada = await gravarFatorConsumo(tx, clienteId, p.id, antes);
        await registrarEvento(contexto, {
          acao: 'update',
          entidade: 'PosicaoRebanho',
          entidadeId: p.id,
          dadosAnteriores: comoPosicaoPublica(p),
          dadosNovos: { ...comoPosicaoPublica(gravada), comando: 'desfazer_fator_consumo_reajuste', por, ref_id: refId },
        }, tx);
        posicoes.set(p.id, gravada);
      }
    }

    const novos = {
      passagem_consumo_kg: deKg,
      passagem_custo_kg_total: deKg === null || custoKg === null ? null : arred(deKg * custoKg, 4),
      passagem_reajuste: null,
      [CAMPO_REAJUSTE_FATOR]: null,
    };
    await tx.suplementacaoLote.update({
      where: { cliente_id_id: { cliente_id: clienteId, id: l.id } },
      data: { dados: { ...dados, ...novos } },
    });
    await registrarEvento(contexto, {
      acao: 'update',
      entidade: 'SuplementacaoLote',
      entidadeId: l.id,
      dadosAnteriores: { passagem_consumo_kg: dados.passagem_consumo_kg ?? null, passagem_reajuste: reajuste },
      dadosNovos: { comando: 'desfazer_reajuste_passagem', por, ref_id: refId, ...novos },
    }, tx);
    desfeitas.push(l.id);
  }
  return { desfeitas, eventos: /** @type {string[]} */ (eventoIds) };
};

/**
 * O que o reajuste ensinou ao fator, gravado na linha: lista `[{ posicao_id, antes, depois, papel }]` (ou o objeto
 * único, forma de antes). Só os itens bem formados.
 * @param {Record<string, any>} dados
 * @returns {Array<{ posicao_id: string, antes: unknown, depois: unknown }>}
 */
const fatoresDoReajuste = (dados) => {
  const bruto = dados?.[CAMPO_REAJUSTE_FATOR];
  const lista = Array.isArray(bruto) ? bruto : bruto ? [bruto] : [];
  return lista.filter((f) => f && typeof f.posicao_id === 'string' && f.posicao_id);
};

/**
 * Excluir leitura que reajustou: desfaz com o ciclo aberto; com o ciclo fechado, 409.
 * @param {any} tx @param {any} contexto @param {{ leituraId: string }} p
 * @returns {Promise<void>}
 */
export const desfazerReajusteDaLeitura = async (tx, contexto, { leituraId }) => {
  await desfazerReajustePor(tx, contexto, { por: 'leitura', refId: leituraId });
};

/**
 * Cancelar o lançamento que fechou o ciclo com medição no pasto vazio: depois de reaberto o ciclo, desfaz o reajuste
 * que aquele abastecimento fez.
 * @param {any} tx @param {any} contexto @param {{ lancamentoId: string }} p
 * @returns {Promise<void>}
 */
export const desfazerReajusteDoAbastecimento = async (tx, contexto, { lancamentoId }) => {
  await desfazerReajustePor(tx, contexto, { por: 'abastecimento', refId: lancamentoId });
};

/**
 * Rebanho por pasto × categoria, etapa 3A (D-PROD-397) — a CONFERÊNCIA da migração (e da volta), na mesma transação.
 *
 * Desenho: docs/engineering/REBANHO-ETAPA3A-DESENHO.md, seção 3 (item 4) e plano, seção 4.2. A volta (WP-E) usa a
 * mesma conferência com `sentido: 'volta'` (só os cortes que valem nos dois sentidos).
 *
 * Compara o modelo de ANTES (o instantâneo lido sob as travas) com o de DEPOIS, relido do BANCO depois de gravar:
 *  - Σ cabeças no fim de cada dia por empresa, pasto, categoria e pasto × categoria;
 *  - peso por grupo (área + chave do grupo) em todo dia em que muda o saldo ou o peso (tolerância 0,0001 kg);
 *  - eventos (id, tipo, situação, data, `updatedAt`) — não podem mudar;
 *  - `Lote` antigas (as citadas no instantâneo) sem alteração;
 *  - só na migração: partida a partida (mesmo evento, data, `ativa`, Σ partes = delta, grupo da posição antiga,
 *    origem preenchida e cadastrada); origem (nenhuma negativa em dia nenhum, por grupo e na fazenda; conservação
 *    por origem nos movimentos; entradas e nascimentos com a origem certa; junções contra a `linhagem`); tarefas
 *    reapontadas para o grupo.
 * Até `limite` (200) diferenças no relatório. Quem chama recusa com 409 REBANHO_MIGRACAO_DIVERGENTE (ou
 * REBANHO_VOLTA_DIVERGENTE) quando `diferencas` não está vazia.
 */

import { diaDoBanco, origemDaPosicao } from './rebanhoLedgerNucleo.js';
import { chaveDoGrupo, ehPosicaoDoGrupo } from './rebanhoLedgerGrupo.js';
import { PREFIXO_ORIGEM_NASCIMENTO, mesmoPeso, seriesDePesoPorGrupo, totaisPorDia, valorNoDia } from './rebanhoLedgerMigracaoCalculo.js';

/**
 * @typedef {{ dia: string, empresa: number, por_area: Record<string, number>, por_categoria: Record<string, number>, por_area_categoria: Record<string, number> }} TotalDoDia
 * @typedef {{ totais: {antes: TotalDoDia[], depois: TotalDoDia[]}, diferencas: Array<Record<string, unknown>>, avisos: Array<Record<string, unknown>> }} ResultadoDaConferencia
 */

export const LIMITE_DIFERENCAS = 200;
const TIPOS_MOVIMENTO = new Set(['TRANSFERENCIA', 'MUDANCA_CATEGORIA', 'JUNCAO']);
const VAZIO = Object.freeze({ empresa: 0, por_area: {}, por_categoria: {}, por_area_categoria: {} });
const iso = (v) => (v instanceof Date ? v.toISOString() : v ? new Date(v).toISOString() : null);

/** Lê do banco o estado de DEPOIS (as mesmas tabelas do instantâneo). */
const lerDepois = async (tx, clienteId, empresaId, loteIds, migracaoId) => {
  const w = { cliente_id: clienteId, empresa_id: empresaId };
  const [posicoes, partidas, pesos, eventos, lotes, itens] = await Promise.all([
    tx.posicaoRebanho.findMany({ where: w }),
    tx.partidaRebanho.findMany({ where: w }),
    tx.pesoRebanho.findMany({ where: w }),
    tx.eventoRebanho.findMany({ where: w, select: { id: true, tipo: true, situacao: true, data_operacional: true, registrado_em: true, updatedAt: true, dados: true } }),
    loteIds.length ? tx.lote.findMany({ where: { cliente_id: clienteId, id: { in: loteIds } } }) : Promise.resolve([]),
    migracaoId ? tx.rebanhoMigracaoItem.findMany({ where: { cliente_id: clienteId, migracao_id: migracaoId } }) : Promise.resolve([]),
  ]);
  return { posicoes, partidas, pesos, eventos, lotes, itens };
};

/** Totais dos dois lados em todos os dias da união; diferença por corte. */
const conferirTotais = (antes, depois, diff) => {
  const ta = totaisPorDia(antes.posicoes, antes.partidas);
  const td = totaisPorDia(depois.posicoes, depois.partidas);
  const diasA = [...ta.keys()].sort();
  const diasD = [...td.keys()].sort();
  const dias = [...new Set([...diasA, ...diasD])].sort();
  /** @type {TotalDoDia[]} */
  const listaA = [];
  /** @type {TotalDoDia[]} */
  const listaD = [];
  for (const dia of dias) {
    const a = valorNoDia(ta, diasA, dia, VAZIO);
    const d = valorNoDia(td, diasD, dia, VAZIO);
    listaA.push({ dia, ...a });
    listaD.push({ dia, ...d });
    if (a.empresa !== d.empresa) diff({ tipo: 'TOTAL_EMPRESA', dia, antes: a.empresa, depois: d.empresa });
    for (const corte of ['por_area', 'por_categoria', 'por_area_categoria']) {
      for (const k of new Set([...Object.keys(a[corte]), ...Object.keys(d[corte])])) {
        if ((a[corte][k] ?? 0) !== (d[corte][k] ?? 0)) {
          const [area_id, categoria] = corte === 'por_area' ? [k, null] : corte === 'por_categoria' ? [null, k] : [k.split('|')[0], k.split('|').slice(1).join('|')];
          diff({ tipo: `TOTAL_${corte.toUpperCase()}`, dia, area_id, categoria, antes: a[corte][k] ?? 0, depois: d[corte][k] ?? 0 });
        }
      }
    }
  }
  return { antes: listaA, depois: listaD };
};

/** Peso por grupo por dia: nos dias em que o grupo tem cabeças, o peso de antes e o de depois batem. */
const conferirPesos = (antes, depois, diff) => {
  const sa = seriesDePesoPorGrupo(antes);
  const sd = seriesDePesoPorGrupo(depois);
  for (const [k, serieA] of sa) {
    const serieD = sd.get(k) ?? [];
    const mapaA = new Map(serieA.map((s) => [s.dia, s]));
    const mapaD = new Map(serieD.map((s) => [s.dia, s]));
    const diasA = serieA.map((s) => s.dia);
    const diasD = serieD.map((s) => s.dia);
    for (const dia of [...new Set([...diasA, ...diasD])].sort()) {
      const a = valorNoDia(mapaA, diasA, dia, null);
      if (!a || a.total <= 0) continue;
      const d = valorNoDia(mapaD, diasD, dia, null);
      const pesoDepois = d ? d.peso : null;
      if (!mesmoPeso(a.peso, pesoDepois)) {
        const [area_id, chave] = k.split('\u0000');
        diff({ tipo: 'PESO_GRUPO', dia, area_id, chave_grupo: chave, antes: a.peso, depois: pesoDepois });
      }
    }
  }
};

const assinaturaEvento = (e) => `${e.tipo}|${e.situacao}|${diaDoBanco(e.data_operacional)}|${iso(e.updatedAt)}`;
const assinaturaLote = (l) => JSON.stringify([iso(l.updatedAt), l.quantidade_entrada ?? null, l.quantidade_cabecas ?? null, l.status ?? null, l.area_atual_id ?? null, iso(l.excluido_em), l.motivo_entrada ?? null]);

/** Cortes só da migração: partida a partida, origens, junções e tarefas. */
const conferirMigracao = (antes, depois, diff, avisar) => {
  const posAntes = new Map(antes.posicoes.map((p) => [p.id, p]));
  const posDepois = new Map(depois.posicoes.map((p) => [p.id, p]));
  const antigasIds = new Set(antes.posicoes.filter((p) => !ehPosicaoDoGrupo(p)).map((p) => p.id));
  const lotesDepois = new Map(depois.lotes.map((l) => [l.id, l]));
  const partidaDepois = new Map(depois.partidas.map((x) => [x.id, x]));
  const divididas = new Map();
  for (const it of depois.itens) {
    if (it.tipo !== 'partida_dividida') continue;
    if (!divididas.has(it.registro_original_id)) divididas.set(it.registro_original_id, []);
    divididas.get(it.registro_original_id).push(it.registro_id);
  }
  /** partida antiga → partes novas */
  const partesDe = new Map();
  for (const x of antes.partidas) {
    if (!antigasIds.has(x.posicao_id)) continue;
    const ids = [x.id, ...(divididas.get(x.id) ?? [])];
    const partes = ids.map((id) => partidaDepois.get(id)).filter(Boolean);
    partesDe.set(x.id, partes);
    const soma = partes.reduce((t, y) => t + y.delta, 0);
    const pa = posAntes.get(x.posicao_id);
    const grupoEsperado = chaveDoGrupo(pa);
    const errado = partes.find((y) => y.evento_id !== x.evento_id || diaDoBanco(y.data_operacional) !== diaDoBanco(x.data_operacional) || y.ativa !== x.ativa
      || !y.origem_id || String(y.origem_id).startsWith(PREFIXO_ORIGEM_NASCIMENTO)
      || posDepois.get(y.posicao_id)?.chave_identidade !== grupoEsperado || posDepois.get(y.posicao_id)?.area_id !== pa.area_id);
    if (partes.length !== ids.length || soma !== x.delta || errado) {
      diff({ tipo: 'PARTIDA', partida_id: x.id, evento_id: x.evento_id, dia: diaDoBanco(x.data_operacional), delta_antes: x.delta, delta_depois: soma, partes: partes.length });
    }
  }
  const totalEsperado = antes.partidas.length + [...divididas.values()].reduce((t, l) => t + l.length, 0);
  if (depois.partidas.length !== totalEsperado) diff({ tipo: 'PARTIDA_CONTAGEM', antes: totalEsperado, depois: depois.partidas.length });

  // Origens: cadastradas; nenhuma negativa no fim de dia nenhum, por (grupo, origem) e na fazenda.
  const saldos = new Map();
  const porOrigemDia = new Map();
  for (const y of depois.partidas) {
    if (!y.origem_id) continue;
    if (!lotesDepois.has(y.origem_id)) {
      diff({ tipo: 'ORIGEM_SEM_CADASTRO', partida_id: y.id, origem_id: y.origem_id });
      continue;
    }
    if (!y.ativa) continue;
    for (const k of [`${y.posicao_id}|${y.origem_id}`, `*|${y.origem_id}`]) {
      if (!porOrigemDia.has(k)) porOrigemDia.set(k, new Map());
      const m = porOrigemDia.get(k);
      const d = diaDoBanco(y.data_operacional);
      m.set(d, (m.get(d) ?? 0) + y.delta);
    }
  }
  for (const [k, m] of porOrigemDia) {
    let s = 0;
    for (const d of [...m.keys()].sort()) {
      s += m.get(d);
      if (s < 0) {
        const [posicao_id, origem_id] = k.split('|');
        diff({ tipo: 'ORIGEM_NEGATIVA', dia: d, posicao_id: posicao_id === '*' ? null : posicao_id, area_id: posDepois.get(posicao_id)?.area_id ?? null, origem_id, saldo: s });
        break;
      }
    }
    saldos.set(k, s);
  }

  // Por evento: conservação por origem nos movimentos; entradas e nascimentos com a origem certa.
  const evAntes = new Map(antes.eventos.map((e) => [e.id, e]));
  const novasPorEv = new Map();
  for (const y of depois.partidas) {
    if (!y.ativa) continue;
    if (!novasPorEv.has(y.evento_id)) novasPorEv.set(y.evento_id, []);
    novasPorEv.get(y.evento_id).push(y);
  }
  const antigasPorEv = new Map();
  for (const x of antes.partidas) {
    if (!x.ativa || !antigasIds.has(x.posicao_id)) continue;
    if (!antigasPorEv.has(x.evento_id)) antigasPorEv.set(x.evento_id, []);
    antigasPorEv.get(x.evento_id).push(x);
  }
  const fixaDe = (p) => {
    const m = origemDaPosicao(p);
    if (typeof m !== 'string' || !m || m === 'nascimento') return null;
    if (m.startsWith('nascimento-legado:')) return m.slice('nascimento-legado:'.length);
    if (m.startsWith('legado:')) return m.slice('legado:'.length);
    return m;
  };
  for (const [evId, novas] of novasPorEv) {
    const ev = evAntes.get(evId);
    if (!ev) continue;
    const porOrigem = new Map();
    for (const y of novas) porOrigem.set(y.origem_id, (porOrigem.get(y.origem_id) ?? 0) + y.delta);
    if (TIPOS_MOVIMENTO.has(ev.tipo)) {
      for (const [o, s] of porOrigem) if (s !== 0) diff({ tipo: 'ORIGEM_CONSERVACAO', evento_id: evId, evento_tipo: ev.tipo, dia: diaDoBanco(ev.data_operacional), origem_id: o, saldo: s });
    } else if (ev.tipo === 'ENTRADA' || ev.tipo === 'SALDO_ABERTURA') {
      const esperado = new Map();
      for (const x of antigasPorEv.get(evId) ?? []) {
        const o = fixaDe(posAntes.get(x.posicao_id));
        esperado.set(o, (esperado.get(o) ?? 0) + x.delta);
      }
      for (const o of new Set([...esperado.keys(), ...porOrigem.keys()])) {
        if ((esperado.get(o) ?? 0) !== (porOrigem.get(o) ?? 0)) diff({ tipo: 'ORIGEM_ENTRADA', evento_id: evId, origem_id: o, antes: esperado.get(o) ?? 0, depois: porOrigem.get(o) ?? 0 });
      }
      const loteId = ev.dados?.lote_id;
      const l = loteId ? lotesDepois.get(loteId) : null;
      if (l && ev.situacao === 'ativo' && Number.isInteger(l.quantidade_entrada) && (porOrigem.get(loteId) ?? 0) !== l.quantidade_entrada) {
        avisar({ tipo: 'ORIGEM_ENTRADA_CABECAS', evento_id: evId, origem_id: loteId, cabecas_da_entrada: l.quantidade_entrada, cabecas_no_ledger: porOrigem.get(loteId) ?? 0 });
      }
    } else if (ev.tipo === 'NASCIMENTO') {
      for (const [o] of porOrigem) {
        const l = lotesDepois.get(o);
        if (!l || l.nascimento_evento_id !== evId || l.motivo_entrada !== 'NASCIMENTO') diff({ tipo: 'ORIGEM_NASCIMENTO', evento_id: evId, origem_id: o });
      }
    }
  }

  // Junções contra a linhagem: cada contribuição sai inteira da posição de origem (antes e depois).
  for (const p of antes.posicoes) {
    for (const c of Array.isArray(p.linhagem) ? p.linhagem : []) {
      if (c?.classe !== 'contribuicao_juncao' || !c.evento_id) continue;
      const ev = evAntes.get(c.evento_id);
      if (!ev || ev.situacao !== 'ativo') continue;
      const daOrigem = antes.partidas.filter((x) => x.evento_id === c.evento_id && x.posicao_id === c.posicao_id && x.ativa);
      const somaAntes = daOrigem.reduce((t, x) => t + x.delta, 0);
      const somaDepois = daOrigem.flatMap((x) => partesDe.get(x.id) ?? []).reduce((t, y) => t + y.delta, 0);
      if (somaAntes !== -c.quantidade || somaDepois !== -c.quantidade) {
        diff({ tipo: 'JUNCAO_LINHAGEM', evento_id: c.evento_id, posicao_id: c.posicao_id, principal_posicao_id: p.id, quantidade: c.quantidade, antes: -somaAntes, depois: -somaDepois });
      }
    }
  }

  // Tarefas: apontam para o grupo da posição antiga.
  const tarefasDepois = new Map((depois.tarefas ?? []).map((t) => [t.id, t]));
  for (const t of antes.tarefas ?? []) {
    if (!antigasIds.has(t.posicao_id)) continue;
    const novo = posDepois.get(tarefasDepois.get(t.id)?.posicao_id);
    const pa = posAntes.get(t.posicao_id);
    if (!novo || novo.chave_identidade !== chaveDoGrupo(pa) || novo.area_id !== pa.area_id) diff({ tipo: 'TAREFA', tarefa_id: t.id, posicao_antiga_id: t.posicao_id });
  }
  return saldos;
};

/**
 * @param {import('@prisma/client').Prisma.TransactionClient | any} tx
 * @param {{ clienteId: string, empresaId: string, migracaoId?: string|null, antes: any, reconstrucao?: any, sentido?: 'migracao'|'volta', limite?: number }} p
 *   `antes` = o instantâneo lido antes de gravar; `reconstrucao` = o resultado de `reconstruir` (as diferenças dele
 *   entram no relatório)
 * @returns {Promise<ResultadoDaConferencia>}
 */
export const conferir = async (tx, p) => {
  const { clienteId, empresaId, migracaoId = null, antes, reconstrucao = null, sentido = 'migracao', limite = LIMITE_DIFERENCAS } = p;
  /** @type {Array<Record<string, unknown>>} */
  const diferencas = [];
  /** @type {Array<Record<string, unknown>>} */
  const avisos = [];
  let total = 0;
  const diff = (d) => {
    total += 1;
    if (diferencas.length < limite) diferencas.push(d);
  };
  const avisar = (a) => {
    if (avisos.length < limite) avisos.push(a);
  };
  for (const d of reconstrucao?.diferencas ?? []) diff(d);
  for (const a of reconstrucao?.avisos ?? []) avisar(a);

  const loteIds = (antes.lotes ?? []).map((l) => l.id);
  const lidos = await lerDepois(tx, clienteId, empresaId, [...new Set([...loteIds, ...(await idsDeOrigens(tx, clienteId, empresaId))])], migracaoId);
  const tarefas = (antes.tarefas ?? []).length
    ? await tx.lancamentoTarefa.findMany({ where: { cliente_id: clienteId, id: { in: antes.tarefas.map((t) => t.id) } }, select: { id: true, posicao_id: true } })
    : [];
  const depois = { ...lidos, tarefas };

  const totais = conferirTotais(antes, depois, diff);
  conferirPesos(antes, depois, diff);

  // Eventos: nenhum muda (nem é criado ou apagado).
  const evDepois = new Map(depois.eventos.map((e) => [e.id, e]));
  for (const e of antes.eventos) {
    const d = evDepois.get(e.id);
    if (!d || assinaturaEvento(d) !== assinaturaEvento(e)) diff({ tipo: 'EVENTO', evento_id: e.id, evento_tipo: e.tipo, dia: diaDoBanco(e.data_operacional) });
  }
  if (depois.eventos.length !== antes.eventos.length) diff({ tipo: 'EVENTO_CONTAGEM', antes: antes.eventos.length, depois: depois.eventos.length });

  // Lote antigas: sem alteração.
  const lotesDepois = new Map(depois.lotes.map((l) => [l.id, l]));
  for (const l of antes.lotes ?? []) {
    const d = lotesDepois.get(l.id);
    if (!d || assinaturaLote(d) !== assinaturaLote(l)) diff({ tipo: 'LOTE_ALTERADO', lote_id: l.id });
  }

  if (sentido === 'migracao') conferirMigracao(antes, depois, diff, avisar);
  if (total > diferencas.length) avisar({ tipo: 'DIFERENCAS_TRUNCADAS', total, mostradas: diferencas.length });
  return { totais, diferencas, avisos };
};

/** Ids de `Lote` citados como origem nas partidas da fazenda (para conferir que existem). */
const idsDeOrigens = async (tx, clienteId, empresaId) =>
  (/** @type {Array<{origem_id: string}>} */ (await tx.$queryRaw`
    SELECT DISTINCT origem_id FROM "PartidaRebanho" WHERE cliente_id = ${clienteId} AND empresa_id = ${empresaId} AND origem_id IS NOT NULL`)).map((r) => r.origem_id);

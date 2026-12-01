/**
 * Rebanho por pasto × categoria, etapa 3A (D-PROD-397) — o CÁLCULO da migração de uma fazenda (puro, sem banco).
 *
 * Desenho: docs/engineering/REBANHO-ETAPA3A-DESENHO.md, seção 3 (item 2) e plano, seção 4.1.
 *
 * `reconstruir(instantaneo)` recebe tudo o que a transação leu (sob as travas) e devolve o modelo novo calculado:
 *  - marcador de cada posição antiga pela `origemDaPosicao` atual (id da entrada, `nascimento`, `legado:<id>`,
 *    `nascimento-legado:<id>`); grupo = (área, `chaveDoGrupo`);
 *  - uma origem NASCIMENTO por (evento de nascimento, posição antiga que recebeu os filhotes) — ativo OU cancelado.
 *    Enquanto a origem não existe em `Lote`, ela é citada por uma CHAVE PROVISÓRIA `nasc:<evento>:<posição>`
 *    (determinística: a simulação e a ativação calculam a mesma coisa); quem grava troca pela linha criada;
 *  - eventos em ordem (data, registrado_em, id), com adiamento dentro do dia (sem progresso → divergência
 *    `MIGRACAO_ORDEM_DO_DIA`); saídas repartidas pelo proporcional; o destino herda as origens (transferência por
 *    `dados.itens`, mudança pela ponte, junção por `dados.principal/origens`; ambíguo → `MIGRACAO_PAREAMENTO`);
 *    positivas sem fonte → origem do marcador ou do nascimento. Fato do MODELO NOVO (`dados.modelo`) já desfeito por
 *    uma volta: os ids de posição do JSON são de grupos, então o pareamento é pela ORIGEM que cada partida tinha
 *    (gravada pela volta em `partida_posterior_movida`): a saída tira exatamente aquela origem da posição antiga e a
 *    chegada recebe o que saiu da mesma origem (ver `reparteModeloNovo`);
 *  - cada partida antiga → 1..n partes com Σ = delta (mesmo evento, data e `ativa`). Partida INATIVA (fato
 *    cancelado) é repartida "como se" valesse naquele ponto da linha do tempo, sem mexer nos saldos;
 *  - pesos por grupo em TODO dia em que muda peso ou saldo de alguma posição antiga do grupo (`combinarPesos`),
 *    gravando só quando muda.
 *
 * As mesmas contas de totais por dia e de peso por grupo (`totaisPorDia`, `seriesDePesoPorGrupo`) servem à conferência
 * (`rebanhoLedgerConferencia.js`), que as aplica ao modelo antigo (instantâneo) e ao novo (relido do banco).
 */

import { combinarPesos, diaDoBanco, normal, origemDaPosicao, pesoNum } from './rebanhoLedgerNucleo.js';
import { chaveDoGrupo, ehPosicaoDoGrupo, identificadorNormalizado } from './rebanhoLedgerGrupo.js';
import { compararOrigens, repartirProporcional } from './proporcional.js';

/**
 * O instantâneo lido sob as travas: `posicoes` (PosicaoRebanho da empresa, ordem de id), `eventos` (EventoRebanho,
 * ativos e cancelados), `partidas` (PartidaRebanho, ativas e inativas), `pesos` (PesoRebanho, ativos e inativos),
 * `lotes` (Lote citadas: entradas das posições e das linhagens), `pontes` (MovimentacaoMapa dos eventos: partes das
 * mudanças de categoria, junções, nascimentos), `tarefas` (LancamentoTarefa com `posicao_id`) e `origensPosteriores`
 * (itens `partida_posterior_movida` das voltas anteriores: a origem de cada partida feita no modelo novo).
 * @typedef {{
 *   empresaId: string,
 *   areas: Array<{id: string, nome: string}>,
 *   posicoes: any[],
 *   eventos: any[],
 *   partidas: any[],
 *   pesos: any[],
 *   lotes: any[],
 *   pontes: any[],
 *   tarefas: Array<{id: string, posicao_id: string}>,
 *   origensPosteriores?: Array<{partida_id: string, origem_id: string}>
 * }} Instantaneo
 *
 * @typedef {{
 *   grupos: Array<{chave: string, area_id: string, molde: Record<string, unknown>, posicoes_antigas: string[]}>,
 *   origensNascimento: Array<{chave: string, evento_id: string, posicao_antiga_id: string, area_id: string, dia: string, quantidade: number, categoria: string, sexo: string|null, categoria_manejo_id: string|null, categoria_manejo_nome: string|null}>,
 *   posicoesMigradas: Array<{posicao_antiga_id: string, chave_grupo: string, area_id: string, origem_antiga: string, origem_id: string|null}>,
 *   partes: Array<{partida_id: string, posicao_antiga_id: string, chave_grupo: string, area_id: string, origem_id: string, delta: number}>,
 *   pesos: Array<{chave_grupo: string, area_id: string, evento_id: string, dia: string, peso_medio_kg: number|null}>,
 *   pesosDesativados: Array<{peso_id: string, posicao_antiga_id: string}>,
 *   tarefas: Array<{tarefa_id: string, posicao_antiga_id: string, chave_grupo: string, area_id: string}>,
 *   diferencas: Array<Record<string, unknown>>,
 *   avisos: Array<Record<string, unknown>>
 * }} Reconstrucao
 */

/** Prefixo da chave provisória de uma origem NASCIMENTO ainda não gravada. */
export const PREFIXO_ORIGEM_NASCIMENTO = 'nasc:';
export const chaveOrigemNascimento = (eventoId, posicaoId) => `${PREFIXO_ORIGEM_NASCIMENTO}${eventoId}:${posicaoId}`;

const TIPOS_SEM_FONTE = new Set(['ENTRADA', 'SALDO_ABERTURA', 'NASCIMENTO']);

const ms = (v) => (v instanceof Date ? v.getTime() : v ? new Date(v).getTime() : 0);
const cmpTexto = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Ordem dos fatos do ledger: (data, registrado_em, id). */
export const compararEventos = (a, b) => cmpTexto(diaDoBanco(a.data_operacional), diaDoBanco(b.data_operacional)) || ms(a.registrado_em) - ms(b.registrado_em) || cmpTexto(String(a.id), String(b.id));

/** Chave de agrupamento (área + chave do grupo) de uma posição antiga ou nova. */
export const chaveDeArea = (areaId, chave) => `${areaId}\u0000${chave}`;
export const chaveDoGrupoDaPosicao = (p) => chaveDeArea(p.area_id, ehPosicaoDoGrupo(p) ? p.chave_identidade : chaveDoGrupo(p));

/** Chave de categoria dos totais: categoria, sexo e categoria de manejo normalizados. */
export const chaveDeCategoria = (p) => `${normal(p.categoria)}|${normal(p.sexo)}|${p.categoria_manejo_id ?? ''}`;

/** Mesmo peso (tolerância da Decimal(14,4)); null só é igual a null. */
export const mesmoPeso = (a, b) => {
  const x = a ?? null;
  const y = b ?? null;
  if (x === null || y === null) return x === y;
  return Math.abs(x - y) <= 0.0001 + 1e-9;
};

// ─── Totais por dia (empresa, pasto, categoria, pasto × categoria) ─────────

/**
 * Totais no FIM de cada dia com partida ativa. `posicoes` dá área e classificação de cada partida.
 * @returns {Map<string, {empresa: number, por_area: Record<string, number>, por_categoria: Record<string, number>, por_area_categoria: Record<string, number>}>}
 */
export const totaisPorDia = (posicoes, partidas) => {
  const porId = new Map(posicoes.map((p) => [p.id, p]));
  /** @type {Map<string, Array<any>>} */
  const porDia = new Map();
  for (const x of partidas) {
    if (!x.ativa) continue;
    const d = diaDoBanco(x.data_operacional);
    if (!porDia.has(d)) porDia.set(d, []);
    porDia.get(d).push(x);
  }
  const acum = { empresa: 0, por_area: {}, por_categoria: {}, por_area_categoria: {} };
  const somar = (obj, k, v) => {
    obj[k] = (obj[k] ?? 0) + v;
    if (obj[k] === 0) delete obj[k];
  };
  const resultado = new Map();
  for (const d of [...porDia.keys()].sort()) {
    for (const x of porDia.get(d)) {
      const p = porId.get(x.posicao_id);
      const area = p?.area_id ?? '?';
      const cat = p ? chaveDeCategoria(p) : '?';
      acum.empresa += x.delta;
      somar(acum.por_area, area, x.delta);
      somar(acum.por_categoria, cat, x.delta);
      somar(acum.por_area_categoria, `${area}|${cat}`, x.delta);
    }
    resultado.set(d, { empresa: acum.empresa, por_area: { ...acum.por_area }, por_categoria: { ...acum.por_categoria }, por_area_categoria: { ...acum.por_area_categoria } });
  }
  return resultado;
};

/** Valor de uma série por dia no fim do dia `d` (o do último dia ≤ d), ou `vazio`. */
export const valorNoDia = (serie, diasOrdenados, d, vazio) => {
  let lo = 0;
  let hi = diasOrdenados.length - 1;
  let achado = -1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (diasOrdenados[m] <= d) {
      achado = m;
      lo = m + 1;
    } else hi = m - 1;
  }
  return achado < 0 ? vazio : serie.get(diasOrdenados[achado]);
};

// ─── Peso por grupo por dia ────────────────────────────────────────────────

/**
 * Série de peso de cada grupo (área + chave do grupo), em todo dia em que muda o saldo ou o peso de alguma posição
 * do grupo: `{dia, total, peso, evento_id}` — `peso` = `combinarPesos` dos (saldo no fim do dia, último peso ATIVO
 * até o dia) das posições com saldo; `evento_id` = o último fato do dia (ordem data → registrado_em → id) que tocou o
 * grupo. Posição anterior ao R1 com peso só na coluna (nenhuma linha em `PesoRebanho`) vale como observação-base no
 * dia da primeira partida (a mesma regra de `garantirPesoBase`).
 * @param {{posicoes: any[], partidas: any[], pesos: any[], eventos: any[]}} dados
 * @returns {Map<string, Array<{dia: string, total: number, peso: number|null, evento_id: string}>>}
 */
export const seriesDePesoPorGrupo = ({ posicoes, partidas, pesos, eventos }) => {
  const evPorId = new Map(eventos.map((e) => [e.id, e]));
  const ordemEv = (id) => {
    const e = evPorId.get(id);
    return e ? [ms(e.registrado_em), String(e.id)] : [0, String(id)];
  };
  const partidasPorPos = new Map();
  for (const x of partidas) {
    if (!partidasPorPos.has(x.posicao_id)) partidasPorPos.set(x.posicao_id, []);
    partidasPorPos.get(x.posicao_id).push(x);
  }
  const pesosPorPos = new Map();
  for (const w of pesos) {
    if (!pesosPorPos.has(w.posicao_id)) pesosPorPos.set(w.posicao_id, []);
    pesosPorPos.get(w.posicao_id).push(w);
  }
  const grupos = new Map();
  for (const p of posicoes) {
    const k = chaveDoGrupoDaPosicao(p);
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(p);
  }
  const resultado = new Map();
  for (const [k, membros] of grupos) {
    /** dia → [{membro, delta}] e observações ordenadas por membro */
    const deltasPorDia = new Map();
    const obsPorMembro = new Map();
    /** dia → último evento (pela ordem) que tocou o grupo */
    const ultimoEv = new Map();
    const marcarEv = (d, evId) => {
      const atual = ultimoEv.get(d);
      if (atual) {
        const [ra, ia] = ordemEv(atual);
        const [rb, ib] = ordemEv(evId);
        if (!(rb > ra || (rb === ra && ib > ia))) return;
      }
      ultimoEv.set(d, evId);
    };
    for (const p of membros) {
      const todas = partidasPorPos.get(p.id) ?? [];
      for (const x of todas) {
        if (!x.ativa) continue;
        const d = diaDoBanco(x.data_operacional);
        if (!deltasPorDia.has(d)) deltasPorDia.set(d, []);
        deltasPorDia.get(d).push([p.id, x.delta]);
        marcarEv(d, x.evento_id);
      }
      const linhas = pesosPorPos.get(p.id) ?? [];
      /** @type {Array<{dia: string, reg: number, ev: string, criado: number, id: string, peso: number|null, evento_id: string}>} */
      const obs = linhas.filter((w) => w.ativa).map((w) => {
        const [reg, ev] = ordemEv(w.evento_id);
        return { dia: diaDoBanco(w.data_operacional), reg: Number(reg), ev: String(ev), criado: ms(w.createdAt), id: String(w.id), peso: pesoNum(w.peso_medio_kg), evento_id: w.evento_id };
      });
      if (!linhas.length && pesoNum(p.peso_medio_kg) !== null && todas.length) {
        const primeira = [...todas].sort((a, b) => cmpTexto(diaDoBanco(a.data_operacional), diaDoBanco(b.data_operacional)) || ms(a.createdAt) - ms(b.createdAt) || cmpTexto(String(a.id), String(b.id)))[0];
        const [reg, ev] = ordemEv(primeira.evento_id);
        obs.push({ dia: diaDoBanco(primeira.data_operacional), reg: Number(reg), ev: String(ev), criado: -1, id: '', peso: pesoNum(p.peso_medio_kg), evento_id: primeira.evento_id });
      }
      obs.sort((a, b) => cmpTexto(a.dia, b.dia) || a.reg - b.reg || cmpTexto(a.ev, b.ev) || a.criado - b.criado || cmpTexto(a.id, b.id));
      for (const o of obs) marcarEv(o.dia, o.evento_id);
      obsPorMembro.set(p.id, obs);
    }
    const dias = [...ultimoEv.keys()].sort();
    const saldo = new Map(membros.map((p) => [p.id, 0]));
    const peso = new Map();
    const cursor = new Map(membros.map((p) => [p.id, 0]));
    const serie = [];
    for (const d of dias) {
      for (const [id, delta] of deltasPorDia.get(d) ?? []) saldo.set(id, saldo.get(id) + delta);
      for (const p of membros) {
        const obs = obsPorMembro.get(p.id);
        let i = cursor.get(p.id);
        while (i < obs.length && obs[i].dia <= d) {
          peso.set(p.id, obs[i].peso);
          i += 1;
        }
        cursor.set(p.id, i);
      }
      const pares = membros.map((p) => [saldo.get(p.id), peso.has(p.id) ? peso.get(p.id) : null]);
      const total = pares.reduce((t, [q]) => t + q, 0);
      serie.push({ dia: d, total, peso: combinarPesos(pares), evento_id: ultimoEv.get(d) });
    }
    resultado.set(k, serie);
  }
  return resultado;
};

// ─── Reconstrução ──────────────────────────────────────────────────────────

/**
 * @param {Instantaneo} instantaneo
 * @returns {Reconstrucao}
 */
export const reconstruir = (instantaneo) => {
  const { posicoes = [], eventos = [], partidas = [], pesos = [], lotes = [], pontes = [], tarefas = [], origensPosteriores = [] } = instantaneo ?? {};
  /** partida do modelo novo (desfeita por uma volta) → a origem que ela tinha */
  const origemPosterior = new Map(origensPosteriores.map((r) => [r.partida_id, r.origem_id]));
  /** @type {Array<Record<string, unknown>>} */
  const diferencas = [];
  /** @type {Array<Record<string, unknown>>} */
  const avisos = [];
  const lotePorId = new Map(lotes.map((l) => [l.id, l]));
  const pontePorId = new Map(pontes.map((m) => [m.id, m]));
  const posPorId = new Map(posicoes.map((p) => [p.id, p]));
  const antigas = posicoes.filter((p) => !ehPosicaoDoGrupo(p)).sort((a, b) => cmpTexto(a.id, b.id));
  const antigasIds = new Set(antigas.map((p) => p.id));

  // Grupo já existente (uma volta anterior deixa o grupo vazio): só pode ser reaproveitado sem nada ativo.
  for (const p of posicoes) {
    if (!ehPosicaoDoGrupo(p)) continue;
    const ativa = partidas.some((x) => x.posicao_id === p.id) || pesos.some((w) => w.posicao_id === p.id && w.ativa);
    if (ativa) diferencas.push({ tipo: 'MIGRACAO_GRUPO_EXISTENTE_COM_DADOS', posicao_id: p.id, area_id: p.area_id });
  }

  // 1. Marcador antigo e origem nova de cada posição antiga.
  const marcador = new Map();
  /** origem fixa (id em Lote) do marcador; 'NASC' = nascimento (uma origem por evento); null = sem cadastro */
  const origemFixa = new Map();
  for (const p of antigas) {
    const m = origemDaPosicao(p);
    marcador.set(p.id, m);
    let o = null;
    if (m === 'nascimento') o = 'NASC';
    else if (typeof m === 'string' && m.startsWith('nascimento-legado:')) o = m.slice('nascimento-legado:'.length);
    else if (typeof m === 'string' && m.startsWith('legado:')) o = m.slice('legado:'.length);
    else if (typeof m === 'string' && m) o = m;
    if (o && o !== 'NASC' && !lotePorId.has(o)) {
      diferencas.push({ tipo: 'MIGRACAO_ORIGEM_SEM_CADASTRO', posicao_id: p.id, area_id: p.area_id, origem_antiga: m });
      o = null;
    }
    if (!o) diferencas.push({ tipo: 'MIGRACAO_ORIGEM_DESCONHECIDA', posicao_id: p.id, area_id: p.area_id, origem_antiga: m ?? null });
    origemFixa.set(p.id, o);
  }

  // 2. Grupos.
  const chaveGrupo = new Map(antigas.map((p) => [p.id, chaveDoGrupo(p)]));
  /** @type {Map<string, {chave: string, area_id: string, molde: Record<string, unknown>, posicoes_antigas: string[]}>} */
  const grupos = new Map();
  for (const p of antigas) {
    const k = chaveDeArea(p.area_id, chaveGrupo.get(p.id));
    if (!grupos.has(k)) {
      grupos.set(k, {
        chave: chaveGrupo.get(p.id),
        area_id: p.area_id,
        molde: { categoria: p.categoria ?? null, sexo: p.sexo ?? null, categoria_manejo_id: p.categoria_manejo_id ?? null, categoria_manejo_nome: p.categoria_manejo_nome ?? null, identificador_nome: null, identificador_sigla: null, identificador_cor: null, identificador_desde: null },
        posicoes_antigas: [],
      });
    }
    const g = grupos.get(k);
    g.posicoes_antigas.push(p.id);
    if (!g.molde.categoria_manejo_nome && p.categoria_manejo_nome) g.molde.categoria_manejo_nome = p.categoria_manejo_nome;
    if (identificadorNormalizado(p) && !g.molde.identificador_nome && !g.molde.identificador_sigla) {
      g.molde.identificador_nome = p.identificador_nome ?? null;
      g.molde.identificador_sigla = p.identificador_sigla ?? null;
      g.molde.identificador_cor = p.identificador_cor ?? null;
    }
  }
  // identificador_desde = primeiro dia com partida no grupo.
  const primeiroDia = new Map();
  for (const x of partidas) {
    if (!antigasIds.has(x.posicao_id)) continue;
    const k = chaveDeArea(posPorId.get(x.posicao_id).area_id, chaveGrupo.get(x.posicao_id));
    const d = diaDoBanco(x.data_operacional);
    if (!primeiroDia.has(k) || d < primeiroDia.get(k)) primeiroDia.set(k, d);
  }
  for (const [k, g] of grupos) if (identificadorNormalizado(g.molde)) g.molde.identificador_desde = primeiroDia.get(k) ?? null;

  // 3. Linha do tempo das origens.
  const evPorId = new Map(eventos.map((e) => [e.id, e]));
  const partidasPorEv = new Map();
  for (const x of partidas) {
    if (!antigasIds.has(x.posicao_id)) continue;
    if (!evPorId.has(x.evento_id)) {
      diferencas.push({ tipo: 'MIGRACAO_PARTIDA_SEM_EVENTO', partida_id: x.id, posicao_id: x.posicao_id });
      continue;
    }
    if (!partidasPorEv.has(x.evento_id)) partidasPorEv.set(x.evento_id, []);
    partidasPorEv.get(x.evento_id).push(x);
  }
  for (const lista of partidasPorEv.values()) lista.sort((a, b) => cmpTexto(a.id, b.id));

  /** Dados de desempate de uma origem (id em Lote ou chave provisória de nascimento). */
  const infoNasc = new Map();
  const infoOrigem = (o) => {
    const l = lotePorId.get(o);
    if (l) return { data_entrada: l.data_entrada ? diaDoBanco(l.data_entrada) : null, numero_entrada: l.numero_lote ?? null };
    return infoNasc.get(o) ?? { data_entrada: null, numero_entrada: null };
  };
  const ordenarOrigens = (ids) => [...ids].sort((a, b) => compararOrigens({ origem_id: a, ...infoOrigem(a) }, { origem_id: b, ...infoOrigem(b) }));

  /** @type {Map<string, Map<string, number>>} composição (origem → cabeças) de cada posição antiga */
  const comp = new Map(antigas.map((p) => [p.id, new Map()]));
  const totalDe = (m) => [...m.values()].reduce((t, q) => t + q, 0);
  const somarEm = (m, o, q) => {
    const v = (m.get(o) ?? 0) + q;
    if (v === 0) m.delete(o);
    else m.set(o, v);
  };

  /** origensNascimento por chave provisória */
  const nascimentos = new Map();
  /** Origem das cabeças que entram sem fonte numa posição, neste evento. */
  const origemSemFonte = (ev, posId, q) => {
    const fixa = origemFixa.get(posId);
    if (fixa !== 'NASC') return fixa;
    if (ev.tipo !== 'NASCIMENTO') {
      diferencas.push({ tipo: 'MIGRACAO_ORIGEM_DESCONHECIDA', evento_id: ev.id, posicao_id: posId, motivo: 'entrada sem fonte numa posição de nascimento fora de um nascimento' });
      return null;
    }
    const chave = chaveOrigemNascimento(ev.id, posId);
    const p = posPorId.get(posId);
    if (!nascimentos.has(chave)) {
      nascimentos.set(chave, {
        chave, evento_id: ev.id, posicao_antiga_id: posId, area_id: p.area_id, dia: diaDoBanco(ev.data_operacional), quantidade: 0,
        categoria: p.categoria ?? null, sexo: p.sexo ?? null, categoria_manejo_id: p.categoria_manejo_id ?? null, categoria_manejo_nome: p.categoria_manejo_nome ?? null,
      });
      infoNasc.set(chave, { data_entrada: diaDoBanco(ev.data_operacional), numero_entrada: null });
    }
    nascimentos.get(chave).quantidade += q;
    return chave;
  };

  /**
   * Tira `q` cabeças de uma composição pelo proporcional. `forcar`: o que faltar sai da origem do marcador (ou da
   * maior origem; ou da primeira já vista) — o saldo dela fica negativo e a conferência acusa.
   */
  const tirar = (m, q, posId, forcar) => {
    const lista = [...m.entries()].filter(([, s]) => s > 0).map(([origem_id, saldo]) => ({ origem_id, saldo, ...infoOrigem(origem_id) }));
    const disponivel = lista.reduce((t, o) => t + o.saldo, 0);
    const resultado = new Map();
    const daqui = Math.min(q, disponivel);
    if (daqui > 0) for (const parte of repartirProporcional(lista, daqui)) if (parte.quantidade > 0) resultado.set(parte.origem_id, parte.quantidade);
    if (q > disponivel) {
      if (!forcar) return null;
      const fixa = origemFixa.get(posId);
      const reserva = (fixa && fixa !== 'NASC' ? fixa : null) ?? ordenarOrigens([...m.keys()])[0] ?? null;
      if (!reserva) return undefined;
      resultado.set(reserva, (resultado.get(reserva) ?? 0) + (q - disponivel));
    }
    return resultado;
  };

  /**
   * Pares (fonte → destino, q) do fato, pelos dados do próprio fato; `null` quando não dá para parear.
   * @returns {Array<{de: string, para: string|null, q: number}>|null}
   */
  const paresDoFato = (ev, saidas, entradas) => {
    const pares = [];
    if (ev.tipo === 'TRANSFERENCIA') {
      for (const it of Array.isArray(ev.dados?.itens) ? ev.dados.itens : []) pares.push({ de: it.origem_posicao_id, para: it.destino_posicao_id, q: Number(it.quantidade) });
    } else if (ev.tipo === 'MUDANCA_CATEGORIA') {
      const ponte = ev.movimentacao_id ? pontePorId.get(ev.movimentacao_id) : null;
      for (const l of Array.isArray(ponte?.dados?.linhas) ? ponte.dados.linhas : []) {
        for (const pt of Array.isArray(l?.partes) ? l.partes : []) pares.push({ de: pt.de_posicao_id, para: pt.para_posicao_id, q: Number(pt.quantidade) });
      }
    } else if (ev.tipo === 'JUNCAO') {
      const principal = ev.dados?.principal_posicao_id;
      for (const o of Array.isArray(ev.dados?.origem_posicao_ids) ? ev.dados.origem_posicao_ids : []) if (saidas.has(o)) pares.push({ de: o, para: principal, q: saidas.get(o) });
    } else {
      for (const [de, q] of saidas) pares.push({ de, para: null, q });
    }
    // Confere com as partidas do conjunto (ativas ou inativas).
    const porDe = new Map();
    const porPara = new Map();
    for (const pr of pares) {
      if (!Number.isInteger(pr.q) || pr.q <= 0) return null;
      porDe.set(pr.de, (porDe.get(pr.de) ?? 0) + pr.q);
      if (pr.para) porPara.set(pr.para, (porPara.get(pr.para) ?? 0) + pr.q);
    }
    if (porDe.size !== saidas.size || [...saidas].some(([k, q]) => porDe.get(k) !== q)) return null;
    for (const [k, q] of porPara) if ((entradas.get(k) ?? 0) < q) return null;
    return pares;
  };

  /** partida_id → partes [{origem, delta}] */
  const partesPorPartida = new Map();

  /**
   * A chave da composição que representa a origem `o` (id em `Lote`) numa posição: o próprio id; para uma origem
   * NASCIMENTO criada por uma migração anterior, a chave provisória do mesmo evento (`nasc:<evento>:…`) que a
   * posição tem (única). `null` = a posição não tem a origem.
   */
  const chaveNaComposicao = (m, o) => {
    if ((m.get(o) ?? 0) > 0) return o;
    const evNasc = lotePorId.get(o)?.nascimento_evento_id;
    if (!evNasc) return null;
    const candidatas = [...m.keys()].filter((k) => k.startsWith(`${PREFIXO_ORIGEM_NASCIMENTO}${evNasc}:`) && m.get(k) > 0);
    return candidatas.length === 1 ? candidatas[0] : null;
  };

  /** O fato é do modelo novo e TODAS as suas partidas têm a origem gravada pela volta. */
  const ehDoModeloNovo = (ev, conjunto) => ev.dados?.modelo === 'pasto_categoria' && conjunto.length > 0 && conjunto.every((x) => origemPosterior.has(x.id));

  /**
   * Reparte um fato do modelo novo pela origem de cada partida (independe dos ids de grupo do JSON): a saída tira da
   * posição antiga exatamente a origem que tinha (o que faltar, pelo proporcional — aviso `MIGRACAO_ORIGEM_POSTERIOR`);
   * a chegada recebe, na ordem de desempate, o que saiu da MESMA origem neste fato; sem fonte (entrada, nascimento),
   * a origem do marcador ou do nascimento, como no caminho comum.
   */
  const reparteModeloNovo = (ev, conjunto, { ativo, forcar }) => {
    const trabalho = new Map();
    const compDe = (id) => {
      if (!trabalho.has(id)) trabalho.set(id, ativo ? comp.get(id) : new Map(comp.get(id)));
      return trabalho.get(id);
    };
    if (!forcar && ativo) {
      const saidas = new Map();
      for (const x of conjunto) if (x.delta < 0) saidas.set(x.posicao_id, (saidas.get(x.posicao_id) ?? 0) - x.delta);
      for (const [id, q] of saidas) if (totalDe(comp.get(id)) < q) return false;
    }
    const ordenadas = [...conjunto].sort((a, b) => (a.delta < 0 ? 0 : 1) - (b.delta < 0 ? 0 : 1) || cmpTexto(a.id, b.id));
    /** origem gravada → (chave da composição → cabeças que saíram) */
    const saiuPorOrigem = new Map();
    for (const x of ordenadas) {
      const o = origemPosterior.get(x.id);
      const m = compDe(x.posicao_id);
      const q = Math.abs(x.delta);
      const partes = new Map();
      if (x.delta < 0) {
        const k = chaveNaComposicao(m, o);
        const exata = k ? Math.min(q, m.get(k)) : 0;
        if (exata > 0) {
          partes.set(k, exata);
          somarEm(m, k, -exata);
        }
        if (q > exata) {
          if (ativo) avisos.push({ tipo: 'MIGRACAO_ORIGEM_POSTERIOR', evento_id: ev.id, partida_id: x.id, posicao_id: x.posicao_id, origem_id: o, quantidade: q - exata });
          let resto = tirar(m, q - exata, x.posicao_id, true);
          if (!resto) {
            diferencas.push({ tipo: 'MIGRACAO_SEM_ORIGEM', evento_id: ev.id, posicao_id: x.posicao_id, quantidade: q - exata });
            resto = new Map([['?', q - exata]]);
          }
          if (ativo && totalDe(m) < q - exata) {
            diferencas.push({ tipo: 'MIGRACAO_ORDEM_DO_DIA', evento_id: ev.id, evento_tipo: ev.tipo, data: diaDoBanco(ev.data_operacional), posicao_id: x.posicao_id, area_id: posPorId.get(x.posicao_id)?.area_id ?? null, disponivel: totalDe(m), pedido: q - exata });
          }
          for (const [c, v] of resto) {
            partes.set(c, (partes.get(c) ?? 0) + v);
            somarEm(m, c, -v);
          }
        }
        if (!saiuPorOrigem.has(o)) saiuPorOrigem.set(o, new Map());
        for (const [c, v] of partes) somarEm(saiuPorOrigem.get(o), c, v);
      } else if (x.delta > 0) {
        const pool = saiuPorOrigem.get(o);
        let falta = q;
        for (const c of pool ? ordenarOrigens([...pool.keys()]) : []) {
          if (falta <= 0) break;
          const v = Math.min(falta, pool.get(c));
          if (v <= 0) continue;
          partes.set(c, (partes.get(c) ?? 0) + v);
          somarEm(pool, c, -v);
          falta -= v;
        }
        if (falta > 0) {
          if (!TIPOS_SEM_FONTE.has(ev.tipo) && ativo) avisos.push({ tipo: 'MIGRACAO_ENTRADA_SEM_FONTE', evento_id: ev.id, evento_tipo: ev.tipo, posicao_id: x.posicao_id, quantidade: falta });
          const c = origemSemFonte(ev, x.posicao_id, falta) ?? '?';
          partes.set(c, (partes.get(c) ?? 0) + falta);
        }
        for (const [c, v] of partes) somarEm(m, c, v);
      }
      partesPorPartida.set(x.id, ordenarOrigens([...partes.keys()]).map((c) => ({ origem_id: c, delta: x.delta < 0 ? -partes.get(c) : partes.get(c) })));
    }
    return true;
  };

  /**
   * Reparte o conjunto de partidas (ativas OU inativas) de um fato. Ativas mexem na composição; inativas são
   * calculadas sobre uma cópia. Devolve false quando falta saldo (e não é `forcar`).
   */
  const reparteConjunto = (ev, conjunto, { ativo, forcar }) => {
    if (!conjunto.length) return true;
    if (ehDoModeloNovo(ev, conjunto)) return reparteModeloNovo(ev, conjunto, { ativo, forcar });
    const saidas = new Map();
    const entradas = new Map();
    for (const x of conjunto) {
      if (x.delta < 0) saidas.set(x.posicao_id, (saidas.get(x.posicao_id) ?? 0) - x.delta);
      else if (x.delta > 0) entradas.set(x.posicao_id, (entradas.get(x.posicao_id) ?? 0) + x.delta);
    }
    // Composição de trabalho: a real (ativo) ou uma cópia (inativo, "como se" valesse).
    const trabalho = new Map();
    const compDe = (id) => {
      if (!trabalho.has(id)) trabalho.set(id, ativo ? comp.get(id) : new Map(comp.get(id)));
      return trabalho.get(id);
    };
    if (!forcar && ativo) {
      for (const [id, q] of saidas) if (totalDe(comp.get(id)) < q) return false;
    }
    let pares = saidas.size ? paresDoFato(ev, saidas, entradas) : [];
    if (pares === null) {
      if (ativo) diferencas.push({ tipo: 'MIGRACAO_PAREAMENTO', evento_id: ev.id, evento_tipo: ev.tipo, data: diaDoBanco(ev.data_operacional) });
      else avisos.push({ tipo: 'MIGRACAO_PAREAMENTO_CANCELADO', evento_id: ev.id, evento_tipo: ev.tipo });
      const destinos = [...entradas.keys()];
      const totalSai = [...saidas.values()].reduce((t, q) => t + q, 0);
      const totalEntra = [...entradas.values()].reduce((t, q) => t + q, 0);
      pares = [...saidas].map(([de, q]) => ({ de, para: destinos.length === 1 && totalSai === totalEntra ? destinos[0] : null, q }));
    }
    const poolSaida = new Map();
    const poolEntrada = new Map();
    const juntar = (pool, id, partes) => {
      if (!pool.has(id)) pool.set(id, new Map());
      for (const [o, q] of partes) somarEm(pool.get(id), o, q);
    };
    for (const pr of pares) {
      const m = compDe(pr.de);
      let partes = tirar(m, pr.q, pr.de, forcar || !ativo);
      if (partes === undefined) {
        diferencas.push({ tipo: 'MIGRACAO_SEM_ORIGEM', evento_id: ev.id, posicao_id: pr.de, quantidade: pr.q });
        partes = new Map([['?', pr.q]]);
      }
      if (partes === null) return false;
      if (ativo && forcar && totalDe(m) < pr.q) {
        diferencas.push({ tipo: 'MIGRACAO_ORDEM_DO_DIA', evento_id: ev.id, evento_tipo: ev.tipo, data: diaDoBanco(ev.data_operacional), posicao_id: pr.de, area_id: posPorId.get(pr.de)?.area_id ?? null, disponivel: totalDe(m), pedido: pr.q });
      }
      for (const [o, q] of partes) somarEm(m, o, -q);
      juntar(poolSaida, pr.de, partes);
      if (pr.para) juntar(poolEntrada, pr.para, partes);
    }
    // Entradas sem fonte (ou o que sobrar além do pareado).
    for (const [id, q] of entradas) {
      const pareado = poolEntrada.has(id) ? totalDe(poolEntrada.get(id)) : 0;
      const resto = q - pareado;
      if (resto > 0) {
        if (!TIPOS_SEM_FONTE.has(ev.tipo) && ativo) avisos.push({ tipo: 'MIGRACAO_ENTRADA_SEM_FONTE', evento_id: ev.id, evento_tipo: ev.tipo, posicao_id: id, quantidade: resto });
        const o = origemSemFonte(ev, id, resto) ?? '?';
        juntar(poolEntrada, id, new Map([[o, resto]]));
      }
    }
    for (const [id, pool] of poolEntrada) {
      const m = compDe(id);
      for (const [o, q] of pool) somarEm(m, o, q);
    }
    // Partes de cada partida: tira dos pools na ordem de desempate das origens.
    const restante = (pool) => ordenarOrigens([...pool.keys()]).map((o) => [o, pool.get(o)]);
    for (const x of conjunto) {
      const pool = x.delta < 0 ? poolSaida.get(x.posicao_id) : poolEntrada.get(x.posicao_id);
      let falta = Math.abs(x.delta);
      const partes = [];
      for (const [o, disp] of pool ? restante(pool) : []) {
        if (falta <= 0) break;
        const q = Math.min(falta, disp);
        if (q <= 0) continue;
        partes.push({ origem_id: o, delta: x.delta < 0 ? -q : q });
        somarEm(pool, o, -q);
        falta -= q;
      }
      if (falta > 0) {
        diferencas.push({ tipo: 'MIGRACAO_PARTIDA_SEM_PARTE', partida_id: x.id, evento_id: ev.id, faltam: falta });
        partes.push({ origem_id: '?', delta: x.delta < 0 ? -falta : falta });
      }
      partesPorPartida.set(x.id, partes);
    }
    return true;
  };

  const eventosOrdenados = [...eventos].filter((e) => partidasPorEv.has(e.id)).sort(compararEventos);
  const porDia = new Map();
  for (const ev of eventosOrdenados) {
    const d = diaDoBanco(ev.data_operacional);
    if (!porDia.has(d)) porDia.set(d, []);
    porDia.get(d).push(ev);
  }
  for (const d of [...porDia.keys()].sort()) {
    let pendentes = porDia.get(d);
    while (pendentes.length) {
      const adiados = [];
      for (const ev of pendentes) {
        const ativas = partidasPorEv.get(ev.id).filter((x) => x.ativa);
        if (!reparteConjunto(ev, ativas, { ativo: true, forcar: false })) adiados.push(ev);
        else reparteConjunto(ev, partidasPorEv.get(ev.id).filter((x) => !x.ativa), { ativo: false, forcar: false });
      }
      if (adiados.length === pendentes.length) {
        // Sem progresso: força na ordem (a diferença MIGRACAO_ORDEM_DO_DIA fica no relatório).
        for (const ev of adiados) {
          reparteConjunto(ev, partidasPorEv.get(ev.id).filter((x) => x.ativa), { ativo: true, forcar: true });
          reparteConjunto(ev, partidasPorEv.get(ev.id).filter((x) => !x.ativa), { ativo: false, forcar: false });
        }
        break;
      }
      pendentes = adiados;
    }
  }
  for (const [id, m] of comp) {
    for (const [o, q] of m) if (q < 0) diferencas.push({ tipo: 'MIGRACAO_ORIGEM_NEGATIVA', posicao_id: id, origem_id: o, saldo: q });
  }

  // 4. Partes por partida (na ordem do id da partida).
  const partes = [];
  for (const x of [...partidas].filter((y) => antigasIds.has(y.posicao_id)).sort((a, b) => cmpTexto(a.id, b.id))) {
    const lista = partesPorPartida.get(x.id);
    if (!lista) continue;
    const p = posPorId.get(x.posicao_id);
    for (const pt of lista) partes.push({ partida_id: x.id, posicao_antiga_id: x.posicao_id, chave_grupo: chaveGrupo.get(x.posicao_id), area_id: p.area_id, origem_id: pt.origem_id, delta: pt.delta });
  }

  // 5. Pesos por grupo: em todo dia em que muda o saldo ou o peso; grava só quando muda.
  const seriesAntigas = seriesDePesoPorGrupo({ posicoes: antigas, partidas: partidas.filter((x) => antigasIds.has(x.posicao_id)), pesos: pesos.filter((w) => antigasIds.has(w.posicao_id)), eventos });
  const pesosNovos = [];
  for (const [k, serie] of [...seriesAntigas.entries()].sort(([a], [b]) => cmpTexto(a, b))) {
    const g = grupos.get(k);
    let ultimo;
    for (const s of serie) {
      if (s.total <= 0) continue;
      const muda = ultimo === undefined ? s.peso !== null : !mesmoPeso(s.peso, ultimo);
      if (!muda) continue;
      pesosNovos.push({ chave_grupo: g.chave, area_id: g.area_id, evento_id: s.evento_id, dia: s.dia, peso_medio_kg: s.peso });
      ultimo = s.peso;
    }
  }

  // 6. Rastreio: posições migradas, pesos antigos ativos (desativados) e tarefas.
  const posicoesMigradas = antigas.map((p) => {
    const fixa = origemFixa.get(p.id);
    const m = marcador.get(p.id);
    return { posicao_antiga_id: p.id, chave_grupo: chaveGrupo.get(p.id), area_id: p.area_id, origem_antiga: typeof m === 'string' ? m : '', origem_id: fixa && fixa !== 'NASC' ? fixa : null };
  });
  const pesosDesativados = pesos.filter((w) => w.ativa && antigasIds.has(w.posicao_id)).sort((a, b) => cmpTexto(a.id, b.id)).map((w) => ({ peso_id: w.id, posicao_antiga_id: w.posicao_id }));
  const tarefasNovas = tarefas.filter((t) => antigasIds.has(t.posicao_id)).sort((a, b) => cmpTexto(a.id, b.id)).map((t) => ({ tarefa_id: t.id, posicao_antiga_id: t.posicao_id, chave_grupo: chaveGrupo.get(t.posicao_id), area_id: posPorId.get(t.posicao_id).area_id }));

  return {
    grupos: [...grupos.entries()].sort(([a], [b]) => cmpTexto(a, b)).map(([, g]) => g),
    origensNascimento: [...nascimentos.values()].sort((a, b) => cmpTexto(a.chave, b.chave)),
    posicoesMigradas,
    partes,
    pesos: pesosNovos,
    pesosDesativados,
    tarefas: tarefasNovas,
    diferencas,
    avisos,
  };
};

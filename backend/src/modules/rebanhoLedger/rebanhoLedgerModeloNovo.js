/**
 * Rebanho por pasto × categoria, etapa 3A (D-PROD-400) — SIMULAÇÃO, ATIVAÇÃO e SITUAÇÃO do modelo novo por fazenda.
 *
 * Desenho: docs/engineering/REBANHO-ETAPA3A-DESENHO.md, seções 3 e 4. Rotas em `rebanhoLedgerRoutes.js`.
 *
 *  - `simularModeloNovo`  POST /rebanho/modelo-novo/simulacao — admin do tenant (relido na transação). Roda a MESMA
 *                         rotina da ativação (`migrarNaTransacao`, gravando tudo) e termina numa exceção que força o
 *                         ROLLBACK: nada fica. Sempre liberada (não passa pela trava).
 *  - `ativarModeloNovo`   POST /rebanho/modelo-novo/ativacao — admin; idempotente por `operation_id`; só com a trava
 *                         REBANHO_MODELO_NOVO_ATIVACAO=on (senão 409 REBANHO_MODELO_NOVO_DESLIGADO); grava só com a
 *                         assinatura da simulação conferida e zero diferenças.
 *  - `situacaoModeloNovo` GET /rebanho/modelo-novo/situacao — admin; o modelo da fazenda e as migrações.
 *
 * O núcleo `migrarNaTransacao` é do pacote WP-C (com `rebanhoLedgerMigracaoCalculo.reconstruir` e
 * `rebanhoLedgerConferencia.conferir`); as cascas (transação, tempo, admin, trava, idempotência) já ficam aqui.
 */

import { createHash, randomUUID } from 'node:crypto';

import { ativacaoModeloNovoLigada } from '../../config/env.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { exigirAdminTenant } from '../../shared/auth/exigirAdminTenant.js';
import { AppError } from '../../shared/errors/AppError.js';
import { executarComIdempotencia, fingerprintDePayload } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { ativacaoDaEmpresa, comoData, invalido, origemDaPosicao, recusa, reprojetar, texto, travarAreas } from './rebanhoLedgerNucleo.js';
import { MODELO_PASTO_CATEGORIA, ehPastoCategoria, ehPosicaoDoGrupo, identificadorNormalizado, modeloDaAtivacao, nomeDoGrupo } from './rebanhoLedgerGrupo.js';
import { chaveDeArea, reconstruir } from './rebanhoLedgerMigracaoCalculo.js';
import { LIMITE_DIFERENCAS, conferir } from './rebanhoLedgerConferencia.js';
import { criarOrigemNascimento } from './rebanhoLedgerOrigemNascimento.js';
// Ciclo de import inofensivo (a volta usa só `OPCOES_TRANSACAO_MODELO_NOVO`, e só na hora da chamada).
import { TIPO_ITEM_POSTERIOR, marcadorDaOrigem } from './rebanhoLedgerVolta.js';

export const TIPO_OPERACAO_ATIVACAO_MODELO_NOVO = 'rebanho_modelo_novo_ativacao';

/**
 * Transação interativa da migração (Vercel `maxDuration` 60 s): leitura em poucas consultas, conta em memória,
 * escrita em massa.
 */
export const OPCOES_TRANSACAO_MODELO_NOVO = Object.freeze({ timeout: 50_000, maxWait: 5_000 });

/**
 * @typedef {{
 *   pode_ativar: boolean,
 *   assinatura: string,
 *   totais: Record<string, unknown>,
 *   resumo: Record<string, unknown>,
 *   diferencas: Array<Record<string, unknown>>,
 *   avisos: Array<Record<string, unknown>>,
 *   migracao_id?: string|null,
 *   conferencia?: Record<string, unknown>,
 *   por_origem?: Array<{origem_id: string|null, rotulo: string|null, numero: string|null, nascimento: boolean, cabecas: number}>
 * }} RelatorioDaMigracao
 */

/**
 * NÚCLEO da migração de UMA fazenda, na transação do chamador (pacote WP-C):
 *  1. trava `Empresa FOR UPDATE` → áreas → posições (ordem de id); exige o ledger ativo (409 REBANHO_LEDGER_INATIVO)
 *     e o modelo NULL/`por_origem` (409 REBANHO_MODELO_NOVO_JA_ATIVO);
 *  2. lê o instantâneo e chama `reconstruir` (puro);
 *  3. grava (origens NASCIMENTO, `RebanhoMigracaoModelo`, grupos, `RebanhoPosicaoMigrada`, partidas reapontadas ou
 *     divididas, pesos, tarefas, com os `RebanhoMigracaoItem`), `reprojetar`, `modelo = 'pasto_categoria'`;
 *  4. `conferir` na mesma transação; relatório e assinatura.
 * `modo: 'simulacao'` devolve o relatório (quem chama desfaz a transação). `modo: 'ativacao'` exige
 * `assinaturaSimulacao` igual à recalculada (409 REBANHO_MODELO_NOVO_SIMULACAO_DESATUALIZADA) e zero diferenças
 * (409 REBANHO_MIGRACAO_DIVERGENTE, com o relatório em details), grava `modelo_ativado_em/_por_usuario_id` e devolve
 * `migracao_id` e `conferencia`.
 * @param {import('@prisma/client').Prisma.TransactionClient | any} tx
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{ empresaId: string, modo: 'simulacao'|'ativacao', operationKey: string|null, assinaturaSimulacao: string|null }} p
 * @returns {Promise<RelatorioDaMigracao>}
 */
export const migrarNaTransacao = async (tx, contexto, p) => {
  const auth = exigirAuthContext(contexto?.auth);
  const { clienteId } = auth;
  const { empresaId, modo } = p;

  // 1. Travas (Empresa → áreas → posições) e exigências.
  const [empresa] = /** @type {Array<{id: string}>} */ (await tx.$queryRaw`SELECT id FROM "Empresa" WHERE cliente_id = ${clienteId} AND id = ${empresaId} FOR UPDATE`);
  if (!empresa) throw new AppError('EMPRESA_NOT_FOUND', 'empresa não encontrada');
  const ativacao = await ativacaoDaEmpresa(tx, clienteId, empresaId);
  if (!ativacao) throw recusa('REBANHO_LEDGER_INATIVO', 'o ledger de posições não está ativo nesta empresa; nada foi gravado', { empresa_id: empresaId });
  if (ehPastoCategoria(ativacao)) throw recusa('REBANHO_MODELO_NOVO_JA_ATIVO', 'a fazenda já usa o modelo pasto × categoria; nada foi gravado', { empresa_id: empresaId });
  const areas = await tx.areaPastagem.findMany({ where: { cliente_id: clienteId, empresa_id: empresaId }, select: { id: true, nome: true }, orderBy: { id: 'asc' } });
  await travarAreas(tx, clienteId, empresaId, areas.map((a) => a.id));
  await tx.$queryRaw`SELECT id FROM "PosicaoRebanho" WHERE cliente_id = ${clienteId} AND empresa_id = ${empresaId} ORDER BY id FOR UPDATE`;

  // 2. Instantâneo (poucas consultas) e cálculo puro.
  const instantaneo = await lerInstantaneo(tx, clienteId, empresaId, areas);
  const rec = reconstruir(instantaneo);
  const assinatura = assinaturaDaMigracao(instantaneo, rec);
  if (modo === 'ativacao' && p.assinaturaSimulacao !== assinatura) {
    throw recusa('REBANHO_MODELO_NOVO_SIMULACAO_DESATUALIZADA', 'o rebanho mudou desde a simulação (a assinatura não confere); simule de novo antes de ativar; nada foi gravado', {
      empresa_id: empresaId, assinatura_simulacao: p.assinaturaSimulacao ?? null, assinatura_atual: assinatura,
    });
  }

  // 3. Gravação.
  const gravado = await gravarMigracao(tx, contexto, { clienteId, empresaId, areas, instantaneo, rec, assinatura, operationKey: p.operationKey ?? `simulacao:${empresaId}` });
  await tx.rebanhoLedgerAtivacao.update({
    where: { cliente_id_empresa_id: { cliente_id: clienteId, empresa_id: empresaId } },
    data: { modelo: MODELO_PASTO_CATEGORIA, modelo_ativado_em: gravado.agora, modelo_ativado_por_usuario_id: auth.usuarioId ?? null },
  });

  // 4. Conferência na mesma transação.
  const conferencia = await conferir(tx, { clienteId, empresaId, migracaoId: gravado.migracaoId, antes: instantaneo, reconstrucao: rec, sentido: 'migracao' });
  const diferencas = [...conferencia.diferencas];
  if (ganchosMigracao.divergir) diferencas.unshift({ tipo: 'DIVERGENCIA_INJETADA', motivo: 'gancho de teste' });
  const diferencasLimitadas = diferencas.slice(0, LIMITE_DIFERENCAS);
  const resumo = { ...gravado.resumo, dias: conferencia.totais.antes.length, diferencas: diferencas.length };
  const ultimo = (lista) => (lista.length ? lista[lista.length - 1] : null);
  /** @type {RelatorioDaMigracao} */
  const relatorio = {
    pode_ativar: diferencas.length === 0,
    assinatura,
    totais: conferencia.totais,
    resumo,
    diferencas: diferencasLimitadas,
    avisos: conferencia.avisos,
    migracao_id: gravado.migracaoId,
    conferencia: { diferencas: diferencas.length, dias: conferencia.totais.antes.length, total_antes: ultimo(conferencia.totais.antes)?.empresa ?? 0, total_depois: ultimo(conferencia.totais.depois)?.empresa ?? 0 },
  };
  if (modo === 'ativacao' && diferencas.length) {
    throw recusa('REBANHO_MIGRACAO_DIVERGENTE', 'a conferência da migração achou diferença entre o modelo antigo e o novo; nada foi gravado', {
      empresa_id: empresaId, assinatura, resumo, diferencas: diferencasLimitadas, avisos: conferencia.avisos.slice(0, LIMITE_DIFERENCAS),
    });
  }
  await tx.rebanhoMigracaoModelo.update({
    where: { cliente_id_id: { cliente_id: clienteId, id: gravado.migracaoId } },
    data: { relatorio: { resumo, conferencia: relatorio.conferencia, diferencas: diferencasLimitadas, avisos: conferencia.avisos, totais_ultimo_dia: { antes: ultimo(conferencia.totais.antes), depois: ultimo(conferencia.totais.depois) } } },
  });
  if (modo === 'ativacao') {
    await registrarEvento(contexto, { acao: 'create', entidade: 'RebanhoMigracaoModelo', entidadeId: gravado.migracaoId, dadosNovos: { empresa_id: empresaId, modelo: MODELO_PASTO_CATEGORIA, assinatura, resumo } }, tx);
  }
  return relatorio;
};

// ─── Gancho de teste (só NODE_ENV=test): divergência forçada na conferência ─
const ganchosMigracao = { divergir: false };
/** @param {boolean} valor */
export const definirDivergenciaInjetadaMigracao = (valor) => {
  if (process.env.NODE_ENV !== 'test') throw new Error('gancho de teste fora de NODE_ENV=test');
  ganchosMigracao.divergir = valor === true;
};

/** Ordem estável para o JSON canônico (chaves ordenadas). */
const canonico = (v) => {
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return v.map(canonico);
  if (v && typeof v === 'object') {
    if (typeof v.toFixed === 'function' && typeof v.toNumber === 'function') return v.toString();
    return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonico(v[k])]));
  }
  return v;
};
const maxUpdated = (linhas) => linhas.reduce((m, l) => {
  const t = l.updatedAt instanceof Date ? l.updatedAt.toISOString() : l.updatedAt ? String(l.updatedAt) : '';
  return t > m ? t : m;
}, '');

/**
 * Assinatura da migração: sha256 (hex, 64) do cálculo canônico + `max(updatedAt)` e contagens do instantâneo. Não
 * depende de nenhum id gerado na gravação — a simulação e a ativação (sem mudança no meio) dão a mesma.
 */
export const assinaturaDaMigracao = (inst, rec) => {
  const tabelas = { posicoes: inst.posicoes, eventos: inst.eventos, partidas: inst.partidas, pesos: inst.pesos, lotes: inst.lotes, pontes: inst.pontes, tarefas: inst.tarefas };
  const base = {
    versao: 1,
    empresa_id: inst.empresaId,
    contagens: Object.fromEntries(Object.entries(tabelas).map(([k, v]) => [k, v.length])),
    max_updated: Object.fromEntries(Object.entries(tabelas).map(([k, v]) => [k, maxUpdated(v)])),
    tarefas: inst.tarefas.map((t) => [t.id, t.posicao_id]),
    origens_posteriores: (inst.origensPosteriores ?? []).map((r) => [r.partida_id, r.origem_id]),
    calculo: { grupos: rec.grupos, origensNascimento: rec.origensNascimento, posicoesMigradas: rec.posicoesMigradas, partes: rec.partes, pesos: rec.pesos, pesosDesativados: rec.pesosDesativados, tarefas: rec.tarefas, diferencas: rec.diferencas },
  };
  return createHash('sha256').update(JSON.stringify(canonico(base))).digest('hex');
};

/** Lê o instantâneo da fazenda (sob as travas). */
const lerInstantaneo = async (tx, clienteId, empresaId, areas) => {
  const w = { cliente_id: clienteId, empresa_id: empresaId };
  const [posicoes, eventos, partidas, pesos, posteriores] = await Promise.all([
    tx.posicaoRebanho.findMany({ where: w, orderBy: { id: 'asc' } }),
    tx.eventoRebanho.findMany({ where: w, orderBy: { id: 'asc' }, select: { id: true, tipo: true, situacao: true, data_operacional: true, registrado_em: true, movimentacao_id: true, dados: true, updatedAt: true } }),
    tx.partidaRebanho.findMany({ where: w, orderBy: { id: 'asc' } }),
    tx.pesoRebanho.findMany({ where: w, orderBy: { id: 'asc' } }),
    // A origem de cada partida feita no modelo novo e levada por uma volta (a mais recente, se houver mais de uma).
    tx.rebanhoMigracaoItem.findMany({
      where: { ...w, tipo: TIPO_ITEM_POSTERIOR },
      select: { registro_id: true, origem_id: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
  ]);
  const idsPartidas = new Set(partidas.map((x) => x.id));
  const origemPorPartida = new Map();
  for (const i of posteriores) if (i.origem_id && idsPartidas.has(i.registro_id)) origemPorPartida.set(i.registro_id, i.origem_id);
  const origensPosteriores = [...origemPorPartida].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([partida_id, origem_id]) => ({ partida_id, origem_id }));
  const loteIds = new Set(origensPosteriores.map((r) => r.origem_id));
  for (const p of posicoes) {
    if (p.lote_entrada_id) loteIds.add(p.lote_entrada_id);
    const m = origemDaPosicao(p);
    if (typeof m === 'string' && m && m !== 'nascimento') loteIds.add(m.replace(/^nascimento-legado:/, '').replace(/^legado:/, ''));
    for (const l of Array.isArray(p.linhagem) ? p.linhagem : []) if (l?.lote_id) loteIds.add(l.lote_id);
  }
  for (const e of eventos) if (typeof e.dados?.lote_id === 'string') loteIds.add(e.dados.lote_id);
  const movIds = eventos.filter((e) => e.movimentacao_id && e.tipo === 'MUDANCA_CATEGORIA').map((e) => e.movimentacao_id);
  const posIds = posicoes.map((p) => p.id);
  const [lotes, pontes, tarefas] = await Promise.all([
    loteIds.size ? tx.lote.findMany({ where: { cliente_id: clienteId, id: { in: [...loteIds] } }, orderBy: { id: 'asc' } }) : Promise.resolve([]),
    movIds.length ? tx.movimentacaoMapa.findMany({ where: { cliente_id: clienteId, id: { in: movIds } }, select: { id: true, dados: true, updatedAt: true }, orderBy: { id: 'asc' } }) : Promise.resolve([]),
    posIds.length ? tx.lancamentoTarefa.findMany({ where: { cliente_id: clienteId, posicao_id: { in: posIds } }, select: { id: true, posicao_id: true, updatedAt: true }, orderBy: { id: 'asc' } }) : Promise.resolve([]),
  ]);
  return { empresaId, areas, posicoes, eventos, partidas, pesos, lotes, pontes, tarefas, origensPosteriores };
};

const TAMANHO_BLOCO = 2000;
const emBlocos = (lista) => {
  const blocos = [];
  for (let i = 0; i < lista.length; i += TAMANHO_BLOCO) blocos.push(lista.slice(i, i + TAMANHO_BLOCO));
  return blocos;
};
/** Id novo no formato das chaves primárias (texto); só para as partes divididas, que precisam do id antes do INSERT. */
const novoId = () => `m${randomUUID().replace(/-/g, '')}`;

/**
 * Grava a migração calculada: cabeçalho, origens NASCIMENTO, grupos, posições migradas, partidas (reapontadas ou
 * divididas), pesos (antigos desativados, novos criados), tarefas e o rastreio em `RebanhoMigracaoItem`; reprojeta.
 * Nada em `EventoRebanho` nem em documentos JSON.
 */
const gravarMigracao = async (tx, contexto, { clienteId, empresaId, areas, instantaneo, rec, assinatura, operationKey }) => {
  const auth = exigirAuthContext(contexto?.auth);
  const [{ agora }] = /** @type {Array<{agora: Date}>} */ (await tx.$queryRaw`SELECT clock_timestamp() AS agora`);
  const migracao = await tx.rebanhoMigracaoModelo.create({
    data: { cliente_id: clienteId, empresa_id: empresaId, operation_id: operationKey, assinatura, ativada_em: agora, ativada_por_usuario_id: auth.usuarioId ?? null, relatorio: {} },
  });
  const migracaoId = migracao.id;
  /** @type {Array<Record<string, unknown>>} */
  const itens = [];
  const item = (tipo, registroId, extra = {}) => itens.push({ cliente_id: clienteId, empresa_id: empresaId, migracao_id: migracaoId, tipo, registro_id: registroId, ...extra });
  const areaNome = new Map(areas.map((a) => [a.id, a.nome]));

  // Origens NASCIMENTO (uma por evento de nascimento × posição antiga que recebeu os filhotes).
  const origemReal = new Map();
  for (const o of rec.origensNascimento) {
    const lote = await criarOrigemNascimento(tx, contexto, {
      clienteId, empresaId, evento: { id: o.evento_id, data_operacional: comoData(o.dia) }, dia: o.dia, areaId: o.area_id, areaNome: areaNome.get(o.area_id) ?? null,
      quantidade: o.quantidade, categoria: o.categoria, sexo: o.sexo, categoriaManejoId: o.categoria_manejo_id, categoriaManejoNome: o.categoria_manejo_nome,
    });
    origemReal.set(o.chave, lote.id);
    item('origem_nascimento_criada', lote.id, { posicao_antiga_id: o.posicao_antiga_id });
  }
  const origem = (o) => origemReal.get(o) ?? o;

  // Grupos: reaproveita o que já existe (uma volta anterior deixa o grupo vazio); cria o resto de uma vez.
  const grupoId = new Map();
  for (const p of instantaneo.posicoes) if (ehPosicaoDoGrupo(p)) grupoId.set(chaveDeArea(p.area_id, p.chave_identidade), p.id);
  const criar = rec.grupos.filter((g) => !grupoId.has(chaveDeArea(g.area_id, g.chave)));
  for (const bloco of emBlocos(criar)) {
    const criadas = await tx.posicaoRebanho.createManyAndReturn({
      data: bloco.map((g) => {
        const m = /** @type {any} */ (g.molde);
        const ident = identificadorNormalizado(m);
        return {
          cliente_id: clienteId, empresa_id: empresaId, area_id: g.area_id, chave_identidade: g.chave, lote_entrada_id: null, linhagem: [],
          nome: nomeDoGrupo(areaNome.get(g.area_id) ?? null, m), numero_lote: null, categoria: m.categoria ?? null, categoria_manejo_id: m.categoria_manejo_id ?? null,
          categoria_manejo_nome: m.categoria_manejo_nome ?? null, sexo: m.sexo ?? null, peso_medio_kg: null, quantidade_cabecas: 0,
          identificador_nome: ident ? (String(m.identificador_nome ?? '').trim().toUpperCase() || null) : null,
          identificador_sigla: ident ? (String(m.identificador_sigla ?? '').trim().toUpperCase() || null) : null,
          identificador_cor: ident ? m.identificador_cor ?? null : null,
          identificador_desde: ident && m.identificador_desde ? comoData(m.identificador_desde) : null,
        };
      }),
      select: { id: true, area_id: true, chave_identidade: true },
    });
    for (const c of criadas) grupoId.set(chaveDeArea(c.area_id, c.chave_identidade), c.id);
  }
  const grupoDe = (areaId, chave) => /** @type {string} */ (grupoId.get(chaveDeArea(areaId, chave)));

  // Posições migradas. O marcador gravado é o MESMO que a volta calcula da origem (`marcadorDaOrigem`): é por
  // (posição nova, marcador) que ela acha a posição antiga. Marcador antigo diferente do calculado → aviso.
  const lotePorId = new Map(instantaneo.lotes.map((l) => [l.id, l]));
  const marcadorDe = (m) => {
    const lote = m.origem_id ? lotePorId.get(m.origem_id) : null;
    if (!lote) return m.origem_antiga;
    const calculado = marcadorDaOrigem(lote);
    if (calculado !== m.origem_antiga) rec.avisos.push({ tipo: 'MIGRACAO_MARCADOR_RECALCULADO', posicao_antiga_id: m.posicao_antiga_id, marcador_antigo: m.origem_antiga, marcador: calculado });
    return calculado;
  };
  for (const bloco of emBlocos(rec.posicoesMigradas)) {
    await tx.rebanhoPosicaoMigrada.createMany({
      data: bloco.map((m) => ({ cliente_id: clienteId, empresa_id: empresaId, migracao_id: migracaoId, posicao_antiga_id: m.posicao_antiga_id, posicao_nova_id: grupoDe(m.area_id, m.chave_grupo), origem_antiga: marcadorDe(m), origem_id: m.origem_id, migrado_em: agora })),
    });
  }

  // Partidas: a primeira parte fica na linha original (reapontada); as outras são linhas novas (divididas).
  const partidaPorId = new Map(instantaneo.partidas.map((x) => [x.id, x]));
  const atualizar = { ids: [], posicoes: [], origens: [], deltas: [] };
  const novas = [];
  let divididas = 0;
  const vistas = new Set();
  for (const pt of rec.partes) {
    const x = partidaPorId.get(pt.partida_id);
    const posicaoNova = grupoDe(pt.area_id, pt.chave_grupo);
    if (!vistas.has(pt.partida_id)) {
      vistas.add(pt.partida_id);
      atualizar.ids.push(x.id);
      atualizar.posicoes.push(posicaoNova);
      atualizar.origens.push(origem(pt.origem_id));
      atualizar.deltas.push(pt.delta);
      item('partida_reapontada', x.id, { posicao_antiga_id: x.posicao_id, delta_original: x.delta, ativa_original: x.ativa });
    } else {
      const id = novoId();
      novas.push({ id, cliente_id: clienteId, empresa_id: empresaId, evento_id: x.evento_id, posicao_id: posicaoNova, origem_id: origem(pt.origem_id), data_operacional: x.data_operacional, delta: pt.delta, ativa: x.ativa });
      item('partida_dividida', id, { registro_original_id: x.id, posicao_antiga_id: x.posicao_id, delta_original: x.delta, ativa_original: x.ativa });
      divididas += 1;
    }
  }
  for (let i = 0; i < atualizar.ids.length; i += TAMANHO_BLOCO) {
    const fim = i + TAMANHO_BLOCO;
    await tx.$executeRaw`
      UPDATE "PartidaRebanho" x
         SET posicao_id = u.posicao_id, origem_id = u.origem_id, delta = u.delta, "updatedAt" = now()
        FROM unnest(${atualizar.ids.slice(i, fim)}::text[], ${atualizar.posicoes.slice(i, fim)}::text[], ${atualizar.origens.slice(i, fim)}::text[], ${atualizar.deltas.slice(i, fim)}::int[]) AS u(id, posicao_id, origem_id, delta)
       WHERE x.cliente_id = ${clienteId} AND x.empresa_id = ${empresaId} AND x.id = u.id`;
  }
  for (const bloco of emBlocos(novas)) await tx.partidaRebanho.createMany({ data: bloco });

  // Pesos: os antigos ativos saem (guardados para a volta); os do grupo entram nos dias em que o peso muda.
  const idsPesos = rec.pesosDesativados.map((w) => w.peso_id);
  for (const bloco of emBlocos(idsPesos)) await tx.pesoRebanho.updateMany({ where: { cliente_id: clienteId, id: { in: bloco } }, data: { ativa: false } });
  for (const w of rec.pesosDesativados) item('peso_desativado', w.peso_id, { posicao_antiga_id: w.posicao_antiga_id, ativa_original: true });
  let pesosCriados = 0;
  for (const bloco of emBlocos(rec.pesos)) {
    const criados = await tx.pesoRebanho.createManyAndReturn({
      data: bloco.map((w) => ({ cliente_id: clienteId, empresa_id: empresaId, evento_id: w.evento_id, posicao_id: grupoDe(w.area_id, w.chave_grupo), data_operacional: comoData(w.dia), peso_medio_kg: w.peso_medio_kg, medido: false })),
      select: { id: true },
    });
    for (const c of criados) item('peso_criado', c.id);
    pesosCriados += criados.length;
  }

  // Tarefas: `posicao_id` passa para o grupo.
  for (const bloco of emBlocos(rec.tarefas)) {
    await tx.$executeRaw`
      UPDATE "LancamentoTarefa" t SET posicao_id = u.posicao_id, "updatedAt" = now()
        FROM unnest(${bloco.map((t) => t.tarefa_id)}::text[], ${bloco.map((t) => grupoDe(t.area_id, t.chave_grupo))}::text[]) AS u(id, posicao_id)
       WHERE t.cliente_id = ${clienteId} AND t.id = u.id`;
  }
  for (const t of rec.tarefas) item('tarefa_reapontada', t.tarefa_id, { posicao_antiga_id: t.posicao_antiga_id });

  for (const bloco of emBlocos(itens)) await tx.rebanhoMigracaoItem.createMany({ data: bloco });
  await reprojetar(tx, clienteId, [...rec.posicoesMigradas.map((m) => m.posicao_antiga_id), ...grupoId.values()]);
  return {
    migracaoId,
    agora,
    resumo: {
      posicoes_antigas: rec.posicoesMigradas.length,
      grupos: rec.grupos.length,
      grupos_criados: criar.length,
      partidas: vistas.size,
      partidas_divididas: divididas,
      pesos_desativados: idsPesos.length,
      pesos_criados: pesosCriados,
      tarefas: rec.tarefas.length,
      origens_nascimento: rec.origensNascimento.length,
      eventos: instantaneo.eventos.length,
    },
  };
};

/**
 * Simulação para a tela do administrador (D-PROD-404): as cabeças de hoje por ORIGEM, lidas das partidas já migradas
 * na própria transação da simulação (antes do ROLLBACK). Só consulta; cabeças zeradas ficam de fora.
 * @param {any} tx
 * @param {string} clienteId
 * @param {string} empresaId
 * @returns {Promise<Array<{origem_id: string|null, rotulo: string|null, numero: string|null, nascimento: boolean, cabecas: number}>>}
 */
const cabecasPorOrigem = async (tx, clienteId, empresaId) => {
  const linhas = /** @type {Array<{origem_id: string|null, cabecas: bigint|number}>} */ (await tx.$queryRaw`
    SELECT origem_id, SUM(delta) AS cabecas FROM "PartidaRebanho"
     WHERE cliente_id = ${clienteId} AND empresa_id = ${empresaId} AND ativa = true
     GROUP BY origem_id`);
  const comCabecas = linhas.map((l) => ({ origem_id: l.origem_id, cabecas: Number(l.cabecas) })).filter((l) => l.cabecas !== 0);
  const ids = comCabecas.map((l) => l.origem_id).filter((id) => typeof id === 'string');
  const lotes = ids.length
    ? await tx.lote.findMany({ where: { cliente_id: clienteId, id: { in: ids } }, select: { id: true, nome: true, numero_lote: true, nascimento_evento_id: true } })
    : [];
  const porId = new Map(lotes.map((l) => [l.id, l]));
  return comCabecas
    .map((l) => {
      const lote = l.origem_id ? porId.get(l.origem_id) : undefined;
      return { origem_id: l.origem_id, rotulo: lote?.nome ?? null, numero: lote?.numero_lote ?? null, nascimento: !!lote?.nascimento_evento_id, cabecas: l.cabecas };
    })
    .sort((a, b) => b.cabecas - a.cabecas || String(a.numero ?? '').localeCompare(String(b.numero ?? '')));
};

/** Exceção interna que leva o relatório para fora da transação da simulação e força o ROLLBACK. */
class FimDaSimulacao extends Error {
  /** @param {RelatorioDaMigracao} relatorio */
  constructor(relatorio) {
    super('simulação concluída (rollback)');
    this.relatorio = relatorio;
  }
}

/**
 * POST /rebanho/modelo-novo/simulacao — `{empresa_id}` → 200 `{empresa_id, pode_ativar, assinatura, totais, resumo,
 * diferencas[], avisos[], por_origem[]}`. Nada é gravado.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{empresa_id?: string}} entrada
 */
export const simularModeloNovo = async (contexto, entrada) => {
  exigirAuthContext(contexto?.auth);
  const empresaId = texto(entrada?.empresa_id);
  if (!empresaId) throw invalido('empresa_id é obrigatório', { field: 'empresa_id' });
  const prisma = getPrismaClient();
  try {
    await prisma.$transaction(async (tx) => {
      await exigirAdminTenant(contexto, tx);
      const relatorio = await migrarNaTransacao(tx, contexto, { empresaId, modo: 'simulacao', operationKey: null, assinaturaSimulacao: null });
      throw new FimDaSimulacao({ ...relatorio, por_origem: await cabecasPorOrigem(tx, contexto.auth.clienteId, empresaId) });
    }, OPCOES_TRANSACAO_MODELO_NOVO);
  } catch (e) {
    if (e instanceof FimDaSimulacao) {
      const r = e.relatorio;
      return {
        status: 200,
        body: { empresa_id: empresaId, pode_ativar: r.pode_ativar, assinatura: r.assinatura, totais: r.totais, resumo: r.resumo, diferencas: r.diferencas, avisos: r.avisos, por_origem: r.por_origem ?? [] },
      };
    }
    throw e;
  }
  throw new AppError('INTERNAL_ERROR', 'a simulação terminou sem relatório');
};

/**
 * POST /rebanho/modelo-novo/ativacao — `{operation_id, empresa_id, assinatura_simulacao}` → 201 `{empresa_id, modelo,
 * migracao_id, resumo, conferencia, replay}`.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{operation_id?: string, empresa_id?: string, assinatura_simulacao?: string}} entrada
 */
export const ativarModeloNovo = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const operationKey = texto(entrada?.operation_id);
  const empresaId = texto(entrada?.empresa_id);
  const assinaturaSimulacao = texto(entrada?.assinatura_simulacao);
  if (!operationKey || !empresaId || !assinaturaSimulacao) throw invalido('operation_id, empresa_id e assinatura_simulacao são obrigatórios');
  const fingerprint = fingerprintDePayload({ empresaId, assinaturaSimulacao });
  const prisma = getPrismaClient();
  const r = await prisma.$transaction(async (tx) => {
    await exigirAdminTenant(contexto, tx);
    return executarComIdempotencia(tx, {
      clienteId: auth.clienteId,
      operationKey,
      tipoOperacao: TIPO_OPERACAO_ATIVACAO_MODELO_NOVO,
      fingerprint,
      executar: async () => {
        if (!ativacaoModeloNovoLigada()) {
          throw recusa('REBANHO_MODELO_NOVO_DESLIGADO', 'a ativação do modelo pasto × categoria está desligada neste ambiente; nada foi gravado', { empresa_id: empresaId });
        }
        const rel = await migrarNaTransacao(tx, contexto, { empresaId, modo: 'ativacao', operationKey, assinaturaSimulacao });
        return {
          httpStatus: 201,
          body: { empresa_id: empresaId, modelo: MODELO_PASTO_CATEGORIA, migracao_id: rel.migracao_id ?? null, resumo: rel.resumo, conferencia: rel.conferencia ?? null },
        };
      },
    });
  }, OPCOES_TRANSACAO_MODELO_NOVO);
  return { status: r.httpStatus, body: { ...r.body, replay: r.replay === true } };
};

/**
 * GET /rebanho/modelo-novo/situacao?empresa_id — `{empresa_id, ledger_ativo, modelo, ativado_em, ativado_por_usuario_id,
 * ativacao_ligada, migracoes[]}` (as migrações da fazenda, a mais recente primeiro, sem o relatório inteiro).
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{empresa_id: string}} query
 */
export const situacaoModeloNovo = async (contexto, { empresa_id: empresaId }) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  await exigirAdminTenant(contexto, prisma);
  const empresa = await prisma.empresa.findUnique({ where: { cliente_id_id: { cliente_id: auth.clienteId, id: empresaId } }, select: { id: true } });
  if (!empresa) throw new AppError('EMPRESA_NOT_FOUND', 'empresa não encontrada');
  const ativacao = await ativacaoDaEmpresa(prisma, auth.clienteId, empresaId);
  const migracoes = await prisma.rebanhoMigracaoModelo.findMany({
    where: { cliente_id: auth.clienteId, empresa_id: empresaId },
    orderBy: [{ ativada_em: 'desc' }, { id: 'desc' }],
    select: { id: true, operation_id: true, assinatura: true, ativada_em: true, ativada_por_usuario_id: true, desfeita_em: true, desfeita_por_usuario_id: true, volta_operation_id: true },
  });
  return {
    empresa_id: empresaId,
    ledger_ativo: !!ativacao,
    modelo: ativacao ? modeloDaAtivacao(ativacao) : null,
    ativado_em: ativacao?.modelo_ativado_em ? ativacao.modelo_ativado_em.toISOString() : null,
    ativado_por_usuario_id: ativacao?.modelo_ativado_por_usuario_id ?? null,
    ativacao_ligada: ativacaoModeloNovoLigada(),
    migracoes: migracoes.map((m) => ({
      id: m.id,
      operation_id: m.operation_id,
      assinatura: m.assinatura,
      ativada_em: m.ativada_em.toISOString(),
      ativada_por_usuario_id: m.ativada_por_usuario_id ?? null,
      desfeita_em: m.desfeita_em ? m.desfeita_em.toISOString() : null,
      desfeita_por_usuario_id: m.desfeita_por_usuario_id ?? null,
      volta_operation_id: m.volta_operation_id ?? null,
    })),
  };
};

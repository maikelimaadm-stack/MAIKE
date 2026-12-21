/**
 * Máquinas do serviço — o operador do lançamento da atividade e os dados de cada máquina (quem operou, o serviço que
 * ela fez e a área feita por ela).
 *
 * - Tudo é OPCIONAL: quem não manda continua igual (mesmas consultas, mesmo resultado).
 * - O operador (do lançamento e de cada máquina) é um parceiro com o papel Funcionário, ativo, da fazenda do
 *   lançamento (`validarOperador`). O nome gravado é o do CADASTRO: o `operador_nome` do corpo é só o que a tela
 *   mostrou e é ignorado (o nome sozinho, sem o id, é recusado: não há o que gravar).
 * - O serviço da máquina (`servico_tipo_id`) é um tipo de atividade do tenant, ativo; o nome gravado é o do cadastro.
 * - A área feita pela máquina é texto decimal com ponto, ≥ 0, até 4 casas.
 *
 * Antes da migration 20261229100000_maquinas_do_servico o banco não tem as colunas novas: nada aqui lê nem grava
 * nelas (`bancoTemMaquinasServico`). Corpo com campo novo nesse banco é a recusa `operador_indisponivel` (422).
 */

import { dec } from '../financeiro/decimalFinanceiro.js';
import { PADRAO_DECIMAL } from '../estoqueSaidas/saidaEstoqueRegras.js';
import { bancoTemMaquinasServico, maquinaServicoInvalido } from './maquinasServicoBanco.js';
import { validarOperador } from './servicoComum.js';

const CASAS = 4;

/** Os campos novos de cada máquina do lançamento. */
export const CAMPOS_NOVOS_DA_MAQUINA = Object.freeze(['operador_id', 'operador_nome', 'servico_tipo_id', 'servico_nome', 'area_feita']);

/**
 * @typedef {{ operador_id: string|null, operador_nome: string|null, servico_tipo_id: string|null, servico_nome: string|null,
 *   area_feita: string|null }} CamposNovosDaMaquina
 */

/** O campo veio com valor (nulo e texto vazio contam como não mandado). @param {unknown} v */
const preenchido = (v) => v !== undefined && v !== null && !(typeof v === 'string' && v.trim() === '');

/** @param {unknown} v */
const textoOuNulo = (v) => (preenchido(v) ? String(v).trim() : null);

/**
 * O que veio no corpo de uma máquina, só os campos novos (sem banco). Nulo quando nenhum veio com valor.
 * @param {Record<string, any>} item
 * @returns {Record<string, string|null> | null}
 */
export const camposNovosDoItem = (item) => {
  if (!item || typeof item !== 'object' || !CAMPOS_NOVOS_DA_MAQUINA.some((c) => preenchido(item[c]))) return null;
  return Object.fromEntries(CAMPOS_NOVOS_DA_MAQUINA.map((c) => [c, textoOuNulo(item[c])]));
};

/**
 * Recusa clara enquanto a migration não foi aplicada.
 * @param {{ $queryRaw: Function }} db @param {string} field
 */
const exigirColunasNoBanco = async (db, field) => {
  if (!(await bancoTemMaquinasServico(db))) {
    throw maquinaServicoInvalido(
      'operador_indisponivel',
      'o operador e os dados por máquina ainda não estão liberados neste servidor (falta aplicar a atualização do banco)',
      { field }
    );
  }
};

/**
 * O operador do lançamento, pronto para gravar no ApontamentoAtividade:
 * - `{}`: nada a gravar (não veio, ou veio nulo num banco sem as colunas);
 * - `{ operador_id, operador_nome }` com o nome do cadastro;
 * - na edição, `operador_id: null` tira o operador (`{ operador_id: null, operador_nome: null }`).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} cli @param {string} empresaId
 * @param {Record<string, any>} entrada o corpo do lançamento
 * @param {{ edicao?: boolean }} [opcoes]
 * @returns {Promise<{ operador_id?: string|null, operador_nome?: string|null }>}
 */
export const operadorDoLancamento = async (tx, cli, empresaId, entrada, { edicao = false } = {}) => {
  const temId = preenchido(entrada.operador_id);
  if (temId || preenchido(entrada.operador_nome)) {
    await exigirColunasNoBanco(tx, temId ? 'operador_id' : 'operador_nome');
    if (!temId) throw maquinaServicoInvalido('operador_id_obrigatorio', 'escolha o operador da lista (o nome sozinho não é gravado)', { field: 'operador_id' });
    const operador = await validarOperador(tx, cli, empresaId, String(entrada.operador_id).trim(), 'operador_id');
    return { operador_id: operador.id, operador_nome: operador.nome };
  }
  // Na edição, `operador_id: null` apaga o operador gravado (só existe o que apagar depois da migration).
  if (edicao && entrada.operador_id === null && (await bancoTemMaquinasServico(tx))) return { operador_id: null, operador_nome: null };
  return {};
};

/**
 * Confere os campos novos das máquinas pedidas e devolve, por máquina, o que gravar (os 5 campos, nulos os que não
 * vieram). Devolve `null` quando nenhuma máquina mandou campo novo: as linhas vão como sempre, sem as colunas novas.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} cli @param {string} empresaId
 * @param {Array<{ novos?: Record<string, string|null> | null }>} pedidas
 * @returns {Promise<CamposNovosDaMaquina[] | null>}
 */
export const camposNovosDasMaquinas = async (tx, cli, empresaId, pedidas) => {
  const primeira = pedidas.findIndex((m) => m.novos);
  if (primeira < 0) return null;
  await exigirColunasNoBanco(tx, `maquinas[${primeira}]`);
  /** @type {Map<string, { id: string, nome: string }>} */
  const operadores = new Map();
  /** @type {Map<string, { id: string, nome: string }>} */
  const tipos = new Map();
  const prontos = [];
  for (const [indice, m] of pedidas.entries()) {
    const n = m.novos;
    if (!n) {
      prontos.push({ operador_id: null, operador_nome: null, servico_tipo_id: null, servico_nome: null, area_feita: null });
      continue;
    }
    const campo = (/** @type {string} */ nome) => `maquinas[${indice}].${nome}`;
    if (!n.operador_id && n.operador_nome) {
      throw maquinaServicoInvalido('operador_id_obrigatorio', 'escolha o operador da máquina na lista (o nome sozinho não é gravado)', { field: campo('operador_id'), indice });
    }
    if (!n.servico_tipo_id && n.servico_nome) {
      throw maquinaServicoInvalido('servico_tipo_id_obrigatorio', 'escolha o serviço da máquina na lista (o nome sozinho não é gravado)', { field: campo('servico_tipo_id'), indice });
    }
    let operador = null;
    if (n.operador_id) {
      operador = operadores.get(n.operador_id) ?? (await validarOperador(tx, cli, empresaId, n.operador_id, campo('operador_id')));
      operadores.set(n.operador_id, operador);
    }
    let tipo = null;
    if (n.servico_tipo_id) {
      tipo = tipos.get(n.servico_tipo_id) ?? null;
      if (!tipo) {
        // O tipo de atividade é do tenant (vale para todas as fazendas); o de outro tenant é "não encontrado".
        const t = await tx.tipoAtividade.findFirst({ where: { cliente_id: cli, id: n.servico_tipo_id }, select: { id: true, nome: true, ativo: true } });
        if (!t) throw maquinaServicoInvalido('servico_tipo_inexistente', 'o serviço da máquina não foi encontrado', { field: campo('servico_tipo_id'), indice });
        if (!t.ativo) throw maquinaServicoInvalido('servico_tipo_inativo', 'o serviço da máquina está inativo', { field: campo('servico_tipo_id'), indice });
        tipo = { id: t.id, nome: String(t.nome).trim().slice(0, 255) };
        tipos.set(n.servico_tipo_id, tipo);
      }
    }
    let areaFeita = null;
    if (n.area_feita !== null) {
      if (!PADRAO_DECIMAL.test(n.area_feita)) {
        throw maquinaServicoInvalido('area_feita_invalida', 'a área feita pela máquina deve ser um número maior ou igual a zero, com ponto e até 4 casas (ex.: "12.5")', {
          field: campo('area_feita'),
          indice,
        });
      }
      areaFeita = dec(n.area_feita).toFixed(CASAS);
    }
    prontos.push({
      operador_id: operador?.id ?? null,
      operador_nome: operador?.nome ?? null,
      servico_tipo_id: tipo?.id ?? null,
      servico_nome: tipo?.nome ?? null,
      area_feita: areaFeita,
    });
  }
  return prontos;
};

/**
 * Completa os lançamentos lidos (cada um com `id` e as `maquinas` em vigor, com `id`) com o operador e os campos novos
 * de cada máquina, lidos à parte e SÓ quando o banco tem as colunas. Sem a migration, os lançamentos voltam como
 * vieram (a resposta fica como antes). Muda os objetos recebidos e os devolve.
 * @template {Record<string, any> | null | undefined} T
 * @param {any} db cliente Prisma ou transação @param {string} cli @param {T[]} apontamentos
 * @returns {Promise<T[]>}
 */
export const completarComOperadores = async (db, cli, apontamentos) => {
  const lista = /** @type {Array<Record<string, any>>} */ (apontamentos.filter(Boolean));
  if (!lista.length || !(await bancoTemMaquinasServico(db))) return apontamentos;
  const ids = lista.map((a) => a.id);
  const idsMaquina = lista.flatMap((a) => (Array.isArray(a.maquinas) ? a.maquinas : []).map((m) => m.id));
  const doLancamento = new Map(
    (
      await db.apontamentoAtividade.findMany({ where: { cliente_id: cli, id: { in: ids } }, select: { id: true, operador_id: true, operador_nome: true } })
    ).map((/** @type {any} */ a) => [a.id, a])
  );
  const daMaquina = new Map(
    (idsMaquina.length
      ? await db.apontamentoAtividadeMaquina.findMany({
          where: { cliente_id: cli, id: { in: idsMaquina } },
          select: { id: true, operador_id: true, operador_nome: true, servico_tipo_id: true, servico_nome: true, area_feita: true },
        })
      : []
    ).map((/** @type {any} */ m) => [m.id, m])
  );
  for (const a of lista) {
    const g = doLancamento.get(a.id);
    a.operador_id = g?.operador_id ?? null;
    a.operador_nome = g?.operador_nome ?? null;
    for (const m of Array.isArray(a.maquinas) ? a.maquinas : []) {
      const l = daMaquina.get(m.id);
      m.operador_id = l?.operador_id ?? null;
      m.operador_nome = l?.operador_nome ?? null;
      m.servico_tipo_id = l?.servico_tipo_id ?? null;
      m.servico_nome = l?.servico_nome ?? null;
      m.area_feita = l?.area_feita ?? null;
    }
  }
  return apontamentos;
};

/**
 * A forma pública do operador do lançamento: só quando foi lido (banco com as colunas); senão, nada (como antes).
 * @param {Record<string, any>} a
 */
export const operadorPublico = (a) => ('operador_id' in a ? { operador_id: a.operador_id ?? null, operador_nome: a.operador_nome ?? null } : {});

/**
 * A forma pública dos campos novos de uma máquina: só quando foram lidos; a área feita em texto com 4 casas.
 * @param {Record<string, any>} l
 */
export const camposNovosPublicos = (l) =>
  'operador_id' in l
    ? {
        operador_id: l.operador_id ?? null,
        operador_nome: l.operador_nome ?? null,
        servico_tipo_id: l.servico_tipo_id ?? null,
        servico_nome: l.servico_nome ?? null,
        area_feita: l.area_feita === null || l.area_feita === undefined ? null : dec(/** @type {any} */ (l.area_feita)).toFixed(CASAS),
      }
    : {};

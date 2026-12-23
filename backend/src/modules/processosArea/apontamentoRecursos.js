/**
 * ATIVIDADES-E2 — máquina e mão de obra no apontamento do processo.
 *
 * Máquina: a pessoa digita a leitura FINAL; a INICIAL, quando não é digitada, é a maior leitura do bem antes do dia do
 * apontamento (cadastro com data até o dia, abastecimentos, manutenções, diário e as finais das outras máquinas em
 * vigor), ou o fim das horas já lançadas no próprio dia. Leitura solta do MESMO dia (abastecimento, manutenção) não é o
 * começo das horas nem as barra: não se sabe o que veio primeiro. Sem nenhuma leitura, a inicial é digitada. A final não passa da primeira leitura que vem depois da data; um
 * uso acima do salto máximo do tipo do bem volta para a pessoa confirmar (`confirmar_salto`).
 *
 * D-PROD-560 — a hora da máquina não é obrigatória: sem a final, a linha é gravada SEM leituras (inicial, final e uso
 * nulos; a inicial que vier é ignorada), não entra na série do medidor e o custo dela é 0. Com a final, a inicial pode
 * ser digitada mesmo havendo leitura anterior, desde que não fique abaixo dela nem repita horas já lançadas no dia
 * (`leitura_inicial_menor_que_anterior`).
 *
 * Mão de obra: parceiro com o papel Funcionário, da fazenda do processo, em horas ou diárias.
 *
 * As linhas nunca são apagadas (custo): trocar ou excluir marca `excluido_em`. O custo do dia (o do cadastro) fica
 * gravado na linha; a conta do custo é da fatia F.
 *
 * Travas: processo (FOR UPDATE, quem chama) → Empresa (FOR SHARE, o "hoje") → Bem (FOR UPDATE, ids em ordem): a mesma
 * ordem do abastecimento (Empresa → Bem), então os dois não se cruzam.
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError, apontamentoMaquinaLeituraPosterior, processoAreaInvalido } from '../../shared/errors/AppError.js';
import { dec } from '../financeiro/decimalFinanceiro.js';
import { PAPEL_FUNCIONARIO, lerPapeis } from '../fornecedores/fornecedorDominio.js';
import { exigirEmpresaDoTenant } from '../gestao/gestaoComum.js';
import { ehContador, maiorPonto, menorPonto, pisoOperacional, pontoDoCadastro, pontosVizinhos, trechosDoDia } from '../patrimonio/abastecimentoMedidor.js';
import { paginacaoOpcoes, paginarPorNome } from '../patrimonio/patrimonioComum.js';
import { bancoTemSemAreas } from './semAreasBanco.js';
import { camposNovosDasMaquinas, camposNovosDoItem } from './operadorLancamento.js';
import { capacidadeTanqueL } from './servicoComum.js';

export const MAQUINAS_POR_APONTAMENTO_MAX = 10;
export const MAO_DE_OBRA_POR_APONTAMENTO_MAX = 20;
export const DIARIAS_POR_LINHA_MAX = 31;
export const NATUREZAS_MAQUINA = Object.freeze(['MAQUINA', 'VEICULO']);
export const NATUREZA_IMPLEMENTO = 'IMPLEMENTO';
export const UNIDADES_MAO_DE_OBRA = Object.freeze(['HORA', 'DIARIA']);
const CASAS = 4;

/** @param {unknown} v */
const texto4 = (v) => (v === null || v === undefined ? null : dec(/** @type {any} */ (v)).toFixed(CASAS));

// ─── o que veio no corpo (sem banco) ─────────────────────────────────────────

/**
 * As máquinas pedidas: tipo que pede máquina, no máximo 10, cada bem uma vez. Máquinas do serviço: `novos` traz o
 * operador, o serviço e a área feita da máquina quando vieram (conferidos em `prepararMaquinas`).
 * @param {Record<string, any>} etapa @param {unknown} entrada
 * @returns {Array<{bem_id: string, implemento_bem_id: string|null, leitura_final: string|null, leitura_inicial: string|null, confirmar_salto: boolean, novos: Record<string, string|null> | null}>}
 */
export const maquinasPedidas = (etapa, entrada) => {
  const lista = Array.isArray(entrada) ? entrada : [];
  const onde = { etapa: etapa.ordem, etapa_id: etapa.id };
  if (lista.length === 0) return [];
  if (!etapa.tipoAtividade?.pede_maquina) throw processoAreaInvalido('maquina_nao_pedida', onde);
  if (lista.length > MAQUINAS_POR_APONTAMENTO_MAX) throw processoAreaInvalido('maquinas_demais', onde);
  const bens = new Set();
  return lista.map((item, indice) => {
    const bemId = String(item.bem_id);
    if (bens.has(bemId)) throw processoAreaInvalido('maquina_repetida', { ...onde, indice });
    bens.add(bemId);
    return {
      bem_id: bemId,
      implemento_bem_id: item.implemento_bem_id ? String(item.implemento_bem_id) : null,
      // D-PROD-560: sem a final, a máquina vai sem horas.
      leitura_final: item.leitura_final === undefined || item.leitura_final === null ? null : String(item.leitura_final),
      leitura_inicial: item.leitura_inicial === undefined || item.leitura_inicial === null ? null : String(item.leitura_inicial),
      confirmar_salto: item.confirmar_salto === true,
      novos: camposNovosDoItem(item),
    };
  });
};

/**
 * A mão de obra pedida: tipo que pede mão de obra, no máximo 20, cada pessoa uma vez, quantidade > 0 (diárias ≤ 31).
 * @param {Record<string, any>} etapa @param {unknown} entrada
 * @returns {Array<{parceiro_id: string, unidade: string, quantidade: string}>}
 */
export const maoDeObraPedida = (etapa, entrada) => {
  const lista = Array.isArray(entrada) ? entrada : [];
  const onde = { etapa: etapa.ordem, etapa_id: etapa.id };
  if (lista.length === 0) return [];
  if (!etapa.tipoAtividade?.pede_mao_de_obra) throw processoAreaInvalido('mao_de_obra_nao_pedida', onde);
  if (lista.length > MAO_DE_OBRA_POR_APONTAMENTO_MAX) throw processoAreaInvalido('mao_de_obra_demais', onde);
  const pessoas = new Set();
  return lista.map((item, indice) => {
    const parceiroId = String(item.parceiro_id);
    if (pessoas.has(parceiroId)) throw processoAreaInvalido('pessoa_repetida', { ...onde, indice });
    pessoas.add(parceiroId);
    const unidade = String(item.unidade).trim().toUpperCase();
    const quantidade = dec(String(item.quantidade));
    if (!UNIDADES_MAO_DE_OBRA.includes(unidade) || !quantidade.gt(0) || (unidade === 'DIARIA' && quantidade.gt(DIARIAS_POR_LINHA_MAX))) {
      throw processoAreaInvalido('mao_de_obra_quantidade_invalida', { ...onde, indice });
    }
    return { parceiro_id: parceiroId, unidade, quantidade: quantidade.toFixed(CASAS) };
  });
};

// ─── a série do medidor ──────────────────────────────────────────────────────

/**
 * As leituras em volta de `dia` para o bem, com o cadastro: a `anterior` (inicial automática), a `posterior` (o teto da
 * final), o `limite` (a maior de antes do dia: a inicial digitada não fica abaixo) e os `trechos` já lançados no dia.
 * `excetoLinhas`: linhas de máquina fora da conta (as que a edição vai trocar).
 * @param {any} db @param {string} cli @param {Record<string, any>} bem @param {string} dia @param {string[]} [excetoLinhas]
 */
export const leiturasDoDia = async (db, cli, bem, dia, excetoLinhas = []) => {
  if (!ehContador(bem.medidor_tipo)) return { anterior: null, posterior: null, limite: null, trechos: [] };
  const cadastro = pontoDoCadastro(bem);
  const vespera = new Date(new Date(`${dia}T00:00:00.000Z`).getTime() - 86_400_000).toISOString().slice(0, 10);
  const [antes, vizinhos, trechos] = await Promise.all([
    pontosVizinhos(db, cli, bem.id, bem.medidor_tipo, vespera, { excetoLinhas }),
    pontosVizinhos(db, cli, bem.id, bem.medidor_tipo, dia, { excetoLinhas }),
    trechosDoDia(db, cli, bem.id, bem.medidor_tipo, dia, { excetoLinhas }),
  ]);
  const limite = maiorPonto(cadastro && cadastro.data <= dia ? cadastro : null, antes.anterior);
  return {
    limite,
    trechos,
    // Só com leitura solta no próprio dia, é ela (não há outra).
    anterior: trechos.reduce((maior, t) => maiorPonto(maior, t.ponto), limite) ?? vizinhos.anterior,
    posterior: menorPonto(cadastro && cadastro.data > dia ? cadastro : null, vizinhos.posterior),
  };
};

const SELECAO_BEM = Object.freeze({
  id: true,
  nome: true,
  codigo_frota: true,
  natureza: true,
  ativo: true,
  medidor_tipo: true,
  medidor_unidade: true,
  medidor_leitura_atual: true,
  medidor_data_leitura: true,
  custo_uso_unitario: true,
  tipo: { select: { salto_maximo_medidor: true } },
});

/**
 * Trava os bens (FOR UPDATE, em ordem de id) e confere cada máquina pedida: o bem, o implemento, a leitura inicial
 * (automática ou digitada), a final contra a posterior e o salto. Devolve as linhas prontas para gravar.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} cli @param {Record<string, any>} processo
 * @param {Record<string, any>} etapa @param {string} dia @param {ReturnType<typeof maquinasPedidas>} novas
 * @param {string[]} excetoLinhas
 */
export const prepararMaquinas = async (tx, cli, processo, etapa, dia, novas, excetoLinhas = []) => {
  if (!novas.length) return [];
  const onde = { etapa: etapa.ordem, etapa_id: etapa.id };
  // Máquinas do serviço: o operador, o serviço e a área feita de cada máquina (nulo: nenhuma mandou; as colunas novas
  // ficam de fora da gravação, como antes).
  const camposNovos = await camposNovosDasMaquinas(tx, cli, processo.empresa_id, novas);
  const ids = [...new Set(novas.flatMap((m) => [m.bem_id, m.implemento_bem_id]).filter(Boolean))].sort();
  await travarBens(tx, cli, processo.empresa_id, ids);
  const bens = new Map(
    (await tx.bemPatrimonial.findMany({ where: { cliente_id: cli, empresa_id: processo.empresa_id, id: { in: ids } }, select: SELECAO_BEM })).map((b) => [b.id, b])
  );
  const prontas = [];
  for (const [indice, m] of novas.entries()) {
    const aqui = { ...onde, indice };
    const bem = bens.get(m.bem_id);
    if (!bem) throw processoAreaInvalido('maquina_inexistente', aqui);
    if (!bem.ativo) throw processoAreaInvalido('maquina_inativa', aqui);
    if (!NATUREZAS_MAQUINA.includes(bem.natureza)) throw processoAreaInvalido('maquina_natureza', aqui);
    if (!ehContador(bem.medidor_tipo)) throw processoAreaInvalido('maquina_sem_medidor', aqui);
    if (m.implemento_bem_id) {
      const impl = bens.get(m.implemento_bem_id);
      if (!impl || !impl.ativo || impl.natureza !== NATUREZA_IMPLEMENTO) throw processoAreaInvalido('implemento_invalido', aqui);
    }

    const linha = {
      ordem: indice + 1,
      bem_id: bem.id,
      implemento_bem_id: m.implemento_bem_id,
      medidor_tipo: bem.medidor_tipo,
      medidor_unidade: bem.medidor_unidade ?? null,
      custo_unitario: texto4(bem.custo_uso_unitario),
      ...(camposNovos ? camposNovos[indice] : {}),
    };
    if (m.leitura_final === null) {
      // D-PROD-560: a máquina sem horas. Antes da migration, o banco não aceita a linha sem leitura: recusa clara.
      if (!(await bancoTemSemAreas(tx))) throw processoAreaInvalido('maquina_sem_horas_indisponivel', aqui);
      prontas.push({ ...linha, leitura_inicial: null, leitura_final: null, uso: null });
      continue;
    }

    const { anterior, posterior, limite, trechos } = await leiturasDoDia(tx, cli, bem, dia, excetoLinhas);
    const final = dec(m.leitura_final);
    let inicial;
    if (m.leitura_inicial !== null) {
      // D-PROD-560: a inicial digitada vale mesmo com leitura anterior, desde que não fique abaixo da de antes do dia nem
      // repita horas já lançadas nele.
      inicial = dec(m.leitura_inicial);
      const comeco = inicial;
      const repetido = trechos.find((t) => comeco.lt(dec(t.ponto.leitura)) && (t.inicial === null || final.gt(dec(t.inicial))));
      const barra = limite && inicial.lt(dec(limite.leitura)) ? limite : repetido?.ponto;
      if (barra) {
        throw processoAreaInvalido('leitura_inicial_menor_que_anterior', { ...aqui, leitura_anterior: barra.leitura, data_anterior: barra.data, origem_anterior: barra.origem });
      }
    } else if (anterior) {
      inicial = dec(anterior.leitura);
    } else {
      throw processoAreaInvalido('leitura_inicial_obrigatoria', aqui);
    }
    if (!final.gt(inicial)) throw processoAreaInvalido('leitura_final_invalida', { ...aqui, leitura_inicial: inicial.toFixed(CASAS) });
    if (posterior && final.gt(dec(posterior.leitura))) {
      throw processoAreaInvalido('leitura_passa_posterior', {
        ...aqui,
        leitura_posterior: posterior.leitura,
        data_posterior: posterior.data,
        origem_posterior: posterior.origem,
      });
    }
    const uso = final.minus(inicial);
    const teto = bem.tipo?.salto_maximo_medidor;
    if (teto !== null && teto !== undefined && uso.gt(dec(teto)) && !m.confirmar_salto) {
      throw processoAreaInvalido('salto_grande', { ...aqui, uso: uso.toFixed(CASAS), salto_maximo: texto4(teto) });
    }
    prontas.push({ ...linha, leitura_inicial: inicial.toFixed(CASAS), leitura_final: final.toFixed(CASAS), uso: uso.toFixed(CASAS) });
  }
  return prontas;
};

/** @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} cli @param {string} empresaId @param {string[]} ids */
const travarBens = async (tx, cli, empresaId, ids) => {
  for (const id of [...ids].sort()) {
    await tx.$queryRaw`SELECT id FROM "BemPatrimonial" WHERE cliente_id = ${cli} AND empresa_id = ${empresaId} AND id = ${id} FOR UPDATE`;
  }
};

/**
 * "Só o último": as linhas em vigor só saem (troca ou exclusão) se o bem não tem leitura maior que a final delas
 * fora deste apontamento. Trava os bens antes de olhar. D-PROD-560: a linha sem horas não tem leitura e sai sempre.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} cli @param {Record<string, any>} processo
 * @param {Array<Record<string, any>>} vigentes linhas de máquina em vigor do apontamento
 */
export const exigirMaquinasSemLeituraDepois = async (tx, cli, processo, vigentes) => {
  if (!vigentes.length) return;
  await travarBens(tx, cli, processo.empresa_id, vigentes.map((l) => l.bem_id));
  const ids = vigentes.map((l) => l.id);
  for (const linha of vigentes) {
    if (linha.leitura_final === null || linha.leitura_final === undefined) continue;
    const piso = await pisoOperacional(tx, cli, linha.bem_id, linha.medidor_tipo, { excetoLinhas: ids });
    if (piso && dec(piso.leitura).gt(dec(linha.leitura_final))) {
      throw apontamentoMaquinaLeituraPosterior({
        linha: linha.ordem,
        bem_id: linha.bem_id,
        leitura: piso.leitura,
        data: piso.data,
        origem: piso.origem,
      });
    }
  }
};

/**
 * Confere a mão de obra pedida: a pessoa desta fazenda, ativa, com o papel Funcionário. Devolve as linhas prontas.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} cli @param {Record<string, any>} processo
 * @param {Record<string, any>} etapa @param {ReturnType<typeof maoDeObraPedida>} novas
 */
export const prepararMaoDeObra = async (tx, cli, processo, etapa, novas) => {
  if (!novas.length) return [];
  const onde = { etapa: etapa.ordem, etapa_id: etapa.id };
  const pessoas = new Map(
    (
      await tx.fornecedor.findMany({
        where: { cliente_id: cli, empresa_id: processo.empresa_id, id: { in: novas.map((n) => n.parceiro_id) } },
        select: { id: true, ativo: true, tipos: true, funcionario_custo_hora: true, funcionario_custo_diaria: true },
      })
    ).map((p) => [p.id, p])
  );
  return novas.map((linha, indice) => {
    const aqui = { ...onde, indice };
    const p = pessoas.get(linha.parceiro_id);
    if (!p) throw processoAreaInvalido('pessoa_inexistente', aqui);
    if (!p.ativo) throw processoAreaInvalido('pessoa_inativa', aqui);
    if (!lerPapeis(p.tipos).papeis.includes(PAPEL_FUNCIONARIO)) throw processoAreaInvalido('pessoa_nao_funcionario', aqui);
    return {
      ordem: indice + 1,
      parceiro_id: p.id,
      unidade: linha.unidade,
      quantidade: linha.quantidade,
      custo_unitario: texto4(linha.unidade === 'DIARIA' ? p.funcionario_custo_diaria : p.funcionario_custo_hora),
    };
  });
};

// ─── gravar ──────────────────────────────────────────────────────────────────

/** @param {import('@prisma/client').Prisma.TransactionClient} tx @param {{cli: string, empresaId: string, apontamentoId: string}} alvo @param {Array<any>} linhas */
export const gravarMaquinas = async (tx, { cli, empresaId, apontamentoId }, linhas) => {
  if (!linhas.length) return;
  await tx.apontamentoAtividadeMaquina.createMany({
    data: linhas.map((l) => ({ ...l, cliente_id: cli, empresa_id: empresaId, apontamento_atividade_id: apontamentoId })),
  });
};

/** @param {import('@prisma/client').Prisma.TransactionClient} tx @param {{cli: string, empresaId: string, apontamentoId: string}} alvo @param {Array<any>} linhas */
export const gravarMaoDeObra = async (tx, { cli, empresaId, apontamentoId }, linhas) => {
  if (!linhas.length) return;
  await tx.apontamentoAtividadeMaoObra.createMany({
    data: linhas.map((l) => ({ ...l, cliente_id: cli, empresa_id: empresaId, apontamento_atividade_id: apontamentoId })),
  });
};

/** As linhas em vigor do apontamento passam a excluídas (nunca são apagadas). */
export const marcarMaquinasExcluidas = async (tx, cli, apontamentoId) =>
  tx.apontamentoAtividadeMaquina.updateMany({ where: { cliente_id: cli, apontamento_atividade_id: apontamentoId, excluido_em: null }, data: { excluido_em: new Date() } });

export const marcarMaoDeObraExcluida = async (tx, cli, apontamentoId) =>
  tx.apontamentoAtividadeMaoObra.updateMany({ where: { cliente_id: cli, apontamento_atividade_id: apontamentoId, excluido_em: null }, data: { excluido_em: new Date() } });

/** Quantas linhas de máquina e de mão de obra o apontamento já teve (as em vigor e as excluídas). */
export const contarRecursosDoApontamento = async (tx, cli, apontamentoId) => {
  const [maquinas, maoObra] = await Promise.all([
    tx.apontamentoAtividadeMaquina.count({ where: { cliente_id: cli, apontamento_atividade_id: apontamentoId } }),
    tx.apontamentoAtividadeMaoObra.count({ where: { cliente_id: cli, apontamento_atividade_id: apontamentoId } }),
  ]);
  return maquinas + maoObra;
};

/** O retrato para a auditoria (com o operador, o serviço e a área feita quando a linha os tem). */
export const retratoDasMaquinas = (linhas) =>
  linhas.map((l) => ({
    bem_id: l.bem_id,
    implemento_bem_id: l.implemento_bem_id ?? null,
    leitura_inicial: texto4(l.leitura_inicial),
    leitura_final: texto4(l.leitura_final),
    uso: texto4(l.uso),
    ...(l.operador_id || l.servico_tipo_id || (l.area_feita !== null && l.area_feita !== undefined)
      ? { operador_id: l.operador_id ?? null, servico_tipo_id: l.servico_tipo_id ?? null, area_feita: texto4(l.area_feita) }
      : {}),
  }));

export const retratoDaMaoDeObra = (linhas) => linhas.map((l) => ({ parceiro_id: l.parceiro_id, unidade: l.unidade, quantidade: texto4(l.quantidade) }));

// ─── as listas da tela (só com login) ────────────────────────────────────────

/**
 * D-PROD-560 — centros de custo ATIVOS da fazenda, `{id, numero, nome}`, para o "Sem áreas" do avulso. Leitura para
 * qualquer usuário logado, como as outras opções do Lançar: escolhe sem a tela de Gestão.
 */
export const opcoesCentrosCusto = async (contexto, query = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const empresaId = await exigirEmpresaDoTenant(prisma, auth.clienteId, query.empresa_id);
  const { limit, cursor, q } = paginacaoOpcoes(query);
  /** @type {any[]} */
  const filtros = [{ cliente_id: auth.clienteId, empresa_id: empresaId, ativo: true }];
  if (q) filtros.push({ OR: [{ nome: { contains: q, mode: 'insensitive' } }, { numero: { contains: q } }] });
  return paginarPorNome(prisma.centroCusto, {
    where: { AND: filtros },
    select: { id: true, numero: true, nome: true },
    limit,
    cursor,
    mapear: (linhas) => linhas.map((c) => ({ id: c.id, numero: c.numero, nome: c.nome })),
  });
};

/** Máquinas e veículos ativos da fazenda, com o medidor. */
export const opcoesMaquinas = async (contexto, query = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const empresaId = await exigirEmpresaDoTenant(prisma, auth.clienteId, query.empresa_id);
  const { limit, cursor, q } = paginacaoOpcoes(query);
  /** @type {any[]} */
  const filtros = [{ cliente_id: auth.clienteId, empresa_id: empresaId, ativo: true, natureza: { in: [...NATUREZAS_MAQUINA] } }];
  if (q) filtros.push({ OR: [{ nome: { contains: q, mode: 'insensitive' } }, { codigo_frota: { contains: q, mode: 'insensitive' } }] });
  return paginarPorNome(prisma.bemPatrimonial, {
    where: { AND: filtros },
    select: {
      id: true,
      nome: true,
      codigo_frota: true,
      natureza: true,
      medidor_tipo: true,
      medidor_unidade: true,
      centro_custo_id: true,
      centroCusto: { select: { nome: true } },
      capacidade: true,
      capacidade_unidade: true,
    },
    limit,
    cursor,
    mapear: (linhas) =>
      linhas.map((b) => ({
        id: b.id,
        nome: b.nome,
        codigo_frota: b.codigo_frota ?? null,
        natureza: b.natureza,
        medidor_tipo: ehContador(b.medidor_tipo) ? b.medidor_tipo : null,
        medidor_unidade: b.medidor_unidade ?? null,
        // D-PROD-560: o centro de custo do bem (a tela "Sem áreas" o sugere).
        centro_custo_id: b.centro_custo_id ?? null,
        centro_custo_nome: b.centroCusto?.nome ?? null,
        // Máquinas do serviço: o tanque da máquina em litros (o cadastro do bem, capacidade em L); nulo sem capacidade.
        capacidade_tanque_l: capacidadeTanqueL(b),
      })),
  });
};

/** Implementos ativos da fazenda, com a capacidade do tanque em litros (Máquinas do serviço: a calda). */
export const opcoesImplementos = async (contexto, query = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const empresaId = await exigirEmpresaDoTenant(prisma, auth.clienteId, query.empresa_id);
  const { limit, cursor, q } = paginacaoOpcoes(query);
  /** @type {any[]} */
  const filtros = [{ cliente_id: auth.clienteId, empresa_id: empresaId, ativo: true, natureza: NATUREZA_IMPLEMENTO }];
  if (q) filtros.push({ OR: [{ nome: { contains: q, mode: 'insensitive' } }, { codigo_frota: { contains: q, mode: 'insensitive' } }] });
  return paginarPorNome(prisma.bemPatrimonial, {
    where: { AND: filtros },
    select: { id: true, nome: true, codigo_frota: true, capacidade: true, capacidade_unidade: true },
    limit,
    cursor,
    mapear: (linhas) => linhas.map((b) => ({ id: b.id, nome: b.nome, codigo_frota: b.codigo_frota ?? null, capacidade_tanque_l: capacidadeTanqueL(b) })),
  });
};

/** Parceiros ativos da fazenda com o papel Funcionário (as grafias gravadas, pela mesma leitura de `lerPapeis`). */
export const opcoesFuncionarios = async (contexto, query = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const empresaId = await exigirEmpresaDoTenant(prisma, auth.clienteId, query.empresa_id);
  const { limit, cursor, q } = paginacaoOpcoes(query);
  const gravadas = /** @type {Array<{ t: string }>} */ (
    await prisma.$queryRaw`SELECT DISTINCT unnest(tipos) AS t FROM "Fornecedor" WHERE cliente_id = ${auth.clienteId} AND empresa_id = ${empresaId}`
  );
  const grafias = gravadas.map((l) => l.t).filter((t) => typeof t === 'string' && lerPapeis([t]).papeis.includes(PAPEL_FUNCIONARIO));
  /** @type {any[]} */
  const filtros = [{ cliente_id: auth.clienteId, empresa_id: empresaId, ativo: true }, grafias.length ? { tipos: { hasSome: grafias } } : { id: { in: [] } }];
  if (q) filtros.push({ nome: { contains: q, mode: 'insensitive' } });
  return paginarPorNome(prisma.fornecedor, {
    where: { AND: filtros },
    select: { id: true, nome: true, funcionario_tipo: true, funcionario_cargo: true },
    limit,
    cursor,
    mapear: (linhas) => linhas.map((p) => ({ id: p.id, nome: p.nome, funcionario_tipo: p.funcionario_tipo ?? null, cargo: p.funcionario_cargo ?? null })),
  });
};

/**
 * A leitura inicial que o lançamento usaria para a máquina na data (null: o bem não tem leitura até lá), a primeira
 * leitura depois e o teto do salto. Com `apontamento_id` (editar), as máquinas desse lançamento ficam fora da conta.
 * @param {any} contexto @param {string} bemId @param {{data?: string, apontamento_id?: string}} query
 */
export const leituraDaMaquina = async (contexto, bemId, query = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const bem = await prisma.bemPatrimonial.findFirst({
    where: { cliente_id: auth.clienteId, id: bemId, natureza: { in: [...NATUREZAS_MAQUINA] } },
    select: { ...SELECAO_BEM, empresa_id: true },
  });
  if (!bem) throw new AppError('BEM_PATRIMONIAL_NAO_ENCONTRADO', 'a máquina não foi encontrada');
  const dia = String(query.data);
  const exceto = query.apontamento_id
    ? (
        await prisma.apontamentoAtividadeMaquina.findMany({
          where: { cliente_id: auth.clienteId, apontamento_atividade_id: String(query.apontamento_id), excluido_em: null },
          select: { id: true },
        })
      ).map((l) => l.id)
    : [];
  const { anterior, posterior } = await leiturasDoDia(prisma, auth.clienteId, bem, dia, exceto);
  return {
    bem_id: bem.id,
    medidor_tipo: ehContador(bem.medidor_tipo) ? bem.medidor_tipo : null,
    medidor_unidade: bem.medidor_unidade ?? null,
    leitura_inicial: anterior ? { leitura: anterior.leitura, data: anterior.data, origem: anterior.origem } : null,
    leitura_posterior: posterior ? { leitura: posterior.leitura, data: posterior.data, origem: posterior.origem } : null,
    salto_maximo: texto4(bem.tipo?.salto_maximo_medidor),
  };
};

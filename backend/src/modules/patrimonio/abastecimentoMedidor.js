/**
 * D-PROD-159 (Patrimônio P1-02) — série do medidor operacional do bem.
 *
 * A leitura registrada num abastecimento vive em `AbastecimentoBem`
 * (`medidor_origem = 'ABASTECIMENTO'`); o abastecimento NUNCA grava colunas de
 * `BemPatrimonial`. A série de um medidor é: o ponto do CADASTRO do bem
 * (`medidor_leitura_atual` em `medidor_data_leitura`) + as leituras dos
 * abastecimentos CONFIRMADOS do MESMO tipo de medidor. Este módulo só lê
 * (sem importar serviços): é usado pelo bem (piso do ajuste, X2) e pelo
 * abastecimento (vizinhos da leitura nova, leitura vigente).
 *
 * D-PROD-202 pôs na série as linhas de MÁQUINA do Lançamento de Atividades; D-PROD-383: saíram com as atividades.
 * ATIVIDADES-E2: as máquinas dos apontamentos dos processos voltam à série (`origem = 'APONTAMENTO'`). Entram as
 * linhas em vigor (linha e apontamento sem `excluido_em`): a leitura FINAL é o ponto da data do apontamento e,
 * como vizinha posterior, conta a INICIAL (a linha cobre o intervalo inicial → final).
 *
 * D-PROD-211: os abastecimentos das DUAS origens (ESTOQUE e EXTERNO, o posto
 * de estrada) entram na série — o filtro é o status e o tipo do medidor, nunca
 * o local de estoque: o combustível do posto também entra no tanque do bem.
 *
 * D-PROD-643: o DIÁRIO da máquina do serviço também entra na série (`origem = 'DIARIO'`): a leitura final do dia e
 * do deslocamento (como vizinha posterior, a inicial) e a leitura do abastecimento. O tipo do medidor é o do cadastro
 * do bem (o diário não copia o tipo): conta o registro cujo bem tem hoje o mesmo tipo pedido.
 *
 * D-PROD-702: a leitura da MANUTENÇÃO do bem também entra (`origem = 'MANUTENCAO'`), pelo tipo de medidor copiado
 * nela. A manutenção não diz em que dia dela a leitura foi feita (pode vir ao lançar ou ao concluir): como anterior
 * vale desde a conclusão (ou a data, enquanto aberta), e como posterior, até a véspera da data. Entre as duas datas ela
 * não barra nenhum lançamento.
 *
 * Ponto = `{ leitura: string(4), data: 'AAAA-MM-DD', origem: 'CADASTRO'|'ABASTECIMENTO'|'APONTAMENTO'|'DIARIO'|'MANUTENCAO',
 *   abastecimento_id: string|null, numero: string|null, linha_maquina_id?: string|null, diario_id?: string|null,
 *   manutencao_id?: string|null }`.
 */

import { dec } from '../financeiro/decimalFinanceiro.js';
import { comoData, diaDe } from './patrimonioComum.js';
import { bancoTemManutencao } from '../manutencao/manutencaoBanco.js';

export const ORIGEM_LEITURA_ABASTECIMENTO = 'ABASTECIMENTO';
export const ORIGEM_LEITURA_APONTAMENTO = 'APONTAMENTO';
export const ORIGEM_LEITURA_DIARIO = 'DIARIO';
export const ORIGEM_LEITURA_MANUTENCAO = 'MANUTENCAO';
export const MEDIDORES_CONTADOR = Object.freeze(['HORIMETRO', 'ODOMETRO', 'CICLOS']);
const CASAS_LEITURA = 4;

/** @param {unknown} tipo */
export const ehContador = (tipo) => typeof tipo === 'string' && MEDIDORES_CONTADOR.includes(tipo);

/**
 * Ponto do cadastro do bem (contador com leitura e data) ou null.
 * @param {any} bem linha de `BemPatrimonial` (medidor_tipo, medidor_leitura_atual, medidor_data_leitura)
 */
export const pontoDoCadastro = (bem) => {
  if (!bem || !ehContador(bem.medidor_tipo)) return null;
  if (bem.medidor_leitura_atual === null || bem.medidor_leitura_atual === undefined || !bem.medidor_data_leitura) return null;
  return {
    leitura: dec(bem.medidor_leitura_atual).toFixed(CASAS_LEITURA),
    data: diaDe(bem.medidor_data_leitura),
    origem: 'CADASTRO',
    abastecimento_id: null,
    numero: null,
  };
};

/** @param {any} r linha de `AbastecimentoBem` (id, numero, medidor_leitura, data_operacional) */
const pontoDoAbastecimento = (r) =>
  r
    ? {
        leitura: dec(r.medidor_leitura).toFixed(CASAS_LEITURA),
        data: diaDe(r.data_operacional),
        origem: ORIGEM_LEITURA_ABASTECIMENTO,
        abastecimento_id: r.id,
        numero: r.numero,
      }
    : null;

const SELECAO_PONTO = Object.freeze({ id: true, numero: true, medidor_leitura: true, data_operacional: true });

/**
 * ATIVIDADES-E2 — ponto de uma máquina de apontamento (a leitura `campo`: final ou inicial, na data do apontamento).
 * @param {any} r linha de `ApontamentoAtividadeMaquina` com `apontamento.data` @param {'leitura_final'|'leitura_inicial'} campo
 */
const pontoDaLinhaMaquina = (r, campo) =>
  r
    ? {
        leitura: dec(r[campo]).toFixed(CASAS_LEITURA),
        data: diaDe(r.apontamento.data),
        origem: ORIGEM_LEITURA_APONTAMENTO,
        abastecimento_id: null,
        numero: null,
        linha_maquina_id: r.id,
        apontamento_id: r.apontamento_atividade_id,
      }
    : null;

const SELECAO_LINHA = Object.freeze({ id: true, apontamento_atividade_id: true, leitura_inicial: true, leitura_final: true, apontamento: { select: { data: true } } });

/**
 * Linhas de máquina EM VIGOR do bem, do mesmo tipo de medidor (a linha e o apontamento sem `excluido_em`).
 * D-PROD-560: só as que têm leitura — a máquina lançada sem horas (leituras nulas) fica fora da série (e o PostgreSQL
 * poria o nulo primeiro no `orderBy desc`).
 * @param {string} clienteId @param {string} bemId @param {string} medidorTipo
 * @param {{ exceto?: string[], data?: Record<string, Date> }} [opcoes]
 */
const ondeLinhasEmVigor = (clienteId, bemId, medidorTipo, { exceto = [], data } = {}) => ({
  cliente_id: clienteId,
  bem_id: bemId,
  medidor_tipo: medidorTipo,
  excluido_em: null,
  leitura_final: { not: null },
  apontamento: { excluido_em: null, ...(data ? { data } : {}) },
  ...(exceto.length ? { id: { notIn: exceto } } : {}),
});

/**
 * D-PROD-643 — ponto de um registro do diário da máquina (a leitura `campo`, na data do registro).
 * @param {any} r linha de `DiarioMaquina` @param {'horimetro_final'|'horimetro_inicial'|'leitura'} campo
 */
const pontoDoDiario = (r, campo) =>
  r
    ? {
        leitura: dec(r[campo]).toFixed(CASAS_LEITURA),
        data: diaDe(r.data),
        origem: ORIGEM_LEITURA_DIARIO,
        abastecimento_id: null,
        numero: null,
        diario_id: r.id,
      }
    : null;

const SELECAO_DIARIO = Object.freeze({ id: true, data: true, horimetro_inicial: true, horimetro_final: true, leitura: true });

/**
 * Os registros do diário do bem com a leitura `campo`, do bem com o medidor `medidorTipo` no cadastro.
 * @param {string} clienteId @param {string} bemId @param {string} medidorTipo @param {string} campo
 * @param {{ exceto?: string[], data?: Record<string, Date>, semExcluidos?: boolean }} [opcoes]
 */
const ondeDiarioComLeitura = (clienteId, bemId, medidorTipo, campo, { exceto = [], data, semExcluidos = false } = {}) => ({
  cliente_id: clienteId,
  bem_id: bemId,
  // D-PROD-644: o registro excluído (exclusão lógica) sai da série; antes da migration a coluna não existe.
  ...(semExcluidos ? { excluido_em: null } : {}),
  [campo]: { not: null },
  maquinaServico: { is: { bem: { is: { medidor_tipo: medidorTipo } } } },
  ...(data ? { data } : {}),
  ...(exceto.length ? { id: { notIn: exceto } } : {}),
});

/**
 * D-PROD-643 — o maior (`desc`) ou o menor (`asc`) ponto do diário do bem entre as leituras `campos`, no filtro de data.
 * @param {any} db @param {string} clienteId @param {string} bemId @param {string} medidorTipo
 * @param {Array<'horimetro_final'|'horimetro_inicial'|'leitura'>} campos @param {'asc'|'desc'} ordem
 * @param {{ exceto?: string[], data?: Record<string, Date> }} [opcoes]
 */
const pontoDoDiarioNaPonta = async (db, clienteId, bemId, medidorTipo, campos, ordem, opcoes = {}) => {
  if (!db.diarioMaquina) return null;
  const semExcluidos = await bancoTemManutencao(db);
  const achados = await Promise.all(
    campos.map(async (campo) => {
      const r = await db.diarioMaquina.findFirst({
        where: ondeDiarioComLeitura(clienteId, bemId, medidorTipo, campo, { ...opcoes, semExcluidos }),
        orderBy: [{ [campo]: ordem }, { data: ordem }, { createdAt: ordem }, { id: ordem }],
        select: SELECAO_DIARIO,
      });
      return pontoDoDiario(r, campo);
    })
  );
  return achados.reduce((a, b) => (ordem === 'desc' ? maiorPonto(a, b) : menorPonto(a, b)), null);
};

/**
 * D-PROD-702 — a maior (`desc`) ou a menor (`asc`) leitura das manutenções em vigor do bem, do mesmo tipo de medidor.
 * `ate`: só as que terminaram até esse dia; `depoisDe`: só as que começaram depois dele.
 * @param {any} db @param {string} clienteId @param {string} bemId @param {string} medidorTipo @param {'asc'|'desc'} ordem
 * @param {{ exceto?: string[], ate?: Date, depoisDe?: Date }} [opcoes]
 */
const pontoDaManutencaoNaPonta = async (db, clienteId, bemId, medidorTipo, ordem, { exceto = [], ate, depoisDe } = {}) => {
  if (!db.manutencaoBem || !(await bancoTemManutencao(db))) return null;
  const r = await db.manutencaoBem.findFirst({
    where: {
      cliente_id: clienteId,
      bem_id: bemId,
      medidor_tipo: medidorTipo,
      excluido_em: null,
      leitura: { not: null },
      ...(ate ? { OR: [{ data_conclusao: { lte: ate } }, { data_conclusao: null, data: { lte: ate } }] } : {}),
      ...(depoisDe ? { data: { gt: depoisDe } } : {}),
      ...(exceto.length ? { id: { notIn: exceto } } : {}),
    },
    orderBy: [{ leitura: ordem }, { data: ordem }, { createdAt: ordem }, { id: ordem }],
    select: { id: true, data: true, data_conclusao: true, leitura: true },
  });
  if (!r) return null;
  return {
    leitura: dec(r.leitura).toFixed(CASAS_LEITURA),
    data: diaDe(ordem === 'desc' ? r.data_conclusao ?? r.data : r.data),
    origem: ORIGEM_LEITURA_MANUTENCAO,
    abastecimento_id: null,
    numero: null,
    manutencao_id: r.id,
  };
};

/** O maior de dois pontos por (leitura, data); empate → o primeiro. Pura. @param {any} a @param {any} b */
export const maiorPonto = (a, b) => {
  if (!a) return b ?? null;
  if (!b) return a;
  const x = dec(a.leitura);
  const y = dec(b.leitura);
  if (y.gt(x)) return b;
  if (x.gt(y)) return a;
  return b.data > a.data ? b : a;
};

/** O menor de dois pontos por (leitura, data); empate → o primeiro. Pura. @param {any} a @param {any} b */
export const menorPonto = (a, b) => {
  if (!a) return b ?? null;
  if (!b) return a;
  const x = dec(a.leitura);
  const y = dec(b.leitura);
  if (y.lt(x)) return b;
  if (x.lt(y)) return a;
  return b.data < a.data ? b : a;
};

/** Filtro comum: abastecimentos CONFIRMADOS com leitura do MESMO tipo de medidor. */
const ondeConfirmadosComLeitura = (clienteId, bemId, medidorTipo, excetoId) => ({
  cliente_id: clienteId,
  bem_id: bemId,
  status: 'CONFIRMADO',
  medidor_tipo: medidorTipo,
  medidor_leitura: { not: null },
  ...(excetoId ? { NOT: { id: excetoId } } : {}),
});

/**
 * Maior leitura OPERACIONAL do bem, do MESMO tipo de medidor: a de abastecimento CONFIRMADO ou a final de uma máquina
 * de apontamento em vigor (ATIVIDADES-E2) (desempate: data desc, createdAt desc, id desc). Sem contador → null.
 * `excetoId` tira um abastecimento; `excetoLinhas`, linhas de máquina.
 * @param {any} db cliente Prisma ou transação
 * @param {string} clienteId @param {string} bemId @param {string|null} medidorTipo
 * D-PROD-643: e a maior leitura do diário da máquina (`excetoDiario` tira registros). D-PROD-702: e a da manutenção.
 * @param {{ excetoId?: string|null, excetoLinhas?: string[], excetoDiario?: string[] }} [opcoes]
 */
export const pisoOperacional = async (db, clienteId, bemId, medidorTipo, { excetoId = null, excetoLinhas = [], excetoDiario = [] } = {}) => {
  if (!ehContador(medidorTipo)) return null;
  const [r, linha, diario, manutencao] = await Promise.all([
    db.abastecimentoBem.findFirst({
      where: ondeConfirmadosComLeitura(clienteId, bemId, medidorTipo, excetoId),
      orderBy: [{ medidor_leitura: 'desc' }, { data_operacional: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      select: SELECAO_PONTO,
    }),
    db.apontamentoAtividadeMaquina.findFirst({
      where: ondeLinhasEmVigor(clienteId, bemId, medidorTipo, { exceto: excetoLinhas }),
      orderBy: [{ leitura_final: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      select: SELECAO_LINHA,
    }),
    pontoDoDiarioNaPonta(db, clienteId, bemId, medidorTipo, ['horimetro_final', 'leitura'], 'desc', { exceto: excetoDiario }),
    pontoDaManutencaoNaPonta(db, clienteId, bemId, medidorTipo, 'desc'),
  ]);
  return maiorPonto(maiorPonto(maiorPonto(pontoDoAbastecimento(r), pontoDaLinhaMaquina(linha, 'leitura_final')), diario), manutencao);
};

/**
 * Vizinhos de `dia` entre os abastecimentos CONFIRMADOS com leitura e as máquinas de apontamento em vigor
 * (ATIVIDADES-E2): anterior = maior leitura com data <= dia (a FINAL da máquina); posterior = menor leitura com
 * data > dia (a INICIAL da máquina). `excetoLinhas` tira linhas de máquina da conta.
 * @param {any} db @param {string} clienteId @param {string} bemId @param {string} medidorTipo @param {string} dia AAAA-MM-DD
 * D-PROD-643: e o diário da máquina (anterior: a final ou a leitura; posterior: a inicial ou a leitura).
 * D-PROD-702: e a manutenção do bem (`excetoManutencao` tira registros).
 * D-PROD-760: `excetoAbastecimento` tira o próprio registro (a correção).
 * @param {{ excetoLinhas?: string[], excetoDiario?: string[], excetoManutencao?: string[], excetoAbastecimento?: string|null }} [opcoes]
 * @returns {Promise<{ anterior: any, posterior: any }>}
 */
export const pontosVizinhos = async (db, clienteId, bemId, medidorTipo, dia, { excetoLinhas = [], excetoDiario = [], excetoManutencao = [], excetoAbastecimento = null } = {}) => {
  if (!ehContador(medidorTipo)) return { anterior: null, posterior: null };
  const base = ondeConfirmadosComLeitura(clienteId, bemId, medidorTipo, excetoAbastecimento);
  const [anterior, posterior, linhaAntes, linhaDepois, diarioAntes, diarioDepois, manutencaoAntes, manutencaoDepois] = await Promise.all([
    db.abastecimentoBem.findFirst({
      where: { ...base, data_operacional: { lte: comoData(dia) } },
      orderBy: [{ medidor_leitura: 'desc' }, { data_operacional: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      select: SELECAO_PONTO,
    }),
    db.abastecimentoBem.findFirst({
      where: { ...base, data_operacional: { gt: comoData(dia) } },
      orderBy: [{ medidor_leitura: 'asc' }, { data_operacional: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      select: SELECAO_PONTO,
    }),
    db.apontamentoAtividadeMaquina.findFirst({
      where: ondeLinhasEmVigor(clienteId, bemId, medidorTipo, { exceto: excetoLinhas, data: { lte: comoData(dia) } }),
      orderBy: [{ leitura_final: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      select: SELECAO_LINHA,
    }),
    db.apontamentoAtividadeMaquina.findFirst({
      where: ondeLinhasEmVigor(clienteId, bemId, medidorTipo, { exceto: excetoLinhas, data: { gt: comoData(dia) } }),
      orderBy: [{ leitura_inicial: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      select: SELECAO_LINHA,
    }),
    pontoDoDiarioNaPonta(db, clienteId, bemId, medidorTipo, ['horimetro_final', 'leitura'], 'desc', { exceto: excetoDiario, data: { lte: comoData(dia) } }),
    pontoDoDiarioNaPonta(db, clienteId, bemId, medidorTipo, ['horimetro_inicial', 'horimetro_final', 'leitura'], 'asc', { exceto: excetoDiario, data: { gt: comoData(dia) } }),
    pontoDaManutencaoNaPonta(db, clienteId, bemId, medidorTipo, 'desc', { exceto: excetoManutencao, ate: comoData(dia) }),
    pontoDaManutencaoNaPonta(db, clienteId, bemId, medidorTipo, 'asc', { exceto: excetoManutencao, depoisDe: comoData(dia) }),
  ]);
  return {
    anterior: maiorPonto(maiorPonto(maiorPonto(pontoDoAbastecimento(anterior), pontoDaLinhaMaquina(linhaAntes, 'leitura_final')), diarioAntes), manutencaoAntes),
    posterior: menorPonto(menorPonto(menorPonto(pontoDoAbastecimento(posterior), pontoDaLinhaMaquina(linhaDepois, 'leitura_inicial')), diarioDepois), manutencaoDepois),
  };
};

/**
 * Os trechos de horas (ou km) já lançados NO dia: as máquinas de apontamento e o diário, em vigor. É o que uma máquina
 * lançada no mesmo dia não pode repetir. O diário só com a leitura final não diz onde começou: `inicial` nula.
 * @param {any} db @param {string} clienteId @param {string} bemId @param {string} medidorTipo @param {string} dia AAAA-MM-DD
 * @param {{ excetoLinhas?: string[] }} [opcoes]
 * @returns {Promise<Array<{ inicial: string|null, ponto: any }>>} `ponto`: a leitura final do trecho
 */
export const trechosDoDia = async (db, clienteId, bemId, medidorTipo, dia, { excetoLinhas = [] } = {}) => {
  if (!ehContador(medidorTipo)) return [];
  const data = { equals: comoData(dia) };
  const [linhas, registros] = await Promise.all([
    db.apontamentoAtividadeMaquina.findMany({ where: ondeLinhasEmVigor(clienteId, bemId, medidorTipo, { exceto: excetoLinhas, data }), select: SELECAO_LINHA }),
    db.diarioMaquina
      ? db.diarioMaquina.findMany({ where: ondeDiarioComLeitura(clienteId, bemId, medidorTipo, 'horimetro_final', { data, semExcluidos: await bancoTemManutencao(db) }), select: SELECAO_DIARIO })
      : [],
  ]);
  const inicio = (/** @type {any} */ v) => (v === null || v === undefined ? null : dec(v).toFixed(CASAS_LEITURA));
  return [
    ...linhas.map((/** @type {any} */ l) => ({ inicial: inicio(l.leitura_inicial), ponto: pontoDaLinhaMaquina(l, 'leitura_final') })),
    ...registros.map((/** @type {any} */ d) => ({ inicial: inicio(d.horimetro_inicial), ponto: pontoDoDiario(d, 'horimetro_final') })),
  ];
};

/**
 * Leitura VIGENTE = maior entre cadastro e operacional por (leitura, data);
 * empate total → ABASTECIMENTO. Pura.
 * @param {any} cadastro ponto|null @param {any} operacional ponto|null
 */
export const leituraVigente = (cadastro, operacional) => {
  if (!cadastro) return operacional ?? null;
  if (!operacional) return cadastro;
  const a = dec(cadastro.leitura);
  const b = dec(operacional.leitura);
  if (a.gt(b)) return cadastro;
  if (b.gt(a)) return operacional;
  return cadastro.data > operacional.data ? cadastro : operacional;
};

/** Dois pontos (ou null) são o mesmo ponto da série. Pura. */
export const pontosIguais = (a, b) => {
  if (!a || !b) return a === b || (!a && !b);
  return (
    a.leitura === b.leitura &&
    a.data === b.data &&
    a.origem === b.origem &&
    (a.abastecimento_id ?? null) === (b.abastecimento_id ?? null) &&
    (a.linha_maquina_id ?? null) === (b.linha_maquina_id ?? null) &&
    (a.diario_id ?? null) === (b.diario_id ?? null) &&
    (a.manutencao_id ?? null) === (b.manutencao_id ?? null)
  );
};

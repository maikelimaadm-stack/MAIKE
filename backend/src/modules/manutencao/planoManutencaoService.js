/**
 * D-PROD-644 — plano de manutenção PREVENTIVA do bem (ex.: "Troca de óleo" a cada 250 h ou 180 dias).
 *
 * - O intervalo é pelo medidor do bem (na unidade do CADASTRO do bem: h, km…; nunca fixo em horas) e/ou em dias; pelo
 *   menos um dos dois. Plano por medidor exige bem com medidor contador (horímetro, odômetro ou ciclos).
 * - A base da próxima é a última leitura e a última data. Sem elas na criação, entram a leitura vigente do bem e a data
 *   de hoje na fazenda. A manutenção que cumpre o plano (`plano_id`) o reprograma: a base passa a ser a da manutenção
 *   mais recente do plano (`reprogramarPlano`).
 * - D-PROD-703: a base que a PESSOA informou (na criação ou ao alterar o plano) fica guardada à parte (`base_leitura` e
 *   `base_data`). Excluída a única manutenção do plano, ele volta a ela. Plano antigo, sem base guardada, fica como estava.
 * - A situação (GET) é calculada: a próxima leitura e a próxima data, e se está VENCIDO, PROXIMO (faltam 10% do
 *   intervalo ou menos) ou EM_DIA, pela leitura vigente do bem (cadastro, abastecimentos, máquinas dos lançamentos e
 *   leituras das manutenções).
 * - Excluir = `ativo` false (a linha fica). A fazenda sai do bem; o cliente e o usuário, da sessão.
 */

import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { criarComIdDoAparelho, idDoAparelhoDe } from '../../shared/idempotency/idDoAparelho.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { TRANSACAO_CURTA, emTransacao } from '../../shared/prisma/transacaoConcorrente.js';
import { Dec } from '../financeiro/decimalFinanceiro.js';
import { hojeDaEmpresa } from '../rebanhoLedger/rebanhoLedgerTempo.js';
import { exigirEmpresaDoTenant } from '../gestao/gestaoComum.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { buscarNomeDoUsuario } from '../processosArea/processoAreaRepository.js';
import { ehContador, leituraVigente, pisoOperacional, pontoDoCadastro } from '../patrimonio/abastecimentoMedidor.js';
import { exigirManutencaoNoBanco, manutencaoInvalida } from './manutencaoBanco.js';
import { guardarNaLixeira } from '../lixeira/lixeiraGuardar.js';

/** Naturezas do bem que recebem manutenção. */
export const NATUREZAS_MANUTENCAO = Object.freeze(['MAQUINA', 'VEICULO', 'IMPLEMENTO']);
/** "Perto de vencer": faltam 10% do intervalo ou menos. */
export const FRACAO_PERTO = 0.1;
const CASAS = 4;

/** `AAAA-MM-DD` de uma data pura do banco. @param {Date|null|undefined} d */
export const dataPura = (d) => (d ? d.toISOString().slice(0, 10) : null);
/** `AAAA-MM-DD` → Date do `@db.Date`. @param {string} d */
export const paraData = (d) => new Date(`${d}T00:00:00.000Z`);
/** Decimal do banco em texto com as casas, ou nulo. @param {any} v @param {number} [casas] */
export const textoDecimal = (v, casas = CASAS) => (v === null || v === undefined ? null : new Dec(v.toString()).toFixed(casas));
/** O campo veio com valor. @param {unknown} v */
export const informado = (v) => v !== undefined && v !== null && v !== '';
/** Texto aparado (até `max`) ou nulo. @param {unknown} v @param {number} max */
export const textoOuNulo = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
/** Dias entre duas datas `AAAA-MM-DD` (b - a). @param {string} a @param {string} b */
const diasEntre = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
/** A data `d` mais `n` dias. @param {string} d @param {number} n */
const somarDias = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** O plano ou o bem de outro tenant ou inexistente é "não encontrado" (sem oráculo). */
export const planoNaoEncontrado = (field = 'id') =>
  new AppError('APONTAMENTO_ATIVIDADE_NOT_FOUND', 'o plano de manutenção não foi encontrado', { details: { field, reason: 'plano_inexistente' } });

const SELECAO_BEM = Object.freeze({
  id: true,
  empresa_id: true,
  nome: true,
  natureza: true,
  ativo: true,
  medidor_tipo: true,
  medidor_unidade: true,
  medidor_leitura_atual: true,
  medidor_data_leitura: true,
});

/**
 * O bem da fazenda que recebe manutenção (máquina, veículo ou implemento).
 * @param {any} tx @param {string} cli @param {string} empresaId @param {string} bemId @param {{ exigirAtivo?: boolean }} [opcoes]
 */
export const carregarBemDaManutencao = async (tx, cli, empresaId, bemId, { exigirAtivo = true } = {}) => {
  const bem = await tx.bemPatrimonial.findFirst({ where: { cliente_id: cli, empresa_id: empresaId, id: bemId }, select: SELECAO_BEM });
  if (!bem || !NATUREZAS_MANUTENCAO.includes(bem.natureza)) {
    throw manutencaoInvalida('bem_invalido', 'a máquina não foi encontrada nesta fazenda (máquina, veículo ou implemento)', { field: 'bem_id' });
  }
  if (exigirAtivo && !bem.ativo) throw manutencaoInvalida('bem_inativo', 'a máquina está inativa', { field: 'bem_id' });
  return bem;
};

/**
 * A leitura vigente do bem, na unidade do cadastro: o maior entre o cadastro e a série operacional (abastecimentos,
 * máquinas dos lançamentos, diário e manutenções). Sem medidor contador → null.
 * @param {any} db @param {string} cli @param {Record<string, any>} bem
 * @returns {Promise<string|null>}
 */
export const leituraAtualDoBem = async (db, cli, bem) => {
  if (!ehContador(bem.medidor_tipo)) return null;
  const vigente = leituraVigente(pontoDoCadastro(bem), await pisoOperacional(db, cli, bem.id, bem.medidor_tipo));
  return vigente ? new Dec(vigente.leitura).toFixed(CASAS) : null;
};

/**
 * A situação calculada do plano. Pura.
 * @param {Record<string, any>} p o plano (decimais do banco) @param {{ leituraAtual: string|null, hoje: string }} agora
 */
export const situacaoDoPlano = (p, { leituraAtual, hoje }) => {
  const intervaloMed = p.intervalo_medidor === null || p.intervalo_medidor === undefined ? null : new Dec(p.intervalo_medidor.toString());
  const base = p.ultima_leitura === null || p.ultima_leitura === undefined ? null : new Dec(p.ultima_leitura.toString());
  const proximaLeitura = intervaloMed && base ? base.plus(intervaloMed) : null;
  const ultimaData = dataPura(p.ultima_data);
  const proximaData = p.intervalo_dias && ultimaData ? somarDias(ultimaData, p.intervalo_dias) : null;
  const faltamMedidor = proximaLeitura && leituraAtual !== null ? proximaLeitura.minus(new Dec(leituraAtual)) : null;
  const faltamDias = proximaData ? diasEntre(hoje, proximaData) : null;
  const vencido = (faltamMedidor !== null && faltamMedidor.lte(0)) || (faltamDias !== null && faltamDias <= 0);
  const perto =
    (faltamMedidor !== null && intervaloMed !== null && faltamMedidor.lte(intervaloMed.times(FRACAO_PERTO))) ||
    (faltamDias !== null && p.intervalo_dias && faltamDias <= Math.ceil(p.intervalo_dias * FRACAO_PERTO));
  return {
    leitura_atual: leituraAtual,
    proxima_leitura: proximaLeitura ? proximaLeitura.toFixed(CASAS) : null,
    proxima_data: proximaData,
    faltam_medidor: faltamMedidor ? faltamMedidor.toFixed(CASAS) : null,
    faltam_dias: faltamDias,
    situacao: vencido ? 'VENCIDO' : perto ? 'PROXIMO' : 'EM_DIA',
  };
};

/** @param {Record<string, any>} p @param {ReturnType<typeof situacaoDoPlano>} [s] */
export const comoPlanoPublico = (p, s) => ({
  id: p.id,
  empresa_id: p.empresa_id,
  bem_id: p.bem_id,
  bem_nome: p.bem?.nome ?? null,
  nome: p.nome,
  medidor_tipo: p.medidor_tipo ?? null,
  medidor_unidade: p.medidor_unidade ?? null,
  intervalo_medidor: textoDecimal(p.intervalo_medidor),
  intervalo_dias: p.intervalo_dias ?? null,
  ultima_leitura: textoDecimal(p.ultima_leitura),
  ultima_data: dataPura(p.ultima_data),
  observacao: p.observacao ?? null,
  ativo: Boolean(p.ativo),
  usuario_nome: p.usuario_nome,
  createdAt: p.createdAt instanceof Date ? p.createdAt.toISOString() : p.createdAt,
  updatedAt: p.updatedAt instanceof Date ? p.updatedAt.toISOString() : p.updatedAt,
  ...(s ?? {}),
});

const SELECAO_PLANO = Object.freeze({
  id: true,
  empresa_id: true,
  bem_id: true,
  nome: true,
  medidor_tipo: true,
  medidor_unidade: true,
  intervalo_medidor: true,
  intervalo_dias: true,
  ultima_leitura: true,
  ultima_data: true,
  observacao: true,
  ativo: true,
  usuario_nome: true,
  createdAt: true,
  updatedAt: true,
  base_leitura: true,
  base_data: true,
  bem: { select: SELECAO_BEM },
});

/**
 * O plano com a situação calculada.
 * @param {any} db @param {string} cli @param {Record<string, any>} p @param {string} hoje
 */
const comSituacao = async (db, cli, p, hoje) => comoPlanoPublico(p, situacaoDoPlano(p, { leituraAtual: await leituraAtualDoBem(db, cli, p.bem), hoje }));

/**
 * Reprograma o plano pela manutenção em vigor mais recente que o cumpre: a última data é a da conclusão (ou a da
 * manutenção) e a última leitura é a dela. Sem leitura nela, vale a maior entre a da última manutenção que tem leitura e a
 * base que a pessoa informou: a leitura apagada ou excluída deixa de contar. Sem nenhuma manutenção, o plano volta à base;
 * plano antigo, sem base guardada nem outra leitura, fica como está.
 * @param {any} tx @param {string} cli @param {string|null|undefined} planoId
 */
export const reprogramarPlano = async (tx, cli, planoId) => {
  if (!planoId) return;
  // Trava o plano antes de ler a manutenção mais recente: duas correções ao mesmo tempo reprogramam uma de cada vez.
  await tx.$queryRaw`SELECT id FROM "PlanoManutencaoBem" WHERE cliente_id = ${cli} AND id = ${planoId} FOR UPDATE`;
  const emVigor = { cliente_id: cli, plano_id: planoId, excluido_em: null };
  const orderBy = [{ data: /** @type {const} */ ('desc') }, { createdAt: /** @type {const} */ ('desc') }];
  const m = await tx.manutencaoBem.findFirst({ where: emVigor, orderBy, select: { data: true, data_conclusao: true, leitura: true } });
  const chave = { cliente_id_id: { cliente_id: cli, id: planoId } };
  /** @type {Record<string, any>} */
  const campos = m ? { ultima_data: m.data_conclusao ?? m.data } : {};
  if (m && m.leitura !== null) campos.ultima_leitura = m.leitura;
  else {
    const p = await tx.planoManutencaoBem.findUnique({ where: chave, select: { base_leitura: true, base_data: true } });
    const comLeitura = m ? await tx.manutencaoBem.findFirst({ where: { ...emVigor, NOT: { leitura: null } }, orderBy, select: { leitura: true } }) : null;
    if (!m && !p?.base_data) return;
    if (!m) campos.ultima_data = p.base_data;
    const base = p?.base_leitura ?? null;
    if (comLeitura) campos.ultima_leitura = base !== null && new Dec(base.toString()).gt(new Dec(comLeitura.leitura.toString())) ? base : comLeitura.leitura;
    else if (p?.base_data) campos.ultima_leitura = base;
  }
  await tx.planoManutencaoBem.update({ where: chave, data: campos, select: { id: true } });
};

/**
 * D-PROD-703 — a base a guardar quando a pessoa altera o plano. O formulário manda a última leitura e a última data mesmo
 * sem mexer nelas, e elas podem ter vindo de uma manutenção: só o que MUDOU de valor vira base. Plano antigo (sem base)
 * guarda as duas na primeira vez que a pessoa mudar uma delas. Pura.
 * @param {Record<string, any>} antes o plano como estava @param {Record<string, any>} campos o que será gravado
 * @returns {{ base_leitura?: any, base_data?: Date|null }}
 */
export const baseInformada = (antes, campos) => {
  const mudouLeitura = campos.ultima_leitura !== undefined && textoDecimal(campos.ultima_leitura) !== textoDecimal(antes.ultima_leitura);
  const mudouData = campos.ultima_data !== undefined && dataPura(campos.ultima_data) !== dataPura(antes.ultima_data);
  if (!mudouLeitura && !mudouData) return {};
  const semBase = !antes.base_data;
  return {
    ...(mudouLeitura || semBase ? { base_leitura: mudouLeitura ? campos.ultima_leitura : antes.ultima_leitura } : {}),
    ...(mudouData || semBase ? { base_data: mudouData ? campos.ultima_data : antes.ultima_data } : {}),
  };
};

/**
 * Confere o intervalo (pelo menos um; positivos) e o medidor do bem. Devolve os campos do intervalo para gravar.
 * @param {Record<string, any>} e @param {Record<string, any>} bem
 */
const conferirIntervalo = (e, bem) => {
  const med = informado(e.intervalo_medidor) ? new Dec(String(e.intervalo_medidor)) : null;
  const dias = informado(e.intervalo_dias) ? Number(e.intervalo_dias) : null;
  if (!med && !dias) throw manutencaoInvalida('intervalo_obrigatorio', 'o plano precisa do intervalo pelo medidor ou em dias', { field: 'intervalo_medidor' });
  if (med && !med.gt(0)) throw manutencaoInvalida('intervalo_invalido', 'o intervalo pelo medidor deve ser maior que zero', { field: 'intervalo_medidor' });
  if (dias !== null && !(Number.isInteger(dias) && dias > 0)) throw manutencaoInvalida('intervalo_invalido', 'o intervalo em dias deve ser um número inteiro maior que zero', { field: 'intervalo_dias' });
  if (med && !ehContador(bem.medidor_tipo)) {
    throw manutencaoInvalida('bem_sem_medidor', 'a máquina não tem medidor no cadastro (horímetro, odômetro ou ciclos): use o intervalo em dias', { field: 'intervalo_medidor' });
  }
  return { med, dias };
};

/**
 * Lista os planos ativos da fazenda (filtro opcional: o bem), com a situação.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{ empresa_id: string, bem_id?: string }} filtros
 */
export const listarPlanos = async (contexto, filtros) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const prisma = getPrismaClient();
  await exigirManutencaoNoBanco(prisma);
  const empresaId = await exigirEmpresaDoTenant(prisma, cli, filtros.empresa_id);
  /** @type {Record<string, any>} */
  const where = { cliente_id: cli, empresa_id: empresaId, ativo: true };
  if (filtros.bem_id) where.bem_id = String(filtros.bem_id);
  const planos = await prisma.planoManutencaoBem.findMany({ where, select: SELECAO_PLANO, orderBy: [{ nome: 'asc' }, { createdAt: 'asc' }] });
  const { hoje } = await hojeDaEmpresa(prisma, cli, empresaId);
  return Promise.all(planos.map((p) => comSituacao(prisma, cli, p, hoje)));
};

/**
 * Os planos ativos com a situação de hoje, numa conexão já aberta (a plataforma lê dentro da transação dela, um por vez).
 * @param {any} tx @param {{ clienteId: string, empresaId: string, bemId?: string|null, hoje: string, limite: number }} f
 */
export const lerPlanosComSituacao = async (tx, { clienteId, empresaId, bemId = null, hoje, limite }) => {
  const planos = await tx.planoManutencaoBem.findMany({
    where: { cliente_id: clienteId, empresa_id: empresaId, ativo: true, ...(bemId ? { bem_id: bemId } : {}) }, select: SELECAO_PLANO, orderBy: { id: 'asc' }, take: limite,
  });
  /** @type {Map<string, string|null>} */
  const leituras = new Map();
  const prontos = [];
  for (const p of planos) {
    if (!leituras.has(p.bem_id)) leituras.set(p.bem_id, await leituraAtualDoBem(tx, clienteId, p.bem));
    prontos.push(comoPlanoPublico(p, situacaoDoPlano(p, { leituraAtual: leituras.get(p.bem_id) ?? null, hoje })));
  }
  return prontos;
};

/**
 * Criar o plano do bem. Com o id gerado no aparelho, repetir a MESMA criação (a resposta se perdeu com o sinal fraco)
 * devolve o plano já criado, como os outros cadastros (D-PROD-308); o plano excluído no meio não volta.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {Record<string, any>} entrada
 */
export const criarPlano = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const prisma = getPrismaClient();
  await exigirManutencaoNoBanco(prisma);
  const { registro } = await criarComIdDoAparelho({
    id: idDoAparelhoDe(entrada?.id),
    clienteId: cli,
    entidade: 'PlanoManutencaoBem',
    buscar: async (id) => {
      const p = await prisma.planoManutencaoBem.findUnique({ where: { id }, select: { ...SELECAO_PLANO, cliente_id: true } });
      if (!p) return null;
      if (p.cliente_id !== cli || !p.ativo) return { cliente_id: p.cliente_id, excluido: !p.ativo, registro: null };
      const { hoje } = await hojeDaEmpresa(prisma, cli, p.empresa_id);
      return { cliente_id: cli, registro: await comSituacao(prisma, cli, p, hoje) };
    },
    criar: (id) => criarPlanoComId(contexto, entrada, id),
  });
  return registro;
};

/** @param {any} contexto @param {Record<string, any>} entrada @param {string|null} idDoAparelho */
const criarPlanoComId = async (contexto, entrada, idDoAparelho) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  return emTransacao(TRANSACAO_CURTA, async (tx) => {
    const empresaId = await exigirEmpresaDoTenant(tx, cli, entrada.empresa_id);
    const bem = await carregarBemDaManutencao(tx, cli, empresaId, String(entrada.bem_id));
    const { med, dias } = conferirIntervalo(entrada, bem);
    const { hoje } = await hojeDaEmpresa(tx, cli, empresaId);
    const ultimaData = informado(entrada.ultima_data) ? String(entrada.ultima_data) : hoje;
    if (ultimaData > hoje) throw manutencaoInvalida('data_futura', `a última data ${ultimaData} é depois de hoje (${hoje}) na fazenda`, { field: 'ultima_data' });
    const ultimaLeitura = informado(entrada.ultima_leitura) ? String(entrada.ultima_leitura) : med ? await leituraAtualDoBem(tx, cli, bem) : null;
    if (informado(entrada.ultima_leitura) && !ehContador(bem.medidor_tipo)) {
      throw manutencaoInvalida('bem_sem_medidor', 'a máquina não tem medidor no cadastro', { field: 'ultima_leitura' });
    }
    const usuario = await buscarNomeDoUsuario(tx, cli, auth.usuarioId);
    const criado = await tx.planoManutencaoBem.create({
      data: {
        ...(idDoAparelho ? { id: idDoAparelho } : {}),
        cliente_id: cli,
        empresa_id: empresaId,
        bem_id: bem.id,
        nome: String(entrada.nome).trim().slice(0, 120),
        medidor_tipo: ehContador(bem.medidor_tipo) ? bem.medidor_tipo : null,
        medidor_unidade: ehContador(bem.medidor_tipo) ? bem.medidor_unidade ?? null : null,
        intervalo_medidor: med ? med.toFixed(CASAS) : null,
        intervalo_dias: dias,
        ultima_leitura: ultimaLeitura,
        ultima_data: paraData(ultimaData),
        base_leitura: ultimaLeitura,
        base_data: paraData(ultimaData),
        observacao: textoOuNulo(entrada.observacao, 2000),
        ativo: true,
        usuario_id: auth.usuarioId,
        usuario_nome: String(usuario?.nome || usuario?.login || auth.login || auth.usuarioId).trim().slice(0, 255),
      },
      select: SELECAO_PLANO,
    });
    await registrarEvento(contexto, { acao: 'create', entidade: 'PlanoManutencaoBem', entidadeId: criado.id, dadosNovos: comoPlanoPublico(criado) }, tx);
    return comSituacao(tx, cli, criado, hoje);
  });
};

/**
 * Alterar o plano (o próprio registro): nome, intervalos, base e observação. `ativo: false` desliga (o DELETE).
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} id @param {Record<string, any>} entrada
 */
export const alterarPlano = async (contexto, id, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  await exigirManutencaoNoBanco(getPrismaClient(), 'id');
  return emTransacao(TRANSACAO_CURTA, async (tx) => {
    await tx.$queryRaw`SELECT id FROM "PlanoManutencaoBem" WHERE cliente_id = ${cli} AND id = ${id} FOR UPDATE`;
    const p = await tx.planoManutencaoBem.findFirst({ where: { cliente_id: cli, id }, select: SELECAO_PLANO });
    if (!p || !p.ativo) throw planoNaoEncontrado();
    const junto = {
      intervalo_medidor: entrada.intervalo_medidor !== undefined ? entrada.intervalo_medidor : textoDecimal(p.intervalo_medidor),
      intervalo_dias: entrada.intervalo_dias !== undefined ? entrada.intervalo_dias : p.intervalo_dias,
    };
    const { med, dias } = conferirIntervalo(junto, p.bem);
    const { hoje } = await hojeDaEmpresa(tx, cli, p.empresa_id);
    /** @type {Record<string, any>} */
    const campos = { intervalo_medidor: med ? med.toFixed(CASAS) : null, intervalo_dias: dias };
    if (entrada.nome !== undefined) campos.nome = String(entrada.nome).trim().slice(0, 120);
    if (entrada.observacao !== undefined) campos.observacao = textoOuNulo(entrada.observacao, 2000);
    if (entrada.ultima_data !== undefined && entrada.ultima_data !== null) {
      if (String(entrada.ultima_data) > hoje) throw manutencaoInvalida('data_futura', `a última data é depois de hoje (${hoje}) na fazenda`, { field: 'ultima_data' });
      campos.ultima_data = paraData(String(entrada.ultima_data));
    }
    if (entrada.ultima_leitura !== undefined) {
      if (informado(entrada.ultima_leitura) && !ehContador(p.bem.medidor_tipo)) throw manutencaoInvalida('bem_sem_medidor', 'a máquina não tem medidor no cadastro', { field: 'ultima_leitura' });
      campos.ultima_leitura = informado(entrada.ultima_leitura) ? String(entrada.ultima_leitura) : null;
    }
    if (med && campos.ultima_leitura === undefined && p.ultima_leitura === null) campos.ultima_leitura = await leituraAtualDoBem(tx, cli, p.bem);
    Object.assign(campos, baseInformada(p, campos));
    const salvo = await tx.planoManutencaoBem.update({ where: { cliente_id_id: { cliente_id: cli, id } }, data: campos, select: SELECAO_PLANO });
    await registrarEvento(contexto, { acao: 'update', entidade: 'PlanoManutencaoBem', entidadeId: id, dadosAnteriores: comoPlanoPublico(p), dadosNovos: comoPlanoPublico(salvo) }, tx);
    return comSituacao(tx, cli, salvo, hoje);
  });
};

/**
 * Desligar o plano (exclusão lógica: `ativo` false; a linha e as manutenções que o cumpriram ficam).
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} id
 */
export const desativarPlano = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  await exigirManutencaoNoBanco(getPrismaClient(), 'id');
  return emTransacao(TRANSACAO_CURTA, async (tx) => {
    // A trava vem antes da leitura: dois pedidos juntos não põem o mesmo plano duas vezes na lixeira (D-PROD-730).
    await tx.$queryRaw`SELECT id FROM "PlanoManutencaoBem" WHERE cliente_id = ${cli} AND id = ${id} FOR UPDATE`;
    const p = await tx.planoManutencaoBem.findFirst({ where: { cliente_id: cli, id }, select: { id: true, ativo: true, nome: true, bem_id: true, empresa_id: true, bem: { select: { nome: true } } } });
    if (!p || !p.ativo) throw planoNaoEncontrado();
    await guardarNaLixeira(contexto, tx, { entidade: 'PlanoManutencaoBem', id, nome: `${p.nome} · ${p.bem.nome}`, empresaId: p.empresa_id });
    await tx.planoManutencaoBem.update({ where: { cliente_id_id: { cliente_id: cli, id } }, data: { ativo: false }, select: { id: true } });
    await registrarEvento(contexto, { acao: 'delete', entidade: 'PlanoManutencaoBem', entidadeId: id, dadosAnteriores: { nome: p.nome, bem_id: p.bem_id, ativo: true }, dadosNovos: { ativo: false } }, tx);
    return { ok: true };
  });
};

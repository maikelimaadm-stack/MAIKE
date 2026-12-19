/**
 * MAK IA P10 (D-PROD-633) — primeiro conector: extrato bancário enviado pela pessoa (OFX ou CSV). Só leitura.
 *
 * Contrato (um conector por vez, 05_Operacao "Banco"): fonte = arquivo que a pessoa exportou do banco; escopo = leitura;
 * autorização por empresa com validade (até 90 dias), revogável; unidade = BRL e datas do extrato; efeito = NENHUM.
 * - Importação idempotente: cada lançamento tem uma chave (FITID do OFX ou hash de data, valor, descrição e ordem no
 *   arquivo); importar o mesmo arquivo de novo não repete.
 * - Reconciliação só sugere: débito procura título a PAGAR, crédito a RECEBER, em aberto, com o saldo igual ao valor e
 *   vencimento a até 5 dias. Um só = `sugerido`; dois ou mais iguais = `revisar`; nenhum = `sem_par`. Nunca baixa título,
 *   nunca paga, nunca move dinheiro.
 * - Lacunas relatadas: linha ilegível, moeda diferente de BRL, data inválida, repetida no próprio arquivo.
 * - Conta identificada por um apelido (não pelo número). Revogar a autorização para a ingestão; o registro fica.
 * - Registro append-only no AuditLog (`ConectorAutorizacao`, `ConectorExtrato`). Sem migração.
 */

import { createHash } from 'node:crypto';

import { getPrismaClient } from '../../database/prismaClient.js';
import { AppError } from '../../shared/errors/AppError.js';
import { exigirEmpresaDoTenant, travarEscopo } from '../gestao/gestaoComum.js';

export const CONECTOR = Object.freeze({
  id: 'extrato_bancario',
  versao: 1,
  fonte: 'arquivo OFX ou CSV exportado pela pessoa',
  escopo: Object.freeze(['leitura']),
  unidades: Object.freeze({ valor: 'BRL', data: 'AAAA-MM-DD' }),
  efeitos: Object.freeze([]),
  validade_max_dias: 90,
});
export const ENTIDADE_AUTORIZACAO = 'ConectorAutorizacao';
export const ENTIDADE_EXTRATO = 'ConectorExtrato';
export const MAX_CONTEUDO = 1024 * 1024;
export const MAX_LANCAMENTOS = 2000;
export const JANELA_DIAS = 5;

const ligado = () => String(process.env.MAK_IA_CONECTORES_ENABLED ?? '').trim() === 'true';
const desligado = () => new AppError('ASSISTENTE_CONECTORES_DESLIGADOS', 'os conectores do assistente não estão ligados neste servidor');
const invalido = (campo, msg) => new AppError('REQUEST_VALIDATION_FAILED', msg, { details: { field: campo } });
const sha = (s) => createHash('sha256').update(s).digest('hex');

/** @param {string} clienteId @param {string|null} usuarioId @param {string} entidade @param {string} id @param {string} acao @param {any} dados */
const linha = (clienteId, usuarioId, entidade, id, acao, dados) => ({
  cliente_id: clienteId,
  usuario_id: usuarioId,
  acao,
  entidade,
  entidade_id: id,
  dados_anteriores: null,
  dados_novos: dados,
  request_id: 'conector-extrato',
});

/** Apelido da conta: curto e sem número de conta. @param {unknown} apelido */
export const conferirApelido = (apelido) => {
  const a = String(apelido ?? '').trim();
  if (!a || a.length > 40) throw invalido('conta', 'dê um apelido curto à conta (até 40 letras)');
  if (/\d{5,}/.test(a.replace(/[\s.-]/g, ''))) throw invalido('conta', 'use um apelido para a conta, não o número dela');
  return a;
};

/** @param {string} valor */
const numeroBr = (valor) => {
  const v = String(valor).trim().replace(/\s/g, '').replace(/^R\$/, '');
  const normal = /,\d{1,2}$/.test(v) ? v.replace(/\./g, '').replace(',', '.') : v.replace(/,/g, '');
  const n = Number(normal);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
};

/** @param {string} d */
const dataIso = (d) => {
  const t = String(d).trim();
  let m = /^(\d{4})(\d{2})(\d{2})/.exec(t) ?? /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  let ano;
  let mes;
  let dia;
  if (m) [, ano, mes, dia] = m;
  else {
    m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(t);
    if (!m) return null;
    [, dia, mes, ano] = m;
  }
  const iso = `${ano}-${mes}-${dia}`;
  const dt = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(+dt) || dt.toISOString().slice(0, 10) !== iso ? null : iso;
};

/**
 * Lê o arquivo (pura). Devolve lançamentos e lacunas; nada é gravado.
 * @param {'ofx'|'csv'} formato @param {string} conteudo
 */
export const lerExtrato = (formato, conteudo) => {
  /** @type {Array<{ chave: string, data: string, valor: number, descricao: string }>} */
  const lancamentos = [];
  /** @type {Array<{ linha: number|null, motivo: string }>} */
  const lacunas = [];
  const vistos = new Set();
  const somar = (chaveBase, data, valor, descricao, n) => {
    const chave = chaveBase ?? sha(`${data}|${valor}|${descricao}|${n}`).slice(0, 32);
    if (vistos.has(chave)) {
      lacunas.push({ linha: n, motivo: 'repetido_no_arquivo' });
      return;
    }
    vistos.add(chave);
    lancamentos.push({ chave, data, valor, descricao: descricao.slice(0, 120) });
  };
  if (formato === 'ofx') {
    const moeda = /<CURDEF>\s*([A-Z]{3})/i.exec(conteudo)?.[1]?.toUpperCase();
    if (moeda && moeda !== 'BRL') return { lancamentos: [], lacunas: [{ linha: null, motivo: `moeda_${moeda}` }] };
    const blocos = conteudo.split(/<STMTTRN>/i).slice(1);
    blocos.forEach((b, i) => {
      const campo = (/** @type {string} */ nome) => new RegExp(`<${nome}>\\s*([^<\\r\\n]*)`, 'i').exec(b)?.[1]?.trim() ?? '';
      const data = dataIso(campo('DTPOSTED'));
      const valor = numeroBr(campo('TRNAMT'));
      const fitid = campo('FITID');
      if (!data) return void lacunas.push({ linha: i + 1, motivo: 'data_invalida' });
      if (valor === null || valor === 0) return void lacunas.push({ linha: i + 1, motivo: 'valor_invalido' });
      somar(fitid ? `fitid:${fitid.slice(0, 64)}` : null, data, valor, campo('MEMO') || campo('NAME'), i + 1);
    });
  } else {
    const linhas = conteudo.split(/\r?\n/).filter((l) => l.trim());
    const sep = (linhas[0] ?? '').includes(';') ? ';' : ',';
    const cab = (linhas[0] ?? '').toLowerCase().split(sep).map((c) => c.trim());
    const iData = cab.findIndex((c) => c.startsWith('data'));
    const iValor = cab.findIndex((c) => c.startsWith('valor'));
    const iDesc = cab.findIndex((c) => c.startsWith('desc') || c.startsWith('hist'));
    if (iData < 0 || iValor < 0) return { lancamentos: [], lacunas: [{ linha: 1, motivo: 'cabecalho_sem_data_ou_valor' }] };
    linhas.slice(1).forEach((l, i) => {
      const col = l.split(sep);
      const data = dataIso(col[iData] ?? '');
      const valor = numeroBr(col[iValor] ?? '');
      if (!data) return void lacunas.push({ linha: i + 2, motivo: 'data_invalida' });
      if (valor === null || valor === 0) return void lacunas.push({ linha: i + 2, motivo: 'valor_invalido' });
      somar(null, data, valor, iDesc >= 0 ? String(col[iDesc] ?? '').trim() : '', i + 2);
    });
  }
  return { lancamentos, lacunas };
};

/** @param {any} db @param {string} clienteId @param {string} empresaId */
const autorizacaoVigente = async (db, clienteId, empresaId) => {
  const u = await db.auditLog.findFirst({
    where: { cliente_id: clienteId, entidade: ENTIDADE_AUTORIZACAO, entidade_id: `${empresaId}|${CONECTOR.id}` },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { acao: true, dados_novos: true },
  });
  if (u?.acao !== 'conector.autorizado') return null;
  const expira = new Date(/** @type {any} */ (u.dados_novos)?.expira_em ?? 0);
  return expira > new Date() ? { expira_em: expira.toISOString() } : null;
};

/**
 * Autoriza (escopo leitura, validade em dias) ou revoga o conector numa empresa.
 * @param {any} contexto @param {{ empresa_id: string, autorizar: boolean, dias?: number }} e
 */
export const autorizarConector = async (contexto, e) => {
  if (!ligado()) throw desligado();
  const { clienteId, usuarioId } = contexto.auth;
  const prisma = getPrismaClient();
  const empresaId = await exigirEmpresaDoTenant(prisma, clienteId, e.empresa_id);
  const dias = Math.min(CONECTOR.validade_max_dias, Math.max(1, Math.floor(Number(e.dias ?? 30))));
  const expira = new Date(Date.now() + dias * 86_400_000);
  await prisma.auditLog.create({
    data: linha(clienteId, usuarioId, ENTIDADE_AUTORIZACAO, `${empresaId}|${CONECTOR.id}`, e.autorizar ? 'conector.autorizado' : 'conector.revogado', {
      conector: CONECTOR.id,
      versao: CONECTOR.versao,
      escopo: [...CONECTOR.escopo],
      ...(e.autorizar ? { expira_em: expira.toISOString() } : {}),
    }),
  });
  return { conector: CONECTOR.id, autorizado: !!e.autorizar, ...(e.autorizar ? { expira_em: expira.toISOString() } : {}) };
};

/**
 * Sugestões de conciliação (nenhuma baixa).
 * @param {any} db @param {string} clienteId @param {string} empresaId @param {Array<{ chave: string, data: string, valor: number }>} lancamentos
 */
const sugerir = async (db, clienteId, empresaId, lancamentos) => {
  if (!lancamentos.length) return [];
  const datas = lancamentos.map((l) => +new Date(`${l.data}T00:00:00Z`));
  const titulos = await db.tituloFinanceiro.findMany({
    where: {
      cliente_id: clienteId,
      empresa_id: empresaId,
      status: { in: ['ABERTO', 'PARCIAL'] },
      vencimento: { gte: new Date(Math.min(...datas) - JANELA_DIAS * 86_400_000), lte: new Date(Math.max(...datas) + JANELA_DIAS * 86_400_000) },
    },
    select: { id: true, direcao: true, vencimento: true, valor: true, valor_liquidado: true },
  });
  return lancamentos.map((l) => {
    const direcao = l.valor < 0 ? 'PAGAR' : 'RECEBER';
    const alvo = Math.abs(l.valor);
    const dia = +new Date(`${l.data}T00:00:00Z`);
    const pares = titulos.filter(
      (t) =>
        t.direcao === direcao &&
        Math.abs(Number(t.valor) - Number(t.valor_liquidado) - alvo) < 0.005 &&
        Math.abs(+t.vencimento - dia) <= JANELA_DIAS * 86_400_000,
    );
    return {
      chave: l.chave,
      estado: pares.length === 1 ? 'sugerido' : pares.length > 1 ? 'revisar' : 'sem_par',
      titulo_id: pares.length === 1 ? pares[0].id : null,
      candidatos: pares.length > 1 ? pares.map((t) => t.id) : [],
    };
  });
};

/**
 * Importa um extrato. Idempotente por empresa, conta (apelido) e chave do lançamento.
 * @param {any} contexto @param {{ empresa_id: string, conta: string, formato: 'ofx'|'csv', conteudo: string }} e
 */
export const importarExtrato = async (contexto, e) => {
  if (!ligado()) throw desligado();
  const { clienteId, usuarioId } = contexto.auth;
  if (e.formato !== 'ofx' && e.formato !== 'csv') throw invalido('formato', 'formato ofx ou csv');
  if (typeof e.conteudo !== 'string' || !e.conteudo.trim() || e.conteudo.length > MAX_CONTEUDO) throw invalido('conteudo', 'arquivo vazio ou grande demais');
  const apelido = conferirApelido(e.conta);
  const prisma = getPrismaClient();
  const empresaId = await exigirEmpresaDoTenant(prisma, clienteId, e.empresa_id);
  const autorizacao = await autorizacaoVigente(prisma, clienteId, empresaId);
  if (!autorizacao) throw new AppError('ASSISTENTE_CONECTOR_SEM_AUTORIZACAO', 'o conector de extrato não está autorizado nesta empresa (ou a autorização venceu ou foi revogada)');
  const { lancamentos, lacunas } = lerExtrato(e.formato, e.conteudo);
  if (lancamentos.length > MAX_LANCAMENTOS) throw invalido('conteudo', `até ${MAX_LANCAMENTOS} lançamentos por arquivo`);
  const conta = sha(`${empresaId}|${apelido.toLowerCase()}`).slice(0, 16);
  const id = (/** @type {string} */ chave) => `${empresaId}|${conta}|${chave}`;
  return prisma.$transaction(async (tx) => {
    await travarEscopo(tx, `conector-extrato|${clienteId}|${empresaId}|${conta}`);
    const ja = new Set(
      (
        await tx.auditLog.findMany({
          where: { cliente_id: clienteId, entidade: ENTIDADE_EXTRATO, entidade_id: { in: lancamentos.map((l) => id(l.chave)) } },
          select: { entidade_id: true },
        })
      ).map((x) => x.entidade_id),
    );
    const novos = lancamentos.filter((l) => !ja.has(id(l.chave)));
    const sugestoes = await sugerir(tx, clienteId, empresaId, novos);
    for (const [i, l] of novos.entries()) {
      const s = sugestoes[i];
      await tx.auditLog.create({
        data: linha(clienteId, usuarioId, ENTIDADE_EXTRATO, id(l.chave), 'conector.lancamento', {
          conector: CONECTOR.id,
          versao: CONECTOR.versao,
          conta_apelido: apelido,
          data: l.data,
          valor: l.valor,
          moeda: 'BRL',
          descricao: l.descricao,
          conciliacao: s.estado,
          titulo_id: s.titulo_id,
        }),
      });
    }
    return {
      conector: CONECTOR.id,
      importados: novos.length,
      repetidos: lancamentos.length - novos.length,
      lacunas,
      sugestoes: novos.map((l, i) => ({ data: l.data, valor: l.valor, descricao: l.descricao, ...sugestoes[i] })),
      efeitos: [],
    };
  });
};

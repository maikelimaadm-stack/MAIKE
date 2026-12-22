/**
 * D-PROD-146 — peças comuns dos cadastros de Gestão P1 (Parceiros, Centros de
 * Custo e Centros de Resultado). Pequenas e explícitas; não é um runtime genérico.
 */

import { AppError } from '../../shared/errors/AppError.js';
import { anotarFazendaConferida } from '../../shared/request/fazendaDaRequisicao.js';

/** Caractere de controle (inclui NUL, que o PostgreSQL recusa) ou marcação HTML. */
const CONTROLE = /[\u0000-\u001F\u007F]/;
const HTML = /[<>]/;
const SURROGATE_ISOLADO = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

export const invalido = (mensagem, details = {}) => new AppError('REQUEST_VALIDATION_FAILED', mensagem, { details });

/**
 * Texto do corpo, higienizado: aparado; vazio → null (quando opcional);
 * caractere de controle, marcação HTML ou texto mal formado → 400.
 * @param {unknown} valor
 * @param {string} campo
 * @param {{ obrigatorio?: boolean, maiusculas?: boolean }} [opcoes]
 * @returns {string|null|undefined} undefined = campo ausente
 */
export const textoDoCorpo = (valor, campo, opcoes = {}) => {
  if (valor === undefined) return undefined;
  if (valor === null) {
    if (opcoes.obrigatorio) throw invalido(`${campo} é obrigatório`, { field: campo });
    return null;
  }
  if (typeof valor !== 'string') throw invalido(`${campo} deve ser texto`, { field: campo });
  if (CONTROLE.test(valor) || SURROGATE_ISOLADO.test(valor) || HTML.test(valor)) {
    throw invalido(`${campo} tem caractere inválido`, { field: campo, reason: 'caractere_invalido' });
  }
  const limpo = valor.trim();
  if (!limpo) {
    if (opcoes.obrigatorio) throw invalido(`${campo} é obrigatório`, { field: campo });
    return null;
  }
  return opcoes.maiusculas ? limpo.toUpperCase() : limpo;
};

/**
 * Texto de BUSCA (`q` da querystring), aparado: caractere de controle (o NUL o
 * PostgreSQL recusa com 22021, que virava 500) ou texto mal formado → 400
 * `caractere_invalido`. Marcação não é recusada: é só texto procurado.
 * @param {unknown} valor
 * @param {string} [campo]
 * @returns {string} '' = sem busca
 */
export const textoDeBusca = (valor, campo = 'q') => {
  if (typeof valor !== 'string') return '';
  if (CONTROLE.test(valor) || SURROGATE_ISOLADO.test(valor)) {
    throw invalido(`${campo} tem caractere inválido`, { field: campo, reason: 'caractere_invalido' });
  }
  return valor.trim();
};

/**
 * A empresa informada existe NESTE tenant. O `cliente_id` vem só da sessão; o
 * fallback do navegador (clienteId no lugar da empresa) não é empresa e cai aqui.
 * Mesma resposta para empresa de outro tenant e inexistente.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {unknown} empresaId
 */
export const exigirEmpresaDoTenant = async (tx, clienteId, empresaId) => {
  if (typeof empresaId !== 'string' || !empresaId.trim()) throw invalido('empresa_id é obrigatório', { field: 'empresa_id' });
  const empresa = await tx.empresa.findUnique({
    where: { cliente_id_id: { cliente_id: clienteId, id: empresaId } },
    select: { id: true },
  });
  if (!empresa) throw new AppError('EMPRESA_NOT_FOUND', 'empresa não encontrada neste tenant', { details: { field: 'empresa_id' } });
  anotarFazendaConferida(empresa.id);
  return empresa.id;
};

/**
 * A fazenda de um cadastro ou documento de campo (D-PROD-702). Como `exigirEmpresaDoTenant`, com uma exceção: enquanto o
 * cliente não tem NENHUMA fazenda cadastrada, o app grava com o id do próprio cliente (`empresaParaGravar`, no
 * `useEmpresaSelecionadaId`), e esse id segue aceito. Com a primeira fazenda cadastrada, só vale fazenda de verdade.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {unknown} empresaId
 */
export const exigirEmpresaDoCadastro = async (tx, clienteId, empresaId) => {
  if (empresaId === clienteId && !(await tx.empresa.findFirst({ where: { cliente_id: clienteId }, select: { id: true } }))) return clienteId;
  return exigirEmpresaDoTenant(tx, clienteId, empresaId);
};

/**
 * Edição (D-PROD-702): a fazenda só é conferida quando o corpo a troca. O registro antigo cuja fazenda já não existe
 * continua editável nos outros campos (o app reenvia o cadastro inteiro, com a mesma fazenda).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {unknown} nova `undefined` = o corpo não trouxe a fazenda
 * @param {unknown} atual a gravada
 */
export const exigirEmpresaSeMudou = async (tx, clienteId, nova, atual) => {
  if (nova === undefined || nova === atual) return;
  await exigirEmpresaDoCadastro(tx, clienteId, nova);
};

/**
 * O registro ligado (setor, pasto, grupo) é de OUTRA fazenda do mesmo cliente (D-PROD-702)? Sem fazenda de verdade de
 * um dos lados (vazia, ou o próprio cliente, que o app antigo gravava antes de existir o cadastro de fazendas), não
 * há como dizer, e a ligação segue aceita.
 * @param {unknown} empresaDoLigado @param {unknown} empresaDoRegistro @param {string} clienteId
 */
export const deOutraFazenda = (empresaDoLigado, empresaDoRegistro, clienteId) => {
  const real = (/** @type {unknown} */ v) => typeof v === 'string' && v !== '' && v !== clienteId;
  return real(empresaDoLigado) && real(empresaDoRegistro) && empresaDoLigado !== empresaDoRegistro;
};

/**
 * Serializa escritas de um escopo (tenant + empresa + assunto) até o fim da
 * transação: evita ciclo por dois movimentos simultâneos na mesma árvore e
 * duplicata de documento em corrida. Chave nunca contém PII em claro no log
 * (o PostgreSQL só guarda o hash).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} chave
 */
export const travarEscopo = async (tx, chave) => {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${chave}, 0))`;
};

/** @param {unknown} d */
export const iso = (d) => (d instanceof Date ? d.toISOString() : d ?? null);

/** Unique do banco (corrida perdida) → conflito estável, nunca 500. */
export const ehViolacaoDeUnique = (erro) => erro?.code === 'P2002';

/**
 * D-PROD-756 — de quem é cada número. A pessoa pede um código dentro do sistema, já com a sessão dela, e manda esse código
 * pelo WhatsApp. O número nunca é digitado por ninguém: quem prova que é dono dele é a própria mensagem.
 *
 * O vínculo guarda as épocas da sessão: trocar a senha, mudar o papel, desativar a conta ou o cliente encerra o acesso
 * pelo WhatsApp na mesma hora, como encerra as outras sessões.
 */
import { createHmac, randomInt } from 'node:crypto';

import { env } from '../../config/env.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { AppError } from '../../shared/errors/AppError.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { atorDoTenant, ehAdminTenantAtivo } from '../../shared/auth/exigirAdminTenant.js';
import { epocaDe, filtroEpoca } from '../../shared/auth/sessaoEpoca.js';
import { filtroSemTrocaPendente } from '../../shared/auth/trocaSenhaInicial.js';
import { ORIGENS } from '../../shared/request/origemDaRequisicao.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { CANAL, configDoCanal, noPiloto } from './canaisConfig.js';

export const MINUTOS_DO_CODIGO = 10;
/** Sem 0/O, 1/I/L: o código é copiado à mão. */
const LETRAS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const CODIGO = /^\s*mak[-\s]*([2-9a-hjkmnp-z]{4})[-\s]*([2-9a-hjkmnp-z]{4})\s*$/i;
const resumoDe = (/** @type {string} */ codigo) => createHmac('sha256', String(env.authSecret)).update(`codigo-do-canal:${codigo}`).digest('hex');
const escondido = (/** @type {string|null} */ telefone) => (telefone ? `•••• ${telefone.slice(-4)}` : null);

const exigirPiloto = (/** @type {any} */ auth) => {
  const config = configDoCanal();
  if (!config || !noPiloto(config, auth.usuarioId)) throw new AppError('ASSISTENTE_NAO_CONFIGURADO', 'o WhatsApp do MAK IA ainda não está ligado para esta conta');
  return config;
};

/** @param {any} contexto */
export const pedirCodigo = async (contexto) => {
  const auth = exigirAuthContext(contexto?.auth);
  exigirPiloto(auth);
  const codigo = Array.from({ length: 8 }, () => LETRAS[randomInt(LETRAS.length)]).join('');
  const expira_em = new Date(Date.now() + MINUTOS_DO_CODIGO * 60_000);
  await getPrismaClient().$transaction(async (tx) => {
    const u = await tx.usuario.findFirstOrThrow({ where: { id: auth.usuarioId, cliente_id: auth.clienteId }, select: { sessao_epoca: true, cliente: { select: { sessao_epoca: true } } } });
    await tx.codigoCanal.deleteMany({ where: { cliente_id: auth.clienteId, usuario_id: auth.usuarioId, canal: CANAL, usado_em: null } });
    await tx.codigoCanal.create({ data: { cliente_id: auth.clienteId, usuario_id: auth.usuarioId, canal: CANAL, resumo: resumoDe(codigo), epoca_cliente: epocaDe(u.cliente.sessao_epoca), epoca_usuario: epocaDe(u.sessao_epoca), expira_em } });
  });
  return { codigo: `MAK-${codigo.slice(0, 4)}-${codigo.slice(4)}`, expira_em: expira_em.toISOString(), vale_segundos: MINUTOS_DO_CODIGO * 60 };
};

const publico = (/** @type {any} */ v) => ({ id: v.id, canal: v.canal, numero: escondido(v.telefone), ligado_em: v.createdAt.toISOString(), ultimo_uso_em: v.ultimo_uso_em?.toISOString() ?? null, empresa_id: v.empresa_id, avisos: v.avisos });

/** Os números ligados à própria pessoa. `simulado`: nenhum WhatsApp de verdade recebe o código; a tela não o oferece. @param {any} contexto */
export const meusVinculos = async (contexto) => {
  const auth = exigirAuthContext(contexto?.auth);
  const config = configDoCanal();
  const ligado = noPiloto(config, auth.usuarioId);
  if (!ligado) return { ligado, simulado: false, numero_do_canal: null, vinculos: [] };
  return { ligado, simulado: config?.modo === 'simulado', numero_do_canal: config?.numero || null, vinculos: (await getPrismaClient().vinculoCanal.findMany({ where: { cliente_id: auth.clienteId, usuario_id: auth.usuarioId, revogado_em: null }, orderBy: { createdAt: 'asc' } })).map(publico) };
};

/** A pessoa desliga o próprio número; quem administra desliga o de qualquer um do mesmo cliente. @param {any} contexto @param {string} id */
export const desligarVinculo = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const admin = ehAdminTenantAtivo(await atorDoTenant(contexto));
  return getPrismaClient().$transaction(async (tx) => {
    const v = await tx.vinculoCanal.findFirst({ where: { id, cliente_id: auth.clienteId, revogado_em: null, ...(admin ? {} : { usuario_id: auth.usuarioId }) } });
    if (!v) throw new AppError('CANAL_VINCULO_NOT_FOUND', 'este número não está ligado');
    await tx.vinculoCanal.update({ where: { id: v.id }, data: { revogado_em: new Date(), revogado_por: auth.usuarioId } });
    await tx.propostaCanal.updateMany({ where: { cliente_id: auth.clienteId, usuario_id: v.usuario_id, canal: v.canal, estado: { in: ['aberta', 'corrigindo'] } }, data: { estado: 'cancelada' } });
    await registrarEvento(contexto, { acao: 'canal.desligar', entidade: 'VinculoCanal', entidadeId: v.id, dadosNovos: { canal: v.canal, usuario_id: v.usuario_id, numero: escondido(v.telefone) } }, tx);
    return { desligado: true };
  });
};

/**
 * Receber ou não os avisos do sistema neste número (D-PROD-758). Só a própria pessoa escolhe, e o que já estava na central
 * antes de ligar não é mandado. @param {any} contexto @param {string} id @param {string} escolha
 */
export const escolherAvisos = async (contexto, id, escolha) => {
  const auth = exigirAuthContext(contexto?.auth);
  return getPrismaClient().$transaction(async (tx) => {
    const v = await tx.vinculoCanal.findFirst({ where: { id, cliente_id: auth.clienteId, usuario_id: auth.usuarioId, revogado_em: null } });
    if (!v) throw new AppError('CANAL_VINCULO_NOT_FOUND', 'este número não está ligado');
    if (v.avisos === escolha) return { avisos: escolha };
    await tx.vinculoCanal.update({ where: { id: v.id }, data: { avisos: escolha, ...(v.avisos === 'nenhum' ? { avisos_desde: new Date() } : {}) } });
    // O que ia sair e ela acabou de parar não sai mais.
    if (escolha === 'nenhum') await tx.envioCanal.deleteMany({ where: { cliente_id: auth.clienteId, vinculo_id: v.id, situacao: 'pendente', NOT: { avisos: { isEmpty: true } } } });
    await registrarEvento(contexto, { acao: 'canal.avisos', entidade: 'VinculoCanal', entidadeId: v.id, dadosAnteriores: { avisos: v.avisos }, dadosNovos: { avisos: escolha } }, tx);
    return { avisos: escolha };
  });
};

/** @param {readonly string[]} remetente */
const identidadesDe = (remetente) => {
  const de = (/** @type {string} */ tipo) => remetente.find((r) => r.startsWith(`${tipo}:`))?.slice(tipo.length + 1) || null;
  return { usuario_canal: de('usuario'), telefone: de('telefone') };
};

/**
 * Quem é este remetente. Vale o código da pessoa no canal; o telefone só vale enquanto o vínculo não tem esse código,
 * porque número de telefone muda de dono.
 * @param {string} canal @param {string} conta @param {readonly string[]} remetente
 */
export const acharVinculo = async (canal, conta, remetente) => {
  const prisma = getPrismaClient();
  const { usuario_canal, telefone } = identidadesDe(remetente);
  // Sem cliente no filtro de propósito: é aqui que se descobre de qual cliente é a mensagem. O índice único garante um só.
  const peloCodigo = usuario_canal ? await prisma.vinculoCanal.findFirst({ where: { canal, conta, usuario_canal, revogado_em: null } }) : null;
  const v = peloCodigo ?? (telefone ? await prisma.vinculoCanal.findFirst({ where: { canal, conta, telefone, usuario_canal: null, revogado_em: null } }) : null);
  if (!v) return null;
  if ((usuario_canal && !v.usuario_canal) || (telefone && v.telefone !== telefone)) {
    // Outro vínculo ainda segura o telefone: a mensagem segue, só não atualiza.
    return prisma.vinculoCanal.update({ where: { id: v.id }, data: { ...(usuario_canal ? { usuario_canal } : {}), ...(telefone ? { telefone } : {}) } }).catch(() => v);
  }
  return v;
};

export const pareceCodigo = (/** @type {string|null} */ texto) => CODIGO.test(texto ?? '');

/** @param {import('../../../../compartilhado/interacoes/mensagem.js').Mensagem} m @param {string} requestId @returns {Promise<'feito'|'recusado'|'nao_e_codigo'>} */
export const tentarVincular = async (m, requestId) => {
  const partes = CODIGO.exec(m.texto ?? '');
  if (!partes) return 'nao_e_codigo';
  const { usuario_canal, telefone } = identidadesDe(m.remetente);
  const resumo = resumoDe(`${partes[1]}${partes[2]}`.toUpperCase());
  const agora = new Date();
  return getPrismaClient().$transaction(async (tx) => {
    const c = await tx.codigoCanal.findFirst({ where: { resumo, canal: m.canal, usado_em: null, expira_em: { gt: agora } } });
    if (!c || !noPiloto(configDoCanal(), c.usuario_id)) return 'recusado';
    if (!(await tx.codigoCanal.updateMany({ where: { id: c.id, cliente_id: c.cliente_id, usado_em: null }, data: { usado_em: agora } })).count) return 'recusado';
    // A senha mudou depois do pedido: o código cai junto com a sessão que o pediu.
    const conta = await tx.usuario.findFirst({ where: contaValendo(c), select: { id: true, login: true } });
    if (!conta) return 'recusado';
    // O telefone passou para outra pessoa: o vínculo antigo fica só com o código dela.
    if (telefone) await tx.vinculoCanal.updateMany({ where: { canal: m.canal, conta: m.conta, telefone, usuario_canal: { not: null }, revogado_em: null }, data: { telefone: null } });
    // A mesma pessoa religando o mesmo número (trocou a senha) continua com a escolha de avisos que fez.
    const anterior = await tx.vinculoCanal.findFirst({ where: { cliente_id: c.cliente_id, usuario_id: c.usuario_id, canal: m.canal, conta: m.conta, OR: [...(usuario_canal ? [{ usuario_canal }] : []), ...(telefone ? [{ telefone }] : [])] }, orderBy: { createdAt: 'desc' }, select: { avisos: true, avisos_desde: true } });
    // O mesmo número já ligado, mesmo que a outra conta: quem está com ele na mão agora escolheu esta.
    const mesma = [...(usuario_canal ? [{ usuario_canal }] : []), ...(telefone ? [{ telefone, usuario_canal: null }] : [])];
    await tx.vinculoCanal.updateMany({ where: { canal: m.canal, conta: m.conta, revogado_em: null, OR: mesma }, data: { revogado_em: agora, revogado_por: 'troca' } });
    // Um número por pessoa: o novo tira o antigo.
    await tx.vinculoCanal.updateMany({ where: { cliente_id: c.cliente_id, usuario_id: c.usuario_id, canal: m.canal, conta: m.conta, revogado_em: null }, data: { revogado_em: agora, revogado_por: c.usuario_id } });
    const v = await tx.vinculoCanal.create({ data: { cliente_id: c.cliente_id, usuario_id: c.usuario_id, canal: m.canal, conta: m.conta, usuario_canal, telefone, epoca_cliente: c.epoca_cliente, epoca_usuario: c.epoca_usuario, createdAt: agora, ...(anterior ?? {}) } });
    await registrarEvento({ requestId, origem: ORIGENS.WHATSAPP, auth: { clienteId: c.cliente_id, usuarioId: c.usuario_id, login: conta.login } }, { acao: 'canal.ligar', entidade: 'VinculoCanal', entidadeId: v.id, dadosNovos: { canal: m.canal, numero: escondido(telefone) } }, tx);
    return 'feito';
  });
};

/** A mesma conferência de toda requisição (`app.autenticar`): conta e cliente ativos, épocas iguais, senha já trocada. @param {{ cliente_id: string, usuario_id: string, epoca_cliente: number, epoca_usuario: number }} v */
const contaValendo = (v) => ({ id: v.usuario_id, cliente_id: v.cliente_id, ativo: true, AND: [filtroEpoca(v.epoca_usuario), filtroSemTrocaPendente()], cliente: { ativo: true, ...filtroEpoca(v.epoca_cliente) } });

/** Quem é a pessoa do vínculo e em que empresas pode registrar, lidos agora. `null` = acesso encerrado. @param {any} v */
export const lerPessoa = async (v) => {
  if (!v || v.revogado_em || !noPiloto(configDoCanal(), v.usuario_id)) return null;
  const prisma = getPrismaClient();
  const [conta, empresas] = await Promise.all([
    prisma.usuario.findFirst({ where: contaValendo(v), select: { id: true, login: true } }),
    prisma.empresa.findMany({ where: { cliente_id: v.cliente_id }, orderBy: { numero_empresa: 'asc' }, select: { id: true, apelido: true, nome: true } }),
  ]);
  if (!conta) return null;
  return { login: conta.login, empresas: empresas.map((e) => ({ id: e.id, nome: e.apelido || e.nome })) };
};

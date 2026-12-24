/**
 * Quem pede e o que pode, relido do banco a cada pedido (nunca do corpo, do token ou do aparelho).
 *
 * Um módulo criado no próprio MAIKE não tem linha em `TELAS`: a permissão dele é uma linha própria de `permissoes_telas`
 * (`studio:<id>`), avaliada pela MESMA regra das outras telas. Sem linha, sem acesso; administrador pode tudo.
 */
import { AppError } from '../../shared/errors/AppError.js';
import { construirAuthContext, exigirAuthContext } from '../../shared/auth/authContext.js';
import { ehAdminTenantAtivo } from '../../shared/auth/exigirAdminTenant.js';
import { TELAS, acaoNaoPermitida, acessoTotal, carregarAutorizacao, telaPermite } from '../../shared/auth/autorizacaoTela.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { CATALOGO, operacaoPermitida } from '../../catalogoSistema/catalogoSistema.js';
import { tiposPermitidos } from '../../centralEventos/centralEventos.js';
import { agoraDoServidor, diaNoFuso, normalizarFusoIana } from '../../modules/rebanhoLedger/rebanhoLedgerTempo.js';

/** @typedef {{ modulo: string, tela: string }} AlvoDePermissao */

const semFuso = (/** @type {string} */ empresaId) => new AppError('EMPRESA_FUSO_NAO_CONFIGURADO', 'o fuso horário da fazenda não está configurado: o administrador precisa configurá-lo em Empresa → "Fuso horário da fazenda"', { details: { empresa_id: empresaId } });

/**
 * O dia da fazenda num instante. Sem fuso não existe dia confiável: recusa, como os manejos (D-PROD-122).
 * @param {{ id: string, fuso_horario: string|null }} empresa @param {string|Date} [instante]
 */
export const diaDaEmpresa = (empresa, instante = agoraDoServidor()) => {
  const fuso = normalizarFusoIana(empresa.fuso_horario);
  if (!fuso) throw semFuso(empresa.id);
  return diaNoFuso(new Date(instante), fuso);
};

/** A hora da fazenda agora, de 0 a 23. @param {{ id: string, fuso_horario: string|null }} empresa */
export const horaDaEmpresa = (empresa) => {
  const fuso = normalizarFusoIana(empresa.fuso_horario);
  if (!fuso) throw semFuso(empresa.id);
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: fuso, hour: '2-digit', hourCycle: 'h23' }).format(agoraDoServidor()));
};

/** Os ids de quem ainda usa a conta. @param {string} clienteId */
export const pessoasAtivas = async (clienteId) => (await getPrismaClient().usuario.findMany({ where: { cliente_id: clienteId, ativo: true }, select: { id: true } })).map((u) => u.id);

/** Quem ainda usa a conta, com o nome, para escolher quem recebe. @param {string} clienteId */
export const nomesDasPessoas = (clienteId) => getPrismaClient().usuario.findMany({ where: { cliente_id: clienteId, ativo: true }, select: { id: true, nome: true }, orderBy: [{ nome: 'asc' }, { id: 'asc' }] });

/** `ler`: como reler cada uma. @param {string} clienteId @param {string[]} ids @param {(pessoa: any) => boolean} ve @param {(contexto: any) => Promise<any>} [ler] @returns {Promise<Array<{ id: string, nome: string }>>} */
export const osQueNaoVeem = async (clienteId, ids, ve, ler = lerPessoa) => {
  const usuarios = await getPrismaClient().usuario.findMany({ where: { cliente_id: clienteId, id: { in: ids } }, select: { id: true, nome: true, login: true }, orderBy: { nome: 'asc' } });
  /** @type {Array<{ id: string, nome: string }>} */
  const quais = [];
  for (const u of usuarios) {
    const pessoa = await ler({ auth: construirAuthContext({ cliente_id: clienteId, usuario_id: u.id, login: u.login }) });
    if (!pessoa.ativo || !ve(pessoa)) quais.push({ id: u.id, nome: u.nome });
  }
  return quais;
};

/** Só o que uma leitura precisa: o cliente, a pessoa e `permite([tela, ação])`. @param {any} contexto @param {any} [tx] */
export const lerPessoa = async (contexto, tx) => {
  const { clienteId, usuarioId } = exigirAuthContext(contexto?.auth);
  const autorizacao = await carregarAutorizacao(contexto, tx);
  return montar(clienteId, usuarioId, autorizacao);
};

/** @param {string} clienteId @param {string} usuarioId @param {Awaited<ReturnType<typeof carregarAutorizacao>>} autorizacao */
const montar = (clienteId, usuarioId, autorizacao) => {
  const permite = (/** @type {[string, string]} */ [tela, acao]) => Object.hasOwn(TELAS, tela) && telaPermite(autorizacao, TELAS[/** @type {keyof typeof TELAS} */ (tela)], acao);
  return {
    clienteId, usuarioId, permite, ativo: autorizacao.ativo === true, administrador: autorizacao.ativo === true && /** @type {any} */ (autorizacao).adminReal === true,
    /** Os tipos de fato que a pessoa pode acompanhar. */
    fatos: () => tiposPermitidos(autorizacao),
    /** A pessoa pode fazer esta operação do catálogo? @param {any} operacao */
    podeFazer: (operacao) => operacaoPermitida(autorizacao, operacao),
    /** Os módulos em que ela lê alguma coisa. */
    modulos: () => CATALOGO.modulos.filter((/** @type {any} */ m) => m.operacoes.some((/** @type {any} */ op) => op.tipo === 'leitura' && operacaoPermitida(autorizacao, op))).map((/** @type {any} */ m) => m.id),
    /** @param {[string, string]} exigencia */
    exigir: ([tela, acao]) => { if (!permite([tela, acao])) throw acaoNaoPermitida({ tela: TELAS[/** @type {keyof typeof TELAS} */ (tela)]?.tela ?? tela, acao }); },
    /** Das ações possíveis, as que a pessoa tem numa linha de permissão qualquer (tela do sistema ou módulo criado). @param {AlvoDePermissao} alvo @param {readonly string[]} possiveis */
    acoesDe: (alvo, possiveis) => possiveis.filter((acao) => telaPermite(autorizacao, alvo, acao)),
    /**
     * Grupos de campos que a pessoa vê ou edita nessa linha: `null` = todos (administrador). Valor desconhecido não conta.
     * @param {AlvoDePermissao} alvo @returns {Record<string, 'ver'|'editar'>|null}
     */
    gruposDe: (alvo) => {
      if (acessoTotal(autorizacao)) return null;
      if (!telaPermite(autorizacao, alvo, 'visualizar')) return {};
      const linha = /** @type {any[]} */ (autorizacao.registro?.permissoes_telas ?? []).find((t) => t?.tela_id === alvo.tela);
      const grupos = linha?.grupos && typeof linha.grupos === 'object' && !Array.isArray(linha.grupos) ? linha.grupos : {};
      return Object.fromEntries(Object.entries(grupos).filter(([, v]) => v === 'ver' || v === 'editar'));
    },
  };
};

/**
 * O acesso completo: a pessoa com o nome e as fazendas do cliente. Usuário inativo ou excluído não passa.
 * @param {any} contexto @param {any} [tx]
 */
export const lerAcesso = async (contexto, tx) => {
  const { clienteId, usuarioId } = exigirAuthContext(contexto?.auth);
  const db = tx ?? getPrismaClient();
  const autorizacao = await carregarAutorizacao(contexto, tx);
  if (!autorizacao.ativo) throw acaoNaoPermitida({ motivo: 'usuario_inativo' });
  const usuario = await db.usuario.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: usuarioId } }, select: { id: true, nome: true } });
  const empresas = new Map((await db.empresa.findMany({
    where: { cliente_id: clienteId }, select: { id: true, apelido: true, fuso_horario: true }, orderBy: { numero_empresa: 'asc' },
  })).map((/** @type {any} */ e) => [e.id, e]));
  const daEmpresa = (/** @type {string} */ id) => {
    const e = empresas.get(id);
    if (!e) throw new AppError('EMPRESA_NOT_FOUND', 'empresa não encontrada neste tenant', { details: { field: 'empresa_id' } });
    return e;
  };
  return Object.freeze({
    ...montar(clienteId, usuarioId, autorizacao),
    usuario: Object.freeze({ id: usuario.id, rotulo: usuario.nome }),
    empresas: Object.freeze([...empresas.values()].map((e) => Object.freeze({ id: e.id, rotulo: e.apelido }))),
    podeNaEmpresa: (/** @type {string} */ id) => empresas.has(id),
    /** @param {string} empresaId @param {string|Date} [instante] */
    hoje: (empresaId, instante) => diaDaEmpresa(daEmpresa(empresaId), instante),
    fuso: (/** @type {string} */ empresaId) => normalizarFusoIana(daEmpresa(empresaId).fuso_horario) || null,
  });
};
/**
 * O acesso de cada pessoa que ainda usa a conta, em duas consultas: a mesma regra de `carregarAutorizacao`, sem reler uma por uma.
 * As fazendas e o dia são os do cliente, iguais para todas. @param {any} tx @param {AcessoDaPorta} acesso @returns {Promise<AcessoDaPorta[]>}
 */
export const acessosDaConta = async (tx, acesso) => {
  const onde = { cliente_id: acesso.clienteId };
  const usuarios = await tx.usuario.findMany({ where: { ...onde, ativo: true, excluido_em: null }, select: { id: true, nome: true, login: true, ativo: true, papel_tenant: true }, orderBy: [{ nome: 'asc' }, { id: 'asc' }] });
  const linhas = await tx.permissao.findMany({ where: onde, orderBy: { id: 'asc' } });
  const semCaixa = (/** @type {unknown} */ v) => String(v ?? '').trim().toLowerCase();
  return usuarios.map((/** @type {any} */ u) => {
    const adminReal = ehAdminTenantAtivo(u);
    const registro = adminReal ? null : linhas.find((/** @type {any} */ l) => l.user_email === u.login) ?? linhas.find((/** @type {any} */ l) => String(l.user_email).toLowerCase() === semCaixa(u.login)) ?? null;
    return Object.freeze({ ...acesso, ...montar(acesso.clienteId, u.id, { usuarioId: u.id, ativo: true, adminReal, registro }), usuario: Object.freeze({ id: u.id, rotulo: u.nome }) });
  });
};
/** @typedef {Awaited<ReturnType<typeof lerPessoa>>} PessoaDaPorta @typedef {Awaited<ReturnType<typeof lerAcesso>>} AcessoDaPorta */

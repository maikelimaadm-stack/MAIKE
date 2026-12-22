/**
 * D-PROD-591 — MAK IA etapa 5: motor de automações.
 *
 * Uma automação é uma regra da empresa que roda com o chat fechado:
 *  - gatilho `evento`: a cada passada do agendador, lê os fatos novos da central de eventos (D-PROD-588) desde o
 *    cursor dela;
 *  - gatilho `agenda`: uma vez por dia, na hora marcada, no fuso da empresa.
 * A ação só grava AVISOS INTERNOS (nada sai do sistema, nada é lançado):
 *  - `aviso_eventos`: um aviso com o resumo dos fatos lidos (por evento: na hora; por agenda: o resumo do dia);
 *  - `aviso_reposicao`: os produtos que pedem reposição em cada depósito (D-PROD-578), um aviso por produto e
 *    depósito por dia (por evento: só quando houve movimento de estoque).
 *
 * Segurança (fail-closed):
 *  - Roda com a permissão de QUEM CRIOU, relida do banco a cada execução (R11). Pessoa inativa ou sem permissão
 *    não lê nada; a automação fica com o erro anotado.
 *  - Só administrador do tenant cria, altera ou exclui (a regra fala pela empresa toda).
 *  - O agendador entra por uma rota com segredo próprio (AUTOMACOES_SEGREDO), sem sessão de usuário; sem o segredo
 *    configurado a rota não existe para ninguém (404).
 *  - Duas passadas ao mesmo tempo não rodam a mesma automação (FOR UPDATE SKIP LOCKED).
 *  - O aviso tem chave única por tenant: a mesma situação não gera aviso repetido.
 *
 * D-PROD-599: criar, alterar e excluir aceitam `operation_id` (recibo idempotente, como os lançamentos) e, no
 * alterar e no excluir, `empresa_id` (tem de ser a da automação): é o que deixa o chat preparar esses três com
 * cartão e Confirmar. Sem `operation_id`, tudo segue como antes.
 */

export { TIPO_ALTERAR, TIPO_CRIAR, TIPO_EXCLUIR };

import { Prisma } from '@prisma/client';

import { getPrismaClient } from '../../database/prismaClient.js';
import { construirAuthContext, exigirAuthContext } from '../../shared/auth/authContext.js';
import { carregarAutorizacao } from '../../shared/auth/autorizacaoTela.js';
import { AppError } from '../../shared/errors/AppError.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { exigirEmpresaDoTenant } from '../gestao/gestaoComum.js';
import { normalizarFusoIana } from '../rebanhoLedger/rebanhoLedgerTempo.js';
import { listarReposicao } from '../estoqueConsulta/estoqueReposicao.js';
import { executarComIdempotencia, fingerprintDePayload } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { ORIGENS } from '../../shared/request/origemDaRequisicao.js';
import { TIPO_ALTERAR, TIPO_CRIAR, TIPO_EXCLUIR } from './automacaoTipos.js';
import { CATALOGO, buscarOperacao, operacaoPermitida } from '../../catalogoSistema/catalogoSistema.js';
import { ATRASO_PADRAO_SEGUNDOS, FONTES, codificarCursor, lerEventos, tiposPermitidos } from '../../centralEventos/centralEventos.js';
import { guardarNaLixeira } from '../lixeira/lixeiraGuardar.js';

export const GATILHOS = Object.freeze(['evento', 'agenda']);
export const ACOES = Object.freeze({
  aviso_eventos: { descricao: 'Avisa o resumo dos fatos lidos.' },
  aviso_reposicao: { descricao: 'Avisa os produtos que pedem reposição em cada depósito.', modulo: 'estoque', leitura: 'estoque.reposicao.consultar' },
});
export const MAX_AUTOMACOES_POR_EMPRESA = 30;
export const FUSO_RESERVA = 'America/Sao_Paulo';
const ENTIDADE = 'Automacao';
const TAMANHO_ERRO = 500;

const invalido = (campo, mensagem) => new AppError('REQUEST_VALIDATION_FAILED', mensagem, { details: { field: campo } });
const naoEncontrada = () => new AppError('AUTOMACAO_NOT_FOUND', 'Automação não encontrada.');

// ── Agenda ───────────────────────────────────────────────────────────────────────────────────────────

const horaLocal = (instante, fuso) =>
  Number(new Intl.DateTimeFormat('en-GB', { timeZone: fuso, hour: '2-digit', hourCycle: 'h23' }).format(instante));
const diaLocal = (instante, fuso) => new Intl.DateTimeFormat('en-CA', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instante);

/**
 * O próximo instante (hora cheia) depois de `agora` em que o relógio do fuso marca `hora`. Pura.
 * @param {Date} agora @param {number} hora @param {string} fuso
 */
export const proximaHora = (agora, hora, fuso) => {
  const base = new Date(Math.floor(agora.getTime() / 3_600_000) * 3_600_000);
  for (let h = 1; h <= 50; h += 1) {
    const c = new Date(base.getTime() + h * 3_600_000);
    if (horaLocal(c, fuso) === hora) return c;
  }
  throw new Error(`sem próxima hora ${hora} no fuso ${fuso}`);
};

// ── Validação ────────────────────────────────────────────────────────────────────────────────────────

/**
 * Valida e normaliza o corpo (criar: completo; alterar: parcial sobre o atual). Pura.
 * @param {Record<string, any>} corpo @param {Record<string, any>|null} atual
 */
export const normalizarAutomacao = (corpo, atual = null) => {
  const v = { ...(atual ?? {}), ...corpo };
  const nome = typeof v.nome === 'string' ? v.nome.trim() : '';
  if (!nome || nome.length > 120) throw invalido('nome', 'nome é obrigatório (até 120 letras)');
  if (!GATILHOS.includes(v.gatilho)) throw invalido('gatilho', 'gatilho deve ser evento ou agenda');
  if (!Object.hasOwn(ACOES, v.acao)) throw invalido('acao', `ação desconhecida: ${v.acao}`);
  const eventos = v.eventos ?? [];
  if (!Array.isArray(eventos) || eventos.length > 20 || eventos.some((t) => typeof t !== 'string')) throw invalido('eventos', 'eventos deve ser uma lista de até 20 tipos');
  const desconhecidos = eventos.filter((t) => !FONTES.some((f) => f.tipo === t));
  if (desconhecidos.length) throw invalido('eventos', `tipo de evento desconhecido: ${desconhecidos.join(', ')}`);
  const unicos = [...new Set(eventos)];
  let agenda_hora = v.agenda_hora ?? null;
  if (v.gatilho === 'agenda') {
    if (!Number.isInteger(agenda_hora) || agenda_hora < 0 || agenda_hora > 23) throw invalido('agenda_hora', 'agenda_hora deve ser de 0 a 23');
  } else {
    if (corpo.agenda_hora != null) throw invalido('agenda_hora', 'agenda_hora só vale no gatilho agenda');
    agenda_hora = null;
    if (!unicos.length && v.acao === 'aviso_eventos') throw invalido('eventos', 'escolha ao menos um tipo de evento');
  }
  if (v.acao === 'aviso_reposicao' && unicos.some((t) => FONTES.find((f) => f.tipo === t)?.modulo !== 'estoque')) {
    throw invalido('eventos', 'a reposição só olha eventos do estoque');
  }
  const ativo = v.ativo ?? true;
  if (typeof ativo !== 'boolean') throw invalido('ativo', 'ativo deve ser verdadeiro ou falso');
  return { nome, gatilho: v.gatilho, acao: v.acao, eventos: unicos, agenda_hora, ativo };
};

/** Tipos efetivos: os escolhidos, ou (reposição por evento sem escolha) todos os do estoque. */
export const tiposDaAutomacao = (a) => (a.eventos?.length ? a.eventos : a.acao === 'aviso_reposicao' ? FONTES.filter((f) => f.modulo === 'estoque').map((f) => f.tipo) : []);

/** Confere que quem cria pode ler o que a automação vai ler. */
const exigirPermissaoDoCriador = (autorizacao, a) => {
  const permitidos = new Set(tiposPermitidos(autorizacao).map((f) => f.tipo));
  const negados = tiposDaAutomacao(a).filter((t) => !permitidos.has(t));
  if (negados.length) throw invalido('eventos', `sem permissão para ler: ${negados.join(', ')}`);
  const leitura = ACOES[a.acao].leitura;
  if (leitura && !operacaoPermitida(autorizacao, buscarOperacao(leitura))) throw invalido('acao', 'sem permissão para consultar a reposição do estoque');
};

const publico = (r) => ({
  id: r.id, empresa_id: r.empresa_id, nome: r.nome, ativo: r.ativo, gatilho: r.gatilho, eventos: r.eventos, agenda_hora: r.agenda_hora,
  acao: r.acao, proxima_em: r.proxima_em?.toISOString() ?? null, ultima_em: r.ultima_em?.toISOString() ?? null,
  ultimo_erro: r.ultimo_erro ?? null, criado_por: r.criado_por, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString(),
});

const agoraDoBanco = async (db) => /** @type {Array<{ agora: Date }>} */ (await db.$queryRaw`SELECT now() AS agora`)[0].agora;

const fusoDaEmpresa = async (db, clienteId, empresaId) => {
  const e = await db.empresa.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: empresaId } }, select: { fuso_horario: true } });
  return normalizarFusoIana(e?.fuso_horario) || FUSO_RESERVA;
};

/** Onde a automação começa a ler: agora, menos o atraso de segurança (fatos antigos não disparam). */
const cursorInicial = (agora) => codificarCursor({ t: new Date(agora.getTime() - ATRASO_PADRAO_SEGUNDOS * 1000).toISOString(), i: '~' });

/**
 * Com `operation_id`, roda o núcleo uma vez só por recibo (o mesmo recibo com o mesmo pedido devolve a mesma
 * resposta; com outro pedido, conflito). Sem recibo, roda direto.
 */
const comRecibo = async (tx, clienteId, operationKey, tipoOperacao, pedido, nucleo) => {
  if (!operationKey) return nucleo();
  const r = await executarComIdempotencia(tx, {
    clienteId, operationKey, tipoOperacao, fingerprint: fingerprintDePayload(pedido),
    executar: async () => ({ httpStatus: 200, body: await nucleo() }),
  });
  return r.body;
};

// ── CRUD (só administrador do tenant; a rota confere) ─────────────────────────────────────────────────

/** @param {any} contexto @param {{ empresa_id: string }} filtro */
export const listarAutomacoes = async (contexto, filtro) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const empresaId = await exigirEmpresaDoTenant(prisma, auth.clienteId, filtro?.empresa_id);
  const linhas = await prisma.automacao.findMany({ where: { cliente_id: auth.clienteId, empresa_id: empresaId }, orderBy: [{ nome: 'asc' }, { id: 'asc' }] });
  return { items: linhas.map(publico), acoes: Object.entries(ACOES).map(([id, a]) => ({ id, descricao: a.descricao })) };
};

/** @param {any} contexto @param {Record<string, any>} corpo */
export const criarAutomacao = async (contexto, corpo) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const empresaId = await exigirEmpresaDoTenant(prisma, auth.clienteId, corpo?.empresa_id);
  const resto = { ...(corpo ?? {}) };
  const operationKey = resto.operation_id;
  delete resto.empresa_id;
  delete resto.operation_id;
  const a = normalizarAutomacao(resto);
  exigirPermissaoDoCriador(await carregarAutorizacao(contexto), a);
  return prisma.$transaction(async (tx) => comRecibo(tx, auth.clienteId, operationKey, TIPO_CRIAR, { empresa_id: empresaId, ...a }, async () => {
    const total = await tx.automacao.count({ where: { cliente_id: auth.clienteId, empresa_id: empresaId } });
    if (total >= MAX_AUTOMACOES_POR_EMPRESA) throw invalido('empresa_id', `limite de ${MAX_AUTOMACOES_POR_EMPRESA} automações por empresa`);
    const agora = await agoraDoBanco(tx);
    const proxima = a.gatilho === 'agenda' ? proximaHora(agora, a.agenda_hora, await fusoDaEmpresa(tx, auth.clienteId, empresaId)) : agora;
    const gravada = await tx.automacao.create({
      data: { cliente_id: auth.clienteId, empresa_id: empresaId, ...a, parametros: {}, cursor_eventos: cursorInicial(agora), proxima_em: proxima, criado_por: auth.usuarioId },
    });
    await registrarEvento(contexto, { acao: 'automacao.criar', entidade: ENTIDADE, entidadeId: gravada.id, dadosNovos: publico(gravada) }, tx);
    return publico(gravada);
  }));
};

/** @param {any} contexto @param {string} id @param {Record<string, any>} corpo */
export const alterarAutomacao = async (contexto, id, corpo) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const autorizacao = await carregarAutorizacao(contexto);
  const { empresa_id: empresaPedida, operation_id: operationKey, ...mudancas } = corpo ?? {};
  return prisma.$transaction(async (tx) => comRecibo(tx, auth.clienteId, operationKey, TIPO_ALTERAR, { id, empresa_id: empresaPedida ?? null, ...mudancas }, async () => {
    const atual = await tx.automacao.findUnique({ where: { cliente_id_id: { cliente_id: auth.clienteId, id } } });
    if (!atual || (empresaPedida != null && atual.empresa_id !== empresaPedida)) throw naoEncontrada();
    const a = normalizarAutomacao(mudancas, atual);
    exigirPermissaoDoCriador(autorizacao, a);
    const agora = await agoraDoBanco(tx);
    const mudouAgenda = a.gatilho !== atual.gatilho || a.agenda_hora !== atual.agenda_hora || (a.ativo && !atual.ativo);
    const proxima = !mudouAgenda ? atual.proxima_em
      : a.gatilho === 'agenda' ? proximaHora(agora, a.agenda_hora, await fusoDaEmpresa(tx, auth.clienteId, atual.empresa_id)) : agora;
    // Religar ou trocar o que se lê começa do agora: o que aconteceu com ela desligada não dispara de uma vez.
    const recomecar = (a.ativo && !atual.ativo) || a.gatilho !== atual.gatilho || a.eventos.join() !== atual.eventos.join();
    const gravada = await tx.automacao.update({
      where: { cliente_id_id: { cliente_id: auth.clienteId, id } },
      // Quem altera passa a ser quem responde pela regra: ela roda com a permissão dele dali em diante.
      data: { ...a, proxima_em: proxima, criado_por: auth.usuarioId, ultimo_erro: null, ...(recomecar ? { cursor_eventos: cursorInicial(agora) } : {}) },
    });
    await registrarEvento(contexto, { acao: 'automacao.editar', entidade: ENTIDADE, entidadeId: id, dadosAnteriores: publico(atual), dadosNovos: publico(gravada) }, tx);
    return publico(gravada);
  }));
};

/**
 * Exclui a automação; os avisos já dados ficam, sem o vínculo.
 * @param {any} contexto @param {string} id @param {{ empresa_id?: string, operation_id?: string }} [corpo]
 */
export const excluirAutomacao = async (contexto, id, corpo = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const { empresa_id: empresaPedida, operation_id: operationKey } = corpo ?? {};
  return prisma.$transaction(async (tx) => comRecibo(tx, auth.clienteId, operationKey, TIPO_EXCLUIR, { id, empresa_id: empresaPedida ?? null }, async () => {
    const atual = await tx.automacao.findUnique({ where: { cliente_id_id: { cliente_id: auth.clienteId, id } } });
    if (!atual || (empresaPedida != null && atual.empresa_id !== empresaPedida)) throw naoEncontrada();
    const avisos = await tx.avisoInterno.findMany({ where: { cliente_id: auth.clienteId, automacao_id: id }, select: { id: true } });
    await guardarNaLixeira(contexto, tx, {
      entidade: ENTIDADE, id, ligacoes: avisos.length ? [{ tabela: 'AvisoInterno', ids: avisos.map((a) => a.id), de: { automacao_id: null }, para: { automacao_id: id } }] : [],
    });
    await tx.avisoInterno.updateMany({ where: { cliente_id: auth.clienteId, automacao_id: id }, data: { automacao_id: null } });
    await tx.automacao.delete({ where: { cliente_id_id: { cliente_id: auth.clienteId, id } } });
    await registrarEvento(contexto, { acao: 'automacao.excluir', entidade: ENTIDADE, entidadeId: id, dadosAnteriores: publico(atual) }, tx);
    return { id, excluida: true };
  }));
};

// ── Avisos ───────────────────────────────────────────────────────────────────────────────────────────

/**
 * Avisos da empresa que a pessoa pode ver: só dos módulos que ela lê pelo catálogo. Mais novos primeiro.
 * @param {any} contexto @param {{ empresa_id: string, limite?: number }} filtro
 */
export const listarAvisos = async (contexto, filtro) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const empresaId = await exigirEmpresaDoTenant(prisma, auth.clienteId, filtro?.empresa_id);
  const autorizacao = await carregarAutorizacao(contexto);
  const modulos = CATALOGO.modulos.filter((m) => m.operacoes.some((op) => op.tipo === 'leitura' && operacaoPermitida(autorizacao, op))).map((m) => m.id);
  if (!modulos.length) return { items: [] };
  const limite = Math.min(Math.max(Number(filtro?.limite) || 50, 1), 100);
  const linhas = await prisma.avisoInterno.findMany({
    where: { cliente_id: auth.clienteId, empresa_id: empresaId, modulo: { in: modulos } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limite,
    select: { id: true, modulo: true, titulo: true, texto: true, automacao_id: true, createdAt: true },
  });
  return { items: linhas.map((l) => ({ ...l, createdAt: l.createdAt.toISOString() })) };
};

// ── Execução (agendador) ─────────────────────────────────────────────────────────────────────────────

const resumoDosEventos = (eventos) => {
  const contagem = new Map();
  for (const e of eventos) contagem.set(e.tipo, (contagem.get(e.tipo) ?? 0) + 1);
  return [...contagem].map(([tipo, n]) => `${FONTES.find((f) => f.tipo === tipo)?.descricao ?? tipo}: ${n}`).join('\n');
};

const gravarAviso = async (tx, a, { modulo, titulo, texto, chave }) => {
  const r = await tx.avisoInterno.createMany({
    data: [{ cliente_id: a.cliente_id, empresa_id: a.empresa_id, automacao_id: a.id, modulo, titulo: titulo.slice(0, 160), texto: texto.slice(0, 2000), chave: chave.slice(0, 200) }],
    skipDuplicates: true,
  });
  return r.count;
};

/** Roda UMA automação, já travada pela transação. Devolve quantos avisos novos gravou. */
const executar = async (tx, a, agora) => {
  const usuario = await tx.usuario.findUnique({ where: { cliente_id_id: { cliente_id: a.cliente_id, id: a.criado_por } }, select: { id: true, login: true } });
  if (!usuario) throw new Error('quem criou a automação não existe mais');
  const contexto = { origem: ORIGENS.AUTOMACAO, auth: construirAuthContext({ cliente_id: a.cliente_id, usuario_id: usuario.id, login: usuario.login }) };
  const autorizacao = await carregarAutorizacao(contexto);
  if (!autorizacao.ativo) throw new Error('quem criou a automação está inativo');

  // Fatos novos desde o cursor (por evento: a cada passada; por agenda: o acumulado do dia).
  const tipos = tiposDaAutomacao(a);
  const permitidos = new Set(tiposPermitidos(autorizacao).map((f) => f.tipo));
  if (tipos.some((t) => !permitidos.has(t))) throw new Error('quem criou a automação não pode mais ler estes eventos');
  let eventos = [];
  let cursor = a.cursor_eventos;
  if (tipos.length) {
    for (let pagina = 0; pagina < 5; pagina += 1) {
      const r = await lerEventos(contexto, { empresa_id: a.empresa_id, depois: cursor, tipos, limite: 200 });
      eventos = eventos.concat(r.eventos);
      cursor = r.proximo ?? cursor;
      if (r.eventos.length < 200) break;
    }
  }

  let avisos = 0;
  const dia = diaLocal(agora, await fusoDaEmpresa(tx, a.cliente_id, a.empresa_id));
  if (a.acao === 'aviso_eventos' && eventos.length) {
    const porModulo = new Map();
    for (const e of eventos) porModulo.set(e.modulo, [...(porModulo.get(e.modulo) ?? []), e]);
    for (const [modulo, lista] of porModulo) {
      avisos += await gravarAviso(tx, a, { modulo, titulo: a.nome, texto: resumoDosEventos(lista), chave: `auto:${a.id}:${lista.at(-1).id}` });
    }
  }
  if (a.acao === 'aviso_reposicao' && (a.gatilho === 'agenda' || eventos.length)) {
    if (!operacaoPermitida(autorizacao, buscarOperacao(ACOES.aviso_reposicao.leitura))) throw new Error('quem criou a automação não pode mais consultar a reposição');
    const { items } = await listarReposicao(contexto, { empresa_id: a.empresa_id, so_pedindo: true });
    for (const i of items) {
      avisos += await gravarAviso(tx, a, {
        modulo: 'estoque',
        titulo: `${a.nome}: ${i.produto_nome}`,
        texto: `${i.produto_nome} no depósito ${i.local_nome}: saldo ${i.saldo} ${i.unidade ?? ''}, ponto de reposição ${i.ponto_reposicao}.`.replace(/\s+\./, '.'),
        chave: `repos:${a.id}:${i.produto_id}:${i.local_estoque_id}:${dia}`,
      });
    }
  }
  return { avisos, eventos: eventos.length, cursor };
};

/**
 * Uma passada do agendador: roda as automações devidas, cada uma na sua transação, até o tempo acabar.
 * @param {{ limite?: number, tempo_ms?: number }} [opcoes]
 */
export const rodarAutomacoes = async (opcoes = {}) => {
  const prisma = getPrismaClient();
  const limite = opcoes.limite ?? 50;
  const prazo = Date.now() + (opcoes.tempo_ms ?? 40_000);
  const agora = await agoraDoBanco(prisma);
  const devidas = await prisma.automacao.findMany({
    where: { ativo: true, cliente: { ativo: true }, OR: [{ gatilho: 'evento' }, { gatilho: 'agenda', proxima_em: { lte: agora } }] },
    orderBy: [{ ultima_em: { sort: 'asc', nulls: 'first' } }, { id: 'asc' }],
    take: limite,
    select: { id: true, cliente_id: true },
  });
  const resultado = { rodadas: 0, avisos: 0, erros: 0, puladas: 0 };
  for (const { id, cliente_id } of devidas) {
    if (Date.now() > prazo) break;
    try {
      const r = await prisma.$transaction(async (tx) => {
        const travada = /** @type {any[]} */ (await tx.$queryRaw(Prisma.sql`SELECT id FROM "Automacao" WHERE cliente_id = ${cliente_id} AND id = ${id} AND ativo FOR UPDATE SKIP LOCKED`));
        if (!travada.length) return null;
        const a = await tx.automacao.findUnique({ where: { cliente_id_id: { cliente_id, id } } });
        if (!a || (a.gatilho === 'agenda' && (!a.proxima_em || a.proxima_em > agora))) return null;
        const proxima = a.gatilho === 'agenda' ? proximaHora(agora, /** @type {number} */ (a.agenda_hora), await fusoDaEmpresa(tx, cliente_id, a.empresa_id)) : agora;
        try {
          const feito = await executar(tx, a, agora);
          await tx.automacao.update({ where: { cliente_id_id: { cliente_id, id } }, data: { cursor_eventos: feito.cursor, ultima_em: agora, proxima_em: proxima, ultimo_erro: null } });
          return { erro: false, avisos: feito.avisos };
        } catch (erro) {
          // A regra não trava as outras: anota o erro e segue para a próxima hora (agenda) ou passada (evento).
          await tx.automacao.update({ where: { cliente_id_id: { cliente_id, id } }, data: { ultima_em: agora, proxima_em: proxima, ultimo_erro: String(erro?.message ?? erro).slice(0, TAMANHO_ERRO) } });
          return { erro: true, avisos: 0 };
        }
      }, { timeout: 20_000 });
      if (!r) resultado.puladas += 1;
      else if (r.erro) resultado.erros += 1;
      else { resultado.rodadas += 1; resultado.avisos += r.avisos; }
    } catch {
      resultado.erros += 1;
    }
  }
  return resultado;
};

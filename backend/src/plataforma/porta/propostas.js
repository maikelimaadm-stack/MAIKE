/**
 * Propostas: o lançamento que a automação, ou um registro do MAK Studio, deixou pronto. Aqui só se monta e se confere; quem grava é a rota real da operação,
 * com a sessão da pessoa que confirmou.
 */
import { isDeepStrictEqual } from 'node:util';

import { Prisma } from '@prisma/client';

import { CAMPO_RECIBO } from '../../catalogoSistema/contratoCatalogo.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { formatoDaRota } from '../../modules/assistente/assistenteEnsaio.js';
import { pedidosEmLinhas } from '../../modules/assistente/assistenteLancamentos.js';
import { registrarEvento } from '../../modules/auditoria/auditService.js';
import { AppError } from '../../shared/errors/AppError.js';
import { gravandoJunto } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { ORIGENS, comOrigem } from '../../shared/request/origemDaRequisicao.js';
import { moduloDaOperacao } from '../../../../compartilhado/plataforma/automacoes/index.js';
import { ErroPlataforma } from '../../../../compartilhado/plataforma/index.js';
import { escreverCursor, lerCursor } from './avisos.js';
import { corrigirPedido, oQueSeCorrige, semOsCorrigidos } from './corrigirPedido.js';
import { marcarNoRegistro, seguraPorDesligado, semOsDesligados } from './destinosDoStudio.js';
import { EXECUTAVEIS, campoDoRecibo, executarPedido, montarPedido, pedidoConfere, registroDaResposta } from './executorDeOperacoes.js';
import { CRIAR_REGISTRO, modulosParaLancar, montarRegistro, podeDecidirRegistro, registroEmLinhas } from './lancarNoModulo.js';
import { origemVisivel, veOrigem } from './visibilidade.js';

/** Só criar coisa nova: mudar, cancelar ou excluir o que existe pede a pessoa desde o começo. E automação não cria automação. */
export const PROPONIVEIS = Object.freeze(EXECUTAVEIS.filter((op) => op.rota.metodo === 'POST' && !op.rota.url.includes(':id') && !['exclusao', 'cancelamento'].includes(op.tipo) && !/^(automacoes|studio)\./.test(op.id)));

/** Os campos que a operação aceita, lidos do schema da rota. @param {any} op @returns {Record<string, { obrigatorio: boolean }>|null} */
export const camposDaOperacao = (op) => {
  const corpo = formatoDaRota(op.rota.metodo, op.rota.url)?.body;
  if (!corpo?.properties || corpo.additionalProperties !== false) return null;
  const doSistema = new Set(['empresa_id', CAMPO_RECIBO, campoDoRecibo(op), ...Object.keys(op.corpo_fixo ?? {})]);
  return Object.fromEntries(Object.keys(corpo.properties).filter((k) => !doSistema.has(k)).map((k) => [k, { obrigatorio: Boolean(corpo.required?.includes(k)) }]));
};

/** @param {any} db @param {string} operacao @param {any} corpo @param {string} empresaId @param {any} pessoa quem publicou, com os módulos que vê */
export const montarProposta = async (db, operacao, corpo, empresaId, pessoa) => {
  const modulo = moduloDaOperacao(operacao);
  if (modulo) {
    const { url, pedido } = montarPedido(CRIAR_REGISTRO, { corpo: await montarRegistro(db, pessoa, modulo, corpo, empresaId), empresaId, origem: 'automacao' });
    return { operacao: CRIAR_REGISTRO.id, url, corpo: pedido };
  }
  const op = PROPONIVEIS.find((x) => x.id === operacao);
  if (!op || !pessoa.podeFazer(op)) throw new ErroPlataforma('REGRA_NAO_VALE', `quem publicou não pode fazer: ${operacao}`);
  const { url, pedido } = montarPedido(op, { corpo, empresaId, origem: 'automacao' });
  return { operacao, url, corpo: pedido };
};

// ── A decisão da pessoa ──────────────────────────────────────────────────────────────────────────────

/**
 * Confirmação que ficou pelo meio (queda do servidor) volta para a lista depois disto, e qualquer pessoa que possa fazer a
 * operação termina: o recibo é sempre o mesmo, então não grava duas vezes.
 */
const PRESA_MS = 2 * 60_000;
/** Que registro cada operação grava, para a tela abrir. As de rebanho e de cocho não têm tela de um registro só. */
const O_QUE_GRAVA = Object.freeze(/** @type {Record<string, string>} */ ({
  'estoque.entrada.confirmar': 'EntradaEstoque', 'estoque.saida.confirmar': 'SaidaEstoque', 'estoque.ajuste.confirmar': 'AjusteEstoque', 'abastecimento.confirmar': 'AbastecimentoBem',
  'financeiro.criar': 'OperacaoFinanceira', 'manutencao.confirmar': 'ManutencaoBem', 'cadastros.produto.criar': 'Produto', 'cadastros.parceiro.criar': 'Fornecedor', 'cadastros.local_estoque.criar': 'LocalEstoque',
  'cadastros.pasto.criar': 'AreaPastagem', 'cadastros.setor.criar': 'Setor', 'cadastros.lote.criar': 'EntradaAnimais', 'cadastros.bem.criar': 'BemPatrimonial', 'cadastros.marca.criar': 'Marca', 'cadastros.categoria.criar': 'Categoria',
}));
const tipoGravado = (/** @type {any} */ p) => (p.operacao === CRIAR_REGISTRO.id ? `studio.${p.corpo.modulo_id}` : O_QUE_GRAVA[p.operacao] ?? null);
/** Lançado e depois desfeito no destino: a proposta se encerrou com o que foi gravado guardado nela. @param {any} p */
const desfeita = (p) => p.situacao === 'ENCERRADA' && Boolean(p.resultado?.registro?.id);
/** O que a confirmação gravou, se ainda vale. O tipo é o que se guardou ao confirmar. @param {any} p */
const gravado = (p) => {
  const { registro, tipo } = p.situacao === 'CONFIRMADA' ? p.resultado ?? {} : /** @type {any} */ ({});
  return registro?.id && tipo ? { tipo, id: String(registro.id), numero: registro.numero ?? null } : null;
};
const publica = (/** @type {any} */ p, /** @type {any} */ op) => ({
  id: p.id, titulo: p.titulo, operacao: p.operacao, operacao_nome: op?.descricao ?? p.operacao, situacao: p.situacao, automacao_id: p.automacao_id,
  corpo: Object.fromEntries(Object.entries(p.corpo).filter(([k]) => k !== 'empresa_id' && k !== campoDoRecibo(op))), resultado: p.resultado ? { registro: p.resultado.registro, recusa: p.resultado.recusa } : null, registro: gravado(p), desfeita: desfeita(p), de_antes: p.de_antes === true,
  visto: p.updatedAt.toISOString(), vence_em: p.vence_em.toISOString(), criado_em: p.createdAt.toISOString(), decidida_por: p.decidida_por, decidida_por_nome: p.decidida_por_nome ?? null, decidida_em: p.decidida_em?.toISOString() ?? null,
});
const recusar = (/** @type {string} */ motivo, /** @type {string} */ mensagem, /** @type {'nao_encontrado'|'conflito'} */ especie) => new AppError(especie === 'conflito' ? 'PLATAFORMA_CONFLITO' : 'PLATAFORMA_NAO_ENCONTRADO', mensagem, { details: { motivo } });

const presaDesde = () => new Date(Date.now() - PRESA_MS);

/** `LANCADA`: gravou, mesmo que depois tenham desfeito. `NAO_LANCADA`: terminou sem gravar nada (recusada, vencida, ou a situação acabou). */
export const HISTORICO = Object.freeze(['LANCADA', 'NAO_LANCADA']);
const FOI_LANCADA = Prisma.sql`(a.situacao = 'CONFIRMADA' OR (a.situacao = 'ENCERRADA' AND a.resultado->'registro'->>'id' IS NOT NULL))`;
export const LIMITE_DE_PROPOSTAS = 50;
/** @typedef {import('./visibilidade.js').OQueVe} OQueVe */
/**
 * As propostas que a pessoa pode decidir: das operações que ela pode fazer e feitas com dados que ela pode ver.
 * @returns {Promise<{ propostas: any[], proximo: string|null }>}
 * @param {any} pessoa @param {OQueVe} visivel @param {string} empresaId @param {{ situacao?: string, limite?: number, depois?: string, modulo_id?: string, registro_id?: string }} o `depois`: o cursor da página anterior; `modulo_id`, `registro_id`: só o que saiu deste módulo criado, ou deste registro dele
 */
export const paginaDePropostas = async (pessoa, visivel, empresaId, { situacao = 'PENDENTE', limite = LIMITE_DE_PROPOSTAS, depois, modulo_id: modulo, registro_id: registro } = {}) => {
  const ops = new Map(PROPONIVEIS.filter((op) => pessoa.podeFazer(op)).map((op) => [op.id, op]));
  const modulos = modulosParaLancar(pessoa);
  if (modulos.size) ops.set(CRIAR_REGISTRO.id, CRIAR_REGISTRO);
  if (!ops.size) return { propostas: [], proximo: null };
  const qual = situacao === 'PENDENTE'
    ? Prisma.sql`((a.situacao = 'PENDENTE' AND a.vence_em > ${new Date()}) OR (a.situacao = 'CONFIRMANDO' AND a.decidida_em < ${presaDesde()}))`
    : situacao === 'LANCADA' ? FOI_LANCADA : situacao === 'NAO_LANCADA' ? Prisma.sql`(a.situacao IN ('RECUSADA', 'VENCIDA', 'ENCERRADA') AND NOT ${FOI_LANCADA})` : Prisma.sql`a.situacao = ${situacao}`;
  const historico = HISTORICO.includes(situacao);
  // O que espera, o que vence antes primeiro: numa lista comprida, o que está para sair não fica no fim. O que terminou, o mais novo primeiro.
  const espera = situacao === 'PENDENTE';
  const quando = historico ? Prisma.sql`COALESCE(a.decidida_em, a."updatedAt")` : espera ? Prisma.sql`a.vence_em` : Prisma.sql`a."createdAt"`;
  const c = depois ? lerCursor(depois) : null;
  // Dentro da consulta, antes do limite: com muitos esperando, os de um registro não podem sumir atrás dos outros.
  const deOnde = modulo || registro ? Prisma.sql`AND a.automacao_id IS NULL ${modulo ? Prisma.sql`AND a.fonte = ${`studio.${modulo}`}` : Prisma.empty} ${registro ? Prisma.sql`AND a.origem = ${registro}` : Prisma.empty}` : Prisma.empty;
  const lidas = /** @type {any[]} */ (await getPrismaClient().$queryRaw(Prisma.sql`
    SELECT a.*, ${quando} AS quando, u.nome AS decidida_por_nome,
           EXISTS (SELECT 1 FROM "Automacao" r WHERE r.cliente_id = a.cliente_id AND r.id = a.automacao_id AND a.versao < r.definicao_versao) AS de_antes FROM "PropostaAutomacao" a LEFT JOIN "Usuario" u ON u.cliente_id = a.cliente_id AND u.id = a.decidida_por
     WHERE a.cliente_id = ${pessoa.clienteId} AND a.empresa_id = ${empresaId} AND a.operacao = ANY(${[...ops.keys()]}::text[]) AND (a.operacao <> ${CRIAR_REGISTRO.id} OR a.corpo->>'modulo_id' = ANY(${[...modulos.keys()]}::text[])) AND ${qual} AND ${origemVisivel(visivel)} ${deOnde} ${historico ? Prisma.empty : semOsDesligados()}
       ${c ? Prisma.sql`AND (${quando}, a.id) ${espera ? Prisma.sql`>` : Prisma.sql`<`} (${c.t}, ${c.i})` : Prisma.empty}
     ORDER BY ${espera ? Prisma.sql`${quando} ASC, a.id ASC` : Prisma.sql`${quando} DESC, a.id DESC`} LIMIT ${limite + 1}`));
  const pagina = lidas.slice(0, limite);
  const linhas = pagina.filter((p) => p.operacao !== CRIAR_REGISTRO.id || historico || podeDecidirRegistro(p, modulos));
  const publicas = linhas.map((p) => publica(p, ops.get(p.operacao)));
  const corrigir = linhas.map((p) => (p.situacao === 'PENDENTE' ? oQueSeCorrige(p, ondeGrava(p, modulos)) : []));
  // Quem confere lê nomes, não códigos. Com o que corrigir, também o resumo sem isso, para ficar ao lado dos campos.
  const aEscrever = [...publicas, ...publicas.flatMap((p, i) => (corrigir[i].length ? [{ ...p, corpo: semOsCorrigidos(p.corpo, corrigir[i], ondeGrava(linhas[i], modulos).modulo) }] : []))];
  const doSistema = await pedidosEmLinhas(pessoa.clienteId, empresaId, aEscrever.filter((p) => p.operacao !== CRIAR_REGISTRO.id));
  const escritas = aEscrever.map((p) => (p.operacao === CRIAR_REGISTRO.id ? registroEmLinhas(p.corpo, modulos) : /** @type {any} */ (doSistema.shift())));
  const fixas = escritas.slice(publicas.length);
  return {
    // O histórico chega a quem não vê algum campo do módulo: vão as linhas que ela vê, e não o pedido cru.
    propostas: publicas.map((p, i) => ({ ...p, operacao_nome: escritas[i].nome ?? p.operacao_nome, linhas: escritas[i].linhas, ...(historico ? { corpo: {} } : {}), ...(corrigir[i].length ? { corrigir: corrigir[i], linhas_fixas: /** @type {any} */ (fixas.shift()).linhas } : {}) })),
    proximo: lidas.length > limite ? escreverCursor({ createdAt: pagina[pagina.length - 1].quando, id: pagina[pagina.length - 1].id }) : null,
  };
};
/** Só a primeira página. @param {any} pessoa @param {OQueVe} visivel @param {string} empresaId @param {Parameters<typeof paginaDePropostas>[3]} [o] */
export const listarPropostas = async (pessoa, visivel, empresaId, o) => (await paginaDePropostas(pessoa, visivel, empresaId, o)).propostas;

/** @param {any} pessoa @param {OQueVe} visivel @param {string} empresaId @param {string} id */
const abrir = async (pessoa, visivel, empresaId, id) => {
  const p = await getPrismaClient().propostaAutomacao.findUnique({ where: { cliente_id_id: { cliente_id: pessoa.clienteId, id } } });
  const doModulo = p?.operacao === CRIAR_REGISTRO.id;
  const op = doModulo ? CRIAR_REGISTRO : PROPONIVEIS.find((x) => x.id === p?.operacao);
  // Quem não pode fazer a operação, ou não vê os dados dela, não fica sabendo que a proposta existe.
  if (!p || p.empresa_id !== empresaId || !op || !(doModulo ? podeDecidirRegistro(p, modulosParaLancar(pessoa)) : pessoa.podeFazer(op)) || !veOrigem(visivel, p) || seguraPorDesligado(p)) throw recusar('proposta_nao_encontrada', 'proposta não encontrada', 'nao_encontrado');
  return { p, op };
};
/** O módulo criado onde esta grava, ou o corpo que a rota do sistema aceita. @param {any} p @param {ReturnType<typeof modulosParaLancar>} modulos @returns {import('./corrigirPedido.js').Onde} */
const ondeGrava = (p, modulos) => {
  if (p.operacao === CRIAR_REGISTRO.id) return { modulo: modulos.get(p.corpo.modulo_id) };
  const rota = PROPONIVEIS.find((x) => x.id === p.operacao)?.rota;
  return { formato: rota && formatoDaRota(rota.metodo, rota.url)?.body };
};
const jaDecidida = () => recusar('proposta_decidida', 'esta proposta já foi decidida ou venceu', 'conflito');

/** Sem mais nada pendente destas automações, o aviso das propostas fica resolvido. @param {any} tx @param {string} clienteId @param {string[]} automacoes */
const resolverAvisos = (tx, clienteId, automacoes) => (automacoes.length ? tx.$executeRaw(Prisma.sql`
  UPDATE "AvisoInterno" a SET resolvido_em = now(), "updatedAt" = now()
   WHERE a.cliente_id = ${clienteId} AND a.automacao_id = ANY(${automacoes}::text[]) AND a.registro_tipo = 'PropostaAutomacao' AND a.resolvido_em IS NULL
     AND NOT EXISTS (SELECT 1 FROM "PropostaAutomacao" p WHERE p.cliente_id = a.cliente_id AND p.automacao_id = a.automacao_id AND p.situacao IN ('PENDENTE', 'CONFIRMANDO'))`) : 0);

/**
 * A regra desligada não olha mais: o que ela tinha avisado deixa de contar como em aberto. O lançamento que ela deixou pronto continua
 * esperando a decisão de alguém, até vencer. @param {any} tx @param {string[]} automacoes
 */
export const resolverSituacoes = (tx, automacoes) => tx.$executeRaw(Prisma.sql`
  UPDATE "AvisoInterno" SET resolvido_em = now(), "updatedAt" = now()
   WHERE automacao_id = ANY(${automacoes}::text[]) AND resolvido_em IS NULL AND cardinality(situacoes) > 0 AND registro_tipo IS DISTINCT FROM 'PropostaAutomacao'`);
/** De cada origem, só conta a última proposta. @param {any} tx @param {{ cliente_id: string, id: string }} automacao @param {string[]} origens @returns {Promise<Set<string>>} */
export const origensVencidas = async (tx, { cliente_id, id }, origens) => new Set((/** @type {any[]} */ (await tx.$queryRaw(Prisma.sql`
  SELECT DISTINCT ON (origem) origem, situacao FROM "PropostaAutomacao" WHERE cliente_id = ${cliente_id} AND automacao_id = ${id} AND origem = ANY(${origens}::text[]) ORDER BY origem, "createdAt" DESC, id DESC`)))
  .filter((p) => p.situacao === 'VENCIDA').map((p) => p.origem));

/**
 * A situação que pediu a proposta acabou, ou a automação mudou desde então: a que ninguém decidiu é encerrada, e a versão de agora deixa a dela.
 * @param {any} tx @param {{ cliente_id: string, id: string, definicao_versao: number }} automacao @param {string[]} valendo
 */
export const encerrarPropostas = async (tx, { cliente_id, id, definicao_versao }, valendo) => {
  const { count } = await tx.propostaAutomacao.updateMany({ where: { cliente_id, automacao_id: id, situacao: 'PENDENTE', OR: [{ origem: { notIn: valendo } }, { versao: { lt: definicao_versao } }] }, data: { situacao: 'ENCERRADA' } });
  if (count) await resolverAvisos(tx, cliente_id, [id]);
};

/** As que esperam destas origens: o registro que as pediu mudou. @param {any} tx @param {{ cliente_id: string, id: string }} automacao @param {string[]} origens */
export const encerrarEstas = async (tx, { cliente_id, id }, origens) => {
  if (!origens.length) return;
  const { count } = await tx.propostaAutomacao.updateMany({ where: { cliente_id, automacao_id: id, situacao: 'PENDENTE', origem: { in: origens } }, data: { situacao: 'ENCERRADA' } });
  if (count) await resolverAvisos(tx, cliente_id, [id]);
};
/** Letras do resumo que diz de onde uma proposta veio. A do registro com várias linhas é o resumo dele e, em seguida, o da linha. */
export const TAMANHO_DO_RESUMO = 32;
/**
 * As que esperam destes registros, linha por linha, menos as que ainda valem. @param {any} tx @param {{ cliente_id: string, id: string }} automacao
 * @param {string[]} registros o resumo de cada um @param {string[]} valem as origens que ficam
 */
export const encerrarDosRegistros = async (tx, { cliente_id, id }, registros, valem) => {
  if (!registros.length) return;
  const count = await tx.$executeRaw(Prisma.sql`
    UPDATE "PropostaAutomacao" SET situacao = 'ENCERRADA', "updatedAt" = now()
     WHERE cliente_id = ${cliente_id} AND automacao_id = ${id} AND situacao = 'PENDENTE'
       AND left(origem, ${TAMANHO_DO_RESUMO}::int) = ANY(${registros}::text[]) AND NOT (origem = ANY(${valem}::text[]))`);
  if (count) await resolverAvisos(tx, cliente_id, [id]);
};
/** O recibo é novo a cada vez e não conta. @param {{ titulo: string, operacao: string, corpo: any }} a @param {{ titulo: string, operacao: string, corpo: any }} b */
export const mesmoPedido = (a, b) => {
  const semRecibo = (/** @type {any} */ p) => Object.fromEntries(Object.entries(p.corpo).filter(([k]) => k !== CAMPO_RECIBO && k !== campoDoRecibo(PROPONIVEIS.find((x) => x.id === p.operacao)) && !(p.operacao === CRIAR_REGISTRO.id && k === 'registro_id')));
  return a.titulo === b.titulo && a.operacao === b.operacao && isDeepStrictEqual(semRecibo(a), semRecibo(b));
};

/**
 * A pessoa confirmou: a rota real grava, com a sessão, a permissão e o recibo de sempre. Se a rota recusar, a proposta
 * continua pendente, com o motivo e como a automação a deixou.
 * @param {any} contexto @param {any} pessoa @param {OQueVe} visivel @param {string} empresaId @param {string} id @param {import('./executorDeOperacoes.js').EscreverRota} escreverRota
 * @param {{ corrigir?: readonly import('./corrigirPedido.js').Correcao[], visto?: string }} [o] `corrigir`: o que a pessoa mudou antes de confirmar; `visto`: de quando é o que ela leu
 */
export const confirmarProposta = async (contexto, pessoa, visivel, empresaId, id, escreverRota, { corrigir = [], visto } = {}) => {
  const { p, op } = await abrir(pessoa, visivel, empresaId, id);
  if (['PENDENTE', 'CONFIRMANDO'].includes(p.situacao) && visto && visto !== p.updatedAt.toISOString()) throw recusar('proposta_mudou', 'este lançamento mudou depois que você abriu a lista; confira e confirme de novo', 'conflito');
  // Presa: pode já ter gravado como estava. Refazer com outro valor diria que gravou o que não gravou.
  if (corrigir.length && p.situacao === 'CONFIRMANDO') throw recusar('confirmacao_incerta', 'ainda não dá para saber se este lançamento já foi gravado; confirme como ele está', 'conflito');
  const feito = corrigir.length ? corrigirPedido(p, corrigir, ondeGrava(p, modulosParaLancar(pessoa))) : { corpo: /** @type {any} */ (p.corpo), mudou: [] };
  if ('motivo' in feito) return { confirmada: false, motivo: feito.motivo };
  const { corpo } = feito;
  if (!pedidoConfere(op, { url: p.url, corpo, empresaId })) throw recusar('proposta_antiga', 'a operação mudou desde que a proposta foi feita; recuse esta e espere a próxima', 'conflito');
  // A correção fica guardada antes de gravar: quem retomar uma presa repete o mesmo pedido, e ainda sabe o que mudou e como era.
  const correcao = feito.mudou.length ? { mudou: feito.mudou, corpo: /** @type {any} */ (p.corpo) } : p.situacao === 'CONFIRMANDO' ? /** @type {any} */ (p.resultado)?.correcao ?? null : null;
  const agora = new Date();
  const onde = { cliente_id: p.cliente_id, id: p.id };
  const { count } = await getPrismaClient().propostaAutomacao.updateMany({
    // `updatedAt`: o pedido que vai para a rota é o que foi lido, e não o que outra pessoa corrigiu no meio.
    where: { ...onde, updatedAt: p.updatedAt, OR: [{ situacao: 'PENDENTE', vence_em: { gt: agora } }, { situacao: 'CONFIRMANDO', decidida_em: { lt: presaDesde() } }] },
    data: { situacao: 'CONFIRMANDO', decidida_por: pessoa.usuarioId, decidida_em: agora, ...(correcao ? { corpo, resultado: { correcao } } : {}) },
  });
  if (!count) throw jaDecidida();
  // O registro do Studio fica marcado na transação em que a rota grava: queda no meio do caminho não deixa um sem o outro.
  const naRota = () => gravandoJunto(corpo[campoDoRecibo(op)], (tx, resposta) => marcarNoRegistro(tx, p, registroDaResposta(resposta)), () => executarPedido(op, { url: p.url, corpo }, escreverRota));
  const r = /** @type {any} */ (await comOrigem(ORIGENS.AUTOMACAO, naRota));
  // Fica presa, para refazer com o mesmo recibo, quando não dá para saber se gravou: 5xx, recibo em disputa, ou quem retomou
  // uma presa foi barrado antes de a rota olhar o recibo. Nos outros 4xx, nada foi gravado.
  const incerta = !r.lancado && (r.status >= 500 || String(r.code ?? '').startsWith('IDEMPOTENCY') || (p.situacao === 'CONFIRMANDO' && [401, 403].includes(r.status)));
  if (incerta) throw recusar('confirmacao_incerta', 'o sistema não respondeu; tente de novo em dois minutos (não grava duas vezes)', 'conflito');
  // Com vários itens, a pessoa precisa saber qual deles o destino recusou.
  const motivo = !r.lancado && Number.isInteger(r.indice) && corpo.itens?.length > 1 ? `item ${r.indice + 1}: ${r.mensagem}` : r.mensagem;
  await getPrismaClient().$transaction(async (tx) => {
    await tx.propostaAutomacao.update({
      where: { cliente_id_id: onde },
      data: r.lancado ? { situacao: 'CONFIRMADA', resultado: { registro: r.registro ?? null, tipo: tipoGravado(p) } } : { situacao: 'PENDENTE', decidida_por: null, decidida_em: null, resultado: { recusa: motivo }, ...(correcao ? { corpo: correcao.corpo } : {}) },
    });
    if (!r.lancado) return;
    // A confirmação que tinha ficado pela metade antes de o banco guardar isto: a rota só repetiu a resposta.
    await marcarNoRegistro(tx, p, r.registro);
    await registrarEvento(contexto, { acao: 'automacao.proposta_confirmada', entidade: 'PropostaAutomacao', entidadeId: p.id, dadosNovos: { operacao: p.operacao, registro: r.registro ?? null, ...(correcao ? { corrigido: correcao.mudou } : {}) } }, tx);
    await resolverAvisos(tx, p.cliente_id, [p.automacao_id].filter(Boolean));
  });
  return r.lancado ? { confirmada: true, registro: r.registro ?? null } : { confirmada: false, motivo };
};

/** A confirmação que ficou pelo meio chegou a gravar? O recibo dela diz; no cadastro, que nasce com o código do pedido, o próprio registro. @param {any} p @param {any} op */
const chegouAGravar = async (p, op) => {
  const recibo = p.corpo[campoDoRecibo(op)];
  if (campoDoRecibo(op) === CAMPO_RECIBO) return (await getPrismaClient().operacaoIdempotente.count({ where: { cliente_id: p.cliente_id, operation_key: recibo } })) > 0;
  const modelo = O_QUE_GRAVA[p.operacao];
  const tabela = modelo ? /** @type {any} */ (getPrismaClient())[`${modelo[0].toLowerCase()}${modelo.slice(1)}`] : null;
  // Sem saber onde olhar, não se diz que nada foi gravado.
  return tabela ? (await tabela.count({ where: { cliente_id: p.cliente_id, id: recibo } })) > 0 : true;
};
/**
 * A que ficou no meio de uma confirmação também se recusa, se nada chegou a ser gravado; se chegou, quem termina é o Confirmar.
 * @param {any} contexto @param {any} pessoa @param {OQueVe} visivel @param {string} empresaId @param {string} id
 */
export const recusarProposta = async (contexto, pessoa, visivel, empresaId, id) => {
  const { p, op } = await abrir(pessoa, visivel, empresaId, id);
  const presa = p.situacao === 'CONFIRMANDO' && p.decidida_em < presaDesde();
  if (presa && await chegouAGravar(p, op)) throw recusar('ja_gravada', 'este lançamento já tinha sido gravado quando o sistema parou; toque em Confirmar para terminar, sem gravar de novo', 'conflito');
  await getPrismaClient().$transaction(async (tx) => {
    const { count } = await tx.propostaAutomacao.updateMany({ where: { cliente_id: p.cliente_id, id: p.id, ...(presa ? { situacao: 'CONFIRMANDO', updatedAt: p.updatedAt } : { situacao: 'PENDENTE' }) }, data: { situacao: 'RECUSADA', decidida_por: pessoa.usuarioId, decidida_em: new Date() } });
    if (!count) throw jaDecidida();
    await registrarEvento(contexto, { acao: 'automacao.proposta_recusada', entidade: 'PropostaAutomacao', entidadeId: p.id }, tx);
    await resolverAvisos(tx, p.cliente_id, [p.automacao_id].filter(Boolean));
  });
  return { recusada: true };
};

/** Proposta que ninguém decidiu a tempo: vence, sem gravar nada, e o aviso dela fica resolvido. @returns {Promise<number>} */
export const vencerPropostas = () => getPrismaClient().$transaction(async (tx) => {
  const vencidas = /** @type {any[]} */ (await tx.$queryRaw(Prisma.sql`
    UPDATE "PropostaAutomacao" SET situacao = 'VENCIDA', "updatedAt" = now() WHERE situacao = 'PENDENTE' AND vence_em <= ${new Date()} RETURNING cliente_id, automacao_id`));
  /** @type {Map<string, Set<string>>} */
  const por = new Map();
  for (const v of vencidas) if (v.automacao_id) por.set(v.cliente_id, (por.get(v.cliente_id) ?? new Set()).add(v.automacao_id));
  for (const [clienteId, ids] of por) await resolverAvisos(tx, clienteId, [...ids]);
  return vencidas.length;
});

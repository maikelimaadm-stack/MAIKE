/**
 * D-PROD-730 — a volta dos lançamentos de rebanho: MovimentacaoMapa, Lote. Contrato em `../lixeiraRefazer.js`.
 *
 * Os dois voltam COMO ERAM, com os mesmos ids (não são lançados de novo): o motor do rebanho regrava ou reativa as linhas e
 * reconfere tudo (`rebanhoLedgerRestauracao.js`). O item é travado primeiro, e a permissão é relida na transação: a de
 * excluir e a de lançar o mesmo tipo.
 */

import { exigirAuthContext } from '../../../shared/auth/authContext.js';
import { TELAS, acaoNaoPermitida, acessoTotal, chaveMapaDoTipo, exigirExclusaoMovimentacaoLote, exigirTela, mapaPermite } from '../../../shared/auth/autorizacaoTela.js';
import { AppError } from '../../../shared/errors/AppError.js';
import { emTransacao } from '../../../shared/prisma/transacaoConcorrente.js';
import { getPrismaClient } from '../../../database/prismaClient.js';
import { contaAPagarAtiva } from '../../lotes/contaAPagarDaEntrada.js';
import { devolverOrigemDoNascimento } from '../../lotes/origemNascimentoExclusao.js';
import { buscarLote, desmarcarLoteExcluido } from '../../lotes/loteRepository.js';
import { TIPO_MOVIMENTO_IDENTIFICADOR } from '../../rebanhoLedger/rebanhoLedgerIdentificador.js';
import { devolverEntrada, devolverMovimento, semVolta } from '../../rebanhoLedger/rebanhoLedgerRestauracao.js';
import { travarAreasDoLoteNoLedger } from '../../rebanhoLedger/rebanhoLedgerService.js';

const TX = Object.freeze({ maxWait: 5000, timeout: 20000, lockTimeoutMs: 8000 });

/** O que falta pode estar na lixeira: aí o aviso é restaurá-lo antes. @param {string} clienteId @param {any} erro */
const pedirQuemFalta = async (clienteId, erro) => {
  const falta = erro instanceof AppError ? /** @type {any} */ (erro.details)?.falta : null;
  if (!falta) throw erro;
  const id = String(falta.registro_id);
  const onde = {
    Nascimento: { entidade: 'MovimentacaoMapa', dados: { path: ['evento_id'], equals: id } },
    PosicaoRebanho: { entidade: 'MovimentacaoMapa', dados: { path: ['posicoes_removidas'], array_contains: [id] } },
  }[/** @type {string} */ (falta.entidade)] ?? { entidade: falta.entidade, registro_id: id };
  const antes = await getPrismaClient().itemLixeira.findFirst({
    where: { cliente_id: clienteId, situacao: 'NA_LIXEIRA', expira_em: { gt: new Date() }, ...onde }, orderBy: { excluido_em: 'desc' }, select: { id: true, nome: true, entidade: true },
  });
  if (!antes) throw erro;
  throw new AppError('LIXEIRA_RESTAURE_ANTES', `Restaure antes: "${antes.nome}".`, { cause: erro, details: { item_id: antes.id, entidade: antes.entidade } });
};

/** O guardado do item, já travado. @param {any} tx @param {string} clienteId @param {string} id */
const guardado = async (tx, clienteId, id) =>
  /** @type {any} */ ((await tx.itemLixeira.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id } }, select: { dados: true } }))?.dados);

/**
 * Trava o item, devolve o registro e conclui, numa transação só. Item já restaurado por outro pedido: nada a fazer.
 * @param {any} contexto @param {any} item @param {import('../lixeiraRefazer.js').Ajuda} ajuda
 * @param {(tx: any, atual: any, dados: any) => Promise<string[]>} devolver os avisos
 */
const naTransacao = async (contexto, item, ajuda, devolver) => {
  const { clienteId } = exigirAuthContext(contexto?.auth);
  const avisos = await emTransacao(TX, async (tx) => {
    const atual = await ajuda.travar(tx, clienteId, item.id);
    if (!atual) return [];
    const feitos = await devolver(tx, atual, await guardado(tx, clienteId, item.id));
    await ajuda.concluir(contexto, tx, atual, null);
    return feitos;
  }).catch((erro) => pedirQuemFalta(clienteId, erro));
  return { id: null, avisos };
};

/** Quem devolve o movimento também poderia lançá-lo: a chave do mapa do tipo (o identificador usa a de renomear). */
const exigirLancar = (/** @type {any} */ aut, /** @type {unknown} */ tipo) => {
  const chave = tipo === TIPO_MOVIMENTO_IDENTIFICADOR ? 'renomear_lotes' : chaveMapaDoTipo(tipo);
  if (acessoTotal(aut) || (chave && mapaPermite(aut, chave))) return;
  throw acaoNaoPermitida({ tela: TELAS.MAPA_GERAL.tela, mapa: chave });
};

/** @type {Record<string, import('../lixeiraRefazer.js').Refazer>} */
export const REFAZER_REBANHO = {
  MovimentacaoMapa: (contexto, item, _chave, ajuda) => naTransacao(contexto, item, ajuda, async (tx, atual, dados) => {
    exigirLancar(await exigirExclusaoMovimentacaoLote(contexto, tx), dados.linhas.MovimentacaoMapa[0].dados?.tipo);
    const r = await devolverMovimento(tx, contexto, { itemId: atual.id, retrato: dados });
    if (r.evento_tipo === 'NASCIMENTO') await devolverOrigemDoNascimento(tx, contexto, { empresaId: r.empresa_id, eventoId: r.evento_id, movimentacaoId: atual.registro_id });
    return r.avisos;
  }),

  Lote: (contexto, item, _chave, ajuda) => naTransacao(contexto, item, ajuda, async (tx, atual, dados) => {
    const { clienteId } = exigirAuthContext(contexto?.auth);
    await exigirTela(contexto, TELAS.LOTES, 'excluir', tx);
    await exigirTela(contexto, TELAS.LOTES, 'novo', tx);
    // A mesma ordem da exclusão: áreas → entrada → cochos → posições.
    await travarAreasDoLoteNoLedger(tx, clienteId, atual.registro_id);
    await tx.$queryRaw`SELECT id FROM "CADANIMAIS" WHERE cliente_id = ${clienteId} AND id = ${atual.registro_id} FOR UPDATE`;
    const lote = await buscarLote(clienteId, atual.registro_id, tx);
    if (!lote?.excluido_em) throw semVolta('esta entrada não está mais excluída no cadastro.');
    await desmarcarLoteExcluido(tx, clienteId, lote.id);
    if (dados?.desfeito) await devolverEntrada(tx, contexto, { lote, desfeito: dados.desfeito });
    const semConta = lote.operacao_financeira_id && !(await contaAPagarAtiva(tx, clienteId, lote.operacao_financeira_id));
    return semConta ? ['A conta a pagar desta compra não volta junto: confira na Central de Lançamentos.'] : [];
  }),
};

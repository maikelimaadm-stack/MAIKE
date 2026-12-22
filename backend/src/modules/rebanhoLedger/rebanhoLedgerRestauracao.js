/**
 * D-PROD-730 — a volta da lixeira no motor do rebanho.
 *
 * MOVIMENTO do mapa (a exclusão apaga as linhas): `retratarMovimento` copia, ANTES da reversão, o movimento, o evento, as
 * partidas, os pesos e os grupos tocados; `devolverMovimento` os regrava com os mesmos ids. ENTRADA de animais (a exclusão
 * só desativa): `devolverEntrada` reativa exatamente o que ela desativou.
 *
 * O retrato é feito pelo banco (`to_jsonb`), vai para o item como texto e é relido pelo banco: nenhum peso passa pelo
 * JavaScript. No item ele é JSON de verdade, para a troca do nome de quem saiu (`copiasDoNome.js`) alcançar. As linhas voltam
 * sob as travas dos manejos (empresa → áreas → cochos → posições) e pelas guardas de todo fato novo: saldo de cada grupo e
 * de cada origem ≥ 0 em todas as datas, peso causal e pré-condições (`exceto` vazio: o próprio fato é reconferido).
 * Se um lançamento posterior depende do que mudou, 409 `LIXEIRA_SEM_VOLTA` e a transação do chamador desfaz tudo.
 */

import { Prisma } from '@prisma/client';

import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { STATUS_EXCLUIDO } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { sincronizarCochosDasAreas, travarCochosDasAreas } from '../suplementacaoEventos/passagensCocho.js';
import { gravarFatorConsumo } from './rebanhoLedgerFatorConsumo.js';
import { ativacaoTravadaDaEmpresa, auditarPosicoes, colunasDaCopia, diaDoBanco, fatorConsumoNum, ponto, travarAreas, travarPosicoes } from './rebanhoLedgerNucleo.js';
import { devolverPartidas, validarEReprojetarPorOrigem, verificarDependenciasTemporaisModeloNovo } from './rebanhoLedgerOrigem.js';
import { reciboDeOrigemDoFato } from './rebanhoLedgerService.js';

/** @typedef {{ entidade: string, registro_id: string }} Falta o que restaurar antes, quando está na lixeira */

/** @param {string} porque @param {Record<string, unknown>} [details] */
export const semVolta = (porque, details = {}) => new AppError('LIXEIRA_SEM_VOLTA', `Não dá para restaurar: ${porque}`, { details });

/** AAAA-MM-DD → dd/mm/aaaa. @param {unknown} dia */
export const diaBr = (dia) => String(dia ?? '').slice(0, 10).split('-').reverse().join('/');

const TIPO_LEGIVEL = Object.freeze({
  SALDO_ABERTURA: 'saldo de abertura', ENTRADA: 'entrada de animais', TRANSFERENCIA: 'transferência', MORTE: 'morte', ABATE: 'abate',
  NASCIMENTO: 'nascimento', PESAGEM: 'pesagem', MUDANCA_CATEGORIA: 'mudança de categoria', JUNCAO: 'junção',
});
/** @param {any} d */
const fatoLegivel = (d) => `${TIPO_LEGIVEL[/** @type {keyof typeof TIPO_LEGIVEL} */ (d?.tipo)] ?? 'lançamento'} de ${diaBr(d?.data)}`;

/**
 * As guardas do motor, ditas para quem está restaurando.
 * @param {string[]} eventoIds os fatos que estão voltando @param {() => Promise<void>} conferir
 */
const comMotivoDaVolta = async (eventoIds, conferir) => {
  try {
    await conferir();
  } catch (erro) {
    if (!(erro instanceof AppError)) throw erro;
    const d = /** @type {any} */ (erro.details ?? {});
    const proprio = eventoIds.includes(d.evento_id);
    const recusar = (/** @type {string} */ porque) => new AppError('LIXEIRA_SEM_VOLTA', `Não dá para restaurar: ${porque}`, { cause: erro, details: { ...d, codigo: erro.code } });
    if (erro.code === 'REBANHO_SALDO_ORIGEM_NEGATIVO') throw recusar(`em ${diaBr(d.data)} faltariam cabeças da entrada${d.numero_entrada ? ` Nº ${d.numero_entrada}` : ''} no grupo, porque outros lançamentos usam estas cabeças. Exclua-os antes ou lance de novo.`);
    if (erro.code === 'REBANHO_PESO_DEPENDENCIA_CAUSAL') {
      throw recusar(proprio
        ? 'o rebanho mudou antes da data deste lançamento e o peso médio guardado não vale mais. Lance-o de novo.'
        : `o peso médio de outro lançamento (${fatoLegivel(d)}) foi calculado sem este. Exclua-o antes ou lance este de novo.`);
    }
    if (erro.code === 'REBANHO_DEPENDENCIA_FATO_SEM_SALDO') {
      throw recusar(proprio
        ? `em ${diaBr(d.data)} não há mais animais ${d.tipo === 'NASCIMENTO' ? 'de matriz no pasto' : 'no grupo'}.`
        : `outro lançamento (${fatoLegivel(d)}) ficaria sem animais na data dele. Exclua-o antes.`);
    }
    throw erro;
  }
};

/** No lugar do detalhe do 409 de saldo: recusa já com o grupo e o dia na mensagem. @param {Map<string, any>} grupos @returns {(neg: { posicao_id: string, dia: string, saldo: number }) => never} */
const saldoNegativo = (grupos) => (neg) => {
  const g = grupos.get(neg.posicao_id);
  throw semVolta(`em ${diaBr(neg.dia)} o grupo "${g?.nome ?? 'do pasto'}" ficaria com ${neg.saldo} cabeças, porque outros lançamentos usam estes animais. Exclua-os antes ou lance de novo.`, {
    data: neg.dia, posicao_id: neg.posicao_id, saldo_resultante: neg.saldo, ...(g?.faltava ? { falta: { entidade: 'PosicaoRebanho', registro_id: neg.posicao_id } } : {}),
  });
};

/** Os pastos do fato, travados; pasto que saiu ou foi inativado (e receberia animais) recusa. */
const travarPastos = async (tx, clienteId, empresaId, areaIds, recebem) => {
  const areas = await travarAreas(tx, clienteId, empresaId, areaIds);
  await travarCochosDasAreas(tx, clienteId, areaIds); // área → cocho → posição, como nos manejos
  for (const id of areaIds) {
    const area = areas.get(id);
    if (!area) throw semVolta('o pasto deste lançamento não existe mais nesta fazenda.', { area_id: id });
    if (area.ativo === false && recebem.has(id)) throw semVolta(`o pasto "${area.nome}" está inativo. Reative-o antes.`, { area_id: id });
  }
  return areas;
};

/** As origens das cabeças continuam no cadastro (a do próprio nascimento volta junto). */
const exigirOrigens = async (tx, clienteId, origemIds, nascimentoEventoId = null) => {
  const ids = [...new Set(origemIds)];
  const origens = new Map((await tx.entradaAnimais.findMany({
    where: { cliente_id: clienteId, id: { in: ids } }, select: { id: true, numero_entrada: true, excluido_em: true, nascimento_evento_id: true },
  })).map((/** @type {any} */ o) => [o.id, o]));
  for (const id of ids) {
    const o = origens.get(id);
    if (o && (!o.excluido_em || (nascimentoEventoId && o.nascimento_evento_id === nascimentoEventoId))) continue;
    throw semVolta(`a entrada de animais${o ? ` Nº ${o.numero_entrada}` : ''} de onde vieram estas cabeças foi excluída.`, {
      falta: o?.nascimento_evento_id ? { entidade: 'Nascimento', registro_id: o.nascimento_evento_id } : { entidade: 'Lote', registro_id: id },
    });
  }
};

// ─── Movimento do mapa ─────────────────────────────────────────────────────

/**
 * O retrato do fato, como está agora (chamar antes de reverter, com o movimento travado). `linhas` é o texto do banco.
 * @param {any} tx @param {string} clienteId @param {any} mov o MovimentacaoMapa travado
 * @returns {Promise<{ evento_id: string, linhas: string, medicao_no_cocho: boolean }>}
 */
export const retratarMovimento = async (tx, clienteId, mov) => {
  const eventoId = String(mov.dados.efeito_servidor.evento_id);
  const [r] = /** @type {Array<{ linhas: string, medicao_no_cocho: boolean }>} */ (await tx.$queryRaw`
    WITH partidas AS (SELECT * FROM "PartidaRebanho" WHERE cliente_id = ${clienteId} AND evento_id = ${eventoId}),
         pesos AS (SELECT * FROM "PesoRebanho" WHERE cliente_id = ${clienteId} AND evento_id = ${eventoId}),
         grupos AS (SELECT * FROM "PosicaoRebanho" WHERE cliente_id = ${clienteId} AND id IN (SELECT posicao_id FROM partidas UNION SELECT posicao_id FROM pesos))
    SELECT jsonb_build_object(
             'MovimentacaoMapa', (SELECT COALESCE(jsonb_agg(to_jsonb(x)), '[]'::jsonb) FROM "MovimentacaoMapa" x WHERE x.cliente_id = ${clienteId} AND x.id = ${mov.id}),
             'EventoRebanho', (SELECT COALESCE(jsonb_agg(to_jsonb(x)), '[]'::jsonb) FROM "EventoRebanho" x WHERE x.cliente_id = ${clienteId} AND x.id = ${eventoId}),
             'PartidaRebanho', (SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.id), '[]'::jsonb) FROM partidas x),
             'PesoRebanho', (SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.id), '[]'::jsonb) FROM pesos x),
             'PosicaoRebanho', (SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.id), '[]'::jsonb) FROM grupos x))::text AS linhas,
           -- A exclusão desfaz a correção de consumo que uma medição do cocho fez por causa deste fato, e a volta não a refaz.
           EXISTS (SELECT 1 FROM "SuplementacaoLote" l WHERE l.cliente_id = ${clienteId} AND l.dados->'passagem_fechada_por'->>'id' = ${eventoId}
                      AND jsonb_typeof(l.dados->'passagem_reajuste') = 'object' AND COALESCE(l.dados->>'situacao', '') <> 'cancelado') AS medicao_no_cocho`);
  return { evento_id: eventoId, linhas: r.linhas, medicao_no_cocho: r.medicao_no_cocho };
};

/** Os grupos que saíram com a exclusão voltam com o mesmo id, vazios (a reprojeção põe as cabeças e o peso). */
const devolverGrupos = async (tx, clienteId, copia, faltam) => {
  for (const p of faltam) {
    const recriado = await tx.posicaoRebanho.findUnique({
      where: { cliente_id_empresa_id_area_id_chave_identidade: { cliente_id: clienteId, empresa_id: p.empresa_id, area_id: p.area_id, chave_identidade: p.chave_identidade } }, select: { id: true },
    });
    if (recriado) throw semVolta(`depois da exclusão, outro lançamento já pôs animais no grupo "${p.nome}". Exclua-o antes ou lance este de novo.`, { posicao_id: recriado.id });
    if (p.lote_operacional_id && !(await tx.loteOperacional.findFirst({ where: { cliente_id: clienteId, empresa_id: p.empresa_id, id: p.lote_operacional_id }, select: { id: true } }))) {
      throw semVolta(`o lote do grupo "${p.nome}" não existe mais.`, { lote_operacional_id: p.lote_operacional_id });
    }
    if (p.categoria_manejo_id && !(await tx.categoriaManejo.findFirst({ where: { cliente_id: clienteId, id: p.categoria_manejo_id }, select: { id: true } }))) {
      throw semVolta(`a categoria de manejo "${p.categoria_manejo_nome ?? ''}" não existe mais.`, { falta: { entidade: 'CategoriaManejo', registro_id: p.categoria_manejo_id } });
    }
  }
  if (!faltam.length) return;
  const colunas = await colunasDaCopia(tx, 'PosicaoRebanho', faltam);
  await tx.$executeRaw`
    INSERT INTO "PosicaoRebanho" (${colunas})
    SELECT ${colunas} FROM jsonb_populate_recordset(NULL::"PosicaoRebanho", (
      SELECT jsonb_agg(e.v || jsonb_build_object('quantidade_cabecas', 0, 'updatedAt', now() AT TIME ZONE 'UTC'))
        FROM jsonb_array_elements(${copia}->'PosicaoRebanho') e(v) WHERE e.v->>'id' = ANY(${faltam.map((p) => p.id)}::text[])))`;
};

/**
 * A mistura de fator do fato de novo, só onde o grupo ainda está no fator de antes dele (o espelho de `desfazerMisturaDeFator`).
 * @param {any} tx @param {string} clienteId @param {any} evento @param {Map<string, any>} grupos os que não saíram
 */
const refazerMisturaDeFator = async (tx, clienteId, evento, grupos) => {
  for (const f of Array.isArray(evento.dados?.fatores_misturados) ? evento.dados.fatores_misturados : []) {
    const g = grupos.get(f?.posicao_id);
    if (g && fatorConsumoNum(g.fator_consumo) === fatorConsumoNum(f.antes)) await gravarFatorConsumo(tx, clienteId, g.id, fatorConsumoNum(f.depois));
  }
};

/**
 * Regrava o fato excluído como era. Dentro da transação do chamador, que já travou o item da lixeira.
 * @param {any} tx @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{ itemId: string, retrato: { linhas: Record<string, any[]>, medicao_no_cocho?: boolean } }} p
 * @returns {Promise<{ evento_id: string, evento_tipo: string, empresa_id: string, avisos: string[] }>}
 */
export const devolverMovimento = async (tx, contexto, { itemId, retrato }) => {
  const auth = exigirAuthContext(contexto?.auth);
  const clienteId = auth.clienteId;
  // Lido aqui só para decidir (ids, dias, cabeças); o que se grava sai de `copia`, dentro do banco.
  const lido = retrato.linhas;
  const copia = Prisma.sql`(SELECT i."dados"->'linhas' FROM "ItemLixeira" i WHERE i."cliente_id" = ${clienteId} AND i."id" = ${itemId})`;
  const [mov] = lido.MovimentacaoMapa;
  const [evento] = lido.EventoRebanho;
  const dia = diaDoBanco(evento.data_operacional);
  const grupos = new Map(lido.PosicaoRebanho.map((/** @type {any} */ p) => [p.id, p]));
  const ids = /** @type {string[]} */ ([...grupos.keys()]);

  if (!(await ativacaoTravadaDaEmpresa(tx, clienteId, evento.empresa_id))) throw semVolta('a fazenda deste lançamento não está mais ativa no rebanho.');
  const recebem = new Set(lido.PartidaRebanho.filter((/** @type {any} */ x) => x.delta > 0).map((/** @type {any} */ x) => grupos.get(x.posicao_id)?.area_id));
  await travarPastos(tx, clienteId, evento.empresa_id, [...new Set([...grupos.values()].map((p) => p.area_id))], recebem);
  const antes = await travarPosicoes(tx, clienteId, ids);
  const faltam = [...grupos.values()].filter((p) => !antes.has(p.id));
  for (const p of faltam) p.faltava = true;
  await exigirOrigens(tx, clienteId, lido.PartidaRebanho.map((/** @type {any} */ x) => x.origem_id), evento.id);

  await devolverGrupos(tx, clienteId, copia, faltam);
  const agora = Prisma.sql`jsonb_build_object('updatedAt', now() AT TIME ZONE 'UTC')`;
  const doEvento = await colunasDaCopia(tx, 'EventoRebanho', lido.EventoRebanho);
  await tx.$executeRaw`
    INSERT INTO "EventoRebanho" (${doEvento})
    SELECT ${doEvento} FROM jsonb_populate_recordset(NULL::"EventoRebanho", (SELECT jsonb_agg(e.v || ${agora}) FROM jsonb_array_elements(${copia}->'EventoRebanho') e(v)))`;
  await devolverPartidas(tx, copia, lido.PartidaRebanho);
  if (lido.PesoRebanho.length) {
    const doPeso = await colunasDaCopia(tx, 'PesoRebanho', lido.PesoRebanho);
    await tx.$executeRaw`
      INSERT INTO "PesoRebanho" (${doPeso})
      SELECT ${doPeso} FROM jsonb_populate_recordset(NULL::"PesoRebanho", (SELECT jsonb_agg(e.v || ${agora}) FROM jsonb_array_elements(${copia}->'PesoRebanho') e(v)))`;
  }
  const doMovimento = await colunasDaCopia(tx, 'MovimentacaoMapa', lido.MovimentacaoMapa);
  await tx.$executeRaw`
    INSERT INTO "MovimentacaoMapa" (${doMovimento})
    SELECT ${doMovimento} FROM jsonb_populate_recordset(NULL::"MovimentacaoMapa", (SELECT jsonb_agg(e.v || ${agora}) FROM jsonb_array_elements(${copia}->'MovimentacaoMapa') e(v)))`;
  ponto('restauracao_apos_gravar');

  const maes = (Array.isArray(mov.dados?.linhas) ? mov.dados.linhas : []).flatMap((/** @type {any} */ l) => (Array.isArray(l?.maes_posicao_ids) ? l.maes_posicao_ids : []));
  await comMotivoDaVolta([evento.id], async () => {
    await validarEReprojetarPorOrigem(tx, clienteId, ids, 'LIXEIRA_SEM_VOLTA', '', saldoNegativo(grupos));
    await verificarDependenciasTemporaisModeloNovo(tx, clienteId, [...ids, ...maes], dia);
  });

  // O recibo da operação de origem volta a valer: reenviar o lançamento devolve ESTE movimento, sem lançar outro.
  const recibo = await reciboDeOrigemDoFato(tx, clienteId, evento, mov.id, STATUS_EXCLUIDO);
  await tx.operacaoIdempotente.updateMany({ where: { id: recibo.id, cliente_id: clienteId, status: STATUS_EXCLUIDO }, data: { status: 'committed' } });

  if (lido.PartidaRebanho.length) {
    await refazerMisturaDeFator(tx, clienteId, evento, antes);
    const areaIds = [...new Set(lido.PartidaRebanho.map((/** @type {any} */ x) => grupos.get(x.posicao_id).area_id))];
    await sincronizarCochosDasAreas(tx, contexto, { areaIds: /** @type {string[]} */ (areaIds), dias: [dia], origem: { tipo: 'evento_rebanho', id: evento.id } });
  }
  await auditarPosicoes(contexto, tx, clienteId, ids, antes);
  return {
    evento_id: evento.id,
    evento_tipo: evento.tipo,
    empresa_id: evento.empresa_id,
    avisos: retrato.medicao_no_cocho ? ['O consumo do cocho deste período voltou pela estimativa: a medição que o corrigia não é refeita sozinha.'] : [],
  };
};

// ─── Entrada de animais ────────────────────────────────────────────────────

/**
 * Reativa o que `cancelarEntradaParaExclusao` desativou (os mesmos eventos, partidas e pesos). O chamador já travou o
 * item da lixeira, as áreas e a entrada, e tira a marca de excluída do cadastro na mesma transação.
 * @param {any} tx @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{ lote: { id: string, empresa_id: string }, desfeito: { eventos: string[], partidas: string[], pesos: string[] } }} p
 */
export const devolverEntrada = async (tx, contexto, { lote, desfeito }) => {
  const clienteId = exigirAuthContext(contexto?.auth).clienteId;
  if (!(await ativacaoTravadaDaEmpresa(tx, clienteId, lote.empresa_id))) throw semVolta('a fazenda desta entrada não está mais ativa no rebanho.');
  const partidas = await tx.partidaRebanho.findMany({
    where: { cliente_id: clienteId, origem_id: lote.id, id: { in: desfeito.partidas }, ativa: false }, include: { evento: true, posicao: { select: { area_id: true, nome: true } } },
  });
  if (partidas.length !== desfeito.partidas.length) throw semVolta('os animais desta entrada mudaram depois da exclusão. Lance-a de novo.');
  if (!partidas.length) return;
  const grupos = new Map(partidas.map((/** @type {any} */ p) => [p.posicao_id, p.posicao]));
  const ids = /** @type {string[]} */ ([...grupos.keys()]);
  const areaIds = [...new Set(partidas.map((/** @type {any} */ p) => p.posicao.area_id))];
  await travarPastos(tx, clienteId, lote.empresa_id, /** @type {string[]} */ (areaIds), new Set(areaIds));
  const antes = await travarPosicoes(tx, clienteId, ids);

  await tx.partidaRebanho.updateMany({ where: { cliente_id: clienteId, id: { in: desfeito.partidas } }, data: { ativa: true } });
  await tx.pesoRebanho.updateMany({ where: { cliente_id: clienteId, id: { in: desfeito.pesos } }, data: { ativa: true } });
  await tx.eventoRebanho.updateMany({
    where: { cliente_id: clienteId, id: { in: desfeito.eventos } }, data: { situacao: 'ativo', cancelado_em: null, cancelado_por_usuario_id: null, motivo_cancelamento: null },
  });
  ponto('restauracao_apos_gravar');
  const dias = [...new Set(partidas.map((/** @type {any} */ p) => diaDoBanco(p.data_operacional)))].sort();
  await comMotivoDaVolta(partidas.map((/** @type {any} */ p) => p.evento_id), async () => {
    await validarEReprojetarPorOrigem(tx, clienteId, ids, 'LIXEIRA_SEM_VOLTA', '', saldoNegativo(grupos));
    await verificarDependenciasTemporaisModeloNovo(tx, clienteId, ids, dias[0]);
  });
  if (desfeito.eventos.length) await sincronizarCochosDasAreas(tx, contexto, { areaIds: /** @type {string[]} */ (areaIds), dias: /** @type {string[]} */ (dias), origem: { tipo: 'evento_rebanho', id: desfeito.eventos[0] } });
  await auditarPosicoes(contexto, tx, clienteId, ids, antes);
};

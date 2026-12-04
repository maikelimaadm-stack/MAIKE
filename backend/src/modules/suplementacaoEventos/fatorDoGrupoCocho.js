/**
 * D-PROD-438 (cocho, fatia 2) — o FATOR DO GRUPO no banco: aprendido no fechamento do ciclo e desfeito na reabertura.
 *
 * O fator mora na posição do rebanho (`PosicaoRebanho.fator_consumo`, o grupo pasto × categoria; nulo = 1,00 e "ainda
 * não aprendeu") e só o servidor o grava. As contas são as do espelho `contasDoCocho.js` (porte exato das da tela).
 *
 * Aprender (`aprenderFatoresNoFechamento`), dentro da transação do comando `lancamento-com-lotes`, só quando o
 * fechamento do período anterior foi FEITO agora:
 *  - grupos = as linhas ATIVAS do lançamento anterior com `posicao_id`, uma por posição;
 *  - presente no fechamento = a posição existe no tenant e na empresa, tem cabeças e está numa das áreas do cocho
 *    (`area_ids` do lançamento anterior; sem elas, `area_id`);
 *  - relação = `consumo_relacao_esperado` do patch do fechamento (a MESMA do farol; nenhuma segunda conta);
 *    compartilhado = `farol_consumo_motivo === 'cocho_compartilhado'`; dias de consumo = `dias_consumo` do patch
 *    (sem ele, `dias_periodo`); nesta fatia, pasto vazio = 0 e cada grupo presente o ciclo todo;
 *  - as posições ficam travadas (`FOR UPDATE`, em ordem de id) entre ler e gravar o fator.
 * Devolve a lista `[{ posicao_id, antes, depois }]` (antes null = nunca tinha aprendido) que vai para o evento fechado
 * em `dados.fatores_aprendidos` e para a resposta do comando.
 *
 * D-PROD-440 (fatia 4) — com PASSAGENS no ciclo (`pelasPassagens`), a presença vem delas:
 *  - grupos = as posições das passagens (e das linhas ativas); presente no fechamento = além da regra acima, com uma
 *    passagem no cocho no ÚLTIMO dia do ciclo (quem saiu antes não aprende com este ciclo: 'saiu_antes');
 *  - dias presente = os dias de consumo em que a posição esteve no cocho; dias de consumo = os do ciclo menos vazio
 *    e dias sem nenhum grupo; pasto vazio = o maior trecho sem gado (acima de 3 dias ninguém aprende, salvo leitura na
 *    chegada do gado novo);
 *  - relação = a do ciclo pelas passagens (consumo ÷ Σ esperado × dias de todas); cocho compartilhado → sem relação
 *    (ninguém aprende).
 *
 * Desfazer (`desfazerFatoresAprendidos`), quando o servidor reabre um período fechado (cancelamento do lançamento que
 * o fechou; PATCH de reabertura): cada posição volta ao `antes` SE o fator atual ainda é o `depois` (senão alguém
 * aprendeu depois e o fator fica). Quem chama limpa `fatores_aprendidos` do evento e grava a auditoria.
 */
import { travarPosicoes, comoPosicaoPublica } from '../rebanhoLedger/rebanhoLedgerNucleo.js';
import { gravarFatorConsumo } from '../rebanhoLedger/rebanhoLedgerFatorConsumo.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { aprenderFatoresDoFechamento } from './contasDoCocho.js';
import { documentoCancelado, textoOuNulo } from './suplementacaoCocho.js';

/** Campo do evento FECHADO com o que o fechamento ensinou (só o servidor grava). */
export const CAMPO_FATORES_APRENDIDOS = 'fatores_aprendidos';

/** D-PROD-440: a BASE do ciclo (colocado + sobra herdada), gravada no evento FECHADO (só o servidor grava). */
export const CAMPO_BASE_CICLO = 'base_ciclo_kg';
/** D-PROD-440: a sobra MEDIDA com que o ciclo fechou, gravada no evento FECHADO (só o servidor grava). */
export const CAMPO_SOBRA_MEDIDA_FECHAMENTO = 'sobra_medida_fechamento_kg';
/** D-PROD-440: o que o fechamento pelas passagens grava no evento e a reabertura tira. */
export const CAMPOS_EVENTO_FECHAMENTO_PASSAGENS = Object.freeze([CAMPO_BASE_CICLO, CAMPO_SOBRA_MEDIDA_FECHAMENTO]);
/**
 * D-PROD-440: o que o fechamento pelas passagens grava na LINHA (além do rateio) e a reabertura devolve ao de antes:
 * a passagem aberta fecha com o ciclo, e quem dividiu o resto guarda o consumo e o custo.
 */
export const CAMPOS_LINHA_FECHAMENTO_PASSAGENS = Object.freeze([
  'passagem_ate',
  'passagem_fim',
  'passagem_consumo_kg',
  'passagem_custo_kg_total',
  'passagem_fechada_por',
]);

const ENTIDADE_POSICAO = 'PosicaoRebanho';

/** @param {unknown} v */
const nulo = (v) => v === null || v === undefined;

/** Fator do banco (Decimal 6,4) como número de 4 casas, ou null. @param {unknown} v */
const fatorDoBanco = (v) => (nulo(v) ? null : Number(Number(v).toFixed(4)));

/** @param {unknown} v */
const numeroOuNulo = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * As áreas do cocho do lançamento: `area_ids` (lista) ou, sem ela, `area_id`.
 * @param {Record<string, any>} dados
 * @returns {Set<string>}
 */
const areasDoCocho = (dados) => {
  const lista = Array.isArray(dados?.area_ids) ? dados.area_ids.filter((a) => typeof a === 'string' && a) : [];
  if (lista.length) return new Set(lista);
  const unica = textoOuNulo(dados?.area_id);
  return new Set(unica ? [unica] : []);
};

/**
 * @typedef {{ posicao_id: string, antes: number|null, depois: number }} FatorAprendido
 * @typedef {{ relacao: number|null, diasConsumo: number, diasPastoVazio: number, leituraNaChegada: boolean,
 *   diasPresentePorPosicao: Record<string, number>, presentesNoFim: Set<string> }} PresencaPelasPassagens
 */

/**
 * Aprende o fator de cada grupo do lançamento anterior no fechamento feito agora. Grava `fator_consumo` de quem
 * aprendeu (com auditoria `update PosicaoRebanho`). Não grava o evento: a lista devolvida vai no patch dele.
 * @param {any} tx
 * @param {any} contexto
 * @param {string} cli
 * @param {any} anterior o evento anterior (já travado, não cancelado)
 * @param {Record<string, unknown>} patch o patch do fechamento (como veio do app)
 * @param {PresencaPelasPassagens|null} [pelasPassagens] D-PROD-440: a presença e a relação pelas passagens do ciclo
 * @returns {Promise<FatorAprendido[]>}
 */
export const aprenderFatoresNoFechamento = async (tx, contexto, cli, anterior, patch, pelasPassagens = null) => {
  const linhas = /** @type {any[]} */ (await tx.$queryRaw`SELECT id, dados FROM "SuplementacaoLote"
    WHERE cliente_id = ${cli} AND dados->>'suplementacao_evento_id' = ${anterior.id} ORDER BY id`);
  const posicaoIds = [...new Set([
    ...linhas
      .filter((l) => !documentoCancelado(l.dados))
      .map((l) => textoOuNulo(l.dados?.posicao_id)),
    ...(pelasPassagens ? Object.keys(pelasPassagens.diasPresentePorPosicao) : []),
  ].filter((id) => id !== null))].sort();
  if (!posicaoIds.length) return [];

  const posicoes = await travarPosicoes(tx, cli, posicaoIds);
  const areas = areasDoCocho(anterior.dados ?? {});
  const compartilhado = patch.farol_consumo_motivo === 'cocho_compartilhado';
  const diasConsumo = pelasPassagens ? pelasPassagens.diasConsumo : numeroOuNulo(patch.dias_consumo) ?? numeroOuNulo(patch.dias_periodo);
  const resultado = aprenderFatoresDoFechamento({
    grupos: posicaoIds.map((id) => {
      const p = posicoes.get(id);
      const noPasto = Boolean(p) && p.empresa_id === anterior.empresa_id && p.quantidade_cabecas > 0 && areas.has(p.area_id);
      const presente = noPasto && (!pelasPassagens || pelasPassagens.presentesNoFim.has(id));
      const diasPresente = pelasPassagens ? pelasPassagens.diasPresentePorPosicao[id] ?? 0 : diasConsumo;
      return { id, fator: p ? fatorDoBanco(p.fator_consumo) : null, diasPresente, presenteNoFechamento: presente };
    }),
    // D-PROD-440: a relação do ciclo pelas passagens; compartilhado, sem relação (ninguém aprende).
    relacao: pelasPassagens ? (compartilhado ? null : pelasPassagens.relacao) : patch.consumo_relacao_esperado,
    diasConsumo,
    compartilhado,
    diasPastoVazio: pelasPassagens ? pelasPassagens.diasPastoVazio : 0,
    leituraNaChegada: pelasPassagens ? pelasPassagens.leituraNaChegada : false,
  });

  /** @type {FatorAprendido[]} */
  const aprendidos = [];
  for (const r of resultado) {
    if (!r.aprendeu || nulo(r.fatorNovo)) continue;
    const posicaoId = String(r.id);
    const antes = posicoes.get(posicaoId);
    const depois = await gravarFatorConsumo(tx, cli, posicaoId, r.fatorNovo);
    await registrarEvento(contexto, {
      acao: 'update',
      entidade: ENTIDADE_POSICAO,
      entidadeId: posicaoId,
      dadosAnteriores: comoPosicaoPublica(antes),
      dadosNovos: { ...comoPosicaoPublica(depois), comando: 'aprender_fator_consumo', suplementacao_evento_id: anterior.id },
    }, tx);
    aprendidos.push({ posicao_id: posicaoId, antes: r.fatorAntes, depois: /** @type {number} */ (r.fatorNovo) });
  }
  return aprendidos;
};

/**
 * Lista `fatores_aprendidos` gravada no evento (só os itens bem formados).
 * @param {Record<string, any>} dados
 * @returns {Array<{ posicao_id: string, antes: number|null, depois: number }>}
 */
export const fatoresAprendidosDoEvento = (dados) => {
  const lista = dados?.[CAMPO_FATORES_APRENDIDOS];
  if (!Array.isArray(lista)) return [];
  return lista
    .filter((f) => f && typeof f === 'object' && typeof f.posicao_id === 'string' && f.posicao_id && numeroOuNulo(f.depois) !== null
      && (f.antes === null || numeroOuNulo(f.antes) !== null))
    .map((f) => ({ posicao_id: f.posicao_id, antes: f.antes === null ? null : Number(f.antes), depois: Number(f.depois) }));
};

/**
 * Desfaz o que o fechamento ensinou: cada posição volta ao `antes` se o fator atual ainda é o `depois`. Não grava o
 * evento nem a auditoria: devolve as entradas de auditoria (`update PosicaoRebanho`) para quem chama gravar.
 * @param {any} tx
 * @param {string} cli
 * @param {any} evento o evento que está sendo reaberto (já travado)
 * @returns {Promise<{ desfeitos: Array<{ posicao_id: string, de: number|null, para: number|null }>, auditorias: any[] }>}
 */
export const desfazerFatoresAprendidos = async (tx, cli, evento) => {
  const lista = fatoresAprendidosDoEvento(evento?.dados ?? {});
  if (!lista.length) return { desfeitos: [], auditorias: [] };
  const posicoes = await travarPosicoes(tx, cli, lista.map((f) => f.posicao_id));
  const desfeitos = [];
  const auditorias = [];
  for (const f of [...lista].sort((a, b) => a.posicao_id.localeCompare(b.posicao_id))) {
    const p = posicoes.get(f.posicao_id);
    if (!p) continue;
    const atual = fatorDoBanco(p.fator_consumo);
    // Alguém aprendeu depois (outro fechamento): o fator atual fica.
    if (atual === null || Math.abs(atual - f.depois) > 1e-9) continue;
    const depois = await gravarFatorConsumo(tx, cli, f.posicao_id, f.antes);
    desfeitos.push({ posicao_id: f.posicao_id, de: atual, para: f.antes });
    auditorias.push({
      acao: 'update',
      entidade: ENTIDADE_POSICAO,
      entidadeId: f.posicao_id,
      dadosAnteriores: comoPosicaoPublica(p),
      dadosNovos: { ...comoPosicaoPublica(depois), comando: 'desfazer_fator_consumo', suplementacao_evento_id: evento.id },
    });
  }
  return { desfeitos, auditorias };
};

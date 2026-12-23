/**
 * Comando transacional: evento de suplementação + lotes rateados (ESTAB-P0-01).
 *
 * D-PROD-268 — endurecido para o cancelamento do lançamento: transação curta com a trava do
 * cocho ANTES de inserir (serializa com o cancelamento e o PATCH de fechamento); campos
 * reservados no evento ou nos lotes → 400 `CAMPO_RESERVADO_CANCELAMENTO`; `evento_anterior_id`
 * (opcional, para não quebrar abas antigas) tem de ser o último lançamento ATIVO do cocho (ou
 * null sem nenhum) — senão 409 `LANCAMENTO_DESATUALIZADO`. Qualquer erro desfaz a transação
 * inteira, inclusive a reserva do recibo: o reenvio com a MESMA chave e o payload novo é aceito.
 *
 * Replay de um lançamento JÁ CANCELADO (a resposta se perdeu, outra tela cancelou, a aba reenvia a
 * mesma chave): o recibo continua 'committed' (reconciliação e bloqueio da exclusão da compra o
 * leem), mas devolver 201 com o retrato antigo diria ao operador que o trato está registrado e
 * baixado — o estoque já voltou. Recusa 409 `SUPLEMENTACAO_REGISTRO_CANCELADO` com
 * `details.evento_id`; nada é gravado (o mesmo precedente de IDEMPOTENCY_EFEITO_EXCLUIDO).
 *
 * D-PROD-437 (fatia 1) — gravação única e datas:
 *  - os campos da sobra do lançamento passam por `normalizarSobraDoLancamento` (400 com
 *    `details { field, reason }`; `sobra_kg` pela conta quando faltou);
 *  - `evento.data_lancamento` depois de hoje no fuso da fazenda (sem fuso: o de reserva da leitura
 *    de cocho) → 400 `data_futura`; com cocho, anterior ao último lançamento ATIVO dele → 409
 *    `DATA_ANTERIOR_AO_ULTIMO_ABASTECIMENTO` (conferido sob a trava do cocho, antes de inserir);
 *  - corpo opcional `fechamento_anterior { evento_id, patch_evento, patches_lote }`: o fechamento do
 *    período anterior entra na MESMA transação do lançamento, com as regras dos PATCHs do evento e
 *    do lote e a origem forçada pelo servidor (`fechado_por_tipo = 'lancamento'`,
 *    `fechado_por_evento_id` = o evento novo). Qualquer erro desfaz tudo, o lançamento inclusive.
 *    Anterior já fechado → não mexe. A resposta diz `fechamento: 'feito' | 'ja_fechado' | 'nenhum'`.
 *    O fingerprint continua `{ evento, lotes }`: no replay o fechamento é ignorado.
 *
 * D-PROD-438 (fatia 2) — fator do grupo: quando o fechamento do anterior é FEITO agora, na mesma
 * transação, cada grupo (posição do rebanho das linhas ativas do anterior) presente no fechamento
 * aprende o fator pela relação do farol (`fatorDoGrupoCocho.js`); o evento fechado guarda
 * `fatores_aprendidos [{ posicao_id, antes, depois }]` e a resposta devolve a mesma lista ([] sem
 * aprendizado). O replay devolve a resposta gravada (não reaprende).
 *
 * D-PROD-440 (fatia 4) — passagens e fechamento automático:
 *  - no lançamento, as linhas gravadas são as passagens de ABERTURA do ciclo novo: o servidor as carimba
 *    (`sincronizarPassagensDoCiclo`, mesma transação, depois do fechamento do anterior);
 *  - no fechamento do anterior, as passagens do ciclo que fecha são postas em dia até o dia do abastecimento novo;
 *    com medição no pasto vazio (o abastecimento achou o cocho sem gado), a passagem de quem saiu é reajustada
 *    (`reajustarNoAbastecimento`); então o servidor RATEIA o ciclo pelas passagens (`ratearCicloPelasPassagens`:
 *    quem saiu fica com o consumo estimado dele; as demais dividem o resto pelo esperado/dia × dias) e SOBRESCREVE o
 *    rateio que o app mandou nas linhas; fecha as passagens abertas (`passagem_fim = 'fechamento_ciclo'`, consumo e
 *    custo pelo custo do ciclo); grava no evento fechado `base_ciclo_kg` e `sobra_medida_fechamento_kg`, os dias de
 *    consumo (sem os dias sem nenhum grupo) e a relação do ciclo pelas passagens (com o farol pela faixa); e o
 *    fator aprende pela presença das passagens (só quem está no cocho no fim; pasto vazio > 3 dias sem leitura na
 *    chegada → ninguém).
 *
 * Baixa do depósito DENTRO do comando (`saida`, opcional: o corpo da `saida-suplementacao` sem `operation_id`): a baixa e
 * o lançamento numa transação só — se o lançamento é recusado, o estoque não baixa. O recibo da baixa continua o dela
 * (`saida_suplementacao`, a mesma `operation_id`), então quem já baixou no formato antigo (dois pedidos) não baixa de
 * novo, e o cancelamento do lançamento acha a mesma prova. Com `saida`, quem preenche `movimentacao_estoque_id` e
 * `custo_unitario_kg` do evento é o servidor, como o app antigo fazia: o fingerprint é o mesmo nos dois formatos. A
 * resposta traz `saida { movimentacao, rateio, avisos? }`. Recusa com a baixa já gravada antes (formato antigo) leva
 * `details.baixa_gravada`: o app oferece devolvê-la (`devolver-baixa`, `baixaSemLancamentoService.js`).
 */
import { exigirLotesDosDocumentos } from '../../shared/lotes/loteVivo.js';
import { TRANSACAO_CURTA, emTransacao } from '../../shared/prisma/transacaoConcorrente.js';
import {
  diaDoLancamento,
  documentoCancelado,
  lerParaAtualizar,
  rejeitarReservadosDaSuplementacao,
  textoOuNulo,
  travarCocho,
  ultimoEventoAtivoDoCocho,
} from './suplementacaoCocho.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { executarComIdempotencia, fingerprintDePayload } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { documentoComoPublico, montarDocumento } from '../../shared/jsonDocument/jsonDocumentPublic.js';
import { buscarRegistro as buscarEmpresa } from '../empresas/empresaRepository.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { inserirRegistro as inserirEvento } from './suplementacaoEventoRepository.js';
import { inserirRegistros as inserirLotesSuplementacao } from '../suplementacaoLotes/suplementacaoLoteRepository.js';
import { normalizarSobraDoLancamento } from './camposSobraLancamento.js';
import { CAMPO_FECHADO_POR_EVENTO, CAMPO_FECHADO_POR_TIPO, exigirTiposDoFechamento } from './camposFechamentoEvento.js';
import { CAMPO_FATORES_APRENDIDOS, aprenderFatoresNoFechamento } from './fatorDoGrupoCocho.js';
import { aplicarPatchDoEvento } from './suplementacaoEventoService.js';
import { exigirCamposDoPatchDoLote, gravarPatchDoLote } from '../suplementacaoLotes/suplementacaoLoteService.js';
import { FUSO_RESERVA } from '../leiturasCocho/leituraCochoService.js';
import { baseDoEvento } from './passagensDoCocho.js';
import { agoraDoServidor, diaNoFuso, normalizarFusoIana } from '../rebanhoLedger/rebanhoLedgerTempo.js';
import { metricasPorAnimalDia, passagensDoCiclo, sincronizarPassagensDoCiclo } from './passagensCocho.js';
import { reajustarNoAbastecimento } from './reajusteCocho.js';
import { farolDoCiclo, presencaNoCiclo, ratearCicloPelasPassagens } from './saldoDoCocho.js';
import { CAMPO_BASE_CICLO, CAMPO_SOBRA_MEDIDA_FECHAMENTO } from './fatorDoGrupoCocho.js';
import { numerarEAuditarDevolucao, registrarSobraNoEstoque } from './sobraNoEstoqueCocho.js';
import { arredF, fracaoDe, vezesF } from '../../shared/fracaoExata.js';
import { prepararSaidaSuplementacao } from '../movimentacoesEstoque/movimentacaoEstoqueComandoService.js';
import { travarProdutosEstoque } from '../estoqueFisico/estoqueFisicoMotor.js';

const TIPO = 'lancamento_suplementacao';

/** @param {string} operationId */
const exigirOperationId = (operationId) => {
  const chave = typeof operationId === 'string' ? operationId.trim() : '';
  if (chave.length < 8 || chave.length > 128) {
    throw new AppError('REQUEST_VALIDATION_FAILED', 'operation_id inválido', {
      details: { field: 'operation_id', reason: 'format' },
    });
  }
  return chave;
};

/** @param {string} field @param {string} reason @param {string} mensagem @param {Record<string, unknown>} [extra] */
const invalido = (field, reason, mensagem, extra = {}) =>
  new AppError('REQUEST_VALIDATION_FAILED', mensagem, { details: { field, reason, ...extra } });

/** @param {unknown} v */
const objetoSimples = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** @param {unknown} v */
const nulo = (v) => v === null || v === undefined;

const DIA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * D-PROD-437 — o dia do lançamento (AAAA-MM-DD; ISO com hora vira o dia), conferido no calendário.
 * Ausente (registro antigo, sem data) → null: as regras de data não se aplicam.
 * @param {unknown} valor
 * @returns {string|null}
 */
const diaInformadoDoLancamento = (valor) => {
  if (nulo(valor) || valor === '') return null;
  const dia = typeof valor === 'string' ? valor.slice(0, 10) : '';
  const d = DIA.test(dia) ? new Date(`${dia}T00:00:00.000Z`) : null;
  if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== dia) {
    throw invalido('data_lancamento', 'data_invalida', 'data_lancamento deve ser uma data válida (AAAA-MM-DD)');
  }
  return dia;
};

/** AAAA-MM-DD → DD/MM/AAAA. @param {string} dia */
const diaBrasileiro = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;

/** AAAA-MM-DD + n dias (UTC). @param {string} dia @param {number} n */
const somarDia = (dia, n) => new Date(Date.parse(`${dia}T00:00:00.000Z`) + n * 86400000).toISOString().slice(0, 10);

/** @param {unknown} v */
const numeroOuZero = (v) => {
  const n = Number(v);
  return v === null || v === undefined || v === '' || !Number.isFinite(n) ? 0 : n;
};

/**
 * D-PROD-440 — o patch do fechamento de uma linha que é passagem, pela linha do rateio (o mesmo que a tela grava em
 * `patchDoRateioDaLinha`, consumoUtils.jsx).
 * @param {{ consumoKg: number, percentual: number, porCabecaDiaKg: number|null, dias: number, cabecas: number }} linha
 * @param {number} diasPeriodo
 */
const patchDoRateioDaLinha = (linha, diasPeriodo) => ({
  dias_periodo: diasPeriodo,
  consumo_por_cabeca_dia_kg: linha.porCabecaDiaKg ?? 0,
  consumo_total_lote_periodo_kg: linha.consumoKg,
  percentual_consumo_lote: linha.percentual,
  animal_dias_periodo: linha.cabecas * linha.dias,
  dias_ativos_periodo: linha.dias,
});

/**
 * @typedef {{ evento_id: string, patch_evento: Record<string, unknown>, patches_lote: Array<{id: string, patch: Record<string, unknown>}> }} FechamentoAnterior
 */

/**
 * D-PROD-437 — forma do `fechamento_anterior` (antes de abrir a transação). Ausente ou null → null
 * (apps antigos: o PATCH separado continua existindo). Exige o anterior conferido
 * (`evento_anterior_id` presente e igual a `evento_id`) e o cocho no evento; senão 400
 * `fechamento_sem_anterior`.
 * @param {Record<string, unknown>} entrada
 * @param {{ conferirAnterior: boolean, anteriorInformado: string|null, ponto: string|null }} opcoes
 * @returns {FechamentoAnterior|null}
 */
const lerFechamentoAnterior = (entrada, { conferirAnterior, anteriorInformado, ponto }) => {
  const bruto = entrada.fechamento_anterior;
  if (nulo(bruto)) return null;
  const campo = 'fechamento_anterior';
  if (!objetoSimples(bruto)) throw invalido(campo, 'type', 'fechamento_anterior deve ser um objeto');
  const f = /** @type {Record<string, any>} */ (bruto);
  const eventoId = textoOuNulo(f.evento_id);
  if (!eventoId) throw invalido(`${campo}.evento_id`, 'required', 'fechamento_anterior.evento_id é obrigatório');
  if (!objetoSimples(f.patch_evento)) throw invalido(`${campo}.patch_evento`, 'type', 'fechamento_anterior.patch_evento deve ser um objeto');
  const listaBruta = nulo(f.patches_lote) ? [] : f.patches_lote;
  if (!Array.isArray(listaBruta)) throw invalido(`${campo}.patches_lote`, 'type', 'fechamento_anterior.patches_lote deve ser uma lista');
  const vistos = new Set();
  const patchesLote = listaBruta.map((item, i) => {
    const id = objetoSimples(item) ? textoOuNulo(item.id) : null;
    if (!id || !objetoSimples(item.patch)) {
      throw invalido(`${campo}.patches_lote`, 'type', 'cada item de patches_lote é { id, patch }', { indice: i });
    }
    if (vistos.has(id)) throw invalido(`${campo}.patches_lote`, 'duplicado', 'o mesmo lote apareceu duas vezes em patches_lote', { id });
    vistos.add(id);
    return { id, patch: /** @type {Record<string, unknown>} */ (item.patch) };
  });
  if (!ponto || !conferirAnterior || !anteriorInformado || anteriorInformado !== eventoId) {
    throw invalido(campo, 'fechamento_sem_anterior', 'o fechamento do período anterior exige o cocho e evento_anterior_id igual a fechamento_anterior.evento_id; nada foi gravado', {
      evento_anterior_id: anteriorInformado,
      evento_id: eventoId,
    });
  }
  return { evento_id: eventoId, patch_evento: f.patch_evento, patches_lote: patchesLote };
};

/**
 * D-PROD-437 — fecha o período anterior dentro da transação do lançamento (trava do cocho já
 * tomada; o anterior já foi conferido como o último ATIVO do cocho). Mesmas regras dos PATCHs:
 * o evento por `aplicarPatchDoEvento` (lista fechada, tipos e `exigirFechamentoCoerente`) com a
 * origem forçada; cada lote por `exigirCamposDoPatchDoLote` + `gravarPatchDoLote`. D-PROD-438: no
 * fechamento feito, os grupos aprendem o fator (`aprenderFatoresNoFechamento`) e a lista vai no evento.
 * D-PROD-440: com passagens, o rateio, a relação, os dias de consumo e o aprendizado vêm delas (`pelasPassagens`).
 * @param {any} tx @param {any} contexto @param {string} cli
 * @param {FechamentoAnterior} fechamento
 * @param {string} novoEventoId
 * @param {Record<string, any>} [novo] o evento novo (como gravado): `vazio_dias`, `data_lancamento`
 * @returns {Promise<{ situacao: 'feito'|'ja_fechado', fatores: import('./fatorDoGrupoCocho.js').FatorAprendido[] }>}
 */
const fecharPeriodoAnterior = async (tx, contexto, cli, fechamento, novoEventoId, novo = {}) => {
  let anterior = await lerParaAtualizar(tx, 'SuplementacaoEvento', cli, fechamento.evento_id);
  if (!anterior || documentoCancelado(anterior.dados)) {
    throw new AppError('LANCAMENTO_DESATUALIZADO', 'o lançamento anterior não está mais ativo; recarregue; nada foi gravado', {
      details: { field: 'evento_anterior_id', evento_anterior_id: fechamento.evento_id },
    });
  }
  // Já fechado (outra tela, a fila do app, a movimentação do gado): não mexe.
  if (!nulo(anterior.dados?.dias_periodo)) return { situacao: 'ja_fechado', fatores: [] };

  const patchApp = fechamento.patch_evento;
  const dias = patchApp.dias_periodo;
  if (nulo(dias)) throw invalido('dias_periodo', 'required', 'o fechamento do período exige dias_periodo');
  if (typeof dias !== 'number' || !Number.isFinite(dias)) throw invalido('dias_periodo', 'type', 'dias_periodo deve ser número');
  if (dias <= 0) throw invalido('dias_periodo', 'range', 'dias_periodo deve ser maior que zero');
  if (nulo(patchApp.sobra_kg)) throw invalido('sobra_kg', 'required', 'o fechamento do período exige sobra_kg (a sobra do lançamento novo)');
  // Os tipos do que o app mandou, antes de o servidor sobrescrever parte dele com o rateio pelas passagens (D-PROD-440).
  exigirTiposDoFechamento(patchApp, 'SuplementacaoEvento');

  // Os patches das linhas que vieram do app: conferidos antes de qualquer escrita (lista fechada, tipos, do anterior).
  const lotesApp = [...fechamento.patches_lote].sort((a, b) => a.id.localeCompare(b.id));
  const patchAppDaLinha = new Map(lotesApp.map((l) => [l.id, l.patch]));

  // D-PROD-440: as passagens do ciclo, em dia até o abastecimento novo, e o rateio por elas.
  const pelas = await fechamentoPelasPassagens(tx, contexto, cli, anterior, { patch: patchApp, novoEventoId, novo });
  // O resumo das passagens foi gravado no evento: relê (o patch é montado sobre o evento atual).
  if (pelas) anterior = await lerParaAtualizar(tx, 'SuplementacaoEvento', cli, anterior.id);
  const patch = pelas ? { ...patchApp, ...pelas.patchEvento } : patchApp;

  // D-PROD-438: o fator de cada grupo aprende com a relação do farol (mesma transação: qualquer erro adiante desfaz).
  const fatores = await aprenderFatoresNoFechamento(tx, contexto, cli, anterior, patch, pelas?.presenca ?? null);
  // O servidor diz quem fechou (o que vier no patch é trocado): o lançamento que acabou de entrar.
  await aplicarPatchDoEvento(tx, contexto, cli, anterior, {
    ...patch,
    [CAMPO_FECHADO_POR_TIPO]: 'lancamento',
    [CAMPO_FECHADO_POR_EVENTO]: novoEventoId,
  }, { [CAMPO_FATORES_APRENDIDOS]: fatores, ...(pelas?.doServidor ?? {}) });

  // Em ordem de id: dois escritores nunca prendem os mesmos lotes em ordens diferentes.
  const ids = [...new Set([...lotesApp.map((l) => l.id), ...(pelas ? [...pelas.linhas.keys()] : [])])].sort();
  for (const id of ids) {
    const lote = await lerParaAtualizar(tx, 'SuplementacaoLote', cli, id);
    const patchLote = patchAppDaLinha.get(id);
    if (!lote || textoOuNulo(lote.dados?.suplementacao_evento_id) !== anterior.id || documentoCancelado(lote.dados)) {
      if (!patchLote) continue;
      throw invalido('fechamento_anterior.patches_lote', 'lote_fora_do_anterior', 'o lote não é um rateio ativo do lançamento anterior; nada foi gravado', { id });
    }
    if (patchLote) exigirCamposDoPatchDoLote(lote, patchLote);
    // D-PROD-440: o rateio pelas passagens SOBRESCREVE o que o app mandou para a linha.
    const doServidor = pelas?.linhas.get(id) ?? null;
    if (!patchLote && !doServidor) continue;
    await gravarPatchDoLote(tx, contexto, cli, lote, { ...(patchLote ?? {}), ...(doServidor ?? {}) });
  }
  return { situacao: 'feito', fatores };
};

/**
 * D-PROD-440 — o fechamento do ciclo pelas PASSAGENS (sem gravar o evento; as passagens e o reajuste, sim):
 *  1. as passagens do ciclo em dia até o dia do abastecimento novo (`sincronizarPassagensDoCiclo` com `ate`);
 *  2. a medição no pasto vazio que o abastecimento fez (sobra medida com o cocho sem gado) reajusta a passagem de quem
 *     saiu (`reajustarNoAbastecimento`, regra 4);
 *  3. o rateio (`ratearCicloPelasPassagens`) e a presença (`presencaNoCiclo`) do ciclo.
 * Devolve o patch do evento (dias de consumo, consumo/dia, relação e farol), os campos só do servidor (base e sobra
 * medida), o patch de cada linha (rateio + fechamento das passagens abertas) e a presença para o aprendizado. Ciclo
 * sem data ou sem passagens (nenhuma linha) → null: o fechamento segue como veio do app (regra de antes).
 * @param {any} tx @param {any} contexto @param {string} cli @param {any} anterior
 * @param {{ patch: Record<string, unknown>, novoEventoId: string, novo: Record<string, any> }} a
 */
const fechamentoPelasPassagens = async (tx, contexto, cli, anterior, { patch, novoEventoId, novo }) => {
  const inicio = diaDoLancamento(anterior.dados?.data_lancamento);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(inicio)) return null;
  const diasPeriodo = Math.round(Number(patch.dias_periodo));
  const fim = somarDia(inicio, diasPeriodo);
  const origem = { tipo: 'lancamento', id: novoEventoId };
  await sincronizarPassagensDoCiclo(tx, contexto, { evento: anterior, ate: fim, origem });
  const sobraMedidaKg = Number(patch.sobra_kg);
  // Regra 4: o abastecimento mediu o cocho com o pasto vazio → reajusta a passagem de quem saiu (uma vez só).
  await reajustarNoAbastecimento(tx, contexto, { evento: anterior, dia: fim, sobraMedidaKg, origem });
  const passagens = await passagensDoCiclo(tx, cli, anterior.id);
  if (!Array.isArray(passagens) || !passagens.length) return null;

  const d = anterior.dados ?? {};
  const baseKg = numeroOuZero(d.quantidade_total_kg) + numeroOuZero(d.sobra_kg);
  const vazioDias = numeroOuZero(novo?.vazio_dias);
  const rateio = ratearCicloPelasPassagens({ baseKg, sobraMedidaKg, passagens, inicio, fim, vazioDias });
  const presenca = presencaNoCiclo({ passagens, inicio, fim, vazioDias });
  const ultimoDia = somarDia(fim, -1);
  const presentesNoFim = new Set(passagens
    .filter((p) => p.posicaoId && p.de <= ultimoDia && (p.ate === null || p.ate === undefined || p.ate > ultimoDia))
    .map((p) => /** @type {string} */ (p.posicaoId)));
  const compartilhado = patch.farol_consumo_motivo === 'cocho_compartilhado';
  // Sem esperado nas passagens (as linhas não trazem o esperado do grupo): a relação e o farol ficam os do app
  // (a regra de antes, a mesma que o app usa quando não tem o esperado das passagens).
  const semEsperadoDasPassagens = rateio.esperadoPeriodoKg === null;
  const relacaoApp = nulo(patch.consumo_relacao_esperado) ? null : Number(patch.consumo_relacao_esperado);
  const relacao = semEsperadoDasPassagens ? (Number.isFinite(relacaoApp) ? relacaoApp : null) : rateio.relacao;
  const custoKg = Number(d.custo_unitario_kg);
  const temCusto = d.custo_unitario_kg !== null && d.custo_unitario_kg !== undefined && d.custo_unitario_kg !== '' && Number.isFinite(custoKg) && custoKg >= 0;

  /** @type {Map<string, Record<string, unknown>>} */
  const linhas = new Map();
  const porId = new Map(passagens.map((p) => [String(p.id), p]));
  for (const l of rateio.linhas) {
    if (!l.passagemId) continue;
    const p = porId.get(l.passagemId);
    /** @type {Record<string, unknown>} */
    const campos = patchDoRateioDaLinha(l, diasPeriodo);
    if (p && !l.estimada) {
      // Quem dividiu o resto: o consumo e o custo da passagem; a aberta fecha com o ciclo.
      campos.passagem_consumo_kg = l.consumoKg;
      // D-PROD-679: conta exata, meio para cima (não `toFixed` em ponto flutuante).
      campos.passagem_custo_kg_total = temCusto ? arredF(vezesF(/** @type {any} */ (fracaoDe(l.consumoKg)), /** @type {any} */ (fracaoDe(d.custo_unitario_kg))), 4) : null;
      if (p.ate === null || p.ate === undefined) {
        campos.passagem_ate = fim;
        campos.passagem_fim = 'fechamento_ciclo';
        campos.passagem_fechada_por = origem;
      }
    }
    linhas.set(l.passagemId, campos);
  }

  const doServidor = { [CAMPO_BASE_CICLO]: Number(baseKg.toFixed(4)), [CAMPO_SOBRA_MEDIDA_FECHAMENTO]: sobraMedidaKg };
  return {
    patchEvento: {
      // O g/cab/dia, o %PV e o custo por cabeça/dia pelo animal-dia das passagens (o app antigo dividia pelas cabeças do lançamento).
      ...(await metricasPorAnimalDia(tx, cli, { evento: anterior, d: { ...d, ...patch, ...doServidor, dias_consumo: rateio.diasConsumo }, rateio })),
      dias_consumo: rateio.diasConsumo,
      consumo_diario_grupo_kg: rateio.consumoCicloKg / rateio.diasConsumo,
      consumo_relacao_esperado: relacao,
      ...(compartilhado || semEsperadoDasPassagens ? {} : { farol_consumo: farolDoCiclo(relacao, patch.faixa_tolerancia_aplicada), farol_consumo_motivo: relacao === null ? 'sem_esperado' : null }),
    },
    doServidor,
    linhas,
    presenca: {
      relacao,
      diasConsumo: presenca.diasConsumo,
      diasPastoVazio: presenca.diasPastoVazio,
      leituraNaChegada: presenca.leituraNaChegada,
      diasPresentePorPosicao: presenca.diasPresentePorPosicao,
      presentesNoFim,
    },
  };
};

/**
 * A baixa do depósito que veio dentro do lançamento, conferida (antes da transação): da mesma fazenda e do mesmo cocho.
 * Sem `saida` (cocho sem depósito, ou o formato antigo em dois pedidos) → null.
 * @param {any} contexto @param {Record<string, unknown>} entrada @param {Record<string, unknown>} evento @param {string} operationKey
 */
const lerSaidaDoLancamento = (contexto, entrada, evento, operationKey) => {
  if (nulo(entrada.saida)) return null;
  if (!objetoSimples(entrada.saida)) throw invalido('saida', 'type', 'saida deve ser um objeto');
  const saida = /** @type {Record<string, unknown>} */ (entrada.saida);
  if (textoOuNulo(saida.empresa_id) !== textoOuNulo(evento.empresa_id)) throw invalido('saida.empresa_id', 'empresa_divergente', 'a baixa é de outra fazenda; nada foi gravado');
  if (textoOuNulo(saida.ponto_suplementacao_id) !== textoOuNulo(evento.ponto_suplementacao_id)) throw invalido('saida.ponto_suplementacao_id', 'cocho_divergente', 'a baixa é de outro cocho; nada foi gravado');
  return { produtoId: textoOuNulo(saida.produto_id), executar: prepararSaidaSuplementacao(contexto, { ...saida, operation_id: operationKey }) };
};

/**
 * Formato antigo (a baixa num pedido, o lançamento em outro): se a baixa já foi devolvida ao depósito, o lançamento que a
 * cita não entra. Id que não é de um movimento: segue como antes.
 * @param {any} tx @param {string} cli @param {unknown} movimentacaoId
 */
const recusarBaixaDevolvida = async (tx, cli, movimentacaoId) => {
  const id = textoOuNulo(movimentacaoId);
  if (!id) return;
  const m = await tx.movimentacaoEstoque.findUnique({ where: { cliente_id_id: { cliente_id: cli, id } }, select: { status: true, movimento_filho_id: true } });
  if (m?.status !== 'Estornada' || !m.movimento_filho_id) return;
  throw new AppError('SUPLEMENTACAO_REGISTRO_CANCELADO', 'a baixa deste lançamento já voltou ao depósito; nada foi gravado agora', {
    details: { field: 'movimentacao_estoque_id', reason: 'saida_estornada', movimentacao_id: id },
  });
};

/** R$/kg da baixa (FIFO), como o app o gravava no lançamento. @param {any} movimento */
const custoDaBaixa = (movimento) => {
  const v = movimento?.valor_unitario;
  if (nulo(v) || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

/**
 * Os produtos do lançamento travados de uma vez (em ordem de id): o da baixa e o da devolução da sobra, que volta com o
 * produto da baixa do lançamento anterior. Sem isto, a devolução pediria a trava do outro produto depois de a baixa já
 * ter numerado o movimento dela.
 * @param {any} tx @param {string} cli @param {string} empresaId @param {string} ponto @param {string|null} produtoId @param {Record<string, unknown>} evento
 */
const travarProdutosDoLancamento = async (tx, cli, empresaId, ponto, produtoId, evento) => {
  const produtos = [produtoId];
  if (numeroOuZero(evento.sobra_devolvida_estoque_kg) > 0) {
    const anterior = await ultimoEventoAtivoDoCocho(tx, cli, empresaId, ponto);
    const baixaId = textoOuNulo(anterior?.dados?.movimentacao_estoque_id);
    const baixa = baixaId ? await tx.movimentacaoEstoque.findUnique({ where: { cliente_id_id: { cliente_id: cli, id: baixaId } }, select: { produto_id: true } }) : null;
    produtos.push(baixa?.produto_id ?? null);
  }
  await travarProdutosEstoque(tx, cli, empresaId, /** @type {any[]} */ (produtos));
};

/**
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {Record<string, unknown>} entrada
 */
export const comandoLancamentoComLotes = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const operationKey = exigirOperationId(String(entrada.operation_id ?? ''));
  let evento = /** @type {Record<string, unknown>} */ (entrada.evento);
  const lotes = Array.isArray(entrada.lotes) ? entrada.lotes : [];

  if (!evento || typeof evento !== 'object') {
    throw new AppError('REQUEST_VALIDATION_FAILED', 'evento é obrigatório', {
      details: { field: 'evento', reason: 'required' },
    });
  }

  rejeitarReservadosDaSuplementacao(evento);
  for (const lote of lotes) rejeitarReservadosDaSuplementacao(lote);
  const conferirAnterior = Object.prototype.hasOwnProperty.call(entrada, 'evento_anterior_id');
  const anteriorInformado = conferirAnterior ? textoOuNulo(entrada.evento_anterior_id) : null;

  // D-PROD-437: sobra conferida (e sobra_kg pela conta), dia do lançamento e forma do fechamento — antes da transação.
  let eventoGravado = normalizarSobraDoLancamento(evento);
  const diaLancamento = diaInformadoDoLancamento(evento.data_lancamento);
  const fechamento = lerFechamentoAnterior(entrada, {
    conferirAnterior,
    anteriorInformado,
    ponto: textoOuNulo(evento.ponto_suplementacao_id),
  });

  const saida = lerSaidaDoLancamento(contexto, entrada, evento, operationKey);
  /** A baixa desta operação: feita agora, ou a que um envio anterior já tinha gravado (`replay`). @type {any} */
  let baixa = null;

  /** @param {any} tx */
  const lancar = async (tx) => {
    if (saida) {
      const empresaId = String(evento.empresa_id || '').trim();
      const ponto = textoOuNulo(evento.ponto_suplementacao_id);
      // A trava do cocho antes da do produto: a mesma ordem do cancelamento e da devolução da sobra.
      if (ponto) {
        await travarCocho(tx, auth.clienteId, empresaId, ponto);
        await travarProdutosDoLancamento(tx, auth.clienteId, empresaId, ponto, saida.produtoId, evento);
      }
      baixa = await saida.executar(tx);
      const daBaixa = { movimentacao_estoque_id: baixa.body?.movimentacao?.id ?? null, custo_unitario_kg: custoDaBaixa(baixa.body?.movimentacao) };
      evento = { ...evento, ...daBaixa };
      eventoGravado = { ...eventoGravado, ...daBaixa };
    }
    // Fingerprint inalterado (evento + lotes, como o app antigo os manda): os recibos antigos continuam dando replay.
    const fingerprint = fingerprintDePayload({ evento, lotes });
    const idem = await executarComIdempotencia(tx, {
      clienteId: auth.clienteId,
      operationKey,
      tipoOperacao: TIPO,
      fingerprint,
      executar: async () => {
        const empresaId = String(evento.empresa_id || '').trim();
        const empresa = await buscarEmpresa(auth.clienteId, empresaId, tx);
        if (!empresa) throw new AppError('EMPRESA_NOT_FOUND', 'Empresa não encontrada neste tenant');

        // D-PROD-437: só lançamento já feito — o dia não passa de hoje no fuso da fazenda.
        if (diaLancamento) {
          const fuso = normalizarFusoIana(empresa.fuso_horario) || FUSO_RESERVA;
          const hoje = diaNoFuso(agoraDoServidor(), fuso);
          if (diaLancamento > hoje) {
            throw invalido('data_lancamento', 'data_futura', `a data ${diaLancamento} é posterior a hoje (${hoje}) na fazenda: só lançamento já feito; nada foi gravado`, { hoje });
          }
        }

        const ponto = textoOuNulo(evento.ponto_suplementacao_id);
        /** @type {any} */
        let ultimo = null;
        if (ponto) {
          await travarCocho(tx, auth.clienteId, empresaId, ponto);
          ultimo = await ultimoEventoAtivoDoCocho(tx, auth.clienteId, empresaId, ponto);
          if (conferirAnterior && (ultimo?.id ?? null) !== anteriorInformado) {
            throw new AppError('LANCAMENTO_DESATUALIZADO', 'o cocho mudou: um lançamento foi cancelado ou registrado em outra tela; recarregue; nada foi gravado', {
              details: { field: 'evento_anterior_id', evento_anterior_id: ultimo?.id ?? null, informado: anteriorInformado },
            });
          }
          // D-PROD-437: o lançamento não entra antes do último abastecimento ativo do cocho (a cadeia de períodos
          // ficaria fora de ordem). Mesma data ou posterior passa (posterior no passado = lançamento atrasado).
          const ultimaData = ultimo ? diaDoLancamento(ultimo.dados?.data_lancamento) : '';
          if (diaLancamento && ultimaData && ultimaData > diaLancamento) {
            throw new AppError('DATA_ANTERIOR_AO_ULTIMO_ABASTECIMENTO', `Já existe abastecimento em ${diaBrasileiro(ultimaData)}. Para corrigir, edite aquele lançamento.`, {
              details: { field: 'data_lancamento', reason: 'data_anterior_ao_ultimo_abastecimento', ultimo_evento_id: ultimo.id, ultima_data: ultimaData },
            });
          }
          // A conta da tela: não sobra mais do que o cocho tinha (o que foi colocado e o que ficou da vez anterior). Sem ela,
          // a devolução criava no depósito um saldo que nunca existiu.
          const base = ultimo ? baseDoEvento(ultimo.dados) : null;
          const medida = numeroOuZero(eventoGravado.sobra_medida_kg);
          if (base !== null && medida > base + 0.01) {
            throw invalido('sobra_medida_kg', 'sobra_maior_que_o_cocho', `a sobra de ${medida} kg é maior que os ${base} kg que havia no cocho; nada foi gravado`, { base_kg: base });
          }
        }

        if (!saida) await recusarBaixaDevolvida(tx, auth.clienteId, evento.movimentacao_estoque_id);

        // D-PROD-335: o código da operação fica no lançamento. O app que tentou enviar sem receber a resposta
        // (sinal fraco) confere por ele se o lançamento já está na lista do servidor — sem isso o lançamento sumia da
        // tela e a pessoa lançava de novo. Fica fora do fingerprint (o replay não muda).
        // D-PROD-443 (fatia 6): a perda pelo descarte e a devolução da sobra ao depósito (mesma transação, mesma chave).
        const sobra = await registrarSobraNoEstoque(tx, contexto, {
          cli: auth.clienteId, empresaId, ponto, anterior: ultimo, evento: eventoGravado, operationKey,
        });
        const dadosEvento = montarDocumento(auth.clienteId, { ...eventoGravado, ...sobra.campos, operation_id: operationKey });
        const registroEvento = await inserirEvento(tx, dadosEvento);
        const eventoPublico = documentoComoPublico(registroEvento);

        if (lotes.length) {
          const linhas = lotes.map((lote) => {
            const doc = montarDocumento(auth.clienteId, {
              ...lote,
              suplementacao_evento_id: registroEvento.id,
            });
            return doc;
          });
          // Lote excluído do cadastro não recebe rateio novo (MAIKE-LOTES-R1).
          await exigirLotesDosDocumentos(tx, auth.clienteId, linhas.map((l) => l.dados), { origens: true });
          await inserirLotesSuplementacao(tx, linhas);
        }

        await registrarEvento(
          contexto,
          {
            acao: 'create',
            entidade: 'SuplementacaoEvento',
            entidadeId: registroEvento.id,
            dadosNovos: eventoPublico,
          },
          tx
        );

        // D-PROD-437: o fechamento do período anterior, na mesma transação (qualquer erro desfaz o lançamento também).
        const fechou = fechamento
          ? await fecharPeriodoAnterior(tx, contexto, auth.clienteId, fechamento, registroEvento.id, /** @type {any} */ (registroEvento).dados ?? {})
          : { situacao: 'nenhum', fatores: [] };
        // D-PROD-440: as linhas do lançamento são as passagens de abertura do ciclo novo (carimbadas pelo servidor).
        if (ponto) {
          const novo = await lerParaAtualizar(tx, 'SuplementacaoEvento', auth.clienteId, registroEvento.id);
          await sincronizarPassagensDoCiclo(tx, contexto, { evento: novo, origem: { tipo: 'lancamento', id: registroEvento.id } });
        }

        // D-PROD-443: a devolução numerada no FIM (sequência única de movimentos) e auditada.
        const devolucao = await numerarEAuditarDevolucao(tx, contexto, auth.clienteId, sobra.movimento);

        const body = {
          committed: true,
          operation_id: operationKey,
          replay: false,
          evento: eventoPublico,
          // D-PROD-443: o movimento da devolução da sobra ao depósito (null sem devolução ou sem depósito).
          devolucao: devolucao ? { movimentacao_id: devolucao.id, numero: devolucao.numero_movimentacao, quantidade: Number(devolucao.quantidade), valor_unitario: Number(devolucao.valor_unitario), local_estoque_id: devolucao.local_estoque_destino, produto_id: devolucao.produto_id } : null,
          lotes_gravados: lotes.length,
          fechamento: fechou.situacao,
          // D-PROD-438: o que o fechamento ensinou ao fator de cada grupo ([] quando ninguém aprendeu).
          fatores_aprendidos: fechou.fatores,
        };
        return { httpStatus: 201, body };
      },
    });
    if (idem.replay) {
      const eventoId = textoOuNulo(/** @type {any} */ (idem.body)?.evento?.id);
      const atual = eventoId
        ? await tx.suplementacaoEvento.findUnique({ where: { cliente_id_id: { cliente_id: auth.clienteId, id: eventoId } }, select: { dados: true } })
        : null;
      if (atual && documentoCancelado(atual.dados)) {
        throw new AppError('SUPLEMENTACAO_REGISTRO_CANCELADO', 'este lançamento foi gravado e depois cancelado em outra tela; o estoque já voltou ao depósito; nada foi gravado agora', {
          details: { field: 'operation_id', reason: 'lancamento_cancelado', evento_id: eventoId, operation_id: operationKey },
        });
      }
    }
    return idem;
  };

  let resultado;
  try {
    resultado = await emTransacao(TRANSACAO_CURTA, lancar);
  } catch (erro) {
    // A transação voltou inteira, menos a baixa que um envio anterior (formato antigo) já tinha gravado: o app precisa saber.
    const m = baixa?.replay ? baixa.body?.movimentacao : null;
    if (m && erro instanceof AppError && erro.code !== 'CONCURRENCY_CONFLICT') erro.details = { ...(erro.details ?? {}), baixa_gravada: { movimentacao_id: m.id, quantidade: Number(m.quantidade) } };
    throw erro;
  }

  return {
    ...resultado.body,
    ...(resultado.replay ? { replay: true } : {}),
    ...(baixa ? { saida: { movimentacao: baixa.body.movimentacao, rateio: baixa.body.rateio, ...(baixa.body.avisos ? { avisos: baixa.body.avisos } : {}) } } : {}),
  };
};

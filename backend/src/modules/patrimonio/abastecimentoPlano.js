/**
 * D-PROD-159 (Patrimônio P1-02), revisto pela D-PROD-162 (SIMPLIFICA-01) —
 * regras PURAS do abastecimento (sem banco): normalização dos corpos,
 * fingerprint canônico da idempotência (v2), série do medidor e o PLANO único
 * que a prévia mostra e a confirmação executa (mesma função, mesmo estado).
 *
 * D-PROD-162: o abastecimento baixa do estoque EXATAMENTE a quantidade
 * digitada, na unidade de estoque do Produto (`L` ou `KG`), com 4 casas.
 * Nenhuma conversão entre unidades (nem fator, nem densidade, nem `1 L = 1 KG`):
 * o número digitado é o número que o motor de estoque recebe. A capacidade do
 * tanque (em litros) só é conferida para Produto em `L`. Decimais em `Dec`
 * (decimalFinanceiro), nunca Number.
 *
 * D-PROD-169: Produto em QUALQUER unidade do cadastro (L, KG ou SACO). A
 * unidade do abastecimento é a unidade EFETIVA do estoque: `L` para L e `KG`
 * para KG e SACO (SACO guarda estoque em kg); a quantidade digitada é em kg
 * para SACO, sem conversão por peso do saco.
 *
 * D-PROD-211 (Fatia 5 do Lançamento de Atividades, contrato
 * `MAIKE-ATIVIDADE-ABASTECIMENTO-CONTRATO.md` §2):
 *  - `origem` ESTOQUE (padrão; o FIFO de sempre, `local_estoque_id`
 *    obrigatório, `custo_total` recusado — o custo é o do FIFO) | EXTERNO
 *    (posto de estrada: `local_estoque_id` recusado, nenhum movimento nem lote;
 *    `custo_total` obrigatório na confirmação, > 0 e até 2 casas, o valor da
 *    nota; `custo_unitario = custo_total ÷ quantidade`, 4 casas);
 *  - o plano traz o `centro_custo` snapshot (o do bem) e o snapshot do medidor (`medidor_leitura_anterior`,
 *    `medidor_delta`, `intervalo_confiavel`), o MESMO que a confirmação grava;
 *  - fingerprint v3 (inclui `origem`, `apontamento_id` e `custo_total`).
 * D-PROD-760 (abastecimento único): o corpo SEM `tanque_id` é o lançamento novo, igual ao do mapa. O servidor acha o
 * tanque (ou grava sem, quando a máquina não tem), a leitura do mesmo dia não barra, o medidor quebrado grava com
 * `sem_leitura`, e o salto grande e o abastecimento parecido voltam para a pessoa confirmar. O corpo COM `tanque_id`
 * segue a regra de antes. Atividade (`maquina_servico_id`), responsável, setor e área são opcionais nos dois.
 * D-PROD-383: o vínculo com o lançamento da atividade saiu. `apontamento_id` só é aceito vazio (null), para o reenvio
 * de um abastecimento guardado no celular por uma versão antiga do app; `atividade_id` continua recusado.
 */

import { AppError } from '../../shared/errors/AppError.js';
import { CASAS_CUSTO, CASAS_QUANTIDADE, LIMITE_ESTOQUE, arredondar, dec, somar } from '../financeiro/decimalFinanceiro.js';
import { consumirCustoMedio, consumirPorLote, normalizarLotesEscolhidos } from '../estoqueFisico/estoqueFisicoMotor.js';
import { invalido, textoDoCorpo } from '../gestao/gestaoComum.js';
import { MEDIDORES_CONTADOR, ehContador } from './abastecimentoMedidor.js';
import { diaDe, diaDoCorpo } from './patrimonioComum.js';
import { CAPACIDADES_POR_NATUREZA, UNIDADE_DO_MEDIDOR, unidadeEfetivaDoEstoque } from './patrimonioDominio.js';

export const ENTIDADE = 'AbastecimentoBem';
/**
 * D-PROD-162: tipos NOVOS do recibo de idempotência. O recibo v1
 * (`confirmar_abastecimento_bem`/`cancelar_abastecimento_bem`, corpo com litros,
 * tipo e fator) nunca é reaproveitado: o unique do recibo inclui o tipo.
 */
export const TIPO_CONFIRMAR = 'confirmar_abastecimento_bem_v2';
export const TIPO_CANCELAR = 'cancelar_abastecimento_bem_v2';
export const TIPO_CORRIGIR = 'corrigir_abastecimento_bem';
/** Naturezas com tanque (MAQUINA, VEICULO, EQUIPAMENTO), da matriz da P1-01. */
export const NATUREZAS_COM_TANQUE = Object.freeze(Object.entries(CAPACIDADES_POR_NATUREZA).filter(([, c]) => c.tanques).map(([n]) => n));
export const CASAS_QUANTIDADE_ABASTECIMENTO = 4;
export const CASAS_LEITURA = 4;
export const PADRAO_QUANTIDADE = /^\d{1,10}(\.\d{1,4})?$/;
export const PADRAO_LEITURA = /^\d{1,10}(\.\d{1,4})?$/;
export const PADRAO_OPERATION_ID = /^[A-Za-z0-9_.:-]{8,128}$/;
/** D-PROD-211 — valor total da nota do posto (EXTERNO): até 10 inteiros e 2 casas. */
export const PADRAO_CUSTO_TOTAL = /^\d{1,10}(\.\d{1,2})?$/;
/** D-PROD-211 — de onde vem o combustível (CHECK `AbastecimentoBem_origem_check`). */
export const ORIGEM_ESTOQUE = 'ESTOQUE';
export const ORIGEM_EXTERNO = 'EXTERNO';
export const ORIGENS_ABASTECIMENTO = Object.freeze([ORIGEM_ESTOQUE, ORIGEM_EXTERNO]);
export const STATUS_CONFIRMADO = 'CONFIRMADO';
export const STATUS_CANCELADO = 'CANCELADO';

/**
 * A unidade de estoque do Produto é uma das que o tanque aceita (L, KG ou SACO;
 * D-PROD-169)? A unidade do abastecimento é a EFETIVA (`unidadeEfetivaDoEstoque`).
 * @param {unknown} u
 */
export const unidadeDoAbastecimento = (u) => unidadeEfetivaDoEstoque(u) !== null;
/** Rótulo curto da unidade nas mensagens (`L` / `kg`). @param {string|null|undefined} u */
export const rotuloDaUnidade = (u) => (u === 'L' ? 'L' : u === 'KG' ? 'kg' : (u ?? '—'));

const ehObjeto = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

// ─── anti-coerção (antes do AJV) ────────────────────────────────────────────

const DECIMAIS_DO_CORPO = Object.freeze(['quantidade', 'medidor_leitura', 'custo_total']);

/**
 * `preValidation` do plugin: decimal presente, não-null e não-string → 400
 * `REQUEST_VALIDATION_FAILED` reason `valor_deve_ser_texto` (o AJV coergiria o
 * número em string já corrompida pelo float).
 * @param {unknown} corpo
 */
export const recusarCoercaoAbastecimento = (corpo) => {
  if (!ehObjeto(corpo)) return;
  const c = /** @type {Record<string, any>} */ (corpo);
  for (const chave of DECIMAIS_DO_CORPO) {
    if (!Object.prototype.hasOwnProperty.call(c, chave)) continue;
    const v = c[chave];
    if (v !== null && v !== undefined && typeof v !== 'string') {
      throw new AppError('REQUEST_VALIDATION_FAILED', `${chave} deve ser texto decimal (ex.: "80.5"), nunca número`, {
        details: { field: chave, reason: 'valor_deve_ser_texto', campo: chave },
      });
    }
  }
};

// ─── normalização ───────────────────────────────────────────────────────────

const decimalDoCorpo = (valor, campo, padrao, casas) => {
  if (valor === null || valor === undefined) return null;
  if (typeof valor !== 'string' || !padrao.test(valor)) throw invalido(`${campo} tem formato inválido`, { field: campo, reason: 'formato' });
  return dec(valor).toFixed(casas);
};

const dataOperacionalDoCorpo = (v) => {
  const d = diaDoCorpo(v, 'data_operacional');
  if (!d) throw invalido('data_operacional é obrigatória', { field: 'data_operacional', reason: 'obrigatorio' });
  return d;
};

const quantidadeObrigatoria = (c) => {
  if (c.quantidade === undefined || c.quantidade === null) throw invalido('quantidade é obrigatória', { field: 'quantidade', reason: 'obrigatorio' });
};

const presente = (c, chave) => Object.prototype.hasOwnProperty.call(c, chave) && c[chave] !== undefined && c[chave] !== null;

/** D-PROD-211: `origem` ausente → ESTOQUE. @param {unknown} v */
const origemDoCorpo = (v) => {
  if (v === undefined || v === null) return ORIGEM_ESTOQUE;
  if (typeof v !== 'string' || !ORIGENS_ABASTECIMENTO.includes(v)) {
    throw invalido(`origem deve ser ${ORIGENS_ABASTECIMENTO.join(' ou ')}`, { field: 'origem', reason: 'formato' });
  }
  return v;
};

/**
 * D-PROD-211 — as regras do corpo por origem. D-PROD-383: sem vínculo com atividade.
 * `exigeCusto`: a confirmação exige o `custo_total` do EXTERNO; a prévia o
 * aceita ausente (a tela ainda não tem o valor da nota).
 * @param {Record<string, any>} c @param {{ exigeCusto: boolean }} opcoes
 */
const origemEVinculo = (c, { exigeCusto }) => {
  if (Object.prototype.hasOwnProperty.call(c, 'atividade_id')) {
    throw invalido('o abastecimento não se liga mais a uma atividade (as atividades saíram); não envie atividade_id', { field: 'atividade_id', reason: 'atividades_removidas' });
  }
  const origem = origemDoCorpo(c.origem);
  const custoTotal = decimalDoCorpo(c.custo_total, 'custo_total', PADRAO_CUSTO_TOTAL, 2);
  if (origem === ORIGEM_ESTOQUE) {
    if (!presente(c, 'local_estoque_id')) throw invalido('local_estoque_id é obrigatório no abastecimento do estoque da fazenda', { field: 'local_estoque_id', reason: 'obrigatorio' });
    if (custoTotal !== null) throw invalido('custo_total só é informado no abastecimento em posto externo: o do estoque é o custo FIFO', { field: 'custo_total', reason: 'nao_se_aplica_estoque' });
  } else {
    if (presente(c, 'local_estoque_id')) throw invalido('abastecimento em posto externo não tem local de estoque: não informe local_estoque_id', { field: 'local_estoque_id', reason: 'nao_se_aplica_externo' });
    // D-PROD-282 em todas as telas: o posto externo não tira do estoque — não há lote a escolher.
    if (c.lotes !== undefined && c.lotes !== null) throw invalido('abastecimento em posto externo não sai do estoque: não informe lotes', { field: 'lotes', reason: 'nao_se_aplica_externo' });
    if (custoTotal === null && exigeCusto) throw invalido('informe o valor total da nota do posto (custo_total)', { field: 'custo_total', reason: 'obrigatorio' });
    if (custoTotal !== null && !dec(custoTotal).gt(0)) throw invalido('o valor total da nota do posto deve ser maior que zero', { field: 'custo_total', reason: 'nao_positivo' });
  }
  if (c.apontamento_id !== undefined && c.apontamento_id !== null) {
    throw invalido('o abastecimento não se liga mais a um lançamento de atividade (as atividades saíram); não envie apontamento_id', { field: 'apontamento_id', reason: 'atividades_removidas' });
  }
  return {
    origem,
    local_estoque_id: origem === ORIGEM_ESTOQUE ? c.local_estoque_id : null,
    custo_total: custoTotal,
    // Fica no fingerprint (v3) sempre nulo: o reenvio de um recibo antigo continua casando.
    apontamento_id: null,
  };
};

/** D-PROD-760: os vínculos opcionais do abastecimento; só existem na entrada quando vêm. */
export const CAMPOS_DE_VINCULO = Object.freeze(['maquina_servico_id', 'responsavel_id', 'setor_id', 'area_id']);
/** D-PROD-760: o que a pessoa confirmou na tela. Fora do fingerprint: a recusa não grava recibo. */
export const CONFIRMACOES = Object.freeze(['sem_leitura', 'confirmar_salto', 'confirmar_repetido']);

/** @param {Record<string, any>} c */
const vinculosDoCorpo = (c) => Object.fromEntries(CAMPOS_DE_VINCULO.filter((k) => presente(c, k)).map((k) => [k, c[k]]));
/** @param {Record<string, any>} c */
const confirmacoesDoCorpo = (c) => Object.fromEntries(CONFIRMACOES.filter((k) => c[k] === true).map((k) => [k, true]));

const basesDoCorpo = (c, opcoes) => ({
  empresa_id: c.empresa_id,
  bem_id: c.bem_id,
  // D-PROD-760: ausente = o servidor acha o tanque.
  tanque_id: c.tanque_id ?? null,
  produto_id: c.produto_id,
  data_operacional: dataOperacionalDoCorpo(c.data_operacional),
  quantidade: /** @type {string} */ (decimalDoCorpo(c.quantidade, 'quantidade', PADRAO_QUANTIDADE, CASAS_QUANTIDADE_ABASTECIMENTO)),
  medidor_leitura: decimalDoCorpo(c.medidor_leitura, 'medidor_leitura', PADRAO_LEITURA, CASAS_LEITURA),
  tanque_cheio: c.tanque_cheio === true,
  observacao: textoDoCorpo(c.observacao, 'observacao') ?? null,
  referencia_externa: textoDoCorpo(c.referencia_externa, 'referencia_externa') ?? null,
  ...origemEVinculo(c, opcoes),
  // D-PROD-282 em todas as telas: a escolha dos lotes do produto com lote (sem ela, FEFO); só existe quando vem.
  ...lotesDoCorpo(c.lotes),
  ...vinculosDoCorpo(c),
  ...confirmacoesDoCorpo(c),
});

/** `{ lotes }` quando a escolha vem; `{}` sem ela (ausente ou nula). Fora do formato → 422 do motor. @param {unknown} bruto */
const lotesDoCorpo = (bruto) => {
  const lotes = normalizarLotesEscolhidos(bruto);
  return lotes ? { lotes } : {};
};

/** Corpo da prévia (A3) → Entrada (sem operation_id). */
export const normalizarPrevia = (corpo) => {
  const c = /** @type {Record<string, any>} */ (corpo ?? {});
  quantidadeObrigatoria(c);
  return { ...basesDoCorpo(c, { exigeCusto: false }), operation_id: null };
};

/** D-PROD-875: os campos criados no MAK Studio; só existem na entrada quando vêm, e nenhuma conta daqui os lê. @param {Record<string, any>} c */
const extrasDoCorpo = (c) => (c.extras === undefined ? {} : { extras: c.extras, ...(c.extras_versao === undefined ? {} : { extras_versao: c.extras_versao }) });

/** Corpo da confirmação (A4) → Entrada canônica. */
export const normalizarConfirmacao = (corpo) => {
  const c = /** @type {Record<string, any>} */ (corpo ?? {});
  quantidadeObrigatoria(c);
  if (typeof c.operation_id !== 'string' || !PADRAO_OPERATION_ID.test(c.operation_id)) {
    throw invalido('operation_id inválido', { field: 'operation_id', reason: 'formato' });
  }
  return { ...basesDoCorpo(c, { exigeCusto: true }), ...extrasDoCorpo(c), operation_id: c.operation_id };
};

/** Corpo do cancelamento (A5). Motivo obrigatório (3..500, aparado). */
export const normalizarCancelamento = (id, corpo) => {
  const c = /** @type {Record<string, any>} */ (corpo ?? {});
  if (typeof c.operation_id !== 'string' || !PADRAO_OPERATION_ID.test(c.operation_id)) {
    throw invalido('operation_id inválido', { field: 'operation_id', reason: 'formato' });
  }
  const motivo = textoDoCorpo(c.motivo, 'motivo');
  if (!motivo) throw invalido('informe o motivo do cancelamento', { field: 'motivo', reason: 'obrigatorio' });
  if ([...motivo].length < 3) throw invalido('o motivo do cancelamento deve ter ao menos 3 caracteres', { field: 'motivo', reason: 'motivo_curto' });
  return { id, empresa_id: c.empresa_id, versao: c.versao, operation_id: c.operation_id, motivo };
};

// ─── fingerprint canônico (ordem FIXA de chaves; v3 da D-PROD-211) ──────────

/**
 * D-PROD-211: v3 — entram `origem`, `apontamento_id` e `custo_total`. Uma
 * chave já usada por um recibo v2 com o mesmo tipo vira 409 (corpo diferente).
 * @param {any} e Entrada normalizada da confirmação
 */
export const fingerprintDaConfirmacao = (e) => ({
  v: 3,
  empresa_id: e.empresa_id,
  bem_id: e.bem_id,
  tanque_id: e.tanque_id,
  produto_id: e.produto_id,
  local_estoque_id: e.local_estoque_id,
  data_operacional: e.data_operacional,
  quantidade: e.quantidade,
  medidor_leitura: e.medidor_leitura,
  tanque_cheio: e.tanque_cheio,
  observacao: e.observacao,
  referencia_externa: e.referencia_externa,
  origem: e.origem,
  apontamento_id: e.apontamento_id,
  custo_total: e.custo_total,
  // D-PROD-282 em todas as telas: a escolha dos lotes só entra quando vem (o reenvio de antes continua casando).
  ...(e.lotes ? { lotes: e.lotes } : {}),
  // D-PROD-760: os vínculos também só entram quando vêm. D-PROD-875: e os campos criados.
  ...vinculosDoCorpo(e),
  ...extrasDoCorpo(e),
});

/** @param {any} e Entrada normalizada do cancelamento */
export const fingerprintDoCancelamento = (e) => ({ v: 2, id: e.id, empresa_id: e.empresa_id, versao: e.versao, motivo: e.motivo });

// ─── bloqueios e mensagens ──────────────────────────────────────────────────

/**
 * @param {string} code @param {string} field @param {string} reason @param {Record<string, unknown>} [details]
 * @returns {{ code: string, field: string, reason: string, details: Record<string, unknown> }}
 */
const bloqueio = (code, field, reason, details = {}) => ({ code, field, reason, details });

/** Mensagem por código e motivo (pt-BR; toda recusa diz que nada foi gravado). */
const MENSAGENS = Object.freeze({
  OPERACAO_VALORES_INVALIDOS: {
    quantidade_nao_positiva: () => 'a quantidade abastecida deve ser maior que zero; nada foi gravado',
    valor_excede_limite_estoque: () => 'quantidade ou valor acima do limite das colunas de estoque (9.999.999.999,9999); nada foi gravado',
  },
  ABASTECIMENTO_DATA_FUTURA: { _: (b) => `a data do abastecimento é posterior a hoje na fazenda (${b.details.hoje}); nada foi gravado` },
  ABASTECIMENTO_BEM_INELEGIVEL: {
    bem_inativo: () => 'o bem está inativo: reative-o antes de registrar abastecimento; nada foi gravado',
    natureza_sem_tanque: () => 'só máquinas, veículos e equipamentos recebem abastecimento; nada foi gravado',
  },
  ABASTECIMENTO_TANQUE_INVALIDO: {
    tanque_inexistente: () => 'tanque não encontrado neste bem; nada foi gravado',
    tanque_inativo: () => 'o tanque está inativo: escolha um tanque ativo do bem; nada foi gravado',
  },
  ABASTECIMENTO_PRODUTO_INVALIDO: {
    inexistente: () => 'produto não encontrado nesta fazenda; nada foi gravado',
    outra_empresa: () => 'o produto pertence a outra fazenda: só produtos da fazenda do bem podem ser baixados; nada foi gravado',
    inativo: () => 'o produto está inativo; nada foi gravado',
  },
  ABASTECIMENTO_PRODUTO_UNIDADE_INCOMPATIVEL: {
    _: (b) => `o estoque do produto está em ${b.details.unidade ?? '—'}, não em L, KG nem SACO: o abastecimento não é possível; nada foi gravado`,
  },
  ABASTECIMENTO_PRODUTO_NAO_ACEITO: {
    _: () => 'o tanque escolhido não aceita este produto: marque-o nos Produtos aceitos do tanque em Bens Patrimoniais; nada foi gravado',
  },
  ABASTECIMENTO_LOCAL_INVALIDO: {
    local_inexistente: () => 'local de estoque não encontrado; nada foi gravado',
    local_inativo: () => 'o local de estoque está inativo; nada foi gravado',
  },
  ABASTECIMENTO_EXCEDE_CAPACIDADE: {
    _: (b) => `a quantidade em litros passa da capacidade do tanque (${b.details.capacidade_litros} L); nada foi gravado`,
  },
  MEDIDOR_LEITURA_INVALIDA: {
    sem_medidor: () => 'o bem não tem medidor: não informe leitura; nada foi gravado',
    obrigatoria: () => 'informe a leitura do medidor do bem; nada foi gravado',
    salto_grande: (b) => `o uso desde a última leitura (${b.details.uso}) passa do salto máximo do medidor (${b.details.salto_maximo}): confira e confirme; nada foi gravado`,
  },
  MEDIDOR_LEITURA_REGRESSIVA: {
    _: (b) => `a leitura informada é menor que a leitura anterior do medidor (${b.details.leitura_referencia} em ${b.details.data_referencia}); nada foi gravado`,
  },
  MEDIDOR_LEITURA_ACIMA_POSTERIOR: {
    _: (b) => `a leitura informada é maior que a leitura de data posterior do medidor (${b.details.leitura_posterior} em ${b.details.data_posterior}); nada foi gravado`,
  },
  ABASTECIMENTO_REPETIDO: {
    _: (b) => `esta máquina já tem o abastecimento nº ${b.details.numero} neste dia, de ${b.details.quantidade} ${rotuloDaUnidade(b.details.unidade)} do mesmo produto: confira se não é o mesmo; nada foi gravado`,
  },
  // D-PROD-282 em todas as telas: a escolha dos lotes (as mesmas recusas do motor, como bloqueio da prévia).
  ESTOQUE_LOTE_INVALIDO: {
    lotes_nao_somam: () => 'a soma dos lotes escolhidos não é a quantidade abastecida; nada foi gravado',
    lote_sem_saldo: () => 'o lote escolhido não tem essa quantidade; nada foi gravado',
    lote_indisponivel: () => 'o lote escolhido não está disponível neste produto e local; nada foi gravado',
    lote_repetido: () => 'o mesmo lote aparece duas vezes; some as quantidades; nada foi gravado',
    produto_sem_controle_de_lote: () => 'este produto não controla lote; não informe lotes; nada foi gravado',
    _: () => 'a escolha dos lotes é inválida; nada foi gravado',
  },
  ESTOQUE_SALDO_INSUFICIENTE: {
    saldo_lote_insuficiente: (b) =>
      `saldo insuficiente nos lotes deste produto neste local (disponível ${b.details.disponivel} ${rotuloDaUnidade(b.details.unidade)}); nada foi gravado`,
    estoque_atual_insuficiente: (b) =>
      `o estoque atual do produto (${b.details.estoque_atual} ${rotuloDaUnidade(b.details.unidade)}) é menor que a quantidade pedida; nada foi gravado`,
  },
});

/** Texto do bloqueio (o mesmo da prévia e do erro). @param {{code: string, reason: string, details: any}} b */
export const mensagemDoBloqueio = (b) => {
  const porCodigo = /** @type {Record<string, (b: any) => string>|undefined} */ (/** @type {any} */ (MENSAGENS)[b.code]);
  const fn = porCodigo?.[b.reason] ?? porCodigo?._;
  return fn ? fn(b) : 'o abastecimento foi recusado; nada foi gravado';
};

/** Bloqueio → AppError (field/reason sobem ao topo pelo tradutor HTTP). */
export const erroDoBloqueio = (b) =>
  new AppError(b.code, mensagemDoBloqueio(b), { details: { field: b.field, reason: b.reason, ...b.details } });

// ─── medidor (B9) ───────────────────────────────────────────────────────────

const maiorLeitura = (pontos) =>
  pontos.filter(Boolean).reduce((m, p) => (!m || dec(p.leitura).gt(dec(m.leitura)) || (dec(p.leitura).eq(dec(m.leitura)) && p.data > m.data) ? p : m), null);
const menorLeitura = (pontos) =>
  pontos.filter(Boolean).reduce((m, p) => (!m || dec(p.leitura).lt(dec(m.leitura)) || (dec(p.leitura).eq(dec(m.leitura)) && p.data < m.data) ? p : m), null);

/**
 * Série monotônica por data (D4): a leitura `r` na data `d` vale sse
 * r >= toda leitura de ponto com data <= d E r <= toda leitura com data > d.
 * Pontos = cadastro do bem + abastecimentos CONFIRMADOS e, desde a D-PROD-202,
 * linhas de máquina confirmadas do Lançamento de Atividades (vizinhos já lidos;
 * o ponto de uma linha leva `linha_maquina_id` para os detalhes).
 * @param {{ tipo: string|null, leitura: string|null, dia: string, cadastro: any, anterior: any, posterior: any }} a
 * @returns {{ bloqueio: any, anterior: any, posterior: any }}
 */
export const avaliarLeitura = ({ tipo, leitura, dia, cadastro, anterior, posterior }) => {
  if (!ehContador(tipo)) {
    return { bloqueio: leitura !== null ? bloqueio('MEDIDOR_LEITURA_INVALIDA', 'medidor_leitura', 'sem_medidor') : null, anterior: null, posterior: null };
  }
  const ant = maiorLeitura([cadastro && cadastro.data <= dia ? cadastro : null, anterior]);
  const post = menorLeitura([cadastro && cadastro.data > dia ? cadastro : null, posterior]);
  if (leitura === null) return { bloqueio: bloqueio('MEDIDOR_LEITURA_INVALIDA', 'medidor_leitura', 'obrigatoria'), anterior: ant, posterior: post };
  const r = dec(leitura);
  if (ant && r.lt(dec(ant.leitura))) {
    return {
      bloqueio: bloqueio('MEDIDOR_LEITURA_REGRESSIVA', 'medidor_leitura', 'leitura_regressiva', {
        leitura_referencia: ant.leitura, data_referencia: ant.data, origem_referencia: ant.origem, abastecimento_id: ant.abastecimento_id ?? null,
        ...(ant.linha_maquina_id ? { linha_maquina_id: ant.linha_maquina_id } : {}),
      }),
      anterior: ant,
      posterior: post,
    };
  }
  if (post && r.gt(dec(post.leitura))) {
    return {
      bloqueio: bloqueio('MEDIDOR_LEITURA_ACIMA_POSTERIOR', 'medidor_leitura', 'leitura_acima_posterior', {
        leitura_posterior: post.leitura, data_posterior: post.data, origem_posterior: post.origem, abastecimento_id: post.abastecimento_id ?? null,
        ...(post.linha_maquina_id ? { linha_maquina_id: post.linha_maquina_id } : {}),
      }),
      anterior: ant,
      posterior: post,
    };
  }
  return { bloqueio: null, anterior: ant, posterior: post };
};

/**
 * D-PROD-760 — a leitura no lançamento novo, com a regra do diário da máquina: a série é por dia, então a leitura do
 * MESMO dia (outro abastecimento, o fim do serviço) não barra; a conferência é contra os dias de antes e os de depois.
 * Sem leitura só com `sem_leitura` (medidor quebrado). O uso acima do salto máximo do tipo volta para confirmar.
 * @param {{ tipo: string|null, leitura: string|null, semLeitura: boolean, confirmarSalto: boolean, dia: string, cadastro: any,
 *   anterior: any, vespera: any, posterior: any, saltoMaximo: any }} a `anterior`: até o dia; `vespera`: só os dias de antes
 */
export const avaliarLeituraDoDia = ({ tipo, leitura, semLeitura, confirmarSalto, dia, cadastro, anterior, vespera, posterior, saltoMaximo }) => {
  if (!ehContador(tipo) || (leitura === null && !semLeitura)) return avaliarLeitura({ tipo, leitura, dia, cadastro, anterior, posterior });
  if (leitura === null) return { bloqueio: null, anterior: null, posterior: null };
  const conferida = avaliarLeitura({ tipo, leitura, dia, cadastro, anterior: vespera, posterior });
  if (conferida.bloqueio) return conferida;
  // Para o retrato (delta), a leitura do próprio dia conta quando não passa desta.
  const doDia = maiorLeitura([conferida.anterior, anterior]);
  const ant = doDia && dec(doDia.leitura).gt(dec(leitura)) ? conferida.anterior : doDia;
  if (ant && saltoMaximo !== null && saltoMaximo !== undefined && !confirmarSalto) {
    const uso = dec(leitura).minus(dec(ant.leitura));
    if (uso.gt(dec(saltoMaximo))) {
      return { ...conferida, anterior: ant, bloqueio: bloqueio('MEDIDOR_LEITURA_INVALIDA', 'medidor_leitura', 'salto_grande', { uso: uso.toFixed(), salto_maximo: dec(saltoMaximo).toFixed(), leitura_referencia: ant.leitura, data_referencia: ant.data }) };
    }
  }
  return { bloqueio: null, anterior: ant, posterior: conferida.posterior };
};

// ─── snapshot do medidor (D-PROD-211) ───────────────────────────────────────

/**
 * Snapshot gravado na confirmação (e devolvido pela prévia), só com medidor
 * contador e leitura: `anterior` é o ponto que `avaliarLeitura` já calcula
 * (cadastro, abastecimento ou linha de máquina). `medidor_delta = leitura −
 * anterior`; `intervalo_confiavel` = há anterior ∧ delta > 0 ∧ o anterior não
 * é o do CADASTRO (a leitura do cadastro não diz quando o tanque foi enchido).
 * Sem anterior: os dois nulos e `false`. Pura.
 * @param {string|null} tipo @param {string|null} leitura @param {any} anterior ponto|null
 * @returns {{ medidor_leitura_anterior: string|null, medidor_delta: string|null, intervalo_confiavel: boolean }}
 */
export const snapshotDoMedidor = (tipo, leitura, anterior) => {
  if (!ehContador(tipo) || leitura === null || leitura === undefined || !anterior) {
    return { medidor_leitura_anterior: null, medidor_delta: null, intervalo_confiavel: false };
  }
  const delta = dec(leitura).minus(dec(anterior.leitura));
  return {
    medidor_leitura_anterior: dec(anterior.leitura).toFixed(CASAS_LEITURA),
    medidor_delta: delta.toFixed(CASAS_LEITURA),
    intervalo_confiavel: delta.gt(0) && anterior.origem !== 'CADASTRO',
  };
};

// ─── plano ──────────────────────────────────────────────────────────────────

const q4 = (v) => dec(v).toFixed(CASAS_QUANTIDADE);

/**
 * Plano ÚNICO da prévia e da confirmação: devolve sempre o plano (subcampos
 * null quando a base falta) e a lista ORDENADA de bloqueios (B0..B10); a
 * confirmação lança o primeiro. Bloqueios dependentes são pulados quando a
 * base falta (sem tanque ou sem produto não avalia o aceite; sem unidade L não
 * confere a capacidade; sem produto/local válidos não avalia o estoque).
 * D-PROD-162: a prévia e a confirmação têm EXATAMENTE os mesmos bloqueios (sem
 * fator visto na prévia não há o que divergir entre as duas).
 * @param {any} entrada Entrada normalizada
 * @param {any} estado `carregarEstado` (o mesmo formato na prévia e na confirmação)
 */
export const planejarAbastecimento = (entrada, estado) => {
  /** @type {Array<ReturnType<typeof bloqueio>>} */
  const bloqueios = [];
  const { bem, tanque, local, produto, lotes } = estado;
  const quantidade = dec(entrada.quantidade);
  /** D-PROD-760: o lançamento novo (sem `tanque_id` no corpo). */
  const unico = !entrada.tanque_id;
  /** D-PROD-760: a correção que não mexe na saída não confere de novo o cadastro nem o estoque. */
  const mexeEstoque = estado.mexeEstoque !== false;

  // B0
  const quantidadePositiva = quantidade.gt(0);
  if (!quantidadePositiva) bloqueios.push(bloqueio('OPERACAO_VALORES_INVALIDOS', 'quantidade', 'quantidade_nao_positiva'));
  // B1
  if (entrada.data_operacional > estado.hoje) {
    bloqueios.push(bloqueio('ABASTECIMENTO_DATA_FUTURA', 'data_operacional', 'data_futura', { hoje: estado.hoje, fuso: estado.fuso }));
  }
  // B2
  if (!bem.ativo && mexeEstoque) bloqueios.push(bloqueio('ABASTECIMENTO_BEM_INELEGIVEL', 'bem_id', 'bem_inativo'));
  if (!NATUREZAS_COM_TANQUE.includes(bem.natureza)) bloqueios.push(bloqueio('ABASTECIMENTO_BEM_INELEGIVEL', 'bem_id', 'natureza_sem_tanque', { natureza: bem.natureza }));
  // B3 (D-PROD-760: no lançamento novo o tanque é achado pelo servidor e pode não existir)
  if (!unico && !tanque) bloqueios.push(bloqueio('ABASTECIMENTO_TANQUE_INVALIDO', 'tanque_id', 'tanque_inexistente'));
  else if (!unico && !tanque.ativo) bloqueios.push(bloqueio('ABASTECIMENTO_TANQUE_INVALIDO', 'tanque_id', 'tanque_inativo'));
  // B4 (inexistente = outro tenant também: sem oráculo)
  let produtoValido = false;
  if (!produto) bloqueios.push(bloqueio('ABASTECIMENTO_PRODUTO_INVALIDO', 'produto_id', 'inexistente'));
  else if (produto.empresa_id !== bem.empresa_id) bloqueios.push(bloqueio('ABASTECIMENTO_PRODUTO_INVALIDO', 'produto_id', 'outra_empresa'));
  else if (!produto.ativo && mexeEstoque) bloqueios.push(bloqueio('ABASTECIMENTO_PRODUTO_INVALIDO', 'produto_id', 'inativo'));
  else produtoValido = true;
  // B5
  const unidadeAceita = Boolean(produto) && unidadeDoAbastecimento(produto.unidade_principal_estoque);
  if (produto && !unidadeAceita) {
    bloqueios.push(bloqueio('ABASTECIMENTO_PRODUTO_UNIDADE_INCOMPATIVEL', 'produto_id', 'unidade_nao_aceita', { unidade: produto.unidade_principal_estoque }));
  }
  /** Unidade EFETIVA do estoque (D-PROD-169: SACO → KG). @type {'L'|'KG'|null} */
  const unidade = unidadeAceita ? unidadeEfetivaDoEstoque(produto.unidade_principal_estoque) : null;
  // B6 (só com tanque e produto: sem eles o par não existe)
  if (!unico && tanque && produto && !(tanque.produtos ?? []).some((a) => a.produto_id === produto.id && a.ativo)) {
    bloqueios.push(bloqueio('ABASTECIMENTO_PRODUTO_NAO_ACEITO', 'produto_id', 'nao_aceito_pelo_tanque'));
  }
  // B7 (D-PROD-211: só do estoque da fazenda; o EXTERNO não tem local)
  const doEstoque = entrada.origem !== ORIGEM_EXTERNO;
  if (mexeEstoque && doEstoque && !local) bloqueios.push(bloqueio('ABASTECIMENTO_LOCAL_INVALIDO', 'local_estoque_id', 'local_inexistente'));
  else if (mexeEstoque && doEstoque && !local.ativo) bloqueios.push(bloqueio('ABASTECIMENTO_LOCAL_INVALIDO', 'local_estoque_id', 'local_inativo'));
  // B8a — a capacidade do tanque é em litros: só conferida para Produto em L (D-PROD-162)
  const confereCapacidade = unidade === 'L';
  if (confereCapacidade && tanque && quantidade.gt(dec(tanque.capacidade_litros))) {
    bloqueios.push(bloqueio('ABASTECIMENTO_EXCEDE_CAPACIDADE', 'quantidade', 'excede_capacidade_tanque', { capacidade_litros: q4(tanque.capacidade_litros) }));
  }
  // B8b (defensivo: o padrão de 10+4 dígitos já cabe no limite)
  const dentroDoLimite = !quantidade.gt(LIMITE_ESTOQUE);
  if (!dentroDoLimite) bloqueios.push(bloqueio('OPERACAO_VALORES_INVALIDOS', 'quantidade', 'valor_excede_limite_estoque', { quantidade: q4(quantidade) }));
  // B9
  const tipoMedidor = bem.medidor_tipo ?? 'SEM_MEDIDOR';
  const serie = {
    tipo: tipoMedidor,
    leitura: entrada.medidor_leitura,
    dia: entrada.data_operacional,
    cadastro: estado.medidor.cadastro,
    anterior: estado.medidor.anterior,
    posterior: estado.medidor.posterior,
  };
  const medidor = unico
    ? avaliarLeituraDoDia({ ...serie, vespera: estado.medidor.vespera ?? null, saltoMaximo: estado.medidor.saltoMaximo ?? null, semLeitura: entrada.sem_leitura === true, confirmarSalto: entrada.confirmar_salto === true })
    : avaliarLeitura(serie);
  if (medidor.bloqueio) bloqueios.push(medidor.bloqueio);
  // B10 — FIFO com a quantidade digitada (só do ESTOQUE, com produto e unidade válidos, local ativo e quantidade válida)
  const produtoOk = produtoValido && unidadeAceita;
  let fifo = null;
  // D-PROD-282 em todas as telas: a escolha dos lotes, com as mesmas recusas do motor, como bloqueio (a prévia e a
  // confirmação têm os mesmos bloqueios). Produto sem lote com a lista → bloqueio (o motor recusaria).
  const escolhidos = entrada.lotes ?? null;
  /** @type {any} */
  let sim = null;
  if (mexeEstoque && doEstoque && quantidadePositiva && dentroDoLimite && produtoOk && local && local.ativo) {
    if (produto.controla_lote !== true && escolhidos) {
      bloqueios.push(bloqueio('ESTOQUE_LOTE_INVALIDO', 'lotes', 'produto_sem_controle_de_lote'));
    } else {
      try {
        // D-PROD-282: produto com lote sai pelo custo da camada (FEFO ou a escolha), sem reavaliar (como o motor).
        sim = produto.controla_lote === true ? consumirPorLote(lotes, quantidade, escolhidos) : consumirCustoMedio(lotes, quantidade);
      } catch (e) {
        const x = /** @type {any} */ (e);
        if (!(x instanceof AppError) || x.code !== 'ESTOQUE_LOTE_INVALIDO') throw e;
        const resto = { ...(x.details ?? {}) };
        const reason = String(resto.reason ?? 'lotes_formato');
        delete resto.field;
        delete resto.reason;
        bloqueios.push(bloqueio('ESTOQUE_LOTE_INVALIDO', 'lotes', reason, resto));
      }
    }
  }
  if (sim) {
    if (!sim.suficiente) {
      bloqueios.push(bloqueio('ESTOQUE_SALDO_INSUFICIENTE', 'quantidade', 'saldo_lote_insuficiente', { disponivel: q4(sim.disponivel), solicitado: q4(quantidade), unidade }));
    } else if (dec(produto.estoque_atual).lt(quantidade)) {
      bloqueios.push(bloqueio('ESTOQUE_SALDO_INSUFICIENTE', 'quantidade', 'estoque_atual_insuficiente', { estoque_atual: q4(produto.estoque_atual), solicitado: q4(quantidade), unidade }));
    } else if (sim.valorTotal.gt(LIMITE_ESTOQUE)) {
      bloqueios.push(bloqueio('OPERACAO_VALORES_INVALIDOS', 'quantidade', 'valor_excede_limite_estoque', { valor_total: sim.valorTotal.toFixed(CASAS_CUSTO) }));
    }
    const porId = new Map(lotes.map((l) => [l.id, l]));
    fifo = {
      suficiente: sim.suficiente,
      disponivel: q4(sim.disponivel),
      fatias: sim.fatias.map((f, i) => ({
        ordem: i + 1,
        lote_id: f.lote_id,
        data_lote: diaDe(porId.get(f.lote_id)?.data_documento ?? porId.get(f.lote_id)?.createdAt ?? null),
        quantidade: q4(f.quantidade),
        custo_unitario: dec(f.custo_unitario).toFixed(CASAS_CUSTO),
        valor: arredondar(f.quantidade.times(f.custo_unitario), CASAS_CUSTO).toFixed(CASAS_CUSTO),
      })),
      custo_total_estimado: sim.valorTotal.toFixed(CASAS_CUSTO),
      custo_unitario_estimado: sim.valorUnitario.toFixed(CASAS_CUSTO),
    };
  }

  // D-PROD-211 — custo: o do FIFO (estimativa) no ESTOQUE; o da nota no EXTERNO (custo_unitario = total ÷ quantidade).
  const custoExterno = !doEstoque && entrada.custo_total !== null ? dec(entrada.custo_total) : null;
  const custo = doEstoque
    ? { custo_total: fifo ? fifo.custo_total_estimado : null, custo_unitario: fifo ? fifo.custo_unitario_estimado : null }
    : {
        custo_total: custoExterno ? custoExterno.toFixed(CASAS_CUSTO) : null,
        custo_unitario: custoExterno && quantidadePositiva ? arredondar(custoExterno.dividedBy(quantidade), CASAS_CUSTO).toFixed(CASAS_CUSTO) : null,
      };
  // B8c (D-PROD-211) — EXTERNO: o custo unitário (total ÷ quantidade) cabe nas colunas Decimal(14,4) do estoque.
  if (!doEstoque && custo.custo_unitario !== null && (dec(custo.custo_unitario).gt(LIMITE_ESTOQUE) || dec(/** @type {string} */ (custo.custo_total)).gt(LIMITE_ESTOQUE))) {
    bloqueios.push(bloqueio('OPERACAO_VALORES_INVALIDOS', 'custo_total', 'valor_excede_limite_estoque', { custo_total: custo.custo_total, custo_unitario: custo.custo_unitario }));
  }
  // B11 (D-PROD-760) — o mesmo abastecimento lançado duas vezes: avisa e deixa seguir com `confirmar_repetido`.
  if (unico && estado.repetido && entrada.confirmar_repetido !== true) {
    const r = estado.repetido;
    bloqueios.push(bloqueio('ABASTECIMENTO_REPETIDO', 'quantidade', 'abastecimento_parecido', { abastecimento_id: r.id, numero: r.numero, quantidade: q4(r.quantidade), unidade: r.unidade }));
  }
  const snapshot = snapshotDoMedidor(tipoMedidor, entrada.medidor_leitura, medidor.anterior);

  const plano = {
    empresa_id: bem.empresa_id,
    origem: doEstoque ? ORIGEM_ESTOQUE : ORIGEM_EXTERNO,
    data_operacional: entrada.data_operacional,
    hoje: estado.hoje,
    bem: { id: bem.id, numero: bem.numero, codigo_frota: bem.codigo_frota ?? null, nome: bem.nome, natureza: bem.natureza, ativo: bem.ativo },
    tanque: tanque ? { id: tanque.id, identificador: tanque.identificador, capacidade_litros: q4(tanque.capacidade_litros), ativo: tanque.ativo } : null,
    produto: produto
      ? {
          id: produto.id,
          nome: produto.nome_produto,
          codigo_interno: produto.codigo_interno ?? null,
          unidade_principal_estoque: produto.unidade_principal_estoque,
          unidade_abastecimento: unidadeEfetivaDoEstoque(produto.unidade_principal_estoque),
        }
      : null,
    local_estoque: doEstoque && local ? { id: local.id, nome: local.nome } : null,
    // D-PROD-211 — o centro de custo snapshot (D-PROD-383: o vínculo com a atividade saiu).
    centro_custo: estado.vinculo?.centro_custo ?? null,
    quantidade: q4(quantidade),
    unidade,
    confere_capacidade: confereCapacidade,
    ...custo,
    estoque: doEstoque && produtoOk && local ? { saldo_local: q4(somar(lotes.map((l) => l.quantidade_disponivel))), estoque_atual: q4(produto.estoque_atual), unidade } : null,
    fifo,
    medidor: {
      tipo: tipoMedidor,
      unidade: ehContador(tipoMedidor) ? UNIDADE_DO_MEDIDOR[tipoMedidor] : null,
      leitura: entrada.medidor_leitura,
      anterior: medidor.anterior,
      posterior: medidor.posterior,
    },
    ...snapshot,
    tanque_cheio: entrada.tanque_cheio,
    custo_e_estimativa: doEstoque,
  };
  return { plano, bloqueios };
};

// ─── auditoria (allowlist; sem texto livre) ─────────────────────────────────

const texto4 = (v) => (v === null || v === undefined ? null : dec(v).toFixed(CASAS_QUANTIDADE));

/**
 * @param {any} r linha de `AbastecimentoBem`
 * @param {Array<{ estoque_lote_nota_id: string, quantidade: any, custo_unitario: any }>} fatias
 */
export const paraAuditoria = (r, fatias) => ({
  id: r.id,
  empresa_id: r.empresa_id,
  numero: r.numero,
  status: r.status,
  versao: r.versao,
  bem_id: r.bem_id,
  tanque_id: r.tanque_id ?? null,
  maquina_servico_id: r.maquina_servico_id ?? null,
  servico_id: r.servico_id ?? null,
  responsavel_id: r.responsavel_id ?? null,
  setor_id: r.setor_id ?? null,
  area_id: r.area_id ?? null,
  produto_id: r.produto_id,
  local_estoque_id: r.local_estoque_id ?? null,
  origem: r.origem,
  centro_custo_id: r.centro_custo_id ?? null,
  data_operacional: diaDe(r.data_operacional),
  quantidade: texto4(r.quantidade),
  unidade: r.unidade,
  custo_total: texto4(r.custo_total),
  custo_unitario: texto4(r.custo_unitario),
  tanque_cheio: r.tanque_cheio,
  medidor_tipo: r.medidor_tipo,
  medidor_leitura: texto4(r.medidor_leitura),
  medidor_leitura_anterior: texto4(r.medidor_leitura_anterior),
  medidor_delta: texto4(r.medidor_delta),
  intervalo_confiavel: r.intervalo_confiavel === true,
  movimentacao_estoque_id: r.movimentacao_estoque_id ?? null,
  movimentacao_estorno_id: r.movimentacao_estorno_id ?? null,
  fatias: fatias.map((f) => ({ lote_id: f.estoque_lote_nota_id, quantidade: texto4(f.quantidade), custo_unitario: texto4(f.custo_unitario) })),
  tem_observacao: Boolean(r.observacao),
  tem_referencia_externa: Boolean(r.referencia_externa),
});

export { MEDIDORES_CONTADOR };

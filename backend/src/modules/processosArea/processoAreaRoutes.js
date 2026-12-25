/**
 * Rotas do Processo na área (ATIVIDADES-C). Espelho das de ModeloProcesso. Só com internet: sem fila offline.
 * ATIVIDADES-D: lançar, editar e excluir apontamento; pular, desfazer pulo e reabrir etapa. Toda escrita devolve o
 * processo inteiro, já com a situação recalculada. O corpo nunca leva situação, empresa nem usuário.
 * Produtos previstos do planejamento: digitados no criar (`produtos`, pela ordem da etapa no modelo) e trocados depois,
 * etapa a etapa (`PUT /processos-area/:id/etapas/:etapaId/produtos`). O modelo não traz produto.
 */

import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { GUARDAS } from '../../shared/auth/guardasRotas.js';
import { carregarAutorizacao, telaPermite, TELAS } from '../../shared/auth/autorizacaoTela.js';
import { AppError } from '../../shared/errors/AppError.js';
import { PADRAO_DECIMAL, PADRAO_OPERATION_ID } from '../estoqueSaidas/saidaEstoqueRegras.js';
import { opcoesProdutos, opcoesLocais } from '../estoqueEntradas/entradaEstoqueService.js';
import { LIMITE_OPCOES_MAXIMO, LIMITE_OPCOES_PADRAO } from '../patrimonio/patrimonioComum.js';
import { LOTES_ESCOLHIDOS } from '../estoqueFisico/loteEscolhaSchema.js';
import { leituraDaMaquina, opcoesCentrosCusto, opcoesFuncionarios, opcoesImplementos, opcoesMaquinas } from './apontamentoRecursos.js';
import { listar, listarPagina, criar, atualizar, cancelar, excluir, trocarProdutosPrevistos, LIMITE_DA_PAGINA_MAXIMO, PRODUTOS_PREVISTOS_POR_ETAPA_MAX } from './processoAreaService.js';
import { FILTRO_SO_ATRASADOS, FILTRO_TODOS, ORDEM_DA_GRADE, ORDEM_DA_LISTA, SITUACAO_TODAS } from './paginaDeProcessos.js';
import { lancar, editarApontamento, excluirApontamento, reabrirEtapa, pularEtapa, desfazerPulo } from './apontamentoAtividadeService.js';
import { registrarMaquinasServicoRoutes } from './maquinasServicoRoutes.js';
import { CORPO_DOS_EXTRAS } from '../../plataforma/porta/camposExtras.js';
import { comCamposCriados } from './camposCriadosDaAtividade.js';
import { registrarDiarioMaquinaRoutes } from './diarioMaquinaRoutes.js';
import { registrarDiarioMaquinaCorrecaoRoutes } from './diarioMaquinaCorrecaoRoutes.js';
import { lancarAvulso, lancarAvulsoLote, editarAvulso, excluirAvulso, listarAvulsos, PASTOS_POR_LOTE_MAX } from './apontamentoAvulsoService.js';

const ID_TEXTO = Object.freeze({ type: 'string', minLength: 1, maxLength: 64, pattern: '\\S' });
/** Data pura `AAAA-MM-DD` (passada ou futura). O dia inexistente (ex.: 30/02) é recusado pelo formato `date`. */
const DATA = Object.freeze({ type: 'string', format: 'date', pattern: '^\\d{4}-\\d{2}-\\d{2}$' });
/** "Maior que zero e até o tamanho do pasto" é conferido no serviço, com a frase clara (422). */
const AREA_TRABALHADA = Object.freeze({ type: 'number' });
const OBSERVACAO = Object.freeze({ type: ['string', 'null'], maxLength: 2000 });

const ID = Object.freeze({
  type: 'object',
  required: ['id'],
  additionalProperties: false,
  properties: { id: { type: 'string', minLength: 1, maxLength: 64 } },
});

const LISTAR_SCHEMA = {
  querystring: {
    type: 'object',
    additionalProperties: false,
    properties: { empresa_id: { type: 'string', minLength: 1, maxLength: 64 } },
  },
};

/** D-PROD-874: a mesma lista em páginas; os filtros valem para a fazenda inteira. */
const PAGINA_SCHEMA = {
  querystring: {
    type: 'object',
    required: ['empresa_id'],
    additionalProperties: false,
    properties: {
      empresa_id: ID_TEXTO,
      situacao: { type: 'string', enum: ['ABERTO', 'CONCLUIDO', 'CANCELADO', SITUACAO_TODAS] },
      modelo: ID_TEXTO,
      setor: ID_TEXTO,
      atraso: { type: 'string', enum: [FILTRO_TODOS, FILTRO_SO_ATRASADOS] },
      q: { type: 'string', maxLength: 200 },
      ordem: { type: 'string', enum: [ORDEM_DA_GRADE, ORDEM_DA_LISTA] },
      limit: { type: 'integer', minimum: 1, maximum: LIMITE_DA_PAGINA_MAXIMO },
      cursor: { type: 'string', minLength: 1, maxLength: 2000 },
    },
  },
};

/**
 * A dose por ha do produto previsto: TEXTO decimal (nunca número do JSON). "Maior que zero, até 4 casas" é conferido no
 * serviço, com a frase que diz a etapa (422).
 */
const DOSE_POR_HA = Object.freeze({ type: 'string', maxLength: 32 });

/**
 * A unidade da dose (opcional): a de estoque ou a sigla de uma conversão ativa com uso em saída, como no lançamento.
 * Sem ela, a de sempre (a gravada ou a de estoque). Conferida no serviço.
 */
const UNIDADE_PREVISTA = Object.freeze({ type: 'string', minLength: 1, maxLength: 16 });

/** Produto previsto no criar: a etapa é a ordem dela no modelo (1, 2, 3…). Vale para todas as áreas escolhidas. */
const PRODUTO_PREVISTO_DO_CRIAR = Object.freeze({
  type: 'object',
  required: ['etapa', 'produto_id', 'dose_por_ha'],
  additionalProperties: false,
  properties: { etapa: { type: 'integer', minimum: 1, maximum: 1000 }, produto_id: ID_TEXTO, dose_por_ha: DOSE_POR_HA, unidade: UNIDADE_PREVISTA },
});

/** Produto previsto na troca da lista de uma etapa. O teto de 20 por etapa é conferido no serviço (422). */
const PRODUTO_PREVISTO = Object.freeze({
  type: 'object',
  required: ['produto_id', 'dose_por_ha'],
  additionalProperties: false,
  properties: { produto_id: ID_TEXTO, dose_por_ha: DOSE_POR_HA, unidade: UNIDADE_PREVISTA },
});

const CRIAR_SCHEMA = {
  body: {
    type: 'object',
    required: ['modelo_processo_id', 'area_ids', 'data_inicio'],
    additionalProperties: false,
    properties: {
      modelo_processo_id: ID_TEXTO,
      area_ids: { type: 'array', minItems: 1, maxItems: 500, items: ID_TEXTO },
      data_inicio: DATA,
      area_trabalhada_ha: AREA_TRABALHADA,
      observacao: OBSERVACAO,
      produtos: { type: 'array', maxItems: 1000, items: PRODUTO_PREVISTO_DO_CRIAR },
    },
  },
};

/** Só estes três campos mudam num processo aberto. */
const ATUALIZAR_SCHEMA = {
  params: ID,
  body: {
    type: 'object',
    minProperties: 1,
    additionalProperties: false,
    properties: { data_inicio: DATA, area_trabalhada_ha: AREA_TRABALHADA, observacao: OBSERVACAO },
  },
};

/** O motivo vazio é recusado no serviço, com a frase clara (422). */
const CANCELAR_SCHEMA = {
  params: ID,
  body: {
    type: 'object',
    required: ['motivo'],
    additionalProperties: false,
    properties: { motivo: { type: ['string', 'null'], maxLength: 2000 } },
  },
};

const EXCLUIR_SCHEMA = { params: ID };

// ---------------------------------------------------------------------------
// ATIVIDADES-D — apontamentos e etapas.
// ---------------------------------------------------------------------------

/** Data pura do apontamento. "Não futura" e "não antes do início" são conferidos no serviço, com a frase clara (422). */
const DATA_APONTAMENTO = DATA;
/**
 * "Maior que zero" e o teto em ha são conferidos no serviço, com a frase clara (422). D-PROD-531 (área opcional): pode
 * faltar ou vir `null` (não informada; conta como 0 ha feitos). Na edição, `null` apaga a gravada.
 */
const QUANTIDADE = Object.freeze({ type: ['number', 'null'] });

const ID_ETAPA = Object.freeze({
  type: 'object',
  required: ['id', 'etapaId'],
  additionalProperties: false,
  properties: { id: { type: 'string', minLength: 1, maxLength: 64 }, etapaId: { type: 'string', minLength: 1, maxLength: 64 } },
});

const ID_APONTAMENTO = Object.freeze({
  type: 'object',
  required: ['id', 'apontamentoId'],
  additionalProperties: false,
  properties: { id: { type: 'string', minLength: 1, maxLength: 64 }, apontamentoId: { type: 'string', minLength: 1, maxLength: 64 } },
});

/**
 * ATIVIDADES-E1 — produto gasto: cada linha é uma saída do estoque. A quantidade é TEXTO decimal (até 4 casas), como na
 * saída manual; o teto de 20 linhas e "maior que zero" são conferidos no serviço, com a frase clara (422).
 */
const PRODUTO_GASTO = Object.freeze({
  type: 'object',
  required: ['produto_id', 'local_estoque_id'],
  // D-PROD-531: `unidade` + `quantidade` (como sempre) OU `unidade_lancamento` + `quantidade_lancamento` (a regra dos
  // outros lançamentos, D-PROD-310); neste formato a `quantidade`, se vier, é a conta na unidade de estoque (o servidor confere).
  anyOf: [{ required: ['unidade', 'quantidade'] }, { required: ['unidade_lancamento', 'quantidade_lancamento'] }],
  additionalProperties: false,
  properties: {
    produto_id: ID_TEXTO,
    local_estoque_id: ID_TEXTO,
    unidade: { type: 'string', minLength: 1, maxLength: 8 },
    quantidade: { type: 'string', pattern: PADRAO_DECIMAL.source },
    unidade_lancamento: { type: ['string', 'null'], minLength: 1, maxLength: 64 },
    quantidade_lancamento: { anyOf: [{ type: 'string', pattern: PADRAO_DECIMAL.source }, { type: 'null' }] },
    // D-PROD-531: os lotes escolhidos (D-PROD-282), na unidade de estoque; sem a lista, FEFO.
    lotes: LOTES_ESCOLHIDOS,
  },
});
const PRODUTOS = Object.freeze({ type: 'array', maxItems: 50, items: PRODUTO_GASTO });
const OPERATION_ID = Object.freeze({ type: 'string', pattern: PADRAO_OPERATION_ID.source });

/** Máquinas do serviço — um id opcional (nulo ou vazio = não informado) e o nome que a tela mostrou (o gravado é o do cadastro). */
const TEXTO_ID_OPCIONAL = Object.freeze({ type: ['string', 'null'], maxLength: 64 });
const NOME_OPCIONAL = Object.freeze({ type: ['string', 'null'], maxLength: 255 });
/** Máquinas do serviço — o operador (Funcionário) do lançamento, nos corpos de lançar e editar. */
const OPERADOR_DO_LANCAMENTO = Object.freeze({ operador_id: TEXTO_ID_OPCIONAL, operador_nome: NOME_OPCIONAL });

/**
 * ATIVIDADES-E2 — a máquina do lançamento: a leitura FINAL (texto decimal); a inicial vem da série do medidor quando
 * não é digitada. D-PROD-560: a final é opcional (sem ela, a máquina vai sem horas e a inicial é ignorada) e a inicial
 * pode ser digitada mesmo com leitura anterior (não abaixo dela). O teto de 10 linhas e as regras ficam no serviço (422).
 */
const MAQUINA_USADA = Object.freeze({
  type: 'object',
  required: ['bem_id'],
  additionalProperties: false,
  properties: {
    bem_id: ID_TEXTO,
    implemento_bem_id: { type: ['string', 'null'], minLength: 1, maxLength: 64 },
    leitura_final: { type: ['string', 'null'], pattern: PADRAO_DECIMAL.source },
    leitura_inicial: { type: ['string', 'null'], pattern: PADRAO_DECIMAL.source },
    confirmar_salto: { type: 'boolean' },
    // Máquinas do serviço (opcionais): quem operou, o serviço que a máquina fez e a área feita por ela. Os nomes
    // gravados são os do cadastro; a área (texto decimal ≥ 0) é conferida no serviço (422).
    operador_id: TEXTO_ID_OPCIONAL,
    operador_nome: NOME_OPCIONAL,
    servico_tipo_id: TEXTO_ID_OPCIONAL,
    servico_nome: NOME_OPCIONAL,
    area_feita: { type: ['string', 'null'], maxLength: 32 },
  },
});
const MAQUINAS = Object.freeze({ type: 'array', maxItems: 50, items: MAQUINA_USADA });

/** ATIVIDADES-E2 — a mão de obra: horas ou diárias, quantidade em texto decimal. */
const MAO_DE_OBRA_LINHA = Object.freeze({
  type: 'object',
  required: ['parceiro_id', 'unidade', 'quantidade'],
  additionalProperties: false,
  properties: {
    parceiro_id: ID_TEXTO,
    unidade: { type: 'string', enum: ['HORA', 'DIARIA'] },
    quantidade: { type: 'string', pattern: PADRAO_DECIMAL.source },
  },
});
const MAO_DE_OBRA = Object.freeze({ type: 'array', maxItems: 50, items: MAO_DE_OBRA_LINHA });

/** Os decimais em texto de cada lista do corpo. */
const DECIMAIS_DAS_LISTAS = Object.freeze({
  produtos: ['quantidade', 'quantidade_lancamento'],
  maquinas: ['leitura_final', 'leitura_inicial', 'area_feita'],
  mao_de_obra: ['quantidade'],
});

/** Decimal só como TEXTO (nunca número do JSON, já corrompido pelo float), como na saída manual. @param {any} request */
const recusarQuantidadeNumero = async (request) => {
  const corpo = request.body && typeof request.body === 'object' ? request.body : {};
  for (const [lista, campos] of Object.entries(DECIMAIS_DAS_LISTAS)) {
    for (const item of Array.isArray(corpo[lista]) ? corpo[lista] : []) {
      if (!item || typeof item !== 'object') continue;
      for (const campo of campos) {
        if (item[campo] !== undefined && item[campo] !== null && typeof item[campo] !== 'string') {
          const frase =
            lista === 'produtos'
              ? 'quantidade do produto'
              : lista === 'maquinas'
                ? campo === 'area_feita'
                  ? 'a área feita pela máquina'
                  : 'a leitura da máquina'
                : 'a quantidade da mão de obra';
          throw new AppError('REQUEST_VALIDATION_FAILED', `${frase} deve ser texto decimal (ex.: "80.5"), nunca número`, {
            details: { field: campo, reason: 'valor_deve_ser_texto', campo, lista },
          });
        }
      }
    }
  }
  // D-PROD-531: a quantidade de cada lote escolhido também é texto decimal (na unidade de estoque).
  for (const item of Array.isArray(corpo.produtos) ? corpo.produtos : []) {
    for (const l of item && typeof item === 'object' && Array.isArray(item.lotes) ? item.lotes : []) {
      if (l && typeof l === 'object' && l.quantidade !== undefined && l.quantidade !== null && typeof l.quantidade !== 'string') {
        throw new AppError('REQUEST_VALIDATION_FAILED', 'a quantidade do lote deve ser texto decimal (ex.: "12.5"), nunca número', {
          details: { field: 'quantidade', reason: 'valor_deve_ser_texto', campo: 'quantidade', lista: 'lotes' },
        });
      }
    }
  }
};

/** Sem situação, empresa nem usuário: o servidor decide (additionalProperties: false recusa com 400). */
const LANCAR_SCHEMA = {
  params: ID_ETAPA,
  body: {
    type: 'object',
    required: ['data'],
    additionalProperties: false,
    properties: {
      data: DATA_APONTAMENTO,
      quantidade: QUANTIDADE,
      concluiu_etapa: { type: 'boolean' },
      observacao: OBSERVACAO,
      produtos: PRODUTOS,
      maquinas: MAQUINAS,
      mao_de_obra: MAO_DE_OBRA,
      operation_id: OPERATION_ID,
      ...OPERADOR_DO_LANCAMENTO,
      ...CORPO_DOS_EXTRAS,
    },
  },
};

const EDITAR_APONTAMENTO_SCHEMA = {
  params: ID_APONTAMENTO,
  body: {
    type: 'object',
    minProperties: 1,
    additionalProperties: false,
    properties: {
      data: DATA_APONTAMENTO,
      quantidade: QUANTIDADE,
      concluiu_etapa: { type: 'boolean' },
      observacao: OBSERVACAO,
      produtos: PRODUTOS,
      maquinas: MAQUINAS,
      mao_de_obra: MAO_DE_OBRA,
      operation_id: OPERATION_ID,
      ...OPERADOR_DO_LANCAMENTO,
      ...CORPO_DOS_EXTRAS,
    },
  },
};

/** @param {string[]} obrigatorios */
const OPCOES_SCHEMA = (obrigatorios) => ({
  querystring: {
    type: 'object',
    required: obrigatorios,
    additionalProperties: false,
    properties: {
      empresa_id: ID_TEXTO,
      q: { type: 'string', maxLength: 120 },
      cursor: { type: 'string', minLength: 1, maxLength: 2200 },
      limit: { type: 'integer', minimum: 1, maximum: LIMITE_OPCOES_MAXIMO, default: LIMITE_OPCOES_PADRAO },
    },
  },
});

/** ATIVIDADES-E2 — a leitura inicial que o lançamento usaria para a máquina na data. */
const LEITURA_MAQUINA_SCHEMA = {
  params: { type: 'object', required: ['bemId'], additionalProperties: false, properties: { bemId: { type: 'string', minLength: 1, maxLength: 64 } } },
  // `apontamento_id`: ao editar, as máquinas desse lançamento ficam fora da conta (como na gravação).
  querystring: { type: 'object', required: ['data'], additionalProperties: false, properties: { data: DATA_APONTAMENTO, apontamento_id: ID_TEXTO } },
};

const EXCLUIR_APONTAMENTO_SCHEMA = { params: ID_APONTAMENTO };

/** O motivo vazio é recusado no serviço, com a frase clara (422). */
const PULAR_SCHEMA = {
  params: ID_ETAPA,
  body: {
    type: 'object',
    required: ['motivo'],
    additionalProperties: false,
    properties: { motivo: { type: ['string', 'null'], maxLength: 2000 } },
  },
};

const ETAPA_SEM_CORPO_SCHEMA = { params: ID_ETAPA };

/** Troca a lista inteira de produtos previstos da etapa (lista vazia tira todos). */
const PRODUTOS_PREVISTOS_SCHEMA = {
  params: ID_ETAPA,
  body: {
    type: 'object',
    required: ['produtos'],
    additionalProperties: false,
    // Um a mais que o teto: o serviço recusa com a frase que diz a etapa (422), não o schema (400).
    properties: { produtos: { type: 'array', maxItems: PRODUTOS_PREVISTOS_POR_ETAPA_MAX + 1, items: PRODUTO_PREVISTO } },
  },
};

/** A dose do produto previsto só como TEXTO decimal (o número do JSON já chega corrompido pelo float). @param {any} request */
const recusarDoseNumero = async (request) => {
  const corpo = request.body && typeof request.body === 'object' ? request.body : {};
  for (const item of Array.isArray(corpo.produtos) ? corpo.produtos : []) {
    if (item && typeof item === 'object' && item.dose_por_ha !== undefined && item.dose_por_ha !== null && typeof item.dose_por_ha !== 'string') {
      throw new AppError('REQUEST_VALIDATION_FAILED', 'a dose por ha do produto previsto deve ser texto decimal (ex.: "2.5"), nunca número', {
        details: { field: 'dose_por_ha', reason: 'valor_deve_ser_texto', campo: 'dose_por_ha', lista: 'produtos' },
      });
    }
  }
};

// ---------------------------------------------------------------------------
// ATIVIDADES-G1 — lançamento AVULSO (pasto + tipo, sem planejamento). Depende da migration 20261219100000_atividades_avulsa (D-PROD-531).
// ---------------------------------------------------------------------------

const AVULSO_LISTAR_SCHEMA = {
  querystring: {
    type: 'object',
    required: ['empresa_id'],
    additionalProperties: false,
    properties: {
      empresa_id: ID_TEXTO,
      area_id: ID_TEXTO,
      tipo_atividade_id: ID_TEXTO,
      de: DATA,
      ate: DATA,
      bem_id: ID_TEXTO,
      parceiro_id: ID_TEXTO,
      // D-PROD-560: só os com pasto ou só os sem áreas (centro de custo); sem o filtro, todos.
      onde: { type: 'string', enum: ['com_areas', 'sem_areas'] },
    },
  },
};

/** D-PROD-560: o pasto OU o centro de custo ("Sem áreas"), um dos dois (conferido no serviço, 422 `avulso_onde_invalido`). */
const ID_OU_NULO = Object.freeze({ anyOf: [ID_TEXTO, { type: 'null' }] });

const AVULSO_CRIAR_SCHEMA = {
  body: {
    type: 'object',
    required: ['empresa_id', 'tipo_atividade_id', 'data'],
    additionalProperties: false,
    properties: {
      empresa_id: ID_TEXTO,
      area_id: ID_OU_NULO,
      centro_custo_id: ID_OU_NULO,
      tipo_atividade_id: ID_TEXTO,
      data: DATA_APONTAMENTO,
      quantidade: QUANTIDADE,
      observacao: OBSERVACAO,
      produtos: PRODUTOS,
      maquinas: MAQUINAS,
      mao_de_obra: MAO_DE_OBRA,
      operation_id: OPERATION_ID,
      ...OPERADOR_DO_LANCAMENTO,
      ...CORPO_DOS_EXTRAS,
    },
  },
};

/**
 * D-PROD-560 — a mesma atividade em vários pastos de uma vez (um avulso por pasto, repartido pelo tamanho). Pasto
 * repetido e lote escolhido à mão são recusados no serviço (422).
 */
const AVULSO_LOTE_SCHEMA = {
  body: {
    type: 'object',
    required: ['empresa_id', 'area_ids', 'tipo_atividade_id', 'data', 'operation_id'],
    additionalProperties: false,
    properties: {
      empresa_id: ID_TEXTO,
      area_ids: { type: 'array', minItems: 2, maxItems: PASTOS_POR_LOTE_MAX, items: ID_TEXTO },
      tipo_atividade_id: ID_TEXTO,
      data: DATA_APONTAMENTO,
      quantidade: QUANTIDADE,
      observacao: OBSERVACAO,
      produtos: PRODUTOS,
      maquinas: MAQUINAS,
      mao_de_obra: MAO_DE_OBRA,
      operation_id: OPERATION_ID,
      ...OPERADOR_DO_LANCAMENTO,
      ...CORPO_DOS_EXTRAS,
    },
  },
};

const AVULSO_EDITAR_SCHEMA = {
  params: ID,
  body: {
    type: 'object',
    minProperties: 1,
    additionalProperties: false,
    properties: {
      data: DATA_APONTAMENTO,
      quantidade: QUANTIDADE,
      observacao: OBSERVACAO,
      produtos: PRODUTOS,
      maquinas: MAQUINAS,
      mao_de_obra: MAO_DE_OBRA,
      operation_id: OPERATION_ID,
      ...OPERADOR_DO_LANCAMENTO,
      ...CORPO_DOS_EXTRAS,
    },
  },
};

/** @param {unknown} valor @returns {any} */
const comoObjeto = (valor) => valor ?? {};

/** ATIVIDADES-F1 — os campos com valor em R$ nas respostas de processo. */
export const CAMPOS_DE_VALOR = Object.freeze(['custo', 'custo_unitario', 'valor_total']);

/**
 * ATIVIDADES-F1 — a mesma resposta sem nenhum campo de valor, em qualquer profundidade.
 * @param {unknown} valor @returns {any}
 */
export const semValores = (valor) => {
  if (Array.isArray(valor)) return valor.map(semValores);
  if (valor === null || typeof valor !== 'object' || valor instanceof Date) return valor;
  /** @type {Record<string, unknown>} */
  const saida = {};
  for (const [chave, v] of Object.entries(valor)) if (!CAMPOS_DE_VALOR.includes(chave)) saida[chave] = semValores(v);
  return saida;
};

/** @param {import('fastify').FastifyInstance} app */
export const registrarProcessoAreaRoutes = async (app) => {
  const guarda = GUARDAS.processoArea;

  // ATIVIDADES-F1 — os valores em R$ só saem para quem tem "ver custos" na tela Processos (ou é administrador).
  // Vale para toda resposta de processo (lista, criar, editar, lançar…); as opções do formulário não têm valor.
  app.addHook('preSerialization', async (request, reply, payload) => {
    if (reply.statusCode >= 400) return payload;
    const rota = request.routeOptions?.url ?? '';
    if (!rota.startsWith('/processos-area') || rota.startsWith('/processos-area/opcoes')) return payload;
    if (payload === null || typeof payload !== 'object') return payload;
    const aut = await carregarAutorizacao(request.contexto);
    // D-PROD-875: os campos criados entram depois do corte, que só conhece os valores do sistema; o recibo do reenvio não os guarda.
    return comCamposCriados(request.contexto, telaPermite(aut, TELAS.PROCESSOS_AREA, 'ver_custo') ? payload : semValores(payload));
  });

  // Leitura para qualquer usuário logado, como /modelos-processo.
  // ATIVIDADES-E1 — as opções do formulário (produtos ativos da fazenda, com as conversões; depósitos ativos). Leitura
  // para qualquer usuário logado, como a lista de processos: o modelo e o Lançar escolhem o produto sem a tela do estoque.
  app.get('/processos-area/opcoes/produtos', { onRequest: [app.autenticar], schema: OPCOES_SCHEMA(['empresa_id']) }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return opcoesProdutos(request.contexto, comoObjeto(request.query));
  });
  app.get('/processos-area/opcoes/locais', { onRequest: [app.autenticar], schema: OPCOES_SCHEMA([]) }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return opcoesLocais(request.contexto, comoObjeto(request.query));
  });

  // ATIVIDADES-E2 — máquinas, implementos e funcionários da fazenda, e a leitura inicial da máquina na data. Leitura
  // para qualquer usuário logado: o Lançar escolhe sem a tela do Patrimônio nem a de Parceiros.
  app.get('/processos-area/opcoes/maquinas', { onRequest: [app.autenticar], schema: OPCOES_SCHEMA(['empresa_id']) }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return opcoesMaquinas(request.contexto, comoObjeto(request.query));
  });
  app.get('/processos-area/opcoes/maquinas/:bemId/leitura', { onRequest: [app.autenticar], schema: LEITURA_MAQUINA_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { bemId } = /** @type {{bemId: string}} */ (request.params);
    return leituraDaMaquina(request.contexto, bemId, comoObjeto(request.query));
  });
  // D-PROD-560 — centros de custo ativos da fazenda, para o avulso "Sem áreas".
  app.get('/processos-area/opcoes/centros-custo', { onRequest: [app.autenticar], schema: OPCOES_SCHEMA(['empresa_id']) }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return opcoesCentrosCusto(request.contexto, comoObjeto(request.query));
  });
  app.get('/processos-area/opcoes/implementos', { onRequest: [app.autenticar], schema: OPCOES_SCHEMA(['empresa_id']) }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return opcoesImplementos(request.contexto, comoObjeto(request.query));
  });
  app.get('/processos-area/opcoes/funcionarios', { onRequest: [app.autenticar], schema: OPCOES_SCHEMA(['empresa_id']) }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return opcoesFuncionarios(request.contexto, comoObjeto(request.query));
  });

  app.get('/processos-area', { onRequest: [app.autenticar], schema: LISTAR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return listar(request.contexto, comoObjeto(request.query));
  });
  // D-PROD-874: a mesma leitura, em páginas (`GET /processos-area` fica igual, para os apps já instalados).
  app.get('/processos-area/pagina', { onRequest: [app.autenticar], schema: PAGINA_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return listarPagina(request.contexto, comoObjeto(request.query));
  });

  app.post('/processos-area', { onRequest: [app.autenticar], preValidation: [recusarDoseNumero], preHandler: [guarda.criar], schema: CRIAR_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const processos = await criar(request.contexto, comoObjeto(request.body));
    return reply.status(201).send(processos);
  });

  app.patch('/processos-area/:id', { onRequest: [app.autenticar], preHandler: [guarda.editar], schema: ATUALIZAR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return atualizar(request.contexto, id, comoObjeto(request.body));
  });

  app.post('/processos-area/:id/cancelar', { onRequest: [app.autenticar], preHandler: [guarda.editar], schema: CANCELAR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return cancelar(request.contexto, id, comoObjeto(request.body));
  });

  app.delete('/processos-area/:id', { onRequest: [app.autenticar], preHandler: [guarda.excluir], schema: EXCLUIR_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    await excluir(request.contexto, id);
    return reply.status(204).send();
  });

  // ATIVIDADES-G1 — lançamento avulso e leitura da lista (tela `pec-lancar-atividade`). Os valores em R$ saem pelo
  // mesmo corte de `/processos-area` ("ver custos" no Planejamento).
  app.get('/processos-area/avulsos', { onRequest: [app.autenticar], preHandler: [GUARDAS.lancarAtividade.ver], schema: AVULSO_LISTAR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return listarAvulsos(request.contexto, comoObjeto(request.query));
  });

  app.post('/processos-area/avulsos', { onRequest: [app.autenticar], preValidation: [recusarQuantidadeNumero], preHandler: [GUARDAS.lancarAtividade.criar], schema: AVULSO_CRIAR_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const apontamento = await lancarAvulso(request.contexto, comoObjeto(request.body));
    return reply.status(201).send(apontamento);
  });

  // D-PROD-560 — vários pastos de uma vez: as mesmas guardas do lançamento avulso simples.
  app.post('/processos-area/avulsos/lote', { onRequest: [app.autenticar], preValidation: [recusarQuantidadeNumero], preHandler: [GUARDAS.lancarAtividade.criar], schema: AVULSO_LOTE_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const resposta = await lancarAvulsoLote(request.contexto, comoObjeto(request.body));
    return reply.status(201).send(resposta);
  });

  app.patch('/processos-area/avulsos/:id', { onRequest: [app.autenticar], preValidation: [recusarQuantidadeNumero], preHandler: [GUARDAS.lancarAtividade.editar], schema: AVULSO_EDITAR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return editarAvulso(request.contexto, id, comoObjeto(request.body));
  });

  app.delete('/processos-area/avulsos/:id', { onRequest: [app.autenticar], preHandler: [GUARDAS.lancarAtividade.excluir], schema: EXCLUIR_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    await excluirAvulso(request.contexto, id);
    return reply.status(204).send();
  });

  // ATIVIDADES-D — Lançar a etapa.
  app.post(
    '/processos-area/:id/etapas/:etapaId/apontamentos',
    { onRequest: [app.autenticar], preValidation: [recusarQuantidadeNumero], preHandler: [guarda.criar], schema: LANCAR_SCHEMA },
    async (request, reply) => {
      exigirAuthContext(request.contexto.auth);
      const { id, etapaId } = /** @type {{id: string, etapaId: string}} */ (request.params);
      const processo = await lancar(request.contexto, id, etapaId, comoObjeto(request.body));
      return reply.status(201).send(processo);
    }
  );

  app.patch(
    '/processos-area/:id/apontamentos/:apontamentoId',
    { onRequest: [app.autenticar], preValidation: [recusarQuantidadeNumero], preHandler: [guarda.editar], schema: EDITAR_APONTAMENTO_SCHEMA },
    async (request) => {
      exigirAuthContext(request.contexto.auth);
      const { id, apontamentoId } = /** @type {{id: string, apontamentoId: string}} */ (request.params);
      return editarApontamento(request.contexto, id, apontamentoId, comoObjeto(request.body));
    }
  );

  app.delete(
    '/processos-area/:id/apontamentos/:apontamentoId',
    { onRequest: [app.autenticar], preHandler: [guarda.excluir], schema: EXCLUIR_APONTAMENTO_SCHEMA },
    async (request) => {
      exigirAuthContext(request.contexto.auth);
      const { id, apontamentoId } = /** @type {{id: string, apontamentoId: string}} */ (request.params);
      return excluirApontamento(request.contexto, id, apontamentoId);
    }
  );

  app.post(
    '/processos-area/:id/etapas/:etapaId/pular',
    { onRequest: [app.autenticar], preHandler: [guarda.editar], schema: PULAR_SCHEMA },
    async (request) => {
      exigirAuthContext(request.contexto.auth);
      const { id, etapaId } = /** @type {{id: string, etapaId: string}} */ (request.params);
      return pularEtapa(request.contexto, id, etapaId, comoObjeto(request.body));
    }
  );

  app.post(
    '/processos-area/:id/etapas/:etapaId/desfazer-pulo',
    { onRequest: [app.autenticar], preHandler: [guarda.editar], schema: ETAPA_SEM_CORPO_SCHEMA },
    async (request) => {
      exigirAuthContext(request.contexto.auth);
      const { id, etapaId } = /** @type {{id: string, etapaId: string}} */ (request.params);
      return desfazerPulo(request.contexto, id, etapaId);
    }
  );

  // Os produtos previstos da etapa do planejamento: troca a lista inteira (incluir, trocar a dose, tirar). Mesma guarda
  // de editar o processo.
  app.put(
    '/processos-area/:id/etapas/:etapaId/produtos',
    { onRequest: [app.autenticar], preValidation: [recusarDoseNumero], preHandler: [guarda.editar], schema: PRODUTOS_PREVISTOS_SCHEMA },
    async (request) => {
      exigirAuthContext(request.contexto.auth);
      const { id, etapaId } = /** @type {{id: string, etapaId: string}} */ (request.params);
      return trocarProdutosPrevistos(request.contexto, id, etapaId, comoObjeto(request.body));
    }
  );

  app.post(
    '/processos-area/:id/etapas/:etapaId/reabrir',
    { onRequest: [app.autenticar], preHandler: [guarda.editar], schema: ETAPA_SEM_CORPO_SCHEMA },
    async (request) => {
      exigirAuthContext(request.contexto.auth);
      const { id, etapaId } = /** @type {{id: string, etapaId: string}} */ (request.params);
      return reabrirEtapa(request.contexto, id, etapaId);
    }
  );

  // Máquinas do serviço: as máquinas num serviço em andamento, a conclusão do serviço e o diário de cada máquina. Aqui
  // dentro para valer o mesmo gancho que tira os campos de custo de quem não tem "ver custo".
  registrarMaquinasServicoRoutes(app);
  registrarDiarioMaquinaRoutes(app);
  registrarDiarioMaquinaCorrecaoRoutes(app); // D-PROD-644
};

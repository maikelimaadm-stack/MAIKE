/**
 * Rotas de Lote (P5.1, D-PROD-47).
 */

import { SCHEMA_ID_DO_APARELHO } from '../../shared/idempotency/idDoAparelho.js';
import { SCHEMA_VERSAO_ESPERADA } from '../../shared/sincronizacao/versaoDoRegistro.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { listar, criar, atualizar, excluir, buscarPorId, elegibilidadeExclusao, comoLotePublico, mudancas, ALVO_DOS_EXTRAS } from './loteService.js';
import { schemaMudancas, schemaConferencia, conferirExistentes } from '../../shared/sincronizacao/mudancasIncrementais.js';
import { elegibilidadeCorrecaoEntrada, corrigirEntradaLote, CAMPOS_ADMINISTRATIVOS_DA_ENTRADA } from './loteCorrecaoEntradaService.js';
import { CORPO_DOS_EXTRAS, comExtras } from '../../plataforma/porta/camposExtras.js';
import { autorizar, nomearGuarda, porTela, telaPermite, mapaPermite, TELAS } from '../../shared/auth/autorizacaoTela.js';
import { GUARDAS } from '../../shared/auth/guardasRotas.js';
import { comNomesNovos } from './nomesDaEntrada.js';

// Etapa 2 (pasto × categoria): os tipos da entrada de animais. Nascimento continua sendo manejo.
const MOTIVOS = ['Compra', 'Saldo inicial', 'Transferência', 'Ajuste', 'Inventário', 'Outros'];
const STATUS = ['Ativo', 'Inativo', 'Vendido', 'Abatido', 'Transferido'];
const SEXOS = ['Macho', 'Fêmea', 'Misto'];

/**
 * Etapa 3D: `tipo` e `area_destino_id` eram `motivo_entrada` e `area_entrada_id` — os nomes antigos continuam aceitos
 * (`aceitarNomesAntigos`, antes do schema).
 * Etapa 3C: `nome`, `quantidade_cabecas`, `categoria`, `categoria_manejo_*`, `sexo`, `peso_medio_kg`, `area_atual_id` e
 * `status` não existem mais no cabeçalho da entrada. Continuam ACEITOS no corpo só para não recusar o app antigo nem a
 * fila do aparelho: na criação sem `linhas`, as cabeças e a categoria formam a linha única e o resto é ignorado; no
 * PATCH, o saldo é recusado (409 REBANHO_LEDGER_SALDO_SOMENTE_POR_EVENTO) e o `nome` é ignorado.
 */
const CAMPOS_CRIACAO = Object.freeze({
  empresa_id: { type: 'string', minLength: 1, maxLength: 64, pattern: '\\S' },
  nome: { type: 'string', minLength: 1, maxLength: 255, pattern: '\\S' },
  identificador_nome: { type: ['string', 'null'], maxLength: 255 },
  identificador_sigla: { type: ['string', 'null'], maxLength: 32 },
  identificador_cor: { type: ['string', 'null'], maxLength: 32 },
  lote_operacional_id: { type: ['string', 'null'], maxLength: 64 },
  lote_operacional_nome: { type: ['string', 'null'], maxLength: 120 },
  quantidade_cabecas: { type: 'integer', minimum: 0, maximum: 2147483647 },
  categoria: { type: ['string', 'null'], maxLength: 128 },
  categoria_manejo_id: { type: ['string', 'null'], maxLength: 64 },
  categoria_manejo_nome: { type: ['string', 'null'], maxLength: 255 },
  sexo: { type: ['string', 'null'], enum: [...SEXOS, null] },
  peso_medio_kg: { type: ['number', 'null'], minimum: 0, maximum: 99999999.9999 },
  setor_id: { type: ['string', 'null'], maxLength: 64 },
  area_destino_id: { type: ['string', 'null'], maxLength: 64 },
  area_atual_id: { type: ['string', 'null'], maxLength: 64 },
  sistema_produtivo: { type: ['string', 'null'], maxLength: 128 },
  data_entrada: { type: ['string', 'null'], maxLength: 32 },
  tipo: { type: 'string', enum: MOTIVOS },
  origem: { type: ['string', 'null'], maxLength: 128 },
  fornecedor_id: { type: ['string', 'null'], maxLength: 64 },
  fornecedor_nome: { type: ['string', 'null'], maxLength: 255 },
  nota_fiscal: { type: ['string', 'null'], maxLength: 64 },
  chave_nfe: { type: ['string', 'null'], maxLength: 64 },
  numero_gta: { type: ['string', 'null'], maxLength: 64 },
  cidade_origem: { type: ['string', 'null'], maxLength: 128 },
  estado_origem: { type: ['string', 'null'], maxLength: 8 },
  valor_total_compra: { type: ['number', 'null'], minimum: 0, maximum: 99999999.9999 },
  valor_por_cabeca: { type: ['number', 'null'], minimum: 0, maximum: 99999999.9999 },
  valor_frete: { type: ['number', 'null'], minimum: 0, maximum: 99999999.9999 },
  // Etapa 2: a compra melhorada (pesos totais, forma e valor do preço, despesas, divisor da arroba)
  peso_origem_total_kg: { type: ['number', 'null'], minimum: 0, maximum: 99999999.9999 },
  peso_chegada_total_kg: { type: ['number', 'null'], minimum: 0, maximum: 99999999.9999 },
  preco_forma: { type: ['string', 'null'], enum: ['por_cabeca', 'por_arroba', 'por_kg', 'total', null] },
  preco_valor: { type: ['number', 'null'], minimum: 0, maximum: 99999999.9999 },
  valor_comissao: { type: ['number', 'null'], minimum: 0, maximum: 99999999.9999 },
  valor_outras_despesas: { type: ['number', 'null'], minimum: 0, maximum: 99999999.9999 },
  divisor_arroba: { type: ['number', 'null'], exclusiveMinimum: 0, maximum: 9999.99 },
  motivo_ajuste: { type: ['string', 'null'], maxLength: 255 },
  motivo_outros: { type: ['string', 'null'], maxLength: 255 },
  observacoes: { type: ['string', 'null'], maxLength: 2000 },
  status: { type: 'string', enum: STATUS },
  campos_personalizados: { type: 'object' },
  // D-PROD-196: saíram do cadastro. Aceitos no corpo só para não recusar um
  // cliente antigo ou um item da fila offline; o serviço os ignora.
  idade_media_meses: { type: ['integer', 'null'] },
  raca_predominante: { type: ['string', 'null'] },
});

/** Etapa 2: uma linha da entrada (uma categoria). O serviço confere de novo. */
const LINHA_DA_ENTRADA = {
  type: 'object',
  required: ['categoria', 'cabecas'],
  additionalProperties: false,
  properties: {
    categoria: { type: 'string', minLength: 1, maxLength: 128, pattern: '\\S' },
    sexo: { type: ['string', 'null'], enum: [...SEXOS, null] },
    categoria_manejo_id: { type: ['string', 'null'], maxLength: 64 },
    categoria_manejo_nome: { type: ['string', 'null'], maxLength: 255 },
    cabecas: { type: 'integer', minimum: 1, maximum: 2147483647 },
    peso_medio_kg: { type: ['number', 'null'], exclusiveMinimum: 0, maximum: 99999999.9999 },
    peso_origem_medio_kg: { type: ['number', 'null'], exclusiveMinimum: 0, maximum: 99999999.9999 },
    raca: { type: ['string', 'null'], maxLength: 128 },
    idade_media_meses: { type: ['integer', 'null'], minimum: 0, maximum: 1200 },
    sistema_produtivo: { type: ['string', 'null'], maxLength: 128 },
  },
};

/**
 * Etapa 2: pagamento da compra (opcional). Com a empresa no financeiro do MAIKE, vira a conta a pagar na Central
 * de Lançamentos, na transação da entrada; sem ela, a entrada só guarda o custo. O serviço confere de novo.
 */
const PAGAMENTO_DA_ENTRADA = {
  type: ['object', 'null'],
  required: ['forma'],
  additionalProperties: false,
  properties: {
    forma: { type: 'string', enum: ['a_vista', 'a_prazo'] },
    natureza_id: { type: ['string', 'null'], maxLength: 64 },
    centro_custo_id: { type: ['string', 'null'], maxLength: 64 },
    centro_resultado_id: { type: ['string', 'null'], maxLength: 64 },
    vencimentos: {
      type: 'array',
      minItems: 1,
      maxItems: 120,
      items: {
        type: 'object',
        required: ['data', 'valor'],
        additionalProperties: false,
        properties: {
          data: { type: 'string', minLength: 10, maxLength: 10 },
          valor: { type: 'number', exclusiveMinimum: 0, maximum: 99999999.99 },
        },
      },
    },
  },
};

const CAMPOS_ATUALIZACAO = Object.freeze(
  Object.fromEntries(
    Object.entries(CAMPOS_CRIACAO).filter(([campo]) => campo !== 'empresa_id' && campo !== 'area_destino_id')
  )
);

const CRIAR_SCHEMA = {
  body: {
    type: 'object',
    // Etapa 2: o nome deixou de ser exigido (vale o rótulo automático) e as cabeças podem vir pelas linhas por
    // categoria; o app antigo (nome + uma categoria nas colunas) continua aceito.
    required: ['empresa_id', 'tipo'],
    additionalProperties: false,
    // D-PROD-308: `id` opcional, gerado no aparelho (UUID); repetir a criação devolve o mesmo lote.
    properties: {
      ...CAMPOS_CRIACAO,
      id: SCHEMA_ID_DO_APARELHO,
      ...CORPO_DOS_EXTRAS,
      linhas: { type: 'array', minItems: 1, maxItems: 30, items: LINHA_DA_ENTRADA },
      pagamento: PAGAMENTO_DA_ENTRADA,
    },
  },
};

const ATUALIZAR_SCHEMA = {
  params: {
    type: 'object',
    required: ['id'],
    additionalProperties: false,
    properties: { id: { type: 'string', minLength: 1, maxLength: 64 } },
  },
  body: {
    type: 'object',
    minProperties: 1,
    additionalProperties: false,
    properties: {
      ...CAMPOS_ATUALIZACAO,
      ...CORPO_DOS_EXTRAS,
      // D-PROD-316: a versão do lote que a pessoa viu (o `updated_date`); diferente da atual → 409, nada gravado.
      versao_esperada: SCHEMA_VERSAO_ESPERADA,
      // R2A-R1 (D-PROD-99a): compare-and-swap dos campos de saldo/posição. Etapa 3C: aceito e ignorado (o saldo não
      // muda por PATCH; o corpo com saldo é recusado inteiro).
      estado_esperado: {
        type: 'object',
        additionalProperties: false,
        properties: {
          quantidade_cabecas: { type: ['integer', 'null'] },
          status: { type: ['string', 'null'], maxLength: 32 },
          area_atual_id: { type: ['string', 'null'], maxLength: 64 },
          categoria: { type: ['string', 'null'], maxLength: 128 },
        },
      },
    },
  },
};

const EXCLUIR_SCHEMA = {
  params: {
    type: 'object',
    required: ['id'],
    additionalProperties: false,
    properties: { id: { type: 'string', minLength: 1, maxLength: 64 } },
  },
};

/** R1 — correção atômica da entrada original (contrato fechado; o serviço revalida tudo). */
const CORRIGIR_ENTRADA_SCHEMA = {
  params: EXCLUIR_SCHEMA.params,
  body: {
    type: 'object',
    required: ['operation_id', 'motivo', 'estado_esperado', 'campos'],
    additionalProperties: false,
    properties: {
      operation_id: { type: 'string', minLength: 1, maxLength: 128 },
      motivo: { type: 'string', minLength: 1, maxLength: 500, pattern: '\\S' },
      ...CORPO_DOS_EXTRAS,
      estado_esperado: {
        type: 'object',
        required: ['updated_date'],
        additionalProperties: false,
        properties: { updated_date: { type: 'string', minLength: 1, maxLength: 40 } },
      },
      campos: {
        type: 'object',
        minProperties: 1,
        additionalProperties: false,
        properties: {
          quantidade: { type: 'integer', minimum: 1, maximum: 2147483647 },
          peso_entrada_kg: { type: ['number', 'null'], exclusiveMinimum: 0, maximum: 99999999.9999 },
          data_entrada: { type: 'string', minLength: 10, maxLength: 10 },
          categoria: { type: ['string', 'null'], maxLength: 128 },
          categoria_manejo_id: { type: ['string', 'null'], maxLength: 64 },
          sexo: { type: ['string', 'null'], enum: [...SEXOS, null] },
          setor_id: { type: ['string', 'null'], maxLength: 64 },
          area_destino_id: { type: ['string', 'null'], maxLength: 64 },
          // R1-R2: administrativos da entrada, mesmas regras da criação (mesma transação).
          ...Object.fromEntries(CAMPOS_ADMINISTRATIVOS_DA_ENTRADA.map((k) => [k, CAMPOS_CRIACAO[k]])),
        },
      },
    },
  },
};

/** Campos que o "Renomear Lote" do Mapa Geral envia (só exibição do cadastro). */
const CAMPOS_DE_RENOMEAR = Object.freeze(['nome', 'identificador_nome', 'identificador_sigla', 'identificador_cor']);

/**
 * PATCH do lote: "editar" no Cadastro de Lotes; OU só renomear (nome/identificação)
 * com "Renomear lote" concedido no Mapa Geral.
 */
const autorizarPatchLote = nomearGuarda(autorizar((req, aut) => {
  if (telaPermite(aut, TELAS.LOTES, 'editar')) return true;
  const chaves = Object.keys(/** @type {Record<string, unknown>} */ (req.body ?? {}));
  if (chaves.length && chaves.every((k) => CAMPOS_DE_RENOMEAR.includes(k)) && mapaPermite(aut, 'renomear_lotes')) return true;
  return { tela: TELAS.LOTES.tela, acao: 'editar' };
}), 'qualquer', [{ tela: TELAS.LOTES.tela, acao: 'editar' }, { mapa: 'renomear_lotes', somente_campos: [...CAMPOS_DE_RENOMEAR] }]);

/**
 * Etapa 3D (D-PROD-415), janela de compatibilidade: o corpo com os nomes antigos (`motivo_entrada`, `area_entrada_id`,
 * de app antigo ou de item que já estava na fila do aparelho) é trocado pelos nomes novos ANTES da validação do
 * schema, que só conhece os novos. Os dois nomes com valores diferentes: 400.
 * @param {import('fastify').FastifyRequest} request
 */
const aceitarNomesAntigos = async (request) => {
  request.body = comNomesNovos(request.body);
};

/** O mesmo, dentro de `campos` da correção da entrada. @param {import('fastify').FastifyRequest} request */
const aceitarNomesAntigosNaCorrecao = async (request) => {
  const corpo = /** @type {Record<string, unknown> | null} */ (request.body);
  if (corpo && typeof corpo === 'object' && corpo.campos && typeof corpo.campos === 'object') {
    request.body = { ...corpo, campos: comNomesNovos(corpo.campos, 'campos.') };
  }
};

/** @param {unknown} corpo @returns {Record<string, unknown>} */
const corpoValidado = (corpo) => /** @type {Record<string, unknown>} */ (corpo);

/**
 * D-PROD-878: a entrada com os campos criados no MAK Studio que a pessoa vê. Entram aqui, na rota: o recibo da correção é um
 * só para todos e nunca os guarda. @template T @param {any} request @param {T} resposta
 */
const comCampos = (request, resposta) => comExtras(request.contexto, ALVO_DOS_EXTRAS, resposta);

/** @param {import('fastify').FastifyInstance} app */
export const registrarLoteRoutes = async (app) => {
  app.get('/lotes', { onRequest: [app.autenticar] }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return comCampos(request, await listar(request.contexto));
  });

  // D-PROD-309: o que mudou desde a última sincronização (mesma permissão da listagem).
  app.get('/lotes/mudancas', { onRequest: [app.autenticar], schema: schemaMudancas() }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return comCampos(request, await mudancas(request.contexto, /** @type {any} */ (request.query ?? {})));
  });
  // D-PROD-557: dos ids que o aparelho guardou, quais não existem mais (saíram sem passar pelo histórico).
  app.post('/lotes/mudancas/conferir', { onRequest: [app.autenticar], schema: schemaConferencia() }, async (request) => {
    const auth = exigirAuthContext(request.contexto.auth);
    return conferirExistentes({ clienteId: auth.clienteId, modelo: 'entradaAnimais', ids: /** @type {any} */ (request.body ?? {}).ids });
  });

  // MAIKE-LOTES-R1: leitura por id (inclui excluído logicamente) e elegibilidade de exclusão.
  app.get('/lotes/:id', { onRequest: [app.autenticar], schema: EXCLUIR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return comCampos(request, await buscarPorId(request.contexto, id));
  });

  app.get('/lotes/:id/elegibilidade-exclusao', { onRequest: [app.autenticar], schema: EXCLUIR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return elegibilidadeExclusao(request.contexto, id);
  });

  // R1: elegibilidade (só leitura) e comando de correção da entrada original.
  app.get('/lotes/:id/elegibilidade-correcao-entrada', { onRequest: [app.autenticar], schema: EXCLUIR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return elegibilidadeCorrecaoEntrada(request.contexto, id);
  });

  app.post('/lotes/:id/correcao-entrada', { onRequest: [app.autenticar], preValidation: [aceitarNomesAntigosNaCorrecao], preHandler: [porTela(TELAS.LOTES, 'editar')], schema: CORRIGIR_ENTRADA_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    const r = /** @type {{ status: number, body: any }} */ (await corrigirEntradaLote(request.contexto, id, corpoValidado(request.body), comoLotePublico));
    return reply.status(r.status).send({ ...r.body, lote: await comCampos(request, r.body.lote) });
  });

  app.post('/lotes', { onRequest: [app.autenticar], preValidation: [aceitarNomesAntigos], preHandler: [GUARDAS.loteEntrada.criar], schema: CRIAR_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const lote = await criar(request.contexto, corpoValidado(request.body));
    return reply.status(201).send(await comCampos(request, lote));
  });

  app.patch('/lotes/:id', { onRequest: [app.autenticar], preValidation: [aceitarNomesAntigos], preHandler: [autorizarPatchLote], schema: ATUALIZAR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return comCampos(request, await atualizar(request.contexto, id, corpoValidado(request.body)));
  });

  app.delete('/lotes/:id', { onRequest: [app.autenticar], preHandler: [porTela(TELAS.LOTES, 'excluir')], schema: EXCLUIR_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    await excluir(request.contexto, id);
    return reply.status(204).send();
  });
};

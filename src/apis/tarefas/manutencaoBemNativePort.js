/**
 * D-PROD-644 — porta nativa da MANUTENÇÃO DO BEM (com as peças que saem do estoque) e do PLANO DE PREVENTIVA.
 *
 * - GET    /manutencoes-bem?empresa_id=…&bem_id=…            as manutenções em vigor do bem
 * - POST   /manutencoes-bem                                  lançar (idempotente por `operation_id`)
 * - PATCH  /manutencoes-bem/:id                              corrigir o próprio registro (com `itens`, exige `operation_id`)
 * - POST   /manutencoes-bem/:id/concluir                     concluir a manutenção aberta
 * - DELETE /manutencoes-bem/:id                              excluir (lógica: as peças voltam ao estoque por dentro)
 * - GET    /planos-manutencao-bem?empresa_id=…&bem_id=…      os planos do bem, com a situação (VENCIDO, PROXIMO, EM_DIA)
 * - POST   /planos-manutencao-bem                            criar o plano
 * - PATCH  /planos-manutencao-bem/:id                        alterar o plano
 * - DELETE /planos-manutencao-bem/:id                        desligar o plano (`ativo` false)
 *
 * D-PROD-691: lançar passa pelo motor de envio (sem internet, espera no aparelho); corrigir, concluir, excluir e os
 * planos, só com internet. Os corpos levam só o que o servidor aceita (`additionalProperties: false`) e os decimais
 * vão como TEXTO com ponto ("2.5"): número do JSON é recusado. Os valores em R$ só voltam para quem vê custos.
 */

import { nativeRequest } from '../_core/nativeHttpClient.js';
import { LIMITE_DE_CADASTROS_POR_LEITURA, registrarLeiturasDependentes } from '@/lib/offline/leiturasOffline';
import { registrarTipoDeEnvio } from '@/lib/offline/sincronizacao/motorDeSincronizacao';
import { gravarOuGuardar } from '@/lib/offline/sincronizacao/registrosDoAparelho';
import { TIPO_MANUTENCAO } from '@/lib/offline/sincronizacao/tiposDeEnvio';
import { eIdDoAparelho } from '@/lib/offline/idDoAparelho';
import { decimalDeEnvio } from './maquinasServicoNativePort.js';

const RESOURCE = 'ManutencaoDoBem';
const MANUTENCOES = '/manutencoes-bem';
const PLANOS = '/planos-manutencao-bem';

/** @param {string} operation */
const ctx = (operation) => ({ operation, resource: RESOURCE });

/** `?empresa_id=…&bem_id=…`. @param {unknown} empresaId @param {unknown} bemId */
const doBem = (empresaId, bemId) => `?${new URLSearchParams({ empresa_id: String(empresaId), bem_id: String(bemId) })}`;

/** Id em texto, ou `null` sem id. @param {unknown} valor @returns {string|null} */
const idOuNulo = (valor) => (valor === null || valor === undefined || valor === '' ? null : String(valor));

/** Texto aparado, ou `null` vazio. @param {unknown} valor @returns {string|null} */
const textoOuNulo = (valor) => (typeof valor === 'string' && valor.trim() ? valor.trim() : null);

/** Um `operation_id` novo para a manutenção (letras, números, `_.:-`, de 8 a 128). */
export const novoOperationIdDaManutencao = () => `manut-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/**
 * As peças que vão no corpo: produto, depósito, unidade e quantidade (texto com ponto). Linha sem produto, depósito ou
 * quantidade não vai.
 * @param {unknown} itens @returns {Array<{ produto_id: string, local_estoque_id: string, quantidade: string, unidade: string }>}
 */
export const itensDeEnvio = (itens) =>
  (Array.isArray(itens) ? itens : [])
    .filter((/** @type {any} */ i) => i?.produto_id && i?.local_estoque_id && decimalDeEnvio(i.quantidade))
    .map((/** @type {any} */ i) => ({
      produto_id: String(i.produto_id),
      local_estoque_id: String(i.local_estoque_id),
      quantidade: /** @type {string} */ (decimalDeEnvio(i.quantidade)),
      unidade: String(i.unidade || ''),
    }));

/**
 * Os campos da manutenção no formato do servidor (os que a correção também aceita).
 * @param {Record<string, any>} dados
 */
export const camposDaManutencao = (dados) => ({
  tipo: String(dados?.tipo ?? ''),
  descricao: String(dados?.descricao ?? '').trim(),
  data: String(dados?.data ?? ''),
  data_conclusao: dados?.data_conclusao ? String(dados.data_conclusao) : null,
  leitura: decimalDeEnvio(dados?.leitura),
  oficina_id: idOuNulo(dados?.oficina_id),
  responsavel_usuario_id: idOuNulo(dados?.responsavel_usuario_id),
  valor_mao_de_obra: decimalDeEnvio(dados?.valor_mao_de_obra),
  valor_terceiro: decimalDeEnvio(dados?.valor_terceiro),
  horas_parada: decimalDeEnvio(dados?.horas_parada),
  plano_id: idOuNulo(dados?.plano_id),
  observacao: textoOuNulo(dados?.observacao),
  itens: itensDeEnvio(dados?.itens),
});

/**
 * Corpo do POST da manutenção. `maquina_servico_id` quando a manutenção é lançada de dentro do serviço.
 * @param {Record<string, any>} dados
 */
export const corpoDaManutencao = (dados) => ({
  empresa_id: String(dados?.empresa_id ?? ''),
  bem_id: String(dados?.bem_id ?? ''),
  maquina_servico_id: idOuNulo(dados?.maquina_servico_id),
  operation_id: String(dados?.operation_id ?? ''),
  ...camposDaManutencao(dados),
});

/**
 * Corpo do PATCH da correção: SÓ os campos que mudaram entre o registro (no formato do formulário) e o formulário (o bem
 * e a máquina do serviço não mudam). Assim o que a pessoa não vê (os valores em R$ de quem não vê custos) nunca é
 * apagado. Sem mudança, `{}`.
 * @param {Record<string, any>} original @param {Record<string, any>} dados @returns {Record<string, any>}
 */
export const corpoDaCorrecaoDaManutencao = (original, dados) => {
  const antes = /** @type {Record<string, any>} */ (camposDaManutencao(original));
  const depois = /** @type {Record<string, any>} */ (camposDaManutencao(dados));
  /** @type {Record<string, any>} */
  const corpo = {};
  for (const [campo, valor] of Object.entries(depois)) if (JSON.stringify(antes[campo]) !== JSON.stringify(valor)) corpo[campo] = valor;
  return corpo;
};

/**
 * Corpo da conclusão: a data (obrigatória) e, quando vierem, a leitura, as horas paradas e a observação.
 * @param {Record<string, any>} dados
 */
export const corpoDaConclusaoDaManutencao = (dados) => {
  /** @type {Record<string, any>} */
  const corpo = { data_conclusao: String(dados?.data_conclusao ?? '') };
  const leitura = decimalDeEnvio(dados?.leitura);
  const horas = decimalDeEnvio(dados?.horas_parada);
  const obs = textoOuNulo(dados?.observacao);
  if (leitura !== null) corpo.leitura = leitura;
  if (horas !== null) corpo.horas_parada = horas;
  if (obs !== null) corpo.observacao = obs;
  return corpo;
};

/**
 * Os campos do plano: o nome, o intervalo pelo medidor (texto com ponto) e/ou em dias (inteiro), e a última vez feita.
 * @param {Record<string, any>} dados
 */
export const camposDoPlano = (dados) => {
  const dias = Number.parseInt(String(dados?.intervalo_dias ?? '').trim(), 10);
  return {
    nome: String(dados?.nome ?? '').trim(),
    intervalo_medidor: decimalDeEnvio(dados?.intervalo_medidor),
    intervalo_dias: Number.isInteger(dias) && dias > 0 ? dias : null,
    ultima_leitura: decimalDeEnvio(dados?.ultima_leitura),
    ultima_data: dados?.ultima_data ? String(dados.ultima_data) : null,
    observacao: textoOuNulo(dados?.observacao),
  };
};

/** @param {unknown} empresaId @param {unknown} bemId */
export const listarManutencoesDoBem = (empresaId, bemId) =>
  nativeRequest(`${MANUTENCOES}${doBem(empresaId, bemId)}`, { autenticado: true }, ctx('listarManutencoesDoBem'));

/** D-PROD-691 — a manutenção nova pelo motor (com peças, o servidor confere o saldo ao receber). Exportado para os testes. */
export const registrarEnvioDaManutencao = () =>
  registrarTipoDeEnvio({
    tipo: TIPO_MANUTENCAO,
    versao: 1,
    offline: true,
    independente: true,
    rotulo: (p) => ['Manutenção', p?.tela?.bem_nome, p?.corpo?.descricao].filter(Boolean).join(' · '),
    consultas: ['lancar-atividade'],
    // O que saiu do depósito: o mapa e o Estoque releem o saldo quando o registro sobe.
    atualiza: ['movimentacaoEstoque', 'estoqueLotes'],
    enviar: (p, { operationId }) => nativeRequest(MANUTENCOES, { method: 'POST', autenticado: true, body: { ...p.corpo, operation_id: operationId } }, ctx('lancarManutencaoDoBem')),
  });
registrarEnvioDaManutencao();

/** `dados.tela` (os nomes) fica só no aparelho. @param {Record<string, any>} dados */
export const lancarManutencaoDoBem = (dados) =>
  gravarOuGuardar(TIPO_MANUTENCAO, { corpo: corpoDaManutencao(dados), ...(dados?.tela ? { tela: dados.tela } : {}) }, { empresaId: dados?.empresa_id ?? null, operationId: dados?.operation_id });

/**
 * Corrige a manutenção: `campos` é o que mudou (`corpoDaCorrecaoDaManutencao`); o `operation_id` vai sempre (o servidor
 * o exige quando as peças mudam).
 * @param {string} id @param {Record<string, any>} campos @param {string} operationId
 */
export const corrigirManutencaoDoBem = (id, campos, operationId) =>
  nativeRequest(`${MANUTENCOES}/${encodeURIComponent(id)}`, { method: 'PATCH', autenticado: true, body: { ...campos, operation_id: operationId } }, ctx('corrigirManutencaoDoBem'));

/** @param {string} id @param {Record<string, any>} dados */
export const concluirManutencaoDoBem = (id, dados) =>
  nativeRequest(`${MANUTENCOES}/${encodeURIComponent(id)}/concluir`, { method: 'POST', autenticado: true, body: corpoDaConclusaoDaManutencao(dados) }, ctx('concluirManutencaoDoBem'));

/** @param {string} id */
export const excluirManutencaoDoBem = (id) => nativeRequest(`${MANUTENCOES}/${encodeURIComponent(id)}`, { method: 'DELETE', autenticado: true }, ctx('excluirManutencaoDoBem'));

/** @param {unknown} empresaId @param {unknown} bemId */
export const listarPlanosDoBem = (empresaId, bemId) => nativeRequest(`${PLANOS}${doBem(empresaId, bemId)}`, { autenticado: true }, ctx('listarPlanosDoBem'));

/** `dados.id`: o do aparelho, o mesmo em toda tentativa do formulário (repetir não cria outro plano). @param {Record<string, any>} dados */
export const criarPlanoDoBem = (dados) =>
  nativeRequest(PLANOS, { method: 'POST', autenticado: true, body: { ...(eIdDoAparelho(dados?.id) ? { id: dados.id } : {}), empresa_id: String(dados?.empresa_id ?? ''), bem_id: String(dados?.bem_id ?? ''), ...camposDoPlano(dados) } }, ctx('criarPlanoDoBem'));

/** @param {string} id @param {Record<string, any>} dados */
export const alterarPlanoDoBem = (id, dados) =>
  nativeRequest(`${PLANOS}/${encodeURIComponent(id)}`, { method: 'PATCH', autenticado: true, body: camposDoPlano(dados) }, ctx('alterarPlanoDoBem'));

/** @param {string} id */
export const excluirPlanoDoBem = (id) => nativeRequest(`${PLANOS}/${encodeURIComponent(id)}`, { method: 'DELETE', autenticado: true }, ctx('excluirPlanoDoBem'));

export const manutencaoBemPort = Object.freeze({
  listarManutencoesDoBem,
  lancarManutencaoDoBem,
  corrigirManutencaoDoBem,
  concluirManutencaoDoBem,
  excluirManutencaoDoBem,
  listarPlanosDoBem,
  criarPlanoDoBem,
  alterarPlanoDoBem,
  excluirPlanoDoBem,
});

// D-PROD-691: as manutenções e os planos de cada máquina que a tela de atividades oferece.
registrarLeiturasDependentes(async ({ empresaId, ler }) => {
  const r = await ler(`/processos-area/opcoes/maquinas?empresa_id=${encodeURIComponent(empresaId)}&limit=100`);
  const maquinas = /** @type {any[]} */ (Array.isArray(r) ? r : (r?.itens ?? r?.items ?? []));
  return maquinas.slice(0, LIMITE_DE_CADASTROS_POR_LEITURA).flatMap((m) => [`${MANUTENCOES}${doBem(empresaId, m.id)}`, `${PLANOS}${doBem(empresaId, m.id)}`]);
});

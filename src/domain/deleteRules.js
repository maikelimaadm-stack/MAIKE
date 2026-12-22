import { t } from "@/lib/i18n";
/**
 * Regras de bloqueio de exclusão (extraídas em P1.2).
 *
 * **Fonte única de verdade.** Antes, a tabela vivia dentro de
 * `src/lib/entityDeleteGuards.js`, acoplada ao acesso dinâmico `entities[nome]`
 * do SDK. O caminho novo do mapa não pode receber provider, e copiar a tabela criaria
 * duas versões que divergiriam em silêncio — exatamente o que a missão proíbe.
 *
 * Este módulo é **puro**: sem React, sem provider, sem `window`, sem storage.
 * Recebe registros já carregados e responde quem bloqueia.
 */


export const ENTITY_LABELS = {
  get Empresa() { return t("common.empresaMinusculo", "empresa"); },
  get Setor() { return t("common.setorMinusculo", "setor"); },
  get AreaPastagem() { return t("common.areaMinusculo", "área"); },
  get CategoriaManejo() { return t("common.categoriaDeManejoMinusculo", "categoria de manejo"); },
  get Produto() { return t("common.produtoMinusculo", "produto"); },
  get Lote() { return t("common.loteMinusculo", "lote"); },
  get UnidadeMedida() { return t("common.unidadeDeMedidaMinusculo", "unidade de medida"); },
  get Categoria() { return t("common.categoriaMinusculo", "categoria"); },
  get LocalEstoque() { return t("common.localDeEstoqueMinusculo", "local de estoque"); },
  get PontoSuplementacao() { return t("common.pontoDeSuplementacao", "ponto de suplementação"); },
  get Bebedouro() { return t("common.bebedouroMinusculo", "bebedouro"); },
  get GrupoAtividade() { return t("common.grupoDeAtividadesMinusculo", "grupo de atividades"); },
  get TipoTarefa() { return t("common.tipoDeTarefaMinusculo", "tipo de tarefa"); },
  get TipoAtividade() { return t("common.tipoDeAtividadeMinusculo", "tipo de atividade"); },
  get ModeloProcesso() { return t("common.modeloDeProcessoMinusculo", "modelo de processo"); },
  get ProcessoArea() { return t("common.processoMinusculo", "processo"); },
};

const EMPRESA_DEPENDENCIES = [
  { entity: "Setor", fields: ["empresa_id"], get label() { return t("common.setores", "setores"); } },
  { entity: "AreaPastagem", fields: ["empresa_id"], get label() { return t("common.areas", "áreas"); } },
  { entity: "Lote", fields: ["empresa_id"], get label() { return t("common.lotes", "lotes"); } },
  { entity: "MovimentacaoPecuaria", fields: ["empresa_id"], get label() { return t("common.movimentacoesPecuarias", "movimentações pecuárias"); } },
  { entity: "MovimentacaoMapa", fields: ["empresa_id"], get label() { return t("common.movimentacoesDoMapa", "movimentações do mapa"); } },
  { entity: "Produto", fields: ["empresa_id"], get label() { return t("common.produtos", "produtos"); } },
  { entity: "MovimentacaoEstoque", fields: ["empresa_id"], get label() { return t("common.movimentacoesDeEstoque", "movimentações de estoque"); } },
  { entity: "SuplementacaoEvento", fields: ["empresa_id"], get label() { return t("common.lancamentosDeSuplementacao", "lançamentos de suplementação"); } },
  { entity: "SuplementacaoLote", fields: ["empresa_id"], get label() { return t("common.lotesDeSuplementacao", "lotes de suplementação"); } },
  { entity: "PontoSuplementacao", fields: ["empresa_id"], get label() { return t("common.pontosDeSuplementacao", "pontos de suplementação"); } },
  { entity: "LancamentoTarefa", fields: ["empresa_id"], get label() { return t("common.lancamentosDeTarefas", "lançamentos de tarefas"); } },
  { entity: "HistoricoLancamentoTarefa", fields: ["empresa_id"], get label() { return t("common.historicosDeTarefas", "históricos de tarefas"); } },
  { entity: "ManejoTecnicoRebanho", fields: ["empresa_id"], get label() { return t("common.manejosTecnicos", "manejos técnicos"); } },
];

export const DELETE_RULES = {
  Empresa: EMPRESA_DEPENDENCIES,
  Setor: [
    { entity: "AreaPastagem", fields: ["setor_id"], valueMatches: [{ sourceField: "nome", targetFields: ["setor_nome"] }], get label() { return t("common.areas", "áreas"); } },
    { entity: "LancamentoTarefa", valueMatches: [{ sourceField: "nome", targetFields: ["setor_nome"] }], get label() { return t("common.lancamentosDeTarefas", "lançamentos de tarefas"); } },
    { entity: "MovimentacaoMapa", fields: ["setor_id", "setor_origem_id", "setor_destino_id"], valueMatches: [{ sourceField: "nome", targetFields: ["setor_nome", "setor_origem_nome", "setor_destino_nome", "transferencia_origem", "transferencia_destino"] }], get label() { return t("common.movimentacoesDoMapa", "movimentações do mapa"); } },
    { entity: "MovimentacaoPecuaria", fields: ["setor_id", "setor_origem_id", "setor_destino_id"], valueMatches: [{ sourceField: "nome", targetFields: ["setor_nome", "setor_origem_nome", "setor_destino_nome", "transferencia_origem", "transferencia_destino"] }], get label() { return t("common.movimentacoesPecuarias", "movimentações pecuárias"); } },
  ],
  AreaPastagem: [
    { entity: "Lote", fields: ["area_destino_id", "area_atual_id"], get label() { return t("common.lotes", "lotes"); } },
    { entity: "MovimentacaoMapa", fields: ["area_id", "area_origem_id", "area_destino_id"], get label() { return t("common.movimentacoesDoMapa", "movimentações do mapa"); } },
    { entity: "MovimentacaoPecuaria", fields: ["area_origem_id", "area_destino_id"], get label() { return t("common.movimentacoesPecuarias", "movimentações pecuárias"); } },
    { entity: "SuplementacaoEvento", fields: ["area_id"], arrayFields: ["area_ids"], get label() { return t("common.lancamentosDeSuplementacao", "lançamentos de suplementação"); } },
    { entity: "PontoSuplementacao", fields: ["area_vinculada_id"], arrayFields: ["area_vinculada_ids"], get label() { return t("common.pontosDeSuplementacao", "pontos de suplementação"); } },
    { entity: "LancamentoTarefa", fields: ["area_id"], get label() { return t("common.lancamentosDeTarefas", "lançamentos de tarefas"); } },
    { entity: "ManejoTecnicoRebanho", fields: ["area_id"], get label() { return t("common.manejosTecnicos", "manejos técnicos"); } },
    // Bebedouro aponta para o pasto pelo id principal e pela lista de áreas.
    { entity: "Bebedouro", fields: ["pasto_id"], arrayFields: ["area_vinculada_ids"], get label() { return t("common.bebedouros", "bebedouros"); } },
  ],
  // Categoria de manejo: o vínculo real é o id (`Lote.categoria_manejo_id` /
  // `categoria_manejo_entrada_id`); o nome cobre os registros que só guardaram o
  // texto. A categoria oficial DERIVADA (sexo + faixa) NÃO bloqueia: ela é
  // compartilhada por toda categoria da mesma faixa oficial e por lotes de
  // outras categorias, e travava qualquer exclusão (hotfix D-PROD-186).
  CategoriaManejo: [
    { entity: "Lote", fields: ["categoria_manejo_id", "categoria_manejo_entrada_id"], get label() { return t("common.lotes", "lotes"); } },
    { entity: "Lote", valueMatches: [{ sourceField: "nome", targetFields: ["categoria_manejo_nome", "categoria_manejo_entrada_nome", "categoria", "categoria_entrada"] }], get label() { return t("common.lotes", "lotes"); } },
    { entity: "MovimentacaoPecuaria", valueMatches: [{ sourceField: "nome", targetFields: ["categoria_animal", "categoria_nova", "transferencia_origem", "transferencia_destino"] }], get label() { return t("common.movimentacoesPecuarias", "movimentações pecuárias"); } },
    { entity: "ManejoTecnicoRebanho", valueMatches: [{ sourceField: "nome", targetFields: ["categoria"] }], get label() { return t("common.manejosTecnicos", "manejos técnicos"); } },
    { entity: "SuplementacaoLote", valueMatches: [{ sourceField: "nome", targetFields: ["categoria"] }], get label() { return t("common.lotesDeSuplementacao", "lotes de suplementação"); } },
  ],
  Produto: [
    { entity: "MovimentacaoEstoque", fields: ["produto_id"], get label() { return t("common.movimentacoesDeEstoque", "movimentações de estoque"); } },
    { entity: "SuplementacaoEvento", fields: ["produto_id"], get label() { return t("common.lancamentosDeSuplementacao", "lançamentos de suplementação"); } },
    { entity: "ManejoTecnicoRebanho", valueMatches: [{ sourceField: "nome_produto", targetFields: ["produto", "produto_utilizado"] }], get label() { return t("common.manejosTecnicos", "manejos técnicos"); } },
    { entity: "PontoSuplementacao", valueMatches: [{ sourceField: "nome_produto", targetFields: ["produto_padrao"] }], get label() { return t("common.pontosDeSuplementacao", "pontos de suplementação"); } },
  ],
  Lote: [
    { entity: "MovimentacaoMapa", fields: ["lote_id"], get label() { return t("common.movimentacoesDoMapa", "movimentações do mapa"); } },
    { entity: "SuplementacaoLote", fields: ["lote_id"], get label() { return t("common.lotesDeSuplementacao", "lotes de suplementação"); } },
    { entity: "MovimentacaoPecuaria", fields: ["lote_id"], get label() { return t("common.movimentacoesPecuarias", "movimentações pecuárias"); } },
    { entity: "ManejoTecnicoRebanho", fields: ["lote_id"], get label() { return t("common.manejosTecnicos", "manejos técnicos"); } },
  ],
  UnidadeMedida: [
    { entity: "Produto", valueMatches: [{ sourceField: "sigla", targetFields: ["unidade_medida"] }], get label() { return t("common.produtos", "produtos"); } },
    { entity: "MovimentacaoEstoque", valueMatches: [{ sourceField: "sigla", targetFields: ["unidade_medida"] }], get label() { return t("common.movimentacoesDeEstoque", "movimentações de estoque"); } },
    { entity: "ManejoTecnicoRebanho", valueMatches: [{ sourceField: "sigla", targetFields: ["unidade"] }], get label() { return t("common.manejosTecnicos", "manejos técnicos"); } },
  ],
  Categoria: [
    { entity: "Produto", valueMatches: [{ sourceField: "nome", targetFields: ["categoria"] }], get label() { return t("common.produtos", "produtos"); } },
  ],
  LocalEstoque: [
    { entity: "Produto", valueMatches: [{ sourceField: "nome", targetFields: ["local_estoque"] }], get label() { return t("common.produtos", "produtos"); } },
    { entity: "MovimentacaoEstoque", valueMatches: [{ sourceField: "nome", targetFields: ["local_origem", "local_destino", "local_estoque_origem", "local_estoque_destino"] }], get label() { return t("common.movimentacoesDeEstoque", "movimentações de estoque"); } },
    { entity: "PontoSuplementacao", valueMatches: [{ sourceField: "nome", targetFields: ["local_estoque_nome"] }], get label() { return t("common.pontosDeSuplementacao", "pontos de suplementação"); } },
  ],
  // Espelho da trava do servidor (`pontoSuplementacaoService.excluir`), que é a
  // autoridade: a exclusão pelo mapa pergunta a elegibilidade ao servidor.
  PontoSuplementacao: [
    { entity: "LeituraCocho", fields: ["ponto_suplementacao_id"], get label() { return t("common.leiturasDeCocho", "leituras de cocho"); } },
    { entity: "SuplementacaoEvento", fields: ["ponto_suplementacao_id"], get label() { return t("common.lancamentosDeSuplementacao", "lançamentos de suplementação"); } },
    { entity: "LancamentoTarefa", fields: ["ponto_suplementacao_id"], get label() { return t("common.lancamentosDeTarefas", "lançamentos de tarefas"); } },
    { entity: "MovimentacaoEstoque", fields: ["ponto_suplementacao_id", "deposito_id"], get label() { return t("common.movimentacoesDeEstoque", "movimentações de estoque"); } },
  ],
  GrupoAtividade: [
    { entity: "TipoTarefa", fields: ["grupo_atividade_id"], get label() { return t("common.tiposDeTarefa", "tipos de tarefa"); } },
    { entity: "LancamentoTarefa", fields: ["grupo_atividade_id"], get label() { return t("common.lancamentosDeTarefas", "lançamentos de tarefas"); } },
    { entity: "TipoAtividade", fields: ["grupo_atividade_id"], get label() { return t("common.tiposDeAtividade", "tipos de atividade"); } },
  ],
  TipoTarefa: [
    { entity: "LancamentoTarefa", fields: ["tipo_tarefa_id"], get label() { return t("common.lancamentosDeTarefas", "lançamentos de tarefas"); } },
  ],
  // ATIVIDADES-A: o tipo de tarefa que "gera atividade" segura o tipo de atividade (o servidor também barra).
  TipoAtividade: [
    { entity: "TipoTarefa", fields: ["tipo_atividade_id"], get label() { return t("common.tiposDeTarefa", "tipos de tarefa"); } },
  ],
};

const normalizeValue = (value) => (value === null || value === undefined ? '' : String(value).trim().toLowerCase());

const fieldMatchesValue = (recordValue, expectedValue) => {
  if (Array.isArray(recordValue)) {
    return recordValue.some((item) => normalizeValue(item) === expectedValue);
  }
  return normalizeValue(recordValue) === expectedValue;
};

/** O registro referencia `id` segundo esta regra? */
export const hasMatchingReference = (record, id, rule, currentRecord) => {
  const matchesField = (rule.fields || []).some((field) => record?.[field] === id);
  const matchesArray = (rule.arrayFields || []).some(
    (field) => Array.isArray(record?.[field]) && record[field].includes(id)
  );
  const matchesValue = (rule.valueMatches || []).some(({ sourceField, targetFields }) => {
    const sourceValue = normalizeValue(currentRecord?.[sourceField]);
    if (!sourceValue) return false;
    return (targetFields || []).some((field) => fieldMatchesValue(record?.[field], sourceValue));
  });
  return matchesField || matchesArray || matchesValue;
};

/** Entidades que uma exclusão precisa consultar. */
export const dependenciesOf = (entityName) => DELETE_RULES[entityName] || [];

/**
 * Avalia o bloqueio a partir de registros **já carregados**.
 *
 * @param {object} p
 * @param {string} p.entityName
 * @param {string} p.id
 * @param {object|null} p.currentRecord registro que se quer excluir
 * @param {Record<string, Array<object>>} p.recordsByEntity registros por entidade dependente
 * @returns {{blocked: boolean, label?: string, linkedCount?: number, message?: string}}
 */
export const evaluateDeleteBlock = ({ entityName, id, currentRecord, recordsByEntity }) => {
  const rules = dependenciesOf(entityName);
  if (!rules.length) return { blocked: false };

  const empresaId = currentRecord?.empresa_id;

  for (const rule of rules) {
    const registros = recordsByEntity?.[rule.entity] || [];
    const linkedCount = registros.filter((record) => {
      if (entityName !== 'Empresa' && empresaId && record?.empresa_id && record.empresa_id !== empresaId) return false;
      return hasMatchingReference(record, id, rule, currentRecord);
    }).length;

    if (linkedCount > 0) {
      const entityLabel = ENTITY_LABELS[entityName] || t("common.registroMinusculo", "registro");
      const registroTexto = linkedCount === 1 ? t("common.n1RegistroVinculado", "1 registro vinculado") : t("common.registrosVinculados", "{{linkedCount}} registros vinculados", { linkedCount });
      return {
        blocked: true,
        label: rule.label,
        linkedCount,
        message: t("common.naoEPossivelExcluirEstePorqueExistem", "Não é possível excluir este {{entityLabel}} porque existem {{registroTexto}} em {{label}}.", { entityLabel, registroTexto, label: rule.label }),
      };
    }
  }

  return { blocked: false };
};

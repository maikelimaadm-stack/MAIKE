/**
 * Service do módulo Empresa (P1.1, D-PROD-18, EMPRESA-NUM-01).
 *
 * Duplicidade de nome é autoridade do backend — POST/PATCH não dependem de GET prévio.
 */

import {
  createEmpresa as createEmpresaApi,
  updateEmpresa as updateEmpresaApi,
  deleteEmpresa as deleteEmpresaApi,
  listEmpresas as listEmpresasApi,
  configurarFusoHorarioEmpresa as configurarFusoHorarioEmpresaApi,
  configurarVisualizacaoRebanhoEmpresa as configurarVisualizacaoRebanhoEmpresaApi,
} from '@/apis/empresa';
import { t } from '@/lib/i18n';

/**
 * Lista empresas na ordem padrão do módulo.
 * @returns {Promise<Array<object>>}
 */
export const listEmpresas = () => listEmpresasApi();

/**
 * Cria uma empresa (conflito de nome vem do backend).
 * @param {object} dados
 * @returns {Promise<object>}
 */
export const createEmpresa = (dados) => createEmpresaApi(dados);

/**
 * Atualiza uma empresa.
 * @param {string} id
 * @param {object} dados
 * @returns {Promise<object>}
 */
export const updateEmpresa = (id, dados) => updateEmpresaApi(id, dados);

/**
 * D-PROD-124: configura o fuso horário da fazenda (administrador; auditado).
 * @param {string} id
 * @param {{fuso_horario: string, motivo?: string}} dados
 * @returns {Promise<object>}
 */
export const configurarFusoHorarioEmpresa = (id, dados) => configurarFusoHorarioEmpresaApi(id, dados);

/**
 * MAIKE-REBANHO-LOTES-01: configura a apresentação visual do rebanho no mapa da fazenda (administrador; auditado).
 * @param {string} id
 * @param {{visualizacao_rebanho: string}} dados
 * @returns {Promise<object>}
 */
export const configurarVisualizacaoRebanhoEmpresa = (id, dados) => configurarVisualizacaoRebanhoEmpresaApi(id, dados);

/**
 * Exclui uma empresa.
 * @param {string} id
 */
export const deleteEmpresa = (id) => deleteEmpresaApi(id);

/** Rótulos dos vínculos que o servidor conta (`details.vinculos[].entidade`). */
const ROTULO_VINCULO = Object.freeze({
  get Setor() { return t("common.setores", "setores"); },
  get AreaPastagem() { return t("common.areas", "áreas"); },
  get Lote() { return t("common.lotes", "lotes"); },
  get LoteOperacional() { return t("settings.lotesOperacionais", "lotes operacionais"); },
  get PosicaoRebanho() { return t("settings.posicoesDoRebanho", "posições do rebanho"); },
  get EventoRebanho() { return t("settings.movimentosDoRebanho", "movimentos do rebanho"); },
  get Produto() { return t("common.produtos", "produtos"); },
  get PontoSuplementacao() { return t("settings.cochosDepositos", "cochos/depósitos"); },
  get PontoReferencia() { return t("settings.pontosDoMapa", "pontos do mapa"); },
  get LinhaGeografica() { return t("settings.linhasDoMapa", "linhas do mapa"); },
  get Bebedouro() { return t("common.bebedouros", "bebedouros"); },
  get LancamentoTarefa() { return t("settings.tarefas", "tarefas"); },
  get MovimentacaoEstoque() { return t("common.movimentacoesDeEstoque", "movimentações de estoque"); },
  get MovimentacaoMapa() { return t("common.movimentacoesDoMapa", "movimentações do mapa"); },
  get CategoriaManejo() { return t("settings.categoriasDeManejo", "categorias de manejo"); },
  get Fornecedor() { return t("settings.fornecedores", "fornecedores"); },
  get Marca() { return t("settings.marcas", "marcas"); },
  // D-PROD-188 — model CadEstacao (tabela CADESTACOES).
  get CadEstacao() { return t("settings.estacoes", "estações"); },
  // D-PROD-189 — model CadCurvaGanho (tabela CADCURVAGANHO).
  get CadCurvaGanho() { return t("settings.curvasDeGanho", "curvas de ganho"); },
  // D-PROD-203 — Formulações de suplemento (tabelas CADFORMULACAO, CADFORMULACAOINGREDIENTE e CADFORMULACAOREGRA).
  get Formulacao() { return t("settings.formulacoes", "formulações"); },
  get FormulacaoIngrediente() { return t("settings.ingredientesDeFormulacoes", "ingredientes de formulações"); },
  get FormulacaoRegraCategoria() { return t("settings.regrasDeFormulacoes", "regras de formulações"); },
  // D-PROD-215 — Cadastro de Culturas (tabela CADCULTURAS).
  get Cultura() { return t("settings.culturas", "culturas"); },
  // D-PROD-207 — cadastro da Fatia 4 do Lançamento de Atividades (o funcionário é papel do parceiro, D-PROD-208).
  get Servico() { return t("settings.servicos", "serviços"); },
});

/**
 * D-PROD-137 (EMP-01): o servidor recusa (409 `EMPRESA_COM_VINCULOS`) a exclusão
 * de empresa com registros e diz quantos, por cadastro. Frase para a tela; null
 * quando o erro é outro.
 * @param {unknown} erro
 * @returns {string|null}
 */
export const descreverVinculosEmpresa = (erro) => {
  const e = /** @type {{ code?: string, details?: { vinculos?: Array<{ entidade?: string, total?: number }> } }} */ (erro);
  if (e?.code !== 'EMPRESA_COM_VINCULOS') return null;
  const vinculos = Array.isArray(e.details?.vinculos) ? e.details.vinculos : [];
  const partes = vinculos
    .filter((v) => v && typeof v.entidade === 'string' && Number(v.total) > 0)
    .map((v) => `${ROTULO_VINCULO[v.entidade] ?? t("settings.outrosRegistros", "outros registros")} (${Number(v.total)})`);
  return partes.length
    ? t("settings.naoEPossivelExcluirAEmpresaEla", "Não é possível excluir a empresa: ela tem registros vinculados — {{partes}}. Nada foi apagado.", { partes: partes.join(', ') })
    : null;
};

/**
 * Exclusão em lote — resultado honesto por id (sem contagem falsa).
 * @param {string[]} ids
 * @returns {Promise<{ excluidos: string[], bloqueados: { id: string, erro: unknown }[] }>}
 */
export const excluirEmpresas = async (ids) => {
  const excluidos = [];
  const bloqueados = [];
  for (const id of Array.isArray(ids) ? ids : []) {
    try {
      await deleteEmpresaApi(id);
      excluidos.push(id);
    } catch (erro) {
      bloqueados.push({ id, erro });
    }
  }
  return { excluidos, bloqueados };
};

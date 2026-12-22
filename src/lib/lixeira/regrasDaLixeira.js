/** D-PROD-730 — o que a tela da lixeira mostra: nome do tipo, dia, prazo e o porquê de não voltar. */

import { t } from "@/lib/i18n";
import { dataHoraNaTela, dataPorExtenso } from "@/lib/regional/formato";

/** Com este tanto de dias ou menos, o prazo aparece em destaque. */
export const DIAS_DE_ATENCAO = 3;

/** O servidor manda o nome em português; aqui ele sai no idioma da pessoa. @type {Record<string, () => string>} */
const NOME_DO_TIPO = {
  Empresa: () => t("settings.lixeiraFazenda", "Fazenda"),
  Produto: () => t("settings.lixeiraProduto", "Produto"),
  ProdutoReposicaoLocal: () => t("settings.lixeiraPontoDeReposicao", "Ponto de reposição"),
  Categoria: () => t("settings.lixeiraCategoriaDeProduto", "Categoria de produto"),
  Marca: () => t("settings.lixeiraMarca", "Marca"),
  UnidadeMedida: () => t("settings.lixeiraUnidadeDeMedida", "Unidade de medida"),
  LocalEstoque: () => t("settings.lixeiraDeposito", "Depósito"),
  Fornecedor: () => t("settings.lixeiraParceiro", "Parceiro"),
  GrupoAtividade: () => t("settings.lixeiraGrupoDeAtividade", "Grupo de atividade"),
  TipoTarefa: () => t("settings.lixeiraTipoDeTarefa", "Tipo de tarefa"),
  TipoAtividade: () => t("settings.lixeiraTipoDeAtividade", "Tipo de atividade"),
  ModeloProcesso: () => t("settings.lixeiraModeloDePlanejamento", "Modelo de planejamento"),
  CategoriaManejo: () => t("settings.lixeiraCategoriaDeManejo", "Categoria de manejo"),
  CadEstacao: () => t("settings.lixeiraEstacao", "Estação"),
  Cultura: () => t("settings.lixeiraCultura", "Cultura"),
  CadCurvaGanho: () => t("settings.lixeiraCurvaDeGanho", "Curva de ganho"),
  Formulacao: () => t("settings.lixeiraFormulacao", "Formulação"),
  TipoPatrimonial: () => t("settings.lixeiraTipoDeBem", "Tipo de bem"),
  BemPatrimonial: () => t("settings.lixeiraBem", "Bem"),
  DocumentoConhecimento: () => t("settings.lixeiraDocumentoDoMakIa", "Documento do MAK IA"),
  Automacao: () => t("settings.lixeiraAutomacao", "Automação"),
  PontoReferencia: () => t("settings.lixeiraPontoDoMapa", "Ponto do mapa"),
  PontoSuplementacao: () => t("settings.lixeiraCochoOuDepositoDoMapa", "Cocho ou depósito do mapa"),
  Bebedouro: () => t("settings.lixeiraBebedouro", "Bebedouro"),
  BebedouroHistorico: () => t("settings.lixeiraRegistroDoBebedouro", "Registro do bebedouro"),
  LeituraCocho: () => t("settings.lixeiraLeituraDeCocho", "Leitura de cocho"),
  MedicaoForragem: () => t("settings.lixeiraMedicaoDeForragem", "Medição de forragem"),
  LancamentoTarefa: () => t("settings.lixeiraTarefa", "Tarefa"),
  HistoricoLancamentoTarefa: () => t("settings.lixeiraRegistroDaTarefa", "Registro da tarefa"),
  AnexoTarefa: () => t("settings.lixeiraAnexoDeTarefa", "Anexo de tarefa"),
  ProcessoArea: () => t("settings.lixeiraPlanejamento", "Planejamento"),
  RegistroAnexo: () => t("settings.lixeiraAnexoDoLote", "Anexo do lote"),
  RegistroAnexoGeral: () => t("settings.lixeiraAnexo", "Anexo"),
  EntradaEstoque: () => t("settings.lixeiraEntradaDeEstoque", "Entrada de estoque"),
  SaidaEstoque: () => t("settings.lixeiraSaidaDeEstoque", "Saída de estoque"),
  AjusteEstoque: () => t("settings.lixeiraAjusteDeEstoque", "Ajuste de estoque"),
  OperacaoFinanceira: () => t("settings.lixeiraLancamentoFinanceiro", "Lançamento financeiro"),
  OperacaoFinanceiraRascunho: () => t("settings.lixeiraRascunhoDeLancamentoFinanceiro", "Rascunho de lançamento financeiro"),
  ApontamentoAtividade: () => t("settings.lixeiraAtividade", "Atividade"),
  ApontamentoEtapa: () => t("settings.lixeiraAtividadeDoPlanejamento", "Atividade do planejamento"),
  DiarioMaquina: () => t("settings.lixeiraDiarioDeMaquina", "Diário de máquina"),
  ManutencaoBem: () => t("settings.lixeiraManutencao", "Manutenção"),
  PlanoManutencaoBem: () => t("settings.lixeiraPlanoDeManutencao", "Plano de manutenção"),
  MovimentacaoMapa: () => t("settings.lixeiraMovimentacaoDoRebanho", "Movimentação do rebanho"),
  Lote: () => t("settings.lixeiraEntradaDeAnimais", "Entrada de animais"),
  AplicacaoMedicamento: () => t("settings.lixeiraAplicacaoDeMedicamento", "Aplicação de medicamento"),
  EventoSanitario: () => t("settings.lixeiraEventoSanitario", "Evento sanitário"),
  ManejoTecnicoRebanho: () => t("settings.lixeiraManejoTecnico", "Manejo técnico"),
  BebedouroAlerta: () => t("settings.lixeiraAlertaDoBebedouro", "Alerta do bebedouro"),
  BebedouroSanidade: () => t("settings.lixeiraLimpezaDoBebedouro", "Limpeza do bebedouro"),
};

/** @param {string} tipo @param {string} [doServidor] usado no tipo que esta versão ainda não conhece */
export const nomeDoTipo = (tipo, doServidor) => NOME_DO_TIPO[tipo]?.() ?? doServidor ?? tipo;

/** @param {{ tipo: string, porque_nao_volta?: string|null }} item */
export const porqueNaoVolta = (item) => {
  if (item.tipo === "AjusteEstoque") return t("settings.lixeiraContagemNaoVolta", "A contagem de estoque vale para o dia em que foi feita. Faça uma nova contagem.");
  return item.porque_nao_volta || t("errors.esteRegistroNaoPodeSerRestaurado", "Este registro não pode ser restaurado.");
};

/** O porquê em uma frase curta, para a linha do celular. @param {{ tipo: string, porque_nao_volta?: string|null }} item */
export const avisoNaLinha = (item) => (item.tipo === "AjusteEstoque" ? t("settings.lixeiraFacaNovaContagem", "Faça uma nova contagem.") : porqueNaoVolta(item));

/** @param {string|null|undefined} iso */
export const diaEHora = (iso) => (iso ? dataHoraNaTela(new Date(iso), { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(",", "") : "");

/** @param {number|null|undefined} dias */
export const textoDosDias = (dias) => (dias == null ? "" : t("settings.lixeiraDias", { one: "{{count}} dia", other: "{{count}} dias" }, { count: dias }));

/** @param {number|null|undefined} dias */
export const textoDoPrazo = (dias) => (dias == null ? "" : t("settings.lixeiraMaisDias", { one: "mais {{count}} dia", other: "mais {{count}} dias" }, { count: dias }));

/** O dia no relógio do aparelho ("2026-11-16"). @param {Date} d */
const chaveDoDia = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/** @param {string} a @param {string} b */
export const mesmoDia = (a, b) => chaveDoDia(new Date(a)) === chaveDoDia(new Date(b));

/** "Hoje", "Ontem", "12 de novembro" (com o ano, se for outro). @param {string} iso @param {Date} [agora] */
export const tituloDoDia = (iso, agora = new Date()) => {
  const d = new Date(iso);
  if (chaveDoDia(d) === chaveDoDia(agora)) return t("common.hoje", "Hoje");
  if (chaveDoDia(d) === chaveDoDia(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - 1))) return t("common.ontem", "Ontem");
  return dataPorExtenso(d, { day: "numeric", month: "long", ...(d.getFullYear() === agora.getFullYear() ? {} : { year: "numeric" }) });
};

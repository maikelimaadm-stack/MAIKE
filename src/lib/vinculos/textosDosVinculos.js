/**
 * D-PROD-771 — o que a janela Vínculos escreve: a frase do topo, o nome de cada grupo, as quatro partes de cada linha e
 * a tela que abre o registro. Só texto e destino; a regra do que prende é toda do servidor (D-PROD-770).
 */
import { rotuloDoMovimento } from '@/lib/estoqueConsultaRegras';
import { diaNaTela, dinheiroNaTela, formatoAtual, moedaDaEmpresa, numeroNaTela } from '@/lib/regional/formato';
import { mostrarGravado } from '@/lib/i18n/gravados';
import { t } from '@/lib/i18n';

/** @typedef {import('@/services/vinculosService').VinculosDoRegistro} Vinculos */

/** Cultura e fazenda mudam de gênero no espanhol ("el cultivo"): o catálogo diz qual é. */
const FEMININO = () => t("common.vincGeneroFeminino", "feminino");

/** entidade → como a frase chama o registro; `f`: feminino; `inativa`: a tela dele tem o "inativo". */
const NOMES = Object.freeze(/** @type {Record<string, { nome: string, f?: boolean, inativa?: boolean }>} */ ({
  Produto: { get nome() { return t("common.vincProduto", "produto"); }, inativa: true },
  LocalEstoque: { get nome() { return t("common.vincLocalDeEstoque", "local de estoque"); }, inativa: true },
  Categoria: { get nome() { return t("common.vincCategoria", "categoria"); }, f: true, inativa: true },
  Marca: { get nome() { return t("common.vincMarca", "marca"); }, f: true, inativa: true },
  UnidadeMedida: { get nome() { return t("common.vincUnidadeDeMedida", "unidade de medida"); }, f: true, inativa: true },
  GrupoAtividade: { get nome() { return t("common.vincGrupo", "grupo"); }, inativa: true },
  TipoTarefa: { get nome() { return t("common.vincTipoDeTarefa", "tipo de tarefa"); }, inativa: true },
  TipoAtividade: { get nome() { return t("common.vincTipoDeAtividade", "tipo de atividade"); }, inativa: true },
  ModeloProcesso: { get nome() { return t("common.vincModelo", "modelo"); }, inativa: true },
  CategoriaManejo: { get nome() { return t("common.vincCategoria", "categoria"); }, f: true, inativa: true },
  Cultura: { get nome() { return t("common.vincCultura", "cultura"); }, get f() { return t("common.vincCulturaGenero", "feminino") === FEMININO(); }, inativa: true },
  CadCurvaGanho: { get nome() { return t("common.vincCurvaDeGanho", "curva de ganho"); }, f: true, inativa: true },
  Formulacao: { get nome() { return t("common.vincFormulacao", "formulação"); }, f: true, inativa: true },
  TipoPatrimonial: { get nome() { return t("common.vincTipoDeBem", "tipo de bem"); }, inativa: true },
  BemPatrimonial: { get nome() { return t("common.vincBem", "bem"); }, inativa: true },
  Fornecedor: { get nome() { return t("common.vincParceiro", "parceiro"); }, inativa: true },
  CentroCusto: { get nome() { return t("common.vincCentroDeCusto", "centro de custo"); }, inativa: true },
  CentroResultado: { get nome() { return t("common.vincCentroDeResultado", "centro de resultado"); }, inativa: true },
  NaturezaFinanceira: { get nome() { return t("common.vincNatureza", "natureza"); }, f: true, inativa: true },
  Setor: { get nome() { return t("common.vincSetor", "setor"); }, inativa: true },
  Empresa: { get nome() { return t("common.vincFazenda", "fazenda"); }, get f() { return t("common.vincFazendaGenero", "feminino") === FEMININO(); } },
  AreaPastagem: { get nome() { return t("common.vincArea", "área"); }, f: true },
  PontoSuplementacao: { get nome() { return t("common.vincPonto", "ponto do mapa"); } },
  Bebedouro: { get nome() { return t("common.vincBebedouro", "bebedouro"); } },
  LancamentoTarefa: { get nome() { return t("common.vincTarefa", "tarefa"); }, f: true },
  ProcessoArea: { get nome() { return t("common.vincPlanejamento", "planejamento"); } },
}));
const nomeDe = (/** @type {string} */ entidade) => NOMES[entidade] ?? { nome: t("common.vincLancamento", "lançamento") };

/** O nome do grupo no idioma da tela (`chave` do servidor); chave nova aparece com o rótulo que veio. */
const GRUPOS = Object.freeze(/** @type {Record<string, string>} */ ({
  get movimentacoes_estoque() { return t("common.vincMovimentacoesDeEstoque", "Movimentações de estoque"); },
  get lotes_estoque() { return t("common.vincLotesDeEstoque", "Lotes de estoque"); },
  get notas() { return t("common.vincLotesDeEstoque", "Lotes de estoque"); },
  get movimentacoes() { return t("common.vincMovimentacoesDeEstoque", "Movimentações de estoque"); },
  get saldo_estoque() { return t("common.vincLotesComSaldo", "Lotes com saldo"); },
  get entradas_estoque() { return t("common.vincEntradasDeEstoque", "Entradas de estoque"); },
  get saidas_estoque() { return t("common.vincSaidasDeEstoque", "Saídas de estoque"); },
  get ajustes_estoque() { return t("common.vincAjustesDeEstoque", "Ajustes de estoque"); },
  get lancamentos_financeiros() { return t("common.vincLancamentosFinanceiros", "Lançamentos financeiros"); },
  get operacoes_financeiras() { return t("common.vincLancamentosFinanceiros", "Lançamentos financeiros"); },
  get tanques() { return t("common.vincBensComEsteProdutoNoTanque", "Bens com este produto no tanque"); },
  get bens() { return t("common.vincBens", "Bens"); },
  get abastecimentos() { return t("common.vincAbastecimentos", "Abastecimentos"); },
  get atividades() { return t("common.vincAtividades", "Atividades"); },
  get processos() { return t("common.vincAtividades", "Atividades"); },
  get diario_maquina() { return t("common.vincDiarioDeMaquina", "Diário de máquina"); },
  get manutencoes() { return t("common.vincManutencoes", "Manutenções"); },
  get planos_manutencao() { return t("common.vincPlanosDeManutencao", "Planos de manutenção"); },
  get planejamentos() { return t("common.vincPlanejamentos", "Planejamentos"); },
  get modelos_planejamento() { return t("common.vincModelosDePlanejamento", "Modelos de planejamento"); },
  get formulacoes() { return t("common.vincFormulacoes", "Formulações"); },
  get tarefas() { return t("common.vincTarefas", "Tarefas"); },
  get lancamentos_tarefa() { return t("common.vincTarefas", "Tarefas"); },
  get execucao_tarefa() { return t("common.vincAndamentoDaTarefa", "Andamento da tarefa"); },
  get deposito_do_mapa() { return t("common.vincDepositoDoMapa", "Depósito do mapa"); },
  get cochos_depositos() { return t("common.vincCochosEDepositosDoMapa", "Cochos e depósitos do mapa"); },
  get bebedouros() { return t("common.vincBebedouros", "Bebedouros"); },
  get bebedouro_historico() { return t("common.vincLimpezasEInspecoes", "Limpezas e inspeções"); },
  get historico() { return t("common.vincLimpezasEInspecoes", "Limpezas e inspeções"); },
  get bebedouro_sanidade() { return t("common.vincAvaliacoesDeSanidade", "Avaliações de sanidade"); },
  get sanidade() { return t("common.vincAvaliacoesDeSanidade", "Avaliações de sanidade"); },
  get leituras_cocho() { return t("common.vincLeiturasDeCocho", "Leituras de cocho"); },
  get suplementacoes() { return t("common.vincSuplementacoes", "Suplementações"); },
  get lancamentos_suplementacao() { return t("common.vincSuplementacoes", "Suplementações"); },
  get suplementacao_lotes() { return t("common.vincSuplementacaoPorLote", "Suplementação por lote"); },
  get medicoes_forragem() { return t("common.vincMedicoesDeForragem", "Medições de forragem"); },
  get animais_no_pasto() { return t("common.vincAnimaisNoPasto", "Animais no pasto"); },
  get entradas_animais() { return t("common.vincEntradasDeAnimais", "Entradas de animais"); },
  get lotes() { return t("common.vincEntradasDeAnimais", "Entradas de animais"); },
  get movimentacoes_rebanho() { return t("common.vincMovimentacoesDoRebanho", "Movimentações do rebanho"); },
  get movimentacoes_pecuarias() { return t("common.vincMovimentacoesPecuariasAntigas", "Movimentações pecuárias antigas"); },
  get manejos_tecnicos() { return t("common.vincManejosTecnicos", "Manejos técnicos"); },
  get areas() { return t("common.vincAreas", "Áreas"); },
  get produtos() { return t("common.vincProdutos", "Produtos"); },
  get subcategorias() { return t("common.vincSubcategorias", "Subcategorias"); },
  get tipos_tarefa() { return t("common.vincTiposDeTarefa", "Tipos de tarefa"); },
  get tipos_atividade() { return t("common.vincTiposDeAtividade", "Tipos de atividade"); },
  get categorias_manejo() { return t("common.vincCategoriasDeManejo", "Categorias de manejo"); },
  get centros_custo() { return t("common.vincCentrosDeCusto", "Centros de custo"); },
  get centros_resultado() { return t("common.vincCentrosDeResultado", "Centros de resultado"); },
  get subcentros() { return t("common.vincSubcentros", "Centros dentro deste"); },
  get naturezas_financeiras() { return t("common.vincNaturezasFinanceiras", "Naturezas financeiras"); },
  get subnaturezas() { return t("common.vincSubnaturezas", "Naturezas dentro desta"); },
  get setores() { return t("common.vincSetores", "Setores"); },
}));
/** @param {{ chave: string, rotulo?: string }} g */
export const nomeDoGrupo = (g) => (Object.hasOwn(GRUPOS, g.chave) ? GRUPOS[g.chave] : g.rotulo || g.chave);

/** Valores fechados do servidor → texto da tela. */
const VALORES = Object.freeze(/** @type {Record<string, string>} */ ({
  get RASCUNHO() { return t("finance.rascunho", "Rascunho"); },
  get CONFIRMADO() { return t("finance.confirmado", "Confirmado"); },
  get CONFIRMADA() { return t("inventory.confirmada", "Confirmada"); },
  get CANCELADO() { return t("finance.cancelado", "Cancelado"); },
  get EXCLUIDA() { return t("inventory.excluida", "Excluída"); },
  get ABERTO() { return t("activities.aberto", "Aberto"); },
  get ABERTA() { return t("common.vincAberta", "Aberta"); },
  get CONCLUIDO() { return t("common.concluido", "Concluído"); },
  get CONCLUIDA() { return t("activities.concluida", "Concluída"); },
  get ativo() { return ""; },
  get inativo() { return t("common.inativo", "Inativo"); },
  get PREVENTIVA() { return t("machinery.preventiva2", "Preventiva"); },
  get CORRETIVA() { return t("common.vincCorretiva", "Corretiva"); },
  get VAZIO() { return t("livestock.vazio2", "Vazio"); },
  get ADEQUADO() { return t("livestock.adequado", "Adequado"); },
  get CHEIO() { return t("livestock.cheio", "Cheio"); },
  get REGUA() { return t("common.vincMedicaoComRegua", "Medição com régua"); },
  get OLHO() { return t("common.vincMedicaoNoOlho", "Medição no olho"); },
  get "Transferência de Área"() { return t("livestock.transferenciaDeArea", "Transferência de Área"); },
  get Morte() { return t("livestock.morte", "Morte"); },
  get Nascimento() { return t("livestock.nascimento", "Nascimento"); },
  get Abate() { return t("maps.abate", "Abate"); },
  get "Mudança de Categoria"() { return t("livestock.mudancaDeCategoria", "Mudança de Categoria"); },
  get Pesagem() { return t("livestock.pesagem", "Pesagem"); },
  get "Junção de Lotes"() { return t("livestock.juncaoDeLotes", "Junção de Lotes"); },
  get Identificador() { return t("livestock.identificador", "Identificador"); },
  get dia() { return t("common.vincDiaDeTrabalho", "Dia de trabalho"); },
  get deslocamento() { return t("common.deslocamento", "Deslocamento"); },
  get troca_implemento() { return t("common.trocarImplemento", "Trocar implemento"); },
  get parada() { return t("common.paradaOuProblema", "Parada ou problema"); },
  get abastecimento() { return t("common.abastecimento", "Abastecimento"); },
  get manutencao() { return t("common.manutencao", "Manutenção"); },
  get insumos() { return t("common.insumos", "Insumos"); },
}));
const valorNaTela = (/** @type {unknown} */ v) => (typeof v !== "string" || !v ? "" : Object.hasOwn(VALORES, v) ? VALORES[v] : mostrarGravado(v));

const texto = (/** @type {unknown} */ v) => (typeof v === "string" ? v.trim() : v == null ? "" : String(v));
const juntar = (/** @type {unknown[]} */ ...partes) => partes.map(texto).filter(Boolean).join(" · ");
const comNumero = (/** @type {string} */ nome, /** @type {unknown} */ numero) => (texto(numero) ? t("common.vincNomeENumero", "{{nome}} nº {{numero}}", { nome, numero: texto(numero) }) : nome);
const dinheiro = (/** @type {any} */ item) => {
  const v = Number(item.valor);
  if (!Number.isFinite(v)) return "";
  // Só o número, como na imagem aprovada; em outra moeda, com o símbolo dela.
  if (item.moeda && item.moeda !== moedaDaEmpresa()) return dinheiroNaTela(v, { currency: item.moeda });
  const casas = formatoAtual().casas;
  return numeroNaTela(v, { minimumFractionDigits: casas, maximumFractionDigits: casas });
};
/** Como na imagem aprovada: sempre com as duas casas ("40,00 L"). */
const quantidade = (/** @type {any} */ item) => {
  const v = texto(item.quantidade) ? Number(item.quantidade) : Number.NaN;
  if (!Number.isFinite(v)) return "";
  const unidade = texto(item.unidade);
  return `${numeroNaTela(v, { minimumFractionDigits: 2, maximumFractionDigits: 4 })} ${unidade.toUpperCase() === "KG" ? "kg" : unidade}`.trim();
};
const cabecas = (/** @type {any} */ item) => (Number.isFinite(item.cabecas) ? t("common.vincCabecas", "{{n}} cab.", { n: item.cabecas }) : "");

const tituloFinanceiro = (/** @type {any} */ i) => {
  const venda = i.tipo === "RECEBER";
  if (i.tipo_detalhado === "SEM_PRODUTOS") return venda ? t("common.vincContaAReceber", "Conta a receber") : t("common.vincContaAPagar", "Conta a pagar");
  return venda ? t("inventory.venda", "Venda") : t("inventory.compra", "Compra");
};

/** O título de cada tipo que não é só o nome do registro. */
const TITULOS = Object.freeze(/** @type {Record<string, (i: any) => string>} */ ({
  MovimentacaoEstoque: (i) => comNumero(i.tipo === "Saída" ? t("inventory.saida", "Saída") : t("inventory.entrada", "Entrada"), i.numero),
  EstoqueLoteNota: (i) => (texto(i.numero) ? t("common.vincLoteN", "Lote {{numero}}", { numero: texto(i.numero) }) : texto(i.titulo)),
  EntradaEstoque: (i) => comNumero(t("inventory.entrada", "Entrada"), i.numero),
  SaidaEstoque: (i) => comNumero(t("inventory.saida", "Saída"), i.numero),
  AjusteEstoque: (i) => comNumero(t("common.vincAjuste", "Ajuste"), i.numero),
  OperacaoFinanceira: (i) => comNumero(tituloFinanceiro(i), i.numero),
  AbastecimentoBem: (i) => comNumero(t("common.abastecimento", "Abastecimento"), i.numero),
  EntradaAnimais: (i) => comNumero(t("inventory.entrada", "Entrada"), i.numero),
  DiarioMaquina: (i) => valorNaTela(i.tipo),
  LeituraCocho: (i) => valorNaTela(i.tipo),
  HistoricoLancamentoTarefa: (i) => valorNaTela(i.tipo),
  MovimentacaoMapa: (i) => valorNaTela(i.tipo) || texto(i.titulo),
  MovimentacaoPecuaria: (i) => valorNaTela(i.tipo) || texto(i.titulo),
  ManejoTecnicoRebanho: (i) => valorNaTela(i.tipo) || texto(i.titulo),
  BebedouroHistorico: (i) => valorNaTela(i.tipo) || texto(i.titulo),
}));
/** Quando o título não é o nome, o nome vai para a segunda linha. */
const NOME_EMBAIXO = new Set(["MovimentacaoEstoque", "OperacaoFinanceira", "AbastecimentoBem", "EntradaAnimais", "DiarioMaquina", "LeituraCocho", "MovimentacaoMapa", "MovimentacaoPecuaria", "ManejoTecnicoRebanho", "EstoqueLoteNota"]);

/** Os que juntam atividade e lugar no título ("Dessecação · Pasto sede"). */
const COM_LUGAR = new Set(["ProcessoArea", "ApontamentoAtividade"]);

/**
 * As quatro partes da linha: título e apoio à esquerda; valor e situação à direita (como na imagem aprovada).
 * @param {any} item @param {string} [entidade] de quem são os vínculos: o produto não repete o próprio nome
 * @returns {{ titulo: string, apoio: string, valor: string, lado: string }}
 */
export const linhaDoVinculo = (item, entidade = "") => {
  const tipo = item.tipo_registro;
  const feito = Object.hasOwn(TITULOS, tipo) ? TITULOS[tipo](item) : texto(item.titulo);
  const doProduto = entidade === "Produto" && (tipo === "MovimentacaoEstoque" || tipo === "EstoqueLoteNota");
  const nome = NOME_EMBAIXO.has(tipo) && !doProduto ? texto(item.titulo) : "";
  const detalhe = COM_LUGAR.has(tipo) ? "" : texto(item.detalhe) || (tipo === "MovimentacaoEstoque" ? rotuloDoMovimento(item) : "");
  const dia = item.data ? diaNaTela(item.data) : "";
  const situacao = item.excluido ? t("inventory.excluido", "Excluído") : valorNaTela(item.situacao);
  return {
    titulo: (COM_LUGAR.has(tipo) ? juntar(item.titulo, item.detalhe) : feito) || t("common.vincSemNome", "Sem nome"),
    apoio: juntar(
      dia && tipo === "ProcessoArea" ? t("common.vincPrevistoPara", "Previsto para {{data}}", { data: dia }) : dia,
      nome === feito ? "" : nome,
      detalhe === feito || detalhe === nome ? "" : detalhe,
    ),
    valor: dinheiro(item) || quantidade(item) || cabecas(item),
    // No movimento do estoque, embaixo da quantidade vai o depósito; a situação só quando foge do comum.
    lado: item.local && !item.excluido ? texto(item.local) : situacao,
  };
};

/** Os lançamentos que a pessoa conhece pelo número: "Entrada nº 15". */
const COM_NUMERO = Object.freeze(/** @type {Record<string, () => string>} */ ({
  EntradaEstoque: () => t("inventory.entrada", "Entrada"),
  SaidaEstoque: () => t("inventory.saida", "Saída"),
  AjusteEstoque: () => t("common.vincAjuste", "Ajuste"),
  OperacaoFinanceira: () => t("common.vincLancamentoTitulo", "Lançamento"),
  Lote: () => t("inventory.entrada", "Entrada"),
}));
/** O nome do registro no título da janela. @param {string} entidade @param {string | null | undefined} nome */
export const nomeNoTitulo = (entidade, nome) => (!texto(nome) ? "" : Object.hasOwn(COM_NUMERO, entidade) ? comNumero(COM_NUMERO[entidade](), nome) : mostrarGravado(texto(nome)));

/**
 * A frase do topo e a de apoio.
 * @param {Vinculos} v @returns {{ frase: string, apoio: string }}
 */
export const resumoDosVinculos = (v) => {
  const { nome, f = false, inativa = false } = nomeDe(v.entidade);
  const n = v.total_que_prende;
  if (v.so_inativa) {
    return {
      frase: v.total === 0
        ? (f ? t("common.vincNadaUsaEstaNome", "Nenhum registro usa esta {{nome}}.", { nome }) : t("common.vincNadaUsaEsteNome", "Nenhum registro usa este {{nome}}.", { nome }))
        : v.total === 1
          ? (f ? t("common.vinc1RegistroUsaEsta", "1 registro usa esta {{nome}}.", { nome }) : t("common.vinc1RegistroUsaEste", "1 registro usa este {{nome}}.", { nome }))
          : (f ? t("common.vincNRegistrosUsamEsta", "{{n}} registros usam esta {{nome}}.", { n: v.total, nome }) : t("common.vincNRegistrosUsamEste", "{{n}} registros usam este {{nome}}.", { n: v.total, nome })),
      apoio: t("common.vincEsteCadastroSoSeInativa", "Este cadastro não é excluído, só inativado."),
    };
  }
  if (v.pode_excluir) {
    return {
      frase: f ? t("common.vincNadaPrendeEsta", "Nada impede a exclusão desta {{nome}}.", { nome }) : t("common.vincNadaPrendeEste", "Nada impede a exclusão deste {{nome}}.", { nome }),
      apoio: "",
    };
  }
  if (!Object.hasOwn(NOMES, v.entidade)) {
    return { frase: t("common.vincEsteLancamentoNaoPodeSerExcluido", "Este lançamento não pode ser excluído agora."), apoio: v.motivos.map((m) => m.mensagem).filter(Boolean).map((m) => maiuscula(String(m))).join(" ") };
  }
  if (!n) return { frase: f ? t("common.vincEstaNaoPodeSerExcluida", "Esta {{nome}} não pode ser excluída agora.", { nome }) : t("common.vincEsteNaoPodeSerExcluido", "Este {{nome}} não pode ser excluído agora.", { nome }), apoio: v.motivos.map((m) => m.mensagem).filter(Boolean).join(" ") };
  return {
    frase: n === 1
      ? (f ? t("common.vinc1RegistroPrendeEsta", "1 registro usa esta {{nome}}, por isso ela não pode ser excluída.", { nome }) : t("common.vinc1RegistroPrendeEste", "1 registro usa este {{nome}}, por isso ele não pode ser excluído.", { nome }))
      : (f ? t("common.vincNRegistrosPrendemEsta", "{{n}} registros usam esta {{nome}}, por isso ela não pode ser excluída.", { n, nome }) : t("common.vincNRegistrosPrendemEste", "{{n}} registros usam este {{nome}}, por isso ele não pode ser excluído.", { n, nome })),
    apoio: !inativa ? "" : f ? t("common.vincDeixeInativa", "Se não usa mais, deixe a {{nome}} inativa. O histórico continua.", { nome }) : t("common.vincDeixeInativo", "Se não usa mais, deixe o {{nome}} inativo. O histórico continua.", { nome }),
  };
};
const maiuscula = (/** @type {string} */ s) => `${s.charAt(0).toUpperCase()}${s.slice(1)}${/[.!?]$/.test(s) ? "" : "."}`;

/** tipo de registro → a tela que o abre. Fora daqui, a linha só mostra. */
const TELAS = Object.freeze(/** @type {Record<string, string>} */ ({
  Produto: "Produtos", Categoria: "Categorias", TipoTarefa: "TiposTarefa", TipoAtividade: "TiposAtividade", ModeloProcesso: "ModelosProcesso", CategoriaManejo: "CategoriasManejo",
  Formulacao: "Formulacoes", CentroCusto: "CentrosCusto", CentroResultado: "CentrosResultado", NaturezaFinanceira: "NaturezasFinanceiras", Setor: "CadastroSetores",
  BemPatrimonial: "BensPatrimoniais", AbastecimentoBem: "Abastecimentos", ProcessoArea: "ProcessosArea", EntradaAnimais: "CadastroLotes", OperacaoFinanceira: "LancamentosFinanceiros",
  AreaPastagem: "MapaCadastro", PontoSuplementacao: "MapaCadastro", Bebedouro: "MapaCadastro",
  MovimentacaoEstoque: "Estoque", EntradaEstoque: "Estoque", SaidaEstoque: "Estoque", AjusteEstoque: "Estoque",
}));

/** Os que a tela acha pelo número, não pelo nome. */
const BUSCA_PELO_NUMERO = new Set(["OperacaoFinanceira", "AbastecimentoBem"]);

/**
 * Para onde a linha leva: a tela e o registro a abrir nela. `null` = só mostra (outra fazenda, ou sem tela própria).
 * @param {any} item @param {string | null | undefined} empresaId a fazenda selecionada
 * @returns {{ tela: string, aba?: string, tipo: string, id: string, busca: string | null, numero: string | null } | null}
 */
export const destinoDoVinculo = (item, empresaId) => {
  if (item.empresa_id && empresaId && String(item.empresa_id) !== String(empresaId)) return null;
  if (item.tipo_registro === "ApontamentoAtividade" && item.planejamento_id) return { tela: "ProcessosArea", tipo: "ProcessoArea", id: String(item.planejamento_id), busca: null, numero: null };
  const tela = Object.hasOwn(TELAS, item.tipo_registro) ? TELAS[item.tipo_registro] : null;
  if (!tela || !item.id) return null;
  const numero = texto(item.numero) || null;
  const aba = tela !== "MapaCadastro" ? undefined : item.tipo_registro === "AreaPastagem" ? "areas" : "pontos";
  return { tela, aba, tipo: item.tipo_registro, id: String(item.id), busca: BUSCA_PELO_NUMERO.has(item.tipo_registro) ? numero : texto(item.titulo) || null, numero };
};

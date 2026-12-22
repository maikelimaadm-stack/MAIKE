/**
 * D-PROD-712 — o valor gravado em português (situação, tipo, prioridade…) no idioma da tela.
 *
 *   mostrarGravado(tarefa.status)                    // "Pendente" → "Pending"
 *   mostrarGravado(tarefa.prioridade, "prioridade")  // a mesma palavra pede outra tradução neste assunto
 *
 * - Só para mostrar: o payload, o `value` da opção e as comparações usam sempre o valor gravado.
 * - Valor fora do mapa (nome livre do cliente, vazio, número) volta como veio.
 * - O gravado em maiúsculas ("COCHO", "MACHO") volta em maiúsculas.
 * - Em português devolve o próprio valor.
 * - Não use em campo que só guarda nome dado pela pessoa: um pasto chamado "Curral" não se traduz.
 */
import { t } from "./estado.js";

/**
 * Assuntos em que a palavra tem tradução própria. "categoria" é o contrário: só as oficiais do rebanho (e "Sem
 * categoria") se traduzem, porque o campo também guarda o nome que a pessoa deu ("ENGORDA").
 * @typedef {"prioridade" | "agua" | "bebedouro" | "categoria"} AssuntoGravado
 */

const GERAL = Object.freeze(/** @type {Record<string, string>} */ ({
  // ── Situação ──
  get "Pendente"() { return t("common.pendente", "Pendente"); },
  get "Em Andamento"() { return t("status.emAndamento", "Em Andamento"); },
  get "Pausada"() { return t("activities.pausada", "Pausada"); },
  get "Concluída"() { return t("activities.concluida", "Concluída"); },
  get "Cancelada"() { return t("activities.cancelada", "Cancelada"); },
  get "Concluído"() { return t("status.concluido", "Concluído"); },
  get "Cancelado"() { return t("activities.cancelado", "Cancelado"); },
  get "Emergencial"() { return t("status.emergencial", "Emergencial"); },
  get "Ativo"() { return t("common.ativo", "Ativo"); },
  get "Inativo"() { return t("common.inativo", "Inativo"); },
  get "Em manutenção"() { return t("machinery.emManutencao", "Em manutenção"); },
  get "Ativa"() { return t("inventory.ativa", "Ativa"); },
  get "Estornada"() { return t("finance.estornada", "Estornada"); },
  get "Confirmada"() { return t("inventory.confirmada", "Confirmada"); },
  get "Confirmado"() { return t("inventory.confirmado", "Confirmado"); },

  // ── Ocupação e aproveitamento da área ──
  get "Disponível"() { return t("inventory.disponivel2", "Disponível"); },
  get "Médio"() { return t("maps.medioOcupacao", "Médio"); },
  get "Alto"() { return t("maps.altoOcupacao", "Alto"); },
  get "Sobrepastoreado"() { return t("maps.sobrepastoreado", "Sobrepastoreado"); },
  get "Alta"() { return t("maps.altaAproveitamento", "Alta"); },
  get "Média"() { return t("maps.mediaAproveitamento", "Média"); },
  get "Baixa"() { return t("maps.baixaAproveitamento", "Baixa"); },

  // ── Uso, cultura e infraestrutura da área (o capim é nome de espécie: fica como é) ──
  get "Pastagem"() { return t("maps.pastagem", "Pastagem"); },
  get "Agricultura"() { return t("maps.agricultura", "Agricultura"); },
  get "Reserva"() { return t("maps.reservaDeArea", "Reserva"); },
  get "Infraestrutura"() { return t("maps.infraestrutura", "Infraestrutura"); },
  get "Milho"() { return t("maps.milho", "Milho"); },
  get "Soja"() { return t("maps.soja", "Soja"); },
  get "Sorgo"() { return t("maps.sorgo", "Sorgo"); },
  get "Arroz"() { return t("maps.arroz", "Arroz"); },
  get "Trigo"() { return t("maps.trigo", "Trigo"); },
  get "Cevada"() { return t("maps.cevada", "Cevada"); },
  get "Cana-de-açúcar"() { return t("maps.canaDeAcucar", "Cana-de-açúcar"); },
  get "Algodão"() { return t("maps.algodao", "Algodão"); },
  get "Feijão"() { return t("maps.feijao", "Feijão"); },
  get "Girassol"() { return t("maps.girassol", "Girassol"); },
  get "Aveia"() { return t("maps.aveia", "Aveia"); },
  get "Café"() { return t("maps.cafe", "Café"); },
  get "Eucalipto"() { return t("maps.eucalipto", "Eucalipto"); },
  get "Floresta"() { return t("maps.floresta", "Floresta"); },
  get "Curral"() { return t("maps.curral", "Curral"); },
  get "Oficina"() { return t("machinery.oficina", "Oficina"); },
  get "Casa"() { return t("maps.casa", "Casa"); },
  get "Barracão"() { return t("maps.barracao", "Barracão"); },
  get "Galpão"() { return t("maps.galpao", "Galpão"); },
  get "Depósito"() { return t("inventory.deposito", "Depósito"); },
  get "Embarcador"() { return t("maps.embarcador", "Embarcador"); },
  get "Brete"() { return t("maps.brete", "Brete"); },
  get "Outro"() { return t("livestock.outro", "Outro"); },
  get "Outros"() { return t("common.outros", "Outros"); },
  get "Outra"() { return t("inventory.outra", "Outra"); },

  // ── Ponto, área e linha do mapa (também as categorias sugeridas dos ícones) ──
  get "Cocho"() { return t("livestock.cocho", "Cocho"); },
  get "Bebedouro"() { return t("maps.bebedouro", "Bebedouro"); },
  get "DEPOSITO"() { return t("maps.categoriaDeposito", "DEPOSITO"); },
  get "Aguada"() { return t("maps.aguada", "Aguada"); },
  get "Balança"() { return t("maps.balanca", "Balança"); },
  get "Tronco"() { return t("maps.tronco", "Tronco"); },
  get "Armazém"() { return t("maps.armazem", "Armazém"); },
  get "Casa Sede"() { return t("maps.casaSede", "Casa Sede"); },
  get "Retiro"() { return t("maps.retiro", "Retiro"); },
  get "Saleiro"() { return t("maps.saleiro", "Saleiro"); },
  get "Pasto"() { return t("maps.pasto", "Pasto"); },
  get "Lavoura"() { return t("activities.lavoura", "Lavoura"); },
  get "Reserva Legal"() { return t("maps.reservaLegal", "Reserva Legal"); },
  get "Sede"() { return t("maps.sede", "Sede"); },
  get "Talhão"() { return t("maps.talhao", "Talhão"); },
  get "Piquete"() { return t("maps.piquete", "Piquete"); },
  get "Estrada"() { return t("maps.estrada", "Estrada"); },
  get "Cerca"() { return t("maps.cerca", "Cerca"); },
  get "Cerca Elétrica"() { return t("maps.cercaEletrica", "Cerca Elétrica"); },
  get "Rio"() { return t("maps.rio", "Rio"); },
  get "Córrego"() { return t("maps.corrego", "Córrego"); },
  get "Divisa"() { return t("maps.divisa", "Divisa"); },
  get "Dashboard"() { return t("settings.iconeDashboard", "Dashboard"); },
  get "Mapa Geral Manejo"() { return t("settings.iconeMapaGeralManejo", "Mapa Geral Manejo"); },
  get "Lançamentos Tarefas"() { return t("settings.iconeLancamentosTarefas", "Lançamentos Tarefas"); },
  get "Lançamento Pesagens"() { return t("settings.iconeLancamentoPesagens", "Lançamento Pesagens"); },
  get "Coberto"() { return t("livestock.coberto", "Coberto"); },
  get "Não Coberto"() { return t("livestock.naoCoberto", "Não Coberto"); },

  // ── Setor ──
  get "Próprio"() { return t("machinery.proprio", "Próprio"); },
  get "Arrendado"() { return t("machinery.arrendado", "Arrendado"); },
  get "Parceria"() { return t("maps.setorParceria", "Parceria"); },
  get "Terceiros"() { return t("maps.setorTerceiros", "Terceiros"); },

  // ── Bebedouro ──
  get "Caixa d’água"() { return t("inventory.caixaDAgua", "Caixa d’água"); },
  get "Bebedouro australiano"() { return t("inventory.bebedouroAustraliano", "Bebedouro australiano"); },
  get "Concreto"() { return t("inventory.concreto", "Concreto"); },
  get "Tambor"() { return t("inventory.tambor", "Tambor"); },
  get "Natural"() { return t("livestock.natural", "Natural"); },
  get "Poço"() { return t("inventory.poco", "Poço"); },
  get "Água encanada"() { return t("inventory.aguaEncanada", "Água encanada"); },
  get "Mina"() { return t("inventory.minaDeAgua", "Mina"); },
  get "Represa"() { return t("inventory.represa", "Represa"); },
  get "Rede"() { return t("inventory.redeDeAgua", "Rede"); },
  get "Limpeza"() { return t("livestock.limpeza", "Limpeza"); },
  get "Tratamento da água"() { return t("livestock.tratamentoDaAgua", "Tratamento da água"); },
  get "Aplicação de produto"() { return t("livestock.aplicacaoDeProduto", "Aplicação de produto"); },
  get "Manutenção"() { return t("common.manutencao", "Manutenção"); },
  get "Vazamento"() { return t("livestock.vazamento", "Vazamento"); },
  get "Troca de boia"() { return t("livestock.trocaDeBoia", "Troca de boia"); },
  get "Troca de encanamento"() { return t("livestock.trocaDeEncanamento", "Troca de encanamento"); },
  get "Análise da água"() { return t("livestock.analiseDaAgua", "Análise da água"); },
  get "Contaminação"() { return t("livestock.contaminacao", "Contaminação"); },
  get "Inspeção"() { return t("livestock.inspecao", "Inspeção"); },
  get "Semanal"() { return t("livestock.semanal", "Semanal"); },
  get "Quinzenal"() { return t("livestock.quinzenal", "Quinzenal"); },
  get "Mensal"() { return t("livestock.mensal", "Mensal"); },
  get "Personalizado"() { return t("livestock.personalizado", "Personalizado"); },

  // ── Rebanho ──
  get "Macho"() { return t("livestock.macho", "Macho"); },
  get "Fêmea"() { return t("livestock.femea", "Fêmea"); },
  get "Misto"() { return t("livestock.sexoMisto", "Misto"); },
  get "Bovinos"() { return t("livestock.bovinos", "Bovinos"); },
  get "Ovinos"() { return t("livestock.ovinos", "Ovinos"); },
  get "Suínos"() { return t("livestock.suinos", "Suínos"); },
  get "Bezerro 0 a 12 meses"() { return t("livestock.oficialBezerro", "Bezerro 0 a 12 meses"); },
  get "Bezerra 0 a 12 meses"() { return t("livestock.oficialBezerra", "Bezerra 0 a 12 meses"); },
  get "Garrote 13 a 24 meses"() { return t("livestock.oficialGarrote", "Garrote 13 a 24 meses"); },
  get "Novilha 13 a 24 meses"() { return t("livestock.oficialNovilha", "Novilha 13 a 24 meses"); },
  get "Boi 25 a 36 meses"() { return t("livestock.oficialBoi", "Boi 25 a 36 meses"); },
  get "Vaca 25 a 36 meses"() { return t("livestock.oficialVaca", "Vaca 25 a 36 meses"); },
  get "Touro + 36 meses"() { return t("livestock.oficialTouro", "Touro + 36 meses"); },
  get "Vaca + 36 meses"() { return t("livestock.oficialVacaMais36", "Vaca + 36 meses"); },
  get "Sem categoria"() { return t("common.semCategoria", "Sem categoria"); },
  get "Cria"() { return t("livestock.cria", "Cria"); },
  get "Recria"() { return t("livestock.recria", "Recria"); },
  get "Engorda"() { return t("livestock.engorda", "Engorda"); },
  get "Ciclo Completo"() { return t("livestock.cicloCompleto", "Ciclo Completo"); },
  get "Compra"() { return t("inventory.compra", "Compra"); },
  get "Saldo inicial"() { return t("livestock.saldoInicial", "Saldo inicial"); },
  get "Transferência"() { return t("inventory.transferencia", "Transferência"); },
  get "Ajuste"() { return t("inventory.ajuste", "Ajuste"); },
  get "Inventário"() { return t("livestock.entradaPorInventario", "Inventário"); },
  get "Transferência de Área"() { return t("livestock.transferenciaDeArea", "Transferência de Área"); },
  get "Morte"() { return t("livestock.morte", "Morte"); },
  get "Abate"() { return t("maps.abate", "Abate"); },
  get "Nascimento"() { return t("livestock.nascimento", "Nascimento"); },
  get "Pesagem"() { return t("livestock.pesagem", "Pesagem"); },
  get "Mudança de Categoria"() { return t("livestock.mudancaDeCategoria", "Mudança de Categoria"); },
  get "Identificador"() { return t("livestock.identificador", "Identificador"); },
  get "Junção de Lotes"() { return t("livestock.juncaoDeLotes", "Junção de Lotes"); },
  get "Renomear Lote"() { return t("livestock.renomearLote2", "Renomear Lote"); },
  get "Renomeação de Lote"() { return t("livestock.renomeacaoDeLote", "Renomeação de Lote"); },
  get "Alteração de Lote"() { return t("livestock.alteracaoDeLote", "Alteração de Lote"); },
  get "Atribuição de Lote"() { return t("livestock.atribuicaoDeLote", "Atribuição de Lote"); },
  get "Doença"() { return t("livestock.doenca", "Doença"); },
  get "Acidente"() { return t("livestock.acidente", "Acidente"); },
  get "Predador"() { return t("livestock.predador", "Predador"); },
  get "Desconhecida"() { return t("livestock.desconhecida", "Desconhecida"); },
  get "Frigorífico"() { return t("livestock.frigorifico", "Frigorífico"); },
  get "Açougue"() { return t("livestock.acougue", "Açougue"); },
  get "Consumo Próprio"() { return t("livestock.consumoProprio", "Consumo Próprio"); },
  get "Venda Direta"() { return t("livestock.vendaDireta", "Venda Direta"); },

  // ── Produto, estoque e cadastro ──
  get "Administrativo"() { return t("inventory.usoAdministrativo", "Administrativo"); },
  get "Investimento"() { return t("inventory.usoInvestimento", "Investimento"); },
  get "Máquinas"() { return t("activities.maquinas", "Máquinas"); },
  get "Nutrição Animal"() { return t("inventory.usoNutricaoAnimal", "Nutrição Animal"); },
  get "Operacional"() { return t("inventory.usoOperacional", "Operacional"); },
  get "Produção Animal"() { return t("inventory.usoProducaoAnimal", "Produção Animal"); },
  get "Entrada"() { return t("inventory.entrada", "Entrada"); },
  get "Saída"() { return t("inventory.saida", "Saída"); },
  get "Física"() { return t("settings.pessoaFisicaCurto", "Física"); },
  get "Jurídica"() { return t("settings.pessoaJuridicaCurto", "Jurídica"); },
}));

/** @type {ReadonlySet<string>} */
const CATEGORIAS_DO_REBANHO = new Set([
  "Bezerro 0 a 12 meses", "Bezerra 0 a 12 meses", "Garrote 13 a 24 meses", "Novilha 13 a 24 meses",
  "Boi 25 a 36 meses", "Vaca 25 a 36 meses", "Touro + 36 meses", "Vaca + 36 meses", "Sem categoria",
]);

const POR_ASSUNTO = Object.freeze(/** @type {Record<string, Readonly<Record<string, string>>>} */ ({
  prioridade: Object.freeze({
    get "Baixa"() { return t("status.prioridadeBaixa", "Baixa"); },
    get "Média"() { return t("status.prioridadeMedia", "Média"); },
    get "Alta"() { return t("status.prioridadeAlta", "Alta"); },
    get "Urgente"() { return t("status.prioridadeUrgente", "Urgente"); },
  }),
  agua: Object.freeze({
    get "Boa"() { return t("livestock.boa", "Boa"); },
    get "Média"() { return t("livestock.aguaMedia", "Média"); },
    get "Ruim"() { return t("livestock.aguaRuim", "Ruim"); },
  }),
  bebedouro: Object.freeze({
    // Encher o bebedouro, não a máquina (`common.abastecimento`).
    get "Abastecimento"() { return t("livestock.abastecimentoDeAgua", "Abastecimento"); },
  }),
}));

/** O que o mapa conhece, por assunto ("" = geral). @type {Readonly<Record<string, readonly string[]>>} */
export const VALORES_GRAVADOS = Object.freeze({
  "": Object.freeze(Object.keys(GERAL)),
  ...Object.fromEntries(Object.entries(POR_ASSUNTO).map(([assunto, mapa]) => [assunto, Object.freeze(Object.keys(mapa))])),
});

/** @param {unknown} v */
const caixaAlta = (v) => String(v).toLocaleUpperCase("pt-BR");

/** "COCHO" → "Cocho": o valor do mapa que, em maiúsculas, é o gravado. @type {Map<string, string>} */
const EM_MAIUSCULAS = new Map(Object.values(VALORES_GRAVADOS).flat().map((v) => [caixaAlta(v), v]));

/** @param {string} valor @param {AssuntoGravado | undefined} assunto @returns {string | undefined} */
const rotuloDe = (valor, assunto) => {
  if (assunto === "categoria" && !CATEGORIAS_DO_REBANHO.has(valor)) return undefined;
  const mapa = assunto ? POR_ASSUNTO[assunto] : undefined;
  if (mapa && Object.prototype.hasOwnProperty.call(mapa, valor)) return mapa[valor];
  return Object.prototype.hasOwnProperty.call(GERAL, valor) ? GERAL[valor] : undefined;
};

/**
 * O texto do valor gravado no idioma da tela; o que não está no mapa volta como veio.
 * @template T
 * @param {T} valor
 * @param {AssuntoGravado} [assunto]
 * @returns {T}
 */
export const mostrarGravado = (valor, assunto) => {
  if (typeof valor !== "string" || !valor) return valor;
  const direto = rotuloDe(valor, assunto);
  if (direto !== undefined) return /** @type {any} */ (direto);
  const original = EM_MAIUSCULAS.get(valor);
  const rotulo = original === undefined ? undefined : rotuloDe(original, assunto);
  return rotulo === undefined ? valor : /** @type {any} */ (caixaAlta(rotulo));
};

/**
 * Lista gravada num texto só ("Cria, Recria"): cada parte no idioma da tela.
 * @template T
 * @param {T} valor
 * @returns {T}
 */
export const mostrarListaGravada = (valor) =>
  typeof valor === "string" && valor.includes(", ") ? /** @type {any} */ (valor.split(", ").map((v) => mostrarGravado(v)).join(", ")) : mostrarGravado(valor);

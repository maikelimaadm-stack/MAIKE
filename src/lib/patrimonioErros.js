/**
 * Mensagens em português dos erros de Patrimônio e Frota (D-PROD-157).
 *
 * D-PROD-162: saíram os textos de perfis de medição, medições, combustíveis,
 * vínculo combustível × produto e fator kg/L (o servidor não manda mais esses
 * códigos; um que chegue cai no texto genérico). Entram os Produtos aceitos
 * pelo tanque, o Produto no tanque do Patrimônio e a unidade de estoque.
 *
 * D-PROD-169: o tanque aceita Produto em L, KG ou SACO; a família saiu da tela
 * ("Tipo de bem" = natureza; o tipo é cadastro do usuário, que pode ser
 * excluído quando nenhum bem o usa — `PATRIMONIO_TIPO_EM_USO`).
 *
 * Mesmo transporte de Gestão: o `nativeHttpClient` só preserva códigos
 * catalogados; os códigos de patrimônio chegam no corpo do servidor guardado em
 * `erro.cause`. Lemos SÓ `code`, `field`, `reason` e `details` (via
 * `lerErroGestao`) — a `message` do servidor nunca é exibida.
 */

import { getApiErrorMessage } from '@/apis/_core/ApiError';
import { lerErroGestao, mensagemRecalculoDaExclusao } from '@/lib/gestaoErros';
import { MAX_PRODUTOS_POR_TANQUE, ROTULO_NATUREZA, ROTULO_UNIDADE_ESTOQUE } from '@/lib/patrimonioDominio';
import { formatarNumero } from '@/lib/dinheiroDecimal';
import { formatarDia } from '@/lib/diaCivil';
import { t } from '@/lib/i18n';
import { semFechoDeComando } from '@/lib/i18n/frases';

/** Rótulo dos campos que o servidor aponta em `field`/`details.field`. */
const ROTULO_CAMPO = /** @type {Record<string, string>} */ ({
  get codigo() { return t("machinery.codigo", "Código"); },
  get nome() { return t("common.nome", "Nome"); },
  get natureza() { return t("machinery.tipoDeBem", "Tipo de bem"); },
  get descricao() { return t("machinery.descricao", "Descrição"); },
  get ordem() { return t("machinery.ordem", "Ordem"); },
  get vida_util_meses_padrao() { return t("machinery.vidaUtilPadrao", "Vida útil padrão"); },
  get vida_util_meses_sugerida() { return t("machinery.vidaUtilSugerida", "Vida útil sugerida"); },
  // D-PROD-169: a família não aparece na tela; um erro nela é um erro do tipo escolhido.
  get familia_id() { return t("machinery.tipo", "Tipo"); },
  get tipo_id() { return t("machinery.tipo", "Tipo"); },
  get unidade() { return t("common.unidade", "Unidade"); },
  get empresa_id() { return t("machinery.empresa", "Empresa"); },
  get codigo_frota() { return t("machinery.codigoDeFrota", "Código de frota"); },
  get propriedade() { return t("machinery.propriedade", "Propriedade"); },
  get proprietario_parceiro_id() { return t("machinery.proprietario", "Proprietário"); },
  get responsavel_usuario_id() { return t("machinery.responsavel", "Responsável"); },
  get centro_custo_id() { return t("machinery.centroDeCusto", "Centro de custo"); },
  get area_id() { return t("machinery.area", "Área"); },
  get localizacao_descricao() { return t("machinery.localizacao", "Localização"); },
  get marca() { return t("machinery.marca", "Marca"); },
  get modelo() { return t("machinery.modelo", "Modelo"); },
  get ano_fabricacao() { return t("machinery.anoDeFabricacao", "Ano de fabricação"); },
  get ano_modelo() { return t("machinery.anoDoModelo", "Ano do modelo"); },
  get numero_serie() { return t("machinery.numeroDeSerie", "Número de série"); },
  get chassi() { return t("machinery.chassi", "Chassi"); },
  get placa() { return t("machinery.placa", "Placa"); },
  get placa_uf() { return t("machinery.ufDaPlaca", "UF da placa"); },
  get renavam() { return t("machinery.renavam", "Renavam"); },
  get potencia_cv() { return t("machinery.potenciaCv", "Potência (cv)"); },
  get custo_uso_unitario() { return t("machinery.custoPorHoraKm", "Custo por hora/km"); },
  get salto_maximo_medidor() { return t("machinery.tetoDeSaltoDoMedidor", "Teto de salto do medidor"); },
  get material() { return t("machinery.material", "Material"); },
  get ano_conclusao() { return t("machinery.anoDeConclusao", "Ano de conclusão"); },
  get compatibilidade() { return t("machinery.compatibilidade", "Compatibilidade"); },
  get especificacoes() { return t("machinery.especificacoes", "Especificações"); },
  get observacoes() { return t("common.observacoes", "Observações"); },
  get medidor() { return t("machinery.medidor", "Medidor"); },
  get tanques() { return t("machinery.tanques", "Tanques"); },
  get produto_ids() { return t("machinery.produtosAceitos", "Produtos aceitos"); },
  get aquisicao() { return t("machinery.aquisicao", "Aquisição"); },
  get data_aquisicao() { return t("machinery.dataDeAquisicao", "Data de aquisição"); },
  get data_disponibilidade() { return t("machinery.dataDeDisponibilidade", "Data de disponibilidade"); },
  get valor_aquisicao() { return t("machinery.valorDeAquisicao", "Valor de aquisição"); },
  get custo_incorporacao() { return t("machinery.custoDeIncorporacao", "Custo de incorporação"); },
  get fornecedor_parceiro_id() { return t("machinery.fornecedor", "Fornecedor"); },
  get documento_referencia() { return t("machinery.documentoDeReferencia", "Documento de referência"); },
  get garantia_ate() { return t("machinery.garantiaAte", "Garantia até"); },
  get depreciacao() { return t("machinery.depreciacao", "Depreciação"); },
  get vida_util_meses() { return t("machinery.vidaUtil", "Vida útil"); },
  get valor_residual() { return t("machinery.valorResidual", "Valor residual"); },
  get residual_percentual() { return t("machinery.residual2", "Residual (%)"); },
  get data_inicio_depreciacao() { return t("machinery.inicioDaDepreciacao", "Início da depreciação"); },
  get data_leitura() { return t("machinery.dataDaLeitura", "Data da leitura"); },
  get leitura_inicial() { return t("machinery.leituraInicial", "Leitura inicial"); },
  get leitura_atual() { return t("machinery.leituraAtual", "Leitura atual"); },
  get produto_id() { return t("machinery.produto", "Produto"); },
  // D-PROD-159 / D-PROD-162 — Abastecimentos (quantidade na unidade do Produto).
  get quantidade() { return t("machinery.quantidade2", "Quantidade"); },
  get medidor_leitura() { return t("machinery.leituraDoMedidor", "Leitura do medidor"); },
  get tanque_id() { return t("machinery.tanque", "Tanque"); },
  get bem_id() { return t("machinery.bem", "Bem"); },
  get local_estoque_id() { return t("machinery.localDeEstoque", "Local de estoque"); },
  get data_operacional() { return t("machinery.dataDoAbastecimento", "Data do abastecimento"); },
  get referencia_externa() { return t("machinery.referenciaExterna", "Referência externa"); },
  get motivo() { return t("machinery.motivo", "Motivo"); },
});

/** "tanques[2].produto_ids" / "tanques.1.capacidade_litros" → rótulo do último campo conhecido. @param {string|null} campo */
const rotuloDoCampo = (campo) => {
  if (!campo) return null;
  const partes = String(campo).split(/[.[\]]+/).filter((p) => p && !/^\d+$/.test(p));
  for (let i = partes.length - 1; i >= 0; i -= 1) {
    const rotulo = ROTULO_CAMPO[partes[i]];
    if (rotulo) return rotulo;
  }
  return String(campo);
};

/**
 * " (linha 2)" a partir do índice (0-based) que o servidor põe no `field` dos
 * filhos: `tanques[1].produto_ids`, `tanques[0].capacidade_litros`.
 * @param {string|null} campo
 */
const naLinha = (campo) => {
  const m = /\[(\d+)\]|\.(\d+)(?:\.|$)/.exec(String(campo ?? ''));
  return m ? ` (linha ${Number(m[1] ?? m[2]) + 1})` : '';
};

const CAMPO_INVALIDO = /** @type {Record<string, string>} */ ({
  get placa() { return t("machinery.placaInvalidaUseOFormatoAbc1234", "Placa inválida: use o formato ABC-1234 ou o Mercosul ABC1D23."); },
  get placa_uf() { return t("machinery.ufDaPlacaInvalidaEscolhaUmaDas", "UF da placa inválida: escolha uma das 27 siglas."); },
  get renavam() { return t("machinery.renavamInvalidoInformeDe9A11", "Renavam inválido: informe de 9 a 11 dígitos."); },
  get chassi() { return t("machinery.chassiInvalidoSao17LetrasENumeros", "Chassi inválido: são 17 letras e números (sem I, O e Q)."); },
  get ano_fabricacao() { return t("machinery.anoDeFabricacaoInvalidoDe1900A", "Ano de fabricação inválido (de 1900 a 2100)."); },
  get ano_modelo() { return t("machinery.anoDoModeloInvalidoDe1900A", "Ano do modelo inválido (de 1900 a 2101)."); },
  get ano_conclusao() { return t("machinery.anoDeConclusaoInvalidoDe1800A", "Ano de conclusão inválido (de 1800 a 2100)."); },
});

/** Unidade de estoque como o usuário lê ("L", "kg"); outra (legada) vai como veio. @param {unknown} u */
const unidadeDeEstoque = (u) => (typeof u === 'string' && u ? /** @type {Record<string, string>} */ (ROTULO_UNIDADE_ESTOQUE)[u] ?? u : null);

/**
 * `TANQUE_PRODUTO_INVALIDO` por `reason` (D-PROD-162). `linha` = " (linha N)"
 * do tanque; `details.unidade`/`details.maximo` quando o servidor os manda.
 * @param {string|null} reason @param {string} linha @param {Record<string, any>} details
 */
const tanqueProdutoInvalido = (reason, linha, details) => {
  const doTanque = t("machinery.umProdutoAceitoDoTanque", "Um Produto aceito do tanque{{linha}}", { linha });
  switch (reason) {
    case 'outra_empresa':
      return t("machinery.eDeOutraFazendaSoProdutosDesta", "{{doTanque}} é de outra fazenda: só Produtos desta fazenda podem ser aceitos.", { doTanque });
    case 'inativo':
      return t("machinery.estaInativoSoProdutosAtivosPodemSer", "{{doTanque}} está inativo: só Produtos ativos podem ser acrescentados.", { doTanque });
    case 'unidade_incompativel': {
      const unidade = typeof details.unidade === 'string' && details.unidade ? details.unidade : null;
      return (unidade ? t("machinery.temEstoqueEmOTanqueAceitaProduto", "{{doTanque}} tem estoque em {{unidade}}: o tanque aceita Produto em litros (L), quilos (KG) ou sacos (SACO).", { doTanque, unidade }) : t("machinery.temEstoqueForaDeLKgE", "{{doTanque}} tem estoque fora de L, KG e SACO: o tanque aceita Produto em litros (L), quilos (KG) ou sacos (SACO).", { doTanque }));
    }
    case 'repetido':
      return t("machinery.oMesmoProdutoApareceMaisDeUma", "O mesmo Produto aparece mais de uma vez nos Produtos aceitos do tanque{{linha}}.", { linha });
    case 'limite': {
      const maximo = Number.isInteger(details.maximo) ? details.maximo : MAX_PRODUTOS_POR_TANQUE;
      return t("machinery.umTanqueAceitaNoMaximoProdutosAtivos", "Um tanque aceita no máximo {{maximo}} Produtos ativos{{linha}}.", { maximo, linha });
    }
    default:
      return t("machinery.naoExisteNestaFazendaOuNaoEsta", "{{doTanque}} não existe nesta fazenda (ou não está mais disponível). Retire-o e escolha outro.", { doTanque });
  }
};

/** "bem 7, tanque Principal; bem 9, tanque Reserva" (até 3) de `details.tanques`. @param {unknown} tanques */
const tanquesDoProduto = (tanques) => {
  const lista = Array.isArray(tanques) ? tanques.filter((t) => t && typeof t === 'object') : [];
  const textos = lista.slice(0, 3).map((t) => {
    const partes = [];
    if (t.bem_numero !== undefined && t.bem_numero !== null && String(t.bem_numero)) partes.push(`bem ${t.bem_numero}`);
    if (typeof t.identificador === 'string' && t.identificador) partes.push(`tanque ${t.identificador}`);
    return partes.join(', ');
  }).filter(Boolean);
  if (!textos.length) return '';
  const resto = lista.length - 3;
  return ` (${textos.join('; ')}${resto > 0 ? ` ${t("machinery.eMaisNFinal", "e mais {{n}}", { n: resto })}` : ''})`;
};

/** Por que a unidade de estoque do Produto não muda (`PRODUTO_UNIDADE_EM_USO`, P-10). */
const UNIDADE_EM_USO = /** @type {Record<string, string>} */ ({
  get estoque() { return t("machinery.estoque2", "estoque"); },
  get lotes() { return t("common.lotes", "lotes"); },
  get movimentos() { return t("machinery.movimentosDeEstoque", "movimentos de estoque"); },
  get lancamentos() { return t("machinery.itensEmLancamentos", "itens em lançamentos"); },
});

/**
 * Mensagem para o usuário a partir do erro de uma chamada de Patrimônio.
 * @param {unknown} erro
 * @param {string} fallback
 */
export const mensagemErroPatrimonio = (erro, fallback) => {
  const { code, field, reason, details } = lerErroGestao(erro);
  const campo = rotuloDoCampo(field);
  switch (code) {
    case 'ACAO_NAO_PERMITIDA':
      // `adminOuIsAdmin()` (ex.: catálogo padrão) nega com `details.exige`: não é ação que se libera na tela.
      if (Array.isArray(details.exige) && details.exige.includes('administrador_ou_is_admin')) return t("machinery.soOAdministradorDaFazendaPodeFazer", "Só o administrador da fazenda pode fazer isso.");
      return t("machinery.voceNaoTemPermissaoParaEstaAcao", "Você não tem permissão para esta ação nesta tela. Peça ao administrador para liberar.");
    case 'TENANT_ADMIN_REQUIRED':
      return t("machinery.soOAdministradorDaFazendaPodeFazer", "Só o administrador da fazenda pode fazer isso.");
    case 'EMPRESA_NOT_FOUND':
      return t("machinery.empresaNaoEncontradaSelecioneAEmpresaNovamente", "Empresa não encontrada. Selecione a empresa novamente.");
    case 'EMPRESA_FUSO_NAO_CONFIGURADO':
      return t("machinery.configureOFusoHorarioDaFazendaEm", "Configure o fuso horário da fazenda em Empresa antes de informar a leitura do medidor. Nada foi gravado.");
    case 'PATRIMONIO_VERSAO_CONFLITO':
      return t("machinery.esteRegistroFoiAlteradoPorOutraPessoa", "Este registro foi alterado por outra pessoa enquanto você editava. Reabra o registro para ver a versão atual e refaça a alteração. Nada foi gravado.");
    case 'FAMILIA_PATRIMONIAL_NAO_ENCONTRADA':
      return t("machinery.familiaPatrimonialNaoEncontradaAListaSera", "Família patrimonial não encontrada. A lista será atualizada.");
    case 'TIPO_PATRIMONIAL_NAO_ENCONTRADO':
      return t("machinery.tipoPatrimonialNaoEncontradoAListaSera", "Tipo patrimonial não encontrado. A lista será atualizada.");
    case 'BEM_PATRIMONIAL_NAO_ENCONTRADO':
      return t("machinery.bemPatrimonialNaoEncontradoNestaEmpresaA", "Bem patrimonial não encontrado nesta empresa. A lista será atualizada.");
    case 'PATRIMONIO_CODIGO_DUPLICADO':
      // P-05: sem código no POST, o servidor o gera do nome; esgotados os sufixos, 409.
      return t("machinery.jaExisteUmCadastroComEsteCodigo", "Já existe um cadastro com este código. Use outro nome (o código é gerado a partir dele) ou outro código. Nada foi gravado.");
    case 'PATRIMONIO_NOME_DUPLICADO':
      return t("machinery.jaExisteUmTipoComEsteNome", "Já existe um tipo com este nome neste tipo de bem. Use outro nome. Nada foi gravado.");
    // D-PROD-169: exclusão de tipo só sem bem nenhum (ativo ou inativo) usando o tipo.
    case 'PATRIMONIO_TIPO_EM_USO': {
      const bens = Number.isInteger(details.bens) ? details.bens : null;
      return bens !== null
        ? t("machinery.esteTipoEstaEmUsoPorBem", "Este tipo está em uso por {{bens}} bem(ns). Troque o tipo desses bens antes de excluir.", { bens })
        : t("machinery.esteTipoEstaEmUsoPorBens2", "Este tipo está em uso por bens. Troque o tipo desses bens antes de excluir.");
    }
    case 'PATRIMONIO_FAMILIA_PADRAO_INDISPONIVEL': {
      const natureza = /** @type {Record<string, string>} */ (ROTULO_NATUREZA)[String(details.natureza ?? '')];
      return (natureza ? t("machinery.oCadastroPadraoDoTipoDeBem", "O cadastro padrão do tipo de bem {{natureza}} está inativo ou foi alterado: não há onde guardar o tipo. Peça ao administrador para corrigir. Nada foi gravado.", { natureza }) : t("machinery.oCadastroPadraoDesteTipoDeBem", "O cadastro padrão deste tipo de bem está inativo ou foi alterado: não há onde guardar o tipo. Peça ao administrador para corrigir. Nada foi gravado."));
    }
    case 'BEM_TIPO_NATUREZA_INCOMPATIVEL': {
      const doBem = /** @type {Record<string, string>} */ (ROTULO_NATUREZA)[String(details.natureza ?? '')];
      const doTipo = /** @type {Record<string, string>} */ (ROTULO_NATUREZA)[String(details.natureza_tipo ?? '')];
      return t("machinery.oTipoEscolhidoEEscolhaUmTipo", "O tipo escolhido é {{valor}}: escolha um tipo {{valor2}}. Nada foi gravado.", { valor: doTipo ? t("machinery.de2", "de {{doTipo}}", { doTipo }) : t("machinery.deOutroTipoDeBem", "de outro tipo de bem"), valor2: doBem ? t("machinery.de3", "de {{doBem}}", { doBem }) : t("machinery.doTipoDeBemDoBem", "do tipo de bem do bem") });
    }
    case 'BEM_REFERENCIA_INVALIDA':
      if (reason === 'inativo') return (campo ? t("machinery.estaInativoEscolhaUmAtivoNadaFoi", "\"{{campo}}\" está inativo: escolha um ativo. Nada foi gravado.", { campo }) : t("machinery.oItemEscolhidoEstaInativoEscolhaUm", "O item escolhido está inativo: escolha um ativo. Nada foi gravado."));
      return (campo ? t("machinery.aEscolhaEmNaoEValidaNao", "A escolha em \"{{campo}}\" não é válida (não existe mais, é de outra empresa ou está inativa). Escolha outra. Nada foi gravado.", { campo }) : t("machinery.umaDasEscolhasNaoEValidaNao", "Uma das escolhas não é válida (não existe mais, é de outra empresa ou está inativa). Escolha outra. Nada foi gravado."));
    case 'BEM_TIPO_FAMILIA_INCOMPATIVEL':
      return t("machinery.oTipoEscolhidoNaoCombinaComO", "O tipo escolhido não combina com o tipo de bem. Escolha outro tipo. Nada foi gravado.");
    case 'BEM_NATUREZA_IMUTAVEL':
      return t("machinery.oTipoDeBemNaoMudaDepois", "O tipo de bem não muda depois de gravado: escolha um tipo do mesmo tipo de bem. Nada foi gravado.");
    case 'BEM_CAMPO_NAO_APLICAVEL': {
      const natureza = /** @type {Record<string, string>} */ (ROTULO_NATUREZA)[String(details.natureza ?? '')];
      return t("machinery.naoSeAplicaNadaFoiGravado", "{{valor}} não se aplica {{valor2}}. Nada foi gravado.", { valor: campo ? `"${campo}"` : t("machinery.umDosCampos", "Um dos campos"), valor2: natureza ? t("machinery.aoTipoDeBem", "ao tipo de bem {{natureza}}", { natureza }) : t("machinery.aEsteTipoDeBem", "a este tipo de bem") });
    }
    case 'BEM_CAMPO_INVALIDO':
      return t("machinery.nadaFoiGravado2", "{{CAMPO_INVALIDO}} Nada foi gravado.", { CAMPO_INVALIDO: CAMPO_INVALIDO[String(field ?? '')] ?? t("machinery.valorInvalidoEm", "Valor inválido em \"{{campo}}\".", { campo: campo ?? t("machinery.campo", "campo") }) });
    case 'BEM_CODIGO_FROTA_DUPLICADO':
      return t("machinery.jaExisteUmBemComEsteCodigo", "Já existe um bem com este código de frota nesta empresa. Nada foi gravado.");
    case 'BEM_CODIGO_FROTA_INVALIDO':
      return t("machinery.codigoDeFrotaInvalidoUseLetrasE", "Código de frota inválido: use letras e números, separados por espaço ou hífen (ex.: TP-02). Nada foi gravado.");
    case 'BEM_CLASSIFICACAO_INATIVA':
      return t("machinery.paraReativarOBemOTipoDele", "Para reativar o bem, o tipo dele precisa estar ativo. Reative o tipo em “⋯ › Gerenciar tipos” antes. Nada foi gravado.");
    case 'MEDIDOR_OBRIGATORIO':
      return t("machinery.maquinasVeiculosEEquipamentosPrecisamDeMedidor", "Máquinas, veículos e equipamentos precisam de medidor (escolha \"Sem medidor\" se não houver). Nada foi gravado.");
    case 'MEDIDOR_TIPO_IMUTAVEL':
      return t("machinery.oTipoDoMedidorNaoPodeMais", "O tipo do medidor não pode mais ser trocado: já houve ajuste de leitura. A troca de painel será uma operação própria. Nada foi gravado.");
    case 'MEDIDOR_LEITURA_INICIAL_IMUTAVEL':
      return t("machinery.aLeituraInicialNaoPodeMaisSer", "A leitura inicial não pode mais ser alterada depois de um ajuste de leitura. Nada foi gravado.");
    case 'MEDIDOR_LEITURA_REGRESSIVA':
      return t("machinery.aNovaLeituraDoMedidorEMenor", "A nova leitura do medidor é menor que a atual: a leitura não pode voltar. Nada foi gravado.");
    case 'MEDIDOR_DATA_REGRESSIVA':
      return t("machinery.aDataDaLeituraEAnteriorA", "A data da leitura é anterior à da última leitura registrada. Nada foi gravado.");
    case 'MEDIDOR_DATA_FUTURA':
      return t("machinery.aDataDaLeituraNaoPodeSer", "A data da leitura não pode ser futura. Nada foi gravado.");
    case 'MEDIDOR_LEITURA_INVALIDA':
      if (reason === 'atual_diferente_da_inicial') {
        return t("machinery.naCorrecaoDoCadastroDoMedidorA", "Na correção do cadastro do medidor a leitura atual é a própria leitura inicial: corrija a leitura inicial agora e registre a nova leitura depois. Nada foi gravado.");
      }
      if (reason === 'obrigatoria') return t("machinery.informeALeituraEADataDa", "Informe a leitura e a data da leitura do medidor. Nada foi gravado.");
      if (reason === 'sem_medidor') return t("machinery.semMedidorNaoTemLeituraNemData", "\"Sem medidor\" não tem leitura nem data. Nada foi gravado.");
      return t("machinery.leituraDoMedidorInvalidaInformeUmNumero", "Leitura do medidor inválida: informe um número maior ou igual a zero. Nada foi gravado.");
    case 'TANQUE_IDENTIFICADOR_DUPLICADO':
      return t("machinery.haTanquesComOMesmoIdentificadorNeste", "Há tanques com o mesmo identificador neste bem (tanques inativos também reservam o identificador). Nada foi gravado.");
    case 'TANQUE_CAPACIDADE_INVALIDA':
      return t("machinery.capacidadeDoTanqueInvalidaInformeOsLitros", "Capacidade do tanque inválida{{field}}: informe os litros, maior que zero. Nada foi gravado.", { field: naLinha(field) });
    case 'TANQUE_PRODUTO_INVALIDO':
      // D-PROD-162: o servidor aponta `tanques[i].produto_ids` em `field`/`details.field`.
      return t("machinery.nadaFoiGravado", "{{reason}} Nada foi gravado.", { reason: tanqueProdutoInvalido(reason, naLinha(field ?? (typeof details.field === 'string' ? details.field : null)), details) });
    case 'TANQUE_REMOCAO_NAO_PERMITIDA':
      return t("machinery.tanqueJaGravadoNaoPodeSerRetirado", "Tanque já gravado não pode ser retirado: inative o tanque. Nada foi gravado.");
    case 'TANQUE_LIMITE_EXCEDIDO':
      return t("machinery.umBemPodeTerNoMaximo10", "Um bem pode ter no máximo 10 tanques ativos. Nada foi gravado.");
    case 'DEPRECIACAO_BEM_NAO_PROPRIO':
      return t("machinery.soBensPropriosPodemSerDepreciadosAjuste", "Só bens próprios podem ser depreciados: ajuste a propriedade ou desligue a depreciação. Nada foi gravado.");
    case 'DEPRECIACAO_VIDA_UTIL_INVALIDA':
      return t("machinery.vidaUtilInvalidaInformeDe1A", "Vida útil inválida: informe de 1 a 1200 meses (até 100 anos). Nada foi gravado.");
    case 'DEPRECIACAO_RESIDUAL_INVALIDO':
      return t("machinery.oValorResidualNaoPodeSerMaior", "O valor residual não pode ser maior que o custo do bem (aquisição + incorporação). Nada foi gravado.");
    case 'DEPRECIACAO_PARAMETROS_INVALIDOS':
      return t("machinery.depreciacaoIncompletaOuIncoerenteComADepreciacao", "Depreciação incompleta ou incoerente: com a depreciação ligada, informe valor de aquisição, vida útil, início e o residual (por valor ou por percentual); desligada, não informe parâmetros. Nada foi gravado.");
    case 'PATRIMONIO_DATA_INVALIDA':
      return (campo ? t("machinery.dataInvalidaEmConfiraODiaE", "Data inválida em \"{{campo}}\": confira o dia e a ordem (disponibilidade não antes da aquisição; início da depreciação não antes da disponibilidade). Nada foi gravado.", { campo }) : t("machinery.dataInvalidaConfiraODiaEA", "Data inválida: confira o dia e a ordem (disponibilidade não antes da aquisição; início da depreciação não antes da disponibilidade). Nada foi gravado."));
    // ─── Produto aceito por tanque do Patrimônio (D-PROD-162) ───
    case 'PRODUTO_EM_TANQUE_PATRIMONIO':
      return t("machinery.esteProdutoEAceitoEmTanqueDe2", "Este Produto é aceito em tanque de bem do Patrimônio{{tanques}}: ele não muda de fazenda. Tire-o dos Produtos aceitos do tanque em Bens Patrimoniais antes. Nada foi gravado.", { tanques: tanquesDoProduto(details.tanques) });
    case 'PRODUTO_UNIDADE_EM_USO': {
      const porque = reason ?? (typeof details.reason === 'string' ? details.reason : null);
      if (porque === 'aceito_em_tanque') {
        return t("machinery.esteProdutoEAceitoEmTanqueDe", "Este Produto é aceito em tanque de bem do Patrimônio: a unidade de estoque só pode ser L, KG ou SACO enquanto ele estiver aceito. Tire-o dos Produtos aceitos do tanque antes. Nada foi gravado.");
      }
      const tem = UNIDADE_EM_USO[porque ?? ''] ?? t("machinery.estoqueLotesOuMovimentos", "estoque, lotes ou movimentos");
      const de = typeof details.de === 'string' && details.de ? details.de : null;
      const para = typeof details.para === 'string' && details.para ? details.para : null;
      const troca = de && para ? ` (${de} → ${para})` : '';
      const sugestao = de === 'L' && para && para !== 'L'
        ? (para === 'SACO' ? t("machinery.cadastreUmProdutoNovoEmSacosSaco", "Cadastre um Produto novo em sacos (SACO).") : t("machinery.cadastreUmProdutoNovoEmQuilos", "Cadastre um Produto novo em quilos ({{para}}).", { para }))
        : t("machinery.cadastreUmProdutoNovoEmLitrosEx", "Cadastre um Produto novo em litros, ex.: “Diesel S10 (L)”.");
      return t("machinery.esteProdutoJaTemAUnidadeDe", "Este Produto já tem {{tem}}: a unidade de estoque não muda{{troca}}. {{sugestao}} Nada foi gravado.", { tem, troca, sugestao });
    }
    case 'REQUEST_VALIDATION_FAILED':
      if (reason === 'valor_deve_ser_texto') {
        const onde = rotuloDoCampo(typeof details.campo === 'string' ? details.campo : null);
        return (onde ? t("machinery.valorEmFormatoInvalidoEmReviseE", "Valor em formato inválido em \"{{onde}}\". Revise e tente novamente. Nada foi gravado.", { onde }) : t("machinery.valorEmFormatoInvalidoReviseETente", "Valor em formato inválido. Revise e tente novamente. Nada foi gravado."));
      }
      return campo ? t("machinery.dadosInvalidosNoCampoReviseETente", "Dados inválidos no campo \"{{campo}}\". Revise e tente novamente.", { campo }) : t("machinery.dadosInvalidosReviseOFormularioETente", "Dados inválidos. Revise o formulário e tente novamente.");
    default:
      return getApiErrorMessage(erro, fallback);
  }
};

// ─── Abastecimentos (D-PROD-159) ─────────────────────────────────────────

/** Número canônico do servidor ("1550.5000") no formato do Brasil, sem float. @param {unknown} v @param {number} [casasMax] */
const numeroBr = (v, casasMax = 4) => (typeof v === 'string' && v ? formatarNumero(v, { casasMin: 0, casasMax }) : '?');
/** @param {unknown} v */
const diaBr = (v) => (typeof v === 'string' && v ? formatarDia(v) : '?');

/** Por que o estorno exato não é seguro agora (`ABASTECIMENTO_CANCELAMENTO_BLOQUEADO`). */
const MOTIVO_CANCELAMENTO_BLOQUEADO = /** @type {Record<string, string>} */ ({
  get produto_mudou_de_fazenda() { return t("machinery.oProdutoMudouDeFazenda", "o produto mudou de fazenda"); },
  get movimento_inexistente() { return t("machinery.oMovimentoDeEstoqueDoAbastecimentoNao", "o movimento de estoque do abastecimento não existe mais"); },
  get movimento_estornado() { return t("machinery.oMovimentoDeEstoqueJaFoiEstornado", "o movimento de estoque já foi estornado"); },
  get fatias_inconsistentes() { return t("machinery.osLotesConsumidosNaoConferemComA", "os lotes consumidos não conferem com a quantidade baixada"); },
  get lote_indisponivel_para_devolucao() { return t("machinery.umLoteDeOrigemFoiEstornadoOu", "um lote de origem foi estornado ou removido"); },
  get devolucao_excede_entrada() { return t("machinery.aDevolucaoPassariaDaEntradaDoLote", "a devolução passaria da entrada do lote de origem"); },
  get estoque_excede_limite() { return t("machinery.oEstoqueDoProdutoPassariaDoLimite", "o estoque do produto passaria do limite"); },
  // D-PROD-162 (achado D7): só a troca que envolve L bloqueia o estorno exato.
  get unidade_mudou() { return t("machinery.aUnidadeDeEstoqueDoProdutoMudou", "a unidade de estoque do Produto mudou desde o abastecimento"); },
});

/** Por que a atividade, o setor ou a área não vale (`ABASTECIMENTO_VINCULO_INVALIDO`, D-PROD-760). */
const VINCULO_INVALIDO = /** @type {Record<string, string>} */ ({
  get maquina_fora_do_servico() { return t("machinery.aMaquinaJaSaiuDestaAtividade", "A máquina já saiu desta atividade. Nada foi gravado."); },
  get servico_concluido() { return t("machinery.aAtividadeJaFoiConcluida", "A atividade já foi concluída. Nada foi gravado."); },
  get data_antes_do_servico() { return t("machinery.aDataEAntesDoInicioDaAtividade", "A data é antes do início da atividade. Nada foi gravado."); },
  get maquina_servico_de_outra_maquina() { return t("machinery.aAtividadeEDeOutraMaquina", "A atividade é de outra máquina. Nada foi gravado."); },
  get area_de_outro_setor() { return t("machinery.aAreaEDeOutroSetor", "A área é de outro setor. Nada foi gravado."); },
});

/**
 * Mensagem dos erros de Abastecimentos (comandos e leituras). Fecha com "Nada
 * foi gravado." onde o servidor garante que nada mudou; o resto cai em
 * `mensagemErroPatrimonio`.
 * @param {unknown} erro
 * @param {string} fallback
 */
export const mensagemErroAbastecimento = (erro, fallback) => {
  const { code, field, reason, details } = lerErroGestao(erro);
  // D-PROD-273 (fatia 4): recusas do recálculo do que veio depois (cancelamento com movimento posterior).
  const recalculo = mensagemRecalculoDaExclusao(code, reason, details);
  if (recalculo) return recalculo;
  switch (code) {
    case 'ABASTECIMENTO_NAO_ENCONTRADO':
      return t("machinery.abastecimentoNaoEncontradoNestaFazendaALista", "Abastecimento não encontrado nesta fazenda. A lista será atualizada.");
    case 'ABASTECIMENTO_STATUS_INVALIDO':
      return t("machinery.esteAbastecimentoJaFoiCanceladoNadaFoi", "Este abastecimento já foi cancelado. Nada foi alterado.");
    // D-PROD-760 — o lançamento único (as duas confirmações viram pergunta na tela; aqui, para os outros caminhos).
    case 'ABASTECIMENTO_REPETIDO':
      return t("machinery.jaHaUmAbastecimentoParecidoNesteDia", "Já há um abastecimento parecido desta máquina neste dia (nº {{numero}}). Nada foi gravado.", { numero: details.numero ?? '' });
    case 'ABASTECIMENTO_CORRECAO_BLOQUEADA':
      return reason === 'posto_externo'
        ? t("machinery.oDePostoExternoNaoSeCorrige", "O de posto externo não se corrige: cancele e lance de novo. Nada foi alterado.")
        : t("machinery.aAtividadeJaFoiConcluidaOAbastecimento", "A atividade já foi concluída: o abastecimento dela não muda mais. Nada foi alterado.");
    case 'ABASTECIMENTO_VINCULO_INVALIDO':
      return VINCULO_INVALIDO[String(reason ?? '')] ?? t("machinery.aAtividadeOSetorOuAAreaNaoVale", "A atividade, o setor ou a área não vale mais. Escolha de novo. Nada foi gravado.");
    case 'ABASTECIMENTO_BEM_INELEGIVEL':
      if (reason === 'natureza_sem_tanque') return t("machinery.esteBemNaoTemTanqueDeCombustivel", "Este bem não tem tanque de combustível. Nada foi gravado.");
      return t("machinery.oBemEstaInativoReativeOAntes", "O bem está inativo: reative-o antes de abastecer. Nada foi gravado.");
    case 'ABASTECIMENTO_TANQUE_INVALIDO':
      if (reason === 'tanque_inativo') return t("machinery.oTanqueEstaInativoNadaFoiGravado", "O tanque está inativo. Nada foi gravado.");
      return t("machinery.oTanqueNaoPertenceMaisAEste", "O tanque não pertence mais a este bem. Nada foi gravado.");
    // D-PROD-162/163: o Produto vem dos Produtos aceitos do tanque; baixa exata na unidade de estoque dele (L; kg para KG e SACO).
    case 'ABASTECIMENTO_PRODUTO_INVALIDO':
      if (reason === 'outra_empresa') return t("machinery.oProdutoEDeOutraFazendaNada", "O Produto é de outra fazenda. Nada foi gravado.");
      if (reason === 'inativo') return t("machinery.oProdutoEstaInativoNadaFoiGravado", "O Produto está inativo. Nada foi gravado.");
      return t("machinery.oProdutoNaoExisteNestaFazendaNada", "O Produto não existe nesta fazenda. Nada foi gravado.");
    case 'ABASTECIMENTO_PRODUTO_NAO_ACEITO':
      return t("machinery.oTanqueEscolhidoNaoAceitaEsteProduto", "O tanque escolhido não aceita este Produto. Marque o Produto nos Produtos aceitos do tanque em Bens Patrimoniais. Nada foi gravado.");
    case 'ABASTECIMENTO_PRODUTO_UNIDADE_INCOMPATIVEL': {
      const unidade = typeof details.unidade === 'string' && details.unidade ? details.unidade : null;
      return (unidade ? t("machinery.oEstoqueDesteProdutoEstaEmNao", "O estoque deste Produto está em {{unidade}}, não em litros (L), quilos (KG) nem sacos (SACO): ele não pode ser abastecido. Nada foi gravado.", { unidade }) : t("machinery.oEstoqueDesteProdutoNaoEstaEm", "O estoque deste Produto não está em litros (L), quilos (KG) nem sacos (SACO): ele não pode ser abastecido. Nada foi gravado."));
    }
    case 'ABASTECIMENTO_LOCAL_INVALIDO':
      return t("machinery.oLocalDeEstoqueNaoExisteMais", "O local de estoque não existe mais ou está inativo. Nada foi gravado.");
    case 'ABASTECIMENTO_EXCEDE_CAPACIDADE':
      // Só conferida para Produto em L (a capacidade do tanque é em litros).
      return t("machinery.aQuantidadeEmLitrosPassaDaCapacidade", "A quantidade em litros passa da capacidade nominal do tanque ({{capacidade_litros}} L). Nada foi gravado.", { capacidade_litros: numeroBr(details.capacidade_litros) });
    case 'ABASTECIMENTO_DATA_FUTURA':
      return t("machinery.aDataEPosteriorAHojeNa", "A data é posterior a hoje na fazenda ({{hoje}}): só abastecimento já feito entra. Nada foi gravado.", { hoje: diaBr(details.hoje) });
    case 'OPERACAO_VALORES_INVALIDOS':
      if (reason === 'quantidade_nao_positiva') return t("machinery.informeUmaQuantidadeMaiorQueZeroNada", "Informe uma quantidade maior que zero. Nada foi gravado.");
      return t("machinery.quantidadeOuCustoAcimaDoLimiteDo", "Quantidade ou custo acima do limite do estoque. Nada foi gravado.");
    case 'ESTOQUE_SALDO_INSUFICIENTE': {
      if (reason === 'estoque_atual_insuficiente') return t("machinery.oEstoqueAtualDoProdutoEMenor", "O estoque atual do Produto é menor que o pedido. Nada foi gravado.");
      // A unidade vem do servidor (prévia); sem ela (baixa do motor), só o número.
      const unidade = unidadeDeEstoque(details.unidade);
      const em = unidade ? ` ${unidade}` : '';
      return t("machinery.saldoInsuficienteDesteProdutoNesteLocalDisponivel", "Saldo insuficiente deste Produto neste local: disponível {{disponivel}}{{em}}, pedido {{solicitado}}{{em}}. Nada foi gravado.", { disponivel: numeroBr(details.disponivel), em, solicitado: numeroBr(details.solicitado) });
    }
    case 'MEDIDOR_LEITURA_INVALIDA':
      if (reason === 'sem_medidor') return t("machinery.esteBemNaoTemMedidorNaoInforme", "Este bem não tem medidor: não informe leitura. Nada foi gravado.");
      if (reason === 'obrigatoria') return t("machinery.informeALeituraDoMedidorNadaFoi", "Informe a leitura do medidor. Nada foi gravado.");
      return mensagemErroPatrimonio(erro, fallback);
    case 'MEDIDOR_LEITURA_REGRESSIVA':
      return t("machinery.aLeituraEMenorQueARegistrada", "A leitura é menor que a registrada em {{data_referencia}} ({{leitura_referencia}}). Nada foi gravado.", { data_referencia: diaBr(details.data_referencia), leitura_referencia: numeroBr(details.leitura_referencia) });
    case 'MEDIDOR_LEITURA_ACIMA_POSTERIOR':
      return t("machinery.aLeituraEMaiorQueARegistrada", "A leitura é maior que a registrada depois, em {{data_posterior}} ({{leitura_posterior}}). Nada foi gravado.", { data_posterior: diaBr(details.data_posterior), leitura_posterior: numeroBr(details.leitura_posterior) });
    case 'ABASTECIMENTO_CANCELAMENTO_BLOQUEADO': {
      const motivo = MOTIVO_CANCELAMENTO_BLOQUEADO[reason ?? ''] ?? t("machinery.oEstoqueDeOrigemMudou", "o estoque de origem mudou");
      return t("machinery.oEstornoExatoNaoESeguroAgora", "O estorno exato não é seguro agora ({{motivo}}). Nada foi alterado.", { motivo });
    }
    case 'IDEMPOTENCY_CONFLICT':
      return t("machinery.esteEnvioUsaUmaChaveJaUsada", "Este envio usa uma chave já usada por outro conteúdo. Recarregue e envie de novo. Nada foi gravado.");
    case 'IDEMPOTENCY_IN_PROGRESS':
      return t("machinery.oMesmoEnvioAindaEstaSendoProcessado", "O mesmo envio ainda está sendo processado. Aguarde e consulte.");
    case 'CONCURRENCY_CONFLICT':
      return t("machinery.outraOperacaoMexeuNoMesmoEstoqueAo", "Outra operação mexeu no mesmo estoque ao mesmo tempo. Repita o mesmo envio (é seguro: não duplica).");
    case 'PATRIMONIO_VERSAO_CONFLITO':
      return t("machinery.oAbastecimentoMudouDesdeQueVoceO", "O abastecimento mudou desde que você o abriu. Recarregue.");
    case 'PRODUTO_NOT_FOUND':
      return t("machinery.produtoNaoEncontradoNestaFazendaEscolhaOutro", "Produto não encontrado nesta fazenda. Escolha outro.");
    case 'REQUEST_VALIDATION_FAILED':
      if (field === 'motivo' && reason === 'motivo_curto') return t("machinery.informeUmMotivoComPeloMenos3", "Informe um motivo com pelo menos 3 caracteres. Nada foi alterado.");
      if (field === 'motivo') return t("machinery.informeOMotivoDoCancelamentoNadaFoi", "Informe o motivo do cancelamento. Nada foi alterado.");
      if (field === 'data_ate' && reason === 'periodo_invertido') return t("common.aDataFinalDoPeriodoEAnterior", "A data final do período é anterior à inicial.");
      return mensagemErroPatrimonio(erro, fallback);
    default:
      return mensagemErroPatrimonio(erro, fallback);
  }
};

/**
 * Mensagem de um BLOQUEIO da prévia (`{code, field, reason, details}`): o mesmo
 * texto do erro, sem o "Nada foi gravado." (a prévia não tenta gravar).
 * @param {{ code?: string, field?: string, reason?: string, details?: Record<string, any> } | null | undefined} bloqueio
 */
export const mensagemDoBloqueioAbastecimento = (bloqueio) =>
  semFechoDeComando(mensagemErroAbastecimento(
    { cause: { code: bloqueio?.code, field: bloqueio?.field, reason: bloqueio?.reason, details: bloqueio?.details ?? {} } },
    t("machinery.haUmaPendenciaQueImpedeAConfirmacao", "Há uma pendência que impede a confirmação."),
  ));

const NAO_ENCONTRADOS = Object.freeze([
  'FAMILIA_PATRIMONIAL_NAO_ENCONTRADA',
  'TIPO_PATRIMONIAL_NAO_ENCONTRADO',
  'BEM_PATRIMONIAL_NAO_ENCONTRADO',
  'ABASTECIMENTO_NAO_ENCONTRADO',
]);

/** O registro aberto não existe mais (ou é de outro escopo): a tela relê a lista. @param {unknown} erro */
export const ehNaoEncontradoPatrimonio = (erro) => NAO_ENCONTRADOS.includes(lerErroGestao(erro).code ?? '');

/** Conflito de versão: outra pessoa gravou antes; a tela relê o registro. @param {unknown} erro */
export const ehConflitoDeVersaoPatrimonio = (erro) => lerErroGestao(erro).code === 'PATRIMONIO_VERSAO_CONFLITO';

/**
 * Conhecimento do produto (D-PROD-604) — FLUXOS DE NEGÓCIO de cada módulo, revisados à mão.
 *
 * O que o catálogo não diz sozinho: a ORDEM dos passos de um serviço do campo (apartar no curral, comprar gado,
 * pagar uma conta), os PRÉ-REQUISITOS e os cuidados para o chat montar os lançamentos certos, um depois do outro.
 *
 * Regras desta lista (o gate confere todas):
 *  - cada passo aponta uma operação que existe no catálogo (`operacao`) ou uma ferramenta de leitura do chat
 *    (`ferramenta`); nada de passo solto;
 *  - cada regra aponta a ORIGEM no código que a faz valer (arquivo e um trecho que está nele), para citar;
 *  - os textos ficam por idioma em `textos` (traduzir = acrescentar um idioma, com o mesmo número de passos e
 *    regras); `gatilhos` são pedaços de palavra, sem acento, que ligam um pedido a este fluxo.
 *
 * Isolamento: conhecer um passo não dá direito de executá-lo. No recorte de cada pessoa, o passo que ela não pode
 * fazer perde a operação e fica marcado como de outro acesso (`conhecimentoProduto.js`).
 */

const PASTO_CATEGORIA = 'backend/src/modules/rebanhoLedger/rebanhoLedgerPastoCategoria.js';
const LEDGER_SERVICE = 'backend/src/modules/rebanhoLedger/rebanhoLedgerService.js';
const LOTE_OPERACIONAL = 'backend/src/modules/rebanhoLedger/rebanhoLedgerLoteOperacional.js';
const LEDGER_TEMPO = 'backend/src/modules/rebanhoLedger/rebanhoLedgerTempo.js';
const MANEJO_COMANDO = 'backend/src/modules/movimentacoesMapa/manejoRebanhoComandoService.js';
const BAIXA_COMANDO = 'backend/src/modules/movimentacoesMapa/manejoBaixaComandoService.js';
const MOTOR_ESTOQUE = 'backend/src/modules/estoqueFisico/estoqueFisicoMotor.js';
const FINANCEIRO = 'backend/src/modules/financeiro/operacaoFinanceiraService.js';
const FINANCEIRO_PLANO = 'backend/src/modules/financeiro/operacaoFinanceiraPlano.js';

/** @param {string} arquivo @param {string} simbolo */
const em = (arquivo, simbolo) => ({ arquivo, simbolo });

const REGRA_FUSO = em(LEDGER_TEMPO, 'EMPRESA_FUSO_NAO_CONFIGURADO');
const TEXTO_FUSO = 'O fuso horário da fazenda precisa estar configurado; sem ele nenhum manejo é gravado.';

/**
 * @typedef {{ operacao?: string, ferramenta?: string }} Passo
 * @typedef {{ rotulo: string, sinonimos: string[], gatilhos: string[], descricao: string, passos: string[], regras: string[], cuidados: string[] }} Textos
 * @typedef {{ id: string, modulo: string, passos: Passo[], regras: Array<{arquivo: string, simbolo: string}>, textos: Record<string, Textos> }} FluxoNegocio
 */

/** @type {ReadonlyArray<FluxoNegocio>} */
export const FLUXOS_NEGOCIO = Object.freeze([
  // ─── Rebanho e manejo ─────────────────────────────────────────────────────
  {
    id: 'rebanho.apartacao',
    modulo: 'rebanho',
    passos: [
      { ferramenta: 'listar_pastos' },
      { ferramenta: 'rebanho_por_pasto' },
      { operacao: 'rebanho.transferencia.confirmar' },
      { ferramenta: 'rebanho_por_pasto' },
      { operacao: 'rebanho.transferencia.confirmar' },
      { ferramenta: 'rebanho_por_pasto' },
      { operacao: 'rebanho.pesagem.confirmar' },
      { operacao: 'rebanho.mudanca_categoria.confirmar' },
    ],
    regras: [
      em(LEDGER_SERVICE, 'area_destino_id'),
      em(PASTO_CATEGORIA, 'REBANHO_DESTINO_IGUAL_ORIGEM'),
      em(PASTO_CATEGORIA, 'REBANHO_SALDO_HISTORICO_NEGATIVO'),
      em(PASTO_CATEGORIA, 'moldeDoGrupo'),
      em(PASTO_CATEGORIA, 'posição da pesagem não está nesta área'),
      em(LOTE_OPERACIONAL, 'MANEJO_SALDO_INSUFICIENTE'),
      em(MANEJO_COMANDO, 'categoria nova igual à atual'),
      REGRA_FUSO,
    ],
    textos: {
      'pt-BR': {
        rotulo: 'Apartação no curral',
        sinonimos: ['apartação', 'apartar', 'aparte', 'apartar o gado', 'separar o lote', 'dividir o lote', 'curral'],
        gatilhos: ['apart', 'curral', 'separar o lote', 'separar o gado', 'dividir o lote', 'dividir o gado'],
        descricao:
          'Juntar o gado no curral, repartir em grupos para pastos diferentes e registrar o peso e a categoria de cada grupo no pasto onde ele ficou.',
        passos: [
          'Achar pelo nome o curral e os pastos de destino. O curral precisa estar cadastrado como pasto.',
          'Ler os grupos que vão para o curral: id do grupo, pasto e cabeças.',
          'Levar ao curral: uma transferência com destino no curral; itens são os grupos de origem e as cabeças de cada um.',
          'Depois que a pessoa confirmar, ler de novo os grupos que estão no curral: no curral o grupo tem outro id.',
          'Distribuir: uma transferência para CADA pasto de destino, saindo dos grupos do curral, com as cabeças daquele pasto.',
          'Depois de confirmadas, ler os grupos de cada pasto de destino: são esses ids que a pesagem e a mudança usam.',
          'Pesar no destino: uma pesagem por pasto, com os grupos daquele pasto e o peso médio de cada um.',
          'Mudar a categoria no destino: uma mudança por pasto, com o grupo daquele pasto, a categoria atual, a nova e as cabeças.',
        ],
        regras: [
          'Cada transferência tem um só pasto de destino; para vários pastos, uma transferência por pasto.',
          'O pasto de destino não pode ser o mesmo da origem.',
          'As cabeças de cada item não podem passar do que o grupo tem naquela data; se passar, nada é gravado.',
          'Na transferência o grupo continua o mesmo (categoria, sexo, origem), mas no pasto de destino ele tem outro id.',
          'A pesagem só aceita grupos que estão naquele pasto.',
          'Pesar ou mudar a categoria de um grupo que ainda não tinha cabeças na data é recusado.',
          'A categoria nova tem de ser uma categoria oficial e diferente da atual.',
          TEXTO_FUSO,
        ],
        cuidados: [
          'Prepare um cartão por vez quando o passo seguinte precisa de ids que só existem depois que a pessoa confirma o anterior.',
          'Use a mesma data em todos os passos, ou datas em ordem: chegada ao curral, saída para o pasto, pesagem e mudança.',
          'Se o curral ou um pasto de destino não existir, diga e pergunte antes; não troque por outro pasto.',
          'Confira a soma: as cabeças distribuídas não podem passar das que chegaram ao curral.',
        ],
      },
    },
  },
  {
    id: 'rebanho.transferencia',
    modulo: 'rebanho',
    passos: [{ ferramenta: 'listar_pastos' }, { ferramenta: 'rebanho_por_pasto' }, { operacao: 'rebanho.transferencia.confirmar' }],
    regras: [
      em(LEDGER_SERVICE, 'area_destino_id'),
      em(PASTO_CATEGORIA, 'REBANHO_DESTINO_IGUAL_ORIGEM'),
      em(PASTO_CATEGORIA, 'REBANHO_AREA_INATIVA'),
      em(PASTO_CATEGORIA, 'REBANHO_SALDO_HISTORICO_NEGATIVO'),
      REGRA_FUSO,
    ],
    textos: {
      'pt-BR': {
        rotulo: 'Mudar o gado de pasto',
        sinonimos: ['transferência', 'transferir', 'mudar de pasto', 'trocar de pasto', 'mover o gado', 'rodízio'],
        gatilhos: ['transferi', 'mudar de pasto', 'mudar o gado', 'mover o gado', 'trocar de pasto', 'passar o gado', 'levar o gado', 'rodizio'],
        descricao: 'Levar cabeças de um ou mais grupos para outro pasto.',
        passos: [
          'Achar o pasto de destino pelo nome.',
          'Ler os grupos de origem: id, pasto e cabeças.',
          'Transferir: destino, data e os itens (grupo e cabeças).',
        ],
        regras: [
          'Um só pasto de destino por transferência.',
          'O destino não pode ser o mesmo pasto da origem.',
          'O pasto de destino precisa estar ativo.',
          'As cabeças não podem passar do que o grupo tem naquela data.',
          TEXTO_FUSO,
        ],
        cuidados: ['Depois da transferência, o grupo no pasto novo tem outro id; leia de novo antes de pesar ou mudar a categoria.'],
      },
    },
  },
  {
    id: 'rebanho.pesagem',
    modulo: 'rebanho',
    passos: [{ ferramenta: 'rebanho_por_pasto' }, { operacao: 'rebanho.pesagem.confirmar' }],
    regras: [em(PASTO_CATEGORIA, 'posição da pesagem não está nesta área'), em(MANEJO_COMANDO, 'lote repetido na pesagem'), em(MANEJO_COMANDO, 'peso deve ser número positivo'), REGRA_FUSO],
    textos: {
      'pt-BR': {
        rotulo: 'Pesar o gado',
        sinonimos: ['pesagem', 'pesar', 'peso médio'],
        gatilhos: ['pesag', 'pesar o', 'pesar os', 'pesei', 'pesamos'],
        descricao: 'Registrar o peso médio de grupos de um pasto.',
        passos: ['Ler os grupos do pasto: id e cabeças.', 'Pesar: o pasto, a data e uma linha por grupo com o peso médio em kg.'],
        regras: ['Só grupos que estão naquele pasto.', 'Cada grupo aparece uma vez só na pesagem.', 'O peso é um número positivo.', TEXTO_FUSO],
        cuidados: ['Grupos de pastos diferentes vão em pesagens separadas, uma por pasto.'],
      },
    },
  },
  {
    id: 'rebanho.mudanca_categoria',
    modulo: 'rebanho',
    passos: [{ ferramenta: 'rebanho_por_pasto' }, { operacao: 'rebanho.mudanca_categoria.confirmar' }],
    regras: [
      em(MANEJO_COMANDO, 'categoria nova fora das categorias oficiais'),
      em(MANEJO_COMANDO, 'categoria nova igual à atual'),
      em(MANEJO_COMANDO, 'MANEJO_CATEGORIA_AMBIGUA'),
      em(LOTE_OPERACIONAL, 'MANEJO_SALDO_INSUFICIENTE'),
      REGRA_FUSO,
    ],
    textos: {
      'pt-BR': {
        rotulo: 'Mudar a categoria dos animais',
        sinonimos: ['mudança de categoria', 'trocar categoria', 'reclassificar', 'desmama'],
        gatilhos: ['mudar a categoria', 'mudar categoria', 'mudanca de categoria', 'trocar a categoria', 'trocar categoria', 'reclassific', 'desmam'],
        descricao: 'Passar cabeças de um grupo para outra categoria, por exemplo quando o bezerro desmamado muda de categoria.',
        passos: ['Ler os grupos do pasto: id, categoria e cabeças.', 'Mudar: o pasto, a data e uma linha por grupo com a categoria atual, a nova e as cabeças.'],
        regras: [
          'A categoria nova tem de ser uma das categorias oficiais.',
          'A categoria nova tem de ser diferente da atual.',
          'Se houver mais de uma categoria de manejo ativa para a mesma categoria, a pessoa escolhe qual.',
          'O grupo precisa ter as cabeças naquela data.',
          TEXTO_FUSO,
        ],
        cuidados: ['Uma mudança por pasto: grupos de pastos diferentes vão em mudanças separadas.'],
      },
    },
  },
  {
    id: 'rebanho.nascimento',
    modulo: 'rebanho',
    passos: [{ ferramenta: 'listar_pastos' }, { operacao: 'rebanho.nascimento.confirmar' }],
    regras: [em(MANEJO_COMANDO, 'sexo deve ser Macho ou Fêmea'), em(MANEJO_COMANDO, 'categoria da mãe obrigatória'), REGRA_FUSO],
    textos: {
      'pt-BR': {
        rotulo: 'Registrar nascimentos',
        sinonimos: ['nascimento', 'nasceu', 'parição', 'bezerro novo'],
        gatilhos: ['nasc', 'pariu', 'paricao', 'bezerro novo', 'bezerros novos'],
        descricao: 'Lançar os bezerros que nasceram num pasto.',
        passos: ['Achar o pasto pelo nome.', 'Registrar: o pasto, a data e uma linha por sexo e categoria da mãe, com a quantidade.'],
        regras: ['O sexo é Macho ou Fêmea.', 'A categoria da mãe é obrigatória.', TEXTO_FUSO],
        cuidados: [],
      },
    },
  },
  {
    id: 'rebanho.morte',
    modulo: 'rebanho',
    passos: [{ ferramenta: 'rebanho_por_pasto' }, { operacao: 'rebanho.morte.confirmar' }],
    regras: [em(BAIXA_COMANDO, 'BAIXA_SALDO_INSUFICIENTE'), REGRA_FUSO],
    textos: {
      'pt-BR': {
        rotulo: 'Registrar morte de animais',
        sinonimos: ['morte', 'morreu', 'óbito', 'perda de animal'],
        gatilhos: ['morte', 'morreu', 'morreram', 'obito'],
        descricao: 'Dar baixa nas cabeças que morreram num pasto.',
        passos: ['Ler as categorias e cabeças do pasto.', 'Registrar: o pasto, a data e uma linha por categoria com a quantidade e a causa.'],
        regras: ['A categoria precisa ter cabeças suficientes nos grupos ativos do pasto.', TEXTO_FUSO],
        cuidados: [],
      },
    },
  },
  {
    id: 'rebanho.abate',
    modulo: 'rebanho',
    passos: [{ ferramenta: 'rebanho_por_pasto' }, { operacao: 'rebanho.abate.confirmar' }],
    regras: [em(BAIXA_COMANDO, 'BAIXA_SALDO_INSUFICIENTE'), REGRA_FUSO],
    textos: {
      'pt-BR': {
        rotulo: 'Registrar abate',
        sinonimos: ['abate', 'abater', 'frigorífico'],
        gatilhos: ['abate', 'abater', 'frigorifico'],
        descricao: 'Dar baixa nas cabeças que saíram de um pasto para o abate.',
        passos: ['Ler as categorias e cabeças do pasto.', 'Registrar: o pasto, a data e uma linha por categoria com a quantidade, os pesos e o destino.'],
        regras: ['A categoria precisa ter cabeças suficientes nos grupos ativos do pasto.', TEXTO_FUSO],
        cuidados: [],
      },
    },
  },
  {
    id: 'rebanho.compra_animais',
    modulo: 'rebanho',
    passos: [{ ferramenta: 'listar_pastos' }, { operacao: 'financeiro.opcoes_parceiros.consultar' }, { operacao: 'cadastros.lote.criar' }],
    regras: [
      em('backend/src/modules/lotes/compraDaEntrada.js', 'por_arroba'),
      em('backend/src/modules/lotes/contaAPagarDaEntrada.js', 'criarRascunhoNaTransacao'),
      em('backend/src/modules/lotes/contaAPagarDaEntrada.js', 'fornecedor cadastrado'),
    ],
    textos: {
      'pt-BR': {
        rotulo: 'Entrada de animais (compra ou transferência)',
        sinonimos: ['compra de gado', 'entrada de animais', 'comprar gado', 'chegada de gado'],
        gatilhos: ['compra de gado', 'comprei gado', 'compra de animais', 'entrada de animais', 'entrada de gado', 'chegou gado', 'comprei boi', 'comprei bezerr', 'comprei novilh'],
        descricao: 'Lançar os animais que chegaram à fazenda, com o pasto onde ficam e, na compra, o preço e o pagamento.',
        passos: [
          'Achar o pasto de destino pelo nome.',
          'Achar o fornecedor (vendedor); se não existir, cadastrar antes.',
          'Lançar a entrada: tipo, data, pasto de destino, uma linha por categoria com as cabeças e, na compra, o preço e o pagamento.',
        ],
        regras: [
          'O preço vai numa forma só: por cabeça, por arroba, por kg ou total; as outras são calculadas.',
          'Na compra com pagamento, a conta a pagar nasce junto com a entrada; não lance a mesma conta de novo no financeiro.',
          'Para gerar a conta a pagar, o fornecedor precisa estar cadastrado e a natureza ser informada.',
        ],
        cuidados: ['Depois da entrada, o gado já está no pasto: transferência, pesagem e mudança usam os grupos lidos de novo.'],
      },
    },
  },

  // ─── Estoque ──────────────────────────────────────────────────────────────
  {
    id: 'estoque.compra_produto',
    modulo: 'estoque',
    passos: [
      { operacao: 'estoque.opcoes_produtos.consultar' },
      { operacao: 'estoque.opcoes_locais.consultar' },
      { operacao: 'estoque.opcoes_fornecedores.consultar' },
      { operacao: 'estoque.motivos_entrada.consultar' },
      { operacao: 'estoque.entrada.confirmar' },
    ],
    regras: [em(FINANCEIRO, 'documento_de_entrada_manual'), em(FINANCEIRO_PLANO, 'efeito_fisico_confirmado')],
    textos: {
      'pt-BR': {
        rotulo: 'Compra de produto (entrada no estoque)',
        sinonimos: ['entrada de estoque', 'compra de produto', 'nota de compra', 'chegou mercadoria'],
        gatilhos: ['entrada de estoque', 'entrada no estoque', 'compra de produto', 'comprei produto', 'nota fiscal', 'chegou mercadoria', 'chegou produto', 'chegou o adubo', 'chegou a racao'],
        descricao: 'Pôr no estoque o produto que chegou, no depósito certo, com o fornecedor e o motivo da entrada.',
        passos: [
          'Achar o produto, com o id e a unidade.',
          'Achar o depósito onde o produto vai ficar.',
          'Achar o fornecedor.',
          'Achar o motivo da entrada (compra, implantação…).',
          'Lançar a entrada com os itens, quantidades e valores.',
        ],
        regras: [
          'Escolha UM caminho: a compra lançada no financeiro com produto já dá a entrada no estoque; se a entrada manual já existe, no financeiro lance só o pagamento (sem produtos).',
          'No financeiro com produto, a pessoa declara que a mercadoria já chegou e informa o dia do recebimento.',
        ],
        cuidados: ['Pergunte se a compra também vai para o financeiro antes de lançar, para não dar entrada duas vezes.'],
      },
    },
  },
  {
    id: 'estoque.saida',
    modulo: 'estoque',
    passos: [
      { operacao: 'estoque.opcoes_produtos.consultar' },
      { operacao: 'estoque.opcoes_locais.consultar' },
      { operacao: 'estoque.saldo.consultar' },
      { operacao: 'estoque.motivos_saida.consultar' },
      { operacao: 'estoque.saida.confirmar' },
    ],
    regras: [em(MOTOR_ESTOQUE, 'ESTOQUE_SALDO_INSUFICIENTE'), em('backend/src/modules/processosArea/apontamentoAvulsoService.js', 'prepararEstoque')],
    textos: {
      'pt-BR': {
        rotulo: 'Saída de produto do estoque',
        sinonimos: ['saída de estoque', 'baixa de estoque', 'consumo', 'tirar do estoque'],
        gatilhos: ['saida de estoque', 'saida do estoque', 'baixa de estoque', 'baixa no estoque', 'tirar do estoque', 'consumo de'],
        descricao: 'Baixar do estoque o produto que foi usado, perdido ou consumido.',
        passos: [
          'Achar o produto.',
          'Achar o depósito: só os que têm o produto.',
          'Conferir o saldo do produto no depósito.',
          'Achar o motivo da saída (consumo, perda…).',
          'Lançar a saída com os itens e as quantidades.',
        ],
        regras: [
          'A quantidade não pode passar do saldo do produto no depósito; se passar, nada é gravado.',
          'Produto usado numa atividade no pasto sai pela própria atividade; não lance a saída de novo.',
        ],
        cuidados: [],
      },
    },
  },
  {
    id: 'estoque.inventario',
    modulo: 'estoque',
    passos: [{ operacao: 'estoque.opcoes_locais.consultar' }, { operacao: 'estoque.ajustes.saldo.consultar' }, { operacao: 'estoque.ajuste.confirmar' }],
    regras: [em('backend/src/catalogoSistema/modulos/estoque.js', 'estoque.ajustes.saldo.consultar')],
    textos: {
      'pt-BR': {
        rotulo: 'Inventário (contagem do estoque)',
        sinonimos: ['inventário', 'contagem', 'ajuste de estoque', 'sobra', 'falta'],
        gatilhos: ['inventario', 'contagem', 'ajuste de estoque', 'ajuste no estoque', 'conferencia do estoque', 'sobrou', 'faltou'],
        descricao: 'Acertar o estoque de um depósito pelo que foi contado.',
        passos: ['Achar o depósito.', 'Ler o saldo do depósito para a contagem.', 'Lançar o ajuste com o que foi contado.'],
        regras: ['A contagem é comparada com o saldo do depósito lido na hora; a diferença vira sobra ou falta.'],
        cuidados: [],
      },
    },
  },
  {
    id: 'estoque.corrigir',
    modulo: 'estoque',
    passos: [
      { operacao: 'estoque.entradas.consultar' },
      { operacao: 'estoque.entradas.detalhar' },
      { operacao: 'estoque.entrada.excluir' },
      { operacao: 'estoque.saidas.consultar' },
      { operacao: 'estoque.saidas.detalhar' },
      { operacao: 'estoque.saida.excluir' },
    ],
    regras: [em('backend/src/modules/estoqueEntradas/entradaEstoqueService.js', 'ENTRADA_ESTOQUE_VERSAO_CONFLITO')],
    textos: {
      'pt-BR': {
        rotulo: 'Corrigir um lançamento do estoque',
        sinonimos: ['corrigir estoque', 'excluir entrada', 'excluir saída', 'lancei errado'],
        gatilhos: ['lancei errado', 'lancamento errado', 'corrigir a entrada', 'corrigir a saida', 'excluir a entrada', 'excluir a saida'],
        descricao: 'Excluir a entrada ou a saída errada, com motivo, e lançar de novo do jeito certo.',
        passos: [
          'Achar a entrada lançada.',
          'Ler a entrada inteira: itens e versão.',
          'Excluir a entrada com o motivo (o saldo volta).',
          'Achar a saída lançada.',
          'Ler a saída inteira: itens e versão.',
          'Excluir a saída com o motivo (o produto volta ao saldo).',
        ],
        regras: ['A exclusão usa a versão lida; se o lançamento mudou depois da leitura, leia de novo.'],
        cuidados: ['Depois de excluir, lance de novo pelo fluxo de entrada ou de saída.'],
      },
    },
  },

  // ─── Financeiro ───────────────────────────────────────────────────────────
  {
    id: 'financeiro.conta',
    modulo: 'financeiro',
    passos: [
      { operacao: 'financeiro.opcoes_parceiros.consultar' },
      { operacao: 'financeiro.opcoes_naturezas.consultar' },
      { operacao: 'financeiro.opcoes_centros_custo.consultar' },
      { operacao: 'financeiro.criar' },
      { operacao: 'financeiro.previa' },
      { operacao: 'financeiro.detalhar' },
      { operacao: 'financeiro.confirmar' },
    ],
    regras: [
      em(FINANCEIRO, 'PERFIL_FINANCEIRO_NAO_CONFIGURADO'),
      em(FINANCEIRO, 'FINANCEIRO_DATA_FUTURA'),
      em(FINANCEIRO, 'OPERACAO_VERSAO_CONFLITO'),
      em(FINANCEIRO_PLANO, 'lançamento COM produtos exige ao menos 1 item'),
      em(FINANCEIRO, 'documento_de_entrada_manual'),
    ],
    textos: {
      'pt-BR': {
        rotulo: 'Conta a pagar ou a receber',
        sinonimos: ['conta a pagar', 'conta a receber', 'despesa', 'receita', 'boleto', 'lançamento financeiro'],
        gatilhos: ['conta a pagar', 'conta a receber', 'contas a pagar', 'contas a receber', 'despesa', 'receita', 'boleto', 'lancamento financeiro'],
        descricao: 'Lançar uma despesa ou receita: primeiro como rascunho, depois a prévia e a confirmação, que gera os títulos.',
        passos: [
          'Achar o parceiro (fornecedor para pagar, cliente para receber).',
          'Achar a natureza (despesa ou receita).',
          'Achar o centro de custo, quando houver.',
          'Criar o rascunho: ainda sem títulos e sem estoque.',
          'Ver a prévia: o que a confirmação vai gravar e o que a impede.',
          'Ler o lançamento para pegar a versão.',
          'Confirmar com a versão lida: gera os títulos e, se tiver produto, a entrada ou saída do estoque.',
        ],
        regras: [
          'A empresa precisa ter o perfil financeiro configurado.',
          'Só entra fato já ocorrido: data posterior a hoje é recusada.',
          'Se o rascunho mudou depois da leitura, leia de novo antes de confirmar.',
          'Com produtos, o lançamento precisa de itens; sem produtos, do valor.',
          'Se a mercadoria já entrou por uma entrada manual do estoque, lance só o pagamento, sem produtos.',
        ],
        cuidados: ['Rascunho não é conta: só depois da confirmação existem os títulos para pagar ou receber.'],
      },
    },
  },
  {
    id: 'financeiro.baixa',
    modulo: 'financeiro',
    passos: [{ operacao: 'financeiro.consultar' }, { operacao: 'financeiro.detalhar' }, { operacao: 'financeiro.liquidar' }],
    regras: [em(FINANCEIRO, 'TITULO_NAO_LIQUIDAVEL'), em(FINANCEIRO, 'LIQUIDACAO_EXCEDE_SALDO')],
    textos: {
      'pt-BR': {
        rotulo: 'Pagar ou receber um título (baixa)',
        sinonimos: ['baixa', 'pagamento', 'recebimento', 'quitar', 'liquidar'],
        gatilhos: ['paguei', 'recebi', 'dar baixa', 'baixa do titulo', 'baixa da conta', 'quitar', 'quitei', 'liquidar'],
        descricao: 'Registrar o pagamento ou o recebimento de uma parcela, total ou parcial.',
        passos: ['Achar o lançamento.', 'Ler o lançamento: os títulos (parcelas) com o id e o saldo.', 'Dar baixa no título: valor, data e forma de pagamento.'],
        regras: ['Só título em aberto recebe baixa.', 'O valor não pode passar do saldo do título.'],
        cuidados: ['Se a conta ainda é rascunho, ela precisa ser confirmada antes; sem confirmação não há título.'],
      },
    },
  },
  {
    id: 'financeiro.cancelar',
    modulo: 'financeiro',
    passos: [{ operacao: 'financeiro.detalhar' }, { operacao: 'financeiro.estornar_liquidacao' }, { operacao: 'financeiro.cancelar' }],
    regras: [em(FINANCEIRO, 'OPERACAO_COM_LIQUIDACOES'), em(FINANCEIRO, 'LIQUIDACAO_JA_ESTORNADA')],
    textos: {
      'pt-BR': {
        rotulo: 'Cancelar um lançamento financeiro',
        sinonimos: ['cancelar conta', 'estornar', 'estorno', 'desfazer pagamento'],
        gatilhos: ['cancelar o lancamento', 'cancelar a conta', 'estornar', 'estorno', 'desfazer o pagamento', 'desfazer a baixa'],
        descricao: 'Desfazer um lançamento confirmado: primeiro as baixas, depois o lançamento.',
        passos: ['Ler o lançamento: títulos e baixas.', 'Estornar cada baixa, com motivo.', 'Cancelar o lançamento, com motivo (desfaz títulos e estoque).'],
        regras: ['Lançamento com baixa ativa não cancela: estorne as baixas antes.', 'Baixa já estornada não estorna de novo.'],
        cuidados: [],
      },
    },
  },

  // ─── Abastecimento ────────────────────────────────────────────────────────
  {
    id: 'abastecimento.abastecer',
    modulo: 'abastecimento',
    passos: [
      { operacao: 'abastecimento.opcoes_formulario.consultar' },
      { operacao: 'abastecimento.previa' },
      { operacao: 'abastecimento.confirmar' },
    ],
    regras: [
      em('backend/src/modules/patrimonio/abastecimentoPlano.js', 'ESTOQUE_SALDO_INSUFICIENTE'),
      em('backend/src/modules/processosArea/abastecimentoNoDiario.js', 'lancarNoDiario'),
      em('backend/src/modules/patrimonio/abastecimentoVinculos.js', 'area_de_outro_setor'),
    ],
    textos: {
      'pt-BR': {
        rotulo: 'Abastecer máquina ou veículo',
        sinonimos: ['abastecimento', 'abastecer', 'diesel', 'combustível'],
        gatilhos: ['abastec', 'diesel', 'combustivel', 'gasolina'],
        descricao: 'Lançar o combustível que entrou numa máquina, baixando do depósito de onde saiu.',
        passos: [
          'Achar a máquina, o combustível e o depósito de onde ele sai (uma consulta só; ela também traz quem abasteceu, a atividade, o setor e a área).',
          'Ver a prévia: saldo, quantidade e avisos, sem gravar.',
          'Confirmar o abastecimento.',
        ],
        regras: [
          'O depósito precisa ter saldo do produto; sem saldo, nada é gravado.',
          'É um registro só: o abastecimento lançado no mapa aparece no menu Abastecimentos, e o do menu com a atividade aparece no mapa.',
          'Responsável, atividade, setor e área são opcionais; o setor é escolhido antes da área.',
        ],
        cuidados: [],
      },
    },
  },

  // ─── Atividades do campo ──────────────────────────────────────────────────
  {
    id: 'atividades.lancar',
    modulo: 'cadastros',
    passos: [
      { ferramenta: 'listar_pastos' },
      { operacao: 'estoque.opcoes_produtos.consultar' },
      { operacao: 'estoque.opcoes_locais.consultar' },
      { operacao: 'cadastros.atividade.confirmar' },
    ],
    regras: [em('backend/src/modules/processosArea/apontamentoAvulsoService.js', 'prepararEstoque'), em(MOTOR_ESTOQUE, 'ESTOQUE_SALDO_INSUFICIENTE')],
    textos: {
      'pt-BR': {
        rotulo: 'Lançar atividade no pasto',
        sinonimos: ['atividade', 'roçada', 'adubação', 'aplicação', 'pulverização', 'reforma de pasto'],
        gatilhos: ['atividade', 'rocada', 'rocar', 'adubacao', 'adubar', 'pulveriz', 'aplicacao de', 'reforma de pasto', 'reformar o pasto'],
        descricao: 'Lançar um serviço feito num pasto, com os produtos, máquinas e mão de obra usados.',
        passos: [
          'Achar o pasto pelo nome.',
          'Achar os produtos usados, se houver.',
          'Achar o depósito de cada produto: só os que têm o produto.',
          'Lançar a atividade: tipo, data, pasto e, se houver, produtos, máquinas e mão de obra.',
        ],
        regras: ['Cada produto da atividade sai do estoque junto com ela.', 'O depósito precisa ter saldo do produto; sem saldo, nada é gravado.'],
        cuidados: ['Não lance uma saída de estoque separada para o produto da atividade.'],
      },
    },
  },
  {
    id: 'atividades.leitura_cocho',
    modulo: 'cadastros',
    passos: [{ ferramenta: 'leituras_cocho_recentes' }, { operacao: 'cadastros.leitura_cocho.confirmar' }],
    regras: [em('backend/src/modules/leiturasCocho/leituraCochoService.js', 'ESCORES')],
    textos: {
      'pt-BR': {
        rotulo: 'Leitura de cocho',
        sinonimos: ['leitura de cocho', 'cocho', 'escore de cocho', 'suplementação'],
        gatilhos: ['leitura de cocho', 'cocho'],
        descricao: 'Lançar a nota do cocho de um ponto de suplementação num dia.',
        passos: ['Ver as leituras recentes do ponto.', 'Lançar a leitura: o ponto, a data e o escore.'],
        regras: ['O escore é Vazio, Adequado ou Cheio.'],
        cuidados: [],
      },
    },
  },
]);

/**
 * MAK Studio dentro do MAIKE — o que uma definição pode citar do MAIKE. Lista fechada, em código revisado: nem a pessoa
 * nem a IA acrescentam um item daqui. O servidor tem, para cada item, a leitura ou o serviço oficial correspondente.
 * É o ÚNICO arquivo do Studio que conhece o MAIKE: em outro sistema, troca-se só este catálogo.
 *
 * Os códigos dos cadastros e das operações são os do catálogo do sistema (`backend/src/catalogoSistema`): hoje ele já
 * declara `bem_patrimonial`, `local_estoque` e `produto`; os outros entram lá com o mesmo código daqui.
 */

/**
 * Cadastros do sistema que um campo `vinculo` pode apontar.
 *  - `tela`: a tela de origem; sem permissão nela, a pessoa não vê a lista (a não ser que a definição diga `so_nome`,
 *    uma escolha explícita de quem administra, e então só o nome aparece);
 *  - `dados`: o que se pode copiar do cadastro escolhido para outro campo do registro;
 *  - `listas`: listas que dependem do cadastro escolhido (ex.: os combustíveis que a máquina aceita).
 *  - `nomes`: como o sistema já chama os campos dele; um campo novo não repete nenhum;
 *  - `extensivel`: aceita campos a mais, criados no Studio (D-PROD-748); o valor fica na coluna `extras` do cadastro.
 * @type {Readonly<Record<string, import('../catalogo.js').AlvoNativo>>}
 */
const ALVOS = Object.freeze({
  empresa: { nome: 'Fazenda ou empresa', tela: 'EMPRESA', porEmpresa: false, dados: {}, listas: {}, estado: 'funcional' },
  setor: {
    nome: 'Propriedade ou setor', tela: 'SETORES', porEmpresa: true, dados: {}, listas: {}, extensivel: true, estado: 'funcional',
    nomes: ['Nome do Setor/Fazenda', 'Nome', 'Sigla', 'Tipo', 'Responsável', 'Telefone', 'Área Total (ha)', 'Capacidade (animais)', 'Endereço', 'Cidade', 'Estado', 'Observações', 'Ativo'],
  },
  parceiro: {
    nome: 'Parceiro', tela: 'PARCEIROS', porEmpresa: true, dados: {}, listas: {}, extensivel: true, estado: 'funcional',
    nomes: ['Nome', 'Nº', 'Tipo de pessoa', 'CPF', 'CNPJ', 'RG', 'Data de nascimento', 'Razão social', 'Inscrição estadual', 'Papéis', 'Tipo do funcionário', 'Cargo', 'Custo por hora', 'Custo por diária', 'Telefone', 'E-mail', 'Responsável', 'Endereço', 'Cidade', 'Estado', 'CEP', 'Observações', 'Ativo'],
  },
  produto: {
    nome: 'Produto', tela: 'PRODUTOS', porEmpresa: true, dados: { unidade: { nome: 'Unidade de estoque', base: 'texto' } }, listas: {}, extensivel: true, estado: 'funcional',
    nomes: ['Nome do Produto', 'Tipo de Uso', 'Código Interno', 'Código de Barras', 'Categoria', 'Unidade de Medida', 'Marca', 'Descrição', 'Estoque Mínimo', 'Estoque Atual', 'Carência (dias)', 'Quantidade por implemento cheio', 'Unidade do implemento', 'Observações', 'Controla lote', 'Controla validade', 'Ativo', 'Conversão de unidades'],
  },
  local_estoque: { nome: 'Depósito', tela: 'LOCAIS', porEmpresa: false, dados: {}, listas: {}, extensivel: true, estado: 'funcional', nomes: ['Nome', 'Nº', 'Capacidade', 'Descrição', 'Ativo'] },
  bem_patrimonial: {
    nome: 'Máquina, veículo ou implemento', tela: 'PATRIMONIO_BENS', porEmpresa: true,
    dados: { placa: { nome: 'Placa', base: 'texto' }, medidor: { nome: 'Medidor atual', base: 'numero' }, codigo_frota: { nome: 'Código de frota', base: 'texto' } },
    listas: { combustiveis: { nome: 'Combustíveis aceitos', alvo: 'produto' } }, extensivel: true, estado: 'funcional',
    nomes: ['Nome', 'Código de frota', 'Nº patrimonial', 'Tipo de bem', 'Tipo', 'Situação', 'Propriedade', 'Proprietário', 'Responsável', 'Centro de custo', 'Marca', 'Modelo', 'Ano de fabricação', 'Ano do modelo', 'Número de série', 'Chassi', 'Potência', 'Placa', 'UF da placa', 'Renavam', 'Material', 'Ano de conclusão', 'Compatibilidade', 'Especificações', 'Observações', 'Medidor', 'Custo por hora/km', 'Tanques', 'Leva produto', 'Quanto cabe no tanque', 'Data de aquisição', 'Valor de aquisição', 'Fornecedor', 'Depreciação'],
  },
  area: { nome: 'Área ou pasto', tela: 'MAPA_GERAL', porEmpresa: true, dados: { hectares: { nome: 'Hectares', base: 'numero' } }, listas: {}, estado: 'funcional' },
  ponto_mapa: { nome: 'Ponto do mapa', tela: 'MAPA_GERAL', porEmpresa: true, dados: {}, listas: {}, estado: 'funcional' },
  centro_custo: { nome: 'Centro de custo', tela: 'CENTROS_CUSTO', porEmpresa: true, dados: {}, listas: {}, estado: 'funcional' },
  centro_resultado: { nome: 'Centro de resultado', tela: 'CENTROS_RESULTADO', porEmpresa: true, dados: {}, listas: {}, estado: 'funcional' },
  categoria_financeira: { nome: 'Categoria financeira', tela: 'NATUREZAS_FINANCEIRAS', porEmpresa: true, dados: {}, listas: {}, estado: 'funcional' },
  usuario: { nome: 'Usuário do sistema', tela: 'EMPRESA', porEmpresa: false, dados: {}, listas: {}, estado: 'funcional' },
  lote: { nome: 'Lote do rebanho', tela: 'LOTES', porEmpresa: true, dados: {}, listas: {}, estado: 'preparado' },
  animal: { nome: 'Animal', tela: 'LOTES', porEmpresa: true, dados: {}, listas: {}, estado: 'preparado' },
});

/**
 * Integrações que um módulo pode pedir. `parametros` são as informações que a definição liga a campos (ou a um valor
 * fixo). `modo: 'simulado'` = o pedido é conferido, gravado e pode ser desfeito, mas NENHUM lançamento é criado no
 * módulo de destino. `proposta` = o servidor sabe deixar o lançamento pronto para uma pessoa confirmar; enquanto o destino
 * não estiver ligado nele (`efeitoLigado`), vale como simulado.
 * @type {Readonly<Record<string, import('../catalogo.js').IntegracaoDeclarada>>}
 */
const INTEGRACOES = Object.freeze({
  'financeiro.receita': {
    nome: 'Gerar receita no Financeiro', destino: 'Lançamentos financeiros', operacao: 'financeiro.criar', modo: 'simulado',
    parametros: {
      valor: { nome: 'Valor', base: 'numero', obrigatorio: true }, data: { nome: 'Data', base: 'data', obrigatorio: true },
      descricao: { nome: 'Descrição', base: 'texto' }, parceiro: { nome: 'Parceiro', base: 'vinculo', alvo: 'parceiro' },
    },
  },
  'financeiro.despesa': {
    nome: 'Gerar despesa no Financeiro', destino: 'Lançamentos financeiros', operacao: 'financeiro.criar', modo: 'simulado',
    parametros: {
      valor: { nome: 'Valor', base: 'numero', obrigatorio: true }, data: { nome: 'Data', base: 'data', obrigatorio: true },
      descricao: { nome: 'Descrição', base: 'texto' }, parceiro: { nome: 'Parceiro', base: 'vinculo', alvo: 'parceiro' },
    },
  },
  'estoque.saida': {
    nome: 'Dar saída no Estoque', destino: 'Movimentos de estoque', operacao: 'estoque.saida.confirmar', modo: 'proposta',
    parametros: {
      produto: { nome: 'Produto', base: 'vinculo', alvo: 'produto', obrigatorio: true }, deposito: { nome: 'Depósito', base: 'vinculo', alvo: 'local_estoque', obrigatorio: true },
      quantidade: { nome: 'Quantidade', base: 'numero', obrigatorio: true }, data: { nome: 'Data', base: 'data' },
      motivo: { nome: 'Motivo da saída', base: 'texto' },
    },
  },
  'manutencao.tarefa': {
    nome: 'Abrir tarefa de manutenção', destino: 'Tarefas', operacao: null, modo: 'simulado',
    parametros: {
      maquina: { nome: 'Máquina', base: 'vinculo', alvo: 'bem_patrimonial', obrigatorio: true }, descricao: { nome: 'O que fazer', base: 'texto', obrigatorio: true },
      data: { nome: 'Data', base: 'data' },
    },
  },
});

/** Telas do sistema que um aplicativo pode abrir (página do app → linha de permissão que a pessoa precisa ter). */
const TELAS = Object.freeze({
  Inicio: { nome: 'Início', tela: null },
  MapaGeral: { nome: 'Mapa Geral', tela: 'MAPA_GERAL' },
  LancarAtividade: { nome: 'Lançar atividade', tela: 'LANCAR_ATIVIDADE' },
  Abastecimentos: { nome: 'Abastecimentos', tela: 'PATRIMONIO_ABASTECIMENTOS' },
  BensPatrimoniais: { nome: 'Máquinas e bens', tela: 'PATRIMONIO_BENS' },
  Estoque: { nome: 'Estoque', tela: 'ESTOQUE' },
  Produtos: { nome: 'Produtos', tela: 'PRODUTOS' },
  Parceiros: { nome: 'Parceiros', tela: 'PARCEIROS' },
});

/** Ícones que a definição pode citar: a chave do significado, nunca o nome do desenho (R17). */
const ICONES = Object.freeze(['mapa', 'manejo', 'suporte-mapa', 'gestao-rural', 'patrimonio', 'administracao']);

/** @type {import('../catalogo.js').CatalogoDoHospedeiro} */
export const CATALOGO_DO_MAIKE = Object.freeze({ id: 'maike', alvos: ALVOS, integracoes: INTEGRACOES, telas: TELAS, icones: ICONES });

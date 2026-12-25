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
 * Os lançamentos (D-PROD-875) só aceitam campos a mais: ficam em `preparado` para nenhum campo apontar para eles.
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
  abastecimento: {
    nome: 'Abastecimento', tela: 'PATRIMONIO_ABASTECIMENTOS', porEmpresa: true, dados: {}, listas: {}, extensivel: true, estado: 'preparado',
    nomes: ['Nº', 'Data', 'Responsável', 'Máquina', 'Máquina/Veículo', 'Atividade', 'Setor', 'Área', 'Horímetro', 'Hodômetro', 'Medidor', 'Combustível', 'Produto', 'Saiu de', 'Litros', 'Quantidade', 'Completou o tanque', 'Tanque', 'Tanque cheio', 'Observação', 'Situação', 'Custo', 'Referência', 'Origem', 'Centro de custo', 'Leitura anterior', 'Avanço do medidor', 'Intervalo confiável', 'Lote'],
  },
  atividade: {
    nome: 'Atividade', tela: 'LANCAR_ATIVIDADE', porEmpresa: true, dados: {}, listas: {}, extensivel: true, estado: 'preparado',
    nomes: ['Data', 'Atividade', 'Operação', 'Tipo de atividade', 'Onde foi feita', 'Pasto', 'Área', 'Setor', 'Centro de custo', 'Quantidade', 'Feito', 'O que foi feito', 'Observação', 'Operador', 'Operador responsável', 'Produto', 'Produtos', 'Insumos', 'Depósito', 'Lote', 'Unidade', 'Máquina', 'Máquinas', 'Implemento', 'Leitura inicial', 'Leitura final', 'Horas', 'Diárias', 'Serviço', 'Mão de obra', 'Funcionário', 'Pessoa', 'Custo', 'Etapa', 'Planejamento', 'Terminou a etapa', 'Situação', 'Lançado por'],
  },
  entrada_animais: {
    nome: 'Entrada de animais', tela: 'LOTES', porEmpresa: true, dados: {}, listas: {}, extensivel: true, estado: 'preparado',
    nomes: ['Entrada', 'Nº da entrada', 'Data de entrada', 'Setor', 'Área de entrada', 'Lote operacional', 'Cabeças', 'Categoria', 'Categoria de manejo', 'Sexo', 'Peso médio', 'Peso na origem', 'Peso chegada', 'Raça', 'Idade média', 'Sistema produtivo', 'Tipo de entrada', 'Motivo', 'Motivo do ajuste', 'Fornecedor', 'Cidade de origem', 'Estado de origem', 'Nota fiscal', 'Chave NF-e', 'Nº GTA', 'GTA', 'Origem', 'Valor total', 'Valor por cabeça', 'Frete', 'Forma do preço', 'Valor do preço', 'Comissão', 'Outras despesas', 'Divisor da arroba', 'Identificador', 'Observações', 'Situação', 'Pagamento'],
  },
  lote: { nome: 'Lote do rebanho', tela: 'LOTES', porEmpresa: true, dados: {}, listas: {}, estado: 'preparado' },
  animal: { nome: 'Animal', tela: 'LOTES', porEmpresa: true, dados: {}, listas: {}, estado: 'preparado' },
});

/** Receita e despesa pedem as mesmas informações; no Financeiro nascem como rascunho, sem título em aberto nem baixa. @type {Readonly<Record<string, import('../catalogo.js').ParametroDaIntegracao>>} */
const DO_FINANCEIRO = Object.freeze({
  valor: { nome: 'Valor', base: 'numero', obrigatorio: true, positivo: true, medida: 'dinheiro' }, data: { nome: 'Data', base: 'data', obrigatorio: true },
  vencimento: { nome: 'Vencimento', base: 'data' }, descricao: { nome: 'Descrição', base: 'texto' },
  parceiro: { nome: 'Parceiro', base: 'vinculo', alvo: 'parceiro', para_lancar: true }, natureza: { nome: 'Categoria financeira', base: 'vinculo', alvo: 'categoria_financeira', para_lancar: true },
  centro_custo: { nome: 'Centro de custo', base: 'vinculo', alvo: 'centro_custo' }, centro_resultado: { nome: 'Centro de resultado', base: 'vinculo', alvo: 'centro_resultado' },
});
/**
 * Integrações que um módulo pode pedir. `parametros` são as informações que a definição liga a campos (ou a um valor
 * fixo); `positivo`: só acima de zero. `modo: 'simulado'` = o pedido é conferido, gravado e pode ser desfeito, mas NENHUM lançamento é criado no
 * módulo de destino. `proposta` = o servidor sabe deixar o lançamento pronto para uma pessoa confirmar; enquanto o destino
 * não estiver ligado nele (`efeitoLigado`), vale como simulado.
 *  - `para_lancar`: o destino não aceita sem ela. Só se cobra com o destino ligado, para o módulo que só simula continuar valendo;
 *  - `no_item`: pode sair de um item de lista (cada item vira uma linha do lançamento); `por_item`: se alguma sai, esta também;
 *  - `medida`: a que o número precisa ter; `base: 'nome'`: um texto que o destino já conhece (a unidade, o motivo), nunca o nome do módulo; `base: 'escolha'`: uma das `opcoes`;
 *  - `maximo_de_itens`: quantas linhas o destino aceita num lançamento.
 * @type {Readonly<Record<string, import('../catalogo.js').IntegracaoDeclarada>>}
 */
const INTEGRACOES = Object.freeze({
  'financeiro.receita': { nome: 'Gerar receita no Financeiro', destino: 'Lançamentos financeiros', operacao: 'financeiro.criar', modo: 'proposta', parametros: DO_FINANCEIRO },
  'financeiro.despesa': { nome: 'Gerar despesa no Financeiro', destino: 'Lançamentos financeiros', operacao: 'financeiro.criar', modo: 'proposta', parametros: DO_FINANCEIRO },
  'estoque.saida': {
    nome: 'Dar saída no Estoque', destino: 'Movimentos de estoque', operacao: 'estoque.saida.confirmar', modo: 'proposta', maximo_de_itens: 50,
    parametros: {
      produto: { nome: 'Produto', base: 'vinculo', alvo: 'produto', obrigatorio: true, no_item: true, por_item: true }, deposito: { nome: 'Depósito', base: 'vinculo', alvo: 'local_estoque', obrigatorio: true, no_item: true },
      quantidade: { nome: 'Quantidade', base: 'numero', obrigatorio: true, positivo: true, medida: 'estoque', no_item: true, por_item: true }, unidade: { nome: 'Unidade', base: 'nome', no_item: true },
      data: { nome: 'Data', base: 'data' }, motivo: { nome: 'Motivo da saída', base: 'nome' },
    },
  },
  'manutencao.tarefa': {
    nome: 'Abrir tarefa de manutenção', destino: 'Manutenção de máquinas', operacao: 'manutencao.confirmar', modo: 'proposta',
    parametros: {
      maquina: { nome: 'Máquina', base: 'vinculo', alvo: 'bem_patrimonial', obrigatorio: true }, descricao: { nome: 'O que fazer', base: 'texto', obrigatorio: true },
      data: { nome: 'Data', base: 'data' }, responsavel: { nome: 'Responsável', base: 'vinculo', alvo: 'usuario', ou_texto: true }, tipo: { nome: 'Tipo', base: 'escolha', opcoes: ['Corretiva', 'Preventiva'] },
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

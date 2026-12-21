/**
 * MAK Studio — o que uma definição pode citar do resto do sistema. Lista fechada, em código revisado: nem a pessoa nem a
 * IA acrescentam um item daqui. O servidor tem, para cada item, a leitura ou o serviço oficial correspondente.
 */

/**
 * Cadastros do sistema que um campo `vinculo` pode apontar.
 *  - `tela`: a tela de origem; sem permissão nela, a pessoa não vê a lista (a não ser que a definição diga `so_nome`,
 *    uma escolha explícita de quem administra, e então só o nome aparece);
 *  - `dados`: o que se pode copiar do cadastro escolhido para outro campo do registro;
 *  - `listas`: listas que dependem do cadastro escolhido (ex.: os combustíveis que a máquina aceita).
 * @typedef {{ nome: string, tela: string, porEmpresa: boolean, dados: Record<string, { nome: string, base: string }>, listas: Record<string, { nome: string, alvo: string }>, estado: 'funcional'|'preparado' }} AlvoNativo
 * @type {Readonly<Record<string, AlvoNativo>>}
 */
export const ALVOS_NATIVOS = Object.freeze({
  empresa: { nome: 'Fazenda ou empresa', tela: 'EMPRESA', porEmpresa: false, dados: {}, listas: {}, estado: 'funcional' },
  setor: { nome: 'Propriedade ou setor', tela: 'SETORES', porEmpresa: true, dados: {}, listas: {}, estado: 'funcional' },
  parceiro: { nome: 'Pessoa ou parceiro', tela: 'PARCEIROS', porEmpresa: true, dados: { telefone: { nome: 'Telefone', base: 'texto' } }, listas: {}, estado: 'funcional' },
  produto: { nome: 'Produto', tela: 'PRODUTOS', porEmpresa: true, dados: { unidade: { nome: 'Unidade de estoque', base: 'texto' } }, listas: {}, estado: 'funcional' },
  deposito: { nome: 'Depósito', tela: 'LOCAIS', porEmpresa: false, dados: {}, listas: {}, estado: 'funcional' },
  maquina: {
    nome: 'Máquina, veículo ou implemento', tela: 'PATRIMONIO_BENS', porEmpresa: true,
    dados: { placa: { nome: 'Placa', base: 'texto' }, medidor: { nome: 'Medidor atual', base: 'numero' }, codigo_frota: { nome: 'Código de frota', base: 'texto' } },
    listas: { combustiveis: { nome: 'Combustíveis aceitos', alvo: 'produto' } }, estado: 'funcional',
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
 * módulo de destino. Virar `real` exige o serviço oficial do destino, revisão e decisão própria.
 * @typedef {{ nome: string, destino: string, modo: 'simulado', parametros: Record<string, { nome: string, base: string, obrigatorio?: boolean, alvo?: string }> }} IntegracaoDeclarada
 * @type {Readonly<Record<string, IntegracaoDeclarada>>}
 */
export const INTEGRACOES = Object.freeze({
  'financeiro.receita': {
    nome: 'Gerar receita no Financeiro', destino: 'Lançamentos financeiros', modo: 'simulado',
    parametros: {
      valor: { nome: 'Valor', base: 'numero', obrigatorio: true }, data: { nome: 'Data', base: 'data', obrigatorio: true },
      descricao: { nome: 'Descrição', base: 'texto' }, parceiro: { nome: 'Parceiro', base: 'vinculo', alvo: 'parceiro' },
    },
  },
  'financeiro.despesa': {
    nome: 'Gerar despesa no Financeiro', destino: 'Lançamentos financeiros', modo: 'simulado',
    parametros: {
      valor: { nome: 'Valor', base: 'numero', obrigatorio: true }, data: { nome: 'Data', base: 'data', obrigatorio: true },
      descricao: { nome: 'Descrição', base: 'texto' }, parceiro: { nome: 'Parceiro', base: 'vinculo', alvo: 'parceiro' },
    },
  },
  'estoque.saida': {
    nome: 'Dar saída no Estoque', destino: 'Movimentos de estoque', modo: 'simulado',
    parametros: {
      produto: { nome: 'Produto', base: 'vinculo', alvo: 'produto', obrigatorio: true }, deposito: { nome: 'Depósito', base: 'vinculo', alvo: 'deposito', obrigatorio: true },
      quantidade: { nome: 'Quantidade', base: 'numero', obrigatorio: true }, data: { nome: 'Data', base: 'data' },
    },
  },
  'manutencao.tarefa': {
    nome: 'Abrir tarefa de manutenção', destino: 'Tarefas', modo: 'simulado',
    parametros: {
      maquina: { nome: 'Máquina', base: 'vinculo', alvo: 'maquina', obrigatorio: true }, descricao: { nome: 'O que fazer', base: 'texto', obrigatorio: true },
      data: { nome: 'Data', base: 'data' },
    },
  },
});

/**
 * O que o aparelho oferece a um campo. `plataformas`: onde funciona hoje; `alternativa`: o que a pessoa faz quando não há.
 * @typedef {{ nome: string, estado: 'funcional'|'preparado', plataformas: readonly string[], permissao: string|null, alternativa: string }} Capacidade
 * @type {Readonly<Record<string, Capacidade>>}
 */
export const CAPACIDADES = Object.freeze({
  camera: { nome: 'Câmera', estado: 'funcional', plataformas: ['web', 'android', 'ios'], permissao: 'câmera', alternativa: 'escolher uma foto da galeria' },
  galeria: { nome: 'Galeria', estado: 'funcional', plataformas: ['web', 'android', 'ios'], permissao: null, alternativa: 'deixar sem foto, se não for obrigatória' },
  gps: { nome: 'GPS', estado: 'funcional', plataformas: ['web', 'android', 'ios'], permissao: 'localização', alternativa: 'deixar sem posição, se não for obrigatória' },
  assinatura: { nome: 'Assinatura manuscrita', estado: 'preparado', plataformas: [], permissao: null, alternativa: 'usar um campo de responsável' },
  codigo_qr: { nome: 'Leitura de QR Code', estado: 'preparado', plataformas: [], permissao: 'câmera', alternativa: 'digitar o código' },
  codigo_barras: { nome: 'Leitura de código de barras', estado: 'preparado', plataformas: [], permissao: 'câmera', alternativa: 'digitar o código' },
  audio: { nome: 'Gravação de áudio', estado: 'preparado', plataformas: [], permissao: 'microfone', alternativa: 'escrever nas observações' },
  documento: { nome: 'Seleção de documentos', estado: 'preparado', plataformas: [], permissao: null, alternativa: 'fotografar o documento' },
  compartilhar: { nome: 'Compartilhamento', estado: 'preparado', plataformas: [], permissao: null, alternativa: 'exportar a lista' },
  imprimir: { nome: 'Impressão', estado: 'preparado', plataformas: [], permissao: null, alternativa: 'exportar a lista' },
  bluetooth: { nome: 'Bluetooth', estado: 'preparado', plataformas: [], permissao: 'bluetooth', alternativa: 'digitar o valor' },
  gps_externo: { nome: 'Receptor GPS externo', estado: 'preparado', plataformas: [], permissao: 'bluetooth', alternativa: 'usar o GPS do aparelho' },
  sensores: { nome: 'Sensores', estado: 'preparado', plataformas: [], permissao: null, alternativa: 'digitar o valor' },
});

/** Telas do sistema que um aplicativo pode abrir (página do app → linha de permissão que a pessoa precisa ter). */
export const TELAS_DO_SISTEMA = Object.freeze({
  Inicio: { nome: 'Início', tela: null },
  MapaGeral: { nome: 'Mapa Geral', tela: 'MAPA_GERAL' },
  LancarAtividade: { nome: 'Lançar atividade', tela: 'LANCAR_ATIVIDADE' },
  Abastecimentos: { nome: 'Abastecimentos', tela: 'PATRIMONIO_ABASTECIMENTOS' },
  BensPatrimoniais: { nome: 'Máquinas e bens', tela: 'PATRIMONIO_BENS' },
  Estoque: { nome: 'Estoque', tela: 'ESTOQUE' },
  Produtos: { nome: 'Produtos', tela: 'PRODUTOS' },
  Parceiros: { nome: 'Parceiros', tela: 'PARCEIROS' },
});

/** Categorias de módulo (só organizam a lista). */
export const CATEGORIAS = Object.freeze({
  operacao: 'Operação', estoque: 'Estoque', financeiro: 'Financeiro', maquinas: 'Máquinas', pessoas: 'Pessoas', seguranca: 'Segurança', outros: 'Outros',
});

/** Ícones que a definição pode citar: a chave do significado, nunca o nome do desenho (R17). */
export const ICONES = Object.freeze(['mapa', 'manejo', 'suporte-mapa', 'gestao-rural', 'patrimonio', 'administracao']);

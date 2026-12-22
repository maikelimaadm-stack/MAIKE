/** Definições de teste do MAK Studio, escritas só com dados: nenhum código sabe que elas existem. */
export const saidaDeMadeira = () => ({
  formato: 1, tipo: 'modulo', nome: 'Saída de madeira', nome_plural: 'Saídas de madeira', categoria: 'operacao', icone: 'patrimonio',
  titulo: ['c_numero', 'c_destino'],
  grupos_acesso: [{ id: 'g_valores', nome: 'Valores' }],
  campos: [
    { id: 'c_numero', tipo: 'numero_automatico', rotulo: 'Número' },
    { id: 'c_data', tipo: 'data', rotulo: 'Data', obrigatorio: true, padrao: 'hoje', filtro: true, ordenavel: true },
    { id: 'c_motorista', tipo: 'texto_curto', rotulo: 'Motorista', obrigatorio: true, pesquisa: true },
    { id: 'c_veiculo', tipo: 'vinculo', alvo: 'bem_patrimonial', rotulo: 'Veículo' },
    { id: 'c_placa', tipo: 'texto_curto', rotulo: 'Placa', somente_leitura: true, copiado_de: { vinculo: 'c_veiculo', dado: 'placa' } },
    { id: 'c_especie', tipo: 'lista', rotulo: 'Espécie', obrigatorio: true, filtro: true, opcoes: [{ id: 'o_teca', rotulo: 'Teca' }, { id: 'o_eucalipto', rotulo: 'Eucalipto' }, { id: 'o_outra', rotulo: 'Outra' }] },
    { id: 'c_qual', tipo: 'texto_curto', rotulo: 'Qual espécie', obrigatorio: true, visivel_se: { campo: 'c_especie', op: 'igual', valor: 'o_outra' } },
    { id: 'c_quantidade', tipo: 'volume', rotulo: 'Quantidade (m³)', unidade: 'm³', casas: 3, obrigatorio: true, minimo: '0.001', ordenavel: true },
    { id: 'c_preco', tipo: 'monetario', rotulo: 'Valor unitário', obrigatorio: true, grupo_acesso: 'g_valores' },
    { id: 'c_total', tipo: 'formula', rotulo: 'Valor total', grandeza: 'dinheiro', grupo_acesso: 'g_valores', ordenavel: true, formula: { op: 'multiplicar', args: [{ campo: 'c_quantidade' }, { campo: 'c_preco' }] } },
    { id: 'c_destino', tipo: 'texto_curto', rotulo: 'Destino', pesquisa: true },
    { id: 'c_foto', tipo: 'foto', rotulo: 'Fotografia', limite: 2 },
    { id: 'c_obs', tipo: 'observacoes', rotulo: 'Observações' },
  ],
  fluxo: { confirmacao: true, aprovacao: { quando: { campo: 'c_total', op: 'maior', valor: '10000' } } },
  regras: [{ id: 'r_grande', quando: { campo: 'c_quantidade', op: 'maior', valor: '60' }, entao: 'avisar', mensagem: 'Carga acima de 60 m³', campo: 'c_quantidade' }],
  integracoes: [{ id: 'i_receita', tipo: 'financeiro.receita', liga: { valor: { campo: 'c_total' }, data: { campo: 'c_data' }, descricao: { fixo: 'Venda de madeira' } } }],
});

export const checklist = () => ({
  formato: 1, tipo: 'modulo', nome: 'Checklist de máquina', categoria: 'maquinas', titulo: ['c_maquina'],
  campos: [
    { id: 'c_maquina', tipo: 'vinculo', alvo: 'bem_patrimonial', rotulo: 'Máquina', obrigatorio: true },
    { id: 'c_horimetro', tipo: 'horimetro', rotulo: 'Horímetro', obrigatorio: true },
    { id: 'c_itens', tipo: 'subtabela', rotulo: 'Verificações', obrigatorio: true, campos: [
      { id: 'i_item', tipo: 'texto_curto', rotulo: 'Item', obrigatorio: true },
      { id: 'i_ok', tipo: 'sim_nao', rotulo: 'Está certo', obrigatorio: true },
      { id: 'i_minutos', tipo: 'duracao', rotulo: 'Minutos' },
      { id: 'i_problema', tipo: 'texto_curto', rotulo: 'Problema', obrigatorio: true, visivel_se: { campo: 'i_ok', op: 'igual', valor: false } },
    ] },
    { id: 'c_minutos', tipo: 'totalizador', rotulo: 'Minutos gastos', casas: 0, total: { itens: 'c_itens', campo: 'i_minutos' } },
  ],
});

/** Campos a mais em Produtos (D-PROD-746). */
export const camposDoProduto = () => ({
  formato: 1, tipo: 'extensao', alvo: 'produto', nome: 'Campos de Produtos', grupos_acesso: [{ id: 'g_custo', nome: 'Custos' }],
  campos: [
    { id: 'c_registro', tipo: 'texto_curto', rotulo: 'Registro no ministério', obrigatorio: true },
    { id: 'c_fornecedor', tipo: 'vinculo', alvo: 'parceiro', rotulo: 'Fornecedor principal' },
    { id: 'c_perigo', tipo: 'sim_nao', rotulo: 'É perigoso' },
    { id: 'c_cuidado', tipo: 'texto_curto', rotulo: 'Cuidado no uso', obrigatorio: true, visivel_se: { campo: 'c_perigo', op: 'igual', valor: true } },
    { id: 'c_dose', tipo: 'decimal', rotulo: 'Dose por hectare' },
    { id: 'c_custo', tipo: 'monetario', rotulo: 'Custo negociado', grupo_acesso: 'g_custo' },
    { id: 'c_gasto', tipo: 'formula', rotulo: 'Gasto por hectare', grandeza: 'dinheiro', grupo_acesso: 'g_custo', formula: { op: 'multiplicar', args: [{ campo: 'c_dose' }, { campo: 'c_custo' }] } },
  ],
});

const GRAVAM = ['criar', 'alterar', 'trocarRascunho', 'publicar', 'mudarSituacao', 'definirAcesso'];
let codigo = 0;
/** Cada gravação do teste leva um código novo, como a tela faz; quem quer repetir manda o seu. */
export const comRecibo = (servico) => Object.fromEntries(Object.entries(servico).map(([k, f]) => [k, GRAVAM.includes(k) ? (quem, p) => f(quem, { operation_id: `teste-${(codigo += 1)}`, ...p }) : f]));

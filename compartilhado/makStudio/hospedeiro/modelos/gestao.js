/** Modelos de gestão: frete, compra de insumo, folga e hora extra, e ordem de serviço. Só dados. */
import { DATA, FILTRO, FOTOS, NUMERO, OBRIGATORIO, OBS, RESPONSAVEL, campo, etapas, modelo, opcoes, quando, soCom } from './pecas.js';

const DINHEIRO = { grandeza: 'dinheiro', casas: 2 };
/** Uma conta com os campos citados pelo nome curto; o que ficou em branco vale zero. @param {string} op @param {any[]} args */
const conta = (op, ...args) => ({ op, args: args.map((a) => (typeof a === 'string' ? { op: 'se_vazio', args: [{ campo: `c_${a}` }, { valor: '0' }] } : a)) });
const VALOR_DO_ITEM = { id: 'i_valor', tipo: 'formula', rotulo: 'Valor', ...DINHEIRO, formula: { op: 'multiplicar', args: [{ campo: 'i_quantidade' }, { campo: 'i_preco' }] } };
const QUANTIDADE = { id: 'i_quantidade', tipo: 'quantidade', rotulo: 'Quantidade', obrigatorio: true, minimo: '0.001' };
const PRECO = { id: 'i_preco', tipo: 'monetario', rotulo: 'Preço' };
const soma = (/** @type {string} */ id, /** @type {string} */ rotulo) => campo('totalizador', id, rotulo, { ...DINHEIRO, total: { itens: 'c_itens', campo: 'i_valor', operacao: 'soma' } });

export const FRETE = modelo({
  id: 'frete', nome: 'Frete', plural: 'Fretes', icone: 'patrimonio', categoria: 'operacao', palavras: ['frete', 'fretes'], novo: 'Novo frete',
  descricao: 'Cada frete contratado: transportador, percurso, peso, como se cobra, adiantamento e o que falta pagar.',
  titulo: 'numero destino',
  campos: [
    NUMERO, DATA, campo('vinculo', 'transportador', 'Transportador', { alvo: 'parceiro', obrigatorio: true, pesquisa: true }),
    campo('texto_curto', 'motorista', 'Motorista', { pesquisa: true }), campo('texto_curto', 'placa', 'Placa', { pesquisa: true, max_caracteres: 10 }),
    campo('texto_curto', 'carga', 'O que leva', OBRIGATORIO), campo('texto_curto', 'origem', 'De onde sai', OBRIGATORIO), campo('texto_curto', 'destino', 'Para onde vai', { obrigatorio: true, pesquisa: true }),
    campo('lista', 'cobranca', 'Como se cobra', { ...OBRIGATORIO, ...FILTRO, ...opcoes('Por tonelada', 'Por km', 'Valor fechado') }),
    campo('quantidade', 'toneladas', 'Toneladas', { casas: 3, ordenavel: true, obrigatorio_se: quando('cobranca', 'igual', 'o_por_tonelada') }),
    campo('quantidade', 'km', 'Distância (km)', { casas: 1, obrigatorio_se: quando('cobranca', 'igual', 'o_por_km') }),
    campo('monetario', 'preco', 'Preço', { obrigatorio: true, ajuda: 'Por tonelada, por km ou o valor fechado, como escolhido acima.' }),
    campo('monetario', 'pedagio', 'Pedágio e outros'),
    campo('formula', 'total', 'Valor do frete', {
      ...DINHEIRO, ordenavel: true,
      formula: conta('somar', 'pedagio', {
        op: 'se', condicao: quando('cobranca', 'igual', 'o_por_tonelada'),
        args: [conta('multiplicar', 'toneladas', 'preco'), { op: 'se', condicao: quando('cobranca', 'igual', 'o_por_km'), args: [conta('multiplicar', 'km', 'preco'), { campo: 'c_preco' }] }],
      }),
    }),
    campo('monetario', 'adiantamento', 'Adiantamento'),
    campo('formula', 'falta', 'Falta pagar', { ...DINHEIRO, ordenavel: true, formula: conta('subtrair', { campo: 'c_total' }, 'adiantamento') }),
    campo('texto_curto', 'nota', 'Número do CT-e ou da nota', { pesquisa: true }),
    campo('situacao', 'etapa', 'Etapa', { ...FILTRO, ...opcoes('Combinado|cinza', 'Carregado|azul', 'Entregue|amarelo', 'Pago|verde') }),
    { ...FOTOS, rotulo: 'Foto do canhoto ou da nota', limite: 3 }, OBS,
  ],
  secoes: { Frete: 'numero data|transportador motorista|placa carga|origem destino', Valores: 'cobranca preco|toneladas km|pedagio total|adiantamento falta', Entrega: 'nota etapa|fotos|obs' },
  colunas: 'numero data transportador destino toneladas total falta etapa', filtros: 'data etapa transportador', totais: 'toneladas total falta',
  fluxo: { etapas: etapas('etapa', 'combinado', 'pago') },
  regras: [['recusar', quando('adiantamento', 'maior', '=total'), 'O adiantamento é maior que o valor do frete']],
});

export const COMPRA_DE_INSUMO = modelo({
  id: 'compra-de-insumo', nome: 'Compra de insumo', plural: 'Compras de insumos', icone: 'suporte-mapa', categoria: 'estoque', palavras: ['compra de insumo', 'compra de insumos', 'compras de insumos'], novo: 'Nova compra',
  descricao: 'O pedido de adubo, semente, defensivo ou ração: produtos, lote, validade, frete e total, com aprovação acima de R$ 10.000.',
  titulo: 'numero fornecedor',
  campos: [
    NUMERO, DATA, campo('vinculo', 'fornecedor', 'Fornecedor', { alvo: 'parceiro', obrigatorio: true, pesquisa: true }), RESPONSAVEL,
    {
      id: 'c_itens', tipo: 'subtabela', rotulo: 'Produtos', obrigatorio: true,
      campos: [
        { id: 'i_produto', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto', obrigatorio: true }, QUANTIDADE,
        { id: 'i_unidade', tipo: 'lista', rotulo: 'Unidade', obrigatorio: true, ...opcoes('kg', 'Tonelada', 'Saca', 'Litro', 'Galão', 'Unidade') }, { ...PRECO, obrigatorio: true }, VALOR_DO_ITEM,
        { id: 'i_lote', tipo: 'texto_curto', rotulo: 'Lote' }, { id: 'i_validade', tipo: 'data', rotulo: 'Validade' },
      ],
    },
    soma('produtos', 'Total dos produtos'), campo('monetario', 'frete', 'Frete'), campo('monetario', 'desconto', 'Desconto'),
    campo('formula', 'total', 'Total da compra', { ...DINHEIRO, ordenavel: true, formula: conta('subtrair', conta('somar', { campo: 'c_produtos' }, 'frete'), 'desconto') }),
    campo('lista', 'pagamento', 'Forma de pagamento', opcoes('À vista', 'Boleto', 'Pix', 'Prazo safra', 'Troca por produção')),
    campo('data', 'vencimento', 'Vencimento', { ordenavel: true }),
    campo('data', 'entrega', 'Entrega prevista'), campo('texto_curto', 'nota', 'Número da nota', { pesquisa: true }),
    campo('situacao', 'etapa', 'Etapa', { ...FILTRO, ...opcoes('Pedido|cinza', 'Recebido em parte|amarelo', 'Recebido|verde') }),
    { ...FOTOS, rotulo: 'Foto da nota', limite: 3 }, OBS,
  ],
  secoes: { Compra: 'numero data|fornecedor responsavel', Produtos: 'itens|produtos frete|desconto total', 'Pagamento e entrega': 'pagamento vencimento|entrega nota|etapa|fotos|obs' },
  colunas: 'numero data fornecedor total vencimento nota etapa', filtros: 'data etapa fornecedor', totais: 'total',
  fluxo: { confirmacao: true, aprovacao: { quando: quando('total', 'maior', '10000') }, etapas: etapas('etapa', 'pedido', 'recebido') },
  regras: [
    ['recusar', quando('vencimento', 'menor', '=data'), 'O vencimento não pode ser antes da compra'],
    ['recusar', quando('total', 'menor', '0'), 'O desconto é maior que a compra'],
  ],
});

const E_FOLGA = quando('tipo', 'em', ['o_folga', 'o_falta']);
const E_HORA = quando('tipo', 'igual', 'o_hora_extra');
export const FOLGA_E_HORA_EXTRA = modelo({
  id: 'folga-e-hora-extra', nome: 'Folga e hora extra', plural: 'Folgas e horas extras', icone: 'administracao', categoria: 'pessoas', palavras: ['folga', 'folgas', 'hora extra', 'horas extras', 'banco de horas'], novo: 'Novo lançamento',
  descricao: 'A folga, a falta e a hora extra de cada pessoa da equipe, com o valor e a aprovação de quem responde por ela.',
  titulo: 'pessoa tipo', grupos_acesso: [{ id: 'g_valores', nome: 'Valores' }],
  campos: [
    NUMERO, campo('vinculo', 'pessoa', 'Funcionário', { alvo: 'parceiro', obrigatorio: true, pesquisa: true }),
    campo('lista', 'tipo', 'O que é', { ...OBRIGATORIO, ...FILTRO, ...opcoes('Folga|azul', 'Hora extra|verde', 'Falta|vermelho') }), DATA,
    campo('data', 'ate', 'Até', { visivel_se: E_FOLGA, ajuda: 'Deixe em branco se for um dia só.' }),
    campo('formula', 'dias', 'Dias', { casas: 0, ordenavel: true, visivel_se: E_FOLGA, formula: { op: 'somar', args: [{ op: 'dias_entre', args: [{ campo: 'c_data' }, { op: 'se_vazio', args: [{ campo: 'c_ate' }, { campo: 'c_data' }] }] }, { valor: '1' }] } }),
    campo('quantidade', 'horas', 'Quantas horas', { casas: 2, obrigatorio: true, minimo: '0.25', maximo: '24', ordenavel: true, visivel_se: E_HORA, ajuda: 'Meia hora é 0,5.' }),
    campo('monetario', 'preco', 'Valor da hora', { grupo_acesso: 'g_valores', visivel_se: E_HORA }),
    campo('formula', 'total', 'Total a pagar', { ...DINHEIRO, ordenavel: true, grupo_acesso: 'g_valores', visivel_se: E_HORA, formula: { op: 'multiplicar', args: [{ campo: 'c_horas' }, { campo: 'c_preco' }] } }),
    campo('texto_longo', 'motivo', 'Motivo'), RESPONSAVEL, OBS,
  ],
  secoes: { Lançamento: 'numero pessoa|tipo data|ate dias|horas|motivo', Valores: 'preco total', Registro: 'responsavel|obs' },
  colunas: 'numero data pessoa tipo dias horas total', filtros: 'data tipo pessoa', totais: 'dias horas total',
  fluxo: { confirmacao: true, aprovacao: { sempre: true } },
  regras: [
    ['recusar', quando('ate', 'menor', '=data'), 'O último dia não pode ser antes do primeiro'],
    ['avisar', quando('horas', 'maior', '2'), 'Mais de 2 horas extras no mesmo dia: confira o limite da lei'],
  ],
});

export const ORDEM_DE_SERVICO = modelo({
  id: 'ordem-de-servico', nome: 'Ordem de serviço', plural: 'Ordens de serviço', icone: 'patrimonio', categoria: 'operacao', palavras: ['ordem de servico', 'ordens de servico'], novo: 'Nova ordem',
  descricao: 'O serviço pedido, quem faz, o prazo, os materiais e o custo, num quadro: aberta, em andamento e concluída.',
  titulo: 'numero servico',
  campos: [
    NUMERO, DATA, campo('texto_curto', 'servico', 'O que fazer', { obrigatorio: true, pesquisa: true }),
    campo('lista', 'tipo', 'Tipo', { ...FILTRO, ...opcoes('Máquina ou veículo', 'Cerca', 'Elétrica', 'Água', 'Construção', 'Limpeza', 'Outro') }),
    campo('lista', 'prioridade', 'Prioridade', { ...OBRIGATORIO, ...FILTRO, padrao: 'o_normal', ...opcoes('Baixa|cinza', 'Normal|azul', 'Urgente|vermelho') }),
    campo('data', 'prazo', 'Prazo', { ordenavel: true }), { ...RESPONSAVEL, id: 'c_solicitante', rotulo: 'Quem pediu' },
    campo('vinculo', 'executor', 'Quem faz', { alvo: 'parceiro' }), campo('vinculo', 'maquina', 'Máquina', { alvo: 'bem_patrimonial' }), campo('texto_curto', 'local', 'Onde', { pesquisa: true }),
    campo('situacao', 'etapa', 'Etapa', { ...FILTRO, ...opcoes('Aberta|cinza', 'Em andamento|amarelo', 'Concluída|verde') }),
    { id: 'c_itens', tipo: 'subtabela', rotulo: 'Materiais', campos: [{ id: 'i_material', tipo: 'texto_curto', rotulo: 'Material', obrigatorio: true }, QUANTIDADE, PRECO, VALOR_DO_ITEM] },
    soma('materiais', 'Total dos materiais'), campo('monetario', 'mao', 'Mão de obra'),
    campo('formula', 'total', 'Custo do serviço', { ...DINHEIRO, ordenavel: true, formula: conta('somar', { campo: 'c_materiais' }, 'mao') }),
    campo('texto_longo', 'feito', 'O que foi feito'), campo('data', 'fim', 'Terminou em'),
    FOTOS, OBS,
  ],
  secoes: { Serviço: 'numero data|servico|tipo prioridade|prazo etapa|solicitante executor|maquina local', Custo: 'itens|materiais mao|total', Conclusão: 'feito|fim|fotos|obs' },
  colunas: 'numero data servico tipo prioridade executor prazo total etapa', filtros: 'etapa prioridade tipo', totais: 'total', lista: { modo: 'quadro', quadro_por: 'c_etapa' },
  fluxo: { etapas: etapas('etapa', 'aberta', 'concluida', ['aberta>em_andamento', 'em_andamento>aberta', 'em_andamento>concluida']) },
  regras: [
    ['recusar', quando('prazo', 'menor', '=data'), 'O prazo não pode ser antes do pedido'],
    ['recusar', quando('fim', 'menor', '=data'), 'O serviço não pode terminar antes do pedido'],
    soCom('concluida', 'feito', 'Escreva o que foi feito antes de concluir'),
  ],
});

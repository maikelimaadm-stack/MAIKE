/**
 * O que ainda NÃO dá para importar. É só o contrato: o que cada um vai receber, por qual operação e o que falta para ligar.
 * Nenhuma rota lista nem aceita estes ids; eles saem daqui quando ganharem listas, repetição e testes num destino de
 * verdade.
 */
const VARIAS_LINHAS = 'juntar várias linhas num documento só (o contrato de hoje é uma linha, um registro)';

/** @type {ReadonlyArray<{ id: string, nome: string, operacao: string|null, campos: readonly string[], falta: string }>} */
export const DESTINOS_PREPARADOS = Object.freeze([
  { id: 'estoque_inicial', nome: 'Estoque inicial', operacao: 'estoque.entrada.confirmar', campos: ['produto', 'deposito', 'quantidade', 'unidade', 'custo_unitario', 'data'], falta: `${VARIAS_LINHAS}; escolher a entrada de saldo de implantação` },
  { id: 'saldos', nome: 'Contagem de estoque', operacao: 'estoque.ajuste.confirmar', campos: ['produto', 'deposito', 'quantidade_contada', 'unidade'], falta: `${VARIAS_LINHAS}; mostrar a diferença contra o saldo do momento antes de confirmar` },
  { id: 'lotes', nome: 'Lotes de produto e validade', operacao: 'estoque.entrada.confirmar', campos: ['produto', 'lote', 'validade', 'deposito', 'quantidade'], falta: `${VARIAS_LINHAS}; é a mesma entrada do estoque inicial, com lote` },
  { id: 'animais', nome: 'Animais', operacao: 'cadastros.lote.criar', campos: ['categoria', 'cabecas', 'peso_medio', 'pasto', 'data'], falta: `${VARIAS_LINHAS}; conferir com o livro do rebanho` },
  { id: 'financeiro', nome: 'Contas a pagar e a receber', operacao: 'financeiro.criar', campos: ['parceiro', 'documento', 'vencimento', 'valor', 'categoria', 'centro_custo'], falta: `${VARIAS_LINHAS}; a operação só faz rascunho, e confirmar é decisão da pessoa` },
  { id: 'areas', nome: 'Pastos', operacao: 'cadastros.pasto.criar', campos: ['nome', 'setor', 'tamanho_hectares'], falta: 'dizer o que fazer com o pasto sem desenho no mapa (o arquivo com desenho já tem a importação própria)' },
  { id: 'atividades', nome: 'Atividades no pasto', operacao: 'cadastros.atividade.confirmar', campos: ['tipo_atividade', 'data', 'pasto', 'produto', 'quantidade', 'maquina', 'funcionario'], falta: `${VARIAS_LINHAS}; baixa estoque, então precisa da prévia da própria operação` },
]);

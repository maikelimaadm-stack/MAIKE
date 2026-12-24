/**
 * O catálogo do sistema de mentira: um depósito de madeira qualquer, com três cadastros e nenhuma tela. Os códigos são os que o
 * modelo "Saída de madeira" cita; os nomes, não: quem os escolhe é quem hospeda.
 */
const alvo = (/** @type {string} */ nome, dados = {}) => ({ nome, tela: 'CADASTROS', porEmpresa: false, dados, listas: {}, estado: 'funcional' });

export const CATALOGO_DE_MENTIRA = Object.freeze({
  id: 'sistema-de-mentira',
  alvos: { usuario: alvo('Pessoa'), parceiro: alvo('Contato'), bem_patrimonial: alvo('Caminhão', { placa: { nome: 'Placa', base: 'texto' } }) },
  integracoes: {
    'financeiro.receita': {
      nome: 'Anotar a venda', destino: 'Caderno de vendas', operacao: null, modo: 'simulado',
      parametros: { valor: { nome: 'Valor', base: 'numero', obrigatorio: true, positivo: true, medida: 'dinheiro' }, data: { nome: 'Data', base: 'data', obrigatorio: true }, descricao: { nome: 'Descrição', base: 'texto' } },
    },
  },
  telas: {},
  icones: ['gestao-rural'],
});

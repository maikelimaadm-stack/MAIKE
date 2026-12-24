/**
 * Importar parceiros (fornecedor, cliente, funcionário…): a operação é a do cadastro de parceiro. O CPF ou o CNPJ diz se
 * é pessoa física ou jurídica quando a planilha não diz.
 */
import { listaDeNomes } from '../../../../../compartilhado/plataforma/importador/index.js';
import { PAPEIS, TIPOS_FUNCIONARIO, aplicarPapelFuncionario, dadosFuncionarioDoCorpo, digitos, lerPapeis } from '../../../modules/fornecedores/fornecedorDominio.js';
import { textoDoCorpo } from '../../../modules/gestao/gestaoComum.js';
import { TIPOS_PESSOA } from '../../../modules/gestao/parceiroService.js';
import { ESTADOS, TETO_DE_CADASTROS, comARegraDoCadastro, comoNaTela, mesmo, mudarPelaTela, nomeParecido, osQueExistem, porChave, semOsDesfeitos } from './comum.js';
import { desfazerPelaTela } from './desfazer.js';

const [FISICA, JURIDICA] = TIPOS_PESSOA;
const TEXTOS = ['nome', 'razao_social', 'rg', 'inscricao_estadual', 'nome_responsavel', 'telefone', 'endereco', 'cidade', 'estado', 'cep', 'codigo_ibge', 'observacoes'];

/** @param {any} p */
const chaves = (p) => {
  const [cpf, cnpj] = [digitos(p.cpf), digitos(p.cnpj)];
  return [...mesmo('cpf', 'mesmo CPF', cpf), ...mesmo('cnpj', 'mesmo CNPJ', cnpj), ...nomeParecido(p.nome, { documento: cnpj || cpf })];
};

/**
 * O que a planilha traz, como o cadastro o guarda. O CEP tem oito algarismos, e o de São Paulo começa com zero: a célula de número o perde.
 * @param {Record<string, any>} v @returns {{ corpo: Record<string, any>, avisos: string[] }}
 */
const lidoDaPlanilha = ({ documento, cpf, cnpj, ...resto }) => {
  const semZero = /^\d{7}$/.test(resto.cep ?? '');
  return {
    corpo: { ...comoNaTela(resto, ['estado', 'funcionario_cargo']), ...(semZero ? { cep: `0${resto.cep}` } : {}), ...(documento ? { [documento.documento]: documento.numero } : {}), ...(cpf ? { cpf: cpf.numero } : {}), ...(cnpj ? { cnpj: cnpj.numero } : {}) },
    avisos: semZero ? ['CEP: o zero do começo foi recolocado'] : [],
  };
};

export const DESTINO_PARCEIROS = Object.freeze({
  id: 'parceiros',
  nome: 'Parceiros',
  operacao: 'cadastros.parceiro.criar',
  cadastro: 'parceiro',
  campos: [
    { id: 'nome', nome: 'Nome', tipo: 'texto', obrigatorio: true, maximo_de_letras: 255, sinonimos: ['Nome fantasia', 'Fantasia', 'Nome completo', 'Parceiro', 'Fornecedor', 'Cliente', 'Funcionário', 'Nome do fornecedor', 'Nome do cliente', 'Nome do parceiro', 'Empresa', 'Name', 'Nombre', 'Proveedor', 'Supplier', 'Customer'] },
    { id: 'papeis', nome: 'Papel', tipo: 'opcao', varios: true, obrigatorio: true, sinonimos: ['Papéis', 'Tipo de parceiro', 'Tipo de cadastro', 'Relação', 'Classificação', 'Tipo', 'Role'] },
    { id: 'documento', nome: 'CPF ou CNPJ', tipo: 'documento', documentos: ['cpf', 'cnpj'], sinonimos: ['CPF/CNPJ', 'CNPJ/CPF', 'CNPJ ou CPF', 'Documento', 'CPFCNPJ', 'CNPJCPF', 'Nº documento'] },
    { id: 'cpf', nome: 'CPF', tipo: 'documento', documentos: ['cpf'], sinonimos: ['Nº CPF', 'Número do CPF', 'CPF do cliente', 'CPF do fornecedor'] },
    { id: 'cnpj', nome: 'CNPJ', tipo: 'documento', documentos: ['cnpj'], sinonimos: ['Nº CNPJ', 'Número do CNPJ', 'CNPJ do cliente', 'CNPJ do fornecedor'] },
    { id: 'tipo_pessoa', nome: 'Tipo de pessoa', tipo: 'opcao', sinonimos: ['Pessoa', 'PF/PJ', 'Física/Jurídica', 'Natureza'] },
    { id: 'razao_social', nome: 'Razão social', tipo: 'texto', maximo_de_letras: 255, sinonimos: ['Nome empresarial'] },
    { id: 'rg', nome: 'RG', tipo: 'codigo', maximo_de_letras: 32, sinonimos: ['Identidade'] },
    { id: 'data_nascimento', nome: 'Data de nascimento', tipo: 'data', ate_hoje: true, sinonimos: ['Nascimento', 'Dt nascimento', 'Birth date'] },
    { id: 'inscricao_estadual', nome: 'Inscrição estadual', tipo: 'codigo', maximo_de_letras: 64, sinonimos: ['IE', 'Insc. estadual'] },
    { id: 'nome_responsavel', nome: 'Responsável', tipo: 'texto', maximo_de_letras: 255, sinonimos: ['Contato', 'Nome do responsável', 'Nome do contato'] },
    { id: 'telefone', nome: 'Telefone', tipo: 'codigo', conteudo: 'telefone', maximo_de_letras: 64, sinonimos: ['Fone', 'Celular', 'Tel', 'Telefone celular', 'Phone', 'Teléfono'] },
    { id: 'email', nome: 'E-mail', tipo: 'email', sinonimos: ['Email', 'Correio eletrônico', 'Correo'] },
    { id: 'endereco', nome: 'Endereço', tipo: 'texto', maximo_de_letras: 255, sinonimos: ['Logradouro', 'Rua', 'Address', 'Dirección'] },
    { id: 'cidade', nome: 'Cidade', tipo: 'texto', maximo_de_letras: 128, sinonimos: ['Município', 'City', 'Ciudad'] },
    { id: 'estado', nome: 'Estado', tipo: 'texto', maximo_de_letras: 8, traduz: ESTADOS, sinonimos: ['UF', 'State'] },
    { id: 'cep', nome: 'CEP', tipo: 'codigo', maximo_de_letras: 16, sinonimos: ['Código postal', 'Zip'] },
    { id: 'codigo_ibge', nome: 'Código IBGE', tipo: 'codigo', maximo_de_letras: 16, sinonimos: ['IBGE'] },
    { id: 'funcionario_tipo', nome: 'Tipo de funcionário', tipo: 'opcao', sinonimos: ['Vínculo', 'Contrato'] },
    { id: 'funcionario_cargo', nome: 'Cargo', tipo: 'texto', maximo_de_letras: 120, sinonimos: ['Função', 'Cargo do funcionário'] },
    { id: 'funcionario_custo_hora', nome: 'Custo por hora', tipo: 'dinheiro', casas: 4, minimo: '0', maximo: '9999999999', sinonimos: ['Valor hora', 'Valor da hora', 'Custo hora'] },
    { id: 'funcionario_custo_diaria', nome: 'Custo da diária', tipo: 'dinheiro', casas: 4, minimo: '0', maximo: '9999999999', sinonimos: ['Diária', 'Valor da diária', 'Custo diária'] },
    { id: 'observacoes', nome: 'Observações', tipo: 'texto', maximo_de_letras: 2000, sinonimos: ['Observação', 'Obs', 'Notas', 'Notes'] },
    { id: 'ativo', nome: 'Ativo', tipo: 'booleano', sinonimos: ['Situação', 'Status'] },
  ],
  um_destes: [{ campos: ['tipo_pessoa', 'documento', 'cpf', 'cnpj'], mensagem: 'diga qual coluna tem o CPF ou o CNPJ, ou o tipo de pessoa (Física ou Jurídica) para todas as linhas' }],
  fora: [{ sinonimos: ['Código', 'Cód', 'Código do fornecedor', 'Código do cliente', 'ID', 'Code'], motivo: 'o número do parceiro é dado pelo sistema' }],
  listas: async () => ({
    // Os nomes aceitos são os do próprio cadastro (fornecedores, comprador, transportadora, empregado…).
    papeis: { achar: (/** @type {string} */ t) => lerPapeis([t.trim().replace(/s$/i, '')]).papeis[0] ?? lerPapeis([t]).papeis[0], opcoes: [...PAPEIS] },
    tipo_pessoa: listaDeNomes([{ valor: FISICA, nomes: [FISICA, 'Pessoa física', 'PF', 'F', 'CPF'] }, { valor: JURIDICA, nomes: [JURIDICA, 'Pessoa jurídica', 'PJ', 'J', 'CNPJ'] }]),
    funcionario_tipo: listaDeNomes(TIPOS_FUNCIONARIO.map((t) => ({ valor: t, nomes: [t] }))),
  }),
  /** @param {any} db @param {import('./comum.js').Onde} onde */
  existentes: async (db, { clienteId, empresaId }) => porChave(
    await semOsDesfeitos(db, clienteId, await db.fornecedor.findMany({ where: { cliente_id: clienteId, empresa_id: empresaId }, select: { id: true, nome: true, cpf: true, cnpj: true, numero_cadastro: true, ativo: true }, take: TETO_DE_CADASTROS })),
    chaves, (p) => `nº ${p.numero_cadastro}${p.ativo === false ? ', inativo' : ''}`,
  ),
  /** @param {any} db @param {import('./comum.js').Onde} onde @param {string[]} recibos */
  gravados: (db, onde, recibos) => osQueExistem(db.fornecedor, onde, recibos),
  chaves,
  desfazer: desfazerPelaTela({ tabela: 'fornecedor', url: '/parceiros', tela: 'PARCEIROS', jeito: 'inativa', empresaNoCorpo: true }),
  mudar: mudarPelaTela({
    // Quem já é fornecedor e vem como cliente passa a ser os dois. O cadastro antigo sem papel vale como fornecedor.
    junta: ({ papeis: ditos, ...corpo }, agora) => {
      const tem = agora.tipos?.length ? lerPapeis(agora.tipos).papeis : ['fornecedor'];
      return !ditos || ditos.every((/** @type {string} */ p) => tem.includes(p)) ? corpo : { ...corpo, papeis: [...new Set([...tem, ...ditos])] };
    },
    url: '/parceiros', telas: ['PARCEIROS'], tabela: 'fornecedor', nome: 'nome', identifica: ['nome', 'documento', 'cpf', 'cnpj'],
    montar: lidoDaPlanilha,
  }),
  /** @param {Record<string, any>} v */
  montar: (v) => {
    const { corpo: lido, avisos } = lidoDaPlanilha(v);
    const tipo = lido.tipo_pessoa ?? (lido.cnpj ? JURIDICA : lido.cpf ? FISICA : null);
    if (!tipo) return { corpo: {}, erros: [{ campo: 'tipo_pessoa', codigo: 'VAZIO', mensagem: 'sem CPF, CNPJ nem tipo de pessoa não dá para saber se é física ou jurídica' }] };
    /** @type {Record<string, any>} */
    const corpo = { ...lido, tipo_pessoa: tipo };
    const { erros } = comARegraDoCadastro(() => {
      for (const c of TEXTOS) if (corpo[c] !== undefined) textoDoCorpo(corpo[c], c);
      aplicarPapelFuncionario(dadosFuncionarioDoCorpo(corpo), corpo.papeis);
    });
    return { corpo, erros, avisos };
  },
});

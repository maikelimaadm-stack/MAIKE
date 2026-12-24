/** Importar setores (retiro, sede, fazenda arrendada): a operação é a do cadastro de setor. */
import { listaDeNomes } from '../../../../../compartilhado/plataforma/importador/index.js';
import { ESTADOS, TETO_DE_CADASTROS, comoNaTela, mudarPelaTela, nomeParecido, osQueExistem, porChave, semOsDesfeitos } from './comum.js';
import { desfazerPelaTela } from './desfazer.js';

const PROPRIO = 'Próprio';
/** @param {any} s */
const chaves = (s) => nomeParecido(s.nome);

const EM_MAIUSCULAS = ['nome', 'sigla', 'responsavel', 'endereco', 'cidade', 'estado', 'observacoes'];
/** Os textos e os números como o cadastro os recebe da tela. @param {Record<string, any>} v */
const corpoDoSetor = ({ area_total: area, capacidade_animais: capacidade, ...resto }) => ({ ...comoNaTela(resto, EM_MAIUSCULAS), ...(area === undefined ? {} : { area_total: Number(area) }), ...(capacidade === undefined ? {} : { capacidade_animais: Number(capacidade) }) });

export const DESTINO_SETORES = Object.freeze({
  id: 'setores',
  nome: 'Setores',
  operacao: 'cadastros.setor.criar',
  cadastro: 'setor',
  campos: [
    { id: 'nome', nome: 'Nome do setor', tipo: 'texto', obrigatorio: true, maximo_de_letras: 255, sinonimos: ['Nome', 'Setor', 'Retiro', 'Fazenda', 'Propriedade', 'Unidade', 'Name', 'Nombre', 'Sector', 'Establecimiento'] },
    { id: 'sigla', nome: 'Sigla', tipo: 'codigo', maximo_de_letras: 32, sinonimos: ['Abreviação', 'Código', 'Cód'] },
    { id: 'tipo', nome: 'Tipo', tipo: 'opcao', sinonimos: ['Tipo de setor', 'Tipo de posse', 'Posse', 'Type'] },
    { id: 'responsavel', nome: 'Responsável', tipo: 'texto', maximo_de_letras: 255, sinonimos: ['Gerente', 'Capataz', 'Encarregado', 'Manager'] },
    { id: 'telefone', nome: 'Telefone', tipo: 'codigo', conteudo: 'telefone', maximo_de_letras: 64, sinonimos: ['Fone', 'Celular', 'Tel', 'Phone', 'Teléfono'] },
    { id: 'area_total', nome: 'Área total (ha)', tipo: 'decimal', casas: 4, minimo: '0', maximo: '99999999.9999', sinonimos: ['Área', 'Hectares', 'Ha', 'Tamanho', 'Area'] },
    { id: 'capacidade_animais', nome: 'Capacidade (animais)', tipo: 'inteiro', minimo: '0', maximo: '2147483647', sinonimos: ['Capacidade', 'Capacidade de animais', 'Lotação', 'Cabeças'] },
    { id: 'endereco', nome: 'Endereço', tipo: 'texto', maximo_de_letras: 255, sinonimos: ['Localização', 'Address', 'Dirección'] },
    { id: 'cidade', nome: 'Cidade', tipo: 'texto', maximo_de_letras: 255, sinonimos: ['Município', 'City', 'Ciudad'] },
    { id: 'estado', nome: 'Estado', tipo: 'texto', maximo_de_letras: 8, traduz: ESTADOS, sinonimos: ['UF', 'State'] },
    { id: 'observacoes', nome: 'Observações', tipo: 'texto', maximo_de_letras: 2000, sinonimos: ['Observação', 'Obs', 'Notas', 'Notes'] },
    { id: 'ativo', nome: 'Ativo', tipo: 'booleano', sinonimos: ['Situação', 'Status'] },
  ],
  fora: [{ sinonimos: ['Número', 'Nº', 'ID'], motivo: 'o número do setor é dado pelo sistema' }],
  listas: async () => ({ tipo: listaDeNomes([{ valor: PROPRIO, nomes: [PROPRIO, 'Própria'] }, { valor: 'Arrendado', nomes: ['Arrendado', 'Arrendada', 'Arrendamento'] }, { valor: 'Parceria', nomes: ['Parceria'] }, { valor: 'Terceiros', nomes: ['Terceiros', 'Terceiro', 'De terceiros'] }]) }),
  /** @param {any} db @param {import('./comum.js').Onde} onde */
  existentes: async (db, { clienteId, empresaId }) => porChave(await semOsDesfeitos(db, clienteId, await db.setor.findMany({ where: { cliente_id: clienteId, empresa_id: empresaId }, select: { id: true, nome: true, numero_setor: true, ativo: true }, take: TETO_DE_CADASTROS })), chaves, (s) => `nº ${s.numero_setor}${s.ativo === false ? ', inativo' : ''}`),
  /** @param {any} db @param {import('./comum.js').Onde} onde @param {string[]} recibos */
  gravados: (db, onde, recibos) => osQueExistem(db.setor, onde, recibos),
  chaves,
  desfazer: desfazerPelaTela({ tabela: 'setor', url: '/setores', tela: 'SETORES', jeito: 'inativa' }),
  mudar: mudarPelaTela({ url: '/setores', telas: ['SETORES'], tabela: 'setor', nome: 'nome', identifica: ['nome'], montar: (v) => ({ corpo: corpoDoSetor(v) }), empresaNoPedido: false }),
  /** @param {Record<string, any>} v */
  montar: (v) => ({
    corpo: { ...corpoDoSetor(v), tipo: v.tipo ?? PROPRIO },
    avisos: v.tipo ? [] : ['sem tipo na planilha: entra como "Próprio", e dá para trocar depois no cadastro'],
  }),
});

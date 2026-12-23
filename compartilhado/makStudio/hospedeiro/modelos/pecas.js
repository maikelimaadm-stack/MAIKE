/**
 * As peças que os modelos repetem: o módulo com o aplicativo dele, escritos só pelo que cada um tem de próprio. Campo, opção
 * e seção são citados pelo nome curto ("data" é o campo `c_data`), e a linha do formulário separa com "|".
 */
import { congelar, novoIdDe } from '../../constantes.js';

/** @param {string} tipo @param {string} id @param {string} rotulo @param {Record<string, any>} [mais] */
export const campo = (tipo, id, rotulo, mais = {}) => ({ id: `c_${id}`, tipo, rotulo, ...mais });
/** "Alta|vermelho" = a opção com a cor. O código sai do nome. @param {string[]} nomes */
export const opcoes = (...nomes) => ({ opcoes: nomes.map((n) => { const [rotulo, cor] = n.split('|'); return { id: novoIdDe(rotulo, [], 'o'), rotulo, ...(cor ? { cor } : {}) }; }) });
/** @param {string} id @param {string} op @param {any} [valor] `=outro`: o valor do outro campo */
export const quando = (id, op, valor) => ({ campo: `c_${id}`, op, ...(valor === undefined ? {} : { valor: typeof valor === 'string' && valor.startsWith('=') ? { campo: `c_${valor.slice(1)}` } : valor }) });
/** Não deixa passar para a última etapa sem dizer o que foi feito. @param {string} fim @param {string} id @param {string} mensagem */
export const soCom = (fim, id, mensagem) => ['recusar', { e: [quando('etapa', 'igual', `o_${fim}`), quando(id, 'vazio')] }, mensagem, `c_${id}`];
export const FILTRO = { filtro: true };
export const OBRIGATORIO = { obrigatorio: true };
export const NUMERO = campo('numero_automatico', 'numero', 'Número');
export const DATA = campo('data', 'data', 'Data', { obrigatorio: true, padrao: 'hoje', filtro: true, ordenavel: true });
export const RESPONSAVEL = campo('vinculo', 'responsavel', 'Responsável', { alvo: 'usuario', obrigatorio: true, padrao: 'usuario_atual' });
export const FOTOS = campo('foto', 'fotos', 'Fotografias', { limite: 6 });
export const POSICAO = campo('gps', 'posicao', 'Posição');
export const OBS = campo('observacoes', 'obs', 'Observações');

const ids = (/** @type {string} */ nomes) => nomes.split(' ').filter(Boolean).map((x) => `c_${x}`);
/** @param {string} campo_ @param {string} inicial @param {string} fim @param {string[]} [passagens] "pedido>recebido" */
export const etapas = (campo_, inicial, fim, passagens) => ({
  campo: `c_${campo_}`, inicial: `o_${inicial}`, fim: [`o_${fim}`],
  ...(passagens ? { passagens: passagens.map((p) => { const [de, para, acao] = p.split('>'); return { de: `o_${de}`, para: `o_${para}`, ...(acao ? { acao } : {}) }; }) } : {}),
});

/**
 * @param {{ id: string, nome: string, plural: string, icone: string, categoria: string, palavras: string[], descricao: string, novo: string, titulo: string, campos: any[],
 *   secoes: Record<string, string>, colunas: string, filtros?: string, totais?: string, lista?: Record<string, any>, regras?: any[], fluxo?: any, grupos_acesso?: any[] }} m
 *   `novo`: o atalho do aplicativo; `secoes`: nome → linhas de campos; `lista`: como ela abre
 * @returns {import('../../modelos.js').Modelo}
 */
export const modelo = ({ id, nome, plural, icone, categoria, palavras, descricao, novo, titulo, campos, secoes, colunas, filtros = '', totais = '', lista = {}, regras = [], fluxo, grupos_acesso }) => congelar({
  id, nome, categoria, palavras, descricao,
  pecas: [
    {
      chave: 'modulo',
      documento: {
        formato: 1, tipo: 'modulo', nome, nome_plural: plural, categoria, icone, descricao, titulo: ids(titulo), ...(grupos_acesso ? { grupos_acesso } : {}), campos,
        telas: {
          formulario: { secoes: Object.entries(secoes).map(([rotulo, linhas]) => ({ id: novoIdDe(rotulo, [], 's'), rotulo, grupos: linhas.split('|').map(ids) })) },
          listagem: { colunas: ids(colunas).map((c) => ({ campo: c })), ordem: { campo: 'c_data', direcao: 'desc' }, filtros_rapidos: ids(filtros), totais: ids(totais), ...lista },
        },
        ...(fluxo ? { fluxo } : {}),
        regras: regras.map(([entao, condicao, mensagem, onde = condicao.campo], i) => ({ id: `r_${i + 1}`, quando: condicao, entao, mensagem, campo: onde })),
        offline: { consultar: true, criar: true, editar: true, excluir: false, confirmar: false, anexos: true, gps: true, pesquisar: true, dados: { recorte: 'empresa', dias: 90 }, sincronizar: 'automatica' },
      },
    },
    {
      chave: 'aplicativo',
      documento: {
        formato: 1, tipo: 'aplicativo', nome, icone, itens: [{ id: 'a_principal', modulo: 'modelo:modulo', rotulo: plural }], tela_inicial: 'a_principal',
        acoes_rapidas: [{ id: 'q_novo', item: 'a_principal', acao: 'novo', rotulo: novo }], plataformas: ['web', 'android', 'ios'], funcionamento: 'offline',
      },
    },
  ],
});

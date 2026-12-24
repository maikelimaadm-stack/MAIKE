/**
 * Um módulo criado no MAK Studio como o servidor o entrega a relatórios e automações (D-PROD-773): a fonte e as linhas saem
 * das funções REAIS, sobre o modelo Saída de madeira. Registros inventados.
 */
import { fonteDoModulo, linhaDaFonte } from '../../compartilhado/makStudio/fonte.js';
import { MODELOS_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/modelos/index.js';
import { datasDaFonte } from '../../backend/src/plataforma/catalogoDados/catalogoDados.js';
import { pecasDoModelo } from '../../compartilhado/makStudio/modelos.js';

const { documento } = pecasDoModelo(/** @type {any} */ (MODELOS_DO_MAIKE.find((m) => m.id === 'saida-de-madeira')))[0];
const fonte = fonteDoModulo({ id: 'mod_madeira', versao: 1, documento }, null, ['parceiro', 'bem_patrimonial']);

export const ID_DO_MODULO = fonte.id;
/** No formato de `existePara`. */
export const FONTE_DO_MODULO = { [fonte.id]: { nome: fonte.nome, modulo: fonte.modulo, natureza: fonte.natureza, data: fonte.data ?? null, datas: datasDaFonte(fonte), periodo_livre: true, registro: fonte.id, chave: fonte.chave, campos: fonte.campos } };

/** [dia, motorista, espécie, volume, preço, destino, situação] */
const SAIDAS = [['03', 'João Ávila', 'teca', '18.5', '920', 'Serraria Central', 'confirmado'], ['06', 'Pedro Nunes', 'eucalipto', '32', '210', 'Cerâmica Ouro', 'confirmado'], ['10', 'João Ávila', 'teca', '21', '920', 'Serraria Central', 'confirmado'], ['13', 'Pedro Nunes', 'eucalipto', '28.5', '210', 'Secador da sede', 'aberto']];
const especie = documento.campos.find((/** @type {any} */ c) => c.id === 'c_especie');
export const linhasDoModulo = () => SAIDAS.map(([dia, motorista, nome, volume, preco, destino, situacao], i) => ({ _abre: { id: `reg-${i + 1}` }, ...linhaDaFonte(documento, {
  id: `reg-${i + 1}`, numero: i + 1, situacao, criado_em: `2026-11-${dia}T12:00:00.000Z`, alterado_em: `2026-11-${dia}T12:00:00.000Z`,
  valores: { c_data: `2026-11-${dia}`, c_motorista: { id: `par-${i}`, rotulo: motorista }, c_especie: especie.opcoes.find((/** @type {any} */ o) => o.rotulo.toLowerCase() === nome)?.id, c_quantidade: volume, c_preco: preco, c_total: String(Number(volume) * Number(preco)), c_destino: destino },
}, null) }));

/** O que uma automação põe num registro de Conferências, um módulo criado que aponta para a saída (D-PROD-803). */
export const LANCAR_CONFERENCIA = 'studio.conferencias.criar';
export const OPERACAO_NO_MODULO = {
  [LANCAR_CONFERENCIA]: {
    nome: 'Lançar em Conferências de carga', lanca_em: 'Conferências de carga', modulo: 'studio',
    campos: {
      c_data: { nome: 'Data da conferência', especie: 'data', obrigatorio: true }, c_saida: { nome: 'Saída', especie: 'vinculo', obrigatorio: false, alvo: `modulo:${fonte.id.slice('studio.'.length)}` },
      c_quem: { nome: 'Quem confere', especie: 'vinculo', obrigatorio: false, alvo: 'usuario' }, c_pedido: { nome: 'O que conferir', especie: 'texto', obrigatorio: true }, c_volume: { nome: 'Volume esperado', especie: 'numero', obrigatorio: false, casas: 2 },
      c_tipo: { nome: 'Tipo', especie: 'opcao', obrigatorio: false, opcoes: [{ id: 'o_pesagem', nome: 'Pesagem' }, { id: 'o_visual', nome: 'Visual' }] }, c_ok: { nome: 'Conferido', especie: 'logico', obrigatorio: false, automatico: 'Não' },
    },
  },
};

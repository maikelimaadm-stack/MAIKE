/**
 * Escreve um valor no formato da FAZENDA (idioma e moeda do perfil dela), para o texto que fica gravado no aviso. Quem mostra
 * o aviso na tela tem também os valores crus (`dados`) e usa os formatadores do aparelho.
 */
import { LOCALES, casasDaMoeda, localeSuportado } from '../../modules/financeiro/financeiroCatalogo.js';
import { normalizarFusoIana } from '../../modules/rebanhoLedger/rebanhoLedgerTempo.js';
import { ehNumerico, lerGrandeza, unidadeEscrita } from '../../../../compartilhado/plataforma/index.js';
import { nomeDaOpcao } from '../../../../compartilhado/plataforma/opcoes.js';
import { unidadeDoValor } from '../automacoes/situacoes.js';

const CASAS_NO_TEXTO = 2;

/** @param {{ locale: string, moeda: string, fuso: string }} o @returns {(campo: any, valor: any, linha: Record<string, any>) => string} */
export const criarFormatador = ({ locale, moeda, fuso }) => {
  const latino = { numberingSystem: 'latn' };
  const dia = new Intl.DateTimeFormat(locale, { ...latino, timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' });
  const instante = new Intl.DateTimeFormat(locale, { ...latino, timeZone: fuso, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  return (campo, valor, linha) => {
    if (ehNumerico(campo.tipo)) {
      const dinheiro = Boolean(lerGrandeza(campo.grandeza, campo.unidade).dinheiro);
      const qual = dinheiro ? (campo.unidade_de && linha[campo.unidade_de]) || moeda : '';
      const casas = dinheiro ? casasDaMoeda(qual) ?? 2 : Math.min(campo.casas ?? 0, CASAS_NO_TEXTO);
      // O número vai como texto: a conta exata não passa por ponto flutuante.
      const numero = new Intl.NumberFormat(locale, { ...latino, ...(dinheiro && casasDaMoeda(qual) !== null ? { style: 'currency', currency: qual, minimumFractionDigits: casas } : {}), maximumFractionDigits: casas }).format(/** @type {any} */ (String(valor)));
      const unidade = dinheiro ? '' : unidadeEscrita(unidadeDoValor(campo, linha));
      return unidade ? `${numero} ${unidade}` : numero;
    }
    if (campo.tipo === 'data') return dia.format(new Date(`${valor}T00:00:00Z`));
    if (campo.tipo === 'instante') return instante.format(new Date(valor));
    if (campo.tipo === 'opcao') return nomeDaOpcao(valor, campo);
    if (campo.tipo === 'booleano') return valor ? 'sim' : 'não';
    return String(valor);
  };
};

/** Idioma, fuso e nome da fazenda. @param {{ tx: any, empresaId: string, clienteId: string }} f @returns {Promise<{ locale: string, fuso: string, nome: string }>} */
export const regionalDaFazenda = async ({ tx, empresaId, clienteId }) => {
  const e = await tx.empresa.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: empresaId } }, select: { fuso_horario: true, apelido: true, perfilFinanceiro: { select: { locale: true } } } });
  const locale = e?.perfilFinanceiro?.locale;
  return { locale: localeSuportado(locale) ? locale : LOCALES[0], fuso: normalizarFusoIana(e?.fuso_horario) || 'UTC', nome: e?.apelido ?? '' };
};
/** O formatador da fazenda. @param {{ tx: any, empresaId: string, clienteId: string }} f @param {string} moeda */
export const formatadorDaFazenda = async (f, moeda) => criarFormatador({ ...await regionalDaFazenda(f), moeda });

/** Relatório — o arquivo para levar: CSV ou planilha. Mesma conta da tela, sem página: vão todas as linhas. */
import { contaPorSi, escreverCsv, partesDoXlsx, resumirRelatorio, tabelaDoRelatorio } from '../../../../compartilhado/plataforma/relatorios/index.js';

export const FORMATOS = Object.freeze(['csv', 'xlsx']);
/** A hospedagem não entrega resposta maior que 4,5 MB. */
export const BYTES_DO_ARQUIVO = 4 * 1024 * 1024;
/** Acima disto o arquivo passa do limite com folga: recusa antes de montar. */
export const CELULAS_DO_ARQUIVO = 1_000_000;
const TIPOS = Object.freeze({ csv: 'text/csv; charset=utf-8', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });

/** Nome de arquivo que todo sistema aceita. @param {string} nome */
const nomeDeArquivo = (nome) => nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).toLowerCase() || 'relatorio';

/** O que o relatório é, numa aba própria: os números saem do sistema junto com o período e o filtro. @param {any} r @param {any} existe */
const sobre = (r, existe) => {
  const texto = (/** @type {string} */ v) => ({ t: /** @type {const} */ ('s'), v });
  const dia = (/** @type {string} */ v) => r.regional.formatar({ tipo: 'data' }, v, {});
  const linhas = [
    ...resumirRelatorio(r.doc, existe).map((l) => [l.rotulo, l.valor]),
    ['Fazenda', r.regional.nome],
    ...(r.periodo ? [['Período', `${dia(r.periodo.de)} a ${dia(r.periodo.ate)}`]] : []),
    ...(r.comparacao ? [['Comparado com', `${dia(r.comparacao.de)} a ${dia(r.comparacao.ate)}`]] : []),
    ['Gerado em', dia(r.hoje)],
    ['Registros lidos', String(r.registros)],
    ...(r.cortadas ? [['Linhas que não aparecem', `${r.cortadas} (o total é de todas)`]] : []),
    ...(r.escondidas ? [['Colunas que não aparecem', `${r.escondidas}, por falta de permissão`]] : []),
    ...r.colunas.filter((/** @type {any} */ c) => contaPorSi(c) && r.total?.vazios[c.id]).map((/** @type {any} */ c) => [`Sem valor em "${c.nome}"`, `${r.total.vazios[c.id]} registros ficaram fora desta conta`]),
    ...(r.indicadores_fora ? [['Indicadores que não saem', `${r.indicadores_fora}, por falta de permissão para exportar`]] : []),
    ...r.indicadores.map((/** @type {any} */ i) => [i.periodo ? `${i.nome}, ${dia(i.periodo.de)} a ${dia(i.periodo.ate)}` : i.nome, i.valor === null ? 'sem valor' : r.regional.formatar({ tipo: 'decimal', casas: i.casas, ...(i.moeda ? { grandeza: 'dinheiro', unidade_de: 'u' } : { unidade: undefined }) }, i.valor, { u: i.moeda }) + (i.moeda || !i.unidade ? '' : ` ${i.unidade}`)]),
  ];
  return { cabecalho: ['Sobre este relatório', ''], linhas: linhas.map((l) => ({ destaque: false, celulas: l.map(texto) })) };
};

/**
 * @param {{ porta: any, r: any, existe: any, formato: 'csv'|'xlsx' }} p  `r`: o relatório gerado para exportar; `existe`: o que a pessoa vê
 * @returns {{ arquivo: string, tipo: string, conteudo: Buffer }}
 */
export const exportarRelatorio = ({ porta, r, existe, formato }) => {
  const { locale, formatar } = r.regional;
  const grande = () => porta.recusa('ARQUIVO_GRANDE', `o arquivo passa de ${BYTES_DO_ARQUIVO / 1024 / 1024} MB; use um período menor, menos colunas ou agrupe${formato === 'csv' ? ', ou exporte como planilha, que ocupa menos' : ''}`, 'periodo');
  if (r.linhas.length * r.colunas.length > CELULAS_DO_ARQUIVO) throw grande();
  const tabela = tabelaDoRelatorio(r, { casasDaMoeda: porta.casasDaMoeda, moeda: r.moeda, locale, instante: (v) => formatar({ tipo: 'instante' }, v, {}) });
  const conteudo = formato === 'csv' ? Buffer.from(escreverCsv(tabela, { locale }), 'utf8') : porta.fazerZip(partesDoXlsx([{ nome: 'Relatório', tabela }, { nome: 'Sobre', tabela: sobre(r, existe) }]));
  if (conteudo.length > BYTES_DO_ARQUIVO) throw grande();
  return { arquivo: `${nomeDeArquivo(r.nome)}-${r.hoje}.${formato}`, tipo: TIPOS[formato], conteudo };
};

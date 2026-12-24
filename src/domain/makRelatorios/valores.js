/**
 * Relatórios na tela (D-PROD-738) — um valor escrito no formato da fazenda. O número chega exato, em texto, e vai direto ao
 * formatador: não passa por conta nenhuma aqui. O que não tem valor diz por quê, e nunca vira zero.
 */
import { t } from '@/lib/i18n';
import { nomeDaOpcao } from '@/domain/makAutomacoes/palavras';
import { dataHoraNaTela, diaNaTela, localeDaEmpresa, moedaDaEmpresa } from '@/lib/regional/formato';
import { ehNumerico } from '../../../compartilhado/plataforma/index.js';
import { grandezaDoCampo } from '../../../compartilhado/plataforma/campos.js';
import { unidadeCanonica, unidadeEscrita } from '../../../compartilhado/plataforma/grandezas.js';

/** @typedef {import('../../../compartilhado/plataforma/relatorios/definicao.js').ColunaPronta} ColunaPronta @typedef {import('../../../compartilhado/plataforma/relatorios/montar.js').LinhaPronta} LinhaPronta */

/** @type {Map<string, Intl.NumberFormat>} */
const prontos = new Map();
const formatador = (/** @type {Intl.NumberFormatOptions} */ o) => {
  const chave = JSON.stringify([localeDaEmpresa(), o]);
  const f = prontos.get(chave) ?? new Intl.NumberFormat(localeDaEmpresa(), o);
  prontos.set(chave, f);
  return f;
};
/** @param {string} v @param {Intl.NumberFormatOptions} o */
const escrever = (v, o) => formatador(o).format(/** @type {any} */ (v));
const casasNoValor = (/** @type {string} */ v) => (v.split('.')[1] ?? '').replace(/0+$/, '').length;
const CASAS_NA_TELA = 2;

/** @param {string} v @param {string} moeda */
export const dinheiro = (v, moeda) => { try { return escrever(v, { style: 'currency', currency: moeda }); } catch { return `${escrever(v, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${moeda}`; } };
/** Porcentagem; a que é de variação leva o sinal. @param {string} v @param {boolean} comSinal */
export const porcento = (v, comSinal) => `${escrever(v, { minimumFractionDigits: 1, maximumFractionDigits: 1, ...(comSinal ? { signDisplay: 'exceptZero' } : {}) }).replace('-', '−')}%`;

const POR_QUE = Object.freeze(/** @type {Record<string, () => string>} */ ({ UNIDADES_MISTURADAS: () => t('reports.unidadesDiferentes', 'Unidades diferentes'), MOEDAS_MISTURADAS: () => t('reports.moedasDiferentes', 'Moedas diferentes') }));

/** O mês e o ano de um grupo não são um dia. @param {string} v */
const parteDaData = (v) => (v.length === 10 ? diaNaTela(v) : v.length === 7 ? `${v.slice(5)}/${v.slice(0, 4)}` : v);

/** @param {ColunaPronta} c @param {any} v @param {string|undefined} unidade a unidade ou a moeda da linha @returns {string} */
export const valorNaTela = (c, v, unidade) => {
  if ((v ?? null) === null || v === '') return '';
  if (c.porcento) return porcento(String(v), c.porcento === 'variacao');
  if (ehNumerico(c.tipo)) {
    const g = grandezaDoCampo(/** @type {any} */ (c));
    const texto = String(v);
    if (g.dinheiro) {
      const { dinheiro: _d, ...resto } = g;
      const por = unidadeEscrita(unidadeCanonica(resto));
      return `${dinheiro(texto, unidade || moedaDaEmpresa())}${por.startsWith('1/') ? por.slice(1) : por ? ` ${por}` : ''}`;
    }
    const nome = unidade || c.unidade || (c.unidade_de ? '' : unidadeCanonica(g));
    const numero = escrever(texto, { maximumFractionDigits: CASAS_NA_TELA, minimumFractionDigits: Math.min(CASAS_NA_TELA, casasNoValor(texto)) });
    return nome && !['cab', 'dia'].includes(nome) ? `${numero} ${nome === 'DIARIA' ? t('reports.diarias', 'diária(s)') : unidadeEscrita(nome)}` : numero;
  }
  if (c.tipo === 'data') return parteDaData(String(v));
  if (c.tipo === 'instante') return dataHoraNaTela(new Date(v), { dateStyle: 'short', timeStyle: 'short' });
  if (c.tipo === 'booleano') return v ? t('common.sim', 'Sim') : t('common.nao', 'Não');
  return c.tipo === 'opcao' && !(/** @type {any} */ (c).opcoes_da_pessoa) ? nomeDaOpcao(String(v)) : String(v);
};
/** O valor de uma coluna numa linha; vazio com motivo que a pessoa resolve mostra o motivo. @param {ColunaPronta} c @param {LinhaPronta} l */
export const celulaNaTela = (c, l) => {
  if (l.tipo === 'total' && c.total === 'contagem') return t('reports.comValor', '{{n}} com valor', { n: String(l.valores[c.id] ?? 0) });
  return valorNaTela(c, l.valores[c.id], l.unidades[c.id]) || POR_QUE[l.motivos[c.id]]?.() || '';
};
/** A unidade que já vai escrita ao lado do número não precisa de coluna, a não ser que o relatório seja só por ela. @param {readonly ColunaPronta[]} colunas */
export const colunasNaTela = (colunas) => {
  const aoLado = (/** @type {ColunaPronta} */ c) => Boolean(c.grupo) && colunas.some((x) => !x.grupo && x.unidade_de === c.campo);
  return colunas.some((c) => c.grupo && !aoLado(c)) ? colunas.filter((c) => !aoLado(c)) : [...colunas];
};

/** O título de uma coluna cruzada é o valor que a fez; com mais de um número, diz também qual. @param {ColunaPronta} c */
const tituloDaColuna = (c) => {
  if (!c.cruza) return c.nome;
  const { de, valor, total, so } = c.cruza;
  const v = total ? t('reports.total', 'Total') : valorNaTela(de, valor, undefined) || t('reports.semCampo', 'Sem {{nome}}', { nome: de.nome.toLowerCase() });
  return so ? v : t('reports.nomeEValor', '{{nome}}: {{valor}}', { nome: v, valor: c.nome });
};
/** As colunas como se leem; `medida` guarda o nome da conta de cada uma. @param {readonly ColunaPronta[]} colunas @returns {any[]} */
export const comTitulos = (colunas) => colunas.map((c) => (c.cruza ? { ...c, nome: tituloDaColuna(c), medida: c.nome } : c));
/** As colunas do relatório sem cruzar, que são as do gráfico. @param {readonly any[]} colunas @returns {ColunaPronta[]} */
export const colunasDoPlano = (colunas) => {
  const cruzadas = colunas.filter((c) => c.cruza);
  if (!cruzadas.length) return [...colunas];
  const medidas = new Map(cruzadas.map((c) => [c.cruza.coluna, { ...c, id: c.cruza.coluna, nome: c.medida ?? c.nome, cruza: undefined }]));
  return [...colunas.filter((c) => !c.cruza), cruzadas[0].cruza.de, ...medidas.values()];
};

const MISTURAS = Object.freeze(/** @type {Record<string, (o: { colunas: string }) => string>} */ ({
  UNIDADES_MISTURADAS: (o) => t('reports.notaUnidades', 'Unidades diferentes não se somam: {{colunas}}. Junte ou filtre por uma só.', o),
  MOEDAS_MISTURADAS: (o) => t('reports.notaMoedas', 'Moedas diferentes não se somam: {{colunas}}. Junte ou filtre por uma só.', o),
}));
/** O que a pessoa precisa saber para confiar nos números da tabela. @param {{ colunas: ColunaPronta[], linhas: LinhaPronta[], total: LinhaPronta|null }} r @returns {string[]} */
export const notasDoRelatorio = ({ colunas: todasAsColunas, linhas, total }) => {
  // Cruzado, a última coluna já junta as outras: dizer mês a mês seria repetir.
  const comTotal = todasAsColunas.some((c) => c.cruza?.total);
  const colunas = !comTotal ? todasAsColunas : todasAsColunas.filter((c) => !c.cruza || c.cruza.total).map((c) => ({ ...c, nome: /** @type {any} */ (c).medida ?? c.nome }));
  const todas = total ? [...linhas, total] : linhas;
  // O total conta cada registro uma vez. Sem ele, só se sabe que houve: as linhas chegam por página.
  const semValor = colunas.flatMap((c) => (total?.vazios?.[c.id] ? [`${c.nome} (${escrever(String(total.vazios[c.id]), {})})`] : linhas.some((l) => l.vazios?.[c.id]) ? [c.nome] : []));
  return [
    ...Object.entries(MISTURAS).flatMap(([motivo, nota]) => { const quais = colunas.filter((c) => todas.some((l) => l.motivos?.[c.id] === motivo)); return quais.length ? [nota({ colunas: quais.map((c) => c.nome).join(', ') })] : []; }),
    ...(semValor.length ? [t('reports.notaSemValor', 'Registros sem valor ficaram fora da conta: {{colunas}}.', { colunas: semValor.join(', ') })] : []),
  ];
};

/** O indicador como o servidor o devolve. @param {{ valor: string|null, moeda?: string|null, unidade?: string|null, casas?: number }} i @param {string|null} [valor] outro valor do mesmo indicador (o de antes) */
export const indicadorNaTela = (i, valor = i.valor) => {
  if ((valor ?? null) === null) return '';
  if (i.moeda) return dinheiro(String(valor), i.moeda);
  const casas = Math.min(i.casas ?? 0, CASAS_NA_TELA);
  const numero = escrever(String(valor), { minimumFractionDigits: Math.min(casas, casasNoValor(String(valor))), maximumFractionDigits: casas });
  return i.unidade === '%' ? `${numero}%` : i.unidade && !['cab', 'dia'].includes(i.unidade) ? `${numero} ${i.unidade}` : numero;
};
const DO_INDICADOR = Object.freeze(/** @type {Record<string, (a: any) => string>} */ ({
  ESTIMADO: () => t('reports.avisoEstimado', 'Valor estimado.'),
  PERIODO_COMECA_EM: (a) => t('reports.avisoComecaEm', 'Só há dados a partir de {{dia}}.', { dia: diaNaTela(a.desde) }),
  VALORES_VAZIOS_IGNORADOS: () => t('reports.avisoSemValor', 'Registros sem valor ficaram fora da conta.'),
}));
const SEM_VALOR = Object.freeze(/** @type {Record<string, () => string>} */ ({
  UNIDADES_MISTURADAS: () => t('reports.avisoUnidades', 'Há unidades diferentes, que não se somam.'), MOEDAS_MISTURADAS: () => t('reports.avisoMoedas', 'Há moedas diferentes, que não se somam.'),
  CONSULTA_GRANDE_DEMAIS: () => t('reports.avisoGrande', 'São dados demais. Escolha um período menor.'), PERIODO_FUTURO: () => t('reports.avisoFuturo', 'Este período ainda não começou.'),
  SEM_DADOS: () => t('reports.avisoSemDados', 'Não há registros neste período.'), VALOR_AUSENTE: () => t('reports.avisoFaltaValor', 'Falta um valor para fazer esta conta.'), DIVISAO_POR_ZERO: () => t('reports.avisoSemBase', 'Não há com o que comparar: a base desta conta é zero.'),
}));
/** Por que o indicador está vazio, ou com que cuidado se lê. @param {any} i como o servidor o devolve @returns {string[]} */
export const avisosDoIndicador = (i) => {
  const vazio = (i.valor ?? null) === null ? SEM_VALOR[i.motivo]?.() : null;
  const doValor = (i.avisos ?? []).flatMap((/** @type {any} */ a) => DO_INDICADOR[a?.codigo]?.(a) ?? []);
  const antesEstimado = (i.comparacao?.avisos ?? []).some((/** @type {any} */ a) => a?.codigo === 'ESTIMADO') ? [t('reports.avisoAntesEstimado', 'O valor de antes é estimado.')] : [];
  return [...new Set([...(vazio ? [vazio] : []), ...doValor, ...antesEstimado])];
};
/** O que subir quer dizer, só onde não há dúvida: gasto, morte e atraso subindo é ruim; receita e nascimento, bom. O resto não ganha cor. */
const BOM_SE = Object.freeze(/** @type {Record<string, 1|-1>} */ ({
  'patrimonio.custo_combustivel': -1, 'patrimonio.litros_por_hora': -1, 'patrimonio.horas_paradas': -1, 'patrimonio.km_por_litro': 1, 'patrimonio.disponibilidade': 1,
  'financeiro.recebido': 1, 'rebanho.mortes': -1, 'rebanho.mortalidade': -1, 'rebanho.nascimentos': 1, 'rebanho.natalidade': 1, 'atividades.area_trabalhada': 1,
}));
/** @param {string} id @param {string|null|undefined} variacao @returns {'bom'|'ruim'|null} */
export const sentidoDaVariacao = (id, variacao) => {
  const v = Number(variacao ?? 0);
  return !v || !BOM_SE[id] ? null : Math.sign(v) === BOM_SE[id] ? 'bom' : 'ruim';
};

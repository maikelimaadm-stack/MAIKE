/**
 * Importação e exportação CSV de produtos — puro (P1.4).
 *
 * Saiu de dentro de `Produtos.jsx`, onde o `FileReader.onload` fazia parse,
 * validação, numeração e montagem de payload no mesmo lugar em que chamava o
 * provider. A leitura do arquivo continua na tela — é o usuário que escolhe o
 * arquivo. Daqui para baixo é texto entra, dado sai.
 *
 * Sem React, sem provider, sem `window`.
 *
 * D-PROD-161 (Estoque P0): a coluna `Estoque` continua no lugar (compatibilidade
 * com planilhas), mas o Cadastro de Produtos não importa saldo: vazia ou 0 dá
 * linha válida SEM `estoque_atual`; qualquer outro valor é erro explícito de
 * linha. O saldo entra por Entradas/Movimentações. A exportação continua
 * mostrando o saldo atual (somente leitura).
 */

import { lerDigitado, parseDecimalPtBR } from '@/domain/numeroPtBR';
import { decimalNoCampo } from '@/lib/regional/formato';
import { t } from '@/lib/i18n';
import { percorrer } from '../../../compartilhado/plataforma/importador/csv.js';

/** Ordem das colunas. É o contrato do template e da importação. */
export const COLUNAS_IMPORTACAO = Object.freeze([
  'Nome', 'Código', 'Cód Barras', 'Categoria', 'Descrição', 'UN',
  'Custo', 'Venda', 'Estoque', 'Mínimo', 'Obs',
]);

export const COLUNAS_EXPORTACAO = Object.freeze([
  'Nome', 'Código', 'Cód Barras', 'Categoria', 'Descrição', 'Unidade',
  'Custo', 'Venda', 'Estoque', 'Mínimo', 'Obs',
]);

const LINHA_EXEMPLO = Object.freeze([
  'PRODUTO EXEMPLO', '001', '7891234567890', 'CATEGORIA', 'DESCRIÇÃO', 'UN',
  '10,50', '15,00', '0', '10', 'OBS',
]);

/** Posição da coluna `Estoque` na importação. */
const COLUNA_ESTOQUE = COLUNAS_IMPORTACAO.indexOf('Estoque');

/** Erro de linha para Estoque ≠ 0/vazio (D-PROD-161). */
export const MENSAGEM_ESTOQUE_NAO_IMPORTADO =
  'Estoque não é importado pelo Cadastro de Produtos: o saldo entra por Entradas/Movimentações (use 0 ou deixe vazio)';

/** Célula Estoque vazia ou numericamente 0 (aceita `0`, `0,00`, `0.0`). Texto não numérico não é 0. */
const estoqueVazioOuZero = (valor) => {
  const texto = String(valor ?? '').trim();
  if (!texto) return true;
  return parseDecimalPtBR(texto) === 0;
};

/**
 * O número da célula, lido como o que a pessoa digita: "1.500" é mil e quinhentos no Brasil. Por isso a exportação
 * escreve no mesmo formato, sem milhar ("1,125"; "1500"), e a planilha volta igual ao que saiu.
 * @param {unknown} valor
 */
const numeroDaCelula = (valor) => lerDigitado(valor) ?? parseDecimalPtBR(valor) ?? 0;

const maiusculoOuIndefinido = (valor) => {
  const texto = String(valor ?? '').trim();
  return texto ? texto.toUpperCase() : undefined;
};

/** Campo com `;` ou quebra de linha, ou que começa com aspas, vai entre aspas — senão quebra a própria separação. */
const celula = (valor) =>
  typeof valor === 'string' && /[;\r\n]|^"/.test(valor) ? `"${valor.replace(/"/g, '""')}"` : valor;

/** Texto livre pode ter quebra de linha, que abriria outra linha na planilha. @param {unknown} valor */
const emUmaLinha = (valor) => String(valor ?? '').replace(/\s*\r?\n\s*/g, ' ');

const linhaCsv = (valores) => valores.map(celula).join(';');

/** BOM UTF-8 para o Excel abrir acentuação corretamente. */
export const BOM_UTF8 = '﻿';

export const montarTemplateCsv = () =>
  [linhaCsv([...COLUNAS_IMPORTACAO]), linhaCsv([...LINHA_EXEMPLO])].join('\n');

/** @param {any[]} produtos @param {{ colunas: Array<{ id: string, label: string }>, valor: (item: any, id: string) => string }|null} [mais] os campos criados no MAK Studio, no fim */
export const montarCsvDeProdutos = (produtos, mais = null) =>
  [
    linhaCsv([...COLUNAS_EXPORTACAO, ...(mais?.colunas ?? []).map((c) => c.label)]),
    ...(Array.isArray(produtos) ? produtos : []).map((p) =>
      linhaCsv([
        p.nome_produto,
        p.codigo_interno || '',
        p.codigo_barras || '',
        p.categoria || '',
        p.descricao || '',
        p.unidade_medida,
        decimalNoCampo(p.preco_custo || 0),
        decimalNoCampo(p.preco_venda || 0),
        decimalNoCampo(p.estoque_atual || 0),
        decimalNoCampo(p.estoque_minimo || 0),
        p.observacoes || '',
        ...(mais?.colunas ?? []).map((c) => emUmaLinha(mais?.valor(p, c.id))),
      ])
    ),
  ].join('\n');

export const montarCsvDeErros = (erros) =>
  [
    linhaCsv(['Linha', 'Erro', ...COLUNAS_IMPORTACAO]),
    ...(Array.isArray(erros) ? erros : []).map((erro) =>
      linhaCsv([erro.linha, erro.erro, ...(lerLinhas(erro.dados).linhas[0]?.valores ?? [])])
    ),
  ].join('\n');

/**
 * As linhas preenchidas, com o número que a planilha mostra. As aspas da exportação (e do Excel) guardam `;`, quebra de
 * linha e `""` dentro do campo. `aberta`: a linha em que uma aspa abriu e nunca fechou (o resto do arquivo não é lido).
 * @param {unknown} texto
 */
const lerLinhas = (texto) => {
  /** @type {Array<{ linha: number, valores: string[] }>} */
  const linhas = [];
  const aberta = percorrer(String(texto ?? ''), ';', (valores, linha) => {
    if (valores.length > 1 || valores[0].trim()) linhas.push({ linha, valores });
  });
  return { linhas, aberta };
};

/**
 * Converte o texto do CSV em registros prontos para persistir.
 *
 * Numeração (`numero_produto`) é atribuída pelo backend na criação — o CSV não
 * envia número. Linha sem nome é erro. Linha com Estoque ≠ 0/vazio é erro
 * (D-PROD-161): o registro válido nunca leva `estoque_atual`.
 *
 * @param {string} texto conteúdo do arquivo, já lido pela UI
 * @param {{empresaId: string}} p
 * @returns {{validos: Array<object>, origens: Array<{linha: number, dados: string}>, erros: Array<{linha: number, erro: string, dados: string}>}}
 *   `origens`: de onde veio cada válido (mesma ordem), para a recusa do servidor apontar a linha
 */
export const parseCsvDeProdutos = (texto, { empresaId }) => {
  const { linhas, aberta } = lerLinhas(texto);
  const validos = [];
  const origens = [];
  const erros = [];

  for (const { linha, valores } of linhas.slice(1)) {
    const dados = linhaCsv(valores);

    const produto = {
      empresa_id: empresaId,
      nome_produto: maiusculoOuIndefinido(valores[0]),
      codigo_interno: maiusculoOuIndefinido(valores[1]),
      codigo_barras: String(valores[2] ?? '').trim() || undefined,
      categoria: maiusculoOuIndefinido(valores[3]),
      descricao: maiusculoOuIndefinido(valores[4]),
      unidade_medida: maiusculoOuIndefinido(valores[5]) || 'UN',
      preco_custo: numeroDaCelula(valores[6]),
      preco_venda: numeroDaCelula(valores[7]),
      estoque_minimo: numeroDaCelula(valores[9]),
      observacoes: maiusculoOuIndefinido(valores[10]),
    };

    if (!produto.nome_produto) {
      erros.push({ linha, erro: t("inventory.nomeObrigatorio", "Nome obrigatório"), dados });
      continue;
    }

    if (!estoqueVazioOuZero(valores[COLUNA_ESTOQUE])) {
      erros.push({ linha, erro: t("inventory.estoqueNaoEImportadoPeloCadastroDe", "Estoque não é importado pelo Cadastro de Produtos: o saldo entra por Entradas/Movimentações (use 0 ou deixe vazio)"), dados });
      continue;
    }

    validos.push(produto);
    origens.push({ linha, dados });
  }

  if (aberta !== null) {
    erros.push({ linha: aberta, erro: t("inventory.haUmaAspaAbertaENuncaFechada", "Há uma aspa aberta e nunca fechada nesta linha: ela e as seguintes não foram lidas"), dados: '' });
  }

  return { validos, origens, erros };
};

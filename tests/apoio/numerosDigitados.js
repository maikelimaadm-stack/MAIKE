/**
 * O que a pessoa digita → o número que vale. Uma tabela só, usada por todo teste de campo de número.
 * `campo` é o texto que vai para o estado da tela (`soDecimal`): sem milhar, com o decimal da empresa.
 * @type {Record<'pt-BR'|'en-US', ReadonlyArray<readonly [digitado: string, valor: number, campo: string]>>}
 */
export const NUMEROS_DIGITADOS = Object.freeze({
  'pt-BR': [
    ['1.250', 1250, '1250'],
    ['3.200', 3200, '3200'],
    ['1.250,50', 1250.5, '1250,50'],
    ['1.250.000', 1250000, '1250000'],
    ['12.500', 12500, '12500'],
    ['1250', 1250, '1250'],
    ['1250,5', 1250.5, '1250,5'],
    ['12,5', 12.5, '12,5'],
    ['1,125', 1.125, '1,125'],
    // teclado do celular que só tem ponto (DBT-25)
    ['12.5', 12.5, '12,5'],
    ['1.5', 1.5, '1,5'],
    ['0.5', 0.5, '0,5'],
    ['0.300', 0.3, '0,300'],
    ['1250.500', 1250.5, '1250,500'],
    ['1.2505', 1.2505, '1,2505'],
    ['0', 0, '0'],
  ],
  'en-US': [
    ['1,250', 1250, '1250'],
    ['3,200', 3200, '3200'],
    ['1,250.50', 1250.5, '1250.50'],
    ['1,250,000', 1250000, '1250000'],
    ['1250.5', 1250.5, '1250.5'],
    ['12.5', 12.5, '12.5'],
    ['1.250', 1.25, '1.250'],
    ['3.499', 3.499, '3.499'],
    ['12,5', 12.5, '12.5'],
    ['0,300', 0.3, '0.300'],
    ['0.5', 0.5, '0.5'],
  ],
});

/** Textos que não são número: o leitor devolve vazio, nunca um palpite. */
export const NAO_SAO_NUMERO = Object.freeze({
  'pt-BR': ['', '  ', 'abc', '300abc', '1.2.3', '1.2,3', '1,2,3'],
  'en-US': ['', '  ', 'abc', '300abc', '1,2,3', '1,2.3', '1.2.3'],
});

/** Valores gravados: o que o servidor manda (texto canônico) e o número. Preencher o campo e ler de volta não muda nada. */
export const NUMEROS_GRAVADOS = Object.freeze([['1.250', 1.25], ['12.500', 12.5], ['3.499', 3.499], ['1250.0000', 1250], ['1250.5000', 1250.5], ['0.300', 0.3], ['82.5', 82.5]]);

/** O formato da empresa de cada tabela. */
export const EMPRESAS = Object.freeze({
  'pt-BR': { pais: 'BR', moeda: 'BRL', locale: 'pt-BR' },
  'en-US': { pais: 'US', moeda: 'USD', locale: 'en-US' },
});

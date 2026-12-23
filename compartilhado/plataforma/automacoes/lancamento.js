/**
 * Automação — o lançamento pronto num módulo criado (D-PROD-803): o que cada campo dele aceita. Cada valor é fixo, vem de um
 * campo do que a automação olha, é um texto com campos dentro, ou é o dia em que ela roda.
 *
 * A mesma regra confere na tela, na publicação e na conversa. O servidor ainda passa tudo pela conferência do registro quando
 * a pessoa confirma.
 */

/** Lançar num módulo criado, como operação da automação: `studio.<módulo>.criar`. @param {string} modulo_id */
export const operacaoDoModulo = (modulo_id) => `studio.${modulo_id}.criar`;
/** @param {unknown} operacao @returns {string|null} o módulo dela */
export const moduloDaOperacao = (operacao) => /^studio\.([A-Za-z0-9_-]{1,64})\.criar$/.exec(String(operacao ?? ''))?.[1] ?? null;

/**
 * @typedef {'texto'|'numero'|'data'|'logico'|'opcao'|'vinculo'} Especie
 * @typedef {{ nome: string, especie: Especie, obrigatorio: boolean, casas?: number, unidade?: string, alvo?: string, opcoes?: Array<{ id: string, nome: string }>, automatico?: string }} CampoDoLancamento
 *   `alvo`: o cadastro, ou `modulo:<id>`; `automatico`: o valor que entra sozinho quando nada se põe
 */
/** O que a coluna aponta: um cadastro, ou o registro de um módulo criado. @param {any} coluna @param {string|null} fonte @returns {string|null} */
export const alvoDaColuna = (coluna, fonte) => {
  if (coluna.alvo) return coluna.alvo;
  if (coluna.cadastro) return coluna.cadastro;
  return coluna.id === 'registro' && fonte?.startsWith('studio.') ? `modulo:${fonte.slice('studio.'.length)}` : null;
};
/** Este campo do que ela olha preenche aquele? @param {CampoDoLancamento} campo @param {any} coluna @param {string|null} fonte @returns {boolean} */
export const serveNoCampo = (campo, coluna, fonte) => {
  switch (campo.especie) {
    case 'vinculo': return alvoDaColuna(coluna, fonte) === campo.alvo;
    case 'numero': return ['inteiro', 'decimal'].includes(coluna.tipo) && !coluna.alvo && !(campo.unidade && coluna.unidade && campo.unidade !== coluna.unidade);
    case 'data': return coluna.tipo === 'data';
    case 'logico': return coluna.tipo === 'booleano';
    default: return false;
  }
};
/**
 * O que há de errado com este valor neste campo; `null` se nada.
 * @param {CampoDoLancamento} campo @param {any} v @param {readonly any[]} colunas as do que ela olha @param {string|null} fonte @returns {string|null}
 */
export const erroDoValor = (campo, v, colunas, fonte) => {
  if (v === null || v === undefined || v === '') return campo.obrigatorio ? `preencha "${campo.nome}"` : null;
  const objeto = typeof v === 'object' && !Array.isArray(v);
  if (objeto && typeof v.campo === 'string') {
    const coluna = colunas.find((c) => c.id === v.campo);
    // Campo que não existe já é dito por quem confere a proposta inteira.
    return !coluna || serveNoCampo(campo, coluna, fonte) ? null : `"${coluna.nome}" não serve para "${campo.nome}"`;
  }
  if (objeto && typeof v.texto === 'string') return campo.especie === 'texto' ? (campo.obrigatorio && !v.texto.trim() ? `preencha "${campo.nome}"` : null) : `"${campo.nome}" não é um texto`;
  if (objeto && v.hoje === true) return campo.especie === 'data' ? null : `"${campo.nome}" não é uma data`;
  if (objeto && campo.especie === 'vinculo' && v.id === '') return `escolha o valor de "${campo.nome}"`;
  const serve = {
    texto: () => typeof v === 'string',
    numero: () => (typeof v === 'string' || typeof v === 'number') && /^-?\d{1,14}(\.\d{1,6})?$/.test(String(v)),
    data: () => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)),
    logico: () => typeof v === 'boolean',
    opcao: () => typeof v === 'string' && (campo.opcoes ?? []).some((o) => o.id === v),
    vinculo: () => objeto && typeof v.id === 'string' && Object.keys(v).every((k) => ['id', 'rotulo'].includes(k)),
  }[campo.especie];
  return serve() ? null : campo.especie === 'opcao' ? `"${campo.nome}": esta opção não existe mais` : `"${campo.nome}": este valor não serve`;
};
/**
 * O começo de um lançamento: o que os dados respondem sozinhos já vem ligado, pelo mesmo cadastro ou pelo mesmo nome.
 * @param {Record<string, CampoDoLancamento>} campos @param {readonly any[]} colunas @param {string|null} fonte @returns {Record<string, any>}
 */
export const corpoSugerido = (campos, colunas, fonte) => {
  const igual = (/** @type {string} */ a, /** @type {string} */ b) => a.trim().toLocaleLowerCase('pt-BR') === b.trim().toLocaleLowerCase('pt-BR');
  return Object.fromEntries(Object.entries(campos).flatMap(/** @returns {Array<[string, any]>} */ ([id, c]) => {
    const servem = colunas.filter((x) => serveNoCampo(c, x, fonte));
    const mesmoNome = servem.find((x) => igual(x.rotulo ?? x.nome, c.nome));
    if (c.especie === 'vinculo') { const x = mesmoNome ?? (servem.length === 1 ? servem[0] : null); return x ? [[id, { campo: x.id }]] : []; }
    if (mesmoNome) return [[id, { campo: mesmoNome.id }]];
    if (c.especie === 'data' && c.obrigatorio) return [[id, { hoje: true }]];
    const texto = c.especie === 'texto' ? colunas.find((x) => !x.interno && igual(x.nome, c.nome)) : null;
    return texto ? [[id, { texto: `{${texto.id}}` }]] : [];
  }));
};

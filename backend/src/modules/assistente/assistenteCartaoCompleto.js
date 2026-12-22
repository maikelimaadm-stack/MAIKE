/**
 * O cartão mostra TUDO o que vai ser gravado (D-PROD-754).
 *
 * Antes, o cartão parava em 20 linhas sem avisar, e campo sem linha própria (desconto, frete, lote, validade) era gravado
 * sem aparecer. Agora as linhas escritas à mão continuam (são as que se leem bem), e o que elas não mostram sai no fim, por
 * `linhasQueFaltam`: campo novo numa rota aparece no cartão sem ninguém editar nada aqui. Um teste passa por todas as rotas
 * lançáveis e confere campo por campo. Puro.
 */

/** Teto de segurança. Quem passa não é cortado: o lançamento é recusado, com o pedido de dividir. */
export const MAX_LINHAS_DO_CARTAO = 400;
export const TAMANHO_ROTULO = 40;
export const TAMANHO_VALOR = 200;
/** Quem preenche estes é o sistema; a pessoa não tem o que conferir neles. */
const DO_SISTEMA = new Set(['empresa_id', 'cliente_id', 'operation_id', 'id', 'versao']);

/** @typedef {{ rotulo: string, valor: string }} Linha */

/** Valor comprido vira mais de uma linha, sem partir palavra. @param {string} rotulo @param {string} valor @returns {Linha[]} */
export const partirLinha = (rotulo, valor) => {
  const curto = rotulo.slice(0, TAMANHO_ROTULO);
  const partes = [];
  let resto = valor;
  while (resto.length > TAMANHO_VALOR) {
    const janela = resto.slice(0, TAMANHO_VALOR + 1);
    const espaco = Math.max(janela.lastIndexOf(' '), janela.lastIndexOf('\n'));
    const corte = espaco > TAMANHO_VALOR / 2 ? espaco : TAMANHO_VALOR;
    partes.push(resto.slice(0, corte).trimEnd());
    resto = resto.slice(corte).trimStart();
  }
  partes.push(resto);
  return partes.map((p, i) => ({ rotulo: i ? '…' : curto, valor: p }));
};

const vazio = (/** @type {unknown} */ v) => v === undefined || v === null || (typeof v === 'string' && !v.trim());
/** "efeito_fisico_confirmado" → "Efeito fisico confirmado", para o campo que ainda não tem nome. @param {string} campo */
const legivel = (campo) => { const t = campo.replace(/_id$|_ids$/, '').replace(/_/g, ' ').trim() || campo; return t[0].toUpperCase() + t.slice(1); };

/**
 * O que está no corpo e nenhuma linha mostrou, agrupado por onde está ("Item 3").
 * @param {any} corpo @param {ReadonlySet<string>} mostrados caminhos já mostrados, com `[]` nas listas ("itens[].quantidade")
 * @param {{ escrever: (campo: string, valor: any) => string, rotulos: Readonly<Record<string, string>> }} como
 * @returns {Linha[]}
 */
export const linhasQueFaltam = (corpo, mostrados, { escrever, rotulos }) => {
  /** @type {Linha[]} */
  const linhas = [];
  const rotuloDe = (/** @type {string} */ campo) => (Object.hasOwn(rotulos, campo) ? rotulos[campo] : legivel(campo));
  const andar = (/** @type {any} */ dado, /** @type {string} */ caminho, /** @type {string} */ onde) => {
    /** @type {string[]} */
    const soltos = [];
    /** @type {Array<() => void>} */
    const dentro = [];
    for (const [campo, valor] of Object.entries(dado)) {
      const aqui = caminho ? `${caminho}.${campo}` : campo;
      if (vazio(valor) || mostrados.has(aqui) || (!caminho && DO_SISTEMA.has(campo))) continue;
      const nome = rotuloDe(campo);
      if (Array.isArray(valor)) {
        const objetos = valor.some((x) => x && typeof x === 'object');
        if (objetos) valor.forEach((x, i) => { if (x && typeof x === 'object') dentro.push(() => andar(x, `${aqui}[]`, `${onde ? `${onde} · ` : ''}${nome} ${i + 1}`)); });
        else if (valor.length) (onde ? soltos.push(`${nome}: ${valor.map((x) => escrever(campo, x)).join(', ')}`) : linhas.push(...partirLinha(nome, valor.map((x) => escrever(campo, x)).join(', '))));
      } else if (typeof valor === 'object') dentro.push(() => andar(valor, aqui, `${onde ? `${onde} · ` : ''}${nome}`));
      else if (onde) soltos.push(`${nome}: ${escrever(campo, valor)}`);
      else linhas.push(...partirLinha(nome, escrever(campo, valor)));
    }
    if (soltos.length) linhas.push(...partirLinha(onde, soltos.join(' · ')));
    for (const f of dentro) f();
  };
  if (corpo && typeof corpo === 'object') andar(corpo, '', '');
  return linhas;
};

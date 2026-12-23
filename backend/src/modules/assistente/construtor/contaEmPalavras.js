/** Uma conta (árvore do motor de fórmulas) escrita como a pessoa a leria no cartão, com o nome dos campos. Pura. */
const SINAIS = Object.freeze(/** @type {Record<string, string>} */ ({ somar: '+', subtrair: '−', multiplicar: '×', dividir: '÷' }));
const forte = (/** @type {any} */ op) => op === 'multiplicar' || op === 'dividir';
export const CONTAS = Object.freeze(/** @type {Record<string, string>} */ ({
  soma: 'soma de', media: 'média de', media_ponderada: 'média ponderada de', minimo: 'o menor', maximo: 'o maior', contagem: 'quantos', contagem_distinta: 'quantos diferentes em',
}));

/** @param {any} no @param {(id: string) => string} nome @param {(condicao: any) => string} [condicao] @returns {string} */
export const contaEmPalavras = (no, nome, condicao = () => 'a condição valer') => {
  const ler = (/** @type {any} */ x) => contaEmPalavras(x, nome, condicao);
  if (!no || typeof no !== 'object') return String(no ?? '');
  if (typeof no.campo === 'string') return nome(no.campo);
  if (no.valor !== undefined && no.op === undefined && no.agregar === undefined) return typeof no.valor === 'object' ? ler(no.valor) : String(no.valor).replace('.', ',');
  if (no.hoje === true) return 'hoje';
  if (no.agregar) return `${CONTAS[no.agregar] ?? no.agregar} ${no.valor === undefined ? 'itens' : ler(no.valor)}`;
  const args = Array.isArray(no.args) ? no.args : [];
  const [a, b] = args;
  if (Object.hasOwn(SINAIS, String(no.op))) {
    // O parêntese só entra quando a ordem da escola daria outro resultado.
    return args.map((/** @type {any} */ x, /** @type {number} */ i) => (Object.hasOwn(SINAIS, String(x?.op)) && (forte(no.op) || i > 0) && !(i === 0 && forte(x.op)) ? `(${ler(x)})` : ler(x))).join(` ${SINAIS[no.op]} `);
  }
  switch (no.op) {
    case 'percentual': return `${ler(a)} em % de ${ler(b)}`;
    case 'variacao_percentual': return `variação % de ${ler(b)} para ${ler(a)}`;
    case 'negativo': return `menos ${ler(a)}`;
    case 'minimo': return `o menor entre ${args.map(ler).join(' e ')}`;
    case 'maximo': return `o maior entre ${args.map(ler).join(' e ')}`;
    case 'se': return `${ler(a)} se ${condicao(no.condicao)}, senão ${ler(b)}`;
    case 'se_vazio': return `${ler(a)}, ou ${ler(b)} se estiver vazio`;
    case 'dias_entre': return `dias entre ${ler(a)} e ${ler(b)}`;
    case 'converter': return `${ler(a)} em ${no.para}`;
    default: return a === undefined ? 'conta própria' : ler(a);
  }
};

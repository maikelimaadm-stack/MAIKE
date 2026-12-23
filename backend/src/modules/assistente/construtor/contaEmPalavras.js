/** Uma conta (árvore do motor de fórmulas) escrita como a pessoa a leria no cartão, com o nome dos campos. Pura. */
const SINAIS = Object.freeze(/** @type {Record<string, string>} */ ({ somar: '+', subtrair: '−', multiplicar: '×', dividir: '÷' }));
const forte = (/** @type {any} */ op) => op === 'multiplicar' || op === 'dividir';
/** As contas que se leem como frase, e não como sinal. */
const EM_FRASE = new Set(['percentual', 'variacao_percentual', 'negativo', 'absoluto', 'arredondar', 'se', 'se_vazio', 'dias_entre', 'somar_dias', 'converter', 'em_unidade']);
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
  if (no.agregar) return `${CONTAS[no.agregar] ?? no.agregar} ${no.valor === undefined ? 'itens' : ler(no.valor)}${no.peso === undefined ? '' : `, pesada por ${ler(no.peso)}`}${no.onde === undefined ? '' : `, só quando ${condicao(no.onde)}`}`;
  const args = Array.isArray(no.args) ? no.args : [];
  const [a, b] = args;
  // A frase com vírgula ou "se" dentro de outra vai entre parênteses: sem isso não dá para saber o que ela alcança.
  const junto = (/** @type {any} */ x) => (EM_FRASE.has(String(x?.op)) ? `(${ler(x)})` : ler(x));
  if (Object.hasOwn(SINAIS, String(no.op))) {
    // O parêntese só entra quando a ordem da escola daria outro resultado.
    return args.map((/** @type {any} */ x, /** @type {number} */ i) => (Object.hasOwn(SINAIS, String(x?.op)) && (forte(no.op) || i > 0) && !(i === 0 && forte(x.op)) ? `(${ler(x)})` : junto(x))).join(` ${SINAIS[no.op]} `);
  }
  switch (no.op) {
    case 'percentual': return `${junto(a)} em % de ${junto(b)}`;
    case 'variacao_percentual': return `variação % de ${junto(b)} para ${junto(a)}`;
    case 'negativo': return `menos ${Object.hasOwn(SINAIS, String(a?.op)) ? `(${ler(a)})` : junto(a)}`;
    case 'absoluto': return `${junto(a)}, sem o sinal de menos`;
    case 'arredondar': return `${junto(a)}, arredondado ${no.casas ? `para ${no.casas} ${no.casas === 1 ? 'casa decimal' : 'casas decimais'}` : 'para número inteiro'}`;
    case 'minimo': return `o menor entre ${args.map(junto).join(' e ')}`;
    case 'maximo': return `o maior entre ${args.map(junto).join(' e ')}`;
    case 'se': return `${junto(a)} se ${condicao(no.condicao)}, senão ${junto(b)}`;
    case 'se_vazio': return `${junto(a)}, ou ${junto(b)} se estiver vazio`;
    case 'dias_entre': return `dias entre ${junto(a)} e ${junto(b)}`;
    case 'somar_dias': {
      // Dias antes vêm como número negativo, ou como o contrário de uma conta.
      const antes = b?.op === 'negativo' ? b.args?.[0] : /^-\d/.test(String(b?.valor ?? '')) ? { valor: String(b.valor).slice(1) } : null;
      const quantos = junto(antes ?? b);
      return `${junto(a)} ${antes ? 'menos' : 'mais'} ${quantos} ${quantos === '1' ? 'dia' : 'dias'}`;
    }
    case 'converter': return `${junto(a)} em ${no.para}`;
    case 'em_unidade': return `${junto(a)}, lido como ${no.unidade ?? no.grandeza}`;
    default: return a === undefined ? 'conta própria' : ler(a);
  }
};

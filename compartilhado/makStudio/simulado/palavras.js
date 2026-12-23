/**
 * Conversa SIMULADA do MAK Studio — ler palavras: achatar o texto sem perder a posição das letras, números em português e
 * o tipo que o nome de um campo sugere. Regras escritas, sem IA e sem chamada paga.
 */

/** Minúsculo e sem acento, com o MESMO tamanho do original: o que se acha aqui se recorta lá. @param {string} t */
export const achatar = (t) => [...t].map((c) => { const p = c.normalize('NFD')[0].toLowerCase(); return p.length === c.length ? p : c; }).join('');

const ARTIGO = /^(?:(?:de|do|da|dos|das|para|com|o|a|os|as|um|uma|esse|essa|este|esta|campo|coluna|campos|chamado|chamada)\s+)+/;
const RABO = /[\s"'“”.,;:!?]+$/;
/** Tira artigo, "campo", aspas e pontuação das pontas. @param {string} t */
export const limpar = (t) => {
  let s = t.trim().replace(/^["'“”]+/, '').replace(RABO, '');
  const m = ARTIGO.exec(`${achatar(s)} `);
  if (m) s = s.slice(m[0].length);
  return s.replace(/^["'“”]+/, '').replace(RABO, '').replace(/\s+/g, ' ');
};
/** Como o rótulo aparece na tela. @param {string} t */
export const rotulo = (t) => { const s = limpar(t); return s.charAt(0).toUpperCase() + s.slice(1); };

const MULTIPLO = { mil: 3, milhao: 6, milhoes: 6 };
export const NUMERO = String.raw`(?:r\$\s*)?(\d[\d.]*(?:,\d+)?)(?:\s*(mil|milhao|milhoes))?`;
/** "10 mil", "10.000,50", "1,5 mil" → texto de número; `null` se não for. @param {string} digitos @param {string|undefined} [vezes] */
export const lerNumero = (digitos, vezes) => {
  const [i, f = ''] = digitos.replace(/\.$/, '').split(',');
  // Ponto com três casas é milhar ("10.000"); com outra quantidade é decimal ("2.5").
  const milhar = /^\d{1,3}(\.\d{3})+$/.test(i);
  const [inteira, fracao] = milhar || !i.includes('.') ? [i.replace(/\./g, ''), f] : i.split('.');
  if (!/^\d{1,12}$/.test(inteira) || !/^\d{0,8}$/.test(fracao)) return null;
  const casas = vezes ? MULTIPLO[/** @type {keyof typeof MULTIPLO} */ (vezes)] : 0;
  const tudo = fracao.padEnd(casas, '0');
  const v = `${inteira}${tudo.slice(0, casas)}`.replace(/^0+(?=\d)/, '');
  const resto = tudo.slice(casas).replace(/0+$/, '');
  return resto ? `${v}.${resto}` : v;
};

/** Parte uma lista falada: "a, b e c". @param {string} t */
export const partirLista = (t) => {
  /** @type {string[]} */ const itens = [];
  let nivel = 0; let de = 0;
  const chato = achatar(t);
  for (let i = 0; i <= t.length; i += 1) {
    if (chato[i] === '(') nivel += 1;
    if (chato[i] === ')') nivel -= 1;
    const e = chato.slice(i, i + 3) === ' e ';
    if (i < t.length && (nivel > 0 || !(chato[i] === ',' || chato[i] === ';' || chato[i] === '\n' || e))) continue;
    itens.push(t.slice(de, i));
    de = i + (e ? 3 : 1);
  }
  return itens.map((x) => x.trim()).filter((x) => limpar(x));
};

const cadastro = (/** @type {string} */ alvo) => ({ tipo: 'vinculo', alvo });
/** Palavra no nome do campo → como ele nasce. A primeira que serve vale; a ordem importa. @type {ReadonlyArray<[RegExp, Record<string, any>]>} */
const SUGESTOES = [
  // "Data da assinatura" é data.
  [/^(?!data\b|hora\b).*\b(assinatura|rubrica)\b/, { tipo: 'assinatura' }],
  [/\b(qr|codigo de barras?)\b/, { tipo: 'codigo_lido' }],
  [/\bponto (no|do) mapa\b/, { tipo: 'ponto_geografico' }],
  [/\bpdf\b/, { tipo: 'documento' }],
  [/\b(anexo|anexos|arquivo|arquivos)\b/, { tipo: 'anexo' }],
  [/\b(fotos?|fotografias?|imagem|imagens)\b/, { tipo: 'foto' }],
  [/\b(gps|localizacao|posicao|coordenadas?)\b/, { tipo: 'gps' }],
  [/\b(observacao|observacoes|obs)\b/, { tipo: 'observacoes' }],
  [/\b(descricao|detalhes?|relato)\b/, { tipo: 'texto_longo' }],
  [/\bdata e hora\b/, { tipo: 'data_hora', padrao: 'agora' }],
  [/^data$/, { tipo: 'data', padrao: 'hoje', filtro: true, ordenavel: true }],
  [/\b(data|dia|vencimento|validade)\b/, { tipo: 'data', filtro: true, ordenavel: true }],
  [/\bhorimetro\b/, { tipo: 'horimetro' }],
  [/\b(hodometro|quilometragem|km)\b/, { tipo: 'quilometragem' }],
  [/\bhora\b/, { tipo: 'hora' }],
  [/\b(minutos|duracao)\b/, { tipo: 'duracao' }],
  [/\b(sim ou nao|confere|conferido)\b/, { tipo: 'sim_nao' }],
  [/(%|\bpercentual\b|\bporcentagem\b)/, { tipo: 'percentual' }],
  [/\b(valor|preco|custo)\b/, { tipo: 'monetario' }],
  [/(\bm3\b|m³|\bmetros? cubicos?\b)/, { tipo: 'volume', unidade: 'm³', casas: 3 }],
  [/\b(litros?|volume)\b/, { tipo: 'volume' }],
  [/\b(peso|quilos?|kg)\b/, { tipo: 'peso' }],
  [/\b(hectares?|area)\b/, { tipo: 'area' }],
  [/\b(email|e-mail)\b/, { tipo: 'email' }],
  [/\b(telefone|celular|whatsapp)\b/, { tipo: 'telefone' }],
  [/\b(responsavel|usuario|operador)\b/, { ...cadastro('usuario'), padrao: 'usuario_atual' }],
  [/\b(maquina|veiculo|caminhao|trator|implemento|equipamento)\b/, cadastro('bem_patrimonial')],
  [/\b(motorista|cliente|fornecedor|parceiro|comprador|funcionario|tratorista|pessoa)\b/, cadastro('parceiro')],
  [/\bdeposito\b/, cadastro('local_estoque')],
  [/\b(produto|insumo|material|combustivel)\b/, cadastro('produto')],
  [/\b(pasto|talhao|piquete)\b/, cadastro('area')],
  [/\b(setor|propriedade)\b/, cadastro('setor')],
  [/\bcentro de custo\b/, cadastro('centro_custo')],
  [/\b(situacao|status)\b/, { tipo: 'situacao', filtro: true }],
  [/\b(tipo|especie|categoria|classificacao|motivo|turno|gravidade)\b/, { tipo: 'lista', filtro: true }],
  [/\b(quantidade|quantas|quantos|qtd|numero de)\b/, { tipo: 'quantidade' }],
];
/** @param {string} nome @returns {Record<string, any>} */
export const comoNasce = (nome) => ({ ...(SUGESTOES.find(([r]) => r.test(achatar(nome)))?.[1] ?? { tipo: 'texto_curto' }) });
/** Tipo que ainda não pode ser publicado → a capacidade do aparelho que falta. */
export const CAPACIDADE_DO_TIPO = Object.freeze({ documento: 'documento', anexo: 'documento' });

/**
 * Rebanho por pasto × categoria, etapa 2 — as LINHAS da entrada de animais (uma por categoria), no formulário.
 *
 * Puro: sem React. A tela guarda as linhas como o usuário digitou (texto); aqui elas são conferidas e convertidas
 * para o corpo de `POST /lotes` (`linhas: [{ categoria, sexo, categoria_manejo_id, categoria_manejo_nome, cabecas,
 * peso_medio_kg, peso_origem_medio_kg, raca, idade_media_meses, sistema_produtivo }]`, 1 a 30). O servidor confere
 * de novo (`backend/src/modules/lotes/loteService.js` → `linhasDoCorpo`).
 */

import { inteiroPositivoDigitado, pesoDigitado } from "@/domain/lotes/correcaoEntrada";

/** Limite do servidor (`MAX_LINHAS_DA_ENTRADA`). */
export const MAX_LINHAS_DA_ENTRADA = 30;

/** Código que o servidor devolve quando a fazenda ainda não usa o rebanho por lançamentos e veio mais de uma linha. */
export const CODIGO_VARIAS_CATEGORIAS_SEM_LEDGER = "ENTRADA_VARIAS_CATEGORIAS_SEM_LEDGER";

/** Mensagem da tela para essa recusa (a do servidor, quando vier, tem preferência). */
export const MENSAGEM_VARIAS_CATEGORIAS_SEM_LEDGER =
  "Esta fazenda ainda não usa o rebanho por lançamentos: cadastre uma categoria por entrada.";

let sequencia = 0;

/**
 * Linha nova, vazia (os valores são o texto do campo).
 * @returns {{ chave: string, categoria_manejo_id: string, categoria: string, sexo: string, cabecas: string,
 *   peso_medio_kg: string, peso_origem_medio_kg: string, raca: string, idade_media_meses: string }}
 */
export const linhaVazia = () => {
  sequencia += 1;
  return {
    chave: `linha-${sequencia}`,
    categoria_manejo_id: "",
    categoria: "",
    sexo: "",
    cabecas: "",
    peso_medio_kg: "",
    peso_origem_medio_kg: "",
    raca: "",
    idade_media_meses: "",
  };
};

/** @param {unknown} v */
const texto = (v) => (v === null || v === undefined ? "" : String(v).trim());

/** @param {unknown} v */
const vazio = (v) => texto(v) === "";

/**
 * Idade média em meses: vazio → null; inteiro ≥ 0 → número; outro texto → NaN (erro no campo).
 * @param {unknown} v
 */
export const idadeDigitada = (v) => {
  if (vazio(v)) return null;
  const s = texto(v);
  if (!/^\d+$/.test(s)) return Number.NaN;
  const n = Number(s);
  return n <= 1200 ? n : Number.NaN;
};

/**
 * Erros por linha: `[{ indice, campos: ['categoria_manejo_id', 'cabecas', ...] }]` (vazio = tudo certo).
 * Cabeças: inteiro positivo. Pesos: vazio ou número > 0. Idade: vazio ou inteiro 0..1200. Categoria (vinda da
 * categoria de manejo): obrigatória. A mesma categoria duas vezes também é erro (o servidor recusa: seria o mesmo
 * grupo). O sexo vem da categoria de manejo e, como antes, não é exigido aqui.
 * @param {Array<Record<string, any>>} linhas
 * @param {{ compra?: boolean }} [opcoes]
 */
export const errosDasLinhas = (linhas, { compra = false } = {}) => {
  /** @type {Array<{ indice: number, campos: string[] }>} */
  const erros = [];
  const vistas = new Set();
  (Array.isArray(linhas) ? linhas : []).forEach((linha, indice) => {
    /** @type {string[]} */
    const campos = [];
    // A categoria (oficial) vem da categoria de manejo escolhida; o servidor exige a categoria em cada linha.
    if (vazio(linha?.categoria)) campos.push("categoria_manejo_id");
    else {
      const chave = `${texto(linha.categoria).toLowerCase()}|${texto(linha.categoria_manejo_id)}`;
      if (vistas.has(chave)) campos.push("categoria_manejo_id");
      vistas.add(chave);
    }
    if (Number.isNaN(inteiroPositivoDigitado(linha?.cabecas))) campos.push("cabecas");
    const peso = pesoDigitado(linha?.peso_medio_kg);
    if (!vazio(linha?.peso_medio_kg) && !(typeof peso === "number" && peso > 0)) campos.push("peso_medio_kg");
    if (compra) {
      const origem = pesoDigitado(linha?.peso_origem_medio_kg);
      if (!vazio(linha?.peso_origem_medio_kg) && !(typeof origem === "number" && origem > 0)) campos.push("peso_origem_medio_kg");
    }
    if (Number.isNaN(idadeDigitada(linha?.idade_media_meses))) campos.push("idade_media_meses");
    if (campos.length) erros.push({ indice, campos });
  });
  return erros;
};

/**
 * Linhas no formato do corpo de `POST /lotes`. Pesos vazios → null; peso na origem só na compra.
 * @param {Array<Record<string, any>>} linhas
 * @param {{ compra?: boolean, sistemaProdutivo?: string|null, categoriasManejo?: Array<Record<string, any>> }} [opcoes]
 */
export const linhasParaEnvio = (linhas, { compra = false, sistemaProdutivo = null, categoriasManejo = [] } = {}) =>
  (Array.isArray(linhas) ? linhas : []).map((linha) => {
    const cm = categoriasManejo.find((c) => String(c?.id) === texto(linha?.categoria_manejo_id));
    const peso = pesoDigitado(linha?.peso_medio_kg);
    const origem = compra ? pesoDigitado(linha?.peso_origem_medio_kg) : null;
    const idade = idadeDigitada(linha?.idade_media_meses);
    const cabecas = inteiroPositivoDigitado(linha?.cabecas);
    return {
      categoria: texto(linha?.categoria) || texto(cm?.nome),
      sexo: texto(linha?.sexo) || null,
      categoria_manejo_id: texto(linha?.categoria_manejo_id) || null,
      categoria_manejo_nome: texto(cm?.nome) || texto(linha?.categoria_manejo_nome) || null,
      cabecas: Number.isNaN(cabecas) ? 0 : cabecas,
      peso_medio_kg: typeof peso === "number" && peso > 0 ? peso : null,
      peso_origem_medio_kg: typeof origem === "number" && origem > 0 ? origem : null,
      raca: texto(linha?.raca).toUpperCase() || null,
      idade_media_meses: typeof idade === "number" && !Number.isNaN(idade) ? idade : null,
      sistema_produtivo: texto(sistemaProdutivo) || null,
    };
  });

/**
 * Linhas para as CONTAS da compra na tela (números; o que não é número vira vazio).
 * @param {Array<Record<string, any>>} linhas
 */
export const linhasParaContas = (linhas) =>
  (Array.isArray(linhas) ? linhas : []).map((linha) => {
    const cabecas = inteiroPositivoDigitado(linha?.cabecas);
    const peso = pesoDigitado(linha?.peso_medio_kg);
    const origem = pesoDigitado(linha?.peso_origem_medio_kg);
    return {
      cabecas: Number.isNaN(cabecas) ? 0 : cabecas,
      peso_medio_kg: typeof peso === "number" && peso > 0 ? peso : null,
      peso_origem_medio_kg: typeof origem === "number" && origem > 0 ? origem : null,
    };
  });

/** Total de cabeças das linhas (o que não é inteiro positivo não conta). @param {Array<Record<string, any>>} linhas */
export const cabecasDasLinhas = (linhas) => linhasParaContas(linhas).reduce((t, l) => t + l.cabecas, 0);

/**
 * Etapa 2: a recusa do servidor para mais de uma categoria numa fazenda que ainda não usa o rebanho por lançamentos.
 * @param {unknown} err
 * @returns {string|null} a mensagem a mostrar, ou null se a recusa é outra
 */
export const mensagemDeVariasCategoriasSemLedger = (err) => {
  const corpo = /** @type {any} */ (err)?.cause;
  const codigo = corpo?.code ?? /** @type {any} */ (err)?.code;
  if (codigo !== CODIGO_VARIAS_CATEGORIAS_SEM_LEDGER) return null;
  const doServidor = typeof corpo?.message === "string" && corpo.message.trim() ? corpo.message.trim() : "";
  return doServidor ? `${doServidor.charAt(0).toUpperCase()}${doServidor.slice(1)}.`.replace(/\.\.$/, ".") : MENSAGEM_VARIAS_CATEGORIAS_SEM_LEDGER;
};

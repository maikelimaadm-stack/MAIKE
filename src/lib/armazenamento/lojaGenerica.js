/**
 * SQLite no app — etapa 1: a mesma superfície das funções genéricas do IndexedDB, sobre a tabela
 * `registros` (uma linha por registro: banco, loja, chave, tipo da chave e o JSON do registro).
 *
 * Respeita a chave (keyPath) e o autoincremento de cada loja como o IndexedDB:
 * - `adicionar` falha (ConstraintError) se a chave já existe; `gravar` substitui.
 * - Loja com autoincremento gera 1, 2, 3… (a sequência nunca volta atrás, nem depois de apagar ou
 *   limpar), põe a chave gerada no registro e devolve a chave como NÚMERO.
 * - Chave numérica volta número; chave texto volta texto. A lista sai na ordem das chaves (números
 *   antes de textos, como o IndexedDB).
 * - Arquivos do registro (fotos, áudios) saem junto quando o registro sai, a loja é limpa ou o
 *   registro é regravado sem eles — sem deixar lixo na pasta.
 *
 * Etapa 1b:
 * - A serialização é síncrona; os arquivos novos são escritos ANTES e FORA da fila do banco (a fila não fica
 *   parada enquanto uma foto de MB passa pela ponte), e os que saíram são apagados DEPOIS, também fora dela.
 * - Leitura "sem arquivos" (`{semArquivos: true}`): o registro volta com `ArquivoGuardado` no lugar de cada arquivo
 *   (tipo, nome e tamanho, sem ler os bytes). Para contar, listar e mostrar tamanho. Gravar de volta esse registro
 *   mantém o MESMO arquivo (só os outros campos mudam).
 */
import { definicaoDaLoja } from './definicoesDasLojas.js';
import { naFilaDoBanco, nomeSeguro } from './bancoSQLite.js';
import { desserializar, desserializarSemArquivos, serializar, temArquivoNoTexto } from './serializacao.js';
import {
  apagarArquivo,
  arquivoEmEscrita,
  escreverArquivo,
  lerArquivo,
  liberarDaEscrita,
  listarArquivos,
  novoCaminhoDeArquivo,
} from './arquivosDoAparelho.js';

/** Quantas chaves vão juntas num comando. */
const LOTE = 100;

const erroDeDados = (/** @type {string} */ mensagem) => {
  const erro = new Error(mensagem);
  erro.name = 'DataError';
  return erro;
};

/**
 * Chave válida (só texto e número, que é o que as lojas do app usam) → forma guardada.
 * @param {unknown} chave @returns {{texto: string, tipo: 'numero'|'texto'}}
 */
export const formaDaChave = (chave) => {
  if (typeof chave === 'number' && !Number.isNaN(chave)) return { texto: String(chave), tipo: 'numero' };
  if (typeof chave === 'string') return { texto: chave, tipo: 'texto' };
  throw erroDeDados(`chave inválida: ${String(chave)}`);
};

const ORDEM =
  "ORDER BY CASE tipo_chave WHEN 'numero' THEN 0 ELSE 1 END, CASE tipo_chave WHEN 'numero' THEN CAST(chave AS REAL) END, chave";

/** Valor do campo `keyPath` (aceita caminho com ponto, como o IndexedDB). @param {any} valor @param {string} keyPath */
const lerCaminho = (valor, keyPath) =>
  keyPath.split('.').reduce((atual, parte) => (atual !== null && typeof atual === 'object' ? atual[parte] : undefined), valor);

/** @typedef {{semArquivos?: boolean}} OpcoesDeLeitura */
/** @typedef {{prioridade?: 'alta'|'baixa', nome?: string}} OpcoesDaFila */

// ── Gravação com arquivos ─────────────────────────────────────────────────

/** Dentro da transação a serialização não escolhe caminho novo: todos foram escolhidos (e escritos) antes. */
const semCaminhoNovo = () => {
  throw new Error('arquivo novo apareceu dentro da transação (devia ter sido escrito antes)');
};

/**
 * Opções da serialização DENTRO da transação: os mesmos caminhos já escritos, e nenhum caminho novo.
 * @param {ContextoDaGravacao} contexto @returns {import('./serializacao.js').OpcoesDeSerializar}
 */
export const opcoesDaTransacao = (contexto) => ({ novoCaminho: semCaminhoNovo, caminhos: contexto.caminhos });

/**
 * @typedef {{
 *   caminhos: Map<object, string>,
 *   antigos: string[],
 *   tipos: Map<string, {tipo: string|null, tamanho: number}>,
 *   nadaGravado: boolean,
 * }} ContextoDaGravacao
 *   `caminhos`: conteúdo → caminho já escrito; `antigos`: arquivos a apagar depois da confirmação; `nadaGravado`: a
 *   operação desistiu de gravar (os arquivos escritos para ela saem)
 */

/**
 * Uma gravação com arquivos:
 *  1. serializa cada valor (síncrono) só para achar os conteúdos binários e escolher os caminhos;
 *  2. escreve esses arquivos FORA da fila do banco (protegidos da limpeza de soltos até o fim);
 *  3. roda `operacao` numa transação, na fila do banco (ela serializa de novo, com os mesmos caminhos);
 *  4. confirmado: apaga os arquivos que saíram, fora da fila. Falhou: apaga os que escreveu.
 * Se o app fechar no meio, sobra no máximo um arquivo solto (a limpeza o apaga) — nunca falta um.
 *
 * @template T
 * @param {unknown[]} valores o que vai ser gravado (para achar os arquivos)
 * @param {(ex: import('./bancoSQLite.js').Executor, contexto: ContextoDaGravacao) => Promise<T>} operacao
 * @param {OpcoesDaFila} [opcoes]
 * @returns {Promise<T>}
 */
export const gravacaoComArquivos = async (valores, operacao, opcoes = {}) => {
  /** @type {ContextoDaGravacao} */
  const contexto = { caminhos: new Map(), antigos: [], tipos: new Map(), nadaGravado: false };
  /** @type {import('./serializacao.js').ArquivoNovo[]} */
  const novos = [];
  for (const valor of valores) {
    for (const a of serializar(valor, { novoCaminho: novoCaminhoDeArquivo, caminhos: contexto.caminhos }).novos) {
      if (contexto.tipos.has(a.caminho)) continue;
      contexto.tipos.set(a.caminho, { tipo: a.tipo, tamanho: a.tamanho });
      novos.push(a);
    }
  }
  const escritos = [];
  let confirmado = false;
  try {
    for (const a of novos) {
      escritos.push(a.caminho);
      await escreverArquivo(a.caminho, a.conteudo);
    }
    const resultado = await naFilaDoBanco((ex) => ex.transacao(() => operacao(ex, contexto)), opcoes);
    confirmado = true;
    return resultado;
  } finally {
    if (!confirmado || contexto.nadaGravado) for (const caminho of escritos) await apagarArquivo(caminho).catch(() => {});
    liberarDaEscrita(escritos);
    if (confirmado) {
      for (const caminho of contexto.antigos) {
        await apagarArquivo(caminho).catch((erro) => console.warn('[armazenamento] arquivo antigo não apagado:', caminho, erro));
      }
    }
  }
};

/**
 * Serializa o valor dentro da transação (caminhos já escritos) e acerta a tabela `arquivos` do registro: os arquivos
 * que ele deixou de usar saem (e vão para `contexto.antigos`), os novos entram. Um `ArquivoGuardado` só vale no
 * MESMO registro de onde foi lido.
 *
 * @param {import('./bancoSQLite.js').Executor} ex @param {ContextoDaGravacao} contexto
 * @param {string} banco @param {string} loja @param {string} chaveTexto @param {unknown} valor
 * @returns {Promise<{json: string, comandos: {statement: string, values: unknown[]}[]}>}
 */
export const serializarNoRegistro = async (ex, contexto, banco, loja, chaveTexto, valor) => {
  const s = serializar(valor, opcoesDaTransacao(contexto));
  return { json: s.json, comandos: await acertarArquivos(ex, contexto, banco, loja, chaveTexto, [...s.novos.map((a) => a.caminho), ...s.mantidos]) };
};

/**
 * Acerta a tabela `arquivos` de um registro para que ele use exatamente `usados`.
 * @param {import('./bancoSQLite.js').Executor} ex @param {ContextoDaGravacao} contexto
 * @param {string} banco @param {string} loja @param {string} chaveTexto @param {string[]} usados
 */
export const acertarArquivos = async (ex, contexto, banco, loja, chaveTexto, usados) => {
  const antes = (await ex.consultar('SELECT caminho FROM arquivos WHERE banco = ? AND loja = ? AND chave = ?', [banco, loja, chaveTexto])).map((l) =>
    String(l.caminho),
  );
  const conjunto = new Set(usados);
  const jaEram = new Set(antes);
  for (const caminho of conjunto) {
    if (!jaEram.has(caminho) && !contexto.tipos.has(caminho)) {
      throw erroDeDados(`o arquivo ${caminho} não é deste registro (${loja}/${chaveTexto})`);
    }
  }
  const sair = antes.filter((c) => !conjunto.has(c));
  for (let i = 0; i < sair.length; i += LOTE) {
    const bloco = sair.slice(i, i + LOTE);
    await ex.rodar(`DELETE FROM arquivos WHERE caminho IN (${bloco.map(() => '?').join(', ')})`, bloco);
  }
  contexto.antigos.push(...sair);
  const agora = new Date().toISOString();
  return [...conjunto]
    .filter((c) => !jaEram.has(c))
    .map((caminho) => ({
      statement: 'INSERT OR REPLACE INTO arquivos (caminho, banco, loja, chave, tipo, tamanho, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?)',
      values: [caminho, banco, loja, chaveTexto, contexto.tipos.get(caminho)?.tipo ?? null, contexto.tipos.get(caminho)?.tamanho ?? 0, agora],
    }));
};

/**
 * Tira da tabela `arquivos` os arquivos de um registro (ou da loja inteira); os caminhos vão para `antigos`, para
 * apagar do disco depois da confirmação.
 * @param {import('./bancoSQLite.js').Executor} ex @param {{antigos: string[]}} contexto
 * @param {string} banco @param {string} loja @param {string} [chaveTexto]
 */
export const soltarArquivos = async (ex, contexto, banco, loja, chaveTexto) => {
  const filtro = chaveTexto === undefined ? '' : ' AND chave = ?';
  const valores = chaveTexto === undefined ? [banco, loja] : [banco, loja, chaveTexto];
  const linhas = await ex.consultar(`SELECT caminho FROM arquivos WHERE banco = ? AND loja = ?${filtro}`, valores);
  if (linhas.length) await ex.rodar(`DELETE FROM arquivos WHERE banco = ? AND loja = ?${filtro}`, valores);
  contexto.antigos.push(...linhas.map((l) => String(l.caminho)));
};

/** @param {import('./bancoSQLite.js').Executor} ex @param {string} banco @param {string} loja */
const ultimoDaSequencia = async (ex, banco, loja) => {
  const linhas = await ex.consultar('SELECT ultimo FROM sequencias WHERE banco = ? AND loja = ?', [banco, loja]);
  return Number(linhas[0]?.ultimo ?? 0) || 0;
};

/** @param {import('./bancoSQLite.js').Executor} ex @param {string} banco @param {string} loja @param {number} ultimo */
const ajustarSequencia = async (ex, banco, loja, ultimo) => {
  const atual = await ultimoDaSequencia(ex, banco, loja);
  if (ultimo > atual) {
    await ex.rodar('INSERT OR REPLACE INTO sequencias (banco, loja, ultimo) VALUES (?, ?, ?)', [banco, loja, ultimo]);
  }
};

/**
 * Prepara a chave do registro: lida do keyPath, ou gerada pela sequência (autoincremento).
 * Devolve o valor a guardar (com a chave gerada no keyPath) e a chave.
 *
 * @param {import('./bancoSQLite.js').Executor} ex @param {string} banco @param {string} loja @param {any} valor
 */
const prepararChave = async (ex, banco, loja, valor) => {
  const { keyPath, autoIncrement } = definicaoDaLoja(banco, loja);
  if (valor === null || typeof valor !== 'object') throw erroDeDados('o registro precisa ser um objeto');
  let chave = lerCaminho(valor, keyPath);
  let guardar = valor;
  if (chave === undefined && autoIncrement) {
    if (keyPath.includes('.')) throw erroDeDados('autoincremento com chave composta não é suportado');
    chave = (await ultimoDaSequencia(ex, banco, loja)) + 1;
    guardar = { ...valor, [keyPath]: chave };
  }
  const forma = formaDaChave(chave);
  if (autoIncrement && forma.tipo === 'numero' && chave >= 1) {
    await ajustarSequencia(ex, banco, loja, Math.floor(/** @type {number} */ (chave)));
  }
  return { guardar, chave, forma };
};

/**
 * Põe um registro preparado (linha do registro + arquivos dele).
 * @param {import('./bancoSQLite.js').Executor} ex @param {ContextoDaGravacao} contexto
 * @param {string} banco @param {string} loja @param {{texto: string, tipo: string}} forma @param {unknown} guardar
 */
const porRegistro = async (ex, contexto, banco, loja, forma, guardar) => {
  const { json, comandos } = await serializarNoRegistro(ex, contexto, banco, loja, forma.texto, guardar);
  await ex.rodarVarios([
    {
      statement: 'INSERT OR REPLACE INTO registros (banco, loja, chave, tipo_chave, dados) VALUES (?, ?, ?, ?, ?)',
      values: [banco, loja, forma.texto, forma.tipo, json],
    },
    ...comandos,
  ]);
};

/** `add` do IndexedDB: falha se a chave já existe. Devolve a chave. */
export const adicionar = (/** @type {string} */ banco, /** @type {string} */ loja, /** @type {any} */ valor) => {
  definicaoDaLoja(banco, loja);
  return gravacaoComArquivos([valor], async (ex, contexto) => {
    const { guardar, chave, forma } = await prepararChave(ex, banco, loja, valor);
    const ja = await ex.consultar('SELECT 1 AS existe FROM registros WHERE banco = ? AND loja = ? AND chave = ?', [banco, loja, forma.texto]);
    if (ja.length) {
      const erro = new Error(`chave já existe na loja "${loja}": ${forma.texto}`);
      erro.name = 'ConstraintError';
      throw erro;
    }
    await porRegistro(ex, contexto, banco, loja, forma, guardar);
    return chave;
  });
};

/**
 * `put` do IndexedDB: cria ou substitui. Devolve a chave.
 * `aindaVale` (opcional): conferido DENTRO do trabalho do banco, logo antes de gravar; `false` = não grava nada (a
 * gravação por trás de uma cópia que foi esquecida enquanto esperava a vez). Aí devolve `undefined`.
 * @param {string} banco @param {string} loja @param {any} valor @param {OpcoesDaFila & {aindaVale?: () => boolean}} [opcoes]
 */
export const gravar = (banco, loja, valor, opcoes = {}) => {
  definicaoDaLoja(banco, loja);
  const { aindaVale, ...daFila } = opcoes;
  return gravacaoComArquivos(
    [valor],
    async (ex, contexto) => {
      if (aindaVale && !aindaVale()) {
        contexto.nadaGravado = true;
        return undefined;
      }
      const { guardar, chave, forma } = await prepararChave(ex, banco, loja, valor);
      await porRegistro(ex, contexto, banco, loja, forma, guardar);
      return chave;
    },
    daFila,
  );
};

/**
 * Vários `put` numa transação só: tudo ou nada. Chave inválida recusa antes de gravar qualquer um;
 * falha do banco no meio desfaz tudo e devolve `{success: false, errors}` (como o IndexedDB).
 *
 * @param {string} banco @param {string} loja @param {any[]} itens
 * @returns {Promise<{success: boolean, errors: unknown[]}>}
 */
export const gravarVarios = async (banco, loja, itens) => {
  const lista = Array.isArray(itens) ? itens : [];
  const { keyPath, autoIncrement } = definicaoDaLoja(banco, loja);
  for (const item of lista) {
    if (item === null || typeof item !== 'object') throw erroDeDados('o registro precisa ser um objeto');
    const chave = lerCaminho(item, keyPath);
    if (!(chave === undefined && autoIncrement)) formaDaChave(chave);
  }
  if (!lista.length) return { success: true, errors: [] };
  try {
    await gravacaoComArquivos(lista, async (ex, contexto) => {
      for (const item of lista) {
        const { guardar, forma } = await prepararChave(ex, banco, loja, item);
        await porRegistro(ex, contexto, banco, loja, forma, guardar);
      }
    });
    return { success: true, errors: [] };
  } catch (erro) {
    return { success: false, errors: [erro] };
  }
};

// ── Leitura ───────────────────────────────────────────────────────────────

/**
 * Lê linhas (`dados`) e devolve os registros. O texto é decodificado FORA da fila do banco; só quando é preciso ler
 * arquivos (leitura completa de registro que tem arquivo) os arquivos são lidos dentro do mesmo trabalho (o arquivo
 * não pode ser trocado no meio).
 * @param {(ex: import('./bancoSQLite.js').Executor) => Promise<Record<string, any>[]>|null} consultar `null`: não deu
 *   para consultar assim (quem chama faz de outro jeito)
 * @param {OpcoesDeLeitura} opcoes
 * @returns {Promise<any[]|null>}
 */
const lerRegistros = async (consultar, opcoes) => {
  const r = await naFilaDoBanco(async (ex) => {
    const linhas = await consultar(ex);
    if (!linhas) return null;
    const textos = linhas.map((l) => String(l.dados));
    if (opcoes.semArquivos || !textos.some(temArquivoNoTexto)) return { textos };
    const valores = [];
    for (const texto of textos) valores.push(await desserializar(texto, lerArquivo));
    return { valores };
  });
  if (!r) return null;
  return r.valores ?? r.textos.map(desserializarSemArquivos);
};

/** `get` do IndexedDB: o registro ou undefined. */
export const ler = (/** @type {string} */ banco, /** @type {string} */ loja, /** @type {unknown} */ chave, /** @type {OpcoesDeLeitura} */ opcoes = {}) => {
  definicaoDaLoja(banco, loja);
  const forma = formaDaChave(chave);
  return lerRegistros(
    (ex) => ex.consultar('SELECT dados FROM registros WHERE banco = ? AND loja = ? AND chave = ? AND tipo_chave = ?', [banco, loja, forma.texto, forma.tipo]),
    opcoes,
  ).then((lista) => lista?.[0]);
};

/** `getAll` do IndexedDB, na ordem das chaves. */
export const lerTodos = (/** @type {string} */ banco, /** @type {string} */ loja, /** @type {OpcoesDeLeitura} */ opcoes = {}) => {
  definicaoDaLoja(banco, loja);
  return /** @type {Promise<any[]>} */ (
    lerRegistros((ex) => ex.consultar(`SELECT dados FROM registros WHERE banco = ? AND loja = ? ${ORDEM}`, [banco, loja]), opcoes)
  );
};

/** Valor que pode ser chave de índice (o IndexedDB ignora o registro em que o campo não é chave). */
const valeComoChaveDeIndice = (/** @type {unknown} */ v) => typeof v === 'string' || (typeof v === 'number' && !Number.isNaN(v));

/**
 * `index(nome).getAll(valor)` do IndexedDB: registros cujo campo do índice é igual ao valor (texto
 * não é igual a número). Sem valor, todos os que têm o campo. Ordem das chaves.
 *
 * @param {string} banco @param {string} loja @param {string} indice @param {unknown} valor @param {OpcoesDeLeitura} [opcoes]
 */
export const lerPorIndice = async (banco, loja, indice, valor, opcoes = {}) => {
  const definicao = definicaoDaLoja(banco, loja);
  const campo = definicao.indices[indice];
  if (!campo) {
    const erro = new Error(`índice "${indice}" não existe na loja "${loja}"`);
    erro.name = 'NotFoundError';
    throw erro;
  }
  if (valor !== undefined) formaDaChave(valor);
  // banco e loja escritos no comando: é o que deixa o SQLite usar o índice parcial da loja.
  const expressao = `json_extract(dados, '$.${campo}')`;
  const base = `SELECT dados FROM registros WHERE banco = '${banco}' AND loja = '${loja}' AND json_type(dados, '$.${campo}') IN ('integer', 'real', 'text')`;
  const pelaExpressao = await lerRegistros((ex) => {
    if (!(ex.temJson && nomeSeguro(campo) && nomeSeguro(banco) && nomeSeguro(loja))) return null;
    return valor === undefined
      ? ex.consultar(`${base} ORDER BY CASE json_type(dados, '$.${campo}') WHEN 'text' THEN 1 ELSE 0 END, ${expressao}, ${ORDEM.slice('ORDER BY '.length)}`)
      : ex.consultar(
          `${base} AND ${expressao} = ? AND json_type(dados, '$.${campo}') ${typeof valor === 'string' ? "= 'text'" : "IN ('integer', 'real')"} ${ORDEM}`,
          [valor],
        );
  }, opcoes);
  if (pelaExpressao) return pelaExpressao;
  // Sem as funções JSON: lê a loja sem arquivos e filtra aqui; os achados são relidos completos se precisar.
  const todos = await lerTodos(banco, loja, { semArquivos: true });
  const achados = todos.filter((r) => {
    const v = lerCaminho(r, campo);
    if (!valeComoChaveDeIndice(v)) return false;
    return valor === undefined || v === valor;
  });
  /** @type {any[]} */
  let ordenados = achados;
  if (valor === undefined) {
    // Sem valor, a ordem é a do campo (números antes de textos); empate fica na ordem das chaves.
    const peso = (/** @type {any} */ v) => (typeof v === 'string' ? 1 : 0);
    ordenados = achados
      .map((r, i) => ({ r, i, v: lerCaminho(r, campo) }))
      .sort((a, b) => peso(a.v) - peso(b.v) || (a.v < b.v ? -1 : a.v > b.v ? 1 : a.i - b.i))
      .map((x) => x.r);
  }
  if (opcoes.semArquivos) return ordenados;
  const { keyPath } = definicao;
  const completos = [];
  for (const r of ordenados) completos.push((await ler(banco, loja, lerCaminho(r, keyPath))) ?? r);
  return completos;
};

// ── Apagar, limpar, contar ────────────────────────────────────────────────

/** `delete` do IndexedDB (chave que não existe não é erro). */
export const apagar = (/** @type {string} */ banco, /** @type {string} */ loja, /** @type {unknown} */ chave) => {
  definicaoDaLoja(banco, loja);
  const forma = formaDaChave(chave);
  return gravacaoComArquivos([], async (ex, contexto) => {
    const linhas = await ex.consultar('SELECT 1 AS existe FROM registros WHERE banco = ? AND loja = ? AND chave = ? AND tipo_chave = ?', [
      banco,
      loja,
      forma.texto,
      forma.tipo,
    ]);
    if (!linhas.length) return;
    await soltarArquivos(ex, contexto, banco, loja, forma.texto);
    await ex.rodar('DELETE FROM registros WHERE banco = ? AND loja = ? AND chave = ? AND tipo_chave = ?', [banco, loja, forma.texto, forma.tipo]);
  });
};

/** `clear` do IndexedDB (a sequência do autoincremento continua de onde estava). */
export const limpar = (/** @type {string} */ banco, /** @type {string} */ loja) => {
  definicaoDaLoja(banco, loja);
  return gravacaoComArquivos([], async (ex, contexto) => {
    await soltarArquivos(ex, contexto, banco, loja);
    await ex.rodar('DELETE FROM registros WHERE banco = ? AND loja = ?', [banco, loja]);
  });
};

/** `count` do IndexedDB. */
export const contar = (/** @type {string} */ banco, /** @type {string} */ loja) => {
  definicaoDaLoja(banco, loja);
  return naFilaDoBanco(async (ex) => {
    const linhas = await ex.consultar('SELECT COUNT(*) AS n FROM registros WHERE banco = ? AND loja = ?', [banco, loja]);
    return Number(linhas[0]?.n ?? 0);
  });
};

// ── Migração do IndexedDB ─────────────────────────────────────────────────

/**
 * Migração: começa a cópia de uma loja (apaga o que havia nela no SQLite). Junto com `acrescentarNaLoja`, a loja do
 * SQLite fica IGUAL à do IndexedDB, e copiar de novo dá o mesmo resultado. Aceita loja que o app não conhece (fica
 * guardada como cópia).
 * @param {string} banco @param {string} loja
 */
export const comecarCopiaDaLoja = (banco, loja) =>
  gravacaoComArquivos([], async (ex, contexto) => {
    await soltarArquivos(ex, contexto, banco, loja);
    await ex.rodar('DELETE FROM registros WHERE banco = ? AND loja = ?', [banco, loja]);
  });

/**
 * Migração: acrescenta uma fatia de registros (com as mesmas chaves) numa transação. A sequência do autoincremento
 * fica no maior id numérico copiado (nunca volta atrás).
 * @param {string} banco @param {string} loja @param {{chave: unknown, valor: unknown}[]} pares
 */
export const acrescentarNaLoja = (banco, loja, pares) => {
  const formas = pares.map((p) => formaDaChave(p.chave));
  return gravacaoComArquivos(
    pares.map((p) => p.valor),
    async (ex, contexto) => {
      let maior = 0;
      for (let i = 0; i < pares.length; i += 1) {
        await porRegistro(ex, contexto, banco, loja, formas[i], pares[i].valor);
        if (formas[i].tipo === 'numero') maior = Math.max(maior, Math.floor(Number(formas[i].texto)));
      }
      if (maior > 0) await ajustarSequencia(ex, banco, loja, maior);
    },
    { nome: `cópia de ${banco}/${loja}` },
  );
};

/**
 * Apaga da pasta do app os arquivos que nenhum registro usa (sobra de gravação interrompida). Roda na fila do banco
 * e pula o que está sendo escrito agora (arquivo de gravação em andamento). Vai na vez baixa: não atrasa a abertura
 * nem as telas. Nunca lança.
 * @returns {Promise<number>} quantos apagou
 */
export const limparArquivosSoltos = async () => {
  try {
    const soltos = await naFilaDoBanco(
      async (ex) => {
        const naPasta = await listarArquivos();
        if (!naPasta.length) return [];
        const usados = new Set((await ex.consultar('SELECT caminho FROM arquivos')).map((l) => String(l.caminho)));
        return naPasta.filter((caminho) => !usados.has(caminho) && !arquivoEmEscrita(caminho));
      },
      { prioridade: 'baixa', nome: 'limpeza de arquivos soltos' },
    );
    let apagados = 0;
    for (const caminho of soltos) {
      // Escrito depois da conferência (gravação nova com o mesmo caminho é impossível: o caminho é sempre novo).
      if (arquivoEmEscrita(caminho)) continue;
      await apagarArquivo(caminho).then(
        () => {
          apagados += 1;
        },
        () => {},
      );
    }
    return apagados;
  } catch (erro) {
    console.warn('[armazenamento] limpeza de arquivos soltos falhou:', erro);
    return 0;
  }
};

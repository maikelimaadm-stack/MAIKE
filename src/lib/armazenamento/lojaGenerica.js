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
 *   registro é regravado — sem deixar lixo na pasta.
 */
import { definicaoDaLoja } from './definicoesDasLojas.js';
import { emTransacao, naFilaDoBanco, nomeSeguro } from './bancoSQLite.js';
import { serializar, desserializar } from './serializacao.js';
import { apagarArquivo, gravarArquivo, lerArquivo, listarArquivos } from './arquivosDoAparelho.js';

/** Quantos comandos vão juntos numa ida ao plugin. */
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

/** @param {string} texto @param {string} tipo */
const chaveDeVolta = (texto, tipo) => (tipo === 'numero' ? Number(texto) : texto);

const ORDEM =
  "ORDER BY CASE tipo_chave WHEN 'numero' THEN 0 ELSE 1 END, CASE tipo_chave WHEN 'numero' THEN CAST(chave AS REAL) END, chave";

/** @param {Record<string, any>[]} linhas */
const decodificarLinhas = async (linhas) => {
  const saida = [];
  for (const linha of linhas) saida.push(await desserializar(linha.dados, lerArquivo));
  return saida;
};

/** Valor do campo `keyPath` (aceita caminho com ponto, como o IndexedDB). @param {any} valor @param {string} keyPath */
const lerCaminho = (valor, keyPath) =>
  keyPath.split('.').reduce((atual, parte) => (atual !== null && typeof atual === 'object' ? atual[parte] : undefined), valor);

/**
 * Comandos que tiram os arquivos de um registro (ou de uma loja) do banco; devolve os caminhos para
 * apagar do disco DEPOIS que a transação confirmar.
 * @param {import('./bancoSQLite.js').Executor} ex @param {string} banco @param {string} loja @param {string} [chave]
 */
const soltarArquivos = async (ex, banco, loja, chave) => {
  const filtro = chave === undefined ? '' : ' AND chave = ?';
  const valores = chave === undefined ? [banco, loja] : [banco, loja, chave];
  const linhas = await ex.consultar(`SELECT caminho FROM arquivos WHERE banco = ? AND loja = ?${filtro}`, valores);
  if (linhas.length) await ex.rodar(`DELETE FROM arquivos WHERE banco = ? AND loja = ?${filtro}`, valores);
  return linhas.map((l) => String(l.caminho));
};

/**
 * Uma gravação: arquivos novos são apagados se a transação falhar; os antigos, só depois que ela
 * confirmar (se o app fechar no meio, sobra no máximo um arquivo solto — nunca falta um).
 *
 * @template T
 * @param {(ex: import('./bancoSQLite.js').Executor, arquivos: {novos: string[], antigos: string[]}) => Promise<T>} operacao
 * @returns {Promise<T>}
 */
const gravacao = (operacao, opcoes = {}) =>
  naFilaDoBanco(async (ex) => {
    const arquivos = { novos: /** @type {string[]} */ ([]), antigos: /** @type {string[]} */ ([]) };
    let resultado;
    try {
      resultado = await ex.transacao(() => operacao(ex, arquivos));
    } catch (erro) {
      for (const caminho of arquivos.novos) await apagarArquivo(caminho).catch(() => {});
      throw erro;
    }
    for (const caminho of arquivos.antigos) {
      await apagarArquivo(caminho).catch((erro) => console.warn('[armazenamento] arquivo antigo não apagado:', caminho, erro));
    }
    return resultado;
  }, opcoes);

/**
 * Serializa gravando os arquivos e anotando os caminhos novos.
 * @param {unknown} valor @param {{novos: string[]}} arquivos
 */
const serializarAnotando = (valor, arquivos) =>
  serializar(valor, async (bytes) => {
    const caminho = await gravarArquivo(bytes);
    arquivos.novos.push(caminho);
    return caminho;
  });

/**
 * Comandos para pôr UM registro (já com a chave) na loja: linha do registro + linhas dos arquivos.
 * @param {string} banco @param {string} loja @param {{texto: string, tipo: string}} chave
 * @param {{json: string, arquivos: import('./serializacao.js').ArquivoGravado[]}} serializado
 */
const comandosDoRegistro = (banco, loja, chave, serializado) => {
  const agora = new Date().toISOString();
  return [
    {
      statement: 'INSERT OR REPLACE INTO registros (banco, loja, chave, tipo_chave, dados) VALUES (?, ?, ?, ?, ?)',
      values: [banco, loja, chave.texto, chave.tipo, serializado.json],
    },
    ...serializado.arquivos.map((a) => ({
      statement:
        'INSERT OR REPLACE INTO arquivos (caminho, banco, loja, chave, tipo, tamanho, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?)',
      values: [a.caminho, banco, loja, chave.texto, a.tipo, a.tamanho, agora],
    })),
  ];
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
 * Põe um registro preparado, trocando os arquivos antigos dele.
 * @param {import('./bancoSQLite.js').Executor} ex @param {{novos: string[], antigos: string[]}} arquivos
 * @param {string} banco @param {string} loja @param {{texto: string, tipo: string}} forma @param {unknown} guardar
 */
const porRegistro = async (ex, arquivos, banco, loja, forma, guardar) => {
  const serializado = await serializarAnotando(guardar, arquivos);
  arquivos.antigos.push(...(await soltarArquivos(ex, banco, loja, forma.texto)));
  await ex.rodarVarios(comandosDoRegistro(banco, loja, forma, serializado));
};

/** `add` do IndexedDB: falha se a chave já existe. Devolve a chave. */
export const adicionar = (/** @type {string} */ banco, /** @type {string} */ loja, /** @type {any} */ valor) =>
  gravacao(async (ex, arquivos) => {
    const { guardar, chave, forma } = await prepararChave(ex, banco, loja, valor);
    const ja = await ex.consultar('SELECT 1 AS existe FROM registros WHERE banco = ? AND loja = ? AND chave = ?', [
      banco,
      loja,
      forma.texto,
    ]);
    if (ja.length) {
      const erro = new Error(`chave já existe na loja "${loja}": ${forma.texto}`);
      erro.name = 'ConstraintError';
      throw erro;
    }
    await porRegistro(ex, arquivos, banco, loja, forma, guardar);
    return chave;
  });

/** `put` do IndexedDB: cria ou substitui. Devolve a chave. */
export const gravar = (/** @type {string} */ banco, /** @type {string} */ loja, /** @type {any} */ valor, opcoes = {}) =>
  gravacao(async (ex, arquivos) => {
    const { guardar, chave, forma } = await prepararChave(ex, banco, loja, valor);
    await porRegistro(ex, arquivos, banco, loja, forma, guardar);
    return chave;
  }, opcoes);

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
    await gravacao(async (ex, arquivos) => {
      for (const item of lista) {
        const { guardar, forma } = await prepararChave(ex, banco, loja, item);
        await porRegistro(ex, arquivos, banco, loja, forma, guardar);
      }
    });
    return { success: true, errors: [] };
  } catch (erro) {
    return { success: false, errors: [erro] };
  }
};

/** `get` do IndexedDB: o registro ou undefined. */
export const ler = (/** @type {string} */ banco, /** @type {string} */ loja, /** @type {unknown} */ chave) => {
  definicaoDaLoja(banco, loja);
  const forma = formaDaChave(chave);
  return naFilaDoBanco(async (ex) => {
    const linhas = await ex.consultar(
      'SELECT dados FROM registros WHERE banco = ? AND loja = ? AND chave = ? AND tipo_chave = ?',
      [banco, loja, forma.texto, forma.tipo],
    );
    return linhas.length ? desserializar(linhas[0].dados, lerArquivo) : undefined;
  });
};

/** `getAll` do IndexedDB, na ordem das chaves. */
export const lerTodos = (/** @type {string} */ banco, /** @type {string} */ loja) => {
  definicaoDaLoja(banco, loja);
  return naFilaDoBanco(async (ex) =>
    decodificarLinhas(await ex.consultar(`SELECT dados FROM registros WHERE banco = ? AND loja = ? ${ORDEM}`, [banco, loja])),
  );
};

/** Valor que pode ser chave de índice (o IndexedDB ignora o registro em que o campo não é chave). */
const valeComoChaveDeIndice = (/** @type {unknown} */ v) =>
  typeof v === 'string' || (typeof v === 'number' && !Number.isNaN(v));

/**
 * `index(nome).getAll(valor)` do IndexedDB: registros cujo campo do índice é igual ao valor (texto
 * não é igual a número). Sem valor, todos os que têm o campo. Ordem das chaves.
 *
 * @param {string} banco @param {string} loja @param {string} indice @param {unknown} valor
 */
export const lerPorIndice = (banco, loja, indice, valor) => {
  const definicao = definicaoDaLoja(banco, loja);
  const campo = definicao.indices[indice];
  if (!campo) {
    const erro = new Error(`índice "${indice}" não existe na loja "${loja}"`);
    erro.name = 'NotFoundError';
    throw erro;
  }
  if (valor !== undefined) formaDaChave(valor);
  return naFilaDoBanco(async (ex) => {
    if (ex.temJson && nomeSeguro(campo) && nomeSeguro(banco) && nomeSeguro(loja)) {
      // banco e loja escritos no comando: é o que deixa o SQLite usar o índice parcial da loja.
      const expressao = `json_extract(dados, '$.${campo}')`;
      const base = `SELECT dados FROM registros WHERE banco = '${banco}' AND loja = '${loja}' AND json_type(dados, '$.${campo}') IN ('integer', 'real', 'text')`;
      const linhas =
        valor === undefined
          ? await ex.consultar(
              `${base} ORDER BY CASE json_type(dados, '$.${campo}') WHEN 'text' THEN 1 ELSE 0 END, ${expressao}, ${ORDEM.slice('ORDER BY '.length)}`,
            )
          : await ex.consultar(
              `${base} AND ${expressao} = ? AND json_type(dados, '$.${campo}') ${typeof valor === 'string' ? "= 'text'" : "IN ('integer', 'real')"} ${ORDEM}`,
              [valor],
            );
      return decodificarLinhas(linhas);
    }
    // Sem as funções JSON: lê a loja e filtra aqui.
    const todos = await decodificarLinhas(
      await ex.consultar(`SELECT dados FROM registros WHERE banco = ? AND loja = ? ${ORDEM}`, [banco, loja]),
    );
    const achados = todos.filter((r) => {
      const v = lerCaminho(r, campo);
      if (!valeComoChaveDeIndice(v)) return false;
      return valor === undefined || v === valor;
    });
    if (valor !== undefined) return achados;
    // Sem valor, a ordem é a do campo (números antes de textos); empate fica na ordem das chaves.
    const peso = (/** @type {any} */ v) => (typeof v === 'string' ? 1 : 0);
    return achados
      .map((r, i) => ({ r, i, v: lerCaminho(r, campo) }))
      .sort((a, b) => peso(a.v) - peso(b.v) || (a.v < b.v ? -1 : a.v > b.v ? 1 : a.i - b.i))
      .map((x) => x.r);
  });
};

/** `delete` do IndexedDB (chave que não existe não é erro). */
export const apagar = (/** @type {string} */ banco, /** @type {string} */ loja, /** @type {unknown} */ chave) => {
  definicaoDaLoja(banco, loja);
  const forma = formaDaChave(chave);
  return gravacao(async (ex, arquivos) => {
    const linhas = await ex.consultar(
      'SELECT 1 AS existe FROM registros WHERE banco = ? AND loja = ? AND chave = ? AND tipo_chave = ?',
      [banco, loja, forma.texto, forma.tipo],
    );
    if (!linhas.length) return;
    arquivos.antigos.push(...(await soltarArquivos(ex, banco, loja, forma.texto)));
    await ex.rodar('DELETE FROM registros WHERE banco = ? AND loja = ? AND chave = ?', [banco, loja, forma.texto]);
  });
};

/** `clear` do IndexedDB (a sequência do autoincremento continua de onde estava). */
export const limpar = (/** @type {string} */ banco, /** @type {string} */ loja) => {
  definicaoDaLoja(banco, loja);
  return gravacao(async (ex, arquivos) => {
    arquivos.antigos.push(...(await soltarArquivos(ex, banco, loja)));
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

/**
 * Ler e talvez gravar na MESMA transação (ninguém grava no meio). `decidir` recebe o registro atual
 * e devolve o registro a gravar, ou `undefined` para deixar como está.
 *
 * @param {string} banco @param {string} loja @param {unknown} chave
 * @param {(atual: any) => any} decidir
 */
export const lerEGravar = (banco, loja, chave, decidir, opcoes = {}) => {
  definicaoDaLoja(banco, loja);
  const forma = formaDaChave(chave);
  return gravacao(async (ex, arquivos) => {
    const linhas = await ex.consultar(
      'SELECT dados FROM registros WHERE banco = ? AND loja = ? AND chave = ? AND tipo_chave = ?',
      [banco, loja, forma.texto, forma.tipo],
    );
    const atual = linhas.length ? await desserializar(linhas[0].dados, lerArquivo) : undefined;
    const novo = decidir(atual);
    if (novo === undefined) return false;
    const preparado = await prepararChave(ex, banco, loja, novo);
    await porRegistro(ex, arquivos, banco, loja, preparado.forma, preparado.guardar);
    return true;
  }, opcoes);
};

/**
 * Apaga várias chaves numa transação só (em blocos, para não mandar um comando por chave).
 * @param {string} banco @param {string} loja @param {unknown[]} chaves
 */
export const apagarVarios = (banco, loja, chaves) => {
  definicaoDaLoja(banco, loja);
  const textos = [...new Set(chaves.map((c) => formaDaChave(c).texto))];
  if (!textos.length) return Promise.resolve();
  return gravacao(async (ex, arquivos) => {
    for (let i = 0; i < textos.length; i += LOTE) {
      const bloco = textos.slice(i, i + LOTE);
      const marcas = bloco.map(() => '?').join(', ');
      const valores = [banco, loja, ...bloco];
      const usados = await ex.consultar(
        `SELECT caminho FROM arquivos WHERE banco = ? AND loja = ? AND chave IN (${marcas})`,
        valores,
      );
      if (usados.length) {
        arquivos.antigos.push(...usados.map((l) => String(l.caminho)));
        await ex.rodar(`DELETE FROM arquivos WHERE banco = ? AND loja = ? AND chave IN (${marcas})`, valores);
      }
      await ex.rodar(`DELETE FROM registros WHERE banco = ? AND loja = ? AND chave IN (${marcas})`, valores);
    }
  });
};

/**
 * Só as CHAVES dos registros cujo campo do índice é igual ao valor (sem ler os registros).
 * @param {string} banco @param {string} loja @param {string} indice @param {string|number} valor
 * @returns {Promise<unknown[]>}
 */
export const chavesPorIndice = async (banco, loja, indice, valor) => {
  const definicao = definicaoDaLoja(banco, loja);
  const campo = definicao.indices[indice];
  formaDaChave(valor);
  const comJson = await naFilaDoBanco(async (ex) => {
    if (!(campo && ex.temJson && nomeSeguro(campo) && nomeSeguro(banco) && nomeSeguro(loja))) return null;
    const linhas = await ex.consultar(
      `SELECT chave, tipo_chave FROM registros WHERE banco = '${banco}' AND loja = '${loja}' AND json_extract(dados, '$.${campo}') = ? AND json_type(dados, '$.${campo}') ${typeof valor === 'string' ? "= 'text'" : "IN ('integer', 'real')"} ${ORDEM}`,
      [valor],
    );
    return linhas.map((l) => chaveDeVolta(String(l.chave), String(l.tipo_chave)));
  });
  if (comJson) return comJson;
  const { keyPath } = definicao;
  return (await lerPorIndice(banco, loja, indice, valor)).map((r) => lerCaminho(r, keyPath));
};

/**
 * Chaves da loja ordenadas pelo valor de um campo (do menor para o maior), até `limite`. Sem as
 * funções JSON do SQLite devolve `null` (quem chama decide o que fazer).
 *
 * @param {string} banco @param {string} loja @param {string} campo @param {number} limite
 * @returns {Promise<unknown[]|null>}
 */
export const chavesOrdenadasPorCampo = (banco, loja, campo, limite) => {
  definicaoDaLoja(banco, loja);
  return naFilaDoBanco(async (ex) => {
    if (!(ex.temJson && nomeSeguro(campo) && nomeSeguro(banco) && nomeSeguro(loja))) return null;
    const linhas = await ex.consultar(
      `SELECT chave, tipo_chave FROM registros WHERE banco = '${banco}' AND loja = '${loja}' ORDER BY json_extract(dados, '$.${campo}') LIMIT ?`,
      [Math.max(0, Math.floor(limite))],
    );
    return linhas.map((l) => chaveDeVolta(String(l.chave), String(l.tipo_chave)));
  });
};

/**
 * Migração: deixa a loja do SQLite IGUAL à lista recebida (apaga o que havia nela e põe os
 * registros com as mesmas chaves), numa transação só. Rodar de novo dá o mesmo resultado. A
 * sequência do autoincremento fica no maior id numérico copiado (nunca volta atrás). Aceita loja
 * que o app não conhece (fica guardada como cópia).
 *
 * @param {string} banco @param {string} loja @param {{chave: unknown, valor: unknown}[]} pares
 * @returns {Promise<number>} quantos registros a loja ficou tendo
 */
export const espelharLoja = (banco, loja, pares) => {
  const formas = pares.map((p) => formaDaChave(p.chave));
  return gravacao(async (ex, arquivos) => {
    arquivos.antigos.push(...(await soltarArquivos(ex, banco, loja)));
    await ex.rodar('DELETE FROM registros WHERE banco = ? AND loja = ?', [banco, loja]);
    /** @type {{statement: string, values: unknown[]}[]} */
    let lote = [];
    let maior = 0;
    for (let i = 0; i < pares.length; i += 1) {
      const serializado = await serializarAnotando(pares[i].valor, arquivos);
      lote.push(...comandosDoRegistro(banco, loja, formas[i], serializado));
      if (formas[i].tipo === 'numero') maior = Math.max(maior, Math.floor(Number(formas[i].texto)));
      if (lote.length >= LOTE) {
        await ex.rodarVarios(lote);
        lote = [];
      }
    }
    await ex.rodarVarios(lote);
    if (maior > 0) await ajustarSequencia(ex, banco, loja, maior);
    return pares.length;
  });
};

/**
 * Apaga da pasta do app os arquivos que nenhum registro usa (sobra de gravação interrompida). Roda
 * sozinho na fila do banco, então não pega arquivo de gravação em andamento. Vai na vez baixa: não atrasa a
 * abertura nem as telas. Nunca lança.
 * @returns {Promise<number>} quantos apagou
 */
export const limparArquivosSoltos = () =>
  naFilaDoBanco(async (ex) => {
    const naPasta = await listarArquivos();
    if (!naPasta.length) return 0;
    const usados = new Set((await ex.consultar('SELECT caminho FROM arquivos')).map((l) => String(l.caminho)));
    let apagados = 0;
    for (const caminho of naPasta) {
      if (usados.has(caminho)) continue;
      await apagarArquivo(caminho).then(
        () => {
          apagados += 1;
        },
        () => {},
      );
    }
    return apagados;
  }, { prioridade: 'baixa' }).catch((erro) => {
    console.warn('[armazenamento] limpeza de arquivos soltos falhou:', erro);
    return 0;
  });

/**
 * SQLite no app — etapa 1: a conexão única com o banco do aparelho.
 *
 * - UMA conexão (nome "maike", sem criptografia), aberta uma vez por abertura do app.
 * - TODAS as operações passam por uma fila única: uma de cada vez, nunca duas ao mesmo tempo.
 * - Gravação de vários itens vai numa transação (tudo ou nada).
 * - Esquema versionado (tabela `esquema_versao`): cada passo numerado só ACRESCENTA; nunca apaga
 *   tabela nem coluna. Um passo (comandos e a passagem de dados, se houver) e o seu número entram na
 *   mesma transação.
 *
 * Etapa 1b:
 * - Banco que não abre depois que o aparelho já passou para o SQLite: a abertura do app tenta algumas vezes
 *   (`armazenamentoPronto`) e, se não abrir, desiste (`desistirDoBanco`): cada chamada seguinte falha na hora, sem
 *   tentar abrir de novo, até a próxima abertura do app (antes, cada leitura tentava abrir: tempestade de chamadas).
 * - Trabalho que passa do tempo de aviso deixa um aviso no console (não é cancelado: só fica registrado).
 *
 * O teste troca o plugin por um falso (`definirSQLiteDeTeste`).
 */
import { COMANDOS_DO_ESQUEMA_2, passarParaAsTabelasProprias } from './tabelasProprias.js';

export const NOME_DO_BANCO = 'maike';

/**
 * Passos do esquema. Só acrescentar no fim; nunca mudar um passo que já saiu num APK.
 * `passar` (opcional): leva os dados para o desenho novo, na mesma transação dos comandos.
 * @type {{versao: number, comandos: string[], passar?: (executor: Executor) => Promise<unknown>}[]}
 */
export const PASSOS_DO_ESQUEMA = [
  {
    versao: 1,
    comandos: [
      `CREATE TABLE IF NOT EXISTS registros (
        banco TEXT NOT NULL,
        loja TEXT NOT NULL,
        chave TEXT NOT NULL,
        tipo_chave TEXT NOT NULL,
        dados TEXT NOT NULL,
        PRIMARY KEY (banco, loja, chave)
      )`,
      `CREATE TABLE IF NOT EXISTS sequencias (
        banco TEXT NOT NULL,
        loja TEXT NOT NULL,
        ultimo INTEGER NOT NULL,
        PRIMARY KEY (banco, loja)
      )`,
      `CREATE TABLE IF NOT EXISTS arquivos (
        caminho TEXT PRIMARY KEY,
        banco TEXT NOT NULL,
        loja TEXT NOT NULL,
        chave TEXT NOT NULL,
        tipo TEXT,
        tamanho INTEGER,
        criado_em TEXT
      )`,
      `CREATE INDEX IF NOT EXISTS arquivos_do_registro ON arquivos (banco, loja, chave)`,
      `CREATE TABLE IF NOT EXISTS kv (
        chave TEXT PRIMARY KEY,
        valor TEXT
      )`,
    ],
  },
  // Etapa 1b (TESTE 42): respostas e fila de envio em tabelas próprias; o que o v1 tinha em `registros` passa para
  // elas na mesma transação (ver `tabelasProprias.js`).
  {
    versao: 2,
    comandos: COMANDOS_DO_ESQUEMA_2,
    passar: passarParaAsTabelasProprias,
  },
];

/**
 * Índices de expressão (consulta por campo do registro). Precisam das funções JSON do SQLite; se
 * faltarem, a consulta por índice lê a loja e filtra no app (mais lento, mesmo resultado). São
 * parciais (só calculados para a loja que usa) e `IF NOT EXISTS`: conferidos a cada abertura.
 */
const INDICES_DE_EXPRESSAO = [['pesagens_offline_db', 'pending_tarefa_images', 'tarefa_offline_id']];

/** Nome de banco, loja ou campo que pode ir no texto do comando (sem aspas nem nada estranho). */
export const nomeSeguro = (/** @type {string} */ nome) => typeof nome === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(nome);

/** Nome do índice de expressão parcial de um campo de uma loja. */
export const nomeDoIndiceDeExpressao = (/** @type {string} */ banco, /** @type {string} */ loja, /** @type {string} */ campo) =>
  `idx_${banco}_${loja}_${campo}`;

/**
 * @typedef {{
 *   consultar: (sql: string, valores?: unknown[]) => Promise<Record<string, any>[]>,
 *   rodar: (sql: string, valores?: unknown[]) => Promise<{changes: number, lastId: number}>,
 *   rodarVarios: (comandos: {statement: string, values: unknown[]}[]) => Promise<void>,
 *   transacao: <T>(fn: () => Promise<T>) => Promise<T>,
 *   temJson: boolean,
 * }} Executor
 */

/** @type {any} */
let sqliteInjetado = null;
/** @type {any} */
let arquivosInjetado = null;
/** @type {Promise<{conexao: any, executor: Executor}>|null} */
let abrindo = null;
/** O que deu ao ligar o modo WAL e a espera de trava (para diagnóstico). */
let pragmas = { wal: /** @type {string|null} */ (null), busy_timeout: /** @type {string|null} */ (null) };
/** O banco não abriu e a abertura do app desistiu: o erro que cada chamada recebe, até o app abrir de novo. */
let desistiu = /** @type {unknown} */ (null);
/** Depois deste tempo um trabalho do banco deixa aviso no console (ms). */
export const TEMPO_DE_AVISO_MS = 10_000;

/**
 * Só para teste: troca o plugin SQLite (objeto com a mesma superfície do `SQLiteConnection`) e o
 * plugin de arquivos, e esquece a conexão aberta. Sem argumento, volta aos plugins de verdade.
 *
 * @param {{sqlite?: any, arquivos?: any}} [plugins]
 */
export const definirSQLiteDeTeste = (plugins = {}) => {
  sqliteInjetado = plugins.sqlite ?? null;
  arquivosInjetado = plugins.arquivos ?? null;
  abrindo = null;
  desistiu = null;
  pragmas = { wal: null, busy_timeout: null };
};

/**
 * A abertura do app tentou abrir o banco e não conseguiu: daqui até a próxima abertura do app, cada chamada falha na
 * hora com este erro, sem tentar abrir de novo.
 * @param {unknown} erro
 */
export const desistirDoBanco = (erro) => {
  desistiu = erro instanceof Error ? erro : new Error(`o banco do aparelho não abriu: ${String(erro)}`);
};

/** O plugin de arquivos (o de verdade é carregado só no app que usa SQLite). */
export const pluginDeArquivos = async () => {
  if (arquivosInjetado) return { Filesystem: arquivosInjetado, diretorio: 'DATA' };
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  return { Filesystem, diretorio: Directory.Data };
};

const pluginSQLite = async () => {
  if (sqliteInjetado) return sqliteInjetado;
  const { CapacitorSQLite, SQLiteConnection } = await import('@capacitor-community/sqlite');
  return new SQLiteConnection(CapacitorSQLite);
};

/** Resultado de `run`/`executeSet` do plugin → {changes, lastId}. */
const mudancas = (/** @type {any} */ r) => ({
  changes: Number(r?.changes?.changes ?? 0),
  lastId: Number(r?.changes?.lastId ?? -1),
});

/**
 * Executor sobre a conexão aberta. Dentro de uma transação nossa, os comandos vão com
 * `transaction=false` (o plugin abriria outra e recusaria: "já em transação").
 *
 * @param {any} conexao @param {boolean} temJson @returns {Executor}
 */
const criarExecutor = (conexao, temJson) => {
  let emTransacao = false;
  /** @type {Executor} */
  const executor = {
    temJson,
    consultar: async (sql, valores = []) => {
      const r = await conexao.query(sql, valores);
      return Array.isArray(r?.values) ? r.values : [];
    },
    rodar: async (sql, valores = []) => mudancas(await conexao.run(sql, valores, !emTransacao)),
    rodarVarios: async (comandos) => {
      if (!comandos.length) return;
      await conexao.executeSet(comandos, !emTransacao);
    },
    transacao: async (fn) => {
      if (emTransacao) return fn();
      await conexao.beginTransaction();
      emTransacao = true;
      try {
        const resultado = await fn();
        emTransacao = false;
        await conexao.commitTransaction();
        return resultado;
      } catch (erro) {
        emTransacao = false;
        try {
          await conexao.rollbackTransaction();
        } catch {
          // a transação já tinha sido desfeita pelo plugin
        }
        throw erro;
      }
    },
  };
  return executor;
};

/** Liga o modo WAL e a espera de trava, se o plugin aceitar. Nunca lança. */
const ligarPragmas = async (/** @type {any} */ conexao) => {
  try {
    const r = await conexao.query('PRAGMA journal_mode=WAL;', []);
    pragmas.wal = String(r?.values?.[0]?.journal_mode ?? 'sem resposta');
  } catch (erro) {
    pragmas.wal = `recusado: ${erro instanceof Error ? erro.message : String(erro)}`;
  }
  try {
    const r = await conexao.query('PRAGMA busy_timeout=5000;', []);
    const linha = r?.values?.[0];
    pragmas.busy_timeout = String(linha ? Object.values(linha)[0] : 'sem resposta');
  } catch (erro) {
    pragmas.busy_timeout = `recusado: ${erro instanceof Error ? erro.message : String(erro)}`;
  }
};

/** O SQLite do plugin tem as funções JSON? */
const conferirJson = async (/** @type {any} */ conexao) => {
  try {
    const r = await conexao.query(`SELECT json_extract('{"a":7}', '$.a') AS a;`, []);
    return Number(r?.values?.[0]?.a) === 7;
  } catch {
    return false;
  }
};

/** Aplica os passos do esquema que faltam, cada um numa transação junto com o seu número. */
const aplicarEsquema = async (/** @type {Executor} */ executor) => {
  await executor.rodar(
    'CREATE TABLE IF NOT EXISTS esquema_versao (versao INTEGER PRIMARY KEY, aplicada_em TEXT NOT NULL)',
  );
  const linhas = await executor.consultar('SELECT MAX(versao) AS versao FROM esquema_versao');
  const atual = Number(linhas[0]?.versao ?? 0) || 0;
  for (const passo of PASSOS_DO_ESQUEMA) {
    if (passo.versao <= atual) continue;
    await executor.transacao(async () => {
      for (const comando of passo.comandos) await executor.rodar(comando);
      if (passo.passar) await passo.passar(executor);
      await executor.rodar('INSERT INTO esquema_versao (versao, aplicada_em) VALUES (?, ?)', [
        passo.versao,
        new Date().toISOString(),
      ]);
    });
  }
  if (!executor.temJson) return;
  for (const [banco, loja, campo] of INDICES_DE_EXPRESSAO) {
    try {
      await executor.rodar(
        `CREATE INDEX IF NOT EXISTS ${nomeDoIndiceDeExpressao(banco, loja, campo)} ON registros (json_extract(dados, '$.${campo}')) WHERE banco = '${banco}' AND loja = '${loja}'`,
      );
    } catch (erro) {
      console.warn('[armazenamento] índice de expressão recusado pelo SQLite:', campo, erro);
    }
  }
};

const abrirConexao = async () => {
  const sqlite = await pluginSQLite();
  // Depois de recarregar a página (pacote novo), o lado nativo ainda pode ter a conexão antiga:
  // a conferência fecha o que não bate, e aí se cria de novo.
  let consistente = false;
  try {
    consistente = Boolean((await sqlite.checkConnectionsConsistency())?.result);
  } catch {
    consistente = false;
  }
  const existe = Boolean((await sqlite.isConnection(NOME_DO_BANCO, false))?.result);
  const conexao =
    consistente && existe
      ? await sqlite.retrieveConnection(NOME_DO_BANCO, false)
      : await sqlite.createConnection(NOME_DO_BANCO, false, 'no-encryption', 1, false);
  let aberta = false;
  try {
    aberta = Boolean((await conexao.isDBOpen())?.result);
  } catch {
    aberta = false;
  }
  if (!aberta) await conexao.open();
  // Transação pendurada (app fechado no meio): desfaz antes de tudo.
  try {
    if ((await conexao.isTransactionActive())?.result) await conexao.rollbackTransaction();
  } catch {
    // sem transação ativa
  }
  await ligarPragmas(conexao);
  const executor = criarExecutor(conexao, await conferirJson(conexao));
  await aplicarEsquema(executor);
  return { conexao, executor };
};

/** Abre (uma vez) a conexão e aplica o esquema. Falha volta a tentar na próxima chamada. */
const conexaoPronta = () => {
  if (!abrindo) {
    abrindo = abrirConexao();
    abrindo.catch(() => {
      abrindo = null;
    });
  }
  return abrindo;
};

/**
 * A fila tem duas vezes: 'alta' (o padrão: leituras das telas, a fila de envio, os cadastros guardados) e 'baixa'
 * (gravar por trás as cópias das leituras do servidor, que podem ter vários MB). Continua uma operação de cada vez,
 * mas, entre uma e outra, a de vez alta passa na frente: abrir o mapa não espera gravar a cópia de uma lista grande.
 * Dentro da mesma vez, a ordem é a de chegada.
 * @type {{alta: Array<{rodar: () => Promise<void>, nome: string}>, baixa: Array<{rodar: () => Promise<void>, nome: string}>}}
 */
const esperando = { alta: [], baixa: [] };
let rodando = false;

/** Roda um trabalho; se passar do tempo de aviso, avisa no console (o trabalho segue: não há como cancelar o plugin). */
const comAvisoDeDemora = async (/** @type {{rodar: () => Promise<void>, nome: string}} */ trabalho) => {
  const inicio = Date.now();
  const aviso = setTimeout(() => {
    console.warn(`[armazenamento] trabalho do banco "${trabalho.nome}" passou de ${TEMPO_DE_AVISO_MS / 1000} s e ainda não terminou`);
  }, TEMPO_DE_AVISO_MS);
  try {
    await trabalho.rodar();
  } finally {
    clearTimeout(aviso);
    const demorou = Date.now() - inicio;
    if (demorou >= TEMPO_DE_AVISO_MS) console.warn(`[armazenamento] trabalho do banco "${trabalho.nome}" levou ${demorou} ms`);
  }
};

const rodarAFila = async () => {
  if (rodando) return;
  rodando = true;
  try {
    for (;;) {
      const proximo = esperando.alta.shift() ?? esperando.baixa.shift();
      if (!proximo) break;
      await comAvisoDeDemora(proximo);
    }
  } finally {
    rodando = false;
  }
};

/**
 * Roda `fn` sozinha na fila única do banco (ninguém mais lê nem grava enquanto ela roda). Depois que a abertura do
 * app desistiu do banco (`desistirDoBanco`), falha na hora.
 *
 * @template T
 * @param {(executor: Executor) => Promise<T>} fn
 * @param {{prioridade?: 'alta'|'baixa', nome?: string}} [opcoes] `nome`: aparece no aviso de demora
 * @returns {Promise<T>}
 */
export const naFilaDoBanco = (fn, opcoes = {}) =>
  new Promise((resolve, reject) => {
    if (desistiu) {
      reject(desistiu);
      return;
    }
    const vez = opcoes.prioridade === 'baixa' ? 'baixa' : 'alta';
    esperando[vez].push({
      nome: opcoes.nome || 'sem nome',
      rodar: async () => {
        try {
          if (desistiu) throw desistiu;
          const { executor } = await conexaoPronta();
          resolve(await fn(executor));
        } catch (erro) {
          reject(erro);
        }
      },
    });
    void rodarAFila();
  });

/**
 * Roda `fn` numa transação, na fila única: tudo ou nada.
 *
 * @template T
 * @param {(executor: Executor) => Promise<T>} fn
 * @returns {Promise<T>}
 */
export const emTransacao = (fn, opcoes = {}) => naFilaDoBanco((executor) => executor.transacao(() => fn(executor)), opcoes);

/** Abre o banco e aplica o esquema (lança se o plugin falhar). */
export const abrirBanco = async () => {
  await naFilaDoBanco(async () => undefined);
};

/** Versão do esquema aplicada no aparelho. */
export const versaoDoEsquema = () =>
  naFilaDoBanco(async (ex) => {
    const linhas = await ex.consultar('SELECT MAX(versao) AS versao FROM esquema_versao');
    return Number(linhas[0]?.versao ?? 0) || 0;
  });

/** O que o plugin respondeu ao modo WAL e à espera de trava. */
export const pragmasAplicados = () => ({ ...pragmas });

/** @param {string} chave @returns {Promise<string|null>} */
export const lerMarca = (chave) =>
  naFilaDoBanco(async (ex) => {
    const linhas = await ex.consultar('SELECT valor FROM kv WHERE chave = ?', [chave]);
    return linhas.length ? (linhas[0].valor ?? null) : null;
  });

/** @param {string} chave @param {string} valor */
export const gravarMarca = (chave, valor) =>
  emTransacao(async (ex) => {
    await ex.rodar('INSERT OR REPLACE INTO kv (chave, valor) VALUES (?, ?)', [chave, valor]);
  });

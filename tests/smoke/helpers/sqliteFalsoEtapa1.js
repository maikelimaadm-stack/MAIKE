/**
 * SQLite no app — etapa 1: "plugins" falsos para o teste.
 *
 * - `criarSQLiteFalso(SQL)`: a mesma superfície do `SQLiteConnection` do plugin SQLite (createConnection,
 *   isConnection, retrieveConnection, closeConnection, checkConnectionsConsistency) e da conexão
 *   (open, isDBOpen, close, execute, executeSet, run, query, beginTransaction, commitTransaction,
 *   rollbackTransaction, isTransactionActive), em cima do sql.js. Imita o que importa do plugin: os
 *   valores passam pela ponte como JSON; `run`/`execute`/`executeSet` com `transaction=true` dentro de
 *   uma transação aberta recusam ("Already in transaction"); `executeSet` com `transaction=true` é
 *   tudo ou nada. O banco sobrevive a "fechar o app" (`reabrirApp`).
 * - `criarArquivosFalsos()`: o plugin de arquivos (writeFile/readFile em base64, deleteFile, stat,
 *   readdir) em memória.
 * - `falharQuando(fn)`: faz o próximo comando que bater em `fn(sql, valores)` falhar (para simular erro
 *   no meio).
 * - Etapa 1b: `trafego` anota cada ida à "ponte" (método, comando, bytes que foram e que voltaram, em JSON), para
 *   provar o que passa (ou não) entre o app e o banco; o plugin de arquivos conta as leituras e escritas.
 * - Etapa 1c: `montarBancoAntigo` cria no falso o banco como um pacote anterior deixou no celular (v1 do TESTE 42 ou
 *   v2 do TESTE 43), com os registros, as linhas das tabelas próprias e os arquivos.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);

/** @type {Promise<any>|null} */
let carregando = null;

/** Carrega o sql.js (uma vez por arquivo de teste). */
export const carregarSqlJs = () => {
  if (!carregando) {
    const caminho = require.resolve('sql.js/dist/sql-wasm.js');
    const initSqlJs = require(caminho);
    const pasta = dirname(caminho);
    carregando = initSqlJs({ locateFile: (/** @type {string} */ arquivo) => join(pasta, arquivo) });
  }
  return carregando;
};

const ponte = (/** @type {any} */ v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

/**
 * @param {any} SQL módulo do sql.js já carregado
 */
export const criarSQLiteFalso = (SQL) => {
  /** @type {Map<string, any>} nome → banco do sql.js (sobrevive a reabrir o app) */
  const bancos = new Map();
  /** @type {Map<string, any>} 'RW_nome' → conexão */
  const conexoes = new Map();
  /** @type {((sql: string, valores: unknown[]) => boolean)[]} */
  const falhas = [];
  const comandos = /** @type {string[]} */ ([]);
  /** @type {{metodo: string, sql: string, ida: number, volta: number, valores: unknown[]}[]} */
  const trafego = [];
  const bytes = (/** @type {unknown} */ v) => (v === undefined ? 0 : JSON.stringify(v).length);
  /** Os valores do comando, com texto longo cortado (para o teste ver qual banco/loja/chave foi). */
  const resumo = (/** @type {any} */ valores) =>
    (Array.isArray(valores) ? valores : []).map((v) => (typeof v === 'string' && v.length > 60 ? `${v.slice(0, 60)}…` : v));

  const conferirFalha = (/** @type {string} */ sql, /** @type {unknown[]} */ valores) => {
    comandos.push(sql);
    const i = falhas.findIndex((f) => f(sql, valores));
    if (i >= 0) {
      falhas.splice(i, 1);
      throw new Error(`falha simulada em: ${sql.slice(0, 60)}`);
    }
  };

  const criarConexao = (/** @type {string} */ nome) => {
    let aberta = false;
    let emTransacao = false;
    const banco = () => {
      if (!aberta) throw new Error(`database ${nome} not opened`);
      if (!bancos.has(nome)) bancos.set(nome, new SQL.Database());
      return bancos.get(nome);
    };
    const umComando = (/** @type {string} */ sql, /** @type {unknown[]} */ valores) => {
      conferirFalha(sql, valores);
      const db = banco();
      db.run(sql, valores.length ? valores : undefined);
      const changes = db.getRowsModified();
      const lastId = Number(db.exec('SELECT last_insert_rowid() AS id')[0]?.values?.[0]?.[0] ?? -1);
      return { changes, lastId };
    };
    /** @param {boolean} transacao @param {() => any} fn */
    const talvezEmTransacao = (transacao, fn) => {
      if (!transacao) return fn();
      if (emTransacao) throw new Error('Failed in beginTransactionAlready in transaction');
      const db = banco();
      db.run('BEGIN');
      try {
        const r = fn();
        db.run('COMMIT');
        return r;
      } catch (erro) {
        db.run('ROLLBACK');
        throw erro;
      }
    };
    return {
      open: async () => {
        aberta = true;
        banco();
      },
      close: async () => {
        if (emTransacao) throw new Error(`database ${nome} failed to close still in transaction`);
        aberta = false;
      },
      isDBOpen: async () => ({ result: aberta }),
      isTransactionActive: async () => ({ result: emTransacao }),
      beginTransaction: async () => {
        if (emTransacao) throw new Error('Failed in beginTransactionAlready in transaction');
        conferirFalha('BEGIN', []);
        banco().run('BEGIN');
        emTransacao = true;
        return { changes: { changes: 0 } };
      },
      commitTransaction: async () => {
        if (!emTransacao) throw new Error('Failed in commitTransactionNo transaction active');
        emTransacao = false;
        conferirFalha('COMMIT', []);
        banco().run('COMMIT');
        return { changes: { changes: 0 } };
      },
      rollbackTransaction: async () => {
        if (emTransacao) banco().run('ROLLBACK');
        emTransacao = false;
        return { changes: { changes: 0 } };
      },
      execute: async (/** @type {string} */ sql, transacao = true) => {
        const total = talvezEmTransacao(transacao, () => {
          conferirFalha(sql, []);
          banco().exec(sql);
          return banco().getRowsModified();
        });
        return { changes: { changes: total } };
      },
      run: async (/** @type {string} */ sql, /** @type {unknown[]} */ valores = [], transacao = true) => {
        const v = ponte(valores) ?? [];
        trafego.push({ metodo: 'run', sql, ida: bytes(valores), volta: 0, valores: resumo(valores) });
        return { changes: talvezEmTransacao(transacao, () => umComando(sql, v)) };
      },
      executeSet: async (/** @type {{statement: string, values: unknown[]}[]} */ set, transacao = true) => {
        const lista = ponte(set) ?? [];
        for (const item of lista) trafego.push({ metodo: 'executeSet', sql: item.statement, ida: bytes(item.values), volta: 0, valores: resumo(item.values) });
        return {
          changes: talvezEmTransacao(transacao, () => {
            let changes = 0;
            let lastId = -1;
            for (const item of lista) {
              const r = umComando(item.statement, item.values ?? []);
              changes += r.changes;
              lastId = r.lastId;
            }
            return { changes, lastId };
          }),
        };
      },
      query: async (/** @type {string} */ sql, /** @type {unknown[]} */ valores = []) => {
        const v = ponte(valores) ?? [];
        conferirFalha(sql, v);
        const stmt = banco().prepare(sql);
        try {
          if (v.length) stmt.bind(v);
          const linhas = [];
          while (stmt.step()) linhas.push(stmt.getAsObject());
          trafego.push({ metodo: 'query', sql, ida: bytes(valores), volta: bytes(linhas), valores: resumo(valores) });
          return { values: ponte(linhas) };
        } finally {
          stmt.free();
        }
      },
    };
  };

  const sqlite = {
    checkConnectionsConsistency: async () => {
      // como o plugin: sem conexão do lado do app, fecha as do lado nativo
      if (conexoes.size === 0) return { result: false };
      return { result: true };
    },
    isConnection: async (/** @type {string} */ nome, ro = false) => ({ result: conexoes.has(`${ro ? 'RO' : 'RW'}_${nome}`) }),
    retrieveConnection: async (/** @type {string} */ nome, ro = false) => {
      const c = conexoes.get(`${ro ? 'RO' : 'RW'}_${nome}`);
      if (!c) throw new Error(`Connection ${nome} does not exist`);
      return c;
    },
    createConnection: async (/** @type {string} */ nome, _cripto = false, _modo = 'no-encryption', _versao = 1, ro = false) => {
      const chave = `${ro ? 'RO' : 'RW'}_${nome}`;
      if (conexoes.has(chave)) throw new Error(`Connection ${nome} already exists`);
      const c = criarConexao(nome);
      conexoes.set(chave, c);
      return c;
    },
    closeConnection: async (/** @type {string} */ nome, ro = false) => {
      conexoes.delete(`${ro ? 'RO' : 'RW'}_${nome}`);
    },
  };

  return {
    sqlite,
    /** Faz o próximo comando que bater em `fn` falhar. */
    falharQuando: (/** @type {(sql: string, valores: unknown[]) => boolean} */ fn) => {
      falhas.push(fn);
    },
    /** Como fechar e abrir o app: a conexão some, o banco fica. */
    reabrirApp: () => {
      conexoes.clear();
    },
    /** Consulta direta no banco (para conferir o que ficou gravado). */
    consultar: (/** @type {string} */ sql, /** @type {unknown[]} */ valores = [], nome = 'maike') => {
      const db = bancos.get(nome);
      if (!db) return [];
      const stmt = db.prepare(sql);
      try {
        if (valores.length) stmt.bind(valores);
        const linhas = [];
        while (stmt.step()) linhas.push(stmt.getAsObject());
        return linhas;
      } finally {
        stmt.free();
      }
    },
    comandos,
    trafego,
  };
};

/** Plugin de arquivos em memória (base64, como no app nativo). */
export const criarArquivosFalsos = () => {
  /** @type {Map<string, string>} caminho → base64 */
  const arquivos = new Map();
  const chamadas = { writeFile: 0, readFile: 0, deleteFile: 0 };
  const naoExiste = (/** @type {string} */ caminho) => new Error(`File does not exist: ${caminho}`);
  return {
    arquivos,
    chamadas,
    writeFile: async (/** @type {{path: string, data: string}} */ { path, data }) => {
      chamadas.writeFile += 1;
      if (typeof data !== 'string') throw new Error('no app nativo só base64');
      arquivos.set(path, data);
      return { uri: `file:///dados/${path}` };
    },
    readFile: async (/** @type {{path: string}} */ { path }) => {
      chamadas.readFile += 1;
      if (!arquivos.has(path)) throw naoExiste(path);
      return { data: arquivos.get(path) };
    },
    deleteFile: async (/** @type {{path: string}} */ { path }) => {
      chamadas.deleteFile += 1;
      if (!arquivos.has(path)) throw naoExiste(path);
      arquivos.delete(path);
    },
    stat: async (/** @type {{path: string}} */ { path }) => {
      if (!arquivos.has(path)) throw naoExiste(path);
      return { type: 'file', size: arquivos.get(path)?.length ?? 0, name: path.split('/').pop() };
    },
    readdir: async (/** @type {{path: string}} */ { path }) => {
      const prefixo = `${path}/`;
      const files = [...arquivos.keys()]
        .filter((c) => c.startsWith(prefixo))
        .map((c) => ({ name: c.slice(prefixo.length), type: 'file' }));
      if (!files.length) throw naoExiste(path);
      return { files };
    },
  };
};

/** Comandos do esquema como o v1 (TESTE 42) criou. */
const ESQUEMA_V1 = [
  'CREATE TABLE esquema_versao (versao INTEGER PRIMARY KEY, aplicada_em TEXT NOT NULL)',
  'CREATE TABLE registros (banco TEXT NOT NULL, loja TEXT NOT NULL, chave TEXT NOT NULL, tipo_chave TEXT NOT NULL, dados TEXT NOT NULL, PRIMARY KEY (banco, loja, chave))',
  'CREATE TABLE sequencias (banco TEXT NOT NULL, loja TEXT NOT NULL, ultimo INTEGER NOT NULL, PRIMARY KEY (banco, loja))',
  'CREATE TABLE arquivos (caminho TEXT PRIMARY KEY, banco TEXT NOT NULL, loja TEXT NOT NULL, chave TEXT NOT NULL, tipo TEXT, tamanho INTEGER, criado_em TEXT)',
  'CREATE INDEX arquivos_do_registro ON arquivos (banco, loja, chave)',
  'CREATE TABLE kv (chave TEXT PRIMARY KEY, valor TEXT)',
  "CREATE INDEX idx_maike_respostas_offline_respostas_tenant ON registros (json_extract(dados, '$.tenant')) WHERE banco = 'maike_respostas_offline' AND loja = 'respostas'",
];
/** Comandos que o v2 (TESTE 43) acrescentou. */
const ESQUEMA_V2 = [
  'CREATE TABLE respostas (tenant TEXT NOT NULL, caminho TEXT NOT NULL, em INTEGER NOT NULL, pedido_em INTEGER, marca TEXT, formato INTEGER, corpo TEXT NOT NULL, PRIMARY KEY (tenant, caminho))',
  'CREATE INDEX respostas_por_tenant_em ON respostas (tenant, em)',
  'CREATE TABLE fila_envio (id TEXT PRIMARY KEY, cliente_id TEXT, usuario_id TEXT, tipo TEXT, estado TEXT, sequencia INTEGER, proxima_tentativa_em INTEGER, recursos TEXT, referencias TEXT, rotulo TEXT, criado_em TEXT, enviado_em TEXT, meta TEXT NOT NULL, payload TEXT, resultado TEXT)',
  'CREATE INDEX fila_envio_por_cliente_estado ON fila_envio (cliente_id, estado)',
  'CREATE INDEX fila_envio_por_sequencia ON fila_envio (sequencia)',
  'DROP INDEX IF EXISTS idx_maike_respostas_offline_respostas_tenant',
];

/**
 * Cria no SQLite falso o banco que um pacote anterior deixou no celular, e "fecha o app" (a conexão some, o banco
 * fica). Marca no localStorage que o aparelho já passou para o SQLite (como o pacote anterior marcou).
 * @param {ReturnType<typeof criarSQLiteFalso>} falso @param {ReturnType<typeof criarArquivosFalsos>} arquivosFalsos
 * @param {{
 *   versao: 1|2,
 *   registros?: [string, string, string, string, string][],
 *   fila_envio?: Record<string, unknown>[],
 *   respostas?: [string, string, number, string][],
 *   arquivos?: [string, string, string, string, string, number, string][],
 * }} dados `registros`: [banco, loja, chave, tipo_chave, dados]; `fila_envio`: linhas com as colunas da tabela;
 *   `respostas`: [tenant, caminho, em, corpo]; `arquivos`: [caminho, banco, loja, chave, tipo, tamanho, base64]
 */
export const montarBancoAntigo = async (falso, arquivosFalsos, dados) => {
  const c = await falso.sqlite.createConnection('maike', false, 'no-encryption', 1, false);
  await c.open();
  for (const comando of [...ESQUEMA_V1, ...(dados.versao >= 2 ? ESQUEMA_V2 : [])]) await c.execute(comando, false);
  for (let v = 1; v <= dados.versao; v += 1) await c.run('INSERT INTO esquema_versao VALUES (?, ?)', [v, '2026-11-20T10:00:00Z'], false);
  await c.run("INSERT INTO kv VALUES ('migracao_indexeddb', ?)", [JSON.stringify({ feita_em: '2026-11-20T10:00:00Z', contagens: {} })], false);
  for (const linha of dados.registros ?? []) await c.run('INSERT INTO registros VALUES (?, ?, ?, ?, ?)', linha, false);
  for (const item of dados.fila_envio ?? []) {
    const colunas = Object.keys(item);
    await c.run(`INSERT INTO fila_envio (${colunas.join(', ')}) VALUES (${colunas.map(() => '?').join(', ')})`, Object.values(item), false);
  }
  for (const [tenant, caminho, em, corpo] of dados.respostas ?? []) {
    await c.run('INSERT INTO respostas (tenant, caminho, em, corpo) VALUES (?, ?, ?, ?)', [tenant, caminho, em, corpo], false);
  }
  for (const [caminho, banco, loja, chave, tipo, tamanho, base64] of dados.arquivos ?? []) {
    await c.run('INSERT INTO arquivos VALUES (?, ?, ?, ?, ?, ?, ?)', [caminho, banco, loja, chave, tipo, tamanho, '2026-11-20T10:00:00Z'], false);
    arquivosFalsos.arquivos.set(caminho, base64);
  }
  await c.run("INSERT INTO sequencias VALUES ('pesagens_offline_db', 'pending_tarefas', 1)", [], false);
  await falso.sqlite.closeConnection('maike', false);
  falso.reabrirApp();
  globalThis.localStorage?.setItem('maike_armazenamento_sqlite', '2026-11-20T10:00:00Z');
};

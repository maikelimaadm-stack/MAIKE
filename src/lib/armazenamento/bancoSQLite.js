/**
 * SQLite no app — etapa 1: a conexão única com o banco do aparelho.
 *
 * - UMA conexão (nome "maike", sem criptografia), aberta uma vez por abertura do app.
 * - TODAS as operações passam por uma fila única: uma de cada vez, nunca duas ao mesmo tempo.
 * - Gravação de vários itens vai numa transação (tudo ou nada).
 * - Esquema versionado (tabela `esquema_versao`): cada passo numerado só ACRESCENTA; nunca apaga
 *   tabela nem coluna. Os comandos de um passo e o seu número entram na mesma transação.
 *
 * Etapa 1b:
 * - Banco que não abre depois que o aparelho já passou para o SQLite: a abertura do app tenta algumas vezes
 *   (`armazenamentoPronto`) e, se não abrir, desiste (`desistirDoBanco`): cada chamada seguinte falha na hora, sem
 *   tentar abrir de novo, até a próxima abertura do app (antes, cada leitura tentava abrir: tempestade de chamadas).
 * - Trabalho que passa do tempo de aviso deixa um aviso no console.
 *
 * Etapa 1c (segunda revisão e desenho novo):
 * - O banco guarda só as filas, as pendências e os arquivos que esperam envio; as cópias do servidor moram no
 *   IndexedDB (passo 3 do esquema e `arrumarAoAbrir`, em `tabelasProprias.js`).
 * - A cada abertura, depois do esquema, `arrumarAoAbrir`: idempotente, dentro do banco, nunca derruba a abertura.
 * - Esquema MAIS NOVO que o deste código (o pacote do app voltou para uma versão anterior): recusa abrir
 *   (`EsquemaMaisNovoError`). O maior passo conhecido também fica anotado no `kv`, para valer mesmo sem passo novo.
 * - Fila sem trava para sempre: quem espera para LER desiste depois de `ESPERA_MAXIMA_DE_LEITURA_MS` (a tela segue sem
 *   o banco); um trabalho que não termina em `TEMPO_DE_TRAVA_MS` faz o app desistir do banco nesta abertura — quem
 *   estava na fila recebe erro na hora, em vez de esperar para sempre.
 *
 * O teste troca o plugin por um falso (`definirSQLiteDeTeste`).
 */
import { COMANDOS_DO_ESQUEMA_2, COMANDOS_DO_ESQUEMA_3, arrumarAoAbrir } from './tabelasProprias.js';

export const NOME_DO_BANCO = 'maike';

/**
 * Passos do esquema. Só acrescentar no fim; nunca mudar os comandos de um passo que já saiu num APK.
 * `compactar`: depois do passo, o banco é compactado (devolve ao celular o espaço do que o passo apagou).
 * @type {{versao: number, comandos: string[], compactar?: boolean}[]}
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
  // Etapa 1b (TESTE 43): respostas e fila de envio em tabelas próprias. Etapa 1c: a passagem da fila que o v1 deixou
  // em `registros` saiu deste passo e roda a cada abertura (`arrumarAoAbrir`), item por item, dentro do banco — os
  // comandos (as tabelas) são os mesmos do TESTE 43.
  {
    versao: 2,
    comandos: COMANDOS_DO_ESQUEMA_2,
  },
  // Etapa 1c: as cópias do servidor saem do SQLite (moram no IndexedDB); a tabela `respostas` fica vazia, sem uso.
  {
    versao: 3,
    comandos: COMANDOS_DO_ESQUEMA_3,
    compactar: true,
  },
];

/** O maior passo do esquema que este código conhece. */
export const VERSAO_CONHECIDA = PASSOS_DO_ESQUEMA[PASSOS_DO_ESQUEMA.length - 1].versao;
/** Chave do `kv` com o maior passo conhecido por quem já abriu este banco. */
export const MARCA_DO_MAIOR_PASSO = 'esquema_maior_conhecido';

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
 *   compactar: () => Promise<void>,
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
/** Quem espera para LER desiste depois deste tempo (a tela segue sem o banco: rede ou o que já tem). */
export const ESPERA_MAXIMA_DE_LEITURA_MS = 8_000;
/** Um trabalho que não termina neste tempo travou o plugin: o app desiste do banco nesta abertura. */
export const TEMPO_DE_TRAVA_MS = 90_000;

/**
 * O trabalho passou do tempo de trava: NÃO se sabe se a transação dele vai terminar (o plugin não cancela). Quem
 * escreveu arquivos para ela não pode apagá-los por causa deste erro.
 */
export const eBancoTravou = (/** @type {unknown} */ erro) => /** @type {any} */ (erro)?.name === 'BancoTravouError';

/** O banco foi aberto por um pacote mais novo do app (esquema que este código não conhece). */
export const eEsquemaMaisNovo = (/** @type {unknown} */ erro) => /** @type {any} */ (erro)?.name === 'EsquemaMaisNovoError';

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
    // Compactar não pode rodar dentro de transação (nem da que o plugin abriria sozinho).
    compactar: async () => {
      await conexao.run('VACUUM', [], false);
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

/** Compacta o banco (fora de transação). Nunca lança: sem compactar, o espaço é reaproveitado pelo próprio banco. */
const compactar = async (/** @type {Executor} */ executor) => {
  try {
    await executor.compactar();
  } catch (erro) {
    console.warn('[armazenamento] o banco não foi compactado (o espaço livre fica para o próprio banco reusar):', erro);
  }
};

/**
 * Aplica os passos do esquema que faltam, cada um numa transação junto com o seu número. Recusa (sem mudar nada) o
 * banco que um pacote mais novo já levou a um passo que este código não conhece.
 */
const aplicarEsquema = async (/** @type {Executor} */ executor) => {
  await executor.rodar(
    'CREATE TABLE IF NOT EXISTS esquema_versao (versao INTEGER PRIMARY KEY, aplicada_em TEXT NOT NULL)',
  );
  const linhas = await executor.consultar('SELECT MAX(versao) AS versao FROM esquema_versao');
  const atual = Number(linhas[0]?.versao ?? 0) || 0;
  // O `kv` nasce no passo 1: antes dele não há anotação.
  const anotado = atual >= 1 ? Number((await executor.consultar('SELECT valor FROM kv WHERE chave = ?', [MARCA_DO_MAIOR_PASSO]))[0]?.valor ?? 0) || 0 : 0;
  if (Math.max(atual, anotado) > VERSAO_CONHECIDA) {
    const erro = new Error(
      `o banco do aparelho está no passo ${Math.max(atual, anotado)} do esquema, e esta versão do app só conhece até o ${VERSAO_CONHECIDA}`,
    );
    erro.name = 'EsquemaMaisNovoError';
    throw erro;
  }
  for (const passo of PASSOS_DO_ESQUEMA) {
    if (passo.versao <= atual) continue;
    await executor.transacao(async () => {
      for (const comando of passo.comandos) await executor.rodar(comando);
      await executor.rodar('INSERT INTO esquema_versao (versao, aplicada_em) VALUES (?, ?)', [
        passo.versao,
        new Date().toISOString(),
      ]);
    });
    if (passo.compactar) await compactar(executor);
  }
  if (anotado < VERSAO_CONHECIDA) {
    await executor.rodar('INSERT OR REPLACE INTO kv (chave, valor) VALUES (?, ?)', [MARCA_DO_MAIOR_PASSO, String(VERSAO_CONHECIDA)]);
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
  // Toda abertura: as cópias que um pacote anterior tenha gravado saem, e a fila da tabela genérica passa para a
  // própria (idempotente; nunca lança).
  await arrumarAoAbrir(executor);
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
 * A fila tem duas vezes: 'alta' (o padrão: as filas, as pendências, as fotos) e 'baixa' (arrumação por trás, como a
 * limpeza de arquivos soltos). Continua uma operação de cada vez, mas, entre uma e outra, a de vez alta passa na frente.
 * Dentro da mesma vez, a ordem é a de chegada.
 * @typedef {{rodar: () => Promise<void>, nome: string, recusar: (erro: unknown) => void}} Trabalho
 * @type {{alta: Trabalho[], baixa: Trabalho[]}}
 */
const esperando = { alta: [], baixa: [] };
let rodando = false;

/**
 * Um trabalho não terminou em `TEMPO_DE_TRAVA_MS`: o plugin travou. O app desiste do banco nesta abertura; o trabalho
 * travado e todos os que esperavam recebem o erro já (ninguém fica esperando para sempre). O que o trabalho travado
 * fizer depois, se um dia terminar, ninguém mais espera.
 * @param {Trabalho} travado
 */
const desistirPorTrava = (travado) => {
  const erro = new Error(`o banco do aparelho travou: "${travado.nome}" não terminou em ${TEMPO_DE_TRAVA_MS / 1000} s`);
  erro.name = 'BancoTravouError';
  desistirDoBanco(erro);
  console.warn('[armazenamento]', /** @type {Error} */ (desistiu).message, '— nesta abertura do app, gravar no aparelho vai dar erro');
  travado.recusar(desistiu);
  for (const fila of [esperando.alta, esperando.baixa]) fila.splice(0).forEach((t) => t.recusar(desistiu));
};

/**
 * Roda um trabalho. Passou do tempo de aviso: avisa no console (o trabalho segue: não há como cancelar o plugin).
 * Passou do tempo de trava: desiste do banco (ver `desistirPorTrava`) e a fila segue (cada um recebe o erro na hora).
 * @param {Trabalho} trabalho
 */
const comAvisoDeDemora = async (trabalho) => {
  const inicio = Date.now();
  const aviso = setTimeout(() => {
    console.warn(`[armazenamento] trabalho do banco "${trabalho.nome}" passou de ${TEMPO_DE_AVISO_MS / 1000} s e ainda não terminou`);
  }, TEMPO_DE_AVISO_MS);
  /** @type {ReturnType<typeof setTimeout>|undefined} */
  let trava;
  const travou = new Promise((resolve) => {
    trava = setTimeout(() => {
      desistirPorTrava(trabalho);
      resolve(undefined);
    }, TEMPO_DE_TRAVA_MS);
  });
  try {
    await Promise.race([trabalho.rodar(), travou]);
  } finally {
    clearTimeout(aviso);
    clearTimeout(trava);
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

/** Erro de quem desistiu de esperar a vez para ler. */
const erroDeEspera = (/** @type {string} */ nome) => {
  const erro = new Error(`a leitura "${nome}" esperou mais de ${ESPERA_MAXIMA_DE_LEITURA_MS / 1000} s pelo banco do aparelho`);
  erro.name = 'TimeoutError';
  return erro;
};

/**
 * Roda `fn` sozinha na fila única do banco (ninguém mais lê nem grava enquanto ela roda). Depois que o app desistiu do
 * banco (`desistirDoBanco`), falha na hora.
 *
 * `leitura: true`: quem chama só LÊ e prefere seguir sem o banco a esperar muito (a tela cai para a rede ou para o que
 * já tem). Passado `ESPERA_MAXIMA_DE_LEITURA_MS`, recebe `TimeoutError`; se ainda não tinha começado, sai da fila.
 * Gravação nunca desiste de esperar (nada do que a pessoa gravou pode ficar para trás em silêncio).
 *
 * @template T
 * @param {(executor: Executor) => Promise<T>} fn
 * @param {{prioridade?: 'alta'|'baixa', nome?: string, leitura?: boolean}} [opcoes] `nome`: aparece nos avisos
 * @returns {Promise<T>}
 */
export const naFilaDoBanco = (fn, opcoes = {}) =>
  new Promise((resolve, reject) => {
    if (desistiu) {
      reject(desistiu);
      return;
    }
    const vez = opcoes.prioridade === 'baixa' ? 'baixa' : 'alta';
    const nome = opcoes.nome || 'sem nome';
    /** @type {ReturnType<typeof setTimeout>|undefined} */
    let relogio;
    /** @type {Trabalho} */
    const trabalho = {
      nome,
      recusar: (erro) => {
        clearTimeout(relogio);
        reject(erro);
      },
      rodar: async () => {
        try {
          if (desistiu) throw desistiu;
          const { executor } = await conexaoPronta();
          const resultado = await fn(executor);
          clearTimeout(relogio);
          resolve(resultado);
        } catch (erro) {
          trabalho.recusar(erro);
        }
      },
    };
    if (opcoes.leitura) {
      relogio = setTimeout(() => {
        const naFila = esperando[vez].indexOf(trabalho);
        if (naFila >= 0) esperando[vez].splice(naFila, 1);
        reject(erroDeEspera(nome));
      }, ESPERA_MAXIMA_DE_LEITURA_MS);
    }
    esperando[vez].push(trabalho);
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

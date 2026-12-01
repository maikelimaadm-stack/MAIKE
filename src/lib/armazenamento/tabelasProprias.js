/**
 * SQLite no app — a tabela própria da fila de envio (esquema v2) e a arrumação feita a cada abertura do banco.
 *
 * Na etapa 1 tudo ia para `registros` (uma linha com o JSON inteiro). Para contar a fila de envio era preciso ler todos
 * os payloads. Desde a etapa 1b, `fila_envio` tem uma linha por item, com o que o motor filtra e ordena em colunas
 * (cliente, tipo, estado, sequência…), `meta` (o item sem o payload e sem o resultado — é dele que o item é remontado),
 * e `payload` e `resultado` em colunas separadas: o resumo da fila não traz o payload.
 *
 * Etapa 1c (desenho novo): o SQLite guarda SÓ o que não pode se perder (as filas, as pendências, as fotos e os áudios
 * que esperam envio). As cópias das leituras do servidor (respostas guardadas e cópias das listas do mapa) voltaram
 * para o IndexedDB, dentro da tela, sem passar pela ponte do app a cada leitura. Por isso:
 *  - a tabela `respostas` (criada no passo 2, que já saiu num APK e não muda) fica vazia e sem uso;
 *  - o passo 3 do esquema apaga as cópias que o v1/v2 deixaram no banco;
 *  - a cada abertura, `arrumarAoAbrir` apaga as cópias que um pacote anterior tenha gravado de novo e passa para
 *    `fila_envio` os itens da fila que estiverem em `registros` (o pacote v1 — TESTE 42 — grava a fila ali). É
 *    idempotente: sem nada a fazer, custa duas consultas que voltam vazias.
 *
 * Este arquivo não fala com o plugin: recebe o executor. Os arquivos (fotos, áudios) de um item da fila continuam na
 * tabela `arquivos` com banco `maike_fila_envio`, loja `itens` e a chave = id do item; a passagem não mexe em arquivo.
 */
import { decodificarTexto, serializar } from './serializacao.js';
import { BANCO_FILA, BANCO_PRINCIPAL, BANCO_RESPOSTAS, LOJA_DAS_COPIAS_DAS_LISTAS } from './definicoesDasLojas.js';

export const BANCO_DA_FILA = BANCO_FILA;
export const LOJA_DA_FILA = 'itens';

/** Comandos do passo 2 do esquema (saiu no TESTE 43: não muda). */
export const COMANDOS_DO_ESQUEMA_2 = [
  `CREATE TABLE IF NOT EXISTS respostas (
    tenant TEXT NOT NULL,
    caminho TEXT NOT NULL,
    em INTEGER NOT NULL,
    pedido_em INTEGER,
    marca TEXT,
    formato INTEGER,
    corpo TEXT NOT NULL,
    PRIMARY KEY (tenant, caminho)
  )`,
  'CREATE INDEX IF NOT EXISTS respostas_por_tenant_em ON respostas (tenant, em)',
  `CREATE TABLE IF NOT EXISTS fila_envio (
    id TEXT PRIMARY KEY,
    cliente_id TEXT,
    usuario_id TEXT,
    tipo TEXT,
    estado TEXT,
    sequencia INTEGER,
    proxima_tentativa_em INTEGER,
    recursos TEXT,
    referencias TEXT,
    rotulo TEXT,
    criado_em TEXT,
    enviado_em TEXT,
    meta TEXT NOT NULL,
    payload TEXT,
    resultado TEXT
  )`,
  'CREATE INDEX IF NOT EXISTS fila_envio_por_cliente_estado ON fila_envio (cliente_id, estado)',
  'CREATE INDEX IF NOT EXISTS fila_envio_por_sequencia ON fila_envio (sequencia)',
  // As respostas saíram de `registros`: os índices de expressão delas (etapa 1) não servem mais.
  'DROP INDEX IF EXISTS idx_maike_respostas_offline_respostas_tenant',
  'DROP INDEX IF EXISTS idx_maike_respostas_offline_respostas_em',
];

/** As cópias das leituras do servidor que o v1/v2 guardavam no SQLite (só apagar: são re-baixáveis e moram no IndexedDB). */
const APAGAR_AS_COPIAS = [
  'DELETE FROM respostas',
  `DELETE FROM registros WHERE banco = '${BANCO_RESPOSTAS}'`,
  `DELETE FROM registros WHERE banco = '${BANCO_PRINCIPAL}' AND loja = '${LOJA_DAS_COPIAS_DAS_LISTAS}'`,
];

/** Comandos do passo 3 do esquema (etapa 1c): as cópias saem do SQLite. Não muda tabela nem coluna. */
export const COMANDOS_DO_ESQUEMA_3 = APAGAR_AS_COPIAS;

const temCampo = (/** @type {object} */ o, /** @type {string} */ k) => Object.prototype.hasOwnProperty.call(o, k);
const numeroOuNulo = (/** @type {unknown} */ v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const textoOuNulo = (/** @type {unknown} */ v) => (v === null || v === undefined ? null : String(v));

// ── Fila de envio ─────────────────────────────────────────────────────────

/** Colunas da linha da fila, na ordem dos valores de `linhaDaFila`. */
export const COLUNAS_DA_FILA = [
  'id',
  'cliente_id',
  'usuario_id',
  'tipo',
  'estado',
  'sequencia',
  'proxima_tentativa_em',
  'recursos',
  'referencias',
  'rotulo',
  'criado_em',
  'enviado_em',
  'meta',
  'payload',
  'resultado',
];

export const GRAVAR_LINHA_DA_FILA = `INSERT OR REPLACE INTO fila_envio (${COLUNAS_DA_FILA.join(', ')}) VALUES (${COLUNAS_DA_FILA.map(() => '?').join(', ')})`;

/**
 * Item da fila → valores da linha (e os arquivos que o item usa).
 * @param {Record<string, any>} item
 * @param {import('./serializacao.js').OpcoesDeSerializar} opcoes
 * @returns {{valores: unknown[], novos: import('./serializacao.js').ArquivoNovo[], mantidos: string[]}}
 */
export const linhaDaFila = (item, opcoes) => {
  const { payload, resultado, ...resto } = item;
  const meta = serializar(resto, opcoes);
  const comPayload = temCampo(item, 'payload') ? serializar(payload, opcoes) : null;
  const comResultado = temCampo(item, 'resultado') ? serializar(resultado, opcoes) : null;
  const partes = [meta, comPayload, comResultado].filter((p) => p !== null);
  return {
    valores: [
      String(item.id),
      textoOuNulo(item.cliente_id),
      textoOuNulo(item.usuario_id),
      textoOuNulo(item.tipo),
      textoOuNulo(item.estado),
      numeroOuNulo(item.sequencia),
      numeroOuNulo(item.proxima_tentativa_em),
      JSON.stringify(Array.isArray(item.recursos) ? item.recursos : []),
      JSON.stringify(Array.isArray(item.referencias) ? item.referencias : []),
      textoOuNulo(item.rotulo),
      textoOuNulo(item.criado_em),
      textoOuNulo(item.enviado_em),
      meta.json,
      comPayload ? comPayload.json : null,
      comResultado ? comResultado.json : null,
    ],
    novos: partes.flatMap((p) => p.novos),
    mantidos: [...new Set(partes.flatMap((p) => p.mantidos))],
  };
};

/**
 * Linha da fila → item. Sem a coluna `payload` na linha (resumo), o item volta sem o campo `payload`.
 * Os arquivos voltam como `ArquivoGuardado` (quem quer os bytes os carrega depois).
 * @param {Record<string, any>} linha
 * @returns {{item: any, arquivos: import('./serializacao.js').ArquivoGuardado[]}}
 */
export const itemDaLinhaDaFila = (linha) => {
  const meta = decodificarTexto(String(linha.meta));
  /** @type {any} */
  const item = meta.valor && typeof meta.valor === 'object' ? meta.valor : {};
  const arquivos = [...meta.arquivos];
  if (typeof linha.payload === 'string') {
    const p = decodificarTexto(linha.payload);
    item.payload = p.valor;
    arquivos.push(...p.arquivos);
  }
  if (typeof linha.resultado === 'string') {
    const r = decodificarTexto(linha.resultado);
    item.resultado = r.valor;
    arquivos.push(...r.arquivos);
  }
  return { item, arquivos };
};

// ── Arrumação a cada abertura ─────────────────────────────────────────────

/** Campo do JSON de `registros` como texto, como `linhaDaFila` grava (número vira texto; objeto, nulo). */
const comoTexto = (/** @type {string} */ campo) => `CASE json_type(dados, '$.${campo}')
    WHEN 'text' THEN json_extract(dados, '$.${campo}')
    WHEN 'integer' THEN CAST(json_extract(dados, '$.${campo}') AS TEXT)
    WHEN 'real' THEN CAST(json_extract(dados, '$.${campo}') AS TEXT)
    WHEN 'true' THEN 'true' WHEN 'false' THEN 'false' END`;
/** Campo como número (o que não é número, nulo). */
const comoNumero = (/** @type {string} */ campo) =>
  `CASE WHEN json_type(dados, '$.${campo}') IN ('integer', 'real') THEN json_extract(dados, '$.${campo}') END`;
/** Campo como lista em JSON (o que não é lista, `[]`). */
const comoLista = (/** @type {string} */ campo) =>
  `CASE json_type(dados, '$.${campo}') WHEN 'array' THEN json_extract(dados, '$.${campo}') ELSE '[]' END`;
/** Objeto, lista ou nulo como texto JSON (sem o campo: nulo na coluna, como `linhaDaFila`). */
const comoJson = (/** @type {string} */ campo) => `CASE json_type(dados, '$.${campo}')
    WHEN 'object' THEN json_extract(dados, '$.${campo}')
    WHEN 'array' THEN json_extract(dados, '$.${campo}')
    WHEN 'null' THEN 'null' END`;

/**
 * O item que o próprio banco consegue passar: JSON válido (conferido ANTES de qualquer outra função JSON: um texto
 * estragado nunca derruba o comando), id em texto igual à chave, payload e resultado objeto, lista, nulo ou ausentes.
 */
const PASSAVEL_NO_BANCO = `(CASE WHEN json_valid(dados) THEN
    json_type(dados, '$.id') = 'text' AND json_extract(dados, '$.id') = chave
    AND COALESCE(json_type(dados, '$.payload'), 'null') IN ('object', 'array', 'null')
    AND COALESCE(json_type(dados, '$.resultado'), 'null') IN ('object', 'array', 'null')
  ELSE 0 END)`;

/**
 * Passa UM item da fila de `registros` para `fila_envio` dentro do banco: nenhum payload vai e volta pela ponte (um
 * comentário do v1 tinha as fotos em `data:` no payload, uma linha de vários MB). `meta` é o JSON sem o payload e sem o
 * resultado, como `linhaDaFila` grava; as marcas (datas, arquivos) seguem como estavam. Nunca substitui um item que já
 * está em `fila_envio` com o mesmo id.
 */
const PASSAR_ITEM_NO_BANCO = `INSERT INTO fila_envio (${COLUNAS_DA_FILA.join(', ')})
  SELECT chave, ${comoTexto('cliente_id')}, ${comoTexto('usuario_id')}, ${comoTexto('tipo')}, ${comoTexto('estado')},
    ${comoNumero('sequencia')}, ${comoNumero('proxima_tentativa_em')}, ${comoLista('recursos')}, ${comoLista('referencias')},
    ${comoTexto('rotulo')}, ${comoTexto('criado_em')}, ${comoTexto('enviado_em')},
    json_remove(dados, '$.payload', '$.resultado'), ${comoJson('payload')}, ${comoJson('resultado')}
  FROM registros
  WHERE banco = '${BANCO_DA_FILA}' AND loja = '${LOJA_DA_FILA}' AND chave = ? AND ${PASSAVEL_NO_BANCO}
    AND NOT EXISTS (SELECT 1 FROM fila_envio WHERE fila_envio.id = registros.chave)`;

const TIRAR_DA_TABELA_GENERICA = 'DELETE FROM registros WHERE banco = ? AND loja = ? AND chave = ?';

/**
 * Um item que o banco não passou sozinho: pelo app, SÓ esta linha (SQLite sem as funções JSON, ou item fora do formato
 * de sempre). Já existe em `fila_envio` ou o texto não se entende: fica em `registros`, intocado, com aviso.
 * @param {import('./bancoSQLite.js').Executor} ex @param {string} chave @returns {Promise<boolean>} se passou
 */
const passarPeloApp = async (ex, chave) => {
  if ((await ex.consultar('SELECT 1 AS existe FROM fila_envio WHERE id = ?', [chave])).length) {
    console.warn('[armazenamento] item da fila na tabela antiga com o mesmo id de um item da tabela nova: ficou na antiga, intocado', chave);
    return false;
  }
  const [linha] = await ex.consultar('SELECT dados FROM registros WHERE banco = ? AND loja = ? AND chave = ?', [BANCO_DA_FILA, LOJA_DA_FILA, chave]);
  if (!linha) return false;
  let item;
  try {
    item = decodificarTexto(String(linha.dados)).valor;
  } catch (erro) {
    console.warn('[armazenamento] item da fila ilegível ficou na tabela antiga:', chave, erro);
    return false;
  }
  const i = item && typeof item === 'object' ? item : {};
  // Os arquivos do item voltam como `ArquivoGuardado` e são gravados com o mesmo caminho: nenhum arquivo novo.
  const { valores } = linhaDaFila({ ...i, id: i.id ?? chave }, {
    novoCaminho: () => {
      throw new Error('passagem da fila não cria arquivo');
    },
  });
  await ex.rodar(GRAVAR_LINHA_DA_FILA, valores);
  await ex.rodar(TIRAR_DA_TABELA_GENERICA, [BANCO_DA_FILA, LOJA_DA_FILA, chave]);
  return true;
};

/**
 * Um item: dentro do banco quando dá; senão, pelo app. Roda numa transação (o item entra na tabela nova e sai da
 * antiga juntos, ou nada muda).
 * @param {import('./bancoSQLite.js').Executor} ex @param {string} chave @returns {Promise<boolean>} se passou
 */
const passarUmItem = async (ex, chave) => {
  if (ex.temJson) {
    const { changes } = await ex.rodar(PASSAR_ITEM_NO_BANCO, [chave]);
    if (changes > 0) {
      await ex.rodar(TIRAR_DA_TABELA_GENERICA, [BANCO_DA_FILA, LOJA_DA_FILA, chave]);
      return true;
    }
    const [situacao] = await ex.consultar(
      `SELECT CASE WHEN json_valid(dados) THEN 1 ELSE 0 END AS valido,
        EXISTS (SELECT 1 FROM fila_envio WHERE fila_envio.id = registros.chave) AS existe
        FROM registros WHERE banco = ? AND loja = ? AND chave = ?`,
      [BANCO_DA_FILA, LOJA_DA_FILA, chave],
    );
    if (!situacao) return false;
    if (!Number(situacao.valido)) {
      console.warn('[armazenamento] item da fila ilegível ficou na tabela antiga:', chave);
      return false;
    }
    if (Number(situacao.existe)) {
      console.warn('[armazenamento] item da fila na tabela antiga com o mesmo id de um item da tabela nova: ficou na antiga, intocado', chave);
      return false;
    }
  }
  return passarPeloApp(ex, chave);
};

/**
 * Os itens da fila que estão em `registros` (deixados pelo v1, na primeira abertura, ou gravados por um pacote v1 que
 * voltou) vão para `fila_envio`, um por um, cada um na sua transação: um item que não passa (texto estragado, id
 * repetido, erro do banco) fica onde está, com aviso, e não segura os outros. Devolve quantos passaram.
 * @param {import('./bancoSQLite.js').Executor} ex
 */
export const passarFilaDaTabelaGenerica = async (ex) => {
  const chaves = (await ex.consultar('SELECT chave FROM registros WHERE banco = ? AND loja = ?', [BANCO_DA_FILA, LOJA_DA_FILA])).map((l) =>
    String(l.chave),
  );
  let passados = 0;
  for (const chave of chaves) {
    try {
      if (await ex.transacao(() => passarUmItem(ex, chave))) passados += 1;
    } catch (erro) {
      console.warn('[armazenamento] item da fila ficou na tabela antiga (tenta de novo na próxima abertura):', chave, erro);
    }
  }
  return passados;
};

/**
 * Arrumação de toda abertura (depois do esquema): apaga as cópias que um pacote anterior tenha gravado no SQLite e
 * passa a fila da tabela genérica para a própria. Nunca lança: o que não deu fica para a próxima abertura.
 * @param {import('./bancoSQLite.js').Executor} ex
 */
export const arrumarAoAbrir = async (ex) => {
  try {
    for (const comando of APAGAR_AS_COPIAS) await ex.rodar(comando);
  } catch (erro) {
    console.warn('[armazenamento] cópias antigas não saíram do banco (tenta de novo na próxima abertura):', erro);
  }
  try {
    await passarFilaDaTabelaGenerica(ex);
  } catch (erro) {
    console.warn('[armazenamento] passagem da fila para a tabela própria falhou (tenta de novo na próxima abertura):', erro);
  }
};

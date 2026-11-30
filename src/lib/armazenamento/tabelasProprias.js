/**
 * SQLite no app — etapa 1b: as duas tabelas próprias (esquema v2) e a passagem do que estava na tabela genérica.
 *
 * Na etapa 1 tudo ia para `registros` (uma linha com o JSON inteiro). Para as duas lojas mais usadas isso custava caro
 * no TESTE 42: para saber se a resposta nova vence a guardada era preciso ler o corpo inteiro (MB) e, para contar a
 * fila de envio, ler todos os payloads. Agora:
 *  - `respostas`: uma linha por (tenant, caminho), com `em`, `pedido_em`, `marca` e `formato` em colunas e o corpo
 *    em texto. "Fica a do pedido mais recente" (D-PROD-343) é um comando só, que compara colunas sem ler o corpo.
 *  - `fila_envio`: uma linha por item, com o que o motor filtra e ordena em colunas (cliente, tipo, estado,
 *    sequência…), `meta` (o item sem o payload e sem o resultado — é dele que o item é remontado), e `payload` e
 *    `resultado` em colunas separadas: o resumo da fila não traz o payload.
 *
 * Este arquivo só sabe transformar item/registro em linha e de volta, e fazer a passagem do v1 para o v2 (chamada
 * pelo passo 2 do esquema, dentro da mesma transação que cria as tabelas). Não fala com o plugin: recebe o executor.
 *
 * Os arquivos (fotos, áudios) de um item da fila continuam na tabela `arquivos` com banco `maike_fila_envio`, loja
 * `itens` e a chave = id do item — exatamente como na etapa 1. Por isso a passagem não mexe em arquivo nenhum.
 */
import { decodificarTexto, serializar } from './serializacao.js';

export const BANCO_DA_FILA = 'maike_fila_envio';
export const LOJA_DA_FILA = 'itens';
export const BANCO_DAS_RESPOSTAS = 'maike_respostas_offline';
export const LOJA_DAS_RESPOSTAS = 'respostas';

/** Comandos do passo 2 do esquema (só acrescentam). */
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

// ── Respostas guardadas ───────────────────────────────────────────────────

export const COLUNAS_DA_RESPOSTA = ['tenant', 'caminho', 'em', 'pedido_em', 'marca', 'formato', 'corpo'];

/**
 * Grava a resposta só se ela vence a guardada (D-PROD-343: fica a do pedido mais recente; sem hora do pedido, a nova
 * vence). Um comando só, que compara as colunas: o corpo guardado não é lido.
 */
export const GRAVAR_RESPOSTA_SE_VENCE = `INSERT INTO respostas (${COLUNAS_DA_RESPOSTA.join(', ')}) VALUES (?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (tenant, caminho) DO UPDATE SET
    em = excluded.em, pedido_em = excluded.pedido_em, marca = excluded.marca, formato = excluded.formato, corpo = excluded.corpo
  WHERE excluded.pedido_em IS NULL OR respostas.pedido_em IS NULL OR respostas.pedido_em <= excluded.pedido_em`;

/**
 * Registro de resposta (`{tenant, caminho, corpo, em, marca?, formato?, pedido_em?}`) → valores da linha.
 * A resposta vem do servidor em JSON: nunca tem arquivo (se tiver, é erro de programação e é recusada).
 * @param {Record<string, any>} registro
 */
export const linhaDaResposta = (registro) => {
  const corpo = serializar(registro.corpo, {
    novoCaminho: () => {
      const erro = new Error('não dá para guardar: resposta com arquivo');
      erro.name = 'DataCloneError';
      throw erro;
    },
  });
  return [
    String(registro.tenant),
    String(registro.caminho),
    numeroOuNulo(registro.em) ?? 0,
    numeroOuNulo(registro.pedido_em),
    textoOuNulo(registro.marca),
    numeroOuNulo(registro.formato),
    corpo.json,
  ];
};

/**
 * Linha → registro de resposta (os campos opcionais só aparecem quando foram gravados).
 * @param {Record<string, any>} linha
 */
export const registroDaLinhaDeResposta = (linha) => {
  const tenant = String(linha.tenant);
  const caminho = String(linha.caminho);
  return {
    chave: `${tenant}|${caminho}`,
    tenant,
    caminho,
    corpo: decodificarTexto(String(linha.corpo)).valor,
    em: Number(linha.em),
    ...(linha.marca !== null && linha.marca !== undefined ? { marca: linha.marca } : {}),
    ...(linha.formato !== null && linha.formato !== undefined ? { formato: Number(linha.formato) } : {}),
    ...(linha.pedido_em !== null && linha.pedido_em !== undefined ? { pedido_em: Number(linha.pedido_em) } : {}),
  };
};

// ── Passagem do v1 (tabela genérica) para o v2 ────────────────────────────

/** Quantas linhas de `registros` são lidas de cada vez na passagem (memória limitada mesmo com corpos de MB). */
const LINHAS_POR_VEZ = 25;

/**
 * Lê as linhas de uma loja de `registros` aos poucos e entrega cada uma; a linha passada sai de `registros`. A que
 * não se entende (texto estragado) FICA em `registros`, intocada, com aviso: nada se perde.
 * @param {import('./bancoSQLite.js').Executor} ex @param {string} banco @param {string} loja
 * @param {(chave: string, valor: any) => Promise<void>} passar
 */
const passarLoja = async (ex, banco, loja, passar) => {
  const ficaram = new Set();
  let passadas = 0;
  for (;;) {
    const marcas = [...ficaram].map(() => '?').join(', ');
    const filtro = ficaram.size ? ` AND chave NOT IN (${marcas})` : '';
    const linhas = await ex.consultar(`SELECT chave, dados FROM registros WHERE banco = ? AND loja = ?${filtro} LIMIT ${LINHAS_POR_VEZ}`, [
      banco,
      loja,
      ...ficaram,
    ]);
    if (!linhas.length) break;
    for (const linha of linhas) {
      const chave = String(linha.chave);
      let valor;
      try {
        valor = decodificarTexto(String(linha.dados)).valor;
      } catch (erro) {
        console.warn('[armazenamento] registro ilegível ficou na tabela antiga:', banco, loja, chave, erro);
        ficaram.add(chave);
        continue;
      }
      await passar(chave, valor);
      await ex.rodar('DELETE FROM registros WHERE banco = ? AND loja = ? AND chave = ?', [banco, loja, chave]);
      passadas += 1;
    }
  }
  return passadas;
};

/** As respostas do v1 que o próprio banco consegue passar (tenant, caminho e corpo legíveis). */
const RESPOSTA_V1_LEGIVEL = `banco = '${BANCO_DAS_RESPOSTAS}' AND loja = '${LOJA_DAS_RESPOSTAS}'
  AND json_type(dados, '$.tenant') = 'text' AND json_type(dados, '$.caminho') = 'text' AND json_type(dados, '$.corpo') IS NOT NULL`;

/**
 * As respostas do v1 passadas DENTRO do banco (sem os corpos, de vários MB, irem e voltarem pela ponte): o corpo sai
 * do JSON do registro como texto JSON, com as marcas como estavam. Precisa das funções JSON do SQLite.
 * @param {import('./bancoSQLite.js').Executor} ex
 */
const passarRespostasNoBanco = async (ex) => {
  const { changes } = await ex.rodar(`INSERT OR REPLACE INTO respostas (tenant, caminho, em, pedido_em, marca, formato, corpo)
    SELECT json_extract(dados, '$.tenant'), json_extract(dados, '$.caminho'), COALESCE(json_extract(dados, '$.em'), 0),
      json_extract(dados, '$.pedido_em'), json_extract(dados, '$.marca'), json_extract(dados, '$.formato'),
      CASE json_type(dados, '$.corpo')
        WHEN 'object' THEN json_extract(dados, '$.corpo')
        WHEN 'array' THEN json_extract(dados, '$.corpo')
        WHEN 'text' THEN json_quote(json_extract(dados, '$.corpo'))
        WHEN 'integer' THEN CAST(json_extract(dados, '$.corpo') AS TEXT)
        WHEN 'real' THEN CAST(json_extract(dados, '$.corpo') AS TEXT)
        ELSE json_type(dados, '$.corpo')
      END
    FROM registros WHERE ${RESPOSTA_V1_LEGIVEL}`);
  await ex.rodar(`DELETE FROM registros WHERE ${RESPOSTA_V1_LEGIVEL}`);
  return changes;
};

/**
 * Passo 2 do esquema: o que estava em `registros` das respostas e da fila do motor vai para as tabelas novas, com as
 * mesmas chaves e os mesmos campos, e sai de `registros`. Roda dentro da transação do passo (tudo ou nada): se o app
 * fechar no meio, nada mudou e a próxima abertura faz de novo. Os arquivos da fila não mudam de lugar nem de dono.
 * As respostas (que podem somar dezenas de MB) passam dentro do próprio banco quando ele tem as funções JSON; as que
 * sobrarem (ou todas, sem as funções) passam uma a uma pelo app.
 * @param {import('./bancoSQLite.js').Executor} ex
 */
export const passarParaAsTabelasProprias = async (ex) => {
  const noBanco = ex.temJson ? await passarRespostasNoBanco(ex) : 0;
  const respostas = noBanco + await passarLoja(ex, BANCO_DAS_RESPOSTAS, LOJA_DAS_RESPOSTAS, async (chave, registro) => {
    const separador = chave.indexOf('|');
    const r = registro && typeof registro === 'object' ? registro : {};
    const tenant = typeof r.tenant === 'string' && r.tenant ? r.tenant : chave.slice(0, Math.max(separador, 0));
    const caminho = typeof r.caminho === 'string' && r.caminho ? r.caminho : chave.slice(separador + 1);
    await ex.rodar(GRAVAR_RESPOSTA_SE_VENCE, linhaDaResposta({ ...r, tenant, caminho }));
  });
  const fila = await passarLoja(ex, BANCO_DA_FILA, LOJA_DA_FILA, async (chave, item) => {
    const i = item && typeof item === 'object' ? item : {};
    // Os arquivos do item voltam como `ArquivoGuardado` e são gravados com o mesmo caminho: nenhum arquivo novo.
    const linha = linhaDaFila({ ...i, id: i.id ?? chave }, {
      novoCaminho: () => {
        throw new Error('passagem da fila não cria arquivo');
      },
    });
    await ex.rodar(GRAVAR_LINHA_DA_FILA, linha.valores);
  });
  return { respostas, fila };
};

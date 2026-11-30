/**
 * SQLite no app — etapa 1b: o armazenamento certo e leve (os "ruídos" do TESTE 42).
 *
 * SQLite falso em cima do sql.js, com a "ponte" medida (cada ida e volta, em bytes de JSON) e o plugin de arquivos
 * contando leituras e escritas (tests/smoke/helpers/sqliteFalsoEtapa1.js); IndexedDB de teste (fake-indexeddb).
 *
 *  E1B-01 serialização síncrona: o mesmo formato de antes (lê o que o TESTE 42 já gravou) e um `await` por ARQUIVO
 *  E1B-02 passagem do esquema v1 → v2 com os dados do TESTE 42: nada se perde, nenhum arquivo é reescrito, uma vez só
 *  E1B-03 passagem interrompida: nada muda (transação) e a próxima abertura termina
 *  E1B-04 respostas: comparar `pedido_em` não lê o corpo; listar os caminhos não traz corpo
 *  E1B-05 saída da conta: a gravação por trás que esperava a vez não volta depois do "apagar tudo"
 *  E1B-06 fila: o resumo não traz o payload; ler "sem arquivos" não lê arquivo; regravar mantém o arquivo
 *  E1B-07 anexo de comentário: na fila como arquivo, no envio como `data:`; confirmado, o arquivo sai; item antigo
 *         com `data:` no payload ainda vai
 *  E1B-08 fotos de tarefa: contar e listar não leem arquivo; tentativa/erro não reescreve a foto
 *  E1B-09 cópias das listas do mapa: memória + gravação por trás; erro ao ler a cópia = sem cópia
 *  E1B-10 banco que não abre depois da cópia: tenta na abertura e falha na hora depois; aviso de trabalho demorado
 *  E1B-11 migração do IndexedDB: filas primeiro, respostas por último, em fatias; cerca contra pacote antigo
 */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { Blob as BlobDoNode } from 'node:buffer';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { carregarSqlJs, criarSQLiteFalso, criarArquivosFalsos } from './helpers/sqliteFalsoEtapa1.js';

const SQL = await carregarSqlJs();

/** @type {ReturnType<typeof criarSQLiteFalso>} */
let falso;
/** @type {ReturnType<typeof criarArquivosFalsos>} */
let arquivos;
let avisos;

/** Módulos frescos no lado SQLite (ou IndexedDB com `sqlite = false`). */
const carregar = async (sqlite = true) => {
  const plataforma = await import('@/lib/armazenamento/plataforma');
  plataforma.definirUsaSQLiteDeTeste(sqlite);
  const banco = await import('@/lib/armazenamento/bancoSQLite');
  banco.definirSQLiteDeTeste({ sqlite: falso.sqlite, arquivos });
  return {
    banco,
    serializacao: await import('@/lib/armazenamento/serializacao'),
    idb: await import('@/components/offline/IndexedDBManager'),
    loja: await import('@/lib/armazenamento/lojaGenerica'),
    pronto: await import('@/lib/armazenamento/armazenamentoPronto'),
    migracao: await import('@/lib/armazenamento/migrarDoIndexedDB'),
    fila: await import('@/lib/offline/sincronizacao/filaDeEnvio'),
    respostas: await import('@/lib/offline/respostasOffline'),
  };
};

/** "Fecha e abre o app": módulos novos, mesmo SQLite, mesmos arquivos e mesmo IndexedDB. */
const reabrirApp = async () => {
  vi.resetModules();
  falso.reabrirApp();
  return carregar(true);
};

/** Bytes de um Blob do jsdom ou do Node. */
const bytesDe = async (blob) => {
  if (typeof blob.arrayBuffer === 'function') return [...new Uint8Array(await blob.arrayBuffer())];
  return new Promise((resolve, reject) => {
    const leitor = new FileReader();
    leitor.onload = () => resolve([...new Uint8Array(/** @type {ArrayBuffer} */ (leitor.result))]);
    leitor.onerror = () => reject(leitor.error);
    leitor.readAsArrayBuffer(blob);
  });
};

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
  globalThis.indexedDB = new IDBFactory();
  falso = criarSQLiteFalso(SQL);
  arquivos = criarArquivosFalsos();
  avisos = vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  avisos.mockRestore();
  vi.useRealTimers();
});

describe('E1B-01 serialização síncrona', () => {
  it('mesmo formato de marca de antes: lê o que a etapa 1 gravou e grava igual', async () => {
    const { serializacao } = await carregar();
    // texto exatamente como a etapa 1 (await por nó) gravava
    const daEtapa1 =
      '{"d":{"__data__":"2026-01-02T03:04:05.000Z"},"l":[1,{"__indefinido__":1},{"__numero__":"NaN"}],"m":{"__mapa__":[["a",1]]},' +
      '"s":{"__conjunto__":[2]},"o":{"__objeto__":{"__data__":"x","y":{"__numero__":"Infinity"}}},"b":{"__bigint__":"10"},' +
      '"f":{"__arquivo__":"maike-arquivos/f1","forma":"Blob","tipo":"image/png","nome":null,"tamanho":3}}';
    const valor = {
      d: new Date('2026-01-02T03:04:05.000Z'),
      l: [1, undefined, NaN],
      m: new Map([['a', 1]]),
      s: new Set([2]),
      o: { __data__: 'x', y: Infinity },
      u: undefined,
      b: 10n,
      f: new BlobDoNode([new Uint8Array([7, 8, 9])], { type: 'image/png' }),
    };
    const s = serializacao.serializar(valor, { novoCaminho: () => 'maike-arquivos/f1' });
    expect(typeof (/** @type {any} */ (s).then)).toBe('undefined'); // síncrono
    expect(s.json).toBe(daEtapa1);
    expect(s.novos.map((a) => [a.caminho, a.tamanho, a.tipo])).toEqual([['maike-arquivos/f1', 3, 'image/png']]);

    // de volta: sem arquivos (síncrono) e com o arquivo (um await por arquivo)
    const leve = serializacao.desserializarSemArquivos(daEtapa1);
    expect(leve.f).toBeInstanceOf(serializacao.ArquivoGuardado);
    expect([leve.f.size, leve.f.type, leve.f.caminho]).toEqual([3, 'image/png', 'maike-arquivos/f1']);
    const { u: _u, f: _f, ...semArquivo } = valor;
    expect({ ...leve, f: undefined }).toEqual({ ...semArquivo, f: undefined });
    const lidos = [];
    const completo = await serializacao.desserializar(daEtapa1, async (caminho) => {
      lidos.push(caminho);
      return new Uint8Array([7, 8, 9]);
    });
    expect(lidos).toEqual(['maike-arquivos/f1']);
    expect(await bytesDe(completo.f)).toEqual([7, 8, 9]);
    // o arquivo lido "sem arquivos" grava de volta com o MESMO caminho (sem arquivo novo)
    const regravado = serializacao.serializar(leve, { novoCaminho: () => { throw new Error('não devia criar arquivo'); } });
    expect(regravado.json).toBe(daEtapa1);
    expect(regravado.mantidos).toEqual(['maike-arquivos/f1']);
  });

  it('registro grande (~2 MB, centenas de milhares de nós): sem await por nó, na ordem do JSON.stringify', async () => {
    const { serializacao } = await carregar();
    const pastos = Array.from({ length: 300 }, (_, i) => ({
      id: `a${i}`,
      nome: `Pasto ${i}`,
      coordenadas: { coords: Array.from({ length: 400 }, (__, j) => ({ lat: -15 + j / 1e4, lng: -47 + i / 1e4 })) },
    }));
    const inicioJson = performance.now();
    const puro = JSON.stringify(pastos);
    JSON.parse(puro);
    const tempoJson = performance.now() - inicioJson;
    const inicio = performance.now();
    const s = serializacao.serializar(pastos, { novoCaminho: () => 'nunca' });
    const lido = serializacao.desserializarSemArquivos(s.json);
    const tempo = performance.now() - inicio;
    expect(puro.length).toBeGreaterThan(2_000_000);
    expect(s.json).toBe(puro); // sem marca nenhuma: o texto é o do JSON
    expect(lido).toEqual(pastos);
    // margem larga: a etapa 1 levava ~5× o JSON só no computador (com um await por nó)
    expect(tempo).toBeLessThan(tempoJson * 30 + 1500);
  });
});

/** Cria no SQLite falso o banco v1 do TESTE 42 (esquema da etapa 1 e os dados como ela gravava). */
const montarBancoDaEtapa1 = async (dados) => {
  const c = await falso.sqlite.createConnection('maike', false, 'no-encryption', 1, false);
  await c.open();
  for (const comando of [
    'CREATE TABLE esquema_versao (versao INTEGER PRIMARY KEY, aplicada_em TEXT NOT NULL)',
    'CREATE TABLE registros (banco TEXT NOT NULL, loja TEXT NOT NULL, chave TEXT NOT NULL, tipo_chave TEXT NOT NULL, dados TEXT NOT NULL, PRIMARY KEY (banco, loja, chave))',
    'CREATE TABLE sequencias (banco TEXT NOT NULL, loja TEXT NOT NULL, ultimo INTEGER NOT NULL, PRIMARY KEY (banco, loja))',
    'CREATE TABLE arquivos (caminho TEXT PRIMARY KEY, banco TEXT NOT NULL, loja TEXT NOT NULL, chave TEXT NOT NULL, tipo TEXT, tamanho INTEGER, criado_em TEXT)',
    'CREATE INDEX arquivos_do_registro ON arquivos (banco, loja, chave)',
    'CREATE TABLE kv (chave TEXT PRIMARY KEY, valor TEXT)',
    "CREATE INDEX idx_maike_respostas_offline_respostas_tenant ON registros (json_extract(dados, '$.tenant')) WHERE banco = 'maike_respostas_offline' AND loja = 'respostas'",
  ]) {
    await c.execute(comando, false);
  }
  await c.run("INSERT INTO esquema_versao VALUES (1, '2026-11-20T10:00:00Z')", [], false);
  await c.run("INSERT INTO kv VALUES ('migracao_indexeddb', ?)", [JSON.stringify({ feita_em: '2026-11-20T10:00:00Z', contagens: {} })], false);
  for (const [banco, loja, chave, tipo, texto] of dados.registros) {
    await c.run('INSERT INTO registros VALUES (?, ?, ?, ?, ?)', [banco, loja, chave, tipo, texto], false);
  }
  for (const [caminho, banco, loja, chave, tipo, tamanho, base64] of dados.arquivos) {
    await c.run('INSERT INTO arquivos VALUES (?, ?, ?, ?, ?, ?, ?)', [caminho, banco, loja, chave, tipo, tamanho, '2026-11-20T10:00:00Z'], false);
    arquivos.arquivos.set(caminho, base64);
  }
  await c.run("INSERT INTO sequencias VALUES ('pesagens_offline_db', 'pending_tarefas', 1)", [], false);
  await falso.sqlite.closeConnection('maike', false);
  falso.reabrirApp();
  // o celular do TESTE 42 já passou para o SQLite
  localStorage.setItem('maike_armazenamento_sqlite', '2026-11-20T10:00:00Z');
};

/** Os dados do TESTE 42 (como a etapa 1 gravou): fila com foto em arquivo, item antigo com `data:`, enviado e respostas. */
const DADOS_DO_TESTE_42 = {
  registros: [
    [
      'maike_fila_envio', 'itens', 'op_1', 'texto',
      '{"id":"op_1","formato":1,"tipo":"tarefa.comentario","versao":1,"cliente_id":"cli_1","usuario_id":"u","empresa_id":"e1","payload":{"tarefa_id":"t1","anexos":[{"tipo":"foto","url":"data:image/png;base64,AAAA"}]},"recursos":["tarefa:t1"],"referencias":[],"rotulo":"Tarefa X: comentário","criado_em":"2026-11-20T10:01:00.000Z","sequencia":1,"estado":"pendente","tentado":false,"tentado_em":null,"tentativas":0,"proxima_tentativa_em":0,"ultimo_erro":null,"enviado_em":null}',
    ],
    [
      'maike_fila_envio', 'itens', 'op_2', 'texto',
      '{"id":"op_2","formato":1,"tipo":"tarefa.acao","versao":1,"cliente_id":"cli_1","usuario_id":"u","empresa_id":"e1","payload":{"tarefa_id":"t1","acao":"concluir","foto":{"__arquivo__":"maike-arquivos/f1","forma":"Blob","tipo":"image/jpeg","nome":null,"tamanho":3}},"recursos":["tarefa:t1"],"referencias":[],"rotulo":"Tarefa X: Concluir","criado_em":"2026-11-20T10:02:00.000Z","sequencia":2,"estado":"atencao","tentado":true,"tentado_em":"2026-11-20T10:02:00.000Z","tentativas":1,"proxima_tentativa_em":0,"ultimo_erro":{"codigo":"X","mensagem":"recusado","em":"t"},"enviado_em":null}',
    ],
    [
      'maike_fila_envio', 'itens', 'op_3', 'texto',
      '{"id":"op_3","formato":1,"tipo":"cocho.leitura","versao":1,"cliente_id":"cli_1","usuario_id":"u","empresa_id":null,"payload":{"escore":2},"recursos":[],"referencias":[],"rotulo":"Leitura","criado_em":"2026-11-20T10:03:00.000Z","sequencia":3,"estado":"enviado","tentado":true,"tentativas":0,"proxima_tentativa_em":0,"ultimo_erro":null,"enviado_em":"2026-11-20T10:04:00.000Z","resultado":{"id":"srv_9"}}',
    ],
    [
      'maike_respostas_offline', 'respostas', 'cli_1|/lotes', 'texto',
      '{"chave":"cli_1|/lotes","tenant":"cli_1","caminho":"/lotes","corpo":[{"id":"l1","visto":{"__data__":"2026-11-01T00:00:00.000Z"}}],"em":5,"marca":"m1","formato":2,"pedido_em":100}',
    ],
    ['maike_respostas_offline', 'respostas', 'cli_2|/areas', 'texto', '{"chave":"cli_2|/areas","tenant":"cli_2","caminho":"/areas","corpo":{"a":1},"em":6}'],
    ['maike_respostas_offline', 'respostas', 'cli_2|/texto', 'texto', '{"chave":"cli_2|/texto","tenant":"cli_2","caminho":"/texto","corpo":"só \\"aspas\\"","em":7}'],
    // sem `caminho` no registro: passa pelo app (o caminho sai da chave)
    ['maike_respostas_offline', 'respostas', 'cli_3|/x', 'texto', '{"chave":"cli_3|/x","tenant":"cli_3","corpo":[1,{"__numero__":"NaN"}],"em":8}'],
    ['pesagens_offline_db', 'pending_tarefas', '1', 'numero', '{"_action":"create","titulo":"CERCA","_offlineId":1}'],
  ],
  arquivos: [['maike-arquivos/f1', 'maike_fila_envio', 'itens', 'op_2', 'image/jpeg', 3, 'AQID']],
};

describe('E1B-02/03 passagem do esquema v1 → v2 (dados do TESTE 42)', () => {
  it('E1B-02 tudo passa para as tabelas próprias, com as mesmas chaves e campos; nenhum arquivo é reescrito; uma vez só', async () => {
    await montarBancoDaEtapa1(DADOS_DO_TESTE_42);
    const m = await carregar();
    expect(await m.pronto.armazenamentoPronto()).toBe('sqlite');
    expect(await m.banco.versaoDoEsquema()).toBe(2);

    // fila: os 3 itens, iguais (a foto continua o mesmo arquivo)
    const fila = m.fila.criarFilaSQLite();
    const itens = await fila.listar();
    expect(itens.map((i) => [i.id, i.estado, i.sequencia])).toEqual([['op_1', 'pendente', 1], ['op_2', 'atencao', 2], ['op_3', 'enviado', 3]]);
    expect(itens[0].payload.anexos[0].url).toBe('data:image/png;base64,AAAA');
    expect(itens[1].ultimo_erro).toEqual({ codigo: 'X', mensagem: 'recusado', em: 't' });
    expect(itens[1].payload.foto.type).toBe('image/jpeg');
    expect(await bytesDe(itens[1].payload.foto)).toEqual([1, 2, 3]);
    expect(itens[2].resultado).toEqual({ id: 'srv_9' });
    expect(itens[2]).not.toHaveProperty('tentado_em');
    expect(arquivos.chamadas.writeFile).toBe(0);
    expect(arquivos.chamadas.deleteFile).toBe(0);
    expect(falso.consultar('SELECT caminho, chave FROM arquivos')).toEqual([{ caminho: 'maike-arquivos/f1', chave: 'op_2' }]);

    // respostas: com a marca, o formato, a hora do pedido e a data dentro do corpo
    const lotes = await m.respostas.lerResposta('cli_1', '/lotes');
    expect(lotes).toMatchObject({ em: 5, marca: 'm1', formato: 2, pedido_em: 100 });
    expect(lotes.corpo[0].visto).toEqual(new Date('2026-11-01T00:00:00.000Z'));
    expect(await m.respostas.lerResposta('cli_2', '/areas')).toMatchObject({ corpo: { a: 1 }, marca: null, pedido_em: null });
    expect((await m.respostas.lerResposta('cli_2', '/texto')).corpo).toBe('só "aspas"');
    expect((await m.respostas.lerResposta('cli_3', '/x')).corpo).toEqual([1, NaN]);

    // a tabela antiga ficou só com o resto (cadastros), intocado
    expect(falso.consultar('SELECT banco, loja, chave FROM registros')).toEqual([{ banco: 'pesagens_offline_db', loja: 'pending_tarefas', chave: '1' }]);
    expect((await m.idb.getPendingTarefas()).map((t) => t.titulo)).toEqual(['CERCA']);

    // abrir de novo não refaz nada
    const m2 = await reabrirApp();
    expect(await m2.pronto.armazenamentoPronto()).toBe('sqlite');
    expect(falso.consultar('SELECT versao FROM esquema_versao ORDER BY versao').map((l) => l.versao)).toEqual([1, 2]);
    expect((await m2.fila.criarFilaSQLite().listar()).map((i) => i.id)).toEqual(['op_1', 'op_2', 'op_3']);
    expect(falso.consultar('SELECT COUNT(*) AS n FROM respostas')[0].n).toBe(4);
  });

  it('E1B-02b SQLite sem as funções JSON: a passagem vai toda pelo app, com o mesmo resultado', async () => {
    await montarBancoDaEtapa1(DADOS_DO_TESTE_42);
    const m = await carregar();
    falso.falharQuando((sql) => sql.startsWith('SELECT json_extract('));
    expect(await m.pronto.armazenamentoPronto()).toBe('sqlite');
    expect(falso.comandos.some((c) => c.includes('json_quote'))).toBe(false);
    expect(falso.consultar('SELECT COUNT(*) AS n FROM respostas')[0].n).toBe(4);
    expect((await m.respostas.lerResposta('cli_1', '/lotes')).corpo[0].visto).toEqual(new Date('2026-11-01T00:00:00.000Z'));
    expect((await m.respostas.lerResposta('cli_2', '/texto')).corpo).toBe('só "aspas"');
    expect((await m.fila.criarFilaSQLite().listar()).map((i) => i.id)).toEqual(['op_1', 'op_2', 'op_3']);
    expect(falso.consultar('SELECT COUNT(*) AS n FROM registros')[0].n).toBe(1);
  });

  it('E1B-03 interrompida no meio: a transação desfaz tudo (v1 intacto) e a abertura seguinte termina', async () => {
    await montarBancoDaEtapa1(DADOS_DO_TESTE_42);
    const m = await carregar();
    // falha quando a passagem já tinha levado a primeira resposta
    falso.falharQuando((sql) => sql.startsWith('DELETE FROM registros WHERE banco = ? AND loja = ? AND chave = ?'));
    await expect(m.banco.abrirBanco()).rejects.toThrow(/falha simulada/);
    expect(falso.consultar('SELECT MAX(versao) AS v FROM esquema_versao')[0].v).toBe(1);
    expect(falso.consultar('SELECT COUNT(*) AS n FROM registros')[0].n).toBe(8);
    expect(falso.consultar("SELECT name FROM sqlite_master WHERE name IN ('respostas', 'fila_envio')")).toEqual([]);

    const m2 = await reabrirApp();
    expect(await m2.pronto.armazenamentoPronto()).toBe('sqlite');
    expect(await m2.banco.versaoDoEsquema()).toBe(2);
    expect((await m2.fila.criarFilaSQLite().listar()).map((i) => i.id)).toEqual(['op_1', 'op_2', 'op_3']);
    expect(falso.consultar('SELECT COUNT(*) AS n FROM respostas')[0].n).toBe(4);
    expect(falso.consultar('SELECT COUNT(*) AS n FROM registros')[0].n).toBe(1);
  });
});

describe('E1B-04/05 respostas guardadas', () => {
  it('E1B-04 a resposta de pedido mais antigo não vence — sem ler o corpo guardado; os caminhos vêm sem corpo', async () => {
    let m = await carregar();
    const grande = Array.from({ length: 2000 }, (_, i) => ({ id: `p${i}`, nome: 'x'.repeat(50) }));
    await m.respostas.guardarResposta('cli_1', '/areas', grande, { pedido_em: 100 });
    await m.respostas.esperarGravacoesPorTras();
    m = await reabrirApp(); // a memória some: só o banco sabe a hora do pedido
    await m.pronto.armazenamentoPronto();
    falso.trafego.length = 0;
    await m.respostas.guardarResposta('cli_1', '/areas', [{ id: 'velha' }], { pedido_em: 50 });
    await m.respostas.esperarGravacoesPorTras();
    // decidido pela coluna `pedido_em` (alguns bytes), sem trazer o corpo guardado
    expect(falso.trafego.filter((t) => t.metodo === 'query' && /corpo/.test(t.sql))).toEqual([]);
    expect(falso.trafego.filter((t) => t.metodo === 'query').every((t) => t.volta < 100)).toBe(true);
    // e o próprio comando de gravar confere de novo, no banco (outra gravação pode ter chegado no meio)
    const noSQLite = await import('@/lib/armazenamento/respostasNoSQLite');
    expect(await noSQLite.gravarRespostaNoSQLite({ tenant: 'cli_1', caminho: '/areas', corpo: [{ id: 'velha' }], em: 1, pedido_em: 60 }, () => true)).toBe(true);
    expect(falso.trafego.filter((t) => t.metodo === 'query' && /corpo/.test(t.sql))).toEqual([]);
    expect((await m.respostas.lerResposta('cli_1', '/areas')).corpo).toHaveLength(2000);
    expect(falso.consultar("SELECT pedido_em FROM respostas WHERE caminho = '/areas'")[0].pedido_em).toBe(100);

    falso.trafego.length = 0;
    expect(await m.respostas.listarCaminhosGuardados('cli_1')).toEqual(['/areas']);
    const listar = falso.trafego.filter((t) => t.metodo === 'query');
    expect(listar).toHaveLength(1);
    expect(listar[0].volta).toBeLessThan(200);
  });

  it('E1B-05 saída da conta: a gravação por trás que esperava a vez do banco não volta depois do "apagar tudo"', async () => {
    const m = await carregar();
    await m.pronto.armazenamentoPronto();
    await m.respostas.guardarResposta('cli_1', '/antiga', [1]);
    await m.respostas.esperarGravacoesPorTras();
    // segura o banco: a gravação por trás fica esperando a vez (baixa)
    let soltar;
    const portao = m.banco.naFilaDoBanco(() => new Promise((r) => { soltar = r; }));
    await m.respostas.guardarResposta('cli_1', '/nova', [2]);
    await new Promise((r) => setTimeout(r, 0));
    const saida = m.respostas.esquecerRespostasDoTenant('cli_1');
    await new Promise((r) => setTimeout(r, 0));
    soltar();
    await portao;
    await saida;
    await m.respostas.esperarGravacoesPorTras();
    expect(falso.consultar("SELECT caminho FROM respostas WHERE tenant = 'cli_1'")).toEqual([]);
    expect(await m.respostas.lerResposta('cli_1', '/nova')).toBeUndefined();
    expect(await m.respostas.listarCaminhosGuardados('cli_1')).toEqual([]);
  });
});

describe('E1B-06 fila de envio leve', () => {
  const item = (id, payload) => ({
    id, formato: 1, tipo: 'tarefa.comentario', versao: 1, cliente_id: 'cli_1', usuario_id: 'u', empresa_id: null, payload,
    recursos: [], referencias: [], rotulo: 'x', criado_em: '2026-11-30T10:00:00Z', sequencia: 1, estado: 'pendente',
    tentativas: 0, proxima_tentativa_em: 0, ultimo_erro: null,
  });

  it('o resumo não traz payload; "sem arquivos" não lê arquivo; regravar o item leve mantém o arquivo', async () => {
    const m = await carregar();
    await m.pronto.armazenamentoPronto();
    const fila = m.fila.criarFilaSQLite();
    const foto = new BlobDoNode([new Uint8Array([5, 6, 7, 8])], { type: 'image/jpeg' });
    await fila.gravar(item('op_1', { texto: 't'.repeat(100_000), anexos: [{ tipo: 'foto', arquivo: foto }] }));
    expect(arquivos.chamadas.writeFile).toBe(1);

    falso.trafego.length = 0;
    const resumo = await fila.listarResumo();
    expect(resumo.map((i) => [i.id, i.estado])).toEqual([['op_1', 'pendente']]);
    expect(resumo[0]).not.toHaveProperty('payload');
    expect(falso.trafego).toHaveLength(1);
    expect(falso.trafego[0].sql).not.toMatch(/payload/);
    expect(falso.trafego[0].volta).toBeLessThan(2000);
    await expect(fila.gravar({ ...resumo[0], estado: 'atencao' })).rejects.toThrow(/sem o payload/);

    const leve = await fila.ler('op_1', { semArquivos: true });
    expect(arquivos.chamadas.readFile).toBe(0);
    expect(leve.payload.anexos[0].arquivo.size).toBe(4);
    await fila.gravar({ ...leve, tentativas: 3 });
    expect([arquivos.chamadas.writeFile, arquivos.chamadas.deleteFile, arquivos.arquivos.size]).toEqual([1, 0, 1]);

    const completo = await fila.ler('op_1');
    expect(completo.tentativas).toBe(3);
    expect(await bytesDe(completo.payload.anexos[0].arquivo)).toEqual([5, 6, 7, 8]);
    expect(arquivos.chamadas.readFile).toBe(1);

    // listar com filtro, resolvido no banco
    await fila.gravar({ ...item('op_2', { a: 1 }), tipo: 'cocho.leitura', estado: 'enviado' });
    expect((await fila.listar({ tipo: 'cocho.leitura', semArquivos: true })).map((i) => i.id)).toEqual(['op_2']);
    expect((await fila.listar({ semEnviados: true, semArquivos: true })).map((i) => i.id)).toEqual(['op_1']);

    await fila.remover('op_1');
    expect(arquivos.arquivos.size).toBe(0);
  });
});

/** Servidor falso das tarefas (só o que o comentário e a ação usam). */
const servidorDasTarefas = (tarefa) => {
  const s = { pedidos: /** @type {any[]} */ ([]) };
  s.fetch = vi.fn(async (url, init = {}) => {
    const metodo = init.method || 'GET';
    const caminho = String(url).replace('https://backend.exemplo.invalido/api/native', '').split('?')[0];
    const corpo = init.body ? JSON.parse(init.body) : undefined;
    s.pedidos.push({ metodo, caminho, corpo });
    const responder = (status, dados) => ({ ok: status < 300, status, text: async () => JSON.stringify(dados) });
    if (metodo === 'POST' && caminho.endsWith('/comentarios')) {
      return responder(201, { id: corpo.id, tarefa_id: tarefa.id, texto: corpo.texto ?? null, anexos: (corpo.anexos ?? []).map((a, i) => ({ ...a, id: `an${i}`, url: `https://arquivos.invalido/${i}` })), created_date: '2026-11-30T12:00:00.000Z' });
    }
    if (metodo === 'POST' && caminho.endsWith('/acoes')) return responder(200, { ...tarefa, status: 'Concluída', updated_date: '2026-11-30T12:00:00.000Z' });
    if (metodo === 'GET' && caminho.endsWith('/comentarios')) return responder(200, []);
    return responder(200, []);
  });
  return s;
};

describe('E1B-07 anexo de comentário: arquivo na fila, `data:` só no envio', () => {
  it('na fila como arquivo; no envio como o servidor espera; confirmado, o arquivo sai; item antigo com data: ainda vai', async () => {
    const TAREFA = { id: '11111111-1111-4111-8111-111111111111', empresa_id: 'emp-1', titulo: 'CERCA', status: 'Em Andamento' };
    const srv = servidorDasTarefas(TAREFA);
    vi.stubGlobal('fetch', srv.fetch);
    vi.stubEnv('VITE_MAIKE_API_URL', 'https://backend.exemplo.invalido');
    let online = false;
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
    const m = await carregar();
    await m.pronto.armazenamentoPronto();
    (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.sintetico', { lembrar: true });
    (await import('@/lib/offline/offlineTenant')).setOfflineTenant('cli_1');
    const motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
    const fila = m.fila.criarFilaSQLite();
    motor.configurarMotorDeSincronizacao({ porta: fila, online: () => online });
    (await import('@/apis/tarefas/tarefaAcoesNativePort')).registrarEnviosDaTarefa();
    motor.definirSessaoDaFila({ cliente_id: 'cli_1', usuario_id: 'usr_1' });
    const api = await import('@/apis/tarefas');

    // sem internet: a foto vai para a fila como ARQUIVO
    const foto = new BlobDoNode([new Uint8Array([1, 2, 3])], { type: 'image/png' });
    const r = await api.comentarTarefa(TAREFA, { texto: 'lado norte', anexos: [{ tipo: 'foto', arquivo: foto, nome: 'f.png' }] });
    expect(r.estado).toBe('aguardando');
    const [linha] = falso.consultar('SELECT payload FROM fila_envio');
    expect(linha.payload).toContain('"__arquivo__"');
    expect(linha.payload).not.toContain('data:');
    expect(arquivos.arquivos.size).toBe(1);
    // a tela mostra o comentário que espera, com o anexo
    const lista = await api.listarComentariosTarefa(TAREFA.id);
    expect(lista[0]).toMatchObject({ _aguardando: true, anexos: [{ tipo: 'foto', tamanho_bytes: 3, mime: 'image/png' }] });

    // item antigo (etapa 1): o data: já no payload
    await fila.gravar({
      id: 'op_antigo', formato: 1, tipo: 'tarefa.comentario', versao: 1, cliente_id: 'cli_1', usuario_id: 'usr_1', empresa_id: 'emp-1',
      payload: { tarefa_id: TAREFA.id, id: 'c-antigo', texto: null, anexos: [{ tipo: 'audio', url: 'data:audio/webm;base64,QUJD', mime: 'audio/webm' }] },
      recursos: [`tarefa:${TAREFA.id}`], referencias: [], rotulo: 'antigo', criado_em: '2026-11-29T10:00:00.000Z', sequencia: 0,
      estado: 'pendente', tentativas: 0, proxima_tentativa_em: 0, ultimo_erro: null,
    });

    online = true;
    await motor.sincronizar();
    const envios = srv.pedidos.filter((p) => p.metodo === 'POST' && p.caminho.endsWith('/comentarios'));
    expect(envios.map((e) => e.corpo.id)).toEqual(['c-antigo', r.comentario.id]);
    expect(envios[0].corpo.anexos[0].url).toBe('data:audio/webm;base64,QUJD');
    expect(envios[1].corpo.anexos[0]).toMatchObject({ tipo: 'foto', url: 'data:image/png;base64,AQID', nome: 'f.png', mime: 'image/png', tamanho_bytes: 3 });
    expect(envios[1].corpo.anexos[0]).not.toHaveProperty('arquivo');

    // confirmado: guarda o resultado; o payload pesado e o arquivo saem
    const enviados = await fila.listar();
    expect(enviados.every((i) => i.estado === 'enviado')).toBe(true);
    expect(JSON.stringify(falso.consultar('SELECT payload FROM fila_envio'))).not.toMatch(/__arquivo__|data:/);
    expect(arquivos.arquivos.size).toBe(0);
    expect(enviados.find((i) => i.id === r.operationId).resultado).toMatchObject({ id: r.comentario.id });
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
});

describe('E1B-08 fotos de tarefa guardadas', () => {
  it('contar e listar não leem o arquivo; tentativa e erro não reescrevem a foto', async () => {
    const m = await carregar();
    await m.pronto.armazenamentoPronto();
    const foto = new File([new Uint8Array([9, 8, 7, 6, 5])], 'f.jpg', { type: 'image/jpeg' });
    foto.arrayBuffer = async () => new Uint8Array([9, 8, 7, 6, 5]).buffer;
    await m.idb.saveTarefaImageOffline('tarefa:t1', foto);
    const fotos = await import('@/services/fotosDeTarefaAguardandoService');
    const escritas = arquivos.chamadas.writeFile;
    expect(await fotos.temFotosDeTarefaGuardadas()).toBe(true);
    const lista = await fotos.listarFotosAguardandoEnvio();
    expect(lista.map((f) => [f.tarefaId, f.tamanho])).toEqual([['t1', 5]]);
    expect(await fotos.fotosAguardandoDaTarefa('t1')).toBe(1);
    expect(arquivos.chamadas.readFile).toBe(0);

    // uma falha de envio grava a tentativa: o arquivo continua o mesmo
    const [leve] = await m.idb.getTarefaImagesOfflineSemArquivos('tarefa:t1');
    await m.idb.putTarefaImageOffline({ ...leve, tentativas: 1, ultimo_erro: { mensagem: 'x', em: 't' } });
    expect([arquivos.chamadas.writeFile, arquivos.chamadas.deleteFile, arquivos.chamadas.readFile]).toEqual([escritas, 0, 0]);
    const completa = await m.idb.getTarefaImageOffline(leve._imgId);
    expect(completa.tentativas).toBe(1);
    expect([...new Uint8Array(completa.buffer)]).toEqual([9, 8, 7, 6, 5]);
  });
});

describe('E1B-09 cópias das listas do mapa', () => {
  it('gravar vai para a memória já e para o banco por trás; ler da memória não vai ao banco; apagar cancela', async () => {
    let m = await carregar();
    await m.pronto.armazenamentoPronto();
    falso.trafego.length = 0;
    await m.idb.setEntityCacheItems('mapa_areas', 'emp_1', [{ id: 'a1' }]);
    expect((await m.idb.getEntityCacheItems('mapa_areas', 'emp_1'))).toEqual([{ id: 'a1' }]);
    expect(falso.trafego.filter((t) => /entity_cache|registros/.test(t.sql) || t.metodo === 'executeSet')).toEqual([]);
    await m.idb.esperarCopiasGravadas();
    expect(falso.consultar("SELECT chave FROM registros WHERE loja = 'entity_cache'")).toEqual([{ chave: 'mapa_areas::emp_1' }]);

    // várias da mesma lista antes da vez viram uma; apagar cancela a que ainda não foi
    await m.idb.setEntityCacheItems('mapa_lotes', 'emp_1', [{ id: 'l1' }]);
    await m.idb.setEntityCacheItems('mapa_lotes', 'emp_1', [{ id: 'l2' }]);
    await m.idb.deleteEntityCacheRecord('mapa_lotes', 'emp_1');
    await m.idb.esperarCopiasGravadas();
    expect(falso.consultar("SELECT chave FROM registros WHERE loja = 'entity_cache'")).toEqual([{ chave: 'mapa_areas::emp_1' }]);

    // depois de reabrir: lê do banco uma vez, depois da memória
    m = await reabrirApp();
    await m.pronto.armazenamentoPronto();
    falso.trafego.length = 0;
    expect(await m.idb.getEntityCacheItems('mapa_areas', 'emp_1')).toEqual([{ id: 'a1' }]);
    expect(await m.idb.getEntityCacheItems('mapa_areas', 'emp_1')).toEqual([{ id: 'a1' }]);
    expect(falso.trafego.filter((t) => t.metodo === 'query')).toHaveLength(1);
  });

  it('erro ao ler a cópia é "sem cópia": a leitura do mapa não cai', async () => {
    const m = await carregar();
    await m.pronto.armazenamentoPronto();
    const mapa = await import('@/services/mapaCacheService');
    falso.falharQuando((sql) => sql.startsWith('SELECT dados FROM registros'));
    expect(await mapa.getMapaCachedData('areas', 'emp_1')).toEqual([]);
    expect(avisos).toHaveBeenCalled();
  });
});

describe('E1B-10 fila do banco', () => {
  it('banco que não abre depois da cópia: tenta na abertura e, depois, cada chamada falha na hora (sem tentar de novo)', async () => {
    localStorage.setItem('maike_armazenamento_sqlite', '2026-11-20T10:00:00Z');
    let tentativas = 0;
    const m = await carregar();
    m.banco.definirSQLiteDeTeste({
      sqlite: {
        ...falso.sqlite,
        checkConnectionsConsistency: async () => ({ result: false }),
        createConnection: async () => {
          tentativas += 1;
          throw new Error('sem banco');
        },
      },
      arquivos,
    });
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const lado = m.pronto.armazenamentoPronto();
    await vi.runAllTimersAsync();
    expect(await lado).toBe('sqlite');
    vi.useRealTimers();
    expect(tentativas).toBe(4);
    for (let i = 0; i < 5; i += 1) await expect(m.loja.ler('pesagens_offline_db', 'pending_tarefas', 1)).rejects.toThrow(/sem banco/);
    await expect(m.fila.criarFilaDoAparelho().listarResumo()).rejects.toThrow(/sem banco/);
    expect(tentativas).toBe(4);
  });

  it('trabalho que passa do tempo deixa aviso no console (e segue)', async () => {
    const m = await carregar();
    await m.banco.abrirBanco();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let soltar;
    const lento = m.banco.naFilaDoBanco(() => new Promise((r) => { soltar = r; }), { nome: 'teste lento' });
    await vi.advanceTimersByTimeAsync(m.banco.TEMPO_DE_AVISO_MS + 10);
    expect(avisos.mock.calls.some((c) => /teste lento.*passou de/.test(String(c[0])))).toBe(true);
    soltar('ok');
    expect(await lento).toBe('ok');
  });
});

/** Grava direto num banco do IndexedDB (como uma versão anterior do app deixou). */
const gravarNoIndexedDB = (nome, versao, criar, lojas) =>
  new Promise((resolve, reject) => {
    const pedido = indexedDB.open(nome, versao);
    pedido.onupgradeneeded = () => criar(pedido.result);
    pedido.onerror = () => reject(pedido.error);
    pedido.onsuccess = () => {
      const db = pedido.result;
      const tx = db.transaction(Object.keys(lojas), 'readwrite');
      for (const [loja, itens] of Object.entries(lojas)) for (const item of itens) tx.objectStore(loja).put(item);
      tx.oncomplete = () => {
        db.close();
        resolve(undefined);
      };
      tx.onerror = () => reject(tx.error);
    };
  });

describe('E1B-11 migração do IndexedDB', () => {
  it('filas primeiro, cópias depois, respostas por último, em fatias; depois, a cerca barra o pacote antigo', async () => {
    await gravarNoIndexedDB('maike_respostas_offline', 1, (db) => {
      const l = db.createObjectStore('respostas', { keyPath: 'chave' });
      l.createIndex('tenant', 'tenant');
      l.createIndex('em', 'em');
    }, { respostas: [{ chave: 'cli_1|/lotes', tenant: 'cli_1', caminho: '/lotes', corpo: [{ id: 'l1' }], em: 5, marca: 'm' }] });
    await gravarNoIndexedDB('pesagens_offline_db', 6, (db) => {
      db.createObjectStore('entity_cache', { keyPath: 'cache_key' });
      db.createObjectStore('entity_queue', { keyPath: 'id', autoIncrement: true });
    }, {
      entity_cache: Array.from({ length: 30 }, (_, i) => ({ cache_key: `mapa_areas::e${i}`, items: Array.from({ length: 50 }, (__, j) => ({ id: j, nome: 'x'.repeat(2000) })) })),
      entity_queue: Array.from({ length: 150 }, (_, i) => ({ id: i + 1, entity_name: 'Lote', operation: 'create' })),
    });
    await gravarNoIndexedDB('maike_fila_envio', 1, (db) => db.createObjectStore('itens', { keyPath: 'id' }), {
      itens: [{ id: 'op_1', cliente_id: 'cli_1', estado: 'pendente', tipo: 'cocho.leitura', sequencia: 1, payload: { escore: 2 } }],
    });

    const m = await carregar();
    expect(await m.pronto.armazenamentoPronto()).toBe('sqlite');
    const primeira = (padrao) => falso.comandos.findIndex((c) => padrao.test(c));
    // (sem o passo do esquema que passa as respostas da etapa 1 dentro do banco: aqui não havia nada a passar)
    const insercoes = falso.trafego.filter((t) => /^INSERT (OR REPLACE )?INTO (fila_envio|registros|respostas)/.test(t.sql) && !t.sql.includes('SELECT'));
    const ordem = insercoes.map((t) => (t.sql.includes('fila_envio') ? 'fila' : t.sql.includes('respostas') ? 'respostas' : 'registros'));
    expect(ordem[0]).toBe('fila');
    expect(ordem[ordem.length - 1]).toBe('respostas');
    expect(primeira(/^INSERT OR REPLACE INTO fila_envio/)).toBeLessThan(primeira(/^INSERT OR REPLACE INTO registros/));
    // a fila antiga (só existe no aparelho) antes das cópias das listas
    const lojas = falso.trafego.filter((t) => t.sql.startsWith('INSERT OR REPLACE INTO registros')).map((t) => t.valores[1]);
    expect(lojas.length).toBe(180);
    expect(lojas.lastIndexOf('entity_queue')).toBeLessThan(lojas.indexOf('entity_cache'));
    // fatias: uma transação não leva a loja inteira de cópias (~3 MB)
    expect(falso.comandos.filter((c) => c === 'BEGIN').length).toBeGreaterThan(3);
    expect(await m.idb.getEntityCacheItems('mapa_areas', 'e29')).toHaveLength(50);
    expect((await m.idb.getEntitySyncQueue()).length).toBe(150);
    expect(await m.respostas.lerResposta('cli_1', '/lotes')).toMatchObject({ corpo: [{ id: 'l1' }], marca: 'm' });

    // cerca: o pacote de antes pede a versão 6 e não abre; os dados continuam lá (cópia de segurança)
    const erro = await new Promise((resolve) => {
      const pedido = indexedDB.open('pesagens_offline_db', 6);
      pedido.onsuccess = () => {
        pedido.result.close();
        resolve(null);
      };
      pedido.onerror = (e) => {
        e.preventDefault();
        resolve(pedido.error?.name);
      };
    });
    expect(erro).toBe('VersionError');
    const nomes = await new Promise((resolve) => {
      const pedido = indexedDB.open('maike_fila_envio');
      pedido.onsuccess = () => {
        resolve([pedido.result.version, Array.from(pedido.result.objectStoreNames)]);
        pedido.result.close();
      };
    });
    expect(nomes).toEqual([m.migracao.VERSAO_DA_CERCA, ['itens']]);
    expect(localStorage.getItem(m.pronto.MARCA_DA_CERCA)).toBeTruthy();
  });
});

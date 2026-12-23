/**
 * SQLite no app — etapa 1b: o armazenamento certo e leve (os "ruídos" do TESTE 42).
 *
 * SQLite falso em cima do sql.js, com a "ponte" medida (cada ida e volta, em bytes de JSON) e o plugin de arquivos
 * contando leituras e escritas (tests/smoke/helpers/sqliteFalsoEtapa1.js); IndexedDB de teste (fake-indexeddb).
 *
 *  E1B-01 serialização síncrona: o mesmo formato de antes (lê o que o TESTE 42 já gravou) e um `await` por ARQUIVO
 *  E1B-02 passagem do banco v1 com os dados do TESTE 42: a fila passa, as cópias saem, nenhum arquivo é reescrito
 *  E1B-03 item que falha no meio da passagem fica intacto e passa na abertura seguinte
 *  (E1B-04/05, respostas no SQLite, saíram na etapa 1c: as respostas voltaram para o IndexedDB)
 *  E1B-06 fila: o resumo não traz o payload; ler "sem arquivos" não lê arquivo; regravar mantém o arquivo
 *  E1B-07 anexo de comentário: na fila como arquivo, no envio como `data:`; confirmado, o arquivo sai; item antigo
 *         com `data:` no payload ainda vai
 *  E1B-08 fotos de tarefa: contar e listar não leem arquivo; tentativa/erro não reescreve a foto
 *  E1B-09 cópias das listas do mapa no IndexedDB (sem ponte); erro ao ler a cópia = sem cópia
 *  E1B-10 banco que não abre depois da cópia: tenta na abertura e falha na hora depois; aviso de trabalho demorado
 *  E1B-11 migração do IndexedDB: filas primeiro, em fatias, cópias ficam; cerca na fila do motor; filas antigas esvaziadas
 */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { Blob as BlobDoNode } from 'node:buffer';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { carregarSqlJs, criarSQLiteFalso, criarArquivosFalsos, montarBancoAntigo } from './helpers/sqliteFalsoEtapa1.js';

const SQL = await carregarSqlJs();

/** @type {ReturnType<typeof criarSQLiteFalso>} */
let falso;
/** @type {ReturnType<typeof criarArquivosFalsos>} */
let arquivos;
let avisos;

/** Módulos frescos no lado SQLite (ou IndexedDB com `sqlite = false`). */
/**
 * Os passos que a abertura deixa rodando por trás (cerca e limpeza no IndexedDB) têm de acabar antes do teste seguinte:
 * senão a marca de um teste cai no `localStorage` do próximo.
 * @type {Array<{ passosDeFundoDoArmazenamento: () => Promise<void> }>}
 */
const abertos = [];
const lembrar = (pronto) => {
  abertos.push(pronto);
  return pronto;
};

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
    pronto: lembrar(await import('@/lib/armazenamento/armazenamentoPronto')),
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

afterEach(async () => {
  await Promise.all(abertos.splice(0).map((p) => p.passosDeFundoDoArmazenamento()));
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
const montarBancoDaEtapa1 = (dados) => montarBancoAntigo(falso, arquivos, { versao: 1, ...dados });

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

describe('E1B-02/03 passagem do banco v1 (TESTE 42) para o desenho de hoje', () => {
  it('E1B-02 a fila passa para a tabela própria, com as mesmas chaves e campos; as cópias saem do SQLite; nenhum arquivo é reescrito; uma vez só', async () => {
    await montarBancoDaEtapa1(DADOS_DO_TESTE_42);
    const m = await carregar();
    expect(await m.pronto.armazenamentoPronto()).toBe('sqlite');
    expect(await m.banco.versaoDoEsquema()).toBe(3);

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
    // as colunas que o motor filtra e ordena
    expect(falso.consultar('SELECT id, cliente_id, tipo, estado, sequencia, recursos FROM fila_envio ORDER BY id')).toEqual([
      { id: 'op_1', cliente_id: 'cli_1', tipo: 'tarefa.comentario', estado: 'pendente', sequencia: 1, recursos: '["tarefa:t1"]' },
      { id: 'op_2', cliente_id: 'cli_1', tipo: 'tarefa.acao', estado: 'atencao', sequencia: 2, recursos: '["tarefa:t1"]' },
      { id: 'op_3', cliente_id: 'cli_1', tipo: 'cocho.leitura', estado: 'enviado', sequencia: 3, recursos: '[]' },
    ]);

    // respostas (cópias re-baixáveis): saíram do SQLite; moram no IndexedDB
    expect(falso.consultar('SELECT COUNT(*) AS n FROM respostas')[0].n).toBe(0);
    expect(await m.respostas.lerResposta('cli_1', '/lotes')).toBeUndefined();

    // a tabela antiga ficou só com o resto (cadastros), intocado
    expect(falso.consultar('SELECT banco, loja, chave FROM registros')).toEqual([{ banco: 'pesagens_offline_db', loja: 'pending_tarefas', chave: '1' }]);
    expect((await m.idb.getPendingTarefas()).map((t) => t.titulo)).toEqual(['CERCA']);

    // abrir de novo não refaz nada
    const m2 = await reabrirApp();
    expect(await m2.pronto.armazenamentoPronto()).toBe('sqlite');
    expect(falso.consultar('SELECT versao FROM esquema_versao ORDER BY versao').map((l) => l.versao)).toEqual([1, 2, 3]);
    expect((await m2.fila.criarFilaSQLite().listar()).map((i) => i.id)).toEqual(['op_1', 'op_2', 'op_3']);
  });

  it('E1B-02b SQLite sem as funções JSON: a fila passa pelo app, item por item, com o mesmo resultado', async () => {
    await montarBancoDaEtapa1(DADOS_DO_TESTE_42);
    const m = await carregar();
    falso.falharQuando((sql) => sql.startsWith('SELECT json_extract('));
    expect(await m.pronto.armazenamentoPronto()).toBe('sqlite');
    expect(falso.comandos.some((c) => c.includes('json_remove'))).toBe(false);
    const itens = await m.fila.criarFilaSQLite().listar();
    expect(itens.map((i) => i.id)).toEqual(['op_1', 'op_2', 'op_3']);
    expect(itens[1].ultimo_erro).toEqual({ codigo: 'X', mensagem: 'recusado', em: 't' });
    expect(await bytesDe(itens[1].payload.foto)).toEqual([1, 2, 3]);
    expect(falso.consultar('SELECT COUNT(*) AS n FROM registros')[0].n).toBe(1);
  });

  it('E1B-03 item que falha no meio fica intacto na tabela antiga (sem derrubar a abertura) e passa na abertura seguinte', async () => {
    await montarBancoDaEtapa1(DADOS_DO_TESTE_42);
    const m = await carregar();
    // falha ao tirar da tabela antiga o 2º item (depois de já ter entrado na nova): a transação do item desfaz
    falso.falharQuando((sql, valores) => sql.startsWith('DELETE FROM registros WHERE banco = ? AND loja = ? AND chave = ?') && valores[2] === 'op_2');
    expect(await m.pronto.armazenamentoPronto()).toBe('sqlite');
    expect(falso.consultar('SELECT id FROM fila_envio ORDER BY id').map((l) => l.id)).toEqual(['op_1', 'op_3']);
    expect(falso.consultar("SELECT chave FROM registros WHERE banco = 'maike_fila_envio'").map((l) => l.chave)).toEqual(['op_2']);
    expect(avisos.mock.calls.some((c) => /ficou na tabela antiga/.test(String(c[0])))).toBe(true);

    const m2 = await reabrirApp();
    expect(await m2.pronto.armazenamentoPronto()).toBe('sqlite');
    expect((await m2.fila.criarFilaSQLite().listar()).map((i) => i.id)).toEqual(['op_1', 'op_2', 'op_3']);
    expect(falso.consultar("SELECT COUNT(*) AS n FROM registros WHERE banco = 'maike_fila_envio'")[0].n).toBe(0);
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
    await m.idb.saveTarefaImageOffline('tarefa:t1', foto, null); // a conta da sessão deste teste (nenhuma)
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

describe('E1B-09 cópias das listas do mapa (etapa 1c: no IndexedDB, também no app)', () => {
  it('gravar e ler a cópia de uma lista no app não passa pela ponte do SQLite', async () => {
    const m = await carregar();
    await m.pronto.armazenamentoPronto();
    falso.trafego.length = 0;
    await m.idb.setEntityCacheItems('mapa_areas', 'emp_1', [{ id: 'a1' }]);
    expect(await m.idb.getEntityCacheItems('mapa_areas', 'emp_1')).toEqual([{ id: 'a1' }]);
    await m.idb.deleteEntityCacheRecord('mapa_areas', 'emp_1');
    expect(await m.idb.getEntityCacheItems('mapa_areas', 'emp_1')).toEqual([]);
    expect(falso.trafego).toEqual([]);
    expect(falso.consultar("SELECT COUNT(*) AS n FROM registros WHERE loja = 'entity_cache'")[0].n).toBe(0);
  });

  it('erro ao ler a cópia é "sem cópia": a leitura do mapa não cai', async () => {
    const erros = vi.spyOn(console, 'error').mockImplementation(() => {});
    globalThis.indexedDB = /** @type {any} */ ({
      open: () => {
        throw new Error('IndexedDB indisponível');
      },
    });
    await carregar();
    const mapa = await import('@/services/mapaCacheService');
    expect(await mapa.getMapaCachedData('areas', 'emp_1')).toEqual([]);
    expect(avisos).toHaveBeenCalled();
    erros.mockRestore();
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
    // as esperas entre as tentativas (300 ms, 1 s, 3 s), bem antes do tempo de trava
    for (let i = 0; i < 5; i += 1) await vi.advanceTimersByTimeAsync(1000);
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
  it('filas primeiro, em fatias; as cópias ficam no IndexedDB; a fila do motor ganha a cerca e as filas do banco principal são esvaziadas', async () => {
    await gravarNoIndexedDB('maike_respostas_offline', 1, (db) => {
      const l = db.createObjectStore('respostas', { keyPath: 'chave' });
      l.createIndex('tenant', 'tenant');
      l.createIndex('em', 'em');
    }, { respostas: [{ chave: 'cli_1|/lotes', tenant: 'cli_1', caminho: '/lotes', corpo: [{ id: 'l1' }], em: 5, marca: 'm' }] });
    // o banco principal como a versão 6 do app cria (todas as lojas, com os índices)
    const { DEFINICOES_DAS_LOJAS } = await import('@/lib/armazenamento/definicoesDasLojas');
    await gravarNoIndexedDB('pesagens_offline_db', 6, (db) => {
      for (const [loja, d] of Object.entries(DEFINICOES_DAS_LOJAS.pesagens_offline_db)) {
        const store = db.createObjectStore(loja, { keyPath: d.keyPath, autoIncrement: d.autoIncrement });
        for (const [indice, campo] of Object.entries(d.indices)) store.createIndex(indice, campo);
      }
    }, {
      entity_cache: Array.from({ length: 30 }, (_, i) => ({ cache_key: `mapa_areas::e${i}`, entity_name: 'mapa_areas', items: Array.from({ length: 50 }, (__, j) => ({ id: j, nome: 'x'.repeat(2000) })) })),
      entity_queue: Array.from({ length: 150 }, (_, i) => ({ id: i + 1, entity_name: 'Lote', operation: 'create', nome: 'y'.repeat(20_000) })),
      pending_lotes: [{ _offlineId: 1, action: 'create' }],
    });
    await gravarNoIndexedDB('maike_fila_envio', 1, (db) => db.createObjectStore('itens', { keyPath: 'id' }), {
      itens: [{ id: 'op_1', cliente_id: 'cli_1', estado: 'pendente', tipo: 'cocho.leitura', sequencia: 1, payload: { escore: 2 } }],
    });

    const m = await carregar();
    expect(await m.pronto.armazenamentoPronto()).toBe('sqlite');
    await m.pronto.passosDeFundoDoArmazenamento();
    const primeira = (padrao) => falso.comandos.findIndex((c) => padrao.test(c));
    // a fila do motor antes de tudo; nenhuma cópia do servidor foi para o SQLite
    expect(primeira(/^INSERT OR REPLACE INTO fila_envio/)).toBeLessThan(primeira(/^INSERT OR REPLACE INTO registros/));
    const lojas = falso.trafego.filter((t) => t.sql.startsWith('INSERT OR REPLACE INTO registros')).map((t) => t.valores[1]);
    expect(lojas).toHaveLength(151);
    expect(lojas).not.toContain('entity_cache');
    expect(falso.trafego.some((t) => /INTO respostas/.test(t.sql))).toBe(false);
    // fatias: uma transação não leva a loja inteira (~3 MB)
    expect(falso.comandos.filter((c) => c === 'BEGIN').length).toBeGreaterThan(3);
    expect((await m.idb.getEntitySyncQueue()).length).toBe(150);
    expect(await m.idb.getEntityCacheItems('mapa_areas', 'e29')).toHaveLength(50);
    expect(await m.respostas.lerResposta('cli_1', '/lotes')).toMatchObject({ corpo: [{ id: 'l1' }], marca: 'm' });

    // cerca: o pacote de antes pede a versão 1 da fila do motor e não abre; a fila continua lá (cópia de segurança)
    const abrirComo = (nome, versao) =>
      new Promise((resolve) => {
        const pedido = indexedDB.open(nome, versao);
        pedido.onsuccess = () => resolve(pedido.result);
        pedido.onerror = (e) => {
          e.preventDefault();
          resolve(pedido.error?.name);
        };
      });
    expect(await abrirComo('maike_fila_envio', 1)).toBe('VersionError');
    expect(localStorage.getItem(m.pronto.MARCA_DA_CERCA)).toBeTruthy();
    // o banco principal NÃO tem cerca: o pacote de antes o abre na versão dele, vê as filas vazias (não reenvia nada)
    // e as cópias continuam lá
    const principal = /** @type {IDBDatabase} */ (await abrirComo('pesagens_offline_db', 6));
    expect(principal.version).toBe(6);
    const contar = (loja) =>
      new Promise((resolve) => {
        const r = principal.transaction(loja, 'readonly').objectStore(loja).count();
        r.onsuccess = () => resolve(r.result);
      });
    expect([await contar('entity_queue'), await contar('pending_lotes'), await contar('entity_cache')]).toEqual([0, 0, 30]);
    principal.close();
    expect(localStorage.getItem(m.pronto.MARCA_FILAS_ESVAZIADAS)).toBeTruthy();
  });
});

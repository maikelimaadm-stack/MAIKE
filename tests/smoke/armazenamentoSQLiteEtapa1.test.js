/**
 * SQLite no app — etapa 1: loja genérica, arquivos, respostas guardadas, migração e escolha do lado.
 *
 * SQLite falso em cima do sql.js e plugin de arquivos em memória (tests/smoke/helpers/sqliteFalsoEtapa1.js);
 * IndexedDB de teste (fake-indexeddb). Cada teste começa com módulos, IndexedDB e SQLite novos.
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

/** Módulos frescos, com o lado escolhido (true = SQLite falso; false = IndexedDB de teste). */
const carregar = async (sqlite) => {
  const plataforma = await import('@/lib/armazenamento/plataforma');
  plataforma.definirUsaSQLiteDeTeste(sqlite);
  const banco = await import('@/lib/armazenamento/bancoSQLite');
  banco.definirSQLiteDeTeste({ sqlite: falso.sqlite, arquivos });
  return {
    plataforma,
    banco,
    idb: await import('@/components/offline/IndexedDBManager'),
    loja: await import('@/lib/armazenamento/lojaGenerica'),
    pronto: await import('@/lib/armazenamento/armazenamentoPronto'),
    migracao: await import('@/lib/armazenamento/migrarDoIndexedDB'),
    fila: await import('@/lib/offline/sincronizacao/filaDeEnvio'),
    respostas: await import('@/lib/offline/respostasOffline'),
    definicoes: await import('@/lib/armazenamento/definicoesDasLojas'),
  };
};

/** "Fecha e abre o app": módulos novos, mesmo SQLite e mesmo IndexedDB. */
const reabrirApp = async (sqlite = true) => {
  vi.resetModules();
  falso.reabrirApp();
  return carregar(sqlite);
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

/** File do jsdom com `arrayBuffer()` (o do jsdom não tem; o do celular tem), como a câmera entrega. */
const arquivoDaCamera = (bytes, nome, tipo) => {
  const f = new File([new Uint8Array(bytes)], nome, { type: tipo });
  f.arrayBuffer = async () => new Uint8Array(bytes).buffer;
  return f;
};

/** Grava direto num banco do IndexedDB (como uma versão anterior do app deixou). */
const gravarNoIndexedDB = (nome, versao, criar, lojas) =>
  new Promise((resolve, reject) => {
    const pedido = indexedDB.open(nome, versao);
    pedido.onupgradeneeded = () => criar(pedido.result);
    pedido.onerror = () => reject(pedido.error);
    pedido.onsuccess = () => {
      const db = pedido.result;
      const nomes = Object.keys(lojas);
      if (!nomes.length) {
        db.close();
        resolve(undefined);
        return;
      }
      const tx = db.transaction(nomes, 'readwrite');
      for (const loja of nomes) for (const item of lojas[loja]) tx.objectStore(loja).put(item);
      tx.oncomplete = () => {
        db.close();
        resolve(undefined);
      };
      tx.onerror = () => reject(tx.error);
    };
  });

/** Lê uma loja inteira direto do IndexedDB. */
const lerDoIndexedDB = (nome, loja) =>
  new Promise((resolve, reject) => {
    const pedido = indexedDB.open(nome);
    pedido.onerror = () => reject(pedido.error);
    pedido.onsuccess = () => {
      const db = pedido.result;
      const r = db.transaction(loja, 'readonly').objectStore(loja).getAll();
      r.onsuccess = () => {
        db.close();
        resolve(r.result);
      };
    };
  });

let avisos;

/** As lojas que existem em cada banco do IndexedDB (só os bancos com alguma loja). */
const lojasNoIndexedDB = async () => {
  const resultado = {};
  for (const { name } of await indexedDB.databases()) {
    const lojas = await new Promise((resolve, reject) => {
      const pedido = indexedDB.open(name);
      pedido.onerror = () => reject(pedido.error);
      pedido.onsuccess = () => {
        const nomes = Array.from(pedido.result.objectStoreNames);
        pedido.result.close();
        resolve(nomes);
      };
    });
    if (lojas.length) resultado[name] = lojas;
  }
  return resultado;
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
});

/** Roda o mesmo roteiro nos dois lados e devolve o que cada um respondeu. */
const nosDoisLados = async (roteiro) => {
  const lados = {};
  for (const sqlite of [false, true]) {
    vi.resetModules();
    globalThis.indexedDB = new IDBFactory();
    falso = criarSQLiteFalso(SQL);
    arquivos = criarArquivosFalsos();
    const m = await carregar(sqlite);
    lados[sqlite ? 'sqlite' : 'indexeddb'] = await roteiro(m);
  }
  return lados;
};

const capturar = async (promessa) => {
  try {
    return { ok: await promessa };
  } catch (erro) {
    return { erro: /** @type {Error} */ (erro).name };
  }
};

describe('SQLite etapa 1 — loja genérica igual ao IndexedDB', () => {
  it('SQ-01 chaves texto e numéricas, autoincremento, getByIndex, add duplicado, delete, clear: mesmo resultado', async () => {
    const { indexeddb, sqlite } = await nosDoisLados(async ({ idb }) => {
      const S = idb.STORES_NAMES;
      const r = {};
      r.add1 = await idb.addItem(S.PENDING_TAREFAS, { empresa_id: 'emp_1', titulo: 'A', _action: 'create' });
      r.add2 = await idb.addItem(S.PENDING_TAREFAS, { empresa_id: 'emp_2', titulo: 'B', _action: 'update' });
      r.put10 = await idb.putItem(S.PENDING_TAREFAS, { _offlineId: 10, empresa_id: 'emp_1', titulo: 'C' });
      r.depoisDo10 = await idb.addItem(S.PENDING_TAREFAS, { empresa_id: 'emp_1', titulo: 'D' });
      r.duplicado = await capturar(idb.addItem(S.PENDING_TAREFAS, { _offlineId: 1, titulo: 'X' }));
      r.texto = await idb.putItem(S.ENTITY_CACHE, { cache_key: 'Lote::emp_1', entity_name: 'Lote', empresa_id: 'emp_1', items: [{ id: 'l1' }] });
      await idb.putItem(S.ENTITY_CACHE, { cache_key: 'Area::emp_1', entity_name: 'Area', empresa_id: 'emp_1', items: [] });
      r.dupTexto = await capturar(idb.addItem(S.ENTITY_CACHE, { cache_key: 'Lote::emp_1', entity_name: 'Lote' }));
      r.get1 = await idb.getItem(S.PENDING_TAREFAS, 1);
      r.getTextoUm = await idb.getItem(S.PENDING_TAREFAS, '1');
      r.getNada = await idb.getItem(S.PENDING_TAREFAS, 999);
      r.todos = await idb.getAllItems(S.PENDING_TAREFAS);
      r.cache = await idb.getAllItems(S.ENTITY_CACHE);
      r.porIndice = await idb.getItemsByIndex(S.PENDING_TAREFAS, 'empresa_id', 'emp_1');
      r.porIndiceNada = await idb.getItemsByIndex(S.PENDING_TAREFAS, 'empresa_id', 'emp_9');
      await idb.deleteItem(S.PENDING_TAREFAS, 2);
      await idb.deleteItem(S.PENDING_TAREFAS, 777);
      r.depoisDeApagar = (await idb.getAllItems(S.PENDING_TAREFAS)).map((t) => t._offlineId);
      await idb.clearStore(S.PENDING_TAREFAS);
      r.limpo = await idb.getAllItems(S.PENDING_TAREFAS);
      r.depoisDeLimpar = await idb.addItem(S.PENDING_TAREFAS, { titulo: 'E' });
      r.semChave = await capturar(idb.putItem(S.ENTITY_CACHE, { entity_name: 'sem chave' }));
      r.lojaQueNaoExiste = await capturar(idb.getAllItems('nao_existe'));
      // funções específicas por cima das genéricas
      r.tarefaId = await idb.saveTarefaOffline('create', { empresa_id: 'emp_1', titulo: 'F' });
      r.fila = await idb.queueEntitySyncOperation({ entity_name: 'Lote', operation: 'create', created_at: '2026-11-30T10:00:00Z' });
      r.atualizada = await idb.updateEntitySyncQueueItem(r.fila, { status: 'erro' });
      r.filaToda = await idb.getEntitySyncQueue();
      r.contagens = await idb.getPendingCounts();
      return JSON.parse(JSON.stringify(r, (k, v) => (v === undefined ? '«undefined»' : v)));
    });
    expect(sqlite).toEqual(indexeddb);
    expect(indexeddb.add1).toBe(1);
    expect(indexeddb.depoisDo10).toBe(11);
    expect(indexeddb.duplicado).toEqual({ erro: 'ConstraintError' });
    expect(indexeddb.getTextoUm).toBe('«undefined»');
    expect(indexeddb.depoisDeLimpar).toBe(12);
    expect(indexeddb.semChave).toEqual({ erro: 'DataError' });
    expect(indexeddb.lojaQueNaoExiste).toEqual({ erro: 'NotFoundError' });
  });

  it('SQ-02 bulkPut grava tudo; com falha no meio não grava nada (tudo ou nada)', async () => {
    const { indexeddb, sqlite } = await nosDoisLados(async ({ idb }) => {
      const S = idb.STORES_NAMES;
      const itens = [1, 2, 3].map((n) => ({ id: `p${n}`, empresa_id: 'emp_1', peso: n * 100 }));
      const r = await idb.bulkPut(S.PESAGENS, itens);
      return { r, lidos: await idb.getCachedPesagens('emp_1'), vazio: await idb.bulkPut(S.PESAGENS, []) };
    });
    expect(sqlite).toEqual(indexeddb);
    expect(sqlite.lidos).toHaveLength(3);

    // falha do banco no 3º registro: nada fica gravado e nenhum arquivo sobra
    vi.resetModules();
    falso = criarSQLiteFalso(SQL);
    arquivos = criarArquivosFalsos();
    const { idb } = await carregar(true);
    const S = idb.STORES_NAMES;
    await idb.putItem(S.PESAGENS, { id: 'antes', empresa_id: 'emp_1' });
    falso.falharQuando((sql, valores) => sql.startsWith('INSERT OR REPLACE INTO registros') && valores[2] === 'p3');
    const r = await idb.bulkPut(S.PESAGENS, [
      { id: 'p1', empresa_id: 'emp_1', foto: new Blob([new Uint8Array([1])]) },
      { id: 'p2', empresa_id: 'emp_1' },
      { id: 'p3', empresa_id: 'emp_1' },
    ]);
    expect(r.success).toBe(false);
    expect((await idb.getAllItems(S.PESAGENS)).map((p) => p.id)).toEqual(['antes']);
    expect(arquivos.arquivos.size).toBe(0);
    // chave inválida recusa antes de gravar qualquer um
    await expect(idb.bulkPut(S.PESAGENS, [{ id: 'ok' }, { sem: 'id' }])).rejects.toMatchObject({ name: 'DataError' });
    expect((await idb.getAllItems(S.PESAGENS)).map((p) => p.id)).toEqual(['antes']);
  });

  it('SQ-03 as lojas do SQLite são as mesmas que o IndexedDB cria (nome, chave, autoincremento, índices)', async () => {
    const { idb, definicoes } = await carregar(false);
    const db = await idb.initDB();
    const fila = await import('@/lib/offline/sincronizacao/filaDeEnvio');
    await fila.criarFilaIndexedDB().listar();
    const respostas = await import('@/lib/offline/respostasOffline');
    await respostas.lerResposta('cli_1', '/x');
    const abrir = (nome) =>
      new Promise((resolve) => {
        const p = indexedDB.open(nome);
        p.onsuccess = () => resolve(p.result);
      });
    const bancos = { pesagens_offline_db: db, maike_fila_envio: await abrir('maike_fila_envio'), maike_respostas_offline: await abrir('maike_respostas_offline') };
    for (const [nome, banco] of Object.entries(bancos)) {
      const reais = {};
      const tx = banco.transaction(Array.from(banco.objectStoreNames), 'readonly');
      for (const loja of Array.from(banco.objectStoreNames)) {
        const store = tx.objectStore(loja);
        reais[loja] = {
          keyPath: store.keyPath,
          autoIncrement: store.autoIncrement,
          indices: Object.fromEntries(Array.from(store.indexNames).map((i) => [i, store.index(i).keyPath])),
        };
      }
      expect(definicoes.DEFINICOES_DAS_LOJAS[nome]).toEqual(reais);
    }
  });
});

describe('SQLite etapa 1 — fotos e áudios viram arquivo', () => {
  it('SQ-04 Blob/File/ArrayBuffer: grava, lê igual (bytes, tipo, nome) e o arquivo some ao apagar, limpar e regravar', async () => {
    const { idb, banco } = await carregar(true);
    const S = idb.STORES_NAMES;
    const foto = new File([new Uint8Array([255, 216, 255, 1, 2, 3])], 'cerca.jpg', { type: 'image/jpeg', lastModified: 1700000000000 });
    const audio = new Blob([new Uint8Array([26, 69, 223, 163])], { type: 'audio/webm' });

    // foto da tarefa (como o app grava hoje: ArrayBuffer) + Blob e File dentro do registro
    const idImg = await idb.saveTarefaImageOffline(7, arquivoDaCamera([255, 216, 255, 1, 2, 3], 'cerca.jpg', 'image/jpeg'));
    const lidas = await idb.getTarefaImagesOffline(7);
    expect(lidas).toHaveLength(1);
    expect(lidas[0]).toMatchObject({ _imgId: idImg, tarefa_offline_id: 7, name: 'cerca.jpg', type: 'image/jpeg' });
    expect(Object.prototype.toString.call(lidas[0].buffer)).toBe('[object ArrayBuffer]');
    expect([...new Uint8Array(lidas[0].buffer)]).toEqual([255, 216, 255, 1, 2, 3]);

    const chave = await idb.addItem(S.PENDING_TAREFAS, { empresa_id: 'e', foto, audio, quando: new Date('2026-11-30T12:00:00Z'), lista: [1, undefined, 3] });
    const registro = await idb.getItem(S.PENDING_TAREFAS, chave);
    expect(registro.foto).toBeInstanceOf(File);
    expect(registro.foto.name).toBe('cerca.jpg');
    expect(registro.foto.type).toBe('image/jpeg');
    expect(registro.foto.lastModified).toBe(1700000000000);
    expect(await bytesDe(registro.foto)).toEqual([255, 216, 255, 1, 2, 3]);
    expect(registro.audio).toBeInstanceOf(Blob);
    expect(registro.audio).not.toBeInstanceOf(File);
    expect(registro.audio.type).toBe('audio/webm');
    expect(await bytesDe(registro.audio)).toEqual([26, 69, 223, 163]);
    expect(registro.quando).toBeInstanceOf(Date);
    expect(registro.quando.toISOString()).toBe('2026-11-30T12:00:00.000Z');
    expect(registro.lista).toEqual([1, undefined, 3]);
    expect(registro.lista).toHaveLength(3);
    expect(arquivos.arquivos.size).toBe(3);

    // no banco fica só o caminho
    const linha = falso.consultar("SELECT dados FROM registros WHERE loja = 'pending_tarefas'")[0];
    expect(JSON.parse(linha.dados).foto).toMatchObject({ __arquivo__: expect.stringMatching(/^maike-arquivos\//), tipo: 'image/jpeg', nome: 'cerca.jpg', tamanho: 6 });
    expect(linha.dados).not.toContain('255,216');

    // regravar troca o arquivo sem deixar lixo
    await idb.putItem(S.PENDING_TAREFAS, { ...registro, foto: new Blob([new Uint8Array([9])], { type: 'image/png' }), audio: null });
    expect(arquivos.arquivos.size).toBe(2);
    expect(await bytesDe((await idb.getItem(S.PENDING_TAREFAS, chave)).foto)).toEqual([9]);

    // apagar o registro apaga o arquivo
    await idb.deleteItem(S.PENDING_TAREFAS, chave);
    expect(arquivos.arquivos.size).toBe(1);
    // limpar a loja apaga os arquivos dela
    await idb.clearStore(S.PENDING_TAREFA_IMAGES);
    expect(arquivos.arquivos.size).toBe(0);
    expect(falso.consultar('SELECT COUNT(*) AS n FROM arquivos')[0].n).toBe(0);

    // arquivo solto (gravação interrompida) sai na limpeza; o que um registro usa fica
    await idb.saveTarefaImageOffline(8, arquivoDaCamera([5], 'x.jpg', 'image/jpeg'));
    arquivos.arquivos.set('maike-arquivos/solto', 'AA==');
    const loja = await import('@/lib/armazenamento/lojaGenerica');
    expect(await loja.limparArquivosSoltos()).toBe(1);
    expect(arquivos.arquivos.size).toBe(1);
    expect(await idb.getTarefaImagesOffline(8)).toHaveLength(1);
    expect(banco.pragmasAplicados().wal).toBeTruthy();
  });
});

describe('SQLite etapa 1 — respostas guardadas', () => {
  it('SQ-05 gravar, ler, listar, a mais nova vence, esquecer uma e esquecer o cliente', async () => {
    const { respostas } = await carregar(true);
    await respostas.guardarResposta('cli_1', '/lotes', [{ id: 'l1' }], { marca: 'm1', formato: 2, pedido_em: 100 });
    await respostas.guardarResposta('cli_1', '/areas', [{ id: 'a1' }]);
    await respostas.guardarResposta('cli_2', '/lotes', [{ id: 'outro' }]);
    // resposta de pedido mais ANTIGO que chega depois não sobrescreve
    await respostas.guardarResposta('cli_1', '/lotes', [{ id: 'velho' }], { pedido_em: 50 });
    const lida = await respostas.lerResposta('cli_1', '/lotes');
    expect(lida).toMatchObject({ corpo: [{ id: 'l1' }], marca: 'm1', formato: 2, pedido_em: 100 });
    expect(await respostas.lerResposta('cli_1', '/nada')).toBeUndefined();
    expect((await respostas.listarCaminhosGuardados('cli_1')).sort()).toEqual(['/areas', '/lotes']);
    await respostas.esquecerResposta('cli_1', '/areas');
    expect(await respostas.listarCaminhosGuardados('cli_1')).toEqual(['/lotes']);
    await respostas.esquecerRespostasDoTenant('cli_1');
    expect(await respostas.listarCaminhosGuardados('cli_1')).toEqual([]);
    expect(await respostas.lerResposta('cli_2', '/lotes')).toMatchObject({ corpo: [{ id: 'outro' }] });
    // nada disso foi para o IndexedDB (lá só fica a cerca contra pacote antigo: bancos vazios, na versão da cerca)
    expect(await lojasNoIndexedDB()).toEqual({});
  });

  it('SQ-05b a cópia vai para a memória na hora e para o SQLite por trás; várias do mesmo caminho viram uma', async () => {
    const { respostas } = await carregar(true);
    await respostas.lerResposta('cli_1', '/aquecer');
    // etapa 1b: as respostas têm tabela própria; cada gravação é um comando "grava se vence"
    const gravacoes = () => falso.comandos.filter((c) => c.startsWith('INSERT INTO respostas')).length;
    await respostas.guardarResposta('cli_1', '/areas', [{ id: 'v1' }], { pedido_em: 1 });
    await respostas.guardarResposta('cli_1', '/areas', [{ id: 'v2' }], { pedido_em: 2 });
    await respostas.guardarResposta('cli_1', '/areas', [{ id: 'v3' }], { pedido_em: 3 });
    // a tela já lê a mais nova, sem esperar o SQLite
    expect(await respostas.lerResposta('cli_1', '/areas')).toMatchObject({ corpo: [{ id: 'v3' }] });
    await respostas.esperarGravacoesPorTras();
    // a 1ª já tinha saído para o banco; a 2ª e a 3ª, que esperavam a vez, viraram uma (a mais nova)
    expect(gravacoes()).toBe(2);
    expect(falso.consultar('SELECT COUNT(*) AS n FROM respostas')[0].n).toBe(1);
    // "fecha e abre o app": a memória some, o SQLite tem a mais nova
    const m2 = await reabrirApp(true);
    expect(await m2.respostas.lerResposta('cli_1', '/areas')).toMatchObject({ corpo: [{ id: 'v3' }], pedido_em: 3 });
  });

  it('SQ-05c a leitura das telas passa na frente das gravações por trás (vez alta × vez baixa)', async () => {
    const { banco } = await carregar(true);
    await banco.abrirBanco();
    const ordem = [];
    const baixa = (n) => banco.naFilaDoBanco(async () => { ordem.push(`baixa${n}`); }, { prioridade: 'baixa' });
    const p1 = baixa(1);
    const p2 = baixa(2);
    const p3 = baixa(3);
    const alta = banco.naFilaDoBanco(async () => { ordem.push('alta'); });
    await Promise.all([p1, p2, p3, alta]);
    // a primeira baixa já podia ter começado; a alta passa na frente das que ainda esperavam
    expect(ordem.indexOf('alta')).toBeLessThan(ordem.indexOf('baixa2'));
    expect(ordem.filter((o) => o.startsWith('baixa'))).toEqual(['baixa1', 'baixa2', 'baixa3']);
  });

  it('SQ-06 poda: acima do teto, as mais antigas saem primeiro', async () => {
    const { respostas, pronto } = await carregar(true);
    await pronto.armazenamentoPronto();
    const noSQLite = await import('@/lib/armazenamento/respostasNoSQLite');
    // enche direto (rápido) acima do teto de 3000 e dispara a poda pela 50ª gravação
    const registros = Array.from({ length: 3010 }, (_, i) => ({ chave: `cli_1|/r${i}`, tenant: 'cli_1', caminho: `/r${i}`, corpo: i, em: 1000 + i }));
    await noSQLite.acrescentarRespostas(registros);
    for (let i = 0; i < 50; i += 1) await respostas.guardarResposta('cli_2', `/n${i}`, i);
    // as cópias vão para o SQLite por trás; a poda roda depois delas
    await respostas.esperarGravacoesPorTras();
    expect(await noSQLite.contarRespostasNoSQLite()).toBe(3000);
    expect(await respostas.lerResposta('cli_1', '/r0')).toBeUndefined();
    expect(await respostas.lerResposta('cli_1', '/r59')).toBeUndefined();
    expect(await respostas.lerResposta('cli_1', '/r60')).toMatchObject({ corpo: 60 });
    expect(await respostas.lerResposta('cli_2', '/n49')).toMatchObject({ corpo: 49 });
  });
});

describe('SQLite etapa 1 — fila do motor (porta SQLite)', () => {
  it('SQ-07 mesma porta: listar na ordem das chaves, ler, gravar (substitui), remover', async () => {
    const { indexeddb, sqlite } = await nosDoisLados(async ({ fila, plataforma }) => {
      const p = plataforma.usaSQLite() ? fila.criarFilaSQLite() : fila.criarFilaIndexedDB();
      const item = (id, seq) => ({ id, formato: 1, tipo: 'cocho.leitura', versao: 1, cliente_id: 'cli_1', usuario_id: 'u', empresa_id: null, payload: { escore: seq }, recursos: [], referencias: [], rotulo: 'x', criado_em: '2026-11-30T10:00:00Z', sequencia: seq, estado: 'pendente', tentativas: 0, proxima_tentativa_em: 0, ultimo_erro: null });
      await p.gravar(item('op_c', 1));
      await p.gravar(item('op_a', 2));
      await p.gravar(item('op_b', 3));
      await p.gravar({ ...item('op_a', 2), estado: 'atencao', ultimo_erro: { codigo: 'X', mensagem: 'm', em: 't' } });
      const r = { lista: await p.listar(), lido: await p.ler('op_a'), nada: await p.ler('op_z') };
      await p.remover('op_c');
      await p.remover('op_nao_existe');
      r.depois = (await p.listar()).map((i) => i.id);
      return JSON.parse(JSON.stringify(r, (k, v) => (v === undefined ? '«undefined»' : v)));
    });
    expect(sqlite).toEqual(indexeddb);
    expect(sqlite.lista.map((i) => i.id)).toEqual(['op_a', 'op_b', 'op_c']);
    expect(sqlite.depois).toEqual(['op_a', 'op_b']);
  });

  it('SQ-08 erro de gravação chega a quem gravou (a fila não engole erro)', async () => {
    const { fila } = await carregar(true);
    const p = fila.criarFilaSQLite();
    falso.falharQuando((sql) => sql.startsWith('INSERT OR REPLACE INTO fila_envio'));
    await expect(p.gravar({ id: 'op_1', estado: 'pendente' })).rejects.toThrow(/falha simulada/);
    expect(await p.listar()).toEqual([]);
    await p.gravar({ id: 'op_1', estado: 'pendente' });
    expect((await p.listar()).map((i) => i.id)).toEqual(['op_1']);
  });

  it('SQ-09 o motor usa a porta do SQLite no app com os plugins (e espera a migração)', async () => {
    await gravarNoIndexedDB(
      'maike_fila_envio',
      1,
      (db) => db.createObjectStore('itens', { keyPath: 'id' }).createIndex('cliente_id', 'cliente_id'),
      { itens: [{ id: 'op_antigo', cliente_id: 'cli_1', estado: 'pendente', tipo: 'cocho.leitura', sequencia: 1 }] },
    );
    await carregar(true);
    const motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
    motor.definirSessaoDaFila({ cliente_id: 'cli_1', usuario_id: 'u' });
    const ids = await motor.registrosAguardandoDoTipo('cocho.leitura');
    expect(Array.isArray(ids)).toBe(true);
    // etapa 1b: a fila do motor tem tabela própria
    const linhas = falso.consultar('SELECT id FROM fila_envio');
    expect(linhas.map((l) => l.id)).toEqual(['op_antigo']);
  });
});

describe('SQLite etapa 1 — migração do IndexedDB', () => {
  const montarIndexedDBAntigo = async () => {
    // banco principal: como o app de hoje cria (initDB), com fila antiga, tarefa e foto
    vi.resetModules();
    const plataforma = await import('@/lib/armazenamento/plataforma');
    plataforma.definirUsaSQLiteDeTeste(false);
    const idb = await import('@/components/offline/IndexedDBManager');
    const S = idb.STORES_NAMES;
    await idb.queueEntitySyncOperation({ entity_name: 'Lote', operation: 'create', payload: { nome: 'L1' }, empresa_id: 'emp_1', created_at: '2026-11-29T10:00:00Z' });
    await idb.queueEntitySyncOperation({ entity_name: 'Area', operation: 'update', payload: { nome: 'A1' }, empresa_id: 'emp_1', created_at: '2026-11-29T11:00:00Z' });
    await idb.deleteEntitySyncQueueItem(1);
    const tarefa = await idb.saveTarefaOffline('create', { empresa_id: 'emp_1', titulo: 'CERCA' });
    await idb.saveTarefaImageOffline(tarefa, arquivoDaCamera([1, 2, 3, 4], 'f.jpg', 'image/jpeg'));
    await idb.putItem(S.PENDING_TAREFA_IMAGES, { _imgId: 50, tarefa_offline_id: tarefa, foto: new BlobDoNode([new Uint8Array([7, 7])], { type: 'image/webp' }) });
    await idb.setEntityCacheItems('Lote', 'emp_1', [{ id: 'l1', nome: 'L1' }]);
    (await idb.initDB()).close();
    // fila do motor (com operation_id) e respostas guardadas
    await gravarNoIndexedDB(
      'maike_fila_envio',
      1,
      (db) => db.createObjectStore('itens', { keyPath: 'id' }).createIndex('cliente_id', 'cliente_id'),
      {
        itens: [
          { id: 'op_1', cliente_id: 'cli_1', tipo: 'cocho.leitura', estado: 'pendente', sequencia: 1, payload: { escore: 2 } },
          { id: 'op_2', cliente_id: 'cli_1', tipo: 'cocho.lancamento', estado: 'atencao', sequencia: 2, payload: { operation_id: 'op_2' }, ultimo_erro: { codigo: 'X', mensagem: 'recusado', em: 't' } },
        ],
      },
    );
    await gravarNoIndexedDB(
      'maike_respostas_offline',
      1,
      (db) => {
        const l = db.createObjectStore('respostas', { keyPath: 'chave' });
        l.createIndex('tenant', 'tenant');
        l.createIndex('em', 'em');
      },
      { respostas: [{ chave: 'cli_1|/lotes', tenant: 'cli_1', caminho: '/lotes', corpo: [{ id: 'l1' }], em: 5, marca: 'm' }] },
    );
    return { tarefa };
  };

  it('SQ-10 copia as 3 bases com as mesmas chaves (fila com operation_id, fila antiga, foto, autoincremento); IndexedDB intacto', async () => {
    const { tarefa } = await montarIndexedDBAntigo();
    const antes = {
      fila: await lerDoIndexedDB('maike_fila_envio', 'itens'),
      antiga: await lerDoIndexedDB('pesagens_offline_db', 'entity_queue'),
    };

    const m = await reabrirApp(true);
    expect(await m.pronto.armazenamentoPronto()).toBe('sqlite');

    // fila do motor
    const fila = m.fila.criarFilaSQLite();
    expect(await fila.listar()).toEqual(antes.fila);
    expect((await fila.ler('op_2')).payload.operation_id).toBe('op_2');
    // fila antiga (autoincremento: id 2 sobreviveu; o próximo é 3, não 1)
    expect(await m.idb.getEntitySyncQueue()).toEqual(antes.antiga);
    expect(antes.antiga.map((i) => i.id)).toEqual([2]);
    expect(await m.idb.queueEntitySyncOperation({ entity_name: 'Novo', operation: 'create' })).toBe(3);
    // tarefa + fotos (ArrayBuffer da versão atual e Blob)
    expect((await m.idb.getPendingTarefas('emp_1')).map((t) => t._offlineId)).toEqual([tarefa]);
    const fotos = await m.idb.getTarefaImagesOffline(tarefa);
    expect(fotos.map((f) => f._imgId)).toEqual([1, 50]);
    expect([...new Uint8Array(fotos[0].buffer)]).toEqual([1, 2, 3, 4]);
    expect(fotos[1].foto.type).toBe('image/webp');
    expect(await bytesDe(fotos[1].foto)).toEqual([7, 7]);
    expect(await m.idb.saveTarefaImageOffline(tarefa, arquivoDaCamera([1], 'g.jpg', 'image/jpeg'))).toBe(51);
    // cópia de leitura e respostas
    expect(await m.idb.getEntityCacheItems('Lote', 'emp_1')).toEqual([{ id: 'l1', nome: 'L1' }]);
    expect(await m.respostas.lerResposta('cli_1', '/lotes')).toMatchObject({ corpo: [{ id: 'l1' }], marca: 'm' });

    // marca gravada no fim, com as contagens
    const marca = JSON.parse(/** @type {string} */ (await m.banco.lerMarca('migracao_indexeddb')));
    expect(marca.feita_em).toBeTruthy();
    expect(marca.contagens).toMatchObject({
      'maike_fila_envio/itens': 2,
      'pesagens_offline_db/entity_queue': 1,
      'pesagens_offline_db/pending_tarefa_images': 2,
      'maike_respostas_offline/respostas': 1,
    });

    // IndexedDB continua intacto (cópia de segurança)
    expect(await lerDoIndexedDB('maike_fila_envio', 'itens')).toEqual(antes.fila);
    expect(await lerDoIndexedDB('pesagens_offline_db', 'entity_queue')).toEqual(antes.antiga);
  });

  it('SQ-11 rodar a migração duas vezes não duplica nada (nem arquivo)', async () => {
    await montarIndexedDBAntigo();
    const m = await reabrirApp(true);
    expect(await m.pronto.armazenamentoPronto()).toBe('sqlite');
    const contar = () => falso.consultar('SELECT COUNT(*) AS n FROM registros')[0].n;
    const total = contar();
    const nArquivos = arquivos.arquivos.size;
    await m.migracao.migrarDoIndexedDB();
    await m.migracao.migrarDoIndexedDB();
    expect(contar()).toBe(total);
    expect(arquivos.arquivos.size).toBe(nArquivos);
    expect(falso.consultar('SELECT COUNT(*) AS n FROM arquivos')[0].n).toBe(nArquivos);
    expect((await m.fila.criarFilaSQLite().listar()).map((i) => i.id)).toEqual(['op_1', 'op_2']);
  });

  it('SQ-12 interrompida no meio: não marca, esta abertura segue no IndexedDB, a próxima completa', async () => {
    await montarIndexedDBAntigo();
    vi.resetModules();
    let m = await carregar(true);
    // erro ao gravar a loja de respostas (depois de já ter copiado as outras)
    falso.falharQuando((sql) => sql.startsWith('INSERT INTO respostas'));
    expect(await m.pronto.armazenamentoPronto()).toBe('indexeddb');
    expect(await m.banco.lerMarca('migracao_indexeddb')).toBeNull();
    expect(avisos).toHaveBeenCalled();
    // nesta abertura o app segue no IndexedDB: o que se grava vai para lá e não se perde
    await m.idb.queueEntitySyncOperation({ entity_name: 'FeitoNaFalha', operation: 'create' });
    expect((await lerDoIndexedDB('pesagens_offline_db', 'entity_queue')).map((i) => i.entity_name)).toEqual(['Area', 'FeitoNaFalha']);
    const motorFila = m.fila.criarFilaDoAparelho();
    await motorFila.gravar({ id: 'op_na_falha', cliente_id: 'cli_1', estado: 'pendente' });
    expect((await lerDoIndexedDB('maike_fila_envio', 'itens')).map((i) => i.id)).toEqual(['op_1', 'op_2', 'op_na_falha']);
    // e o item que já saiu do IndexedDB nesta abertura não volta na próxima cópia
    await motorFila.remover('op_1');

    // próxima abertura: completa, com o que foi feito durante a falha
    m = await reabrirApp(true);
    expect(await m.pronto.armazenamentoPronto()).toBe('sqlite');
    expect(await m.banco.lerMarca('migracao_indexeddb')).toBeTruthy();
    expect((await m.fila.criarFilaSQLite().listar()).map((i) => i.id)).toEqual(['op_2', 'op_na_falha']);
    expect((await m.idb.getEntitySyncQueue()).map((i) => i.entity_name)).toEqual(['Area', 'FeitoNaFalha']);
    expect(await m.respostas.lerResposta('cli_1', '/lotes')).toMatchObject({ corpo: [{ id: 'l1' }] });

    // a seguinte não copia de novo (marca feita): o que mudar no SQLite fica
    await m.fila.criarFilaSQLite().remover('op_2');
    m = await reabrirApp(true);
    expect(await m.pronto.armazenamentoPronto()).toBe('sqlite');
    expect((await m.fila.criarFilaSQLite().listar()).map((i) => i.id)).toEqual(['op_na_falha']);
  });

  it('SQ-13 banco do IndexedDB que não existe não é criado; aparelho sem nada migra vazio', async () => {
    const m = await carregar(true);
    expect(await m.pronto.armazenamentoPronto()).toBe('sqlite');
    const marca = JSON.parse(/** @type {string} */ (await m.banco.lerMarca('migracao_indexeddb')));
    expect(marca.contagens).toEqual({});
    // a migração não criou loja nenhuma; os bancos que existem são só a cerca (vazios, na versão da cerca)
    expect(await lojasNoIndexedDB()).toEqual({});
    const dbs = await indexedDB.databases();
    expect(dbs.every((d) => d.version === m.migracao.VERSAO_DA_CERCA)).toBe(true);
  });

  it('SQ-14 SQLite que não abre: segue no IndexedDB, sem perder nada', async () => {
    const m = await carregar(true);
    falso.falharQuando((sql) => sql.startsWith('CREATE TABLE IF NOT EXISTS esquema_versao'));
    expect(await m.pronto.armazenamentoPronto()).toBe('indexeddb');
    await m.idb.saveTarefaOffline('create', { empresa_id: 'e', titulo: 'T' });
    expect((await lerDoIndexedDB('pesagens_offline_db', 'pending_tarefas')).map((t) => t.titulo)).toEqual(['T']);
  });

  it('SQ-14b depois que a cópia valeu, SQLite que não abre NÃO volta para o IndexedDB (cópia velha)', async () => {
    const m = await carregar(true);
    expect(await m.pronto.armazenamentoPronto()).toBe('sqlite');
    expect(localStorage.getItem(m.pronto.MARCA_JA_NO_SQLITE)).toBeTruthy();
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    try {
      const m2 = await reabrirApp(true);
      m2.banco.definirSQLiteDeTeste({ sqlite: { ...falso.sqlite, createConnection: async () => { throw new Error('sem banco'); }, checkConnectionsConsistency: async () => { throw new Error('sem banco'); } }, arquivos });
      const lado = m2.pronto.armazenamentoPronto();
      await vi.runAllTimersAsync();
      expect(await lado).toBe('sqlite');
    } finally {
      vi.useRealTimers();
    }
  });

  it('SQ-15 esquema versionado: aplica uma vez, reabrir não refaz', async () => {
    const m = await carregar(true);
    expect(await m.banco.versaoDoEsquema()).toBe(2);
    const m2 = await reabrirApp(true);
    expect(await m2.banco.versaoDoEsquema()).toBe(2);
    expect(falso.consultar('SELECT versao FROM esquema_versao ORDER BY versao').map((l) => l.versao)).toEqual([1, 2]);
  });
});

describe('SQLite etapa 1 — site, teste e APK antigo continuam no IndexedDB', () => {
  it('SQ-16 usaSQLite() falso: nada vai para o SQLite', async () => {
    const m = await carregar(false);
    expect(m.plataforma.usaSQLite()).toBe(false);
    expect(await m.pronto.armazenamentoPronto()).toBe('indexeddb');
    await m.idb.saveTarefaOffline('create', { empresa_id: 'e', titulo: 'T' });
    await m.respostas.guardarResposta('cli_1', '/x', { a: 1 });
    expect(await m.respostas.lerResposta('cli_1', '/x')).toMatchObject({ corpo: { a: 1 } });
    expect((await lerDoIndexedDB('pesagens_offline_db', 'pending_tarefas')).map((t) => t.titulo)).toEqual(['T']);
    expect(falso.comandos).toEqual([]);
  });

  it('SQ-17 sem forçar: fora do app nativo (jsdom) a detecção diz IndexedDB', async () => {
    const m = await carregar(null);
    expect(m.plataforma.usaSQLite()).toBe(false);
  });
});

/**
 * SQLite no app — etapa 1c: o desenho novo (SQLite só para o que não pode se perder) e a segunda revisão.
 *
 * SQLite falso em cima do sql.js, com a "ponte" medida (cada ida e volta, em bytes de JSON) e o plugin de arquivos
 * contando leituras e escritas (tests/smoke/helpers/sqliteFalsoEtapa1.js); IndexedDB de teste (fake-indexeddb).
 *
 *  E1C-01 celular no v1 (TESTE 42): a fila passa dentro do banco (nenhum payload atravessa a ponte), a linha estragada
 *         fica e não derruba as outras, as cópias saem do SQLite e o banco é compactado
 *  E1C-02 celular no v2 (TESTE 43): a fila fica como está; as respostas e as cópias das listas saem do SQLite
 *  E1C-03 o pacote v1 volta e grava a fila em `registros`: o v3 a recupera na abertura seguinte (sem duplicar)
 *  E1C-04 banco com esquema de um pacote mais novo: o app desiste na hora, sem tentar de novo e sem mudar nada
 *  E1C-05 banco recriado com o localStorage dizendo "já passou": NÃO copia o IndexedDB velho
 *  E1C-06 fila do banco: quem espera para ler desiste; trabalho travado faz o app desistir do banco (ninguém espera
 *         para sempre)
 *  E1C-07 a fila do aparelho não responde: com internet o registro vai direto; sem internet o erro volta
 *  E1C-08 itens antigos com `data:` no payload ficam leves (arquivo), e o envio continua igual
 *  E1C-09 fotos da conclusão esperando envio aparecem na tarefa depois de reabrir; o "Ver detalhes" não mostra caminho
 *  E1C-10 a contagem da fila é feita no banco (COUNT), sem trazer os itens
 *  E1C-11 no app, ler a lista do mapa e as respostas não passa pela ponte do SQLite
 *  E1C-12 runtime: cópia vazia de verdade não puxa as outras fazendas; falha ao guardar a cópia não derruba a lista
 *  E1C-16 ao reabrir, a lista do mapa não espera o banco do aparelho; reaplica só se há algo esperando envio
 *  E1C-13 a tela da fila tenta de novo sozinha depois de uma leitura que falhou, e não mostra a fila de outra conta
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
    idb: await import('@/components/offline/IndexedDBManager'),
    pronto: lembrar(await import('@/lib/armazenamento/armazenamentoPronto')),
    fila: await import('@/lib/offline/sincronizacao/filaDeEnvio'),
    respostas: await import('@/lib/offline/respostasOffline'),
  };
};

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

/** As idas à ponte que levaram ou trouxeram mais que `limite` bytes. */
const pesadas = (limite) => falso.trafego.filter((t) => t.ida + t.volta > limite);

/** O que foi à ponte por causa das cópias do servidor (fora a limpeza da abertura). */
const idasDeCopia = () =>
  falso.trafego
    .filter((t) => !t.sql.startsWith('DELETE'))
    .filter((t) => /\b(INTO|FROM) respostas\b|'(entity_cache|maike_respostas_offline)'/.test(t.sql) || t.valores.includes('entity_cache') || t.valores.includes('maike_respostas_offline'));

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
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** Item da fila como o v1 gravava em `registros` (o JSON inteiro). */
const itemV1 = (id, extra = {}) =>
  JSON.stringify({
    id, formato: 1, tipo: 'tarefa.comentario', versao: 1, cliente_id: 'cli_1', usuario_id: 'u', empresa_id: 'e1',
    payload: { tarefa_id: 't1', texto: 'x' }, recursos: ['tarefa:t1'], referencias: [], rotulo: `Item ${id}`,
    criado_em: '2026-11-20T10:01:00.000Z', sequencia: 1, estado: 'pendente', tentativas: 0, proxima_tentativa_em: 0,
    ultimo_erro: null, enviado_em: null, ...extra,
  });

const DOIS_MB = 'A'.repeat(2_000_000);

describe('E1C-01/02 passagem dos celulares v1 e v2 sem perder fila', () => {
  it('E1C-01 v1: a fila passa dentro do banco (sem payload na ponte); a linha estragada fica e não derruba as outras; as cópias saem', async () => {
    await montarBancoAntigo(falso, arquivos, {
      versao: 1,
      registros: [
        ['maike_fila_envio', 'itens', 'op_grande', 'texto', itemV1('op_grande', { payload: { tarefa_id: 't1', anexos: [{ tipo: 'foto', url: `data:image/png;base64,${DOIS_MB}` }] } })],
        ['maike_fila_envio', 'itens', 'op_ok', 'texto', itemV1('op_ok', { sequencia: 2, ultimo_erro: { codigo: 'X', mensagem: 'm', em: { __data__: '2026-11-20T10:00:00.000Z' } } })],
        ['maike_fila_envio', 'itens', 'op_ruim', 'texto', '{"id":"op_ruim","payload":{"tarefa_id":'],
        ['maike_fila_envio', 'itens', 'op_enviado', 'texto', itemV1('op_enviado', { estado: 'enviado', payload: null, resultado: { id: 'srv_1' }, enviado_em: '2026-11-20T11:00:00.000Z' })],
        ['maike_respostas_offline', 'respostas', 'cli_1|/areas', 'texto', JSON.stringify({ chave: 'cli_1|/areas', tenant: 'cli_1', caminho: '/areas', corpo: [DOIS_MB], em: 5 })],
        ['pesagens_offline_db', 'entity_cache', 'mapa_areas::emp_1', 'texto', JSON.stringify({ cache_key: 'mapa_areas::emp_1', items: [{ geo: DOIS_MB }] })],
        ['pesagens_offline_db', 'pending_tarefas', '1', 'numero', '{"_action":"create","titulo":"CERCA","_offlineId":1}'],
      ],
    });
    falso.trafego.length = 0; // (o que o pacote anterior gravou não conta)
    const m = await carregar();
    expect(await m.pronto.armazenamentoPronto()).toBe('sqlite');
    expect(await m.banco.versaoDoEsquema()).toBe(3);

    // nenhum payload (nem as cópias de MB) atravessou a ponte na passagem
    expect(pesadas(20_000)).toEqual([]);
    // a fila passou (o que dava), na ordem e com os campos; a linha estragada ficou intacta, com aviso
    expect(falso.consultar('SELECT id, estado, sequencia FROM fila_envio ORDER BY id')).toEqual([
      { id: 'op_enviado', estado: 'enviado', sequencia: 1 },
      { id: 'op_grande', estado: 'pendente', sequencia: 1 },
      { id: 'op_ok', estado: 'pendente', sequencia: 2 },
    ]);
    expect(falso.consultar("SELECT chave, dados FROM registros WHERE banco = 'maike_fila_envio'")).toEqual([
      { chave: 'op_ruim', dados: '{"id":"op_ruim","payload":{"tarefa_id":' },
    ]);
    expect(avisos.mock.calls.some((c) => /ilegível/.test(String(c[0])))).toBe(true);
    // as cópias saíram do SQLite; os cadastros ficaram
    expect(falso.consultar('SELECT banco, loja FROM registros ORDER BY banco')).toEqual([
      { banco: 'maike_fila_envio', loja: 'itens' },
      { banco: 'pesagens_offline_db', loja: 'pending_tarefas' },
    ]);
    // o espaço das cópias volta ao celular
    expect(falso.comandos).toContain('VACUUM');

    // o item é o mesmo (lido agora, quem quer o payload o traz)
    const fila = m.fila.criarFilaSQLite();
    const [enviado, grande, ok] = await fila.listar();
    expect(grande.payload.anexos[0].url).toBe(`data:image/png;base64,${DOIS_MB}`);
    expect(ok.ultimo_erro.em).toEqual(new Date('2026-11-20T10:00:00.000Z'));
    expect(enviado).toMatchObject({ estado: 'enviado', payload: null, resultado: { id: 'srv_1' } });
    expect(Object.keys(ok).sort()).toEqual(Object.keys(JSON.parse(itemV1('op_ok'))).sort());

    // a próxima abertura não repete nada (e a linha estragada continua lá, sem derrubar nada)
    const m2 = await reabrirApp();
    falso.trafego.length = 0;
    expect(await m2.pronto.armazenamentoPronto()).toBe('sqlite');
    expect(pesadas(1000)).toEqual([]);
    expect((await m2.fila.criarFilaSQLite().listarResumo()).map((i) => i.id)).toEqual(['op_enviado', 'op_grande', 'op_ok']);
  });

  it('E1C-02 v2 (TESTE 43): a fila fica como está; as respostas e as cópias das listas saem do SQLite', async () => {
    const meta = (id) => JSON.stringify({ id, formato: 1, tipo: 'cocho.leitura', versao: 1, cliente_id: 'cli_1', estado: 'pendente', sequencia: 1, recursos: [], referencias: [] });
    await montarBancoAntigo(falso, arquivos, {
      versao: 2,
      fila_envio: [
        { id: 'op_1', cliente_id: 'cli_1', tipo: 'cocho.leitura', estado: 'pendente', sequencia: 1, proxima_tentativa_em: 0, recursos: '[]', referencias: '[]', rotulo: 'x', criado_em: 't', enviado_em: null, meta: meta('op_1'), payload: '{"escore":2}', resultado: null },
      ],
      respostas: [['cli_1', '/areas', 5, JSON.stringify([DOIS_MB])]],
      registros: [['pesagens_offline_db', 'entity_cache', 'mapa_areas::emp_1', 'texto', JSON.stringify({ cache_key: 'mapa_areas::emp_1', items: [{ geo: DOIS_MB }] })]],
    });
    falso.trafego.length = 0; // (o que o pacote anterior gravou não conta)
    const m = await carregar();
    expect(await m.pronto.armazenamentoPronto()).toBe('sqlite');
    expect(pesadas(20_000)).toEqual([]);
    expect(falso.consultar('SELECT versao FROM esquema_versao ORDER BY versao').map((l) => l.versao)).toEqual([1, 2, 3]);
    expect(falso.consultar("SELECT valor FROM kv WHERE chave = 'esquema_maior_conhecido'")).toEqual([{ valor: '3' }]);
    expect((await m.fila.criarFilaSQLite().listar()).map((i) => [i.id, i.payload])).toEqual([['op_1', { escore: 2 }]]);
    expect(falso.consultar('SELECT COUNT(*) AS n FROM respostas')[0].n).toBe(0);
    expect(falso.consultar('SELECT COUNT(*) AS n FROM registros')[0].n).toBe(0);
  });
});

describe('E1C-03/04 pacotes que voltam', () => {
  it('E1C-03 o pacote v1 volta e grava a fila em `registros`: na abertura seguinte o item vai para a fila de hoje; id repetido não é sobrescrito', async () => {
    let m = await carregar();
    expect(await m.pronto.armazenamentoPronto()).toBe('sqlite');
    const fila = m.fila.criarFilaSQLite();
    await fila.gravar({ ...JSON.parse(itemV1('op_hoje')), estado: 'enviado', resultado: { id: 'srv_hoje' } });

    // o pacote v1 (TESTE 42) foi instalado por cima: ele não conhece `fila_envio` e grava na tabela genérica
    const c = await falso.sqlite.retrieveConnection('maike', false);
    await c.run('INSERT INTO registros VALUES (?, ?, ?, ?, ?)', ['maike_fila_envio', 'itens', 'op_do_v1', 'texto', itemV1('op_do_v1', { rotulo: 'feito no v1' })], false);
    await c.run('INSERT INTO registros VALUES (?, ?, ?, ?, ?)', ['maike_fila_envio', 'itens', 'op_hoje', 'texto', itemV1('op_hoje', { rotulo: 'outro com o mesmo id' })], false);
    await c.run('INSERT INTO registros VALUES (?, ?, ?, ?, ?)', ['maike_respostas_offline', 'respostas', 'cli_1|/x', 'texto', '{"tenant":"cli_1","caminho":"/x","corpo":1,"em":1}'], false);
    await c.run('INSERT INTO registros VALUES (?, ?, ?, ?, ?)', ['pesagens_offline_db', 'entity_cache', 'Lote::e', 'texto', '{"cache_key":"Lote::e","items":[]}'], false);

    // o pacote de hoje volta
    m = await reabrirApp();
    expect(await m.pronto.armazenamentoPronto()).toBe('sqlite');
    const itens = await m.fila.criarFilaSQLite().listar();
    expect(itens.map((i) => [i.id, i.rotulo, i.estado])).toEqual([
      ['op_do_v1', 'feito no v1', 'pendente'],
      ['op_hoje', 'Item op_hoje', 'enviado'],
    ]);
    // o de id repetido não sobrescreve o que já subiu: fica intacto na tabela antiga, com aviso
    expect(falso.consultar("SELECT chave FROM registros WHERE banco = 'maike_fila_envio'")).toEqual([{ chave: 'op_hoje' }]);
    expect(avisos.mock.calls.some((c2) => /mesmo id/.test(String(c2[0])))).toBe(true);
    expect(falso.consultar("SELECT COUNT(*) AS n FROM registros WHERE banco = 'maike_respostas_offline' OR loja = 'entity_cache'")[0].n).toBe(0);
  });

  it('E1C-04 banco com esquema mais novo que este código: desiste na hora, sem tentar de novo e sem mudar nada', async () => {
    let m = await carregar();
    expect(await m.pronto.armazenamentoPronto()).toBe('sqlite');
    // um pacote mais novo (passo 4) abriu o banco
    falso.consultar("INSERT INTO esquema_versao VALUES (4, '2027-01-01T00:00:00Z')");
    m = await reabrirApp();
    const antes = falso.comandos.length;
    expect(await m.pronto.armazenamentoPronto()).toBe('sqlite');
    const aberturas = falso.comandos.slice(antes).filter((c) => c.startsWith('SELECT MAX(versao)')).length;
    expect(aberturas).toBe(1);
    await expect(m.fila.criarFilaDoAparelho().listarResumo()).rejects.toThrow(/passo 4/);
    await expect(m.idb.getPendingTarefas()).rejects.toThrow(/passo 4/);
    expect(falso.consultar('SELECT MAX(versao) AS v FROM esquema_versao')[0].v).toBe(4);

    // o mesmo quando só a anotação do `kv` diz que um pacote mais novo passou por aqui
    falso.consultar('DELETE FROM esquema_versao WHERE versao = 4');
    falso.consultar("UPDATE kv SET valor = '5' WHERE chave = 'esquema_maior_conhecido'");
    m = await reabrirApp();
    expect(await m.pronto.armazenamentoPronto()).toBe('sqlite');
    await expect(m.fila.criarFilaDoAparelho().listarResumo()).rejects.toThrow(/passo 5/);
  });
});

describe('E1C-05 banco recriado', () => {
  it('localStorage diz "já passou", mas o banco nasceu vazio: NÃO copia o IndexedDB velho (já tinha subido)', async () => {
    const gravar = (nome, versao, criar, lojas) =>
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
        };
      });
    await gravar('maike_fila_envio', 1, (db) => db.createObjectStore('itens', { keyPath: 'id' }), {
      itens: [{ id: 'op_velho', cliente_id: 'cli_1', estado: 'pendente', tipo: 'cocho.leitura', payload: {} }],
    });
    await gravar('pesagens_offline_db', 6, (db) => db.createObjectStore('entity_queue', { keyPath: 'id', autoIncrement: true }), {
      entity_queue: [{ id: 1, entity_name: 'Lote', operation: 'create' }],
    });
    localStorage.setItem('maike_armazenamento_sqlite', '2026-11-20T10:00:00Z');
    const m = await carregar();
    expect(await m.pronto.armazenamentoPronto()).toBe('sqlite');
    expect(falso.consultar('SELECT COUNT(*) AS n FROM fila_envio')[0].n).toBe(0);
    expect(falso.consultar('SELECT COUNT(*) AS n FROM registros')[0].n).toBe(0);
    const marca = JSON.parse(/** @type {string} */ (await m.banco.lerMarca('migracao_indexeddb')));
    expect(marca.banco_recriado_em).toBeTruthy();
    expect(avisos.mock.calls.some((c) => /recriado/.test(String(c[0])))).toBe(true);
    // e a abertura seguinte também não copia
    const m2 = await reabrirApp();
    expect(await m2.pronto.armazenamentoPronto()).toBe('sqlite');
    expect(falso.consultar('SELECT COUNT(*) AS n FROM fila_envio')[0].n).toBe(0);
  });
});

describe('E1C-06 fila do banco sem espera para sempre', () => {
  it('quem espera para LER desiste depois do limite (e sai da fila); quem grava continua esperando', async () => {
    const m = await carregar();
    await m.banco.abrirBanco();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let soltar;
    const ocupado = m.banco.naFilaDoBanco(() => new Promise((r) => { soltar = r; }), { nome: 'ocupado' });
    let leu = false;
    const leitura = m.banco.naFilaDoBanco(async () => { leu = true; }, { leitura: true, nome: 'leitura da tela' });
    const gravacao = m.banco.naFilaDoBanco(async () => 'gravou', { nome: 'gravação' });
    const pegarErro = leitura.catch((e) => e);
    await vi.advanceTimersByTimeAsync(m.banco.ESPERA_MAXIMA_DE_LEITURA_MS + 10);
    expect((await pegarErro).name).toBe('TimeoutError');
    soltar('ok');
    expect(await ocupado).toBe('ok');
    expect(await gravacao).toBe('gravou');
    expect(leu).toBe(false);
  });

  it('trabalho que não termina: o app desiste do banco nesta abertura; o travado e quem esperava recebem erro na hora', async () => {
    const m = await carregar();
    await m.banco.abrirBanco();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const travado = m.banco.naFilaDoBanco(() => new Promise(() => {}), { nome: 'plugin travado' }).catch((e) => e);
    const esperando = m.banco.naFilaDoBanco(async () => 'nunca', { nome: 'gravação' }).catch((e) => e);
    await vi.advanceTimersByTimeAsync(m.banco.TEMPO_DE_TRAVA_MS + 10);
    expect(String(await travado)).toMatch(/travou/);
    expect(String(await esperando)).toMatch(/travou/);
    await expect(m.banco.naFilaDoBanco(async () => 'depois')).rejects.toThrow(/travou/);
  });
  it('gravação com foto que trava: os arquivos escritos FICAM (a transação pode ainda terminar); erro comum apaga', async () => {
    const m = await carregar();
    await m.banco.abrirBanco();
    const loja = await import('@/lib/armazenamento/lojaGenerica');
    const foto = new BlobDoNode([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' });
    // erro comum dentro da transação: o arquivo escrito sai
    await expect(loja.gravacaoComArquivos([{ foto }], async () => { throw new Error('falhou'); })).rejects.toThrow('falhou');
    expect(arquivos.arquivos.size).toBe(0);
    // trava: ninguém sabe se a transação termina — o arquivo fica
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const travada = loja.gravacaoComArquivos([{ foto }], () => new Promise(() => {})).catch((e) => e);
    await vi.advanceTimersByTimeAsync(m.banco.TEMPO_DE_TRAVA_MS + 10);
    const erro = await travada;
    expect(m.banco.eBancoTravou(erro)).toBe(true);
    expect(arquivos.arquivos.size).toBe(1);
  });
});

describe('E1C-07 fila do aparelho que não responde', () => {
  it('com internet o registro vai direto ao servidor; sem internet o erro volta para a tela', async () => {
    const motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
    const { criarFilaEmMemoria } = await import('@/lib/offline/sincronizacao/filaDeEnvio');
    const base = criarFilaEmMemoria();
    const porta = { ...base, listarResumo: async () => { throw new Error('banco travado'); } };
    let online = true;
    motor.configurarMotorDeSincronizacao({ porta, online: () => online });
    const enviados = [];
    motor.registrarTipoDeEnvio({ tipo: 'teste.registro', versao: 1, offline: true, enviar: async (p) => { enviados.push(p); return { id: 'srv' }; } });
    motor.definirSessaoDaFila({ cliente_id: 'cli_1', usuario_id: 'u' });
    expect(await motor.enviarOuGuardar('teste.registro', { a: 1 })).toMatchObject({ estado: 'enviado', resultado: { id: 'srv' } });
    expect(enviados).toEqual([{ a: 1 }]);
    expect(await base.listar()).toEqual([]);
    online = false;
    await expect(motor.enviarOuGuardar('teste.registro', { a: 2 })).rejects.toThrow(/banco travado/);
  });
});

/** Servidor falso das tarefas (comentário e ação). */
const servidorDasTarefas = (tarefa) => {
  const s = { pedidos: /** @type {any[]} */ ([]) };
  s.fetch = vi.fn(async (url, init = {}) => {
    const metodo = init.method || 'GET';
    const caminho = String(url).replace('https://backend.exemplo.invalido/api/native', '').split('?')[0];
    const corpo = init.body ? JSON.parse(init.body) : undefined;
    s.pedidos.push({ metodo, caminho, corpo });
    const responder = (status, dados) => ({ ok: status < 300, status, text: async () => JSON.stringify(dados) });
    if (metodo === 'POST' && caminho.endsWith('/comentarios')) return responder(201, { id: corpo.id, tarefa_id: tarefa.id, anexos: [] });
    if (metodo === 'POST' && caminho.endsWith('/acoes')) return responder(200, { ...tarefa, status: 'Concluída', updated_date: '2026-11-30T12:00:00.000Z' });
    return responder(200, []);
  });
  return s;
};

const TAREFA = { id: '11111111-1111-4111-8111-111111111111', empresa_id: 'emp-1', titulo: 'CERCA', status: 'Em Andamento', updated_date: '2026-11-30T10:00:00.000Z' };

/** App com SQLite, motor e tarefas carregados, sem internet. */
const appDasTarefas = async (srv) => {
  vi.stubGlobal('fetch', srv.fetch);
  vi.stubEnv('VITE_MAIKE_API_URL', 'https://backend.exemplo.invalido');
  const rede = { online: false };
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => rede.online });
  const m = await carregar();
  await m.pronto.armazenamentoPronto();
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.sintetico', { lembrar: true });
  (await import('@/lib/offline/offlineTenant')).setOfflineTenant('cli_1');
  const motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
  const fila = m.fila.criarFilaSQLite();
  motor.configurarMotorDeSincronizacao({ porta: fila, online: () => rede.online });
  const porta = await import('@/apis/tarefas/tarefaAcoesNativePort');
  porta.registrarEnviosDaTarefa();
  motor.definirSessaoDaFila({ cliente_id: 'cli_1', usuario_id: 'usr_1' });
  return { m, motor, fila, rede, porta, api: await import('@/apis/tarefas') };
};

describe('E1C-08 itens antigos com `data:` no payload ficam leves', () => {
  it('o `data:` vira arquivo (uma vez), o resumo deixa de carregar MB e o envio leva o mesmo `data:`', async () => {
    const srv = servidorDasTarefas(TAREFA);
    const { motor, fila, rede } = await appDasTarefas(srv);
    const urlAntigo = `data:audio/webm;base64,${btoa('ABC'.repeat(1000))}`;
    const fotoAntiga = `data:image/jpeg;base64,${btoa('FOTO'.repeat(1000))}`;
    const antigo = (id, tipo, payload, sequencia) => ({
      id, formato: 1, tipo, versao: 1, cliente_id: 'cli_1', usuario_id: 'usr_1', empresa_id: 'emp-1', payload,
      recursos: [`tarefa:${TAREFA.id}`], referencias: [], rotulo: 'antigo', criado_em: '2026-11-29T10:00:00.000Z', sequencia,
      estado: 'pendente', tentativas: 0, proxima_tentativa_em: 0, ultimo_erro: null,
    });
    await fila.gravar(antigo('op_com', 'tarefa.comentario', { tarefa_id: TAREFA.id, id: 'c1', texto: null, anexos: [{ tipo: 'audio', url: urlAntigo, mime: 'audio/webm' }] }, 1));
    await fila.gravar(antigo('op_acao', 'tarefa.acao', { tarefa_id: TAREFA.id, acao: 'concluir', fotos_adicionar: [fotoAntiga, 'https://ja.no/servidor.jpg'] }, 2));
    expect(await fila.idsComDataUrl()).toEqual(['op_acao', 'op_com']);

    expect(await motor.aliviarAnexosAntigos()).toBe(2);
    const linhas = falso.consultar('SELECT id, payload FROM fila_envio ORDER BY id');
    expect(linhas.every((l) => !l.payload.includes('data:'))).toBe(true);
    expect(arquivos.arquivos.size).toBe(2);
    expect(await fila.idsComDataUrl()).toEqual([]);
    // a segunda vez não faz nada
    expect(await motor.aliviarAnexosAntigos()).toBe(0);

    rede.online = true;
    await motor.sincronizar();
    const comentario = srv.pedidos.find((p) => p.metodo === 'POST' && p.caminho.endsWith('/comentarios'));
    const acao = srv.pedidos.find((p) => p.metodo === 'POST' && p.caminho.endsWith('/acoes'));
    expect(comentario.corpo.anexos).toEqual([{ tipo: 'audio', url: urlAntigo, mime: 'audio/webm' }]);
    expect(acao.corpo.fotos_adicionar).toEqual([fotoAntiga, 'https://ja.no/servidor.jpg']);
  });
});

describe('E1C-09 prévias e detalhes', () => {
  it('a foto da conclusão esperando envio aparece na tarefa depois de reabrir o app; "Ver detalhes" não mostra o caminho do arquivo', async () => {
    const criadas = [];
    vi.stubGlobal('URL', Object.assign(Object.create(URL), { createObjectURL: (b) => { criadas.push(b); return `blob:previa-${criadas.length}`; }, revokeObjectURL: () => {} }));
    const srv = servidorDasTarefas(TAREFA);
    const { fila } = await appDasTarefas(srv);
    await fila.gravar({
      id: 'op_foto', formato: 1, tipo: 'tarefa.acao', versao: 1, cliente_id: 'cli_1', usuario_id: 'usr_1', empresa_id: 'emp-1',
      payload: { tarefa_id: TAREFA.id, acao: 'concluir', fotos_adicionar: [new BlobDoNode([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' })] },
      recursos: [`tarefa:${TAREFA.id}`], referencias: [], rotulo: 'x', criado_em: '2026-11-30T10:00:00.000Z', sequencia: 1,
      estado: 'pendente', tentativas: 0, proxima_tentativa_em: 0, ultimo_erro: null,
    });

    // "fecha e abre o app": as prévias da abertura anterior sumiram
    const { motor } = await (async () => {
      vi.resetModules();
      falso.reabrirApp();
      return appDasTarefas(srv);
    })();
    const leituras = arquivos.chamadas.readFile;
    const porta = await import('@/apis/tarefas/tarefaAcoesNativePort');
    const [vista] = await porta.comAcoesDoAparelho([TAREFA]);
    expect(vista.status).toBe('Concluída');
    expect(vista.fotos).toEqual(expect.arrayContaining(['blob:previa-1']));
    expect(await bytesDe(criadas[0])).toEqual([1, 2, 3]);
    // só este item foi lido completo (um arquivo)
    expect(arquivos.chamadas.readFile - leituras).toBe(1);

    // a fila única mostra os campos do registro, nunca o caminho do arquivo guardado
    const sinc = await import('@/services/sincronizacaoService');
    const resumo = await motor.resumoDaFila();
    const detalhes = sinc.detalhesDoConteudo(resumo.itens[0].payload);
    expect(JSON.stringify(detalhes)).not.toMatch(/maike-arquivos|Caminho/);
  });
});

describe('E1C-10 contagem da fila no banco', () => {
  it('conta com COUNT, sem trazer os itens (só os pendentes que podem estar reservados pelo envio direto)', async () => {
    const m = await carregar();
    await m.pronto.armazenamentoPronto();
    const motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
    const fila = m.fila.criarFilaSQLite();
    motor.configurarMotorDeSincronizacao({ porta: fila, online: () => false });
    motor.definirSessaoDaFila({ cliente_id: 'cli_1', usuario_id: 'u' });
    const item = (id, estado, extra = {}) => ({
      id, formato: 1, tipo: 'cocho.leitura', versao: 1, cliente_id: 'cli_1', usuario_id: 'u', empresa_id: null, payload: { texto: 'p'.repeat(50_000) },
      recursos: [], referencias: [], rotulo: 'r'.repeat(5000), criado_em: 't', sequencia: 1, estado, tentativas: 0, proxima_tentativa_em: 0, ultimo_erro: null, ...extra,
    });
    await fila.gravar(item('a', 'pendente'));
    await fila.gravar(item('b', 'pendente', { direto_ate: Date.now() + 30_000, reserva_de: 1 }));
    await fila.gravar(item('c', 'atencao'));
    await fila.gravar({ ...item('d', 'enviado'), resultado: { grande: 'g'.repeat(50_000) } });
    await fila.gravar({ ...item('e', 'pendente'), cliente_id: 'outra' });
    falso.trafego.length = 0;
    expect(await motor.contagemDaFila()).toEqual({ aguardando: 1, atencao: 1 });
    expect(falso.trafego.every((t) => t.volta < 7000)).toBe(true);
    expect(falso.trafego.some((t) => /COUNT\(\*\)/.test(t.sql))).toBe(true);
  });
});

describe('E1C-11 no app, as cópias do servidor não passam pela ponte do SQLite', () => {
  it('ler e atualizar a lista do mapa e as respostas guardadas ficam no IndexedDB; a fila continua no SQLite', async () => {
    const AREAS = [{ id: 'a1', empresa_id: 'emp-1', ativo: true, nome: 'Pasto 1', coordenadas: { coords: Array.from({ length: 500 }, (_, i) => ({ lat: i, lng: i })) } }];
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => JSON.stringify(AREAS) })));
    vi.stubEnv('VITE_MAIKE_API_URL', 'https://backend.exemplo.invalido');
    let online = true;
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
    const m = await carregar();
    expect(await m.pronto.armazenamentoPronto()).toBe('sqlite');
    (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.sintetico', { lembrar: true });
    (await import('@/lib/offline/offlineTenant')).setOfflineTenant('cli_1');
    const mapa = await import('@/services/mapaCacheService');
    falso.trafego.length = 0;
    const r = await mapa.refreshMapaCacheEntry('areas', 'emp-1', { force: true });
    expect(r.map((a) => a.id)).toEqual(['a1']);
    online = false;
    expect((await mapa.getMapaCachedData('areas', 'emp-1')).map((a) => a.id)).toEqual(['a1']);
    expect(await m.respostas.listarCaminhosGuardados('cli_1')).not.toEqual([]);
    expect(idasDeCopia()).toEqual([]);
    expect(pesadas(5000)).toEqual([]);
    // e a fila do motor continua no SQLite
    await m.fila.criarFilaDoAparelho().gravar({ id: 'op_x', cliente_id: 'cli_1', estado: 'pendente' });
    expect(falso.consultar('SELECT id FROM fila_envio')).toEqual([{ id: 'op_x' }]);
  });
});

describe('E1C-12 runtime offline (IndexedDB)', () => {
  const online = (v) => Object.defineProperty(window.navigator, 'onLine', { value: v, configurable: true });

  it('cópia vazia de verdade (o servidor respondeu []) é a resposta; só sem cópia nenhuma vale a das outras fazendas', async () => {
    localStorage.setItem('empresa_selecionada_id', 'emp-1');
    await carregar(false);
    (await import('@/lib/offline/offlineTenant')).setOfflineTenant('cli_A');
    const rt = await import('@/lib/offline/offlineEntityRuntime');
    rt.resetOfflineEntityRuntime();
    let doServidor = [];
    const adapter = rt.createOfflineEntityAdapter({ entityName: 'Lote', operations: { list: async () => doServidor }, tenantScoped: true });
    // fazenda 2 com cópia que traz um lote da fazenda 1 e da 3
    localStorage.setItem('empresa_selecionada_id', 'emp-2');
    doServidor = [{ id: 'l1', empresa_id: 'emp-1' }, { id: 'l3', empresa_id: 'emp-3' }];
    online(true);
    await adapter.list();
    // fazenda 1: o servidor responde vazio (os lotes dela saíram) — sem internet, a resposta continua vazia
    localStorage.setItem('empresa_selecionada_id', 'emp-1');
    doServidor = [];
    await adapter.list();
    online(false);
    expect(await adapter.list()).toEqual([]);
    // fazenda 3 nunca teve cópia: usa os registros dela que estão na cópia da fazenda 2
    localStorage.setItem('empresa_selecionada_id', 'emp-3');
    expect((await adapter.list()).map((l) => l.id)).toEqual(['l3']);
    online(true);
  });

  it('falha ao guardar a cópia não derruba a lista: a tela recebe a do servidor', async () => {
    localStorage.setItem('empresa_selecionada_id', 'emp-1');
    const rt = await import('@/lib/offline/offlineEntityRuntime');
    (await import('@/lib/offline/offlineTenant')).setOfflineTenant('cli_A');
    rt.resetOfflineEntityRuntime();
    const storage = {
      lerCache: async () => [],
      gravarCache: async () => {
        throw Object.assign(new Error('cheio'), { name: 'QuotaExceededError' });
      },
      removerCache: async () => {},
      listarFila: async () => [],
      adicionarNaFila: async () => 1,
      atualizarNaFila: async () => {},
      removerDaFila: async () => {},
    };
    online(true);
    const adapter = rt.createOfflineEntityAdapter({ entityName: 'Lote', operations: { list: async () => [{ id: 'l1', empresa_id: 'emp-1' }] }, storage, tenantScoped: true });
    expect((await adapter.list()).map((l) => l.id)).toEqual(['l1']);
    expect(avisos.mock.calls.some((c) => /não foi guardada/.test(String(c[0])))).toBe(true);
  });
});

describe('E1C-13 tela da fila', () => {
  it('leitura que falhou tenta de novo sozinha; a leitura guardada é da conta que a fez', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let falhar = true;
    let leituras = 0;
    vi.doMock('@/services/sincronizacaoService', () => ({
      eventosDaFilaDeEnvio: () => ['maike:fila-de-envio'],
      lerFilaDeEnvio: async () => {
        leituras += 1;
        if (falhar) throw new Error('banco ocupado');
        return { aguardando: 2, atencao: 0, enviando: false, itens: [], outrosAguardando: 0 };
      },
    }));
    const tenant = await import('@/lib/offline/offlineTenant');
    tenant.setOfflineTenant('cli_1');
    const { renderHook, act } = await import('@testing-library/react');
    const { useFilaDeEnvio, ESPERA_DEPOIS_DE_ERRO_MS } = await import('@/hooks/useFilaDeEnvio');
    const { result, unmount } = renderHook(() => useFilaDeEnvio());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(leituras).toBe(1);
    expect(result.current.carregado).toBe(false);
    falhar = false;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ESPERA_DEPOIS_DE_ERRO_MS + 10);
    });
    expect(leituras).toBe(2);
    expect(result.current).toMatchObject({ carregado: true, aguardando: 2 });
    unmount();

    // outra conta entra: quem monta não começa com a fila da conta anterior
    tenant.setOfflineTenant('cli_2');
    falhar = true;
    const outro = renderHook(() => useFilaDeEnvio());
    expect(outro.result.current).toMatchObject({ carregado: false, aguardando: 0 });
    outro.unmount();
    vi.doUnmock('@/services/sincronizacaoService');
  });
});

describe('E1C-14/15 as filas na memória do app: o mapa não espera a ponte a cada camada', () => {
  const item = (id, extra = {}) => ({
    id, formato: 1, tipo: 'cocho.leitura', versao: 1, cliente_id: 'cli_1', usuario_id: 'u', empresa_id: null, payload: { escore: 1 }, recursos: [], referencias: [],
    rotulo: 'x', criado_em: '2026-12-01T10:00:00Z', sequencia: 1, estado: 'pendente', tentativas: 0, proxima_tentativa_em: 0, ultimo_erro: null, ...extra,
  });
  const idasDaFila = () => falso.trafego.filter((t) => /fila_envio/.test(t.sql));
  const idasDaFilaAntiga = () => falso.trafego.filter((t) => t.valores.includes('entity_queue'));

  it('E1C-14 fila do motor: muitas leituras leves = UMA ida ao banco; gravar e remover vão ao banco e a memória acompanha', async () => {
    const { fila, pronto } = await carregar(true);
    expect(await pronto.armazenamentoPronto()).toBe('sqlite');
    const porta = fila.criarFilaDoAparelho();
    await porta.gravar(item('op_a'));
    await porta.gravar(item('op_b', { tipo: 'tarefa.acao', estado: 'enviado' }));
    falso.trafego.length = 0;

    // o que cada camada do mapa e a tela da fila pedem, várias vezes
    for (let i = 0; i < 5; i += 1) {
      expect((await porta.listarResumo()).map((r) => r.id)).toEqual(['op_a', 'op_b']);
      expect((await porta.listar({ semArquivos: true, tipo: 'cocho.leitura', semEnviados: true })).map((r) => r.id)).toEqual(['op_a']);
      expect(await porta.contar('cli_1')).toMatchObject({ pendente: 1, atencao: 0 });
      expect((await porta.ler('op_a', { semArquivos: true })).payload).toEqual({ escore: 1 });
    }
    expect(idasDaFila().length, 'uma leitura só, para tudo').toBeLessThanOrEqual(1);

    // o resumo não tem payload e não pode ser gravado; a cópia entregue não muda a memória
    const [resumo] = await porta.listarResumo();
    expect(resumo.payload).toBeUndefined();
    await expect(porta.gravar(resumo)).rejects.toThrow(/resumo/);
    const lido = await porta.ler('op_a', { semArquivos: true });
    lido.estado = 'mexido';
    expect((await porta.ler('op_a', { semArquivos: true })).estado).toBe('pendente');

    // gravar vai ao banco e a memória mostra o novo; remover também
    await porta.gravar(item('op_a', { estado: 'atencao' }));
    expect(falso.consultar("SELECT estado FROM fila_envio WHERE id = 'op_a'")[0].estado).toBe('atencao');
    expect(await porta.contar('cli_1')).toMatchObject({ pendente: 0, atencao: 1 });
    await porta.remover('op_b');
    expect(falso.consultar('SELECT COUNT(*) AS n FROM fila_envio')[0].n).toBe(1);
    expect((await porta.listarResumo()).map((r) => r.id)).toEqual(['op_a']);

    // "fecha e abre o app": a memória some, o banco tem tudo
    const m2 = await reabrirApp();
    expect(await m2.pronto.armazenamentoPronto()).toBe('sqlite');
    expect((await m2.fila.criarFilaDoAparelho().listarResumo()).map((r) => [r.id, r.estado])).toEqual([['op_a', 'atencao']]);
  });

  it('E1C-16 ao reabrir o app, a lista do mapa aparece SEM esperar o banco do aparelho; se há algo esperando envio, o mapa reaplica depois', async () => {
    const AREAS = [{ id: 'a1', empresa_id: 'emp-1', ativo: true, nome: 'Pasto 1' }];
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => JSON.stringify(AREAS) })));
    vi.stubEnv('VITE_MAIKE_API_URL', 'https://backend.exemplo.invalido');
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => true });
    const preparar = async (m) => {
      (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.sintetico', { lembrar: true });
      (await import('@/lib/offline/offlineTenant')).setOfflineTenant('cli_1');
      return import('@/services/mapaCacheService');
    };
    let m = await carregar();
    await m.pronto.armazenamentoPronto();
    await (await preparar(m)).refreshMapaCacheEntry('areas', 'emp-1', { force: true });

    // o banco do aparelho demora para abrir (como no celular): só abre quando o teste solta
    const criar = falso.sqlite.createConnection;
    let soltar = () => {};
    const segurarOBanco = () => {
      const portao = new Promise((r) => {
        soltar = () => r(undefined);
      });
      falso.sqlite.createConnection = async (...args) => {
        await portao;
        return criar(...args);
      };
    };

    // 1) reabre sem nada esperando envio: a cópia sai antes de o banco abrir, e nenhum aviso para o mapa
    const avisosDoMapa = [];
    const ouvir = (e) => avisosDoMapa.push(e.detail);
    window.addEventListener('atualizar-mapa', ouvir);
    try {
      segurarOBanco();
      m = await reabrirApp();
      let mapa = await preparar(m);
      expect(m.pronto.armazenamentoJaDecidido()).toBe(null);
      expect((await mapa.getMapaCachedData('areas', 'emp-1')).map((a) => a.id)).toEqual(['a1']);
      expect(m.pronto.armazenamentoJaDecidido(), 'a lista saiu com o banco ainda abrindo').toBe(null);
      soltar();
      await m.pronto.armazenamentoPronto();
      await new Promise((r) => setTimeout(r, 20));
      expect(avisosDoMapa).toEqual([]);

      // 2) com um cadastro esperando envio: a cópia sai na hora e, com o banco pronto, o mapa é avisado uma vez
      await m.idb.queueEntitySyncOperation({ entity_name: 'AreaPastagem', operation: 'create', data: { nome: 'Novo', empresa_id: 'emp-1' } });
      segurarOBanco();
      m = await reabrirApp();
      mapa = await preparar(m);
      await Promise.all([mapa.getMapaCachedData('areas', 'emp-1'), mapa.getMapaCachedData('lotes', 'emp-1')]);
      expect(m.pronto.armazenamentoJaDecidido()).toBe(null);
      soltar();
      await m.pronto.armazenamentoPronto();
      await new Promise((r) => setTimeout(r, 20));
      expect(avisosDoMapa).toEqual([{ jaBuscado: true }]);
      expect(m.pronto.armazenamentoJaDecidido()).toBe('sqlite');
    } finally {
      soltar();
      falso.sqlite.createConnection = criar;
      window.removeEventListener('atualizar-mapa', ouvir);
    }
  });

  it('E1C-15 fila antiga de cadastros: as camadas leem da memória; toda gravação passa pelo banco e renova a leitura', async () => {
    const { idb, pronto } = await carregar(true);
    expect(await pronto.armazenamentoPronto()).toBe('sqlite');
    const id1 = await idb.queueEntitySyncOperation({ entity_name: 'AreaPastagem', operation: 'create', data: { nome: 'P1' } });
    falso.trafego.length = 0;

    const leituras = await Promise.all(Array.from({ length: 12 }, () => idb.getEntitySyncQueue()));
    expect(leituras.every((l) => l.length === 1 && l[0].data.nome === 'P1')).toBe(true);
    expect(idasDaFilaAntiga().filter((t) => t.metodo === 'query').length, '12 camadas, uma ida ao banco').toBe(1);
    // cada uma recebe a sua cópia
    leituras[0][0].operation = 'mexido';
    expect((await idb.getEntitySyncQueue())[0].operation).toBe('create');

    await idb.queueEntitySyncOperation({ entity_name: 'AreaPastagem', operation: 'update', record_id: 'a1', data: { nome: 'P2' } });
    expect((await idb.getEntitySyncQueue()).map((i) => i.operation)).toEqual(['create', 'update']);
    await idb.updateEntitySyncQueueItem(id1, { tentativas_com_erro: 2 });
    expect((await idb.getEntitySyncQueue())[0].tentativas_com_erro).toBe(2);
    await idb.deleteEntitySyncQueueItem(id1);
    expect((await idb.getEntitySyncQueue()).map((i) => i.operation)).toEqual(['update']);
    expect(falso.consultar("SELECT COUNT(*) AS n FROM registros WHERE loja = 'entity_queue'")[0].n).toBe(1);
  });
});

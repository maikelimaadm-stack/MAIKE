/**
 * D-PROD-396 — ações e comentários da tarefa pelo motor de sincronização, com e sem internet.
 *
 * Cadeia real `tarefasApi → motor → fila (IndexedDB em memória) → porta → nativeHttpClient`, com `fetch` substituído
 * por um servidor falso que segue as regras do servidor de verdade (transições, idempotência pelo operation_id).
 *
 * AO-01 com internet: vai direto (POST …/acoes com operation_id e só os campos aceitos) e volta a tarefa do servidor
 * AO-02 sem internet: fica na fila, a lista do aparelho já mostra o novo estado; sobe depois com o MESMO código
 * AO-03 ações da mesma tarefa saem na ordem; o histórico vê as que aguardam
 * AO-04 com internet e recusa do servidor: o erro volta para a tela com a mensagem do servidor; nada fica na fila
 * AO-05 conferência no aparelho: motivo/observação obrigatórios e transição inválida não vão nem para a fila
 * AO-06 comentário sem internet aparece com `_aguardando`; sobe com o id do aparelho e só os campos aceitos
 * AO-07 tarefa criada sem internet: a ação espera a criação subir (o id da tarefa vai no registro)
 * AO-08 edição na fila antiga segura a ação (a edição vai antes); a edição não manda mais o status
 * AO-09 excluir anexo sem internet: erro claro, nada é enviado
 */

import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ACOES as ACOES_DO_SERVIDOR } from '../../backend/src/modules/lancamentosTarefa/tarefaRegras.js';

const API = 'https://backend.exemplo.invalido';
const ID = '11111111-1111-4111-8111-111111111111';
const EMP = 'emp-1';

const respostaJson = (status, corpo) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => (corpo === undefined ? '' : JSON.stringify(corpo)),
});

let online = true;

/** Servidor falso das tarefas: lista, mudanças, criação, edição, ações e comentários. */
const servidor = (tarefasIniciais = []) => {
  const s = {
    chamadas: /** @type {Array<{metodo: string, caminho: string, corpo: any}>} */ ([]),
    tarefas: new Map(tarefasIniciais.map((t) => [t.id, { ...t }])),
    operacoes: new Map(),
    comentarios: /** @type {any[]} */ ([]),
    versao: 1,
    recusar: /** @type {null | {status: number, code: string, message: string}} */ (null),
  };
  const carimbo = () => new Date(Date.parse('2026-11-30T12:00:00.000Z') + s.versao++ * 1000).toISOString();
  s.fetch = vi.fn(async (url, init = {}) => {
    const metodo = init.method || 'GET';
    const caminho = String(url).replace(`${API}/api/native`, '').split('?')[0];
    const corpo = init.body ? JSON.parse(init.body) : undefined;
    s.chamadas.push({ metodo, caminho, corpo });
    if (s.recusar && metodo !== 'GET') {
      const r = s.recusar;
      s.recusar = null;
      return respostaJson(r.status, { code: r.code, message: r.message });
    }
    if (metodo === 'GET' && caminho === '/lancamentos-tarefa/mudancas') {
      return respostaJson(200, { agora: new Date().toISOString(), itens: [...s.tarefas.values()], excluidos: [], proximo: null });
    }
    if (metodo === 'GET' && caminho === '/lancamentos-tarefa') return respostaJson(200, [...s.tarefas.values()]);
    let m = caminho.match(/^\/lancamentos-tarefa\/([^/]+)\/comentarios$/);
    if (m && metodo === 'GET') return respostaJson(200, s.comentarios.filter((c) => c.tarefa_id === m[1]));
    if (m && metodo === 'POST') {
      if (!s.tarefas.has(m[1])) return respostaJson(404, { code: 'ATTACHMENT_OWNER_INVALID', message: 'tarefa não encontrada' });
      if (!s.operacoes.has(corpo.operation_id)) {
        const c = { id: corpo.id, tarefa_id: m[1], autor_id: 'usr_1', autor_nome: 'Zé', texto: corpo.texto ?? null, anexos: corpo.anexos ?? [], created_date: carimbo() };
        s.comentarios.push(c);
        s.operacoes.set(corpo.operation_id, c);
      }
      return respostaJson(201, s.operacoes.get(corpo.operation_id));
    }
    m = caminho.match(/^\/lancamentos-tarefa\/([^/]+)\/acoes$/);
    if (m && metodo === 'POST') {
      if (s.operacoes.has(corpo.operation_id)) return respostaJson(200, s.operacoes.get(corpo.operation_id));
      const t = s.tarefas.get(m[1]);
      if (!t) return respostaJson(404, { code: 'ATTACHMENT_OWNER_INVALID', message: 'tarefa não encontrada' });
      const regra = ACOES_DO_SERVIDOR[corpo.acao];
      if (!regra.de.includes(t.status)) {
        return respostaJson(409, { code: 'TAREFA_TRANSICAO_INVALIDA', message: `não dá para ${corpo.acao} uma tarefa ${t.status.toLowerCase()}; nada foi gravado` });
      }
      const nova = { ...t, status: regra.para, updated_date: carimbo() };
      s.tarefas.set(t.id, nova);
      s.operacoes.set(corpo.operation_id, nova);
      return respostaJson(200, nova);
    }
    if (metodo === 'POST' && caminho === '/lancamentos-tarefa') {
      const nova = { ...corpo, status: corpo.status ?? 'Pendente', updated_date: carimbo() };
      s.tarefas.set(corpo.id, nova);
      return respostaJson(201, nova);
    }
    m = caminho.match(/^\/lancamentos-tarefa\/([^/]+)$/);
    if (m && metodo === 'PATCH') {
      const t = s.tarefas.get(m[1]);
      const { versao_esperada: v, historico_evento: _e, historico_descricao: _d, historico_data_evento: _h, ...campos } = corpo;
      if (v && v !== t.updated_date) return respostaJson(409, { code: 'REGISTRO_VERSAO_CONFLITO', message: 'a tarefa foi alterada depois que você abriu' });
      const nova = { ...t, ...campos, updated_date: carimbo() };
      s.tarefas.set(t.id, nova);
      return respostaJson(200, nova);
    }
    return respostaJson(200, {});
  });
  return s;
};

const TAREFA = { id: ID, empresa_id: EMP, titulo: 'CONSERTAR CERCA', status: 'Pendente', coordenadas: { lat: -15, lng: -47 }, updated_date: '2026-11-30T11:00:00.000Z' };

const carregar = async () => {
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.sintetico', { lembrar: true });
  (await import('@/lib/offline/offlineTenant')).setOfflineTenant('cli_1');
  localStorage.setItem('empresa_selecionada_id', EMP);
  const motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
  const { criarFilaEmMemoria } = await import('@/lib/offline/sincronizacao/filaDeEnvio');
  // Fila do motor em memória (cada teste começa vazio); os tipos da tarefa se registram de novo.
  motor.configurarMotorDeSincronizacao({ porta: criarFilaEmMemoria(), online: () => online });
  (await import('@/apis/tarefas/tarefaAcoesNativePort')).registrarEnviosDaTarefa();
  motor.definirSessaoDaFila({ cliente_id: 'cli_1', usuario_id: 'usr_1' });
  const api = await import('@/apis/tarefas');
  const rt = await import('@/lib/offline/offlineEntityRuntime');
  // A fila antiga de cadastros fica no IndexedDB: o que um teste anterior deixou nela sai antes.
  for (const item of await rt.listarItensDaFilaDeEntidades()) await rt.excluirDaFilaDeEntidades(item.id);
  return { motor, api, rt };
};

const apagarBancos = () =>
  Promise.all(
    ['pesagens_offline_db', 'maike_fila_envio', 'maike_respostas_offline'].map(
      (nome) =>
        new Promise((r) => {
          const pedido = indexedDB.deleteDatabase(nome);
          pedido.onsuccess = pedido.onerror = pedido.onblocked = () => r(undefined);
        })
    )
  );

beforeEach(async () => {
  vi.resetModules();
  // O motor agenda uma passada 1,5 s depois de guardar: aqui as passadas são pedidas à mão.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.stubEnv('VITE_MAIKE_API_URL', API);
  window.sessionStorage.clear();
  window.localStorage.clear();
  online = true;
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
  await apagarBancos();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const enviosDe = (srv, sufixo) => srv.chamadas.filter((c) => c.metodo === 'POST' && c.caminho.endsWith(sufixo));
const daTarefa = (lista) => lista.find((t) => t.id === ID);

describe('D-PROD-396 — ações da tarefa com e sem internet', () => {
  it('AO-01 com internet vai direto e volta a tarefa do servidor', async () => {
    const srv = servidor([TAREFA]);
    vi.stubGlobal('fetch', srv.fetch);
    const { api, motor } = await carregar();
    const r = await api.executarAcaoTarefa(TAREFA, { acao: 'iniciar' });
    expect(r.estado).toBe('enviado');
    expect(r.tarefa).toMatchObject({ id: ID, status: 'Em Andamento' });
    const [envio] = enviosDe(srv, '/acoes');
    expect(envio.caminho).toBe(`/lancamentos-tarefa/${ID}/acoes`);
    expect(Object.keys(envio.corpo).sort()).toEqual(['acao', 'data_evento', 'operation_id']);
    expect(envio.corpo.operation_id).toBe(r.operationId);
    expect((await motor.resumoDaFila()).itens).toEqual([]);
  });

  it('AO-02 sem internet: fica na fila, a lista já mostra o novo estado e sobe depois com o mesmo código', async () => {
    const srv = servidor([TAREFA]);
    vi.stubGlobal('fetch', srv.fetch);
    const { api, motor } = await carregar();
    expect(daTarefa(await api.listLancamentos()).status).toBe('Pendente');

    online = false;
    const r = await api.executarAcaoTarefa(TAREFA, { acao: 'iniciar' });
    expect(r.estado).toBe('aguardando');
    expect(r.tarefa).toMatchObject({ status: 'Em Andamento', _isOffline: true, _acoesAguardando: 1 });
    expect(r.tarefa.em_andamento_desde).toBeTruthy();
    expect(enviosDe(srv, '/acoes')).toHaveLength(0);
    const fila = await motor.resumoDaFila();
    expect(fila.itens.map((i) => [i.tipo, i.rotulo])).toEqual([['tarefa.acao', 'Tarefa CONSERTAR CERCA: Iniciar']]);
    expect(fila.itens[0].payload).toMatchObject({ tarefa_id: ID, acao: 'iniciar' });

    const semInternet = daTarefa(await api.listLancamentos());
    expect(semInternet).toMatchObject({ status: 'Em Andamento', _isOffline: true });

    online = true;
    await motor.sincronizar();
    const [envio] = enviosDe(srv, '/acoes');
    expect(envio.corpo.operation_id).toBe(r.operationId);
    expect(srv.tarefas.get(ID).status).toBe('Em Andamento');
    expect((await motor.resumoDaFila()).itens).toEqual([]);
    const depois = daTarefa(await api.listLancamentos());
    expect(depois.status).toBe('Em Andamento');
    expect(depois._isOffline).toBeUndefined();
  });

  it('AO-03 ações da mesma tarefa saem na ordem; o histórico vê as que aguardam', async () => {
    const srv = servidor([TAREFA]);
    vi.stubGlobal('fetch', srv.fetch);
    const { api, motor } = await carregar();
    await api.listLancamentos();
    online = false;
    let t = (await api.executarAcaoTarefa(TAREFA, { acao: 'iniciar' })).tarefa;
    t = (await api.executarAcaoTarefa(t, { acao: 'pausar', motivo: 'Choveu' })).tarefa;
    t = (await api.executarAcaoTarefa(t, { acao: 'retomar' })).tarefa;
    expect(t.status).toBe('Em Andamento');

    const lista = daTarefa(await api.listLancamentos());
    expect(lista).toMatchObject({ status: 'Em Andamento', _acoesAguardando: 3 });
    const aguardando = await api.acoesAguardandoDaTarefa(ID);
    expect(aguardando.map((a) => [a.acao, a.evento, a.motivo, a.estado])).toEqual([
      ['iniciar', 'Início', null, 'pendente'],
      ['pausar', 'Pausa', 'Choveu', 'pendente'],
      ['retomar', 'Retomada', null, 'pendente'],
    ]);
    expect(await api.acoesAguardandoDaTarefa('outra')).toEqual([]);

    online = true;
    await motor.sincronizar();
    expect(enviosDe(srv, '/acoes').map((c) => c.corpo.acao)).toEqual(['iniciar', 'pausar', 'retomar']);
    expect(enviosDe(srv, '/acoes')[1].corpo.motivo).toBe('Choveu');
    expect(await api.acoesAguardandoDaTarefa(ID)).toEqual([]);
  });

  it('AO-04 com internet e recusa: o erro volta com a mensagem do servidor; nada fica na fila', async () => {
    const srv = servidor([{ ...TAREFA, status: 'Em Andamento' }]);
    vi.stubGlobal('fetch', srv.fetch);
    const { api, motor } = await carregar();
    srv.recusar = { status: 403, code: 'TAREFA_SEM_PERMISSAO', message: 'você não pode fazer isso nesta tarefa' };
    const erro = await api.executarAcaoTarefa({ ...TAREFA, status: 'Em Andamento' }, { acao: 'pausar' }).catch((e) => e);
    expect(erro).toBeInstanceOf(Error);
    expect(api.mensagemDoErroDaTarefa(erro)).toBe('Você não pode fazer isso nesta tarefa');
    expect((await motor.resumoDaFila()).itens).toEqual([]);
    // a tela tinha a tarefa velha (Pendente), o servidor já está Em Andamento
    const velha = await api.executarAcaoTarefa(TAREFA, { acao: 'iniciar' }).catch((e) => e);
    expect(api.mensagemDoErroDaTarefa(velha)).toMatch(/^Não dá para iniciar uma tarefa em andamento/);
  });

  it('AO-05 conferência no aparelho: nada vai nem para a fila', async () => {
    const srv = servidor([TAREFA]);
    vi.stubGlobal('fetch', srv.fetch);
    const { api, motor } = await carregar();
    online = false;
    const semMotivo = await api.executarAcaoTarefa(TAREFA, { acao: 'cancelar', motivo: '   ' }).catch((e) => e);
    expect(semMotivo.cause.code).toBe('TAREFA_MOTIVO_OBRIGATORIO');
    expect(api.mensagemDoErroDaTarefa(semMotivo)).toBe('Para cancelar a tarefa, escreva o motivo');
    const semObs = await api.executarAcaoTarefa({ ...TAREFA, status: 'Em Andamento' }, { acao: 'concluir' }).catch((e) => e);
    expect(api.mensagemDoErroDaTarefa(semObs)).toBe('Para concluir a tarefa, escreva o que foi feito');
    const invalida = await api.executarAcaoTarefa({ ...TAREFA, status: 'Concluída' }, { acao: 'iniciar' }).catch((e) => e);
    expect(invalida.cause.code).toBe('TAREFA_TRANSICAO_INVALIDA');
    expect((await motor.resumoDaFila()).itens).toEqual([]);
    expect(srv.fetch).not.toHaveBeenCalled();
    // pausar sem motivo pode; concluir com observação e fotos leva tudo
    const pausa = await api.executarAcaoTarefa({ ...TAREFA, status: 'Em Andamento' }, { acao: 'pausar' });
    expect(pausa.estado).toBe('aguardando');
    const fim = await api.executarAcaoTarefa(pausa.tarefa, { acao: 'concluir', observacao: 'Cerca nova', fotos_adicionar: ['data:image/jpeg;base64,AAA'] });
    expect(fim.tarefa).toMatchObject({ status: 'Concluída', observacoes_conclusao: 'Cerca nova', fotos: ['data:image/jpeg;base64,AAA'] });
  });

  it('AO-06 comentário sem internet aparece com _aguardando e sobe com o id do aparelho', async () => {
    const srv = servidor([TAREFA]);
    srv.comentarios.push({ id: 'c-velho', tarefa_id: ID, autor_id: 'usr_2', autor_nome: 'Gerente', texto: 'Olhe a cerca', anexos: [], created_date: '2026-11-29T10:00:00.000Z' });
    vi.stubGlobal('fetch', srv.fetch);
    const { api, motor } = await carregar();
    expect((await api.listarComentariosTarefa(ID)).map((c) => c.id)).toEqual(['c-velho']);

    online = false;
    const audio = { tipo: 'audio', url: 'data:audio/webm;base64,AAAA', duracao_segundos: 12.4, tamanho_bytes: 2048, mime: 'audio/webm' };
    const r = await api.comentarTarefa(TAREFA, { texto: 'Feito o lado norte', anexos: [audio], autor_id: 'usr_1', autor_nome: 'Zé' });
    expect(r.estado).toBe('aguardando');
    expect(r.comentario).toMatchObject({ texto: 'Feito o lado norte', autor_nome: 'Zé', _aguardando: true });
    const lista = await api.listarComentariosTarefa(ID);
    expect(lista.map((c) => [c.id, Boolean(c._aguardando)])).toEqual([['c-velho', false], [r.comentario.id, true]]);
    expect(lista[1].anexos[0]).toMatchObject({ tipo: 'audio', url: audio.url, duracao_segundos: 12 });
    expect((await motor.resumoDaFila()).itens[0].rotulo).toBe('Tarefa CONSERTAR CERCA: comentário');

    online = true;
    await motor.sincronizar();
    const [envio] = enviosDe(srv, '/comentarios');
    expect(Object.keys(envio.corpo).sort()).toEqual(['anexos', 'id', 'operation_id', 'texto']);
    expect(envio.corpo.id).toBe(r.comentario.id);
    expect(Object.keys(envio.corpo.anexos[0]).sort()).toEqual(['duracao_segundos', 'mime', 'tamanho_bytes', 'tipo', 'url']);
    const depois = await api.listarComentariosTarefa(ID);
    expect(depois.map((c) => [c.id, Boolean(c._aguardando)])).toEqual([['c-velho', false], [r.comentario.id, false]]);

    // limites do aparelho (os mesmos do servidor)
    const vazio = await api.comentarTarefa(TAREFA, { texto: ' ' }).catch((e) => e);
    expect(api.mensagemDoErroDaTarefa(vazio)).toMatch(/^Escreva o comentário/);
    const longo = await api.comentarTarefa(TAREFA, { anexos: [{ ...audio, duracao_segundos: 181 }] }).catch((e) => e);
    expect(api.mensagemDoErroDaTarefa(longo)).toMatch(/3 minutos/);
  });

  it('AO-10 a lista que já tem as ações do aparelho não recebe a fila de novo (o mapa relê a cópia da lista)', async () => {
    const srv = servidor([{ ...TAREFA, status: 'Em Andamento', em_andamento_desde: '2026-11-30T10:00:00.000Z', trabalhado_segundos: 0 }]);
    vi.stubGlobal('fetch', srv.fetch);
    const { api } = await carregar();
    let t = daTarefa(await api.listLancamentos());
    online = false;
    t = (await api.executarAcaoTarefa(t, { acao: 'pausar' })).tarefa;
    t = (await api.executarAcaoTarefa(t, { acao: 'retomar' })).tarefa;
    const uma = await api.listLancamentos();
    const duas = await api.comAcoesDoAparelho(uma);
    expect(daTarefa(duas)).toEqual(daTarefa(uma));
    expect(daTarefa(duas)).toMatchObject({ status: 'Em Andamento', _acoesAguardando: 2 });
  });

  it('AO-11 comentário recusado não segura as ações da tarefa (o comentário é independente)', async () => {
    const srv = servidor([TAREFA]);
    vi.stubGlobal('fetch', srv.fetch);
    const { api, motor } = await carregar();
    await api.listLancamentos();
    online = false;
    await api.comentarTarefa(TAREFA, { texto: 'Lado norte' });
    const t = (await api.executarAcaoTarefa(TAREFA, { acao: 'iniciar' })).tarefa;
    online = true;
    srv.recusar = { status: 400, code: 'TAREFA_ANEXO_LIMITE', message: 'anexo grande demais' };
    await motor.sincronizar();
    expect(enviosDe(srv, '/acoes').map((c) => c.corpo.acao)).toEqual(['iniciar']);
    expect(srv.tarefas.get(ID).status).toBe('Em Andamento');
    expect(t.status).toBe('Em Andamento');
  });

  it('AO-07 tarefa criada sem internet: a ação espera a criação subir', async () => {
    const srv = servidor([]);
    vi.stubGlobal('fetch', srv.fetch);
    const { api, motor, rt } = await carregar();
    await api.listLancamentos();
    online = false;
    const criada = await api.createLancamento({ empresa_id: EMP, titulo: 'LIMPAR COCHO', coordenadas: { lat: -15, lng: -47 } });
    expect(criada._isOffline).toBe(true);
    const r = await api.executarAcaoTarefa({ ...criada, status: 'Pendente' }, { acao: 'iniciar' });
    expect(r.estado).toBe('aguardando');
    expect((await motor.resumoDaFila()).itens[0].payload.tarefa_id).toBe(criada.id);
    expect((await api.listLancamentos()).find((t) => t.id === criada.id)).toMatchObject({ status: 'Em Andamento', _isOffline: true });

    online = true;
    await motor.sincronizar();
    expect(enviosDe(srv, '/acoes')).toHaveLength(0);
    await rt.syncOfflineEntityQueue();
    await motor.sincronizar();
    const posts = srv.chamadas.filter((c) => c.metodo === 'POST').map((c) => c.caminho);
    expect(posts).toEqual(['/lancamentos-tarefa', `/lancamentos-tarefa/${criada.id}/acoes`]);
    expect(srv.tarefas.get(criada.id).status).toBe('Em Andamento');
  });

  it('AO-08 a edição na fila antiga vai antes da ação; a edição não manda o status', async () => {
    const srv = servidor([TAREFA]);
    vi.stubGlobal('fetch', srv.fetch);
    const { api, motor, rt } = await carregar();
    await api.listLancamentos();
    online = false;
    await api.updateLancamento(ID, { titulo: 'CONSERTAR CERCA NORTE', status: 'Em Andamento', versao_esperada: TAREFA.updated_date, historico_evento: 'Edição' });
    await api.executarAcaoTarefa(TAREFA, { acao: 'iniciar' });

    online = true;
    await motor.sincronizar();
    expect(enviosDe(srv, '/acoes')).toHaveLength(0);
    await rt.syncOfflineEntityQueue();
    await motor.sincronizar();
    const escritas = srv.chamadas.filter((c) => c.metodo !== 'GET');
    expect(escritas.map((c) => c.metodo)).toEqual(['PATCH', 'POST']);
    expect(escritas[0].corpo.status).toBeUndefined();
    expect(escritas[0].corpo.titulo).toBe('CONSERTAR CERCA NORTE');
    expect(srv.tarefas.get(ID)).toMatchObject({ titulo: 'CONSERTAR CERCA NORTE', status: 'Em Andamento' });

    // o que o app de antes deixou na fila (mudança de estado pela edição) ainda sobe com o status
    online = false;
    await api.updateLancamento(ID, { status: 'Concluída', historico_evento: 'Conclusão' });
    online = true;
    await rt.syncOfflineEntityQueue();
    expect(srv.chamadas.filter((c) => c.metodo === 'PATCH').at(-1).corpo.status).toBe('Concluída');
  });

  it('AO-09 excluir anexo sem internet: erro claro, nada é enviado', async () => {
    const srv = servidor([TAREFA]);
    vi.stubGlobal('fetch', srv.fetch);
    const { api } = await carregar();
    online = false;
    const erro = await api.excluirAnexoTarefa(ID, 'anexo-1').catch((e) => e);
    expect(api.mensagemDoErroDaTarefa(erro)).toMatch(/precisa de internet/);
    expect(srv.fetch).not.toHaveBeenCalled();
    online = true;
    await api.excluirAnexoTarefa(ID, 'anexo-1');
    expect(srv.chamadas.at(-1)).toMatchObject({ metodo: 'DELETE', caminho: `/lancamentos-tarefa/${ID}/anexos/anexo-1` });
  });
});

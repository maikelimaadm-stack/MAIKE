/**
 * D-PROD-741 — um módulo criado no MAK Studio usado no celular, com as peças REAIS do aplicativo: o cliente HTTP com a
 * cópia do aparelho, a sincronização incremental, o motor de envio e a porta do Studio. Do outro lado, as rotas reais no
 * Fastify; só o banco é de teste. O teste usa o que uma tela usaria (`usoDoStudio`), sem conhecer nenhum módulo no código.
 */
import 'fake-indexeddb/auto';
import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorHandler } from '../../backend/src/shared/errors/errorHandler.js';
import { AppError } from '../../backend/src/shared/errors/AppError.js';
import { registrarRotasDoStudio } from '../../backend/src/plataforma/studio/rotas.js';
import { CATALOGO_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/maike.js';
import { MODELOS_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/modelos/index.js';
import { guardarPecas, pecasDoModelo } from '../../compartilhado/makStudio/modelos.js';
import { criarConversaSimulada } from '../../compartilhado/makStudio/simulado/index.js';
import { criarArmazemEmMemoria, criarServicoDeDefinicoes } from '../../compartilhado/makStudio/servico/index.js';
import { checklist, comRecibo, saidaDeMadeira } from '../apoio/definicoesDeTeste.js';

const TODAS = ['visualizar', 'novo', 'editar', 'excluir', 'confirmar', 'cancelar', 'aprovar'];
const CODIGOS = { invalido: 'REQUEST_VALIDATION_FAILED', proibido: 'ACAO_NAO_PERMITIDA', nao_encontrado: 'PLATAFORMA_NAO_ENCONTRADO', conflito: 'PLATAFORMA_CONFLITO' };
const FOTO = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...Array(296).fill(7)]);
const cadastros = {
  bem_patrimonial: {
    m1: { id: 'm1', rotulo: 'Caminhão 12', ativo: true, dados: { placa: 'ABC1D23' }, listas: { combustiveis: ['p1'] } },
    m2: { id: 'm2', rotulo: 'Trator Ágil', ativo: true, dados: { placa: '' }, listas: { combustiveis: ['p1', 'p2'] } },
  },
  parceiro: { j1: { id: 'j1', rotulo: 'João Motorista', ativo: true, dados: {}, listas: {} }, s1: { id: 's1', rotulo: 'Serraria Boa', ativo: true, dados: {}, listas: {} } },
  produto: { p1: { id: 'p1', rotulo: 'Diesel S10', ativo: true, dados: {}, listas: {} }, p2: { id: 'p2', rotulo: 'Gasolina', ativo: true, dados: {}, listas: {} } },
};
let rede; let cairDepoisDeGravar; let chamadas; let relogio; let conta; let servidor; let defs; let pessoa; let armazem; let app; let fila; let uso; let motor; let quem;

const montarServidor = async () => {
  armazem = criarArmazemEmMemoria({ cadastros });
  let n = 0;
  const sistema = { catalogo: CATALOGO_DO_MAIKE, agora: () => new Date(relogio).toISOString(), novoId: () => `mod_${(n += 1)}`, transacao: (_c, fazer) => armazem.transacao(pessoa, fazer) };
  servidor = Fastify({ ajv: { customOptions: { removeAdditional: false } } });
  servidor.setErrorHandler(errorHandler);
  servidor.decorate('autenticar', async () => {});
  await registrarRotasDoStudio(servidor, {
    sistema, exigirLigado: async () => {}, guardas: { ver: undefined, configurar: undefined, publicar: undefined }, fontes: async () => [],
    recusa: (motivo, mensagem, _campo, { especie = 'invalido', detalhes = {} } = {}) => new AppError(CODIGOS[especie], mensagem, { details: { ...detalhes, motivo } }),
  });
  defs = comRecibo(criarServicoDeDefinicoes(sistema));
};
const rotear = async (url, init) => {
  if (!rede) throw new TypeError('Failed to fetch');
  const u = new URL(String(url));
  const caminho = `${u.pathname.replace('/api/native', '')}${u.search}`;
  chamadas.push(`${init?.method ?? 'GET'} ${caminho}`);
  const r = await servidor.inject({ method: init?.method ?? 'GET', url: caminho, ...(init?.body ? { payload: init.body, headers: { 'content-type': 'application/json' } } : {}) });
  if (cairDepoisDeGravar && init?.method === 'POST' && caminho === '/studio/registros') { cairDepoisDeGravar = false; throw new TypeError('Failed to fetch'); }
  return { ok: r.statusCode < 300, status: r.statusCode, text: async () => r.body, json: async () => r.json(), headers: { get: () => 'application/json' } };
};
/** Abre o aplicativo: o código carrega do zero; ficam a cópia (IndexedDB) e a fila, como no celular. */
const abrirApp = async () => {
  vi.resetModules();
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.sintetico', { lembrar: true });
  (await import('@/lib/offline/offlineTenant')).setOfflineTenant(conta);
  motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
  if (!fila) fila = (await import('@/lib/offline/sincronizacao/filaDeEnvio')).criarFilaEmMemoria();
  motor.configurarMotorDeSincronizacao({ porta: fila, agora: () => relogio, online: () => rede, sorteio: () => 0 });
  motor.definirSessaoDaFila({ cliente_id: conta, usuario_id: 'usr_1' });
  uso = (await import('@/makStudio/porta/usoNoMaike.js')).usoDoStudio;
  app = await import('@/apis/offline/offlineApi.js');
};
const sincronizar = async () => { relogio += 10 * 60 * 1000; await motor.sincronizar(); };
const publicar = async (documento, para = 'teste') => {
  const { definicao: d } = await defs.criar(pessoa, { documento });
  const testada = (await defs.publicar(pessoa, { id: d.id, versao: 1, para: 'teste' })).definicao;
  return para === 'todos' ? (await defs.publicar(pessoa, { id: d.id, versao: testada.versao, para: 'todos' })).definicao : testada;
};
const abrir = async (id) => (await uso.disponiveis(quem)).find((x) => x.id === id);
const salvar = async (m, o) => { relogio += 1000; return uso.salvar(m, quem, o); };
const carga = { c_motorista: 'João', c_especie: 'o_teca', c_quantidade: '30.5', c_preco: '250.10', c_destino: 'Serraria' };
const noBanco = () => Object.values(armazem.ver('cli_1').registros);

beforeEach(async () => {
  vi.stubEnv('VITE_MAIKE_API_URL', 'https://backend.exemplo.invalido');
  vi.stubGlobal('fetch', vi.fn(rotear));
  window.localStorage.clear();
  rede = true; cairDepoisDeGravar = false; chamadas = []; fila = null; relogio = Date.parse('2026-12-22T12:00:00Z'); conta = `cli_${Math.random().toString(36).slice(2, 10)}`;
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => rede });
  pessoa = { clienteId: 'cli_1', usuario: { id: 'usr_1', rotulo: 'Ana' }, construtor: ['visualizar', 'configurar', 'publicar'], podeNaEmpresa: () => true, acoesDoModulo: () => TODAS, gruposDoModulo: () => null, hoje: (_e, i) => i.slice(0, 10) };
  quem = { empresa_id: 'e1', ambiente: 'teste', hoje: '2026-12-22', usuario: pessoa.usuario };
  await montarServidor();
  await abrirApp();
});
afterEach(async () => { await servidor.close(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('MAK Studio no celular', () => {
  it('prepara com internet; sem ela abre, escolhe cadastro, cria com foto, altera e confirma; reabre; volta o sinal e sobe uma vez só', async () => {
    const d = await publicar(saidaDeMadeira());
    expect(await uso.preparar(quem)).toEqual({ total: 2, vieram: 2 });
    rede = false;
    await abrirApp();
    const m = await abrir(d.id);
    const veiculos = await uso.opcoes(m, quem, { campo_id: 'c_veiculo', busca: 'caminhao' });
    expect(veiculos.itens.map((x) => x.id)).toEqual(['m1']);
    const { entrada, copias } = uso.escolher(m, 'c_veiculo', veiculos.itens[0], {});
    const foto = uso.novaFoto(new Blob([FOTO], { type: 'image/jpeg' }), 'carga.jpg');
    const criado = await salvar(m, { acao: 'criar', entrada: { ...carga, ...entrada, c_foto: [foto.valor] }, copias, arquivos: [foto.arquivo] });
    expect(criado).toMatchObject({ ok: true, estado: 'aguardando' });
    const id = criado.registro_id;
    expect(await uso.registro(m, quem, id)).toMatchObject({ numero: null, _estado: 'local', valores: { c_placa: 'ABC1D23', c_total: '7628.05', c_data: '2026-12-22' } });
    await salvar(m, { acao: 'alterar', registro: await uso.registro(m, quem, id), entrada: { c_quantidade: '31' } });
    expect(await salvar(m, { acao: 'confirmar', registro: await uso.registro(m, quem, id) })).toMatchObject({ ok: false, codigo: 'sem_internet' });
    expect((await uso.foto(m, quem, id, foto.valor.arquivo_id)).conteudo.size).toBe(300);
    expect(await uso.lista(m, quem, { busca: 'serraria', com_totais: true })).toMatchObject({ ok: true, em: 'aparelho', quantidade: 1, totais: {}, registros: [{ id, valores: { c_quantidade: '31' } }] });

    await abrirApp();
    expect((await uso.lista(m, quem)).registros).toHaveLength(1);
    rede = true;
    cairDepoisDeGravar = true;
    await sincronizar();
    await sincronizar();
    await sincronizar();
    expect(chamadas.filter((c) => c === 'POST /studio/registros')).toHaveLength(3);
    expect(noBanco()).toMatchObject([{ id, numero: 1, versao: 2, valores: { c_quantidade: '31', c_placa: 'ABC1D23', c_veiculo: { id: 'm1', rotulo: 'Caminhão 12' } } }]);
    expect((await uso.lista(m, quem)).registros).toMatchObject([{ id, numero: 1, _estado: 'sincronizado' }]);
    expect(await uso.foto(m, quem, id, foto.valor.arquivo_id)).toMatchObject({ mime: 'image/jpeg', tamanho: 300 });
    expect((await motor.resumoDaFila()).itens).toEqual([]);
  });

  it('a lista do aparelho anda pelo que mudou, e sem internet abre mesmo antes de o módulo ser conhecido', async () => {
    const d = await publicar(saidaDeMadeira());
    const m = await abrir(d.id);
    for (let i = 0; i < 3; i += 1) await salvar(m, { acao: 'criar', entrada: { ...carga, c_destino: `Destino ${i}` } });
    await uso.lista(m, quem);
    relogio += 5 * 60 * 1000;
    chamadas = [];
    await salvar(m, { acao: 'alterar', registro: (await uso.lista(m, quem)).registros[0], entrada: { c_destino: 'Porto' } });
    expect((await uso.lista(m, quem, { busca: 'porto' })).registros).toHaveLength(1);
    const daLista = chamadas.filter((c) => c.includes('/studio/aparelho/'));
    expect(daLista.every((c) => c.includes('/mudancas'))).toBe(true);
    expect(daLista.some((c) => c.includes('desde='))).toBe(true);
    rede = false;
    await abrirApp();
    expect((await uso.lista(await abrir(d.id), quem, { ordem: { campo: 'numero', direcao: 'asc' }, limite: 2 }))).toMatchObject({ quantidade: 3, registros: [{ numero: 1 }, { numero: 2 }] });
  });

  it('a sincronização do aplicativo não pede nada do Studio a quem nunca o abriu; a quem abriu, traz tudo e tira o que saiu', async () => {
    const d = await publicar(checklist());
    const daEmpresa = async () => (await (await import('@/lib/offline/respostasOffline')).listarCaminhosGuardados(conta)).filter((c) => c.startsWith('/studio/')).map((c) => c.replace(/x[a-z0-9]+\/registros/, '/registros'));
    await app.baixarLeiturasDasTelas('e1');
    expect(chamadas.filter((c) => c.includes('/studio/'))).toEqual([]);
    await abrir(d.id);
    await app.baixarLeiturasDasTelas('e1');
    const lista = (v) => `/studio/aparelho/e1/teste/${d.id}/v${v}/registros`;
    const opcoes = `/studio/opcoes?modulo_id=${d.id}&empresa_id=e1&ambiente=teste&campo_id=c_maquina`;
    expect((await daEmpresa()).sort()).toEqual([lista(1), '/studio/disponiveis?empresa_id=e1&ambiente=teste', opcoes].sort());

    const nova = (await defs.alterar(pessoa, { id: d.id, versao: d.versao, alteracoes: [{ op: 'adicionar_campo', campo: { id: 'c_nota', tipo: 'texto_curto', rotulo: 'Nota' } }] })).definicao;
    const v2 = (await defs.publicar(pessoa, { id: d.id, versao: nova.versao, para: 'teste' })).definicao;
    await app.baixarLeiturasDasTelas('e1');
    expect((await daEmpresa()).sort()).toEqual([lista(2), '/studio/disponiveis?empresa_id=e1&ambiente=teste', opcoes].sort());

    await defs.mudarSituacao(pessoa, { id: d.id, versao: v2.versao, situacao: 'desativado' });
    await app.baixarLeiturasDasTelas('e1');
    expect(await daEmpresa()).toEqual(['/studio/disponiveis?empresa_id=e1&ambiente=teste']);
  });

  it('dois celulares: o segundo vê o conflito com o motivo, decide e nada se perde', async () => {
    const d = await publicar(saidaDeMadeira());
    const m = await abrir(d.id);
    const { registro_id: id } = await salvar(m, { acao: 'criar', entrada: carga });
    const visto = await uso.registro(m, quem, id);
    rede = false;
    await salvar(m, { acao: 'alterar', registro: visto, entrada: { c_destino: 'Porto' } });
    rede = true;
    const r = await servidor.inject({ method: 'POST', url: '/studio/registros', payload: { operation_id: 'outro-celular', acao: 'alterar', modulo_id: d.id, versao_definicao: 1, empresa_id: 'e1', ambiente: 'teste', registro_id: id, versao_registro: 1, valores: { c_destino: 'Usina' } } });
    expect(r.statusCode).toBe(200);
    await sincronizar();
    const naTela = await uso.registro(m, quem, id);
    expect(naTela).toMatchObject({ _estado: 'em_conflito', valores: { c_destino: 'Usina' } });
    expect(naTela._motivo).toMatch(/mudado por outra pessoa/);
    expect(await motor.tentarDeNovo(naTela._operacao)).toBe(true);
    await sincronizar();
    expect(noBanco()).toMatchObject([{ versao: 3, valores: { c_destino: 'Porto' } }]);
    // Com internet, a recusa volta na hora para quem está na tela, e não fica na fila.
    expect(await salvar(m, { acao: 'alterar', registro: visto, entrada: { c_destino: 'Longe' } })).toMatchObject({ ok: false, codigo: 'registro_desatualizado', detalhes: { versao: 3 } });
    expect((await motor.resumoDaFila()).itens).toEqual([]);
  });

  it('recusado depois de feito sem internet: continua à vista no aparelho, com o motivo', async () => {
    const d = await publicar(saidaDeMadeira());
    const m = await abrir(d.id);
    rede = false;
    const { registro_id: id } = await salvar(m, { acao: 'criar', entrada: carga });
    await defs.mudarSituacao(pessoa, { id: d.id, versao: d.versao, situacao: 'desativado' });
    rede = true;
    await sincronizar();
    rede = false;
    expect(await uso.registro(m, quem, id)).toMatchObject({ _estado: 'rejeitado', valores: { c_destino: 'Serraria' } });
    expect((await uso.registro(m, quem, id))._motivo).toMatch(/não está disponível/);
  });

  it('confere antes de sair: obrigatório, permissão, campo que a pessoa só vê e o que o módulo não deixa fazer sem internet', async () => {
    const documento = { ...saidaDeMadeira(), offline: { criar: true, editar: false, anexos: false } };
    const d = await publicar(documento);
    pessoa = { ...pessoa, acoesDoModulo: () => ['visualizar', 'novo', 'editar'], gruposDoModulo: () => ({ g_valores: 'ver' }) };
    const m = await abrir(d.id);
    expect(await salvar(m, { acao: 'criar', entrada: { c_motorista: 'Ana' } })).toMatchObject({ ok: false, codigo: 'registro_invalido', erros: [{ campo: 'c_especie' }, { campo: 'c_quantidade' }] });
    expect(await salvar(m, { acao: 'criar', entrada: carga })).toMatchObject({ ok: false, erros: [{ campo: 'c_preco', codigo: 'sem_permissao_campo' }] });
    const { c_preco: _p, ...semPreco } = carga;
    const feito = await salvar(m, { acao: 'criar', entrada: semPreco });
    expect(feito).toMatchObject({ ok: true, estado: 'enviado', registro: { numero: 1 } });
    const r = await uso.registro(m, quem, feito.registro_id);
    expect(await salvar(m, { acao: 'excluir', registro: r })).toMatchObject({ codigo: 'acao_nao_permitida' });
    rede = false;
    expect(await salvar(m, { acao: 'alterar', registro: r, entrada: { c_destino: 'X' } })).toMatchObject({ codigo: 'sem_internet' });
    const foto = uso.novaFoto(new Blob([FOTO], { type: 'image/jpeg' }), 'a.jpg');
    expect(await salvar(m, { acao: 'criar', entrada: { ...semPreco, c_foto: [foto.valor] }, arquivos: [foto.arquivo] })).toMatchObject({ codigo: 'sem_internet' });
    // Pelo aplicativo que só funciona com internet, nem criar.
    quem = { ...quem, aplicativo: { id: 'app1', tipo: 'aplicativo', versao: 1, acoes: ['visualizar'], documento: { funcionamento: 'online' } } };
    expect(await salvar(m, { acao: 'criar', entrada: semPreco })).toMatchObject({ codigo: 'sem_internet' });
  });

  it('a busca no servidor alcança o que não está na cópia; o combustível segue a máquina escolhida', async () => {
    const documento = checklist();
    documento.campos.push({ id: 'c_combustivel', tipo: 'vinculo', alvo: 'produto', rotulo: 'Combustível', restrito_por: { vinculo: 'c_maquina', lista: 'combustiveis' } });
    documento.offline = { dados: { recorte: 'empresa', dias: 7 } };
    documento.campos[1].filtro = true;
    const d = await publicar(documento);
    const m = await abrir(d.id);
    const itens = [{ linha_id: 'l1', valores: { i_item: 'Óleo', i_ok: true } }];
    const antigo = await salvar(m, { acao: 'criar', entrada: { c_maquina: { id: 'm1', rotulo: 'Caminhão 12' }, c_horimetro: '10', c_itens: itens } });
    relogio += 30 * 86_400_000;
    await salvar(m, { acao: 'criar', entrada: { c_maquina: { id: 'm2', rotulo: 'Trator Ágil' }, c_horimetro: '20', c_itens: itens } });
    expect(await uso.lista(m, quem)).toMatchObject({ em: 'aparelho', completo: false, quantidade: 1 });
    expect(await uso.lista(m, quem, { em: 'servidor', com_totais: true, filtros: [{ campo: 'c_horimetro', op: 'menor_igual', valor: '10' }] })).toMatchObject({ ok: true, em: 'servidor', quantidade: 1, registros: [{ numero: 1, _estado: 'sincronizado' }] });
    expect(await uso.registro(m, quem, antigo.registro_id)).toMatchObject({ numero: 1, _estado: 'sincronizado' });
    expect(await uso.registro(m, quem, '00000000-0000-4000-8000-000000000000')).toBeNull();
    expect(await uso.lista(m, quem, { filtros: [{ campo: 'c_itens', op: 'igual', valor: 'x' }] })).toMatchObject({ ok: false, codigo: 'filtro_invalido' });
    const servem = async (id) => (await uso.opcoes(m, quem, { campo_id: 'c_combustivel', valores: { c_maquina: { id } } })).itens.map((x) => x.id);
    expect([await servem('m1'), await servem('m2')]).toEqual([['p1'], ['p1', 'p2']]);
  });
});

/**
 * A demonstração pedida: os dois aplicativos, do pedido até o registro velho aberto na versão nova. O que é de verdade
 * aqui: definição, rotas, cópia, fila, sincronização e versões. Simulado: a conversa (regras escritas) e o efeito nos
 * outros módulos (o pedido é gravado; nada é lançado).
 */
describe('demonstração dos aplicativos', () => {
  const pelaRede = async (method, url, payload) => {
    const r = await servidor.inject({ method, url, payload });
    if (r.statusCode >= 300) throw Object.assign(new Error(r.json().message ?? r.body), { status: r.statusCode });
    return r.json();
  };
  const servico = { criar: (p) => pelaRede('POST', '/studio/definicoes', p), alterar: ({ id, ...p }) => pelaRede('PATCH', `/studio/definicoes/${id}`, p) };
  const testar = async (d) => (await pelaRede('POST', `/studio/definicoes/${d.id}/publicar`, { operation_id: `publicar-${d.id}-${d.versao}`, versao: d.versao, para: 'teste' })).definicao;
  const registroNoServidor = (d, id) => pelaRede('GET', `/studio/registros/${id}?modulo_id=${d.id}&empresa_id=e1&ambiente=teste`);
  const conversar = (falas, mesa) => {
    const c = criarConversaSimulada({ hoje: '2026-12-22', modelos: MODELOS_DO_MAIKE, catalogo: CATALOGO_DO_MAIKE, podeAbrir: () => true });
    let m = mesa ? c.abrir(mesa) : c.mesa();
    let resposta;
    for (const f of falas) { ({ mesa: m, resposta } = c.dizer(m, f)); expect([f, resposta.perguntas, resposta.nao_da]).toEqual([f, [], []]); }
    return { pecas: c.paraGuardar(m), resposta };
  };
  /** Entra pelo aplicativo, como a pessoa faria. */
  const entrar = async () => {
    const tudo = await uso.disponiveis(quem);
    const aplicativo = tudo.find((x) => x.tipo === 'aplicativo');
    quem = { ...quem, aplicativo };
    return tudo.find((x) => x.id === aplicativo.documento.itens[0].modulo);
  };

  it('App 01, Saída de madeira: nasce da conversa, funciona sem sinal, sobe uma vez, pede aprovação e muda de versão sem perder o antigo', async () => {
    const { pecas, resposta } = conversar(['Crie um aplicativo offline de saída de madeira', 'Adicione um campo de comprador', 'Coloque o comprador antes do destino']);
    expect(resposta).toMatchObject({ simulado: true, modelo: null, proposta: { efeitos_simulados: ['Gerar receita no Financeiro'] } });
    expect(resposta.proposta.pecas.flatMap((p) => p.falta_para_publicar)).toEqual([]);
    const [modulo, aplicativo] = await guardarPecas(servico, { operation_id: 'app01-guardar', pecas });
    expect((await pelaRede('GET', '/studio/definicoes')).definicoes.map((x) => x.situacao)).toEqual(['rascunho', 'rascunho']);
    expect(await uso.disponiveis(quem)).toEqual([]);
    const v1 = await testar(modulo.definicao);
    await testar(aplicativo.definicao);

    expect(await uso.preparar(quem)).toEqual({ total: 5, vieram: 5 });
    rede = false;
    await abrirApp();
    let m = await entrar();
    const [veiculo] = (await uso.opcoes(m, quem, { campo_id: 'c_veiculo' })).itens;
    const [motorista, comprador] = (await uso.opcoes(m, quem, { campo_id: 'c_motorista' })).itens;
    const { entrada, copias } = uso.escolher(m, 'c_veiculo', veiculo, {});
    const foto = uso.novaFoto(new Blob([FOTO], { type: 'image/jpeg' }), 'carga.jpg');
    const carga01 = { ...entrada, c_motorista: motorista, c_comprador: comprador, c_especie: 'o_teca', c_quantidade: '61.5', c_preco: '250.10', c_destino: 'Serraria', c_posicao: { lat: -15.6, lng: -56.1, precisao_m: 8 }, c_obs: 'estrada molhada' };
    const criado = await salvar(m, { acao: 'criar', entrada: { ...carga01, c_foto: [foto.valor] }, copias, arquivos: [foto.arquivo] });
    expect(criado).toMatchObject({ ok: true, estado: 'aguardando' });
    await abrirApp();
    m = await entrar();
    expect((await uso.lista(m, quem)).registros).toMatchObject([{ id: criado.registro_id, numero: null, _estado: 'local', valores: { c_total: '15381.15', c_placa: 'ABC1D23', c_responsavel: { id: 'usr_1' } } }]);
    rede = true;
    cairDepoisDeGravar = true;
    for (let i = 0; i < 3; i += 1) await sincronizar();
    expect(noBanco()).toHaveLength(1);

    const confirmado = await salvar(m, { acao: 'confirmar', registro: await uso.registro(m, quem, criado.registro_id) });
    expect(confirmado).toMatchObject({ ok: true, registro: { numero: 1, situacao: 'aguardando_aprovacao' } });
    expect((await registroNoServidor(v1, criado.registro_id)).efeitos).toEqual([]);
    await salvar(m, { acao: 'aprovar', registro: await uso.registro(m, quem, criado.registro_id) });
    expect(await registroNoServidor(v1, criado.registro_id)).toMatchObject({ registro: { situacao: 'confirmado', versao_criacao: 1 }, efeitos: [{ tipo: 'financeiro.receita', modo: 'simulado', estado: 'simulado', pedido: { valor: '15381.15', descricao: 'Venda de madeira' } }] });

    // Versão 2, também pela conversa: o campo que saiu continua no registro antigo; o novo só é cobrado dali em diante.
    const { pecas: ajuste, resposta: r2 } = conversar(['Adicione um campo de nota fiscal obrigatório', 'Retire as observações'], [{ chave: 'saidas', id: v1.id, versao: v1.versao, documento: v1.rascunho, publicados: v1.rascunho.campos.map((c) => c.id) }]);
    expect(r2.proposta.pecas[0].mudancas.map((x) => x.nivel)).toEqual(expect.arrayContaining(['atencao']));
    const [mudado] = await guardarPecas(servico, { operation_id: 'app01-ajustar', pecas: ajuste });
    const v2 = await testar(mudado.definicao);
    expect(v2).toMatchObject({ id: v1.id, versao_teste: 2 });
    m = await entrar();
    expect(m).toMatchObject({ versao: 2 });
    expect((await uso.lista(m, quem)).registros).toMatchObject([{ id: criado.registro_id, numero: 1, versao_criacao: 1, valores: { c_destino: 'Serraria', c_obs: 'estrada molhada' } }]);
    expect(await salvar(m, { acao: 'criar', entrada: { ...carga01, c_obs: undefined } })).toMatchObject({ ok: false, erros: [{ campo: 'c_nota_fiscal', codigo: 'obrigatorio' }] });
    expect(await salvar(m, { acao: 'criar', entrada: { ...carga01, c_obs: undefined, c_nota_fiscal: '123' } })).toMatchObject({ ok: true, registro: { numero: 2, versao_criacao: 2 } });
  });

  it('App 02, Checklist de máquinas: sai do modelo, já vem com as verificações, e o problema vira pedido de manutenção; dá para escolher como funciona sem internet', async () => {
    const [modulo, aplicativo] = await guardarPecas(servico, { operation_id: 'app02-guardar', pecas: pecasDoModelo(MODELOS_DO_MAIKE.find((x) => x.id === 'checklist-de-maquinas')) });
    const d = await testar(modulo.definicao);
    const app1 = await testar(aplicativo.definicao);
    await uso.preparar(quem);
    rede = false;
    await abrirApp();
    let m = await entrar();
    const itens = m.documento.campos.find((c) => c.id === 'c_itens').padrao;
    expect(itens).toHaveLength(8);
    const maquina = { id: 'm2', rotulo: 'Trator Ágil' };
    const verificado = itens.map((l) => ({ ...l, valores: { ...l.valores, i_ok: l.linha_id !== 'v_oleo' } }));
    expect(await salvar(m, { acao: 'criar', entrada: { c_maquina: maquina, c_horimetro: '1520.5', c_itens: verificado } })).toMatchObject({ ok: false, erros: [{ campo: 'c_itens', linha: 'v_oleo', item: 'i_problema' }, { campo: 'c_manutencao' }] });
    verificado[0].valores.i_problema = 'abaixo do mínimo';
    const { registro_id: id } = await salvar(m, { acao: 'criar', entrada: { c_maquina: maquina, c_horimetro: '1520.5', c_itens: verificado, c_manutencao: 'Completar o óleo e procurar vazamento' } });
    const certo = await salvar(m, { acao: 'criar', entrada: { c_maquina: { id: 'm1', rotulo: 'Caminhão 12' }, c_horimetro: '88', c_itens: itens.map((l) => ({ ...l, valores: { ...l.valores, i_ok: true } })) } });
    await abrirApp();
    m = await entrar();
    expect((await uso.lista(m, quem)).registros.map((r) => r.valores.c_problemas).sort()).toEqual(['0', '1']);
    rede = true;
    await sincronizar();
    await sincronizar();
    expect(noBanco()).toHaveLength(2);
    for (const x of [id, certo.registro_id]) expect(await salvar(m, { acao: 'confirmar', registro: await uso.registro(m, quem, x) })).toMatchObject({ ok: true, registro: { situacao: 'confirmado' } });
    expect((await registroNoServidor(d, id)).efeitos).toMatchObject([{ tipo: 'manutencao.tarefa', modo: 'simulado', pedido: { maquina: { id: 'm2' }, descricao: 'Completar o óleo e procurar vazamento' } }]);
    expect((await registroNoServidor(d, certo.registro_id)).efeitos).toEqual([]);

    // A pessoa muda o aplicativo para só com internet: publica, o celular recebe, e sem sinal ele não deixa lançar.
    const { pecas } = conversar(['Quero que funcione só com internet'], [
      { chave: 'checklists', id: d.id, versao: d.versao, documento: d.rascunho }, { chave: 'aplicativo', id: app1.id, versao: app1.versao, documento: app1.rascunho },
    ]);
    const [mudado] = await guardarPecas(servico, { operation_id: 'app02-online', pecas });
    await testar(mudado.definicao);
    m = await entrar();
    rede = false;
    expect(await salvar(m, { acao: 'criar', entrada: { c_maquina: maquina, c_horimetro: '1', c_itens: itens } })).toMatchObject({ ok: false, codigo: 'sem_internet' });
  });

  it('guardar um modelo: se a internet cai entre o módulo e o aplicativo, repetir continua de onde parou', async () => {
    const pecas = pecasDoModelo(MODELOS_DO_MAIKE[0], { nome: 'Cargas de teca' });
    let quantas = 0;
    const caindo = { ...servico, criar: async (p) => { quantas += 1; if (quantas === 2) throw new TypeError('Failed to fetch'); return servico.criar(p); } };
    await expect(guardarPecas(caindo, { operation_id: 'modelo-caiu', pecas })).rejects.toThrow('Failed to fetch');
    const feitas = await guardarPecas(servico, { operation_id: 'modelo-caiu', pecas });
    expect((await pelaRede('GET', '/studio/definicoes')).definicoes.map((x) => [x.tipo, x.nome])).toEqual([['modulo', 'Cargas de teca'], ['aplicativo', 'Cargas de teca']]);
    expect(feitas[1].definicao.rascunho.itens[0].modulo).toBe(feitas[0].definicao.id);
  });
});

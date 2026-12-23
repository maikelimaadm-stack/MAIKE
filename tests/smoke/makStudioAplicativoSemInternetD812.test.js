/**
 * D-PROD-812 — o aplicativo sem internet, de ponta a ponta, com as peças REAIS do aparelho (cópia, fila, motor e porta do Studio) e as
 * rotas reais do servidor; só o banco é de teste. Fotos só no Wi-Fi, sincronização pela pessoa e aparelho dividido.
 */
import 'fake-indexeddb/auto';
import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorHandler } from '../../backend/src/shared/errors/errorHandler.js';
import { AppError } from '../../backend/src/shared/errors/AppError.js';
import { registrarRotasDoStudio } from '../../backend/src/plataforma/studio/rotas.js';
import { CATALOGO_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/maike.js';
import { criarArmazemEmMemoria, criarServicoDeDefinicoes } from '../../compartilhado/makStudio/servico/index.js';
import { comRecibo } from '../apoio/definicoesDeTeste.js';

const TODAS = ['visualizar', 'novo', 'editar', 'excluir', 'confirmar', 'cancelar', 'aprovar'];
const CODIGOS = { invalido: 'REQUEST_VALIDATION_FAILED', proibido: 'ACAO_NAO_PERMITIDA', nao_encontrado: 'PLATAFORMA_NAO_ENCONTRADO', conflito: 'PLATAFORMA_CONFLITO' };
const FOTO = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...Array(296).fill(7)]);
const cadastros = {};
let rede; let cairDepoisDeGravar; let chamadas; let relogio; let conta; let servidor; let defs; let pessoa; let armazem; let app; let fila; let uso; let motor; let quem; let conexao;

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
  motor.definirSessaoDaFila({ cliente_id: conta, usuario_id: pessoa.usuario.id });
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
const noBanco = () => Object.values(armazem.ver('cli_1').registros);

beforeEach(async () => {
  conexao = undefined;
  Object.defineProperty(window.navigator, 'connection', { configurable: true, get: () => (conexao ? { type: conexao } : undefined) });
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

const PASSOS = [{ de: 'o_pedido', para: 'o_carregado' }];
const saida = (offline = {}, mais = {}) => ({
  formato: 1, tipo: 'modulo', nome: 'Saída', nome_plural: 'Saídas', titulo: ['c_nome'], grupos_acesso: [{ id: 'g_custo', nome: 'Custos' }],
  campos: [
    { id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome', obrigatorio: true, pesquisa: true },
    { id: 'c_peso', tipo: 'inteiro', rotulo: 'Peso' },
    { id: 'c_foto', tipo: 'foto', rotulo: 'Fotografia', obrigatorio: true, limite: 3 },
    { id: 'c_assina', tipo: 'assinatura', rotulo: 'Assinatura' },
    { id: 'c_itens', tipo: 'subtabela', rotulo: 'Itens', campos: [{ id: 'i_produto', tipo: 'texto_curto', rotulo: 'Produto', obrigatorio: true }, { id: 'i_qtd', tipo: 'inteiro', rotulo: 'Quantos' }] },
    { id: 'c_total', tipo: 'totalizador', rotulo: 'Total', casas: 0, filtro: true, total: { itens: 'c_itens', campo: 'i_qtd' } },
    { id: 'c_etapa', tipo: 'situacao', rotulo: 'Etapa', opcoes: [{ id: 'o_pedido', rotulo: 'Pedido' }, { id: 'o_carregado', rotulo: 'Carregado' }] },
    { id: 'c_onde', tipo: 'ponto_geografico', rotulo: 'Onde' }, { id: 'c_codigo', tipo: 'codigo_lido', rotulo: 'Código da carga' },
    { id: 'c_custo', tipo: 'monetario', rotulo: 'Custo', grupo_acesso: 'g_custo' },
  ],
  telas: { listagem: { totais: ['c_total'] } },
  fluxo: { confirmacao: true, etapas: { campo: 'c_etapa', inicial: 'o_pedido', passagens: PASSOS } }, offline: { confirmar: true, excluir: true, ...offline }, ...mais,
});
const aplicativo = (modulo, mais = {}) => ({ formato: 1, tipo: 'aplicativo', nome: 'Campo', icone: 'patrimonio', itens: [{ id: 'a_saidas', modulo }, { id: 'a_mapa', tela: 'MapaGeral' }], acoes_rapidas: [{ id: 'q_nova', item: 'a_saidas', acao: 'novo' }], plataformas: ['web', 'android'], funcionamento: 'hibrido', ...mais });
const foto = (nome = 'carga.jpg') => { const f = uso.novaFoto(new Blob([FOTO], { type: 'image/jpeg' }), nome); return { ...f, id: f.valor.arquivo_id }; };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(92).fill(3)]);
const assinatura = () => uso.novaFoto(new Blob([PNG], { type: 'image/png' }), 'assinatura.png');
const arquivos = () => Object.keys(armazem.ver('cli_1').arquivos);
const posts = () => chamadas.filter((c) => c === 'POST /studio/registros').length;
const esperando = async () => (await motor.resumoDaFila()).itens;
/** O "Enviar agora" da tela, sem os outros trabalhos do aplicativo. */
const mandar = async (o) => { (await import('@/lib/offline/sincronizacao/pedidosDaPessoa')).pedirEnvio((await esperando()).map((i) => i.id), o); await sincronizar(); await sincronizar(); };
const entrarComo = async (id, rotulo, mais = {}) => { pessoa = { ...pessoa, usuario: { id, rotulo }, gruposDoModulo: () => null, acoesDoModulo: () => TODAS, ...mais }; quem = { ...quem, usuario: pessoa.usuario }; await abrirApp(); };

describe('de ponta a ponta sem internet', () => {
  it('abre o aplicativo sem rede, lança com foto, itens, etapa e assinatura; volta a rede e tudo está uma vez só no servidor', async () => {
    const d = await publicar(saida());
    const app = await publicar(aplicativo(d.id));
    await uso.preparar(quem);
    rede = false;
    await abrirApp();
    const [m, a] = [await abrir(d.id), await abrir(app.id)];
    expect(a.documento.itens.map((i) => i.id)).toEqual(['a_saidas', 'a_mapa']);
    quem = { ...quem, aplicativo: a };
    const [f, s] = [foto(), assinatura()];
    const criado = await salvar(m, {
      acao: 'criar', arquivos: [f.arquivo, s.arquivo],
      entrada: { c_nome: 'Carga 1', c_foto: [f.valor], c_assina: [s.valor], c_itens: [{ linha_id: 'l1', valores: { i_produto: 'Teca', i_qtd: '3' } }, { linha_id: 'l2', valores: { i_produto: 'Sal', i_qtd: '4' } }], c_onde: { lat: -15.6, lng: -56.1 }, c_codigo: '7891000100103' },
    });
    expect(criado).toMatchObject({ ok: true, estado: 'aguardando' });
    const id = criado.registro_id;
    expect(await salvar(m, { acao: 'passar', registro: await uso.registro(m, quem, id), etapa: 'o_carregado' })).toMatchObject({ ok: true });
    expect(await uso.resumo(m, quem)).toMatchObject({ enviar: 1, parados: 0, pessoa: 0, fotos: 0, guardada: true, registros: [{ id, valores: { c_total: '7', c_etapa: 'o_carregado' } }] });

    rede = true;
    cairDepoisDeGravar = true;
    for (let i = 0; i < 4; i += 1) await sincronizar();
    expect(noBanco()).toMatchObject([{ id, numero: 1, versao: 2, valores: { c_nome: 'Carga 1', c_total: '7', c_etapa: 'o_carregado', c_onde: { lat: -15.6, lng: -56.1 }, c_codigo: '7891000100103', c_itens: [{ linha_id: 'l1' }, { linha_id: 'l2' }] } }]);
    expect(arquivos().sort()).toEqual([f.id, s.valor.arquivo_id].sort());
    expect(await esperando()).toEqual([]);
    expect(await uso.resumo(m, quem)).toMatchObject({ enviar: 0, registros: [{ id, numero: 1 }] });
  });

  it('outra pessoa mudou o mesmo registro: fica à vista como conflito, e só sobe quando quem lançou decide', async () => {
    const d = await publicar(saida());
    const m = await abrir(d.id);
    const f = foto();
    const { registro_id: id } = await salvar(m, { acao: 'criar', entrada: { c_nome: 'A', c_foto: [f.valor] }, arquivos: [f.arquivo] });
    const visto = await uso.registro(m, quem, id);
    rede = false;
    await salvar(m, { acao: 'alterar', registro: visto, entrada: { c_nome: 'Do celular' } });
    rede = true;
    await servidor.inject({ method: 'POST', url: '/studio/registros', payload: { operation_id: 'outro-celular', acao: 'alterar', modulo_id: d.id, versao_definicao: 1, empresa_id: 'e1', ambiente: 'teste', registro_id: id, versao_registro: 1, valores: { c_nome: 'Do escritório' } } });
    await sincronizar();
    expect(await uso.resumo(m, quem)).toMatchObject({ enviar: 0, parados: 1 });
    expect(await uso.registro(m, quem, id)).toMatchObject({ _estado: 'em_conflito', valores: { c_nome: 'Do escritório' }, _digitado: { c_nome: 'Do celular' } });
    expect(noBanco()[0].valores.c_nome).toBe('Do escritório');
  });
});

describe('fotos só no Wi-Fi', () => {
  const comWifi = (mais = {}) => saida({ arquivos_so_wifi: true }, mais);
  it('no sinal do celular o registro sobe e a foto espera; ninguém confirma antes dela; no Wi-Fi ela vai sozinha', async () => {
    const d = await publicar(comWifi());
    const m = await abrir(d.id);
    conexao = 'cellular';
    const [f, s] = [foto(), assinatura()];
    const r = await salvar(m, { acao: 'criar', entrada: { c_nome: 'A', c_foto: [f.valor], c_assina: [s.valor] }, arquivos: [f.arquivo, s.arquivo] });
    expect(r).toMatchObject({ ok: true, estado: 'enviado', fotos_depois: 1, registro: { numero: 1, _fotos_esperando: 1, _estado: 'sincronizado', valores: { c_foto: [{ arquivo_id: f.id }] } } });
    expect(noBanco()).toMatchObject([{ versao: 1, revisar: ['c_foto'], valores: { c_foto: null, c_assina: [{ arquivo_id: s.valor.arquivo_id }] } }]);
    expect(arquivos()).toEqual([s.valor.arquivo_id]);
    expect(await uso.resumo(m, quem)).toMatchObject({ enviar: 0, fotos: 1 });
    expect((await uso.foto(m, quem, r.registro_id, f.id)).conteudo.size).toBe(300);
    // Do escritório, confirmar é recusado enquanto falta a foto.
    const doEscritorio = await servidor.inject({ method: 'POST', url: '/studio/registros', payload: { operation_id: 'escritorio', acao: 'confirmar', modulo_id: d.id, versao_definicao: 1, empresa_id: 'e1', ambiente: 'teste', registro_id: r.registro_id, versao_registro: 1 } });
    expect(doEscritorio.json().details.motivo).toMatch(/falta_revisar|registro_invalido/);

    // Outra mudança passa na frente da foto, e não a perde.
    await sincronizar();
    expect(await salvar(m, { acao: 'alterar', registro: await uso.registro(m, quem, r.registro_id), entrada: { c_peso: '9' } })).toMatchObject({ ok: true, estado: 'enviado' });
    expect(noBanco()).toMatchObject([{ versao: 2, revisar: ['c_foto'], valores: { c_peso: '9' } }]);

    conexao = 'wifi';
    cairDepoisDeGravar = true;
    await sincronizar();
    await sincronizar();
    expect(noBanco()).toMatchObject([{ versao: 3, revisar: [], valores: { c_peso: '9', c_foto: [{ arquivo_id: f.id }] } }]);
    expect(arquivos().sort()).toEqual([f.id, s.valor.arquivo_id].sort());
    expect(await esperando()).toEqual([]);
  });

  it('sem internet: registro, foto e confirmação guardados; a confirmação espera a foto', async () => {
    const d = await publicar(comWifi());
    await uso.preparar(quem);
    const m = await abrir(d.id);
    rede = false;
    const f = foto();
    const { registro_id: id } = await salvar(m, { acao: 'criar', entrada: { c_nome: 'A', c_foto: [f.valor] }, arquivos: [f.arquivo] });
    await salvar(m, { acao: 'alterar', registro: await uso.registro(m, quem, id), entrada: { c_peso: '5' } });
    expect(await salvar(m, { acao: 'confirmar', registro: await uso.registro(m, quem, id) })).toMatchObject({ ok: true, estado: 'aguardando' });
    expect((await uso.lista(m, quem)).registros).toMatchObject([{ id, situacao: 'confirmado', valores: { c_peso: '5', c_foto: [{ arquivo_id: f.id }] } }]);
    await abrirApp();
    rede = true; conexao = 'cellular';
    await sincronizar(); await sincronizar();
    expect(noBanco()).toMatchObject([{ situacao: 'aberto', versao: 2, revisar: ['c_foto'], valores: { c_peso: '5' } }]);
    conexao = 'wifi';
    for (let i = 0; i < 3; i += 1) await sincronizar();
    expect(noBanco()).toMatchObject([{ situacao: 'confirmado', versao: 4, valores: { c_foto: [{ arquivo_id: f.id }] } }]);
    expect(await esperando()).toEqual([]);
  });

  it('a pessoa manda as fotos agora, em qualquer internet; onde o aparelho não diz qual é, elas vão junto', async () => {
    const d = await publicar(comWifi());
    const m = await abrir(d.id);
    conexao = 'cellular';
    const f = foto();
    await salvar(m, { acao: 'criar', entrada: { c_nome: 'A', c_foto: [f.valor] }, arquivos: [f.arquivo] });
    await mandar();
    expect(arquivos()).toEqual([]);
    await mandar({ fotos: true });
    expect(arquivos()).toEqual([f.id]);
    conexao = undefined;
    const g = foto();
    expect(await salvar(m, { acao: 'criar', entrada: { c_nome: 'B', c_foto: [g.valor] }, arquivos: [g.arquivo] })).toEqual(expect.not.objectContaining({ fotos_depois: 1 }));
    expect(arquivos()).toHaveLength(2);
  });

  it('tirar do campo a foto que esperava, incluir outra e excluir o registro: nada sobra na fila', async () => {
    const d = await publicar(comWifi());
    const m = await abrir(d.id);
    conexao = 'cellular';
    const [f, g, h] = [foto('1.jpg'), foto('2.jpg'), foto('3.jpg')];
    const r = await salvar(m, { acao: 'criar', entrada: { c_nome: 'A', c_foto: [f.valor, g.valor] }, arquivos: [f.arquivo, g.arquivo] });
    await salvar(m, { acao: 'alterar', registro: r.registro, entrada: { c_foto: [g.valor, h.valor] }, arquivos: [h.arquivo] });
    expect((await uso.registro(m, quem, r.registro_id)).valores.c_foto.map((x) => x.nome).sort()).toEqual(['2.jpg', '3.jpg']);
    conexao = 'wifi';
    await sincronizar(); await sincronizar();
    expect(arquivos().sort()).toEqual([g.id, h.id].sort());
    expect(noBanco()[0].valores.c_foto.map((x) => x.nome).sort()).toEqual(['2.jpg', '3.jpg']);
    conexao = 'cellular';
    const n = foto('4.jpg');
    const outra = await salvar(m, { acao: 'criar', entrada: { c_nome: 'B', c_foto: [n.valor] }, arquivos: [n.arquivo] });
    await salvar(m, { acao: 'excluir', registro: outra.registro });
    expect(await esperando()).toEqual([]);
  });

  it('quem só lança (não altera) e o módulo com regra sobre a foto: o registro inteiro espera o Wi-Fi', async () => {
    const d = await publicar(comWifi({ campos: [...saida().campos, { id: 'c_quantas', tipo: 'formula', rotulo: 'Quantas fotos', casas: 0, formula: { agregar: 'contagem', tabela: 'c_foto' } }], regras: [{ id: 'r_foto', quando: { campo: 'c_quantas', op: 'vazio' }, entao: 'recusar', mensagem: 'Sem foto não sai' }] }));
    conexao = 'cellular';
    let f = foto();
    const lancar = async () => { const m = await abrir(d.id); f = foto(); return salvar(m, { acao: 'criar', entrada: { c_nome: 'A', c_foto: [f.valor] }, arquivos: [f.arquivo] }); };
    expect(await lancar()).toMatchObject({ ok: true, estado: 'aguardando', espera: 'wifi' });
    const outro = await publicar(comWifi());
    pessoa = { ...pessoa, acoesDoModulo: () => ['visualizar', 'novo'] };
    const m = await abrir(outro.id);
    f = foto();
    expect(await salvar(m, { acao: 'criar', entrada: { c_nome: 'B', c_foto: [f.valor] }, arquivos: [f.arquivo] })).toMatchObject({ estado: 'aguardando', espera: 'wifi' });
    expect(posts()).toBe(0);
    conexao = 'wifi';
    await sincronizar();
    expect(noBanco().map((r) => r.valores.c_nome).sort()).toEqual(['A', 'B']);
  });

  it('recusado na hora, a foto separada não fica para trás na fila', async () => {
    const d = await publicar(comWifi());
    const m = await abrir(d.id);
    await defs.mudarSituacao(pessoa, { id: d.id, versao: d.versao, situacao: 'desativado' });
    conexao = 'cellular';
    const f = foto();
    expect(await salvar(m, { acao: 'criar', entrada: { c_nome: 'A', c_foto: [f.valor] }, arquivos: [f.arquivo] })).toMatchObject({ ok: false, codigo: 'modulo_indisponivel' });
    expect(await esperando()).toEqual([]);
  });
});

describe('sincronizar quando a pessoa manda', () => {
  it('com internet nada sobe sozinho; "Enviar agora" manda, e o módulo automático não espera por ele', async () => {
    const [d, outro] = [await publicar(saida({ sincronizar: 'manual' }, { nome: 'Manual' })), await publicar(saida())];
    const [m, livre] = [await abrir(d.id), await abrir(outro.id)];
    const lancar = (x, c_nome) => { const f = foto(); return salvar(x, { acao: 'criar', entrada: { c_nome, c_foto: [f.valor] }, arquivos: [f.arquivo] }); };
    const r = await lancar(m, 'Espera');
    expect(r).toMatchObject({ estado: 'aguardando', espera: 'pessoa' });
    await salvar(m, { acao: 'alterar', registro: await uso.registro(m, quem, r.registro_id), entrada: { c_peso: '2' } });
    expect(await lancar(livre, 'Vai')).toMatchObject({ estado: 'enviado' });
    for (let i = 0; i < 3; i += 1) await sincronizar();
    expect(noBanco().map((x) => x.valores.c_nome)).toEqual(['Vai']);
    expect(await uso.resumo(m, quem)).toMatchObject({ enviar: 1, pessoa: 1 });
    await mandar();
    expect(noBanco().find((x) => x.valores.c_nome === 'Espera')).toMatchObject({ versao: 2, valores: { c_peso: '2' } });
    expect(await uso.resumo(m, quem)).toMatchObject({ enviar: 0, pessoa: 0 });
  });
  it('o aplicativo pode pedir isso para um módulo que sobe sozinho; o que só funciona com internet não segura nada', async () => {
    const d = await publicar(saida());
    const m = await abrir(d.id);
    const com = (mais) => ({ ...quem, aplicativo: { id: 'app', tipo: 'aplicativo', documento: aplicativo(d.id, mais) } });
    expect(uso.politica(m, com({ offline: { sincronizar: 'manual', arquivos_so_wifi: true } }))).toMatchObject({ sincronizar: 'manual', arquivos_so_wifi: true });
    expect(uso.politica(m, com({ funcionamento: 'online' }))).toMatchObject({ sincronizar: 'automatica', criar: false });
  });
});

describe('aparelho dividido', () => {
  it('sem internet, quem entra depois não vê os módulos nem a lista de quem estava antes', async () => {
    const d = await publicar(saida());
    const f = foto();
    await uso.preparar(quem);
    await salvar(await abrir(d.id), { acao: 'criar', entrada: { c_nome: 'Da Ana', c_foto: [f.valor] }, arquivos: [f.arquivo] });
    rede = false;
    await entrarComo('usr_2', 'Beto');
    expect(await uso.disponiveis(quem)).toBeNull();
    await entrarComo('usr_1', 'Ana');
    expect(await abrir(d.id)).toBeTruthy();
    rede = true;
    await entrarComo('usr_2', 'Beto', { gruposDoModulo: () => ({}) });
    expect((await abrir(d.id)).grupos).toEqual({});
    rede = false;
    expect((await abrir(d.id)).grupos).toEqual({});
  });
  it('o que uma pessoa lançou e não subiu não mostra à outra o campo que ela não vê; quem lançou continua sendo quem é', async () => {
    const d = await publicar(saida());
    await uso.preparar(quem);
    rede = false;
    const f = foto();
    await salvar(await abrir(d.id), { acao: 'criar', entrada: { c_nome: 'Da Ana', c_custo: '321.5', c_foto: [f.valor] }, arquivos: [f.arquivo] });
    rede = true;
    await entrarComo('usr_2', 'Beto', { gruposDoModulo: () => ({}) });
    const m = await abrir(d.id);
    expect(JSON.stringify(await uso.lista(m, quem))).not.toMatch(/321[.,]5/);
    expect(JSON.stringify(await uso.lista(m, quem))).toContain('Da Ana');
    const { lerFilaDeEnvio } = await import('@/services/sincronizacaoService');
    expect(JSON.stringify((await lerFilaDeEnvio()).itens)).not.toMatch(/321[.,]5/);
    // Recusado, o que foi digitado volta para corrigir, sem o que esta pessoa não vê.
    await sincronizar();
    expect(await uso.registro(m, quem, noBanco()[0]?.id ?? (await uso.lista(m, quem)).registros[0].id)).not.toHaveProperty('_digitado.c_custo');
  });
  it('outra conta no mesmo aparelho não vê nem envia nada da primeira', async () => {
    const d = await publicar(saida());
    rede = false;
    const f = foto();
    await abrirApp();
    rede = true;
    const m = await abrir(d.id);
    rede = false;
    await salvar(m, { acao: 'criar', entrada: { c_nome: 'Da Ana', c_foto: [f.valor] }, arquivos: [f.arquivo] });
    conta = `${conta}_outra`;
    await abrirApp();
    rede = true;
    await sincronizar();
    expect(posts()).toBe(0);
    expect(await esperando()).toEqual([]);
    rede = false;
    expect(await uso.disponiveis(quem)).toBeNull();
  });
});

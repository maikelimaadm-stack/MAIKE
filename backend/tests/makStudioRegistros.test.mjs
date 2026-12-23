/**
 * D-PROD-741 — os registros dos módulos criados no MAK Studio pelas rotas reais, contra PostgreSQL: o comando único com
 * recibo, a lista com filtro, ordem, total e página, as fotos, a cópia do aparelho, a permissão por campo e por módulo, o
 * isolamento entre clientes e a volta dos filtros depois de uma versão nova.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { MODELOS_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/modelos/index.js';
import { guardarPecas, pecasDoModelo } from '../../compartilhado/makStudio/modelos.js';
import { checklist, saidaDeMadeira } from '../../tests/apoio/definicoesDeTeste.js';
import { problemasDaFonte } from '../src/plataforma/catalogoDados/contratoFonte.js';
import { lerFonte } from '../src/plataforma/catalogoDados/leitorFonte.js';
import { fatosDoStudio, fontesDoStudio } from '../src/plataforma/porta/leiturasStudio.js';
import { REFERENCIAS } from '../src/plataforma/porta/portaMaike.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, linha, op, prisma, recusou } from './makStudioApoio.mjs';

let app; let A; let B; let chamar; let criar; let publicar; let madeira; let maquina; let inativa;
const FOTO = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(900, 7)]);

/** Madeira sem integração, para poder ir para todos, com número e texto filtráveis. */
const documentoDeMadeira = () => {
  const d = saidaDeMadeira();
  d.campos.find((c) => c.id === 'c_quantidade').filtro = true;
  Object.assign(d.campos.find((c) => c.id === 'c_destino'), { filtro: true, ordenavel: true });
  d.telas = { listagem: { ordem: { campo: 'c_total', direcao: 'desc' }, totais: ['c_quantidade', 'c_total'] } };
  delete d.integracoes;
  return d;
};
const publicado = async (t, documento, testadores) => {
  let d = certo(await publicar(t.admin, await criar(t.admin, { documento }))).definicao;
  if (!documento.integracoes?.length) d = certo(await publicar(t.admin, d, 'todos')).definicao;
  if (testadores) d = certo(await chamar(t.admin, 'PUT', `/studio/definicoes/${d.id}/acesso`, { operation_id: op(), versao: d.versao, empresas: null, testadores })).definicao;
  return d;
};
const valores = (o = {}) => ({ c_data: '2026-12-20', c_motorista: 'João Ávila', c_especie: 'o_teca', c_quantidade: '10.5', c_preco: '100', c_destino: 'Serraria', ...o });
const comando = (t, d, o) => ({ operation_id: op(), modulo_id: d.id, versao_definicao: d.versao_real ?? d.versao_teste, empresa_id: t.empresa.id, ambiente: d.versao_real ? 'real' : 'teste', registro_id: randomUUID(), ...o });
const enviar = (token, c) => chamar(token, 'POST', '/studio/registros', c);
const novo = async (t, d, o = {}, token = t.admin) => {
  const r = await enviar(token, comando(t, d, { acao: 'criar', valores: valores(o) }));
  assert.equal(r.status, 201, JSON.stringify(r.corpo));
  return r.corpo.registro;
};
const agir = (t, d, r, acao, o = {}, token = t.admin) => enviar(token, comando(t, d, { acao, registro_id: r.id, versao_registro: r.versao, ambiente: r.ambiente, ...o }));
const consulta = (t, d, o = {}) => new URLSearchParams({ modulo_id: d.id, empresa_id: t.empresa.id, ambiente: d.versao_real ? 'real' : 'teste', ...Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : String(v)])) });
const listar = async (t, d, o = {}, token = t.admin) => certo(await chamar(token, 'GET', `/studio/registros?${consulta(t, d, o)}`));

before(async () => {
  process.env[CHAVE] = '*';
  app = await criarApp();
  await app.ready();
  await limparBanco();
  const cena = cenarioDoStudio(app);
  ({ chamar, criar, publicar } = cena);
  A = await cena.montar();
  B = await cena.montar();
  const familia = await prisma().familiaPatrimonial.create({ data: { cliente_id: A.c, codigo: 'VEIC', nome: 'Veículos', natureza: 'VEICULO' } });
  const tipo = await prisma().tipoPatrimonial.create({ data: { cliente_id: A.c, familia_id: familia.id, codigo: 'CAMINHAO', nome: 'Caminhão' } });
  const bem = (nome, extra) => prisma().bemPatrimonial.create({ data: { cliente_id: A.c, empresa_id: A.empresa.id, numero: randomUUID().slice(0, 8), nome, natureza: 'VEICULO', familia_id: familia.id, tipo_id: tipo.id, medidor_tipo: 'HORIMETRO', medidor_unidade: 'h', medidor_leitura_inicial: '0', medidor_leitura_atual: '10', medidor_data_leitura: new Date('2026-12-01T00:00:00Z'), medidor_origem: 'CADASTRO_INICIAL', ...extra } });
  maquina = await bem('Caminhão 12', { placa: 'ABC1D23' });
  inativa = await bem('Caminhão velho', { ativo: false });
  madeira = await publicado(A, documentoDeMadeira());
});
beforeEach(() => { process.env[CHAVE] = '*'; });
after(async () => {
  delete process.env[CHAVE];
  await limparBanco();
  await app.close();
  await encerrar();
});

describe('o comando único', () => {
  test('cria com conta e cópia do cadastro, altera, confirma, aprova, cancela e exclui, com a trilha de cada passo', async () => {
    let r = await novo(A, madeira, { c_quantidade: '60.5', c_preco: '250.10', c_veiculo: { id: maquina.id, rotulo: 'nome inventado' } });
    assert.deepEqual([r.numero, r.situacao, r.versao, r.titulo], [1, 'aberto', 1, '1 · Serraria']);
    assert.deepEqual([r.valores.c_total, r.valores.c_placa, r.valores.c_veiculo], ['15131.05', 'ABC1D23', { id: maquina.id, rotulo: 'Caminhão 12' }]);
    assert.equal('busca' in r || 'indice' in r || 'cliente_id' in r, false);

    const mudou = certo(await agir(A, madeira, r, 'alterar', { valores: { c_destino: 'Porto' } }));
    assert.deepEqual([mudou.registro.titulo, mudou.registro.valores.c_motorista, mudou.versao, mudou.avisos.map((a) => a.codigo)], ['1 · Porto', 'João Ávila', 2, ['regra:r_grande']]);
    recusou(await agir(A, madeira, r, 'alterar', { valores: { c_destino: 'Outro' } }), 409, 'registro_desatualizado');
    r = certo(await agir(A, madeira, mudou.registro, 'confirmar')).registro;
    assert.equal(r.situacao, 'aguardando_aprovacao');
    recusou(await agir(A, madeira, r, 'alterar', { valores: { c_destino: 'Outro' } }), 409, 'situacao_nao_permite');
    r = certo(await agir(A, madeira, r, 'aprovar')).registro;
    recusou(await agir(A, madeira, r, 'cancelar'), 400, 'falta_motivo');
    r = certo(await agir(A, madeira, r, 'cancelar', { motivo: 'carga devolvida' })).registro;
    assert.deepEqual([r.situacao, r.motivo], ['cancelado', 'carga devolvida']);
    certo(await agir(A, madeira, r, 'excluir'));
    assert.equal((await chamar(A.admin, 'GET', `/studio/registros/${r.id}?${consulta(A, madeira)}`)).status, 404);
    assert.equal((await listar(A, madeira)).registros.some((x) => x.id === r.id), false);

    const trilha = await prisma().auditLog.findMany({ where: { cliente_id: A.c, entidade: 'RegistroStudio', entidade_id: r.id }, orderBy: { createdAt: 'asc' } });
    assert.deepEqual(trilha.map((l) => l.acao), ['criado', 'alterado', 'aguardando_aprovacao', 'confirmado', 'cancelado', 'excluido'].map((x) => `studio.registro.${x}`));
  });

  test('repetir o envio devolve o mesmo registro; dois envios juntos criam um só; o recibo não guarda valores', async () => {
    const c = comando(A, madeira, { acao: 'criar', valores: valores({ c_motorista: 'Repetido' }) });
    const juntos = await Promise.all([enviar(A.admin, c), enviar(A.admin, c)]);
    const depois = await enviar(A.admin, c);
    assert.ok(juntos.every((r) => [200, 201, 409].includes(r.status)), JSON.stringify(juntos.map((r) => r.corpo)));
    assert.deepEqual([depois.status, depois.corpo.repetido, depois.corpo.registro.id], [200, true, c.registro_id]);
    assert.equal(await prisma().registroStudio.count({ where: { cliente_id: A.c, id: c.registro_id } }), 1);
    const outro = await enviar(A.admin, { ...c, valores: valores({ c_motorista: 'Outro' }) });
    assert.deepEqual([outro.status, outro.corpo.code], [409, 'IDEMPOTENCY_CONFLICT']);
    const recibo = await prisma().operacaoIdempotente.findFirst({ where: { cliente_id: A.c, operation_key: c.operation_id } });
    assert.equal(JSON.stringify(recibo).includes('Repetido'), false);
    recusou(await enviar(A.admin, { ...c, operation_id: op() }), 409, 'id_em_uso');
  });

  test('quatro pessoas ao mesmo tempo: números sem repetir, e só uma alteração do mesmo registro passa', async () => {
    const criados = await Promise.all([1, 2, 3, 4].map((n) => novo(A, madeira, { c_destino: `Junto ${n}` })));
    assert.equal(new Set(criados.map((r) => r.numero)).size, 4);
    const r = await Promise.all(['a', 'b', 'c'].map((x) => agir(A, madeira, criados[0], 'alterar', { valores: { c_destino: x } })));
    assert.deepEqual(r.map((x) => x.status).sort(), [200, 409, 409]);
    const vale = r.find((x) => x.status === 200).corpo.registro.valores.c_destino;
    const indice = await prisma().registroStudioIndice.findMany({ where: { registro_id: criados[0].id, campo_id: 'c_destino' } });
    assert.deepEqual(indice.map((l) => l.texto), [vale], 'o índice é o do registro que valeu');
  });

  test('recusa clara: valor torto, campo de fora, cadastro que não existe, hora no futuro, rota sem cliente no corpo', async () => {
    const criarCom = (v, o = {}) => enviar(A.admin, comando(A, madeira, { acao: 'criar', valores: v, ...o }));
    const torto = await criarCom(valores({ c_quantidade: '0', c_especie: 'o_pau' }));
    recusou(torto, 400, 'registro_invalido');
    assert.deepEqual(torto.corpo.details.erros.map((e) => e.campo).sort(), ['c_especie', 'c_quantidade']);
    recusou(await criarCom({ ...valores(), saldo: '1' }), 400, 'registro_invalido');
    recusou(await criarCom(valores({ c_veiculo: { id: 'nao-existe', rotulo: 'x' } })), 400, 'registro_invalido');
    assert.equal((await criarCom(valores(), { cliente_id: B.c })).status, 400);
    assert.equal((await criarCom(valores(), { registro_id: 'r1' })).status, 400, 'o id vem do aparelho e é um UUID');
    const futuro = await criarCom(valores(), { criado_no_aparelho: '2099-01-01T00:00:00.000Z' });
    assert.ok(Date.parse(futuro.corpo.registro.criado_em) <= Date.now());
    const velho = await criarCom(valores({ c_veiculo: { id: inativa.id, rotulo: '' } }), { criado_no_aparelho: '2026-12-01T10:00:00.000Z' });
    assert.deepEqual([velho.corpo.registro.criado_em, velho.corpo.avisos.map((a) => a.codigo)], ['2026-12-01T10:00:00.000Z', ['inativo']], 'cadastro inativo avisa e não perde o que foi feito no campo');
  });

  test('integração só simula: o pedido fica guardado uma vez e cancelar desfaz; nada nasce no Financeiro', async () => {
    const d = await publicado(A, saidaDeMadeira());
    let r = await novo(A, d);
    r = certo(await agir(A, d, r, 'confirmar')).registro;
    const ler = async () => certo(await chamar(A.admin, 'GET', `/studio/registros/${r.id}?${consulta(A, d)}`)).efeitos;
    assert.deepEqual((await ler()).map((e) => [e.tipo, e.modo, e.estado, e.pedido.valor]), [['financeiro.receita', 'simulado', 'simulado', '1050']]);
    r = certo(await agir(A, d, r, 'cancelar', { motivo: 'erro' })).registro;
    assert.deepEqual((await ler()).map((e) => e.estado), ['desfeito']);
    assert.equal(await prisma().operacaoFinanceira.count({ where: { cliente_id: A.c } }), 0);
  });
});

describe('a lista', () => {
  let d;
  before(async () => {
    d = await publicado(A, documentoDeMadeira());
    const linhas = [['Zeca', 'o_teca', '5', '10', 'Porto'], ['Ana', 'o_eucalipto', '70', '10', 'Serraria'], ['João Ávila', 'o_teca', '9.5', '100', null], ['Bia', 'o_teca', '100', '1', 'Água Boa'], ['Caio', 'o_eucalipto', '8', '2', 'porto']];
    for (const [i, [c_motorista, c_especie, c_quantidade, c_preco, c_destino]] of linhas.entries()) await novo(A, d, { c_motorista, c_especie, c_quantidade, c_preco, c_destino, c_data: `2026-12-1${i}`, ...(i === 2 ? { c_veiculo: { id: maquina.id, rotulo: '' } } : {}) });
  });
  const quem = (r) => r.registros.map((x) => x.valores.c_motorista.split(' ')[0]);

  test('ordena número como número, texto sem acento e vazio por último; busca, filtra, soma', async () => {
    const por = async (ordem, direcao, o = {}) => quem(await listar(A, d, { ordem, direcao, ...o }));
    assert.deepEqual(quem(await listar(A, d)), ['João', 'Ana', 'Bia', 'Zeca', 'Caio'], 'a ordem da definição: maior total');
    assert.deepEqual(await por('c_quantidade', 'asc'), ['Zeca', 'Caio', 'João', 'Ana', 'Bia']);
    assert.deepEqual(await por('c_destino', 'asc'), ['Bia', 'Zeca', 'Caio', 'Ana', 'João']);
    assert.deepEqual(await por('c_destino', 'desc'), ['Ana', 'Caio', 'Zeca', 'Bia', 'João']);
    assert.deepEqual(await por('c_especie', 'asc'), ['Ana', 'Caio', 'Zeca', 'João', 'Bia'], 'pelo nome da opção');
    assert.deepEqual(await por('numero', 'asc'), ['Zeca', 'Ana', 'João', 'Bia', 'Caio']);
    assert.deepEqual(quem(await listar(A, d, { busca: 'avila JOAO' })), ['João']);
    assert.deepEqual(quem(await listar(A, d, { busca: '%' })), [], 'o sinal do banco é só um sinal');
    const filtrar = (...filtros) => listar(A, d, { ordem: 'numero', direcao: 'asc', filtros, com_totais: true });
    assert.deepEqual(quem(await filtrar({ campo: 'c_especie', op: 'igual', valor: 'o_teca' }, { campo: 'c_quantidade', op: 'maior_igual', valor: '9.5' })), ['João', 'Bia']);
    assert.deepEqual(quem(await filtrar({ campo: 'c_data', op: 'maior_igual', valor: '2026-12-11' }, { campo: 'c_data', op: 'menor_igual', valor: '2026-12-13' })), ['Ana', 'João', 'Bia']);
    assert.deepEqual(quem(await filtrar({ campo: 'c_destino', op: 'igual', valor: 'PORTO' })), ['Zeca', 'Caio']);
    assert.deepEqual(quem(await filtrar({ campo: 'c_destino', op: 'vazio' })), ['João']);
    assert.deepEqual(quem(await filtrar({ campo: 'c_veiculo', op: 'igual', valor: maquina.id })), ['João']);
    const { quantidade, totais } = await filtrar({ campo: 'c_especie', op: 'em', valor: ['o_teca'] });
    assert.deepEqual([quantidade, totais], [3, { c_quantidade: '114.5', c_total: '1100' }]);
  });

  test('página por página dá a mesma lista, em qualquer ordem, mesmo com registro novo no meio', async () => {
    for (const [ordem, direcao] of [['numero', 'desc'], ['c_destino', 'asc'], ['c_destino', 'desc'], ['c_total', 'asc'], ['criado_em', 'desc'], ['atualizado_em', 'asc'], ['c_data', 'desc']]) {
      const inteira = quem(await listar(A, d, { ordem, direcao }));
      const vistos = [];
      let cursor;
      do {
        const p = await listar(A, d, { ordem, direcao, limite: 2, ...(cursor ? { cursor } : {}) });
        vistos.push(...quem(p));
        cursor = p.proximo;
      } while (cursor);
      assert.deepEqual(vistos, inteira, `${ordem} ${direcao}`);
    }
    const p1 = await listar(A, d, { ordem: 'numero', direcao: 'desc', limite: 2 });
    const extra = await novo(A, d, { c_motorista: 'Extra' });
    assert.deepEqual(quem(await listar(A, d, { ordem: 'numero', direcao: 'desc', limite: 2, cursor: p1.proximo })), ['João', 'Ana']);
    certo(await agir(A, d, extra, 'excluir'));
  });

  test('filtro torto é recusado antes do banco', async () => {
    const pedir = (o) => chamar(A.admin, 'GET', `/studio/registros?${consulta(A, d, o)}`);
    for (const filtros of [[{ campo: 'c_motorista', op: 'igual', valor: 'x' }], [{ campo: 'c_quantidade', op: 'maior_igual', valor: '1; DROP TABLE x' }], [{ campo: 'c_especie', op: 'maior_igual', valor: 'o_teca' }], [{ campo: 'c_data', op: 'igual', valor: '2026-02-31' }], [{ campo: 'c_especie', op: 'em', valor: [] }]]) recusou(await pedir({ filtros }), 400, 'filtro_invalido');
    recusou(await pedir({ filtros: 'x' }), 400, 'filtro_invalido');
    recusou(await pedir({ ordem: 'c_motorista' }), 400, 'filtro_invalido');
    recusou(await pedir({ cursor: Buffer.from('[1]').toString('base64url') }), 400, 'cursor_invalido');
    recusou(await pedir({ ordem: 'c_total', cursor: Buffer.from('["1 OR 1=1",1]').toString('base64url') }), 400, 'cursor_invalido');
  });
});

describe('quem pode o quê', () => {
  test('cada ação pede a permissão do módulo; campo restrito não aparece, não filtra, não ordena e não se altera', async () => {
    const r = await novo(A, madeira, { c_destino: 'Restrito', c_preco: '77' });
    const [semValores, vePreco, soVe, nada] = await Promise.all([
      A.pessoa([linha(`studio:${madeira.id}`, ['visualizar', 'novo', 'editar'])]), A.pessoa([linha(`studio:${madeira.id}`, ['visualizar', 'editar'], { grupos: { g_valores: 'ver' } })]),
      A.pessoa([linha(`studio:${madeira.id}`, ['visualizar'])]), A.pessoa([linha('mak-studio', ['visualizar', 'configurar', 'publicar'])]),
    ]);
    const ler = async (p) => certo(await chamar(p.token, 'GET', `/studio/registros/${r.id}?${consulta(A, madeira)}`)).registro.valores;
    assert.deepEqual(['c_preco' in await ler(semValores), 'c_total' in await ler(semValores), (await ler(vePreco)).c_preco], [false, false, '77']);
    const lista = await listar(A, madeira, { com_totais: true }, semValores.token);
    assert.deepEqual([lista.registros.some((x) => 'c_total' in x.valores), Object.keys(lista.totais)], [false, ['c_quantidade']]);
    const pedir = (o) => chamar(semValores.token, 'GET', `/studio/registros?${consulta(A, madeira, o)}`);
    recusou(await pedir({ ordem: 'c_total' }), 400, 'filtro_invalido');
    recusou(await pedir({ filtros: [{ campo: 'c_total', op: 'maior_igual', valor: '1' }] }), 400, 'filtro_invalido');
    recusou(await agir(A, madeira, r, 'alterar', { valores: { c_preco: '1' } }, vePreco.token), 400, 'registro_invalido');

    const dela = await enviar(semValores.token, comando(A, madeira, { acao: 'criar', valores: { c_motorista: 'Caixa', c_especie: 'o_teca', c_quantidade: '1' } }));
    assert.equal(dela.status, 201, JSON.stringify(dela.corpo));
    assert.deepEqual(certo(await chamar(A.admin, 'GET', `/studio/registros/${dela.corpo.registro.id}?${consulta(A, madeira)}`)).registro.revisar, ['c_preco'], 'quem vê o preço sabe que falta');
    assert.equal((await enviar(soVe.token, comando(A, madeira, { acao: 'criar', valores: valores() }))).status, 403);
    assert.equal((await agir(A, madeira, r, 'excluir', {}, semValores.token)).status, 403);
    assert.equal((await pedir({})).status, 200);
    assert.equal((await chamar(nada.token, 'GET', `/studio/registros?${consulta(A, madeira)}`)).status, 403, 'montar o módulo não é ver os registros');
  });

  test('outro cliente e outra fazenda não leem, não mudam e não descobrem; teste e real não se misturam', async () => {
    const r = await novo(A, madeira);
    const pedir = (t, o = {}) => chamar(t.admin, 'GET', `/studio/registros/${r.id}?${new URLSearchParams({ modulo_id: madeira.id, empresa_id: t.empresa.id, ...o })}`);
    assert.equal((await pedir(A)).status, 200);
    recusou(await pedir(B), 404, 'nao_encontrado');
    recusou(await pedir(B, { empresa_id: A.empresa.id }), 404, 'nao_encontrado');
    recusou(await pedir(A, { empresa_id: B.empresa.id }), 403, 'modulo_indisponivel');
    recusou(await pedir(A, { ambiente: 'teste' }), 404, 'nao_encontrado');
    const deles = await publicado(B, checklist());
    recusou(await pedir(B, { modulo_id: deles.id }), 404, 'nao_encontrado');
    recusou(await enviar(B.admin, comando(B, deles, { acao: 'excluir', registro_id: r.id, versao_registro: 1 })), 404, 'nao_encontrado');
    // O id do registro de um cliente usado por outro não revela nada: é só um id em uso.
    const colide = await enviar(B.admin, comando(B, deles, { acao: 'criar', registro_id: r.id, valores: { c_maquina: { id: maquina.id, rotulo: '' }, c_horimetro: '1', c_itens: [] } }));
    recusou(colide, 400, 'registro_invalido');
    assert.equal((await prisma().registroStudio.findUnique({ where: { id: r.id } })).versao, 1);
  });

  test('desligado no servidor, nem o registro que já existe se lê', async () => {
    delete process.env[CHAVE];
    recusou(await chamar(A.admin, 'GET', `/studio/registros?${consulta(A, madeira)}`), 403, 'studio_desligado');
    recusou(await enviar(A.admin, comando(A, madeira, { acao: 'criar', valores: valores() })), 403, 'studio_desligado');
  });
});

test('a foto: vem junto, volta igual para quem vê o campo, e conteúdo que não é foto é recusado', async () => {
  const id = randomUUID();
  const foto = (o = {}) => ({ c_foto: [{ arquivo_id: id, nome: 'carga.jpg', mime: 'image/jpeg', tamanho: FOTO.length, ...o }] });
  const criarCom = (v, arquivos) => enviar(A.admin, comando(A, madeira, { acao: 'criar', valores: valores(v), arquivos }));
  recusou(await criarCom(foto(), []), 400, 'registro_invalido');
  recusou(await criarCom(foto(), [{ arquivo_id: id, mime: 'image/jpeg', conteudo: Buffer.from('<script>'.padEnd(FOTO.length, 'x')).toString('base64') }]), 400, 'registro_invalido');
  recusou(await criarCom(foto({ tamanho: 5 }), [{ arquivo_id: id, mime: 'image/jpeg', conteudo: FOTO.toString('base64') }]), 400, 'registro_invalido');
  const r = (await criarCom(foto(), [{ arquivo_id: id, mime: 'image/jpeg', conteudo: FOTO.toString('base64') }])).corpo.registro;
  const url = (reg) => `/studio/registros/${reg}/arquivos/${id}?${consulta(A, madeira)}`;
  const volta = certo(await chamar(A.admin, 'GET', url(r.id)));
  assert.deepEqual([volta.mime, volta.tamanho, Buffer.from(volta.conteudo, 'base64').equals(FOTO)], ['image/jpeg', FOTO.length, true]);
  const outro = await novo(A, madeira);
  recusou(await chamar(A.admin, 'GET', url(outro.id)), 404, 'nao_encontrado');
  recusou(await agir(A, madeira, outro, 'alterar', { valores: foto() }), 404, 'nao_encontrado');
  assert.equal(certo(await agir(A, madeira, r, 'alterar', { valores: { c_destino: 'Com foto' } })).registro.valores.c_foto.length, 1, 'mudar outro campo não pede a foto de novo');
});

test('a foto que vem depois (D-PROD-812): o registro entra sem ela e para revisar; quando ela chega, uma vez só, fica conferido', async () => {
  const id = randomUUID();
  const c_foto = [{ arquivo_id: id, nome: 'carga.jpg', mime: 'image/jpeg', tamanho: FOTO.length }];
  const c = comando(A, madeira, { acao: 'criar', valores: valores({ c_foto }), arquivos_depois: [id] });
  const { registro: r } = (await enviar(A.admin, c)).corpo;
  assert.deepEqual([r.valores.c_foto ?? [], r.revisar], [[], ['c_foto']]);
  assert.equal((await enviar(A.admin, c)).corpo.registro.id, r.id, 'o mesmo envio não cria outro');
  recusou(await agir(A, madeira, r, 'confirmar'), 400, 'falta_revisar');
  const foto = { valores: { c_foto }, arquivos: [{ arquivo_id: id, mime: 'image/jpeg', conteudo: FOTO.toString('base64') }] };
  const pronto = certo(await agir(A, madeira, r, 'alterar', foto)).registro;
  assert.deepEqual([pronto.valores.c_foto.length, pronto.revisar ?? []], [1, []]);
  certo(await agir(A, madeira, pronto, 'confirmar'));
  assert.equal((await listar(A, madeira)).registros.filter((x) => x.id === r.id).length, 1);
});

test('a assinatura (D-PROD-779): um PNG só, conferido pelo conteúdo; ler o registro diz quem lançou', async () => {
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(500, 9)]);
  const d = await publicado(A, { formato: 1, tipo: 'modulo', nome: 'Entrega', titulo: [], campos: [{ id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome' }, { id: 'c_ass', tipo: 'assinatura', rotulo: 'Quem recebeu', obrigatorio: true }] });
  const uma = (o = {}) => ({ arquivo_id: randomUUID(), nome: 'assinatura.png', mime: 'image/png', tamanho: PNG.length, ...o });
  const manda = (lista, conteudo = PNG, x = {}) => enviar(A.admin, comando(A, d, { acao: 'criar', valores: { c_nome: 'Ana', c_ass: lista }, arquivos: lista.map((f) => ({ arquivo_id: f.arquivo_id, mime: f.mime, conteudo: conteudo.toString('base64') })), ...x }));
  recusou(await manda([]), 400, 'registro_invalido');
  const falso = Buffer.concat([FOTO.subarray(0, 4), Buffer.alloc(PNG.length - 4, 7)]);
  const naoEhPng = await manda([uma()], falso);
  recusou(naoEhPng, 400, 'registro_invalido');
  assert.match(JSON.stringify(naoEhPng.corpo), /a assinatura não chegou inteira/);
  recusou(await manda([uma({ mime: 'image/jpeg' })], falso), 400, 'registro_invalido');
  recusou(await manda([uma(), uma()]), 400, 'registro_invalido');
  const f = uma();
  const r = (await manda([f])).corpo.registro;
  const volta = certo(await chamar(A.admin, 'GET', `/studio/registros/${r.id}/arquivos/${f.arquivo_id}?${consulta(A, d)}`));
  assert.deepEqual([volta.mime, Buffer.from(volta.conteudo, 'base64').equals(PNG)], ['image/png', true]);
  recusou(await agir(A, d, r, 'alterar', { valores: { c_ass: [f, uma()] } }), 400, 'registro_invalido');
  const { nome } = await prisma().usuario.findUnique({ where: { id: A.usuario.id } });
  assert.equal(certo(await chamar(A.admin, 'GET', `/studio/registros/${r.id}?${consulta(A, d)}`)).lancado_por, nome);
});

test('escolher cadastro: só ativos e só o que a pessoa pode ver; item de lista também é conferido', async () => {
  const d = await publicado(A, (() => {
    const c = checklist();
    c.campos[0].so_nome = true;
    c.campos[2].campos.push({ id: 'i_peca', tipo: 'vinculo', alvo: 'bem_patrimonial', rotulo: 'Implemento' });
    c.campos.push({ id: 'c_carga', tipo: 'vinculo', alvo: `modulo:${madeira.id}`, rotulo: 'Carga' });
    return c;
  })());
  const opcoes = async (token, campo_id, o = {}) => certo(await chamar(token, 'GET', `/studio/opcoes?${consulta(A, d, { campo_id, ...o })}`));
  assert.deepEqual((await opcoes(A.admin, 'c_itens.i_peca')).itens, [{ id: maquina.id, rotulo: 'Caminhão 12', dados: { placa: 'ABC1D23', codigo_frota: null, medidor: '10' }, listas: { combustiveis: [] } }]);
  assert.deepEqual((await opcoes(A.admin, 'c_maquina', { busca: 'nada disso' })).itens, []);
  assert.ok((await opcoes(A.admin, 'c_carga')).itens.length > 0);
  const campo = await A.pessoa([linha(`studio:${d.id}`, ['visualizar', 'novo'])]);
  assert.deepEqual((await opcoes(campo.token, 'c_maquina')).itens, [{ id: maquina.id, rotulo: 'Caminhão 12', dados: {}, listas: {} }], 'só o nome');
  assert.deepEqual([(await opcoes(campo.token, 'c_itens.i_peca')).itens, (await opcoes(campo.token, 'c_carga')).itens], [[], []]);
  assert.equal((await chamar(A.admin, 'GET', `/studio/opcoes?${consulta(A, d, { campo_id: 'c_horimetro' })}`)).status, 404);

  const itens = (id) => ({ c_maquina: { id: maquina.id, rotulo: '' }, c_horimetro: '10', c_itens: [{ linha_id: 'l1', valores: { i_item: 'Freio', i_ok: true, i_minutos: '5', i_peca: { id, rotulo: 'inventado' } } }] });
  const bom = await enviar(A.admin, comando(A, d, { acao: 'criar', valores: itens(maquina.id) }));
  assert.deepEqual([bom.status, bom.corpo.registro.valores.c_itens[0].valores.i_peca.rotulo, bom.corpo.registro.valores.c_minutos], [201, 'Caminhão 12', '5']);
  recusou(await enviar(A.admin, comando(A, d, { acao: 'criar', valores: itens('nao-existe') })), 400, 'registro_invalido');
  recusou(await enviar(campo.token, comando(A, d, { acao: 'criar', valores: itens(maquina.id) })), 400, 'registro_invalido');
});

test('a cópia do aparelho: tudo na primeira vez, só o que mudou depois, e o excluído sai', async () => {
  const d = await publicado(A, { ...documentoDeMadeira(), offline: { dados: { dias: 30 } } });
  const criados = [];
  for (let n = 0; n < 5; n += 1) criados.push(await novo(A, d, { c_destino: `D${n}` }));
  const base = `/studio/aparelho/${A.empresa.id}/real/${d.id}/v1abc/registros`;
  const mudancas = async (q = {}) => certo(await chamar(A.admin, 'GET', `${base}/mudancas?${new URLSearchParams(q)}`));
  const tudo = [];
  let p = await mudancas({ limite: 2 });
  const marca = p.agora;
  for (;;) { tudo.push(...p.itens); if (!p.proximo) break; p = await mudancas({ limite: 2, cursor: p.proximo }); }
  assert.deepEqual(tudo.map((r) => r.id), criados.map((r) => r.id));
  assert.equal(certo(await chamar(A.admin, 'GET', base)).length, 5);

  // Envelhece todos para fora da margem da sincronização; um deles, para fora do recorte de 30 dias e já encerrado.
  await prisma().registroStudio.updateMany({ where: { definicao_id: d.id }, data: { alterado_em: new Date(Date.now() - 3_600_000) } });
  await prisma().registroStudio.update({ where: { id: criados[4].id }, data: { alterado_em: new Date(Date.now() - 40 * 86_400_000), situacao: 'confirmado' } });
  await prisma().registroStudio.update({ where: { id: criados[3].id }, data: { alterado_em: new Date(Date.now() - 40 * 86_400_000) } });
  certo(await agir(A, d, criados[0], 'alterar', { valores: { c_destino: 'Mudou' } }));
  certo(await agir(A, d, criados[1], 'excluir'));
  p = await mudancas({ desde: marca });
  assert.deepEqual([p.itens.map((r) => r.valores.c_destino), p.excluidos, p.recarregar], [['Mudou'], [criados[1].id], false]);
  const conferir = certo(await chamar(A.admin, 'POST', `${base}/mudancas/conferir`, { ids: [...criados.map((r) => r.id), 'inventado'] }));
  assert.deepEqual(conferir.ausentes.sort(), [criados[1].id, criados[4].id, 'inventado'].sort(), 'o aberto continua no aparelho, por mais antigo que seja');
  assert.equal((await chamar(B.admin, 'GET', `${base}/mudancas`)).status, 404);
});

test('a condição que esconde o cadastro leva o erro e a cópia dele, a hora de agora é a da fazenda, e sem campo marcado a busca acha pelo que se lê (D-PROD-787)', async () => {
  const quando = { campo: 'c_tem', op: 'igual', valor: true };
  const d = await publicado(A, { formato: 1, tipo: 'modulo', nome: 'Ronda', categoria: 'operacao', titulo: [], campos: [
    { id: 'c_tem', tipo: 'sim_nao', rotulo: 'Usou máquina' }, { id: 'c_maquina', tipo: 'vinculo', alvo: 'bem_patrimonial', rotulo: 'Máquina', visivel_se: quando }, { id: 'c_horas', tipo: 'inteiro', rotulo: 'Horas', visivel_se: quando },
    { id: 'c_placa', tipo: 'texto_curto', rotulo: 'Placa', somente_leitura: true, copiado_de: { vinculo: 'c_maquina', dado: 'placa' } }, { id: 'c_hora', tipo: 'hora', rotulo: 'Hora', padrao: 'agora' }, { id: 'c_quem', tipo: 'texto_curto', rotulo: 'Quem' },
  ] });
  await prisma().empresa.update({ where: { cliente_id_id: { cliente_id: A.c, id: A.empresa.id } }, data: { fuso_horario: 'America/Cuiaba' } });
  const r = await novoDe(d, { c_tem: true, c_maquina: { id: maquina.id, rotulo: '' }, c_quem: 'João Ávila' });
  assert.equal(r.valores.c_placa, 'ABC1D23');
  const emCuiaba = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Cuiaba', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(r.criado_em));
  assert.equal(r.valores.c_hora, emCuiaba);
  const depois = certo(await agir(A, d, r, 'alterar', { valores: { c_tem: false, c_horas: 'x' } })).registro.valores;
  assert.deepEqual([depois.c_maquina, depois.c_horas, depois.c_placa], [null, null, null]);
  assert.equal((await listar(A, d, { busca: 'avila · joao' })).registros.length, 1);
});

test('versão nova: o registro feito na antiga entra marcado para revisar, e os filtros novos alcançam os antigos', async () => {
  let d = await publicado(A, checklist());
  const v = { c_maquina: { id: maquina.id, rotulo: '' }, c_horimetro: '120.5', c_itens: [{ linha_id: 'l1', valores: { i_item: 'Óleo', i_ok: true } }] };
  const velhos = [];
  for (let n = 0; n < 3; n += 1) velhos.push((await enviar(A.admin, comando(A, d, { acao: 'criar', valores: { ...v, c_horimetro: String(100 + n) } }))).corpo.registro);
  const alteracoes = [{ op: 'alterar_campo', campo: 'c_horimetro', dados: { filtro: true, ordenavel: true } }, { op: 'adicionar_campo', campo: { id: 'c_operador', tipo: 'texto_curto', rotulo: 'Operador', obrigatorio: true } }];
  d = certo(await chamar(A.admin, 'PATCH', `/studio/definicoes/${d.id}`, { operation_id: op(), versao: d.versao, alteracoes })).definicao;
  d = certo(await publicar(A.admin, d)).definicao;
  d = certo(await publicar(A.admin, d, 'todos')).definicao;

  const atrasado = await enviar(A.admin, comando(A, d, { acao: 'criar', versao_definicao: 1, valores: v }));
  assert.deepEqual([atrasado.status, atrasado.corpo.registro.revisar, atrasado.corpo.registro.versao_criacao, atrasado.corpo.registro.versao_atual], [201, ['c_operador'], 1, 2]);
  recusou(await enviar(A.admin, comando(A, d, { acao: 'criar', versao_definicao: 9, valores: v })), 400, 'versao_desconhecida');

  const filtros = [{ campo: 'c_horimetro', op: 'maior_igual', valor: '101' }];
  assert.deepEqual([(await listar(A, d, { filtros })).registros.length, (await listar(A, d, { filtros })).indice_atrasado], [3, false], 'publicar já refaz o primeiro lote');
  // O que não coube no lote de publicar: a lista avisa, a fonte dos relatórios lê o próprio registro, e a rota termina o serviço.
  await prisma().registroStudioIndice.deleteMany({ where: { registro_id: { in: velhos.map((r) => r.id) } } });
  await prisma().registroStudio.updateMany({ where: { id: { in: velhos.map((r) => r.id) } }, data: { versao_indice: 1 } });
  const pela = await listar(A, d, { filtros });
  assert.equal((await listar(A, d, { situacao: 'aberto,recusado' })).registros.length, 4, 'mais de uma situação');
  recusou(await chamar(A.admin, 'GET', `/studio/registros?${consulta(A, d, { situacao: 'aberto,inventada' })}`), 400);
  assert.deepEqual([pela.registros.length, pela.indice_atrasado], [1, true]);
  const refazer = () => chamar(A.admin, 'POST', `/studio/definicoes/${d.id}/indice`, { limite: 2 });
  assert.deepEqual([certo(await refazer()), certo(await refazer()), certo(await refazer())], [{ feitos: 2, faltam: 1 }, { feitos: 1, faltam: 0 }, { feitos: 0, faltam: 0 }]);
  const l = await listar(A, d, { filtros, ordem: 'c_horimetro', direcao: 'asc' });
  assert.deepEqual(l.registros.map((r) => r.valores.c_horimetro), ['101', '102', '120.5']);
  assert.deepEqual(l.registros[0].versao, velhos[1].versao, 'refazer o filtro não mexe no registro');
  const soMonta = await A.pessoa([linha('mak-studio', ['visualizar', 'configurar'])]);
  assert.equal((await chamar(soMonta.token, 'POST', `/studio/definicoes/${d.id}/indice`, {})).status, 403);
});

test('campo restrito na versão de hoje não se altera citando a versão antiga', async () => {
  const livre = saidaDeMadeira();
  livre.integracoes = [];
  for (const c of livre.campos) delete c.grupo_acesso;
  let d = await publicado(A, livre);
  const r = (await enviar(A.admin, comando(A, d, { acao: 'criar', valores: valores() }))).corpo.registro;
  const restrito = structuredClone(livre);
  for (const c of restrito.campos) if (['c_preco', 'c_total'].includes(c.id)) c.grupo_acesso = 'g_valores';
  d = certo(await chamar(A.admin, 'PUT', `/studio/definicoes/${d.id}/rascunho`, { operation_id: op(), versao: d.versao, documento: restrito })).definicao;
  d = certo(await publicar(A.admin, d)).definicao;
  d = certo(await publicar(A.admin, d, 'todos')).definicao;
  const p = await A.pessoa([linha(`studio:${d.id}`, ['visualizar', 'editar'])]);
  const mudar = (versao_definicao, v) => enviar(p.token, comando(A, d, { acao: 'alterar', versao_definicao, registro_id: r.id, versao_registro: r.versao, valores: v }));
  for (const versao of [1, 2]) recusou(await mudar(versao, { c_preco: '1' }), 400, 'registro_invalido');
  assert.equal((await mudar(1, { c_destino: 'Usina' })).status, 200, 'o que não é restrito continua entrando');
  assert.equal(certo(await chamar(A.admin, 'GET', `/studio/registros/${r.id}?${consulta(A, d)}`)).registro.valores.c_preco, r.valores.c_preco);
});

test('o banco recusa o que o serviço não deixaria passar, e as quatro tabelas têm a trava de linha', async () => {
  const r = await novo(A, madeira);
  const muda = (data) => prisma().registroStudio.update({ where: { id: r.id }, data });
  await assert.rejects(muda({ situacao: 'pago' }));
  await assert.rejects(muda({ ambiente: 'outro' }));
  await assert.rejects(muda({ valores: [] }));
  await assert.rejects(prisma().registroStudioEfeito.create({ data: { cliente_id: A.c, registro_id: r.id, chave: 'x', integracao_id: 'i', tipo: 't', modo: 'real', estado: 'simulado', pedido: {}, criado_em: new Date() } }));
  const indice = (/** @type {any} */ o) => prisma().registroStudioIndice.create({ data: { cliente_id: A.c, registro_id: r.id, campo_id: 'c', ordem: 0, definicao_id: madeira.id, empresa_id: A.empresa.id, ambiente: 'real', sequencia: 1, texto: 'x', ...o } });
  await assert.rejects(indice({ cliente_id: B.c }), 'índice de um cliente não aponta para o registro de outro');
  await assert.rejects(indice({ empresa_id: B.empresa.id }), 'nem para o de outra fazenda');
  await assert.rejects(muda({ empresa_id: B.empresa.id }), 'registro não fica numa fazenda que não é do cliente');
  const apagar = await chamar(A.admin, 'DELETE', `/empresas/${A.empresa.id}`);
  assert.equal(apagar.status, 409, 'fazenda com registro não se apaga');
  assert.ok(apagar.corpo.details.vinculos.some((/** @type {any} */ v) => v.entidade === 'RegistroStudio'));
  await assert.rejects(prisma().definicao.delete({ where: { id: madeira.id } }), 'definição com registro não se apaga');
  const [rls] = await prisma().$queryRaw`SELECT count(*)::int AS n, bool_and(relrowsecurity) AS ligado FROM pg_class WHERE relkind = 'r' AND relname LIKE 'RegistroStudio%'`;
  assert.deepEqual(rls, { n: 4, ligado: true });
});

describe('o módulo visto pelo resto da plataforma', () => {
  test('vira fonte: por pessoa, sem campo restrito nem dado pessoal, sem cancelado nem teste, com período; e origem de fatos com cursor', async () => {
    const doc = documentoDeMadeira();
    doc.campos.push({ id: 'c_fone', tipo: 'telefone', rotulo: 'Telefone' }, { id: 'c_cpf', tipo: 'texto_curto', rotulo: 'CPF' }, { id: 'c_umidade', tipo: 'percentual', rotulo: 'Umidade' });
    const d = await publicado(A, doc);
    const [um, dois] = [await novo(A, d, { c_data: '2026-11-30', c_veiculo: { id: maquina.id, rotulo: '' }, c_fone: '65 99999-0000' }), await novo(A, d, { c_data: '2026-12-05', c_quantidade: '2' })];
    const tres = certo(await agir(A, d, await novo(A, d), 'confirmar')).registro;
    certo(await agir(A, d, tres, 'cancelar', { motivo: 'erro' }));
    assert.equal((await enviar(A.admin, comando(A, d, { acao: 'criar', ambiente: 'teste', valores: valores() }))).status, 201);

    const pessoa = await A.pessoa([linha(`studio:${d.id}`, ['visualizar'])]);
    const daPessoa = async (token) => certo(await chamar(token, 'GET', `/studio/fontes?empresa_id=${A.empresa.id}`)).fontes;
    const minha = (await daPessoa(pessoa.token));
    assert.deepEqual(minha.map((f) => f.id), [`studio.${d.id}`], 'só o módulo que ela pode ver');
    const ids = minha[0].campos.map((c) => c.id);
    assert.deepEqual([ids.includes('c_total'), ids.includes('c_fone'), ids.includes('c_cpf'), ids.includes('c_especie_nome'), minha[0].campo_do_periodo], [false, false, false, true, 'c_data']);
    assert.equal((await daPessoa(A.admin)).find((f) => f.id === `studio.${d.id}`).campos.find((c) => c.id === 'c_veiculo').cadastro, 'bem_patrimonial');

    const contexto = (u) => ({ auth: { clienteId: A.c, usuarioId: u.id, login: u.login } });
    const [fonte] = (await fontesDoStudio(prisma(), contexto(A.usuario), A.empresa.id)).filter((f) => f.id === `studio.${d.id}`);
    // O contrato das outras fontes vale para esta; a permissão já foi aplicada ao montar a lista.
    assert.deepEqual(problemasDaFonte({ ...fonte, exige: [['MAK_STUDIO', 'visualizar']] }, REFERENCIAS), []);
    const ler = (o) => lerFonte(fonte, { tx: prisma(), clienteId: A.c, empresaId: A.empresa.id, campos: ['registro', 'c_especie_nome', 'c_quantidade', 'c_total'], hoje: '2026-12-22', ...o });
    assert.deepEqual((await ler({})).map((l) => l.registro).sort(), [um.id, dois.id].sort());
    assert.deepEqual((await ler({ periodo: { de: '2026-12-01', ate: '2026-12-31' } })).map((l) => [l.registro, l.c_especie_nome, l.c_quantidade, l.c_total]), [[dois.id, 'Teca', '2', '200']]);
    assert.deepEqual((await ler({ recorte: { c_veiculo: maquina.id } })).map((l) => l.registro), [um.id]);
    // Com o índice por refazer, o período e o recorte dão a mesma resposta, conferidos no próprio registro.
    const guardado = await prisma().registroStudioIndice.findMany({ where: { registro_id: { in: [um.id, dois.id] } } });
    await prisma().registroStudioIndice.deleteMany({ where: { registro_id: { in: [um.id, dois.id] } } });
    await prisma().registroStudio.updateMany({ where: { id: { in: [um.id, dois.id] } }, data: { versao_indice: 99 } });
    assert.deepEqual((await ler({ periodo: { de: '2026-12-01', ate: '2026-12-31' } })).map((l) => l.registro), [dois.id]);
    assert.deepEqual((await ler({ recorte: { c_veiculo: maquina.id } })).map((l) => l.registro), [um.id]);
    await prisma().registroStudioIndice.createMany({ data: guardado });
    await prisma().registroStudio.updateMany({ where: { id: { in: [um.id, dois.id] } }, data: { versao_indice: 1 } });
    assert.deepEqual((await ler({ condicao: { campo: 'c_quantidade', op: 'maior', valor: '5' } })).map((l) => l.registro), [um.id]);
    await assert.rejects(ler({ clienteId: B.c }), /fora do cliente/);

    const tipo = (passo) => `studio.${d.id}.${passo}`;
    const PASSOS = ['criado', 'confirmado', 'cancelado', 'alterado'].map(tipo);
    const fatos = async (o = {}, quem = A.usuario) => fatosDoStudio(prisma(), contexto(quem), { empresa_id: A.empresa.id, tipos: PASSOS, ate: new Date(Date.now() + 1000).toISOString(), ...o });
    const todos = [];
    for (let p = await fatos({ limite: 2 }); p.eventos.length; p = await fatos({ limite: 2, depois: p.proximo })) todos.push(...p.eventos);
    assert.deepEqual(todos.map((e) => [e.tipo.split('.').pop(), e.entidade_id]), [['criado', um.id], ['criado', dois.id], ['criado', tres.id], ['confirmado', tres.id], ['cancelado', tres.id]]);
    assert.deepEqual((await fatos({ tipos: [tipo('cancelado')] })).eventos.length, 1);
    assert.deepEqual((await fatos({ ate: new Date(Date.now() - 90_000).toISOString() })).eventos, [], 'o que acabou de acontecer espera a margem');
    const semNada = await A.pessoa([]);
    assert.deepEqual([(await fatos({}, semNada.u)).eventos, await fontesDoStudio(prisma(), contexto(semNada.u), A.empresa.id)], [[], []]);
  });
});

const BENS = linha('pat-bens-patrimoniais', ['visualizar'], { modulo_id: 'patrimonio' });
const PARCEIROS = linha('ges-parceiros', ['visualizar'], { modulo_id: 'gestao-rural' });
describe('os modelos prontos, no banco', () => {
  const usar = async (id) => {
    const servico = { criar: async (p) => ({ definicao: await criar(A.admin, p), problemas: [] }), alterar: async () => assert.fail('modelo só cria') };
    const [modulo, aplicativo] = await guardarPecas(servico, { operation_id: op(), empresa_id: A.empresa.id, pecas: pecasDoModelo(MODELOS_DO_MAIKE.find((m) => m.id === id)) });
    const d = certo(await publicar(A.admin, modulo.definicao)).definicao;
    const app1 = certo(await publicar(A.admin, aplicativo.definicao)).definicao;
    assert.equal(app1.rascunho.itens[0].modulo, d.id);
    return d;
  };
  const testador = async (d, telas, extra = {}) => {
    const p = await A.pessoa([linha(`studio:${d.id}`, ['visualizar', 'novo', 'editar', 'confirmar'], extra), ...telas]);
    return { ...p, d: certo(await chamar(A.admin, 'PUT', `/studio/definicoes/${d.id}/acesso`, { operation_id: op(), versao: d.versao, empresas: null, testadores: [p.u.id] })).definicao };
  };
  const efeitos = async (d, id) => certo(await chamar(A.admin, 'GET', `/studio/registros/${id}?${consulta(A, d)}`)).efeitos;

  test('Checklist: o operador sem acesso aos usuários se registra sozinho; problema vira pedido de manutenção simulado', async () => {
    const { token, u, d } = await testador(await usar('checklist-de-maquinas'), [BENS]);
    const itens = d.rascunho.campos.find((c) => c.id === 'c_itens').padrao.map((l, i) => ({ ...l, valores: { ...l.valores, i_ok: i !== 3, ...(i === 3 ? { i_problema: 'careca' } : {}) } }));
    const envio = { c_maquina: { id: maquina.id, rotulo: 'x' }, c_operador: { id: u.id, rotulo: 'outro nome' }, c_horimetro: '1520.5', c_itens: itens, c_manutencao: 'Trocar o pneu' };
    const r = await novoDe(d, envio, token);
    assert.deepEqual([r.valores.c_problemas, r.valores.c_operador, r.valores.c_maquina.rotulo], ['1', { id: u.id, rotulo: u.nome }, 'Caminhão 12']);
    const outro = await enviar(token, comando(A, d, { acao: 'criar', valores: { ...envio, c_operador: { id: A.usuario.id, rotulo: 'Dono' } } }));
    recusou(outro, 400, 'registro_invalido');
    certo(await agir(A, d, r, 'confirmar', {}, token));
    const [e, ...mais] = await efeitos(d, r.id);
    assert.deepEqual([e.tipo, e.modo, e.pedido.maquina.id, e.pedido.descricao, mais], ['manutencao.tarefa', 'simulado', maquina.id, 'Trocar o pneu', []]);
  });

  test('Saída de madeira: o funcionário lança sem ver valores; o financeiro só recebe um pedido simulado', async () => {
    const d = await usar('saida-de-madeira');
    const parceiro = await prisma().fornecedor.create({ data: { cliente_id: A.c, empresa_id: A.empresa.id, numero_cadastro: 'P1', tipo_pessoa: 'fisica', nome: 'João Motorista' } });
    const lancamentos = await prisma().operacaoFinanceira.count();
    const carga = { c_motorista: { id: parceiro.id, rotulo: '' }, c_veiculo: { id: maquina.id, rotulo: '' }, c_especie: 'o_pinus', c_quantidade: '12.345', c_destino: 'Serraria', c_posicao: { lat: -15.6, lng: -56.1 } };
    const p = await testador(d, [BENS, PARCEIROS], { grupos: {} });
    const doFuncionario = await novoDe(p.d, carga, p.token);
    assert.deepEqual([Object.hasOwn(doFuncionario.valores, 'c_total'), doFuncionario.valores.c_placa, doFuncionario.valores.c_motorista.rotulo], [false, 'ABC1D23', 'João Motorista']);
    const r = await novoDe(p.d, { ...carga, c_preco: '80' });
    assert.equal(r.valores.c_total, '987.6');
    certo(await agir(A, p.d, r, 'confirmar'));
    assert.deepEqual((await efeitos(p.d, r.id)).map((e) => [e.tipo, e.modo, e.pedido.valor]), [['financeiro.receita', 'simulado', '987.6']]);
    assert.equal(await prisma().operacaoFinanceira.count(), lancamentos, 'nenhum lançamento de verdade');
    recusou(await publicar(A.admin, p.d, 'todos'), 400, 'integracao_so_simulada');
  });

  test('Romaneio de carga: o servidor refaz o valor de cada item e o total; retirar um campo do item guarda o que já foi lançado', async () => {
    let d = await usar('romaneio-de-carga');
    const [soja, diesel, deOutro] = [await produtoDe(A, 'Soja'), await produtoDe(A, 'Diesel S10'), await produtoDe(B, 'De outra fazenda')];
    const item = (linha_id, p, o = {}) => ({ linha_id, valores: { i_produto: { id: p.id, rotulo: 'nome inventado' }, i_quantidade: '10', i_unidade: 'o_sc', i_preco: '120.5', i_valor: '1', ...o } });
    recusou(await enviar(A.admin, comando(A, d, { acao: 'criar', valores: { c_destino: 'Porto', c_itens: [item('a', deOutro)] } })), 400, 'registro_invalido');
    const r = await novoDe(d, { c_destino: 'Porto', c_total: '1', c_itens: [item('a', soja), item('b', diesel, { i_quantidade: '2.5' })] });
    assert.deepEqual([r.valores.c_itens.map((l) => [l.valores.i_produto.rotulo, l.valores.i_valor]), r.valores.c_quantos, r.valores.c_total], [[['Soja', '1205'], ['Diesel S10', '301.25']], '2', '1506.25']);
    const opcoes = certo(await chamar(A.admin, 'GET', `/studio/opcoes?${consulta(A, d, { campo_id: 'c_itens.i_produto' })}`)).itens.map((x) => x.rotulo);
    assert.deepEqual([opcoes.includes('Soja'), opcoes.includes('De outra fazenda')], [true, false]);

    const mudou = certo(await chamar(A.admin, 'PATCH', `/studio/definicoes/${d.id}`, { operation_id: op(), versao: d.versao, alteracoes: [{ op: 'remover_campo_do_item', lista: 'c_itens', campo: 'i_unidade' }, { op: 'adicionar_campo_do_item', lista: 'c_itens', campo: { tipo: 'texto_curto', rotulo: 'Lote' }, antes_de: 'i_preco' }] })).definicao;
    assert.equal(mudou.rascunho.campos.find((c) => c.id === 'c_itens').campos.find((c) => c.id === 'i_unidade').aposentado, true);
    d = certo(await publicar(A.admin, mudou)).definicao;
    const depois = certo(await agir(A, d, r, 'alterar', { valores: { c_itens: [{ linha_id: 'b', valores: { ...item('b', diesel, { c_lote: 'L7' }).valores, i_unidade: undefined } }] } })).registro;
    assert.deepEqual([depois.valores.c_itens[0].valores.i_unidade, depois.valores.c_itens[0].valores.c_lote, depois.valores.c_quantos, depois.valores.c_total], ['o_sc', 'L7', '1', '1205']);
  });

  test('o combustível de cada item segue a máquina do mesmo item', async () => {
    const itens = { id: 'c_itens', tipo: 'subtabela', rotulo: 'Abastecidas', campos: [
      { id: 'i_maq', tipo: 'vinculo', alvo: 'bem_patrimonial', rotulo: 'Máquina', obrigatorio: true }, { id: 'i_comb', tipo: 'vinculo', alvo: 'produto', rotulo: 'Combustível', restrito_por: { vinculo: 'i_maq', lista: 'combustiveis' } },
    ] };
    const d = await publicado(A, { formato: 1, tipo: 'modulo', nome: 'Comboio', categoria: 'maquinas', campos: [itens] });
    const [diesel, adubo] = [await produtoDe(A, 'Diesel comum'), await produtoDe(A, 'Adubo')];
    const tanque = await prisma().tanqueBem.create({ data: { cliente_id: A.c, bem_id: maquina.id, identificador: 'PRINCIPAL', capacidade_litros: '300' } });
    await prisma().tanqueBemProduto.create({ data: { cliente_id: A.c, tanque_id: tanque.id, produto_id: diesel.id } });
    const lancar = (...pares) => enviar(A.admin, comando(A, d, { acao: 'criar', valores: { c_itens: pares.map((p, i) => ({ linha_id: `l${i}`, valores: { i_maq: { id: maquina.id }, i_comb: { id: p.id } } })) } }));
    const errado = await lancar(diesel, adubo);
    recusou(errado, 400, 'registro_invalido');
    assert.deepEqual([errado.corpo.details.erros[0].codigo, errado.corpo.details.erros[0].linha, errado.corpo.details.erros[0].item], ['fora_da_lista', 'l1', 'i_comb']);
    assert.equal((await lancar(diesel, diesel)).status, 201);
  });
});
const produtoDe = (t, nome_produto) => prisma().produto.create({ data: { cliente_id: t.c, empresa_id: t.empresa.id, unidade_principal_estoque: 'KG', numero_produto: randomUUID().slice(0, 8), nome_produto } });
const novoDe = async (d, v, token = A.admin) => {
  const r = await enviar(token, comando(A, d, { acao: 'criar', valores: v }));
  assert.equal(r.status, 201, JSON.stringify(r.corpo));
  return r.corpo.registro;
};

/**
 * D-PROD-876 — o modelo "Desconto de funcionário" pelas rotas reais, contra PostgreSQL: nasce do modelo, vai para todos, recebe
 * lançamentos com parcelas e responde o total de cada pessoa no mês. Quem não pode ver valores não os recebe por caminho nenhum.
 */
import { test, describe, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { DESCONTO_DE_FUNCIONARIOS } from '../../compartilhado/makStudio/hospedeiro/modelos/descontoDeFuncionarios.js';
import { guardarPecas, pecasDoModelo } from '../../compartilhado/makStudio/modelos.js';
import { relatorioVazio } from '../../compartilhado/plataforma/relatorios/index.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, linha, op, prisma, recusou } from './makStudioApoio.mjs';

const FOTO = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(900, 7)]);
const TELAS = [linha('ges-parceiros', ['visualizar'], { modulo_id: 'gestao-rural' })];
let app; let A; let chamar; let modulo; let ana; let beto; let compra; let foto; let semValores; let operacoes;

const enviar = (token, o) => chamar(token, 'POST', '/studio/registros', { operation_id: op(), modulo_id: modulo.id, versao_definicao: 1, empresa_id: A.empresa.id, ambiente: 'real', registro_id: randomUUID(), acao: 'criar', ...o });
const lancar = async (valores, token = A.admin, mais = {}) => { const r = await enviar(token, { valores, ...mais }); assert.equal(r.status, 201, JSON.stringify(r.corpo)); return r.corpo.registro; };
const onde = (o = {}) => new URLSearchParams({ modulo_id: modulo.id, empresa_id: A.empresa.id, ambiente: 'real', ...Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : String(v)])) });
const listar = (token, o = {}) => chamar(token, 'GET', `/studio/registros?${onde({ com_totais: true, ...o })}`);
const doMes = (pessoa, de, ate) => [{ campo: 'c_pessoa', op: 'igual', valor: pessoa.id }, { campo: 'c_data', op: 'maior_igual', valor: de }, { campo: 'c_data', op: 'menor_igual', valor: ate }];
const porFuncionario = (mais = {}) => ({
  ...relatorioVazio('Descontos por funcionário'), fonte: `studio.${modulo.id}`, periodo: { tipo: 'intervalo', de: '2026-12-01', ate: '2026-12-31' },
  grupos: [{ campo: 'c_pessoa_nome' }], colunas: [{ id: 'total', nome: 'Total', conta: 'soma', campo: 'c_valor' }], ordenar: [{ coluna: 'total', sentido: 'decresce' }], ...mais,
});
const gerar = (token, documento) => chamar(token, 'POST', '/plataforma/relatorios/gerar', { empresa_id: A.empresa.id, documento });

before(async () => {
  process.env[CHAVE] = '*';
  app = await criarApp();
  await app.ready();
  await limparBanco();
  const cena = cenarioDoStudio(app);
  chamar = cena.chamar;
  A = await cena.montar();
  const parceiro = (numero_cadastro, nome) => prisma().fornecedor.create({ data: { cliente_id: A.c, empresa_id: A.empresa.id, numero_cadastro, tipo_pessoa: 'Física', nome } });
  [ana, beto] = [await parceiro('1', 'Ana Lima'), await parceiro('2', 'Beto Souza')];
  operacoes = await prisma().operacaoFinanceira.count();
  const servico = { criar: async (p) => ({ definicao: await cena.criar(A.admin, p), problemas: [] }), alterar: async () => assert.fail('modelo só cria') };
  const [m] = await guardarPecas(servico, { operation_id: op(), empresa_id: A.empresa.id, pecas: pecasDoModelo(DESCONTO_DE_FUNCIONARIOS) });
  modulo = certo(await cena.publicar(A.admin, certo(await cena.publicar(A.admin, m.definicao)).definicao, 'todos')).definicao;

  const parcela = (k, data) => ({ c_pessoa: { id: ana.id }, c_tipo: 'o_compra_no_nome_dele', c_motivo: 'Farmácia', c_data: data, c_total: '777.77', c_parcelado: true, c_parcela: String(k), c_parcelas: '3', c_autorizado: true });
  const arquivo_id = randomUUID();
  compra = await lancar({ ...parcela(1, '2026-12-10'), c_fotos: [{ arquivo_id, nome: 'nota.jpg', mime: 'image/jpeg', tamanho: FOTO.length }] }, A.admin, { arquivos: [{ arquivo_id, mime: 'image/jpeg', conteudo: FOTO.toString('base64') }] });
  foto = arquivo_id;
  await lancar(parcela(2, '2027-01-01'));
  await lancar(parcela(3, '2027-02-01'));
  await lancar({ c_pessoa: { id: ana.id }, c_tipo: 'o_vale_ou_adiantamento', c_data: '2026-12-15', c_total: '200', c_autorizado: true });
  await lancar({ c_pessoa: { id: beto.id }, c_tipo: 'o_falta', c_data: '2026-12-16', c_dia: '2026-12-14', c_dias: '1', c_total: '90' });
  semValores = await A.pessoa([linha(`studio:${modulo.id}`, ['visualizar', 'novo', 'editar', 'exportar'], { grupos: {} }), ...TELAS]);
});
beforeEach(() => { process.env[CHAVE] = '*'; });
after(async () => {
  delete process.env[CHAVE];
  await limparBanco();
  await app.close();
  await encerrar();
});

describe('o total de cada um no mês', () => {
  test('a lista soma só a parcela do mês, e as três dão o valor cheio', async () => {
    const total = async (de, ate, quem = ana) => Number(certo(await listar(A.admin, { filtros: doMes(quem, de, ate) })).totais.c_valor);
    assert.deepEqual([await total('2026-12-01', '2026-12-31'), await total('2027-01-01', '2027-01-31'), await total('2027-02-01', '2027-02-28')], [459.26, 259.26, 259.25]);
    assert.equal(await total('2026-12-01', '2026-12-31', beto), 90);
  });

  test('o relatório por funcionário dá o mesmo número', async () => {
    const r = certo(await gerar(A.admin, porFuncionario()));
    assert.deepEqual(r.linhas.map((l) => [l.valores.c_pessoa_nome ?? Object.values(l.valores)[0], Number(l.valores.total)]), [['Ana Lima', 459.26], ['Beto Souza', 90]]);
  });

  test('descontado sai do que falta e pode voltar; nada vai para o Financeiro', async () => {
    const falta = async () => certo(await listar(A.admin, { filtros: [...doMes(ana, '2026-12-01', '2026-12-31'), { campo: 'c_etapa', op: 'igual', valor: 'o_a_descontar' }] })).registros.length;
    assert.equal(await falta(), 2);
    const passar = async (r, etapa) => { const x = await enviar(A.admin, { acao: 'passar', registro_id: r.id, versao_registro: r.versao, etapa }); assert.equal(x.status, 200, JSON.stringify(x.corpo)); return x.corpo.registro; };
    const feito = await passar(compra, 'o_descontado');
    assert.equal(await falta(), 1);
    compra = await passar(feito, 'o_a_descontar');
    assert.equal(await falta(), 2);
    assert.equal(await prisma().operacaoFinanceira.count(), operacoes);
  });
});

describe('quem não pode ver valores', () => {
  /** Nenhum dos valores lançados, escrito com ponto ou com vírgula, em parte nenhuma da resposta. */
  const semNumero = (corpo, oque) => assert.doesNotMatch(JSON.stringify(corpo), /777[.,]77|259[.,]2|459[.,]2|"c_total":|"c_valor":|"c_fotos":|nota\.jpg/, oque);

  test('lista, registro, histórico, cópia do aparelho e foto', async () => {
    const t = semValores.token;
    const lista = certo(await listar(t));
    assert.equal(lista.registros.length, 5);
    assert.deepEqual(lista.totais, {});
    semNumero(lista, 'a lista');
    semNumero(certo(await chamar(t, 'GET', `/studio/registros/${compra.id}?${onde()}`)), 'o registro');
    const passos = certo(await chamar(t, 'GET', `/studio/registros/${compra.id}/historico?${onde()}`));
    assert.ok(passos.passos.length);
    semNumero(passos, 'o histórico');
    assert.ok((await chamar(t, 'GET', `/studio/registros/${compra.id}/arquivos/${foto}?${onde()}`)).status >= 400, 'a foto da nota');
    assert.ok((await chamar(A.admin, 'GET', `/studio/registros/${compra.id}/arquivos/${foto}?${onde()}`)).status === 200);
    const { definicoes = [], ...resto } = certo(await chamar(t, 'GET', `/studio/disponiveis?empresa_id=${A.empresa.id}`));
    const meu = [...definicoes, ...Object.values(resto).flat()].find((d) => d?.id === modulo.id);
    const copia = await chamar(t, 'GET', `/studio/aparelho/${A.empresa.id}/real/${modulo.id}/${encodeURIComponent(meu.visao)}/registros`);
    assert.equal(copia.status, 200, JSON.stringify(copia.corpo).slice(0, 300));
    assert.ok(JSON.stringify(copia.corpo).includes(compra.id));
    semNumero(copia.corpo, 'a cópia do aparelho');
  });

  test('filtrar, ordenar, buscar e relatório não servem para descobrir', async () => {
    const t = semValores.token;
    for (const o of [{ filtros: [{ campo: 'c_valor', op: 'maior_igual', valor: '100' }] }, { filtros: [{ campo: 'c_valor', op: 'vazio' }] }, { ordem: { campo: 'c_valor', direcao: 'desc' } }]) assert.equal((await listar(t, o)).status, 400, JSON.stringify(o));
    assert.equal(certo(await listar(t, { busca: '777' })).registros.length, 0);
    const fontes = certo(await chamar(t, 'GET', '/plataforma/relatorios/montador')).existe?.fontes ?? {};
    assert.ok(!(fontes[`studio.${modulo.id}`]?.campos ?? []).some((c) => ['c_valor', 'c_total', 'c_fotos'].includes(c.id)));
    assert.ok((await gerar(t, porFuncionario())).status >= 400);
    assert.ok((await gerar(t, porFuncionario({ ordenar: [], colunas: [{ id: 'n', nome: 'Quantos', conta: 'contagem' }], se: { campo: 'c_valor', op: 'maior', valor: '200' } }))).status >= 400);
  });

  test('lança sem valor, o registro fica com a pendência, e quem pode completa', async () => {
    recusou(await enviar(semValores.token, { valores: { c_pessoa: { id: beto.id }, c_tipo: 'o_dano_ou_perda', c_motivo: 'Vidro do trator', c_data: '2026-12-20', c_total: '10' } }), 400, 'registro_invalido');
    const r = await lancar({ c_pessoa: { id: beto.id }, c_tipo: 'o_dano_ou_perda', c_motivo: 'Vidro do trator', c_data: '2026-12-20' }, semValores.token);
    const x = await enviar(A.admin, { acao: 'alterar', registro_id: r.id, versao_registro: r.versao, valores: { c_total: '350.4' } });
    assert.equal(x.status, 200, JSON.stringify(x.corpo));
    assert.equal(x.corpo.registro.valores.c_valor, '350.4');
    const depois = await enviar(semValores.token, { acao: 'alterar', registro_id: r.id, versao_registro: x.corpo.registro.versao, valores: { c_autorizado: true } });
    assert.equal(depois.status, 200, JSON.stringify(depois.corpo));
    assert.doesNotMatch(JSON.stringify(depois.corpo), /350[.,]4/);
  });
});

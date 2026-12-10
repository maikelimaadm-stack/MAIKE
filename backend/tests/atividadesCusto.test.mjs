/**
 * ATIVIDADES-F1 — custo do processo (produto, máquina e mão de obra) e a permissão "ver custos" na tela Processos.
 *
 * - o lançamento soma: valor da saída de cada produto + uso × custo de uso guardado + quantidade × custo da hora/diária;
 * - a etapa soma os lançamentos; o processo soma as etapas e dá o R$/ha pela área trabalhada;
 * - linha sem custo não soma e é contada em `linhas_sem_custo`;
 * - sem "ver custos" (e sem ser administrador), nenhuma resposta de processo traz valor em R$.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { comoProcessoAreaPublico, somarCustos } from '../src/modules/processosArea/processoAreaService.js';
import { semValores, CAMPOS_DE_VALOR } from '../src/modules/processosArea/processoAreaRoutes.js';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();

before(async () => {
  app = await criarApp();
  await app.ready();
});
after(async () => {
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  await limparBanco();
});

const op = () => `op-${randomUUID()}`;
let seq = 0;

const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  const chamar = (token) => (method, url, payload) =>
    app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload === undefined ? {} : { payload }) });
  const req = chamar(corpo.token);

  const g = await req('POST', '/grupos-atividade', { nome_grupo: 'Preparo de solo' });
  assert.equal(g.statusCode, 201, g.body);
  const t = await req('POST', '/tipos-atividade', { nome: 'Gradagem', grupo_atividade_id: g.json().id, vale_para: 'AMBOS', medido_em: 'HA', pede_maquina: true, pede_mao_de_obra: true });
  assert.equal(t.statusCode, 201, t.body);

  const fam = await prisma().familiaPatrimonial.create({ data: { cliente_id: c, codigo: 'MAQ_F1', nome: 'Máquinas F1', natureza: 'MAQUINA' } });
  const tipoBem = await prisma().tipoPatrimonial.create({ data: { cliente_id: c, familia_id: fam.id, codigo: 'TRATOR_F1', nome: 'Trator' } });
  const trator = (nome, custo) =>
    prisma().bemPatrimonial.create({
      data: {
        cliente_id: c, empresa_id: e.id, numero: `B-${++seq}`, nome, natureza: 'MAQUINA', familia_id: fam.id, tipo_id: tipoBem.id,
        medidor_tipo: 'HORIMETRO', medidor_unidade: 'h', medidor_leitura_inicial: '0', medidor_leitura_atual: '1000',
        medidor_data_leitura: new Date('2027-01-01T00:00:00Z'), medidor_origem: 'CADASTRO_INICIAL',
        ...(custo === null ? {} : { custo_uso_unitario: custo }),
      },
    });
  const comCusto = await trator('Trator 1', '150');
  const semCusto = await trator('Trator sem custo', null);
  const joao = await prisma().fornecedor.create({
    data: { cliente_id: c, empresa_id: e.id, numero_cadastro: `P-${++seq}`, tipo_pessoa: 'Física', nome: 'João', tipos: ['funcionario'], funcionario_tipo: 'DIARISTA', funcionario_custo_diaria: '180' },
  });

  const setor = await prisma().setor.create({ data: { cliente_id: c, empresa_id: e.id, numero_setor: `ST-${++seq}`, nome: 'SETOR' } });
  const area = await prisma().areaPastagem.create({
    data: { cliente_id: c, empresa_id: e.id, setor_id: setor.id, setor_nome: 'SETOR', numero_area: `PT-${++seq}`, nome: 'Pasto 1', tamanho_hectares: 60, tipo_cultura: 'Pastagem', ativo: true },
  });
  const m = await req('POST', '/modelos-processo', { nome: `Reforma ${++seq}`, vale_para: 'PASTAGEM', etapas: [{ tipo_atividade_id: t.json().id }] });
  assert.equal(m.statusCode, 201, m.body);
  const p = await req('POST', '/processos-area', { modelo_processo_id: m.json().id, area_ids: [area.id], data_inicio: '2027-01-05', area_trabalhada_ha: 40 });
  assert.equal(p.statusCode, 201, p.body);

  /** Um usuário comum com a tela Processos; `extras` liga ações extras na linha da tela. */
  const usuario = async (extras = {}) => {
    const hash = (await prisma().usuario.findUnique({ where: { id: adm.usuario.id } })).senha_hash;
    const login = `op-${randomUUID().slice(0, 8)}`;
    await prisma().usuario.create({ data: { cliente_id: c, nome: 'Op', login, senha_hash: hash, papel_tenant: 'usuario' } });
    await prisma().permissao.create({
      data: {
        cliente_id: c, user_email: login, user_nome: 'Op', modulos_permitidos: ['manejo'],
        permissoes_telas: [{ modulo_id: 'manejo', tela_id: 'pec-processos', visualizar: true, novo: true, salvar: true, editar: true, excluir: false, ...extras }],
      },
    });
    const { corpo: c2 } = await autenticarNoApp(app, { login, senha: adm.credenciais.senha });
    assert.ok(c2.token);
    return chamar(c2.token);
  };
  return { c, req, processo: p.json()[0], comCusto, semCusto, joao, usuario };
};

/** Algum campo de valor em qualquer profundidade? @param {unknown} v @returns {boolean} */
const temValor = (v) =>
  Array.isArray(v) ? v.some(temValor) : v !== null && typeof v === 'object' ? Object.entries(v).some(([k, x]) => CAMPOS_DE_VALOR.includes(k) || temValor(x)) : false;

describe('ATIVIDADES-F1 — custo do processo', () => {
  test('máquina (uso × custo de uso) e mão de obra (diárias × diária) somam no lançamento, na etapa e no processo, com R$/ha', async () => {
    const x = await cenario();
    const lancar = (corpo) => x.req('POST', `/processos-area/${x.processo.id}/etapas/${x.processo.etapas[0].id}/apontamentos`, { quantidade: 10, operation_id: op(), ...corpo });
    const r1 = await lancar({
      data: '2027-01-10',
      maquinas: [{ bem_id: x.comCusto.id, leitura_final: '1008.5' }, { bem_id: x.semCusto.id, leitura_final: '1004' }],
      mao_de_obra: [{ parceiro_id: x.joao.id, unidade: 'DIARIA', quantidade: '2' }],
    });
    assert.equal(r1.statusCode, 201, r1.body);
    const r2 = await lancar({ data: '2027-01-11', maquinas: [{ bem_id: x.comCusto.id, leitura_final: '1010' }] });
    assert.equal(r2.statusCode, 201, r2.body);

    const processo = r2.json();
    const [a1, a2] = processo.etapas[0].apontamentos;
    // 8,5 h × 150 = 1275; trator sem custo não soma (1 linha sem custo); 2 diárias × 180 = 360.
    assert.deepEqual(a1.maquinas.map((l) => [l.custo_unitario, l.custo]), [[150, 1275], [null, null]]);
    assert.deepEqual(a1.mao_de_obra.map((l) => [l.custo_unitario, l.custo]), [[180, 360]]);
    assert.deepEqual(a1.custo, { produtos: 0, maquinas: 1275, mao_de_obra: 360, total: 1635, linhas_sem_custo: 1 });
    // 1,5 h × 150 = 225.
    assert.deepEqual(a2.custo, { produtos: 0, maquinas: 225, mao_de_obra: 0, total: 225, linhas_sem_custo: 0 });
    assert.deepEqual(processo.etapas[0].custo, { produtos: 0, maquinas: 1500, mao_de_obra: 360, total: 1860, linhas_sem_custo: 1 });
    // 1860 / 40 ha = 46,5.
    assert.deepEqual(processo.custo, { produtos: 0, maquinas: 1500, mao_de_obra: 360, total: 1860, linhas_sem_custo: 1, por_ha: 46.5 });

    // A lista traz o mesmo custo.
    const lista = await x.req('GET', '/processos-area');
    assert.equal(lista.statusCode, 200, lista.body);
    assert.deepEqual(lista.json()[0].custo, processo.custo);

    // Excluir um lançamento tira o custo dele.
    const ex = await x.req('DELETE', `/processos-area/${x.processo.id}/apontamentos/${a2.id}`);
    assert.equal(ex.statusCode, 200, ex.body);
    assert.equal(ex.json().custo.total, 1635);
  });

  test('sem "ver custos", nenhuma resposta de processo traz valor; com a ação ligada, traz', async () => {
    const x = await cenario();
    const sem = await x.usuario();
    const com = await x.usuario({ ver_custo: true });
    const corpo = { data: '2027-01-10', quantidade: 10, operation_id: op(), maquinas: [{ bem_id: x.comCusto.id, leitura_final: '1008.5' }] };

    const lancado = await sem('POST', `/processos-area/${x.processo.id}/etapas/${x.processo.etapas[0].id}/apontamentos`, corpo);
    assert.equal(lancado.statusCode, 201, lancado.body);
    assert.equal(temValor(lancado.json()), false, 'lançar sem a ação não devolve valor');
    assert.equal(lancado.json().etapas[0].apontamentos[0].maquinas[0].uso, 8.5, 'as quantidades continuam');

    const listaSem = await sem('GET', '/processos-area');
    assert.equal(listaSem.statusCode, 200, listaSem.body);
    assert.equal(temValor(listaSem.json()), false, 'a lista sem a ação não traz valor');

    const listaCom = await com('GET', '/processos-area');
    assert.equal(listaCom.statusCode, 200, listaCom.body);
    assert.equal(listaCom.json()[0].custo.total, 1275);

    // O administrador vê sem precisar da ação.
    assert.equal((await x.req('GET', '/processos-area')).json()[0].custo.total, 1275);

    // As opções do formulário e os erros não passam pelo filtro (e seguem iguais).
    const erro = await sem('GET', '/processos-area?empresa_id=nao-existe');
    assert.ok(erro.statusCode < 500, erro.body);
  });
});

describe('ATIVIDADES-F1 — funções puras', () => {
  test('o valor da saída do produto entra em "produtos"; saída sem valor conta como linha sem custo', () => {
    const publico = comoProcessoAreaPublico({
      id: 'p', empresa_id: 'e', area_id: 'a', area_nome: 'A', modelo_processo_id: 'm', modelo_processo_nome: 'M', data_inicio: new Date('2027-01-05T00:00:00Z'),
      area_trabalhada_ha: '0', situacao: 'ABERTO',
      etapas: [{
        id: 'et', ordem: 1, tipo_atividade_id: 't', tipo_atividade_nome: 'Adubação', dias_apos_anterior: 0, situacao: 'EM_ANDAMENTO',
        apontamentos: [{
          id: 'ap', data: new Date('2027-01-10T00:00:00Z'), quantidade: '5', medido_em: 'HA',
          produtos: [{ id: 'l1', ordem: 1, quantidade: '10', movimento: { valor_total: '35.125' } }, { id: 'l2', ordem: 2, quantidade: '1', movimento: null }],
          maquinas: [], maoObra: [],
        }],
      }],
    });
    assert.deepEqual(publico.etapas[0].apontamentos[0].custo, { produtos: 35.13, maquinas: 0, mao_de_obra: 0, total: 35.13, linhas_sem_custo: 1 });
    assert.equal(publico.custo.por_ha, null, 'sem área trabalhada, sem R$/ha');
  });

  test('somarCustos arredonda cada parte em centavos e soma o total das partes arredondadas', () => {
    assert.deepEqual(somarCustos([{ produtos: 0.005, maquinas: 0.004, mao_de_obra: 0, linhas_sem_custo: 0 }]), { produtos: 0.01, maquinas: 0, mao_de_obra: 0, total: 0.01, linhas_sem_custo: 0 });
    assert.deepEqual(somarCustos([]), { produtos: 0, maquinas: 0, mao_de_obra: 0, total: 0, linhas_sem_custo: 0 });
  });

  test('semValores tira custo, custo_unitario e valor_total em qualquer profundidade e mantém o resto', () => {
    const entrada = { custo: { total: 1 }, etapas: [{ custo: 1, apontamentos: [{ quantidade: 2, produtos: [{ valor_total: 3, quantidade: 4 }], maquinas: [{ custo_unitario: 5, uso: 6 }] }] }], data: new Date(0) };
    const saida = semValores(entrada);
    assert.equal(temValor(saida), false);
    assert.equal(saida.etapas[0].apontamentos[0].produtos[0].quantidade, 4);
    assert.equal(saida.etapas[0].apontamentos[0].maquinas[0].uso, 6);
    assert.ok(saida.data instanceof Date);
  });
});

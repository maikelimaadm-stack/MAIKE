/**
 * D-PROD-773 — relatórios e automações enxergam os módulos criados no MAK Studio, pelas rotas reais e contra PostgreSQL:
 * cada pessoa só com os módulos e os campos que ela vê, cada fazenda com os que recebe, e nada de teste nem cancelado.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { aplicarNaAutomacao, automacaoVazia, camposDaFonteUsados } from '../../compartilhado/plataforma/automacoes/index.js';
import { nomeDaOpcao } from '../../compartilhado/plataforma/opcoes.js';
import { relatorioVazio } from '../../compartilhado/plataforma/relatorios/index.js';
import { saidaDeMadeira } from '../../tests/apoio/definicoesDeTeste.js';
import { FALHAS_ATE_PARAR } from '../src/plataforma/automacoes/rodar.js';
import { rodarRegrasDaPlataforma } from '../src/plataforma/porta/index.js';
import { portaMaike } from '../src/plataforma/porta/portaMaike.js';
import { criarApp, encerrar, garantirEmpresaDeTeste, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, linha, op, prisma } from './makStudioApoio.mjs';

let app; let A; let B; let outra; let chamar; let criar; let publicar; let madeira; let fonte;
const documento = () => { const d = saidaDeMadeira(); delete d.integracoes; return d; };
const paraTodos = async (doc, t = A) => certo(await publicar(t.admin, certo(await publicar(t.admin, await criar(t.admin, { documento: doc }))).definicao, 'todos')).definicao;
const lancar = async (o = {}, extra = {}) => {
  const r = await chamar(A.admin, 'POST', '/studio/registros', {
    operation_id: op(), modulo_id: madeira.id, versao_definicao: 1, empresa_id: A.empresa.id, ambiente: 'real', registro_id: randomUUID(), acao: 'criar',
    valores: { c_data: '2026-12-20', c_motorista: 'João Ávila', c_especie: 'o_teca', c_quantidade: '10', c_preco: '100', c_destino: 'Serraria', ...o }, ...extra,
  });
  assert.equal(r.status, 201, JSON.stringify(r.corpo));
  return r.corpo.registro;
};
const relatorio = (o = {}) => ({
  ...relatorioVazio('Madeira por espécie'), fonte, periodo: { tipo: 'intervalo', de: '2026-12-01', ate: '2026-12-31' }, grupos: [{ campo: 'c_especie_nome' }],
  colunas: [{ id: 'm3', nome: 'Volume', conta: 'soma', campo: 'c_quantidade' }, { id: 'n', nome: 'Saídas', conta: 'contagem' }], ...o,
});
const gerar = (doc, token = A.admin, empresa_id = A.empresa.id) => chamar(token, 'POST', '/plataforma/relatorios/gerar', { empresa_id, documento: doc });
const exportar = (token) => app.inject({ method: 'POST', url: '/plataforma/relatorios/exportar', headers: { authorization: `Bearer ${token}` }, payload: { empresa_id: A.empresa.id, documento: relatorio(), formato: 'csv' } });
const montador = async (token) => certo(await chamar(token, 'GET', '/plataforma/relatorios/montador')).existe.fontes;

before(async () => {
  process.env[CHAVE] = '*';
  app = await criarApp();
  await app.ready();
  await limparBanco();
  const cena = cenarioDoStudio(app);
  ({ chamar, criar, publicar } = cena);
  A = await cena.montar();
  B = await cena.montar();
  outra = { id: `emp-${randomUUID().slice(0, 8)}` };
  await garantirEmpresaDeTeste(prisma(), A.c, outra.id);
  madeira = await paraTodos(documento());
  fonte = `studio.${madeira.id}`;
  await lancar();
  await lancar({ c_quantidade: '2.5' });
  await lancar({ c_quantidade: '4', c_data: '2026-11-30' });
  await lancar({ c_quantidade: '99' }, { ambiente: 'teste' });
});
beforeEach(() => { process.env[CHAVE] = '*'; });
after(async () => {
  delete process.env[CHAVE];
  await limparBanco();
  await app.close();
  await encerrar();
});

describe('relatórios', () => {
  test('o módulo aparece para montar, e o relatório soma só os registros reais do período', async () => {
    const f = (await montador(A.admin))[fonte];
    assert.deepEqual([f.nome, f.modulo, f.natureza, f.data, f.chave], ['Saídas de madeira', 'studio', 'fato', 'c_data', ['registro']]);
    const campo = (id) => f.campos.find((c) => c.id === id);
    assert.deepEqual([campo('c_especie').interno, campo('registro').interno, campo('c_especie_nome').nome, campo('c_especie_nome').opcoes, campo('situacao').opcoes.includes('Cancelado')], [true, true, 'Espécie', ['Teca', 'Eucalipto', 'Outra'], false]);
    const r = certo(await gerar(relatorio()));
    assert.deepEqual([r.linhas.map((l) => [l.valores.c_especie_nome, l.valores.n, Number(l.valores.m3)]), r.registros, r.dados], [[['Teca', '2', 12.5]], 2, 'Saídas de madeira']);
    const lista = certo(await gerar(relatorio({ grupos: [], colunas: [{ id: 's', campo: 'situacao' }], se: { campo: 'c_especie_nome', op: 'igual', valor: 'Teca' } })));
    assert.deepEqual(lista.linhas.map((l) => l.valores.s), ['Aberto', 'Aberto'], 'a situação sai em palavras');
  });

  test('D-PROD-777: o registro nasce num dia da fazenda, e a data deixar de ser obrigatória não derruba o que já foi montado', async () => {
    await prisma().empresa.update({ where: { cliente_id_id: { cliente_id: A.c, id: outra.id } }, data: { fuso_horario: 'America/Cuiaba' } });
    const doc = documento();
    doc.nome = 'Visitas';
    doc.campos.push({ id: 'c_chegada', tipo: 'data_hora', rotulo: 'Chegada' });
    const m = await paraTodos(doc);
    const por = (campo) => ({ ...relatorioVazio('v'), fonte: `studio.${m.id}`, periodo: { tipo: 'intervalo', de: '2026-12-19', ate: '2026-12-19', ...(campo ? { campo } : {}) }, colunas: [{ id: 'd', campo: 'criado_em_dia' }, { id: 'c', campo: 'c_chegada_dia' }] });
    const r = await chamar(A.admin, 'POST', '/studio/registros', {
      operation_id: op(), modulo_id: m.id, versao_definicao: 1, empresa_id: outra.id, ambiente: 'real', registro_id: randomUUID(), acao: 'criar',
      valores: { c_data: '2026-12-01', c_motorista: 'Zé', c_especie: 'o_teca', c_quantidade: '1', c_preco: '1', c_destino: 'x', c_chegada: '2026-12-20T02:30:00.000Z' },
    });
    assert.equal(r.status, 201, JSON.stringify(r.corpo));
    // 22h30 do dia 19 em Cuiabá já é dia 20 em Londres.
    await prisma().registroStudio.update({ where: { cliente_id_id: { cliente_id: A.c, id: r.corpo.registro.id } }, data: { criado_em: new Date('2026-12-20T02:30:00Z') } });
    const abre = async (d) => certo(await gerar(d, A.admin, outra.id)).linhas.map((l) => Object.values(l.valores));
    assert.deepEqual([await abre(por('criado_em_dia')), await abre(por('c_chegada_dia')), await abre(por())], [[['2026-12-19', '2026-12-19']], [['2026-12-19', '2026-12-19']], []]);
    assert.equal((await gerar({ ...por(), periodo: { ...por().periodo, campo: 'c_total' } }, A.admin, outra.id)).status, 400, 'por um valor, não'); 

    const [antes, sem] = [por('c_data'), { ...por(), periodo: null }];
    assert.deepEqual([(await gerar(antes, A.admin, outra.id)).status, (await gerar(sem, A.admin, outra.id)).status], [200, 200], 'o período é livre');
    doc.campos.find((c) => c.id === 'c_data').obrigatorio = false;
    const { versao } = await prisma().definicao.findUnique({ where: { id: m.id } });
    const mudada = await chamar(A.admin, 'PUT', `/studio/definicoes/${m.id}/rascunho`, { operation_id: op(), versao, documento: doc });
    assert.equal(mudada.status, 200, JSON.stringify(mudada.corpo));
    certo(await publicar(A.admin, certo(await publicar(A.admin, mudada.corpo.definicao)).definicao, 'todos'));
    const f = (await montador(A.admin))[`studio.${m.id}`];
    assert.deepEqual([f.natureza, f.data, f.datas], ['cadastro', null, ['c_data', 'c_chegada_dia', 'criado_em_dia', 'alterado_em_dia']]);
    assert.deepEqual([(await gerar(antes, A.admin, outra.id)).status, (await gerar(sem, A.admin, outra.id)).status, (await gerar(por(), A.admin, outra.id)).status], [200, 200, 400], 'sem dizer a data, recusa: nunca troca por outra');
  });

  test('D-PROD-777: a data que filtra é a mesma para todos, e quem não a vê não recebe o resultado por outra', async () => {
    const doc = {
      formato: 1, tipo: 'modulo', nome: 'Contratos', categoria: 'operacao', titulo: ['c_nome'], grupos_acesso: [{ id: 'g_valores', nome: 'Valores' }],
      campos: [
        { id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome', obrigatorio: true }, { id: 'c_pagto', tipo: 'data', rotulo: 'Pago em', obrigatorio: true, grupo_acesso: 'g_valores' },
        { id: 'c_entrega', tipo: 'data', rotulo: 'Entregue em', obrigatorio: true }, { id: 'c_tipo', tipo: 'lista', rotulo: 'Tipo', opcoes: [{ id: 'o_a', rotulo: 'IATF' }, { id: 'o_b', rotulo: 'dia' }] },
      ],
    };
    const m = await paraTodos(doc);
    const por = { ...relatorioVazio('v'), fonte: `studio.${m.id}`, periodo: { tipo: 'mes_atual' }, colunas: [{ id: 'n', campo: 'c_nome' }] };
    const semGrupo = await A.pessoa([linha(`studio:${m.id}`, ['visualizar'])]);
    assert.deepEqual([(await gerar(por)).status, (await gerar(por, semGrupo.token)).status], [200, 400]);
    const existe = certo(await chamar(A.admin, 'GET', '/plataforma/automacoes/montador')).existe;
    const regra = { ...automacaoVazia('x'), olhar: { fonte: `studio.${m.id}`, periodo: { tipo: 'mes_atual', campo: 'c_pagto' } }, entao: [{ id: 'a', tipo: 'avisar', titulo: 'x', texto: '{c_nome}' }] };
    assert.deepEqual(camposDaFonteUsados(regra, existe), ['c_nome', 'c_pagto'], 'quem não vê a data que filtrou não recebe o aviso');
    const tipo = existe.fontes[`studio.${m.id}`].campos.find((c) => c.id === 'c_tipo_nome');
    assert.deepEqual(['IATF', 'dia'].map((v) => nomeDaOpcao(v, tipo)), ['IATF', 'dia'], 'o que a pessoa escreveu fica como está');
  });

  test('guardado e publicado, continua abrindo; quem não vê o módulo não o recebe', async () => {
    const meu = await chamar(A.admin, 'POST', '/plataforma/relatorios/meus', { documento: relatorio() });
    assert.deepEqual([meu.status, meu.corpo.problemas], [201, []], JSON.stringify(meu.corpo));
    const d = await criar(A.admin, { documento: { ...relatorio(), tipo: 'relatorio' } });
    const no_ar = certo(await publicar(A.admin, certo(await publicar(A.admin, d)).definicao, 'todos')).definicao;
    const lista = async (token, e = A.empresa.id) => certo(await chamar(token, 'GET', `/plataforma/relatorios?empresa_id=${e}`));
    const minha = await lista(A.admin);
    assert.deepEqual([minha.publicados.map((r) => r.id), minha.meus.map((r) => r.abre)], [[no_ar.id], [true]]);
    const ve = await A.pessoa([linha(fonteDaPermissao(), ['visualizar'])]);
    const semNada = await A.pessoa([]);
    assert.deepEqual([(await lista(ve.token)).publicados.length, (await lista(semNada.token)).publicados.length], [1, 0]);
    assert.equal((await gerar(relatorio(), semNada.token)).status, 403);
    assert.ok(!(fonte in await montador(semNada.token)));
  });

  test('campo restrito não aparece nem se soma; exportar pede a ação do módulo', async () => {
    const ve = await A.pessoa([linha(fonteDaPermissao(), ['visualizar'])]);
    assert.ok(!(await montador(ve.token))[fonte].campos.some((c) => c.id === 'c_total'));
    const total = { id: 'v', nome: 'Valor', conta: 'soma', campo: 'c_total' };
    const dela = certo(await gerar(relatorio({ colunas: [...relatorio().colunas, total] }), ve.token));
    assert.deepEqual([dela.escondidas, 'v' in dela.linhas[0].valores], [1, false]);
    assert.equal(Number(certo(await gerar(relatorio({ colunas: [total] }))).total.valores.v), 1250);
    assert.equal((await exportar(ve.token)).statusCode, 403);
    const leva = await A.pessoa([linha(fonteDaPermissao(), ['visualizar', 'exportar'])]);
    const arquivo = await exportar(leva.token);
    assert.equal(arquivo.statusCode, 200, arquivo.body);
    assert.match(arquivo.body, /Teca/);
  });

  test('outro cliente, fazenda que não recebe o módulo e Studio desligado: não abre', async () => {
    assert.equal((await gerar(relatorio(), B.admin, B.empresa.id)).status, 403);
    assert.equal(certo(await gerar(relatorio(), A.admin, outra.id)).registros, 0, 'a outra fazenda não tem registro');
    const { versao } = await prisma().definicao.findUnique({ where: { id: madeira.id } });
    const acesso = (v, empresas) => chamar(A.admin, 'PUT', `/studio/definicoes/${madeira.id}/acesso`, { operation_id: op(), versao: v, empresas, testadores: [] });
    const { definicao } = certo(await acesso(versao, [A.empresa.id]));
    assert.equal((await gerar(relatorio(), A.admin, outra.id)).status, 403);
    assert.equal((await gerar(relatorio())).status, 200);
    certo(await acesso(definicao.versao, null));
    process.env[CHAVE] = B.usuario.id;
    assert.equal((await gerar(relatorio())).status, 403);
    const contexto = { auth: { clienteId: A.c, usuarioId: A.usuario.id, login: A.usuario.login } };
    assert.deepEqual((await portaMaike.pessoaComModulos(contexto, A.empresa.id)).fontesCriadas, []);
  });
});

describe('automações', () => {
  const regra = () => {
    const r = aplicarNaAutomacao(automacaoVazia('Carga grande'), [
      { op: 'no_horario', hora: 7 }, { op: 'olhar_dados', fonte, periodo: { tipo: 'ultimos_dias', dias: 3000 } }, { op: 'definir_condicao', condicao: { campo: 'c_quantidade', op: 'maior', valor: '5' } },
      { op: 'avisar', aviso: { categoria: 'tarefa', prioridade: 'normal', titulo: 'Carga grande', texto: '{c_especie_nome}: {c_quantidade}' } },
    ]);
    assert.ok(r.ok, JSON.stringify(r));
    return r.definicao;
  };
  const chaveDaLinha = (id) => ({ cliente_id_definicao_id_empresa_id: { cliente_id: A.c, definicao_id: id, empresa_id: A.empresa.id } });

  test('simular, publicar, ligar e avisar; o aviso chega só a quem vê o módulo e os campos', async () => {
    const s = certo(await chamar(A.admin, 'POST', '/plataforma/automacoes/simular', { empresa_id: A.empresa.id, documento: regra() }));
    assert.deepEqual([s.ok, s.simulacao?.agora.total], [true, 1], JSON.stringify(s));
    assert.match(s.simulacao.agora.aviso.texto, /Teca: 10 m³/);

    const d = certo(await publicar(A.admin, certo(await publicar(A.admin, await criar(A.admin, { documento: regra() }))).definicao, 'todos')).definicao;
    certo(await chamar(A.admin, 'POST', '/plataforma/automacoes/ligar', { empresa_id: A.empresa.id, operation_id: op(), definicao_id: d.id, ativo: true }));
    const devida = () => prisma().automacao.update({ where: chaveDaLinha(d.id), data: { proxima_em: new Date(0) } });
    await devida();
    const r = await rodarRegrasDaPlataforma();
    assert.equal(r.avisos, 1, (await prisma().automacao.findUnique({ where: chaveDaLinha(d.id) })).ultimo_erro);
    await devida();
    assert.equal((await rodarRegrasDaPlataforma()).avisos, 0, 'a mesma carga não avisa de novo');
    const resumo = certo(await chamar(A.admin, 'GET', `/plataforma/automacoes?empresa_id=${A.empresa.id}`)).automacoes[0].resumo.map((x) => x.valor).join(' ');
    assert.match(resumo, /Saídas de madeira/);
    assert.doesNotMatch(resumo, /studio\./);

    const avisos = async (p) => certo(await chamar(p.token, 'GET', `/plataforma/avisos?empresa_id=${A.empresa.id}`)).itens;
    const ve = await A.pessoa([linha(fonteDaPermissao(), ['visualizar'])]);
    const semNada = await A.pessoa([]);
    assert.deepEqual([(await avisos(ve)).map((a) => a.titulo), await avisos(semNada)], [['Carga grande'], []]);
    const [{ id }] = await avisos(ve);
    const marcar = async (p) => certo(await chamar(p.token, 'POST', '/plataforma/avisos/marcar', { empresa_id: A.empresa.id, ids: [id], acao: 'ler' })).marcados;
    assert.deepEqual([await marcar(ve), await marcar(semNada)], [1, 0]);
  });

  test('a simulação diz quem não receberia, e o módulo fora do ar para a regra com o motivo', async () => {
    const semNada = await A.pessoa([]);
    const doc = regra();
    doc.entao[0].para = { quem: 'pessoas', pessoas: [A.usuario.id, semNada.u.id] };
    const s = certo(await chamar(A.admin, 'POST', '/plataforma/automacoes/simular', { empresa_id: A.empresa.id, documento: doc }));
    assert.ok(s.simulacao.avisos.some((a) => a.includes(semNada.u.nome) && !a.includes(A.usuario.id)), JSON.stringify(s.simulacao.avisos));

    const { versao } = await prisma().definicao.findUnique({ where: { id: madeira.id } });
    certo(await chamar(A.admin, 'PUT', `/studio/definicoes/${madeira.id}/situacao`, { operation_id: op(), versao, situacao: 'desativado' }));
    const regras = await prisma().automacao.findMany({ where: { cliente_id: A.c, empresa_id: A.empresa.id, ativo: true } });
    assert.equal(regras.length, 1);
    await prisma().automacao.update({ where: { cliente_id_id: { cliente_id: A.c, id: regras[0].id } }, data: { proxima_em: new Date(0) } });
    assert.equal((await rodarRegrasDaPlataforma()).erros, 1);
    const depois = await prisma().automacao.findUnique({ where: { cliente_id_id: { cliente_id: A.c, id: regras[0].id } } });
    assert.ok(depois.falhas === 1 && FALHAS_ATE_PARAR > 1 && depois.ultimo_erro && !/defeito|sistema/.test(depois.ultimo_erro), depois.ultimo_erro);
  });
});

/** A linha de permissão do módulo. */
function fonteDaPermissao() { return `studio:${madeira.id}`; }

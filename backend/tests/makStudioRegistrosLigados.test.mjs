/** D-PROD-789 — registros ligados e histórico do registro pelas rotas reais, contra PostgreSQL. Dados inventados. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { lerFonte } from '../src/plataforma/catalogoDados/leitorFonte.js';
import { fontesDoStudio } from '../src/plataforma/porta/leiturasStudio.js';
import { criarApp, encerrar, garantirEmpresaDeTeste, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, linha, op, prisma, recusou } from './makStudioApoio.mjs';

let app; let A; let B; let chamar; let talhao; let apl; let paraTodos; let cena;
const M = (nome, campos, extra = {}) => ({ formato: 1, tipo: 'modulo', nome, titulo: ['c_nome'], campos: [{ id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome' }, ...campos], ...extra });
const cmd = (d, o, token = A.admin) => chamar(token, 'POST', '/studio/registros', { operation_id: op(), modulo_id: d.id, versao_definicao: d.versao_real, empresa_id: A.empresa.id, ambiente: 'real', ...o });
const novo = async (d, valores, o = {}) => { const r = await cmd(d, { registro_id: randomUUID(), acao: 'criar', valores, ...o }); assert.equal(r.status, 201, JSON.stringify(r.corpo)); return r.corpo.registro; };
const agir = async (d, r, acao, o = {}) => certo(await cmd(d, { registro_id: r.id, versao_registro: r.versao, acao, ...o })).registro;
const onde = (d, o = {}) => new URLSearchParams({ modulo_id: d.id, empresa_id: A.empresa.id, ambiente: 'real', ...o });
const historico = (d, r, o = {}, token = A.admin) => chamar(token, 'GET', `/studio/registros/${r.id}/historico?${onde(d, o)}`);
const ligados = (d, campo, id, token = A.admin, o = {}) => chamar(token, 'GET', `/studio/registros?${onde(d, { filtros: JSON.stringify([{ campo, op: 'igual', valor: id }]), com_totais: 'true', ...o })}`);

before(async () => {
  process.env[CHAVE] = '*';
  app = await criarApp();
  await app.ready();
  await limparBanco();
  cena = cenarioDoStudio(app);
  ({ chamar } = cena);
  [A, B] = [await cena.montar(), await cena.montar()];
  paraTodos = async (documento) => { const d = certo(await cena.publicar(A.admin, await cena.criar(A.admin, { documento }))).definicao; return certo(await cena.publicar(A.admin, d, 'todos')).definicao; };
  talhao = await paraTodos(M('Talhão', []));
  apl = await paraTodos(M('Aplicação', [
    { id: 'c_talhoes', tipo: 'vinculo', alvo: `modulo:${talhao.id}`, rotulo: 'Talhões', multiplo: true }, { id: 'c_origem', tipo: 'vinculo', alvo: `modulo:${talhao.id}`, rotulo: 'Origem', grupo_acesso: 'g_v' },
    { id: 'c_litros', tipo: 'decimal', rotulo: 'Litros', filtro: true }, { id: 'c_custo', tipo: 'monetario', rotulo: 'Custo', filtro: true, grupo_acesso: 'g_v' }, { id: 'c_cpf', tipo: 'decimal', rotulo: 'CPF' },
  ], { grupos_acesso: [{ id: 'g_v', nome: 'Valores' }], fluxo: { confirmacao: true, aprovacao: { sempre: true } }, telas: { listagem: { totais: ['c_litros', 'c_custo'] } } }));
});
after(async () => { delete process.env[CHAVE]; await limparBanco(); await app.close(); await encerrar(); });

test('ligados: acha pelo índice também no campo de várias escolhas, com quantidade e somas; sem o campo, a soma ou o módulo, nada vaza', async () => {
  const [t1, t2] = [await novo(talhao, { c_nome: 'Norte' }), await novo(talhao, { c_nome: 'Sul' })];
  await novo(apl, { c_nome: 'A', c_talhoes: [{ id: t1.id }, { id: t2.id }], c_litros: '2', c_custo: '10' });
  await novo(apl, { c_nome: 'B', c_talhoes: [{ id: t2.id }], c_origem: { id: t1.id }, c_litros: '5', c_custo: '20' });
  const dois = certo(await ligados(apl, 'c_talhoes', t2.id, A.admin, { limite: '1' }));
  assert.deepEqual([dois.quantidade, dois.totais, dois.registros.map((r) => r.valores.c_nome), dois.proximo !== null], [2, { c_litros: '7', c_custo: '30' }, ['B'], true]);
  assert.deepEqual(certo(await ligados(apl, 'c_talhoes', t1.id)).registros.map((r) => r.valores.c_nome), ['A']);

  const semGrupo = await A.pessoa([linha(`studio:${talhao.id}`, ['visualizar']), linha(`studio:${apl.id}`, ['visualizar'])]);
  const seu = certo(await ligados(apl, 'c_talhoes', t2.id, semGrupo.token));
  assert.deepEqual([seu.quantidade, seu.totais], [2, { c_litros: '7' }]);
  assert.ok(seu.registros.every((r) => !('c_custo' in r.valores) && !('c_origem' in r.valores)));
  recusou(await ligados(apl, 'c_origem', t1.id, semGrupo.token), 400, 'filtro_invalido');
  const soTalhao = await A.pessoa([linha(`studio:${talhao.id}`, ['visualizar'])]);
  recusou(await ligados(apl, 'c_talhoes', t1.id, soTalhao.token), 403, 'sem_permissao');
  // A definição que chega à tela não diz para onde aponta o campo que ela não vê.
  const { definicoes } = certo(await chamar(semGrupo.token, 'GET', `/studio/disponiveis?empresa_id=${A.empresa.id}`));
  assert.equal(definicoes.find((d) => d.id === apl.id).documento.campos.find((c) => c.id === 'c_origem').alvo, undefined);
});

test('histórico: o que se fez, por quem, de quê para quê, do mais novo para o mais antigo e em páginas', async () => {
  let r = await novo(apl, { c_nome: 'Carga', c_litros: '3', c_custo: '10', c_cpf: '12345678901' });
  r = await agir(apl, r, 'alterar', { valores: { c_litros: '4.5', c_custo: '777', c_cpf: '10987654321' } });
  r = await agir(apl, r, 'confirmar');
  r = await agir(apl, r, 'recusar', { motivo: 'Dose errada' });
  r = await agir(apl, r, 'confirmar', { valores: { c_litros: '4' } });
  r = await agir(apl, r, 'aprovar');
  await agir(apl, r, 'cancelar', { motivo: 'Choveu' });
  const { passos, proximo } = certo(await historico(apl, r));
  assert.equal(proximo, null);
  assert.deepEqual(passos.map((p) => p.feito), ['cancelar', 'aprovar', 'pedir_aprovacao', 'recusar', 'pedir_aprovacao', 'alterar', 'criar']);
  assert.ok(passos.every((p) => p.quem === A.usuario.nome && !Number.isNaN(Date.parse(p.em)) && p.feito_em === null));
  assert.deepEqual(passos.map((p) => p.motivo), ['Choveu', null, null, 'Dose errada', null, null, null]);
  assert.deepEqual(passos[2].mudancas, [{ campo: 'c_litros', de: '4.5', para: '4' }]);
  // O documento sai mascarado da trilha: num número, a máscara não se lê, e só se diz que mudou.
  assert.deepEqual(passos[5].mudancas, [{ campo: 'c_litros', de: '3', para: '4.5' }, { campo: 'c_custo', de: '10', para: '777' }, { campo: 'c_cpf', de: null, para: null, sem_valor: true }]);
  assert.deepEqual(passos[6].mudancas, []);

  const vistos = [];
  let cursor;
  do { const p = certo(await historico(apl, r, { limite: '3', ...(cursor ? { cursor } : {}) })); assert.ok(p.passos.length <= 3); vistos.push(...p.passos); cursor = p.proximo; } while (cursor);
  assert.deepEqual(vistos, passos);
  recusou(await historico(apl, r, { cursor: 'torto' }), 400, 'cursor_invalido');

  const semGrupo = await A.pessoa([linha(`studio:${apl.id}`, ['visualizar'])]);
  const seu = await historico(apl, r, {}, semGrupo.token);
  assert.deepEqual(certo(seu).passos[5].mudancas.map((m) => m.campo), ['c_litros', 'c_cpf']);
  assert.ok(!JSON.stringify(seu.corpo).includes('777') && !JSON.stringify(seu.corpo).includes('c_custo'));
});

test('histórico: mudança só no campo restrito não diz qual; sem o módulo, de outra fazenda, de outro ambiente ou de outro cliente, não abre', async () => {
  let r = await novo(apl, { c_nome: 'X', c_custo: '1' });
  r = await agir(apl, r, 'alterar', { valores: { c_custo: '2' } });
  const semGrupo = await A.pessoa([linha(`studio:${apl.id}`, ['visualizar'])]);
  assert.deepEqual(certo(await historico(apl, r, {}, semGrupo.token)).passos[0], { ...certo(await historico(apl, r)).passos[0], mudancas: [] });
  recusou(await historico(apl, r, {}, (await A.pessoa([linha(`studio:${talhao.id}`, ['visualizar'])])).token), 403, 'sem_permissao');
  recusou(await historico(apl, r, { ambiente: 'teste' }), 404, 'nao_encontrado');
  recusou(await historico(talhao, r), 404, 'nao_encontrado');
  const outra = `emp-${randomUUID().slice(0, 8)}`;
  await garantirEmpresaDeTeste(prisma(), A.c, outra);
  recusou(await historico(apl, r, { empresa_id: outra }), 404, 'nao_encontrado');
  assert.ok((await historico(apl, r, {}, B.admin)).status >= 403);
  await agir(apl, r, 'excluir');
  recusou(await historico(apl, r), 404, 'nao_encontrado');
});

test('histórico: o que foi feito sem internet guarda a hora do aparelho e a de quando chegou', async () => {
  const ontem = new Date(Date.now() - 86_400_000).toISOString();
  const r = await novo(apl, { c_nome: 'Ontem' }, { criado_no_aparelho: ontem });
  const [p] = certo(await historico(apl, r)).passos;
  assert.equal(p.feito_em, ontem);
  assert.ok(Date.parse(p.em) - Date.parse(ontem) > 86_000_000);
});

test('nome no vínculo: quando um campo que entrava nele vira restrito, o nome guardado não sai mais na lista, no registro, na lista de itens, no histórico nem no relatório', async () => {
  const pessoaDoTalhao = (titulo, extra = {}) => ({ ...M('Dono', [{ id: 'c_apelido', tipo: 'texto_curto', rotulo: 'Apelido', ...(extra.grupos_acesso ? { grupo_acesso: 'g_v' } : {}) }], extra), titulo });
  let alvo = await paraTodos(pessoaDoTalhao(['c_nome', 'c_apelido']));
  const cita = { tipo: 'vinculo', alvo: `modulo:${alvo.id}` };
  const mod = await paraTodos(M('Visita', [{ id: 'c_quem', rotulo: 'Quem', ...cita }, { id: 'c_varios', rotulo: 'Vários', multiplo: true, ...cita }, { id: 'c_itens', tipo: 'subtabela', rotulo: 'Itens', campos: [{ id: 'i_quem', rotulo: 'Quem', ...cita }] }]));
  const [um, dois] = [await novo(alvo, { c_nome: 'Ana', c_apelido: 'XPTO' }), await novo(alvo, { c_nome: 'Bia', c_apelido: 'XPTO' })];
  let r = await novo(mod, { c_nome: 'V', c_quem: { id: um.id }, c_varios: [{ id: um.id }, { id: dois.id }], c_itens: [{ linha_id: 'l1', valores: { i_quem: { id: um.id } } }] });
  assert.equal(r.valores.c_quem.rotulo, 'Ana · XPTO');
  r = await agir(mod, r, 'alterar', { valores: { c_quem: { id: dois.id } } });

  alvo = certo(await chamar(A.admin, 'PUT', `/studio/definicoes/${alvo.id}/rascunho`, { operation_id: op(), versao: alvo.versao, documento: pessoaDoTalhao(['c_nome'], { grupos_acesso: [{ id: 'g_v', nome: 'V' }] }) })).definicao;
  alvo = certo(await cena.publicar(A.admin, alvo)).definicao;
  certo(await cena.publicar(A.admin, alvo, 'todos'));
  const semGrupo = await A.pessoa([linha(`studio:${mod.id}`, ['visualizar', 'editar'])]);
  const listado = certo(await chamar(semGrupo.token, 'GET', `/studio/registros?${onde(mod)}`)).registros[0];
  assert.deepEqual([listado.valores.c_quem.rotulo, listado.valores.c_varios.map((x) => x.rotulo), listado.valores.c_itens[0].valores.i_quem.rotulo], ['Bia', ['Ana', 'Bia'], 'Ana']);
  assert.equal(certo(await chamar(semGrupo.token, 'GET', `/studio/registros/${r.id}?${onde(mod)}`)).registro.valores.c_quem.rotulo, 'Bia');
  const passos = certo(await historico(mod, r, {}, semGrupo.token)).passos;
  assert.deepEqual(passos[0].mudancas.map((m) => [m.de.rotulo, m.para.rotulo]), [['Ana', 'Bia']]);
  const baixado = await chamar(semGrupo.token, 'GET', `/studio/aparelho/${A.empresa.id}/real/${mod.id}/v1/registros`);
  const conflito = await cmd(mod, { registro_id: r.id, versao_registro: 1, acao: 'alterar', valores: { c_nome: 'W' } }, semGrupo.token);
  assert.equal(conflito.status, 409);
  for (const x of [listado, passos, certo(baixado), conflito.corpo]) assert.ok(!JSON.stringify(x).includes('XPTO'), JSON.stringify(x));

  const fonte = (await fontesDoStudio(prisma(), { auth: { clienteId: A.c, usuarioId: semGrupo.u.id, login: semGrupo.u.login } }, A.empresa.id)).find((f) => f.id === `studio.${mod.id}`);
  const linhas = await lerFonte(fonte, { tx: prisma(), clienteId: A.c, empresaId: A.empresa.id, campos: fonte.campos.map((c) => c.id), hoje: '2026-12-22' });
  assert.ok(JSON.stringify(linhas).includes('Bia') && !JSON.stringify(linhas).includes('XPTO'), JSON.stringify(linhas));
});

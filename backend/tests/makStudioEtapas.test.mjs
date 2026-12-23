/** D-PROD-785 — passar de etapa pelas rotas reais, contra PostgreSQL: a permissão, a passagem, a condição, o confirmado, o filtro e a trilha. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { colunasDe } from '../src/plataforma/porta/destinos/camposDoStudio.js';
import { fatosDoStudio } from '../src/plataforma/porta/leiturasStudio.js';
import { lancamentoDe } from '../src/plataforma/porta/lancarNoModulo.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, linha, op, prisma, recusou } from './makStudioApoio.mjs';

let app; let A; let cena; let d;
const documento = {
  formato: 1, tipo: 'modulo', nome: 'Encomenda', titulo: ['c_cliente'],
  campos: [
    { id: 'c_cliente', tipo: 'texto_curto', rotulo: 'Cliente', obrigatorio: true }, { id: 'c_peso', tipo: 'decimal', rotulo: 'Peso' },
    { id: 'c_etapa', tipo: 'situacao', rotulo: 'Etapa', filtro: true, opcoes: [{ id: 'o_pedido', rotulo: 'Pedido' }, { id: 'o_cortado', rotulo: 'Cortado' }, { id: 'o_entregue', rotulo: 'Entregue' }] },
  ],
  fluxo: { confirmacao: true, etapas: { campo: 'c_etapa', inicial: 'o_pedido', fim: ['o_entregue'], passagens: [{ de: 'o_pedido', para: 'o_cortado' }, { de: 'o_cortado', para: 'o_entregue', acao: 'aprovar', quando: { campo: 'c_peso', op: 'nao_vazio' } }] } },
};
before(async () => {
  process.env[CHAVE] = '*';
  app = await criarApp();
  await app.ready();
  await limparBanco();
  cena = cenarioDoStudio(app);
  A = await cena.montar();
  d = await cena.criar(A.admin, { documento });
  for (const para of ['teste', 'todos']) d = certo(await cena.publicar(A.admin, d, para)).definicao;
});
after(async () => { delete process.env[CHAVE]; await limparBanco(); await app.close(); await encerrar(); });

const enviar = (token, o) => cena.chamar(token, 'POST', '/studio/registros', { operation_id: op(), modulo_id: d.id, versao_definicao: d.versao_real, empresa_id: A.empresa.id, ambiente: 'real', ...o });
const passar = (token, r, etapa, o = {}) => enviar(token, { acao: 'passar', registro_id: r.id, versao_registro: r.versao, etapa, ...o });

test('quem não pode é recusado; confirmado, a etapa anda, entra no filtro e fica na trilha; repetir não passa de novo', async () => {
  let r = (await enviar(A.admin, { acao: 'criar', registro_id: randomUUID(), valores: { c_cliente: 'Ana', c_peso: '10', c_etapa: 'o_entregue' } })).corpo.registro;
  assert.equal(r.valores.c_etapa, 'o_pedido');
  recusou(await passar(A.admin, r, 'o_entregue'), 409, 'passagem_nao_permitida');
  assert.equal((await passar(A.admin, r, 'x'.repeat(80))).status, 400);
  r = certo(await enviar(A.admin, { acao: 'confirmar', registro_id: r.id, versao_registro: r.versao })).registro;

  const { token } = await A.pessoa([linha(`studio:${d.id}`, ['visualizar', 'editar'])]);
  const { token: soVe } = await A.pessoa([linha(`studio:${d.id}`, ['visualizar'])]);
  recusou(await passar(soVe, r, 'o_cortado'), 403, 'sem_permissao_etapa');
  const pedido = { operation_id: op() };
  const feito = certo(await passar(token, r, 'o_cortado', pedido));
  assert.deepEqual([feito.registro.situacao, feito.registro.valores, feito.versao], ['confirmado', { c_cliente: 'Ana', c_peso: '10', c_etapa: 'o_cortado' }, 3]);
  assert.deepEqual([certo(await passar(token, r, 'o_cortado', pedido)).repetido, (await prisma().registroStudio.findUnique({ where: { cliente_id_id: { cliente_id: A.c, id: r.id } } })).versao], [true, 3]);
  recusou(await passar(token, r, 'o_cortado'), 409, 'registro_desatualizado');
  recusou(await passar(token, feito.registro, 'o_entregue'), 403, 'sem_permissao_etapa');

  const filtros = JSON.stringify([{ campo: 'c_etapa', op: 'igual', valor: 'o_cortado' }]);
  const lista = certo(await cena.chamar(A.admin, 'GET', `/studio/registros?${new URLSearchParams({ modulo_id: d.id, empresa_id: A.empresa.id, filtros })}`));
  assert.deepEqual(lista.registros.map((x) => x.id), [r.id]);
  const [ultima] = await prisma().auditLog.findMany({ where: { cliente_id: A.c, entidade: 'RegistroStudio', entidade_id: r.id }, orderBy: { createdAt: 'desc' }, take: 1 });
  assert.equal(ultima.acao, 'studio.registro.mudou_de_etapa');
});
test('a condição da passagem é do servidor', async () => {
  const r = (await enviar(A.admin, { acao: 'criar', registro_id: randomUUID(), valores: { c_cliente: 'Bia' } })).corpo.registro;
  const cortado = certo(await passar(A.admin, r, 'o_cortado')).registro;
  recusou(await passar(A.admin, cortado, 'o_entregue'), 409, 'condicao_da_etapa');
});
test('passar de etapa dispara a automação de quem espera a etapa mudar', async () => {
  const r = (await enviar(A.admin, { acao: 'criar', registro_id: randomUUID(), valores: { c_cliente: 'Caio' } })).corpo.registro;
  certo(await passar(A.admin, r, 'o_cortado'));
  const { eventos } = await fatosDoStudio(prisma(), { auth: { clienteId: A.c, usuarioId: A.usuario.id, login: A.usuario.login } }, { empresa_id: A.empresa.id, tipos: [`studio.${d.id}.mudou.c_etapa`], ate: new Date(Date.now() + 1000).toISOString() });
  assert.deepEqual(eventos.filter((e) => e.entidade_id === r.id).map((e) => e.tipo), [`studio.${d.id}.mudou.c_etapa`]);
});
test('a etapa não vem da planilha nem do registro que a automação deixa pronto: todo registro começa na primeira', () => {
  const daPlanilha = colunasDe(documento, null);
  assert.deepEqual([daPlanilha.campos.map((c) => c.id), daPlanilha.fora.map((c) => c.sinonimos[0]), daPlanilha.impede], [['c_cliente', 'c_peso'], ['Etapa'], null]);
  assert.deepEqual(Object.keys(lancamentoDe(documento, null).campos), ['c_cliente', 'c_peso']);
});

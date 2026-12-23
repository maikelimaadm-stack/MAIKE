/** D-PROD-814 — a revisão do MAK Studio pelas rotas reais, contra PostgreSQL: a etapa que não vaza, não volta e aparece no registro antigo; e voltar a uma versão de antes. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { lerFonte } from '../src/plataforma/catalogoDados/leitorFonte.js';
import { fontesDoStudio } from '../src/plataforma/porta/leiturasStudio.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, linha, op, prisma, recusou } from './makStudioApoio.mjs';

let app; let A; let cena; let d; let velha;
const ETAPAS = { campo: 'c_etapa', inicial: 'o_pedido', fim: ['o_entregue'], passagens: [{ de: 'o_pedido', para: 'o_cortado' }, { de: 'o_cortado', para: 'o_entregue' }] };
const documento = {
  formato: 1, tipo: 'modulo', nome: 'Encomenda', titulo: ['c_cliente'], grupos_acesso: [{ id: 'g_chefes', nome: 'Chefes' }],
  campos: [
    { id: 'c_cliente', tipo: 'texto_curto', rotulo: 'Cliente', obrigatorio: true }, { id: 'c_peso', tipo: 'decimal', rotulo: 'Peso' },
    { id: 'c_dia', tipo: 'data', rotulo: 'Dia da entrega' },
    { id: 'c_etapa', tipo: 'situacao', rotulo: 'Etapa', filtro: true, opcoes: [{ id: 'o_pedido', rotulo: 'Pedido' }, { id: 'o_cortado', rotulo: 'Cortado' }, { id: 'o_entregue', rotulo: 'Entregue' }] },
  ],
  fluxo: { confirmacao: true },
};
const mudar = async (...alteracoes) => {
  d = certo(await cena.chamar(A.admin, 'PATCH', `/studio/definicoes/${d.id}`, { operation_id: op(), versao: d.versao, alteracoes })).definicao;
  await publicar();
};
const publicar = async () => { for (const para of ['teste', 'todos']) d = certo(await cena.publicar(A.admin, d, para)).definicao; };
const enviar = (token, o) => cena.chamar(token, 'POST', '/studio/registros', { operation_id: op(), modulo_id: d.id, versao_definicao: d.versao_real, empresa_id: A.empresa.id, ambiente: 'real', ...o });
const novo = async (valores) => { const r = await enviar(A.admin, { acao: 'criar', registro_id: randomUUID(), valores }); assert.equal(r.status, 201, JSON.stringify(r.corpo)); return r.corpo.registro; };
const listar = async (filtros) => certo(await cena.chamar(A.admin, 'GET', `/studio/registros?${new URLSearchParams({ modulo_id: d.id, empresa_id: A.empresa.id, filtros: JSON.stringify(filtros) })}`));
const naEtapa = async (valor) => (await listar([{ campo: 'c_etapa', op: 'igual', valor }])).registros.map((r) => r.valores.c_cliente).sort();

before(async () => {
  process.env[CHAVE] = '*';
  app = await criarApp();
  await app.ready();
  await limparBanco();
  cena = cenarioDoStudio(app);
  A = await cena.montar();
  d = await cena.criar(A.admin, { documento });
  await publicar();
  velha = d.versao_real;
});
after(async () => { delete process.env[CHAVE]; await limparBanco(); await app.close(); await encerrar(); });

test('o registro de antes das etapas está na primeira: na lista, no filtro e no relatório; esvaziá-la pela versão antiga não a volta', async () => {
  await novo({ c_cliente: 'Ana' });
  const bia = await novo({ c_cliente: 'Bia', c_etapa: 'o_cortado' });
  await mudar({ op: 'definir_etapas', etapas: ETAPAS });
  assert.deepEqual(certo(await cena.chamar(A.admin, 'POST', `/studio/definicoes/${d.id}/indice`, {})).faltam, 0);
  assert.deepEqual([await naEtapa('o_pedido'), await naEtapa('o_cortado')], [['Ana'], ['Bia']]);
  assert.deepEqual((await listar([])).registros.map((r) => [r.valores.c_cliente, r.valores.c_etapa]).sort(), [['Ana', 'o_pedido'], ['Bia', 'o_cortado']]);

  const [fonte] = await fontesDoStudio(prisma(), { auth: { clienteId: A.c, usuarioId: A.usuario.id, login: A.usuario.login } }, A.empresa.id);
  const linhas = await lerFonte(fonte, { tx: prisma(), clienteId: A.c, empresaId: A.empresa.id, campos: ['registro', 'c_cliente', 'c_etapa_nome'], hoje: '2026-12-22' });
  assert.deepEqual(linhas.map((l) => [l.c_cliente, l.c_etapa_nome]).sort(), [['Ana', 'Pedido'], ['Bia', 'Cortado']]);

  const r = certo(await enviar(A.admin, { acao: 'alterar', registro_id: bia.id, versao_registro: bia.versao, versao_definicao: velha, valores: { c_etapa: null, c_peso: '5' } }));
  assert.deepEqual([r.registro.valores.c_etapa, r.registro.valores.c_peso, r.avisos.map((a) => a.codigo)], ['o_cortado', '5', ['etapa_so_passando']]);
});

test('o campo que a etapa nova torna obrigatório é cobrado antes de passar', async () => {
  await mudar({ op: 'alterar_campo', campo: 'c_dia', dados: { obrigatorio_se: { campo: 'c_etapa', op: 'igual', valor: 'o_cortado' } } });
  const r = await novo({ c_cliente: 'Caio' });
  const passar = (x) => enviar(A.admin, { acao: 'passar', registro_id: x.id, versao_registro: x.versao, etapa: 'o_cortado' });
  const nao = await passar(r);
  recusou(nao, 409, 'registro_invalido');
  assert.equal(nao.corpo.details.erros[0].campo, 'c_dia');
  const pronto = certo(await enviar(A.admin, { acao: 'alterar', registro_id: r.id, versao_registro: r.versao, valores: { c_dia: '2026-12-22' } })).registro;
  assert.equal(certo(await passar(pronto)).registro.valores.c_etapa, 'o_cortado');
});

test('com a etapa restrita, quem não a vê recebe a mesma resposta para qualquer palpite', async () => {
  const r = await novo({ c_cliente: 'Davi' });
  await mudar(...['c_etapa', 'c_dia'].map((campo) => ({ op: 'alterar_campo', campo, dados: { grupo_acesso: 'g_chefes' } })));
  const { token } = await A.pessoa([linha(`studio:${d.id}`, ['visualizar', 'novo', 'editar'])]);
  const iguais = async (o, palpites) => new Set(await Promise.all(palpites.map(async (x) => { const { status, corpo } = await enviar(token, { registro_id: r.id, versao_registro: r.versao, ...o(x) }); assert.ok(status >= 400); return JSON.stringify([status, corpo.message, corpo.details]); })));
  assert.equal((await iguais((etapa) => ({ acao: 'passar', etapa }), ['o_pedido', 'o_cortado', 'o_entregue', 'o_nada'])).size, 1);
  assert.equal((await iguais((c_etapa) => ({ acao: 'alterar', valores: { c_etapa } }), ['o_pedido', 'o_cortado'])).size, 1);
});

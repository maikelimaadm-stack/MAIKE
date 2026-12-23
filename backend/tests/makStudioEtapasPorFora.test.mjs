/**
 * D-PROD-814 — as etapas do processo vistas de fora, contra PostgreSQL: a planilha e a automação não prometem uma etapa que a
 * gravação não faz, e passar de etapa é um fato que dispara automação.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { aplicarNaAutomacao, automacaoVazia } from '../../compartilhado/plataforma/automacoes/index.js';
import { agendador } from '../src/plataforma/porta/agendador.js';
import { colunasDe } from '../src/plataforma/porta/destinos/camposDoStudio.js';
import { rodarRegrasDaPlataforma } from '../src/plataforma/porta/index.js';
import { lancamentoDe } from '../src/plataforma/porta/lancarNoModulo.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, op, prisma } from './makStudioApoio.mjs';

const documento = () => ({
  formato: 1, tipo: 'modulo', nome: 'Pedido', nome_plural: 'Pedidos', titulo: ['c_cliente'],
  campos: [
    { id: 'c_cliente', tipo: 'texto_curto', rotulo: 'Cliente', obrigatorio: true }, { id: 'c_lido', tipo: 'codigo_lido', rotulo: 'Etiqueta' },
    { id: 'c_etapa', tipo: 'lista', rotulo: 'Etapa', opcoes: [{ id: 'o_novo', rotulo: 'Pedido' }, { id: 'o_entregue', rotulo: 'Entregue' }] },
    { id: 'c_assinou', tipo: 'assinatura', rotulo: 'Assinatura' }, { id: 'c_onde', tipo: 'ponto_geografico', rotulo: 'Onde' },
  ],
  fluxo: { etapas: { campo: 'c_etapa', inicial: 'o_novo', fim: ['o_entregue'], passagens: [{ de: 'o_novo', para: 'o_entregue' }] } },
});

test('a etapa não entra pela planilha nem pelo lançamento da automação; a etiqueta entra como código', () => {
  const { campos, fora, impede } = colunasDe(documento(), null);
  assert.deepEqual(campos.map((c) => [c.id, c.tipo]), [['c_cliente', 'texto'], ['c_lido', 'codigo']]);
  assert.match(fora.find((x) => x.sinonimos[0] === 'Etapa').motivo, /começa na primeira etapa/);
  assert.equal(impede, null);
  assert.deepEqual(lancamentoDe(documento(), null), { campos: { c_cliente: { nome: 'Cliente', especie: 'texto', obrigatorio: true }, c_lido: { nome: 'Etiqueta', especie: 'texto', obrigatorio: false } }, impede: null });
});

describe('passar de etapa', () => {
  let app; let A; let chamar; let d;
  before(async () => {
    process.env[CHAVE] = '*';
    app = await criarApp(); await app.ready(); await limparBanco();
    const cena = cenarioDoStudio(app);
    chamar = cena.chamar; A = await cena.montar();
    d = await cena.criar(A.admin, { documento: documento() });
    for (const ate of [undefined, 'todos']) d = certo(await cena.publicar(A.admin, d, ate)).definicao;
  });
  after(async () => { delete process.env[CHAVE]; await limparBanco(); await app.close(); await encerrar(); });

  test('dispara a automação que espera a etapa, uma vez, com a etapa nova', async () => {
    const F = `studio.${d.id}`;
    const r = aplicarNaAutomacao(automacaoVazia('Entregou'), [
      { op: 'quando_acontecer', fatos: [`${F}.mudou.c_etapa`] }, { op: 'olhar_dados', fonte: F, so_do_fato: true }, { op: 'definir_condicao', condicao: { campo: 'c_etapa_nome', op: 'igual', valor: 'Entregue' } },
      { op: 'avisar', aviso: { categoria: 'tarefa', prioridade: 'normal', titulo: 'Pedido', texto: '{c_cliente}: {c_etapa_nome}', juntar: false } },
    ]);
    assert.ok(r.ok, JSON.stringify(r));
    const cena = cenarioDoStudio(app);
    let a = await cena.criar(A.admin, { documento: r.definicao });
    for (const ate of [undefined, 'todos']) a = certo(await cena.publicar(A.admin, a, ate)).definicao;
    certo(await chamar(A.admin, 'POST', '/plataforma/automacoes/ligar', { empresa_id: A.empresa.id, operation_id: op(), definicao_id: a.id, ativo: true }));
    const onde = { cliente_id_definicao_id_empresa_id: { cliente_id: A.c, definicao_id: a.id, empresa_id: A.empresa.id } };
    await prisma().automacao.update({ where: onde, data: { cursor_eventos: agendador.cursorDoFato({ id: '0', ocorrido_em: new Date(Date.now() - 86_400_000).toISOString() }) } });

    const comum = { modulo_id: d.id, versao_definicao: 1, empresa_id: A.empresa.id, ambiente: 'real', registro_id: randomUUID() };
    const criado = await chamar(A.admin, 'POST', '/studio/registros', { ...comum, operation_id: op(), acao: 'criar', valores: { c_cliente: 'Joana' } });
    assert.ok([200, 201].includes(criado.status), JSON.stringify(criado.corpo));
    const passou = await chamar(A.admin, 'POST', '/studio/registros', { ...comum, operation_id: op(), acao: 'passar', etapa: 'o_entregue', versao_registro: criado.corpo.registro.versao });
    assert.ok([200, 201].includes(passou.status), JSON.stringify(passou.corpo));
    // O atraso de segurança da leitura: a trilha vai para o passado.
    await prisma().auditLog.updateMany({ where: { cliente_id: A.c }, data: { createdAt: new Date(Date.now() - 10 * 60_000) } });
    const rodar = async () => { await prisma().automacao.update({ where: onde, data: { proxima_em: new Date(0) } }); const { erros } = await rodarRegrasDaPlataforma(); assert.equal(erros, 0); return prisma().avisoInterno.findMany({ where: { cliente_id: A.c } }); };
    assert.deepEqual((await rodar()).map((x) => [x.texto, x.registro_id]), [['Joana: Entregue', comum.registro_id]]);
    assert.equal((await rodar()).length, 1);
  });
});

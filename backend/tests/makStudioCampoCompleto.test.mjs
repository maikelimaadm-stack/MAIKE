/** D-PROD-782 — no servidor e no banco: valor inicial do que a pessoa só vê, várias escolhas e o grupo dado pela rota que a tela Permissões usa. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';

import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, linha, op, recusou } from './makStudioApoio.mjs';

let app; let A; let d; let s;
before(async () => {
  process.env[CHAVE] = '*';
  app = await criarApp();
  await app.ready();
  await limparBanco();
  s = cenarioDoStudio(app);
  A = await s.montar();
});
after(async () => {
  delete process.env[CHAVE];
  await limparBanco();
  await app.close();
  await encerrar();
});

const consulta = (o = {}) => new URLSearchParams({ modulo_id: d.id, empresa_id: A.empresa.id, ...o });
const criar = (token, valores, versao = 1) => s.chamar(token, 'POST', '/studio/registros', { operation_id: op(), acao: 'criar', modulo_id: d.id, versao_definicao: versao, empresa_id: A.empresa.id, ambiente: 'real', registro_id: randomUUID(), valores });

describe('o campo completo', () => {
  test('publica com tudo e guarda como a tela pediu', async () => {
    d = await s.criar(A.admin, { documento: {
      formato: 1, tipo: 'modulo', nome: 'Visita', categoria: 'outros', titulo: ['c_nome'], grupos_acesso: [{ id: 'g_valores', nome: 'Valores' }],
      campos: [
        { id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome', max_caracteres: 10 },
        { id: 'c_hora', tipo: 'data_hora', rotulo: 'Lançado às', padrao: 'agora', somente_leitura: true },
        { id: 'c_turma', tipo: 'vinculo', alvo: 'usuario', multiplo: true, rotulo: 'Turma', padrao: 'usuario_atual', filtro: true },
        { id: 'c_taxa', tipo: 'decimal', rotulo: 'Taxa', padrao: '3', minimo: '1', maximo: '9', casas: 1, grupo_acesso: 'g_valores' },
        { id: 'c_grau', tipo: 'lista', rotulo: 'Grau', opcoes: [{ id: 'o_alto', rotulo: 'Alto', cor: 'vermelho' }, { id: 'o_baixo', rotulo: 'Baixo' }] },
        { id: 'c_motivo', tipo: 'texto_curto', rotulo: 'Motivo', obrigatorio_se: { campo: 'c_grau', op: 'igual', valor: 'o_alto' } },
      ],
    } });
    for (const para of ['teste', 'todos']) d = certo(await s.publicar(A.admin, d, para)).definicao;
    const antiga = new Date(Date.now() - 3600_000).toISOString();
    const r = await criar(A.admin, { c_nome: 'Ana', c_hora: antiga });
    assert.equal(r.status, 201, JSON.stringify(r.corpo));
    const { valores } = r.corpo.registro;
    assert.deepEqual([valores.c_turma.map((x) => x.id), valores.c_taxa, valores.c_hora > antiga], [[A.usuario.id], '3', true]);
    for (const errado of [{ c_nome: 'Comprido demais' }, { c_taxa: '9.5' }, { c_taxa: '2.55' }, { c_grau: 'o_alto' }]) recusou(await criar(A.admin, errado), 400, 'registro_invalido');
  });

  test('várias escolhas: cada uma acha o registro no filtro', async () => {
    const outro = await A.pessoa([linha(`studio:${d.id}`, ['visualizar', 'novo'])]);
    certo({ ...(await criar(A.admin, { c_nome: 'Duas', c_turma: [{ id: A.usuario.id, rotulo: '' }, { id: outro.u.id, rotulo: '' }] })), status: 200 });
    const nomes = async (valor) => certo(await s.chamar(A.admin, 'GET', `/studio/registros?${consulta({ filtros: JSON.stringify([{ campo: 'c_turma', op: 'igual', valor }]) })}`)).registros.map((x) => x.valores.c_nome).sort();
    assert.deepEqual([await nomes(A.usuario.id), await nomes(outro.u.id)], [['Ana', 'Duas'], ['Duas']]);
  });

  test('o grupo vem da permissão da pessoa: quem vê cria com o valor inicial, quem altera muda, quem não tem não recebe', async () => {
    const dar = (grupos) => A.pessoa([linha(`studio:${d.id}`, ['visualizar', 'novo', 'editar'], grupos ? { grupos } : {})]);
    const [ve, altera, sem] = await Promise.all([dar({ g_valores: 'ver' }), dar({ g_valores: 'editar' }), dar()]);
    const taxa = async (p, valores) => { const r = await criar(p.token, valores); return r.status === 201 ? r.corpo.registro.valores.c_taxa : r.corpo.details.motivo; };
    assert.deepEqual([await taxa(ve, { c_taxa: '3' }), await taxa(ve, { c_taxa: '4' }), await taxa(altera, { c_taxa: '4' }), await taxa(sem, { c_nome: 'X' }), await taxa(sem, { c_taxa: '3' })], ['3', 'registro_invalido', '4', undefined, 'registro_invalido']);
    const disponivel = async (p) => certo(await s.chamar(p.token, 'GET', `/studio/disponiveis?empresa_id=${A.empresa.id}`)).definicoes.find((x) => x.id === d.id);
    assert.deepEqual([(await disponivel(ve)).grupos, (await disponivel(sem)).documento.campos.find((c) => c.id === 'c_taxa')], [{ g_valores: 'ver' }, { id: 'c_taxa', tipo: 'decimal', rotulo: 'Taxa', grupo_acesso: 'g_valores', oculto: true }]);
    // Feito numa versão antiga (celular sem sinal): o valor inicial de quem só vê continua valendo.
    const nova = certo(await s.chamar(A.admin, 'PATCH', `/studio/definicoes/${d.id}`, { operation_id: op(), versao: d.versao, alteracoes: [{ op: 'alterar_campo', campo: 'c_nome', dados: { rotulo: 'Pessoa' } }] })).definicao;
    d = nova;
    for (const para of ['teste', 'todos']) d = certo(await s.publicar(A.admin, d, para)).definicao;
    assert.deepEqual([await taxa(ve, { c_taxa: '3' }), await taxa(ve, { c_taxa: '5' })], ['3', 'registro_invalido']);
  });
});

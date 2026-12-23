/** Segunda volta de revisão do MAK Studio (núcleo e servidor), pelas rotas reais contra PostgreSQL: cada teste falhava antes da correção. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { montarRegistro } from '../src/plataforma/porta/lancarNoModulo.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, linha, op, prisma } from './makStudioApoio.mjs';

let app; let A; let cena;
const M = (campos, extra = {}) => ({ formato: 1, tipo: 'modulo', nome: `Volta ${randomUUID().slice(0, 6)}`, titulo: [], campos, ...extra });
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const doTeste = async (documento) => certo(await cena.publicar(A.admin, await cena.criar(A.admin, { documento }))).definicao;
const mudar = async (d, ...alteracoes) => certo(await cena.publicar(A.admin, certo(await cena.chamar(A.admin, 'PATCH', `/studio/definicoes/${d.id}`, { operation_id: op(), versao: d.versao, alteracoes })).definicao)).definicao;
const enviar = (d, o, token = A.admin) => cena.chamar(token, 'POST', '/studio/registros', { operation_id: op(), modulo_id: d.id, versao_definicao: d.versao_teste, empresa_id: A.empresa.id, ambiente: 'teste', ...o });
const novo = async (d, valores, o = {}) => { const r = await enviar(d, { acao: 'criar', registro_id: randomUUID(), valores, ...o }); assert.equal(r.status, 201, JSON.stringify(r.corpo)); return r.corpo.registro; };
const agir = (d, r, acao, o = {}) => enviar(d, { registro_id: r.id, versao_registro: r.versao, acao, ...o });
const onde = (d, o = {}) => new URLSearchParams({ modulo_id: d.id, empresa_id: A.empresa.id, ambiente: 'teste', ...o });
const listar = (d, o, token = A.admin) => cena.chamar(token, 'GET', `/studio/registros?${onde(d, o)}`);

before(async () => {
  process.env[CHAVE] = '*';
  app = await criarApp();
  await app.ready();
  await limparBanco();
  cena = cenarioDoStudio(app);
  A = await cena.montar();
});
after(async () => { delete process.env[CHAVE]; await limparBanco(); await app.close(); await encerrar(); });

const NOME = { id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome', filtro: true, ordenavel: true };
const VALOR = { id: 'c_valor', tipo: 'monetario', rotulo: 'Valor', grupo_acesso: 'g_v' };
const DIA = { id: 'c_dia', tipo: 'data', rotulo: 'Dia' };
const GRUPOS = { grupos_acesso: [{ id: 'g_v', nome: 'Valores' }] };
/** Uma pessoa que usa o módulo sem ver os valores. */
const semValores = async (d) => {
  const { u, token } = await A.pessoa([linha(`studio:${d.id}`, ['visualizar', 'novo', 'editar'])]);
  return { token, d: certo(await cena.chamar(A.admin, 'PUT', `/studio/definicoes/${d.id}/acesso`, { operation_id: op(), versao: d.versao, empresas: null, testadores: [u.id] })).definicao };
};

test('emoji no corte do título e caractere que o banco não guarda: o registro grava, ou a recusa diz o motivo', async () => {
  const d = await doTeste(M([NOME, { id: 'c_foto', tipo: 'foto', rotulo: 'Foto' }, { id: 'c_quando', tipo: 'data_hora', rotulo: 'Quando', filtro: true }], { titulo: ['c_nome'], fluxo: { confirmacao: true } }));
  const nome = `${'a'.repeat(199)}😀 fim`;
  assert.equal((await novo(d, { c_nome: nome })).valores.c_nome, nome);
  await novo(d, { c_nome: `${'a'.repeat(189)}😀 fim` });
  const id = randomUUID();
  const foto = { arquivo_id: id, nome: `${'a'.repeat(119)}😀.png`, mime: 'image/png', tamanho: Math.floor((PNG.replace(/=+$/, '').length * 3) / 4) };
  await novo(d, { c_foto: [foto] }, { arquivos: [{ arquivo_id: id, mime: 'image/png', conteudo: PNG }] });
  assert.equal((await enviar(d, { acao: 'criar', registro_id: randomUUID(), valores: { c_quando: '9999-12-31T23:00-05:00' } })).status, 400);
  const c = certo(await agir(d, await novo(d, { c_nome: 'x' }), 'confirmar')).registro;
  assert.equal((await agir(d, c, 'cancelar', { motivo: 'a\u0000b' })).status, 400);
  assert.equal((await enviar(d, { acao: 'criar', registro_id: randomUUID(), valores: {}, aparelho: 'a\u0000b' })).status, 400);
});

test('o texto longo que uma automação põe pronto num módulo também não parte o emoji', async () => {
  const lancar = { id: 'm', versao: 1, documento: M([NOME]), campos: { c_nome: {} } };
  const { valores } = await montarRegistro(null, { fontesCriadas: [{ lancar }] }, 'm', { c_nome: `${'a'.repeat(254)}😀 fim` }, 'e');
  assert.ok(valores.c_nome.isWellFormed());
});

test('busca, filtro e página adulterados têm resposta de pedido errado, e não de erro do sistema', async () => {
  const d = await doTeste(M([NOME]));
  const cursor = (p) => Buffer.from(JSON.stringify(p)).toString('base64url');
  assert.equal((await listar(d, { busca: 'a\u0000b' })).status, 200);
  assert.equal((await listar(d, { busca: `${'a'.repeat(98)}😀` })).status, 200);
  const errados = [{ filtros: JSON.stringify([{ campo: 'c_nome', op: 'igual', valor: 'a\u0000' }]) }, { cursor: cursor([null, 9999999999]) }, { ordem: 'c_nome', cursor: cursor(['a\u0000', 1]) }];
  for (const o of errados) assert.equal((await listar(d, o)).status, 400, JSON.stringify(o));
});

test('o valor restrito citado num efeito continua escondido depois que o campo é retirado', async () => {
  const receita = (campo) => ({ id: 'i_r', tipo: 'financeiro.receita', liga: { valor: { campo }, data: { campo: 'c_dia' } } });
  let d = await doTeste(M([NOME, DIA, VALOR, { id: 'c_outro', tipo: 'monetario', rotulo: 'Outro' }], { ...GRUPOS, fluxo: { confirmacao: true }, integracoes: [receita('c_valor')] }));
  const r = certo(await agir(d, await novo(d, { c_dia: '2026-12-20', c_valor: '777' }), 'confirmar')).registro;
  const semValor = await novo(d, { c_dia: '2026-12-20', c_outro: '5' });
  const { token, ...x } = await semValores(d);
  const efeitos = async (t, q) => certo(await cena.chamar(t, 'GET', `/studio/registros/${q.id}?${onde(d)}`)).efeitos.map((e) => e.pedido.valor);
  assert.deepEqual(await efeitos(token, r), []);
  d = await mudar(x.d, { op: 'definir_integracao', item: receita('c_outro') }, { op: 'remover_campo', campo: 'c_valor' });
  assert.deepEqual([await efeitos(A.admin, r), await efeitos(token, r)], [['777'], []]);
  // Quem não tem nada escondido naquele registro continua vendo os efeitos dele.
  certo(await agir(d, semValor, 'confirmar'));
  assert.deepEqual(await efeitos(token, semValor), ['5']);
});

test('quem reenvia o comando de outra pessoa não recebe o aviso que fala de um campo que ela não vê', async () => {
  const x = await semValores(await doTeste(M([NOME, VALOR], { ...GRUPOS, regras: [{ id: 'r_alto', quando: { campo: 'c_valor', op: 'maior', valor: '100' }, entao: 'avisar', mensagem: 'valor alto' }, { id: 'r_nome', quando: { campo: 'c_nome', op: 'igual', valor: 'b' }, entao: 'avisar', mensagem: 'nome b' }] })));
  const comando = { operation_id: op(), acao: 'criar', registro_id: randomUUID(), valores: { c_nome: 'b', c_valor: '888' } };
  const avisos = async (token) => (await enviar(x.d, comando, token)).corpo.avisos.map((a) => a.mensagem);
  assert.deepEqual([await avisos(A.admin), await avisos(A.admin), await avisos(x.token)], [['valor alto', 'nome b'], ['valor alto', 'nome b'], ['nome b']]);
});

test('campo retirado já com outro tipo não publica', async () => {
  const d = await doTeste(M([NOME, DIA]));
  const r = certo(await cena.chamar(A.admin, 'PATCH', `/studio/definicoes/${d.id}`, { operation_id: op(), versao: d.versao, alteracoes: [{ op: 'alterar_campo', campo: 'c_dia', dados: { tipo: 'texto_curto' } }, { op: 'remover_campo', campo: 'c_dia' }] })).definicao;
  assert.equal((await cena.publicar(A.admin, r)).status, 400);
});

test('ao mesmo tempo: o mesmo envio grava uma vez, e de duas mudanças diferentes só uma entra', async () => {
  const d = await doTeste(M([NOME]));
  const r = await novo(d, { c_nome: 'a' });
  const o = { operation_id: op(), valores: { c_nome: 'b' } };
  const iguais = await Promise.all([1, 2].map(() => agir(d, r, 'alterar', o)));
  assert.deepEqual(iguais.map((x) => [x.status, x.corpo.versao]), [[200, 2], [200, 2]]);
  const outras = await Promise.all(['c', 'd'].map((c_nome) => agir(d, { ...r, versao: 2 }, 'alterar', { valores: { c_nome } })));
  assert.deepEqual(outras.map((x) => x.status).sort(), [200, 409]);
});

test('saída marcada para o último dia do calendário deixa o lançamento pronto, em vez de travar a confirmação', async () => {
  process.env.MAK_STUDIO_EFEITOS_LIGADOS = 'estoque.saida';
  try {
    const produto = await prisma().produto.create({ data: { cliente_id: A.c, empresa_id: A.empresa.id, unidade_principal_estoque: 'KG', numero_produto: 'P-1', nome_produto: 'Sal' } });
    const deposito = await prisma().localEstoque.create({ data: { cliente_id: A.c, numero_local: '9001', nome: 'Galpão' } });
    const vinculo = (id, alvo, rotulo) => ({ id, tipo: 'vinculo', alvo, rotulo, obrigatorio: true });
    const t = await doTeste(M([vinculo('c_produto', 'produto', 'Produto'), vinculo('c_deposito', 'local_estoque', 'Depósito'), { id: 'c_q', tipo: 'peso', rotulo: 'Quanto', obrigatorio: true }, DIA], {
      fluxo: { confirmacao: true }, integracoes: [{ id: 'i_s', tipo: 'estoque.saida', liga: { produto: { campo: 'c_produto' }, deposito: { campo: 'c_deposito' }, quantidade: { campo: 'c_q' }, data: { campo: 'c_dia' } } }],
    }));
    const d = { ...t, ...certo(await cena.publicar(A.admin, t, 'todos')).definicao };
    const r = await novo(d, { c_produto: { id: produto.id }, c_deposito: { id: deposito.id }, c_q: '1', c_dia: '9999-12-31' }, { ambiente: 'real' });
    assert.equal(certo(await agir(d, r, 'confirmar', { ambiente: 'real' })).registro.situacao, 'confirmado');
    assert.equal(await prisma().propostaAutomacao.count({ where: { cliente_id: A.c, origem: r.id } }), 1);
  } finally { delete process.env.MAK_STUDIO_EFEITOS_LIGADOS; }
});

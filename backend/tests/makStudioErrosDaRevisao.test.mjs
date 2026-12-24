/** D-PROD-787 — os outros erros achados na revisão do MAK Studio: aprovação, versões, lançamento pronto, conferência ao publicar e contas. */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { relatorioVazio } from '../../compartilhado/plataforma/relatorios/index.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, linha, op, prisma, recusou } from './makStudioApoio.mjs';

let app; let A; let chamar; let criar; let publicar; let produto; let deposito;
const M = (campos, extra = {}) => ({ formato: 1, tipo: 'modulo', nome: `M ${randomUUID().slice(0, 6)}`, titulo: [], campos, ...extra });
const TEXTO = { id: 'c_o', tipo: 'texto_curto', rotulo: 'Obs' };
const emTeste = async (doc) => certo(await publicar(A.admin, await criar(A.admin, { documento: doc }))).definicao;
const paraTodos = async (doc) => certo(await publicar(A.admin, await emTeste(doc), 'todos')).definicao;
const alterar = async (d, alteracoes) => certo(await chamar(A.admin, 'PATCH', `/studio/definicoes/${d.id}`, { operation_id: op(), versao: d.versao, alteracoes })).definicao;
const novaVersao = async (d, alteracoes) => certo(await publicar(A.admin, certo(await publicar(A.admin, await alterar(d, alteracoes))).definicao, 'todos')).definicao;
const situacao = async (d, s) => certo(await chamar(A.admin, 'PUT', `/studio/definicoes/${d.id}/situacao`, { operation_id: op(), versao: d.versao, situacao: s })).definicao;
const cmd = (d, o, token = A.admin) => chamar(token, 'POST', '/studio/registros', { operation_id: op(), modulo_id: d.id, versao_definicao: d.versao_real, empresa_id: A.empresa.id, ambiente: 'real', ...o });
const tentar = (d, valores, o = {}, token) => cmd(d, { registro_id: randomUUID(), acao: 'criar', valores, ...o }, token);
const novo = async (d, valores) => { const r = await tentar(d, valores); assert.equal(r.status, 201, JSON.stringify(r.corpo)); return r.corpo.registro; };
const agir = (d, r, acao, o = {}) => cmd(d, { registro_id: r.id, versao_registro: r.versao, acao, ...o });
const ler = async (d, r) => certo(await chamar(A.admin, 'GET', `/studio/registros/${r.id}?modulo_id=${d.id}&empresa_id=${A.empresa.id}`));
const propostas = async (token = A.admin) => certo(await chamar(token, 'GET', `/plataforma/propostas?empresa_id=${A.empresa.id}`)).propostas;
const decidir = (p, como) => chamar(A.admin, 'POST', `/plataforma/propostas/${p.id}/${como}`, { empresa_id: A.empresa.id });
/** Módulo que deixa uma saída pronta; `quantidade` é o campo c_q (e o que ele precisar). */
const comSaida = (quantidade, extra = [], liga = {}, x = {}) => M([
  { id: 'c_produto', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto', obrigatorio: true }, { id: 'c_deposito', tipo: 'vinculo', alvo: 'local_estoque', rotulo: 'Depósito', obrigatorio: true }, ...quantidade, ...extra,
], { fluxo: { confirmacao: true }, integracoes: [{ id: 'i_s', tipo: 'estoque.saida', liga: { produto: { campo: 'c_produto' }, deposito: { campo: 'c_deposito' }, quantidade: { campo: 'c_q' }, ...liga } }], ...x });
const ESTOQUE = { modulo_id: 'suporte-mapa', tela_id: 'sup-estoque', visualizar: true, saida: true };
const PESO = { id: 'c_q', tipo: 'peso', rotulo: 'Peso' };
const base = () => ({ c_produto: { id: produto.id }, c_deposito: { id: deposito.id } });
const confirmado = async (d, v) => certo(await agir(d, await novo(d, { ...base(), ...v }), 'confirmar')).registro;

before(async () => {
  process.env[CHAVE] = '*';
  process.env.MAK_STUDIO_EFEITOS_LIGADOS = 'estoque.saida';
  app = await criarApp();
  await app.ready();
  await limparBanco();
  ({ chamar, criar, publicar } = cenarioDoStudio(app));
  A = await cenarioDoStudio(app).montar();
  produto = await prisma().produto.create({ data: { cliente_id: A.c, empresa_id: A.empresa.id, unidade_principal_estoque: 'KG', numero_produto: 'P-1', nome_produto: 'Sal' } });
  deposito = await prisma().localEstoque.create({ data: { cliente_id: A.c, numero_local: '9001', nome: 'Galpão' } });
  const compra = certo(await chamar(A.admin, 'GET', '/estoque/motivos-entrada')).items.find((m) => m.nome === 'Compra').id;
  await chamar(A.admin, 'PUT', '/perfis-financeiros-empresa', { empresa_id: A.empresa.id, pais: 'BR', moeda: 'BRL', locale: 'pt-BR' });
  const e = await chamar(A.admin, 'POST', '/estoque/entradas', { empresa_id: A.empresa.id, operation_id: op(), motivo_id: compra, data_entrada: '2026-12-01', itens: [{ produto_id: produto.id, local_estoque_id: deposito.id, unidade: 'KG', quantidade: '10000', custo_unitario: '3' }] });
  assert.equal(e.status, 201, JSON.stringify(e.corpo));
});
beforeEach(async () => { await prisma().propostaAutomacao.deleteMany({ where: { cliente_id: A.c } }); });
after(async () => { delete process.env[CHAVE]; delete process.env.MAK_STUDIO_EFEITOS_LIGADOS; await limparBanco(); await app.close(); await encerrar(); });

test('saída excluída no Estoque: o registro diz "desfeito", e não "lançado"', async () => {
  const d = await paraTodos(comSaida([PESO]));
  const r = await confirmado(d, { c_q: '7' });
  const lancada = certo(await decidir((await propostas())[0], 'confirmar')).registro;
  assert.equal((await ler(d, r)).efeitos[0].estado, 'lancado');
  const s = await prisma().saidaEstoque.findUnique({ where: { cliente_id_id: { cliente_id: A.c, id: lancada.id } } });
  assert.ok((await chamar(A.admin, 'POST', `/estoque/saidas/${s.id}/excluir`, { empresa_id: A.empresa.id, versao: s.versao, motivo: 'engano', operation_id: op() })).status < 300);
  assert.equal((await ler(d, r)).efeitos[0].estado, 'desfeito');
  // Cancelar encerra o lançamento de vez.
  certo(await agir(d, r, 'cancelar', { motivo: 'engano' }));
  assert.equal((await prisma().propostaAutomacao.findFirst({ where: { origem: r.id } })).situacao, 'ENCERRADA');
  // No histórico ela foi lançada e desfeita, e não "acabou sem ninguém decidir" (D-PROD-843).
  const historico = async (situacao) => certo(await chamar(A.admin, 'GET', `/plataforma/propostas?empresa_id=${A.empresa.id}&situacao=${situacao}`)).propostas;
  const [feita] = await historico('LANCADA');
  assert.deepEqual([feita.desfeita, Boolean(feita.decidida_por_nome), feita.registro, await historico('NAO_LANCADA')], [true, true, null, []]);
});
test('desligar a confirmação não prende o registro que esperava aprovação nem o confirmado', async () => {
  let d = await paraTodos(M([TEXTO], { fluxo: { confirmacao: true, aprovacao: { sempre: true } } }));
  const pedido = async (c_o) => certo(await agir(d, await novo(d, { c_o }), 'confirmar')).registro;
  const [a, b, c] = [await pedido('a'), await pedido('b'), await pedido('c')];
  const feito = certo(await agir(d, c, 'aprovar')).registro;
  const aberto = await novo(d, { c_o: 'd' });
  d = await novaVersao(d, [{ op: 'definir_fluxo', fluxo: null }]);
  assert.equal(certo(await agir(d, a, 'recusar', { motivo: 'desligou' })).registro.situacao, 'recusado');
  assert.equal(certo(await agir(d, b, 'aprovar')).registro.situacao, 'confirmado');
  assert.equal(certo(await agir(d, feito, 'cancelar', { motivo: 'desligou' })).registro.situacao, 'cancelado');
  recusou(await agir(d, aberto, 'confirmar'), 400, 'sem_confirmacao');
});
test('publicar para teste não religa para todos um módulo desativado', async () => {
  let d = await situacao(await paraTodos(M([TEXTO])), 'desativado');
  const p = await A.pessoa([linha(`studio:${d.id}`, ['visualizar', 'novo'])]);
  recusou(await tentar(d, { c_o: 'x' }, {}, p.token), 403, 'modulo_indisponivel');
  d = await alterar(d, [{ op: 'alterar_campo', campo: 'c_o', dados: { rotulo: 'Nota' } }]);
  await publicar(A.admin, d, 'teste');
  recusou(await tentar(d, { c_o: 'x' }, {}, p.token), 403, 'modulo_indisponivel');
});
test('conta que resulta em data também não publica nos campos de um cadastro do sistema', async () => {
  const r = await publicar(A.admin, await criar(A.admin, { documento: { formato: 1, tipo: 'extensao', alvo: 'setor', nome: 'Campos de Setores', campos: [{ id: 'c_a', tipo: 'data', rotulo: 'Vistoria' }, { id: 'c_f', tipo: 'formula', rotulo: 'Conta', formula: { campo: 'c_a' } }] } }));
  assert.equal(r.status, 400);
  assert.match(r.corpo.message, /não dá um número/);
});
test('decimal que virou inteiro: mudar outro campo do registro antigo responde sem erro, e a regra que usa o número continua valendo', async () => {
  let d = await paraTodos(M([{ id: 'c_q', tipo: 'decimal', rotulo: 'Quantos' }, TEXTO], { regras: [{ id: 'r1', quando: { campo: 'c_q', op: 'maior', valor: '1' }, entao: 'avisar', mensagem: 'muito' }] }));
  const r = await novo(d, { c_q: '1.5' });
  d = await novaVersao(d, [{ op: 'alterar_campo', campo: 'c_q', dados: { tipo: 'inteiro' } }]);
  const depois = certo(await agir(d, r, 'alterar', { valores: { c_o: 'x' } }));
  assert.deepEqual([depois.registro.valores.c_q, depois.avisos.map((a) => a.mensagem)], ['1.5', ['muito']]);
  assert.equal((await tentar(d, { c_q: '1.5' })).status, 400, 'o valor novo é inteiro');
});
test('decimal que virou inteiro: o relatório do módulo soma o valor antigo como ele é', async () => {
  let d = await paraTodos(M([{ id: 'c_q', tipo: 'decimal', rotulo: 'Quantos' }, TEXTO]));
  await novo(d, { c_q: '1.5' });
  d = await novaVersao(d, [{ op: 'alterar_campo', campo: 'c_q', dados: { tipo: 'inteiro' } }]);
  await novo(d, { c_q: '2' });
  const documento = { ...relatorioVazio('R'), fonte: `studio.${d.id}`, colunas: [{ id: 's', nome: 'Soma', conta: 'soma', campo: 'c_q' }, { id: 'm', nome: 'Média', conta: 'media', campo: 'c_q' }] };
  const { linhas } = certo(await chamar(A.admin, 'POST', '/plataforma/relatorios/gerar', { empresa_id: A.empresa.id, documento }));
  assert.deepEqual([linhas[0].valores.s, linhas[0].valores.m], ['3.50', '1.75']);
});
test('quantidade restrita e fora do relatório: vê o lançamento pronto quem vê o campo, e só quem vê', async () => {
  const d = await paraTodos(comSaida([{ ...PESO, grupo_acesso: 'g_qtd', relatorio: false }], [], {}, { grupos_acesso: [{ id: 'g_qtd', nome: 'Quantidades' }] }));
  const r = await confirmado(d, { c_q: '1' });
  assert.equal((await ler(d, r)).efeitos[0].estado, 'proposto');
  const vistas = async (grupos) => (await propostas((await A.pessoa([ESTOQUE, linha(`studio:${d.id}`, ['visualizar'], { grupos })])).token)).length;
  assert.deepEqual([(await propostas()).length, await vistas({ g_qtd: 'ver' }), await vistas({})], [1, 1, 0]);
});
test('versão nova que retira um campo citado não some com o lançamento que já esperava', async () => {
  let d = await paraTodos(comSaida([PESO], [{ id: 'c_dia', tipo: 'data', rotulo: 'Dia', grupo_acesso: 'g_dia' }], { data: { campo: 'c_dia' } }, { grupos_acesso: [{ id: 'g_dia', nome: 'Dias' }] }));
  await confirmado(d, { c_q: '1', c_dia: '2026-12-20' });
  const { data, ...liga } = d.rascunho.integracoes[0].liga;
  assert.ok(data);
  d = await novaVersao(d, [{ op: 'definir_integracao', item: { ...d.rascunho.integracoes[0], liga } }, { op: 'remover_campo', campo: 'c_dia' }]);
  assert.equal((await propostas()).length, 1);
  const semDia = await A.pessoa([ESTOQUE, linha(`studio:${d.id}`, ['visualizar'], { grupos: {} })]);
  assert.deepEqual(await propostas(semDia.token), [], 'a restrição que o campo tinha ao sair continua');
});
test('ligação com campo de várias escolhas não publica', async () => {
  const varios = comSaida([PESO]);
  varios.campos[0].multiplo = true;
  const r = await publicar(A.admin, await criar(A.admin, { documento: varios }));
  assert.equal(r.status, 400);
  assert.match(r.corpo.message, /uma escolha só/);
});
test('quantidade zero ou negativa não confirma, e a recusa diz qual campo corrigir', async () => {
  const d = await paraTodos(comSaida([{ id: 'c_q', tipo: 'decimal', rotulo: 'Quanto usou' }]));
  for (const c_q of ['0', '-5']) {
    const r = await agir(d, await novo(d, { ...base(), c_q }), 'confirmar');
    recusou(r, 400, 'integracao_sem_valor');
    assert.match(r.corpo.message, /"Quanto usou" precisa ser maior que zero/);
  }
  assert.deepEqual(await propostas(), []);
});
test('voltar a uma versão com menos opções, ou com lista de itens mais curta, publica e guarda o que nasceu depois', async () => {
  const voltar = async (doc, alteracoes) => {
    let d = await novaVersao(await paraTodos(doc), alteracoes);
    d = certo(await chamar(A.admin, 'PUT', `/studio/definicoes/${d.id}/rascunho`, { operation_id: op(), versao: d.versao, da_versao: 1 })).definicao;
    return certo(await publicar(A.admin, d)).definicao.rascunho.campos[0];
  };
  const item = { id: 'c_a', tipo: 'texto_curto', rotulo: 'A' };
  const { opcoes } = await voltar(M([{ id: 'c_l', tipo: 'lista', rotulo: 'L', opcoes: [{ id: 'o_a', rotulo: 'A' }] }, TEXTO]), [{ op: 'adicionar_opcao', campo: 'c_l', opcao: { rotulo: 'B' } }]);
  assert.deepEqual(opcoes, [{ id: 'o_a', rotulo: 'A' }, { id: 'o_b', rotulo: 'B', inativa: true }]);
  const { campos } = await voltar(M([{ id: 'c_i', tipo: 'subtabela', rotulo: 'I', campos: [item] }]), [{ op: 'alterar_campo', campo: 'c_i', dados: { campos: [item, { ...item, id: 'c_b', rotulo: 'B' }] } }]);
  assert.deepEqual(campos, [item, { ...item, id: 'c_b', rotulo: 'B', aposentado: true }]);
});
test('campo já retirado não impede publicar', async () => {
  const b = await paraTodos(M([TEXTO]));
  let d = await paraTodos(M([TEXTO, { id: 'c_v', tipo: 'vinculo', alvo: `modulo:${b.id}`, rotulo: 'Ligação' }]));
  await situacao(b, 'arquivado');
  d = await alterar(d, [{ op: 'remover_campo', campo: 'c_v' }]);
  const r = await publicar(A.admin, d);
  assert.equal(r.status, 200, r.corpo.message);
});
test('cópia de um vínculo retirado não publica', async () => {
  let d = await paraTodos(M([TEXTO, { id: 'c_v', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto' }, { id: 'c_u', tipo: 'texto_curto', rotulo: 'Unidade', obrigatorio: true, copiado_de: { vinculo: 'c_v', dado: 'unidade' } }]));
  await novo(d, { c_v: { id: produto.id } });
  d = await alterar(d, [{ op: 'remover_campo', campo: 'c_v' }]);
  const r = await publicar(A.admin, d);
  assert.equal(r.status, 400, 'publicou');
});
test('cópia escondida pela condição se preenche quando o campo aparece', async () => {
  const d = await paraTodos(M([{ id: 'c_ok', tipo: 'sim_nao', rotulo: 'Detalhar' }, { id: 'c_v', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto' }, { id: 'c_u', tipo: 'texto_curto', rotulo: 'Unidade', copiado_de: { vinculo: 'c_v', dado: 'unidade' }, visivel_se: { campo: 'c_ok', op: 'igual', valor: true } }]));
  const r = await novo(d, { c_ok: false, c_v: { id: produto.id } });
  assert.equal(certo(await agir(d, r, 'alterar', { valores: { c_ok: true } })).registro.valores.c_u, 'KG');
});
test('o total da lista não conta os cancelados, e a contagem sim', async () => {
  const d = await paraTodos(M([{ id: 'c_q', tipo: 'decimal', rotulo: 'Q', filtro: true }], { fluxo: { confirmacao: true }, telas: { listagem: { totais: ['c_q'] } } }));
  await novo(d, { c_q: '1' });
  certo(await agir(d, certo(await agir(d, await novo(d, { c_q: '10' }), 'confirmar')).registro, 'cancelar', { motivo: 'engano' }));
  const r = certo(await chamar(A.admin, 'GET', `/studio/registros?modulo_id=${d.id}&empresa_id=${A.empresa.id}&com_totais=true`));
  assert.deepEqual([r.totais.c_q, r.quantidade], ['1', 2]);
});
test('vínculo obrigatório com módulo que só está em teste não vai para todos', async () => {
  const b = await emTeste(M([TEXTO]));
  const ligado = (obrigatorio) => M([TEXTO, { id: 'c_v', tipo: 'vinculo', alvo: `modulo:${b.id}`, rotulo: 'Ligação', obrigatorio }]);
  const d = await emTeste(ligado(true));
  recusou(await publicar(A.admin, d, 'todos'), 400, 'alvo_nao_publicado');
  await paraTodos(ligado(false));
  certo(await publicar(A.admin, b, 'todos'));
  certo(await publicar(A.admin, d, 'todos'));
});
test('quem só vê o campo e devolve o mesmo cadastro, que foi renomeado, não é recusado', async () => {
  const outro = await prisma().produto.create({ data: { cliente_id: A.c, empresa_id: A.empresa.id, unidade_principal_estoque: 'KG', numero_produto: 'P-9', nome_produto: 'Milho' } });
  const d = await paraTodos(M([{ id: 'c_v', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto', grupo_acesso: 'g_v1' }, TEXTO], { grupos_acesso: [{ id: 'g_v1', nome: 'V' }] }));
  const r = await novo(d, { c_v: { id: outro.id }, c_o: 'a' });
  await prisma().produto.update({ where: { id: outro.id }, data: { nome_produto: 'Milho moído' } });
  const p = await A.pessoa([linha(`studio:${d.id}`, ['visualizar', 'editar'], { grupos: { g_v1: 'ver' } }), { modulo_id: 'suporte-mapa', tela_id: 'sup-produtos', visualizar: true }]);
  assert.equal((await cmd(d, { registro_id: r.id, versao_registro: r.versao, acao: 'alterar', valores: { c_v: r.valores.c_v, c_o: 'b' } }, p.token)).status, 200);
});
test('mínimo vazio não abre um campo que não aceita negativo', async () => {
  const d = await paraTodos(M([{ id: 'c_q', tipo: 'quantidade', rotulo: 'Q', minimo: '' }]));
  assert.equal((await tentar(d, { c_q: '-5' })).status, 400);
});
test('opção inativa não entra em registro novo e continua no que já a tinha', async () => {
  const opcoes = [{ id: 'o_a', rotulo: 'A' }, { id: 'o_b', rotulo: 'B' }];
  let d = await paraTodos(M([{ id: 'c_l', tipo: 'lista', rotulo: 'L', opcoes }, { id: 'c_m', tipo: 'lista_multipla', rotulo: 'M', opcoes }, TEXTO]));
  const r = await novo(d, { c_l: 'o_b', c_m: ['o_b'] });
  const velha = d.versao_real;
  d = await novaVersao(d, ['c_l', 'c_m'].map((campo) => ({ op: 'alterar_opcao', campo, opcao: 'o_b', dados: { inativa: true } })));
  for (const valores of [{ c_l: 'o_b' }, { c_m: ['o_a', 'o_b'] }]) recusou(await tentar(d, valores), 400, 'registro_invalido');
  assert.deepEqual(certo(await agir(d, r, 'alterar', { valores: { c_l: 'o_b', c_m: ['o_a', 'o_b'], c_o: 'x' } })).registro.valores.c_m, ['o_a', 'o_b']);
  // Feito sem internet antes de a opção ser desligada: entra, e não fica para revisar.
  const antigo = await tentar(d, { c_l: 'o_b' }, { versao_definicao: velha });
  assert.deepEqual([antigo.status, antigo.corpo.registro.revisar], [201, []]);
});
test('conta ou condição com o número automático não publica', async () => {
  const N = { id: 'c_n', tipo: 'numero_automatico', rotulo: 'N' };
  for (const [campos, extra] of [
    [[N, { id: 'c_f', tipo: 'formula', rotulo: 'F', formula: { op: 'multiplicar', args: [{ campo: 'c_n' }, { valor: '2' }] } }]],
    [[N, { ...TEXTO, visivel_se: { campo: 'c_n', op: 'nao_vazio' } }]],
    [[N, TEXTO], { regras: [{ id: 'r1', quando: { campo: 'c_n', op: 'maior', valor: '100' }, entao: 'avisar', mensagem: 'passou' }] }],
  ]) {
    const r = await publicar(A.admin, await criar(A.admin, { documento: M(campos, extra) }));
    assert.equal(r.status, 400);
    assert.match(r.corpo.message, /número automático/);
  }
});
test('conta grande demais num campo com filtro: recusa com explicação', async () => {
  const q = { campo: 'c_q' };
  const d = await paraTodos(M([{ id: 'c_q', tipo: 'decimal', rotulo: 'Q' }, { id: 'c_f', tipo: 'formula', rotulo: 'F', filtro: true, formula: { op: 'multiplicar', args: [q, q, q] } }]));
  const r = await tentar(d, { c_q: '99999999999999' });
  recusou(r, 400, 'registro_invalido');
  assert.match(r.corpo.message, /F não pôde ser calculado/);
  assert.equal((await novo(d, { c_q: '100000' })).valores.c_f, '1000000000000000');
});
test('a mesma foto duas vezes, no campo ou em dois campos, é guardada uma vez', async () => {
  const d = await paraTodos(M([{ id: 'c_f1', tipo: 'foto', rotulo: 'Antes' }, { id: 'c_f2', tipo: 'foto', rotulo: 'Depois' }]));
  const conteudo = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
  const foto = { arquivo_id: randomUUID(), nome: 'a.jpg', mime: 'image/jpeg', tamanho: conteudo.length };
  const r = await tentar(d, { c_f1: [foto, foto], c_f2: [foto] }, { arquivos: [{ arquivo_id: foto.arquivo_id, mime: foto.mime, conteudo: conteudo.toString('base64') }] });
  assert.equal(r.status, 201, JSON.stringify(r.corpo));
  assert.deepEqual([r.corpo.registro.valores.c_f1, r.corpo.registro.valores.c_f2], [[foto], [foto]]);
});
test('testador desativado depois não impede de salvar o acesso; pessoa que não existe, sim', async () => {
  let d = await emTeste(M([TEXTO]));
  const { u } = await A.pessoa([]);
  const salvar = (testadores) => chamar(A.admin, 'PUT', `/studio/definicoes/${d.id}/acesso`, { operation_id: op(), versao: d.versao, empresas: null, testadores });
  d = certo(await salvar([u.id])).definicao;
  await prisma().usuario.update({ where: { id: u.id }, data: { ativo: false } });
  d = certo(await salvar([u.id, A.usuario.id])).definicao;
  assert.deepEqual(d.acesso.testadores, [u.id, A.usuario.id]);
  d = certo(await salvar([A.usuario.id])).definicao;
  assert.equal((await salvar([u.id])).status, 404, 'desativado não entra como novo');
});
test('mínimo maior que máximo não publica, em número e em data', async () => {
  for (const campo of [{ tipo: 'decimal', minimo: '10', maximo: '9.5' }, { tipo: 'data', minimo: '2026-02-01', maximo: '2026-01-31' }]) {
    const r = await publicar(A.admin, await criar(A.admin, { documento: M([{ id: 'c_x', rotulo: 'X', ...campo }]) }));
    assert.equal(r.status, 400);
    assert.match(r.corpo.message, /o mínimo de "X" é maior que o máximo/);
  }
  await paraTodos(M([{ id: 'c_x', rotulo: 'X', tipo: 'decimal', minimo: '9.5', maximo: '10' }, { id: 'c_y', rotulo: 'Y', tipo: 'inteiro', minimo: '5', maximo: '5' }]));
});
test('cópia de cadastro dentro de uma lista de itens não publica, em vez de ser ignorada', async () => {
  const itens = [{ id: 'c_v', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto' }, { id: 'c_u', tipo: 'texto_curto', rotulo: 'Unidade', copiado_de: { vinculo: 'c_v', dado: 'unidade' } }];
  const r = await publicar(A.admin, await criar(A.admin, { documento: M([{ id: 'c_i', tipo: 'subtabela', rotulo: 'I', campos: itens }]) }));
  assert.equal(r.status, 400);
  assert.match(r.corpo.message, /ainda não copia dado de cadastro/);
});
test('o total dos itens guarda as casas do campo que soma; com casas próprias, arredonda', async () => {
  const total = { id: 'c_t', tipo: 'totalizador', rotulo: 'Total', total: { itens: 'c_i', campo: 'c_n', operacao: 'soma' } };
  const d = await paraTodos(M([{ id: 'c_i', tipo: 'subtabela', rotulo: 'I', campos: [{ id: 'c_n', tipo: 'decimal', rotulo: 'N' }] }, total, { ...total, id: 'c_t2', casas: 2 }]));
  const { valores } = await novo(d, { c_i: ['0.0025', '1.1125'].map((c_n, i) => ({ linha_id: `l${i}`, valores: { c_n } })) });
  assert.deepEqual([valores.c_t, valores.c_t2], ['1.115', '1.12']);
});

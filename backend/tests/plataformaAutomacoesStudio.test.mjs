/**
 * D-PROD-798 — a automação reage ao que acontece num módulo criado no MAK Studio, pelas rotas reais e contra PostgreSQL: o
 * registro nasce, muda, confirma, ou um campo de escolha dele muda; junto com os fatos do sistema, sem perder nem repetir.
 */
import { test, describe, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { aplicarNaAutomacao, automacaoVazia, conferirAutomacao } from '../../compartilhado/plataforma/automacoes/index.js';
import { rodarRegrasDaPlataforma } from '../src/plataforma/porta/index.js';
import { agendador } from '../src/plataforma/porta/agendador.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, linha, op, prisma } from './makStudioApoio.mjs';

let app; let A; let chamar; let criar; let publicar; let pedido; let F;
const paraTodos = async (documento) => certo(await publicar(A.admin, certo(await publicar(A.admin, await criar(A.admin, { documento }))).definicao, 'todos')).definicao;
const mandar = async (acao, registro, valores) => {
  const r = await chamar(A.admin, 'POST', '/studio/registros', {
    operation_id: op(), modulo_id: pedido.id, versao_definicao: 1, empresa_id: A.empresa.id, ambiente: 'real', registro_id: registro?.id ?? randomUUID(), acao,
    ...(registro ? { versao_registro: registro.versao } : {}), ...(valores ? { valores } : {}), ...(acao === 'cancelar' ? { motivo: 'desistiu' } : {}),
  });
  assert.ok([200, 201].includes(r.status), JSON.stringify(r.corpo));
  return r.corpo.registro;
};
const contexto = () => ({ auth: { clienteId: A.c, usuarioId: A.usuario.id, login: A.usuario.login } });
/** O atraso de segurança da leitura: a trilha vai para o passado, na mesma ordem. */
const envelhecer = async () => {
  const linhas = await prisma().auditLog.findMany({ where: { cliente_id: A.c }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true } });
  const base = Date.now() - 10 * 60_000;
  for (const [i, l] of linhas.entries()) await prisma().auditLog.update({ where: { id: l.id }, data: { createdAt: new Date(base + i * 10) } });
};
const regra = (fatos, o = {}) => {
  const r = aplicarNaAutomacao(automacaoVazia('Aviso do pedido'), [
    { op: 'quando_acontecer', fatos }, { op: 'olhar_dados', fonte: F, so_do_fato: true }, ...(o.se ? [{ op: 'definir_condicao', condicao: o.se }] : []),
    { op: 'avisar', aviso: { categoria: 'tarefa', prioridade: 'normal', titulo: 'Pedido', texto: '{c_cliente}: {c_etapa_nome}', juntar: false } },
  ]);
  assert.ok(r.ok, JSON.stringify(r));
  return r.definicao;
};
const ligar = async (doc) => {
  const d = await paraTodos(doc);
  certo(await chamar(A.admin, 'POST', '/plataforma/automacoes/ligar', { empresa_id: A.empresa.id, operation_id: op(), definicao_id: d.id, ativo: true }));
  const onde = { cliente_id_definicao_id_empresa_id: { cliente_id: A.c, definicao_id: d.id, empresa_id: A.empresa.id } };
  // Do começo da trilha, para o teste não depender do relógio.
  await prisma().automacao.update({ where: onde, data: { cursor_eventos: agendador.cursorDoFato({ id: '0', ocorrido_em: new Date(Date.now() - 86_400_000).toISOString() }), proxima_em: new Date(0) } });
  const rodar = async () => {
    await prisma().automacao.update({ where: onde, data: { proxima_em: new Date(0) } });
    const { erros } = await rodarRegrasDaPlataforma();
    const a = await prisma().automacao.findUnique({ where: onde });
    assert.equal(erros, 0, a.ultimo_erro);
    return prisma().avisoInterno.findMany({ where: { automacao_id: a.id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  };
  return { onde, rodar };
};

before(async () => {
  process.env[CHAVE] = '*';
  app = await criarApp();
  await app.ready();
  await limparBanco();
  const cena = cenarioDoStudio(app);
  ({ chamar, criar, publicar } = cena);
  A = await cena.montar();
  pedido = await paraTodos({
    formato: 1, tipo: 'modulo', nome: 'Pedidos', titulo: ['c_cliente'], fluxo: { confirmacao: true }, grupos_acesso: [{ id: 'g_v', nome: 'Valores' }],
    campos: [
      { id: 'c_cliente', tipo: 'texto_curto', rotulo: 'Cliente', obrigatorio: true }, { id: 'c_obs', tipo: 'texto_longo', rotulo: 'Obs' },
      { id: 'c_etapa', tipo: 'situacao', rotulo: 'Etapa', opcoes: [{ id: 'o_novo', rotulo: 'Pedido' }, { id: 'o_cortado', rotulo: 'Cortado' }, { id: 'o_entregue', rotulo: 'Entregue' }] },
      { id: 'c_pago', tipo: 'sim_nao', rotulo: 'Pago', grupo_acesso: 'g_v' },
    ],
  });
  F = `studio.${pedido.id}`;
});
beforeEach(async () => { process.env[CHAVE] = '*'; await prisma().automacao.updateMany({ data: { ativo: false } }); });
after(async () => {
  delete process.env[CHAVE];
  await limparBanco();
  await app.close();
  await encerrar();
});

describe('D-PROD-803: lançar em outro módulo criado', () => {
  let entregas; let OP;
  const corpo = () => ({ c_pedido: { campo: 'registro' }, c_data: { hoje: true, dias: 2 }, c_para: { texto: 'Entregar para {c_cliente}' }, c_frete: 'o_nosso', c_volumes: '3' });
  const comEntrega = (mudar = (c) => c) => {
    const doc = regra([`${F}.confirmado`]);
    return { ...doc, entao: [{ id: 'a9', tipo: 'propor', titulo: 'Entrega de {c_cliente}', operacao: OP, corpo: mudar(corpo()) }] };
  };
  const problemas = async (doc) => conferirAutomacao(doc, { existe: certo(await chamar(A.admin, 'GET', '/plataforma/automacoes/montador')).existe }).problemas.map((p) => `${p.caminho}: ${p.mensagem}`);
  const propostas = async (token = A.admin) => certo(await chamar(token, 'GET', `/plataforma/propostas?empresa_id=${A.empresa.id}`)).propostas;
  before(async () => {
    entregas = await paraTodos({
      formato: 1, tipo: 'modulo', nome: 'Entrega', nome_plural: 'Entregas', titulo: ['c_para'], grupos_acesso: [{ id: 'g_v', nome: 'Valores' }],
      campos: [
        { id: 'c_pedido', tipo: 'vinculo', alvo: `modulo:${pedido.id}`, rotulo: 'Pedido' }, { id: 'c_data', tipo: 'data', rotulo: 'Data', obrigatorio: true }, { id: 'c_para', tipo: 'texto_curto', rotulo: 'Para', obrigatorio: true },
        { id: 'c_frete', tipo: 'situacao', rotulo: 'Frete', opcoes: [{ id: 'o_nosso', rotulo: 'Nosso' }, { id: 'o_velho', rotulo: 'Antigo', inativa: true }] }, { id: 'c_volumes', tipo: 'inteiro', rotulo: 'Volumes' },
        { id: 'c_custo', tipo: 'monetario', rotulo: 'Custo', grupo_acesso: 'g_v' }, { id: 'c_foto', tipo: 'foto', rotulo: 'Foto' },
      ],
    });
    OP = `studio.${entregas.id}.criar`;
  });

  test('o montador traz o módulo com os campos que a pessoa preenche; o que não serve é recusado com o motivo', async () => {
    const { existe } = certo(await chamar(A.admin, 'GET', '/plataforma/automacoes/montador'));
    const o = existe.operacoes[OP];
    assert.deepEqual([o.nome, o.lanca_em, o.impede], ['Lançar em Entregas', 'Entregas', undefined]);
    assert.deepEqual(Object.entries(o.campos).map(([k, c]) => [k, c.especie, c.obrigatorio]), [['c_pedido', 'vinculo', false], ['c_data', 'data', true], ['c_para', 'texto', true], ['c_frete', 'opcao', false], ['c_volumes', 'numero', false], ['c_custo', 'numero', false]]);
    assert.deepEqual(o.campos.c_frete.opcoes, [{ id: 'o_nosso', nome: 'Nosso' }]);
    assert.deepEqual(await problemas(comEntrega()), []);
    assert.deepEqual(await problemas(comEntrega((c) => ({ c_pedido: c.c_pedido, c_volumes: { campo: 'c_cliente' }, c_frete: 'o_velho', c_para: { texto: ' ' }, c_sumiu: '1' }))), [
      'entao[0].corpo.c_sumiu: "Lançar em Entregas" não tem o campo c_sumiu', 'entao[0].corpo.c_data: preencha "Data"',
      'entao[0].corpo.c_para: preencha "Para"', 'entao[0].corpo.c_frete: "Frete": esta opção não existe mais', 'entao[0].corpo.c_volumes: "Cliente" não serve para "Volumes"',
    ]);
  });

  test('deixa pronto, uma pessoa confere pelos nomes e confirma: o registro nasce ligado ao pedido, uma vez só', async () => {
    const r = await ligar(comEntrega());
    await prisma().auditLog.deleteMany({ where: { cliente_id: A.c } });
    const x = await mandar('confirmar', await mandar('criar', null, { c_cliente: 'Ivo', c_etapa: 'o_novo' }));
    await envelhecer();
    assert.deepEqual((await r.rodar()).map((a) => [a.titulo, a.categoria]), [['Entrega de Ivo', 'aprovacao']]);
    assert.equal(await prisma().registroStudio.count({ where: { definicao_id: entregas.id } }), 0, 'nada se grava sozinho');
    const [p, ...resto] = await propostas();
    assert.equal(resto.length, 0);
    const dia = p.corpo.valores.c_data;
    assert.deepEqual([p.titulo, p.operacao_nome, p.linhas.map((l) => `${l.rotulo}: ${l.valor}`)], ['Entrega de Ivo', 'Entrega', ['Pedido: Ivo', `Data: ${dia.split('-').reverse().join('/')}`, 'Para: Entregar para Ivo', 'Frete: Nosso', 'Volumes: 3']]);

    // Quem vê os pedidos mas não lança entregas não sabe que ela existe.
    const outra = await A.pessoa([linha(`studio:${pedido.id}`, ['visualizar']), linha(`studio:${entregas.id}`, ['visualizar'])]);
    const confirmar = (token) => chamar(token, 'POST', `/plataforma/propostas/${p.id}/confirmar`, { empresa_id: A.empresa.id });
    const deFora = await chamar(outra.token, 'GET', `/plataforma/propostas?empresa_id=${A.empresa.id}`);
    assert.deepEqual(deFora.corpo.propostas ?? [], []);
    assert.ok([403, 404].includes((await confirmar(outra.token)).status));

    // Corrigir antes: tudo o que a automação poderia preencher, também o que ficou em branco; o cadastro ligado, não (D-PROD-844).
    assert.deepEqual(p.corrigir.map((c) => [c.id, c.valor]), [['c_data', dia], ['c_para', 'Entregar para Ivo'], ['c_frete', 'o_nosso'], ['c_volumes', '3'], ['c_custo', null]]);
    const corrigindo = (corrigir) => chamar(A.admin, 'POST', `/plataforma/propostas/${p.id}/confirmar`, { empresa_id: A.empresa.id, corrigir });
    assert.match(certo(await corrigindo([{ id: 'c_para', valor: '' }])).motivo, /Para/);
    assert.match(certo(await corrigindo([{ id: 'c_frete', valor: 'o_velho' }])).motivo, /Frete/);
    assert.match(certo(await corrigindo([{ id: 'c_custo', valor: '7.456' }])).motivo, /até 2 casas/);
    assert.equal(certo(await corrigindo([{ id: 'c_pedido', valor: 'x' }])).confirmada, false);
    const feito = certo(await corrigindo([{ id: 'c_volumes', valor: '5' }, { id: 'c_custo', valor: '7.4' }, { id: 'c_frete', valor: null }]));
    assert.equal(feito.confirmada, true, JSON.stringify(feito));
    const [e] = await prisma().registroStudio.findMany({ where: { definicao_id: entregas.id } });
    assert.deepEqual([e.id, e.ambiente, e.situacao, e.valores.c_pedido, e.valores.c_para, e.valores.c_volumes, e.valores.c_custo, e.valores.c_frete ?? null, e.criado_por], [feito.registro.id, 'real', e.situacao, { id: x.id, rotulo: 'Ivo' }, 'Entregar para Ivo', '5', '7.4', null, A.usuario.id]);
    assert.equal((await confirmar(A.admin)).status, 409);
    assert.equal(await prisma().registroStudio.count({ where: { definicao_id: entregas.id } }), 1);
  });

  test('o campo que uma pessoa não preenche tira dela a decisão; o módulo que só se preenche na tela diz por quê', async () => {
    const r = await ligar(comEntrega((c) => ({ ...c, c_custo: '12.5' })));
    await prisma().auditLog.deleteMany({ where: { cliente_id: A.c } });
    await mandar('confirmar', await mandar('criar', null, { c_cliente: 'Bia', c_etapa: 'o_novo' }));
    await envelhecer();
    await r.rodar();
    assert.ok((await propostas())[0].linhas.some((l) => l.rotulo === 'Custo' && l.valor.startsWith('12,50')));
    const semValores = await A.pessoa([linha(`studio:${pedido.id}`, ['visualizar']), linha(`studio:${entregas.id}`, ['visualizar', 'novo'])]);
    assert.deepEqual((await chamar(semValores.token, 'GET', `/plataforma/propostas?empresa_id=${A.empresa.id}`)).corpo.propostas ?? [], []);
    // Já lançado, ela vê no histórico o que é dela ver, sem o campo restrito em lugar nenhum da resposta (D-PROD-843).
    assert.equal(certo(await chamar(A.admin, 'POST', `/plataforma/propostas/${(await propostas())[0].id}/confirmar`, { empresa_id: A.empresa.id })).confirmada, true);
    const lancadas = async (token) => certo(await chamar(token, 'GET', `/plataforma/propostas?empresa_id=${A.empresa.id}&situacao=LANCADA`)).propostas;
    const [paraEla, paraTodosVerem] = [(await lancadas(semValores.token))[0], (await lancadas(A.admin))[0]];
    assert.ok(paraEla.linhas.some((l) => l.rotulo === 'Para') && !JSON.stringify({ ...paraEla, criado_em: '', vence_em: '', decidida_em: '', id: '', registro: null }).match(/12[.,]5|c_custo/), JSON.stringify(paraEla));
    assert.ok(paraTodosVerem.linhas.some((l) => l.rotulo === 'Custo'));
    assert.deepEqual([paraEla.registro.tipo, paraEla.registro.id.length > 8], [`studio.${entregas.id}`, true]);
    const soNaTela = await paraTodos({ formato: 1, tipo: 'modulo', nome: 'Vistoria', titulo: ['c_nome'], campos: [{ id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome' }, { id: 'c_foto', tipo: 'foto', rotulo: 'Foto do local', obrigatorio: true }] });
    const doc = { ...comEntrega(), entao: [{ id: 'a9', tipo: 'propor', titulo: 'Vistoria', operacao: `studio.${soNaTela.id}.criar`, corpo: { c_nome: 'x' } }] };
    assert.deepEqual(await problemas(doc), ['entao[0].operacao: "Foto do local" é obrigatório e só se preenche na tela: a automação não consegue lançar ali']);
  });
});

test('D-PROD-803: só o horário, sem olhar dados: o lembrete e o registro de toda vez', async () => {
  const doc = {
    ...automacaoVazia('Ronda'), quando: { tipo: 'horario', hora: 6, mais_horas: [18] },
    entao: [
      { id: 'a1', tipo: 'avisar', titulo: 'Hora da ronda', texto: 'Ronda de {dia}', categoria: 'tarefa', prioridade: 'normal', juntar: false, para: { quem: 'eu' } },
      { id: 'a2', tipo: 'propor', titulo: 'Ronda de {dia}', operacao: `studio.${pedido.id}.criar`, corpo: { c_cliente: { texto: 'Ronda {dia}' }, c_etapa: 'o_novo' } },
    ],
  };
  const { simulacao, ...o } = certo(await chamar(A.admin, 'POST', '/plataforma/automacoes/simular', { empresa_id: A.empresa.id, documento: doc })); const agora = simulacao?.agora; assert.ok(agora, JSON.stringify(o));
  assert.equal(agora.total, 1);
  assert.match(agora.aviso.texto, /^Ronda de \d{2}\/\d{2}\/\d{4}$/);
  await prisma().propostaAutomacao.deleteMany({});
  const r = await ligar(doc);
  const avisos = await r.rodar();
  assert.deepEqual(avisos.map((a) => [a.titulo.replace(/\d.*/, ''), a.destinatarios.length]), [['Hora da ronda', 1], ['Ronda de ', 0]]);
  assert.equal((await r.rodar()).length, 3, 'na mesma hora, o registro que já espera não se repete');
  const [p] = certo(await chamar(A.admin, 'GET', `/plataforma/propostas?empresa_id=${A.empresa.id}`)).propostas;
  assert.equal(certo(await chamar(A.admin, 'POST', `/plataforma/propostas/${p.id}/confirmar`, { empresa_id: A.empresa.id })).confirmada, true);
  assert.match((await prisma().registroStudio.findFirst({ where: { definicao_id: pedido.id }, orderBy: { criado_em: 'desc' } })).valores.c_cliente, /^Ronda \d/);
});

describe('fatos de um módulo criado', () => {
  test('aparecem para montar com o nome do módulo; o campo restrito só para quem o vê', async () => {
    const doAdmin = certo(await chamar(A.admin, 'GET', '/plataforma/automacoes/montador')).existe;
    const meus = (e) => Object.fromEntries(Object.entries(e.fatos).filter(([k]) => k.startsWith(F)).map(([k, f]) => [k.slice(F.length + 1), f.nome]));
    assert.deepEqual(meus(doAdmin), {
      criado: 'Pedidos: novo registro', alterado: 'Pedidos: registro alterado', confirmado: 'Pedidos: registro confirmado', cancelado: 'Pedidos: registro cancelado',
      excluido: 'Pedidos: registro excluído', 'mudou.c_etapa': 'Pedidos: mudou Etapa', 'mudou.c_pago': 'Pedidos: mudou Pago',
    });
    assert.deepEqual([doAdmin.fontes[F].registro, doAdmin.fatos[`${F}.criado`].registro, doAdmin.fatos[`${F}.excluido`].desfaz], [F, F, true]);
    const outra = await A.pessoa([linha(`studio:${pedido.id}`, ['visualizar'])]);
    const { corpo } = await chamar(outra.token, 'GET', '/plataforma/automacoes/vocabulario');
    if (corpo.fatos) assert.ok(!corpo.fatos.some((f) => f.id === `${F}.mudou.c_pago`));
    assert.equal((await criar(A.admin, { documento: regra([`${F}.criado`]) })).tipo, 'automacao');
  });

  test('a etapa mudou para Entregue: um aviso por pedido, com o registro certo, e não repete', async () => {
    const r = await ligar(regra([`${F}.mudou.c_etapa`], { se: { campo: 'c_etapa_nome', op: 'igual', valor: 'Entregue' } }));
    const um = await mandar('criar', null, { c_cliente: 'Joana', c_etapa: 'o_entregue' });
    const dois = await mandar('criar', null, { c_cliente: 'Zé', c_etapa: 'o_novo' });
    const tres = await mandar('criar', null, { c_cliente: 'Lia', c_etapa: 'o_novo' });
    await envelhecer();
    assert.deepEqual(await r.rodar(), [], 'nascer já entregue não é mudar');
    await mandar('alterar', dois, { c_etapa: 'o_entregue' });
    await mandar('alterar', tres, { c_etapa: 'o_cortado' });
    await mandar('alterar', um, { c_obs: 'sem mexer na etapa' });
    await envelhecer();
    // A trilha foi toda para o passado: lê de novo desde o começo.
    await prisma().automacao.update({ where: r.onde, data: { cursor_eventos: agendador.cursorDoFato({ id: '0', ocorrido_em: new Date(Date.now() - 86_400_000).toISOString() }) } });
    const avisos = await r.rodar();
    assert.deepEqual(avisos.map((a) => [a.texto, a.registro_tipo, a.registro_id]), [['Zé: Entregue', F, dois.id]]);
    assert.equal((await r.rodar()).length, 1, 'o cursor não volta');
  });

  test('confirmar e cancelar também contam, e o cancelado ainda mostra o que era', async () => {
    const r = await ligar(regra([`${F}.confirmado`, `${F}.cancelado`]));
    await prisma().auditLog.deleteMany({ where: { cliente_id: A.c } });
    const x = await mandar('confirmar', await mandar('criar', null, { c_cliente: 'Rui', c_etapa: 'o_novo' }));
    await envelhecer();
    assert.deepEqual((await r.rodar()).map((a) => a.texto), ['Rui: Pedido']);
    await mandar('cancelar', x);
    await prisma().auditLog.updateMany({ where: { cliente_id: A.c, acao: 'studio.registro.cancelado' }, data: { createdAt: new Date(Date.now() - 5 * 60_000) } });
    assert.deepEqual((await r.rodar()).map((a) => a.texto), ['Rui: Pedido', 'Rui: Pedido']);
  });

  test('só o que aconteceu, sem olhar dados: o resumo diz quantos de cada', async () => {
    const { ok, definicao } = aplicarNaAutomacao(automacaoVazia('Movimento'), [{ op: 'quando_acontecer', fatos: [`${F}.criado`] }, { op: 'olhar_so_o_fato' }, { op: 'avisar', aviso: { categoria: 'informacao', prioridade: 'normal', titulo: 'Novos', texto: '{fatos}' } }]);
    assert.ok(ok);
    const r = await ligar(definicao);
    await prisma().auditLog.deleteMany({ where: { cliente_id: A.c } });
    for (const c_cliente of ['a', 'b']) await mandar('criar', null, { c_cliente });
    await envelhecer();
    assert.deepEqual((await r.rodar()).map((a) => a.texto), ['Pedidos: novo registro: 2']);
    const outra = await A.pessoa([linha(`studio:${pedido.id}`, ['visualizar'])]);
    const nada = await A.pessoa([]);
    const veem = async (p) => certo(await chamar(p.token, 'GET', `/plataforma/avisos?empresa_id=${A.empresa.id}`)).itens.filter((a) => a.titulo === 'Novos').length;
    assert.deepEqual([await veem(outra), await veem(nada)], [1, 0]);
  });

  test('junto com fato do sistema, na ordem, e quando um dos dois não cabe na página o outro espera', async () => {
    await prisma().auditLog.deleteMany({ where: { cliente_id: A.c } });
    const base = Date.now() - 60 * 60_000;
    const registro = await mandar('criar', null, { c_cliente: 'Ana' });
    await prisma().auditLog.deleteMany({ where: { cliente_id: A.c } });
    // 230 alterações: passam de uma página (200). A trilha é a mesma para os dois lados.
    await prisma().auditLog.createMany({ data: Array.from({ length: 230 }, (_, i) => ({ cliente_id: A.c, acao: 'studio.registro.alterado', entidade: 'RegistroStudio', entidade_id: registro.id, request_id: 'x', dados_novos: { valores: { c_etapa: 'o_novo' } }, createdAt: new Date(base + i * 1000) })) });
    const ler = (tipos) => agendador.fatosNovos(contexto(), { empresaId: A.empresa.id, tipos, depois: agendador.cursorDoFato({ id: '0', ocorrido_em: new Date(base - 1000).toISOString() }) });
    const so = await ler([`${F}.mudou.c_etapa`, `${F}.alterado`]);
    assert.deepEqual([so.fatos.length, so.cortado, new Set(so.fatos.map((f) => f.tipo)).size], [230, false, 1], 'cada gravação é um fato só, o mais específico');
    const misto = await ler(['estoque.saida_confirmada', `${F}.alterado`]);
    assert.deepEqual([misto.fatos.length, new Set(misto.fatos.map((f) => f.id)).size, misto.cortado], [230, 230, false]);
    assert.deepEqual(misto.fatos.map((f) => f.ocorrido_em), [...misto.fatos.map((f) => f.ocorrido_em)].sort());
    assert.equal((await agendador.fatosNovos(contexto(), { empresaId: A.empresa.id, tipos: ['estoque.saida_confirmada', `${F}.alterado`], depois: misto.cursor })).fatos.length, 0);
  });
});

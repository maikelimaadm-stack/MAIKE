/**
 * A história da Saída de madeira, do começo ao fim, num sistema que não é o MAIKE. Quem roda este arquivo é
 * `backend/tests/studioSeparado.test.mjs`, dentro da pasta que ele monta; aqui, no projeto, ele não roda sozinho.
 *
 * Do Studio, tudo é o de verdade: o serviço, as rotas, o armazém no banco, a rodada das automações, o relatório e o uso no
 * aparelho. Do sistema, tudo é de mentira: a sessão, as permissões, os cadastros, a internet e a fila do celular.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';

import { guardarPecas, modelosQueServem, pecasDoModelo } from '../../../compartilhado/makStudio/index.js';
import { SAIDA_DE_MADEIRA } from '../../../compartilhado/makStudio/hospedeiro/modelos/saidaDeMadeira.js';
import { aplicarNaAutomacao, automacaoVazia } from '../../../compartilhado/plataforma/automacoes/index.js';
import { relatorioVazio } from '../../../compartilhado/plataforma/relatorios/index.js';
import { rodarRegras } from '../../src/plataforma/automacoes/rodar.js';
import { registrarRotasDaCentral } from '../../src/plataforma/rotasDaCentral.js';
import { registrarRotasDosRelatorios } from '../../src/plataforma/rotasDosRelatorios.js';
import { registrarRotasDoStudio } from '../../src/plataforma/studio/rotas.js';
import { criarAparelho } from './aparelho.mjs';
import { CATALOGO_DE_MENTIRA } from './catalogo.mjs';
import { criarPorta } from './porta.mjs';

const { PrismaClient, Prisma } = createRequire(import.meta.url)(`${process.cwd()}/banco/cliente`);
const banco = new PrismaClient();
const EMPRESA = 'deposito-1';
const FUSO = 'America/Cuiaba';
const HOJE = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const op = () => `op-${randomUUID()}`;
/** Dona monta; Bia lança e vê valores; Caio usa o módulo sem o grupo "Valores". */
const PESSOAS = Object.freeze({ dona: 'Dona', bia: 'Bia', caio: 'Caio' });
/** O preço e o total da carga grande, em qualquer jeito de escrever: quem não vê valores não pode receber nenhum. */
const SEGREDOS = /250[.,]10?\b|15\.?381|8000\b|8\.000/;

/** Uma foto como o celular a guarda: o tamanho, o tipo e o conteúdo. */
const BYTES = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
const FOTO = Object.freeze({ size: BYTES.length, type: 'image/jpeg', base64: BYTES.toString('base64') });

let app; let porta; let modulo; let aplicativo; let bia; let grande;
const chamarComo = (/** @type {string} */ quem) => async (method, url, payload) => {
  const r = await app.inject({ method, url, headers: { 'x-chave': `chave-${quem}` }, ...(payload ? { payload } : {}) });
  return { status: r.statusCode, corpo: /json/.test(String(r.headers['content-type'])) ? r.json() : r.body };
};
const certo = async (/** @type {Promise<any>} */ r) => { const { status, corpo } = await r; assert.ok(status < 300, `${status} ${JSON.stringify(corpo)}`); return corpo; };
const [dona, caio] = [chamarComo('dona'), chamarComo('caio')];
const quem = (/** @type {'bia'|'caio'} */ id) => ({ empresa_id: EMPRESA, ambiente: /** @type {const} */ ('real'), hoje: HOJE, fuso: FUSO, usuario: { id, rotulo: PESSOAS[id] } });
const onde = () => `modulo_id=${modulo.id}&empresa_id=${EMPRESA}&ambiente=real`;
const publicar = (d, para) => certo(dona('POST', `/studio/definicoes/${d.id}/publicar`, { operation_id: op(), versao: d.versao, para })).then((r) => r.definicao);
const paraTodos = async (d) => publicar(await publicar(d, 'teste'), 'todos');
const criar = (documento) => certo(dona('POST', '/studio/definicoes', { operation_id: op(), documento })).then((r) => r.definicao);
const cargas = () => banco.registroStudio.findMany({ where: { definicao_id: modulo.id, ambiente: 'real' }, orderBy: { numero: 'asc' } });
const carga = (m3, especie, preco, destino) => ({ c_motorista: { id: 'joao' }, c_veiculo: { id: 'caminhao' }, c_especie: especie, c_quantidade: m3, c_preco: preco, c_destino: destino });
/** O módulo como o celular da pessoa o recebeu. */
const meuModulo = async (aparelho, id = 'bia') => (await aparelho.uso.disponiveis(quem(id))).find((x) => x.id === modulo.id);

before(async () => {
  await banco.cliente.create({ data: { id: 'conta-1' } });
  await banco.empresa.create({ data: { id: EMPRESA, cliente_id: 'conta-1', nome: 'Depósito do Centro', fuso: FUSO } });
  await banco.usuario.createMany({ data: Object.entries(PESSOAS).map(([id, nome]) => ({ id, nome, cliente_id: 'conta-1', chave: `chave-${id}`, dono: id === 'dona' })) });
  await banco.cadastro.createMany({ data: [
    { id: 'joao', cliente_id: 'conta-1', alvo: 'parceiro', nome: 'João Motorista' }, { id: 'caminhao', cliente_id: 'conta-1', alvo: 'bem_patrimonial', nome: 'Caminhão toreiro', dados: { placa: 'ABC1D23' } },
  ] });
  const partes = criarPorta({ banco, Prisma });
  porta = partes.porta;
  app = Fastify({ ajv: { customOptions: { allowUnionTypes: true } } });
  app.decorate('autenticar', partes.autenticar);
  app.setErrorHandler((e, _request, reply) => reply.code(e.statusCode ?? 500).send({ message: e.message, details: e.details ?? {} }));
  await app.register((a) => registrarRotasDoStudio(a, partes.portaDoStudio));
  await app.register((a) => registrarRotasDaCentral(a, porta));
  await app.register((a) => registrarRotasDosRelatorios(a, porta));
  await app.ready();
  bia = criarAparelho({ chamar: chamarComo('bia'), nome: 'celular-da-bia' });
});
after(async () => { await app?.close(); await banco.$disconnect(); });

test('criar: o modelo pronto vira módulo e aplicativo, ganha um campo, é testado e publicado para todos', async () => {
  assert.equal(modelosQueServem([SAIDA_DE_MADEIRA], { catalogo: CATALOGO_DE_MENTIRA }).length, 1, 'o modelo serve com o catálogo de outro sistema');
  const pecas = await guardarPecas({
    criar: (p) => certo(dona('POST', '/studio/definicoes', p)), alterar: ({ id, ...p }) => certo(dona('PATCH', `/studio/definicoes/${id}`, p)),
  }, { operation_id: op(), pecas: pecasDoModelo(SAIDA_DE_MADEIRA) });
  [modulo, aplicativo] = ['saidas', 'aplicativo'].map((chave) => pecas.find((p) => p.chave === chave).definicao);
  modulo = (await certo(dona('PATCH', `/studio/definicoes/${modulo.id}`, { operation_id: op(), versao: modulo.versao, alteracoes: [{ op: 'adicionar_campo', campo: { id: 'c_lacre', tipo: 'texto_curto', rotulo: 'Lacre' }, secao: 's_transporte' }] }))).definicao;
  modulo = await publicar(modulo, 'teste');
  const teste = await certo(dona('POST', '/studio/registros', { operation_id: op(), acao: 'criar', modulo_id: modulo.id, versao_definicao: 1, empresa_id: EMPRESA, ambiente: 'teste', registro_id: randomUUID(), valores: { ...carga('10', 'o_teca', '100', 'Pátio'), c_lacre: 'L-1' } }));
  assert.deepEqual([teste.registro.valores.c_total, teste.registro.valores.c_placa, teste.registro.valores.c_responsavel.rotulo, teste.registro.valores.c_data], ['1000', 'ABC1D23', 'Dona', HOJE]);
  modulo = await publicar(modulo, 'todos');
  aplicativo = await paraTodos(aplicativo);
  assert.deepEqual([modulo.situacao, modulo.versao_real, aplicativo.versao_real], ['publicado', 1, 1]);
  assert.equal((await caio('POST', '/studio/definicoes', { operation_id: op(), tipo: 'modulo', nome: 'Meu' })).status, 403, 'quem não monta não cria módulo');
});

test('usar: cada um recebe o que a permissão deixa, e o campo de valores chega fechado a quem não o vê', async () => {
  assert.deepEqual((await bia.uso.disponiveis(quem('bia'))).map((x) => [x.tipo, x.documento.itens]), [['aplicativo', []]], 'sem permissão no módulo, o aplicativo vem vazio e o módulo não vem');
  const pode = (acoes, grupos) => ({ [modulo.id]: { acoes, grupos } });
  await banco.usuario.update({ where: { id: 'bia' }, data: { permissoes: pode(['visualizar', 'novo', 'editar', 'confirmar', 'exportar'], { g_valores: 'editar' }) } });
  await banco.usuario.update({ where: { id: 'caio' }, data: { permissoes: pode(['visualizar', 'novo', 'editar'], {}) } });
  const meus = await bia.uso.disponiveis(quem('bia'));
  assert.deepEqual(meus.map((x) => x.tipo).sort(), ['aplicativo', 'modulo']);
  const ocultos = (x) => x.documento.campos.filter((c) => c.oculto).map((c) => c.id);
  assert.deepEqual(ocultos(await meuModulo(bia)), []);
  const doCaio = await meuModulo(criarAparelho({ chamar: caio, nome: 'celular-do-caio' }), 'caio');
  assert.deepEqual(ocultos(doCaio), ['c_preco', 'c_total'], 'só o nome do campo e o aviso de que está oculto');
});

test('automação: montada, conferida e ligada antes das cargas', async () => {
  const fonte = `studio.${modulo.id}`;
  const regra = (nome, texto) => aplicarNaAutomacao(automacaoVazia(nome), [
    { op: 'quando_acontecer', fatos: [`${fonte}.criado`] }, { op: 'olhar_dados', fonte, so_do_fato: true }, { op: 'definir_condicao', condicao: { campo: 'c_quantidade', op: 'maior', valor: '60' } },
    { op: 'avisar', aviso: { categoria: 'tarefa', prioridade: 'alta', titulo: nome, texto, juntar: false } },
  ]);
  for (const [nome, texto] of [['Carga grande', '{c_destino}: {c_quantidade} de {c_especie_nome}'], ['Valor da carga grande', '{c_destino}: {c_total}']]) {
    const r = regra(nome, texto);
    assert.ok(r.ok, JSON.stringify(r));
    const d = await paraTodos(await criar(r.definicao));
    assert.equal((await certo(dona('POST', '/plataforma/automacoes/simular', { empresa_id: EMPRESA, documento: r.definicao }))).ok, true);
    assert.equal((await certo(dona('POST', '/plataforma/automacoes/ligar', { empresa_id: EMPRESA, operation_id: op(), definicao_id: d.id, ativo: true }))).ativo, true);
  }
});

test('lançar com internet: a conta, a cópia do cadastro, o aviso da regra e a aprovação acima de R$ 10.000', async () => {
  const m = await meuModulo(bia);
  assert.deepEqual((await bia.uso.opcoes(m, quem('bia'), { campo_id: 'c_motorista' })).itens.map((x) => x.rotulo), ['João Motorista']);
  const r = await bia.uso.salvar(m, quem('bia'), { acao: 'criar', entrada: { ...carga('61.5', 'o_teca', '250.10', 'Serraria Norte'), c_lacre: 'L-9' } });
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual([r.estado, r.registro.numero, r.registro.valores.c_total, r.registro.valores.c_placa, r.avisos.map((a) => a.mensagem)], ['enviado', 1, '15381.15', 'ABC1D23', ['Carga acima de 60 m³']]);
  const semMotorista = await bia.uso.salvar(m, quem('bia'), { acao: 'criar', entrada: { ...carga('5', 'o_teca', '10', 'X'), c_motorista: null } });
  assert.deepEqual([semMotorista.ok, semMotorista.erros[0].campo], [false, 'c_motorista']);

  const confirmada = await bia.uso.salvar(m, quem('bia'), { acao: 'confirmar', registro: r.registro });
  assert.equal(confirmada.registro?.situacao, 'aguardando_aprovacao', JSON.stringify(confirmada));
  const comando = (acao, versao_registro) => ({ operation_id: op(), acao, modulo_id: modulo.id, versao_definicao: 1, empresa_id: EMPRESA, ambiente: 'real', registro_id: r.registro_id, versao_registro });
  assert.equal((await chamarComo('bia')('POST', '/studio/registros', comando('aprovar', 2))).status, 403, 'quem lança não aprova');
  grande = (await certo(dona('POST', '/studio/registros', comando('aprovar', 2)))).registro;
  assert.equal(grande.situacao, 'confirmado');
  const { efeitos } = await certo(dona('GET', `/studio/registros/${grande.id}?${onde()}`));
  assert.deepEqual(efeitos.map((e) => [e.tipo, e.modo, e.pedido.valor, e.pedido.data]), [['financeiro.receita', 'simulado', '15381.15', HOJE]]);
});

test('lançar sem internet, com foto: guarda, mostra, deixa mudar, e sobe uma vez só, mesmo quando a resposta se perde', async () => {
  const m = await meuModulo(bia);
  await bia.uso.lista(m, quem('bia'));
  bia.internet(false);
  const antes = bia.pedidos();
  const semSinal = await meuModulo(bia);
  const foto = bia.uso.novaFoto(FOTO, 'carga.jpg');
  const nova = await bia.uso.salvar(semSinal, quem('bia'), { acao: 'criar', entrada: { ...carga('40', 'o_pinus', '200', 'Porto'), c_foto: [foto.valor] }, arquivos: [foto.arquivo] });
  assert.deepEqual([nova.ok, nova.estado], [true, 'aguardando'], JSON.stringify(nova));
  const aqui = await bia.uso.registro(semSinal, quem('bia'), nova.registro_id);
  assert.deepEqual([aqui._estado, aqui.valores.c_total], ['local', '8000']);
  assert.ok((await bia.uso.salvar(semSinal, quem('bia'), { acao: 'alterar', registro: aqui, entrada: { c_destino: 'Porto Velho' } })).ok);
  assert.ok((await bia.uso.salvar(semSinal, quem('bia'), { acao: 'criar', entrada: carga('70', 'o_teca', '10', 'Fazenda Sul') })).ok);
  assert.equal((await bia.uso.salvar(semSinal, quem('bia'), { acao: 'confirmar', registro: aqui })).codigo, 'sem_internet', 'o módulo diz o que não se faz sem internet');
  const lista = await bia.uso.lista(semSinal, quem('bia'), { com_totais: true });
  assert.deepEqual([lista.quantidade, lista.totais.c_quantidade], [3, '171.5']);
  assert.equal(bia.pedidos(), antes, 'nada saiu do aparelho');
  assert.equal((await cargas()).length, 1);

  bia.internet(true);
  bia.perderAProximaResposta();
  await bia.sincronizar();
  assert.equal((await cargas()).filter((r) => r.id === nova.registro_id).length, 1, 'o servidor já gravou');
  assert.equal(bia.fila.filter((i) => i.estado !== 'enviado').length, 2, 'e o aparelho ainda não sabe: a carga, e a mudança que espera por ela');
  await bia.sincronizar();
  await bia.sincronizar();
  assert.deepEqual(bia.fila.map((i) => i.estado), bia.fila.map(() => 'enviado'));
  assert.deepEqual((await cargas()).map((r) => [r.numero, r.versao, r.valores.c_quantidade, r.valores.c_destino]), [[1, 3, '61.5', 'Serraria Norte'], [2, 2, '40', 'Porto Velho'], [3, 1, '70', 'Fazenda Sul']]);
  assert.equal((await bia.uso.foto(m, quem('bia'), nova.registro_id, foto.valor.arquivo_id)).conteudo, FOTO.base64, 'a foto subiu inteira');
  const depois = await bia.uso.lista(m, quem('bia'));
  assert.deepEqual([depois.quantidade, depois.registros.map((r) => r._estado ?? 'sincronizado')], [3, ['sincronizado', 'sincronizado', 'sincronizado']]);
});

const avisosDe = async (/** @type {typeof dona} */ pessoa) => (await certo(pessoa('GET', `/plataforma/avisos?empresa_id=${EMPRESA}`))).itens;
test('automação: avisa de cada carga acima de 60 m³, uma vez só, inclusive da que veio sem internet', async () => {
  const erros = [];
  const rodar = () => rodarRegras(porta, { registrar: (e) => erros.push(e) });
  assert.deepEqual([(await rodar()).avisos, erros], [4, []], 'duas regras, duas cargas grandes');
  assert.equal((await rodar()).avisos, 0, 'rodar de novo não repete');
  const textos = (await avisosDe(dona)).filter((a) => a.titulo === 'Carga grande').map((a) => a.texto).sort();
  assert.deepEqual(textos, ['Fazenda Sul: 70 m³ de Teca', 'Serraria Norte: 61,5 m³ de Teca']);
});

let relatorio;
test('relatório: soma o volume e o valor por espécie, e exporta', async () => {
  relatorio = await paraTodos(await criar({
    ...relatorioVazio('Madeira por espécie'), fonte: `studio.${modulo.id}`, periodo: { tipo: 'mes_atual' }, grupos: [{ campo: 'c_especie_nome' }], ordenar: [{ coluna: 'm3', sentido: 'decresce' }],
    colunas: [{ id: 'm3', nome: 'Volume', conta: 'soma', campo: 'c_quantidade' }, { id: 'valor', nome: 'Valor', conta: 'soma', campo: 'c_total' }, { id: 'n', nome: 'Cargas', conta: 'contagem' }],
  }));
  const r = await certo(dona('POST', '/plataforma/relatorios/gerar', { empresa_id: EMPRESA, id: relatorio.id }));
  const numeros = (v) => [Number(v.m3), Number(v.valor), Number(v.n)];
  assert.deepEqual(r.linhas.map((l) => [l.valores.c_especie_nome, ...numeros(l.valores)]), [['Teca', 131.5, 16081.15, 2], ['Pinus', 40, 8000, 1]]);
  assert.deepEqual(numeros(r.total.valores), [171.5, 24081.15, 3]);
  const csv = await certo(dona('POST', '/plataforma/relatorios/exportar', { empresa_id: EMPRESA, id: relatorio.id, formato: 'csv' }));
  assert.match(csv, /Teca/);
});

test('quem não vê valores não os encontra em lugar nenhum', async () => {
  /** @type {Record<string, any>} */
  const lido = {
    registro: await certo(caio('GET', `/studio/registros/${grande.id}?${onde()}`)),
    lista: await certo(caio('GET', `/studio/registros?${onde()}&com_totais=true`)),
    historico: await certo(caio('GET', `/studio/registros/${grande.id}/historico?${onde()}`)),
    dados: await certo(caio('GET', `/studio/fontes?empresa_id=${EMPRESA}`)),
    avisos: await avisosDe(caio),
    relatorio: await certo(caio('POST', '/plataforma/relatorios/gerar', { empresa_id: EMPRESA, id: relatorio.id })),
  };
  const celular = criarAparelho({ chamar: caio, nome: 'celular-do-caio' });
  lido.celular = await celular.uso.lista(await meuModulo(celular, 'caio'), quem('caio'));
  for (const [onde_, v] of Object.entries(lido)) assert.doesNotMatch(JSON.stringify(v), SEGREDOS, onde_);
  // E recebe todo o resto: não é por falta de acesso ao módulo que os valores não aparecem.
  assert.deepEqual([lido.registro.registro.valores.c_quantidade, lido.registro.efeitos, lido.lista.quantidade, lido.lista.totais], ['61.5', [], 3, { c_quantidade: '171.5' }]);
  assert.deepEqual([lido.historico.passos.length, lido.celular.quantidade, [...new Set(lido.avisos.map((a) => a.titulo))]], [3, 3, ['Carga grande']]);
  assert.deepEqual([lido.relatorio.escondidas, lido.relatorio.linhas.map((l) => Number(l.valores.m3))], [1, [131.5, 40]]);
  assert.ok(!lido.dados.fontes[0].campos.some((c) => ['c_preco', 'c_total'].includes(c.id)));
  assert.equal((await caio('POST', '/plataforma/relatorios/exportar', { empresa_id: EMPRESA, id: relatorio.id, formato: 'csv' })).status, 403);
  assert.equal((await caio('GET', `/studio/registros?${onde()}&ordem=c_total`)).status, 400, 'nem pela ordem se descobre');
  // O mesmo pedido, de quem vê, traz os valores: a procura acima procura a coisa certa.
  assert.match(JSON.stringify(await certo(dona('GET', `/studio/registros/${grande.id}?${onde()}`))), SEGREDOS);
});

test('o resto do que o Studio guarda: comentário e visão da lista; e sem entrar no sistema, nada', async () => {
  const noModulo = () => ({ operation_id: op(), modulo_id: modulo.id, empresa_id: EMPRESA, ambiente: 'real' });
  await certo(caio('POST', `/studio/registros/${grande.id}/comentarios`, { ...noModulo(), texto: 'Lacre conferido' }));
  const { comentarios } = await certo(dona('GET', `/studio/registros/${grande.id}/comentarios?${onde()}`));
  assert.deepEqual(comentarios.map((c) => c.texto), ['Lacre conferido']);
  await certo(dona('POST', '/studio/visoes', { ...noModulo(), nome: 'Do mais novo', de_todos: true, dados: { ordem: { campo: 'c_data', direcao: 'desc' }, colunas: ['c_data', 'c_quantidade', 'c_total'] } }));
  const { visoes } = await certo(caio('GET', `/studio/visoes?${onde()}`));
  assert.deepEqual(visoes.map((v) => [v.nome, v.dados.colunas]), [['Do mais novo', ['c_data', 'c_quantidade']]], 'a coluna que ele não vê sai da visão de todos');
  assert.equal((await chamarComo('ninguem')('GET', `/studio/registros?${onde()}`)).status, 401);
});

/**
 * D-PROD-733 — importador de planilhas, contra PostgreSQL real e pelas rotas reais: do arquivo ao cadastro nos três
 * destinos, repetição, permissão, isolamento, simulação vencida, retomada e gravação que nunca duplica. Dados fictícios.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { construirApp } from '../src/app.js';
import { DESTINOS_PREPARADOS } from '../src/plataforma/importador/destinosPreparados.js';
import { ABERTAS_POR_CADASTRO, DIAS_ABERTA, criarImportador } from '../src/plataforma/importador/importador.js';
import { RESERVA_DA_COTA, SIMULACAO_VALE_MS, criarGravacao } from '../src/plataforma/importador/gravar.js';
import { portaMaike } from '../src/plataforma/porta/portaMaike.js';
import { montarTenant, prisma } from './gestaoP3Cenario.mjs';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { comPapelNaoDono } from './papelNaoDono.mjs';
import { montarXlsx } from './planilhasDeTeste.mjs';

let app;
let s;
let outro;
const ligadoAntes = process.env.MAK_STUDIO_LIGADO_PARA;
const base = '/plataforma/importacoes';

const chamar = async (method, url, payload, token = s.token) => {
  const r = await app.inject({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload ? { payload } : {}) });
  return { status: r.statusCode, corpo: r.body ? r.json() : null };
};
const ok = async (p, status = 200) => { const r = await p; assert.equal(r.status, status, JSON.stringify(r.corpo)); return r.corpo; };
/** @param {Promise<any>} p @param {number} status @param {string} [motivo] */
const recusado = async (p, status, motivo) => { const r = await p; assert.equal(r.status, status, JSON.stringify(r.corpo)); if (motivo) assert.equal(r.corpo.details?.motivo, motivo, JSON.stringify(r.corpo)); return r.corpo; };
const corpoDoEnvio = (conteudo, { destino = 'produtos', nome = 'lista.csv', empresa = s.e1.id, ...extra } = {}) => ({ empresa_id: empresa, operation_id: `op-${randomUUID()}`, destino, nome, conteudo: Buffer.from(conteudo).toString('base64'), ...extra });
const enviar = (conteudo, o = {}, token = s.token) => ok(chamar('POST', base, corpoDoEnvio(conteudo, o), token), 201);
/** O que a tela faz: aceita a sugestão, com os acertos dados. */
const aceitar = (sugestao, { extra = [], ...o } = {}) => ({
  aba: sugestao.aba, cabecalho: sugestao.cabecalho,
  colunas: [...sugestao.colunas.filter((c) => c.sugestao.campo && !extra.some((e) => e.coluna === c.coluna)).map((c) => ({ coluna: c.coluna, campo: c.sugestao.campo })), ...extra], ...o,
});
const corresponder = (id, mapa, { empresa = s.e1.id, token = s.token } = {}) => chamar('PUT', `${base}/${id}/correspondencia`, { empresa_id: empresa, ...mapa }, token);
const simular = (id, { empresa = s.e1.id, token = s.token } = {}) => chamar('POST', `${base}/${id}/simular`, { empresa_id: empresa }, token);
const gravar = (id, simulacao, { empresa = s.e1.id, token = s.token, limite } = {}) => chamar('POST', `${base}/${id}/gravar`, { empresa_id: empresa, simulacao, confirmo: true, ...(limite ? { limite } : {}) }, token);
const linhas = async (id, q = '') => (await ok(chamar('GET', `${base}/${id}/linhas?empresa_id=${s.e1.id}${q}`))).linhas;
/** Do arquivo à simulação. */
const ateSimular = async (conteudo, o = {}, mapa = {}) => {
  const { importacao, sugestao } = await enviar(conteudo, o);
  const c = await ok(corresponder(importacao.id, aceitar(sugestao, mapa)));
  assert.ok(c.ok, JSON.stringify(c.problemas));
  const { importacao: i } = await ok(simular(importacao.id));
  return { id: importacao.id, digest: i.simulacao.digest, importacao: i, sugestao };
};
const produtosCom = (nome) => prisma().produto.findMany({ where: { cliente_id: s.c, nome_produto: nome } });
const nomeNovo = (p) => `${p} ${randomUUID().slice(0, 8)}`.toUpperCase();
const pessoaDeProdutos = (acoes = {}) => s.conta({ modulos_permitidos: ['suporte-mapa'], permissoes_telas: [{ tela_id: 'sup-produtos', visualizar: true, novo: true, salvar: true, ...acoes }] });

before(async () => {
  app = await criarApp();
  await app.ready();
  await limparBanco();
  s = await montarTenant(app);
  outro = await montarTenant(app);
  // O cenário numera os cadastros à mão; longe da sequência, que aqui anda de verdade.
  await prisma().$executeRaw`UPDATE "Produto" SET numero_produto = 'T' || numero_produto`;
  await prisma().$executeRaw`UPDATE "Fornecedor" SET numero_cadastro = 'T' || numero_cadastro`;
  await prisma().unidadeMedida.create({ data: { cliente_id: s.c, numero_unidade: '1', sigla: 'SC', descricao: 'SACA' } });
  await prisma().categoria.create({ data: { cliente_id: s.c, numero_categoria: '1', nome: 'Nutrição' } });
  await prisma().marca.create({ data: { cliente_id: s.c, empresa_id: s.e1.id, numero_marca: '1', nome: 'MARCA TESTE' } });
  process.env.MAK_STUDIO_LIGADO_PARA = '*';
});
after(async () => {
  if (ligadoAntes === undefined) delete process.env.MAK_STUDIO_LIGADO_PARA; else process.env.MAK_STUDIO_LIGADO_PARA = ligadoAntes;
  await limparBanco();
  await app.close();
  await encerrar();
});
beforeEach(async () => { await prisma().importacaoLinha.deleteMany(); await prisma().importacao.deleteMany(); await prisma().modeloDeImportacao.deleteMany(); });

describe('os três destinos, do arquivo ao cadastro', () => {
  test('produtos em XLSX: cabeçalho na quarta linha, categoria e marca do cadastro, relatório por linha', async () => {
    const [a, b] = [nomeNovo('SAL'), nomeNovo('UREIA')];
    const arquivo = montarXlsx([
      { nome: 'Instruções', linhas: [['Preencha a outra aba']] },
      { nome: 'Itens', linhas: [
        ['Fazenda Teste'], [], [],
        ['Código', 'Material', 'Un', 'Grupo', 'Fabricante', 'Estoque mínimo', 'Preço (R$)', 'Controla lote'],
        [1, a, 'kg', 'nutricao', 'marca teste', { v: '12.5' }, 10, 'Sim'],
        [2, b, 'Saca', 'Nutrição', null, null, 11, 'Não'],
        [3, a.toLowerCase(), 'KG'],
        [4, nomeNovo('X'), 'KG', 'Vacinas'],
        [5, null, 'KG'],
        [6, `SAL MINERAL 1`, 'KG'],
      ] },
    ]);
    const { importacao, sugestao } = await enviar(arquivo, { nome: 'C:\\pasta\\itens.xlsx' });
    assert.equal(importacao.situacao, 'LIDA');
    assert.equal(importacao.arquivo.nome, 'itens.xlsx');
    assert.deepEqual([sugestao.aba, sugestao.cabecalho, sugestao.cabecalho_confianca], [1, 4, 'alta']);
    assert.deepEqual(sugestao.colunas.map((c) => c.sugestao.campo), [null, 'nome_produto', 'unidade_medida', 'categoria', 'marca', 'estoque_minimo', null, 'controla_lote']);
    assert.match(sugestao.colunas[6].sugestao.motivo, /preço/);
    // O que a tela mostra para escolher: as linhas que podem ser a dos títulos e os nomes de cada lista do cadastro.
    assert.deepEqual([sugestao.linhas, sugestao.primeiras[0], sugestao.primeiras[1]], [6, { numero: 1, celulas: ['Fazenda Teste'] }, { numero: 4, celulas: ['Código', 'Material', 'Un', 'Grupo'] }]);
    const opcoes = Object.fromEntries(sugestao.destino.campos.map((c) => [c.id, c.opcoes]));
    assert.deepEqual([opcoes.categoria, opcoes.marca, opcoes.nome_produto], [['Nutrição'], ['MARCA TESTE'], undefined]);
    assert.ok(['KG', 'L', 'SC'].every((u) => opcoes.unidade_medida.includes(u)));
    assert.equal(sugestao.previa[0].celulas[5], '12.5');
    await recusado(simular(importacao.id), 409, 'falta_correspondencia');
    assert.equal(await prisma().produto.count({ where: { cliente_id: s.c, nome_produto: { in: [a, b] } } }), 0);

    assert.ok((await ok(corresponder(importacao.id, aceitar(sugestao)))).ok);
    const antes = await prisma().produto.count({ where: { cliente_id: s.c } });
    const { importacao: i } = await ok(simular(importacao.id));
    assert.equal(await prisma().produto.count({ where: { cliente_id: s.c } }), antes, 'simular não grava no cadastro');
    assert.deepEqual(i.simulacao.por_situacao, { PRONTA: 2, DUPLICADA: 2, ERRO: 2 });
    assert.deepEqual(i.simulacao.ensaio, { ensaiadas: 2, recusadas: 0 });
    assert.deepEqual(i.simulacao.nao_cadastrados, [{ campo: 'categoria', valor: 'Vacinas', linhas: 1 }]);
    const porLinha = await linhas(importacao.id);
    assert.deepEqual((await linhas(importacao.id, '&situacao=FORA')).map((l) => l.numero), porLinha.filter((l) => l.situacao !== 'PRONTA').map((l) => l.numero));
    assert.deepEqual(porLinha.map((l) => [l.numero, l.situacao, l.motivos[0]?.codigo ?? null]), [[5, 'PRONTA', null], [6, 'PRONTA', null], [7, 'DUPLICADA', 'REPETIDA_NO_ARQUIVO'], [8, 'ERRO', 'NAO_CADASTRADO'], [9, 'ERRO', 'VAZIO'], [10, 'DUPLICADA', 'JA_CADASTRADA']]);
    assert.equal(porLinha[3].motivos[0].coluna, 3);
    // Quais células são número de verdade: a planilha de correção não pode devolver "1.234" em dúvida.
    assert.deepEqual(porLinha.map((l) => l.numeros), [[0, 5, 6], [0, 6], [0], [0], [0], [0]]);

    const g = await ok(gravar(importacao.id, i.simulacao.digest));
    assert.deepEqual([g.gravadas, g.recusadas, g.terminou, g.importacao.situacao], [2, 0, true, 'CONCLUIDA']);
    const { linhas: total, gravadas, repetidas, com_erro: comErro, por_gravar: faltam } = g.importacao.relatorio;
    assert.deepEqual([total, gravadas, repetidas, comErro, faltam], [6, 2, 2, 2, 0]);
    const [p] = await produtosCom(a);
    assert.deepEqual([p.unidade_medida, p.unidade_principal_estoque, p.categoria, p.marca, String(p.estoque_minimo), p.controla_lote, p.empresa_id], ['KG', 'KG', 'Nutrição', 'MARCA TESTE', '12.5', true, s.e1.id]);
    assert.equal((await produtosCom(b))[0].unidade_medida, 'SC');
    const [gravada] = await linhas(importacao.id, '&situacao=GRAVADA');
    assert.equal(gravada.registro_id, p.id);
    assert.equal(await prisma().auditLog.count({ where: { cliente_id: s.c, entidade: 'Produto', acao: 'create', entidade_id: p.id } }), 1, 'pela rota real, com a trilha dela');
  });

  test('parceiros em CSV: CPF ou CNPJ diz o tipo de pessoa; papel para todas as linhas; documento só nas linhas', async () => {
    const quem = randomUUID().slice(0, 6);
    const texto = `Fornecedor;CNPJ/CPF;Nascimento;Município;UF;E-mail\nLoja ${quem};11.222.333/0001-81;;Sinop;mt;a@b.com\nJosé ${quem};529.982.247-25;25/04/1980;Sorriso;MT;\nMaria ${quem};529.982.247-26;;;;\nZé sem doc ${quem};;;;;\nJosé ${quem} de novo;52998224725;;;;x@y\nJosé ${quem} outra;52998224725;;;;`;
    const { id, digest, importacao } = await ateSimular(texto, { destino: 'parceiros' }, { padroes: { papeis: 'Fornecedor, cliente' } });
    assert.deepEqual((await linhas(id)).map((l) => [l.numero, l.situacao, l.motivos.map((m) => m.codigo)]), [
      [2, 'PRONTA', []], [3, 'PRONTA', []], [4, 'ERRO', ['DOCUMENTO_INVALIDO']], [5, 'ERRO', ['VAZIO']], [6, 'ERRO', ['EMAIL_INVALIDO']], [7, 'DUPLICADA', ['REPETIDA_NO_ARQUIVO']],
    ]);
    assert.equal(importacao.correspondencia.colunas.find((c) => c.campo === 'data_nascimento').formato, 'dma', 'uma data que só cabe de um jeito decide a coluna');
    const g = await ok(gravar(id, digest));
    assert.equal(g.gravadas, 2);
    const [loja, jose] = await prisma().fornecedor.findMany({ where: { cliente_id: s.c, nome: { contains: quem.toUpperCase() } }, orderBy: { nome: 'desc' } });
    assert.deepEqual([loja.tipo_pessoa, loja.cnpj, loja.tipos, loja.estado], ['Jurídica', '11222333000181', ['fornecedor', 'cliente'], 'MT']);
    assert.deepEqual([jose.tipo_pessoa, jose.cpf, jose.data_nascimento.toISOString().slice(0, 10)], ['Física', '52998224725', '1980-04-25']);
    const trilha = JSON.stringify(await prisma().auditLog.findMany({ where: { cliente_id: s.c, entidade: { in: ['Importacao', 'ModeloDeImportacao'] } } }));
    assert.ok(!/52998224725|11222333000181|Sinop/.test(trilha), 'documento de gente não vai para a trilha');
    assert.ok(!/52998224725|529\.982/.test(JSON.stringify([g.importacao, importacao])), 'nem para o resumo da importação');
  });

  test('máquinas: tipo do cadastro, medidor, campo que não vale para o tipo, código de frota repetido', async () => {
    const q = randomUUID().slice(0, 4).toUpperCase();
    const texto = `Máquina;Tipo;Frota;Ano;Placa;Tipo de medidor;Horímetro;Data da leitura;Valor de compra
Trator ${q};Trator de pneus;TP-${q};2015;;Horímetro;1.500,5;10/06/2027;R$ 250.000,00
Caminhonete ${q};caminhonete;CM-${q};2020;ABC-1D23;;;;
Trator ${q};Trator de pneus;TX-${q};2016;;Horímetro;10;;
Curral ${q};Curral;CR-${q};2001;ABC1D24;;;;
Outro ${q};Trator de pneus;TP-${q};2015;;sem medidor;;;
Nave ${q};Foguete;;;;;;;
Trator ${q} B;Trator de pneus;TB-${q};2015;;Horímetro;10,5;16/06/2027;`;
    const { id, digest, importacao } = await ateSimular(texto, { destino: 'maquinas' });
    assert.deepEqual((await linhas(id)).map((l) => [l.numero, l.situacao, l.motivos.map((m) => m.campo)]), [
      [2, 'PRONTA', []], [3, 'PRONTA', []], [4, 'ERRO', ['data_leitura']], [5, 'ERRO', ['placa']], [6, 'DUPLICADA', [null]], [7, 'ERRO', ['tipo']], [8, 'ERRO', ['data_leitura']],
    ].map(([n, x, m]) => [n, x, m.map((c) => c ?? undefined)]).map(([n, x, m]) => [n, x, m]), JSON.stringify(await linhas(id)));
    assert.equal(importacao.simulacao.ensaio.recusadas, 0);
    assert.equal((await ok(gravar(id, digest))).gravadas, 2);
    const trator = await prisma().bemPatrimonial.findFirst({ where: { cliente_id: s.c, codigo_frota: `TP-${q}` } });
    assert.deepEqual([trator.natureza, trator.ano_fabricacao, trator.medidor_tipo, String(trator.medidor_leitura_inicial), String(trator.valor_aquisicao)], ['MAQUINA', 2015, 'HORIMETRO', '1500.5', '250000']);
    const caminhonete = await prisma().bemPatrimonial.findFirst({ where: { cliente_id: s.c, codigo_frota: `CM-${q}` } });
    assert.deepEqual([caminhonete.placa, caminhonete.medidor_tipo], ['ABC1D23', 'SEM_MEDIDOR']);
    assert.match((await linhas(id))[1].avisos[0].mensagem, /sem medidor/);
  });
});

describe('dúvida, correspondência e simulação', () => {
  test('data com duas leituras: não simula enquanto a pessoa não escolher', async () => {
    const { importacao, sugestao } = await enviar(`Nome;CPF;Nascimento\nAna ${randomUUID().slice(0, 5)};11144477735;05/04/1980`, { destino: 'parceiros' });
    assert.equal(sugestao.colunas[2].data.situacao, 'ambiguo');
    const mapa = aceitar(sugestao, { padroes: { papeis: 'cliente' } });
    const r = await ok(corresponder(importacao.id, mapa));
    assert.deepEqual([r.ok, r.problemas.map((p) => [p.codigo, p.coluna])], [false, [['FORMATO_AMBIGUO', 2]]]);
    await recusado(simular(importacao.id), 409, 'falta_correspondencia');
    mapa.colunas.find((c) => c.campo === 'data_nascimento').formato = 'mda';
    assert.ok((await ok(corresponder(importacao.id, mapa))).ok);
    await ok(simular(importacao.id));
    const l = await prisma().importacaoLinha.findFirst({ where: { importacao_id: importacao.id, numero: 2 } });
    assert.equal(l.corpo.data_nascimento, '1980-05-04');
  });

  test('gravar pede a impressão da última simulação: mudar a correspondência ou simular de novo invalida a anterior', async () => {
    const nome = nomeNovo('FARELO');
    const { id, digest, sugestao } = await ateSimular(`Produto;Un;Obs\n${nome};KG;teste`);
    await recusado(chamar('POST', `${base}/${id}/gravar`, { empresa_id: s.e1.id, simulacao: digest }), 400);
    await recusado(chamar('POST', `${base}/${id}/gravar`, { empresa_id: s.e1.id, simulacao: digest, confirmo: false }), 400);
    await recusado(gravar(id, 'a'.repeat(64)), 409, 'simulacao_antiga');
    const semObs = aceitar(sugestao);
    semObs.colunas = semObs.colunas.filter((c) => c.campo !== 'observacoes');
    assert.equal((await ok(corresponder(id, semObs))).importacao.simulacao, null);
    await recusado(gravar(id, digest), 409, 'falta_simular');
    const nova = (await ok(simular(id))).importacao.simulacao.digest;
    assert.notEqual(nova, digest);
    await recusado(gravar(id, digest), 409, 'simulacao_antiga');
    assert.equal((await produtosCom(nome)).length, 0);
    assert.equal((await ok(gravar(id, nova))).gravadas, 1);
    assert.equal((await produtosCom(nome))[0].observacoes, null);
    await recusado(corresponder(id, semObs), 409, 'importacao_fechada');
    await recusado(simular(id), 409, 'importacao_fechada');
    await recusado(chamar('POST', `${base}/${id}/cancelar`, { empresa_id: s.e1.id }), 409, 'importacao_fechada');
  });

  test('o que a rota recusaria aparece na simulação, com o campo; sem nenhuma pronta não há o que gravar', async () => {
    const { id, digest } = await ateSimular(`Fornecedor;CNPJ;Cidade\nLoja <b>;11.222.333/0001-81;${'x'.repeat(200)}`, { destino: 'parceiros' }, { padroes: { papeis: 'fornecedor' } });
    assert.deepEqual((await linhas(id))[0].motivos.map((m) => m.campo), ['cidade']);
    await recusado(gravar(id, digest), 409, 'nada_para_gravar');
    const outra = await ateSimular('Fornecedor;CNPJ\nLoja <b>;11.222.333/0001-81', { destino: 'parceiros' }, { padroes: { papeis: 'fornecedor' } });
    assert.deepEqual((await linhas(outra.id))[0].motivos.map((m) => m.campo), ['nome'], 'a regra é a do próprio cadastro');
  });

  test('nome parecido: fica de fora, e entra se a pessoa mandar; igual, nunca', async () => {
    const nome = nomeNovo('RAÇÃO');
    const texto = `Produto;Un\n${nome};KG\n${nome.replace('Ç', 'C').replace('Ã', 'A')};KG\n${nome};KG`;
    const a = await ateSimular(texto);
    assert.deepEqual(a.importacao.simulacao.por_situacao, { PRONTA: 1, DUPLICADA: 2 });
    const b = await ateSimular(texto, {}, { gravar_parecidas: true });
    assert.deepEqual(b.importacao.simulacao.por_situacao, { PRONTA: 2, DUPLICADA: 1 });
    assert.equal((await ok(gravar(b.id, b.digest))).gravadas, 2);
  });

  test('outra aba e outro cabeçalho sob demanda; linha e aba que não existem são recusadas', async () => {
    const { importacao } = await enviar(montarXlsx([{ nome: 'A', linhas: [['Produto', 'Un'], ['x', 'KG']] }, { nome: 'B', linhas: [['nada'], ['Item', 'Un'], ['y', 'KG']] }]), { nome: 'a.xlsx' });
    const pedir = (q) => chamar('GET', `${base}/${importacao.id}/sugestao?empresa_id=${s.e1.id}${q}`);
    assert.deepEqual((({ aba, cabecalho }) => [aba, cabecalho])(await ok(pedir('&aba=1'))), [1, 2]);
    assert.equal((await ok(pedir('&aba=1&cabecalho=1'))).colunas[0].titulo, 'nada');
    await recusado(pedir('&aba=5'), 400, 'aba_desconhecida');
    await recusado(pedir('&cabecalho=99'), 400, 'cabecalho_desconhecido');
  });

  test('modelo salvo: a planilha do mês seguinte, com as colunas em outra ordem, já vem com a sugestão dele', async () => {
    const { id } = await ateSimular(`Artigo X;Embalagem;Mín\n${nomeNovo('A')};KG;1.500`, {}, { extra: [{ coluna: 0, campo: 'nome_produto' }, { coluna: 1, campo: 'unidade_medida' }, { coluna: 2, campo: 'estoque_minimo', formato: 'virgula' }], padroes: { categoria: 'Nutrição' } });
    const { modelo } = await ok(chamar('POST', `${base}/modelos`, { empresa_id: s.e1.id, importacao_id: id, nome: 'Pedido mensal' }));
    const { sugestao, importacao } = await enviar(`Mín;Artigo X;Embalagem\n2.500;${nomeNovo('B')};KG`);
    assert.deepEqual(sugestao.modelo, { id: modelo.id, nome: 'Pedido mensal', padroes: { categoria: 'Nutrição' }, colunas: [{ coluna: 1, campo: 'nome_produto' }, { coluna: 2, campo: 'unidade_medida' }, { coluna: 0, campo: 'estoque_minimo', formato: 'virgula' }] });
    assert.equal(importacao.situacao, 'LIDA', 'o modelo só sugere; a pessoa confirma');
    assert.ok((await ok(corresponder(importacao.id, { aba: 0, cabecalho: 1, colunas: sugestao.modelo.colunas, padroes: sugestao.modelo.padroes }))).ok);
    await ok(simular(importacao.id));
    assert.equal((await prisma().importacaoLinha.findFirst({ where: { importacao_id: importacao.id, numero: 2 } })).corpo.estoque_minimo, 2500);

    assert.equal((await ok(chamar('GET', `${base}/modelos?empresa_id=${s.e1.id}`))).modelos.length, 1);
    assert.equal((await ok(chamar('GET', `${base}/modelos?empresa_id=${outro.e1.id}`, null, outro.token))).modelos.length, 0);
    await recusado(chamar('DELETE', `${base}/modelos/${modelo.id}?empresa_id=${outro.e1.id}`, null, outro.token), 404, 'modelo_nao_encontrado');
    await ok(chamar('DELETE', `${base}/modelos/${modelo.id}?empresa_id=${s.e1.id}`));
    assert.equal(await prisma().modeloDeImportacao.count(), 0);
  });
});

describe('gravar nunca duplica', () => {
  const varios = (n) => { const q = randomUUID().slice(0, 8).toUpperCase(); return { q, texto: `Produto;Un\n${Array.from({ length: n }, (_, k) => `ITEM ${q} ${k};KG`).join('\n')}`, contar: () => prisma().produto.count({ where: { cliente_id: s.c, nome_produto: { contains: q } } }) }; };

  test('em pedaços, até terminar; repetir depois do fim não faz nada', async () => {
    const { texto, contar } = varios(5);
    const { id, digest } = await ateSimular(texto);
    const g1 = await ok(gravar(id, digest, { limite: 2 }));
    assert.deepEqual([g1.gravadas, g1.terminou, g1.importacao.situacao, g1.importacao.relatorio.por_gravar], [2, false, 'GRAVANDO', 3]);
    assert.equal((await ok(gravar(id, digest, { limite: 2 }))).gravadas, 2);
    const g3 = await ok(gravar(id, digest, { limite: 2 }));
    assert.deepEqual([g3.gravadas, g3.terminou], [1, true]);
    const g4 = await ok(gravar(id, digest));
    assert.deepEqual([g4.gravadas, g4.terminou], [0, true]);
    assert.equal(await contar(), 5);
  });

  test('a resposta se perdeu depois de gravar no cadastro: repetir acha o registro pelo recibo', async () => {
    const { texto, contar } = varios(3);
    const { id, digest } = await ateSimular(texto);
    await ok(gravar(id, digest, { limite: 2 }));
    // Como ficaria se o servidor caísse entre o cadastro gravar e a linha ser marcada.
    await prisma().importacaoLinha.updateMany({ where: { importacao_id: id, situacao: 'GRAVADA' }, data: { situacao: 'PRONTA', registro_id: null } });
    await prisma().importacao.update({ where: { id }, data: { gravando_ate: new Date(Date.now() - 1000) } });
    const g = await ok(gravar(id, digest));
    assert.deepEqual([g.gravadas, g.repetidas, g.terminou], [3, 0, true]);
    assert.equal(await contar(), 3);
    const recibos = await prisma().importacaoLinha.findMany({ where: { importacao_id: id, situacao: 'GRAVADA' } });
    assert.ok(recibos.length === 3 && recibos.every((l) => l.registro_id === l.recibo));
  });

  test('depósito é de todas as fazendas: enquanto uma grava, a outra espera, e o mesmo nome não entra duas vezes (D-PROD-847)', async () => {
    const nome = nomeNovo('GALPAO');
    // O cenário cria os depósitos direto no banco, sem a contagem dos números: o primeiro da tela bateria com eles.
    for (const { id } of await prisma().localEstoque.findMany({ where: { cliente_id: s.c }, select: { id: true } })) await prisma().localEstoque.update({ where: { id }, data: { numero_local: randomUUID().slice(0, 12) } });
    const preparar = async (/** @type {string} */ empresa) => {
      const { importacao: { id }, sugestao } = await enviar(`Depósito\n${nome}`, { destino: 'depositos', empresa });
      await ok(corresponder(id, aceitar(sugestao), { empresa }));
      return { id, empresa, digest: (await ok(simular(id, { empresa }))).importacao.simulacao.digest };
    };
    const a = await preparar(s.e1.id);
    const b = await preparar(s.e2.id);
    await prisma().importacao.update({ where: { id: a.id }, data: { gravando_ate: new Date(Date.now() + 60_000) } });
    await recusado(gravar(b.id, b.digest, b), 409, 'outra_gravando');
    await prisma().importacao.update({ where: { id: a.id }, data: { gravando_ate: null } });
    assert.equal((await ok(gravar(a.id, a.digest, a))).gravadas, 1);
    const g = await ok(gravar(b.id, b.digest, b));
    assert.deepEqual([g.gravadas, g.repetidas], [0, 1]);
    assert.equal(await prisma().localEstoque.count({ where: { cliente_id: s.c, nome } }), 1);
  });

  test('duas chamadas ao mesmo tempo, e duas planilhas iguais ao mesmo tempo', async () => {
    const { texto, contar } = varios(6);
    const a = await ateSimular(texto);
    const b = await ateSimular(texto);
    const rs = await Promise.all([gravar(a.id, a.digest), gravar(a.id, a.digest), gravar(b.id, b.digest)]);
    assert.ok(rs.every((r) => [200, 409].includes(r.status)), JSON.stringify(rs.map((r) => r.corpo)));
    for (const x of [a, b]) for (let n = 0; n < 5; n += 1) { const r = await gravar(x.id, x.digest); if (r.corpo.terminou) break; }
    assert.equal(await contar(), 6);
    const ambas = [a, b].map((x) => prisma().importacaoLinha.groupBy({ by: ['situacao'], where: { importacao_id: x.id, numero: { gt: 1 } }, _count: { _all: true } }));
    const totais = (await Promise.all(ambas)).flat().reduce((t, g) => ({ ...t, [g.situacao]: (t[g.situacao] ?? 0) + g._count._all }), {});
    assert.deepEqual(totais, { GRAVADA: 6, DUPLICADA: 6 });
  });

  test('o mesmo envio repetido é a mesma importação; o mesmo arquivo de novo avisa', async () => {
    const { texto } = varios(1);
    const corpo = corpoDoEnvio(texto);
    const [x, y] = [await ok(chamar('POST', base, corpo), 201), await ok(chamar('POST', base, corpo), 201)];
    assert.equal(x.importacao.id, y.importacao.id);
    assert.equal(await prisma().importacao.count(), 1);
    await ok(corresponder(x.importacao.id, aceitar(x.sugestao)));
    const { importacao } = await ok(simular(x.importacao.id));
    await ok(gravar(x.importacao.id, importacao.simulacao.digest));
    const de_novo = await ateSimular(texto);
    assert.match(de_novo.importacao.avisos[0], /já foi importado/);
    // Gravado às 23h30 de Cuiabá, já é o dia seguinte em Londres: o aviso diz o dia da fazenda.
    await prisma().empresa.updateMany({ data: { fuso_horario: 'America/Cuiaba' } });
    await prisma().importacao.updateMany({ where: { id: x.importacao.id }, data: { confirmado_em: new Date('2027-06-11T03:30:00Z') } });
    assert.match((await enviar(texto)).importacao.avisos.join(), /já foi importado em 10\/06\/2027/);
    assert.deepEqual(de_novo.importacao.simulacao.por_situacao, { DUPLICADA: 1 });
  });

  test('cadastrado por outra pessoa depois da simulação: a linha vira repetida, as outras seguem', async () => {
    const { q, texto } = varios(3);
    const { id, digest } = await ateSimular(texto);
    await ok(chamar('POST', '/produtos', { empresa_id: s.e1.id, nome_produto: `ITEM ${q} 1`, unidade_medida: 'KG' }), 201);
    const g = await ok(gravar(id, digest));
    assert.deepEqual([g.gravadas, g.repetidas, g.terminou], [2, 1, true]);
  });

  test('o servidor falha: para, guarda onde estava e continua; na terceira vez a linha sai da fila', async () => {
    const { texto, contar } = varios(2);
    const { id, digest } = await ateSimular(texto);
    const contexto = { requestId: `req-${randomUUID()}`, aparelhoId: null, auth: { clienteId: s.c, usuarioId: s.admId, login: s.admLogin } };
    const escreverRota = async (metodo, url, payload) => { const r = await app.inject({ method: metodo, url, payload, headers: { authorization: `Bearer ${s.token}` } }); return { statusCode: r.statusCode, body: r.body }; };
    let caiu = 0;
    const porta = { ...portaMaike, importador: { ...portaMaike.importador, gravarLinha: async (op, l, rota) => {
      // Grava de verdade e a resposta se perde; depois, só falha.
      if (l.corpo.nome_produto.endsWith(' 0')) { if (!caiu) await portaMaike.importador.gravarLinha(op, l, rota); caiu += 1; return portaMaike.importador.gravarLinha(op, l, async () => { throw new Error('rede'); }); }
      return portaMaike.importador.gravarLinha(op, l, rota);
    } } };
    const pessoa = await portaMaike.pessoa(contexto);
    const g = criarGravacao(porta, criarImportador(porta));
    const uma = () => g(contexto, pessoa, s.e1.id, id, { simulacao: digest, escreverRota });
    assert.deepEqual((({ gravadas, parou, terminou }) => [gravadas, parou, terminou])(await uma()), [0, 'sistema', false]);
    const r = await uma();
    assert.equal(r.parou, 'sistema');
    // A rede voltou: a linha que já tinha gravado só é reconhecida.
    const fim = await ok(gravar(id, digest));
    assert.deepEqual([fim.gravadas, fim.terminou], [2, true]);
    assert.equal(await contar(), 2);

    const outra = varios(2);
    const b = await ateSimular(outra.texto);
    caiu = 1;
    const vez = () => g(contexto, pessoa, s.e1.id, b.id, { simulacao: b.digest, escreverRota });
    await vez(); await vez();
    const ultima = await vez();
    assert.deepEqual([ultima.gravadas, ultima.recusadas, ultima.terminou], [1, 1, true]);
    assert.equal((await linhas(b.id, '&situacao=RECUSADA'))[0].motivos[0].codigo, 'SISTEMA_FALHOU');
  });

  test('o tempo da chamada acaba: o que falta fica para a próxima', async () => {
    const { texto } = varios(4);
    const { id, digest } = await ateSimular(texto);
    const contexto = { requestId: 'r', aparelhoId: null, auth: { clienteId: s.c, usuarioId: s.admId, login: s.admLogin } };
    const escreverRota = async (metodo, url, payload) => { const r = await app.inject({ method: metodo, url, payload, headers: { authorization: `Bearer ${s.token}` } }); return { statusCode: r.statusCode, body: r.body }; };
    let t = 0;
    const g = await criarGravacao(portaMaike, criarImportador(portaMaike))(contexto, await portaMaike.pessoa(contexto), s.e1.id, id, { simulacao: digest, escreverRota, agora: () => (t += 3000) });
    assert.deepEqual([g.gravadas, g.terminou, g.importacao.relatorio.por_gravar], [2, false, 2]);
    assert.equal((await ok(gravar(id, digest))).terminou, true);
  });
});

describe('o que muda entre a leitura, a simulação e a gravação', () => {
  const contarCom = (q) => prisma().produto.count({ where: { cliente_id: s.c, nome_produto: { contains: q } } });
  const comCategoria = (q, n) => `Produto;Un;Categoria\n${Array.from({ length: n }, (_, k) => `ITEM ${q} ${k};KG;Nutrição`).join('\n')}`;
  const renomear = (de, para) => prisma().categoria.updateMany({ where: { cliente_id: s.c, nome: de }, data: { nome: para } });

  test('categoria renomeada depois da simulação: antes de começar, manda simular de novo; no meio, só a linha é recusada', async (t) => {
    t.after(() => renomear('Alimentação', 'Nutrição'));
    const q = nomeNovo('Q');
    const a = await ateSimular(comCategoria(q, 3));
    await renomear('Nutrição', 'Alimentação');
    await recusado(gravar(a.id, a.digest), 409, 'cadastro_mudou');
    assert.equal(await contarCom(q), 0);
    assert.deepEqual((await ok(simular(a.id))).importacao.simulacao.por_situacao, { ERRO: 3 });
    await renomear('Alimentação', 'Nutrição');
    const { digest } = (await ok(simular(a.id))).importacao.simulacao;
    assert.equal((await ok(gravar(a.id, digest, { limite: 1 }))).gravadas, 1);
    // A segunda já está no cadastro e o servidor caiu antes de marcar: é reconhecida, não recusada.
    const [segunda] = await prisma().importacaoLinha.findMany({ where: { importacao_id: a.id, situacao: 'PRONTA' }, orderBy: { numero: 'asc' } });
    await ok(chamar('POST', '/produtos', { empresa_id: s.e1.id, id: segunda.recibo, ...segunda.corpo }), 201);
    await renomear('Nutrição', 'Alimentação');
    const g = await ok(gravar(a.id, digest));
    assert.deepEqual([g.gravadas, g.recusadas, g.terminou], [1, 1, true]);
    const [r] = await linhas(a.id, '&situacao=RECUSADA');
    assert.equal(r.motivos[0].codigo, 'CADASTRO_MUDOU');
    assert.match(r.motivos[0].mensagem, /Categoria: não está no cadastro/);
    assert.equal(await contarCom(q), 2);
  });

  test('a simulação vale um dia; depois, simula de novo', async () => {
    const { id, digest } = await ateSimular(`Produto;Un\n${nomeNovo('V')};KG`);
    await prisma().importacao.update({ where: { id }, data: { simulada_em: new Date(Date.now() - SIMULACAO_VALE_MS - 1000) } });
    await recusado(gravar(id, digest), 409, 'simulacao_vencida');
    const nova = (await ok(simular(id))).importacao.simulacao.digest;
    assert.equal((await ok(gravar(id, nova))).gravadas, 1);
  });

  test('o servidor caiu entre o cadastro gravar e a linha ser marcada: cancelar conta a que entrou', async () => {
    for (const [destino, texto, mapa] of [
      ['produtos', `Produto;Un\n${nomeNovo('C1')};KG\n${nomeNovo('C2')};KG`, {}],
      ['parceiros', `Nome;Tipo de pessoa\n${nomeNovo('C1')};Física\n${nomeNovo('C2')};Física`, { padroes: { papeis: 'cliente' } }],
      ['maquinas', `Máquina;Tipo\n${nomeNovo('C1')};caminhonete\n${nomeNovo('C2')};caminhonete`, {}],
    ]) {
      const { id, digest } = await ateSimular(texto, { destino }, mapa);
      await ok(gravar(id, digest, { limite: 1 }));
      const { registro_id: registro } = await prisma().importacaoLinha.findFirst({ where: { importacao_id: id, situacao: 'GRAVADA' } });
      await prisma().importacaoLinha.updateMany({ where: { importacao_id: id, situacao: 'GRAVADA' }, data: { situacao: 'PRONTA', registro_id: null } });
      const { importacao } = await ok(chamar('POST', `${base}/${id}/cancelar`, { empresa_id: s.e1.id }));
      assert.deepEqual([importacao.situacao, importacao.relatorio.gravadas], ['CANCELADA', 1], destino);
      assert.deepEqual((await prisma().importacaoLinha.findMany({ where: { importacao_id: id } })).map((l) => [l.situacao, l.registro_id]), [['GRAVADA', registro]]);
    }
  });

  test('o que ficou de fora aparece na simulação e no relatório final; "já foi importada" diz qual aba', async () => {
    const x = montarXlsx([{ nome: 'Janeiro', linhas: [['Produto', 'Un', 'Cor'], [nomeNovo('J'), 'KG', 'azul']] }, { nome: 'Fevereiro', linhas: [['Produto', 'Un'], [nomeNovo('F'), 'KG'], [nomeNovo('F'), 'KG']] }]);
    const { importacao, sugestao } = await enviar(x, { nome: 'a.xlsx' });
    assert.deepEqual(importacao.avisos, []);
    const { sugestao: janeiro } = { sugestao: await ok(chamar('GET', `${base}/${importacao.id}/sugestao?empresa_id=${s.e1.id}&aba=0`)) };
    assert.equal(sugestao.aba, 1);
    await ok(corresponder(importacao.id, aceitar(janeiro)));
    const { simulacao } = (await ok(simular(importacao.id))).importacao;
    assert.deepEqual([simulacao.avisos.length, /"Fevereiro" \(3 linhas\)/.test(simulacao.avisos[0]), /"Cor"/.test(simulacao.avisos[1])], [2, true, true]);
    assert.deepEqual((await ok(gravar(importacao.id, simulacao.digest))).importacao.relatorio.avisos, simulacao.avisos);
    assert.match((await enviar(x, { nome: 'a.xlsx' })).importacao.avisos.join(), /^a aba "Janeiro" deste mesmo arquivo já foi importada em \d\d\/\d\d\/\d{4}$/);
    const oculta = montarXlsx([{ nome: 'A', linhas: [['x']] }], { trocar: { 'xl/worksheets/sheet1.xml': `<worksheet><sheetData><row r="1"><c r="A1" t="str"><v>Produto</v></c><c r="B1" t="str"><v>Un</v></c></row><row r="2" hidden="1"><c r="A2" t="str"><v>${nomeNovo('O')}</v></c><c r="B2" t="str"><v>KG</v></c></row></sheetData></worksheet>` } });
    const o = await ateSimular(oculta, { nome: 'a.xlsx' });
    assert.match(o.importacao.avisos[0], /ocultas.*linha 2$/);
    assert.match(o.importacao.simulacao.avisos[0], /uma linha está oculta/);
  });

  test('emoji no corte, nulo e documento no lugar da lista não derrubam nem vazam', async () => {
    const { importacao } = await ateSimular(`Fornecedor;Tipo de pessoa\nJoão ${nomeNovo('X')};529.982.247-25`, { destino: 'parceiros' }, { padroes: { papeis: 'cliente' } });
    assert.doesNotMatch(JSON.stringify(await prisma().importacao.findUnique({ where: { id: importacao.id } })), /529\.?982/, 'o CPF fica só na linha');
    await ateSimular(`Produto;Un;Categoria\n${nomeNovo('E')};KG;${'x'.repeat(119)}😀 abc`);
    const { id } = await ateSimular(`Produto;Un\n${nomeNovo('N')};KG`, {}, { padroes: { observacoes: 'a\u0000b' } });
    assert.equal((await prisma().importacaoLinha.findFirst({ where: { importacao_id: id, situacao: 'PRONTA' } })).corpo.observacoes, 'AB');
    const { modelo } = await ok(chamar('POST', `${base}/modelos`, { empresa_id: s.e1.id, importacao_id: id, nome: ' Mês\u0000 \n atual\uD83D' }));
    assert.equal(modelo.nome, 'Mês atual');
    await recusado(chamar('POST', `${base}/modelos`, { empresa_id: s.e1.id, importacao_id: id, nome: '\u0000' }), 400, 'nome_invalido');
    const { importacao: aba } = await enviar(montarXlsx([{ nome: `${'x'.repeat(59)}😀`, linhas: [['Produto', 'Un'], ['a', 'KG']] }]), { nome: `${'y'.repeat(249)}😀.xlsx` });
    assert.equal(aba.abas[0].nome, `${'x'.repeat(59)}😀`);
  });

  test('o recibo do envio: outro separador é outro pedido, e o envio cancelado diz que foi cancelado', async () => {
    const corpo = corpoDoEnvio('Produto,x;Un\nA,b;KG');
    const { importacao } = await ok(chamar('POST', base, { ...corpo, separador: ',' }), 201);
    assert.equal((await chamar('POST', base, { ...corpo, separador: ';' })).status, 409);
    assert.equal((await ok(chamar('POST', base, { ...corpo, separador: ',' }), 201)).importacao.id, importacao.id);
    await ok(chamar('POST', `${base}/${importacao.id}/cancelar`, { empresa_id: s.e1.id }));
    await recusado(chamar('POST', base, { ...corpo, separador: ',' }), 409, 'importacao_cancelada');
  });

  test('o limite da sessão: a importação deixa uma parte para as outras telas da pessoa e diz quanto esperar', async (t) => {
    const LIMITE = 30;
    const q = nomeNovo('T');
    const { id, digest } = await ateSimular(`Produto;Un\n${Array.from({ length: 40 }, (_, k) => `ITEM ${q} ${k};KG`).join('\n')}`);
    const comLimite = await construirApp({ logger: false, limiteDeTaxa: true, limiteDeTaxaGlobal: LIMITE });
    t.after(() => comLimite.close());
    const pedir = (method, url, payload) => comLimite.inject({ method, url, headers: { authorization: `Bearer ${s.token}` }, ...(payload ? { payload } : {}) });
    const r = await pedir('POST', `${base}/${id}/gravar`, { empresa_id: s.e1.id, simulacao: digest, confirmo: true });
    const g = r.json();
    assert.deepEqual([r.statusCode, g.parou, g.terminou], [200, 'limite', false], r.body);
    assert.ok(g.gravadas >= LIMITE * (1 - RESERVA_DA_COTA) - 1 && g.gravadas < LIMITE * (1 - RESERVA_DA_COTA) + 1, `${g.gravadas}`);
    assert.ok(g.esperar_s > 0 && g.esperar_s <= 60, `${g.esperar_s}`);
    for (let n = 0; n < 5; n += 1) assert.equal((await pedir('GET', `/produtos?empresa_id=${s.e1.id}`)).statusCode, 200, 'a outra tela segue');
    const fim = await ok(gravar(id, digest));
    assert.deepEqual([fim.terminou, fim.parou, fim.esperar_s], [true, null, null]);
    assert.equal(await contarCom(q), 40);
  });
});

describe('permissão, isolamento e limites', () => {
  test('com o papel de produção (não é dono das tabelas): do arquivo ao cadastro, e repetir o envio', async () => {
    const texto = `Produto;Un\n${nomeNovo('RLS')};KG`;
    await comPapelNaoDono(async () => {
      const corpo = corpoDoEnvio(texto);
      const { importacao, sugestao } = await ok(chamar('POST', base, corpo), 201);
      assert.equal((await ok(chamar('POST', base, corpo), 201)).importacao.id, importacao.id);
      await ok(corresponder(importacao.id, aceitar(sugestao)));
      const i = (await ok(simular(importacao.id))).importacao;
      assert.equal((await ok(gravar(i.id, i.simulacao.digest))).gravadas, 1);
      for (let n = 0; n < 2; n += 1) await ok(chamar('POST', `${base}/modelos`, { empresa_id: s.e1.id, importacao_id: i.id, nome: 'Mesmo nome' }));
      assert.equal(await prisma().modeloDeImportacao.count(), 1);
    }, { exigirRls: ['Importacao', 'ImportacaoLinha', 'ModeloDeImportacao', 'RelatorioSalvo'] });
  });

  test('sem o fuso da fazenda, o cadastro que não confere data segue', async () => {
    const { id } = await prisma().empresa.update({ where: { id: s.e2.id }, data: { fuso_horario: null } });
    const produtos = await enviar(`Produto;Un\n${nomeNovo('F')};KG`, { empresa: id });
    await ok(corresponder(produtos.importacao.id, aceitar(produtos.sugestao), { empresa: id }));
    assert.equal((await ok(simular(produtos.importacao.id, { empresa: id }))).importacao.simulacao.por_situacao.PRONTA, 1);
    await prisma().empresa.update({ where: { id }, data: { fuso_horario: 'America/Sao_Paulo' } });
  });

  test('sem sessão, módulo desligado, sem permissão no cadastro, destino só preparado', async () => {
    const corpo = corpoDoEnvio('Produto;Un\nA;KG');
    await recusado(chamar('POST', base, corpo, null), 401);
    process.env.MAK_STUDIO_LIGADO_PARA = '';
    await recusado(chamar('POST', base, corpo), 403, 'modulo_desligado');
    process.env.MAK_STUDIO_LIGADO_PARA = '*';
    const soProdutos = await pessoaDeProdutos();
    const { destinos } = await ok(chamar('GET', `${base}/destinos?empresa_id=${s.e1.id}`, null, soProdutos.token));
    assert.deepEqual(destinos.map((d) => d.id), ['produtos']);
    assert.ok(destinos[0].campos.some((c) => c.id === 'nome_produto' && c.obrigatorio));
    await recusado(chamar('POST', base, { ...corpo, destino: 'parceiros' }, soProdutos.token), 403, 'sem_permissao');
    for (const p of DESTINOS_PREPARADOS) await recusado(chamar('POST', base, { ...corpo, destino: p.id }), 400, 'destino_ainda_nao');
    await recusado(chamar('POST', base, { ...corpo, destino: 'inventado' }), 400, 'destino_desconhecido');
    const soVe = await pessoaDeProdutos({ novo: false, salvar: false });
    assert.deepEqual((await ok(chamar('GET', `${base}/destinos?empresa_id=${s.e1.id}`, null, soVe.token))).destinos, []);
    await recusado(chamar('POST', base, corpo, soVe.token), 403, 'sem_permissao');
  });

  test('outro cliente, outra fazenda e colega sem a permissão recebem 404 em toda rota; colega com permissão vê', async () => {
    const { id, digest, sugestao } = await ateSimular(`Produto;Un\n${nomeNovo('P')};KG`);
    const colega = await pessoaDeProdutos();
    const semTela = await s.conta({ modulos_permitidos: ['gestao-rural'], permissoes_telas: [] });
    const todas = (empresa, token) => [
      chamar('GET', `${base}/${id}?empresa_id=${empresa}`, null, token), chamar('GET', `${base}/${id}/linhas?empresa_id=${empresa}`, null, token), chamar('GET', `${base}/${id}/sugestao?empresa_id=${empresa}`, null, token),
      corresponder(id, aceitar(sugestao), { empresa, token }), simular(id, { empresa, token }), gravar(id, digest, { empresa, token }), chamar('POST', `${base}/${id}/cancelar`, { empresa_id: empresa }, token),
      chamar('POST', `${base}/modelos`, { empresa_id: empresa, importacao_id: id, nome: 'x' }, token),
    ];
    for (const [empresa, token] of [[outro.e1.id, outro.token], [s.e1.id, outro.token], [s.e2.id, s.token], [s.e1.id, semTela.token]]) {
      for (const r of await Promise.all(todas(empresa, token))) assert.equal(r.status, 404, JSON.stringify(r.corpo));
    }
    for (const token of [semTela.token]) assert.deepEqual((await ok(chamar('GET', `${base}?empresa_id=${s.e1.id}`, null, token))).importacoes, []);
    assert.deepEqual((await ok(chamar('GET', `${base}?empresa_id=${outro.e1.id}`, null, outro.token))).importacoes, []);
    assert.equal((await ok(chamar('GET', `${base}?empresa_id=${s.e1.id}`, null, colega.token))).importacoes[0].id, id);
    assert.equal((await ok(gravar(id, digest, { token: colega.token }))).gravadas, 1);
    assert.equal((await prisma().importacao.findUnique({ where: { id } })).confirmado_por, colega.id);
  });

  test('a permissão some no meio: a gravação para, nada se perde, e quem pode termina', async () => {
    const p = await pessoaDeProdutos();
    const q = randomUUID().slice(0, 8).toUpperCase();
    const { id, digest } = await ateSimular(`Produto;Un\nA ${q};KG\nB ${q};KG\nC ${q};KG`);
    assert.equal((await ok(gravar(id, digest, { token: p.token, limite: 1 }))).gravadas, 1);
    await prisma().permissao.updateMany({ where: { cliente_id: s.c, user_email: p.login }, data: { permissoes_telas: [{ tela_id: 'sup-produtos', visualizar: true, novo: false, salvar: false }] } });
    await recusado(gravar(id, digest, { token: p.token }), 404, 'importacao_nao_encontrada');
    // E se sumir entre a conferência da plataforma e a da rota: a rota segura.
    const contexto = { requestId: 'r', aparelhoId: null, auth: { clienteId: s.c, usuarioId: s.admId, login: s.admLogin } };
    const escreverRota = async (metodo, url, payload) => { const r = await app.inject({ method: metodo, url, payload, headers: { authorization: `Bearer ${p.token}` } }); return { statusCode: r.statusCode, body: r.body }; };
    const g = await criarGravacao(portaMaike, criarImportador(portaMaike))(contexto, await portaMaike.pessoa(contexto), s.e1.id, id, { simulacao: digest, escreverRota });
    assert.deepEqual([g.gravadas, g.parou, g.importacao.relatorio.por_gravar], [0, 'sem_permissao', 2]);
    assert.equal((await ok(gravar(id, digest))).gravadas, 2);
  });

  test('cancelar no meio: o que entrou fica, o resto é descartado; histórico em páginas', async () => {
    const { id, digest } = await ateSimular(`Produto;Un\n${nomeNovo('A')};KG\n${nomeNovo('B')};KG`);
    await ok(gravar(id, digest, { limite: 1 }));
    const { importacao } = await ok(chamar('POST', `${base}/${id}/cancelar`, { empresa_id: s.e1.id }));
    assert.deepEqual([importacao.situacao, importacao.relatorio.gravadas, importacao.relatorio.por_gravar], ['CANCELADA', 1, 0]);
    await recusado(gravar(id, digest), 409, 'simulacao_antiga');
    assert.equal(await prisma().importacaoLinha.count({ where: { importacao_id: id } }), 1);
    const b = await enviar('Produto;Un\nZ;KG');
    const p1 = await ok(chamar('GET', `${base}?empresa_id=${s.e1.id}&limite=1`));
    assert.deepEqual([p1.importacoes.map((i) => i.id), p1.proxima], [[b.importacao.id], b.importacao.id]);
    const p2 = await ok(chamar('GET', `${base}?empresa_id=${s.e1.id}&limite=1&antes=${p1.proxima}`));
    assert.deepEqual([p2.importacoes.map((i) => [i.id, i.relatorio.gravadas]), p2.proxima], [[[id, 1]], null]);
  });

  test('arquivo recusado não deixa rastro no banco; limites de tamanho e de importações abertas', async () => {
    await recusado(chamar('POST', base, corpoDoEnvio('PK\u0003\u0004lixo', { nome: 'a.xlsx' })), 400, 'arquivo_danificado');
    await recusado(chamar('POST', base, corpoDoEnvio('Produto;Un\nA;KG', { nome: 'a.pdf' })), 400, 'arquivo_nao_lido');
    await recusado(chamar('POST', base, { ...corpoDoEnvio('x'), conteudo: 'não é base64!' }), 400, 'arquivo_nao_lido');
    await recusado(chamar('POST', base, corpoDoEnvio(Buffer.alloc(3 * 1024 * 1024 + 10, 65))), 400);
    await recusado(chamar('POST', base, corpoDoEnvio(Buffer.alloc(5 * 1024 * 1024, 65))), 413);
    assert.equal(await prisma().importacao.count(), 0);
    await prisma().importacao.createMany({ data: Array.from({ length: ABERTAS_POR_CADASTRO }, () => ({ cliente_id: s.c, empresa_id: s.e1.id, destino: 'produtos', operacao: 'x', arquivo_nome: 'a', arquivo_formato: 'csv', arquivo_bytes: 1, arquivo_digest: 'x', abas: [], criado_por: 'u' })) });
    const corpo = corpoDoEnvio('Produto;Un\nA;KG');
    await recusado(chamar('POST', base, corpo), 409, 'importacoes_demais');
    await enviar('Fornecedor;CPF\nA;52998224725', { destino: 'parceiros' });
    await ok(chamar('POST', `${base}/${(await prisma().importacao.findFirst({ where: { destino: 'produtos' } })).id}/cancelar`, { empresa_id: s.e1.id }));
    await ok(chamar('POST', base, corpo), 201);
  });

  test('o limite de abertas vale com muitos envios juntos', async () => {
    const rs = await Promise.all(Array.from({ length: ABERTAS_POR_CADASTRO + 8 }, () => chamar('POST', base, corpoDoEnvio('Produto;Un\nA;KG'))));
    assert.equal(rs.filter((r) => r.status === 201).length, ABERTAS_POR_CADASTRO);
    assert.equal(await prisma().importacao.count(), ABERTAS_POR_CADASTRO);
  });

  test('importação vencida não conta no limite nem anda; só se cancela, e nada é apagado sozinho', async () => {
    const { id, digest, sugestao } = await ateSimular(`Produto;Un\n${nomeNovo('V')};KG`);
    assert.equal((await ok(chamar('GET', `${base}/${id}?empresa_id=${s.e1.id}`))).importacao.vencida, false);
    await prisma().importacao.update({ where: { id }, data: { createdAt: new Date(Date.now() - DIAS_ABERTA * 86_400_000 - 1000) } });
    await prisma().importacao.createMany({ data: Array.from({ length: ABERTAS_POR_CADASTRO - 1 }, () => ({ cliente_id: s.c, empresa_id: s.e1.id, destino: 'produtos', operacao: 'x', arquivo_nome: 'a', arquivo_formato: 'csv', arquivo_bytes: 1, arquivo_digest: 'x', abas: [], criado_por: 'u' })) });
    await enviar('Produto;Un\nA;KG');
    assert.equal((await ok(chamar('GET', `${base}/${id}?empresa_id=${s.e1.id}`))).importacao.vencida, true);
    await recusado(gravar(id, digest), 409, 'importacao_vencida');
    await recusado(simular(id), 409, 'importacao_vencida');
    await recusado(corresponder(id, aceitar(sugestao)), 409, 'importacao_vencida');
    assert.equal(await prisma().importacaoLinha.count({ where: { importacao_id: id } }), 2);
    await ok(chamar('POST', `${base}/${id}/cancelar`, { empresa_id: s.e1.id }));
    assert.equal(await prisma().importacaoLinha.count({ where: { importacao_id: id } }), 0);
  });

  test('no limite de 5.000 linhas: lê, simula e começa a gravar sem estourar o tempo', async () => {
    const q = randomUUID().slice(0, 8).toUpperCase();
    const texto = `Produto;Un\n${Array.from({ length: 4999 }, (_, k) => `G ${q} ${k};KG`).join('\n')}`;
    const de = Date.now();
    const { id, digest, importacao } = await ateSimular(texto);
    assert.equal(importacao.simulacao.por_situacao.PRONTA, 4999);
    assert.ok(Date.now() - de < 20_000, `${Date.now() - de} ms`);
    assert.equal((await ok(gravar(id, digest, { limite: 10 }))).gravadas, 10);
    await ok(chamar('POST', `${base}/${id}/cancelar`, { empresa_id: s.e1.id }));
  });
});

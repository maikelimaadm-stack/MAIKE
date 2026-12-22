/** D-PROD-733 — o importador sem banco: ler CSV e XLSX (e os arquivos maliciosos), reconhecer colunas, valores e repetição. */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  LIMITES, acharCabecalho, acharModelo, conferirCorrespondencia, conferirLinhas, lerColunas, lerPlanilha, listaDeNomes, paraModelo, sugerirCorrespondencia, textoDaCelula,
} from '../../compartilhado/plataforma/importador/index.js';
import { converter, formatoDaColuna, pistaDaData, pistaDoNumero } from '../../compartilhado/plataforma/importador/valores.js';
import { formatoEhData, numeroDaPlanilha } from '../../compartilhado/plataforma/importador/xlsx.js';
import { percorrerXml } from '../../compartilhado/plataforma/importador/xml.js';
import { DESTINOS_PREPARADOS } from '../src/plataforma/importador/destinosPreparados.js';
import { oQueFazer } from '../src/plataforma/importador/gravar.js';
import { DESTINOS } from '../src/plataforma/porta/destinos/index.js';
import { portaDoImportador } from '../src/plataforma/porta/importador.js';
import { TETOS, abrirZip } from '../src/plataforma/porta/zipSeguro.js';
import { montarXlsx, montarZip } from './planilhasDeTeste.mjs';

const ler = (bytes, nome, o = {}) => lerPlanilha(bytes, nome, { limites: LIMITES, abrirZip, ...o });
const csv = (texto, nome = 'a.csv', o) => ler(Buffer.from(texto), nome, o);
const recusa = (codigo) => (e) => { assert.equal(e.codigo, codigo, `${e.codigo}: ${e.message}`); return true; };
const celulas = (lida, aba = 0) => lida.abas[aba].linhas.map((l) => l.celulas);
const destino = (id) => DESTINOS.find((d) => d.id === id);
const CPF = '52998224725';
const CNPJ = '11222333000181';

describe('CSV', () => {
  test('separador, aspas, quebra dentro do campo, BOM e linhas em branco', () => {
    assert.deepEqual(celulas(csv('\uFEFFNome;Preço\r\n"Sal ""branco""; fino";1,50\r\n\r\nUreia;2,30')), [['Nome', 'Preço'], ['Sal "branco"; fino', '1,50'], ['Ureia', '2,30']]);
    assert.deepEqual(celulas(csv('a,b\n"linha 1\nlinha 2",x\n')), [['a', 'b'], ['linha 1\nlinha 2', 'x']]);
    assert.equal(csv('Nome\tUn\nA\tKG').separador, '\t');
    assert.equal(csv('Nome|Un\nA|KG').separador, '|');
    assert.equal(csv('Nome;Valor\nA;1,5\nB;2,5\nC;3,5').separador, ';', 'a vírgula das casas não engana');
    assert.equal(csv('sep=|\nNome|a;b\nA|c;d').separador, '|');
    assert.deepEqual(csv('a;b\n\n\nc;d').abas[0].linhas.map((l) => l.numero), [1, 4], 'o número da linha é o da planilha');
    assert.deepEqual(celulas(csv('a;b,c\n1;2,3', 'a.csv', { separador: ',' })), [['a;b', 'c'], ['1;2', '3']]);
  });
  test('codificação antiga e UTF-16', () => {
    assert.deepEqual(celulas(ler(Buffer.from('Descrição;Un\nRação;KG', 'latin1'), 'a.csv'))[0], ['Descrição', 'Un']);
    assert.deepEqual(celulas(ler(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Ração;KG\nSal;KG', 'utf16le')]), 'a.csv'))[0], ['Ração', 'KG']);
  });
  test('fórmula não vira nome; o ="00123" das planilhas vira texto', () => {
    const [, l] = celulas(csv('a;b;c;d\n=1+1;"=""00123""";=HYPERLINK("x");+55 65 9999'));
    assert.deepEqual(l, [{ e: 'FORMULA' }, '00123', { e: 'FORMULA' }, '+55 65 9999']);
  });
  test('recusas: vazio, binário, aspa aberta, extensão, formato antigo, limites', () => {
    assert.throws(() => csv(''), recusa('ARQUIVO_VAZIO'));
    assert.throws(() => csv(' \n;;\n'), recusa('ARQUIVO_VAZIO'));
    assert.throws(() => ler(Buffer.from([1, 0, 2, 0, 3]), 'a.csv'), recusa('ARQUIVO_NAO_LIDO'));
    assert.throws(() => csv('a;b\n"x;y\nz'), recusa('ARQUIVO_DANIFICADO'));
    assert.throws(() => csv('a;b', 'a.pdf'), recusa('ARQUIVO_NAO_LIDO'));
    assert.throws(() => csv('a;b', 'a.xlsx'), recusa('ARQUIVO_NAO_LIDO'), 'a extensão diz planilha e o conteúdo é texto');
    assert.throws(() => ler(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 1, 2]), 'a.xls'), recusa('ARQUIVO_NAO_LIDO'));
    assert.throws(() => ler(Buffer.alloc(LIMITES.bytes + 1, 65), 'a.csv'), recusa('ARQUIVO_GRANDE'));
    assert.throws(() => csv(`a;b\n${'1;2\n'.repeat(LIMITES.linhas)}`), recusa('LINHAS_DEMAIS'));
    assert.throws(() => csv(`${'a;'.repeat(LIMITES.colunas)}b\n1`), recusa('COLUNAS_DEMAIS'));
    assert.deepEqual(celulas(csv(`a;b\n${'x'.repeat(LIMITES.texto + 1)};2`))[1][0], { e: 'TEXTO_GRANDE' });
  });
});

describe('XLSX', () => {
  test('textos, números exatos, datas, sim/não, erro, texto com formato e linha sem número', () => {
    const x = ler(montarXlsx([{ nome: 'Dados', linhas: [
      ['Nome', 'Valor', 'Data'],
      ['Ração & sal', { v: '12.300000000000001' }, { v: '46022', s: 1 }],
      [{ xml: '<c r="REF" t="inlineStr"><is><r><t>Sal </t></r><r><t>fino</t></r><rPh><t>guia</t></rPh></is></c>' }, { v: '1.5E-3', s: 3 }, { v: '46022.5', s: 2 }],
      [{ v: '1', t: 'b' }, { v: '#N/A', t: 'e' }, { v: '60', s: 1 }],
      ['só texto', { v: '7.891234567895E+12' }, { v: '2026-01-02T00:00:00', t: 'd' }],
    ] }]), 'a.xlsx');
    assert.equal(x.formato, 'xlsx');
    assert.deepEqual(celulas(x), [
      ['Nome', 'Valor', 'Data'],
      ['Ração & sal', { n: '12.3' }, { d: '2025-12-31' }],
      ['Sal fino', { n: '0.0015' }, { d: '2025-12-31T12:00' }],
      [{ b: true }, { e: 'CALCULO' }, { e: 'DATA' }],
      ['só texto', { n: '7891234567895' }, { d: '2026-01-02' }],
    ]);
  });
  test('o calendário de 1904', () => {
    assert.deepEqual(celulas(ler(montarXlsx([{ nome: 'A', linhas: [['d'], [{ v: '0', s: 1 }], [{ v: '44560', s: 1 }]] }], { de1904: true }), 'a.xlsx')), [['d'], [{ d: '1904-01-01' }], [{ d: '2025-12-31' }]]);
  });
  test('fórmula: vale o último resultado guardado; sem resultado é erro; nada é calculado', () => {
    const [, l] = celulas(ler(montarXlsx([{ nome: 'A', linhas: [['a', 'b', 'c', 'd'], [{ v: '3', f: '1+1' }, { f: 'WEBSERVICE("http://x")' }, { v: 'calculado', t: 'str', f: 'A1&"x"' }, '=CMD()']] }]), 'a.xlsx'));
    assert.deepEqual(l, [{ n: '3' }, { e: 'FORMULA' }, 'calculado', { e: 'FORMULA' }]);
  });
  test('abas: oculta fica marcada; mesclada para baixo vale em todas as linhas; número da linha é o da planilha', () => {
    const x = ler(montarXlsx([
      { nome: 'Apoio', oculta: true, linhas: [['x']] },
      { nome: 'Lista', pular: 2, linhas: [['Grupo', 'Item'], ['Sal', 'A'], [null, 'B'], [null, 'C']], extra: '<mergeCells><mergeCell ref="A4:A5"/></mergeCells>' },
    ]), 'a.xlsx');
    assert.deepEqual(x.abas.map((a) => [a.nome, a.oculta]), [['Apoio', true], ['Lista', false]]);
    assert.deepEqual(x.abas[1].linhas.map((l) => [l.numero, ...l.celulas]), [[3, 'Grupo', 'Item'], [4, 'Sal', 'A'], [5, 'Sal', 'B'], [6, null, 'C']]);
  });
  test('macros são ignoradas, com aviso', () => {
    const rels = `<Relationships><Relationship Id="rId1" Type="http://x/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="m" Type="http://x/vbaProject" Target="vbaProject.bin"/></Relationships>`;
    const x = ler(montarXlsx([{ nome: 'A', linhas: [[1]] }], { trocar: { 'xl/_rels/workbook.xml.rels': rels, 'xl/vbaProject.bin': 'Sub Auto_Open()' } }), 'a.xlsm');
    assert.match(x.avisos[0], /macros/);
    assert.deepEqual(celulas(x), [[{ n: '1' }]]);
  });
  test('número da planilha e formato de data', () => {
    assert.deepEqual(['0.1', '1E3', '-2.50', '1e-50', '123456789012345678', 'x', '', '0.30000000000000004'].map(numeroDaPlanilha), ['0.1', '1000', '-2.5', '0', '123456789012346000', null, null, '0.3']);
    for (const f of ['dd/mm/yyyy', 'd-mmm-yy', '[$-416]dd" de "mmmm', 'h:mm', '[h]:mm', 'mm:ss.0', 'yyyy\\-mm\\-dd']) assert.ok(formatoEhData(164, f), f);
    for (const f of ['0.00', '"R$" #,##0.00', '[Red]0', 'General', '@', '#,##0.00 "dias"', '_-* #,##0.00_-', '0.00E+00']) assert.ok(!formatoEhData(164, f), f);
  });
});

describe('arquivo malicioso', () => {
  const xml = (nome, dados) => montarXlsx([{ nome: 'A', linhas: [['a']] }], { trocar: { [nome]: dados } });
  test('declaração de documento e entidade são recusadas', () => {
    const bomba = '<!DOCTYPE x [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]><worksheet><sheetData/></worksheet>';
    assert.throws(() => ler(xml('xl/worksheets/sheet1.xml', bomba), 'a.xlsx'), recusa('ARQUIVO_RECUSADO'));
    assert.throws(() => ler(xml('xl/workbook.xml', '<!DOCTYPE x SYSTEM "file:///etc/passwd"><workbook/>'), 'a.xlsx'), recusa('ARQUIVO_RECUSADO'));
  });
  test('descompactar para no teto, mesmo quando o arquivo mente o tamanho', () => {
    const zeros = Buffer.alloc(4 * 1024 * 1024);
    const abrir = (parte) => abrirZip(montarZip([{ nome: 'a', dados: zeros, ...parte }]), { ...TETOS, parte: 1024 * 1024 })('a');
    assert.throws(() => abrir({}), recusa('ARQUIVO_GRANDE'));
    assert.throws(() => abrir({ cheia: 10 }), recusa('ARQUIVO_GRANDE'));
    const soma = abrirZip(montarZip([1, 2, 3].map((n) => ({ nome: `p${n}`, dados: Buffer.alloc(1000) }))), { ...TETOS, soma: 2500 });
    soma('p1'); soma('p2');
    assert.throws(() => soma('p3'), recusa('ARQUIVO_GRANDE'), 'o teto é da soma');
  });
  test('caminho para fora, senha, nome repetido, partes demais, pedaço, compactação estranha', () => {
    for (const nome of ['../../etc/passwd', '/etc/passwd', 'xl\\..\\x', 'C:/x', 'a/../b']) assert.throws(() => abrirZip(montarZip([{ nome, dados: 'x' }])), recusa('ARQUIVO_RECUSADO'), nome);
    assert.throws(() => abrirZip(montarZip([{ nome: 'a', dados: 'x', marcas: 1 }])), recusa('ARQUIVO_RECUSADO'));
    assert.throws(() => abrirZip(montarZip([{ nome: 'a', dados: 'x' }, { nome: 'A', dados: 'y' }])), recusa('ARQUIVO_RECUSADO'));
    assert.throws(() => abrirZip(montarZip([1, 2, 3].map((n) => ({ nome: `${n}`, dados: 'x' }))), { ...TETOS, partes: 2 }), recusa('ARQUIVO_RECUSADO'));
    assert.throws(() => abrirZip(montarZip([{ nome: 'a', dados: 'x', metodo: 12 }]))('a'), recusa('ARQUIVO_RECUSADO'));
    assert.equal(abrirZip(montarZip([{ nome: 'a', dados: 'olá', metodo: 0 }]))('a'), 'olá');
    assert.equal(abrirZip(montarZip([{ nome: 'a', dados: 'x' }]))('b'), null);
  });
  test('cortado em qualquer ponto ou com conteúdo trocado: recusa com motivo, nunca erro do sistema', () => {
    const bom = montarXlsx([{ nome: 'A', linhas: [['Nome', 'Un'], ['Sal', 'KG']] }]);
    for (let n = 4; n < bom.length; n += 37) assert.throws(() => ler(bom.subarray(0, n), 'a.xlsx'), (e) => /^ARQUIVO_/.test(e.codigo ?? ''), `cortado em ${n}`);
    for (let n = 0; n < bom.length; n += 53) {
      const torto = Buffer.from(bom);
      torto[n] ^= 0xff;
      try { ler(torto, 'a.xlsx'); } catch (e) { assert.match(String(e.codigo), /^(ARQUIVO_|COLUNAS_|LINHAS_|ABAS_)/, `byte ${n}: ${e.stack}`); }
    }
    assert.throws(() => abrirZip(montarZip([{ nome: 'a', dados: 'x', crc: 1 }]))('a'), recusa('ARQUIVO_DANIFICADO'));
    assert.throws(() => ler(montarZip([{ nome: 'word/document.xml', dados: '<a/>' }]), 'a.xlsx'), recusa('ARQUIVO_NAO_LIDO'));
  });
  test('XML incompleto; ">" dentro de aspas; tempo não explode com lixo', () => {
    assert.throws(() => percorrerXml('<a><b></a>', { abrir: () => {} }), recusa('ARQUIVO_DANIFICADO'));
    assert.throws(() => percorrerXml('<a x="', { abrir: () => {} }), recusa('ARQUIVO_DANIFICADO'));
    const vistos = [];
    percorrerXml('<x:a t="1>0"><![CDATA[<b>]]>&#233;&amp;&#0;</x:a>', { abrir: (n, a) => vistos.push(n, a.trim()), texto: (t) => vistos.push(t) });
    assert.deepEqual(vistos, ['a', 't="1>0"', '<b>', 'é&']);
    const de = Date.now();
    assert.throws(() => percorrerXml(`<a ${'="\''.repeat(200_000)}`, { abrir: () => {} }), recusa('ARQUIVO_DANIFICADO'));
    pistaDoNumero(`${'1.'.repeat(50_000)}x`);
    pistaDaData('1'.repeat(100_000));
    assert.ok(Date.now() - de < 2000, `${Date.now() - de} ms`);
  });
});

describe('datas e números: a coluna decide, a dúvida vai para a pessoa', () => {
  test('datas', () => {
    assert.deepEqual(['25/04/2026', '04/25/2026', '05/04/2026', '2026-04-05', '05/05/2026', '31/02/2026', 'abc', '5-abr-26', '15 de março de 2026'].map(pistaDaData), ['dma', 'mda', 'ambiguo', 'tanto_faz', 'tanto_faz', null, null, 'tanto_faz', 'tanto_faz']);
    const f = (...c) => { const r = formatoDaColuna(c, pistaDaData); return [r.situacao, r.formato]; };
    assert.deepEqual(f('05/04/2026', '25/04/2026'), ['certo', 'dma']);
    assert.deepEqual(f('05/04/2026', '06/04/2026'), ['ambiguo', null]);
    assert.deepEqual(f('25/04/2026', '04/25/2026'), ['misturado', null]);
    assert.deepEqual(f('2026-04-05', { d: '2026-04-05' }), ['tanto_faz', null]);
    const data = { id: 'd', nome: 'D', tipo: 'data' };
    assert.equal(converter(data, '05/04/2026', 'dma', {}).valor, '2026-04-05');
    assert.equal(converter(data, '05/04/2026', 'mda', {}).valor, '2026-05-04');
    assert.equal(converter(data, '05/04/2026', null, {}).erro.codigo, 'FORMATO_AMBIGUO');
    assert.equal(converter(data, '25/04/2026', 'mda', {}).erro.codigo, 'DATA_INVALIDA');
    assert.equal(converter(data, '05/04/98 10:30', 'dma', {}).valor, '1998-04-05');
    assert.equal(converter(data, { d: '2026-04-05T10:00' }, 'mda', {}).valor, '2026-04-05', 'data de verdade não depende da escolha');
  });
  test('números e dinheiro', () => {
    assert.deepEqual(['1,5', '1.5', '1.234', '1,234', '0,500', '1.234,56', '1,234.56', '1.234.567', '12', 'R$ 1.234,50', '1.2.3', 'x', '1 234,5'].map(pistaDoNumero), ['virgula', 'ponto', 'ambiguo', 'ambiguo', 'virgula', 'virgula', 'ponto', 'virgula', 'tanto_faz', 'virgula', null, null, 'virgula']);
    const d = { id: 'v', nome: 'V', tipo: 'dinheiro', casas: 2 };
    const c = (t, f = 'virgula', campo = d, o = { moeda: 'BRL' }) => { const r = converter(campo, t, f, o); return r.erro?.codigo ?? r.valor; };
    assert.equal(c('R$ 1.234,50'), '1234.5');
    assert.equal(c('1.234'), '1234');
    assert.equal(c('1.234', 'ponto'), '1.23');
    assert.equal(c('1.234', null), 'FORMATO_AMBIGUO');
    assert.equal(c('US$ 10,00'), 'MOEDA_DIFERENTE');
    assert.equal(c('US$ 10.00', 'ponto', d, { moeda: 'USD' }), '10');
    assert.equal(c('(12,00)'), '-12');
    assert.equal(c('1,234.56', 'virgula'), 'NUMERO_INVALIDO', 'a linha fora do formato da coluna vira erro');
    assert.equal(c({ n: '0.1' }), '0.1');
    assert.equal(c('90071992547409931234,55'), '90071992547409931234.55', 'exato, sem ponto flutuante');
    assert.equal(converter(d, '10,005', 'virgula', {}).aviso, 'arredondado para 2 casas');
    assert.equal(c('12 kg', 'virgula', { ...d, tipo: 'decimal' }), 'NUMERO_INVALIDO');
    assert.equal(c('2,5', 'virgula', { ...d, tipo: 'inteiro' }), 'NUMERO_INVALIDO');
    assert.equal(c('-1', 'virgula', { ...d, minimo: '0' }), 'FORA_DA_FAIXA');
  });
  test('documentos, códigos, sim/não e listas', () => {
    const contexto = { documentos: portaDoImportador.documentos, listas: { c: listaDeNomes([{ valor: 'SAL', nomes: ['Sal Mineral'] }, { valor: 'A', nomes: ['Igual'] }, { valor: 'B', nomes: ['igual '] }]) } };
    const doc = { id: 'x', nome: 'X', tipo: 'documento' };
    assert.deepEqual(converter(doc, '529.982.247-25', null, contexto).valor, { documento: 'cpf', numero: CPF });
    assert.deepEqual(converter(doc, '11.222.333/0001-81', null, contexto).valor, { documento: 'cnpj', numero: CNPJ });
    assert.equal(converter(doc, '529.982.247-26', null, contexto).erro.codigo, 'DOCUMENTO_INVALIDO');
    const semZero = converter({ ...doc, documentos: ['cpf'] }, { n: '191' }, null, contexto);
    assert.equal(semZero.erro.codigo, 'DOCUMENTO_INVALIDO', 'curto demais para adivinhar');
    const comZero = converter(doc, { n: '1234567890' }, null, contexto);
    assert.deepEqual([comZero.valor, Boolean(comZero.aviso)], [{ documento: 'cpf', numero: '01234567890' }, true]);
    assert.ok(!converter(doc, '529.982.247-26', null, contexto).erro.mensagem.includes('529'), 'o motivo não repete o documento');
    assert.equal(converter({ id: 'b', nome: 'B', tipo: 'codigo' }, '7,89E+12', null, {}).erro.codigo, 'CODIGO_CORTADO');
    assert.equal(converter({ id: 'b', nome: 'B', tipo: 'codigo' }, { d: '2026-02-01' }, null, {}).erro.codigo, 'CODIGO_CORTADO');
    assert.equal(converter({ id: 'b', nome: 'B', tipo: 'codigo' }, { n: '7891234567895' }, null, {}).valor, '7891234567895');
    assert.deepEqual(['Sim', 'N', 'x', { b: false }].map((v) => converter({ id: 's', nome: 'S', tipo: 'booleano' }, v, null, {}).valor), [true, false, true, false]);
    const op = { id: 'c', nome: 'C', tipo: 'opcao' };
    assert.equal(converter(op, 'SAL  MINERAL', null, contexto).valor, 'SAL');
    assert.equal(converter(op, 'Igual', null, contexto).erro.codigo, 'NOME_REPETIDO');
    assert.equal(converter(op, 'Outro', null, contexto).erro.codigo, 'NAO_CADASTRADO');
  });
});

describe('cabeçalho, sugestão e modelo', () => {
  const produtos = destino('produtos');
  test('o cabeçalho fora da primeira linha', () => {
    const { linhas } = csv('Fazenda Teste;;\nRelatório de itens;;\n;;\nMaterial;Un;Fabricante\nSal;KG;X\nUreia;KG;Y').abas[0];
    assert.deepEqual(acharCabecalho(linhas, produtos), { linha: 4, confianca: 'alta' });
    assert.equal(acharCabecalho(csv('1;2\n3;4').abas[0].linhas, produtos), null);
    assert.equal(acharCabecalho(csv('xpto;abc\n3;4').abas[0].linhas, produtos).confianca, 'baixa');
  });
  test('os nomes que as planilhas usam para o mesmo campo; sem escolher sozinho', () => {
    const sugerir = (titulos, d = produtos, linha = titulos.map(() => 'x')) => sugerirCorrespondencia(lerColunas([{ numero: 1, celulas: titulos }, { numero: 2, celulas: linha }], 1, portaDoImportador.documentos), d);
    for (const t of ['Nome do produto', 'Descrição', 'Produto', 'Material', 'Item', 'DESCRICAO DO ITEM', 'nome']) assert.equal(sugerir([t])[0].campo, 'nome_produto', t);
    const juntos = sugerir(['Código', 'Produto', 'Descrição', 'Un.', 'Preço (R$)', 'Saldo', 'Cor']);
    assert.deepEqual(juntos.map((s) => s.campo), [null, 'nome_produto', 'descricao', 'unidade_medida', null, null, null]);
    assert.deepEqual([juntos[0].motivo, juntos[4].motivo, juntos[6].motivo].map(Boolean), [true, true, false], 'diz por que o código e o preço ficam de fora');
    assert.ok(juntos[2].alternativas.includes('nome_produto'));
    const p = sugerir(['Fornecedor', 'xyz', 'CNPJ/CPF', 'Município'], destino('parceiros'), ['Loja', '529.982.247-25', CNPJ, 'Sinop']);
    assert.deepEqual(p.map((s) => s.campo), ['nome', 'cpf', 'documento', 'cidade']);
    assert.deepEqual([p[0].confianca, p[1].confianca], ['alta', 'media'], 'pelo conteúdo a confiança é menor');
    assert.deepEqual(sugerir(['Máquina', 'Horímetro', 'Ano', 'Placa'], destino('maquinas'), ['Trator', '1500', '2015', 'ABC1D23']).map((s) => s.campo), ['nome', 'leitura_inicial', 'ano_fabricacao', 'placa']);
  });
  test('o modelo acha as colunas pelo título, em outra ordem, e não serve se faltar uma', () => {
    const cols = (t) => lerColunas([{ numero: 1, celulas: t }, { numero: 2, celulas: t.map(() => 'x') }], 1);
    const documento = paraModelo({ colunas: [{ coluna: 0, campo: 'nome_produto', formato: null }, { coluna: 2, campo: 'estoque_minimo', formato: 'ponto' }], padroes: { unidade_medida: 'KG' } }, cols(['Material', 'X', 'Mínimo']));
    const modelos = [{ id: 'm1', nome: 'Mensal', documento }];
    assert.deepEqual(acharModelo(modelos, cols(['Mínimo', 'material ']), produtos), { id: 'm1', nome: 'Mensal', padroes: { unidade_medida: 'KG' }, colunas: [{ coluna: 1, campo: 'nome_produto' }, { coluna: 0, campo: 'estoque_minimo', formato: 'ponto' }] });
    assert.equal(acharModelo(modelos, cols(['Material']), produtos), null);
    assert.equal(acharModelo(modelos, cols(['Material', 'Material', 'Mínimo']), produtos), null, 'título repetido não se escolhe sozinho');
  });
});

describe('correspondência e conferência', () => {
  const produtos = destino('produtos');
  const contexto = { listas: { unidade_medida: listaDeNomes([{ valor: 'KG', nomes: ['KG', 'quilo'] }]), categoria: listaDeNomes([{ valor: 'Sais', nomes: ['Sais'] }]) }, documentos: [], moeda: 'BRL', hoje: '2027-06-15' };
  const linhasDe = (texto) => csv(texto).abas[0].linhas;
  const conferir = (texto, mapa, o = {}) => conferirLinhas({ linhas: linhasDe(texto), cabecalho: 1, mapa, destino: produtos, contexto, existentes: new Map(), validar: () => [], ...o });
  const NOME = { coluna: 0, campo: 'nome_produto' };
  const UN = { coluna: 1, campo: 'unidade_medida' };

  test('problemas da correspondência', () => {
    const texto = 'Nome;Un;Mín\nA;KG;1.234\nB;KG;2.345';
    const colunas = lerColunas(linhasDe(texto), 1);
    const p = (pedida) => conferirCorrespondencia(pedida, { destino: produtos, colunas, contexto }).problemas.map((x) => x.codigo);
    assert.deepEqual(p({ colunas: [NOME] }), ['CAMPO_OBRIGATORIO']);
    assert.deepEqual(p({ colunas: [NOME], padroes: { unidade_medida: 'KG' } }), []);
    assert.deepEqual(p({ colunas: [NOME], padroes: { unidade_medida: 'arroba' } }), ['NAO_CADASTRADO']);
    assert.deepEqual(p({ colunas: [NOME, UN, { coluna: 2, campo: 'estoque_minimo' }] }), ['FORMATO_AMBIGUO']);
    assert.deepEqual(p({ colunas: [NOME, UN, { coluna: 2, campo: 'estoque_minimo', formato: 'virgula' }] }), []);
    assert.deepEqual(p({ colunas: [NOME, UN, { coluna: 2, campo: 'estoque_minimo', formato: 'dma' }] }), ['FORMATO_INVALIDO']);
    assert.deepEqual(p({ colunas: [NOME, UN, { coluna: 1, campo: 'marca' }, { coluna: 2, campo: 'nome_produto' }, { coluna: 9, campo: 'marca' }, { coluna: 2, campo: 'constructor' }] }), ['COLUNA_REPETIDA', 'CAMPO_REPETIDO', 'COLUNA_DESCONHECIDA', 'CAMPO_DESCONHECIDO']);
  });
  test('pronta, com erro (linha e coluna), repetida no arquivo e no cadastro, cabeçalho repetido', () => {
    const existentes = new Map([['nome=UREIA', [{ id: 'x', rotulo: 'nº 7' }]]]);
    const r = conferir('Nome;Un;Cat\nSal;KG;Sais\nSAL;kg;\n;KG;\nMilho;balde;Grãos\nUreia;quilo;\nNome;Un;Cat\nSál;KG;\nFarelo;KG;Grãos', { colunas: [NOME, UN, { coluna: 2, campo: 'categoria' }] }, { existentes });
    assert.deepEqual(r.linhas.map((l) => [l.numero, l.situacao, l.motivos.map((m) => m.codigo)]), [
      [2, 'PRONTA', []], [3, 'DUPLICADA', ['REPETIDA_NO_ARQUIVO']], [4, 'ERRO', ['VAZIO']], [5, 'ERRO', ['NAO_CADASTRADO', 'NAO_CADASTRADO']],
      [6, 'DUPLICADA', ['JA_CADASTRADA']], [7, 'PULADA', ['CABECALHO_REPETIDO']], [8, 'DUPLICADA', ['REPETIDA_NO_ARQUIVO']], [9, 'ERRO', ['NAO_CADASTRADO']],
    ]);
    assert.equal(r.linhas[1].motivos[0].mensagem, 'mesmo nome da linha 2');
    assert.equal(r.linhas[4].motivos[0].mensagem, 'mesmo nome de um cadastro que já existe (nº 7)');
    assert.equal(r.linhas[2].motivos[0].coluna, 0);
    assert.deepEqual(r.nao_cadastrados, [{ campo: 'categoria', valor: 'Grãos', linhas: 2 }, { campo: 'unidade_medida', valor: 'balde', linhas: 1 }]);
    const parecidas = conferir('Nome;Un\nSal;KG\nSál;KG\nSAL;KG', { colunas: [NOME, UN], gravar_parecidas: true });
    assert.deepEqual(parecidas.linhas.map((l) => l.situacao), ['PRONTA', 'PRONTA', 'DUPLICADA'], 'parecida a pessoa pode mandar; igual, nunca');
    assert.equal(parecidas.linhas[1].avisos.length, 1);
  });
  test('valor para todas as linhas entra só onde a célula está vazia; o que a rota recusaria vira motivo do campo', () => {
    const r = conferir('Nome;Un\nA;\nB;KG', { colunas: [NOME, UN], padroes: { unidade_medida: 'quilo', categoria: 'Sais' } }, { validar: (c) => (c.nome_produto === 'B' ? [{ campo: 'nome_produto', mensagem: 'passa de 1 caracteres' }] : []) });
    assert.deepEqual(r.linhas[0].corpo, { nome_produto: 'A', unidade_medida: 'KG', categoria: 'Sais' });
    assert.deepEqual(r.linhas[1].motivos, [{ codigo: 'NAO_ACEITO', mensagem: 'Nome do produto: passa de 1 caracteres', campo: 'nome_produto', coluna: 0 }]);
  });
});

describe('destinos e resposta da rota', () => {
  test('três destinos disponíveis; os preparados são só contrato', () => {
    assert.deepEqual([...portaDoImportador.destinos().keys()], ['produtos', 'parceiros', 'maquinas']);
    for (const p of DESTINOS_PREPARADOS) assert.ok(!portaDoImportador.destinos().has(p.id) && p.falta, p.id);
    for (const d of DESTINOS) for (const f of d.fora) for (const s of f.sinonimos) assert.ok(!d.campos.some((c) => [c.nome, ...(c.sinonimos ?? [])].includes(s)), `${d.id}: "${s}" está dentro e fora`);
  });
  test('o que cada resposta faz com a linha', () => {
    const f = (r, tentativas = 0) => { const x = oQueFazer({ lancado: false, ...r }, { recibo: 'r1', tentativas }); return [x.dados?.situacao ?? null, x.parar ?? null, x.dados?.tentativas ?? null]; };
    assert.equal(oQueFazer({ lancado: true, status: 201, registro: { id: 'a' } }, { recibo: 'r1', tentativas: 0 }).dados.registro_id, 'a');
    assert.deepEqual(f({ status: 422, code: 'X' }), ['RECUSADA', null, 1]);
    assert.deepEqual(f({ status: 403 }), [null, 'sem_permissao', null]);
    assert.deepEqual(f({ status: 401 }), [null, 'sem_permissao', null]);
    assert.deepEqual(f({ status: 429 }), [null, 'limite', null]);
    assert.deepEqual(f({ status: 500 }), [null, 'sistema', 1]);
    assert.deepEqual(f({ status: 409, code: 'CONCURRENCY_CONFLICT' }), [null, null, 1]);
    assert.deepEqual(f({ status: 500 }, 2), ['RECUSADA', null, 3]);
  });
  test('a prévia mostra data, número e erro em palavras', () => {
    assert.deepEqual([null, 'a', { n: '1.5' }, { d: '2026-01-02T10:00' }, { b: true }, { e: 'DATA' }].map(textoDaCelula), ['', 'a', '1.5', '2026-01-02 10:00', 'Sim', '#ERRO']);
  });
});

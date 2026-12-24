/** D-PROD-733 — o importador sem banco: ler CSV e XLSX (e os arquivos maliciosos), reconhecer colunas, valores e repetição. */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import {
  LIMITES, acharCabecalho, acharModelo, avisosDaSimulacao, avisosDasLinhas, conferirCorrespondencia, conferirLinhas, lerColunas, lerPlanilha, listaDeNomes, paraModelo, repeticoes, sugerirCorrespondencia, textoDaCelula,
} from '../../compartilhado/plataforma/importador/index.js';
import { converter, formatoDaColuna, pistaDaData, pistaDoNumero } from '../../compartilhado/plataforma/importador/valores.js';
import { formatoEhData } from '../../compartilhado/plataforma/importador/mascaras.js';
import { numeroDaPlanilha } from '../../compartilhado/plataforma/importador/xlsx.js';
import { atributo, percorrerXml } from '../../compartilhado/plataforma/importador/xml.js';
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
  test('o apóstrofo que os nossos arquivos põem na frente do sinal sai na volta; o que é da palavra fica', () => {
    const [, l] = celulas(csv("a;b;c;d\n'+55 65 9999;'-sem uso;'@fazenda;d'água"));
    assert.deepEqual(l, ['+55 65 9999', '-sem uso', '@fazenda', "d'água"]);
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
    assert.throws(() => csv(`a;b\n${'1;2\n'.repeat(LIMITES.lidas)}`), recusa('LINHAS_DEMAIS'));
    assert.equal(csv(`a;b\n${'1;2\n'.repeat(LIMITES.linhas)}`).abas[0].linhas.length, LIMITES.linhas + 1, 'os títulos não tiram lugar de um registro (D-PROD-856)');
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
      ['Sal fino', { n: '0.0015', s: 'r$' }, { d: '2025-12-31T12:00' }],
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

describe('texto feito para gastar tempo ou memória', () => {
  /** Roda e devolve o que deu, exigindo que não passe de um segundo. */
  const depressa = (fn) => { const de = Date.now(); let r; try { r = fn(); } catch (e) { r = e.codigo ?? e; } const ms = Date.now() - de; assert.ok(ms < 1000, `${ms} ms`); return r; };
  const aba = (dentro) => montarXlsx([{ nome: 'A', linhas: [['x']] }], { trocar: { 'xl/worksheets/sheet1.xml': `<worksheet><sheetData><row r="1">${dentro}</row></sheetData></worksheet>` } });
  test('etiqueta enorme é recusada; muitas no tamanho aceito são lidas uma vez só', () => {
    assert.equal(depressa(() => ler(aba(`<c ${'a'.repeat(80_000)}><v>1</v></c>`), 'a.xlsx')), 'ARQUIVO_RECUSADO');
    depressa(() => ler(aba(`<c ${'a'.repeat(16_000)}><v>1</v></c>`.repeat(300)), 'a.xlsx'));
    assert.equal(atributo(' a="1" x:b = \'2>\' c="&amp;"', 'b'), '2>');
    assert.equal(atributo(' a="1" solto c="3"', 'c'), null, 'atributo torto encerra a etiqueta');
  });
  test('texto grande de célula não trava o reconhecimento nem a conversão', () => {
    const piores = [`a${' '.repeat(1990)}1${' '.repeat(1990)}xxxxx`, `a@${'a.'.repeat(1990)}@`, '('.repeat(3990), '1 '.repeat(1990), `1${' '.repeat(1990)}abc${' '.repeat(1990)}x`, `5${'/'.repeat(3990)}`, '1.'.repeat(1990)];
    for (const p of piores) {
      const { linhas } = depressa(() => csv(`Produto;${p}\n${`${p};KG\n`.repeat(500)}`).abas[0]);
      depressa(() => { for (const d of DESTINOS) sugerirCorrespondencia(lerColunas(linhas, 1, portaDoImportador.documentos), d); });
      depressa(() => { for (const tipo of ['texto', 'codigo', 'decimal', 'dinheiro', 'data', 'data_hora', 'hora', 'booleano', 'documento', 'email', 'opcao']) for (let n = 0; n < 100; n += 1) converter({ id: 'x', nome: 'X', tipo, varios: true }, p, null, { documentos: portaDoImportador.documentos, listas: { x: listaDeNomes([]) }, moeda: 'BRL' }); });
    }
    assert.equal(converter({ id: 'e', nome: 'E', tipo: 'email' }, 'a.b@c.com.br', null, {}).valor, 'a.b@c.com.br');
    assert.equal(numeroDaPlanilha('9'.repeat(1_000_000)), null);
  });
  test('o texto repetido conta em cada célula, e nas mescladas também', () => {
    const cheia = Array.from({ length: 4000 }, () => Array.from({ length: 30 }, () => 'x'.repeat(4000)));
    assert.equal((() => { try { return ler(montarXlsx([{ nome: 'A', linhas: cheia }]), 'a.xlsx'); } catch (e) { return e.codigo; } })(), 'ARQUIVO_GRANDE');
    const limites = { ...LIMITES, letras: 100 };
    const mesclada = montarXlsx([{ nome: 'A', linhas: [['x'.repeat(40), 'a'], [null, 'b'], [null, 'c']], extra: '<mergeCells><mergeCell ref="A1:A3"/></mergeCells>' }]);
    assert.throws(() => ler(mesclada, 'a.xlsx', { limites }), recusa('ARQUIVO_GRANDE'));
    assert.equal(ler(mesclada, 'a.xlsx').abas[0].linhas[2].celulas[0].length, 40);
  });
  test('mescla da coluna inteira anda só pelas linhas que existem, e as outras mesclas continuam valendo', () => {
    const x = ler(montarXlsx([{ nome: 'A', linhas: [['Tipo', 'Nome', 'z'], ['Trator', 'T1', 'q'], [null, 'T2'], [null, 'T3']], extra: '<mergeCells><mergeCell ref="C2:C1048576"/><mergeCell ref="A2:A4"/><mergeCell ref="B1:C1"/></mergeCells>' }]), 'a.xlsx');
    assert.deepEqual(celulas(x), [['Tipo', 'Nome', 'z'], ['Trator', 'T1', 'q'], ['Trator', 'T2', 'q'], ['Trator', 'T3', 'q']]);
    assert.deepEqual(x.avisos, []);
  });
});

describe('o que a planilha mostra e o arquivo guarda de outro jeito', () => {
  const FORMATOS = ['General', '00000\\-000', '&quot;US$&quot; #,##0.00', '[$US$-409]#,##0.00', '[$R$-416] #,##0.00', '0.00', '0.00&quot; kg&quot;', '[$-416]00'];
  const estilos = `<styleSheet><numFmts>${FORMATOS.map((f, n) => `<numFmt numFmtId="${200 + n}" formatCode="${f}"/>`).join('')}</numFmts><cellXfs>${FORMATOS.map((_, n) => `<xf numFmtId="${200 + n}"/>`).join('')}</cellXfs></styleSheet>`;
  const valores = (...linha) => celulas(ler(montarXlsx([{ nome: 'A', linhas: [['t'], linha] }], { trocar: { 'xl/styles.xml': estilos } }), 'a.xlsx'))[1];
  test('zeros do formato, moeda do formato e célula de texto sem valor', () => {
    const v = valores({ v: '1310100', s: 1 }, { v: '10', s: 2 }, { v: '10', s: 3 }, { v: '10', s: 4 }, { v: '10', s: 5 }, { v: '10', s: 6 }, { v: '5', s: 7 }, { v: '78550000', s: 1 });
    assert.deepEqual(v, [{ n: '1310100', t: '01310100' }, { n: '10', s: 'us$' }, { n: '10', s: 'us$' }, { n: '10', s: 'r$' }, { n: '10' }, { n: '10' }, { n: '5', t: '05' }, { n: '78550000' }]);
    const cep = destino('parceiros').campos.find((c) => c.id === 'cep');
    const custo = destino('parceiros').campos.find((c) => c.id === 'funcionario_custo_hora');
    assert.equal(converter(cep, v[0], null, {}).valor, '01310100');
    assert.equal(textoDaCelula(v[0]), '01310100');
    assert.deepEqual(v.slice(1, 4).map((c) => converter(custo, c, null, { moeda: 'BRL' })).map((r) => r.erro?.codigo ?? r.valor), ['MOEDA_DIFERENTE', 'MOEDA_DIFERENTE', '10']);
    assert.equal(converter(custo, v[1], null, { moeda: 'USD' }).valor, '10');
    assert.deepEqual(celulas(ler(montarXlsx([{ nome: 'A', linhas: [['primeiro', 'b'], [{ xml: '<c r="REF" t="s"/>' }, 'c'], [{ xml: '<c r="REF" t="s"><v></v></c>' }, 'd']] }]), 'a.xlsx')), [['primeiro', 'b'], [null, 'c'], [null, 'd']]);
  });
  test('código com mais de 15 algarismos e texto que virou data são recusados', () => {
    const [longo, certo] = valores({ v: '12345678901234567' }, { v: '789123456789512' });
    for (const tipo of ['codigo', 'texto']) {
      assert.equal(converter({ id: 'x', nome: 'X', tipo }, longo, null, {}).erro.codigo, 'CODIGO_CORTADO', tipo);
      assert.equal(converter({ id: 'x', nome: 'X', tipo }, certo, null, {}).valor, '789123456789512');
      assert.equal(converter({ id: 'x', nome: 'X', tipo }, { d: '2026-10-07' }, null, {}).erro.codigo, 'CODIGO_CORTADO', tipo);
      assert.equal(converter({ id: 'x', nome: 'X', tipo }, { n: '0.123456789012345' }, null, {}).valor, '0.123456789012345');
    }
  });
  test('data de texto torta e nome de aba com emoji no corte não levam lixo para o banco', () => {
    assert.deepEqual(valores({ v: 'x\u0000y', t: 'd' }, { v: '2026-01-02T10:30:00', t: 'd' }), [{ e: 'DATA' }, { d: '2026-01-02T10:30' }]);
    const { nome } = ler(montarXlsx([{ nome: `${'x'.repeat(59)}😀abc`, linhas: [['a']] }]), 'a.xlsx').abas[0];
    assert.equal(nome, `${'x'.repeat(59)}😀`);
  });
  test('as linhas ocultas são contadas', () => {
    const x = ler(montarXlsx([{ nome: 'A', linhas: [['x']] }], { trocar: { 'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1"><v>1</v></c></row><row r="2" hidden="1"><c r="A2"><v>2</v></c></row><row r="3" hidden="true"/></sheetData></worksheet>' } }), 'a.xlsx');
    assert.deepEqual(x.abas[0].ocultas, [2]);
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
    const g = (...c) => { const r = formatoDaColuna(c, pistaDaData); return [r.situacao, r.formato, r.trocadas]; };
    assert.deepEqual(g({ d: '2026-05-04' }, '04/25/2026'), ['misturado', null, 1], 'CSV de fora aberto aqui: "04/05" virou 4 de maio e "04/25" ficou texto');
    assert.deepEqual(g({ d: '2026-05-24' }, { d: '2026-05-04' }, '04/25/2026'), ['misturado', null, 2]);
    assert.deepEqual(g({ d: '2026-05-04' }, '25/04/2026'), ['misturado', null, 1], 'o contrário também acontece');
    assert.deepEqual(g({ d: '2026-05-24' }, '25/04/2026'), ['certo', 'dma', undefined], 'uma data de verdade depois do dia 12 mostra que não houve troca');
    const data = { id: 'd', nome: 'D', tipo: 'data' };
    assert.equal(converter(data, '05/04/2026', 'dma', {}).valor, '2026-04-05');
    assert.equal(converter(data, '05/04/2026', 'mda', {}).valor, '2026-05-04');
    assert.equal(converter(data, '05/04/2026', null, {}).erro.codigo, 'FORMATO_AMBIGUO');
    assert.equal(converter(data, '25/04/2026', 'mda', {}).erro.codigo, 'DATA_INVALIDA');
    assert.equal(converter(data, '05/04/98 10:30', 'dma', {}).valor, '1998-04-05');
    assert.equal(converter(data, { d: '2026-04-05T10:00' }, 'mda', {}).valor, '2026-04-05', 'data de verdade não depende da escolha');
  });
  test('nascimento e compra não são depois de hoje; o ano com dois algarismos aparece por inteiro', () => {
    const contexto = { ultimo_dia: '2027-06-15' };
    for (const [d, id] of [['parceiros', 'data_nascimento'], ['maquinas', 'data_aquisicao']]) {
      const campo = destino(d).campos.find((c) => c.id === id);
      const c = (v) => converter(campo, v, 'dma', contexto);
      for (const v of ['25/04/45', '25/04/2045', '25-abr-45', { d: '2045-04-25' }, '16/06/2027']) assert.equal(c(v).erro?.codigo, 'DATA_NO_FUTURO', JSON.stringify(v));
      assert.match(c('25/04/45').erro.mensagem, /quatro/);
      assert.deepEqual(c('25/04/80'), { valor: '1980-04-25', aviso: 'o ano com dois algarismos foi lido como 1980' });
      assert.deepEqual([c('25/04/1945'), c('15/06/2027')], [{ valor: '1945-04-25' }, { valor: '2027-06-15' }]);
    }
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

describe('hora, e data com hora (D-PROD-796)', () => {
  const ler = (tipo, c, formato = null) => { const r = converter({ id: 'x', nome: 'X', tipo }, c, formato, {}); return r.erro?.codigo ?? r.valor; };
  test('a hora se escreve de vários jeitos; número solto, letra e hora que não existe não viram hora', () => {
    assert.deepEqual(['8:30', '08:30:59', '8h', '08h05', '8:30 PM', '12:10 am', '23:59'].map((c) => ler('hora', c)), ['08:30', '08:30', '08:00', '08:05', '20:30', '00:10', '23:59']);
    assert.deepEqual(['830', '24:00', '13:00 pm', '10:75', 'cedo', { n: '0.5' }, { d: '2026-12-20' }].map((c) => ler('hora', c)), Array(7).fill('HORA_INVALIDA'));
    assert.equal(ler('hora', null), null);
  });
  test('data com hora: o dia segue a regra das datas, e sem hora fica meia-noite, com aviso', () => {
    assert.deepEqual(['20/12/2026 08:30', '2026-12-20 8:30', { d: '2026-12-20T14:05' }, '20/12/2026 2:05 PM', '2026-12-20T08:30:00-04:00'].map((c) => ler('data_hora', c)), ['2026-12-20T08:30', '2026-12-20T08:30', '2026-12-20T14:05', '2026-12-20T14:05', '2026-12-20T12:30:00.000Z']);
    for (const c of ['2026-12-05T08:30:00-0300', '2026-12-05 11:30:00Z', '2026-12-05 08:30-03:00', '2026-12-05T11:30:00.123456Z']) assert.equal(ler('data_hora', c), '2026-12-05T11:30:00.000Z', c);
    assert.equal(ler('data_hora', '2026-02-30T08:00:00Z'), 'HORA_INVALIDA');
    assert.deepEqual([ler('data_hora', '05/12/2026 08:30'), ler('data_hora', '05/12/2026 08:30', 'mda'), ler('data_hora', '20/12/2026 25:00'), ler('data_hora', 'ontem')], ['FORMATO_AMBIGUO', '2026-05-12T08:30', 'HORA_INVALIDA', 'DATA_INVALIDA']);
    assert.deepEqual(converter({ id: 'x', nome: 'X', tipo: 'data_hora' }, { d: '2026-12-20' }, null, {}), { valor: '2026-12-20T00:00', aviso: 'sem hora na planilha: ficou 00:00' });
  });
  test('o nome do campo com a unidade entre parênteses casa com o título; unidade diferente é outro campo', () => {
    const destino = { id: 'd', nome: 'D', campos: [{ id: 'brl', nome: 'Valor (R$)', tipo: 'decimal' }, { id: 'usd', nome: 'Valor (US$)', tipo: 'decimal' }, { id: 'q', nome: 'Quantidade (m³)', tipo: 'decimal' }] };
    const colunas = lerColunas([{ numero: 1, celulas: ['Valor (US$)', 'Valor (R$)', 'Quantidade'] }, { numero: 2, celulas: ['1', '2', '3'] }], 1);
    assert.deepEqual(sugerirCorrespondencia(colunas, destino).map((s) => s.campo), ['usd', 'brl', 'q']);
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
  test('o conteúdo desmente o título: código não é nome, número de lote não é sim ou não, telefone não é responsável', () => {
    const sugerir = (texto, d = produtos) => { const { linhas } = csv(texto).abas[0]; return sugerirCorrespondencia(lerColunas(linhas, 1, portaDoImportador.documentos), d).map((x) => [x.campo, x.confianca]); };
    assert.deepEqual(sugerir('Item;Descrição;Un\n901;Sal mineral 80;KG\n902;Ureia;KG').map(([c]) => c), [null, 'nome_produto', 'unidade_medida']);
    assert.deepEqual(sugerir('Item;Descrição;Un\nA-01;Sal mineral 80;KG\nA-02;Ureia;KG').map(([c]) => c), [null, 'nome_produto', 'unidade_medida']);
    assert.deepEqual(sugerir('Item;Un\n901;KG\n902;KG')[0], ['nome_produto', 'baixa'], 'sem outra coluna, sugere com dúvida');
    assert.deepEqual(sugerir('Produto;Descrição;Un\nSal;fino;KG\nUreia;granulada;KG').map(([c]) => c), ['nome_produto', 'descricao', 'unidade_medida']);
    for (const lote of ['1;L-22', 'L-21;L-22', '1;1', '301;302']) { const [a, b] = lote.split(';'); assert.deepEqual(sugerir(`Produto;Un;Lote\nSal;KG;${a}\nUreia;KG;${b}`)[2], [null, null], lote); }
    for (const lote of ['Sim;Não', '1;0', 'S;N', 'x;']) { const [a, b] = lote.split(';'); assert.deepEqual(sugerir(`Produto;Un;Lote\nSal;KG;${a}\nUreia;KG;${b}`)[2], ['controla_lote', 'alta'], lote); }
    const p = (texto) => sugerir(texto, destino('parceiros')).map(([c]) => c);
    assert.deepEqual(p('Fornecedor;Contato\nLoja A;(66) 99999-1234\nLoja B;66988881234'), ['nome', 'telefone']);
    assert.deepEqual(p('Fornecedor;Contato;Telefone\nLoja A;(66) 99999-1234;(66) 3531-1234\nLoja B;66 98888-1234;(66) 3531-1235'), ['nome', null, 'telefone']);
    assert.deepEqual(p('Fornecedor;Contato;CEP\nLoja A;Ana;78550-000\nLoja B;José;78550-001'), ['nome', 'nome_responsavel', 'cep']);
  });
  test('o modelo acha as colunas pelo título, em outra ordem, e não serve se faltar uma', () => {
    const cols = (t) => lerColunas([{ numero: 1, celulas: t }, { numero: 2, celulas: t.map(() => 'x') }], 1);
    const documento = paraModelo({ colunas: [{ coluna: 0, campo: 'nome_produto', formato: null }, { coluna: 2, campo: 'estoque_minimo', formato: 'ponto' }], padroes: { unidade_medida: 'KG' } }, cols(['Material', 'X', 'Mínimo']), produtos.campos);
    const modelos = [{ id: 'm1', nome: 'Mensal', documento }];
    assert.deepEqual(acharModelo(modelos, cols(['Mínimo', 'material ']), produtos), { id: 'm1', nome: 'Mensal', padroes: { unidade_medida: 'KG' }, colunas: [{ coluna: 1, campo: 'nome_produto' }, { coluna: 0, campo: 'estoque_minimo', formato: 'ponto' }] });
    assert.equal(acharModelo(modelos, cols(['Material']), produtos), null);
    assert.equal(acharModelo(modelos, cols(['Material', 'Material', 'Mínimo']), produtos), null, 'título repetido não se escolhe sozinho');
  });
  test('D-PROD-856: o modelo de uma planilha com títulos repetidos guarda qual deles, e só serve se a repetição for a mesma', () => {
    const cols = (t) => lerColunas([{ numero: 1, celulas: t }, { numero: 2, celulas: t.map(() => 'x') }], 1);
    const documento = paraModelo({ colunas: [{ coluna: 2, campo: 'nome_produto', formato: null }], padroes: {} }, cols(['Nome', 'Un', 'Nome']), produtos.campos);
    const achar = (t) => acharModelo([{ id: 'm', nome: 'M', documento }], cols(t), produtos)?.colunas.map((c) => c.coluna) ?? null;
    assert.deepEqual(achar(['Nome', 'Un', 'Nome']), [2]);
    assert.deepEqual(achar(['Un', 'Nome', 'Nome']), [2]);
    assert.equal(achar(['Nome', 'Un']), null);
    assert.equal(achar(['Nome', 'Nome', 'Nome']), null);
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
  test('escolha contra o que a coluna prova é problema, e a mistura com datas de verdade é explicada', () => {
    const maquinas = destino('maquinas');
    const listas = { tipo: listaDeNomes([{ valor: { id: 't', natureza: 'MAQUINA' }, nomes: ['Trator'] }]) };
    const p = (data, formato, extra = []) => {
      const colunas = lerColunas([{ numero: 1, celulas: ['Nome', 'Compra', 'Valor'] }, ...data.map((d, n) => ({ numero: n + 2, celulas: [`T${n}`, d, '1.234,50'] }))], 1);
      return conferirCorrespondencia({ colunas: [{ coluna: 0, campo: 'nome' }, { coluna: 1, campo: 'data_aquisicao', formato }, ...extra], padroes: { tipo: 'Trator' } }, { destino: maquinas, colunas, contexto: { listas, moeda: 'BRL' } });
    };
    assert.deepEqual(p(['05/04/2020', '04/25/2020'], 'dma').problemas.map((x) => [x.codigo, x.coluna]), [['FORMATO_CONTRARIO', 1]]);
    assert.deepEqual(p(['05/04/2020', '04/25/2020'], 'mda').problemas, []);
    assert.equal(p(['05/04/2020', '04/25/2020'], null).mapa.colunas[1].formato, 'mda');
    assert.deepEqual(p(['25/04/2020'], 'dma', [{ coluna: 2, campo: 'valor_aquisicao', formato: 'ponto' }]).problemas.map((x) => x.codigo), ['FORMATO_CONTRARIO']);
    const misto = p([{ d: '2020-05-04' }, '04/25/2020'], null).problemas;
    assert.equal(misto[0].codigo, 'FORMATO_MISTURADO');
    assert.match(misto[0].mensagem, /trocados/);
    assert.deepEqual(p([{ d: '2020-05-04' }, '04/25/2020'], 'mda').problemas, [], 'avisada, a pessoa escolhe');
  });
  test('avisos da simulação: outras abas, colunas soltas, linhas ocultas e datas que podem estar trocadas', () => {
    const colunas = lerColunas([{ numero: 1, celulas: ['Nome', 'Cor', '52998224725', 'Compra', null] }, { numero: 2, celulas: ['A', 'azul', 'x', { d: '2020-05-04' }, 'z'] }, { numero: 3, celulas: ['B', null, null, '04/25/2020'] }], 1);
    const abas = [{ nome: 'A', linhas: 3, ocultas: 2 }, { nome: 'B', linhas: 9 }, { nome: 'C', linhas: 0 }];
    const a = avisosDaSimulacao({ aba: 0, abas, colunas, mapa: { colunas: [{ coluna: 0, campo: 'nome' }, { coluna: 3, campo: 'data_aquisicao', formato: 'mda' }] } });
    assert.equal(a.length, 4);
    assert.match(a[0], /só a aba "A" entra; ficam de fora: "B" \(9 linhas\)$/);
    assert.match(a[1], /: "Cor", coluna 3, coluna 5$/, 'título que parece documento não é repetido');
    assert.match(a[2], /2 linhas estão ocultas/);
    assert.match(a[3], /"Compra".*trocados/);
    assert.deepEqual(avisosDaSimulacao({ aba: 0, abas: [{ nome: 'A', linhas: 3 }], colunas: colunas.slice(0, 1), mapa: { colunas: [{ coluna: 0, campo: 'nome' }] } }), []);
  });
  test('o resumo do que não está no cadastro não guarda documento nem contato, e não parte emoji', () => {
    const emoji = `${'x'.repeat(119)}😀 abc`;
    const { nao_cadastrados: faltam } = conferir(`Nome;Un;Cat\nA;KG;529.982.247-25\nB;KG;a@b.com\nC;KG;${emoji}`, { colunas: [NOME, UN, { coluna: 2, campo: 'categoria' }] });
    assert.deepEqual(faltam.map((f) => [f.valor, f.linhas]), [['(documento ou contato: veja nas linhas)', 2], [`${'x'.repeat(119)}😀`, 1]]);
    const colunas = lerColunas(linhasDe('Nome;Un\nA;KG'), 1);
    assert.deepEqual(conferirCorrespondencia({ colunas: [NOME, UN], padroes: { observacoes: ' a\u0000b\uD83D ' } }, { destino: produtos, colunas, contexto }).mapa.padroes, { observacoes: 'ab' });
  });
  test('máquina: só o mesmo sinal, diferente, prova que são duas', () => {
    const { chaves } = destino('maquinas');
    const achar = (a, b) => repeticoes(chaves({ nome: 'Toyota', ...a }), new Map(), new Map(chaves({ nome: 'TOYOTA', ...b }).map((k) => [k.chave, [{ id: 'x', rotulo: 'nº 1', distingue: k.distingue }]]))).map((x) => x.forca);
    assert.deepEqual(achar({ placa: 'ABC1D23' }, { chassi: '9BWZZZ377VT004251' }), ['parecida'], 'um tem placa e o outro, chassi: podem ser a mesma');
    assert.deepEqual(achar({ placa: 'ABC1D23' }, { placa: 'ABC1D24' }), []);
    assert.deepEqual(achar({ codigo_frota: '1', placa: 'ABC1D23' }, { codigo_frota: '2', chassi: 'X' }), []);
    assert.deepEqual(achar({}, { placa: 'ABC1D24' }), ['parecida']);
    assert.deepEqual(achar({ placa: 'abc-1d23' }, { placa: 'ABC1D23' }), ['igual']);
  });
  test('D-PROD-856: a data sem o ano diz que falta o ano', () => {
    const conferirCom = (d) => conferirLinhas({ linhas: linhasDe(`Produto;Data\nSal;${d}`), cabecalho: 1, mapa: { colunas: [{ coluna: 1, campo: 'data', formato: 'dma' }], padroes: {} }, destino: { ...destino('estoque_inicial'), montar: (v) => v, juntas: undefined, junta: undefined }, contexto: { ...contexto, listas: {} }, existentes: new Map(), validar: () => [] }).linhas[0].motivos.map((m) => m.codigo);
    for (const d of ['25/04', '25-abr', '25 de abril']) assert.ok(conferirCom(d).includes('DATA_SEM_ANO'), d);
    assert.ok(!conferirCom('25/04/2026').includes('DATA_SEM_ANO'));
  });
  test('D-PROD-856: a soma no fim da planilha, só com números, é pulada; no meio, é uma linha sem nome', () => {
    const mapa = { colunas: [NOME, UN, { coluna: 2, campo: 'estoque_minimo', formato: 'virgula' }] };
    const r = conferir('Nome;Un;Mín\nSal;KG;10,5\n;;3\nUreia;KG;2\n;;12,5\n;;25', mapa);
    assert.deepEqual(r.linhas.map((l) => [l.numero, l.situacao]), [[2, 'PRONTA'], [3, 'ERRO'], [4, 'PRONTA'], [5, 'PULADA'], [6, 'PULADA']]);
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

describe('planilhas de verdade da fazenda (D-PROD-777)', () => {
  const maquinas = destino('maquinas');
  const contexto = { listas: { unidade_medida: listaDeNomes([{ valor: 'KG', nomes: ['KG'] }]), tipo: listaDeNomes([{ valor: { id: 't', natureza: 'MAQUINA' }, nomes: ['Trator'] }, { valor: { id: 'b', natureza: 'BENFEITORIA' }, nomes: ['Galpão'] }]), medidor: listaDeNomes([{ valor: 'HORIMETRO', nomes: ['Horímetro'] }]) }, documentos: [], moeda: 'BRL', hoje: '2027-06-15', ultimo_dia: '2027-06-15' };
  const conferir = (d, texto, pedida) => {
    const { linhas } = csv(texto).abas[0];
    const { problemas, mapa } = conferirCorrespondencia(pedida, { destino: d, colunas: lerColunas(linhas, 1), contexto });
    return { problemas: problemas.map((x) => x.codigo), linhas: conferirLinhas({ linhas, cabecalho: 1, mapa, destino: d, contexto, existentes: new Map(), validar: () => [] }).linhas };
  };

  test('fórmula puxada até o fim, com resultado vazio, é célula vazia; sem resultado continua sendo erro', () => {
    const vazia = { t: 'str', f: 'IF(A3="","",A3)', v: '' };
    const lida = ler(montarXlsx([{ nome: 'A', linhas: [['Nome', 'Obs'], ['Sal', vazia], [vazia, vazia], [vazia, vazia]] }]), 'a.xlsx');
    assert.deepEqual(celulas(lida), [['Nome', 'Obs'], ['Sal']]);
    assert.deepEqual(celulas(ler(montarXlsx([{ nome: 'A', linhas: [['Nome'], [{ f: 'A1' }]] }]), 'a.xlsx'))[1], [{ e: 'FORMULA' }]);
  });
  test('coluna de datas com anotações no meio ainda prova que começa pelo dia', () => {
    const linhas = csv('Nome;Nascimento\nA;05/04/1980\nB;25/04/1981\nC;06/07/1990\nD;não sabe\nE;não sabe').abas[0].linhas;
    const [, c] = lerColunas(linhas, 1);
    assert.equal(c.tipo, 'texto');
    assert.deepEqual([c.data.situacao, c.data.formato], ['certo', 'dma']);
  });
  test('valor igual para todas: 05/12 é cinco de dezembro, 150.000 é cento e cinquenta mil, e a data do aparelho serve', () => {
    const ligar = (padroes) => conferir(maquinas, 'Nome;Tipo;Horas\nA;Trator;10', { colunas: [{ coluna: 0, campo: 'nome' }, { coluna: 1, campo: 'tipo' }, { coluna: 2, campo: 'leitura_inicial' }], padroes: { medidor: 'Horímetro', ...padroes } });
    const r = ligar({ data_leitura: '05/12/2026', valor_aquisicao: '150.000' });
    assert.deepEqual(r.problemas, []);
    assert.equal(r.linhas[0].corpo.medidor.data_leitura, '2026-12-05');
    assert.equal(r.linhas[0].corpo.aquisicao.valor_aquisicao, '150000');
    assert.equal(ligar({ data_leitura: '2026-12-05', valor_aquisicao: '1500.5' }).linhas[0].corpo.aquisicao.valor_aquisicao, '1500.5');
  });
  test('horímetro e data iguais para todas valem só para quem tem leitura', () => {
    const pedida = { colunas: [{ coluna: 0, campo: 'nome' }, { coluna: 1, campo: 'tipo' }, { coluna: 2, campo: 'leitura_inicial' }], padroes: { medidor: 'Horímetro', data_leitura: '05/12/2026' } };
    const { linhas } = conferir(maquinas, 'Nome;Tipo;Horas\nA;Trator;10\nB;Trator;\nC;Galpão;', pedida);
    assert.deepEqual(linhas.map((l) => l.situacao), ['PRONTA', 'PRONTA', 'PRONTA'], JSON.stringify(linhas.map((l) => l.motivos)));
    assert.deepEqual(linhas.map((l) => l.corpo.medidor?.tipo), ['HORIMETRO', 'SEM_MEDIDOR', undefined]);
    // Escrito na própria linha, o medidor sem leitura continua sendo erro.
    const escrito = conferir(maquinas, 'Nome;Tipo;Horas;Medidor\nA;Trator;;Horímetro', { colunas: [...pedida.colunas, { coluna: 3, campo: 'medidor' }], padroes: { data_leitura: '05/12/2026' } });
    assert.equal(escrito.linhas[0].situacao, 'ERRO');
  });
  test('o zero contábil é zero; o traço sozinho é vazio', () => {
    const valor = { id: 'v', nome: 'Valor', tipo: 'dinheiro', casas: 2 };
    for (const t of [' R$ -   ', 'R$ -', 'R$-']) assert.equal(converter(valor, t.trim(), null, { moeda: 'BRL' }).valor, '0', t);
    assert.deepEqual(converter(valor, '-', null, { moeda: 'BRL' }), { valor: null });
    assert.equal(converter(valor, 'US$ -', null, { moeda: 'BRL' }).erro.codigo, 'MOEDA_DIFERENTE');
    assert.equal(pistaDoNumero('R$ -'), 'tanto_faz');
  });
  test('vírgula dentro de um nome não divide a lista de uma coluna só', () => {
    assert.deepEqual(celulas(csv('Produto\nSal\nUreia\nVacina, aftosa 50 ml\nMilho')).map((l) => l[0]), ['Produto', 'Sal', 'Ureia', 'Vacina, aftosa 50 ml', 'Milho']);
    assert.equal(csv('FAZENDA BOA VISTA\nNome;Un\nSal;KG\nMilho;KG').separador, ';');
    for (const s of ['\t', ',', ';']) assert.equal(csv(`FAZENDA BOA VISTA\nRelatório\nJunho\n${['Nome', 'Un'].join(s)}\n${['Sal', 'KG'].join(s)}`).separador, s, 'três títulos soltos e uma linha só');
  });
  test('muitas linhas sem o último campo não escondem o separador', () => {
    assert.deepEqual(celulas(csv('Nome,Observação\nSal,Conferido\nUreia\nMilho\nFarelo')), [['Nome', 'Observação'], ['Sal', 'Conferido'], ['Ureia'], ['Milho'], ['Farelo']]);
    for (const s of ['\t', ';', '|']) assert.equal(csv(`Nome${s}Observação\nUreia\nMilho\nFarelo`).separador, s);
  });
  test('nome de arquivo sem extensão: o conteúdo decide; extensão contrária e arquivo que não é planilha, não', () => {
    const xlsx = montarXlsx([{ nome: 'A', linhas: [['Nome'], ['Sal']] }]);
    for (const nome of ['planilha', 'DOC-20261222-WA0003.', 'a.xlsx (1)']) { assert.equal(ler(xlsx, nome).formato, 'xlsx', nome); assert.equal(csv('Nome;Un\nSal;KG', nome).formato, 'csv', nome); }
    assert.throws(() => csv('%PDF-1.7\n1 0 obj', 'documento'), recusa('ARQUIVO_NAO_LIDO'));
    assert.throws(() => ler(Buffer.from([1, 2, 3, 65, 66]), 'documento'), recusa('ARQUIVO_NAO_LIDO'));
    assert.throws(() => ler(xlsx, 'a.csv'), recusa('ARQUIVO_NAO_LIDO'));
  });
});

describe('destinos e resposta da rota', () => {
  test('seis destinos disponíveis; os preparados são só contrato', () => {
    assert.deepEqual([...portaDoImportador.destinos().keys()], ['produtos', 'parceiros', 'maquinas', 'setores', 'depositos', 'estoque_inicial']);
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

describe('a planilha como a pessoa a vê (D-PROD-845)', () => {
  const produtos = destino('produtos');
  const parceiros = destino('parceiros');
  const pct = { id: 'p', nome: 'Umidade', tipo: 'decimal', casas: 2, porcento: true, minimo: '0', maximo: '100' };
  const numero = { id: 'n', nome: 'Quantidade', tipo: 'decimal', casas: 4 };
  const estilos = (codigos) => ({ trocar: { 'xl/styles.xml': `<styleSheet><numFmts>${codigos.map((c, i) => `<numFmt numFmtId="${200 + i}" formatCode="${c}"/>`).join('')}</numFmts><cellXfs><xf numFmtId="0"/>${codigos.map((_, i) => `<xf numFmtId="${200 + i}"/>`).join('')}<xf numFmtId="10"/></cellXfs></styleSheet>` } });
  const HORAS = { trocar: { 'xl/styles.xml': '<styleSheet><numFmts><numFmt numFmtId="200" formatCode="[h]:mm"/><numFmt numFmtId="201" formatCode="dd/mm/yyyy hh:mm"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="200"/><xf numFmtId="201"/><xf numFmtId="46"/></cellXfs></styleSheet>' } };
  const CONTEXTO = { listas: { unidade_medida: listaDeNomes([{ valor: 'KG', nomes: ['KG'] }]), papeis: listaDeNomes([{ valor: 'fornecedor', nomes: ['Fornecedor'] }]) }, documentos: [], moeda: 'BRL' };
  const conferir = (texto, campos, d = produtos, o = {}) => conferirLinhas({ linhas: csv(texto).abas[0].linhas, cabecalho: 1, mapa: { colunas: campos.map((campo, coluna) => ({ coluna, campo })), padroes: {} }, destino: d, contexto: CONTEXTO, existentes: new Map(), validar: () => [], ...o });

  test('porcentagem: 7,5% é 7,5 no campo de porcentagem, venha da célula ou escrita; nos outros, avisa', () => {
    const [, l] = celulas(ler(montarXlsx([{ nome: 'A', linhas: [['a', 'b', 'c'], [{ v: '0.075', s: 1 }, { v: '0.12', s: 2 }, { v: '5', s: 0 }]] }], estilos(['0.0%'])), 'a.xlsx'));
    assert.deepEqual(l, [{ n: '0.075', p: true }, { n: '0.12', p: true }, { n: '5' }]);
    assert.deepEqual(l.map(textoDaCelula), ['7.5%', '12%', '5']);
    assert.deepEqual(l.map((c) => converter(pct, c, null, {}).valor), ['7.5', '12', '5']);
    assert.deepEqual(['7,5%', '7,5 %', '7.5'].map((c) => converter(pct, c, null, {}).valor), ['7.5', '7.5', '7.5']);
    const fora = converter(numero, l[0], null, {});
    assert.equal(fora.valor, '0.075');
    assert.match(fora.aviso, /é uma porcentagem, e entra como 0,075/);
    // A mesma planilha guardada em CSV entra igual, com o mesmo aviso: a planilha das linhas com erro volta.
    assert.deepEqual([converter(numero, '7.5%', null, {}).valor, converter(numero, '-7,5%', null, {}).valor], ['0.075', '-0.075']);
    assert.match(converter(numero, textoDaCelula(l[0]), null, {}).aviso, /entra como 0,075/);
    // A sobra de uma conta tem casas demais para o decimal, e não pode impedir de abrir a planilha.
    assert.deepEqual(['0.00000000000000011102230246251565', '1', '-0.5', '0.1', '12.3456'].map((n) => textoDaCelula({ n, p: true })), ['0.000000000000011102230246251565%', '100%', '-50%', '10%', '1234.56%']);
  });
  test('horas corridas passam de 24; a hora com o dia junto é a hora; o calendário de 1904 também tem hora', () => {
    const [, l] = celulas(ler(montarXlsx([{ nome: 'A', linhas: [['a', 'b', 'c'], [{ v: '1.0625', s: 1 }, { v: '1.5', s: 3 }, { v: '46361.354166666664', s: 2 }]] }], HORAS), 'a.xlsx'));
    assert.deepEqual(l.slice(0, 2), ['25:30', '36:00']);
    const hora = { id: 'h', nome: 'Hora', tipo: 'hora' };
    assert.equal(converter(hora, l[2], null, {}).valor, '08:30');
    assert.equal(converter(hora, '05/12/2026 08:30', null, {}).valor, '08:30');
    assert.equal(converter(hora, { d: '2026-12-05' }, null, {}).erro.codigo, 'HORA_INVALIDA');
    assert.deepEqual(celulas(ler(montarXlsx([{ nome: 'A', linhas: [['a'], [{ v: '0.25', s: 1 }]] }], { de1904: true }), 'a.xlsx'))[1], ['06:00']);
  });
  test('número de célula mesclada vale em cada linha, com aviso', () => {
    const x = ler(montarXlsx([{ nome: 'A', linhas: [['Item', 'Qtd'], ['Sal', 90], ['Ureia', null]], extra: '<mergeCells><mergeCell ref="B2:B3"/></mergeCells>' }]), 'a.xlsx');
    const [, um, dois] = celulas(x);
    assert.deepEqual([um[1], dois[1]], [{ n: '90' }, { n: '90', m: true }]);
    assert.match(converter(numero, dois[1], null, {}).aviso, /célula mesclada/);
    assert.equal(converter(numero, um[1], null, {}).aviso, undefined);
  });
  test('traço e "n/a" são vazio: o campo fica como está, e o obrigatório pede; o nome que é um traço continua valendo', () => {
    for (const t of ['-', '–', '—', '--', 'n/a', 'N/D']) assert.deepEqual([converter(numero, t, null, {}), converter({ id: 'o', nome: 'Obs', tipo: 'texto' }, t, null, {})], [{ valor: null }, { valor: null }], t);
    const lista = { listas: { o: listaDeNomes([{ valor: 'na', nomes: ['N/A'] }]) } };
    assert.equal(converter({ id: 'o', nome: 'O', tipo: 'opcao' }, 'n/a', null, lista).valor, 'na');
    const { linhas } = conferir('Nome;Un;Obs\nSal;KG;-\n-;KG;x\n-;-;-', ['nome_produto', 'unidade_medida', 'observacoes']);
    assert.deepEqual(linhas.map((l) => [l.situacao, l.motivos[0]?.codigo ?? null]), [['PRONTA', null], ['ERRO', 'VAZIO'], ['PULADA', 'LINHA_VAZIA']]);
    assert.equal('observacoes' in linhas[0].corpo, false);
  });
  test('erro de conta escrito num CSV é erro, e não texto', () => {
    const [, l] = celulas(csv('a;b;c;d;e;f\n#N/D;#REF!;#VALOR!;#DIV/0!;#NOME?;#1 do lote'));
    assert.deepEqual(l, [...Array(5).fill({ e: 'CALCULO' }), '#1 do lote']);
  });
  test('milhar não começa com zero: "0.500" é meio, e não quinhentos', () => {
    assert.equal(pistaDoNumero('0.500'), 'ponto');
    assert.equal(converter(numero, '0.500', null, {}).valor, '0.5');
    assert.equal(converter(numero, '0.500', 'virgula', {}).erro.codigo, 'NUMERO_INVALIDO');
    assert.equal(converter(numero, '1.234.567', null, {}).valor, '1234567');
  });
  test('a linha de total e o rodapé não viram cadastro, e a pessoa fica sabendo; um produto chamado Total entra', () => {
    const r = conferir('Nome;Un;Mín\nSal;KG;10\nTotal;KG;5\nTOTAL GERAL;;15\nEmitido em 05/12/2026 por Ana;;', ['nome_produto', 'unidade_medida', 'estoque_minimo']);
    assert.deepEqual(r.linhas.map((l) => [l.numero, l.situacao, l.motivos[0]?.codigo ?? null]), [[2, 'PRONTA', null], [3, 'PRONTA', null], [4, 'PULADA', 'LINHA_DE_TOTAL'], [5, 'PULADA', 'LINHA_DE_TOTAL']]);
    assert.deepEqual(avisosDasLinhas(r.linhas, {}), ['as linhas 4, 5 parecem total ou rodapé da planilha e não entram']);
    // Numa planilha de uma coluna, toda linha é uma célula só; e "Gerador" não é "gerado em".
    assert.deepEqual(conferir('Nome\nTrator\nGerador\nImpressora\nFonte da Mata', ['nome_produto']).linhas.map((l) => l.motivos.some((m) => m.codigo === 'LINHA_DE_TOTAL')), [false, false, false, false]);
    assert.ok(!conferir('Nome;Un\nSal;KG\nGerador;', ['nome_produto', 'unidade_medida']).linhas[1].motivos.some((m) => m.codigo === 'LINHA_DE_TOTAL'));
    // O fornecedor que se chama Total tem telefone, e telefone não se soma.
    assert.equal(conferir('Nome;Telefone\nAgro;65999990000\nTotal;11999990001', ['nome', 'telefone'], destino('parceiros')).linhas[1].motivos.some((m) => m.codigo === 'LINHA_DE_TOTAL'), false);
    // No meio da tabela, uma célula só ainda é uma linha da pessoa.
    assert.equal(conferir('Nome;Un\nFonte;\nSal;KG', ['nome_produto', 'unidade_medida']).linhas[0].situacao, 'ERRO');
  });
  test('vários nomes numa célula: o nome inteiro do cadastro ganha do separador', () => {
    const o = { id: 'v', nome: 'Serviços', tipo: 'opcao', varios: true };
    const c = { listas: { v: listaDeNomes(['Lavar', 'Sal e ureia', 'Corte/dobra', 'Vacina, aftosa', 'Pintar'].map((n, i) => ({ valor: i, nomes: [n] }))) } };
    const v = (/** @type {string} */ t) => { const r = converter(o, t, null, c); return r.erro?.codigo ?? r.valor; };
    assert.deepEqual(['Sal e ureia', 'LAVAR E SAL E UREIA', 'Corte/dobra, Pintar', 'Vacina, aftosa; Lavar', 'Lavar/Pintar', 'Lavar, ', 'Lavar e Polir'].map(v), [[1], [0, 1], [2, 4], [3, 0], [0, 4], [0], 'NAO_CADASTRADO']);
    const gente = { listas: { v: listaDeNomes(['Maria', 'José', 'Maria José'].map((n, i) => ({ valor: i, nomes: [n] }))) } };
    assert.deepEqual(['Maria, José', 'Maria José', 'maria  jose, Maria'].map((t) => converter(o, t, null, gente).valor), [[0, 1], [2], [2, 0]]);
  });
  test('o que só se acha pelo número do registro entra com aviso; o nome igual ao número ganha', () => {
    const o = { id: 'v', nome: 'Talhão', tipo: 'opcao' };
    const c = { listas: { v: listaDeNomes([{ valor: { id: 'a', rotulo: 'Norte' }, nomes: ['Norte'], numero: 12 }, { valor: { id: 'b', rotulo: '7' }, nomes: ['7'], numero: 1 }, { valor: { id: 'c', rotulo: 'Sul' }, nomes: ['Sul'], numero: 7 }]) } };
    const r = converter(o, { n: '12' }, null, c);
    assert.deepEqual([r.valor.id, /pelo número do registro, e não pelo nome: "Norte"/.test(r.aviso)], ['a', true]);
    assert.deepEqual([converter(o, '7', null, c).valor.id, converter(o, '7', null, c).aviso], ['b', undefined]);
  });
  test('estado por extenso vira a sigla; o que não é estado do Brasil fica como veio', () => {
    const uf = parceiros.campos.find((c) => c.id === 'estado');
    assert.deepEqual(['Mato Grosso', 'são paulo', 'MATO GROSSO DO SUL', 'MT', 'Itapúa'].map((t) => converter(uf, t, null, {}).valor), ['MT', 'SP', 'MS', 'MT', 'Itapúa']);
  });
  test('ano com dois algarismos volta escrito inteiro em toda data', () => {
    for (const tipo of ['data', 'data_hora']) assert.match(converter({ id: 'd', nome: 'D', tipo }, '25/12/26 08:00', null, {}).aviso, /lido como 2026/);
    assert.equal(converter({ id: 'd', nome: 'D', tipo: 'data' }, '25/12/2026', null, {}).aviso, undefined);
  });
  test('o modelo não guarda a data igual para todas, nem usa a de um guardado antes', () => {
    const cols = lerColunas([{ numero: 1, celulas: ['Nome'] }, { numero: 2, celulas: ['A'] }], 1);
    const campos = parceiros.campos;
    const mapa = { colunas: [{ coluna: 0, campo: 'nome', formato: null }], padroes: { papeis: 'Fornecedor', data_nascimento: '2026-12-05' } };
    const documento = paraModelo(mapa, cols, campos);
    assert.deepEqual(documento.padroes, { papeis: 'Fornecedor' });
    assert.deepEqual(acharModelo([{ id: 'm', nome: 'M', documento: { ...documento, padroes: mapa.padroes } }], cols, parceiros).padroes, { papeis: 'Fornecedor' });
  });
  test('quando só o conjunto das colunas diz qual é, faltar uma é problema; e ninguém achado se diz', () => {
    const d = { ...produtos, mudar: { ...produtos.mudar, todas: true } };
    const colunas = lerColunas(csv('Nome;Un\nSal;KG').abas[0].linhas, 1);
    const { problemas } = conferirCorrespondencia({ colunas: [{ coluna: 0, campo: 'nome_produto' }], atualizar: true }, { destino: d, colunas, contexto: CONTEXTO });
    assert.deepEqual(problemas.map((p) => [p.campo, p.mensagem]), [['codigo_barras', 'para achar os que já existem, falta dizer qual coluna é "Código de barras"']]);
    const { linhas } = conferirLinhas({ linhas: csv('Nome;Un\nSal;KG').abas[0].linhas, cabecalho: 1, mapa: { colunas: [{ coluna: 0, campo: 'nome_produto' }, { coluna: 1, campo: 'unidade_medida' }], padroes: {}, atualizar: true }, destino: produtos, contexto: CONTEXTO, existentes: new Map(), validar: () => [] });
    assert.match(avisosDasLinhas(linhas, { atualizar: true }).join(), /nenhuma linha foi achada no que já existe/);
  });
});

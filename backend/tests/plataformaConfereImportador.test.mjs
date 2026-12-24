/**
 * Conferência do importador, contra PostgreSQL real e pelas rotas reais: o cadastro que entra pela planilha é o mesmo que a tela
 * criaria com os mesmos dados, e a planilha que a fazenda faz de verdade entra direito. Dados inventados.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { camposDoProduto } from '../../tests/apoio/definicoesDeTeste.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, op, prisma } from './makStudioApoio.mjs';
import { montarXlsx } from './planilhasDeTeste.mjs';

let app; let A; let chamar; let criar; let publicar;
const base = '/plataforma/importacoes';
const nome = (p) => `${p} ${randomUUID().slice(0, 6)}`.trim().toUpperCase();
const nova = async (rota, corpo, token = A.admin) => { const r = await chamar(token, 'POST', rota, corpo); assert.ok(r.status < 300, JSON.stringify(r.corpo)); return r.corpo; };
const enviar = async (destino, conteudo, { token = A.admin, arquivo = 'lista.csv' } = {}) => {
  const bytes = Buffer.isBuffer(conteudo) ? conteudo : Buffer.from([conteudo].flat().join('\r\n'));
  const r = await chamar(token, 'POST', base, { empresa_id: A.empresa.id, operation_id: op(), destino, nome: bytes[0] === 0x50 && bytes[1] === 0x4b ? 'lista.xlsx' : arquivo, conteudo: bytes.toString('base64') });
  assert.equal(r.status, 201, JSON.stringify(r.corpo));
  return r.corpo;
};
/** O que a tela faz: aceita a sugestão e confere. */
const conferir = async (destino, conteudo, { token = A.admin, ...mapa } = {}) => {
  const { importacao: { id }, sugestao } = await enviar(destino, conteudo, { token });
  const c = certo(await chamar(token, 'PUT', `${base}/${id}/correspondencia`, { empresa_id: A.empresa.id, aba: sugestao.aba, cabecalho: sugestao.cabecalho, colunas: sugestao.colunas.filter((x) => x.sugestao.campo).map((x) => ({ coluna: x.coluna, campo: x.sugestao.campo })), ...mapa }));
  assert.ok(c.ok, JSON.stringify(c.problemas));
  const { importacao } = certo(await chamar(token, 'POST', `${base}/${id}/simular`, { empresa_id: A.empresa.id }));
  return { id, sugestao, importacao, linhas: await linhasDe(id, token) };
};
const linhasDe = async (id, token = A.admin) => certo(await chamar(token, 'GET', `${base}/${id}/linhas?empresa_id=${A.empresa.id}`)).linhas;
const pedirGravar = ({ id, importacao }, token = A.admin) => chamar(token, 'POST', `${base}/${id}/gravar`, { empresa_id: A.empresa.id, simulacao: importacao.simulacao.digest, confirmo: true });
const gravar = async (r, token) => { const g = certo(await pedirGravar(r, token)); assert.ok(g.terminou, JSON.stringify(g)); return { ...g, linhas: await linhasDe(r.id, token) }; };
const importar = async (destino, conteudo, mapa) => gravar(await conferir(destino, conteudo, mapa));
/** Grava, e volta a linha ao que era antes de ser marcada: o servidor caiu entre o cadastro gravar e a linha saber. */
const comQueda = async (r) => {
  const l = await prisma().importacaoLinha.findFirst({ where: { importacao_id: r.id, situacao: 'PRONTA' } });
  assert.equal((await gravar(r)).gravadas, 1);
  await prisma().importacao.updateMany({ where: { id: r.id }, data: { situacao: 'GRAVANDO', concluida_em: null } });
  await prisma().importacaoLinha.updateMany({ where: { id: l.id }, data: { situacao: 'PRONTA', registro_id: null, gravada_em: null, tentativas: 0, corpo: l.corpo } });
  return gravar(r);
};
const motivos = (l) => [...l.motivos, ...l.avisos].map((m) => `${m.codigo}: ${m.mensagem}`);
/** O registro como o banco o guarda, sem o que muda de um para o outro. */
const semOQueMuda = (r, ...fora) => Object.fromEntries(Object.entries(r).filter(([k]) => !['id', 'createdAt', 'updatedAt', ...fora].includes(k)).map(([k, v]) => [k, v && typeof v === 'object' && 'toFixed' in v ? Number(v) : v]));
const trilhas = async (id) => (await prisma().auditLog.findMany({ where: { cliente_id: A.c, entidade_id: id }, orderBy: { createdAt: 'asc' } }));

before(async () => {
  process.env[CHAVE] = '*';
  app = await criarApp();
  await app.ready();
  await limparBanco();
  const cena = cenarioDoStudio(app);
  ({ chamar, criar, publicar } = cena);
  A = await cena.montar();
  await prisma().unidadeMedida.create({ data: { cliente_id: A.c, numero_unidade: '1', sigla: 'SC', descricao: 'SACA' } });
  await prisma().categoria.create({ data: { cliente_id: A.c, numero_categoria: '1', nome: 'NUTRIÇÃO' } });
  await prisma().marca.create({ data: { cliente_id: A.c, empresa_id: A.empresa.id, numero_marca: '1', nome: 'MARCA TESTE' } });
});
beforeEach(async () => { await prisma().importacaoLinha.deleteMany(); await prisma().importacao.deleteMany(); });
after(async () => { delete process.env[CHAVE]; await limparBanco(); await app.close(); await encerrar(); });

const paraTodos = async (documento) => { let d = await criar(A.admin, { documento }); d = certo(await publicar(A.admin, d)).definicao; return certo(await publicar(A.admin, d, 'todos')).definicao; };
/** O da tela e o da planilha: a mesma linha no banco e a mesma trilha, menos o que é de cada um. @param {string} tabela @param {string} daTela @param {string} daPlanilha @param {string[]} proprios */
const saoIguais = async (tabela, daTela, daPlanilha, ...proprios) => {
  const [a, b] = await Promise.all([daTela, daPlanilha].map((id) => prisma()[tabela].findUnique({ where: { id } })));
  assert.deepEqual(semOQueMuda(b, ...proprios), semOQueMuda(a, ...proprios));
  const [t, p] = (await Promise.all([daTela, daPlanilha].map(trilhas))).map((l) => l.map(({ dados_novos: d, ...e }) => [semOQueMuda(e, 'entidade_id', 'request_id'), semOQueMuda(d ?? {}, ...proprios, 'created_date', 'updated_date')]));
  assert.deepEqual(p, t);
  assert.equal(t.length, 1);
};
const daFazenda = () => ({ empresa_id: A.empresa.id });
const DE_PRODUTO = ['numero_produto', 'codigo_interno', 'nome_produto'];

describe('o cadastro da planilha é o mesmo que a tela cria', () => {
  // Os corpos "da tela" são os que `src/services` e os formulários montam: textos em maiúsculas e valores padrão preenchidos.
  test('produto, com tudo e com o mínimo', async () => {
    const q = nome('');
    const cheio = await nova('/produtos', { ...daFazenda(), nome_produto: `TELA ${q}`, tipo_uso: 'Lavoura', codigo_barras: '00123', categoria: 'NUTRIÇÃO', marca: 'MARCA TESTE', descricao: 'SAL FINO', unidade_medida: 'SC', unidade_principal_estoque: 'SC', estoque_minimo: 1234.56, carencia_dias: 30, controla_lote: true, controla_validade: true, observacoes: 'NO BARRACÃO', ativo: true });
    const minimo = await nova('/produtos', { ...daFazenda(), nome_produto: `TELA 2 ${q}`, unidade_medida: 'KG', unidade_principal_estoque: 'KG', estoque_minimo: 0, unidades_conversao: [], carencia_dias: null, controla_lote: false, controla_validade: false, ativo: true });
    const { linhas: [a, b] } = await importar('produtos', ['Produto;Uso;EAN;Grupo;Fabricante;Descrição;Unidade;Mínimo;Carência;Controla lote;Controla validade;Obs', `Plan ${q};lavoura;00124;nutricao;Marca Teste;sal fino;saca;1.234,56;30;Sim;s;no barracão`, `plan 2 ${q};;;;;;quilos;;;;;`]);
    await saoIguais('produto', cheio.id, a.registro_id, ...DE_PRODUTO, 'codigo_barras');
    await saoIguais('produto', minimo.id, b.registro_id, ...DE_PRODUTO);
    assert.deepEqual((await prisma().produto.findUnique({ where: { id: a.registro_id } })).nome_produto, `PLAN ${q}`);
  });

  test('setor e depósito: em maiúsculas, com a sigla do estado, como o formulário escreve', async () => {
    const q = nome('');
    const setor = await nova('/setores', { ...daFazenda(), nome: `RETIRO ${q}`, sigla: 'RN', tipo: 'Próprio', responsavel: 'JOÃO', telefone: '(66) 99999-1234', endereco: 'MT 220', cidade: 'SINOP', estado: 'MT', area_total: 1250.5, capacidade_animais: 1200, observacoes: 'PERTO DO RIO', ativo: true });
    const s = await importar('setores', ['Setor;Sigla;Responsável;Telefone;Endereço;Cidade;UF;Área (ha);Capacidade;Obs', `Retiro ${q}2;rn;João;(66) 99999-1234;Mt 220;Sinop;mt;1.250,5;1200;perto do rio`]);
    await saoIguais('setor', setor.id, s.linhas[0].registro_id, 'numero_setor', 'nome');
    assert.equal((await prisma().setor.findUnique({ where: { id: s.linhas[0].registro_id } })).nome, `RETIRO ${q}2`);
    const deposito = await nova('/locais-estoque', { nome: `GALPÃO ${q}`, descricao: 'AO FUNDO', capacidade: '20 T', ativo: true });
    const d = await importar('depositos', ['Depósito;Capacidade;Descrição', `Galpão ${q}2;20 t;ao fundo`]);
    await saoIguais('localEstoque', deposito.id, d.linhas[0].registro_id, 'numero_local', 'nome');
    // E a planilha que muda também escreve como a tela.
    await gravar(await conferir('setores', ['Setor;Cidade;Estado', `retiro ${q}2;Sorriso;mato grosso`], { atualizar: true }));
    assert.deepEqual((({ cidade, estado }) => [cidade, estado])(await prisma().setor.findUnique({ where: { id: s.linhas[0].registro_id } })), ['SORRISO', 'MT']);
  });

  test('parceiro e máquina', async () => {
    const q = nome('');
    const daTela = await nova('/parceiros', { ...daFazenda(), tipo_pessoa: 'Física', nome: `ZÉ ${q}`, cpf: '529.982.247-25', rg: '123', data_nascimento: '1980-04-25', telefone: '(66) 99999-1234', email: 'a@b.com', endereco: 'Rua 1', cidade: 'Sinop', estado: 'MT', cep: '01310100', observacoes: 'x', papeis: ['fornecedor', 'funcionario'], funcionario_tipo: 'DIARISTA', funcionario_cargo: 'VAQUEIRO', funcionario_custo_hora: '12.5', funcionario_custo_diaria: '100' });
    // Número de verdade nas células: o CPF e o CEP perderam o zero da frente, e a data está no formato da planilha.
    const p = await importar('parceiros', montarXlsx([{ nome: 'Equipe', linhas: [['Nome', 'CPF', 'RG', 'Nascimento', 'Telefone', 'E-mail', 'Endereço', 'Cidade', 'UF', 'CEP', 'Obs', 'Papel', 'Vínculo', 'Função', 'Valor hora', 'Diária'],
      [`Maria ${q}`, 1234567890, 123, { v: '29336', s: 1 }, '(66) 99999-1234', 'a@b.com', 'Rua 1', 'Sinop', 'mt', 1310100, 'x', 'Funcionário e fornecedor', 'diarista', 'Vaqueiro', 12.5, { v: '100', s: 3 }]] }]));
    assert.ok(p.linhas[0].registro_id, JSON.stringify(p.linhas));
    assert.equal(motivos(p.linhas[0]).filter((m) => /zeros? do começo/.test(m)).length, 2);
    await saoIguais('fornecedor', daTela.id, p.linhas[0].registro_id, 'numero_cadastro', 'nome', 'cpf');
    assert.equal((await prisma().fornecedor.findUnique({ where: { id: p.linhas[0].registro_id } })).cpf, '01234567890');

    await enviar('maquinas', 'Máquina;Tipo\nx;y'); // O catálogo de tipos nasce no primeiro uso.
    const tipo = await prisma().tipoPatrimonial.findFirst({ where: { cliente_id: A.c, codigo: 'CAMINHAO' } }) ?? await prisma().tipoPatrimonial.findFirst({ where: { cliente_id: A.c, nome: 'Caminhão' } });
    const maquina = await nova('/bens-patrimoniais', { ...daFazenda(), nome: `Cargo ${q}`, natureza: 'VEICULO', tipo_id: tipo.id, codigo_frota: 'F-01', propriedade: 'PROPRIO', proprietario_parceiro_id: null, marca: 'Ford', modelo: 'Cargo', ano_fabricacao: 2019, ano_modelo: 2020, chassi: null, placa: 'ABC1234', placa_uf: 'MT', renavam: '01234567890', potencia_cv: '280', custo_uso_unitario: '12.5', observacoes: null, medidor: { tipo: 'ODOMETRO', leitura_inicial: '1234.5', data_leitura: '2026-02-13' }, tanques: [], aquisicao: { data_aquisicao: '2020-01-13', valor_aquisicao: '150000' }, depreciacao: { depreciavel: false } });
    const m = await importar('maquinas', ['Máquina;Tipo;Frota;Marca;Modelo;Ano;Ano modelo;Placa;UF da placa;Renavam;Potência;Custo por km;Tipo de medidor;KM;Data da leitura;Data de compra;Valor de compra', `Cargo 2 ${q};caminhao;f-02;Ford;Cargo;2019;2020;abc-1235;mt;01234567890;280;12,5;KM;1.234,5;13/02/2026;13/01/2020;R$ 150.000,00`]);
    await saoIguais('bemPatrimonial', maquina.id, m.linhas[0].registro_id, 'numero', 'nome', 'codigo_frota', 'placa');
  });

  test('estoque inicial: a mesma entrada, o mesmo lote e o mesmo saldo', async () => {
    const galpao = await nova('/locais-estoque', { nome: nome('GALPÃO') });
    const [a, b] = await Promise.all(['VACINA', 'VERMÍFUGO'].map((n) => nova('/produtos', { ...daFazenda(), nome_produto: nome(n), unidade_medida: 'KG', controla_lote: true, controla_validade: true })));
    const g = await importar('estoque_inicial', ['Produto;Depósito;Qtd;Un;Custo;Lote;Validade;Data', `${b.nome_produto.toLowerCase().replace('í', 'i')};${galpao.nome.toLowerCase()};1.234,5;quilos;R$ 2,50;L-1;31/01/2027;20/12/2026`]);
    const motivo = await prisma().motivoEntradaEstoque.findFirst({ where: { cliente_id: A.c, natureza: 'SALDO_IMPLANTACAO' } });
    const daTela = await nova('/estoque/entradas', { ...daFazenda(), operation_id: op(), motivo_id: motivo.id, data_entrada: '2026-12-20', observacao: 'Estoque inicial, importado de planilha', itens: [{ produto_id: a.id, local_estoque_id: galpao.id, unidade: 'KG', quantidade: '1234.5', custo_unitario: '2.5', lote_fabricante: 'L-1', data_validade: '2027-01-31' }] });
    const ver = async (id, produto) => {
      const { itens, ...entrada } = await prisma().entradaEstoque.findUnique({ where: { id }, include: { itens: true } });
      const lote = await prisma().estoqueLoteNota.findFirst({ where: { cliente_id: A.c, produto_id: produto } });
      return [semOQueMuda(entrada, 'numero', 'confirmada_em'), itens.map((i) => semOQueMuda(i, 'entrada_id', 'produto_id', 'estoque_lote_nota_id', 'movimentacao_estoque_id')), semOQueMuda(lote, 'produto_id', 'produto_nome', 'movimentacao_entrada_id'), Number((await prisma().produto.findUnique({ where: { id: produto } })).estoque_atual)];
    };
    assert.deepEqual(await ver(g.linhas[0].registro_id, b.id), await ver(daTela.id, a.id));
  });

  test('registro de módulo criado: valores iniciais, conta, fuso da fazenda e situação', async () => {
    const m = await paraTodos({ formato: 1, tipo: 'modulo', nome: 'Talhão', nome_plural: 'Talhões', categoria: 'operacao', icone: 'patrimonio', titulo: ['c_nome'], grupos_acesso: [], campos: [
      { id: 'c_num', tipo: 'numero_automatico', rotulo: 'Número' }, { id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome', obrigatorio: true }, { id: 'c_area', tipo: 'decimal', rotulo: 'Área', casas: 2 }, { id: 'c_valor', tipo: 'monetario', rotulo: 'Valor' }, { id: 'c_pct', tipo: 'percentual', rotulo: 'Umidade' },
      { id: 'c_taxa', tipo: 'decimal', rotulo: 'Taxa', padrao: '3' }, { id: 'c_irrigado', tipo: 'sim_nao', rotulo: 'Irrigado', padrao: false }, { id: 'c_plantio', tipo: 'data', rotulo: 'Plantio' }, { id: 'c_visita', tipo: 'data_hora', rotulo: 'Visita' }, { id: 'c_hora', tipo: 'hora', rotulo: 'Hora' },
      { id: 'c_solo', tipo: 'lista', rotulo: 'Solo', opcoes: [{ id: 'o_a', rotulo: 'Argiloso' }, { id: 'o_b', rotulo: 'Arenoso' }] }, { id: 'c_dobro', tipo: 'formula', rotulo: 'Total', formula: { op: 'multiplicar', args: [{ campo: 'c_area' }, { campo: 'c_taxa' }] } },
    ] });
    const id = randomUUID();
    await nova('/studio/registros', { operation_id: op(), modulo_id: m.id, versao_definicao: 1, ...daFazenda(), ambiente: 'real', registro_id: id, acao: 'criar', valores: { c_nome: 'Norte', c_area: '1234.5', c_valor: '1500.5', c_pct: '12.5', c_taxa: '3', c_irrigado: false, c_plantio: '2026-10-25', c_visita: '2026-10-25T11:30:00.000Z', c_hora: '08:30', c_solo: 'o_a' } });
    const g = await importar(`m_${m.id}`, ['Nome;Área;Valor;Umidade;Plantio;Visita;Hora;Solo', 'Sul;1.234,50;R$ 1.500,50;12,5%;25/10/2026;25/10/2026 08:30;8h30;argiloso']);
    const [x, y] = await Promise.all([id, g.linhas[0].registro_id].map((r) => prisma().registroStudio.findUnique({ where: { cliente_id_id: { cliente_id: A.c, id: r } } })));
    const proprios = ['numero', 'titulo', 'busca', 'criado_em', 'alterado_em', 'valores'];
    assert.deepEqual([semOQueMuda(y, ...proprios), { ...y.valores, c_nome: '' }], [semOQueMuda(x, ...proprios), { ...x.valores, c_nome: '' }]);
  });
});

describe('a planilha como a fazenda faz', () => {
  test('título, brancos, cabeçalho em duas linhas com mescla, coluna repetida, coluna vazia e total', async () => {
    const [a, b] = [nome('SAL'), nome('UREIA')];
    const g = await importar('produtos', montarXlsx([
      { nome: 'Leia-me', linhas: [['Preencha a outra aba']] },
      { nome: 'Produtos', extra: '<mergeCells count="6"><mergeCell ref="A4:A5"/><mergeCell ref="C4:C5"/><mergeCell ref="D4:E4"/><mergeCell ref="F4:F5"/><mergeCell ref="G4:G5"/><mergeCell ref="F6:F7"/></mergeCells>', linhas: [
        ['Fazenda Teste — lista de produtos'], [], [],
        ['Produto', null, 'Un', 'Estoque', null, 'Categoria', 'Produto'],
        [null, null, null, 'Mínimo', 'Máximo'],
        [a, null, 'kg', '1.234,56', 9, 'Nutrição', 'apelido'],
        [b, null, 'KG', 10.5, 9],
        ['Total', null, null, { v: '1245.06', f: 'SOMA(D6:D7)' }, 18],
      ] },
    ]));
    assert.deepEqual(g.linhas.map((l) => [l.numero, l.situacao]), [[6, 'GRAVADA'], [7, 'GRAVADA'], [8, 'PULADA']], JSON.stringify(g.linhas));
    const de = async (n) => (({ estoque_minimo: m, categoria }) => [Number(m), categoria])(await prisma().produto.findFirst({ where: { cliente_id: A.c, nome_produto: n } }));
    assert.deepEqual([await de(a), await de(b)], [[1234.56, 'NUTRIÇÃO'], [10.5, 'NUTRIÇÃO']]);
    // Onde o nome basta, a segunda linha do cabeçalho viraria um depósito chamado "Depósito", com a capacidade "Capacidade".
    const d = await conferir('depositos', montarXlsx([{ nome: 'D', extra: '<mergeCells count="3"><mergeCell ref="A1:A2"/><mergeCell ref="B1:B2"/><mergeCell ref="D1:E1"/></mergeCells>', linhas: [['Depósito', 'Capacidade', 'Observação', 'Saldo'], [null, null, null, 'Entrada', 'Saída'], [nome('SILO'), '20 t', 'x', 1, 2]] }]));
    assert.deepEqual(d.linhas.map((l) => [l.situacao, l.motivos[0]?.codigo ?? null]), [['PULADA', 'CABECALHO_REPETIDO'], ['PRONTA', null]]);
    assert.equal((await conferir('depositos', ['Depósito;Capacidade', 'Depósito;Grande'])).linhas[0].situacao, 'PRONTA', 'o depósito que se chama Depósito entra');
  });

  test('CSV do Excel brasileiro na codificação antiga', async () => {
    const n = nome('RAÇÃO');
    const g = await importar('produtos', Buffer.from(`sep=;\r\nProduto;Un;Mínimo;Descrição\r\n${n.toLowerCase()};KG;1.234,56;"para ""bezerro""; à vontade"\r\n${n} 2;KG;0,5;\r\n`, 'latin1'));
    assert.deepEqual(g.linhas.map((l) => l.situacao), ['GRAVADA', 'GRAVADA'], JSON.stringify(g.linhas));
    const p = await prisma().produto.findUnique({ where: { id: g.linhas[0].registro_id } });
    assert.deepEqual([p.nome_produto, Number(p.estoque_minimo), p.descricao], [n, 1234.56, 'PARA "BEZERRO"; À VONTADE']);
  });

  test('o total com outras palavras e o rodapé não viram setor nem depósito, onde o nome basta', async () => {
    const q = nome('');
    for (const [pe, fora] of [['Total (ha);1500', true], ['TOTAL HA:;1500', true], ['Área total;1.500,00', true], ['Total geral da fazenda;1500', true], ['Total de setores: 2;', true], ['Atualizado em 20/12/2026;', true], ['Elaborado por João;', true], ['Responsável: João;', true], ['Total Flex;10', false], ['Data Venia;10', false]]) {
      const r = await conferir('setores', ['Setor;Área;UF', `Sede ${q};1000;MT`, `Retiro ${q};500;MT`, `${pe};`]);
      assert.equal(r.linhas[2].situacao, fora ? 'PULADA' : 'PRONTA', `${pe}: ${JSON.stringify(r.linhas[2])}`);
      assert.equal(r.importacao.simulacao.avisos.some((a) => /linha 4 parece o total ou o rodapé/.test(a)), fora, pe);
      certo(await chamar(A.admin, 'POST', `${base}/${r.id}/cancelar`, daFazenda()));
    }
  });
});

describe('repetir a planilha', () => {
  test('mudar com o mesmo valor não grava nada, conta como igual, e a primeira planilha ainda se desfaz', async () => {
    const q = nome('');
    for (const [destino, tabela, texto] of [
      ['produtos', 'produto', ['Produto;Unidade;Categoria;Mínimo;Obs;Controla lote', `Sal ${q};KG;nutrição;1,5;fica;Sim`]],
      ['setores', 'setor', ['Setor;Área;Cidade;Ativo', `Sede ${q};10,5;Sinop;Sim`]],
      ['depositos', 'localEstoque', ['Depósito;Capacidade', `Silo ${q};20 t`]],
      ['parceiros', 'fornecedor', ['Nome;CPF;Papel;Nascimento;Telefone;UF;Vínculo;Função;Diária', `Ana ${q};111.444.777-35;Funcionário;25/04/1980;(66) 99999-1234;mt;Diarista;Vaqueira;100,00`]],
      ['maquinas', 'bemPatrimonial', ['Máquina;Tipo;Placa;Ano;Potência', `Truck ${q};caminhão;abc-1d23;2019;280`]],
    ]) {
      const primeira = await importar(destino, texto);
      const id = primeira.linhas[0].registro_id;
      const antes = await prisma()[tabela].findUnique({ where: { id } });
      const { importacao: { relatorio } } = await gravar(await conferir(destino, texto, { atualizar: true }));
      assert.deepEqual([relatorio.gravadas, relatorio.atualizadas, relatorio.iguais], [1, 1, 1], destino);
      assert.deepEqual(await prisma()[tabela].findUnique({ where: { id } }), antes, destino);
      assert.deepEqual((await trilhas(id)).map((t) => t.acao), ['create'], destino);
      const d = certo(await chamar(A.admin, 'POST', `${base}/${primeira.importacao.id}/desfazer`, { ...daFazenda(), confirmo: true }));
      assert.deepEqual([d.desfeitas, d.ficaram], [1, 0], `${destino}: ${JSON.stringify(motivos((await linhasDe(primeira.importacao.id))[0]))}`);
    }
  });

  test('de uma linha em parte igual, só vai o que muda', async () => {
    const n = nome('SAL');
    const { linhas: [{ registro_id: id }] } = await importar('produtos', ['Produto;Unidade;Mínimo;Obs', `${n};KG;5;fica`]);
    const { importacao: { relatorio } } = await gravar(await conferir('produtos', ['Produto;Unidade;Mínimo;Obs', `${n};KG;7;`], { atualizar: true }));
    assert.equal(relatorio.iguais, 0);
    const p = await prisma().produto.findUnique({ where: { id } });
    assert.deepEqual([Number(p.estoque_minimo), p.observacoes], [7, 'FICA'], 'a célula vazia não apaga');
  });

  test('o servidor caiu depois de mudar e antes de marcar: repetir reconhece a linha, e não diz que foi outra pessoa', async () => {
    const q = nome('');
    for (const [destino, nasce, muda] of [
      ['produtos', ['Produto;Unidade', `Sal ${q};KG`], ['Produto;Mínimo', `Sal ${q};2,5`]],
      ['parceiros', ['Nome;CPF;Papel', `Bia ${q};390.533.447-05;Cliente`], ['Nome;CPF;Papel;Nascimento;UF', `Bia ${q};390.533.447-05;Fornecedor;25/04/1980;mt`]],
      ['maquinas', ['Máquina;Tipo', `Toco ${q};caminhão`], ['Máquina;Placa;Potência', `Toco ${q};xyz-1d23;280`]],
    ]) {
      const { linhas: [{ registro_id: id }] } = await importar(destino, nasce);
      const g = await comQueda(await conferir(destino, muda, { atualizar: true }));
      assert.deepEqual([g.gravadas, g.recusadas], [1, 0], JSON.stringify(g.linhas));
      assert.deepEqual((await trilhas(id)).map((t) => t.acao), ['create', 'update'], destino);
    }
  });

  test('duas pessoas mudam o mesmo setor: a segunda planilha é recusada, com o motivo', async () => {
    const n = nome('DISPUTA');
    const { id } = await nova('/setores', { ...daFazenda(), nome: n, tipo: 'Próprio', cidade: 'SINOP' });
    const [um, dois] = [await conferir('setores', ['Setor;Cidade', `${n};Sorriso`], { atualizar: true }), await conferir('setores', ['Setor;Cidade', `${n};Lucas`], { atualizar: true })];
    assert.equal((await gravar(um)).gravadas, 1);
    const g = await gravar(dois);
    assert.deepEqual([g.gravadas, g.recusadas], [0, 1]);
    assert.match(g.linhas[0].motivos[0].mensagem, /alguém mudou este cadastro depois da conferência/);
    assert.equal((await prisma().setor.findUnique({ where: { id } })).cidade, 'SORRISO');
  });

  test('o mesmo nome com outra grafia ou inativo é repetição; o que foi para a Lixeira não segura', async () => {
    const n = nome('RAÇÃO');
    const { id } = await nova('/produtos', { ...daFazenda(), nome_produto: n, unidade_medida: 'KG' });
    const r = await conferir('produtos', ['Produto;Unidade', `${n.toLowerCase()};KG`, `${n.replace('ÇÃ', 'CA')};KG`, `${n} 2;KG`, `${n}  2;KG`]);
    assert.deepEqual(r.linhas.map((l) => [l.situacao, l.motivos[0]?.codigo ?? null]), [['DUPLICADA', 'JA_CADASTRADA'], ['DUPLICADA', 'JA_CADASTRADA'], ['PRONTA', null], ['DUPLICADA', 'REPETIDA_NO_ARQUIVO']]);
    certo(await chamar(A.admin, 'PATCH', `/produtos/${id}`, { ...daFazenda(), ativo: false }));
    assert.equal((await conferir('produtos', ['Produto;Unidade', `${n};KG`])).linhas[0].situacao, 'DUPLICADA');
    assert.equal((await app.inject({ method: 'DELETE', url: `/produtos/${id}`, headers: { authorization: `Bearer ${A.admin}` } })).statusCode, 204);
    assert.equal((await importar('produtos', ['Produto;Unidade', `${n};KG`])).gravadas, 1);
  });
});

// Por último: o campo criado obrigatório passa a valer para todo produto.
describe('campos criados num cadastro', () => {
  test('nascem iguais aos da tela; iguais não gravam; e a queda antes de marcar a linha não vira recusa', async () => {
    await paraTodos(camposDoProduto());
    const forn = await nova('/parceiros', { ...daFazenda(), tipo_pessoa: 'Física', nome: nome('FORN'), papeis: ['fornecedor'] });
    const n = nome('PLAN');
    const daTela = await nova('/produtos', { ...daFazenda(), nome_produto: nome('TELA'), unidade_medida: 'KG', extras: { c_registro: 'MA-1', c_fornecedor: { id: forn.id, rotulo: forn.nome }, c_perigo: true, c_cuidado: 'luvas', c_dose: '2.5', c_custo: '10' }, extras_versao: 1 });
    const planilha = (registro, dose) => ['Produto;Unidade;Registro no ministério;Fornecedor principal;É perigoso;Cuidado no uso;Dose por hectare;Custo negociado', `${n};KG;${registro};${forn.nome.toLowerCase()};S;luvas;${dose};R$ 10,00`];
    const { linhas: [{ registro_id: id }] } = await importar('produtos', planilha('MA-1', '2,5'));
    const extrasDe = async (x) => (await prisma().produto.findUnique({ where: { id: x }, select: { extras: true } })).extras;
    assert.deepEqual(await extrasDe(id), await extrasDe(daTela.id));
    assert.equal((await gravar(await conferir('produtos', planilha('MA-1', '2,50'), { atualizar: true }))).importacao.relatorio.iguais, 1);
    assert.deepEqual((await trilhas(id)).map((t) => t.acao), ['create']);

    const g = await comQueda(await conferir('produtos', planilha('MA-2', '3'), { atualizar: true }));
    assert.deepEqual([g.gravadas, g.recusadas], [1, 0], JSON.stringify(g.linhas));
    assert.deepEqual((await trilhas(id)).map((t) => t.acao), ['create', 'update']);
  });
});

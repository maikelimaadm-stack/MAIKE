/**
 * D-PROD-796 — importar planilha para o que foi criado no MAK Studio, pelas rotas reais e contra PostgreSQL: um módulo criado,
 * os campos a mais de um cadastro do sistema, a permissão de quem importa e a versão nova publicada no meio do caminho.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { camposDoProduto, checklist, saidaDeMadeira } from '../../tests/apoio/definicoesDeTeste.js';
import { criarApp, encerrar, limparBanco } from './helpers.mjs';
import { CHAVE, cenarioDoStudio, certo, linha, op, prisma, recusou } from './makStudioApoio.mjs';
import { montarXlsx } from './planilhasDeTeste.mjs';

let app; let A; let B; let chamar; let criar; let publicar; let madeira; let maquina;
const base = '/plataforma/importacoes';

const paraTodos = async (t, documento) => {
  let d = await criar(t.admin, { documento });
  d = certo(await publicar(t.admin, d)).definicao;
  return certo(await publicar(t.admin, d, 'todos')).definicao;
};
/** Muda o documento e publica de novo. */
const versaoNova = async (t, d, mudar) => {
  const { definicao } = certo(await chamar(t.admin, 'GET', `/studio/definicoes/${d.id}`));
  const documento = structuredClone(definicao.rascunho ?? definicao.documento);
  mudar(documento);
  const r = certo(await chamar(t.admin, 'PUT', `/studio/definicoes/${d.id}/rascunho`, { operation_id: op(), versao: definicao.versao, documento })).definicao;
  return certo(await publicar(t.admin, certo(await publicar(t.admin, r)).definicao, 'todos')).definicao;
};
const semLigacoes = () => { const d = saidaDeMadeira(); delete d.integracoes; return d; };
const destinosDe = async (t, token = t.admin) => certo(await chamar(token, 'GET', `${base}/destinos?empresa_id=${t.empresa.id}`)).destinos;
const doModulo = (d) => `m_${d.id}`;
const enviar = (t, destino, conteudo, { token = t.admin, nome = 'lista.csv' } = {}) => chamar(token, 'POST', base, { empresa_id: t.empresa.id, operation_id: op(), destino, nome, conteudo: Buffer.from(conteudo).toString('base64') });
const aceitar = (s, o = {}) => ({ aba: s.aba, cabecalho: s.cabecalho, colunas: s.colunas.filter((c) => c.sugestao.campo).map((c) => ({ coluna: c.coluna, campo: c.sugestao.campo })), ...o });
const simular = async (t, id, token = t.admin) => certo(await chamar(token, 'POST', `${base}/${id}/simular`, { empresa_id: t.empresa.id })).importacao;
const ateSimular = async (t, destino, conteudo, { token = t.admin, nome, ...mapa } = {}) => {
  const r = await enviar(t, destino, conteudo, { token, nome });
  assert.equal(r.status, 201, JSON.stringify(r.corpo));
  const { importacao, sugestao } = r.corpo;
  const c = certo(await chamar(token, 'PUT', `${base}/${importacao.id}/correspondencia`, { empresa_id: t.empresa.id, ...aceitar(sugestao, mapa) }));
  assert.ok(c.ok, JSON.stringify(c.problemas));
  return { id: importacao.id, sugestao, importacao: await simular(t, importacao.id, token) };
};
const gravar = (t, id, i, { token = t.admin, limite } = {}) => chamar(token, 'POST', `${base}/${id}/gravar`, { empresa_id: t.empresa.id, simulacao: i.simulacao.digest, confirmo: true, ...(limite ? { limite } : {}) });
const linhas = async (t, id) => certo(await chamar(t.admin, 'GET', `${base}/${id}/linhas?empresa_id=${t.empresa.id}`)).linhas;
const resumo = (l) => l.map((x) => [x.numero, x.situacao, x.motivos[0]?.mensagem ?? null]);
const registros = (d) => prisma().registroStudio.findMany({ where: { definicao_id: d.id }, orderBy: { numero: 'asc' } });

before(async () => {
  process.env[CHAVE] = '*';
  app = await criarApp();
  await app.ready();
  await limparBanco();
  const cena = cenarioDoStudio(app);
  ({ chamar, criar, publicar } = cena);
  A = await cena.montar();
  B = await cena.montar();
  const familia = await prisma().familiaPatrimonial.create({ data: { cliente_id: A.c, codigo: 'VEIC', nome: 'Veículos', natureza: 'VEICULO' } });
  const tipo = await prisma().tipoPatrimonial.create({ data: { cliente_id: A.c, familia_id: familia.id, codigo: 'CAMINHAO', nome: 'Caminhão' } });
  maquina = await prisma().bemPatrimonial.create({ data: { cliente_id: A.c, empresa_id: A.empresa.id, numero: '900', nome: 'Caminhão 12', natureza: 'VEICULO', familia_id: familia.id, tipo_id: tipo.id, codigo_frota: 'F-12', placa: 'ABC1D23', medidor_tipo: 'HORIMETRO', medidor_unidade: 'h', medidor_leitura_inicial: '0', medidor_leitura_atual: '10', medidor_data_leitura: new Date('2026-12-01T00:00:00Z'), medidor_origem: 'CADASTRO_INICIAL' } });
  madeira = await paraTodos(A, semLigacoes());
});
beforeEach(async () => { process.env[CHAVE] = '*'; await prisma().importacaoLinha.deleteMany(); await prisma().importacao.deleteMany(); await prisma().modeloDeImportacao.deleteMany(); });
after(async () => {
  delete process.env[CHAVE];
  await limparBanco();
  await app.close();
  await encerrar();
});

describe('um módulo criado', () => {
  const PLANILHA = [
    'Data;Motorista;Veículo;Espécie;Qual espécie;Quantidade (m³);Valor unitário;Destino;Placa;Fotografia',
    '20/12/2026;João Ávila;f-12;Teca;;10,5;R$ 100,00;Serraria Norte;XYZ;foto.jpg',
    '21/12/2026;Ana;Caminhão 12;Outra;Cedro;2;90,5;;;',
    '21/12/2026;Ana;;Outra;;2;90;;;',
    '21/12/2026;Ana;Trator que não existe;Teca;;2;90;;;',
    '20/12/2026;João Ávila;ABC1D23;teca;;10,500;100;Serraria Norte;;',
    ';;;Teca;;0;90;;;',
  ].join('\n');

  test('aparece entre os destinos com os campos que a pessoa preenche; o calculado, a foto e a cópia ficam fora', async () => {
    const d = (await destinosDe(A)).find((x) => x.id === doModulo(madeira));
    assert.deepEqual([d.nome, d.criado, d.impede, d.depois], ['Saídas de madeira', true, undefined, 'os registros entram abertos, para alguém confirmar']);
    assert.deepEqual(d.campos.map((c) => [c.id, c.tipo, c.obrigatorio]), [
      ['c_data', 'data', true], ['c_motorista', 'texto', true], ['c_veiculo', 'opcao', false], ['c_especie', 'opcao', true], ['c_qual', 'texto', false],
      ['c_quantidade', 'decimal', true], ['c_preco', 'dinheiro', true], ['c_destino', 'texto', false], ['c_obs', 'texto', false],
    ]);
    assert.ok(d.campos.every((c) => c.criado));
  });

  test('do arquivo ao registro: escolhas pelo nome, máquina pela frota, conferência do Studio linha a linha', async () => {
    const { id, sugestao, importacao: i } = await ateSimular(A, doModulo(madeira), PLANILHA);
    assert.deepEqual(sugestao.colunas.slice(8).map((c) => [c.sugestao.campo, c.sugestao.motivo]), [[null, 'vem sozinho do cadastro escolhido'], [null, 'foto se põe na tela, depois de importar']]);
    assert.deepEqual(sugestao.destino.campos.find((c) => c.id === 'c_especie').opcoes, ['Teca', 'Eucalipto', 'Outra']);
    assert.deepEqual(resumo(await linhas(A, id)), [
      [2, 'PRONTA', null], [3, 'PRONTA', null], [4, 'ERRO', 'Qual espécie: é obrigatório'], [5, 'ERRO', 'Veículo: não está no cadastro'],
      [6, 'DUPLICADA', 'mesmos dados da linha 2'], [7, 'ERRO', 'Data: é obrigatório e está vazio'],
    ]);
    assert.deepEqual(i.simulacao.ensaio, { ensaiadas: 2, recusadas: 0 });
    assert.equal((await registros(madeira)).length, 0, 'conferir não lança nada');

    const g = certo(await gravar(A, id, i));
    assert.deepEqual([g.gravadas, g.recusadas, g.terminou], [2, 0, true]);
    const [um, dois] = await registros(madeira);
    assert.deepEqual([um.situacao, um.ambiente, um.empresa_id, um.criado_por], ['aberto', 'real', A.empresa.id, A.usuario.id]);
    assert.deepEqual([um.valores.c_data, um.valores.c_veiculo, um.valores.c_placa, um.valores.c_especie, um.valores.c_quantidade, um.valores.c_total], ['2026-12-20', { id: maquina.id, rotulo: 'Caminhão 12' }, 'ABC1D23', 'o_teca', '10.5', '1050']);
    assert.equal(dois.valores.c_qual, 'Cedro');
    assert.deepEqual((await linhas(A, id)).slice(0, 2).map((l) => l.registro_id), [um.id, dois.id]);
    // De novo o mesmo arquivo: as mesmas cargas não entram duas vezes sem a pessoa mandar.
    const outra = await ateSimular(A, doModulo(madeira), PLANILHA);
    assert.deepEqual((await linhas(A, outra.id)).slice(0, 2).map((l) => [l.situacao, l.motivos[0].mensagem]), [['DUPLICADA', `mesmos dados de um cadastro que já existe (nº ${um.numero})`], ['DUPLICADA', `mesmos dados de um cadastro que já existe (nº ${dois.numero})`]]);
    assert.ok(outra.importacao.avisos.some((a) => /já foi importado/.test(a)));
  });

  test('desfazer tira os registros que ela criou, menos o que alguém já mexeu; sem poder excluir no módulo, não desfaz (D-PROD-859)', async () => {
    const m = await paraTodos(A, { formato: 1, tipo: 'modulo', nome: 'Raio', titulo: ['c_lugar'], campos: [{ id: 'c_dia', tipo: 'data', rotulo: 'Dia', obrigatorio: true }, { id: 'c_lugar', tipo: 'texto_curto', rotulo: 'Lugar' }] });
    const { id, importacao: i } = await ateSimular(A, doModulo(m), 'Dia;Lugar\n20/12/2026;Sede\n21/12/2026;Retiro\n22/12/2026;Curral');
    const g = certo(await gravar(A, id, i));
    assert.deepEqual(g.importacao.desfazer, { jeito: 'exclui', quantas: 3 });
    const [um] = await registros(m);
    await prisma().registroStudio.updateMany({ where: { id: um.id }, data: { versao: { increment: 1 } } });
    const r = certo(await chamar(A.admin, 'POST', `${base}/${id}/desfazer`, { empresa_id: A.empresa.id, confirmo: true }));
    assert.deepEqual([r.desfeitas, r.ficaram, r.terminou], [2, 1, true], JSON.stringify(await linhas(A, id)));
    assert.deepEqual((await registros(m)).map((x) => x.excluido_em !== null), [false, true, true]);
    // O registro citado por outro módulo não sai.
    const lugares = await ateSimular(A, doModulo(m), 'Dia;Lugar\n23/12/2026;Aguada');
    certo(await gravar(A, lugares.id, lugares.importacao));
    const aguada = (await registros(m)).at(-1);
    await prisma().registroStudio.update({ where: { id: um.id }, data: { valores: { ...um.valores, c_onde: [{ id: aguada.id, rotulo: 'Aguada' }] } } });
    const preso = certo(await chamar(A.admin, 'POST', `${base}/${lugares.id}/desfazer`, { empresa_id: A.empresa.id, confirmo: true }));
    assert.deepEqual([preso.desfeitas, preso.ficaram], [0, 1]);
    // Repetir não procura de novo o que já saiu.
    const outra = certo(await chamar(A.admin, 'POST', `${base}/${id}/desfazer`, { empresa_id: A.empresa.id, confirmo: true }));
    assert.deepEqual([outra.desfeitas, outra.ficaram], [0, 1]);
  });

  test('publicar de novo sem mexer nesses campos não derruba a conferência; tirar um deles manda conferir outra vez', async () => {
    const m = await paraTodos(A, { formato: 1, tipo: 'modulo', nome: 'Chuva', titulo: ['c_lugar'], campos: [{ id: 'c_dia', tipo: 'data', rotulo: 'Dia', obrigatorio: true }, { id: 'c_lugar', tipo: 'texto_curto', rotulo: 'Lugar' }, { id: 'c_mm', tipo: 'decimal', rotulo: 'Milímetros', obrigatorio: true }] });
    const texto = 'Dia;Lugar;Milímetros\n20/12/2026;Sede;12,5\n21/12/2026;Retiro;3\n22/12/2026;Sede;8';
    const um = await ateSimular(A, doModulo(m), texto);
    const dois = await versaoNova(A, m, (d) => { d.campos.push({ id: 'c_nota', tipo: 'texto_curto', rotulo: 'Nota' }); });
    const g = certo(await gravar(A, um.id, um.importacao, { limite: 1 }));
    assert.deepEqual([g.gravadas, g.terminou], [1, false]);
    assert.equal((await registros(m))[0].versao_criacao, 1, 'vale na versão em que foi conferida');
    await versaoNova(A, dois, (d) => { d.campos.find((c) => c.id === 'c_lugar').aposentado = true; d.titulo = ['c_dia']; });
    const resto = certo(await gravar(A, um.id, um.importacao));
    assert.deepEqual([resto.gravadas, resto.recusadas, resto.terminou], [0, 2, true]);
    assert.match((await linhas(A, um.id))[1].motivos[0].mensagem, /mudou depois da conferência/);
  });

  test('lista sem data: o mesmo nome é repetição; data com hora entra no fuso da fazenda; outro módulo se acha pelo nome', async () => {
    const talhao = await paraTodos(A, { formato: 1, tipo: 'modulo', nome: 'Talhão', nome_plural: 'Talhões', titulo: ['c_nome'], campos: [{ id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome', obrigatorio: true }, { id: 'c_ha', tipo: 'area', rotulo: 'Hectares' }] });
    const t = await ateSimular(A, doModulo(talhao), 'Nome;Hectares\nT1;10\nT2;20\nt1;12');
    assert.deepEqual(resumo(await linhas(A, t.id)), [[2, 'PRONTA', null], [3, 'PRONTA', null], [4, 'DUPLICADA', 'mesmo nome da linha 2']]);
    certo(await gravar(A, t.id, t.importacao));
    await prisma().empresa.updateMany({ where: { id: A.empresa.id }, data: { fuso_horario: 'America/Cuiaba' } });
    const visita = await paraTodos(A, { formato: 1, tipo: 'modulo', nome: 'Visita', titulo: ['c_quando'], campos: [
      { id: 'c_quando', tipo: 'data_hora', rotulo: 'Quando', obrigatorio: true }, { id: 'c_saida', tipo: 'hora', rotulo: 'Saída' },
      { id: 'c_onde', tipo: 'vinculo', alvo: `modulo:${talhao.id}`, rotulo: 'Talhão', multiplo: true }, { id: 'c_quem', tipo: 'vinculo', alvo: 'usuario', rotulo: 'Quem foi' },
      { id: 'c_tipos', tipo: 'lista_multipla', rotulo: 'Tipos', opcoes: [{ id: 'o_solo', rotulo: 'Solo' }, { id: 'o_praga', rotulo: 'Praga' }, { id: 'o_velha', rotulo: 'Antiga', inativa: true }] },
    ] });
    const arquivo = montarXlsx([{ nome: 'Visitas', linhas: [['Quando', 'Saída', 'Talhão', 'Quem foi', 'Tipos'], ['20/12/2026 08:30', '10h15', 'T1, t2', A.usuario.nome, 'praga e solo'], ['21/12/2026 14:00', '26:00', 'T1', null, 'Antiga']] }]);
    const v = await ateSimular(A, doModulo(visita), arquivo, { nome: 'v.xlsx' });
    assert.deepEqual((await linhas(A, v.id)).map((l) => [l.situacao, l.motivos.map((m) => m.mensagem)]), [['PRONTA', []], ['ERRO', ['Saída: não é uma hora; escreva como 08:30', 'Tipos: não está no cadastro']]]);
    certo(await gravar(A, v.id, v.importacao));
    const [r] = await registros(visita);
    assert.deepEqual([r.valores.c_quando, r.valores.c_saida, r.valores.c_onde.map((x) => x.rotulo), r.valores.c_quem.id, r.valores.c_tipos], ['2026-12-20T12:30:00.000Z', '10:15', ['T1', 'T2'], A.usuario.id, ['o_solo', 'o_praga']]);
  });

  test('o que é obrigatório e só se preenche na tela impede a planilha, com o motivo', async () => {
    const m = await paraTodos(A, checklist());
    const d = (await destinosDe(A)).find((x) => x.id === doModulo(m));
    assert.equal(d.impede, '"Verificações" é obrigatório e só se preenche na tela; deixe de ser obrigatório para importar');
    recusou(await enviar(A, doModulo(m), 'Máquina;Horímetro\nCaminhão 12;10'), 400, 'destino_impedido');
  });

  test('só importa quem pode lançar e importar naquele módulo; campo restrito não aparece; outro cliente não o acha', async () => {
    const so = await A.pessoa([linha(`studio:${madeira.id}`, ['visualizar', 'novo'])]);
    assert.ok(!(await destinosDe(A, so.token)).some((x) => x.id === doModulo(madeira)));
    recusou(await enviar(A, doModulo(madeira), 'Data;Motorista\n1;2', { token: so.token }), 400, 'destino_desconhecido');
    const pode = await A.pessoa([linha(`studio:${madeira.id}`, ['visualizar', 'novo', 'importar'])]);
    const d = (await destinosDe(A, pode.token)).find((x) => x.id === doModulo(madeira));
    assert.ok(d && !d.campos.some((c) => c.id === 'c_preco'));
    assert.ok(!(await destinosDe(B)).some((x) => x.id === doModulo(madeira)));
    recusou(await enviar(B, doModulo(madeira), 'Data;Motorista\n1;2'), 400, 'destino_desconhecido');
    // Quem já não pode não enxerga mais a importação que começou.
    const { corpo } = await enviar(A, doModulo(madeira), 'Data;Motorista\n1;2', { token: pode.token });
    recusou(await chamar(so.token, 'GET', `${base}/${corpo.importacao.id}?empresa_id=${A.empresa.id}`), 404, 'importacao_nao_encontrada');
    // A planilha de quem vê o preço não abre para quem não vê; a dele abre para o administrador.
    const { corpo: comPreco } = await enviar(A, doModulo(madeira), 'Data;Motorista;Preço\n20/12/2026;Zé;987');
    for (const parte of ['', '/linhas', '/sugestao']) recusou(await chamar(pode.token, 'GET', `${base}/${comPreco.importacao.id}${parte}?empresa_id=${A.empresa.id}`), 404, 'importacao_nao_encontrada');
    const historico = async (token) => certo(await chamar(token, 'GET', `${base}?empresa_id=${A.empresa.id}&destino=${doModulo(madeira)}`)).importacoes.map((x) => x.id);
    assert.deepEqual(await historico(pode.token), [corpo.importacao.id]);
    assert.ok((await historico(A.admin)).includes(corpo.importacao.id) && (await historico(A.admin)).includes(comPreco.importacao.id));
  });

  test('a data com valor inicial "hoje" separa os lançamentos, e a que falta não vira a de quem importa', async () => {
    const m = await paraTodos(A, { formato: 1, tipo: 'modulo', nome: 'Praga', titulo: ['c_praga'], campos: [
      { id: 'c_data', tipo: 'data', rotulo: 'Data', obrigatorio: true, padrao: 'hoje' }, { id: 'c_praga', tipo: 'texto_curto', rotulo: 'Praga', obrigatorio: true }, { id: 'c_visto', tipo: 'data', rotulo: 'Visto em', padrao: 'hoje' },
      { id: 'c_resp', tipo: 'vinculo', alvo: 'usuario', rotulo: 'Responsável', padrao: 'usuario_atual' },
      { id: 'c_tratou', tipo: 'sim_nao', rotulo: 'Tratou' }, { id: 'c_produto', tipo: 'texto_curto', rotulo: 'Produto usado', visivel_se: { campo: 'c_tratou', op: 'igual', valor: true } },
    ] });
    const texto = 'Data;Praga;Tratou;Produto usado\n15/12/2026;Lagarta;Não;Óleo\n16/12/2026;Lagarta;Sim;Óleo\n;Percevejo;;';
    const um = await ateSimular(A, doModulo(m), texto);
    const lidas = await linhas(A, um.id);
    assert.deepEqual(resumo(lidas), [[2, 'PRONTA', null], [3, 'PRONTA', null], [4, 'ERRO', 'Data: é obrigatório e está vazio']]);
    assert.deepEqual(lidas[0].avisos.map((a) => a.mensagem), ['Visto em: em branco na planilha, fica a data da importação', 'Produto usado: não vale para esta linha e fica de fora']);
    assert.equal(certo(await gravar(A, um.id, um.importacao)).gravadas, 2);
    const [r] = await registros(m);
    assert.deepEqual([r.valores.c_data, r.valores.c_produto, r.valores.c_resp.id], ['2026-12-15', null, A.usuario.id]);
    // A mesma planilha outra vez: nada entra em dobro, nem a linha que tinha valor fora de lugar.
    const dois = await ateSimular(A, doModulo(m), texto);
    assert.deepEqual((await linhas(A, dois.id)).map((l) => l.situacao), ['DUPLICADA', 'DUPLICADA', 'ERRO']);
    const outroDia = await ateSimular(A, doModulo(m), 'Data;Praga\n20/12/2026;Lagarta');
    assert.deepEqual((await linhas(A, outroDia.id)).map((l) => l.situacao), ['PRONTA']);
  });

  test('módulo desativado sai dos destinos', async () => {
    const m = await paraTodos(A, { formato: 1, tipo: 'modulo', nome: 'Some', titulo: ['c_x'], campos: [{ id: 'c_x', tipo: 'texto_curto', rotulo: 'X' }] });
    assert.ok((await destinosDe(A)).some((x) => x.id === doModulo(m)));
    certo(await chamar(A.admin, 'PUT', `/studio/definicoes/${m.id}/situacao`, { operation_id: op(), versao: m.versao, situacao: 'desativado' }));
    assert.ok(!(await destinosDe(A)).some((x) => x.id === doModulo(m)));
  });
});

describe('os campos criados num cadastro do sistema', () => {
  before(async () => {
    await prisma().fornecedor.create({ data: { cliente_id: A.c, empresa_id: A.empresa.id, numero_cadastro: '901', nome: 'Agro Forte', tipo_pessoa: 'Jurídica' } });
    await paraTodos(A, camposDoProduto());
  });
  const nome = () => `PRODUTO ${randomUUID().slice(0, 8)}`.toUpperCase();

  test('entram na planilha de produtos com o nome deles, e a regra de cada um vale na linha', async () => {
    const [a, b, c] = [nome(), nome(), nome()];
    const { id, sugestao, importacao: i } = await ateSimular(A, 'produtos', [
      'Produto;Unidade;Marca;Registro no ministério;Fornecedor principal;É perigoso;Cuidado no uso;Dose por hectare;Custo negociado;Gasto por hectare',
      `${a};KG;;MAPA 1;agro forte;Sim;Usar luva;1,5;R$ 20,00;9`, `${b};KG;;;;;;;;`, `${c};KG;;MAPA 3;;Sim;;;;`,
    ].join('\n'));
    assert.deepEqual(sugestao.destino.campos.filter((x) => x.criado).map((x) => x.id), ['x_c_registro', 'x_c_fornecedor', 'x_c_perigo', 'x_c_cuidado', 'x_c_dose', 'x_c_custo']);
    assert.equal(sugestao.colunas[9].sugestao.motivo, 'o sistema calcula este campo');
    assert.deepEqual(resumo(await linhas(A, id)), [[2, 'PRONTA', null], [3, 'ERRO', 'Registro no ministério: é obrigatório e está vazio'], [4, 'ERRO', 'Cuidado no uso: é obrigatório']]);
    assert.deepEqual(certo(await gravar(A, id, i)).gravadas, 1);
    const p = await prisma().produto.findFirst({ where: { cliente_id: A.c, nome_produto: a }, select: { id: true, extras: true } });
    assert.deepEqual([p.extras.c_registro, p.extras.c_fornecedor.rotulo, p.extras.c_perigo, p.extras.c_dose, p.extras.c_custo, p.extras.c_gasto], ['MAPA 1', 'Agro Forte', true, '1.5', '20', '30']);
  });

  test('sem ligar o obrigatório criado, a correspondência não passa; num cliente sem campo criado, nada muda', async () => {
    const { corpo } = await enviar(A, 'produtos', `Produto;Unidade\n${nome()};KG`);
    const r = certo(await chamar(A.admin, 'PUT', `${base}/${corpo.importacao.id}/correspondencia`, { empresa_id: A.empresa.id, ...aceitar(corpo.sugestao) }));
    assert.deepEqual([r.ok, r.problemas.map((p) => p.campo)], [false, ['x_c_registro']]);
    const ligada = certo(await chamar(A.admin, 'PUT', `${base}/${corpo.importacao.id}/correspondencia`, { empresa_id: A.empresa.id, ...aceitar(corpo.sugestao, { padroes: { x_c_registro: 'MAPA 9' } }) }));
    assert.ok(ligada.ok);
    assert.ok(!(await destinosDe(B)).find((d) => d.id === 'produtos').campos.some((c) => c.criado));
    const doB = nome();
    const b = await ateSimular(B, 'produtos', `Produto;Unidade\n${doB};KG`);
    assert.equal(certo(await gravar(B, b.id, b.importacao)).gravadas, 1);
  });

  test('o modelo guardado lembra o campo criado', async () => {
    const texto = (n) => `Produto;Unidade;Coluna 7\n${n};KG;MAPA 7`;
    const { corpo } = await enviar(A, 'produtos', texto(nome()));
    const mapa = aceitar(corpo.sugestao);
    mapa.colunas.push({ coluna: 2, campo: 'x_c_registro' });
    assert.ok(certo(await chamar(A.admin, 'PUT', `${base}/${corpo.importacao.id}/correspondencia`, { empresa_id: A.empresa.id, ...mapa })).ok);
    certo(await chamar(A.admin, 'POST', `${base}/modelos`, { empresa_id: A.empresa.id, importacao_id: corpo.importacao.id, nome: 'Do fornecedor' }));
    const outra = await enviar(A, 'produtos', texto(nome()));
    assert.deepEqual(outra.corpo.sugestao.modelo.colunas.at(-1), { coluna: 2, campo: 'x_c_registro' });
  });
});

describe('setores e depósitos', () => {
  before(async () => {
    await paraTodos(A, { formato: 1, tipo: 'extensao', alvo: 'setor', nome: 'Campos de setores', campos: [{ id: 'c_dono', tipo: 'texto_curto', rotulo: 'Dono' }] });
    await paraTodos(A, { formato: 1, tipo: 'extensao', alvo: 'local_estoque', nome: 'Campos de depósitos', campos: [{ id: 'c_chave', tipo: 'texto_curto', rotulo: 'Quem tem a chave' }] });
  });
  test('entram pelo cadastro deles, com os campos criados; o nome que já existe não repete', async () => {
    const [setor, deposito] = [`Retiro ${randomUUID().slice(0, 6)}`, `Galpão ${randomUUID().slice(0, 6)}`];
    const x = await ateSimular(A, 'setores', `Setor;UF;Hectares;Cabeças;Posse;Dono\n${setor};MT;1.250,5;300;arrendada;José\n${setor.toUpperCase()};MT;;;;\nOutro ${setor};;;;alugado;`);
    assert.deepEqual(resumo(await linhas(A, x.id)), [[2, 'PRONTA', null], [3, 'DUPLICADA', 'nome parecido com o da linha 2'], [4, 'ERRO', 'Tipo: não está no cadastro']]);
    assert.equal(certo(await gravar(A, x.id, x.importacao)).gravadas, 1);
    const s = await prisma().setor.findFirst({ where: { cliente_id: A.c, nome: setor.toUpperCase() }, select: { tipo: true, estado: true, area_total: true, capacidade_animais: true, empresa_id: true, extras: true } });
    assert.deepEqual([s.tipo, s.estado, String(s.area_total), s.capacidade_animais, s.empresa_id, s.extras], ['Arrendado', 'MT', '1250.5', 300, A.empresa.id, { c_dono: 'José' }]);

    const y = await ateSimular(A, 'depositos', `Depósito;Capacidade;Quem tem a chave;Saldo\n${deposito};20 t;Ana;5`);
    assert.equal(y.sugestao.colunas[3].sugestao.motivo, 'o saldo entra pela entrada de estoque, não pelo cadastro');
    const g = certo(await gravar(A, y.id, y.importacao));
    assert.deepEqual([g.gravadas, g.recusadas], [1, 0]);
    const d = await prisma().localEstoque.findFirst({ where: { cliente_id: A.c, nome: deposito.toUpperCase() }, select: { capacidade: true, extras: true } });
    assert.deepEqual([d.capacidade, d.extras], ['20 T', { c_chave: 'Ana' }]);
    const outra = await ateSimular(A, 'depositos', `Depósito\n${deposito}`);
    assert.equal((await linhas(A, outra.id))[0].situacao, 'DUPLICADA');
  });
});

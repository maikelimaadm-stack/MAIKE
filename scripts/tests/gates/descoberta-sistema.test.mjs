/**
 * Testes da descoberta do sistema (D-PROD-603), sobre fontes FICTÍCIAS: sem app, sem banco, sem cliente do
 * Prisma (rodam antes de `prisma:generate`). O teste com o app real está em `backend/tests/descobertaSistema.test.mjs`.
 *
 * Aceite B: rota removida, parâmetro obrigatório novo, permissão trocada, escrita registrada como leitura e dois
 * tipos de comando na mesma rota — cada um detectado, sem perder os tipos. Aceite D (parte pura): mesma entrada
 * em outra ordem dá o mesmo inventário; o verificador de dado sensível e o de isolamento reprovam casos reais.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { classificarRota, dominioDaPasta } from '../../../backend/src/descobertaSistema/classificacao.js';
import { montarInventario, recortePorDireitos } from '../../../backend/src/descobertaSistema/inventario.js';
import { compararInventarios, contratosPublicados, regressoes } from '../../../backend/src/descobertaSistema/comparacao.js';
import { procurarDadosSensiveis, procurarImportacoesIndevidas } from '../../../backend/src/descobertaSistema/verificacoes.js';
import { renderizarResumo } from '../../../backend/src/descobertaSistema/resumo.js';

const guarda = (...nomes) => ({ nomes, nomeada: true, so_administrador: nomes.includes('semTela'), funcao: null });
const rota = (metodo, url, extra = {}) => ({
  metodo,
  url,
  autenticada: true,
  ganchos_entrada: ['autenticar'],
  guardas: [],
  schema: { body: null, querystring: null, params: null, response: null },
  origem: { arquivo: 'backend/src/modules/pomar/pomarRoutes.js', simbolo: 'registrarPomarRoutes', linha: 10 },
  pasta: 'pomar',
  ...extra,
});
const corpo = (props, obrigatorios = []) => ({ type: 'object', required: obrigatorios, properties: props });

/** Um sistema fictício: um módulo "pomar" com leitura, gravação e uma rota de comando com dois tipos. */
const fontesBase = () => ({
  revisao: 'revisao-ficticia',
  rotas: [
    rota('GET', '/pomar/arvores', { guardas: [guarda('pomar.ver')] }),
    rota('POST', '/pomar/colheitas', {
      guardas: [guarda('pomar.colher')],
      schema: { body: corpo({ operation_id: { type: 'string' }, quilos: { type: 'number' } }, ['operation_id', 'quilos']), querystring: null, params: null, response: null },
    }),
    rota('POST', '/pomar/comandos/trato', {
      guardas: [guarda('pomar.tratar')],
      schema: { body: corpo({ operation_id: { type: 'string' }, tipo: { type: 'string', enum: ['Poda', 'Adubo'] } }, ['operation_id', 'tipo']), querystring: null, params: null, response: null },
    }),
    rota('DELETE', '/pomar/arvores/:id', { guardas: [guarda('pomar.excluir')] }),
    rota('POST', '/pomar/config', { guardas: [guarda('semTela', 'pomar.admin')] }),
    rota('GET', '/health', { autenticada: false, ganchos_entrada: [], pasta: 'health' }),
    rota('POST', '/automacoes/rodar', { autenticada: false, ganchos_entrada: [], pasta: 'automacoes' }),
    rota('GET', '/admin-maike/clientes', { pasta: 'adminMaike' }),
  ],
  catalogo: {
    modulos: [
      {
        id: 'pomar',
        versao: 1,
        operacoes: [
          { id: 'pomar.arvores.consultar', tipo: 'leitura', rota: { metodo: 'GET', url: '/pomar/arvores' }, permissao: { guarda: ['pomar', 'ver'], exige: [['POMAR', 'visualizar']] } },
          {
            id: 'pomar.colheita.confirmar',
            tipo: 'confirmacao',
            rota: { metodo: 'POST', url: '/pomar/colheitas' },
            permissao: { guarda: ['pomar', 'colher'], exige: [['POMAR', 'novo']] },
            recibo: { campo: 'operation_id' },
            emite: ['pomar.colheita_confirmada'],
          },
          { id: 'pomar.poda.confirmar', tipo: 'confirmacao', rota: { metodo: 'POST', url: '/pomar/comandos/trato' }, corpo_fixo: { tipo: 'Poda' }, permissao: { guarda: ['pomar', 'tratar'], exige: [['POMAR', 'novo']] }, recibo: { campo: 'operation_id' } },
          { id: 'pomar.adubo.confirmar', tipo: 'confirmacao', rota: { metodo: 'POST', url: '/pomar/comandos/trato' }, corpo_fixo: { tipo: 'Adubo' }, permissao: { guarda: ['pomar', 'tratar'], exige: [['POMAR', 'novo']] }, recibo: { campo: 'operation_id' } },
        ],
        eventos: [{ id: 'pomar.colheita_confirmada', entidade: 'Colheita', origem: 'pomar.colheita.confirmar' }],
      },
    ],
  },
  executavel: { lancaveis: ['pomar.colheita.confirmar', 'pomar.poda.confirmar'], consultaveis: ['pomar.arvores.consultar'], metodos_de_lancamento: ['POST', 'PATCH', 'DELETE'] },
  automacao: { leituras: [], gatilhos: ['evento', 'agenda'] },
  eventos_central: ['pomar.colheita_confirmada'],
  entidades: [{ nome: 'Colheita', tabela: 'colheitas', tenant: true, campos: 4, relacoes: [] }],
  telas: [{ chave: 'POMAR', modulo: 'pomar', tela: 'pom-arvores' }],
  paginas: ['Pomar'],
});

const tipos = (inv, tipo) => inv.divergencias.filter((d) => d.tipo === tipo);
const achar = (inv, id) => inv.rotas.find((r) => r.id === id);

describe('classificação', () => {
  test('saúde é técnica, agendador e admin são administrativos, sem sessão sem regra é pública e incerta', () => {
    assert.equal(classificarRota({ metodo: 'GET', url: '/health', autenticada: false }).classe, 'tecnica');
    assert.equal(classificarRota({ metodo: 'POST', url: '/automacoes/rodar', autenticada: false }).classe, 'administrativa');
    assert.equal(classificarRota({ metodo: 'GET', url: '/admin-maike/x', autenticada: true }).classe, 'administrativa');
    assert.equal(classificarRota({ metodo: 'GET', url: '/produtos-opcoes', autenticada: true }).classe, 'tecnica');
    assert.equal(classificarRota({ metodo: 'POST', url: '/assistente/mensagem', autenticada: true }).classe, 'interna');
    assert.deepEqual(classificarRota({ metodo: 'GET', url: '/pomar/publico', autenticada: false }), { classe: 'publica', motivo: 'rota sem sessão e sem regra de classe', incerta: true });
    assert.equal(classificarRota({ metodo: 'GET', url: '/pomar/arvores', autenticada: true }).classe, 'negocio');
  });
  test('pasta sem anotação vira lacuna de domínio, não erro', () => {
    assert.deepEqual(dominioDaPasta('pomar'), { dominio: 'pomar', anotado: false });
    assert.deepEqual(dominioDaPasta('produtos'), { dominio: 'estoque', anotado: true });
  });
});

describe('inventário', () => {
  const inv = montarInventario(fontesBase());

  test('sem divergência na base; saúde não é lacuna da IA', () => {
    assert.deepEqual(inv.divergencias, []);
    assert.ok(!inv.lacunas.some((l) => l.alvo.includes('/health')));
    assert.equal(achar(inv, 'rota:GET /health').revisao.estado, 'excluido');
  });

  test('dois tipos na mesma rota viram duas operações, cada uma com o seu contrato e alcance', () => {
    const r = achar(inv, 'rota:POST /pomar/comandos/trato');
    assert.deepEqual(r.variantes.map((v) => [v.id.split('#')[1], v.operacoes]), [['tipo=Adubo', ['pomar.adubo.confirmar']], ['tipo=Poda', ['pomar.poda.confirmar']]]);
    assert.equal(r.variantes.find((v) => v.id.endsWith('Poda')).alcance.executavel, true);
    assert.equal(r.variantes.find((v) => v.id.endsWith('Adubo')).alcance.executavel, false, 'publicada no catálogo, fora da lista do chat');
    assert.equal(inv.totais.operacoes_de_rota, inv.totais.rotas + 1, 'a contagem de operações não é a de rotas');
  });

  test('rota de negócio sem contrato é descoberta, não executável; só administrador e agendador nunca entram', () => {
    const del = achar(inv, 'rota:DELETE /pomar/arvores/:id');
    assert.equal(del.revisao.estado, 'descoberto');
    assert.deepEqual(del.alcance, { estados: ['visivel_engenharia', 'indisponivel'], executavel: false });
    assert.ok(inv.lacunas.some((l) => l.alvo === del.id));
    for (const id of ['rota:POST /pomar/config', 'rota:POST /automacoes/rodar', 'rota:GET /admin-maike/clientes']) {
      assert.equal(achar(inv, id).revisao.estado, 'excluido', id);
      assert.equal(achar(inv, id).alcance.executavel, false, id);
      assert.ok(!inv.lacunas.some((l) => l.alvo === id), id);
    }
  });

  test('recorte por direitos: só o publicado que o perfil já tem; quem não tem nada não recebe lista', () => {
    assert.deepEqual(recortePorDireitos(inv, []), []);
    const visto = recortePorDireitos(inv, ['pomar.arvores.consultar', 'pomar.inexistente']);
    assert.deepEqual(visto.map((x) => x.operacao), ['pomar.arvores.consultar']);
  });

  test('determinístico: as mesmas fontes em outra ordem dão o mesmo JSON', () => {
    const f = fontesBase();
    f.rotas.reverse();
    f.catalogo.modulos[0].operacoes.reverse();
    assert.equal(JSON.stringify(montarInventario(f)), JSON.stringify(inv));
  });

  test('o resumo legível sai do mesmo inventário', () => {
    const md = renderizarResumo(inv);
    assert.match(md, /Operações no catálogo: \*\*4\*\*/);
    assert.match(md, /Poda → pomar\.poda\.confirmar/);
  });
});

describe('aceite B — divergências e regressões', () => {
  const base = contratosPublicados(montarInventario(fontesBase()));

  test('rota removida: divergência e regressão do contrato publicado', () => {
    const f = fontesBase();
    f.rotas = f.rotas.filter((r) => r.url !== '/pomar/colheitas');
    const inv = montarInventario(f);
    assert.equal(tipos(inv, 'rota_ausente')[0].alvo, 'op:pomar.colheita.confirmar');
    assert.ok(regressoes(base, contratosPublicados(inv)).regressoes.some((r) => r.operacao === 'pomar.colheita.confirmar' && /saiu do registro/.test(r.motivo)));
  });

  test('parâmetro obrigatório novo: regressão e mudança semântica na comparação', () => {
    const f = fontesBase();
    const r = f.rotas.find((x) => x.url === '/pomar/colheitas');
    r.schema.body = corpo({ operation_id: { type: 'string' }, quilos: { type: 'number' }, talhao_id: { type: 'string' } }, ['operation_id', 'quilos', 'talhao_id']);
    const inv = montarInventario(f);
    const reg = regressoes(base, contratosPublicados(inv)).regressoes;
    assert.deepEqual(reg, [{ operacao: 'pomar.colheita.confirmar', motivo: 'parâmetro obrigatório novo: corpo.talhao_id' }]);
    const cmp = compararInventarios(montarInventario(fontesBase()), inv);
    const alt = cmp.alteradas.find((x) => x.id === 'rota:POST /pomar/colheitas');
    assert.equal(alt.semantica, true);
    assert.deepEqual(alt.detalhes.obrigatorios_novos, ['corpo.talhao_id']);
    assert.equal(cmp.pede_revisao, true);
  });

  test('permissão trocada na rota: divergência; trocada no catálogo: regressão', () => {
    const f = fontesBase();
    f.rotas.find((x) => x.url === '/pomar/colheitas').guardas = [guarda('pomar.ver')];
    assert.equal(tipos(montarInventario(f), 'permissao_divergente')[0].alvo, 'op:pomar.colheita.confirmar');
    const g = fontesBase();
    g.catalogo.modulos[0].operacoes[1].permissao.exige = [['POMAR', 'visualizar']];
    assert.ok(regressoes(base, contratosPublicados(montarInventario(g))).regressoes.some((r) => r.motivo === 'permissão mudou'));
  });

  test('escrita registrada como leitura', () => {
    const f = fontesBase();
    f.catalogo.modulos[0].operacoes[1].tipo = 'leitura';
    const inv = montarInventario(f);
    assert.equal(tipos(inv, 'escrita_registrada_como_leitura')[0].alvo, 'op:pomar.colheita.confirmar');
    assert.equal(achar(inv, 'rota:POST /pomar/colheitas').revisao.estado, 'divergente');
  });

  test('dois tipos sem discriminador no catálogo: divergência, e os tipos da rota continuam listados', () => {
    const f = fontesBase();
    for (const op of f.catalogo.modulos[0].operacoes) delete op.corpo_fixo;
    const inv = montarInventario(f);
    assert.equal(tipos(inv, 'operacoes_sem_discriminador').length, 1);
    assert.equal(achar(inv, 'rota:POST /pomar/comandos/trato').variantes.length, 3, 'Adubo, Poda e a combinação sem tipo');
  });

  test('a rota deixa de aceitar um tipo publicado: regressão; tipo novo só aparece', () => {
    const f = fontesBase();
    f.rotas.find((x) => x.url === '/pomar/comandos/trato').schema.body.properties.tipo.enum = ['Poda', 'Rega'];
    const inv = montarInventario(f);
    assert.equal(tipos(inv, 'discriminador_desconhecido')[0].alvo, 'op:pomar.adubo.confirmar');
    const reg = regressoes(base, contratosPublicados(inv)).regressoes;
    assert.ok(reg.some((r) => r.motivo === 'a rota deixou de aceitar: tipo=Adubo'));
    assert.ok(inv.lacunas.some((l) => l.alvo.endsWith('#tipo=Rega')), 'o tipo novo é lacuna, não regressão');
  });

  test('operação nova no catálogo não é regressão; operação removida é', () => {
    const f = fontesBase();
    f.catalogo.modulos[0].operacoes.push({ id: 'pomar.arvore.excluir', tipo: 'exclusao', rota: { metodo: 'DELETE', url: '/pomar/arvores/:id' }, permissao: { guarda: ['pomar', 'excluir'], exige: [['POMAR', 'excluir']] } });
    assert.deepEqual(regressoes(base, contratosPublicados(montarInventario(f))), { regressoes: [], novas: ['pomar.arvore.excluir'] });
    const g = fontesBase();
    g.catalogo.modulos[0].operacoes.shift();
    assert.deepEqual(regressoes(base, contratosPublicados(montarInventario(g))).regressoes, [{ operacao: 'pomar.arvores.consultar', motivo: 'operação publicada foi removida do catálogo' }]);
  });
});

describe('aceite D — sem dado sensível e isolamento', () => {
  test('o inventário fictício passa limpo', () => {
    assert.deepEqual(procurarDadosSensiveis(JSON.stringify(montarInventario(fontesBase()))), []);
  });
  test('reprova e-mail, CPF, JWT, endereço de banco, segredo do processo e hash longo', () => {
    const casos = ['contato fulano@exemplo.com.br', 'cpf 123.456.789-09', ['eyJ', 'hbGciOiJIUzI1NiJ9', '.', 'eyJ', 'zdWIiOiIxMjM0NTY3OCJ9', '.assinatura'].join('') /* montado aqui: nenhum token literal no repo */, ['postgres', '://u:p@host/db'].join(''), 'a'.repeat(48)];
    for (const c of casos) assert.ok(procurarDadosSensiveis(c).length > 0, c);
    assert.deepEqual(procurarDadosSensiveis('x segredo-de-teste y', { segredos: ['segredo-de-teste'] }).map((x) => x.tipo), ['segredo do processo']);
    assert.deepEqual(procurarDadosSensiveis(`revisao ${'b'.repeat(40)}`, { permitidos: ['b'.repeat(40)] }), []);
  });
  test('o chat, as rotas e o front não podem importar a descoberta', () => {
    const arquivos = [
      { caminho: 'backend/src/modules/assistente/assistenteFerramentas.js', conteudo: "import { montarInventario } from '../../descobertaSistema/inventario.js';" },
      { caminho: 'src/pages/Inicio.jsx', conteudo: "const m = await import('../../backend/src/descobertaSistema/resumo.js');" },
      { caminho: 'scripts/gates/gate-descoberta-sistema.mjs', conteudo: "import x from '../../backend/src/descobertaSistema/verificacoes.js';" },
      { caminho: 'backend/src/descobertaSistema/resumo.js', conteudo: "import './inventario.js';" },
      { caminho: 'backend/src/app.js', conteudo: "// a descobertaSistema/ lê o registro de rotas" },
    ];
    assert.deepEqual(procurarImportacoesIndevidas(arquivos), ['backend/src/modules/assistente/assistenteFerramentas.js', 'src/pages/Inicio.jsx']);
  });
});

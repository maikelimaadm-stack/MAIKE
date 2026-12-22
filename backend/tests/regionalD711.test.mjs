/**
 * D-PROD-711 — a moeda e o formato da empresa. PostgreSQL real descartável, HTTP autenticado, dados fictícios.
 *
 *  R-1. GET /empresas leva `formato_regional` de cada empresa, também para quem não vê a tela Empresa nem o financeiro;
 *       sem perfil, null; perfil de outro tenant nunca aparece.
 *  R-2. O perfil aceita os países, moedas e formatos novos (Bolívia, México, Canadá e Austrália).
 *  R-3. Compra de gado em guarani: total e parcelas inteiros, sem centavo inventado; em dinar, três casas.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { gerarSenhaHash } from '../src/modules/auth/authService.js';
import { getPrismaClient } from '../src/database/prismaClient.js';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();
before(async () => {
  app = await criarApp();
  await app.ready();
});
after(async () => {
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  await limparBanco();
});

const req = (metodo, url, token, payload) =>
  app.inject({ method: metodo, url, headers: { authorization: `Bearer ${token}` }, ...(payload !== undefined ? { payload } : {}) });

const entrar = async (credenciais) => (await autenticarNoApp(app, credenciais)).corpo.token;
const empresaFicticia = (cliente_id, numero, extra = {}) =>
  criarEmpresaNoLedger(prisma(), { data: { cliente_id, numero_empresa: numero, fuso_horario: 'America/Sao_Paulo', apelido: `FAZ ${numero}`, nome: `Fazenda ${numero}`, ...extra } });
const perfil = (tok, empresa_id, pais, moeda, locale) => req('PUT', '/perfis-financeiros-empresa', tok, { empresa_id, pais, moeda, locale });

describe('R-1 — o formato chega junto da lista de empresas', () => {
  test('cada empresa com o seu, sem perfil null, e nada de outro tenant', async () => {
    const adm = await criarTenant({ papelTenant: 'administrador' });
    const outro = await criarTenant({ papelTenant: 'administrador' });
    const tok = await entrar(adm.credenciais);
    const br = await empresaFicticia(adm.cliente.id, 1);
    const py = await empresaFicticia(adm.cliente.id, 2, { fuso_horario: 'America/Asuncion' });
    const alheia = await empresaFicticia(outro.cliente.id, 1);
    assert.equal((await perfil(tok, py.id, 'PY', 'PYG', 'es-PY')).statusCode, 200);
    assert.equal((await perfil(await entrar(outro.credenciais), alheia.id, 'US', 'USD', 'en-US')).statusCode, 200);

    const lista = (await req('GET', '/empresas', tok)).json();
    assert.deepEqual(
      lista.map((e) => [e.id, e.formato_regional]),
      [[br.id, null], [py.id, { pais: 'PY', moeda: 'PYG', locale: 'es-PY' }]],
    );

    // usuário comum, sem nenhuma tela liberada
    const comum = { login: `comum-${adm.cliente.codigo}`, senha: 'senha-de-teste-1' };
    await prisma().usuario.create({ data: { cliente_id: adm.cliente.id, nome: 'Comum', login: comum.login, senha_hash: await gerarSenhaHash(comum.senha), papel_tenant: 'usuario' } });
    const resumo = (await req('GET', '/empresas', await entrar(comum))).json();
    assert.deepEqual(resumo.find((e) => e.id === py.id).formato_regional, { pais: 'PY', moeda: 'PYG', locale: 'es-PY' });
    assert.equal('observacoes' in resumo[0], false, 'o resumo continua sem os dados da tela Empresa');
  });
});

describe('R-2 — países e moedas novos', () => {
  test('Bolívia, México, Canadá e Austrália; fora do catálogo é recusado', async () => {
    const adm = await criarTenant({ papelTenant: 'administrador' });
    const tok = await entrar(adm.credenciais);
    const novos = [['BO', 'BOB', 'es-BO'], ['MX', 'MXN', 'es-MX'], ['CA', 'CAD', 'en-CA'], ['AU', 'AUD', 'en-AU']];
    for (const [i, [pais, moeda, locale]] of novos.entries()) {
      const e = await empresaFicticia(adm.cliente.id, i + 1);
      const r = await perfil(tok, e.id, pais, moeda, locale);
      assert.equal(r.statusCode, 200, r.body);
      assert.equal(r.json().moeda_casas, 2);
      assert.equal(r.json().metodos_permitidos.includes('PIX'), false);
    }
    const e = await empresaFicticia(adm.cliente.id, 9);
    assert.equal((await perfil(tok, e.id, 'AU', 'XAU', 'en-AU')).statusCode, 400);
  });
});

describe('R-3 — compra de gado na menor parte da moeda da empresa', () => {
  const comprar = async ([pais, moeda, locale], preco, vencimentos) => {
    const p = prisma();
    const adm = await criarTenant({ papelTenant: 'administrador' });
    const c = adm.cliente.id;
    const tok = await entrar(adm.credenciais);
    const empresa = await empresaFicticia(c, 1);
    assert.equal((await perfil(tok, empresa.id, pais, moeda, locale)).statusCode, 200);
    const base = { cliente_id: c, empresa_id: empresa.id };
    const setor = await p.setor.create({ data: { ...base, numero_setor: '1', nome: 'Setor 1' } });
    const pasto = await p.areaPastagem.create({ data: { ...base, setor_id: setor.id, setor_nome: setor.nome, numero_area: '1', nome: 'PASTO 1', tamanho_hectares: 10 } });
    const forn = await p.fornecedor.create({ data: { ...base, numero_cadastro: '101', tipo_pessoa: 'Jurídica', nome: 'VENDEDOR FICTICIO', tipos: ['fornecedor'] } });
    const nat = await p.naturezaFinanceira.create({ data: { ...base, numero: '11', tipo: 'DESPESA', nome: 'COMPRA DE ANIMAIS' } });
    const r = await req('POST', '/lotes', tok, {
      empresa_id: empresa.id, setor_id: setor.id, area_destino_id: pasto.id, area_atual_id: pasto.id,
      data_entrada: '2027-06-10', tipo: 'Compra', status: 'Ativo', fornecedor_id: forn.id, fornecedor_nome: 'Vendedor fictício',
      linhas: [{ categoria: 'Garrote', sexo: 'Macho', cabecas: 3, peso_medio_kg: 300 }],
      preco_forma: 'por_cabeca', preco_valor: preco,
      pagamento: { forma: 'a_prazo', natureza_id: nat.id, vencimentos },
    });
    const op = await p.operacaoFinanceira.findFirst({ where: { cliente_id: c }, include: { titulos: { orderBy: { numero_parcela: 'asc' } } } });
    return { r, op };
  };

  test('guarani: 3 × 2.000.000,3333 = 6.000.001, em duas parcelas inteiras', async () => {
    const { r, op } = await comprar(['PY', 'PYG', 'es-PY'], 2000000.3333, [{ data: '2027-07-10', valor: 3000000 }, { data: '2027-08-10', valor: 3000001 }]);
    assert.equal(r.statusCode, 201, r.body);
    assert.equal(op.moeda, 'PYG');
    assert.equal(op.valor_total.toString(), '6000001');
    assert.deepEqual(op.titulos.map((t) => t.valor.toString()), ['3000000', '3000001']);
  });

  test('dinar: a terceira casa chega ao título', async () => {
    const { r, op } = await comprar(['KW', 'KWD', 'en-US'], 100.125, [{ data: '2027-07-10', valor: 300.375 }]);
    assert.equal(r.statusCode, 201, r.body);
    assert.equal(op.valor_total.toString(), '300.375');
  });
});

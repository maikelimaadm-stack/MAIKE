/**
 * D-PROD-754 — nada é gravado pela conversa sem aparecer no cartão. PostgreSQL real, HTTP autenticado.
 *  - em TODA rota lançável, cada campo do schema real aparece no cartão (campo novo entra neste teste sozinho);
 *  - nota grande não é cortada, nem no servidor, nem na conversa guardada;
 *  - desconto, frete, lote, validade, aparecem, e são o que a rota grava.
 */
import { test, describe, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { prisma } from './gestaoP3Cenario.mjs';
import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { definirFabricaClienteAssistente } from '../src/modules/assistente/assistenteService.js';
import { CAMPOS_FORA_DO_CHAT, OPERACOES_LANCAVEIS, leitorDoCampo, linhasDoCartao } from '../src/modules/assistente/assistenteLancamentos.js';
import { TAMANHO_VALOR, linhasQueFaltam, partirLinha } from '../src/modules/assistente/assistenteCartaoCompleto.js';
import { cartaoParaGuardar } from '../src/modules/assistente/assistenteConversa.js';
import { formatoDaRota } from '../src/modules/assistente/assistenteEnsaio.js';
import { CATALOGO } from '../src/catalogoSistema/catalogoSistema.js';

/** @type {import('fastify').FastifyInstance} */
let app;
before(async () => { app = await criarApp(); await app.ready(); await limparBanco(); });
after(async () => { definirFabricaClienteAssistente(null); await app.close(); await encerrar(); });
afterEach(() => definirFabricaClienteAssistente(null));

const DO_SISTEMA = new Set(['empresa_id', 'operation_id', 'id', 'versao', ...CAMPOS_FORA_DO_CHAT]);

/** Um corpo com TODOS os campos do schema, cada um com um valor que não se repete; devolve também o que procurar no cartão. */
const corpoCheio = (schema, escolha) => {
  let n = 100;
  /** @type {Array<{ caminho: string, procurar: string[] }>} */
  const marcas = [];
  /** @type {Record<string, Map<string, string>>} */
  const nomes = {};
  const de = (s, campo, caminho) => {
    n += 1;
    if (s.anyOf) { const ops = s.anyOf.filter((x) => x.type !== 'null'); return de(ops[escolha % ops.length], campo, caminho); }
    if (s.const !== undefined) return s.const;
    const tipo = [].concat(s.type ?? (s.enum ? 'string' : s.properties ? 'object' : 'string')).find((t) => t !== 'null');
    if (tipo === 'array') return s.items ? [de(s.items, campo, `${caminho}[]`), ...(s.items.type === 'object' ? [de(s.items, campo, `${caminho}[]`)] : [])] : [];
    if (tipo === 'object') return Object.fromEntries(Object.entries(s.properties ?? {}).filter(([c]) => caminho || !DO_SISTEMA.has(c)).map(([c, x]) => [c, de(x, c, caminho ? `${caminho}.${c}` : c)]));
    if (tipo === 'boolean') { marcas.push({ caminho, procurar: ['sim', 'não', 'Sem custo'] }); return true; }
    if (s.enum) { marcas.push({ caminho, procurar: [] }); return s.enum.filter((x) => x !== null)[escolha % s.enum.filter((x) => x !== null).length]; }
    if (leitorDoCampo(campo)) { const id = `id${n}`; (nomes[campo] ??= new Map()).set(id, `Nome${n}`); marcas.push({ caminho, procurar: [`Nome${n}`] }); return id; }
    if (tipo === 'integer' || tipo === 'number') { marcas.push({ caminho, procurar: [String(n)] }); return n; }
    const p = String(s.pattern ?? '');
    if (/\\d\{4\}-\\d\{2\}/.test(p) || s.format === 'date') { const d = new Date(Date.UTC(2030, 0, n)).toISOString().slice(0, 10); marcas.push({ caminho, procurar: [d.split('-').reverse().join('/')] }); return d; }
    if (/\\d/.test(p) || /percentual|valor/.test(campo)) { marcas.push({ caminho, procurar: [`${n},5`] }); return `${n}.5`; }
    marcas.push({ caminho, procurar: [`texto${n}`, `TEXTO${n}`] });
    return `texto${n}`;
  };
  return { corpo: de(schema, '', ''), marcas, nomes };
};

describe('o cartão mostra tudo (D-PROD-754)', () => {
  test('em toda rota lançável, cada campo do schema aparece no cartão', () => {
    const faltou = new Set();
    let campos = 0;
    for (const id of OPERACOES_LANCAVEIS) {
      const op = CATALOGO.operacoes.find((o) => o.id === id);
      const { body } = formatoDaRota(op.rota.metodo, op.rota.url);
      for (const escolha of [0, 1]) {
        const { corpo, marcas, nomes } = corpoCheio(body, escolha);
        const linhas = linhasDoCartao(corpo, nomes);
        const tudo = linhas.map((l) => `${l.rotulo} ${l.valor}`).join('\n');
        // Desconto e acréscimo levam valor OU percentual: a rota ignora o do outro tipo, e o cartão mostra o que vale.
        const outroTipo = escolha ? /(desconto|acrescimo)(_geral)?\.valor$/ : /(desconto|acrescimo)(_geral)?\.percentual$/;
        for (const m of marcas.filter((x) => !outroTipo.test(x.caminho))) { campos += 1; if (m.procurar.length && !m.procurar.some((x) => tudo.includes(x))) faltou.add(`${id}: ${m.caminho}`); }
        assert.doesNotMatch(tudo, /undefined|null|\[object|NaN/, id);
        assert.ok(linhas.every((l) => l.valor.length <= TAMANHO_VALOR && l.rotulo.length <= 40), id);
      }
    }
    assert.ok(campos > 500, `passou por ${campos} campos`);
    assert.deepEqual([...faltou], []);
  });

  test('campo que a rota ganhar amanhã aparece sem mexer no cartão', () => {
    const linhas = linhasDoCartao({ data_entrada: '2027-06-15', taxa_nova: '12.5', itens: [{ quantidade: '1', unidade: 'KG', selo_verde: true }, { quantidade: '2', unidade: 'KG' }], bloco: { nota: 'abc' } }, {});
    assert.deepEqual(linhas.slice(-3), [{ rotulo: 'Taxa nova', valor: '12,5' }, { rotulo: 'Item 1', valor: 'Selo verde: sim' }, { rotulo: 'Bloco', valor: 'Nota: abc' }]);
    assert.deepEqual(linhasQueFaltam({ operation_id: 'x', empresa_id: 'y', versao: 1, vazio: null, lista: [] }, new Set(), { rotulos: {}, escrever: (_c, v) => String(v) }), []);
  });

  test('nota de 60 itens e 14 parcelas sai inteira, com o dinheiro antes dos itens, e fica inteira na conversa', () => {
    const corpo = {
      descricao: 'Compra', valor_bruto: '6000', valor_desconto: '100', despesas: [{ tipo: 'FRETE', valor: '250', criterio: 'VALOR', cobranca: 'NESTE_DOCUMENTO' }],
      itens: Array.from({ length: 60 }, (_, i) => ({ descricao: `Produto ${i + 1}`, quantidade: '1', unidade: 'UN', valor_unitario: '100' })),
      parcelas: Array.from({ length: 14 }, (_, i) => ({ vencimento: `2027-0${1 + (i % 9)}-10`, valor: '450' })),
    };
    const linhas = linhasDoCartao(corpo, {});
    const onde = (r) => linhas.findIndex((l) => l.rotulo === r);
    assert.ok(linhas.some((l) => l.rotulo === 'Item 60' && /Produto 60/.test(l.valor)));
    assert.deepEqual(linhas.filter((l) => /arcelas/.test(l.rotulo)).map((l) => l.rotulo), ['14 parcelas', 'Parcelas 7 a 12', 'Parcelas 13 a 14']);
    for (const r of ['Desconto', 'Despesa', '14 parcelas', 'Total de itens']) assert.ok(onde(r) >= 0 && onde(r) < 20 && onde(r) < onde('Item 1'), r);
    assert.equal(linhas.find((l) => l.rotulo === 'Despesa').valor, 'frete · R$ 250 · rateada por valor · nesta nota');
    const guardado = cartaoParaGuardar({ tipo: 'lancamento', operacao: 'x', titulo: 't', vale: 'vale-de-teste-1', linhas });
    assert.deepEqual(guardado.linhas, linhas);
  });

  test('texto comprido vira mais linhas e nenhuma palavra some', () => {
    const texto = Array.from({ length: 90 }, (_, i) => `palavra${i}`).join(' ');
    const linhas = partirLinha('Observação', texto);
    assert.ok(linhas.length > 1);
    assert.equal(linhas.map((l) => l.valor).join(' '), texto);
    assert.deepEqual(linhas.map((l) => l.rotulo).slice(0, 2), ['Observação', '…']);
    assert.equal(partirLinha('x', 'a'.repeat(450)).map((l) => l.valor).join(''), 'a'.repeat(450));
  });
});

describe('entrada com desconto, frete e lote, pela conversa', () => {
  const chamar = (method, url, token, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });
  test('o cartão mostra e o Confirmar grava o que ele mostrou', async () => {
    const adm = await criarTenant({ papelTenant: 'administrador' });
    const c = adm.cliente.id;
    const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
    const produto = await prisma().produto.create({ data: { cliente_id: c, empresa_id: e.id, numero_produto: '9001', nome_produto: 'Vacina', unidade_principal_estoque: 'KG', controla_lote: true, controla_validade: true } });
    const local = await prisma().localEstoque.create({ data: { cliente_id: c, numero_local: '9002', nome: 'Farmácia' } });
    const { corpo: sessao } = await autenticarNoApp(app, adm.credenciais);
    const motivo = (await chamar('POST', '/estoque/motivos-entrada', sessao.token, { nome: 'Doação recebida' })).json().id;
    const corpo = {
      motivo_id: motivo, data_entrada: '2026-12-10', desconto_geral: { tipo: 'VALOR', valor: '5' }, despesas: [{ tipo: 'FRETE', valor: '30', criterio: 'QUANTIDADE' }],
      itens: [{ produto_id: produto.id, local_estoque_id: local.id, unidade: 'KG', quantidade: '10', custo_unitario: '20', lote_fabricante: 'LT-77', data_validade: '2028-01-31', desconto: { tipo: 'PERCENTUAL', percentual: '10' } }],
    };
    const respostas = [
      { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: `tu_${randomUUID().slice(0, 8)}`, name: 'preparar_lancamento', input: { operacao: 'estoque.entrada.confirmar', corpo, resumo: 'Entrada de vacina' } }] },
      { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Confira.' }] },
    ];
    const proxima = () => (respostas.length > 1 ? respostas.shift() : respostas[0]);
    const visto = [];
    definirFabricaClienteAssistente(() => ({ beta: { messages: { create: async (p) => { visto.push(p); return proxima(); }, stream: (p) => ({ on() { return this; }, finalMessage: async () => { visto.push(structuredClone(p)); return proxima(); } }) } } }));
    const r = await chamar('POST', '/assistente/perguntar', sessao.token, { empresa_id: e.id, pergunta: 'lança a vacina' });
    assert.equal(r.statusCode, 200, r.body);
    const cartao = r.json().acoes?.find((a) => a.tipo === 'lancamento');
    assert.ok(cartao, JSON.stringify(visto.at(-1)?.messages.at(-1)));
    const mapa = Object.fromEntries(cartao.linhas.map((l) => [l.rotulo, l.valor]));
    assert.equal(mapa.Desconto, 'R$ 5');
    assert.equal(mapa.Despesa, 'frete · R$ 30 · rateada por quantidade');
    assert.equal(mapa.Item, 'Vacina · 10 kg · no Farmácia · a R$ 20 · desconto de 10% · lote LT-77 · vence 31/01/2028');
    const fim = await chamar('POST', '/assistente/lancamentos/confirmar', sessao.token, { vale: cartao.vale });
    assert.equal(fim.json().lancado, true, fim.body);
    const gravada = await prisma().entradaEstoque.findFirst({ where: { cliente_id: c } });
    const detalhe = (await chamar('GET', `/estoque/entradas/${gravada.id}?empresa_id=${e.id}`, sessao.token)).json();
    assert.match(JSON.stringify(detalhe), /LT-77/);
    assert.match(JSON.stringify(detalhe), /FRETE/);
  });
});

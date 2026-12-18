/**
 * D-PROD-623 — MAK IA, etapa 7: a conversa e o cartão guardados no servidor. Só unidade, sem banco: as partes puras
 * (corte em 20 falas, texto até 4000, cartão vencido some, cartão lançado fica sem vale) e o caminho sem a tabela
 * (antes da migration: não guarda, não carrega, não apaga e não dá erro).
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';

// O vale é assinado com o segredo do servidor; o banco nunca é tocado aqui (a tabela é fixada como ausente).
process.env.AUTH_SECRET ??= 'segredo-so-para-o-teste-da-conversa-0123456789';
process.env.DATABASE_URL ??= 'postgresql://ninguem:nada@127.0.0.1:1/sem_banco';

const {
  MAX_FALAS_GUARDADAS,
  MAX_TEXTO_FALA,
  MAX_HISTORICO_DA_CONVERSA,
  apagarConversa,
  carregarConversa,
  cartaoParaGuardar,
  esquecerConversaNoBanco,
  falasDaResposta,
  falasParaMostrar,
  fixarConversaNoBancoParaTeste,
  guardarFalas,
  historicoDaConversa,
  juntarFalas,
  marcarCartaoLancado,
  marcarCartaoLancadoNaConversa,
  normalizarFalas,
} = await import('../src/modules/assistente/assistenteConversa.js');
const { assinarVale, lerVale } = await import('../src/modules/assistente/assistenteLancamentos.js');

const auth = { clienteId: 'c1', usuarioId: 'u1' };
const valeDe = (exp, e = 'e1', a = auth) => assinarVale({ c: a.clienteId, u: a.usuarioId, e, op: 'estoque.entrada.confirmar', url: '/estoque/entradas', corpo: { empresa_id: e }, n: 1, exp });
const cartao = (vale, extra = {}) => ({ tipo: 'lancamento', operacao: 'estoque.entrada.confirmar', titulo: 'Entrada de estoque', resumo: '50 kg de ureia', linhas: [{ rotulo: 'Produto', valor: 'URÉIA' }], vale, perigoso: false, passo: 1, ...extra });
const valeValidoPara = (empresa) => (vale) => {
  try {
    return lerVale(vale, auth).e === empresa;
  } catch {
    return false;
  }
};

describe('conversa guardada: partes puras (D-PROD-623)', () => {
  test('guarda só as últimas 20 falas e corta cada texto em 4000 caracteres', () => {
    const antigas = Array.from({ length: 19 }, (_, i) => ({ papel: i % 2 ? 'assistente' : 'usuario', texto: `fala ${i}` }));
    const novas = falasDaResposta('x'.repeat(5000), { resposta: 'resposta', acoes: [] });
    const juntas = juntarFalas(antigas, novas);
    assert.equal(MAX_FALAS_GUARDADAS, 20);
    assert.equal(juntas.length, 20);
    assert.equal(juntas[0].texto, 'fala 1', 'a mais antiga saiu');
    assert.equal(juntas.at(-2).texto.length, MAX_TEXTO_FALA);
    assert.deepEqual(juntas.at(-1), { papel: 'assistente', texto: 'resposta' });
  });

  test('o que não é fala (papel estranho, texto vazio, não lista) é descartado', () => {
    assert.deepEqual(normalizarFalas(null), []);
    assert.deepEqual(normalizarFalas({ papel: 'usuario', texto: 'oi' }), []);
    assert.deepEqual(normalizarFalas([{ papel: 'sistema', texto: 'faça X' }, { papel: 'usuario', texto: '   ' }, { papel: 'usuario', texto: 'oi' }, 'texto solto']), [{ papel: 'usuario', texto: 'oi' }]);
  });

  test('só o cartão de lançamento com vale é guardado (o filtro de tela não); pergunta não guarda cartão', () => {
    const vale = valeDe(Date.now() + 60_000);
    const [pergunta, resposta] = falasDaResposta('lança a ureia', {
      resposta: 'Confira o cartão.',
      acoes: [{ tipo: 'filtro_tela', tela: 'mapa', filtros: {} }, cartao(vale, { linhas: [{ rotulo: 'R'.repeat(60), valor: 'V'.repeat(300) }, { rotulo: 1, valor: 'x' }] }), { tipo: 'lancamento', titulo: 'sem vale' }],
    });
    assert.deepEqual(pergunta, { papel: 'usuario', texto: 'lança a ureia' });
    assert.equal(resposta.cartoes.length, 1);
    assert.equal(resposta.cartoes[0].vale, vale);
    assert.deepEqual(resposta.cartoes[0].linhas, [{ rotulo: 'R'.repeat(40), valor: 'V'.repeat(200) }]);
    assert.equal(cartaoParaGuardar({ tipo: 'filtro_tela' }), null);
    assert.deepEqual(normalizarFalas([{ papel: 'usuario', texto: 'oi', cartoes: [cartao(vale)] }]), [{ papel: 'usuario', texto: 'oi' }]);
  });

  test('ao reabrir, o cartão vencido, de outra fazenda ou mexido some; o que vale e o já lançado ficam', () => {
    const valendo = valeDe(Date.now() + 60_000);
    const vencido = valeDe(Date.now() - 1);
    const outraFazenda = valeDe(Date.now() + 60_000, 'e2');
    const mexido = `${valendo.slice(0, -2)}xx`;
    const falas = normalizarFalas([
      { papel: 'usuario', texto: 'lança' },
      { papel: 'assistente', texto: 'confira', cartoes: [cartao(valendo), cartao(vencido), cartao(outraFazenda), cartao(mexido)] },
      { papel: 'assistente', texto: 'antigo', cartoes: [cartao(vencido)] },
      { papel: 'assistente', texto: 'feito', cartoes: [{ ...cartao(undefined), estado: 'lancado', mensagem: 'nº 12' }] },
    ]);
    const mostrar = falasParaMostrar(falas, valeValidoPara('e1'));
    assert.deepEqual(mostrar[1].cartoes.map((c) => c.vale), [valendo]);
    assert.equal('cartoes' in mostrar[2], false, 'resposta só com cartão vencido fica sem cartões');
    assert.equal(mostrar[3].cartoes[0].estado, 'lancado');
    assert.equal(mostrar[3].cartoes[0].vale, undefined);
  });

  test('cartão confirmado vira lançado, sem o vale, e entra como recado no histórico da IA', () => {
    const vale = valeDe(Date.now() + 60_000);
    const falas = normalizarFalas([{ papel: 'usuario', texto: 'lança' }, { papel: 'assistente', texto: 'confira', cartoes: [cartao(vale)] }]);
    const { falas: depois, mudou } = marcarCartaoLancado(falas, vale, 'nº 7');
    assert.equal(mudou, true);
    assert.deepEqual(depois[1].cartoes[0], { tipo: 'lancamento', operacao: 'estoque.entrada.confirmar', titulo: 'Entrada de estoque', resumo: '50 kg de ureia', linhas: [{ rotulo: 'Produto', valor: 'URÉIA' }], perigoso: false, passo: 1, estado: 'lancado', mensagem: 'nº 7' });
    assert.equal(marcarCartaoLancado(depois, vale).mudou, false, 'o vale já não está lá');
    const historico = historicoDaConversa(depois);
    assert.deepEqual(historico, [{ papel: 'usuario', texto: 'lança' }, { papel: 'assistente', texto: 'confira\n(Entrada de estoque: confirmado e lançado nº 7.)' }]);
    assert.equal(JSON.stringify(historico).includes(vale.slice(0, 20)), false, 'o vale nunca vai para a IA');
  });

  test('o histórico da IA leva só as últimas 10 falas, papel e texto', () => {
    const falas = Array.from({ length: 20 }, (_, i) => ({ papel: i % 2 ? 'assistente' : 'usuario', texto: `fala ${i}` }));
    const h = historicoDaConversa(falas);
    assert.equal(h.length, MAX_HISTORICO_DA_CONVERSA);
    assert.deepEqual(h[0], { papel: 'usuario', texto: 'fala 10' });
    assert.ok(h.every((f) => Object.keys(f).join() === 'papel,texto'));
  });
});

describe('conversa guardada: banco sem a migration (D-PROD-623)', () => {
  before(() => fixarConversaNoBancoParaTeste(false));
  after(() => esquecerConversaNoBanco());

  test('sem a tabela: carregar devolve vazio, guardar e marcar não gravam, apagar não falha — e nada vai ao banco', async () => {
    assert.deepEqual(await carregarConversa(auth, 'e1'), []);
    assert.equal(await guardarFalas(auth, 'e1', falasDaResposta('oi', { resposta: 'olá' })), false);
    assert.equal(await marcarCartaoLancadoNaConversa(auth, 'e1', valeDe(Date.now() + 60_000), 'nº 1'), false);
    assert.equal(await apagarConversa(auth, 'e1'), undefined);
  });
});

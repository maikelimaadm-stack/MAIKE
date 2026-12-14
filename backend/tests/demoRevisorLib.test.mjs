/**
 * Conta demo dos revisores — funções puras do seed e da limpeza (sem banco, sem rede).
 * Documentação: docs/conta-demo-revisor.md
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  ANCORA, DEMO, dia, gerarSenha, hectaresDoPoligono, lerArgs, normalizar, novoCuid, operacao,
  ordenarFilhasPrimeiro, sqlConta, sqlLimpeza, sqlLit, uuidDeterministico,
} from '../../scripts/ops/demoRevisorLib.mjs';
import { AREAS, ENTRADAS, MANEJOS } from '../../scripts/ops/demoRevisorDados.mjs';
import { OPERACOES, PARCEIROS } from '../../scripts/ops/demoRevisorSeedApoio.mjs';

describe('demoRevisorLib — identificadores', () => {
  test('uuidDeterministico é estável, distinto por chave e tem forma de UUID v5', () => {
    const a = uuidDeterministico('area:sede');
    assert.equal(a, uuidDeterministico('area:sede'));
    assert.notEqual(a, uuidDeterministico('area:acude'));
    assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  test('operacao respeita o formato aceito pela API (8–128, [A-Za-z0-9_.:-])', () => {
    const o = operacao('manejo:pes-recria1-a');
    assert.equal(o, 'demo-revisor:manejo:pes-recria1-a');
    assert.match(operacao('Çomplexo / com espaço'), /^[A-Za-z0-9_.:-]{8,128}$/);
    assert.ok(operacao('x'.repeat(400)).length <= 128);
  });

  test('novoCuid tem 25 caracteres e não repete', () => {
    const a = novoCuid();
    assert.equal(a.length, 25);
    assert.notEqual(a, novoCuid());
  });

  test('gerarSenha: 6 grupos de 4, só do alfabeto sem ambíguos, sempre diferente', () => {
    const s = gerarSenha();
    assert.match(s, /^([A-HJ-NP-Za-km-z2-9]{4}-){5}[A-HJ-NP-Za-km-z2-9]{4}$/);
    assert.notEqual(s, gerarSenha());
  });
});

describe('demoRevisorLib — datas e textos', () => {
  test('dia desloca a âncora fixa, inclusive virando mês e ano', () => {
    assert.equal(dia(0), ANCORA);
    assert.equal(dia(-10), '2026-11-30');
    assert.equal(dia(22), '2027-01-01');
    assert.equal(dia(-1, '2026-03-01'), '2026-02-28');
  });

  test('normalizar ignora caixa, acentos e espaços duplicados', () => {
    assert.equal(normalizar('  PASTO   DA  Lagoa '), 'pasto da lagoa');
    assert.equal(normalizar('Frigorífico Pantanal'), normalizar('FRIGORIFICO PANTANAL'));
    assert.equal(normalizar(null), '');
  });

  test('lerArgs lê --chave=valor e --flag', () => {
    assert.deepEqual(lerArgs(['--executar', '--fase=dados', 'solto']), { executar: true, fase: 'dados' });
  });

  test('sqlLit dobra aspas e trata nulo', () => {
    assert.equal(sqlLit("D'Ouro"), "'D''Ouro'");
    assert.equal(sqlLit(null), 'NULL');
  });
});

describe('demoRevisorLib — geografia', () => {
  test('hectaresDoPoligono: retângulo de ~0,01° x 0,007° perto de -16° dá ~83 ha', () => {
    const ha = hectaresDoPoligono([[-16.3, -56.58], [-16.3, -56.57], [-16.307, -56.57], [-16.307, -56.58]]);
    assert.ok(ha > 81 && ha < 85, `ha=${ha}`);
  });

  test('toda área do seed tem polígono fechável e hectares positivos', () => {
    for (const a of AREAS) {
      assert.ok(a.coords.length >= 3, a.chave);
      assert.ok(a.ha > 0, a.chave);
    }
  });
});

describe('demoRevisorLib — SQL', () => {
  const sql = sqlConta({ clienteId: 'c1', usuarioId: 'u1', senhaHash: 'hash-de-teste' });

  test('sqlConta é transacional e só insere onde não existe (nunca UPDATE/DELETE)', () => {
    assert.match(sql, /^-- .*\nBEGIN;/);
    assert.match(sql, /COMMIT;\n$/);
    assert.equal((sql.match(/WHERE NOT EXISTS|AND NOT EXISTS/g) ?? []).length, 2);
    assert.doesNotMatch(sql, /\b(UPDATE|DELETE|DROP|TRUNCATE)\b/i);
    assert.match(sql, /'administrador', false/);
    assert.match(sql, new RegExp(`'${DEMO.usuarioLogin}'`));
  });

  test('sqlConta aborta se o login for de conta ativa de outro cliente', () => {
    assert.match(sql, /RAISE EXCEPTION 'login demo já é usado/);
  });

  test('sqlLimpeza só apaga por cliente_id e pelo cliente demo (sem DELETE solto)', () => {
    const l = sqlLimpeza();
    const deletes = l.match(/DELETE FROM [^\n]*/g) ?? [];
    assert.equal(deletes.length, 2);
    assert.ok(deletes.every((d) => /cliente_id = \$1|WHERE id = v_id AND codigo = /.test(d)), deletes.join('\n'));
    assert.match(l, /nome do cliente não confere/);
    assert.doesNotMatch(l, /TRUNCATE|DROP/i);
  });
});

describe('demoRevisorLib — ordem de FK', () => {
  test('filhas antes das pais; auto-referência ignorada', () => {
    const ordem = ordenarFilhasPrimeiro(['Empresa', 'Setor', 'Area', 'Natureza'], [
      { filha: 'Setor', pai: 'Empresa' }, { filha: 'Area', pai: 'Setor' }, { filha: 'Area', pai: 'Empresa' },
      { filha: 'Natureza', pai: 'Natureza' },
    ]);
    assert.ok(ordem.indexOf('Area') < ordem.indexOf('Setor'));
    assert.ok(ordem.indexOf('Setor') < ordem.indexOf('Empresa'));
    assert.equal(ordem.length, 4);
  });

  test('ciclo não trava: as tabelas restantes caem no fim', () => {
    const ordem = ordenarFilhasPrimeiro(['A', 'B', 'C'], [{ filha: 'A', pai: 'B' }, { filha: 'B', pai: 'A' }]);
    assert.equal(ordem.length, 3);
    assert.equal(ordem[0], 'C');
  });
});

describe('dados da demo', () => {
  test('manejos em ordem cronológica e com chaves únicas', () => {
    for (let i = 1; i < MANEJOS.length; i++) assert.ok(MANEJOS[i].d >= MANEJOS[i - 1].d, MANEJOS[i].chave);
    assert.equal(new Set(MANEJOS.map((m) => m.chave)).size, MANEJOS.length);
    assert.equal(new Set(ENTRADAS.map((e) => e.chave)).size, ENTRADAS.length);
  });

  test('operações financeiras: parceiro existe, parcelas somam o total e há pagas, abertas e vencidas', () => {
    const chaves = new Set(PARCEIROS.map((p) => p.chave));
    for (const o of OPERACOES) {
      assert.ok(chaves.has(o.parceiro), o.chave);
      const soma = o.venc.reduce((t, [, v]) => t + Number(v), 0);
      if (o.valor) assert.equal(soma.toFixed(2), Number(o.valor).toFixed(2), o.chave);
    }
    assert.ok(OPERACOES.some((o) => o.direcao === 'RECEBER') && OPERACOES.some((o) => o.direcao === 'PAGAR'));
    assert.ok(OPERACOES.some((o) => o.pago) && OPERACOES.some((o) => !o.pago && !o.rascunho));
    assert.ok(OPERACOES.some((o) => !o.pago && o.venc.some(([d]) => d < 0)), 'precisa de título vencido em aberto');
    assert.ok(OPERACOES.some((o) => o.conteudo === 'COM_PRODUTOS' && o.direcao === 'PAGAR'));
  });
});

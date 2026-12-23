/** O menu Lixeira (navegador) aparece para quem o servidor deixa ver alguma coisa nela, e só para essa pessoa. Sem banco. */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { ACOES_GRAVADORAS_MAPA, TELAS } from '../src/shared/auth/autorizacaoTela.js';
import { entidadesPermitidas } from '../src/modules/lixeira/lixeiraTipos.js';
import { podeVerLixeira } from '../../src/lib/permissions.js';

const ACOES = ['novo', 'salvar', 'editar', 'excluir', 'confirmar', 'cancelar', 'entrada', 'saida', 'ajuste'];
const registro = (t, acoes, mapa = {}, linha = {}) => ({
  is_admin: false,
  modulos_permitidos: [t.modulo],
  permissoes_telas: [{ modulo_id: t.modulo, tela_id: t.tela, visualizar: true, ...Object.fromEntries(acoes.map((a) => [a, true])), ...linha }],
  mapa_geral_permissoes: mapa,
});
const servidor = (r) => entidadesPermitidas({ ativo: true, adminReal: false, registro: r }).length > 0;
const conferir = (casos) => {
  const diferentes = casos.filter(([, r]) => podeVerLixeira(r) !== servidor(r)).map(([nome, r]) => `${nome}: menu=${podeVerLixeira(r)} servidor=${servidor(r)}`);
  assert.deepEqual(diferentes.slice(0, 20), []);
};

test('toda combinação de ações de cada tela: o menu diz o mesmo que o servidor', () => {
  const casos = [];
  for (const t of Object.values(TELAS)) {
    for (let bits = 0; bits < 1 << ACOES.length; bits += 1) {
      const acoes = ACOES.filter((_a, i) => bits & (1 << i));
      casos.push([`${t.tela}:${acoes.join('+')}`, registro(t, acoes)]);
    }
    casos.push([`${t.tela}: sem ver`, registro(t, ACOES, {}, { visualizar: false })], [`${t.tela}: sem o módulo`, { ...registro(t, ACOES), modulos_permitidos: [] }]);
  }
  conferir(casos);
});

test('permissões do Mapa Geral: cada chave sozinha e aos pares', () => {
  const casos = [];
  for (const a of ACOES_GRAVADORAS_MAPA) for (const b of ACOES_GRAVADORAS_MAPA) {
    casos.push([`mapa:${a}+${b}`, registro(TELAS.MAPA_GERAL, [], { [a]: true, [b]: true })]);
    casos.push([`mapa sem ver:${a}+${b}`, registro(TELAS.MAPA_GERAL, [], { [a]: true, [b]: true }, { visualizar: false })]);
  }
  conferir(casos);
});

test('sem permissão: não vê; acesso total: vê', () => {
  assert.equal(podeVerLixeira(null), false);
  assert.equal(podeVerLixeira({ is_admin: true }), true);
});

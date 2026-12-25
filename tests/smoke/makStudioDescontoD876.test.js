/** D-PROD-876 — o modelo de desconto de funcionários: a parcela do mês, os avisos da lei e quem não pode ver valores. Dados inventados. */
import { describe, expect, it } from 'vitest';
import { CATALOGO_DO_MAIKE as catalogo } from '../../compartilhado/makStudio/hospedeiro/maike.js';
import { DESCONTO_DE_FUNCIONARIOS as modelo } from '../../compartilhado/makStudio/hospedeiro/modelos/descontoDeFuncionarios.js';
import { VITRINE_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/modelos/vitrine.js';
import { MODELOS_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/modelos/index.js';
import * as S from '../../compartilhado/makStudio/index.js';
import { consultarRegistros, prepararConsulta } from '../../compartilhado/makStudio/consulta.js';
import { fonteDoModulo } from '../../compartilhado/makStudio/fonte.js';
import { decimal } from '../../compartilhado/plataforma/index.js';
import { listaDoModulo } from '../../compartilhado/makStudio/tela.js';
import { linhaDoCelular } from '@/domain/makStudio/usoNaTela';

const def = modelo.pecas[0].documento;
const ANA = { id: 'p-ana', rotulo: 'Ana' };
const BIA = { id: 'p-bia', rotulo: 'Bia' };
const preparar = (valores, grupos = null) => S.prepararRegistro(def, { c_pessoa: ANA, c_tipo: 'o_vale', c_autorizado: true, ...valores }, { hoje: '2026-12-24', agora: '2026-12-24T12:00:00.000Z', usuario: { id: 'u1', rotulo: 'Dono' }, grupos });
const parcela = (total, k, n, mais = {}) => preparar({ c_tipo: 'o_compra', c_motivo: 'Farmácia', c_total: total, c_parcelado: true, c_parcela: String(k), c_parcelas: String(n), ...mais });
const soma = (lista) => decimal.escreverDecimal(lista.reduce((t, v) => decimal.somar(t, decimal.lerDecimal(v)), decimal.lerDecimal('0')), 2);

describe('a conta do mês', () => {
  it('sem parcelas, desconta o valor inteiro; com elas, só a do mês, e todas juntas dão o valor cheio', () => {
    expect(preparar({ c_total: '200' }).valores.c_valor).toBe('200');
    expect([1, 2, 3].map((k) => parcela('100', k, 3).valores.c_valor)).toEqual(['33.33', '33.33', '33.34']);
    for (const [total, n] of [['100', 3], ['0.05', 2], ['999.99', 7], ['1234.56', 60], ['10', 12]]) {
      const partes = Array.from({ length: n }, (_, i) => parcela(total, i + 1, n).valores.c_valor);
      expect([total, n, soma(partes)]).toEqual([total, n, Number(total).toFixed(2)]);
      expect(partes.every((v) => Number(v) >= 0)).toBe(true);
    }
  });

  it('a falta não se parcela, e a parcela não passa do número de vezes', () => {
    const falta = preparar({ c_tipo: 'o_falta', c_dias: '0.5', c_total: '60', c_parcelado: true, c_parcela: '2', c_parcelas: '3' });
    expect(falta).toMatchObject({ ok: true, valores: { c_valor: '60', c_parcelado: null, c_parcela: null, c_dias: '0.5' } });
    expect(parcela('100', 4, 3).erros.map((e) => e.mensagem)).toEqual(['A parcela não pode passar do número de vezes']);
    expect(parcela('100', 2, 3).avisos.map((e) => e.campo)).toEqual(['c_data']);
  });

  it('a lista de uma pessoa num mês soma só as parcelas daquele mês', () => {
    const registro = (i, pessoa, data, valores) => ({ id: `r${i}`, numero: i, situacao: 'aberto', criado_em: '2026-12-24T12:00:00.000Z', valores: { ...valores, c_pessoa: pessoa, c_data: data } });
    const registros = [
      ...['2026-12-24', '2027-01-01', '2027-02-01'].map((d, i) => registro(i + 1, ANA, d, parcela('300', i + 1, 3).valores)),
      registro(4, ANA, '2026-12-10', preparar({ c_total: '150.5' }).valores), registro(5, BIA, '2026-12-10', preparar({ c_total: '80' }).valores),
    ];
    const pedir = (filtros, grupos = null) => {
      const c = prepararConsulta(def, grupos, { filtros, com_totais: true });
      return c.ok ? consultarRegistros(def, registros, c.consulta, { limite: 50 }) : c;
    };
    const mes = (de, ate) => [{ campo: 'c_pessoa', op: 'igual', valor: ANA.id }, { campo: 'c_data', op: 'maior_igual', valor: de }, { campo: 'c_data', op: 'menor_igual', valor: ate }];
    expect(pedir(mes('2026-12-01', '2026-12-31')).totais.c_valor).toMatch(/^250\.50*$/);
    expect(pedir(mes('2027-01-01', '2027-01-31')).totais.c_valor).toMatch(/^100(\.0+)?$/);
    // Quem não vê valores não recebe a soma, nem consegue descobri-la filtrando ou ordenando.
    expect(pedir([], {}).totais).toEqual({});
    expect(pedir([{ campo: 'c_valor', op: 'maior_igual', valor: '1' }], {}).ok).toBe(false);
  });
});

describe('a linha do celular', () => {
  const linha = (grupos) => linhaDoCelular(def, listaDoModulo(def, grupos).colunas, { titulo: 'Ana · Compra', valores: S.valoresVisiveis(def, parcela('300', 1, 3, { c_data: '2026-12-10' }).valores, grupos) }).detalhe.replace(/\s/g, ' ');
  it('diz o dia, o valor do mês e do que se trata, sem números soltos; sem poder ver valores, só o dia e o assunto', () => {
    expect(linha(null)).toBe('10/12 · R$ 100,00 · Farmácia');
    expect(linha({})).toMatch(/^10\/12 · Farmácia/);
    expect(linha({})).not.toMatch(/100|300/);
  });
});

describe('os avisos', () => {
  const avisos = (v, grupos) => preparar(v, grupos).avisos.map((a) => a.mensagem);
  it('sem autorização avisa, e não impede; dano avisa sempre; falta, nunca', () => {
    expect(preparar({ c_total: '10', c_autorizado: false })).toMatchObject({ ok: true });
    expect(avisos({ c_total: '10', c_autorizado: false })[0]).toMatch(/autorize o desconto antes/);
    expect(avisos({ c_total: '10', c_autorizado: null })).toHaveLength(1);
    expect(avisos({ c_total: '10' })).toEqual([]);
    expect(avisos({ c_total: '10', c_tipo: 'o_dano', c_motivo: 'Vidro' })[0]).toMatch(/combinado antes/);
    expect(avisos({ c_total: '10', c_tipo: 'o_falta', c_autorizado: false })).toEqual([]);
  });
});

describe('quem não pode ver valores', () => {
  it('lança mesmo assim, fica a pendência, e nada do que recebe traz o valor nem a foto do papel', () => {
    const r = preparar({}, {});
    expect([r.ok, r.pendencias.map((p) => p.campo)]).toEqual([true, ['c_total']]);
    expect(preparar({ c_total: '10' }, {}).erros[0].codigo).toBe('sem_permissao_campo');
    const cheio = { ...parcela('300', 1, 3).valores, c_fotos: [{ arquivo_id: 'a1', nome: 'vale.jpg', mime: 'image/jpeg', tamanho: 10 }] };
    const visto = S.valoresVisiveis(def, cheio, {});
    for (const id of ['c_total', 'c_valor', 'c_fotos']) expect(Object.hasOwn(visto, id)).toBe(false);
    expect(S.buscaDoRegistro(def, cheio, 1)).not.toMatch(/300|100/);
    expect(fonteDoModulo({ id: 'm1', versao: 1, documento: def }, {}).campos.map((c) => c.id)).not.toEqual(expect.arrayContaining(['c_valor']));
  });
  it('relatório e painel só têm o desconto do mês: o valor cheio e o número da parcela somariam errado', () => {
    const { data, campos } = fonteDoModulo({ id: 'm1', versao: 1, documento: def }, null);
    expect(data).toBe('c_data');
    expect(campos.filter((c) => ['c_valor', 'c_total', 'c_parcela', 'c_parcelas', 'c_dias'].includes(c.id)).map((c) => c.id)).toEqual(['c_valor']);
  });
});

it('não pede nada a outro módulo, e a primeira tela só mostra o que existe', () => {
  expect(S.problemasDoModelo(modelo, { catalogo })).toEqual([]);
  expect(def.integracoes).toBeUndefined();
  for (const { id } of VITRINE_DO_MAIKE) expect(MODELOS_DO_MAIKE.some((m) => m.id === id)).toBe(true);
  expect(VITRINE_DO_MAIKE).toHaveLength(6);
});

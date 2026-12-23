/** D-PROD-789 — o núcleo de duplicar, de quem aponta para um módulo e do histórico em palavras. Dados inventados. */
import { describe, expect, it } from 'vitest';
import { passoNaTela } from '@/domain/makStudio/historico';
import { copiaDoRegistro, criarUsoDoStudio, podeIncluirLigado, prepararRegistro, quemAponta } from '../../compartilhado/makStudio/index.js';

const DEF = {
  formato: 1, tipo: 'modulo', nome: 'Ordem', titulo: [], grupos_acesso: [{ id: 'g', nome: 'G' }],
  campos: [
    { id: 'c_n', tipo: 'numero_automatico', rotulo: 'Número' }, { id: 'c_dia', tipo: 'data', rotulo: 'Dia', padrao: 'hoje' }, { id: 'c_prazo', tipo: 'data', rotulo: 'Prazo' },
    { id: 'c_autor', tipo: 'vinculo', alvo: 'usuario', rotulo: 'Autor', padrao: 'usuario_atual' },
    { id: 'c_maquina', tipo: 'vinculo', alvo: 'bem_patrimonial', rotulo: 'Máquina' }, { id: 'c_placa', tipo: 'texto_curto', rotulo: 'Placa', copiado_de: { vinculo: 'c_maquina', dado: 'placa' } },
    { id: 'c_comb', tipo: 'vinculo', alvo: 'produto', rotulo: 'Combustível', restrito_por: { vinculo: 'c_maquina', lista: 'combustiveis' } },
    { id: 'c_pecas', tipo: 'vinculo', alvo: 'produto', rotulo: 'Peças', multiplo: true },
    { id: 'c_tipo', tipo: 'lista', rotulo: 'Tipo', opcoes: [{ id: 'a', rotulo: 'A' }, { id: 'b', rotulo: 'B', inativa: true }] },
    { id: 'c_marcas', tipo: 'lista_multipla', rotulo: 'Marcas', opcoes: [{ id: 'a', rotulo: 'A' }, { id: 'b', rotulo: 'B', inativa: true }] },
    { id: 'c_etapa', tipo: 'lista', rotulo: 'Etapa', opcoes: [{ id: 'e1', rotulo: 'Um' }, { id: 'e2', rotulo: 'Dois' }] },
    { id: 'c_fixo', tipo: 'texto_curto', rotulo: 'Fixo', padrao: 'x' }, { id: 'c_trava', tipo: 'texto_curto', rotulo: 'Trava', padrao: 'y', somente_leitura: true },
    { id: 'c_segredo', tipo: 'texto_curto', rotulo: 'Segredo', grupo_acesso: 'g' }, { id: 'c_velho', tipo: 'texto_curto', rotulo: 'Velho', aposentado: true },
    { id: 'c_foto', tipo: 'foto', rotulo: 'Foto' }, { id: 'c_ass', tipo: 'assinatura', rotulo: 'Assinatura' }, { id: 'c_gps', tipo: 'gps', rotulo: 'Onde' }, { id: 'c_ok', tipo: 'sim_nao', rotulo: 'Ok' },
    { id: 'c_itens', tipo: 'subtabela', rotulo: 'Itens', campos: [{ id: 'i_p', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto' }, { id: 'i_q', tipo: 'decimal', rotulo: 'Quantidade', casas: 1 }] },
    { id: 'c_total', tipo: 'totalizador', rotulo: 'Total', casas: 1, total: { itens: 'c_itens', campo: 'i_q' } },
  ],
  fluxo: { etapas: { campo: 'c_etapa', inicial: 'e1' } },
};
const VALORES = {
  c_dia: '2026-01-01', c_prazo: '2026-01-09', c_autor: { id: 'u9', rotulo: 'Outro' }, c_maquina: { id: 'm1', rotulo: 'Trator' }, c_placa: 'VELHA', c_comb: { id: 'p1', rotulo: 'Diesel' },
  c_pecas: [{ id: 'p2', rotulo: 'Filtro' }, { id: 'p3', rotulo: 'Correia' }], c_tipo: 'b', c_marcas: ['a', 'b'], c_etapa: 'e2', c_fixo: null, c_trava: 'outro', c_segredo: 'oculto', c_velho: 'v',
  c_foto: [{ arquivo_id: 'f' }], c_ass: [{ arquivo_id: 's' }], c_gps: { lat: 1, lng: 2 }, c_ok: false, c_itens: [{ linha_id: 'l1', valores: { i_p: { id: 'p3', rotulo: 'Correia' }, i_q: '2' } }, { linha_id: 'l2', valores: { i_p: { id: 'p1', rotulo: 'Diesel' }, i_q: '1.5' } }], c_total: '3.5',
};
const maquina = (extra = {}) => ({ id: 'm1', rotulo: 'Trator novo', ativo: true, dados: { placa: 'NOVA' }, listas: { combustiveis: ['p1'] }, ...extra });
const produto = (id, rotulo) => ({ id, rotulo, ativo: true, dados: {}, listas: {} });
const PRODUTOS = [produto('p1', 'Diesel'), produto('p2', 'Filtro')];
let listas;
const uso = (o = {}) => { let n = 0; return criarUsoDoStudio(/** @type {any} */ ({ online: () => true, novoId: () => `novo-${(n += 1)}`, opcoes: async ({ campo_id }) => listas[campo_id] ?? null, ...o })); };
const M = (grupos = null) => /** @type {any} */ ({ id: 'm', tipo: 'modulo', versao: 1, acoes: ['visualizar', 'novo'], documento: DEF, grupos });
const Q = /** @type {any} */ ({ empresa_id: 'e', ambiente: 'real', hoje: '2026-12-23', usuario: { id: 'u1', rotulo: 'Ana' } });
const cheias = (o = {}) => ({ c_maquina: { itens: [maquina()], completo: true }, c_comb: { itens: PRODUTOS, completo: true }, c_pecas: { itens: PRODUTOS, completo: true }, 'c_itens.i_p': { itens: PRODUTOS, completo: true }, ...o });

describe('duplicar', () => {
  it('copia o que serve e começa de novo o que é só daquele registro', async () => {
    listas = cheias();
    const { entrada, copias, sairam } = await uso().duplicar(M({}), Q, { valores: VALORES });
    expect(entrada).toEqual({
      c_prazo: '2026-01-09', c_maquina: { id: 'm1', rotulo: 'Trator novo' }, c_comb: { id: 'p1', rotulo: 'Diesel' }, c_pecas: [{ id: 'p2', rotulo: 'Filtro' }], c_tipo: null, c_marcas: ['a'], c_fixo: null, c_ok: false,
      c_itens: [{ linha_id: 'novo-1', valores: { i_p: null, i_q: '2' } }, { linha_id: 'novo-2', valores: { i_p: { id: 'p1', rotulo: 'Diesel' }, i_q: '1.5' } }],
    });
    expect(copias).toEqual({ c_placa: 'NOVA' });
    expect(sairam.sort()).toEqual(['Marcas', 'Peças', 'Produto', 'Tipo']);
    // Pronto para salvar por quem não vê o campo restrito, com o que o módulo preenche sozinho.
    const r = prepararRegistro(DEF, entrada, { grupos: {}, hoje: Q.hoje, agora: '2026-12-23T12:00:00.000Z', usuario: Q.usuario, copias });
    expect(r.erros).toEqual([]);
    expect(r.valores).toMatchObject({ c_dia: '2026-12-23', c_autor: { id: 'u1' }, c_etapa: 'e1', c_trava: 'y', c_placa: 'NOVA', c_total: '3.5', c_foto: null, c_segredo: null });
  });
  it('sem a máquina, sai também o que dependia dela; o que ela não aceita mais, também', async () => {
    listas = cheias({ c_maquina: { itens: [], completo: true } });
    let r = await uso().duplicar(M(), Q, { valores: VALORES });
    expect(r.entrada).toMatchObject({ c_maquina: null, c_comb: null, c_segredo: 'oculto' });
    expect(r.sairam).toEqual(expect.arrayContaining(['Máquina', 'Combustível']));
    expect(r.copias).toEqual({});
    listas = cheias({ c_maquina: { itens: [maquina({ listas: { combustiveis: ['p7'] } })], completo: true } });
    r = await uso().duplicar(M(), Q, { valores: VALORES });
    expect(r.entrada).toMatchObject({ c_maquina: { id: 'm1' }, c_comb: null });
  });
  it('cadastro maior que a lista é procurado pelo nome; sem internet nem cópia, fica como está', async () => {
    const pedidos = [];
    const opcoes = async ({ campo_id, busca }) => { pedidos.push([campo_id, busca]); return campo_id !== 'c_pecas' ? cheias()[campo_id] : busca === 'Correia' ? { itens: [produto('p3', 'Correia')], completo: true } : { itens: [], completo: Boolean(busca) }; };
    let r = await uso({ opcoes }).duplicar(M(), Q, { valores: VALORES });
    expect(r.entrada.c_pecas).toEqual([{ id: 'p3', rotulo: 'Correia' }]);
    expect(pedidos).toContainEqual(['c_pecas', 'Filtro']);
    r = await uso({ online: () => false, opcoes: async () => null }).duplicar(M(), Q, { valores: VALORES });
    expect(r.entrada).toMatchObject({ c_maquina: VALORES.c_maquina, c_comb: VALORES.c_comb, c_pecas: VALORES.c_pecas });
    expect(r.copias).toEqual({ c_placa: 'VELHA' });
    expect(copiaDoRegistro(DEF, {}, { grupos: null, novoId: () => 'x', hoje: () => undefined })).toMatchObject({ entrada: { c_fixo: null }, sairam: [] });
  });
});

describe('quem aponta para um módulo', () => {
  const de = (campos, acoes = ['visualizar', 'novo'], grupos = null) => /** @type {any} */ ({ id: 'b', tipo: 'modulo', versao: 1, acoes, grupos, documento: { nome: 'B', campos } });
  const V = { id: 'c_v', tipo: 'vinculo', alvo: 'modulo:a', rotulo: 'A' };
  it('cada campo vivo à vista é uma ligação; o de outro alvo, o retirado, o que não se vê e o aplicativo, não', () => {
    const achados = quemAponta('a', [de([V, { ...V, id: 'c_w' }, { ...V, id: 'c_x', alvo: 'modulo:z' }, { ...V, id: 'c_y', aposentado: true }, { id: 'c_o', tipo: 'vinculo', rotulo: 'A', oculto: true }]), /** @type {any} */ ({ id: 'app', tipo: 'aplicativo', documento: { itens: [] } })]);
    expect(achados.map((x) => x.campo.id)).toEqual(['c_v', 'c_w']);
  });
  it('só inclui quem pode criar lá e preencher a ligação', () => {
    const pode = (campo, ...o) => podeIncluirLigado({ campo, modulo: de([campo], ...o) });
    expect(pode(V)).toBe(true);
    expect(pode(V, ['visualizar'])).toBe(false);
    expect(pode({ ...V, somente_leitura: true })).toBe(false);
    expect(pode({ ...V, grupo_acesso: 'g' }, undefined, { g: 'ver' })).toBe(false);
  });
});

describe('o histórico em palavras', () => {
  const passo = (mudancas, o = {}) => passoNaTela(DEF, /** @type {any} */ ({ id: '1', feito: 'alterar', quem: 'Ana', em: '2026-12-23T12:00:00.000Z', feito_em: null, motivo: null, mudancas, ...o }));
  it('item a item: o que entrou, o que saiu e o que mudou dentro dele', () => {
    const [l1, l2] = VALORES.c_itens;
    const { titulo, linhas } = passo([{ campo: 'c_itens', de: [l1, l2], para: [{ ...l1, valores: { ...l1.valores, i_q: '5' } }, { linha_id: 'l3', valores: { i_p: { id: 'p2', rotulo: 'Filtro' }, i_q: '1' } }] }]);
    expect(titulo).toBe('Ana mudou');
    expect(linhas).toEqual(['Itens, item 1, Quantidade: 2,0 → 5,0', 'Itens: entrou Filtro, 1,0', 'Itens: saiu Diesel, 1,5']);
  });
  it('vazio, o que não se lê, a foto trocada, o campo que não existe mais e o que chegou depois', () => {
    const { linhas, quando } = passo([{ campo: 'c_prazo', de: null, para: '2026-01-09' }, { campo: 'c_fixo', de: null, para: null, sem_valor: true }, { campo: 'c_foto', de: [{ arquivo_id: 'a' }], para: [{ arquivo_id: 'b' }] }, { campo: 'sumiu', de: 'x', para: 'y' }], { feito_em: '2026-12-22T09:00:00.000Z' });
    expect(linhas).toEqual(['Prazo: vazio → 09/01/2026', 'Fixo mudou', 'Foto mudou']);
    expect(quando).toMatch(/^22\/12\/2026.* no aparelho, recebido em 23\/12\/2026/);
  });
});

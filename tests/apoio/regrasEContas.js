/**
 * D-PROD-784 — condições e contas que a tela monta, com o resultado certo escrito à mão. As mesmas valem na tela, no aparelho
 * sem internet, no serviço em memória (smoke) e no servidor com PostgreSQL (backend). Dados inventados.
 */
export const HOJE = '2026-12-22';
export const CAMPOS = [
  { id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome' }, { id: 'c_obs', tipo: 'observacoes', rotulo: 'Observações' },
  { id: 'c_tipo', tipo: 'lista', rotulo: 'Tipo', opcoes: [{ id: 'o_1', rotulo: 'Diesel' }, { id: 'o_2', rotulo: 'Etanol' }, { id: 'o_3', rotulo: 'Arla' }] },
  { id: 'c_pago', tipo: 'sim_nao', rotulo: 'Pago' },
  { id: 'c_bruto', tipo: 'peso', rotulo: 'Peso bruto' }, { id: 'c_tara', tipo: 'peso', rotulo: 'Tara' }, { id: 'c_carga', tipo: 'peso', rotulo: 'Carga', unidade: 't' },
  { id: 'c_preco', tipo: 'monetario', rotulo: 'Preço' }, { id: 'c_frete', tipo: 'monetario', rotulo: 'Frete' }, { id: 'c_taxa', tipo: 'percentual', rotulo: 'Comissão' }, { id: 'c_prazo', tipo: 'inteiro', rotulo: 'Prazo' },
  { id: 'c_entrada', tipo: 'data', rotulo: 'Entrada' }, { id: 'c_saida', tipo: 'data', rotulo: 'Saída' }, { id: 'c_hora', tipo: 'hora', rotulo: 'Hora' },
  { id: 'c_origem', tipo: 'vinculo', alvo: 'local_estoque', rotulo: 'Origem' }, { id: 'c_destino', tipo: 'vinculo', alvo: 'local_estoque', rotulo: 'Destino' },
];
const c = (campo) => ({ campo });
const n = (valor) => ({ valor });
const op = (nome, ...args) => ({ op: nome, args });
const r = (campo, oper, valor) => (valor === undefined ? { campo, op: oper } : { campo, op: oper, valor });
const zero = (x) => op('se_vazio', x, n('0'));

export const VALORES = {
  c_nome: 'Fazenda Boa Vista', c_tipo: 'o_1', c_bruto: '1500', c_tara: '500', c_carga: '2', c_preco: '10', c_taxa: '5', c_prazo: '30', c_entrada: '2026-12-01', c_saida: '2026-12-29', c_hora: '08:30',
};
/** A condição, como se lê e se vale com `VALORES`. @type {Array<[any, string, boolean]>} */
export const CONDICOES = [
  [r('c_nome', 'igual', 'fazenda boa vista'), 'Nome é fazenda boa vista', true],
  [r('c_nome', 'contem', 'boa'), 'Nome contém boa', true],
  [r('c_nome', 'comeca_com', 'Boa'), 'Nome começa com Boa', false],
  [r('c_obs', 'vazio'), 'Observações sem preencher', true],
  [r('c_tipo', 'em', ['o_1', 'o_2']), 'Tipo é Diesel ou Etanol', true],
  [r('c_tipo', 'nao_em', ['o_1', 'o_2', 'o_3']), 'Tipo não é Diesel, Etanol ou Arla', false],
  // Ninguém tocou no interruptor: conta como "Não".
  [r('c_pago', 'diferente', true), 'Pago é Não', true],
  [r('c_pago', 'igual', true), 'Pago é Sim', false],
  [r('c_bruto', 'entre', ['1000', '1500']), 'Peso bruto entre 1.000 e 1.500', true],
  [r('c_bruto', 'maior', c('c_tara')), 'Peso bruto acima de Tara', true],
  [r('c_prazo', 'menor_igual', '29'), 'Prazo até 29', false],
  [r('c_entrada', 'menor', c('c_saida')), 'Entrada antes de Saída', true],
  [r('c_entrada', 'igual', { hoje: true }), 'Entrada é hoje', false],
  [r('c_entrada', 'maior_igual', { hoje: true, dias: -30 }), 'Entrada a partir de hoje menos 30 dias', true],
  [r('c_entrada', 'maior', '2026-12-10'), 'Entrada depois de 10/12/2026', false],
  [r('c_saida', 'entre', [{ hoje: true }, { hoje: true, dias: 7 }]), 'Saída nos próximos 7 dias', true],
  [r('c_saida', 'entre', [{ hoje: true, dias: -5 }, { hoje: true }]), 'Saída nos últimos 5 dias', false],
  [r('c_saida', 'entre', ['2026-12-28', '2026-12-31']), 'Saída entre 28/12/2026 e 31/12/2026', true],
  [r('c_hora', 'igual', '08:30'), 'Hora é 08:30', true],
  [r('c_origem', 'diferente', c('c_destino')), 'Origem não é Destino', true],
  [{ ou: [r('c_preco', 'maior', '100'), { e: [r('c_tipo', 'igual', 'o_1'), r('c_bruto', 'maior', '1000')] }] }, 'Preço acima de R$ 100,00 ou (Tipo é Diesel e Peso bruto acima de 1.000)', true],
  [{ e: [r('c_nome', 'nao_vazio'), { ou: [r('c_pago', 'igual', true), r('c_tara', 'maior', '900')] }] }, 'Nome preenchido e (Pago é Sim ou Tara acima de 900)', false],
];
/** A conta, como se lê e o resultado com `VALORES` (nulo = fica vazia). @type {Array<[any, string, string|null]>} */
export const CONTAS = [
  [op('multiplicar', op('subtrair', c('c_bruto'), c('c_tara')), n('0.5')), '(Peso bruto − Tara) × 0,5', '500'],
  [op('subtrair', c('c_bruto'), op('somar', c('c_tara'), n('100'))), 'Peso bruto − (Tara + 100)', '900'],
  [op('somar', op('converter', c('c_carga')), c('c_bruto')), '(Carga em kg) + Peso bruto', '3500'],
  [op('somar', zero(c('c_preco')), zero(c('c_frete'))), 'Preço + Frete (campo vazio vale zero)', '10'],
  [op('somar', c('c_preco'), zero(c('c_frete'))), 'Preço + Frete (vazio vale zero)', '10'],
  [op('somar', c('c_preco'), c('c_frete')), 'Preço + Frete', null],
  [op('dividir', op('multiplicar', c('c_preco'), n('12.5')), n('100')), '12,5% de Preço', '1.25'],
  [op('dividir', op('multiplicar', c('c_preco'), c('c_taxa')), n('100')), 'Preço × Comissão ÷ 100', '0.5'],
  [op('percentual', c('c_tara'), c('c_bruto')), 'quanto por cento Tara é de Peso bruto', '33.33'],
  [op('dias_entre', c('c_entrada'), { hoje: true }), 'dias de Entrada até hoje', '21'],
  [op('dias_entre', { hoje: true }, op('somar_dias', c('c_entrada'), c('c_prazo'))), 'dias de hoje até (Entrada mais Prazo dias)', '9'],
  [op('minimo', c('c_bruto'), c('c_tara'), n('700')), 'o menor entre Peso bruto, Tara e 700', '500'],
  [op('maximo', op('subtrair', c('c_bruto'), c('c_tara')), n('0')), 'o maior entre (Peso bruto − Tara) e 0', '1000'],
  [{ op: 'arredondar', args: [op('dividir', c('c_bruto'), n('700'))], casas: 1 }, '(Peso bruto ÷ 700) com 1 casa', '2.1'],
  [{ op: 'se', condicao: { ou: [r('c_tipo', 'igual', 'o_2'), r('c_bruto', 'maior', '1000')] }, args: [op('multiplicar', c('c_preco'), n('2')), c('c_preco')] }, 'se Tipo é Etanol ou Peso bruto acima de 1.000, Preço × 2; senão, Preço', '20'],
];
CONTAS[2][0].args[0].para = 'kg';

/** O módulo com tudo isso: cada condição numa regra (avisa), num campo que aparece e na aprovação; cada conta num campo. */
export const moduloDeRegras = () => ({
  formato: 1, tipo: 'modulo', nome: 'Carga', categoria: 'outros', titulo: ['c_nome'],
  campos: [
    ...CAMPOS,
    ...CONDICOES.map(([cond], i) => ({ id: `c_so_se${i}`, tipo: 'texto_curto', rotulo: `Só se ${i}`, padrao: 'aparece', visivel_se: cond })),
    ...CONTAS.map(([formula], i) => ({ id: `c_conta${i}`, tipo: 'formula', rotulo: `Conta ${i}`, formula })),
  ],
  regras: CONDICOES.map(([quando], i) => ({ id: `r_${i}a`, quando, entao: 'avisar', mensagem: `Regra ${i}` })),
  fluxo: { confirmacao: true, aprovacao: { quando: CONDICOES[20][0] } },
});
/** O que tem de sair, em qualquer lugar: quais regras avisam, quais campos aparecem e o que cada conta dá. */
export const ESPERADO = Object.freeze({
  avisos: CONDICOES.flatMap(([, , vale], i) => (vale ? [`Regra ${i}`] : [])),
  aparecem: CONDICOES.flatMap(([, , vale], i) => (vale ? [`c_so_se${i}`] : [])),
  contas: CONTAS.map(([, , resultado]) => resultado),
});
/** O mesmo recorte dos valores de um registro, venha de onde vier. @param {Record<string, any>} valores */
export const recorte = (valores) => ({
  aparecem: CONDICOES.flatMap((_, i) => (valores[`c_so_se${i}`] ? [`c_so_se${i}`] : [])),
  contas: CONTAS.map((_, i) => valores[`c_conta${i}`] ?? null),
});

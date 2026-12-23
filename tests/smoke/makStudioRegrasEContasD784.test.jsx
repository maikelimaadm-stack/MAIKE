/** D-PROD-784 — regras e contas completas: o que a tela monta, como se lê e o mesmo resultado na tela, no aparelho e no servidor. Dados inventados. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AbaRegras from '@/components/makStudio/AbaRegras';
import ContaDoCampo, { contaNaTela, contaPronta } from '@/components/makStudio/ContaDoCampo';
import JanelaDoCampo from '@/components/makStudio/JanelaDoCampo';
import { UM_NUMERO, arvoreDaConta, camposDaCondicao, camposParaConta, condicaoNaTela, condicaoPronta, contaEmPalavras, contaVazia, converterNaConta, escolhaDaCondicao, medidaDaConta, numeroNaEdicao, operadoresDoCampo, outrosParaComparar, parcelasDaConta } from '@/domain/makStudio/montagem';
import { aprovacaoEmPalavras, condicaoEmPalavras } from '@/domain/makStudio/textosDoStudio';
import * as S from '../../compartilhado/makStudio/index.js';
import { OPERACOES_COMUNS, OPERACOES_DO_MODULO, aplicarNaDefinicao } from '../../compartilhado/makStudio/alteracoes.js';
import { comOsDoAparelho, montarEnvio } from '../../compartilhado/makStudio/aparelho.js';
import { conferirModulo } from '../../compartilhado/makStudio/definicao.js';
import { CATALOGO_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/maike.js';
import { formularioDoRegistro } from '../../compartilhado/makStudio/tela.js';
import { avaliarFormula, validarFormula } from '../../compartilhado/plataforma/index.js';
import { CAMPOS, CONDICOES, CONTAS, ESPERADO, HOJE, VALORES, moduloDeRegras, recorte } from '../apoio/regrasEContas.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';

afterEach(cleanup);
/** O valor em dinheiro sai com espaço que não quebra. */
const liso = (s) => s.replace(/\u00a0/g, ' ');
const daTelaParaTela = (cond, campos = CAMPOS) => condicaoPronta(condicaoNaTela(cond, campos), campos);
const contaDeVolta = (arvore) => arvoreDaConta(contaPronta(contaNaTela(parcelasDaConta(arvore), numeroNaEdicao)));

describe('a condição', () => {
  it.each(CONDICOES)('vai para a tela, volta igual e se lê: %j', (cond, frase) => {
    expect(daTelaParaTela(cond)).toEqual(cond);
    expect(liso(condicaoEmPalavras(cond, CAMPOS))).toBe(frase);
  });
  it('a de uma comparação só continua abrindo como antes, com o número como está guardado', () => {
    expect(escolhaDaCondicao({ campo: 'c_bruto', op: 'maior', valor: '1000.5' }, CAMPOS)).toEqual({ campo: 'c_bruto', op: 'maior', valor: '1000.5' });
    expect(condicaoPronta({ campo: 'c_bruto', op: 'maior', valor: '1.000,5' }, CAMPOS)).toEqual({ campo: 'c_bruto', op: 'maior', valor: '1000.5' });
  });
  it('a que a tela não monta volta nula, e ainda assim se lê', () => {
    const tres = { e: [{ ou: [{ e: [CONDICOES[0][0], CONDICOES[1][0]] }, CONDICOES[3][0]] }, CONDICOES[7][0]] };
    for (const cond of [tres, { nao: CONDICOES[0][0] }, { campo: 'c_origem', op: 'igual', valor: 'loc_1' }, { campo: 'c_sumiu', op: 'vazio' }, { campo: 'c_bruto', op: 'maior', valor: '1.123456789' }]) expect(condicaoNaTela(cond, CAMPOS)).toBeNull();
    expect(condicaoEmPalavras(tres, CAMPOS)).toBe('((Nome é fazenda boa vista e Nome contém boa) ou Observações sem preencher) e Pago é Sim');
    expect(condicaoEmPalavras({ nao: CONDICOES[7][0] }, CAMPOS)).toBe('não vale (Pago é Sim)');
    expect(condicaoEmPalavras({ campo: 'c_origem', op: 'igual', valor: 'loc_1' }, CAMPOS)).toBe('Origem é um cadastro já escolhido');
  });
  it('com valor faltando não fica pronta; "entre" escrito ao contrário é posto em ordem', () => {
    for (const f of [{ campo: '', op: '', valor: '' }, { campo: 'c_bruto', op: 'maior', valor: '' }, { campo: 'c_tipo', op: 'em', valor: '', lista: [] }, { campo: 'c_saida', op: 'proximos_dias', valor: '0' }, { campo: 'c_bruto', op: 'maior', valor: '', com: 'campo' }]) expect(condicaoPronta(f, CAMPOS)).toBeNull();
    expect(condicaoPronta({ campo: 'c_bruto', op: 'entre', valor: '1.000', ate: '9' }, CAMPOS).valor).toEqual(['9', '1000']);
    expect(condicaoPronta({ campo: 'c_saida', op: 'proximos_dias', valor: '1.000' }, CAMPOS).valor[1]).toEqual({ hoje: true, dias: 1000 });
  });
  it('só se compara com outro campo da mesma medida, ou do mesmo cadastro', () => {
    const nomes = (id) => outrosParaComparar(CAMPOS.find((c) => c.id === id), CAMPOS).map((c) => c.id);
    expect([nomes('c_bruto'), nomes('c_carga'), nomes('c_preco'), nomes('c_entrada'), nomes('c_origem'), nomes('c_nome')]).toEqual([['c_tara'], [], ['c_frete'], ['c_saida'], ['c_destino'], []]);
    expect(operadoresDoCampo(CAMPOS.find((c) => c.id === 'c_origem')).map((o) => o.value)).toEqual(['nao_vazio', 'vazio']);
  });
  it('toda comparação oferecida o motor aceita', () => {
    const motor = S.motorDe(CAMPOS);
    const valores = { numero: '5', data: '2026-12-01', texto: 'a', texto_longo: 'a', hora: '08:00', opcao: 'o_1', logico: 'sim' };
    for (const c of CAMPOS) for (const { value: op } of operadoresDoCampo(c, CAMPOS)) {
      const base = S.tipoDe(c.tipo).base;
      const f = { campo: c.id, op, valor: /_dias$/.test(op) ? '3' : valores[base], ate: valores[base], lista: ['o_1'], ...(base === 'vinculo' ? { com: 'campo', outro: outrosParaComparar(c, CAMPOS)[0].id } : {}) };
      expect(motor.conferirCondicao(condicaoPronta(f, CAMPOS)).erros, `${c.id} ${op}`).toEqual([]);
    }
  });
});

describe('a conta', () => {
  it.each(CONTAS)('vai para a tela, volta igual e se lê: %j', (conta, frase) => {
    expect(contaDeVolta(conta)).toEqual(conta);
    expect(contaEmPalavras(conta, CAMPOS)).toBe(frase);
  });
  it('a que a tela não monta fica em palavras', () => {
    const itens = { id: 'c_itens', tipo: 'subtabela', rotulo: 'Itens', campos: [{ id: 'c_valor', tipo: 'monetario', rotulo: 'Valor' }] };
    const soma = { op: 'multiplicar', args: [{ agregar: 'soma', tabela: 'c_itens', valor: { campo: 'c_valor' } }, { valor: '2' }] };
    expect(parcelasDaConta(soma)).toBeNull();
    expect(contaEmPalavras(soma, [...CAMPOS, itens])).toBe('(soma de Valor em Itens) × 2');
    expect(contaEmPalavras({ op: 'se_vazio', args: [{ campo: 'c_frete' }, { campo: 'c_preco' }] }, CAMPOS)).toBe('Frete, ou Preço se estiver vazio');
  });
  it('unidades diferentes da mesma medida: diz qual, e converter resolve', () => {
    const casos = [
      [{ op: 'somar', args: [{ campo: 'c_bruto' }, { campo: 'c_carga' }] }, 'Peso bruto + (Carga em kg)', '3500'],
      [{ op: 'minimo', args: [{ campo: 'c_carga' }, { campo: 'c_bruto' }] }, 'o menor entre Carga e (Peso bruto em t)', '1.5'],
      [{ op: 'se', condicao: CONDICOES[0][0], args: [{ campo: 'c_carga' }, { op: 'somar', args: [{ campo: 'c_bruto' }, { campo: 'c_tara' }] }] }, 'se Nome é fazenda boa vista, Carga; senão, (Peso bruto + Tara) em t', '2'],
      [{ op: 'dividir', args: [{ campo: 'c_bruto' }, { campo: 'c_carga' }] }, 'Peso bruto ÷ (Carga em kg)', '0.75'],
    ];
    for (const [arvore, frase, resultado] of casos) {
      const { problema, troca } = medidaDaConta(arvore, CAMPOS);
      expect(problema).toMatch(/^".+" está em (kg|t), e o resto da conta em (kg|t)\. Converta para a mesma unidade\.$/);
      const nova = arvoreDaConta(converterNaConta(parcelasDaConta(arvore), troca.caminho, troca.para));
      expect(medidaDaConta(nova, CAMPOS)).not.toHaveProperty('problema');
      expect(contaEmPalavras(nova, CAMPOS)).toBe(frase);
      expect(Number(S.motorDe(CAMPOS, { hoje: HOJE }).calcular(nova, VALORES, 4).valor)).toBe(Number(resultado));
    }
    expect(medidaDaConta({ op: 'somar', args: [{ campo: 'c_bruto' }, { campo: 'c_preco' }] }, CAMPOS)).toEqual({ problema: 'Esses campos medem coisas diferentes e não se somam. Troque o sinal ou o campo.' });
    // Quem escreveu o fator já converteu.
    expect(medidaDaConta({ op: 'dividir', args: [{ campo: 'c_bruto' }, { op: 'multiplicar', args: [{ campo: 'c_carga' }, { valor: '1000' }] }] }, CAMPOS)).not.toHaveProperty('problema');
  });
  it('somar dias a uma data, no motor: só data com dias, e fora do calendário a conta falha sem derrubar nada', () => {
    const campos = { dia: { tipo: 'data' }, n: { tipo: 'decimal' }, kg: { tipo: 'decimal', grandeza: 'massa' } };
    const mais = (dias) => ({ op: 'somar_dias', args: [{ campo: 'dia' }, dias] });
    const calc = (dias, valores = {}) => avaliarFormula(mais(dias), { dia: '2026-12-30', ...valores }, { campos });
    expect([calc({ valor: '3' }).valor, calc({ valor: '-30.9' }).valor, calc({ campo: 'n' }, { n: '1.9' }).valor, calc({ campo: 'n' }).motivo]).toEqual(['2027-01-02', '2026-11-30', '2026-12-31', 'VALOR_AUSENTE']);
    expect(calc({ valor: '99999999999' })).toMatchObject({ ok: false, erro: { codigo: 'DATA_INVALIDA' } });
    expect(validarFormula(mais({ campo: 'kg' }), { campos }).erros[0].codigo).toBe('UNIDADE_INCOMPATIVEL');
    expect(validarFormula({ op: 'somar_dias', args: [{ campo: 'n' }, { campo: 'n' }] }, { campos }).erros[0].codigo).toBe('TIPO_INCOMPATIVEL');
    expect(validarFormula(mais({ valor: '1' }), { campos })).toMatchObject({ ok: true, tipo: 'data' });
  });
});

describe('o mesmo resultado em todo lugar', () => {
  const def = moduloDeRegras();
  const acoes = ['visualizar', 'novo', 'editar', 'confirmar', 'aprovar'];
  it('a definição se publica, também com a medida que a tela põe em cada conta', () => {
    expect(conferirModulo(def, { catalogo: CATALOGO_DO_MAIKE }).problemas).toEqual([]);
    const comMedida = (c) => (c.formula ? { ...c, ...Object.fromEntries(Object.entries(medidaDaConta(c.formula, def.campos)).filter(([, v]) => v)) } : c);
    expect(conferirModulo({ ...def, campos: def.campos.map(comMedida) }, { catalogo: CATALOGO_DO_MAIKE }).problemas).toEqual([]);
  });
  it('na tela, no aparelho sem internet e no servidor', async () => {
    const tela = formularioDoRegistro(def, { entrada: VALORES, contexto: { hoje: HOJE, agora: `${HOJE}T12:00:00.000Z` }, acoes });
    expect({ ...recorte(tela.valores), avisos: tela.avisos.map((a) => a.mensagem) }).toEqual(ESPERADO);
    expect(tela.pede_aprovacao).toBe(true);

    const servidor = criarServidorDoStudio({ agora: `${HOJE}T12:00:00.000Z` });
    const [id] = await servidor.semear({ pecas: [{ chave: 'modulo', documento: def }], ate: 'teste', alterado_em: `${HOJE}T12:00:00.000Z` });
    const { versao_teste: versao } = (await servidor.defs.abrir(servidor.EU, id)).definicao;
    const envio = montarEnvio({ acao: 'criar', modulo: { id, versao, documento: def }, empresa_id: 'emp-1', ambiente: 'teste', registro: { id: 'reg-1' }, valores: VALORES, agora: `${HOJE}T12:00:00.000Z`, aparelho: 'a1', usuario_id: 'u1' });
    const [guardado] = comOsDoAparelho(def, [], [{ operationId: 'op-1', payload: envio, estado: 'pendente', criado_em: `${HOJE}T12:00:00.000Z` }], { hoje: HOJE, online: false });
    expect(recorte(guardado.valores)).toEqual({ aparecem: ESPERADO.aparecem, contas: ESPERADO.contas });

    const { rotulo: _rotulo, ...comando } = envio;
    const { status, body } = await servidor.responder({ method: 'POST', path: '/studio/registros', query: new URLSearchParams(), body: { ...comando, operation_id: 'op-1' } });
    expect(status, JSON.stringify(body)).toBeLessThan(300);
    expect({ ...recorte(body.registro.valores), avisos: body.avisos.map((a) => a.mensagem) }).toEqual(ESPERADO);
    expect(body.registro.valores).toEqual(guardado.valores);
  });
});

// ── A tela ──
const clicar = (el) => act(async () => { fireEvent.click(el); });
const escolher = async (onde, rotulo, opcao, i = 0) => { await clicar(within(onde).getAllByRole('combobox', { name: rotulo })[i]); await clicar(await screen.findByRole('option', { name: opcao })); };
const digitar = (onde, testId, value, i = 0) => fireEvent.change(within(onde).getAllByTestId(testId)[i], { target: { value } });
const modulo = (mais = {}) => ({ formato: 1, tipo: 'modulo', nome: 'Carga', categoria: 'outros', titulo: [], campos: CAMPOS, ...mais });
/** A aba Regras com um módulo de verdade por trás. */
const abrirRegras = (def) => {
  const estado = { def };
  const mudar = vi.fn(async (_parte, alteracoes) => {
    const r = aplicarNaDefinicao(estado.def, alteracoes, { operacoes: { ...OPERACOES_COMUNS, ...OPERACOES_DO_MODULO } });
    if (!r.ok) return r.problemas[0].mensagem;
    estado.def = r.definicao; ver.rerender(aba());
    return null;
  });
  const aba = () => <AbaRegras mesa={/** @type {any} */ ({ modulo: estado.def, mudar, guardando: false, efeitosLigados: [] })} />;
  const ver = render(aba());
  return { estado, mudar };
};
const janela = () => screen.findByTestId('studio-janela-limite');
const salvar = async (j) => clicar(within(j).getByRole('button', { name: 'Salvar' }));

describe('a aba Regras', () => {
  it('monta uma regra com grupo, escolhe onde a mensagem aparece, e depois a muda', async () => {
    const { estado } = abrirRegras(modulo());
    await clicar(screen.getByRole('button', { name: /Nova regra/ }));
    let j = await janela();
    digitar(j, 'studio-condicao-valor', '1.000');
    await clicar(within(j).getByTestId('studio-condicao-mais'));
    await escolher(j, 'Precisa valer', 'Qualquer uma delas');
    await escolher(j, 'Quando o campo', 'Pago', 1);
    await escolher(j, 'Valor', 'Não');
    await clicar(within(j).getByTestId('studio-condicao-grupo'));
    await escolher(j, 'Quando o campo', 'Entrada', 2);
    await escolher(j, 'Quando o campo', 'Tipo', 3);
    await salvar(j);
    expect(j).toHaveTextContent('Complete as condições: falta escolher ou escrever um valor.');
    await escolher(j, 'Valor', 'Diesel', 1);
    expect(within(j).getByTestId('studio-condicao-frase')).toHaveTextContent('Peso bruto acima de 1.000 ou Pago é Não ou (Entrada é hoje e Tipo é Diesel)');
    await escolher(j, 'O que fazer', 'Não deixar salvar');
    await escolher(j, 'Onde a mensagem aparece', 'Observações');
    digitar(j, 'studio-regra-mensagem', 'Confira a carga');
    await salvar(j);
    const quando = { ou: [{ campo: 'c_bruto', op: 'maior', valor: '1000' }, { campo: 'c_pago', op: 'diferente', valor: true }, { e: [{ campo: 'c_entrada', op: 'igual', valor: { hoje: true } }, { campo: 'c_tipo', op: 'igual', valor: 'o_1' }] }] };
    const [regra] = estado.def.regras;
    expect(regra).toEqual({ id: regra.id, quando, entao: 'recusar', mensagem: 'Confira a carga', campo: 'c_obs' });

    await clicar(screen.getByRole('button', { name: 'Opções da regra Confira a carga' }));
    await clicar(await screen.findByRole('menuitem', { name: 'Mudar' }));
    j = await janela();
    await escolher(j, 'O que fazer', 'Só avisar');
    await clicar(within(j).getByRole('button', { name: 'Tirar: Condição 2' }));
    await escolher(j, 'Onde a mensagem aparece', 'No alto do registro');
    await salvar(j);
    expect(estado.def.regras).toEqual([{ id: regra.id, quando: { ou: [quando.ou[0], quando.ou[2]] }, entao: 'avisar', mensagem: 'Confira a carga' }]);
  });
  it('a condição que a tela não monta fica intacta quando só a mensagem muda', async () => {
    const quando = { nao: { campo: 'c_pago', op: 'igual', valor: true } };
    const { estado, mudar } = abrirRegras(modulo({ regras: [{ id: 'r_1a', quando, entao: 'avisar', mensagem: 'Falta pagar', campo: 'c_pago' }] }));
    const abrir = async () => { await clicar(screen.getByRole('button', { name: /Opções da regra/ })); await clicar(await screen.findByRole('menuitem', { name: 'Mudar' })); return janela(); };
    let j = await abrir();
    expect(within(j).getByTestId('studio-condicao-propria')).toHaveTextContent('não vale (Pago é Sim). Foi montada pela conversa ou por um modelo e continua como está.');
    await salvar(j);
    expect(mudar).not.toHaveBeenCalled();
    j = await abrir();
    digitar(j, 'studio-regra-mensagem', 'Ainda não foi pago');
    await salvar(j);
    expect(estado.def.regras).toEqual([{ id: 'r_1a', quando, entao: 'avisar', mensagem: 'Ainda não foi pago', campo: 'c_pago' }]);
  });
  it('no celular, a mesma janela abre a regra com grupo e guarda o que mudou', async () => {
    const antes = window.matchMedia;
    window.matchMedia = /** @type {any} */ ((q) => ({ matches: /max-width/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
    try {
      const { estado } = abrirRegras(modulo({ regras: [{ id: 'r_1a', quando: CONDICOES[20][0], entao: 'avisar', mensagem: 'Confira' }] }));
      await clicar(screen.getByRole('button', { name: 'Opções da regra Confira' }));
      await clicar(await screen.findByRole('menuitem', { name: 'Mudar' }));
      const j = await janela();
      expect(within(j).getByTestId('studio-condicao-frase')).toHaveTextContent('ou (Tipo é Diesel e Peso bruto acima de 1.000)');
      digitar(j, 'studio-condicao-valor', '250');
      await salvar(j);
      expect(estado.def.regras[0].quando).toEqual({ ou: [{ campo: 'c_preco', op: 'maior', valor: '250' }, CONDICOES[20][0].ou[1]] });
    } finally { window.matchMedia = antes; }
  });
  it('sem campo de número também há regra, e a mensagem vazia vira a condição em palavras', async () => {
    const { estado } = abrirRegras(modulo({ campos: [CAMPOS[0]] }));
    await clicar(screen.getByRole('button', { name: /Nova regra/ }));
    const j = await janela();
    await escolher(j, 'Quando o campo', 'Nome');
    await escolher(j, 'Comparação', 'Estiver sem preencher');
    await salvar(j);
    expect(estado.def.regras).toMatchObject([{ quando: { campo: 'c_nome', op: 'vazio' }, mensagem: 'Nome sem preencher', campo: 'c_nome' }]);
  });
  it('aprovação: por qualquer condição, sempre ou nunca', async () => {
    const { estado } = abrirRegras(modulo());
    await clicar(screen.getByRole('button', { name: 'Pedir aprovação' }));
    let j = await janela();
    await escolher(j, 'Quando o campo', 'Tipo');
    await escolher(j, 'Comparação', 'For um destes');
    await clicar(within(j).getByRole('combobox', { name: /^Valor/ }));
    await clicar(await screen.findByRole('checkbox', { name: 'Diesel' }));
    await clicar(await screen.findByRole('checkbox', { name: 'Arla' }));
    await salvar(j);
    expect(estado.def.fluxo).toEqual({ confirmacao: true, aprovacao: { quando: { campo: 'c_tipo', op: 'em', valor: ['o_1', 'o_3'] } } });
    expect(aprovacaoEmPalavras(estado.def)).toBe('Tipo é Diesel ou Arla');
    for (const [opcao, fluxo] of [['Sempre', { confirmacao: true, aprovacao: { sempre: true } }], ['Nunca', { confirmacao: true }]]) {
      await clicar(screen.getByRole('button', { name: 'Mudar a aprovação' }));
      j = await janela();
      await escolher(j, 'Pedir aprovação', opcao);
      await salvar(j);
      expect(estado.def.fluxo).toEqual(fluxo);
    }
  });
});

describe('a conta na tela', () => {
  const Conta = ({ inicio, ao }) => { const [p, setP] = React.useState(inicio); ao(p); return <div data-testid="conta"><ContaDoCampo parcelas={p} campos={camposParaConta(modulo())} aoMudar={setP} /></div>; };
  const abrir = (inicio = contaVazia()) => { let agora = inicio; render(<Conta inicio={inicio} ao={(p) => { agora = p; }} />); return { onde: screen.getByTestId('conta'), arvore: () => arvoreDaConta(contaPronta(agora)) }; };
  it('se… então… senão…, com o exemplo calculado na hora', async () => {
    const { onde, arvore } = abrir();
    await clicar(within(onde).getByRole('button', { name: 'Tirar o último' }));
    await escolher(onde, 'Primeiro valor', 'Se… então… senão…');
    await escolher(onde, 'Quando o campo', 'Tipo');
    await escolher(onde, 'Valor', 'Diesel');
    await escolher(onde, 'Primeiro valor', 'Preço', 1);
    await escolher(onde, 'Primeiro valor', 'Um número fixo', 2);
    fireEvent.change(within(onde).getByRole('textbox', { name: /^Número/ }), { target: { value: '7,5' } });
    expect(arvore()).toEqual({ op: 'se', condicao: { campo: 'c_tipo', op: 'igual', valor: 'o_1' }, args: [{ campo: 'c_preco' }, { valor: '7.5' }] });
    expect(within(onde).getByTestId('studio-conta-frase')).toHaveTextContent('= se Tipo é Diesel, Preço; senão, 7,5');
    const resultado = () => liso(within(onde).getByTestId('studio-conta-resultado').textContent);
    expect(resultado()).toBe('= R$ 7,50');
    await escolher(onde, /Tipo \(exemplo\)/, 'Diesel');
    expect(resultado()).toBe('Fica vazio enquanto faltar um valor.');
    fireEvent.change(within(onde).getByTestId('previa-exemplo-c_preco'), { target: { value: '12,34' } });
    expect(resultado()).toBe('= R$ 12,34');
  });
  it('vazio vale zero, e quilo com tonelada oferece converter', async () => {
    const { onde, arvore } = abrir([{ sinal: '', campo: 'c_bruto', numero: '' }, { sinal: 'somar', campo: 'c_carga', numero: '' }]);
    expect(within(onde).getByTestId('studio-conta-problema')).toHaveTextContent('"Carga" está em t, e o resto da conta em kg. Converta para a mesma unidade.');
    await clicar(within(onde).getByTestId('studio-conta-converter'));
    expect(within(onde).queryByTestId('studio-conta-problema')).toBeNull();
    await clicar(within(onde).getByRole('switch', { name: 'Campo sem preencher vale zero' }));
    fireEvent.change(within(onde).getByTestId('previa-exemplo-c_carga'), { target: { value: '1,5' } });
    expect(within(onde).getByTestId('studio-conta-resultado')).toHaveTextContent('= 1.500,00 kg');
    const zero = (campo) => ({ op: 'se_vazio', args: [{ campo }, { valor: '0' }] });
    expect(arvore()).toEqual({ op: 'somar', args: [zero('c_bruto'), { op: 'converter', args: [zero('c_carga')], para: 'kg' }] });
  });
  it('dias entre duas datas, com dias somados, e o menor de vários', async () => {
    const { onde, arvore } = abrir([{ sinal: '', campo: '', numero: '' }]);
    await escolher(onde, 'Primeiro valor', 'Dias entre duas datas');
    await escolher(onde, 'De que dia', 'O dia de hoje');
    await escolher(onde, 'Até que dia', 'Entrada');
    await escolher(onde, 'Somar dias', 'Prazo', 1);
    expect(arvore()).toEqual({ op: 'dias_entre', args: [{ hoje: true }, { op: 'somar_dias', args: [{ campo: 'c_entrada' }, { campo: 'c_prazo' }] }] });
    await escolher(onde, 'Primeiro valor', 'O menor valor');
    await escolher(onde, 'Valor 1', 'Preço');
    await escolher(onde, 'Valor 2', 'Frete');
    expect(arvore()).toEqual({ op: 'minimo', args: [{ campo: 'c_preco' }, { campo: 'c_frete' }] });
  });
  it('a janela do campo abre a conta e a condição completas, e trocar só o nome não mexe nelas', async () => {
    const campo = { id: 'c_total', tipo: 'formula', rotulo: 'Total', formula: CONTAS[14][0], grandeza: 'dinheiro', visivel_se: CONDICOES[20][0] };
    const guardar = vi.fn(async () => null);
    render(<JanelaDoCampo campo={campo} definicao={modulo({ campos: [...CAMPOS, campo] })} secoes={[]} modulos={new Map()} salvar={guardar} aoFechar={() => {}} />);
    const j = screen.getByTestId('studio-janela-campo');
    expect(within(j).getByTestId('studio-conta-frase')).toHaveTextContent(CONTAS[14][1]);
    expect(within(j).getAllByTestId('studio-condicao-frase').at(-1)).toHaveTextContent('Preço acima de R$ 100,00 ou (Tipo é Diesel e Peso bruto acima de 1.000');
    fireEvent.change(within(j).getByTestId('studio-campo-nome'), { target: { value: 'Total a pagar' } });
    await clicar(within(j).getByRole('button', { name: 'Salvar' }));
    expect(guardar).toHaveBeenCalledWith([{ op: 'alterar_campo', campo: 'c_total', dados: { rotulo: 'Total a pagar' } }]);
  });
  it('a conta não cita quem já depende do campo, nem na condição', () => {
    const d = modulo({ campos: [...CAMPOS, { id: 'c_a', tipo: 'formula', rotulo: 'A', formula: { campo: 'c_preco' } }, { id: 'c_b', tipo: 'texto_curto', rotulo: 'B', visivel_se: { campo: 'c_a', op: 'maior', valor: '1' } }] });
    expect(camposParaConta(d, 'c_a').map((c) => c.id)).not.toContain('c_b');
    expect(camposDaCondicao(d, 'c_b').map((c) => c.id)).toContain('c_a');
  });
  it('o número da parcela se guarda com ponto', () => expect(contaPronta([{ sinal: '', campo: UM_NUMERO, numero: '1.234,5' }])).toEqual([{ sinal: '', campo: '', numero: '1234.5' }]));
});

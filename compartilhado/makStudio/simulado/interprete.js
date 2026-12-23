/**
 * Conversa SIMULADA do MAK Studio — o intérprete: um pedido em português vira alterações da lista fechada.
 *
 * Ele ocupa o lugar da IA enquanto ela não está ligada, para demonstrar e testar o caminho inteiro sem chamada paga. Só
 * entende as frases escritas aqui. Obedece ao mesmo limite da IA: devolve alterações do construtor ou diz que não dá, e
 * nunca grava nem publica. Quando o MAK IA assumir, este arquivo sai e o resto (alterações, conferência, prévia) fica.
 */

import { CAPACIDADES } from '../catalogo.js';
import { novoIdDe } from '../constantes.js';
import { campoDe, camposVivos } from '../definicao.js';
import { motorDe } from '../motor.js';
import { campoAutomatico, grandezaDoCampo, tipoDe, unidadeDoCampo } from '../tipos.js';
import { CAPACIDADE_DO_TIPO, NUMERO, achatar, comoNasce, lerNumero, limpar, partirLista, rotulo } from './palavras.js';

/**
 * @typedef {{ para: 'modulo'|'aplicativo', alteracoes: any[], entendi: string }} Passo
 * @typedef {{ tipo: 'opcoes', campo: string } | { tipo: 'campos' }} Espera  a pergunta que ficou no ar
 * @typedef {{ passos: Passo[], perguntas: string[], naoDa: string[], espera?: Espera|null, ultimo?: string|null, fora?: boolean }} Lido  `fora`: a frase não é sobre montar módulo
 * @typedef {{ def: Record<string, any>, app: Record<string, any>|null, ultimo: string|null, secao?: string, vocabulario: ReturnType<typeof import('../construtor.js').CONSTRUTOR_DO_MODULO.vocabulario> }} Mesa
 */

class Duvida extends Error {}
/** @param {string} m @returns {never} */
const perguntar = (m) => { throw new Duvida(m); };
class NaoDa extends Error {}
/** @param {string} m @returns {never} */
const recusar = (m) => { throw new NaoDa(m); };

const nomes = (/** @type {any[]} */ campos) => campos.map((c) => `"${c.rotulo}"`).join(', ');
const semParenteses = (/** @type {string} */ t) => achatar(t).replace(/\s*\(.*?\)\s*/g, ' ').trim();

/** O campo que a pessoa citou pelo nome. @param {Mesa} mesa @param {string} dito @param {{ numero?: boolean }} [o] @returns {Record<string, any>} */
const campoDito = (mesa, dito, { numero = false } = {}) => {
  const vivos = camposVivos(mesa.def).filter((c) => !numero || (tipoDe(c.tipo)?.base === 'numero'));
  const nome = achatar(limpar(dito));
  if (/^(ele|ela|isso|isto|campo|)$/.test(nome)) return (mesa.ultimo && vivos.find((c) => c.id === mesa.ultimo)) || perguntar('De qual campo você está falando?');
  const iguais = vivos.filter((c) => achatar(c.rotulo) === nome || semParenteses(c.rotulo) === nome);
  if (iguais.length === 1) return iguais[0];
  const palavras = nome.split(/\s+/).filter((p) => p.length > 2);
  const parecidos = palavras.length ? vivos.filter((c) => palavras.every((p) => achatar(c.rotulo).includes(p))) : [];
  if (parecidos.length === 1) return parecidos[0];
  if (parecidos.length > 1) return perguntar(`Qual campo: ${nomes(parecidos)}?`);
  return perguntar(`Não achei o campo "${limpar(dito)}". Os campos são: ${nomes(vivos)}.`);
};

/**
 * Um campo novo, do jeito que foi dito: "motorista obrigatório", "espécie (teca, pinus)", "foto obrigatória".
 * @param {Mesa} mesa @param {string} dito @param {string[]} usados
 */
const campoNovo = (mesa, dito, usados) => {
  let t = dito;
  const obrigatorio = /\bobrigatori[oa]s?\b/.test(achatar(t)) && !/\b(nao|sem ser) obrigatori/.test(achatar(t));
  t = t.replace(/,?\s*(que\s+(seja|é|e)\s+)?(n[ãa]o\s+)?obrigat[óo]ri[oa]s?\b/giu, ' ').replace(/\bopciona(l|is)\b/giu, ' ');
  /** @type {string[]} */ let opcoes = [];
  const lista = /\s*(?:\(([^)]+)\)|,?\s+com\s+(?:as\s+)?op[çc][õo]es:?\s+(.+))\s*$/iu.exec(t);
  if (lista && partirLista(lista[1] ?? lista[2]).length > 1) { opcoes = partirLista(lista[1] ?? lista[2]).map(rotulo); t = t.slice(0, lista.index); }
  const nome = rotulo(t);
  if (!nome) perguntar('Que nome tem o campo novo?');
  if (/^fazenda$/.test(achatar(nome))) recusar('A fazenda não precisa de campo: todo registro já é da fazenda em que foi feito.');
  const repetido = camposVivos(mesa.def).find((c) => achatar(c.rotulo) === achatar(nome));
  if (repetido) recusar(`Já existe o campo "${repetido.rotulo}".`);
  const nasce = opcoes.length ? { tipo: 'lista', filtro: true } : comoNasce(nome);
  if (tipoDe(nasce.tipo)?.estado === 'preparado') {
    const c = CAPACIDADES[/** @type {keyof typeof CAPACIDADES} */ (CAPACIDADE_DO_TIPO[/** @type {keyof typeof CAPACIDADE_DO_TIPO} */ (nasce.tipo)])];
    recusar(`"${nome}" ainda não dá: ${c.nome.toLowerCase()} não está pronta. Por enquanto, dá para ${c.alternativa}.`);
  }
  // Cadastro que esta pessoa não pode abrir vira texto: a conversa não passa por cima da permissão.
  const semCadastro = nasce.tipo === 'vinculo' && !mesa.vocabulario.cadastros.some((x) => x.id === nasce.alvo);
  /** @type {Record<string, any>} */
  const campo = { id: novoIdDe(nome, usados), ...(semCadastro ? { tipo: 'texto_curto' } : nasce), rotulo: nome, ...(obrigatorio ? { obrigatorio: true } : {}) };
  if (opcoes.length) { /** @type {string[]} */ const ids = []; campo.opcoes = opcoes.map((r) => { const id = novoIdDe(r, ids, 'o'); ids.push(id); return { id, rotulo: r }; }); }
  usados.push(campo.id);
  const oque = campo.tipo === 'vinculo' ? ` (${mesa.vocabulario.cadastros.find((x) => x.id === campo.alvo)?.nome})` : ` (${tipoDe(campo.tipo)?.nome.toLowerCase()})`;
  return { campo, frase: `campo ${nome}${oque}${obrigatorio ? ', obrigatório' : ''}`, faltamOpcoes: ['lista', 'situacao'].includes(campo.tipo) && !opcoes.length };
};
const idsUsados = (/** @type {Mesa} */ mesa) => (mesa.def.campos ?? []).map((/** @type {any} */ c) => c.id);

/** Vários campos de uma vez. @param {Mesa} mesa @param {string[]} ditos @param {{ antes_de?: string|null, secao?: string }} [o] sem seção dita, a que está aberta na tela @returns {Lido} */
export const camposNovos = (mesa, ditos, { antes_de = null, secao = mesa.secao } = {}) => {
  const usados = idsUsados(mesa);
  /** @type {Lido} */ const saida = { passos: [], perguntas: [], naoDa: [], espera: null, ultimo: null };
  for (const dito of ditos) {
    try {
      const { campo, frase, faltamOpcoes } = campoNovo(mesa, dito, usados);
      saida.passos.push({ para: 'modulo', alteracoes: [{ op: 'adicionar_campo', campo, ...(antes_de ? { antes_de } : {}), ...(secao ? { secao } : {}) }], entendi: `Incluí o ${frase}` });
      saida.ultimo = campo.id;
      if (faltamOpcoes && !saida.espera) { saida.espera = { tipo: 'opcoes', campo: campo.id }; saida.perguntas.push(`Quais são as opções de "${campo.rotulo}"?`); }
    } catch (e) {
      if (e instanceof NaoDa) saida.naoDa.push(e.message); else if (e instanceof Duvida) saida.perguntas.push(e.message); else throw e;
    }
  }
  return saida;
};

/** @param {string} entendi @param {any[]} alteracoes @param {string|null} [ultimo] @param {Passo['para']} [para] @returns {Lido} */
const um = (entendi, alteracoes, ultimo = null, para = 'modulo') => ({ passos: [{ para, alteracoes, entendi }], perguntas: [], naoDa: [], ultimo });

/** A seção do formulário em que o campo está. @param {Mesa} mesa @param {string} id @returns {string|undefined} */
const secaoDe = (mesa, id) => (mesa.def.telas?.formulario?.secoes ?? []).find((/** @type {any} */ s) => s.grupos.some((/** @type {string[]} */ g) => g.includes(id)))?.id;
/** O campo depois deste, para pôr outro no lugar certo. @param {Mesa} mesa @param {string} id @param {string} [menos] */
const seguinte = (mesa, id, menos) => { const l = mesa.def.campos.filter((/** @type {any} */ c) => c.id !== menos); return l[l.findIndex((/** @type {any} */ c) => c.id === id) + 1]?.id ?? null; };

/** Que número um limite sem nome mede: o único valor em dinheiro calculado, ou o único em dinheiro. @param {Mesa} mesa */
const numeroPrincipal = (mesa) => {
  const dinheiro = camposVivos(mesa.def).filter((c) => (c.grandeza ?? tipoDe(c.tipo)?.grandeza) === 'dinheiro');
  const conta = dinheiro.filter(campoAutomatico);
  const [so, ...outros] = conta.length ? conta : dinheiro;
  return so && !outros.length ? so : perguntar('Esse limite vale para qual campo?');
};
/** @param {Mesa} mesa @param {string|undefined} dito */
const deQueNumero = (mesa, dito) => {
  const nome = achatar(limpar(dito ?? ''));
  return !nome || /^(lancamento|registro|saida|valor|total|carga)$/.test(nome) && !camposVivos(mesa.def).some((c) => achatar(c.rotulo) === nome) ? numeroPrincipal(mesa) : campoDito(mesa, String(dito), { numero: true });
};
const PASSAR = String.raw`(?:passar|passe|ultrapassar|ultrapasse|for maior|exceder|acima)(?:\s+(?:de|que|do que))?`;

const CONTAS = /** @type {const} */ ({ vezes: 'multiplicar', x: 'multiplicar', '*': 'multiplicar', '×': 'multiplicar', 'multiplicado por': 'multiplicar', 'dividido por': 'dividir', '/': 'dividir', '÷': 'dividir', mais: 'somar', '+': 'somar', menos: 'subtrair', '-': 'subtrair' });
const NOME_DA_CONTA = { multiplicar: '×', dividir: '÷', somar: '+', subtrair: '−' };
/**
 * O que a conta mede, segundo o motor: o que sobra da grandeza dos dois campos. A unidade fica escrita como está no campo
 * de onde veio ("m³"); sem medida (razão, contagem), as duas são nulas, para apagar a que a conta anterior tinha.
 * @param {Mesa} mesa @param {any} formula @param {any[]} origens @returns {{ grandeza: any, unidade: string|null }}
 */
const medidaDe = (mesa, formula, origens) => {
  const r = /** @type {any} */ (motorDe(camposVivos(mesa.def)).conferirFormula(formula));
  if (!r.ok) recusar(r.erros.some((/** @type {any} */ e) => e.codigo === 'UNIDADE_INCOMPATIVEL') ? `${nomes(origens)} medem coisas diferentes, e essa conta não fecha.` : r.erros[0]?.mensagem ?? 'Essa conta não fecha.');
  const medidas = Object.entries(r.grandeza ?? {});
  if (!medidas.length) return { grandeza: null, unidade: null };
  // Preço costuma ser só "dinheiro", sem dizer por quanto: volume × preço dá dinheiro para quem lê, como no modelo pronto.
  if (medidas.length > 1 || medidas[0][1] !== 1) return { grandeza: r.grandeza.dinheiro === 1 ? 'dinheiro' : r.grandeza, unidade: null };
  const [grandeza, unidade] = medidas[0][0].split(':');
  const origem = origens.find((c) => grandezaDoCampo(c) === grandeza);
  return { grandeza, unidade: (origem && unidadeDoCampo(origem)) ?? unidade ?? null };
};
/** @param {Mesa} mesa @param {string} nome @param {string} a @param {string} conta @param {string} b */
const contaNova = (mesa, nome, a, conta, b) => {
  const [ca, cb] = [campoDito(mesa, a, { numero: true }), campoDito(mesa, b, { numero: true })];
  const op = CONTAS[/** @type {keyof typeof CONTAS} */ (achatar(conta))];
  const formula = { op, args: [{ campo: ca.id }, { campo: cb.id }] };
  const medida = medidaDe(mesa, formula, [ca, cb]);
  const grupo = ca.grupo_acesso ?? cb.grupo_acesso;
  const texto = `${ca.rotulo} ${NOME_DA_CONTA[op]} ${cb.rotulo}`;
  const ja = camposVivos(mesa.def).find((c) => achatar(c.rotulo) === achatar(rotulo(nome)));
  if (ja && ja.tipo !== 'formula') recusar(`"${ja.rotulo}" já existe e é preenchido à mão. Dê outro nome para a conta.`);
  if (ja) return um(`"${ja.rotulo}" passa a ser ${texto}`, [{ op: 'alterar_campo', campo: ja.id, dados: { formula, grandeza: medida.grandeza, unidade: medida.unidade } }], ja.id);
  const id = novoIdDe(rotulo(nome), idsUsados(mesa));
  return um(`Criei a conta "${rotulo(nome)}" = ${texto}`, [{ op: 'adicionar_campo', campo: { id, tipo: 'formula', rotulo: rotulo(nome), ...(medida.grandeza ? { grandeza: medida.grandeza } : {}), ...(medida.unidade ? { unidade: medida.unidade } : {}), ...(grupo ? { grupo_acesso: grupo } : {}), formula }, ...(mesa.secao ? { secao: mesa.secao } : {}) }], id);
};

const EFEITOS = [
  { r: /\b(despesa|conta a pagar)\b/, tipo: 'financeiro.despesa', id: 'i_despesa' }, { r: /\b(receita|financeir[oa])\b/, tipo: 'financeiro.receita', id: 'i_receita' },
  { r: /\bestoque\b/, tipo: 'estoque.saida', id: 'i_estoque' }, { r: /\bmanutencao\b/, tipo: 'manutencao.tarefa', id: 'i_manutencao' },
];
/** Liga cada informação do efeito ao único campo que serve; sem ele, pergunta. @param {Mesa} mesa @param {string} pedido */
const efeitoNovo = (mesa, pedido) => {
  const e = EFEITOS.find((x) => x.r.test(pedido));
  const decl = e && mesa.vocabulario.integracoes.find((x) => x.id === e.tipo);
  if (!e || !decl) return recusar('Esse efeito em outro módulo ainda não existe. Hoje dá para pedir receita, despesa, saída de estoque ou tarefa de manutenção.');
  /** @type {Record<string, any>} */ const liga = {};
  /** @type {string[]} */ const faltam = [];
  const vivos = camposVivos(mesa.def);
  for (const [nome, p] of Object.entries(decl.parametros)) {
    const servem = vivos.filter((c) => (p.base === 'texto' ? ['texto_longo'].includes(String(tipoDe(c.tipo)?.base)) : tipoDe(c.tipo)?.base === p.base) && (!p.alvo || c.alvo === p.alvo) && (nome !== 'valor' || (c.grandeza ?? tipoDe(c.tipo)?.grandeza) === 'dinheiro'));
    const escolhido = servem.length === 1 ? servem[0] : nome === 'valor' ? servem.find(campoAutomatico) : nome === 'quantidade' ? servem.find((c) => /quantidade/.test(achatar(c.rotulo))) : p.base === 'data' ? servem[0] : undefined;
    if (escolhido) liga[nome] = { campo: escolhido.id };
    else if (p.base === 'texto') liga[nome] = { fixo: String(mesa.def.nome) };
    else if (p.obrigatorio) faltam.push(p.nome.toLowerCase());
  }
  if (faltam.length) return perguntar(`Para ${decl.nome.toLowerCase()}, o módulo precisa de: ${faltam.join(', ')}. Peça para incluir ${faltam.length > 1 ? 'esses campos' : 'esse campo'} e depois o efeito.`);
  const precisa = mesa.def.fluxo?.confirmacao === true ? [] : [{ op: 'definir_fluxo', fluxo: { confirmacao: true } }];
  return um(`Ao confirmar, ${decl.nome.toLowerCase()}${decl.modo === 'simulado' ? ' (simulado: nada é lançado de verdade)' : ', pronta para uma pessoa conferir e confirmar'}`, [...precisa, { op: 'definir_integracao', item: { id: e.id, tipo: e.tipo, liga } }]);
};

const PLATAFORMAS = [{ r: /\b(celular|telefone|aparelho)\b/, p: ['android', 'ios'], nome: 'no celular' }, { r: /\b(iphone|ios|ipad)\b/, p: ['ios'], nome: 'no iPhone e no iPad' }, { r: /\bandroid\b/, p: ['android'], nome: 'no Android' }, { r: /\b(site|computador|navegador|web)\b/, p: ['web'], nome: 'no site' }];

/** Frase → alterações. A primeira que casa vale. @type {ReadonlyArray<[RegExp, (mesa: Mesa, g: (n: number) => string, frase: string) => Lido]>} */
const FRASES = [
  [/\b(publi(que|car|ca)|libere para todos)\b/, () => recusar('Publicar é com você: confira a prévia, guarde e use o botão Publicar. Eu não publico sozinho.')],
  // D-PROD-781: relatório e automação quem monta é o MAK IA, que recebe o que está fora daqui.
  [/\b(relatorios?|graficos?|indicador(?:es)?|automac(?:ao|oes)|automatizar?)\b/, () => ({ passos: [], perguntas: [], naoDa: ['Relatório e automação eu também monto, mas um pedido de cada vez: mande essa frase sozinha.'], fora: true })],

  // Sem internet, plataformas e jeito de ver
  [/\b(so|somente|apenas) (com internet|online)\b|\bdesligue o offline\b/, (m) => (m.app
    ? um('O aplicativo passa a funcionar só com internet', [{ op: 'definir_dados', dados: { funcionamento: 'online' } }], null, 'aplicativo')
    : um('Sem internet, não se cria nem se altera', [{ op: 'definir_offline', offline: { criar: false, editar: false } }]))],
  [/\b(offline|sem internet|sem sinal)\b/, (m) => ({
    passos: [
      { para: 'modulo', entendi: 'Dá para consultar, criar e alterar sem internet', alteracoes: [{ op: 'definir_offline', offline: { consultar: true, criar: true, editar: true, pesquisar: true, anexos: true, gps: true } }] },
      ...(m.app ? [{ para: /** @type {const} */ ('aplicativo'), entendi: 'O aplicativo guarda primeiro no aparelho', alteracoes: [{ op: 'definir_dados', dados: { funcionamento: 'offline' } }] }] : []),
    ], perguntas: [], naoDa: [],
  })],
  [/\b(so|somente|apenas) (?:no|na|em|para o|para) (.+)$/, (m, g) => {
    const onde = PLATAFORMAS.find((x) => x.r.test(achatar(g(2))));
    if (!onde) return perguntar('Onde deve funcionar: no site, no iPhone ou no Android?');
    if (!m.app) return recusar('Onde funciona se escolhe no aplicativo, e aqui só há o módulo.');
    return um(`O aplicativo aparece só ${onde.nome}`, [{ op: 'definir_dados', dados: { plataformas: onde.p } }], null, 'aplicativo');
  }],
  [/\b(?:em|como|modo)\s+(tabela|cartoes|cartao|cards)\b/, (m, g) => {
    const modo = achatar(g(1)) === 'tabela' ? 'tabela' : 'cartoes';
    return um(`A lista abre em ${modo === 'tabela' ? 'tabela' : 'cartões'}`, [{ op: 'definir_telas', telas: { listagem: { ...(m.def.telas?.listagem ?? {}), modo } } }]);
  }],

  // Efeitos em outros módulos
  [/^(?:desativ|desligu|desliga|tir|retir|remov)\w*\s+(?:a |o )?(?:integracao|receita|despesa|saida de estoque|tarefa de manutencao)(.*)$/, (m, _g, frase) => {
    const alvo = EFEITOS.find((x) => x.r.test(achatar(frase)));
    const ativas = (m.def.integracoes ?? []).filter((/** @type {any} */ x) => x.ativa !== false && (!alvo || x.tipo === alvo.tipo || (/financeir/.test(achatar(frase)) && x.tipo.startsWith('financeiro.'))));
    if (!ativas.length) return recusar('Este módulo não tem essa integração ligada.');
    return um('Desliguei a integração', ativas.map((/** @type {any} */ item) => ({ op: 'definir_integracao', item: { ...item, ativa: false } })));
  }],
  [/\b(?:ger|cri|lanc|abr|dar|de)\w*\s+(?:uma |um )?(receita|despesa|conta a pagar|saida (?:de|no) estoque|baixa (?:de|no) estoque|tarefa de manutencao)\b/, (m, _g, frase) => efeitoNovo(m, achatar(frase))],

  // Aprovação, aviso e recusa
  [new RegExp(String.raw`(?:quando|se)\s+(.+?)\s+${PASSAR}\s+${NUMERO}.*\b(?:aprovacao|confirmacao|aprovar)\b`), (m, g) => aprovar(m, g(1), g(2), g(3))],
  [new RegExp(String.raw`\b(?:aprovacao|confirmacao)\b.*?\b(?:quando|se)\s+(.+?)\s+${PASSAR}\s+${NUMERO}`), (m, g) => aprovar(m, g(1), g(2), g(3))],
  [new RegExp(String.raw`\b(?:aprovacao|confirmacao)\b.*?\b(?:acima de|maior que|mais de)\s+${NUMERO}`), (m, g) => aprovar(m, '', g(1), g(2))],
  [/^(?:tir|retir|remov|desativ|deslig)\w*\s+(?:a )?aprovacao\b/, (m) => um('Tirei a aprovação', [{ op: 'definir_fluxo', fluxo: null }, ...(m.def.fluxo?.confirmacao ? [{ op: 'definir_fluxo', fluxo: { confirmacao: true } }] : [])])],
  [/\b(?:confirmacao|aprovacao) (?:do|da|de um) (?:gerente|chefe|dono|administrador|supervisor)\b|\bsempre (?:pedir|pedindo|com) aprovacao\b/, () => um('Todo registro confirmado espera a aprovação de quem tem essa permissão', [{ op: 'definir_fluxo', fluxo: { confirmacao: true, aprovacao: { sempre: true } } }])],
  [new RegExp(String.raw`^avis\w*\s+(?:quando|se)\s+(.+?)\s+${PASSAR}\s+${NUMERO}`), (m, g) => limitar(m, 'avisar', g(1), g(2), g(3))],
  [new RegExp(String.raw`^(?:nao (?:deixe|permita|aceite)|recuse(?: quando| se)?)\s+(.+?)\s+${PASSAR}\s+${NUMERO}`), (m, g) => limitar(m, 'recusar', g(1), g(2), g(3))],

  // Contas
  [/^(?:(?:adicion|inclu|cri|calcul|coloqu|quero)\w*\s+)?(?:(?:uma |a )?(?:formula|conta|calculo)\s+(?:de |do |da |para )?)?(.+?)\s*(?:=|\bigual a\b)\s*(.+?)\s*(\bmultiplicado por\b|\bdividido por\b|\bvezes\b|\bmais\b|\bmenos\b|\bx\b|[*×/÷+-])\s*(.+)$/, (m, g) => contaNova(m, g(1), g(2), g(3), g(4))],
  [/\b(?:formula|conta|calculo)\s+(?:de |do |da )?(.+?)\s+por\s+(.+)$/, (m, g) => {
    const unidade = achatar(limpar(g(2)));
    const divisor = camposVivos(m.def).filter((c) => (/cubico|m3|m³/.test(unidade) ? c.unidade === 'm³' : /hectare/.test(unidade) ? c.tipo === 'area' : /\bhora/.test(unidade) ? c.tipo === 'horimetro' : false));
    return contaNova(m, `${limpar(g(1))} por ${limpar(g(2))}`, /^(valor|total)$/.test(achatar(limpar(g(1)))) ? numeroPrincipal(m).rotulo : g(1), '/', divisor.length === 1 ? divisor[0].rotulo : g(2));
  }],

  // Opções de uma lista
  [/^(?:adicion|inclu|coloqu|acrescent)\w*\s+(?:a |as )?op(?:cao|coes)\s+(.+?)\s+(?:em|no|na|ao|a)\s+(?:campo\s+|lista\s+(?:de\s+)?)?([^,]+)$/, (m, g) => opcoesNovas(m, campoDito(m, g(2)), partirLista(g(1)))],
  [/^(?:tir|retir|remov|desativ)\w*\s+a opcao\s+(.+?)\s+(?:de|do|da|em|no|na)\s+(.+)$/, (m, g) => {
    const c = campoDito(m, g(2));
    const o = (c.opcoes ?? []).find((/** @type {any} */ x) => achatar(x.rotulo) === achatar(limpar(g(1))));
    return o ? um(`"${o.rotulo}" deixa de ser oferecida em "${c.rotulo}"; quem já usou continua com ela`, [{ op: 'alterar_opcao', campo: c.id, opcao: o.id, dados: { inativa: true } }], c.id) : perguntar(`"${c.rotulo}" não tem a opção "${limpar(g(1))}".`);
  }],

  // Campos que já existem
  [/^(?:coloqu|pass|mov|ponh|bot)\w*\s+(.+?)\s+(antes|depois)\s+d[eoa]s?\s+(.+)$/, (m, g) => {
    const vizinho = campoDito(m, g(3));
    /** @type {Record<string, any>|null} */ let c = null;
    try { c = campoDito(m, g(1)); } catch (e) { if (!(e instanceof Duvida) || !/^Não achei/.test(e.message)) throw e; }
    const antes = achatar(g(2)) === 'antes' ? vizinho.id : seguinte(m, vizinho.id, c?.id);
    if (!c) return camposNovos(m, [g(1)], { antes_de: antes, secao: secaoDe(m, vizinho.id) });
    return um(`"${c.rotulo}" vem ${achatar(g(2))} de "${vizinho.rotulo}"`, [{ op: 'mover_campo', campo: c.id, antes_de: antes, ...(secaoDe(m, vizinho.id) ? { secao: secaoDe(m, vizinho.id) } : {}) }], c.id);
  }],
  [/^(?:renomei\w*|(?:mud|troqu|alter)\w*\s+o nome d[eoa]s?)\s+(.+?)\s+para\s+(.+)$/, (m, g) => { const c = campoDito(m, g(1)); return um(`"${c.rotulo}" passa a se chamar "${rotulo(g(2))}"; o que já foi gravado continua`, [{ op: 'alterar_campo', campo: c.id, dados: { rotulo: rotulo(g(2)) } }], c.id); }],
  [/^(?:deix\w*|torn\w*|faca|quero(?: que)?|marqu\w*)?\s*(.+?)\s+(?:(?:como|precisa ser|precisam ser|deve ser|devem ser|tem que ser|seja|e|passa a ser)\s+)?(?:opcional|(nao)\s+(?:precisa ser |e |seja )?obrigatori[oa]|nao obrigatori[oa])$/, (m, g) => { const c = campoDito(m, g(1)); return um(`"${c.rotulo}" deixa de ser obrigatório`, [{ op: 'alterar_campo', campo: c.id, dados: { obrigatorio: null } }], c.id); }],
  [/^(?!(?:adicion|inclu|coloqu|acrescent|cri|ponh))(?:deix\w*|torn\w*|faca|quero(?: que)?|marqu\w*)?\s*(.+?)\s+(?:(?:como|precisa ser|precisam ser|deve ser|devem ser|tem que ser|seja|e|passa a ser)\s+)?obrigatori[oa]s?$/, (m, g) => { const c = campoDito(m, g(1)); return um(`"${c.rotulo}" passa a ser obrigatório`, [{ op: 'alterar_campo', campo: c.id, dados: { obrigatorio: true } }], c.id); }],
  [/^(?:tir|retir|remov|exclu|apagu|delet)\w*\s+(.+)$/, (m, g) => {
    const c = campoDito(m, g(1));
    const usam = quemUsa(m.def, c.id);
    if (usam.length) return perguntar(`"${c.rotulo}" é usado em ${usam.join(' e ')}. Tire ou mude isso primeiro.`);
    return um(`Tirei "${c.rotulo}"; se já houver registro, os valores antigos continuam guardados`, [{ op: 'remover_campo', campo: c.id }]);
  }],
  [/^(?:tra(?:ga|zer)|volt\w*|reativ\w*)\s+(?:de volta\s+|com\s+)?(.+?)(?:\s+de volta)?$/, (m, g) => {
    const c = (m.def.campos ?? []).find((/** @type {any} */ x) => x.aposentado === true && achatar(x.rotulo) === achatar(limpar(g(1))));
    return c ? um(`"${c.rotulo}" volta a aparecer`, [{ op: 'reativar_campo', campo: c.id }], c.id) : perguntar(`Não há campo retirado com o nome "${limpar(g(1))}".`);
  }],
  // Por último, o mais aberto: campo novo.
  [/^(?:adicion|inclu|coloqu|acrescent|cri|ponh|quero|precis)\w*\s+(.+)$/, (m, g) => camposNovos(m, partirLista(g(1).replace(/^(?:os |mais |tamb[ée]m )*(?:um |uma )?campos?\s*:?\s+/iu, '')))],
];

/** Onde o campo é citado por conta, regra, aprovação ou efeito. @param {Record<string, any>} def @param {string} id */
const quemUsa = (def, id) => {
  const cita = (/** @type {any} */ x) => new RegExp(`"(campo|tabela|vinculo|itens)":"${id}"`).test(JSON.stringify(x ?? null));
  return [
    ...camposVivos(def).filter((c) => c.id !== id && [c.formula, c.total, c.visivel_se, c.obrigatorio_se, c.copiado_de, c.restrito_por].some(cita)).map((c) => `"${c.rotulo}"`),
    ...((def.regras ?? []).some(cita) ? ['uma regra'] : []), ...(cita(def.fluxo) ? ['aprovação'] : []), ...((def.integracoes ?? []).some(cita) ? ['uma integração'] : []),
  ];
};
/** "10000.5" → "10.000,5". @param {string} v */
const comPontos = (v) => { const [i, f] = v.split('.'); return `${i.replace(/\B(?=(\d{3})+$)/g, '.')}${f ? `,${f}` : ''}`; };
/** @param {Mesa} mesa @param {string} dito @param {string} n @param {string|undefined} vezes */
const aprovar = (mesa, dito, n, vezes) => {
  const [c, valor] = [deQueNumero(mesa, dito), lerNumero(n, vezes && achatar(vezes)) ?? perguntar('Qual é o limite, em número?')];
  return um(`Vai pedir aprovação quando "${c.rotulo}" passar de ${comPontos(valor)}`, [{ op: 'definir_fluxo', fluxo: { confirmacao: true, aprovacao: { quando: { campo: c.id, op: 'maior', valor } } } }], c.id);
};
/** @param {Mesa} mesa @param {'avisar'|'recusar'} entao @param {string} dito @param {string} n @param {string|undefined} vezes */
const limitar = (mesa, entao, dito, n, vezes) => {
  const [c, valor] = [deQueNumero(mesa, dito), lerNumero(n, vezes && achatar(vezes)) ?? perguntar('Qual é o limite, em número?')];
  const mensagem = `${c.rotulo} acima de ${valor.replace('.', ',')}`;
  const id = novoIdDe(`${entao} ${c.rotulo}`, (mesa.def.regras ?? []).filter((/** @type {any} */ r) => r.quando?.campo !== c.id || r.entao !== entao).map((/** @type {any} */ r) => r.id), 'r');
  return um(`Vai ${entao} quando "${c.rotulo}" passar de ${comPontos(valor)}`, [{ op: 'definir_regra', item: { id, quando: { campo: c.id, op: 'maior', valor }, entao, mensagem, campo: c.id } }], c.id);
};
/** @param {Mesa} _mesa @param {Record<string, any>} c @param {string[]} ditas @returns {Lido} */
const opcoesNovas = (_mesa, c, ditas) => {
  if (!c.opcoes && !['opcao', 'opcoes'].includes(String(tipoDe(c.tipo)?.base))) return recusar(`"${c.rotulo}" não é uma lista de opções.`);
  const novas = ditas.map(rotulo).filter((r) => !(c.opcoes ?? []).some((/** @type {any} */ o) => achatar(o.rotulo) === achatar(r)));
  if (!novas.length) return recusar(`"${c.rotulo}" já tem ${ditas.length > 1 ? 'essas opções' : 'essa opção'}.`);
  return um(`Incluí em "${c.rotulo}": ${novas.join(', ')}`, novas.map((r) => ({ op: 'adicionar_opcao', campo: c.id, opcao: { rotulo: r } })), c.id);
};

const EXEMPLOS = 'Tente frases como "adicione um campo de motorista", "coloque a data antes do veículo" ou "peça aprovação acima de 10 mil".';
/** @param {Mesa} mesa @param {string} frase @returns {Lido} */
const lerUma = (mesa, frase) => {
  const chata = achatar(frase);
  for (const [r, fazer] of FRASES) {
    const m = new RegExp(r.source, 'd').exec(chata);
    if (!m) continue;
    const onde = /** @type {any} */ (m).indices;
    try { return fazer(mesa, (n) => (onde[n] ? frase.slice(...onde[n]) : ''), frase); } catch (e) {
      if (e instanceof Duvida) return { passos: [], perguntas: [e.message], naoDa: [] };
      if (e instanceof NaoDa) return { passos: [], perguntas: [], naoDa: [e.message] };
      throw e;
    }
  }
  return { passos: [], perguntas: [], naoDa: [`Não entendi "${frase}". ${EXEMPLOS}`], fora: true };
};

/** Um pedido pode trazer várias frases; ponto e quebra de linha separam, menos o ponto de "10.000". @param {string} texto */
export const partirFrases = (texto) => texto.split(/(?:\.(?!\d)|[;\n!?])+/).map((f) => limparFrase(f)).filter(Boolean);
/** Tira a cortesia do começo. @param {string} f */
const limparFrase = (f) => { const s = f.trim(); const m = /^(?:(?:por favor|tambem|agora|e|ai|entao|ok|certo|sim|pode|queria que voce|quero que|voce pode)[\s,]+)+/.exec(achatar(s)); return (m ? s.slice(m[0].length) : s).trim(); };

/** Responde à pergunta que ficou no ar, se a frase for só a resposta. @param {Mesa} mesa @param {Espera|null|undefined} espera @param {string} texto @returns {Lido|null} */
export const lerResposta = (mesa, espera, texto) => {
  const comeca = /^(?:adicion|inclu|coloqu|tir|retir|remov|cri|quero|mud|renome|publi|desativ|avis|nao)\w*\b/.test(achatar(texto.trim()));
  if (!espera || comeca) return null;
  if (espera.tipo === 'campos') {
    // Repetir o que já está lá não é erro: só o que falta entra.
    const tem = new Set(camposVivos(mesa.def).map((x) => achatar(x.rotulo)));
    const ditos = partirLista(texto.replace(RESPOSTA, ''));
    const faltam = ditos.filter((d) => !tem.has(achatar(limpar(d))));
    return ditos.length && !faltam.length ? { passos: [], perguntas: ['Esses já estão no formulário. O que mais cada registro deve ter?'], naoDa: [], espera } : camposNovos(mesa, faltam);
  }
  const c = campoDe(mesa.def, espera.campo);
  return c ? opcoesNovas(mesa, c, partirLista(texto.replace(RESPOSTA, ''))) : null;
};
const RESPOSTA = /^\s*(?:s[ãa]o|as op[çc][õo]es s[ãa]o|pode ser|ser[ãa]o)\s*:?\s+/iu;

/** Lê uma frase sobre o que está na mesa. */
export const lerFrase = lerUma;

const OQUE = String.raw`(modulo|aplicativo|app|formulario|cadastro|controle|registro|lancamento|tela|checklist)`;
/** "Me crie um…", "quero lançar…", "preciso controlar…" ou só "controle de…", que é como as pessoas pedem. */
const CRIAR = [
  new RegExp(String.raw`^(?:me\s+)?(?:cri|quer|mont|faz|fac|precis|gostaria)\w*\s+(?:para mim\s+|pra mim\s+)?(?:de\s+|fazer\s+|criar\s+)*(?:um|uma|o|a)?\s*(?:novo\s+|nova\s+)?${OQUE}\b\s*(.*)$`),
  /^(?:me\s+)?(?:quer|precis|gostaria)\w*\s+(?:de\s+)?(lancar|controlar|registrar|anotar)\b\s*(.*)$/,
  /^(controle|registro|lancamento|cadastro|checklist)\s+(d[eoa]s?\s+.*)$/,
];
/** O que sobra no começo do nome depois de "controle de", "lançamento de"… */
const SOBRA = /^(?:(?:de|do|da|dos|das|para|pra|o|a|os|as)\s+|(?:registrar|controlar|lancar|anotar)\s+|(?:controle|registro|lancamento|cadastro)s?\s+d[eoa]s?\s+)+/;
/**
 * A frase pede uma coisa nova? Devolve o nome e os campos ditos.
 * @param {string} frase @returns {{ aplicativo: boolean, nome: string, campos: string[], offline: boolean, noMapa: boolean }|null}
 */
export const lerCriacao = (frase) => {
  const chata = achatar(frase);
  const m = CRIAR.reduce((/** @type {RegExpExecArray|null} */ achou, r) => achou ?? new RegExp(r.source, 'd').exec(chata), null);
  // "Quero lançar 50 litros de diesel" é um lançamento, não um módulo.
  if (!m || /^\d/.test(m[2].trim())) return null;
  const onde = /** @type {any} */ (m).indices;
  const que = achatar(m[1]);
  let resto = frase.slice(...onde[2]);
  const offline = /\b(offline|sem internet|sem sinal)\b/.test(achatar(resto));
  resto = resto.replace(/\s*,?\s*(?:que\s+funcione\s+)?\b(?:offline|sem internet|sem sinal)\b/iu, '');
  const noMapa = /\bn[oa]\s+(?:meu\s+|nosso\s+)?mapa\b/.test(achatar(resto));
  resto = resto.replace(/\s*,?\s*\bn[oa]\s+(?:meu\s+|nosso\s+)?mapa\b/iu, '').replace(/\s+(?:pra|para)\s+(?:mim|n[óo]s|gente|a\s+gente)\b/iu, '');
  const corte = /\s*(?:[:,]|\b(?:com|que tenha|contendo)\b)\s*(?:os\s+campos\s*:?|campos\s*:?)?\s*/iu.exec(resto);
  const inteiro = (corte ? resto.slice(0, corte.index) : resto).trim();
  const titulo = inteiro.slice(SOBRA.exec(achatar(inteiro))?.[0].length ?? 0);
  const campos = corte ? partirLista(resto.slice(corte.index + corte[0].length)) : [];
  return { aplicativo: ['aplicativo', 'app'].includes(que), nome: rotulo(que === 'checklist' ? `Checklist ${inteiro}` : titulo), campos, offline, noMapa };
};

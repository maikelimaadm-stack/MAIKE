/**
 * MAK Studio — montar pela tela o que a conversa já montava: a conta de um campo, quando ele aparece, as partes do
 * formulário e o que vem de um cadastro ligado. Aqui só se traduz a escolha da pessoa para as alterações da lista
 * fechada e de volta; quem confere e calcula é o motor de sempre.
 */
import { formatarNumero } from '@/lib/dinheiroDecimal';
import { t } from '@/lib/i18n';
import { CATALOGO_DO_MAIKE } from '../../../compartilhado/makStudio/hospedeiro/maike.js';
import { novoIdDe } from '../../../compartilhado/makStudio/constantes.js';
import { camposVivos, dependenciasDosCampos } from '../../../compartilhado/makStudio/definicao.js';
import { campoNoMotor, motorDe } from '../../../compartilhado/makStudio/motor.js';
import { casasDoCampo, grandezaDoCampo, tipoDe, unidadeDoCampo } from '../../../compartilhado/makStudio/tipos.js';
import { lerGrandeza } from '../../../compartilhado/plataforma/grandezas.js';

/** Casas que um número fixo da conta aceita, e as partes inteiras de qualquer número escrito aqui. */
export const CASAS_DA_CONTA = 8;
export const INTEIROS_NA_TELA = 14;
/** Dá para mostrar e guardar de volta igual? O que não dá fica como está, em vez de sair arredondado. @param {string} n @param {number} casas */
const cabeNaTela = (n, casas) => { const m = /^-?(\d+)(?:\.(\d+))?$/.exec(n); return m !== null && m[1].length <= INTEIROS_NA_TELA && (m[2] ?? '').replace(/0+$/, '').length <= casas; };

/** @typedef {Record<string, any>} Campo */
/** @typedef {{ sinal: string, campo: string, numero: string }} Parcela `campo` vazio = um número escrito (`numero`, com ponto) */

/* ── A conta ─────────────────────────────────────────────────────────────────────────────────────────────── */

export const SINAIS = Object.freeze({ multiplicar: '×', dividir: '÷', somar: '+', subtrair: '−' });
export const LIMITE_DE_PARCELAS = 6;
/** @returns {Parcela[]} */
export const contaVazia = () => [{ sinal: '', campo: '', numero: '' }, { sinal: 'multiplicar', campo: '', numero: '' }];

/** Os números que entram numa conta. Fica de fora o próprio campo e o que já depende dele, que fecharia um círculo. @param {Campo} def @param {string} [id] */
export const camposParaConta = (def, id) => {
  const vivos = camposVivos(def);
  const deps = dependenciasDosCampos(vivos);
  const chega = (/** @type {string} */ de, /** @type {Set<string>} */ vistos = new Set()) => de === id || (deps[de] ?? []).some((/** @type {string} */ d) => !vistos.has(d) && chega(d, vistos.add(d)));
  return vivos.filter((c) => tipoDe(c.tipo)?.base === 'numero' && !(id && chega(c.id)));
};
/** As parcelas na ordem da tela viram a árvore do motor: cada sinal age sobre tudo o que veio antes. @param {readonly Parcela[]} parcelas */
export const arvoreDaConta = (parcelas) => parcelas.reduce((/** @type {any} */ antes, p) => {
  const no = p.campo ? { campo: p.campo } : { valor: p.numero };
  return antes ? { op: p.sinal, args: [antes, no] } : no;
}, null);

/** A árvore como parcelas, ou `null` quando ela diz algo que esta tela não monta (total de itens, condição, conversão…). @param {any} arvore @returns {Parcela[]|null} */
export const parcelasDaConta = (arvore) => {
  const folha = (/** @type {any} */ no, /** @type {string} */ sinal) => {
    if (typeof no?.campo === 'string' && Object.keys(no).length === 1) return { sinal, campo: no.campo, numero: '' };
    if (typeof no?.valor === 'string' && Object.keys(no).length === 1 && cabeNaTela(no.valor, CASAS_DA_CONTA)) return { sinal, campo: '', numero: no.valor };
    return null;
  };
  if (!Object.hasOwn(SINAIS, String(arvore?.op)) || !Array.isArray(arvore.args) || arvore.args.length < 2) return null;
  const [primeiro, ...outros] = arvore.args;
  const inicio = folha(primeiro, '') ? [folha(primeiro, '')] : parcelasDaConta(primeiro);
  const resto = outros.map((/** @type {any} */ no) => folha(no, arvore.op));
  if (!inicio || resto.includes(null) || inicio.length + resto.length > LIMITE_DE_PARCELAS) return null;
  return /** @type {Parcela[]} */ ([...inicio, ...resto]);
};

/** "(Peso bruto − Tara) × Preço": o parêntese aparece quando a ordem da escola daria outro resultado. @param {any} arvore @param {readonly Campo[]} campos @returns {string} */
export const contaEmPalavras = (arvore, campos) => {
  const parcelas = parcelasDaConta(arvore);
  if (!parcelas) return t('studio.contaPropria', 'conta própria');
  const forte = (/** @type {string} */ s) => s === 'multiplicar' || s === 'dividir';
  return parcelas.reduce((texto, p, i) => {
    const nome = p.campo ? String(campos.find((c) => c.id === p.campo)?.rotulo ?? t('studio.campoRetirado', 'campo retirado')) : formatarNumero(p.numero, { casasMax: CASAS_DA_CONTA });
    if (!i) return nome;
    const anterior = parcelas[i - 1].sinal;
    return `${forte(p.sinal) && anterior && !forte(anterior) ? `(${texto})` : texto} ${SINAIS[/** @type {keyof typeof SINAIS} */ (p.sinal)]} ${nome}`;
  }, '');
};

/**
 * O que a conta mede: dinheiro, volume em m³… É o motor quem diz, a partir dos campos citados.
 * @param {any} arvore @param {readonly Campo[]} campos @returns {{ problema: string } | { grandeza: any, unidade: string|null }}
 */
export const medidaDaConta = (arvore, campos) => {
  const r = /** @type {any} */ (motorDe([...campos]).conferirFormula(arvore));
  if (!r.ok) return { problema: r.erros.some((/** @type {any} */ e) => e.codigo === 'UNIDADE_INCOMPATIVEL') ? t('studio.medidasDiferentes', 'Esses campos medem coisas diferentes e não se somam. Troque o sinal ou o campo.') : r.erros[0]?.mensagem ?? t('studio.contaInvalida', 'Esta conta não fecha.') };
  const chaves = Object.entries(r.grandeza ?? {});
  if (!chaves.length) return { grandeza: null, unidade: null };
  if (chaves.length > 1 || chaves[0][1] !== 1) return { grandeza: r.grandeza, unidade: null };
  const [chave] = chaves[0];
  // A unidade fica escrita como está no campo de onde ela veio ("m³", e não "m3").
  const origem = campos.find((c) => {
    const g = grandezaDoCampo(/** @type {any} */ (c));
    if (typeof g !== 'string') return false;
    try { return Object.keys(lerGrandeza(g, unidadeDoCampo(/** @type {any} */ (c)) ?? undefined))[0] === chave; } catch { return false; }
  });
  const [grandeza, unidade] = chave.split(':');
  return { grandeza, unidade: origem?.unidade ?? unidade ?? null };
};

/* ── Quando o campo aparece ──────────────────────────────────────────────────────────────────────────────── */

const NOME_DO_OPERADOR = {
  get igual() { return t('studio.for', 'For'); }, get diferente() { return t('studio.naoFor', 'Não for'); },
  get maior() { return t('studio.estiverAcimaDe', 'Estiver acima de'); }, get menor() { return t('studio.estiverAbaixoDe', 'Estiver abaixo de'); },
  get nao_vazio() { return t('studio.estiverPreenchido', 'Estiver preenchido'); }, get vazio() { return t('studio.estiverSemPreencher', 'Estiver sem preencher'); },
};
/** Que comparações fazem sentido para o campo, na ordem da lista. @param {Campo|undefined} c @returns {Array<{ value: string, label: string }>} */
export const operadoresDoCampo = (c) => {
  // O que o motor não lê (período, posição no mapa) não serve de condição.
  if (!c || !campoNoMotor(c)) return [];
  const base = tipoDe(c.tipo)?.base;
  const ops = base === 'logico' ? ['igual'] : base === 'opcao' ? ['igual', 'diferente', 'nao_vazio', 'vazio'] : base === 'numero' ? ['maior', 'menor', 'igual', 'nao_vazio', 'vazio'] : base === 'opcoes' || base === 'arquivos' || base === 'linhas' ? [] : ['nao_vazio', 'vazio'];
  return ops.map((value) => ({ value, label: NOME_DO_OPERADOR[/** @type {keyof typeof NOME_DO_OPERADOR} */ (value)] }));
};
export const semValor = (/** @type {string} */ op) => op === 'vazio' || op === 'nao_vazio';
/** Campos de que outro pode depender. @param {Campo} def @param {string} [menos] */
export const camposDaCondicao = (def, menos) => camposVivos(def).filter((c) => c.id !== menos && operadoresDoCampo(c).length > 0);

/** A condição como a tela a mostra; `null` = é mais do que ela monta. @param {any} cond @param {readonly Campo[]} campos @returns {{ campo: string, op: string, valor: string }|null} */
export const escolhaDaCondicao = (cond, campos) => {
  const c = campos.find((x) => x.id === cond?.campo);
  if (!c || !operadoresDoCampo(c).some((o) => o.value === cond.op) || (cond.valor !== undefined && typeof cond.valor === 'object')) return null;
  if (tipoDe(c.tipo)?.base === 'numero' && !semValor(cond.op) && !cabeNaTela(String(cond.valor), casasDoCampo(/** @type {any} */ (c)))) return null;
  return { campo: c.id, op: cond.op, valor: semValor(cond.op) ? '' : typeof cond.valor === 'boolean' ? (cond.valor ? 'sim' : 'nao') : String(cond.valor ?? '') };
};
/** @param {{ campo: string, op: string, valor: any }} f `valor` já lido: número com ponto, id da opção, "sim"/"nao" @param {readonly Campo[]} campos */
export const condicaoEscolhida = (f, campos) => {
  if (semValor(f.op)) return { campo: f.campo, op: f.op };
  return { campo: f.campo, op: f.op, valor: tipoDe(campos.find((c) => c.id === f.campo)?.tipo)?.base === 'logico' ? f.valor === 'sim' : f.valor };
};

/* ── As partes do formulário ─────────────────────────────────────────────────────────────────────────────── */

/** @param {any[]} secoes */
const telas = (secoes) => [{ op: 'definir_telas', telas: { formulario: { secoes } } }];
/** @param {Campo} def @returns {any[]} */
const secoesDe = (def) => def.telas?.formulario?.secoes ?? [];

/** A primeira divisão leva o que já existe para "Dados", para nada ficar sem lugar. @param {Campo} def @param {string} rotulo */
export const novaParte = (def, rotulo) => {
  const secoes = secoesDe(def);
  const postos = new Set(secoes.flatMap((s) => s.grupos.flat()));
  const soltos = camposVivos(def).filter((c) => !postos.has(c.id)).map((c) => [c.id]);
  const antes = soltos.length ? [...secoes, { id: novoIdDe('dados', secoes.map((s) => s.id), 's'), rotulo: secoes.length ? t('studio.outrosDados', 'Outros dados') : t('studio.dados', 'Dados'), grupos: soltos }] : secoes;
  return telas([...antes.map((s) => ({ ...s, rotulo: s.rotulo ?? t('studio.dados', 'Dados') })), { id: novoIdDe(rotulo, antes.map((s) => s.id), 's'), rotulo, grupos: [] }]);
};
/** @param {Campo} def @param {string} id @param {string} rotulo */
export const renomearParte = (def, id, rotulo) => telas(secoesDe(def).map((s) => (s.id === id ? { ...s, rotulo } : s)));
/** @param {Campo} def @param {string} id @param {-1|1} passo */
export const moverParte = (def, id, passo) => {
  const secoes = [...secoesDe(def)];
  const i = secoes.findIndex((s) => s.id === id);
  const [s] = secoes.splice(i, 1);
  secoes.splice(i + passo, 0, s);
  return telas(secoes);
};
/** Tira a divisão, nunca os campos: eles vão para a parte de cima (ou para a de baixo, se era a primeira). @param {Campo} def @param {string} id */
export const retirarParte = (def, id) => {
  const secoes = secoesDe(def);
  const i = secoes.findIndex((s) => s.id === id);
  const destino = i > 0 ? i - 1 : i + 1;
  return telas(secoes.flatMap((s, n) => (n === i ? [] : n === destino ? [{ ...s, grupos: i > 0 ? [...s.grupos, ...secoes[i].grupos] : [...secoes[i].grupos, ...s.grupos] }] : [s])));
};

/* ── O que vem de um cadastro ligado ─────────────────────────────────────────────────────────────────────── */

/** Os campos que apontam para um cadastro ou para outro módulo. @param {Campo} def */
export const ligacoesDe = (def) => camposVivos(def).filter((c) => c.tipo === 'vinculo');
/** O que dá para trazer do cadastro escolhido neste campo e ainda não veio. @param {Campo} def @param {Campo} c @returns {Array<{ id: string, nome: string, base: string }>} */
export const dadosQueFaltam = (def, c) => (c.multiplo === true ? [] : Object.entries(CATALOGO_DO_MAIKE.alvos[String(c.alvo)]?.dados ?? {})
  .filter(([id]) => !camposVivos(def).some((x) => x.copiado_de?.vinculo === c.id && x.copiado_de.dado === id))
  .map(([id, d]) => ({ id, nome: d.nome, base: d.base })));
/** O campo novo, preenchido sozinho quando a pessoa escolhe o cadastro. Fica logo depois dele. @param {Campo} def @param {Campo} c @param {{ id: string, nome: string, base: string }} dado */
export const trazerDado = (def, c, dado) => {
  const secao = secoesDe(def).find((s) => s.grupos.flat().includes(c.id))?.id;
  const vivos = camposVivos(def);
  const repetido = vivos.some((x) => x.rotulo === dado.nome);
  return [{
    op: 'adicionar_campo', ...(secao ? { secao } : {}),
    campo: { tipo: dado.base === 'numero' ? 'decimal' : 'texto_curto', rotulo: repetido ? `${dado.nome} (${c.rotulo})` : dado.nome, somente_leitura: true, copiado_de: { vinculo: c.id, dado: dado.id } },
  }];
};
/** Os nomes do que já vem do cadastro. @param {Campo} def @param {Campo} c */
export const dadosTrazidos = (def, c) => camposVivos(def).filter((x) => x.copiado_de?.vinculo === c.id).map((x) => String(x.rotulo));

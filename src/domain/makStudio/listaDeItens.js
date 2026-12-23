/**
 * MAK Studio (D-PROD-783) — montar pela tela uma lista de itens (os itens de uma nota, de uma carga) e os totais dela. Aqui
 * só se traduz a escolha da pessoa para as alterações da lista fechada; quem confere e calcula é o motor de sempre.
 */
import { t } from '@/lib/i18n';
import { medidaDaConta } from './montagem';
import { OPERACOES_DO_MODULO, aplicarNaDefinicao } from '../../../compartilhado/makStudio/alteracoes.js';
import { novoIdDe, semAcento } from '../../../compartilhado/makStudio/constantes.js';
import { cabeNoItem, campoDe, camposVivos } from '../../../compartilhado/makStudio/definicao.js';
import { CATALOGO_DO_MAIKE } from '../../../compartilhado/makStudio/hospedeiro/maike.js';
import { comoNasce } from '../../../compartilhado/makStudio/simulado/palavras.js';
import { campoAutomatico, casasDoCampo, catalogoDeTipos, grandezaDoCampo, tipoDe } from '../../../compartilhado/makStudio/tipos.js';
import { GRANDEZAS, UNIDADES } from '../../../compartilhado/plataforma/grandezas.js';

/** @typedef {Record<string, any>} Campo */
/** Os tipos que entram num item, para a lista de escolha. @type {Array<{ value: string, label: string }>} */
export const TIPOS_DO_ITEM = catalogoDeTipos().filter((x) => cabeNoItem(x.id)).map((x) => ({ value: String(x.id), label: String(x.nome) }));
const ALVOS = CATALOGO_DO_MAIKE.alvos;
const funcional = (/** @type {unknown} */ alvo) => ALVOS[String(alvo)]?.estado === 'funcional';

/** O mesmo palpite da conversa ("Quantidade" nasce número), só com o que cabe num item. @param {string} nome @returns {Campo} */
export const comoNasceNoItem = (nome) => {
  // Filtro, ordem e busca são da lista de registros, que não olha dentro dos itens.
  const { filtro: _f, ordenavel: _o, pesquisa: _p, ...c } = comoNasce(nome);
  const serve = cabeNoItem(c.tipo) && !['opcao', 'opcoes'].includes(String(tipoDe(c.tipo)?.base)) && (c.tipo !== 'vinculo' || funcional(c.alvo));
  return serve ? c : { tipo: 'texto_curto' };
};
/** A opção escrita duas vezes, também com outra maiúscula ou sem acento. @param {string} opcoes uma por linha */
export const opcaoRepetida = (opcoes) => { const l = linhas(opcoes); return l.find((x, i) => l.findIndex((y) => semAcento(y) === semAcento(x)) !== i); };
const linhas = (/** @type {string} */ s) => [...new Set(s.split('\n').map((x) => x.trim()).filter(Boolean))];
/** O código de um campo de item começa diferente do de um campo do módulo: os dois podem ter o mesmo nome. */
const idDoItem = (/** @type {string} */ nome, /** @type {Iterable<string>} */ usados) => novoIdDe(nome, usados, 'i');

/** Uma lista de itens nova, com um campo por nome escrito. @param {{ rotulo: string, nomes: string, obrigatorio: boolean, secao?: string|null }} f */
export const novaListaDeItens = ({ rotulo, nomes, obrigatorio, secao }) => {
  /** @type {string[]} */ const ids = [];
  const campos = linhas(nomes).map((nome) => { const id = idDoItem(nome, ids); ids.push(id); return { id, ...comoNasceNoItem(nome), rotulo: nome }; });
  return [{ op: 'adicionar_campo', ...(secao ? { secao } : {}), campo: { tipo: 'subtabela', rotulo: rotulo.trim(), ...(obrigatorio ? { obrigatorio: true } : {}), campos } }];
};

/* ── O campo do item ─────────────────────────────────────────────────────────────────────────────────────── */

/** As unidades de uma medida, como se escrevem. @param {string} tipo @returns {string[]} vazio = o tipo não tem unidade para escolher */
export const unidadesDoTipo = (tipo) => {
  const g = tipoDe(tipo)?.grandeza;
  if (!g || g === 'dinheiro') return [];
  const escrita = (/** @type {string} */ u) => u.replace('m2', 'm²').replace('m3', 'm³');
  return [GRANDEZAS[/** @type {keyof typeof GRANDEZAS} */ (g)], ...Object.keys(UNIDADES[g] ?? {})].map(escrita);
};
/** A unidade em que o tipo nasce quando ninguém escolhe outra. @param {string} tipo */
export const unidadePadrao = (tipo) => { const x = tipoDe(tipo); return x?.unidade ?? unidadesDoTipo(tipo)[0] ?? ''; };

/** De que outro cadastro do mesmo item este pode depender: "Máquina: Combustíveis aceitos". @param {Campo} lista @param {string} alvo @param {string} [id] @returns {Array<{ value: string, label: string }>} */
export const dependenciasPossiveis = (lista, alvo, id) => camposVivos(lista).filter((c) => c.tipo === 'vinculo' && c.id !== id && c.multiplo !== true)
  .flatMap((c) => Object.entries(ALVOS[String(c.alvo)]?.listas ?? {}).filter(([, l]) => l.alvo === alvo).map(([k, l]) => ({ value: `${c.id}:${k}`, label: `${c.rotulo}: ${l.nome}` })));
/** @param {Campo|null} campo */
export const dependeDe = (campo) => (campo?.restrito_por ? `${campo.restrito_por.vinculo}:${campo.restrito_por.lista}` : '');

const igual = (/** @type {any} */ a, /** @type {any} */ b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/**
 * O campo de um item, novo ou existente, vira alterações da lista fechada: no que já existe, só o que mudou.
 * @param {Campo} lista @param {Campo|null} campo
 * @param {{ rotulo: string, tipo: string, alvo: string, obrigatorio: boolean, ajuda: string, opcoes: string, unidade: string, casas: string, depende: string, montado: Campo }} f `montado`: a conta e a condição prontas
 */
export const alteracoesDoCampoDoItem = (lista, campo, f) => {
  const base = tipoDe(f.tipo)?.base;
  const temOpcoes = base === 'opcao' || base === 'opcoes';
  const [vinculo, qual] = f.depende.split(':');
  const quer = {
    rotulo: f.rotulo.trim(), obrigatorio: (f.obrigatorio && !campoAutomatico({ tipo: f.tipo })) || null, ajuda: f.ajuda.trim() || null,
    ...(unidadesDoTipo(f.tipo).length ? { unidade: f.unidade === unidadePadrao(f.tipo) ? null : f.unidade } : {}),
    ...(base === 'numero' ? { casas: f.casas === '' ? null : Number(f.casas) } : {}),
    ...(f.tipo === 'vinculo' ? { restrito_por: f.depende ? { vinculo, lista: qual } : null } : {}),
    // Quem depende de outro cadastro do item não pode já vir preenchido.
    ...(f.depende && campo?.padrao !== undefined ? { padrao: null } : {}),
    ...f.montado,
  };
  const ditas = temOpcoes ? linhas(f.opcoes) : [];
  // A opção que saiu não pode continuar sendo o valor inicial.
  if (temOpcoes && campo?.padrao !== undefined) {
    const fica = [campo.padrao].flat().filter((id) => ditas.includes(campo.opcoes?.find((/** @type {any} */ o) => o.id === id)?.rotulo));
    quer.padrao = !fica.length ? null : base === 'opcoes' ? fica : fica[0];
  }
  if (!campo) {
    const id = idDoItem(quer.rotulo, (lista.campos ?? []).map((/** @type {Campo} */ c) => c.id));
    const nasce = comoNasceNoItem(quer.rotulo);
    return [{ op: 'adicionar_campo_do_item', lista: lista.id, campo: {
      id, ...(nasce.tipo === f.tipo && (nasce.alvo ?? '') === f.alvo && nasce.padrao !== undefined && !f.depende ? { padrao: nasce.padrao } : {}), tipo: f.tipo, ...(f.tipo === 'vinculo' ? { alvo: f.alvo } : {}),
      ...Object.fromEntries(Object.entries(quer).filter(([, v]) => v !== null && v !== undefined)), ...(temOpcoes ? { opcoes: ditas.map((rotulo, i) => ({ id: `o_${i + 1}`, rotulo })) } : {}),
    } }];
  }
  const onde = { lista: lista.id, campo: campo.id };
  // A mesma unidade escrita por extenso no campo não é mudança.
  const dados = Object.fromEntries(Object.entries(quer).filter(([k, v]) => !igual(v, campo[k]) && !(k === 'unidade' && v === null && campo.unidade === unidadePadrao(f.tipo))));
  const antes = /** @type {any[]} */ (campo.opcoes ?? []);
  const ids = antes.map((o) => o.id);
  const novas = ditas.filter((d) => !antes.some((o) => o.rotulo === d)).map((rotulo) => { const id = novoIdDe(rotulo, ids, 'o'); ids.push(id); return { id, rotulo }; });
  const todas = [...antes, ...novas];
  // Na ordem em que foram escritas; a que não é mais oferecida vai para o fim, inativa.
  const lugar = (/** @type {any} */ o) => { const i = ditas.indexOf(o.rotulo); return i < 0 ? ditas.length : i; };
  const ordem = [...todas].sort((a, b) => lugar(a) - lugar(b)).map((o) => o.id);
  return [
    ...(Object.keys(dados).length ? [{ op: 'alterar_campo_do_item', ...onde, dados }] : []),
    ...novas.map((opcao) => ({ op: 'adicionar_opcao_do_item', ...onde, opcao })),
    // Opção tirada só deixa de ser oferecida: quem já a usou continua com ela.
    ...antes.filter((o) => temOpcoes && (o.inativa === true) === ditas.includes(o.rotulo)).map((o) => ({ op: 'alterar_opcao_do_item', ...onde, opcao: o.id, dados: { inativa: o.inativa === true ? null : true } })),
    ...(igual(todas.map((o) => o.rotulo).filter((r) => ditas.includes(r)), ditas) ? [] : [{ op: 'ordenar_opcoes_do_item', ...onde, ordem }]),
  ];
};

/* ── O total ─────────────────────────────────────────────────────────────────────────────────────────────── */

export const CONTAGEM = 'contagem';
/** @returns {Array<{ value: string, label: string }>} */
export const operacoesDoTotal = () => [
  { value: 'soma', label: t('studio.totalSoma', 'Soma') }, { value: CONTAGEM, label: t('studio.totalContagem', 'Quantos itens') }, { value: 'media', label: t('studio.totalMedia', 'Média') },
  { value: 'minimo', label: t('studio.totalMenor', 'Menor valor') }, { value: 'maximo', label: t('studio.totalMaior', 'Maior valor') },
];
/** As listas de itens em uso. @param {Campo} def */
export const listasDeItens = (def) => camposVivos(def).filter((c) => c.tipo === 'subtabela');
/** Os números de um item. @param {Campo|undefined} lista */
export const numerosDoItem = (lista) => camposVivos(lista ?? {}).filter((c) => tipoDe(c.tipo)?.base === 'numero');
/** Os totais de uma lista. @param {Campo} def @param {string} lista */
export const totaisDaLista = (def, lista) => camposVivos(def).filter((c) => c.tipo === 'totalizador' && c.total?.itens === lista);
/** "Soma de Valor", "Quantos itens". @param {Campo|undefined} lista @param {Campo} total */
export const totalEmPalavras = (lista, total) => {
  const operacao = operacoesDoTotal().find((o) => o.value === (total?.operacao ?? 'soma'))?.label ?? '';
  const campo = campoDe(lista ?? {}, total?.campo)?.rotulo;
  return campo ? t('studio.totalDe', '{{operacao}} de {{campo}}', { operacao, campo }) : operacao;
};

/** A medida e as casas que o total herda do campo que ele usa; nulo = não diz. @param {Campo} def @param {Campo} total @returns {{ grandeza: any, unidade: string|null, casas: number|null }} */
export const herdaDoItem = (def, total) => {
  const lista = campoDe(def, total.itens);
  const c = campoDe(lista, total.campo);
  if (total.operacao === CONTAGEM || !c) return { grandeza: null, unidade: null, casas: 0 };
  const daConta = c.tipo === 'formula' && !grandezaDoCampo(c) ? medidaDaConta(c.formula, camposVivos(lista)) : null;
  const medida = daConta && 'grandeza' in daConta ? daConta : { grandeza: grandezaDoCampo(c), unidade: c.unidade ?? (tipoDe(c.tipo)?.grandeza ? tipoDe(c.tipo)?.unidade ?? null : null) };
  // Três ou quatro casas é o que o tipo aceita, não o que a pessoa pediu: aí o total mostra só as que tiver.
  const casas = casasDoCampo(c);
  const ditas = Number.isInteger(c.casas) || casas <= 2 ? casas : null;
  return { grandeza: medida.grandeza ?? null, unidade: medida.unidade ?? null, casas: total.operacao === 'media' ? (casas <= 2 ? 2 : ditas) : ditas };
};
const HERDADOS = /** @type {const} */ (['grandeza', 'unidade', 'casas']);

/** O total, novo ou mudado. @param {Campo} def @param {Campo|null} campo @param {{ rotulo: string, lista: string, operacao: string, campo: string }} f @returns {{ id: string, alteracoes: any[], campo: Campo }} `campo`: como ele vai ficar */
export const alteracoesDoTotal = (def, campo, f) => {
  const total = { itens: f.lista, ...(f.operacao === CONTAGEM ? {} : { campo: f.campo }), operacao: f.operacao };
  const herda = herdaDoItem(def, total);
  const rotulo = f.rotulo.trim();
  if (!campo) {
    const id = novoIdDe(rotulo, (def.campos ?? []).map((/** @type {Campo} */ c) => c.id));
    const novo = { id, tipo: 'totalizador', rotulo, total, ...Object.fromEntries(HERDADOS.filter((k) => herda[k] !== null).map((k) => [k, herda[k]])) };
    const secao = (def.telas?.formulario?.secoes ?? []).find((/** @type {any} */ s) => s.grupos.flat().includes(f.lista))?.id;
    // Junto da lista de que ele sai, para se ver enquanto se preenche.
    return { id, campo: novo, alteracoes: [{ op: 'adicionar_campo', ...(secao ? { secao } : {}), campo: novo }] };
  }
  const quer = { rotulo, total, ...herda };
  const mesmoTotal = campo.total?.itens === total.itens && (campo.total?.campo ?? null) === (total.campo ?? null) && (campo.total?.operacao ?? 'soma') === total.operacao;
  const dados = Object.fromEntries(Object.entries(quer).filter(([k, v]) => (k === 'rotulo' ? v !== campo.rotulo : !mesmoTotal && !igual(v, campo[k]))));
  return { id: campo.id, campo: { ...campo, ...Object.fromEntries(Object.entries(dados).map(([k, v]) => [k, v ?? undefined])) }, alteracoes: Object.keys(dados).length ? [{ op: 'alterar_campo', campo: campo.id, dados }] : [] };
};

/**
 * Mudou a medida ou as casas de um campo do item: os totais que as herdaram acompanham, no mesmo pedido.
 * @param {Campo} def @param {any[]} alteracoes @param {readonly string[]} publicados
 */
export const comTotaisEmDia = (def, alteracoes, publicados) => {
  const r = aplicarNaDefinicao(def, alteracoes, { operacoes: OPERACOES_DO_MODULO, publicados });
  if (r.ok !== true) return alteracoes;
  return [...alteracoes, ...camposVivos(r.definicao).filter((c) => c.tipo === 'totalizador' && campoDe(def, c.id)).flatMap((c) => {
    const [era, fica] = [herdaDoItem(def, c.total ?? {}), herdaDoItem(r.definicao, c.total ?? {})];
    const dados = Object.fromEntries(HERDADOS.filter((k) => !igual(era[k], fica[k]) && igual(era[k], c[k])).map((k) => [k, fica[k]]));
    return Object.keys(dados).length ? [{ op: 'alterar_campo', campo: c.id, dados }] : [];
  })];
};

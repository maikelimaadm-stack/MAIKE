/**
 * MAK Studio (D-PROD-785) — montar as etapas do processo pela tela. Aqui só se traduz a escolha da pessoa para as
 * alterações da lista fechada; quem confere é a definição, e quem decide a passagem é o servidor.
 */
import { t } from '@/lib/i18n';
import { condicaoEmPalavras } from './textosDoStudio';
import { LIMITES, novoIdDe } from '../../../compartilhado/makStudio/constantes.js';
import { campoDe, campoIndexado, camposVivos, etapasDe, serveDeQuadro } from '../../../compartilhado/makStudio/definicao.js';

/** @typedef {Record<string, any>} Definicao @typedef {{ de: string, para: string, acao?: string, grupo?: string, quando?: any }} Passagem */

/** As etapas como a tela as mostra; `null` = o módulo não tem. @param {Definicao} def */
export const etapasNaTela = (def) => {
  const e = etapasDe(def);
  return e && { ...e, opcoes: /** @type {any[]} */ (campoDe(def, e.campo)?.opcoes ?? []), rotulo: String(campoDe(def, e.campo)?.rotulo ?? '') };
};
/** Há etapas guardadas, mesmo que o campo delas já tenha saído? @param {Definicao} def */
export const temEtapas = (def) => def.fluxo?.etapas !== undefined;
/** As listas que já existem e podem virar etapas. @param {Definicao} def */
export const camposParaEtapas = (def) => camposVivos(def).filter((c) => serveDeQuadro(c) && c.visivel_se === undefined && (c.opcoes ?? []).filter((/** @type {any} */ o) => o.inativa !== true).length > 1);

/**
 * Cria as etapas num campo novo, ou numa lista que já existe: começa na primeira, encerra na última, e se passa de qualquer
 * uma para qualquer outra até alguém limitar.
 * @param {Definicao} def @param {{ campo: string, nomes: string[] }} o `campo` vazio = um campo novo com os `nomes`
 */
export const criarEtapas = (def, { campo, nomes }) => {
  if (campo) {
    const ids = (campoDe(def, campo)?.opcoes ?? []).filter((/** @type {any} */ o) => o.inativa !== true).map((/** @type {any} */ o) => o.id);
    return [{ op: 'definir_etapas', etapas: { campo, inicial: ids[0], fim: [ids[ids.length - 1]] } }];
  }
  const rotulo = t('studio.etapa', 'Etapa');
  const id = novoIdDe(rotulo, def.campos.map((/** @type {any} */ c) => c.id));
  /** @type {string[]} */ const usados = [];
  const opcoes = nomes.map((nome) => { const o = { id: novoIdDe(nome, usados, 'o'), rotulo: nome }; usados.push(o.id); return o; });
  // Há um máximo de campos com filtro: sem lugar, as etapas valem do mesmo jeito.
  const cabe = camposVivos(def).filter(campoIndexado).length < LIMITES.indexados;
  return [
    { op: 'adicionar_campo', campo: { id, tipo: 'situacao', rotulo, ...(cabe ? { filtro: true } : {}), opcoes } },
    { op: 'definir_etapas', etapas: { campo: id, inicial: usados[0], fim: [usados[usados.length - 1]] } },
  ];
};

/** Muda o que é da etapa: nome, cor, e se encerra. `id` vazio cria. @param {Definicao} def @param {string} id @param {{ rotulo: string, cor: string, encerra: boolean }} f */
export const salvarEtapa = (def, id, { rotulo, cor, encerra }) => {
  const e = /** @type {NonNullable<ReturnType<typeof etapasNaTela>>} */ (etapasNaTela(def));
  const novo = id || novoIdDe(rotulo, e.opcoes.map((o) => o.id), 'o');
  const fim = encerra ? [...new Set([...e.fim, novo])] : e.fim.filter((x) => x !== novo);
  return [
    id ? { op: 'alterar_opcao', campo: e.campo, opcao: id, dados: { rotulo, cor: cor || null } } : { op: 'adicionar_opcao', campo: e.campo, opcao: { id: novo, rotulo, ...(cor ? { cor } : {}) } },
    // Quem encerra não passa para nenhuma outra: a passagem que saía dela sai junto.
    { op: 'definir_etapas', etapas: { fim, ...(encerra && e.passagens ? semVazia(e.passagens.filter((p) => p.de !== novo)) : {}) } },
  ];
};
/** Sem nenhuma passagem na lista, volta a valer qualquer uma. @param {Passagem[]} passagens */
const semVazia = (passagens) => ({ passagens: passagens.length ? passagens : null });
/** Troca o lugar de uma etapa com a vizinha à vista. @param {Definicao} def @param {string} id @param {-1|1} passo */
export const moverEtapa = (def, id, passo) => {
  const e = /** @type {NonNullable<ReturnType<typeof etapasNaTela>>} */ (etapasNaTela(def));
  const ordem = e.opcoes.map((o) => o.id);
  const i = ordem.indexOf(id);
  [ordem[i], ordem[i + passo]] = [ordem[i + passo], ordem[i]];
  return [{ op: 'ordenar_opcoes', campo: e.campo, ordem }];
};
/** @param {Definicao} def @param {Passagem|null} antes a que se está mudando @param {Passagem} depois @returns {{ alteracoes: any[] }|{ problema: string }} */
export const salvarPassagem = (def, antes, depois) => {
  const todas = etapasDe(def)?.passagens ?? [];
  const lugar = antes ? todas.findIndex((p) => p.de === antes.de && p.para === antes.para) : -1;
  const outras = todas.filter((_, i) => i !== lugar);
  if (depois.de === depois.para) return { problema: t('studio.passagemMesmoLugar', 'Escolha duas etapas diferentes.') };
  if (outras.some((p) => p.de === depois.de && p.para === depois.para)) return { problema: t('studio.passagemRepetida', 'Esta passagem já está na lista.') };
  return { alteracoes: [{ op: 'definir_etapas', etapas: { passagens: lugar < 0 ? [...todas, depois] : todas.map((p, i) => (i === lugar ? depois : p)) } }] };
};
/** @param {Definicao} def @param {Passagem} p */
export const retirarPassagem = (def, p) => [{ op: 'definir_etapas', etapas: semVazia((etapasDe(def)?.passagens ?? []).filter((x) => x.de !== p.de || x.para !== p.para)) }];

/** Quem pode passar: uma ação do módulo ou um grupo de acesso. @param {Definicao} def @returns {Array<{ value: string, label: string }>} */
export const quemPodePassar = (def) => [
  { value: 'acao:editar', label: t('studio.quemAltera', 'Quem pode alterar') },
  { value: 'acao:confirmar', label: t('studio.quemConfirma', 'Quem pode confirmar') },
  { value: 'acao:aprovar', label: t('studio.quemAprova', 'Quem pode aprovar') },
  ...(def.grupos_acesso ?? []).map((/** @type {any} */ g) => ({ value: `grupo:${g.id}`, label: t('studio.quemEDoGrupo', 'Quem é do grupo {{nome}}', { nome: g.nome }) })),
];
/** @param {Passagem|null} p */
export const escolhaDeQuem = (p) => (p?.grupo ? `grupo:${p.grupo}` : `acao:${p?.acao ?? 'editar'}`);
/** @param {string} escolha @returns {{ acao?: string, grupo?: string }} */
export const quemEscolhido = (escolha) => { const [tipo, id] = escolha.split(':'); return tipo === 'grupo' ? { grupo: id } : id === 'editar' ? {} : { acao: id }; };
/** "Quem pode confirmar · só quando Peso preenchido". @param {Definicao} def @param {Passagem} p */
export const passagemEmPalavras = (def, p) => [
  quemPodePassar(def).find((x) => x.value === escolhaDeQuem(p))?.label ?? '',
  p.quando === undefined ? '' : t('studio.passaSoQuando', 'só quando {{condicao}}', { condicao: condicaoEmPalavras(p.quando, def.campos ?? []) }),
].filter(Boolean).join(' · ');

/**
 * O que um módulo criado faz noutro módulo (D-PROD-775): que campos servem para cada informação e o que isso vira na
 * definição. Quem diz o que cada destino pede é o catálogo; aqui não há nome de campo escrito à mão.
 */
import { t } from '@/lib/i18n';
import { novoIdDe } from '../../../compartilhado/makStudio/constantes.js';
import { camposVivos } from '../../../compartilhado/makStudio/definicao.js';
import { CATALOGO_DO_MAIKE } from '../../../compartilhado/makStudio/hospedeiro/maike.js';
import { tipoDe } from '../../../compartilhado/makStudio/tipos.js';

/** @type {Record<string, string>} */
const NOME = {
  get produto() { return t('studio.produto', 'Produto'); }, get deposito() { return t('studio.deposito', 'Depósito'); },
  get quantidade() { return t('studio.quantidade', 'Quantidade'); }, get data() { return t('studio.data', 'Data'); },
  get motivo() { return t('studio.motivoDaSaida', 'Motivo da saída'); },
};

/**
 * As informações que o destino pede, cada uma com os campos do módulo que servem. `texto`: escreve-se aqui mesmo.
 * @param {Record<string, any>} def @param {string} tipo
 */
export const informacoesDoEfeito = (def, tipo) => Object.entries(CATALOGO_DO_MAIKE.integracoes[tipo]?.parametros ?? {}).map(([id, p]) => ({
  id, nome: NOME[id] ?? p.nome, obrigatorio: p.obrigatorio === true, texto: p.base === 'texto',
  campos: p.base === 'texto' ? [] : camposVivos(def).filter((c) => tipoDe(c.tipo)?.base === p.base && (!p.alvo || c.alvo === p.alvo)).map((c) => ({ value: String(c.id), label: String(c.rotulo) })),
}));
/** O que falta criar no módulo antes de ligar. @param {ReturnType<typeof informacoesDoEfeito>} infos */
export const faltaParaOEfeito = (infos) => infos.filter((i) => i.obrigatorio && !i.texto && !i.campos.length).map((i) => i.nome);
/** O que a janela mostra ao abrir: o que já está ligado ou, no começo, o primeiro campo que serve. @param {ReturnType<typeof informacoesDoEfeito>} infos @param {any} [item] @returns {Record<string, string>} */
export const escolhasDoEfeito = (infos, item) => Object.fromEntries(infos.map((i) => [i.id, String((i.texto ? item?.liga?.[i.id]?.fixo : item?.liga?.[i.id]?.campo) ?? (item || i.texto ? '' : i.campos[0]?.value ?? ''))]));

/**
 * O efeito acontece na confirmação: sem ela, a confirmação é ligada junto.
 * @param {Record<string, any>} def @param {string} tipo @param {Record<string, string>} escolhas @param {any} [item] @returns {any[]}
 */
export const definirEfeito = (def, tipo, escolhas, item) => {
  const infos = informacoesDoEfeito(def, tipo);
  const liga = Object.fromEntries(infos.flatMap((i) => { const v = String(escolhas[i.id] ?? '').trim(); return v ? [[i.id, i.texto ? { fixo: v } : { campo: v }]] : []; }));
  const id = item?.id ?? novoIdDe(tipo.replace('.', ' '), (def.integracoes ?? []).map((/** @type {any} */ x) => x.id), 'i');
  return [...(def.fluxo?.confirmacao === true ? [] : [{ op: 'definir_fluxo', fluxo: { confirmacao: true } }]), { op: 'definir_integracao', item: { ...item, id, tipo, ativa: true, liga } }];
};

/**
 * MAK Studio — montar pela tela o que a conversa já montava: a conta de um campo, quando ele aparece, as partes do
 * formulário e o que vem de um cadastro ligado. Aqui só se traduz a escolha da pessoa para as alterações da lista
 * fechada e de volta; quem confere e calcula é o motor de sempre.
 */
import { t } from '@/lib/i18n';
import { operadoresDoCampo } from './condicao';
import { CATALOGO_DO_MAIKE } from '../../../compartilhado/makStudio/hospedeiro/maike.js';
import { novoIdDe, semAcento } from '../../../compartilhado/makStudio/constantes.js';
import { camposVivos, dependenciasDosCampos } from '../../../compartilhado/makStudio/definicao.js';
import { motorDe } from '../../../compartilhado/makStudio/motor.js';

export * from './condicao';
export * from './conta';

/** @typedef {Record<string, any>} Campo */

/* ── O que uma conta e uma condição podem citar ─────────────────────────────────────────────────────────── */

/** Os campos que o campo `id` pode citar. Fica de fora ele mesmo e o que já depende dele, que fecharia um círculo. @param {Campo} def @param {string} [id] */
const camposQuePodeCitar = (def, id) => {
  const vivos = camposVivos(def);
  if (!id) return vivos;
  const deps = dependenciasDosCampos(vivos);
  const chega = (/** @type {string} */ de, /** @type {Set<string>} */ vistos = new Set()) => de === id || (deps[de] ?? []).some((/** @type {string} */ d) => !vistos.has(d) && chega(d, vistos.add(d)));
  return vivos.filter((c) => !chega(c.id));
};
/** Campos de que outro pode depender. @param {Campo} def @param {string} [menos] */
export const camposDaCondicao = (def, menos) => camposQuePodeCitar(def, menos).filter((c) => operadoresDoCampo(c).length > 0);
/** O que entra numa conta: os números e as datas, e o resto para o "se". @param {Campo} def @param {string} [id] */
export const camposParaConta = camposDaCondicao;

/* ── O campo entre os outros ─────────────────────────────────────────────────────────────────────────────── */

/** Outro campo em uso com o mesmo nome: na lista, na planilha e na conversa, dois iguais não se distinguem. @param {Campo} def @param {string} nome @param {string} [id] */
export const campoComONome = (def, nome, id) => camposVivos(def).find((c) => c.id !== id && semAcento(c.rotulo) === semAcento(nome));

/**
 * Quem usa um valor restrito fica restrito também, e quem já dependia dele vai junto: senão o valor escaparia pela conta ou
 * pela condição. @param {Campo} def @param {Campo} campo como vai ficar @returns {{ problema: string } | { grupos: Record<string, string> }} o grupo de cada campo que passa a ter um
 */
export const gruposHerdados = (def, campo) => {
  const campos = [...camposVivos(def).filter((c) => c.id !== campo.id), campo];
  const motor = motorDe(campos);
  const deps = dependenciasDosCampos(campos);
  const citados = (/** @type {Campo} */ c) => [...(deps[c.id] ?? []), ...(c.obrigatorio_se === undefined ? [] : motor.conferirCondicao(c.obrigatorio_se).dependencias)];
  /** @type {Record<string, string>} */
  const grupos = {};
  const grupoDe = (/** @type {string} */ id) => grupos[id] ?? campos.find((c) => c.id === id)?.grupo_acesso;
  const fila = [campo];
  for (const c of fila) {
    const deles = new Set(citados(c).map(grupoDe).filter(Boolean));
    const meu = grupoDe(c.id);
    if (!deles.size || (deles.size === 1 && deles.has(meu))) continue;
    if (deles.size > 1 || meu) return { problema: t('studio.gruposDiferentes', '"{{campo}}" juntaria campos que são de grupos de acesso diferentes. Use campos do mesmo grupo.', { campo: c.rotulo }) };
    if ((def.titulo ?? []).includes(c.id)) return { problema: t('studio.nomeDoRegistroRestrito', '"{{campo}}" faz parte do nome do registro, que todos veem, e não pode depender de um campo restrito.', { campo: c.rotulo }) };
    [grupos[c.id]] = deles;
    fila.push(...campos.filter((x) => citados(x).includes(c.id)));
  }
  return { grupos };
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

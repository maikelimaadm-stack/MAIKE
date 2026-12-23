/**
 * MAK Studio (D-PROD-786) — a lista de um módulo montada pela tela: colunas, nome do registro, ordem, filtros rápidos,
 * somas e cartões. Aqui só se traduz a escolha da pessoa para as alterações da lista fechada.
 */
import { t } from '@/lib/i18n';
import { LIMITES } from '../../../compartilhado/makStudio/constantes.js';
import { campoDe, campoIndexado, camposVivos } from '../../../compartilhado/makStudio/definicao.js';
import { listaDoModulo, serveDeColuna } from '../../../compartilhado/makStudio/tela.js';
import { casasDoCampo, tipoDe } from '../../../compartilhado/makStudio/tipos.js';

/** @typedef {Record<string, any>} Campo @typedef {Record<string, any>} Definicao @typedef {{ campo: string, direcao: 'asc'|'desc' }} Ordem */
const base = (/** @type {Campo} */ c) => String(tipoDe(c.tipo)?.base);
const temIndice = (/** @type {Campo} */ c) => Boolean(tipoDe(c.tipo)?.indice);

/* ── O que cada parte aceita. O que já está em uso aparece sempre, para dar para tirar. ───────────────────── */

/** As colunas como a lista em uso as mostra hoje, escolhidas ou não. @param {Definicao} def @returns {Array<{ campo: string, largura?: number }>} */
export const colunasDaLista = (def) => listaDoModulo(def, null).colunas.map((/** @type {any} */ c) => ({ campo: c.id, ...(c.largura ? { largura: c.largura } : {}) }));
/** @param {Definicao} def */
export const camposForaDaLista = (def) => { const postas = new Set(colunasDaLista(def).map((c) => c.campo)); return camposVivos(def).filter((c) => serveDeColuna(c) && !postas.has(c.id)); };

const DO_NOME = ['texto', 'sequencia', 'opcao', 'vinculo', 'data'];
/** O nome aparece para todos: campo de acesso restrito fica de fora. @param {Definicao} def */
export const camposParaONome = (def) => camposVivos(def).filter((c) => !c.grupo_acesso && !(def.titulo ?? []).includes(c.id) && (DO_NOME.includes(base(c)) || (base(c) === 'numero' && casasDoCampo(/** @type {any} */ (c)) === 0)));

/** @param {Definicao} def */
const listagemDe = (def) => def.telas?.listagem ?? {};
/** @param {Definicao} def */
export const camposParaFiltrar = (def) => camposVivos(def).filter(temIndice);
/** Somar uma leitura ou um percentual não diz nada. */
const SEM_SOMA = ['percentual', 'horimetro', 'quilometragem'];
/** @param {Definicao} def */
export const camposParaSomar = (def) => camposVivos(def).filter((c) => base(c) === 'numero' && (!SEM_SOMA.includes(c.tipo) || (listagemDe(def).totais ?? []).includes(c.id)));
/** @param {Definicao} def */
export const camposParaAgrupar = (def) => camposVivos(def).filter((c) => listagemDe(def).agrupar === c.id || (['opcao', 'logico', 'vinculo', 'data'].includes(base(c)) && c.multiplo !== true));

/* ── A ordem em palavras ──────────────────────────────────────────────────────────────────────────────────── */

/** @param {Definicao} def @returns {Ordem} */
export const ordemDaLista = (def) => listaDoModulo(def, null).ordem;
/** @param {Definicao} def @returns {Array<{ value: string, label: string }>} */
export const opcoesDaOrdem = (def) => {
  const { campo } = ordemDaLista(def);
  return [
    { value: 'criado_em', label: t('studio.quandoFoiLancado', 'Quando foi lançado') },
    ...(campo === 'atualizado_em' ? [{ value: campo, label: t('studio.quandoFoiAlterado', 'Quando foi alterado') }] : []),
    { value: 'numero', label: t('studio.numeroDoRegistro', 'Número do registro') },
    ...camposVivos(def).filter((c) => c.id === campo || (temIndice(c) && !['opcoes', 'logico'].includes(base(c)) && c.multiplo !== true)).map((c) => ({ value: String(c.id), label: String(c.rotulo) })),
  ];
};
const ehTempo = (/** @type {Definicao} */ def, /** @type {string} */ campo) => ['criado_em', 'atualizado_em'].includes(campo) || ['data', 'data_hora'].includes(base(campoDe(def, campo) ?? {}));
/** Os dois sentidos, em palavras de gente; o primeiro é o que faz mais sentido para o campo. @param {Definicao} def @param {string} campo @returns {Array<{ value: 'asc'|'desc', label: string }>} */
export const sentidosDaOrdem = (def, campo) => {
  const cresce = (/** @type {string} */ label) => ({ value: /** @type {const} */ ('asc'), label });
  const decresce = (/** @type {string} */ label) => ({ value: /** @type {const} */ ('desc'), label });
  if (ehTempo(def, campo)) return [decresce(t('studio.maisNovoPrimeiro', 'Mais novo primeiro')), cresce(t('studio.maisAntigoPrimeiro', 'Mais antigo primeiro'))];
  const daBase = base(campoDe(def, campo) ?? {});
  if (daBase === 'hora') return [cresce(t('studio.maisCedoPrimeiro', 'Mais cedo primeiro')), decresce(t('studio.maisTardePrimeiro', 'Mais tarde primeiro'))];
  if (campo === 'numero' || ['numero', 'sequencia'].includes(daBase)) return [decresce(t('studio.doMaiorParaOMenor', 'Do maior para o menor')), cresce(t('studio.doMenorParaOMaior', 'Do menor para o maior'))];
  return [cresce(t('studio.deAaZ', 'A a Z')), decresce(t('studio.deZaA', 'Z a A'))];
};
/** A ordem que nenhuma coluna à vista diz, para o "Ordenar" da lista em uso. @param {Definicao} def @param {string} campo @returns {Array<{ key: string, dir: 'asc'|'desc', label: string }>} */
export const ordensSemColuna = (def, campo) => {
  const nome = campoDe(def, campo)?.rotulo;
  // Para quem usa, a ordem do número é a de chegada.
  return sentidosDaOrdem(def, nome ? campo : 'criado_em').map(({ value, label }) => ({ key: campo, dir: value, label: nome ? `${nome}: ${label}` : label }));
};

/* ── As mudanças ──────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * Muda a lista e, junto, deixa pronto para busca o campo que passa a filtrar, somar ou ordenar. Há um máximo desses campos:
 * quem a lista não usa mais cede o lugar, e só não dá quando todos estão em uso.
 * @param {Definicao} def @param {Record<string, any>} dados chaves de `telas.listagem`; nulo tira a chave
 * @returns {{ alteracoes: any[] }|{ problema: string }}
 */
export const mudarLista = (def, dados) => {
  // O campo retirado que pode voltar não aparece aqui, e continua guardado na lista.
  const guardadas = dados.colunas ? (listagemDe(def).colunas ?? []).filter((/** @type {any} */ x) => campoDe(def, x.campo)?.aposentado === true) : [];
  const listagem = Object.fromEntries(Object.entries({ ...listagemDe(def), ...dados, ...(guardadas.length ? { colunas: [...dados.colunas, ...guardadas] } : {}) }).filter(([, v]) => v !== null));
  const filtros = new Set(listagem.filtros_rapidos ?? []);
  const emUso = new Set([...filtros, ...(listagem.totais ?? []), ...(listagem.ordem ? [listagem.ordem.campo] : [])]);
  const vivos = camposVivos(def);
  const faltam = vivos.filter((c) => emUso.has(c.id) && !campoIndexado(c));
  const prontos = vivos.filter(campoIndexado);
  // Um campo novo já nasce com a marca, e pode ter passado do máximo: qualquer mudança aqui o traz de volta.
  const sobra = Math.max(0, prontos.length + faltam.length - LIMITES.indexados);
  const livres = prontos.filter((c) => c.tipo !== 'vinculo' && !emUso.has(c.id));
  if (faltam.length && livres.length < sobra) {
    return { problema: t('studio.limiteDeFiltros', 'Um módulo aceita até {{maximo}} campos com filtro, soma, ordem ou ligação a outro cadastro, e todos já estão em uso. Para usar {{campo}}, desligue um filtro ou uma soma.', { maximo: LIMITES.indexados, campo: String(faltam[0].rotulo) }) };
  }
  return {
    alteracoes: [
      ...livres.slice(Math.max(0, livres.length - sobra)).map((c) => ({ op: 'alterar_campo', campo: c.id, dados: { filtro: null, ordenavel: null } })),
      ...faltam.map((c) => ({ op: 'alterar_campo', campo: c.id, dados: filtros.has(c.id) ? { filtro: true } : { ordenavel: true } })),
      { op: 'definir_telas', telas: { listagem } },
    ],
  };
};
/** Troca de lugar com o vizinho. @template T @param {readonly T[]} lista @param {number} i @param {-1|1} passo @returns {T[]} */
export const trocarLugar = (lista, i, passo) => { const nova = [...lista]; [nova[i], nova[i + passo]] = [nova[i + passo], nova[i]]; return nova; };
/** Liga ou desliga um campo, na ordem do formulário. @param {Definicao} def @param {'filtros_rapidos'|'totais'} chave @param {string} id @param {boolean} ligado */
export const ligarNaLista = (def, chave, id, ligado) => {
  const antes = /** @type {string[]} */ (listagemDe(def)[chave] ?? []);
  return mudarLista(def, { [chave]: ligado ? def.campos.map((/** @type {Campo} */ c) => String(c.id)).filter((x) => x === id || antes.includes(x)) : antes.filter((x) => x !== id) });
};

/* ── A lista em uso ───────────────────────────────────────────────────────────────────────────────────────── */

/**
 * O nome das preferências de coluna que o aparelho guarda. Muda quando quem monta muda as colunas ou os filtros: sem isso, quem
 * já tinha aberto a lista continuaria vendo a de antes. @param {string} moduloId @param {ReturnType<typeof listaDoModulo>} lista
 */
export const chaveDasColunas = (moduloId, lista) => {
  const texto = [...lista.colunas.map((/** @type {any} */ c) => c.id), '|', ...lista.filtros.filter((/** @type {any} */ f) => f.rapido).map((/** @type {any} */ f) => f.id)].join(',');
  let marca = 5381;
  for (let i = 0; i < texto.length; i += 1) marca = (Math.imul(marca, 33) ^ texto.charCodeAt(i)) >>> 0;
  return `colunas_modulo_${moduloId}_${marca.toString(36)}`;
};

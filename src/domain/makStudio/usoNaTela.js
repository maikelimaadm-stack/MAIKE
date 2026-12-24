/** MAK Studio (D-PROD-744) — um módulo criado em uso: o nome do registro, a situação, os valores e a linha do celular. */
import { formatarMoeda, formatarNumero } from '@/lib/dinheiroDecimal';
import { diaEMesNaTela } from '@/lib/regional/formato';
import { nomesDaContagem } from '@/components/cadastro/base1/contagemBase1';
import { t } from '@/lib/i18n';
import { condicaoEmPalavras, valorNaTela } from './textosDoStudio';
import { envioParado } from '../../../compartilhado/makStudio/aparelho.js';
import { campoDe, etapasDe } from '../../../compartilhado/makStudio/definicao.js';
import { etapaDoRegistro } from '../../../compartilhado/makStudio/etapas.js';
import { casasDoCampo, tipoDe, unidadeDoCampo, vazio } from '../../../compartilhado/makStudio/tipos.js';
import { COLUNA_DA_SITUACAO } from '../../../compartilhado/makStudio/visoesGuardadas.js';

/** "Saída de madeira" → "saída": o que vem depois do "de" diz de que tipo é, e não o que é. @param {unknown} nome */
const antesDoDe = (nome) => String(nome ?? '').trim().split(/\s+(?:de|da|do|das|dos|na|no|nas|nos|em|para|por|com|del|of|for)\s+/i)[0].toLocaleLowerCase();
/** Terminam como feminino e não são. */
const MASCULINO = /^(?:problema|sistema|programa|esquema|diagrama|cronograma|tema|mapa|dia|clima|turista|motorista)$/;

/**
 * Como a tela chama o registro: "saída", "saídas", "Nova saída". O gênero sai da terminação; na dúvida, masculino.
 * @param {Record<string, any>} def @returns {{ um: string, varios: string, feminino: boolean, novo: string }}
 */
export const nomesDoRegistro = (def) => {
  const um = antesDoDe(def.nome) || t('common.registroMinusculo', 'registro');
  const varios = antesDoDe(def.nome_plural) || nomesDaContagem(undefined, { um, varios: /s$/.test(um) ? um : `${um}s` }).varios;
  const primeira = um.split(' ')[0];
  const feminino = !MASCULINO.test(primeira) && /(?:a|ã|ção|são|gem|dem|dade)$/.test(primeira);
  return { um, varios, feminino, novo: feminino ? t('studio.novaCom', 'Nova {{nome}}', { nome: um }) : t('studio.novoCom', 'Novo {{nome}}', { nome: um }) };
};
const maiuscula = (/** @type {string} */ s) => s.charAt(0).toLocaleUpperCase() + s.slice(1);
/** "Saída 18"; o que ainda não subiu não tem número. @param {Record<string, any>} def @param {any} r */
export const nomeDesteRegistro = (def, r) => { const { um } = nomesDoRegistro(def); return r?.numero ? `${maiuscula(um)} ${r.numero}` : maiuscula(um); };

export { envioParado };

const NO_APARELHO = new Set(['local', 'pendente', 'sincronizando']);
/** Está só neste aparelho, esperando para subir? @param {any} r */
export const soNesteAparelho = (r) => NO_APARELHO.has(r?._estado);

/** O selo de um registro; a cor é a dos selos que o sistema já tem. @param {any} r @returns {{ rotulo: string, cor: string }} */
export const situacaoDoRegistro = (r) => {
  if (envioParado(r)) return { rotulo: t('studio.precisaDeAtencao', 'Precisa de atenção'), cor: 'CANCELADO' };
  if (soNesteAparelho(r)) return { rotulo: t('studio.noAparelho', 'No aparelho'), cor: 'PARCIAL' };
  switch (r?.situacao) {
    case 'confirmado': return { rotulo: t('studio.confirmado', 'Confirmado'), cor: 'CONFIRMADO' };
    case 'aguardando_aprovacao': return { rotulo: t('studio.esperaAprovacao', 'Espera aprovação'), cor: 'ABERTO' };
    case 'recusado': return { rotulo: t('studio.recusado', 'Recusado'), cor: 'CANCELADO' };
    case 'cancelado': return { rotulo: t('studio.cancelado', 'Cancelado'), cor: 'EXCLUIDO' };
    default: return { rotulo: t('studio.aberto', 'Aberto'), cor: 'RASCUNHO' };
  }
};

/**
 * Um valor do registro com as casas do campo. A unidade só entra quando o nome do campo ainda não a diz.
 * @param {Record<string, any>|undefined} c @param {any} v @param {{ comUnidade?: boolean }} [o] `comUnidade`: sempre com ela
 */
export const valorNoRegistro = (c, v, { comUnidade = false } = {}) => {
  if (!c || vazio(v)) return '';
  if (tipoDe(c.tipo)?.base !== 'numero') return valorNaTela(c, v);
  const texto = String(v);
  if (texto.startsWith('-')) return `-${valorNoRegistro(c, texto.slice(1), { comUnidade })}`;
  if (ehDinheiro(c)) return formatarMoeda(texto);
  // O total que não diz as suas casas foi gravado com as do campo que soma: aparece como está.
  const doTotal = c.tipo === 'totalizador' && !Number.isInteger(c.casas) ? texto.split('.')[1]?.length ?? 0 : 0;
  const casas = Math.max(casasDoCampo(/** @type {any} */ (c)), doTotal);
  const unidade = unidadeDoCampo(/** @type {any} */ (c));
  // Três ou quatro casas é o que o tipo aceita, não o que a pessoa pediu: 12 aparece 12, e não 12,0000.
  const casasMin = c.casas_a_vista ?? (Number.isInteger(c.casas) || casas <= 2 ? casas : 0);
  return `${formatarNumero(texto, { casasMin, casasMax: casas })}${unidade && (comUnidade || !String(c.rotulo).includes(`(${unidade})`)) ? ` ${unidade}` : ''}`;
};
/**
 * As opções escolhidas, quando alguma delas tem cor: aí elas aparecem como selos, e não como texto. @param {Record<string, any>|undefined} c @param {any} v
 * @returns {Array<{ id: string, rotulo: string, cor?: string }>|null}
 */
export const opcoesComCor = (c, v) => {
  if (!c?.opcoes || vazio(v)) return null;
  const escolhidas = (Array.isArray(v) ? v : [v]).flatMap((id) => c.opcoes.filter((/** @type {any} */ o) => o.id === id));
  return escolhidas.some((o) => o.cor) ? escolhidas : null;
};
/** O valor de um campo na lista; o registro de antes das etapas está na primeira, como no quadro. @param {Record<string, any>} def @param {any} r @param {string} id */
export const valorNaLista = (def, r, id) => (etapasDe(def)?.campo === id ? etapaDoRegistro(def, r.valores) : r.valores?.[id]);
/** O texto de uma célula da lista, o mesmo na tela, no filtro e na planilha. @param {Record<string, any>} def @param {any} r @param {string} id */
export const textoDaCelula = (def, r, id) => {
  if (id === COLUNA_DA_SITUACAO) return situacaoDoRegistro(r).rotulo;
  const c = campoDe(def, id);
  if (c?.tipo === 'numero_automatico') return r.numero ? String(r.numero) : '';
  return valorNoRegistro(c, valorNaLista(def, r, id));
};
/** @param {Record<string, any>} c */
export const ehDinheiro = (c) => unidadeDoCampo(/** @type {any} */ (c)) === 'moeda' || (c.grandeza ?? tipoDe(c.tipo)?.grandeza) === 'dinheiro';
/** "Quantidade (m³)" → "Quantidade". @param {unknown} rotulo */
export const semAUnidade = (rotulo) => String(rotulo).replace(/\s*\([^)]*\)\s*$/, '');

/**
 * A linha do celular: o nome do registro e, embaixo, até três coisas da lista que o nome ainda não disse. `selos`: os campos, dessas
 * três, que têm opção com cor; não vão no texto. @param {Record<string, any>} def @param {Array<{ id: string, controle: string }>} colunas @param {any} r
 * @returns {{ titulo: string, detalhe: string, selos?: string[] }}
 */
export const linhaDoCelular = (def, colunas, r) => {
  const ditos = new Set(def.titulo ?? []);
  const textos = colunas.flatMap(({ id, controle }) => {
    const c = campoDe(def, id);
    const v = valorNaLista(def, r, id);
    if (!c || ditos.has(id) || vazio(v) || controle === 'numero_automatico') return [];
    const dia = controle === 'data' ? /^\d{4}-(\d{2})-(\d{2})/.exec(String(v)) : null;
    // A data, a escolha e a medida dizem mais em pouco espaço; o dinheiro e os cadastros só entram se faltar.
    return [{ id, selo: opcoesComCor(c, v) !== null, texto: dia ? diaEMesNaTela(dia[2], dia[1]) : valorNoRegistro(c, v, { comUnidade: true }), antes: ['data', 'escolha'].includes(controle) || (controle === 'numero' && !ehDinheiro(c)) }];
  });
  const primeiros = textos.filter((x) => x.antes).slice(0, 3);
  const escolhidos = primeiros.length >= 2 ? primeiros : [...primeiros, ...textos.filter((x) => !x.antes)].slice(0, 3);
  const selos = escolhidos.filter((x) => x.selo).map((x) => x.id);
  return { titulo: String(r.titulo || nomeDesteRegistro(def, r)), detalhe: escolhidos.filter((x) => !x.selo).map((x) => x.texto).join(' · '), ...(selos.length ? { selos } : {}) };
};

/** Por que este registro vai esperar aprovação, e em que campo isso se vê. @param {Record<string, any>} def */
export const avisoDaAprovacao = (def) => {
  const a = def.fluxo?.aprovacao;
  if (!a) return null;
  const espera = t('studio.esperaQuemAprova', 'Ao confirmar, fica esperando a aprovação de quem pode aprovar.');
  return { campo: a.sempre ? null : a.quando?.campo ?? null, texto: a.sempre ? espera : `${condicaoEmPalavras(a.quando, def.campos ?? [])}. ${espera}` };
};

/** A faixa azul da lista sem internet. @param {Record<string, any>} def @param {number} guardados @param {boolean} podeCriar */
export const avisoSemInternet = (def, guardados, podeCriar) => {
  const { um, varios, feminino } = nomesDoRegistro(def);
  const p = { count: guardados, nome: guardados === 1 ? um : varios };
  if (guardados) {
    return feminino
      ? t('studio.guardadasNoAparelho', { one: 'Sem internet. {{count}} {{nome}} guardada no aparelho sobe sozinha quando o sinal voltar.', other: 'Sem internet. {{count}} {{nome}} guardadas no aparelho sobem sozinhas quando o sinal voltar.' }, p)
      : t('studio.guardadosNoAparelho', { one: 'Sem internet. {{count}} {{nome}} guardado no aparelho sobe sozinho quando o sinal voltar.', other: 'Sem internet. {{count}} {{nome}} guardados no aparelho sobem sozinhos quando o sinal voltar.' }, p);
  }
  return podeCriar
    ? t('studio.semInternetPodeLancar', 'Sem internet. O que você lançar fica guardado no aparelho e sobe quando o sinal voltar.')
    : t('studio.semInternetSoVer', 'Sem internet. Neste módulo, lançar precisa de internet.');
};

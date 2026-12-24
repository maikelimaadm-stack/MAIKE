/**
 * MAK IA — o valor de um campo criado no MAK Studio, do jeito que a pessoa fala e do jeito que ela lê (D-PROD-781). Serve aos
 * registros dos módulos criados e aos campos a mais dos cadastros: a regra de cada campo continua sendo a do Studio, aqui só
 * se traduz nome em código. O que não se acha, ou serve para dois, volta com as opções: nunca se escolhe pela pessoa.
 */
import { randomUUID } from 'node:crypto';
import { AppError } from '../../../shared/errors/AppError.js';
import { diaEHoraNoFuso } from '../../lancamentosTarefa/tarefaRegras.js';
import {
  campoAutomatico, campoIndexado, camposVivos as vivos, ehDocumento, ehObjeto, fonteDoModulo, grandezaDoCampo, operadoresDoFiltro, semAcento, textoDoValor, tipoDe, unidadeDoCampo, vazio,
} from '../../../../../compartilhado/makStudio/index.js';
import { CATALOGO_DO_MAIKE } from '../../../../../compartilhado/makStudio/hospedeiro/maike.js';

/** @typedef {{ hoje: string, moeda: string, locale: string, fuso: string }} Fazenda */
const erro = (/** @type {string} */ mensagem) => new AppError('REQUEST_VALIDATION_FAILED', mensagem);
const MAX_CANDIDATOS = 12;

/** Os campos de agora que esta pessoa vê. @param {any} def @returns {Record<string, any>[]} */
export const camposVivos = (def) => vivos(def).filter((c) => c.oculto !== true);
/** Telefone, e-mail, CPF: a pessoa vê na tela e no cartão, a IA não lê. A regra é a do próprio Studio para o que sai dele. @param {Record<string, any>} c */
export const pessoal = (c) => tipoDe(c.tipo)?.base === 'texto' && !fonteDoModulo({ id: 'x', versao: 1, documento: { nome: 'x', campos: [{ ...c, relatorio: undefined }] } }, null).campos.some((/** @type {any} */ f) => f.id === c.id);
/** O campo sem o dado pessoal que houver dentro de uma lista de itens. @param {Record<string, any>} c @returns {Record<string, any>} */
export const semPessoal = (c) => (Array.isArray(c.campos) ? { ...c, campos: c.campos.filter((/** @type {any} */ f) => !pessoal(f)) } : c);
// ─── o valor, como a pessoa fala e como ela lê ───────────────────────────────

/** Quantas casas a palavra anda: "10 mil", "1,5 milhão", "10k". */
const ANDA = /^\s*(?:(mil|k)|(milh[aã]o|milh[oõ]es))(?![\p{L}\d])/iu;
/** @param {string} n decimal com ponto @param {number} casas */
const andar = (n, casas) => { const [inteiro, resto = ''] = n.replace('-', '').split('.'); const cheio = resto.padEnd(casas, '0'); const fim = cheio.slice(casas).replace(/0+$/, ''); return `${n.startsWith('-') ? '-' : ''}${(inteiro + cheio.slice(0, casas)).replace(/^0+(?=\d)/, '')}${fim ? `.${fim}` : ''}`; };
/** "1.234,5", "8,5 L", "R$ 5.000", "10 mil", 8.5 → "1234.5", "8.5", "5000", "10000", "8.5". Sem como ler, devolve como veio e o campo recusa. @param {any} v */
export const numeroDito = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? Number(v.toFixed(8)).toString() : v;
  if (typeof v !== 'string') return v;
  const m = /^\s*([A-Z]{0,3}\$)?\s*(-?\d[\d.,]*)(\s*[^\d]{0,20})$/u.exec(v);
  if (!m) return v.trim();
  const n = m[2];
  // Com vírgula, ponto é milhar; sem ela, de três em três é milhar quando repete ("1.234.567") ou quando é dinheiro ("R$ 5.000"), e "8.5" é decimal.
  const lido = n.includes(',') ? n.replace(/\./g, '').replace(',', '.') : (m[1] ? /^-?[1-9]\d{0,2}(\.\d{3})+$/ : /^-?\d{1,3}(\.\d{3}){2,}$/).test(n) ? n.replace(/\./g, '') : n;
  const palavra = ANDA.exec(m[3]);
  return palavra && /^-?\d+(\.\d+)?$/.test(lido) ? andar(lido, palavra[1] ? 3 : 6) : lido;
};
/** Meta e faixa de cor são número redondo: "5.000" ou "1.500" ali é milhar, porque três casas que terminam em zero ninguém escreve. "1.125" continua decimal, que é como o documento guarda. @param {any} v */
export const limiteDito = (v) => numeroDito(typeof v === 'string' && /^\s*-?[1-9]\d{0,2}(\.\d{3})*\.\d\d0\s*$/.test(v) ? v.replace(/\./g, '') : v);
/** Data e hora sem fuso é a da fazenda. @param {any} v @param {string} fuso */
export const instanteDito = (v, fuso) => {
  const m = typeof v === 'string' ? /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::\d{2})?$/.exec(v.trim()) : null;
  if (!m) return v;
  const alvo = Date.parse(`${m[1]}T${m[2]}:00Z`);
  if (Number.isNaN(alvo)) return v;
  // Duas voltas acertam também o dia em que o fuso muda de hora.
  let t = alvo;
  for (let i = 0; i < 2; i += 1) { const { dia, hora } = diaEHoraNoFuso(new Date(t), fuso); t += alvo - Date.parse(`${dia}T${hora}Z`); }
  return new Date(t).toISOString();
};
const logicoDito = (/** @type {any} */ v) => { const s = semAcento(v); return typeof v === 'boolean' ? v : ['sim', 's', 'true'].includes(s) ? true : ['nao', 'n', 'false'].includes(s) ? false : v; };

/** O valor para a pessoa ler. @param {Record<string, any>} c @param {any} v @param {{ locale: string, fuso: string, moeda: string }} r @returns {string} */
export const valorEscrito = (c, v, r) => {
  if (vazio(v)) return '';
  const base = tipoDe(c.tipo)?.base;
  if (base === 'numero') {
    const dinheiro = grandezaDoCampo(c) === 'dinheiro' || unidadeDoCampo(c) === 'moeda';
    const n = new Intl.NumberFormat(r.locale, { numberingSystem: 'latn', ...(dinheiro ? { style: 'currency', currency: r.moeda } : {}), maximumFractionDigits: 8 }).format(/** @type {any} */ (String(v)));
    const unidade = dinheiro ? null : unidadeDoCampo(c);
    return unidade ? `${n} ${unidade}` : n;
  }
  if (base === 'data_hora') { const { dia, hora } = diaEHoraNoFuso(new Date(v), r.fuso); return `${dia.split('-').reverse().join('/')} ${hora.slice(0, 5)}`; }
  if (base === 'periodo') return [v.de, v.ate].map((x) => String(x).split('-').reverse().join('/')).join(' a ');
  if (base === 'gps') return `${v.lat}, ${v.lng}`;
  if (c.tipo === 'assinatura') return 'assinado';
  if (base === 'arquivos') {
    // O documento se conhece pelo nome; a foto, não.
    const nomes = ehDocumento(c) ? v.map((/** @type {any} */ a) => a.nome).filter(Boolean) : [];
    return nomes.length ? listar(nomes) : `${v.length} ${ehDocumento(c) ? 'documento' : 'foto'}${v.length === 1 ? '' : 's'}`;
  }
  if (base === 'linhas') return v.map((/** @type {any} */ l) => camposVivos(c).map((f) => [f.rotulo, valorEscrito(f, l.valores?.[f.id], r)]).filter(([, x]) => x).map((x) => x.join(': ')).join(', ')).join('; ');
  return textoDoValor(c, v);
};

/** O único que serve pelo código ou pelo nome. @template T @param {T[]} todos @param {string} dito @param {(x: T) => string[]} nomes @returns {T[]} */
export const porNome = (todos, dito, nomes) => {
  const alvo = semAcento(dito);
  const exatos = todos.filter((x) => nomes(x).some((n) => n === dito || semAcento(n) === alvo));
  return exatos.length ? exatos : todos.filter((x) => alvo && nomes(x).some((n) => semAcento(n).includes(alvo)));
};
export const listar = (/** @type {string[]} */ l) => `${l.slice(0, MAX_CANDIDATOS).join(', ')}${l.length > MAX_CANDIDATOS ? '…' : ''}`;

/** O campo como a IA o lê: nome, tipo, opções e o que dá para fazer. @param {Record<string, any>} c @returns {Record<string, any>} */
export const campoParaIA = (c) => ({
  id: c.id, nome: c.rotulo, tipo: tipoDe(c.tipo)?.nome, ...(c.obrigatorio === true ? { obrigatorio: true } : {}), ...(c.obrigatorio_se ? { obrigatorio: 'às vezes' } : {}), ...(c.visivel_se ? { aparece: 'às vezes' } : {}),
  ...(tipoDe(c.tipo)?.base === 'numero' && unidadeDoCampo(c) ? { unidade: unidadeDoCampo(c) } : {}),
  ...(c.opcoes ? { opcoes: c.opcoes.filter((/** @type {any} */ o) => o.inativa !== true).map((/** @type {any} */ o) => o.rotulo) } : {}),
  ...(c.tipo === 'vinculo' ? { de: CATALOGO_DO_MAIKE.alvos[c.alvo]?.nome ?? 'outro controle criado' } : {}), ...(c.multiplo === true ? { varios: true } : {}),
  ...(vazio(c.padrao) ? {} : { ja_vem_preenchido: true }), ...(campoAutomatico(c) || c.copiado_de ? { preenchido_sozinho: true } : {}), ...(c.somente_leitura === true ? { nao_muda: true } : {}), ...(['arquivos', 'gps'].includes(String(tipoDe(c.tipo)?.base)) ? { so_na_tela: true } : {}),
  ...(campoIndexado(c) ? { filtra: operadoresDoFiltro(c).length > 3 ? 'intervalo' : 'igual' } : {}),
  ...(c.tipo === 'subtabela' ? { itens: camposVivos(c).map(campoParaIA) } : {}), ...(pessoal(c) ? { dado_pessoal: 'dá para preencher; o que está gravado só aparece na tela' } : {}),
});
/**
 * @param {{ daFazenda: () => Promise<Fazenda>, opcoesDe: (caminho: string, busca: string|undefined) => Promise<any[]> }} portas `opcoesDe`: o cadastro de um campo (o código dele, ou `lista.campo`)
 */
export const criarLeitorDeCampos = ({ daFazenda, opcoesDe }) => {
  /** @param {Record<string, any>[]} campos @param {string} dito */
  const acharCampo = (campos, dito) => {
    const achados = porNome(campos, dito, (c) => [c.id, c.rotulo]);
    if (achados.length === 1) return achados[0];
    throw erro(`${achados.length ? `"${dito}" serve para mais de um campo` : `não existe o campo "${dito}"`}; ${achados.length ? listar(achados.map((c) => c.rotulo)) : `os campos são: ${listar(campos.map((c) => c.rotulo))}`}`);
  };

  /** A opção ou o cadastro pelo nome. @param {Record<string, any>} c @param {any} v @param {string} caminho o código do campo, ou `lista.campo` */
  const umaEscolha = async (c, v, caminho) => {
    if (tipoDe(c.tipo)?.base !== 'vinculo') {
      const abertas = (c.opcoes ?? []).filter((/** @type {any} */ o) => o.inativa !== true);
      const achadas = porNome(abertas, String(v), (/** @type {any} */ o) => [o.id, o.rotulo]);
      if (achadas.length === 1) return achadas[0].id;
      throw erro(`${c.rotulo}: "${v}" não é uma das opções; são: ${listar(abertas.map((/** @type {any} */ o) => o.rotulo))}`);
    }
    const dito = ehObjeto(v) ? String(v.id ?? v.rotulo ?? '') : String(v);
    const itens = await opcoesDe(caminho, /^[A-Za-z0-9_-]{16,64}$/.test(dito) ? undefined : dito);
    const achados = porNome(itens.filter((/** @type {any} */ i) => i.ativo !== false), dito, (/** @type {any} */ i) => [i.id, i.rotulo]);
    if (achados.length === 1) return { id: achados[0].id, rotulo: achados[0].rotulo };
    const nome = CATALOGO_DO_MAIKE.alvos[c.alvo]?.nome ?? 'cadastro';
    throw erro(achados.length ? `${c.rotulo}: "${dito}" serve para mais de um (${listar(achados.map((/** @type {any} */ i) => i.rotulo))}); pergunte qual` : `${c.rotulo}: não achei "${dito}" em ${nome}; confira o nome com a pessoa`);
  };

  /** Do jeito que a pessoa disse para o jeito que o módulo guarda. @param {Record<string, any>} c @param {any} v @param {any} antes @param {string} [pai] @returns {Promise<any>} */
  const lerDito = async (c, v, antes, pai) => {
    if (vazio(v)) return null;
    const { fuso, hoje } = await daFazenda();
    const base = tipoDe(c.tipo)?.base;
    const caminho = pai ? `${pai}.${c.id}` : c.id;
    if (campoAutomatico(c) || (c.copiado_de && !pai)) throw erro(`${c.rotulo} é preenchido sozinho; não mande`);
    if (base === 'arquivos') throw erro(`${c.rotulo}: ${c.tipo === 'assinatura' ? 'assinatura se faz' : ehDocumento(c) ? 'documento se põe' : 'foto se põe'} na tela, abrindo o lançamento`);
    if (base === 'numero') return numeroDito(v);
    if (base === 'logico') return logicoDito(v);
    if (base === 'data') return semAcento(v) === 'hoje' ? hoje : v;
    if (base === 'data_hora') return instanteDito(v, fuso);
    if (base === 'opcao' || (base === 'vinculo' && c.multiplo !== true)) return umaEscolha(c, v, caminho);
    if (base === 'opcoes' || base === 'vinculo') { const l = []; for (const x of Array.isArray(v) ? v : [v]) l.push(await umaEscolha(c, x, caminho)); return l; }
    if (base !== 'linhas') return typeof v === 'number' ? String(v) : v;
    if (!Array.isArray(v) || !v.every(ehObjeto)) throw erro(`${c.rotulo}: mande uma lista de itens, cada um com os campos dele`);
    const linhas = [];
    for (const { linha_id, ...dito } of v) {
      const antiga = (Array.isArray(antes) ? antes : []).find((/** @type {any} */ l) => l.linha_id === linha_id);
      linhas.push({ linha_id: antiga ? linha_id : randomUUID(), valores: await lerValores(camposVivos(c), dito, antiga?.valores ?? {}, c.id) });
    }
    return linhas;
  };
  /** @param {Record<string, any>[]} campos @param {Record<string, any>} ditos @param {Record<string, any>} antes @param {string} [pai] */
  const lerValores = async (campos, ditos, antes, pai) => {
    /** @type {Record<string, any>} */ const valores = {};
    for (const [nome, v] of Object.entries(ditos)) {
      const c = acharCampo(campos, nome);
      if (Object.hasOwn(valores, c.id)) throw erro(`${c.rotulo} veio duas vezes`);
      valores[c.id] = await lerDito(c, v, antes[c.id], pai);
    }
    return valores;
  };
  return { acharCampo, umaEscolha, lerDito, lerValores };
};

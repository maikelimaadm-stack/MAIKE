/**
 * MAK Studio — copiar o que já foi montado (D-PROD-811): um campo, um módulo com o aplicativo dele, ou os dois num arquivo
 * para levar a outra conta. A cópia é o mesmo que um modelo: peças soltas, que nascem rascunho pelo serviço de sempre.
 *
 * O arquivo leva só a definição. Fica de fora o que é da conta: código de módulo e de cadastro, registro, versão e quem tem
 * acesso. Ao trazer, tudo passa pela mesma conferência de quem monta na tela; nada do arquivo é executado.
 */

import { LIMITES, ehObjeto, idValido, semAcento, textoLimpo } from './constantes.js';
import { campoDe, campoIndexado, camposVivos, etapasDe } from './definicao.js';
import { CICLO_DO_STUDIO } from './definicoes.js';
import { REFERENCIA, modulosDasPecas } from './modelos.js';

/** @typedef {Record<string, any>} Documento */
/** O que não coube na cópia, e de quem era. @typedef {{ que: 'campo'|'conta'|'condicao'|'padrao'|'regra'|'aprovacao'|'passagem'|'integracao'|'item', nome: string }} Sobra */

const copia = (/** @type {any} */ v) => JSON.parse(JSON.stringify(v));
const texto = (/** @type {any} */ v) => String(v ?? '');
/** @param {Documento} doc @param {any[]} alteracoes uma por vez: são mais do que cabem num pedido, e uma que não se aplica não segura as outras @returns {Documento} */
const com = (doc, alteracoes) => alteracoes.reduce((d, a) => { const r = CICLO_DO_STUDIO.alterar(d, [a]); return r.ok === true ? r.definicao : d; }, copia(doc));
const tirarCampo = (/** @type {any} */ c, /** @type {any} */ lista) => (lista ? { op: 'remover_campo_do_item', lista: lista.id, campo: c.id } : { op: 'remover_campo', campo: c.id });
/** Cada campo com a lista de itens em que mora. @param {Documento} doc @returns {Array<[any, any]>} */
const todosOsCampos = (doc) => (doc.campos ?? []).flatMap((/** @type {any} */ c) => [[c, null], ...(Array.isArray(c?.campos) ? c.campos : []).map((/** @type {any} */ f) => [f, c])]);

/** O campo retirado só existe para ler registro antigo, e a cópia não tem nenhum. @param {Documento} doc */
const semRetirados = (doc) => {
  // De trás para a frente: tirar a lista de itens antes dos campos dela deixaria estes sem dono.
  const d = com(doc, todosOsCampos(doc).filter(([c]) => c.aposentado === true).reverse().map(([c, lista]) => tirarCampo(c, lista)));
  for (const [c] of todosOsCampos(d)) delete c.substitui;
  return d;
};

/** Troca o módulo que cada vínculo e cada item do aplicativo cita. @param {Documento} doc @param {(id: string) => string|null} novo nulo = quem cita sai @returns {{ documento: Documento, sobras: Sobra[] }} */
const comModulos = (doc, novo) => {
  /** @type {Sobra[]} */ const sobras = [];
  /** @type {any[]} */ const saem = [];
  const d = copia(doc);
  for (const [c, lista] of todosOsCampos(d)) {
    if (c.tipo !== 'vinculo' || !texto(c.alvo).startsWith('modulo:')) continue;
    const id = novo(c.alvo.slice(7));
    if (id) c.alvo = `modulo:${id}`; else { saem.push(tirarCampo(c, lista)); sobras.push({ que: 'campo', nome: texto(c.rotulo) }); }
  }
  for (const x of Array.isArray(d.itens) ? d.itens : []) {
    if (!x?.modulo) continue;
    const id = novo(texto(x.modulo));
    if (id) x.modulo = id; else { saem.push({ op: 'remover_item', id: x.id }); sobras.push({ que: 'item', nome: texto(x.rotulo ?? x.id) }); }
  }
  return { documento: com(d, saem), sobras };
};

/** O rótulo do item do aplicativo que era o nome do módulo acompanha o nome novo. @param {Documento} doc @param {string} nome @param {readonly string[]} antigos */
const comNome = (doc, nome, antigos) => {
  const d = { ...copia(doc), nome };
  delete d.nome_plural;
  for (const t of Object.values(d.traducoes ?? {})) delete t.nome;
  for (const x of d.itens ?? []) if (antigos.includes(x.rotulo)) x.rotulo = nome;
  return d;
};
/** @param {readonly import('./modelos.js').Peca[]} pecas @param {string} nome @returns {import('./modelos.js').Peca[]} */
export const comNomeNovo = (pecas, nome) => {
  const antigos = pecas.flatMap((p) => [p.documento.nome, p.documento.nome_plural]).filter(Boolean);
  return pecas.find((p) => p.documento.tipo === 'modulo')?.documento.nome === nome ? copia(pecas) : pecas.map((p) => ({ ...p, documento: comNome(p.documento, nome, antigos) }));
};

/** @typedef {{ chave: string, id: string, documento: Documento }} Gravada uma peça como está no servidor */
/**
 * O módulo e o aplicativo dele, soltos do original: sem campo retirado, e com o vínculo do módulo com ele mesmo apontando para
 * a cópia. Os outros módulos continuam os mesmos. @param {readonly Gravada[]} gravadas @param {string} nome @returns {import('./modelos.js').Peca[]}
 */
export const pecasDaCopia = (gravadas, nome) => {
  const daqui = new Map(gravadas.map((g) => [g.id, `${REFERENCIA}${g.chave}`]));
  return comNomeNovo(gravadas.map(({ chave, documento }) => ({ chave, documento: comModulos(semRetirados(documento), (id) => daqui.get(id) ?? id).documento })), nome);
};

/** Um nome que ainda não existe: "Cópia de Destino", "Cópia de Destino 2". @param {string} modelo o nome já escrito, "Cópia de Destino" @param {readonly string[]} existem @param {number} [max] */
export const nomeLivre = (modelo, existem, max = LIMITES.nome) => {
  const usados = new Set(existem.map(semAcento));
  const cortar = (/** @type {string} */ fim) => `${[...modelo].slice(0, max - fim.length).join('').trimEnd()}${fim}`;
  let nome = cortar('');
  for (let n = 2; usados.has(semAcento(nome)); n += 1) nome = cortar(` ${n}`);
  return nome;
};

/**
 * Um campo igual, logo depois do original. Serve a módulo e a campo de cadastro.
 * @param {Documento} def @param {string} id @param {string} rotulo o nome já escrito, "Cópia de Destino" @returns {any[]} as alterações
 */
export const duplicarCampo = (def, id, rotulo) => {
  const { id: _id, substitui: _s, aposentado: _a, ...campo } = copia(campoDe(def, id));
  const vivos = camposVivos(def);
  campo.rotulo = nomeLivre(rotulo, vivos.map((c) => texto(c.rotulo)), LIMITES.rotulo);
  delete campo.traducoes;
  // O campo já retirado de uma lista de itens só existe para ler registro antigo, e a cópia não tem nenhum.
  if (Array.isArray(campo.campos)) campo.campos = campo.campos.filter((/** @type {any} */ f) => f?.aposentado !== true).map((/** @type {any} */ { substitui: _x, ...f }) => f);
  // Sem lugar no índice, a cópia nasce sem filtro nem ordenação, para o módulo continuar podendo ser publicado.
  if (vivos.filter(campoIndexado).length >= LIMITES.indexados) { delete campo.filtro; delete campo.ordenavel; }
  const secao = def.telas?.formulario?.secoes?.find((/** @type {any} */ s) => s.grupos.flat().includes(id));
  const ordem = secao ? secao.grupos.flat().filter((/** @type {string} */ x) => vivos.some((c) => c.id === x)) : vivos.map((c) => c.id);
  return [{ op: 'adicionar_campo', campo, antes_de: ordem[ordem.indexOf(id) + 1] ?? null, ...(secao ? { secao: secao.id } : {}) }];
};

/* ── O que é da conta e não vai no arquivo ─────────────────────────────────────────────────────────────── */

/** A condição ou a conta compara um cadastro com um já escolhido, que é um código desta conta? @param {any} x @param {ReadonlySet<string>} vinculos @returns {boolean} */
const citaCadastro = (x, vinculos) => {
  if (Array.isArray(x)) return x.some((v) => citaCadastro(v, vinculos));
  if (!ehObjeto(x)) return false;
  const escrito = (Array.isArray(x.valor) ? x.valor : [x.valor]).some((/** @type {any} */ v) => typeof v === 'string');
  return (escrito && (vinculos.has(x.campo) || vinculos.has(x.expressao?.campo))) || Object.values(x).some((v) => citaCadastro(v, vinculos));
};
/** O cadastro que já vem preenchido, sozinho ou nos itens que a lista já traz. @param {any} c @returns {boolean} se tinha */
const tirarPadrao = (c) => {
  if (c.tipo === 'vinculo' && c.padrao !== undefined && c.padrao !== 'usuario_atual') { delete c.padrao; return true; }
  if (c.tipo !== 'subtabela' || !Array.isArray(c.padrao)) return false;
  const vinculos = (c.campos ?? []).filter((/** @type {any} */ f) => f.tipo === 'vinculo').map((/** @type {any} */ f) => f.id);
  let tinha = false;
  for (const linha of c.padrao) for (const id of vinculos) if (linha?.valores?.[id] !== undefined) { delete linha.valores[id]; tinha = true; }
  return tinha;
};
/** @param {Documento} doc @returns {{ documento: Documento, sobras: Sobra[] }} */
const semDadosDaConta = (doc) => {
  const d = copia(doc);
  /** @type {Sobra[]} */ const sobras = [];
  /** @type {any[]} */ const saem = [];
  const sobra = (/** @type {Sobra['que']} */ que, /** @type {any} */ nome) => sobras.push({ que, nome: texto(nome) });
  // `id`: como o motor vê a escolha de um campo que aceita várias.
  const vinculos = new Set(['id', ...todosOsCampos(d).filter(([c]) => c.tipo === 'vinculo').map(([c]) => c.id)]);
  const cita = (/** @type {any} */ x) => citaCadastro(x, vinculos);
  for (const [c, lista] of todosOsCampos(d)) {
    if (tirarPadrao(c)) sobra('padrao', c.rotulo);
    for (const k of ['visivel_se', 'obrigatorio_se']) if (cita(c[k])) { delete c[k]; sobra('condicao', c.rotulo); }
    if (cita(c.formula)) { saem.push(tirarCampo(c, lista)); sobra('conta', c.rotulo); }
  }
  for (const [chave, que, nome] of /** @type {const} */ ([['regras', 'regra', 'mensagem'], ['integracoes', 'integracao', 'tipo']])) {
    if (Array.isArray(d[chave])) d[chave] = d[chave].filter((/** @type {any} */ x) => { if (cita(x?.quando)) { sobra(que, x[nome]); return false; } return true; });
  }
  // Sem a condição, pede sempre: errar para o lado de quem confere.
  if (cita(d.fluxo?.aprovacao?.quando)) { d.fluxo.aprovacao = { sempre: true }; sobra('aprovacao', ''); }
  for (const p of Array.isArray(d.fluxo?.etapas?.passagens) ? d.fluxo.etapas.passagens : []) if (cita(p?.quando)) { delete p.quando; sobra('passagem', (campoDe(d, etapasDe(d)?.campo)?.opcoes ?? []).find((/** @type {any} */ o) => o.id === p.para)?.rotulo); }
  return { documento: com(d, saem), sobras };
};

/* ── O arquivo ─────────────────────────────────────────────────────────────────────────────────────────── */

export const FORMATO_DO_ARQUIVO = 1;
const TIPO_DO_ARQUIVO = 'mak-studio';
/** Um módulo e um aplicativo no maior tamanho que o servidor aceita, com folga para o texto escapado. */
export const LETRAS_DO_ARQUIVO = LIMITES.letrasDoDocumento * 2 + 10_000;

/** @typedef {{ chave: string, nome: string }} DeFora módulo citado que não vai no arquivo */
/**
 * @param {readonly Gravada[]} gravadas @param {ReadonlyMap<string, { nome: string }>} modulos os da conta, para dizer o nome do que se ligava
 * @returns {{ texto: string, sobras: Sobra[], fora: DeFora[] }}
 */
export const paraArquivo = (gravadas, modulos) => {
  /** @type {Map<string, string>} */ const chaves = new Map(gravadas.map((g) => [g.id, g.chave]));
  /** @type {DeFora[]} */ const fora = [];
  const referencia = (/** @type {string} */ id) => {
    if (!chaves.has(id)) { const chave = `fora_${fora.length + 1}`; chaves.set(id, chave); fora.push({ chave, nome: texto(modulos.get(id)?.nome) }); }
    return `${REFERENCIA}${chaves.get(id)}`;
  };
  /** @type {Sobra[]} */ const sobras = [];
  const pecas = gravadas.map(({ chave, documento }) => {
    const limpo = semDadosDaConta(semRetirados(documento));
    sobras.push(...limpo.sobras);
    return { chave, documento: comModulos(limpo.documento, referencia).documento };
  });
  return { texto: JSON.stringify({ tipo: TIPO_DO_ARQUIVO, formato: FORMATO_DO_ARQUIVO, pecas, fora }, null, 1), sobras, fora };
};

/** @typedef {{ pecas: import('./modelos.js').Peca[], fora: DeFora[], sobras: Sobra[], problemas: string[] }} Lido `problemas`: o que falta arrumar antes de publicar */
class Recusado extends Error {
  /** @param {'grande'|'outro'|'versao'|'definicao'} codigo @param {string} [mensagem] */
  constructor(codigo, mensagem = '') { super(mensagem); this.codigo = codigo; }
}
/** @param {any} x @param {readonly string[]} aceitas */
const soTem = (x, aceitas) => ehObjeto(x) && Object.keys(x).every((k) => aceitas.includes(k));

/** @param {string} conteudo @param {{ catalogo: import('./catalogo.js').CatalogoDoHospedeiro }} o @returns {Lido} */
const conferirArquivo = (conteudo, { catalogo }) => {
  if (conteudo.length > LETRAS_DO_ARQUIVO) throw new Recusado('grande');
  const a = JSON.parse(conteudo.replace(/^\uFEFF/, ''), (k, v) => { if (k === '__proto__') throw new Recusado('outro'); return v; });
  if (!ehObjeto(a) || a.tipo !== TIPO_DO_ARQUIVO) throw new Recusado('outro');
  if (a.formato !== FORMATO_DO_ARQUIVO) throw new Recusado('versao');
  const pecas = /** @type {any[]} */ (Array.isArray(a.pecas) ? a.pecas : []);
  const doTipo = (/** @type {string} */ tipo) => pecas.filter((p) => p?.documento?.tipo === tipo).length;
  const fora = /** @type {any[]} */ (a.fora ?? []);
  const chaves = [...pecas, ...(Array.isArray(fora) ? fora : [])].map((x) => x?.chave);
  if (!soTem(a, ['tipo', 'formato', 'pecas', 'fora']) || doTipo('modulo') !== 1 || doTipo('aplicativo') !== pecas.length - 1 || pecas.length > 2 || !pecas.every((p) => soTem(p, ['chave', 'documento']))
    || !Array.isArray(fora) || fora.length > LIMITES.campos || !fora.every((f) => soTem(f, ['chave', 'nome']) && typeof f.nome === 'string' && textoLimpo(f.nome) && f.nome.length <= LIMITES.nome * 2)
    || !chaves.every(idValido) || new Set(chaves).size !== chaves.length) throw new Recusado('outro');
  // Só vale o que o próprio arquivo diz ser: um código solto poderia cair num módulo desta conta.
  /** @type {Map<string, string>} */ const soltos = new Map();
  const conhecido = (/** @type {string} */ id) => {
    const chave = id.startsWith(REFERENCIA) ? id.slice(REFERENCIA.length) : '';
    if (chaves.includes(chave)) return id;
    if (!soltos.has(id)) { let n = soltos.size + 1; while (chaves.includes(`solto_${n}`)) n += 1; soltos.set(id, `solto_${n}`); chaves.push(`solto_${n}`); fora.push({ chave: `solto_${n}`, nome: '' }); }
    return `${REFERENCIA}${soltos.get(id)}`;
  };
  // Primeiro a conferência do que chegou: as outras funções contam com um documento bem formado.
  const grave = (/** @type {any} */ documento) => {
    if (JSON.stringify(documento).length > LIMITES.letrasDoDocumento) throw new Recusado('grande');
    const p = CICLO_DO_STUDIO.conferir(documento, { catalogo }).problemas.find((x) => x.impede === 'rascunho');
    if (p) throw new Recusado('definicao', p.mensagem);
  };
  for (const p of pecas) grave(p.documento);
  /** @type {Sobra[]} */ const sobras = [];
  const prontas = pecas.map(({ chave, documento }) => {
    const limpo = semDadosDaConta(semRetirados(documento));
    sobras.push(...limpo.sobras);
    return { chave, documento: comModulos(limpo.documento, conhecido).documento };
  });
  const modulos = new Map([...modulosDasPecas(prontas, true), ...fora.map((f) => /** @type {const} */ ([`${REFERENCIA}${f.chave}`, { nome: f.nome, publicado: true }]))]);
  return { pecas: prontas, fora, sobras, problemas: prontas.flatMap((p) => CICLO_DO_STUDIO.conferir(p.documento, { catalogo, modulos }).problemas.map((x) => x.mensagem)) };
};
/**
 * Lê e confere o arquivo inteiro antes de mostrar qualquer coisa. @param {string} conteudo @param {{ catalogo: import('./catalogo.js').CatalogoDoHospedeiro }} o
 * @returns {{ ok: true, lido: Lido } | { ok: false, codigo: 'grande'|'outro'|'versao'|'definicao', mensagem: string }}
 */
export const lerArquivo = (conteudo, o) => {
  try { return { ok: true, lido: conferirArquivo(conteudo, o) }; } catch (e) {
    // Arquivo torto de um jeito que ninguém previu também é "não é um arquivo do Studio", nunca uma tela quebrada.
    return e instanceof Recusado ? { ok: false, codigo: e.codigo, mensagem: e.message } : { ok: false, codigo: 'outro', mensagem: '' };
  }
};
/**
 * As peças do arquivo ligadas aos módulos desta conta. @param {Lido} lido @param {Readonly<Record<string, string>>} escolhas chave de fora → id do módulo daqui; sem escolha, o campo que o citava sai
 * @returns {{ pecas: import('./modelos.js').Peca[], sobras: Sobra[] }}
 */
export const ligarAosDaqui = (lido, escolhas) => {
  const fora = new Map(lido.fora.map((f) => [`${REFERENCIA}${f.chave}`, escolhas[f.chave] || null]));
  const feitas = lido.pecas.map((p) => ({ chave: p.chave, ...comModulos(p.documento, (id) => (fora.has(id) ? fora.get(id) ?? null : id)) }));
  return { pecas: feitas.map(({ chave, documento }) => ({ chave, documento })), sobras: feitas.flatMap((f) => f.sobras) };
};

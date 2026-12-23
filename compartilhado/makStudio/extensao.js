/**
 * MAK Studio — a extensão: campos a mais num cadastro que o sistema já tem (D-PROD-748).
 *
 * Só acrescenta: não muda, não esconde e não torna obrigatório nenhum campo do sistema. Os campos, as contas, as condições
 * e os grupos de acesso são os mesmos dos módulos criados; por isso quase tudo aqui é o módulo, com uma lista menor de
 * tipos. Há uma extensão por cadastro; o valor fica no próprio cadastro, pela chave do campo (renomear não perde nada).
 */

import { podeEditarCampo, podeVerCampo } from './acesso.js';
import { CATALOGO_VAZIO, doCatalogo } from './catalogo.js';
import { FORMATO_DEFINICAO, ehObjeto, iguais, semAcento } from './constantes.js';
import { campoDe, camposVivos, conferirModulo } from './definicao.js';
import { motorDe } from './motor.js';
import { textoDoValor } from './registro.js';
import { campoAutomatico, tipoDe, vazio } from './tipos.js';
import { compararVersoes } from './versoes.js';

export const TIPO_EXTENSAO = 'extensao';
export const LIMITE_DE_CAMPOS_EXTRAS = 40;

/** Os tipos que um cadastro existente aceita hoje. Foto, posição, itens e numeração são só de módulo criado. */
export const TIPOS_DA_EXTENSAO = Object.freeze([
  'texto_curto', 'texto_longo', 'observacoes', 'email', 'telefone', 'url', 'codigo',
  'inteiro', 'decimal', 'percentual', 'monetario', 'quantidade', 'peso', 'area', 'volume', 'distancia', 'horimetro', 'quilometragem', 'duracao',
  'data', 'hora', 'data_hora', 'lista', 'lista_multipla', 'situacao', 'categoria', 'classificacao', 'sim_nao', 'marcacao', 'vinculo', 'formula', 'data_calculada',
]);

const CHAVES = Object.freeze(['formato', 'tipo', 'alvo', 'nome', 'descricao', 'traducoes', 'campos', 'grupos_acesso']);

/** Os cadastros que aceitam campos a mais. @param {import('./catalogo.js').CatalogoDoHospedeiro} catalogo */
export const cadastrosExtensiveis = (catalogo) => Object.entries(catalogo.alvos).filter(([, a]) => a.extensivel === true).map(([id, a]) => ({ id, nome: a.nome }));

/** Extensão em branco; o cadastro entra por `definir_cadastro`, ou já no documento. @param {string} nome @param {string} [alvo] */
export const extensaoVazia = (nome, alvo) => ({ formato: FORMATO_DEFINICAO, tipo: TIPO_EXTENSAO, ...(alvo ? { alvo } : {}), nome, campos: [] });

/** O que a faz única: um código por cadastro. @param {any} documento @returns {string|null} */
export const chaveDaExtensao = (documento) => (typeof documento?.alvo === 'string' && documento.alvo ? `${TIPO_EXTENSAO}:${documento.alvo}` : null);

/** A extensão como módulo, para usar o mesmo motor, a mesma conferência e as mesmas telas. @param {any} doc */
export const moduloDaExtensao = (doc) => ({
  formato: FORMATO_DEFINICAO, tipo: 'modulo', nome: doc?.nome, titulo: [], campos: doc?.campos ?? [], ...(doc?.grupos_acesso === undefined ? {} : { grupos_acesso: doc.grupos_acesso }),
});

/**
 * @param {any} documento @param {import('./definicao.js').ContextoDaDefinicao} [contexto]
 * @returns {{ ok: boolean, guardavel: boolean, problemas: import('./definicao.js').Problema[] }}
 */
export const conferirExtensao = (documento, contexto = {}) => {
  /** @type {import('./definicao.js').Problema[]} */
  const problemas = [];
  /** @param {'rascunho'|'publicacao'} impede */
  const nota = (impede) => (/** @type {string} */ codigo, /** @type {string} */ caminho, /** @type {string} */ mensagem) => { problemas.push({ codigo, caminho, mensagem, impede }); };
  const [barra, falta] = [nota('rascunho'), nota('publicacao')];
  const fim = () => ({ ok: problemas.length === 0, guardavel: !problemas.some((p) => p.impede === 'rascunho'), problemas });
  if (!ehObjeto(documento)) { barra('formato', '', 'a definição deve ser um objeto'); return fim(); }
  const catalogo = contexto.catalogo ?? CATALOGO_VAZIO;
  for (const k of Object.keys(documento)) if (!CHAVES.includes(k)) barra('chave_desconhecida', k, `"${k}" não faz parte dos campos a mais de um cadastro`);
  if (documento.formato !== FORMATO_DEFINICAO) barra('formato_desconhecido', 'formato', `esta versão do sistema lê o formato ${FORMATO_DEFINICAO}`);
  const alvo = doCatalogo(catalogo.alvos, documento.alvo);
  if (alvo?.extensivel !== true) barra('cadastro_invalido', 'alvo', 'escolha um cadastro que aceite campos novos');

  // O que é de campo se confere como num módulo; o que o módulo cobra e a extensão não tem (confirmação, telas) não chega a existir.
  const { descricao, traducoes } = documento;
  const modulo = { ...moduloDaExtensao(documento), titulo: undefined, ...(descricao === undefined ? {} : { descricao }), ...(traducoes === undefined ? {} : { traducoes }) };
  for (const p of conferirModulo(Object.fromEntries(Object.entries(modulo).filter(([, v]) => v !== undefined)), contexto).problemas) {
    // Todos foram retirados depois de publicados: publicar assim é o que os tira da ficha.
    if (p.codigo === 'sem_campos' && p.caminho === 'campos' && documento.campos?.some((/** @type {any} */ c) => c?.aposentado === true)) continue;
    problemas.push(p.codigo === 'sem_campos' && p.caminho === 'campos' ? { ...p, mensagem: 'crie pelo menos um campo' } : p);
  }
  if (!Array.isArray(documento.campos)) return fim();
  const vivos = camposVivos(documento);
  if (vivos.length > LIMITE_DE_CAMPOS_EXTRAS) falta('limite', 'campos', `aceita até ${LIMITE_DE_CAMPOS_EXTRAS} campos a mais`);
  const nomes = new Map();
  documento.campos.forEach((/** @type {any} */ c, /** @type {number} */ i) => {
    if (!ehObjeto(c) || c.aposentado === true) return;
    const caminho = `campos[${i}]`;
    if (tipoDe(c.tipo) && !TIPOS_DA_EXTENSAO.includes(c.tipo)) falta('tipo_so_de_modulo', `${caminho}.tipo`, `"${tipoDe(c.tipo)?.nome}" só existe em módulo criado`);
    for (const k of ['copiado_de', 'restrito_por']) if (c[k] !== undefined) falta('regra_so_de_modulo', `${caminho}.${k}`, 'esta regra só existe em módulo criado');
    // O nome é a coluna da tabela e da planilha: dois iguais não se distinguem.
    const nome = semAcento(c.rotulo);
    if (nome && nomes.has(nome)) falta('nome_repetido', `${caminho}.rotulo`, `já existe um campo chamado "${c.rotulo}"`);
    nomes.set(nome, true);
    if (nome && (alvo?.nomes ?? []).some((/** @type {string} */ n) => semAcento(n) === nome)) falta('nome_do_sistema', `${caminho}.rotulo`, `"${c.rotulo}" já é um campo deste cadastro`);
    // Cadastro que vale para todas as fazendas não aponta para o que é de uma só.
    if (c.tipo === 'vinculo' && alvo && !alvo.porEmpresa && (String(c.alvo).startsWith('modulo:') || doCatalogo(catalogo.alvos, c.alvo)?.porEmpresa)) falta('cadastro_de_uma_fazenda', `${caminho}.alvo`, `"${alvo.nome}" vale para todas as fazendas e só aponta para cadastro que também vale`);
  });
  return fim();
};

/** O que muda entre versões: o de um módulo, e o cadastro, que nunca muda. @param {any} antes @param {any} depois */
export const compararExtensoes = (antes, depois) => {
  const m = compararVersoes(antes, depois);
  if (antes && !iguais(antes.alvo, depois.alvo)) m.push({ nivel: 'incompativel', codigo: 'cadastro', campo: null, mensagem: 'o cadastro não muda: crie os campos no outro cadastro' });
  return m;
};

/** Os valores que a pessoa vê: só campo vivo, com valor. @param {any} doc @param {Record<string, any>|null|undefined} valores @param {import('./acesso.js').GruposDaPessoa} grupos */
export const extrasVisiveis = (doc, valores, grupos) => Object.fromEntries(camposVivos(doc).filter((c) => podeVerCampo(c, grupos) && !vazio(valores?.[c.id])).map((c) => [c.id, valores?.[c.id]]));

/** O que se guarda: nada de vazio; tudo vazio = `null`. @param {Record<string, any>} valores */
export const extrasParaGuardar = (valores) => {
  const cheios = Object.entries(valores).filter(([, v]) => !vazio(v));
  return cheios.length ? Object.fromEntries(cheios) : null;
};

/**
 * Os campos obrigatórios que ficaram sem valor (o aplicativo antigo não os conhece e grava sem eles). Só diz dos que a
 * pessoa pode preencher. @param {any} doc @param {Record<string, any>|null|undefined} valores @param {import('./acesso.js').GruposDaPessoa} grupos @returns {string[]}
 */
export const faltamNosExtras = (doc, valores, grupos) => {
  const vivos = camposVivos(doc);
  const pedem = vivos.filter((c) => (c.obrigatorio === true || c.obrigatorio_se !== undefined) && !campoAutomatico(c) && c.oculto !== true && c.visivel !== false && podeEditarCampo(c, grupos) && vazio(valores?.[c.id]));
  if (!pedem.length) return [];
  const motor = motorDe(vivos);
  const vale = (/** @type {any} */ quando) => motor.vale(quando, valores ?? {});
  return pedem.filter((c) => (c.visivel_se === undefined || vale(c.visivel_se)) && (c.obrigatorio === true || vale(c.obrigatorio_se))).map((c) => c.id);
};

/**
 * O que vai para o histórico do cadastro: o nome do campo, o antes e o depois. De campo restrito, só que mudou.
 * @param {any} doc @param {Record<string, any>} antes @param {Record<string, any>} depois @param {{ so_nomes?: boolean }} [o] `so_nomes`: cadastro que não anota valor nenhum (documento, contato)
 * @returns {{ antes: Record<string, string|null>|null, depois: Record<string, string|null>|string[] }|null}
 */
export const mudancaDosExtras = (doc, antes, depois, { so_nomes = false } = {}) => {
  const mudou = camposVivos(doc).filter((c) => !iguais(antes[c.id] ?? null, depois[c.id] ?? null));
  if (!mudou.length) return null;
  if (so_nomes) return { antes: null, depois: mudou.map((c) => String(c.rotulo)) };
  // Os dois lados do restrito são diferentes de propósito: iguais, o histórico entenderia que nada mudou.
  const lado = (/** @type {Record<string, any>} */ v, /** @type {string} */ restrito) => Object.fromEntries(mudou.map((c) => [c.rotulo, c.grupo_acesso ? restrito : textoDoValor(c, v[c.id]) || null]));
  return { antes: lado(antes, '(acesso restrito)'), depois: lado(depois, '(mudou; acesso restrito)') };
};

/** @param {any} doc @param {string} id */
export const campoExtra = (doc, id) => { const c = campoDe(doc, id); return c && c.aposentado !== true ? c : undefined; };

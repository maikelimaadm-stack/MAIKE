/**
 * MAK Studio — comparar versões e proteger o que já foi gravado.
 *
 *  - `livre`: não mexe em registro antigo (nome, ordem, tela);
 *  - `atencao`: o antigo continua legível, mas pode pedir ajuste ao editar (novo obrigatório, limite mais apertado);
 *  - `incompativel`: o que está gravado perderia o sentido. Não se publica: aposenta-se o campo e cria-se outro.
 */

import { iguais } from './constantes.js';
import { casasDoCampo, ehDocumento, grandezaDoCampo, tipoDe, unidadeDoCampo } from './tipos.js';

/** @typedef {{ nivel: 'livre'|'atencao'|'incompativel', codigo: string, campo: string|null, mensagem: string, de?: any, para?: any }} Mudanca */

/** @param {Record<string, any>} a @param {Record<string, any>} b @param {string} id @returns {Mudanca[]} */
const compararCampo = (a, b, id) => {
  /** @type {Mudanca[]} */
  const m = [];
  const nome = b.rotulo ?? a.rotulo ?? id;
  /** @param {Mudanca['nivel']} nivel @param {string} codigo @param {string} mensagem @param {any} [de] @param {any} [para] */
  const nota = (nivel, codigo, mensagem, de, para) => m.push({ nivel, codigo, campo: id, mensagem, de, para });
  if (a.aposentado !== true && b.aposentado === true) {
    nota('atencao', 'aposentado', `${nome} deixa de aparecer; os valores antigos continuam guardados`);
    // Retirado já mudado, ele voltaria depois de outro tipo, sem ninguém comparar com o que está gravado.
    if (compararCampo({ ...a, aposentado: true }, b, id).some((x) => x.nivel === 'incompativel')) nota('incompativel', 'retirado_mudado', `${nome} foi retirado já com outro tipo, medida, cadastro ou opções: volte esse campo ao que estava publicado e retire de novo`);
    return m;
  }
  if (a.aposentado === true && b.aposentado !== true) nota('livre', 'reativado', `${nome} volta a aparecer`);
  const [ta, tb] = [tipoDe(a.tipo), tipoDe(b.tipo)];
  if (a.tipo !== b.tipo) {
    // O campo de foto não lê um PDF já guardado; o de documento lê a foto.
    if (ta?.base !== tb?.base || ta?.automatico !== tb?.automatico || (ehDocumento(a) && !ehDocumento(b))) { nota('incompativel', 'tipo', `${nome} muda de ${ta?.nome} para ${tb?.nome}: aposente este campo e crie outro`, a.tipo, b.tipo); return m; }
    nota('atencao', 'tipo', `${nome} muda de ${ta?.nome} para ${tb?.nome}`, a.tipo, b.tipo);
  }
  if (!iguais(a.alvo, b.alvo) || (a.multiplo === true && b.multiplo !== true) || (a.multiplo !== true && b.multiplo === true)) nota('incompativel', 'alvo', `${nome} passa a apontar para outro cadastro: aposente este campo e crie outro`, a.alvo, b.alvo);
  if (!iguais(grandezaDoCampo(a), grandezaDoCampo(b)) || unidadeDoCampo(a) !== unidadeDoCampo(b)) nota('incompativel', 'unidade', `${nome} muda de unidade: os números antigos mudariam de sentido`, unidadeDoCampo(a), unidadeDoCampo(b));
  if (casasDoCampo(b) < casasDoCampo(a)) nota('atencao', 'casas', `${nome} aceita menos casas decimais`, casasDoCampo(a), casasDoCampo(b));
  const perdidas = (a.opcoes ?? []).filter((/** @type {any} */ o) => !(b.opcoes ?? []).some((/** @type {any} */ n) => n.id === o.id));
  if (perdidas.length) nota('incompativel', 'opcao_removida', `${nome} perde a opção ${perdidas.map((/** @type {any} */ o) => o.rotulo).join(', ')}: marque como inativa em vez de apagar`);
  const cobra = (/** @type {any} */ c) => c.obrigatorio === true || c.obrigatorio_se !== undefined;
  if (!cobra(a) && cobra(b)) nota('atencao', 'obrigatorio', `${nome} passa a ser obrigatório; registro antigo sem ele será cobrado ao editar`);
  for (const k of ['minimo', 'maximo', 'max_caracteres']) if (!iguais(a[k], b[k]) && b[k] !== undefined) nota('atencao', k, `${nome} muda de limite`, a[k], b[k]);
  if (!iguais(a.formula, b.formula) || !iguais(a.total, b.total)) nota('atencao', 'conta', `${nome} muda a conta; registro antigo guarda o valor de quando foi gravado`);
  if (!iguais(a.grupo_acesso, b.grupo_acesso)) nota('atencao', 'acesso', `${nome} muda quem pode ver`, a.grupo_acesso, b.grupo_acesso);
  if (a.tipo === 'subtabela' && b.tipo === 'subtabela') m.push(...compararListas(a.campos ?? [], b.campos ?? [], `${id}.`));
  if (!m.length && !iguais(a, b)) nota('livre', 'alterado', `${nome} muda só na aparência ou no preenchimento`);
  return m;
};

/** @param {any[]} antes @param {any[]} depois @param {string} prefixo @returns {Mudanca[]} */
const compararListas = (antes, depois, prefixo) => {
  const novos = new Map(depois.map((c) => [c.id, c]));
  const velhos = new Set(antes.map((c) => c.id));
  /** @type {Mudanca[]} */
  const m = [];
  for (const a of antes) {
    const b = novos.get(a.id);
    if (!b) m.push({ nivel: 'incompativel', codigo: 'removido', campo: `${prefixo}${a.id}`, mensagem: `${a.rotulo ?? a.id} some da definição: aposente o campo em vez de apagar` });
    else m.push(...compararCampo(a, b, `${prefixo}${a.id}`));
  }
  for (const b of depois) {
    if (velhos.has(b.id) || b.aposentado === true) continue;
    m.push({ nivel: b.obrigatorio === true ? 'atencao' : 'livre', codigo: 'novo', campo: `${prefixo}${b.id}`, mensagem: b.obrigatorio === true ? `${b.rotulo ?? b.id} é novo e obrigatório; registro antigo será cobrado ao editar` : `${b.rotulo ?? b.id} é novo` });
  }
  return m;
};

const PARTES = Object.freeze({
  nome: 'o nome', nome_plural: 'o nome no plural', descricao: 'a descrição', icone: 'o ícone', categoria: 'a categoria', traducoes: 'as traduções', titulo: 'o título do registro', telas: 'as telas',
  itens: 'os módulos do aplicativo', tela_inicial: 'a tela inicial', acoes_rapidas: 'as ações rápidas', plataformas: 'as plataformas', funcionamento: 'o funcionamento sem internet',
});
const PARTES_COM_EFEITO = Object.freeze({ regras: 'as regras', integracoes: 'as integrações', grupos_acesso: 'os grupos de acesso', offline: 'o uso sem internet' });

/** @param {Record<string, any>|null|undefined} antes @param {Record<string, any>} depois @returns {Mudanca[]} */
export const compararVersoes = (antes, depois) => {
  if (!antes) return [];
  const m = compararListas(antes.campos ?? [], depois.campos ?? [], '');
  const ordem = (/** @type {any} */ d) => (d.campos ?? []).filter((/** @type {any} */ c) => c.aposentado !== true).map((/** @type {any} */ c) => c.id);
  const comuns = ordem(depois).filter((/** @type {string} */ id) => ordem(antes).includes(id));
  if (!iguais(ordem(antes).filter((/** @type {string} */ id) => comuns.includes(id)), comuns)) m.push({ nivel: 'livre', codigo: 'ordem', campo: null, mensagem: 'muda a ordem dos campos' });
  for (const [k, nome] of Object.entries(PARTES)) if (!iguais(antes[k], depois[k])) m.push({ nivel: 'livre', codigo: k, campo: null, mensagem: `muda ${nome}`, ...(typeof depois[k] === 'string' ? { de: antes[k], para: depois[k] } : {}) });
  // As etapas moram no fluxo e são outra coisa: mudar uma não é mudar a aprovação.
  const [{ etapas: eram, ...fluxoAntes }, { etapas: sao, ...fluxoDepois }] = [antes.fluxo ?? {}, depois.fluxo ?? {}];
  if (!iguais(eram, sao)) m.push({ nivel: 'atencao', codigo: 'etapas', campo: null, mensagem: 'muda as etapas do processo' });
  if (!iguais(fluxoAntes, fluxoDepois)) m.push({ nivel: 'atencao', codigo: 'fluxo', campo: null, mensagem: 'muda a confirmação e a aprovação' });
  for (const [k, nome] of Object.entries(PARTES_COM_EFEITO)) if (!iguais(antes[k], depois[k])) m.push({ nivel: 'atencao', codigo: k, campo: null, mensagem: `muda ${nome}` });
  return m;
};

/** @param {Mudanca[]} mudancas */
export const impedemPublicar = (mudancas) => mudancas.filter((x) => x.nivel === 'incompativel');

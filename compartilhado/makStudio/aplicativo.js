/**
 * MAK Studio — a definição de um aplicativo: que módulos e telas ele junta, onde abre e como funciona sem internet.
 *
 * O aplicativo não guarda registro nem dá permissão: cada módulo continua com a sua. Quem recebe o aplicativo é dado de
 * acesso, fora da definição, para se poder tirar alguém sem publicar versão nova.
 */

import { CATALOGO_VAZIO, doCatalogo } from './catalogo.js';
import { FORMATO_DEFINICAO, LIMITES, ehObjeto, idValido, textoLimpo } from './constantes.js';
import { conferirOffline, politicaOffline } from './definicao.js';

export const PLATAFORMAS = Object.freeze(['web', 'android', 'ios']);
export const FUNCIONAMENTOS = Object.freeze({ online: 'Só com internet', offline: 'Primeiro no aparelho', hibrido: 'Com internet, e guarda no aparelho quando ela cai' });
const CHAVES = ['formato', 'tipo', 'nome', 'descricao', 'icone', 'traducoes', 'itens', 'tela_inicial', 'acoes_rapidas', 'plataformas', 'funcionamento', 'offline'];

/** @param {string} nome @returns {Record<string, any>} */
export const aplicativoVazio = (nome) => ({ formato: FORMATO_DEFINICAO, tipo: 'aplicativo', nome, itens: [], plataformas: [...PLATAFORMAS], funcionamento: 'hibrido' });

/**
 * @param {unknown} documento
 * @param {{ catalogo?: import('./catalogo.js').CatalogoDoHospedeiro, modulos?: ReadonlyMap<string, { nome: string, publicado: boolean }> }} [contexto]
 * @returns {{ ok: boolean, guardavel: boolean, problemas: import('./definicao.js').Problema[] }}
 */
export const conferirAplicativo = (documento, contexto = {}) => {
  const { icones, telas } = contexto.catalogo ?? CATALOGO_VAZIO;
  /** @type {import('./definicao.js').Problema[]} */
  const problemas = [];
  /** @param {string} codigo @param {string} caminho @param {string} mensagem */
  const barra = (codigo, caminho, mensagem) => { problemas.push({ codigo, caminho, mensagem, impede: 'rascunho' }); };
  /** @param {string} codigo @param {string} caminho @param {string} mensagem */
  const falta = (codigo, caminho, mensagem) => { problemas.push({ codigo, caminho, mensagem, impede: 'publicacao' }); };
  const fim = () => ({ ok: !problemas.length, guardavel: !problemas.some((p) => p.impede === 'rascunho'), problemas });
  /** @param {Record<string, any>} o @param {readonly string[]} aceitas @param {string} caminho */
  const soChaves = (o, aceitas, caminho) => { for (const k of Object.keys(o)) if (!aceitas.includes(k)) barra('chave_desconhecida', caminho ? `${caminho}.${k}` : k, `"${k}" não faz parte da definição`); };
  /** @param {any} v @param {string} caminho @param {number} max */
  const texto = (v, caminho, max) => { if (v !== undefined && (typeof v !== 'string' || !textoLimpo(v) || [...v].length > max)) barra('texto_invalido', caminho, `deve ser um texto de até ${max} letras`); };
  /** @param {any} v @param {string} caminho */
  const logico = (v, caminho) => { if (v !== undefined && typeof v !== 'boolean') barra('formato', caminho, 'deve ser sim ou não'); };

  if (!ehObjeto(documento)) { barra('formato', '', 'a definição deve ser um objeto'); return fim(); }
  const app = documento;
  soChaves(app, CHAVES, '');
  if (app.formato !== FORMATO_DEFINICAO) barra('formato_desconhecido', 'formato', `esta versão do sistema lê o formato ${FORMATO_DEFINICAO}`);
  if (app.tipo !== 'aplicativo') barra('tipo_invalido', 'tipo', 'deve ser um aplicativo');
  texto(app.nome, 'nome', LIMITES.nome);
  if (!String(app.nome ?? '').trim()) falta('falta', 'nome', 'falta preencher');
  texto(app.descricao, 'descricao', LIMITES.descricao);
  if (app.traducoes !== undefined && !ehObjeto(app.traducoes)) barra('formato', 'traducoes', 'deve ter as traduções por idioma');
  if (app.icone !== undefined && !icones.includes(app.icone)) barra('icone_desconhecido', 'icone', 'o ícone não é do catálogo');

  const ids = new Set();
  if (!Array.isArray(app.itens)) barra('formato', 'itens', 'deve ser uma lista');
  else {
    if (!app.itens.length) falta('sem_itens', 'itens', 'o aplicativo precisa de pelo menos um módulo');
    if (app.itens.length > LIMITES.itensDoAplicativo) barra('limite', 'itens', `aceita até ${LIMITES.itensDoAplicativo} itens`);
    app.itens.forEach((x, i) => {
      const caminho = `itens[${i}]`;
      if (!ehObjeto(x) || !idValido(x.id)) { barra('id_invalido', caminho, 'item com id inválido'); return; }
      soChaves(x, ['id', 'modulo', 'tela', 'rotulo', 'icone', 'traducoes'], caminho);
      texto(x.rotulo, `${caminho}.rotulo`, LIMITES.rotulo);
      if (x.icone !== undefined && !icones.includes(x.icone)) barra('icone_desconhecido', `${caminho}.icone`, 'o ícone não é do catálogo');
      if (ids.has(x.id)) barra('id_repetido', caminho, `o item ${x.id} está repetido`);
      ids.add(x.id);
      if (Boolean(x.modulo) === Boolean(x.tela)) falta('item_sem_destino', caminho, 'o item abre um módulo ou uma tela do sistema');
      else if (x.tela && !doCatalogo(telas, x.tela)) falta('tela_desconhecida', `${caminho}.tela`, 'a tela não pode entrar num aplicativo');
      else if (x.modulo) {
        const m = contexto.modulos?.get(String(x.modulo));
        if (!m) falta('modulo_desconhecido', `${caminho}.modulo`, 'o módulo não existe');
        else if (!m.publicado) falta('modulo_nao_publicado', `${caminho}.modulo`, `o módulo "${m.nome}" ainda não foi publicado`);
      }
    });
  }
  if (app.tela_inicial !== undefined && !ids.has(app.tela_inicial)) falta('tela_inicial', 'tela_inicial', 'a tela inicial não está no aplicativo');
  if (app.acoes_rapidas !== undefined) {
    if (!Array.isArray(app.acoes_rapidas) || app.acoes_rapidas.length > 6) barra('formato', 'acoes_rapidas', 'até 6 ações rápidas');
    else app.acoes_rapidas.forEach((a, i) => {
      const caminho = `acoes_rapidas[${i}]`;
      if (!ehObjeto(a) || !idValido(a.id)) { barra('id_invalido', caminho, 'ação com id inválido'); return; }
      soChaves(a, ['id', 'item', 'acao', 'rotulo'], caminho);
      texto(a.rotulo, `${caminho}.rotulo`, LIMITES.rotulo);
      if (!['novo', 'abrir'].includes(a.acao)) barra('formato', `${caminho}.acao`, 'a ação é novo ou abrir');
      if (!ids.has(a.item)) falta('item_desconhecido', `${caminho}.item`, 'a ação aponta para um item que não existe');
    });
  }
  if (!Array.isArray(app.plataformas) || app.plataformas.some((p) => !PLATAFORMAS.includes(p))) barra('formato', 'plataformas', 'plataforma desconhecida');
  else if (!app.plataformas.length) falta('falta', 'plataformas', 'escolha onde o aplicativo funciona');
  if (!Object.hasOwn(FUNCIONAMENTOS, String(app.funcionamento))) barra('formato', 'funcionamento', 'escolha como funciona sem internet');
  if (app.offline !== undefined) conferirOffline(app.offline, { barra, soChaves, logico });
  return fim();
};

/** @param {{ recorte: string, dias: number|null }} modulo @param {any} app */
const menosDados = (modulo, app) => ({
  recorte: app?.recorte === 'usuario' ? 'usuario' : modulo.recorte,
  dias: typeof app?.dias !== 'number' ? modulo.dias : modulo.dias === null ? app.dias : Math.min(modulo.dias, app.dias),
});
/**
 * O que vale sem internet para um módulo dentro do aplicativo: só o que os DOIS permitem.
 * @param {Record<string, any>} app @param {Record<string, any>} modulo
 */
export const offlineNoAplicativo = (app, modulo) => {
  const doModulo = politicaOffline(modulo);
  if (app.funcionamento === 'online') return { ...Object.fromEntries(Object.entries(doModulo).map(([k, v]) => [k, typeof v === 'boolean' && k !== 'arquivos_so_wifi' ? false : v])), dados: doModulo.dados, sincronizar: 'automatica', ligado: false };
  const proprio = ehObjeto(app.offline) ? app.offline : {};
  return {
    ...Object.fromEntries(Object.entries(doModulo).map(([k, v]) => [k, typeof v === 'boolean' && k !== 'arquivos_so_wifi' ? v && proprio[k] !== false : v])),
    arquivos_so_wifi: doModulo.arquivos_so_wifi || proprio.arquivos_so_wifi === true,
    // Quem escolhe o que desce é o módulo; o aplicativo só diminui. Dizer mais faria a lista parecer inteira sem estar.
    dados: menosDados(doModulo.dados, proprio.dados),
    sincronizar: proprio.sincronizar ?? doModulo.sincronizar,
    ligado: true,
  };
};

/** Estimativa de espaço, em bytes: ordem de grandeza para a pessoa escolher o recorte, nunca promessa. @param {{ registros: number, camposPorRegistro: number, fotos: number, bytesPorFoto?: number }} o */
export const espacoEstimado = ({ registros, camposPorRegistro, fotos, bytesPorFoto = 350 * 1024 }) => registros * (400 + camposPorRegistro * 60) + fotos * bytesPorFoto;

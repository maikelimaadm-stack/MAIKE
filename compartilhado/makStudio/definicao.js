/**
 * MAK Studio — conferência da definição de um módulo.
 *
 * `conferirModulo` devolve TODOS os problemas de uma vez, cada um com o caminho e o que ele impede:
 *  - `rascunho`: o documento nem se guarda (chave desconhecida, id inválido, tamanho);
 *  - `publicacao`: guarda-se o rascunho, mas não se publica (falta rótulo, fórmula em círculo, vínculo sem destino…).
 * Chave que não está no contrato é recusada, nunca ignorada: nada entra na definição sem ser lido por alguém.
 */

import { GRANDEZAS, lerGrandeza, ordenarDependencias, unidadeCanonica, unidadeEscrita } from '../plataforma/index.js';
import { CATALOGO_VAZIO, CATEGORIAS, doCatalogo } from './catalogo.js';
import { ACOES_DO_MODULO, FORMATO_DEFINICAO, LIMITES, ehObjeto, idValido, textoLimpo } from './constantes.js';
import { arvoreDoTotal, contaDoCampo, motorDe, unidadeTrocada } from './motor.js';
import { grandezaDoCampo, lerValor, tipoDe, unidadeDoCampo, vazio } from './tipos.js';

/**
 * @typedef {Record<string, any>} Definicao
 * @typedef {{ codigo: string, caminho: string, mensagem: string, impede: 'rascunho'|'publicacao' }} Problema
 * @typedef {{ catalogo?: import('./catalogo.js').CatalogoDoHospedeiro, modulos?: ReadonlyMap<string, { nome: string, publicado: boolean }>, proprioId?: string }} ContextoDaDefinicao
 */

const CHAVES_DO_MODULO = ['formato', 'tipo', 'nome', 'nome_plural', 'descricao', 'icone', 'categoria', 'traducoes', 'titulo', 'campos', 'telas', 'fluxo', 'regras', 'integracoes', 'grupos_acesso', 'offline'];
const CHAVES_DO_CAMPO = [
  'id', 'tipo', 'rotulo', 'traducoes', 'descricao', 'ajuda', 'padrao', 'obrigatorio', 'visivel', 'somente_leitura', 'largura', 'casas', 'grandeza', 'unidade',
  'minimo', 'maximo', 'max_caracteres', 'opcoes', 'mascara', 'visivel_se', 'obrigatorio_se', 'grupo_acesso', 'filtro', 'ordenavel', 'pesquisa', 'relatorio',
  'exporta', 'alvo', 'multiplo', 'so_nome', 'copiado_de', 'restrito_por', 'formula', 'campos', 'total', 'limite', 'aposentado', 'substitui',
];
const CHAVES_DA_OPCAO = ['id', 'rotulo', 'traducoes', 'cor', 'inativa'];
const CORES = ['verde', 'amarelo', 'vermelho', 'azul', 'cinza'];

/** Tipos que não entram numa linha de itens. */
const FORA_DA_LINHA = new Set(['subtabela', 'totalizador', 'numero_automatico', 'foto', 'gps', 'assinatura', 'documento', 'anexo', 'ponto_geografico']);

/** Os campos vivos (o aposentado só existe para ler registro antigo). @param {Definicao} def */
export const camposVivos = (def) => (Array.isArray(def?.campos) ? def.campos.filter((c) => ehObjeto(c) && c.aposentado !== true) : []);
/** @param {Definicao} def @param {unknown} id */
export const campoDe = (def, id) => (Array.isArray(def?.campos) ? def.campos.find((c) => c?.id === id) : undefined);

/** Campo que ganha linha no índice (filtro, ordenação ou vínculo). @param {Record<string, any>} campo */
export const campoIndexado = (campo) => Boolean(tipoDe(campo?.tipo)?.indice) && (campo.filtro === true || campo.ordenavel === true || campo.tipo === 'vinculo');

/**
 * De que cada campo depende para ser resolvido: a conta, a cópia E a regra de aparecer. É a ordem em que o registro se
 * monta. @param {Array<Record<string, any>>} campos campos vivos @returns {Record<string, string[]>}
 */
export const dependenciasDosCampos = (campos) => {
  const motor = motorDe(campos);
  const existe = new Set(campos.map((c) => c.id));
  return Object.fromEntries(campos.map((c) => {
    const conta = contaDoCampo(c);
    const deps = [
      ...(conta ? motor.conferirFormula(conta).dependencias : []),
      ...(ehObjeto(c.copiado_de) ? [String(c.copiado_de.vinculo)] : []),
      ...(c.visivel_se === undefined ? [] : motor.conferirCondicao(c.visivel_se).dependencias),
    ];
    return [c.id, [...new Set(deps)].filter((d) => existe.has(d))];
  }));
};

/** Modelo vazio de um módulo novo. @param {string} nome @returns {Definicao} */
export const moduloVazio = (nome) => ({ formato: FORMATO_DEFINICAO, tipo: 'modulo', nome, categoria: 'outros', titulo: [], campos: [] });

/**
 * @param {unknown} documento @param {ContextoDaDefinicao} [contexto]
 * @returns {{ ok: boolean, guardavel: boolean, problemas: Problema[] }}
 */
export const conferirModulo = (documento, contexto = {}) => {
  const catalogo = contexto.catalogo ?? CATALOGO_VAZIO;
  /** @type {Problema[]} */
  const problemas = [];
  /** @param {string} codigo @param {string} caminho @param {string} mensagem */
  const barra = (codigo, caminho, mensagem) => { problemas.push({ codigo, caminho, mensagem, impede: 'rascunho' }); };
  /** @param {string} codigo @param {string} caminho @param {string} mensagem */
  const falta = (codigo, caminho, mensagem) => { problemas.push({ codigo, caminho, mensagem, impede: 'publicacao' }); };
  const fim = () => ({ ok: problemas.length === 0, guardavel: !problemas.some((p) => p.impede === 'rascunho'), problemas });

  /** @param {Record<string, any>} obj @param {readonly string[]} aceitas @param {string} caminho */
  const soChaves = (obj, aceitas, caminho) => {
    for (const k of Object.keys(obj)) if (!aceitas.includes(k)) barra('chave_desconhecida', caminho ? `${caminho}.${k}` : k, `"${k}" não faz parte da definição`);
  };
  /** @param {any} v @param {string} caminho @param {number} max @param {boolean} [obrigatorio] */
  const textoCurto = (v, caminho, max, obrigatorio = false) => {
    if (vazio(v)) { if (obrigatorio) falta('falta', caminho, 'falta preencher'); return; }
    if (typeof v !== 'string' || !textoLimpo(v) || [...v].length > max) barra('texto_invalido', caminho, `deve ser um texto de até ${max} letras`);
    else if (obrigatorio && !v.trim()) falta('falta', caminho, 'falta preencher');
  };
  /** @param {any} v @param {string} caminho */
  const logico = (v, caminho) => { if (v !== undefined && typeof v !== 'boolean') barra('formato', caminho, 'deve ser sim ou não'); };
  /** @param {any} v @param {string} caminho */
  const traducoes = (v, caminho) => {
    if (v === undefined) return;
    if (!ehObjeto(v)) { barra('formato', caminho, 'deve ter as traduções por idioma'); return; }
    for (const [idioma, t] of Object.entries(v)) {
      if (!/^[a-z]{2}(-[A-Z]{2})?$/.test(idioma) || !ehObjeto(t)) { barra('formato', `${caminho}.${idioma}`, 'idioma inválido'); continue; }
      soChaves(t, ['nome', 'rotulo', 'descricao', 'ajuda'], `${caminho}.${idioma}`);
      for (const [k, texto] of Object.entries(t)) textoCurto(texto, `${caminho}.${idioma}.${k}`, LIMITES.descricao);
    }
  };

  if (!ehObjeto(documento)) { barra('formato', '', 'a definição deve ser um objeto'); return fim(); }
  const def = /** @type {Definicao} */ (documento);
  soChaves(def, CHAVES_DO_MODULO, '');
  if (def.formato !== FORMATO_DEFINICAO) barra('formato_desconhecido', 'formato', `esta versão do sistema lê o formato ${FORMATO_DEFINICAO}`);
  if (def.tipo !== 'modulo') barra('tipo_invalido', 'tipo', 'deve ser um módulo');
  textoCurto(def.nome, 'nome', LIMITES.nome, true);
  textoCurto(def.nome_plural, 'nome_plural', LIMITES.nome);
  textoCurto(def.descricao, 'descricao', LIMITES.descricao);
  traducoes(def.traducoes, 'traducoes');
  if (def.icone !== undefined && !catalogo.icones.includes(def.icone)) barra('icone_desconhecido', 'icone', 'o ícone não é do catálogo');
  if (def.categoria !== undefined && !Object.hasOwn(CATEGORIAS, String(def.categoria))) barra('categoria_desconhecida', 'categoria', 'a categoria não existe');

  // Grupos de acesso (campos que só alguns veem)
  const grupos = new Set();
  if (def.grupos_acesso !== undefined) {
    if (!Array.isArray(def.grupos_acesso) || def.grupos_acesso.length > 10) barra('formato', 'grupos_acesso', 'deve ser uma lista de até 10 grupos');
    else def.grupos_acesso.forEach((g, i) => {
      const caminho = `grupos_acesso[${i}]`;
      if (!ehObjeto(g) || !idValido(g.id)) { barra('id_invalido', caminho, 'grupo com id inválido'); return; }
      soChaves(g, ['id', 'nome'], caminho);
      textoCurto(g.nome, `${caminho}.nome`, LIMITES.nome, true);
      if (grupos.has(g.id)) barra('id_repetido', caminho, `o grupo ${g.id} está repetido`);
      grupos.add(g.id);
    });
  }

  if (!Array.isArray(def.campos)) { barra('formato', 'campos', 'deve ser uma lista'); return fim(); }
  if (def.campos.length > LIMITES.campos * 2) barra('limite', 'campos', 'campos demais');
  const vivos = camposVivos(def);
  if (!vivos.length) falta('sem_campos', 'campos', 'o módulo precisa de pelo menos um campo');
  if (vivos.length > LIMITES.campos) falta('limite', 'campos', `aceita até ${LIMITES.campos} campos`);

  /** @param {Record<string, any>} campo @param {string} caminho @param {boolean} naLinha */
  const conferirCampo = (campo, caminho, naLinha) => {
    soChaves(campo, CHAVES_DO_CAMPO, caminho);
    const tipo = tipoDe(campo.tipo);
    if (!tipo) { barra('tipo_desconhecido', `${caminho}.tipo`, 'o tipo do campo não existe'); return; }
    if (tipo.estado === 'preparado' && campo.aposentado !== true) falta('tipo_preparado', `${caminho}.tipo`, `"${tipo.nome}" ainda não pode ser publicado`);
    if (naLinha && FORA_DA_LINHA.has(tipo.id)) falta('tipo_na_linha', `${caminho}.tipo`, `"${tipo.nome}" não entra numa lista de itens`);
    textoCurto(campo.rotulo, `${caminho}.rotulo`, LIMITES.rotulo, true);
    textoCurto(campo.descricao, `${caminho}.descricao`, LIMITES.descricao);
    textoCurto(campo.ajuda, `${caminho}.ajuda`, LIMITES.ajuda);
    textoCurto(campo.unidade, `${caminho}.unidade`, 12);
    textoCurto(campo.mascara, `${caminho}.mascara`, 40);
    traducoes(campo.traducoes, `${caminho}.traducoes`);
    for (const k of ['obrigatorio', 'visivel', 'somente_leitura', 'filtro', 'ordenavel', 'pesquisa', 'relatorio', 'exporta', 'multiplo', 'so_nome', 'aposentado']) logico(campo[k], `${caminho}.${k}`);
    if (campo.largura !== undefined && !(Number.isInteger(campo.largura) && campo.largura >= 2 && campo.largura <= 12)) barra('formato', `${caminho}.largura`, 'a largura vai de 2 a 12');
    if (campo.casas !== undefined && !(Number.isInteger(campo.casas) && campo.casas >= 0 && campo.casas <= 8 && tipo.base === 'numero')) barra('formato', `${caminho}.casas`, 'casas decimais de 0 a 8, só em número');
    if (campo.max_caracteres !== undefined && !(Number.isInteger(campo.max_caracteres) && campo.max_caracteres >= 1 && campo.max_caracteres <= LIMITES.textoLongo)) barra('formato', `${caminho}.max_caracteres`, 'limite de letras inválido');
    if (campo.limite !== undefined && !(Number.isInteger(campo.limite) && campo.limite >= 1 && campo.limite <= LIMITES.arquivosPorCampo)) barra('formato', `${caminho}.limite`, `até ${LIMITES.arquivosPorCampo} arquivos`);
    if (campo.grandeza !== undefined || campo.unidade !== undefined) {
      const g = grandezaDoCampo(campo);
      try { lerGrandeza(g, typeof g === 'string' ? unidadeDoCampo(campo) ?? undefined : undefined); } catch { barra('medida_invalida', `${caminho}.unidade`, `a medida deve ser uma destas: ${Object.keys(GRANDEZAS).join(', ')}, com uma unidade de até 16 letras`); }
    }
    if (campo.grupo_acesso !== undefined && !grupos.has(campo.grupo_acesso)) falta('grupo_desconhecido', `${caminho}.grupo_acesso`, 'o grupo de acesso não existe');
    if (naLinha && campo.grupo_acesso !== undefined) falta('grupo_na_linha', `${caminho}.grupo_acesso`, 'o grupo de acesso vale para a lista de itens inteira');

    // Mínimo e máximo: lidos como o próprio campo os leria.
    for (const k of ['minimo', 'maximo']) {
      if (campo[k] === undefined) continue;
      const lido = ['numero', 'data'].includes(tipo.base) ? (tipo.automatico ? null : lerValor({ tipo: campo.tipo, casas: campo.casas, minimo: tipo.base === 'numero' ? '-99999999999999' : undefined }, campo[k])) : null;
      if (!lido?.ok) falta('limite_invalido', `${caminho}.${k}`, 'mínimo e máximo valem para número e data');
    }

    // Opções
    if (['opcao', 'opcoes'].includes(tipo.base)) {
      const opcoes = campo.opcoes;
      if (!Array.isArray(opcoes) || !opcoes.length) falta('sem_opcoes', `${caminho}.opcoes`, 'a lista precisa de opções');
      else if (opcoes.length > LIMITES.opcoes) barra('limite', `${caminho}.opcoes`, `aceita até ${LIMITES.opcoes} opções`);
      else {
        const ids = new Set();
        opcoes.forEach((o, i) => {
          const c = `${caminho}.opcoes[${i}]`;
          if (!ehObjeto(o) || !idValido(o.id)) { barra('id_invalido', c, 'opção com id inválido'); return; }
          soChaves(o, CHAVES_DA_OPCAO, c);
          textoCurto(o.rotulo, `${c}.rotulo`, LIMITES.rotulo, true);
          traducoes(o.traducoes, `${c}.traducoes`);
          logico(o.inativa, `${c}.inativa`);
          if (o.cor !== undefined && !CORES.includes(o.cor)) barra('formato', `${c}.cor`, 'a cor não é da lista');
          if (ids.has(o.id)) barra('id_repetido', c, `a opção ${o.id} está repetida`);
          ids.add(o.id);
        });
      }
    } else if (campo.opcoes !== undefined) falta('opcoes_fora', `${caminho}.opcoes`, 'só lista tem opções');

    // Vínculo
    if (tipo.id === 'vinculo') {
      const alvo = String(campo.alvo ?? '');
      if (!alvo) falta('sem_alvo', `${caminho}.alvo`, 'escolha o cadastro relacionado');
      else if (alvo.startsWith('modulo:')) {
        const id = alvo.slice(7);
        const outro = contexto.modulos?.get(id);
        if (id !== contexto.proprioId && !outro) falta('alvo_desconhecido', `${caminho}.alvo`, 'o módulo relacionado não existe');
        else if (outro && !outro.publicado && id !== contexto.proprioId) falta('alvo_nao_publicado', `${caminho}.alvo`, `o módulo "${outro.nome}" ainda não foi publicado`);
      } else {
        const nativo = doCatalogo(catalogo.alvos, alvo);
        if (!nativo) falta('alvo_desconhecido', `${caminho}.alvo`, 'o cadastro relacionado não existe');
        else if (nativo.estado === 'preparado') falta('alvo_preparado', `${caminho}.alvo`, `"${nativo.nome}" ainda não pode ser relacionado`);
      }
    } else if (campo.alvo !== undefined) falta('alvo_fora', `${caminho}.alvo`, 'só cadastro relacionado tem destino');

    // Valor padrão: precisa passar na própria conferência do campo.
    if (campo.padrao !== undefined && campo.padrao !== null) {
      const especial = ['hoje', 'agora', 'usuario_atual'].includes(campo.padrao);
      const serve = (campo.padrao === 'hoje' && tipo.base === 'data') || (campo.padrao === 'agora' && ['data_hora', 'hora'].includes(tipo.base)) || (campo.padrao === 'usuario_atual' && tipo.id === 'vinculo' && campo.alvo === 'usuario');
      if (tipo.automatico || (especial && !serve) || (!especial && !lerValor(campo, campo.padrao).ok)) falta('padrao_invalido', `${caminho}.padrao`, 'o valor padrão não serve para este campo');
    }
    if (!naLinha && tipo.id === 'subtabela') {
      if (!Array.isArray(campo.campos) || !campo.campos.length) falta('sem_campos', `${caminho}.campos`, 'a lista de itens precisa de campos');
      else {
        if (campo.campos.length > LIMITES.camposNaLinha) barra('limite', `${caminho}.campos`, `aceita até ${LIMITES.camposNaLinha} campos por item`);
        const ids = new Set();
        campo.campos.forEach((f, i) => {
          const c = `${caminho}.campos[${i}]`;
          if (!ehObjeto(f) || !idValido(f.id)) { barra('id_invalido', c, 'campo com id inválido'); return; }
          if (ids.has(f.id)) barra('id_repetido', c, `o campo ${f.id} está repetido`);
          ids.add(f.id);
          conferirCampo(f, c, true);
        });
        // As contas do item só enxergam o próprio item.
        const doItem = campo.campos.filter((f) => ehObjeto(f) && f.aposentado !== true);
        const motorDoItem = motorDe(doItem);
        doItem.forEach((f, i) => {
          for (const k of ['visivel_se', 'obrigatorio_se']) if (f[k] !== undefined) doMotor(motorDoItem.conferirCondicao(f[k]), `${caminho}.campos[${i}].${k}`);
          if (f.tipo === 'formula') daConta(motorDoItem.conferirFormula(f.formula), f, `${caminho}.campos[${i}].formula`);
        });
        const circulo = ordenarDependencias(dependenciasDosCampos(doItem)).ciclo;
        if (circulo) falta('formula_em_circulo', `${caminho}.campos`, `as contas ou regras dependem uma da outra: ${circulo.join(' → ')}`);
      }
    } else if (campo.campos !== undefined) falta('campos_fora', `${caminho}.campos`, 'só lista de itens tem campos dentro');
    if (tipo.id !== 'formula' && campo.formula !== undefined) falta('formula_fora', `${caminho}.formula`, 'só campo calculado tem fórmula');
    if (tipo.id !== 'totalizador' && campo.total !== undefined) falta('total_fora', `${caminho}.total`, 'só total dos itens tem soma');
  };
  /** @param {{ ok: boolean, erros: Array<{ codigo: string, mensagem: string, caminho?: string }> }} r @param {string} caminho */
  const doMotor = (r, caminho) => {
    if (r.ok) return;
    for (const e of r.erros) falta(e.codigo, e.caminho ? `${caminho}.${e.caminho}` : caminho, e.mensagem);
    if (!r.erros.length) falta('regra_invalida', caminho, 'a regra não é válida');
  };

  /** A conta vira o número do campo: tem de dar número, na medida que ele declara. @param {any} r @param {Record<string, any>} campo @param {string} caminho */
  const daConta = (r, campo, caminho) => {
    doMotor(r, caminho);
    if (!r.ok) return;
    if (!['inteiro', 'decimal'].includes(r.tipo)) falta('conta_sem_numero', caminho, `a conta de "${campo.rotulo}" não dá um número`);
    else if (unidadeTrocada(campo, r)) falta('unidade_trocada', caminho, `a conta de "${campo.rotulo}" sai em ${unidadeEscrita(unidadeCanonica(r.grandeza))}, e o campo está em ${unidadeDoCampo(campo)}; use a mesma unidade`);
  };

  const ids = new Set();
  def.campos.forEach((campo, i) => {
    const caminho = `campos[${i}]`;
    if (!ehObjeto(campo) || !idValido(campo.id)) { barra('id_invalido', caminho, 'campo com id inválido'); return; }
    if (ids.has(campo.id)) barra('id_repetido', caminho, `o campo ${campo.id} está repetido`);
    ids.add(campo.id);
    conferirCampo(campo, caminho, false);
    if (campo.substitui !== undefined && campoDe(def, campo.substitui)?.aposentado !== true) falta('substitui_invalido', `${caminho}.substitui`, 'só se substitui um campo aposentado');
  });
  // Campo torto não entra em conta nenhuma: primeiro ele, depois as regras.
  if (problemas.some((p) => p.impede === 'rascunho' && p.caminho.startsWith('campos['))) return fim();
  if (vivos.filter((c) => c.tipo === 'numero_automatico').length > 1) falta('repetido', 'campos', 'só um número automático por módulo');
  if (vivos.filter(campoIndexado).length > LIMITES.indexados) falta('limite', 'campos', `no máximo ${LIMITES.indexados} campos com filtro, ordenação ou vínculo`);

  const existe = (/** @type {unknown} */ id) => vivos.some((c) => c.id === id);
  const motor = motorDe(vivos);
  def.campos.forEach((campo, i) => {
    if (!ehObjeto(campo) || campo.aposentado === true) return;
    const caminho = `campos[${i}]`;
    for (const k of ['visivel_se', 'obrigatorio_se']) {
      if (campo[k] === undefined) continue;
      const r = motor.conferirCondicao(campo[k]);
      doMotor(r, `${caminho}.${k}`);
      if (r.dependencias.includes(campo.id)) falta('regra_sobre_si', `${caminho}.${k}`, 'a regra do campo não pode depender dele mesmo');
    }
    if (campo.tipo === 'formula') daConta(motor.conferirFormula(campo.formula), campo, `${caminho}.formula`);
    if (campo.tipo === 'totalizador') {
      if (!ehObjeto(campo.total)) falta('total_invalido', `${caminho}.total`, 'escolha a lista de itens e o que somar');
      else {
        soChaves(campo.total, ['itens', 'campo', 'operacao'], `${caminho}.total`);
        if (campoDe(def, campo.total.itens)?.tipo !== 'subtabela') falta('total_invalido', `${caminho}.total`, 'o total sai de uma lista de itens');
        else daConta(motor.conferirFormula(arvoreDoTotal(campo.total)), campo, `${caminho}.total`);
      }
    }
    if (campo.copiado_de !== undefined) {
      const origem = ehObjeto(campo.copiado_de) ? campoDe(def, campo.copiado_de.vinculo) : undefined;
      const dado = doCatalogo(doCatalogo(catalogo.alvos, origem?.alvo)?.dados, campo.copiado_de?.dado);
      if (origem?.tipo !== 'vinculo' || origem.multiplo === true || !dado || tipoDe(campo.tipo)?.base !== dado.base) falta('copia_invalida', `${caminho}.copiado_de`, 'só se copia um dado existente do cadastro escolhido');
      else soChaves(campo.copiado_de, ['vinculo', 'dado'], `${caminho}.copiado_de`);
    }
    if (campo.restrito_por !== undefined) {
      const origem = ehObjeto(campo.restrito_por) ? campoDe(def, campo.restrito_por.vinculo) : undefined;
      const lista = doCatalogo(doCatalogo(catalogo.alvos, origem?.alvo)?.listas, campo.restrito_por?.lista);
      if (origem?.tipo !== 'vinculo' || !lista || campo.tipo !== 'vinculo' || campo.alvo !== lista.alvo) falta('restricao_invalida', `${caminho}.restrito_por`, 'a lista não depende do cadastro escolhido');
      else soChaves(campo.restrito_por, ['vinculo', 'lista'], `${caminho}.restrito_por`);
    }
  });

  // Contas em círculo, e valor protegido escapando por conta, cópia ou regra de campo aberto a todos.
  const deps = dependenciasDosCampos(vivos);
  const circulo = ordenarDependencias(deps).ciclo;
  if (circulo) falta('formula_em_circulo', 'campos', `as contas ou regras dependem uma da outra: ${circulo.join(' → ')}`);
  for (const c of vivos) {
    const citados = [...(deps[c.id] ?? []), ...(c.obrigatorio_se === undefined ? [] : motor.conferirCondicao(c.obrigatorio_se).dependencias)];
    for (const d of new Set(citados)) {
      const outro = campoDe(def, d);
      if (outro?.grupo_acesso && outro.grupo_acesso !== c.grupo_acesso) falta('conta_expoe_campo', `campos.${c.id}`, `"${c.rotulo}" depende de "${outro.rotulo}", que é de acesso restrito; ponha os dois no mesmo grupo`);
    }
  }

  // Título do registro
  if (def.titulo !== undefined) {
    if (!Array.isArray(def.titulo) || def.titulo.length > 4) barra('formato', 'titulo', 'o título usa até 4 campos');
    else for (const id of def.titulo) {
      if (!existe(id)) falta('campo_desconhecido', 'titulo', `o título usa um campo que não existe: ${id}`);
      else if (campoDe(def, id)?.grupo_acesso) falta('titulo_expoe_campo', 'titulo', 'o título não pode usar campo de acesso restrito');
    }
  }

  // Telas
  if (def.telas !== undefined) {
    if (!ehObjeto(def.telas)) barra('formato', 'telas', 'deve ser um objeto');
    else {
      soChaves(def.telas, ['formulario', 'listagem'], 'telas');
      const { formulario, listagem } = def.telas;
      if (formulario !== undefined) {
        if (!ehObjeto(formulario) || !Array.isArray(formulario.secoes) || formulario.secoes.length > 12) barra('formato', 'telas.formulario', 'o formulário tem até 12 seções');
        else {
          soChaves(formulario, ['secoes'], 'telas.formulario');
          const postos = new Set();
          formulario.secoes.forEach((s, i) => {
            const caminho = `telas.formulario.secoes[${i}]`;
            if (!ehObjeto(s) || !idValido(s.id) || !Array.isArray(s.grupos)) { barra('formato', caminho, 'seção inválida'); return; }
            soChaves(s, ['id', 'rotulo', 'traducoes', 'grupos'], caminho);
            textoCurto(s.rotulo, `${caminho}.rotulo`, LIMITES.rotulo, formulario.secoes.length > 1);
            traducoes(s.traducoes, `${caminho}.traducoes`);
            for (const g of s.grupos) {
              if (!Array.isArray(g)) { barra('formato', `${caminho}.grupos`, 'grupo inválido'); continue; }
              for (const id of g) {
                if (!existe(id)) falta('campo_desconhecido', `${caminho}.grupos`, `a seção usa um campo que não existe: ${id}`);
                if (postos.has(id)) falta('repetido', `${caminho}.grupos`, `o campo ${id} aparece duas vezes`);
                postos.add(id);
              }
            }
          });
        }
      }
      if (listagem !== undefined) {
        if (!ehObjeto(listagem)) barra('formato', 'telas.listagem', 'deve ser um objeto');
        else {
          soChaves(listagem, ['colunas', 'ordem', 'filtros_rapidos', 'agrupar', 'totais', 'modo'], 'telas.listagem');
          for (const [k, lista] of [['colunas', listagem.colunas], ['filtros_rapidos', listagem.filtros_rapidos], ['totais', listagem.totais]]) {
            if (lista === undefined) continue;
            if (!Array.isArray(lista)) { barra('formato', `telas.listagem.${k}`, 'deve ser uma lista'); continue; }
            for (const item of lista) {
              const id = k === 'colunas' ? item?.campo : item;
              if (k === 'colunas') { if (ehObjeto(item)) soChaves(item, ['campo', 'largura', 'visivel'], 'telas.listagem.colunas'); else { barra('formato', 'telas.listagem.colunas', 'coluna inválida'); continue; } }
              if (!existe(id)) falta('campo_desconhecido', `telas.listagem.${k}`, `a lista usa um campo que não existe: ${id}`);
              else if (k === 'filtros_rapidos' && !campoIndexado(campoDe(def, id))) falta('sem_indice', `telas.listagem.${k}`, `marque "${campoDe(def, id).rotulo}" como filtro para usá-lo aqui`);
              else if (k === 'totais' && !(tipoDe(campoDe(def, id)?.tipo)?.base === 'numero' && campoIndexado(campoDe(def, id)))) falta('sem_indice', `telas.listagem.${k}`, 'o total precisa de um número marcado como filtro ou ordenação');
            }
          }
          if (listagem.ordem !== undefined) {
            const o = listagem.ordem;
            if (!ehObjeto(o) || !['asc', 'desc'].includes(o.direcao)) barra('formato', 'telas.listagem.ordem', 'ordem inválida');
            else if (!['numero', 'criado_em', 'atualizado_em'].includes(o.campo) && !campoIndexado(campoDe(def, o.campo) ?? {})) falta('sem_indice', 'telas.listagem.ordem', 'a ordem precisa de um campo marcado como ordenação');
          }
          if (listagem.agrupar !== undefined && listagem.agrupar !== null && !existe(listagem.agrupar)) falta('campo_desconhecido', 'telas.listagem.agrupar', 'o agrupamento usa um campo que não existe');
          if (listagem.modo !== undefined && !['tabela', 'cartoes'].includes(listagem.modo)) barra('formato', 'telas.listagem.modo', 'o modo é tabela ou cartões');
        }
      }
    }
  }

  // Fluxo de confirmação e aprovação
  if (def.fluxo !== undefined) {
    if (!ehObjeto(def.fluxo)) barra('formato', 'fluxo', 'deve ser um objeto');
    else {
      soChaves(def.fluxo, ['confirmacao', 'aprovacao'], 'fluxo');
      logico(def.fluxo.confirmacao, 'fluxo.confirmacao');
      const a = def.fluxo.aprovacao;
      if (a !== undefined) {
        if (!ehObjeto(a)) barra('formato', 'fluxo.aprovacao', 'deve ser um objeto');
        else {
          soChaves(a, ['sempre', 'quando'], 'fluxo.aprovacao');
          logico(a.sempre, 'fluxo.aprovacao.sempre');
          if (a.quando !== undefined) doMotor(motor.conferirCondicao(a.quando), 'fluxo.aprovacao.quando');
          if (def.fluxo.confirmacao !== true) falta('aprovacao_sem_confirmacao', 'fluxo.aprovacao', 'a aprovação acontece na confirmação; ligue a confirmação');
        }
      }
    }
  }

  // Regras do registro
  if (def.regras !== undefined) {
    if (!Array.isArray(def.regras) || def.regras.length > LIMITES.regras) barra('formato', 'regras', `até ${LIMITES.regras} regras`);
    else def.regras.forEach((r, i) => {
      const caminho = `regras[${i}]`;
      if (!ehObjeto(r) || !idValido(r.id)) { barra('id_invalido', caminho, 'regra com id inválido'); return; }
      soChaves(r, ['id', 'quando', 'entao', 'mensagem', 'campo'], caminho);
      if (!['recusar', 'avisar'].includes(r.entao)) barra('formato', `${caminho}.entao`, 'a regra recusa ou avisa');
      textoCurto(r.mensagem, `${caminho}.mensagem`, LIMITES.ajuda, true);
      doMotor(motor.conferirCondicao(r.quando), `${caminho}.quando`);
      if (r.campo !== undefined && !existe(r.campo)) falta('campo_desconhecido', `${caminho}.campo`, 'a regra aponta para um campo que não existe');
    });
  }

  // Integrações
  if (def.integracoes !== undefined) {
    if (!Array.isArray(def.integracoes) || def.integracoes.length > LIMITES.integracoes) barra('formato', 'integracoes', `até ${LIMITES.integracoes} integrações`);
    else {
      const vistas = new Set();
      if (def.integracoes.length && def.fluxo?.confirmacao !== true) falta('integracao_sem_confirmacao', 'integracoes', 'a integração acontece na confirmação; ligue a confirmação');
      def.integracoes.forEach((x, i) => {
        const caminho = `integracoes[${i}]`;
        if (!ehObjeto(x) || !idValido(x.id)) { barra('id_invalido', caminho, 'integração com id inválido'); return; }
        soChaves(x, ['id', 'tipo', 'ativa', 'quando', 'liga'], caminho);
        logico(x.ativa, `${caminho}.ativa`);
        if (vistas.has(x.id)) barra('id_repetido', caminho, `a integração ${x.id} está repetida`);
        vistas.add(x.id);
        const decl = doCatalogo(catalogo.integracoes, x.tipo);
        if (!decl) { falta('integracao_desconhecida', `${caminho}.tipo`, 'a integração não existe'); return; }
        if (x.quando !== undefined) doMotor(motor.conferirCondicao(x.quando), `${caminho}.quando`);
        if (!ehObjeto(x.liga)) { falta('falta', `${caminho}.liga`, 'ligue as informações da integração aos campos'); return; }
        soChaves(x.liga, Object.keys(decl.parametros), `${caminho}.liga`);
        for (const [nome, p] of Object.entries(decl.parametros)) {
          const l = x.liga[nome];
          if (l === undefined) { if (p.obrigatorio) falta('falta', `${caminho}.liga.${nome}`, `falta ligar "${p.nome}"`); continue; }
          if (!ehObjeto(l)) { barra('formato', `${caminho}.liga.${nome}`, 'ligação inválida'); continue; }
          soChaves(l, ['campo', 'fixo'], `${caminho}.liga.${nome}`);
          if (l.fixo !== undefined) { if (p.base !== 'texto' || typeof l.fixo !== 'string' || [...l.fixo].length > LIMITES.descricao) falta('ligacao_invalida', `${caminho}.liga.${nome}`, 'só texto pode ser fixo'); continue; }
          const c = campoDe(def, l.campo);
          const base = tipoDe(c?.tipo)?.base;
          const serve = p.base === 'texto' ? ['texto', 'texto_longo', 'opcao'].includes(String(base)) : base === p.base;
          if (!c || c.aposentado === true || !serve || (p.alvo && c.alvo !== p.alvo)) falta('ligacao_invalida', `${caminho}.liga.${nome}`, `"${p.nome}" precisa de um campo do tipo certo`);
        }
      });
    }
  }

  // Uso sem internet
  if (def.offline !== undefined) conferirOffline(def.offline, { barra, soChaves, logico });
  return fim();
};

export const PERIODOS_OFFLINE = Object.freeze([7, 30, 90]);
export const RECORTES_OFFLINE = Object.freeze(['todos', 'empresa', 'usuario', 'selecao']);
export const PERMISSOES_OFFLINE = Object.freeze(['consultar', 'criar', 'editar', 'excluir', 'confirmar', 'anexos', 'gps', 'mapa', 'pesquisar', 'historico']);

/**
 * @param {unknown} offline
 * @param {{ barra: (c: string, k: string, m: string) => void, soChaves: (o: Record<string, any>, a: readonly string[], c: string) => void, logico: (v: any, c: string) => void }} f
 */
export const conferirOffline = (offline, { barra, soChaves, logico }) => {
  if (!ehObjeto(offline)) { barra('formato', 'offline', 'deve ser um objeto'); return; }
  soChaves(offline, [...PERMISSOES_OFFLINE, 'dados', 'sincronizar', 'arquivos_so_wifi'], 'offline');
  for (const k of [...PERMISSOES_OFFLINE, 'arquivos_so_wifi']) logico(offline[k], `offline.${k}`);
  if (offline.sincronizar !== undefined && !['automatica', 'manual'].includes(offline.sincronizar)) barra('formato', 'offline.sincronizar', 'a sincronização é automática ou manual');
  if (offline.dados !== undefined) {
    if (!ehObjeto(offline.dados)) { barra('formato', 'offline.dados', 'deve ser um objeto'); return; }
    soChaves(offline.dados, ['recorte', 'dias'], 'offline.dados');
    if (offline.dados.recorte !== undefined && !RECORTES_OFFLINE.includes(offline.dados.recorte)) barra('formato', 'offline.dados.recorte', 'recorte desconhecido');
    if (offline.dados.dias !== undefined && offline.dados.dias !== null && !(Number.isInteger(offline.dados.dias) && offline.dados.dias >= 1 && offline.dados.dias <= 3650)) barra('formato', 'offline.dados.dias', 'período inválido');
  }
};

/**
 * O que vale sem internet, com os padrões: consultar, criar e pesquisar; confirmar e excluir nascem desligados.
 * @param {Definicao} def
 * @returns {Record<'consultar'|'criar'|'editar'|'excluir'|'confirmar'|'anexos'|'gps'|'mapa'|'pesquisar'|'historico', boolean> & { dados: { recorte: string, dias: number|null }, sincronizar: string, arquivos_so_wifi: boolean }}
 */
export const politicaOffline = (def) => {
  const o = ehObjeto(def?.offline) ? def.offline : {};
  const padrao = { consultar: true, criar: true, editar: true, excluir: false, confirmar: false, anexos: true, gps: true, mapa: false, pesquisar: true, historico: false };
  return /** @type {any} */ ({
    ...Object.fromEntries(Object.entries(padrao).map(([k, v]) => [k, typeof o[k] === 'boolean' ? o[k] : v])),
    dados: { recorte: o.dados?.recorte ?? 'empresa', dias: o.dados?.dias === undefined ? 90 : o.dados.dias },
    sincronizar: o.sincronizar ?? 'automatica',
    arquivos_so_wifi: o.arquivos_so_wifi === true,
  });
};

/** Ações que fazem sentido neste módulo (sem confirmação não há aprovar nem cancelar). @param {Definicao} def */
export const acoesDoModulo = (def) => ACOES_DO_MODULO.filter((a) => def?.fluxo?.confirmacao === true || !['confirmar', 'cancelar', 'aprovar'].includes(a));

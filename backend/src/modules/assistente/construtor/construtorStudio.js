/**
 * MAK IA — o módulo, o aplicativo (D-PROD-762) e os campos novos num cadastro que já existe (D-PROD-780) na conversa. A
 * peça é do Studio, pura; aqui entra o que é do MAIKE: o catálogo do hospedeiro, as telas que a pessoa abre, o que já foi
 * criado, e o jeito de escrever de cada lado.
 *
 * O que sai daqui é sempre RASCUNHO: criar grava o documento conferido, mudar grava a lista de alterações, pelas mesmas
 * rotas da tela. Ligar para teste é outro cartão; liberar para todos é só na tela.
 *
 * A IA erra pouco no pedido e muito no formato: opção como texto solto, número no lugar de texto, campo sem a caixa em
 * volta. `normalizar` acerta só isso, o que não deixa dúvida; o resto volta como problema, com o motivo.
 */

import { TELAS, telaPermite } from '../../../shared/auth/autorizacaoTela.js';
import {
  CATEGORIAS, CONSTRUTOR_DO_APLICATIVO, CONSTRUTOR_DO_MODULO, TIPOS_DA_EXTENSAO, TIPO_EXTENSAO, cadastrosExtensiveis, camposVivos, compararExtensoes, compararVersoes, ehObjeto, extensaoVazia, iguais, novoIdDe, semAcento, tipoDe, unidadeDoCampo,
} from '../../../../../compartilhado/makStudio/index.js';
import { CATALOGO_DO_MAIKE } from '../../../../../compartilhado/makStudio/hospedeiro/maike.js';
import { condicaoEmPalavras } from '../../../../../compartilhado/plataforma/palavras.js';
import { efeitoDeVerdade } from '../../../plataforma/porta/efeitosDoStudio.js';
import { contaEmPalavras } from './contaEmPalavras.js';
import { ligarConstrutor, mudancasDoResumo } from './contratoConstrutor.js';

/** @typedef {import('./contratoConstrutor.js').Linha} Linha */
const LISTAR = 'studio.definicao.listar';
const ABRIR = 'studio.definicao.abrir';

/** O que a peça do Studio precisa saber desta pessoa. @param {import('./contratoConstrutor.js').ContextoDoConstrutor} ctx */
const contexto = async ({ autorizacao, id, ler }) => {
  const todas = (await ler?.(LISTAR))?.definicoes ?? [];
  const existem = todas.filter((/** @type {any} */ d) => d.situacao !== 'arquivado');
  return {
    extensoes: todas.filter((/** @type {any} */ d) => d.tipo === TIPO_EXTENSAO),
    catalogo: CATALOGO_DO_MAIKE,
    hoje: new Date().toISOString().slice(0, 10),
    proprioId: id ?? undefined,
    existem,
    modulos: new Map(existem.filter((/** @type {any} */ d) => d.tipo === 'modulo').map((/** @type {any} */ d) => [d.id, { nome: d.nome, publicado: d.situacao === 'publicado' }])),
    podeAbrir: (/** @type {string | null} */ tela) => tela !== null && Object.hasOwn(TELAS, tela) && telaPermite(autorizacao, TELAS[/** @type {keyof typeof TELAS} */ (tela)], 'visualizar'),
  };
};

// ─── o jeito de escrever da IA ───────────────────────────────────────────────

/** Número escrito como número numa conta ou condição: a definição guarda texto. @param {any} v @returns {any} */
export const numerosComoTexto = (v) => (Array.isArray(v) ? v.map(numerosComoTexto)
  : ehObjeto(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'valor' && !ehObjeto(x) ? (Array.isArray(x) ? x.map(comoTexto) : comoTexto(x)) : numerosComoTexto(x)])) : v);
const comoTexto = (/** @type {any} */ v) => (typeof v === 'number' && Number.isFinite(v) ? String(v) : v);
/** @param {any} opcoes */
const acertarOpcoes = (opcoes) => {
  if (!Array.isArray(opcoes)) return opcoes;
  /** @type {string[]} */
  const usados = opcoes.map((o) => o?.id).filter((id) => typeof id === 'string');
  return opcoes.map((bruta) => {
    const o = typeof bruta === 'string' ? { rotulo: bruta } : bruta;
    if (!ehObjeto(o) || o.id !== undefined || typeof o.rotulo !== 'string') return o;
    const id = novoIdDe(o.rotulo, usados, 'o');
    usados.push(id);
    return { ...o, id };
  });
};
/** @param {any} campo @returns {any} */
const acertarCampo = (campo) => {
  if (!ehObjeto(campo)) return campo;
  const { nome, ...c } = campo;
  if (c.rotulo === undefined && nome !== undefined) c.rotulo = nome;
  if (c.opcoes !== undefined) c.opcoes = acertarOpcoes(c.opcoes);
  for (const k of ['minimo', 'maximo', 'padrao']) if (c[k] !== undefined) c[k] = comoTexto(c[k]);
  for (const k of ['visivel_se', 'obrigatorio_se', 'formula']) if (c[k] !== undefined) c[k] = numerosComoTexto(c[k]);
  if (Array.isArray(c.campos)) {
    /** @type {string[]} */
    const usados = c.campos.map((/** @type {any} */ f) => f?.id).filter((/** @type {any} */ id) => typeof id === 'string');
    c.campos = c.campos.map(acertarCampo).map((/** @type {any} */ f) => {
      if (!ehObjeto(f) || f.id !== undefined) return f;
      const id = novoIdDe(String(f.rotulo ?? 'campo'), usados);
      usados.push(id);
      return { ...f, id };
    });
  }
  return c;
};
const EXTENSIVEIS = cadastrosExtensiveis(CATALOGO_DO_MAIKE);
const semPlural = (/** @type {any} */ v) => semAcento(String(v ?? '')).replace(/s\b/g, '').trim();
/** "Produtos", "máquinas", "depósito": o código do cadastro, quando não deixa dúvida. @param {any} v */
const cadastroCitado = (v) => EXTENSIVEIS.find((c) => c.id === v || semPlural(c.nome) === semPlural(v) || semPlural(c.nome).split(/, | ou /).includes(semPlural(v)))?.id ?? v;
/** Cada alteração leva os dados numa caixa (`campo`, `dados`, `item`); a IA às vezes os escreve soltos ao lado do `op`. */
const CAIXA = Object.freeze({ definir_dados: 'dados', adicionar_campo: 'campo', definir_regra: 'item', definir_integracao: 'item', definir_grupo: 'item', definir_item: 'item', definir_acao_rapida: 'item', definir_fluxo: 'fluxo', definir_offline: 'offline', definir_telas: 'telas' });
const FORA_DA_CAIXA = new Set(['op', 'antes_de', 'secao']);
/** @param {any[]} alteracoes */
const normalizar = (alteracoes) => alteracoes.map((bruta) => {
  if (!ehObjeto(bruta)) return bruta;
  /** @type {Record<string, any>} */
  let a = bruta.op === 'definir_nome' ? { op: 'definir_dados', dados: { nome: bruta.nome } } : { ...bruta };
  const caixa = Object.hasOwn(CAIXA, String(a.op)) ? CAIXA[/** @type {keyof typeof CAIXA} */ (a.op)] : null;
  if (caixa && a[caixa] === undefined) {
    const soltos = Object.entries(a).filter(([k]) => !FORA_DA_CAIXA.has(k));
    a = { ...Object.fromEntries(Object.entries(a).filter(([k]) => FORA_DA_CAIXA.has(k))), ...(soltos.length ? { [caixa]: Object.fromEntries(soltos) } : {}) };
  }
  if (a.op === 'adicionar_campo') a.campo = acertarCampo(a.campo);
  if (a.op === 'alterar_campo') a.dados = acertarCampo(a.dados);
  if (a.op === 'substituir_campo') a.por = acertarCampo(a.por);
  if ((a.op === 'definir_regra' || a.op === 'definir_integracao') && ehObjeto(a.item)) a.item = { ...a.item, ...(a.item.quando === undefined ? {} : { quando: numerosComoTexto(a.item.quando) }) };
  if (a.op === 'definir_fluxo') a.fluxo = numerosComoTexto(a.fluxo);
  if (a.op === 'adicionar_opcao' && typeof a.opcao === 'string') a.opcao = { rotulo: a.opcao };
  if (a.op === 'definir_cadastro') a.cadastro = cadastroCitado(a.cadastro ?? a.alvo);
  return a;
});

// ─── o cartão, em palavras ───────────────────────────────────────────────────

const PADRAO = Object.freeze({ hoje: 'hoje', agora: 'agora', usuario_atual: 'quem está lançando' });
/** A condição com o nome das opções, e não o id delas. @param {any} condicao @param {any[]} campos */
const quando = (condicao, campos) => {
  const vistos = campos.flatMap((c) => [c, ...(Array.isArray(c?.campos) ? c.campos : [])]);
  const opcoes = new Map(vistos.flatMap((c) => (c?.opcoes ?? []).map((/** @type {any} */ o) => [o.id, o.rotulo])));
  const frase = condicaoEmPalavras(condicao, /** @type {any} */ (vistos.map((c) => ({ id: c.id, nome: c.rotulo, tipo: c.tipo }))));
  return frase.replace(/\b[a-z][a-z0-9_]+\b/g, (p) => opcoes.get(p) ?? p);
};
const TOTAIS = Object.freeze({ soma: 'soma de', media: 'média de', minimo: 'o menor', maximo: 'o maior' });
/** @param {any} total @param {any[]} campos */
const totalEmPalavras = (total, campos) => {
  const itens = campos.find((c) => c?.id === total.itens);
  const de = itens?.campos?.find((/** @type {any} */ c) => c.id === total.campo)?.rotulo;
  return `${de ? `${/** @type {any} */ (TOTAIS)[total.operacao] ?? total.operacao} ${de}` : 'quantos itens'} em ${itens?.rotulo ?? 'itens'}`;
};
/** O campo inteiro numa linha: tipo, o que aceita e quando aparece. @param {any} c @param {any[]} campos @returns {string} */
const campoEmPalavras = (c, campos) => {
  const opcoes = (c.opcoes ?? []).filter((/** @type {any} */ o) => o?.inativa !== true).map((/** @type {any} */ o) => o?.rotulo).join(', ');
  const alvo = c.tipo === 'vinculo' ? /** @type {any} */ (CATALOGO_DO_MAIKE.alvos)[c.alvo]?.nome ?? 'outro módulo do MAK Studio' : '';
  const padrao = c.padrao === undefined || c.padrao === null ? '' : /** @type {any} */ (PADRAO)[c.padrao] ?? (c.opcoes ?? []).find((/** @type {any} */ o) => o.id === c.padrao)?.rotulo ?? (typeof c.padrao === 'boolean' ? (c.padrao ? 'sim' : 'não') : typeof c.padrao === 'object' ? 'preenchido' : String(c.padrao));
  const unidade = unidadeDoCampo(c);
  return [
    alvo ? `escolhido em ${alvo}${c.multiplo ? ', um ou mais' : ''}` : tipoDe(c.tipo)?.nome ?? c.tipo,
    unidade && c.tipo !== 'monetario' ? `em ${unidade}` : '',
    opcoes,
    c.formula ? contaEmPalavras(c.formula, (id) => campos.find((x) => x?.id === id)?.rotulo ?? id, (se) => quando(se, campos)) : '',
    c.total ? totalEmPalavras(c.total, campos) : '',
    Array.isArray(c.campos) ? c.campos.filter((/** @type {any} */ f) => f?.aposentado !== true).map((/** @type {any} */ f) => f.rotulo).join(', ') : '',
    c.obrigatorio ? 'obrigatório' : c.obrigatorio_se ? `obrigatório se ${quando(c.obrigatorio_se, campos)}` : '',
    padrao ? `já vem com: ${padrao}` : '',
    c.minimo !== undefined ? `no mínimo ${c.minimo}` : '', c.maximo !== undefined ? `no máximo ${c.maximo}` : '',
    c.visivel_se ? `aparece se ${quando(c.visivel_se, campos)}` : c.visivel === false ? 'escondido' : '',
    c.somente_leitura ? 'só leitura' : '', c.grupo_acesso ? 'só para quem tem acesso' : '',
  ].filter(Boolean).join('; ');
};
/** A ligação com outro módulo: o que ela faz hoje de verdade, e de que campo sai cada informação. @param {any} x @param {(id: string) => string} nome */
const ligacaoEmPalavras = (x, nome) => {
  const i = /** @type {any} */ (CATALOGO_DO_MAIKE.integracoes)[x.tipo];
  const de = Object.entries(ehObjeto(x.liga) ? x.liga : {}).map(([k, v]) => `${i?.parametros[k]?.nome ?? k}: ${/** @type {any} */ (v)?.campo ? nome(/** @type {any} */ (v).campo) : String(/** @type {any} */ (v)?.valor ?? v)}`).join(', ');
  return `${i?.nome ?? x.tipo}: ${efeitoDeVerdade(x.tipo) ? 'deixa pronto, e só entra lá quando uma pessoa confirmar' : 'só simulado, não lança de verdade'}${de ? ` (${de})` : ''}`;
};

/** O que não é campo. @param {any} d @returns {Linha[]} */
const partesDoModulo = (d) => {
  const vivos = camposVivos(d);
  const nome = (/** @type {string} */ id) => vivos.find((c) => c.id === id)?.rotulo ?? id;
  const aprovacao = d.fluxo?.aprovacao;
  const secoes = d.telas?.formulario?.secoes;
  const colunas = d.telas?.listagem?.colunas;
  const semInternet = CONSTRUTOR_DO_MODULO.resumir(d).find((l) => l.rotulo === 'Sem internet');
  return [
    ...(d.descricao ? [{ rotulo: 'Descrição', valor: String(d.descricao) }] : []),
    ...(d.fluxo?.confirmacao ? [{ rotulo: 'Confirmação', valor: aprovacao ? `com aprovação${aprovacao.quando ? ` quando ${quando(aprovacao.quando, vivos)}` : ''}` : 'sem aprovação' }] : []),
    ...(d.regras ?? []).map((/** @type {any} */ r, /** @type {number} */ i) => ({ rotulo: `Regra ${i + 1}`, valor: `${r.entao === 'recusar' ? 'não deixa gravar' : 'avisa'} quando ${quando(r.quando, vivos)}: ${r.mensagem}` })),
    ...(d.integracoes ?? []).map((/** @type {any} */ x, /** @type {number} */ i) => ({ rotulo: `Ligação ${i + 1}`, valor: ligacaoEmPalavras(x, nome) })),
    ...(Array.isArray(secoes) && secoes.length ? [{ rotulo: 'Partes do formulário', valor: secoes.map((/** @type {any} */ s) => s.rotulo || 'sem nome').join(', ') }] : []),
    ...(Array.isArray(colunas) && colunas.length ? [{ rotulo: 'Colunas da lista', valor: colunas.map((/** @type {any} */ c) => nome(c.campo)).join(', ') }] : []),
    ...(d.titulo?.length ? [{ rotulo: 'Nome de cada lançamento', valor: d.titulo.map(nome).join(' · ') }] : []),
    ...(semInternet ? [semInternet] : []),
  ];
};
/** @param {any} d @returns {Linha[]} */
const resumirModulo = (d) => [
  { rotulo: 'Nome', valor: String(d.nome ?? '') },
  ...camposVivos(d).map((c) => ({ rotulo: String(c.rotulo ?? c.id), valor: campoEmPalavras(c, d.campos) })),
  ...partesDoModulo(d),
];
/** Partes que a comparação cita e o cartão já mostra em linha própria. */
const JA_NO_CARTAO = Object.freeze({ nome: 'Nome', descricao: 'Descrição', titulo: 'Nome de cada lançamento', regras: 'Regra', integracoes: 'Ligação', fluxo: 'Confirmação', offline: 'Sem internet' });

/** Campo por campo, pelo id: trocar o nome de um campo não parece tirar um e pôr outro. @param {any} antes @param {any} depois @returns {Linha[]} */
const mudancasDosCampos = (antes, depois) => {
  const velhos = new Map(camposVivos(antes).map((c) => [c.id, c]));
  const novos = new Set(camposVivos(depois).map((c) => c.id));
  /** @type {Linha[]} */
  const campos = [];
  for (const c of camposVivos(depois)) {
    const a = velhos.get(c.id);
    const agora = campoEmPalavras(c, depois.campos);
    if (!a) { campos.push({ rotulo: c.rotulo, valor: `campo novo: ${agora}` }); continue; }
    const era = campoEmPalavras(a, antes.campos);
    if (a.rotulo !== c.rotulo) campos.push({ rotulo: a.rotulo, valor: `passa a se chamar ${c.rotulo}` });
    if (era !== agora) campos.push({ rotulo: c.rotulo, valor: `${era} → ${agora}` });
    else if (a.rotulo === c.rotulo && !iguais(a, c)) campos.push({ rotulo: c.rotulo, valor: 'muda só na aparência ou no preenchimento' });
  }
  for (const a of velhos.values()) if (!novos.has(a.id)) campos.push({ rotulo: a.rotulo, valor: 'sai do formulário; o que já foi lançado continua guardado' });
  return campos;
};
/** @param {any} antes @param {any} depois @returns {Linha[]} */
const mudancasDoModulo = (antes, depois) => {
  const partes = mudancasDoResumo([{ rotulo: 'Nome', valor: String(antes.nome ?? '') }, ...partesDoModulo(antes)], [{ rotulo: 'Nome', valor: String(depois.nome ?? '') }, ...partesDoModulo(depois)]);
  const mostrou = (/** @type {string} */ codigo) => Object.hasOwn(JA_NO_CARTAO, codigo) && partes.some((l) => l.rotulo.startsWith(/** @type {any} */ (JA_NO_CARTAO)[codigo]));
  // O que não tem linha própria aparece pelo nome: nada muda sem a pessoa ver.
  const resto = compararVersoes(antes, depois).filter((m) => m.campo === null && !mostrou(m.codigo)).map((m) => ({ rotulo: 'Também', valor: m.mensagem }));
  return [...mudancasDosCampos(antes, depois), ...partes, ...resto];
};

// ─── a conferência e o vocabulário ───────────────────────────────────────────

/** Só isto pode esperar: o módulo relacionado existe e ainda não foi ligado. O resto trava já, para o rascunho nascer pronto para o teste. */
const PODE_ESPERAR = new Set(['alvo_nao_publicado', 'modulo_nao_publicado']);
/** @param {any} peca */
export const conferirCom = (peca) => (/** @type {any} */ d, /** @type {any} */ ctx) => {
  /** @type {import('./contratoConstrutor.js').Problema[]} */
  const problemas = peca.conferir(d, ctx).problemas.map((/** @type {any} */ p) => ({ ...p, impede: PODE_ESPERAR.has(p.codigo) ? 'publicacao' : 'rascunho' }));
  const mesmo = ctx.existem.find((/** @type {any} */ x) => x.tipo === d.tipo && x.id !== ctx.proprioId && semAcento(x.nome) === semAcento(d.nome));
  if (mesmo) problemas.push({ codigo: 'nome_repetido', caminho: 'nome', mensagem: `já existe "${mesmo.nome}" (id ${mesmo.id}); para mudar esse, mande o id dele; para criar outro, dê um nome diferente`, impede: 'rascunho' });
  return { problemas };
};

const COMO_ESCREVER = Object.freeze({
  campo: 'tipo e rotulo sempre. Opcionais: obrigatorio, ajuda, unidade ("L", "kg", "ha"), minimo e maximo (texto: "0"), casas, filtro, pesquisa, somente_leitura, padrao.',
  id: 'não mande id em campo novo: ele nasce do rótulo, "c_" mais o rótulo sem acento, com _ no lugar do espaço (Data da aplicação vira c_data_da_aplicacao). É esse id que se cita em título, regra e conta.',
  padrao: 'data: "hoje"; hora ou data e hora: "agora"; cadastro usuario: "usuario_atual"; número como texto; lista: o id da opção.',
  lista: 'lista, lista_multipla, situacao e categoria levam opcoes: [{ "rotulo": "Formiga" }]. O id da opção é "o_" mais o rótulo do mesmo jeito.',
  cadastro: 'tipo "vinculo" com alvo, um dos cadastros abaixo; multiplo: true para escolher vários.',
  itens: 'tipo "subtabela" com campos: [ … ] do mesmo jeito; o total é outro campo, tipo "totalizador", com total: { "itens": "c_produtos", "campo": "c_valor", "operacao": "soma" }.',
  conta: 'tipo "formula" com formula: { "op": "multiplicar", "args": [{ "campo": "c_area" }, { "campo": "c_dose" }] }; op: somar, subtrair, multiplicar, dividir. Constante: { "valor": "10" }.',
  condicao: 'em visivel_se, obrigatorio_se e quando de regra: { "campo": "c_situacao", "op": "igual", "valor": "o_feito" }; junta com { "e": [ … ] } ou { "ou": [ … ] }. op: igual, diferente, maior, menor, maior_igual, menor_igual, vazio, nao_vazio.',
});
/** Um pedido inteiro, para a IA copiar o formato e não o assunto. */
const EXEMPLO = Object.freeze([
  { op: 'definir_dados', dados: { nome: 'Visitas técnicas', categoria: 'operacao' } },
  { op: 'adicionar_campo', campo: { tipo: 'data', rotulo: 'Data', obrigatorio: true, padrao: 'hoje', filtro: true, ordenavel: true } },
  { op: 'adicionar_campo', campo: { tipo: 'vinculo', alvo: 'area', rotulo: 'Área ou pasto', obrigatorio: true, filtro: true } },
  { op: 'adicionar_campo', campo: { tipo: 'lista', rotulo: 'Motivo', opcoes: [{ rotulo: 'Rotina' }, { rotulo: 'Problema' }] } },
  { op: 'adicionar_campo', campo: { tipo: 'texto_longo', rotulo: 'Qual o problema', visivel_se: { campo: 'c_motivo', op: 'igual', valor: 'o_problema' } } },
  { op: 'definir_titulo', campos: ['c_data', 'c_area_ou_pasto'] },
]);
const NAO_PUBLICA = 'Liberar para toda a equipe pela conversa: só na tela do MAK Studio, depois de conferir.';
/** O que a pessoa costuma pedir e o Studio ainda não faz, com o que oferecer no lugar. */
const naoDa = () => [
  'Aparecer desenhado no Mapa Geral ou ser lançado tocando no mapa: ainda não dá. Ofereça o controle fora do mapa, com o campo Área ou pasto e, se servir, a Posição GPS de onde a pessoa está.',
  ...Object.entries(CATALOGO_DO_MAIKE.integracoes).filter(([t]) => !efeitoDeVerdade(t)).length
    ? [`${Object.entries(CATALOGO_DO_MAIKE.integracoes).filter(([t]) => !efeitoDeVerdade(t)).map(([, i]) => i.nome).join('; ')}: ainda não dá de verdade, só simulado. Não ponha sem a pessoa pedir; se pedir, diga que fica simulado e que assim o módulo só abre em teste.`] : [],
  'Mandar mensagem, imprimir, assinar na tela, ler QR ou código de barras, anexar PDF: ainda não dá.',
  `Campo novo numa tela que já existe: dá em ${EXTENSIVEIS.map((c) => c.nome).join(', ')}, pelo tipo ${TIPO_EXTENSAO}. Nas outras (Lotes, Abastecimento, Atividades, Áreas) ainda não; ofereça um controle novo ligado ao cadastro.`,
  NAO_PUBLICA,
];
/** A definição guardada, só com o que se cita ao mudar. @param {any} d */
const atualDoModulo = (d) => ({
  nome: d.nome,
  campos: (d.campos ?? []).map((/** @type {any} */ c) => ({ ...c })),
  ...Object.fromEntries(['titulo', 'regras', 'integracoes', 'fluxo', 'grupos_acesso', 'telas', 'offline'].filter((k) => d[k] !== undefined && !(Array.isArray(d[k]) && !d[k].length)).map((k) => [k, d[k]])),
});
/** @param {any} peca @param {boolean} modulo */
const vocabularioCom = (peca, modulo) => (/** @type {any} */ ctx) => {
  const v = peca.vocabulario(ctx);
  const jaExistem = ctx.existem.filter((/** @type {any} */ d) => d.tipo === peca.tipo).slice(0, 60).map((/** @type {any} */ d) => ({ id: d.id, nome: d.nome, situacao: d.situacao }));
  if (!modulo) return { modulos: [...ctx.modulos].map(([id, m]) => ({ id, nome: m.nome, publicado: m.publicado })), telas: v.telas, ja_existem: jaExistem, nao_da: [NAO_PUBLICA] };
  return {
    como_escrever: COMO_ESCREVER,
    exemplo: EXEMPLO,
    tipos: Object.fromEntries(v.tipos.map((/** @type {any} */ t) => [t.id, t.nome])),
    categorias: Object.keys(CATEGORIAS),
    cadastros: v.cadastros.map((/** @type {any} */ c) => ({ alvo: c.id, nome: c.nome, ...(c.dados.length ? { dados: c.dados } : {}) })),
    ligacoes: v.integracoes.map((/** @type {any} */ i) => ({ tipo: i.id, nome: i.nome, vale: efeitoDeVerdade(i.id) ? 'deixa pronto para uma pessoa confirmar; pede fluxo com confirmacao: true' : 'só simulado', liga: Object.entries(i.parametros).map(([k, x]) => (/** @type {any} */ (x).obrigatorio ? `${k}*` : k)) })),
    ja_existem: jaExistem,
    nao_da: naoDa(),
  };
};

/** Quem grava pelas rotas das definições: a versão que foi lida e tudo o que muda desde ela. Um id de outro tipo não serve. @param {string} tipo */
export const gravacaoDe = (tipo) => ({
  operacoes: { criar: 'studio.definicao.criar', alterar: 'studio.definicao.alterar' },
  consulta: { operacao: ABRIR, achar: (/** @type {any} */ corpo) => (corpo?.definicao?.tipo === tipo ? corpo : null) },
  meu: (/** @type {any} */ corpo) => corpo?.documento?.tipo === tipo,
  deRegistro: (/** @type {any} */ r) => r.definicao.rascunho,
  corpo: (/** @type {any} */ d, /** @type {any} */ { registro, alteracoes }) => (registro ? { versao: registro.definicao.versao, alteracoes } : { documento: d }),
});
/** @param {any} peca @param {(ctx: any) => any} lerContexto */
export const comum = (peca, lerContexto = contexto) => {
  const aplicar = (/** @type {any} */ d, /** @type {any[]} */ alteracoes, /** @type {any} */ registro) => peca.aplicar(d, alteracoes, { publicados: registro?.publicados ?? [] });
  return {
    contexto: lerContexto, normalizar, aplicar, ...gravacaoDe(peca.tipo),
    /** A proposta que espera: o documento novo, ou o guardado com o que ela muda. @param {any} corpo @param {any} registro */
    deCorpo: (/** @type {any} */ corpo, /** @type {any} */ registro) => {
      if (corpo.documento) return corpo.documento;
      const r = aplicar(registro.definicao.rascunho, corpo.alteracoes, registro);
      return r.ok === true ? r.definicao : registro.definicao.rascunho;
    },
  };
};
/** Com o nome dos módulos e das telas no lugar dos códigos. @param {any} d @param {{ modulos: ReadonlyMap<string, { nome: string }> }} c @returns {Linha[]} */
const resumirAplicativo = (d, { modulos }) => {
  const itens = (d.itens ?? []).map((/** @type {any} */ i) => i.rotulo ?? (i.modulo ? modulos.get(i.modulo)?.nome : /** @type {any} */ (CATALOGO_DO_MAIKE.telas)[i.tela]?.nome) ?? 'sem nome');
  return [
    ...(itens.length ? [{ rotulo: 'O que junta', valor: itens.join(', ') }] : []),
    ...(d.acoes_rapidas?.length ? [{ rotulo: 'Atalhos', valor: d.acoes_rapidas.map((/** @type {any} */ a) => a.rotulo ?? (a.acao === 'novo' ? 'lançar novo' : 'abrir')).join(', ') }] : []),
    ...CONSTRUTOR_DO_APLICATIVO.resumir(d).filter((l) => !['Módulo', 'Tela'].includes(l.rotulo)),
  ].sort((a, b) => Number(b.rotulo === 'Nome') - Number(a.rotulo === 'Nome'));
};
/** @param {string} valor @returns {Linha} */
export const comoFica = (valor) => ({ rotulo: 'Como fica', valor });
const COMO_FICA = comoFica('rascunho no MAK Studio: ninguém da equipe vê até você testar e publicar');
/** @param {any} peca */
const simularCom = (peca) => (/** @type {any} */ d, /** @type {any} */ ctx) => {
  /** @type {Linha[]} */
  const l = peca.simular(d, ctx);
  const trava = l.filter((x) => x.rotulo === 'Recusaria').map((x) => x.valor);
  return {
    linhas: [...l.filter((x) => x.rotulo === 'Ao confirmar'), COMO_FICA],
    ...(trava.length ? { avisos: [`com dados de exemplo, o lançamento seria recusado: ${trava.join('; ')}. Confira se é isso que a pessoa quer.`] } : {}),
  };
};
const MODULO = Object.freeze({ ...CONSTRUTOR_DO_MODULO, vazia: () => CONSTRUTOR_DO_MODULO.vazia(''), conferir: conferirCom(CONSTRUTOR_DO_MODULO), vocabulario: vocabularioCom(CONSTRUTOR_DO_MODULO, true), simular: simularCom(CONSTRUTOR_DO_MODULO) });
const APLICATIVO = Object.freeze({ ...CONSTRUTOR_DO_APLICATIVO, vazia: () => CONSTRUTOR_DO_APLICATIVO.vazia(''), conferir: conferirCom(CONSTRUTOR_DO_APLICATIVO), vocabulario: vocabularioCom(CONSTRUTOR_DO_APLICATIVO, false), simular: simularCom(CONSTRUTOR_DO_APLICATIVO) });

/** @type {import('./contratoConstrutor.js').Construtor} */
export const CONSTRUTOR_MODULO = ligarConstrutor(MODULO, {
  descricao: 'controle, cadastro, ficha ou checklist novo, com os campos, as contas e as regras que a pessoa quiser; funciona no computador e no celular, também sem internet.',
  ...comum(CONSTRUTOR_DO_MODULO), resumir: resumirModulo, mudancas: mudancasDoModulo, atual: atualDoModulo,
});
/** @type {import('./contratoConstrutor.js').Construtor} */
export const CONSTRUTOR_APLICATIVO = ligarConstrutor(APLICATIVO, {
  descricao: 'junta módulos criados e telas do sistema num menu próprio, com atalhos.',
  ...comum(CONSTRUTOR_DO_APLICATIVO),
  atual: (d) => Object.fromEntries(Object.entries(d).filter(([k]) => k !== 'formato' && k !== 'tipo')),
  resumir: async (d, ctx) => resumirAplicativo(d, await contexto(ctx)),
  mudancas: async (antes, depois, ctx) => {
    const c = await contexto(ctx);
    const linhas = mudancasDoResumo(resumirAplicativo(antes, c), resumirAplicativo(depois, c));
    return [...linhas, ...compararVersoes(antes, depois).filter((m) => m.codigo !== 'nome').map((m) => ({ rotulo: 'Também', valor: m.mensagem }))];
  },
});

// ─── campos novos num cadastro que já existe (D-PROD-780) ─────────────────────

const doModulo = (/** @type {string} */ op) => /** @type {any} */ (CONSTRUTOR_DO_MODULO.alteracoes.find((a) => a.op === op));
const nomeDoCadastro = (/** @type {any} */ alvo) => EXTENSIVEIS.find((c) => c.id === alvo)?.nome ?? 'cadastro';
const ALTERACOES_DA_EXTENSAO = Object.freeze([
  { op: 'definir_cadastro', descricao: 'Em que cadastro os campos entram; mande sempre, mesmo se ele já tem campos criados', exemplo: { cadastro: 'produto' } },
  { ...doModulo('adicionar_campo'), descricao: 'Cria um campo (sem id: ele nasce do rótulo), antes de outro ou no fim', exemplo: { campo: { tipo: 'texto_curto', rotulo: 'Registro no ministério', filtro: true } } },
  ...['alterar_campo', 'mover_campo', 'remover_campo', 'reativar_campo', 'substituir_campo', 'adicionar_opcao', 'alterar_opcao'].map(doModulo),
]);
const EXTENSAO = Object.freeze({
  tipo: TIPO_EXTENSAO, nome: 'Campos de um cadastro', alteracoes: ALTERACOES_DA_EXTENSAO, vazia: () => extensaoVazia(''),
  /** O nome é o do cadastro, como na tela. @param {any} d @param {any[]} alteracoes @param {any} o */
  aplicar: (d, alteracoes, o) => {
    const r = CONSTRUTOR_DO_MODULO.aplicar(d, alteracoes, o);
    return r.ok === true && !r.definicao.nome && r.definicao.alvo ? { ...r, definicao: { ...r.definicao, nome: nomeDoCadastro(r.definicao.alvo) } } : r;
  },
  conferir: (/** @type {any} */ d, /** @type {any} */ ctx) => {
    const outra = ctx.extensoes.find((/** @type {any} */ x) => x.alvo === d.alvo && x.id !== ctx.proprioId);
    // Há uma só por cadastro. A que está em uso já foi achada antes; aqui sobra a arquivada, que só a tela traz de volta.
    if (outra) return { problemas: [{ codigo: 'ja_existe', caminho: 'cadastro', mensagem: `os campos de ${nomeDoCadastro(d.alvo)} estão ${outra.situacao === 'arquivado' ? 'arquivados; a pessoa precisa ativar de novo no MAK Studio, em Versões' : `criados (id ${outra.id}); mande esse id`}`, impede: 'rascunho' }] };
    return { problemas: CONSTRUTOR_DO_MODULO.conferir(d, ctx).problemas.map((/** @type {any} */ p) => ({ ...p, impede: PODE_ESPERAR.has(p.codigo) ? 'publicacao' : 'rascunho' })) };
  },
  vocabulario: (/** @type {any} */ ctx) => {
    const v = CONSTRUTOR_DO_MODULO.vocabulario(ctx);
    const { campo, id, padrao, lista, cadastro, conta, condicao } = COMO_ESCREVER;
    return {
      como_escrever: { campo, id, padrao, lista, cadastro, conta: `${conta} Só usa os campos criados aqui, não os do MAIKE.`, condicao },
      exemplo: [{ op: 'definir_cadastro', cadastro: 'produto' }, { op: 'adicionar_campo', campo: { tipo: 'texto_curto', rotulo: 'Registro no ministério', filtro: true } }, { op: 'adicionar_campo', campo: { tipo: 'lista', rotulo: 'Classe toxicológica', opcoes: [{ rotulo: 'I' }, { rotulo: 'II' }] } }],
      tipos: Object.fromEntries(TIPOS_DA_EXTENSAO.map((t) => [t, tipoDe(t)?.nome])),
      cadastros_que_aceitam: EXTENSIVEIS.filter((c) => ctx.podeAbrir(/** @type {any} */ (CATALOGO_DO_MAIKE.alvos)[c.id].tela)).map((c) => ({ cadastro: c.id, nome: c.nome, ja_tem: /** @type {any} */ (CATALOGO_DO_MAIKE.alvos)[c.id].nomes })),
      cadastros: v.cadastros.map((/** @type {any} */ c) => ({ alvo: c.id, nome: c.nome })),
      ja_existem: ctx.extensoes.map((/** @type {any} */ x) => ({ id: x.id, cadastro: x.alvo, situacao: x.situacao })),
      nao_da: [
        'Mudar, esconder ou tornar obrigatório um campo que já é do MAIKE, e foto, posição, itens e assinatura em cadastro: ainda não dá.',
        'Lotes, Abastecimento, Atividades e Áreas ainda não aceitam campo novo; ofereça um controle novo ligado ao cadastro.',
        'O campo criado ainda não é preenchido pela conversa: a pessoa preenche na ficha do cadastro.',
        'Publicar os campos pela conversa: só na tela do MAK Studio.',
      ],
    };
  },
  simular: (/** @type {any} */ d) => [comoFica(`rascunho: os campos só aparecem na ficha e na tabela de ${nomeDoCadastro(d.alvo)} quando você publicar`)],
  resumir: (/** @type {any} */ d) => [{ rotulo: 'Cadastro', valor: nomeDoCadastro(d.alvo) }, ...camposVivos(d).map((c) => ({ rotulo: String(c.rotulo ?? c.id), valor: campoEmPalavras(c, d.campos) }))],
});
/** @type {import('./contratoConstrutor.js').Construtor} */
export const CONSTRUTOR_CAMPOS = ligarConstrutor(EXTENSAO, {
  descricao: `campos novos num cadastro que o sistema já tem (${EXTENSIVEIS.map((c) => c.nome).join(', ')}), que passam a aparecer na ficha, na tabela e nos filtros.`,
  ...comum(EXTENSAO),
  // Só há uma por cadastro: pedir campo em Produtos, com Produtos já aberto, é mudar a que existe.
  acharId: async (alteracoes, ctx) => {
    const alvo = alteracoes.find((a) => a?.op === 'definir_cadastro')?.cadastro;
    return (await contexto(ctx)).extensoes.find((/** @type {any} */ x) => x.alvo === alvo && x.situacao !== 'arquivado')?.id ?? null;
  },
  mudancas: (antes, depois) => [...mudancasDosCampos(antes, depois), ...compararExtensoes(antes, depois).filter((m) => m.campo === null).map((m) => ({ rotulo: 'Também', valor: m.mensagem }))],
  atual: (d) => ({ cadastro: d.alvo, campos: d.campos }),
});

/**
 * MAK IA — o módulo, o aplicativo (D-PROD-762) e os campos novos num cadastro que já existe (D-PROD-780) na conversa. A
 * peça é do Studio, pura; aqui entra o que é do MAIKE: o catálogo do hospedeiro, as telas que a pessoa abre, o que já foi
 * criado, e o jeito de escrever de cada lado.
 *
 * O que sai daqui é sempre RASCUNHO: criar grava o documento conferido, mudar grava a lista de alterações, pelas mesmas
 * rotas da tela. Ligar para teste é outro cartão; liberar para todos é só na tela.
 *
 * Como a IA escreve está em `escritaDoStudio.js`; como a pessoa lê, em `studioEmPalavras.js`.
 */

import { TELAS, telaPermite } from '../../../shared/auth/autorizacaoTela.js';
import {
  CATEGORIAS, CONSTRUTOR_DO_APLICATIVO, CONSTRUTOR_DO_MODULO, LIMITES, TIPOS_DA_EXTENSAO, TIPO_EXTENSAO, camposVivos, compararExtensoes, compararVersoes, extensaoVazia, ligarAosDaqui, pecasDaCopia, semAcento, tipoDe,
} from '../../../../../compartilhado/makStudio/index.js';
import { CATALOGO_DO_MAIKE } from '../../../../../compartilhado/makStudio/hospedeiro/maike.js';
import { efeitoDeVerdade } from '../../../plataforma/porta/efeitosDoStudio.js';
import { portaMaike } from '../../../plataforma/porta/portaMaike.js';
import { NO_MODULO } from './cadastrosCitados.js';
import { LEVA_NO_STUDIO, semSumirNada } from './oQueCadaUmaLeva.js';
import { ligarConstrutor, mudancasDoResumo } from './contratoConstrutor.js';
import { COMO_ESCREVER, COMO_ESCREVER_DO_MODULO, COMO_ESCREVER_O_APLICATIVO, EXTENSIVEIS, completarCom, normalizar } from './escritaDoStudio.js';
import { campoEmPalavras, mudancasDoModulo, mudancasDosCampos, resumirModulo, semInternetNoAplicativo } from './studioEmPalavras.js';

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
  'Aparecer desenhado no Mapa Geral ou ser lançado tocando no mapa: ainda não dá. Ofereça o controle fora do mapa, com o campo Área ou pasto e, se servir, a Posição GPS da pessoa.',
  ...Object.entries(CATALOGO_DO_MAIKE.integracoes).filter(([t]) => !efeitoDeVerdade(t)).length
    ? [`${Object.entries(CATALOGO_DO_MAIKE.integracoes).filter(([t]) => !efeitoDeVerdade(t)).map(([, i]) => i.nome).join('; ')}: ainda não dá de verdade, só simulado. Não ponha sem a pessoa pedir; se pedir, diga que fica simulado e que assim o módulo só abre em teste.`] : [],
  'Mandar mensagem: ainda não dá. Anexar PDF ou planilha, assinar, marcar um ponto e ler código de barras dá (veja os tipos). A ficha de um lançamento se imprime no computador.',
  `Campo novo numa tela que já existe: dá em ${EXTENSIVEIS.map((c) => c.nome).join(', ')}, pelo tipo ${TIPO_EXTENSAO}. Nas outras (Lotes, Áreas) ainda não; ofereça um controle novo ligado ao cadastro.`,
  NAO_PUBLICA,
];
/** A definição guardada, só com o que se cita ao mudar. @param {any} d */
const atualDoModulo = (d) => ({
  nome: d.nome,
  campos: (d.campos ?? []).map((/** @type {any} */ c) => ({ ...c })),
  ...Object.fromEntries(['titulo', 'regras', 'integracoes', 'fluxo', 'grupos_acesso', 'telas', 'offline'].filter((k) => d[k] !== undefined && !(Array.isArray(d[k]) && !d[k].length)).map((k) => [k, d[k]])),
});
/** `*` = o destino não aceita sem ela; entre parênteses, os valores que ele conhece, ou de que campo ela pode vir, quando há mais de um jeito. @param {string} k @param {any} x @param {boolean} deVerdade */
const parametroParaIA = (k, x, deVerdade) => `${k}${x.obrigatorio || (x.para_lancar && deVerdade) ? '*' : ''}${x.opcoes ? ` (${x.opcoes.join(' ou ')})` : x.ou_texto ? ` (vinculo com ${x.alvo} ou texto)` : ''}`;
/** @param {any} peca @param {boolean} modulo */
const vocabularioCom = (peca, modulo) => (/** @type {any} */ ctx) => {
  const v = peca.vocabulario(ctx);
  const jaExistem = ctx.existem.filter((/** @type {any} */ d) => d.tipo === peca.tipo).map((/** @type {any} */ d) => ({ id: d.id, nome: d.nome, situacao: d.situacao }));
  if (!modulo) return { como_escrever: COMO_ESCREVER_O_APLICATIVO, icones: CATALOGO_DO_MAIKE.icones, modulos: [...ctx.modulos].map(([id, m]) => ({ id, nome: m.nome, publicado: m.publicado })), telas: v.telas, ja_existem: jaExistem, nao_da: [NAO_PUBLICA] };
  return {
    como_escrever: COMO_ESCREVER_DO_MODULO,
    exemplo: EXEMPLO,
    tipos: Object.fromEntries(v.tipos.map((/** @type {any} */ t) => [t.id, t.nome])),
    categorias: Object.keys(CATEGORIAS),
    icones: CATALOGO_DO_MAIKE.icones,
    cadastros: v.cadastros.map((/** @type {any} */ c) => ({ alvo: c.id, nome: c.nome, ...(c.dados.length ? { dados: c.dados } : {}), ...(c.listas.length ? { listas: c.listas } : {}) })),
    ligacoes: v.integracoes.map((/** @type {any} */ i) => ({ tipo: i.id, nome: i.nome, vale: efeitoDeVerdade(i.id) ? 'deixa pronto para uma pessoa confirmar; pede fluxo com confirmacao: true' : 'só simulado', liga: Object.entries(i.parametros).map(([k, x]) => parametroParaIA(k, x, efeitoDeVerdade(i.id))),
      ...(Object.values(i.parametros).some((/** @type {any} */ x) => x.no_item) ? { de_lista_de_itens: `cada item vira uma linha: { "itens": "<id da lista>", "campo": "<id do campo do item>" } em ${Object.entries(i.parametros).filter(([, x]) => /** @type {any} */ (x).no_item).map(([k]) => k).join(', ')}` } : {}) })),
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
/** @param {unknown} nome */
export const copiaDe = (nome) => [...`Cópia de ${nome ?? ''}`].slice(0, LIMITES.nome).join('').trimEnd();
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
/** O mesmo, para quem tem campos, listas ou itens: acerta também o que depende da definição. @param {any} peca */
const comCompletar = (peca) => { const c = comum(semSumirNada(peca, LEVA_NO_STUDIO)); return { ...c, completar: completarCom(c.aplicar) }; };
const ONDE = Object.freeze(/** @type {Record<string, string>} */ ({ web: 'site', android: 'Android', ios: 'iPhone' }));
/** Com o nome dos módulos e das telas no lugar dos códigos. @param {any} d @param {{ modulos: ReadonlyMap<string, { nome: string }> }} c @returns {Linha[]} */
const resumirAplicativo = (d, { modulos }) => {
  const destino = (/** @type {any} */ i) => (i.modulo ? modulos.get(i.modulo)?.nome : /** @type {any} */ (CATALOGO_DO_MAIKE.telas)[i.tela]?.nome) ?? 'sem nome';
  const itens = (d.itens ?? []).map((/** @type {any} */ i) => (i.rotulo && i.rotulo !== destino(i) ? `${i.rotulo} (${destino(i)})` : destino(i)));
  const doItem = (/** @type {any} */ id) => itens[(d.itens ?? []).findIndex((/** @type {any} */ i) => i.id === id)] ?? 'sem nome';
  return [
    ...(d.descricao ? [{ rotulo: 'Descrição', valor: String(d.descricao) }] : []),
    ...(itens.length ? [{ rotulo: 'O que junta', valor: itens.join(', ') }] : []),
    ...(d.tela_inicial ? [{ rotulo: 'Abre em', valor: doItem(d.tela_inicial) }] : []),
    ...(d.acoes_rapidas?.length ? [{ rotulo: 'Atalhos', valor: d.acoes_rapidas.map((/** @type {any} */ a) => { const faz = `${a.acao === 'novo' ? 'lançar em' : 'abrir'} ${doItem(a.item)}`; return a.rotulo ? `${a.rotulo} (${faz})` : faz; }).join(', ') }] : []),
    ...(d.offline ? [{ rotulo: 'Sem internet', valor: semInternetNoAplicativo(d.offline) }] : []),
    { rotulo: 'Onde funciona', valor: (d.plataformas ?? []).map((/** @type {string} */ p) => ONDE[p] ?? p).join(', ') },
    ...CONSTRUTOR_DO_APLICATIVO.resumir(d).filter((l) => !['Módulo', 'Tela', 'Onde'].includes(l.rotulo)),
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
/** As de dentro de uma lista de itens são as de campo e opção com `_do_item`: uma linha só, em vez de repetir as oito. */
const semRepetirOsItens = (/** @type {readonly any[]} */ lista) => {
  const doItem = lista.filter((a) => a.op.endsWith('_do_item'));
  return [...lista.filter((a) => !doItem.includes(a)), ...doItem.slice(0, 1).map((a) => ({ ...a, descricao: `Mexe num campo de dentro de uma lista de itens que já existe: as mesmas de campo e de opção, com lista a mais. São ${doItem.map((x) => x.op).join(', ')}` }))];
};
const MODULO = Object.freeze({ ...CONSTRUTOR_DO_MODULO, alteracoes: semRepetirOsItens(CONSTRUTOR_DO_MODULO.alteracoes), vazia: () => CONSTRUTOR_DO_MODULO.vazia(''), conferir: conferirCom(CONSTRUTOR_DO_MODULO), vocabulario: vocabularioCom(CONSTRUTOR_DO_MODULO, true), simular: simularCom(CONSTRUTOR_DO_MODULO) });
const APLICATIVO = Object.freeze({ ...CONSTRUTOR_DO_APLICATIVO, vazia: () => CONSTRUTOR_DO_APLICATIVO.vazia(''), conferir: conferirCom(CONSTRUTOR_DO_APLICATIVO), vocabulario: vocabularioCom(CONSTRUTOR_DO_APLICATIVO, false), simular: simularCom(CONSTRUTOR_DO_APLICATIVO) });

/** @param {import('./contratoConstrutor.js').ContextoDoConstrutor} ctx */
const quemLe = async (ctx) => ({ pessoa: await portaMaike.pessoaComModulos(ctx.contexto, ctx.empresaId), empresaId: ctx.empresaId });
/** O cadastro que a definição cita aparece pelo nome, e tem de existir (D-PROD-831). @param {import('./contratoConstrutor.js').Construtor} c @returns {import('./contratoConstrutor.js').Construtor} */
const lendoOsCadastros = (c) => Object.freeze({
  ...c,
  conferir: async (d, ctx) => {
    const { problemas } = await c.conferir(d, ctx);
    return { problemas: problemas.some((p) => p.impede !== 'publicacao') ? problemas : [...await NO_MODULO.naoAchados(d, await quemLe(ctx), ctx.antes), ...problemas] };
  },
  resumir: async (d, ctx) => c.resumir(await NO_MODULO.comOsNomes(d, await quemLe(ctx)), ctx),
  ...(c.mudancas ? { mudancas: async (antes, depois, ctx) => { const quem = await quemLe(ctx); return /** @type {any} */ (c).mudancas(await NO_MODULO.comOsNomes(antes, quem), await NO_MODULO.comOsNomes(depois, quem), ctx); } } : {}),
});
/** Copiar é o mesmo que na tela (D-PROD-811). O campo que aponta para o próprio controle fica de fora: a cópia ainda não existe para ele apontar. @param {any} d @param {string} id */
const copiarModulo = (d, id) => {
  const pecas = pecasDaCopia([{ chave: 'copia', id, documento: d }], copiaDe(d.nome));
  const { pecas: [{ documento }], sobras } = ligarAosDaqui({ pecas, fora: [{ chave: 'copia', nome: '' }], sobras: [], problemas: [] }, {});
  return { definicao: documento, fora: sobras.map((x) => x.nome), fica: 'o original não muda, e os lançamentos dele não vêm' };
};
/** @type {import('./contratoConstrutor.js').Construtor} */
export const CONSTRUTOR_MODULO = lendoOsCadastros(ligarConstrutor(MODULO, {
  descricao: 'controle, cadastro, ficha ou checklist novo, com os campos, as contas e as regras que a pessoa quiser; funciona no computador e no celular, também sem internet.',
  ...comCompletar(CONSTRUTOR_DO_MODULO), resumir: resumirModulo, mudancas: mudancasDoModulo, atual: atualDoModulo, copiar: copiarModulo,
}));
/** @type {import('./contratoConstrutor.js').Construtor} */
export const CONSTRUTOR_APLICATIVO = ligarConstrutor(APLICATIVO, {
  descricao: 'junta módulos criados e telas do sistema num menu próprio, com atalhos.',
  ...comCompletar(CONSTRUTOR_DO_APLICATIVO),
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
  ...['alterar_campo', 'mover_campo', 'remover_campo', 'reativar_campo', 'substituir_campo', 'adicionar_opcao', 'alterar_opcao', 'ordenar_opcoes', 'definir_grupo', 'remover_grupo'].map(doModulo),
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
      como_escrever: { campo, id, padrao, lista, cadastro, conta: `${conta} Só usa os campos criados aqui, não os do MAIKE.`, condicao, quem_ve: COMO_ESCREVER_DO_MODULO.quem_ve },
      exemplo: [{ op: 'definir_cadastro', cadastro: 'produto' }, { op: 'adicionar_campo', campo: { tipo: 'texto_curto', rotulo: 'Registro no ministério', filtro: true } }, { op: 'adicionar_campo', campo: { tipo: 'lista', rotulo: 'Classe toxicológica', opcoes: [{ rotulo: 'I' }, { rotulo: 'II' }] } }],
      tipos: Object.fromEntries(TIPOS_DA_EXTENSAO.map((t) => [t, tipoDe(t)?.nome])),
      cadastros_que_aceitam: EXTENSIVEIS.filter((c) => ctx.podeAbrir(/** @type {any} */ (CATALOGO_DO_MAIKE.alvos)[c.id].tela)).map((c) => ({ cadastro: c.id, nome: c.nome, ja_tem: /** @type {any} */ (CATALOGO_DO_MAIKE.alvos)[c.id].nomes })),
      cadastros: v.cadastros.map((/** @type {any} */ c) => ({ alvo: c.id, nome: c.nome })),
      ja_existem: ctx.extensoes.map((/** @type {any} */ x) => ({ id: x.id, cadastro: x.alvo, situacao: x.situacao })),
      nao_da: [
        'Mudar, esconder ou tornar obrigatório um campo que já é do MAIKE, e foto, documento, posição, itens e assinatura em cadastro: ainda não dá.',
        'Campo de lote fica na entrada de animais (`entrada_animais`). Áreas ainda não aceitam campo novo; ofereça um controle novo ligado ao cadastro.',
        'Publicar os campos pela conversa: só na tela do MAK Studio.',
      ],
    };
  },
  simular: (/** @type {any} */ d) => [comoFica(`rascunho: os campos só aparecem na ficha e na tabela de ${nomeDoCadastro(d.alvo)} quando você publicar`)],
  resumir: (/** @type {any} */ d) => [{ rotulo: 'Cadastro', valor: nomeDoCadastro(d.alvo) }, ...camposVivos(d).map((c) => ({ rotulo: String(c.rotulo ?? c.id), valor: campoEmPalavras(c, d.campos, d.grupos_acesso) }))],
});
/** @type {import('./contratoConstrutor.js').Construtor} */
export const CONSTRUTOR_CAMPOS = lendoOsCadastros(ligarConstrutor(EXTENSAO, {
  descricao: `campos novos num cadastro que o sistema já tem (${EXTENSIVEIS.map((c) => c.nome).join(', ')}), que passam a aparecer na ficha, na tabela e nos filtros.`,
  ...comCompletar(EXTENSAO),
  // Só há uma por cadastro: pedir campo em Produtos, com Produtos já aberto, é mudar a que existe.
  acharId: async (alteracoes, ctx) => {
    const alvo = alteracoes.find((a) => a?.op === 'definir_cadastro')?.cadastro;
    return (await contexto(ctx)).extensoes.find((/** @type {any} */ x) => x.alvo === alvo && x.situacao !== 'arquivado')?.id ?? null;
  },
  mudancas: (antes, depois) => [...mudancasDosCampos(antes, depois), ...compararExtensoes(antes, depois).filter((m) => m.campo === null).map((m) => ({ rotulo: 'Também', valor: m.mensagem }))],
  atual: (d) => ({ cadastro: d.alvo, campos: d.campos }),
}));

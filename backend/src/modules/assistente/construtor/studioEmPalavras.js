/**
 * MAK IA — o que foi montado no MAK Studio, escrito para a pessoa conferir antes de confirmar (D-PROD-762 e D-PROD-810). Puro.
 *
 * A regra é uma: nada entra na definição sem aparecer no cartão, em palavras. O que não tem linha própria sai pela
 * comparação de versões do Studio ("muda a categoria").
 */
import {
  campoDe, camposVivos, compararVersoes, ehObjeto, etapasEmPalavras, iguais, politicaOffline, tipoDe, unidadeDoCampo,
} from '../../../../../compartilhado/makStudio/index.js';
import { CATALOGO_DO_MAIKE } from '../../../../../compartilhado/makStudio/hospedeiro/maike.js';
import { condicaoEmPalavras } from '../../../../../compartilhado/plataforma/palavras.js';
import { efeitoDeVerdade } from '../../../plataforma/porta/efeitosDoStudio.js';
import { contaEmPalavras } from './contaEmPalavras.js';
import { mudancasDoResumo } from './contratoConstrutor.js';

/** @typedef {import('./contratoConstrutor.js').Linha} Linha */
const PADRAO = Object.freeze({ hoje: 'hoje', agora: 'agora', usuario_atual: 'quem está lançando' });
/** Os campos e, junto, os de dentro das listas de itens. @param {any[]} campos */
const comOsDosItens = (campos) => campos.flatMap((c) => [c, ...(Array.isArray(c?.campos) ? c.campos : [])]);
/** O nome da opção, a do próprio campo: dois campos podem ter opções de mesmo código e nomes diferentes. @param {any} no @param {any[]} campos @returns {any} */
const comAsOpcoes = (no, campos) => {
  if (Array.isArray(no)) return no.map((x) => comAsOpcoes(x, campos));
  if (!ehObjeto(no)) return no;
  const opcoes = no.op === undefined ? null : campos.find((c) => c?.id === no.campo)?.opcoes;
  if (!Array.isArray(opcoes)) return Object.fromEntries(Object.entries(no).map(([k, v]) => [k, comAsOpcoes(v, campos)]));
  const nome = (/** @type {any} */ v) => (ehObjeto(v) ? v : opcoes.find((/** @type {any} */ o) => o?.id === v)?.rotulo ?? v);
  return { ...no, ...(no.valor === undefined ? {} : { valor: Array.isArray(no.valor) ? no.valor.map(nome) : nome(no.valor) }) };
};
/** A condição com o nome das opções, e não o id delas. @param {any} condicao @param {any[]} campos */
const quando = (condicao, campos) => {
  const vistos = comOsDosItens(campos);
  return condicaoEmPalavras(comAsOpcoes(condicao, vistos), /** @type {any} */ (vistos.map((c) => ({ id: c.id, nome: c.rotulo, tipo: Array.isArray(c.opcoes) ? 'texto' : c.tipo }))));
};
const TOTAIS = Object.freeze({ soma: 'soma de', media: 'média de', minimo: 'o menor', maximo: 'o maior' });
/** @param {any} total @param {any[]} campos */
const totalEmPalavras = (total, campos) => {
  const itens = campos.find((c) => c?.id === total.itens);
  const de = itens?.campos?.find((/** @type {any} */ c) => c.id === total.campo)?.rotulo;
  return `${de ? `${/** @type {any} */ (TOTAIS)[total.operacao] ?? total.operacao} ${de}` : 'quantos itens'} em ${itens?.rotulo ?? 'itens'}`;
};
/** Como se escreve aqui: vírgula nas casas. */
const numero = (/** @type {any} */ v) => String(v).replace(/^(-?\d+)\.(\d+)$/, '$1,$2');
/** @param {any} c */
const padraoEmPalavras = (c) => {
  if (c.padrao === undefined || c.padrao === null) return '';
  const opcao = (/** @type {any} */ v) => (c.opcoes ?? []).find((/** @type {any} */ o) => o.id === v)?.rotulo;
  const especial = /** @type {any} */ (PADRAO)[c.padrao] ?? opcao(c.padrao);
  if (especial) return especial;
  if (Array.isArray(c.padrao)) return c.padrao.map((/** @type {any} */ v) => v?.rotulo ?? opcao(v) ?? 'preenchido').join(', ');
  if (typeof c.padrao === 'boolean') return c.padrao ? 'sim' : 'não';
  if (typeof c.padrao === 'object') return c.padrao.rotulo ?? 'preenchido';
  const indice = tipoDe(c.tipo)?.indice;
  return indice === 'numero' ? numero(c.padrao) : indice === 'data' ? String(c.padrao).replace(/^(\d{4})-(\d{2})-(\d{2})/, '$3/$2/$1') : String(c.padrao);
};
/** O que vem de outro cadastro: o dado copiado, ou a lista que encolhe. @param {any} c @param {any[]} campos */
const doOutroCadastro = (c, campos) => {
  const origem = (/** @type {any} */ x) => campos.find((y) => y?.id === x?.vinculo);
  const alvo = (/** @type {any} */ x) => /** @type {any} */ (CATALOGO_DO_MAIKE.alvos)[origem(x)?.alvo];
  const de = (/** @type {any} */ x) => origem(x)?.rotulo ?? x?.vinculo;
  return [
    c.copiado_de ? `vem preenchido de ${de(c.copiado_de)}: ${alvo(c.copiado_de)?.dados[c.copiado_de.dado]?.nome ?? c.copiado_de.dado}` : '',
    c.restrito_por ? `mostra só ${alvo(c.restrito_por)?.listas[c.restrito_por.lista]?.nome ?? c.restrito_por.lista} de ${de(c.restrito_por)}` : '',
  ];
};
/**
 * O campo inteiro numa linha: tipo, o que aceita, quando aparece e quem vê.
 * @param {any} c @param {any[]} campos @param {any[]} [grupos] @returns {string}
 */
export const campoEmPalavras = (c, campos, grupos = []) => {
  const opcoes = (c.opcoes ?? []).filter((/** @type {any} */ o) => o?.inativa !== true).map((/** @type {any} */ o) => (o?.cor ? `${o.rotulo} (${o.cor})` : o?.rotulo)).join(', ');
  const alvo = c.tipo === 'vinculo' ? /** @type {any} */ (CATALOGO_DO_MAIKE.alvos)[c.alvo]?.nome ?? 'outro módulo do MAK Studio' : '';
  const padrao = padraoEmPalavras(c);
  const unidade = unidadeDoCampo(c);
  const dentro = comOsDosItens(campos);
  return [
    alvo ? `escolhido em ${alvo}${c.multiplo ? ', um ou mais' : ''}` : tipoDe(c.tipo)?.nome ?? c.tipo,
    unidade && c.tipo !== 'monetario' ? `em ${unidade}` : '',
    Number.isInteger(c.casas) ? (c.casas === 0 ? 'sem casas decimais' : `${c.casas} ${c.casas === 1 ? 'casa decimal' : 'casas decimais'}`) : '',
    opcoes,
    c.formula ? contaEmPalavras(c.formula, (id) => dentro.find((x) => x?.id === id)?.rotulo ?? id, (se) => quando(se, campos)) : '',
    c.total ? totalEmPalavras(c.total, campos) : '',
    // Cada campo do item também diz o que tem de especial; o simples fica só com o nome.
    Array.isArray(c.campos) ? c.campos.filter((/** @type {any} */ f) => f?.aposentado !== true).map((/** @type {any} */ f) => (f.formula ? `${f.rotulo} (${contaEmPalavras(f.formula, (id) => dentro.find((x) => x?.id === id)?.rotulo ?? id, (se) => quando(se, c.campos))})` : f.rotulo)).join(', ') : '',
    ...doOutroCadastro(c, campos),
    c.obrigatorio ? 'obrigatório' : c.obrigatorio_se ? `obrigatório se ${quando(c.obrigatorio_se, campos)}` : '',
    padrao ? `já vem com: ${padrao}` : '',
    c.minimo !== undefined ? `no mínimo ${numero(c.minimo)}` : '', c.maximo !== undefined ? `no máximo ${numero(c.maximo)}` : '',
    c.max_caracteres ? `até ${c.max_caracteres} letras` : '', c.limite ? `até ${c.limite} arquivo${c.limite > 1 ? 's' : ''}` : '',
    c.visivel_se ? `aparece se ${quando(c.visivel_se, campos)}` : c.visivel === false ? 'escondido' : '',
    c.somente_leitura ? 'só leitura' : '',
    c.grupo_acesso ? `só quem é do grupo ${grupos.find((g) => g?.id === c.grupo_acesso)?.nome ?? c.grupo_acesso} vê` : '',
    c.so_nome ? 'o nome aparece também para quem não abre esse cadastro' : '',
    c.pesquisa ? 'entra na busca' : '',
    c.ajuda ? `ajuda: ${c.ajuda}` : '',
  ].filter(Boolean).join('; ');
};
/** A ligação com outro módulo: o que ela faz hoje de verdade, e de que campo sai cada informação. @param {any} x @param {(id: string) => string} nome @param {any[]} campos */
const ligacaoEmPalavras = (x, nome, campos) => {
  const i = /** @type {any} */ (CATALOGO_DO_MAIKE.integracoes)[x.tipo];
  const de = Object.entries(ehObjeto(x.liga) ? x.liga : {}).map(([k, v]) => `${i?.parametros[k]?.nome ?? k}: ${v?.itens ? nome(`${v.itens}.${v.campo}`) : v?.campo ? nome(v.campo) : String(v?.fixo ?? '')}`).join(', ');
  const faz = x.ativa === false ? 'desligada' : efeitoDeVerdade(x.tipo) ? 'deixa pronto, e só entra lá quando uma pessoa confirmar' : 'só simulado, não lança de verdade';
  return `${i?.nome ?? x.tipo}${x.quando ? `, quando ${quando(x.quando, campos)}` : ''}: ${faz}${de ? ` (${de})` : ''}`;
};

const ORDENS = Object.freeze(/** @type {Record<string, string>} */ ({ numero: 'Número', criado_em: 'Quando foi lançado', atualizado_em: 'Última mudança' }));
const MODOS = Object.freeze(/** @type {Record<string, string>} */ ({ tabela: 'tabela', cartoes: 'cartões', quadro: 'quadro', calendario: 'calendário' }));
/** A tabela de lançamentos: colunas, ordem, filtros à mão, totais e agrupamento. @param {any} l @param {(id: string) => string} nome @param {any} d @param {(id: any) => boolean} vale @returns {Linha[]} */
const listaEmPalavras = (l, nome, d, vale) => {
  if (!ehObjeto(l)) return [];
  const nomes = (/** @type {any} */ ids) => (Array.isArray(ids) ? ids.filter(vale).map(nome).join(', ') : '');
  const deData = tipoDe(campoDe(d, l.ordem?.campo)?.tipo)?.indice === 'data' || ['criado_em', 'atualizado_em'].includes(l.ordem?.campo);
  const [sobe, desce] = deData ? ['do mais antigo para o mais novo', 'do mais novo para o mais antigo'] : tipoDe(campoDe(d, l.ordem?.campo)?.tipo)?.indice === 'numero' || l.ordem?.campo === 'numero' ? ['do menor para o maior', 'do maior para o menor'] : ['de A a Z', 'de Z a A'];
  const colunas = Array.isArray(l.colunas) ? l.colunas.filter((/** @type {any} */ c) => c?.visivel !== false && vale(c?.campo)).map((/** @type {any} */ c) => `${nome(c.campo)}${c.largura ? ` (largura ${c.largura})` : ''}`).join(', ') : '';
  return [
    { rotulo: 'Colunas da lista', valor: colunas },
    { rotulo: 'Ordem da lista', valor: l.ordem ? `${ORDENS[l.ordem.campo] ?? nome(l.ordem.campo)}, ${l.ordem.direcao === 'desc' ? desce : sobe}` : '' },
    { rotulo: 'Filtros à mão', valor: nomes(l.filtros_rapidos) },
    { rotulo: 'Totais no pé da lista', valor: nomes(l.totais) },
    { rotulo: 'Lista agrupada por', valor: l.agrupar ? nome(l.agrupar) : '' },
    { rotulo: 'Lista em', valor: MODOS[l.modo] ?? '' },
    { rotulo: 'Quadro por', valor: l.quadro_por ? nome(l.quadro_por) : '' }, { rotulo: 'Calendário por', valor: l.calendario_por ? nome(l.calendario_por) : '' },
  ].filter((x) => x.valor);
};
/** As partes do formulário e o que vai em cada uma; o que divide a mesma linha aparece com "ao lado de". @param {any} secoes @param {(id: string) => string} nome @param {(id: any) => boolean} vale */
const partesDoFormulario = (secoes, nome, vale) => secoes.map((/** @type {any} */ s) => {
  const dentro = (s.grupos ?? []).map((/** @type {any} */ g) => (Array.isArray(g) ? g.filter(vale).map(nome).join(' ao lado de ') : '')).filter(Boolean).join(', ');
  return `${s.rotulo || 'sem nome'}${dentro ? ` (${dentro})` : ''}`;
}).join('; ');

const FAZ_SEM_INTERNET = Object.freeze({ criar: 'criar', editar: 'editar', excluir: 'excluir', confirmar: 'confirmar' });
const RECORTES = Object.freeze(/** @type {Record<string, string>} */ ({ todos: 'os lançamentos de todas as fazendas', empresa: 'os lançamentos da fazenda', usuario: 'só os lançamentos da própria pessoa', selecao: 'só os que a pessoa escolher' }));
/** O que se faz sem internet e, quando foge do comum, o que fica no aparelho e como envia. @param {any} d */
const semInternetEmPalavras = (d) => {
  const p = politicaOffline(d);
  const comum = politicaOffline(/** @type {any} */ ({}));
  return [
    Object.entries(FAZ_SEM_INTERNET).filter(([k]) => p[/** @type {'criar'} */ (k)]).map(([, v]) => v).join(', ') || 'só consulta',
    iguais(p.dados, comum.dados) ? '' : `guarda no aparelho ${RECORTES[p.dados.recorte] ?? p.dados.recorte}${p.dados.dias === null ? ', de qualquer data' : ` dos últimos ${p.dados.dias} dias`}`,
    ...[['anexos', 'fotos e documentos'], ['gps', 'posição'], ['pesquisar', 'busca'], ['consultar', 'consulta'], ['historico', 'histórico'], ['mapa', 'mapa']].map(([k, nome]) => (/** @type {any} */ (p)[k] === /** @type {any} */ (comum)[k] ? '' : `${/** @type {any} */ (p)[k] ? 'com' : 'sem'} ${nome}`)),
    p.sincronizar === 'manual' ? 'envia só quando a pessoa mandar' : '', p.arquivos_so_wifi ? 'fotos e documentos só pelo Wi-Fi' : '',
  ].filter(Boolean).join('; ');
};
/** O aplicativo só tira do que cada módulo já deixa. @param {any} offline */
export const semInternetNoAplicativo = (offline) => {
  const sem = [...Object.entries(FAZ_SEM_INTERNET), ['anexos', 'pôr foto ou documento'], ['gps', 'pegar a posição'], ['pesquisar', 'buscar']].filter(([k]) => offline[k] === false).map(([, v]) => v);
  return [
    sem.length ? `não deixa ${sem.join(', ')}` : 'o que cada módulo já permite',
    offline.dados ? `guarda no aparelho ${RECORTES[offline.dados.recorte] ?? 'os lançamentos'}${offline.dados.dias ? ` dos últimos ${offline.dados.dias} dias` : ''}` : '',
    offline.sincronizar === 'manual' ? 'envia só quando a pessoa mandar' : '', offline.arquivos_so_wifi ? 'fotos e documentos só pelo Wi-Fi' : '',
  ].filter(Boolean).join('; ');
};
/** @param {any} fluxo @param {any[]} campos */
const confirmacaoEmPalavras = (fluxo, campos) => {
  const a = fluxo.aprovacao;
  return a?.sempre === true ? 'com aprovação, sempre' : a?.quando ? `com aprovação quando ${quando(a.quando, campos)}` : 'sem aprovação';
};

/** O que não é campo. @param {any} d @returns {Linha[]} */
const partesDoModulo = (d) => {
  const vivos = camposVivos(d);
  const nome = (/** @type {string} */ id) => {
    const [campo, item] = String(id).split('.');
    const c = vivos.find((x) => x.id === campo);
    return item ? `${campoDe(c ?? {}, item)?.rotulo ?? item} de cada item de ${c?.rotulo ?? campo}` : c?.rotulo ?? id;
  };
  // O campo retirado guarda o lugar dele nas telas, e nenhuma o mostra.
  const vale = (/** @type {any} */ id) => campoDe(d, id)?.aposentado !== true;
  const etapas = etapasEmPalavras(d, (c) => quando(c, vivos));
  const secoes = d.telas?.formulario?.secoes;
  return [
    ...(d.descricao ? [{ rotulo: 'Descrição', valor: String(d.descricao) }] : []),
    ...(d.fluxo?.confirmacao ? [{ rotulo: 'Confirmação', valor: confirmacaoEmPalavras(d.fluxo, vivos) }] : []),
    ...(etapas ? [{ rotulo: 'Etapas', valor: etapas }] : []),
    ...(d.regras ?? []).map((/** @type {any} */ r, /** @type {number} */ i) => ({ rotulo: `Regra ${i + 1}`, valor: `${r.entao === 'recusar' ? 'não deixa gravar' : 'avisa'} quando ${quando(r.quando, vivos)}: ${r.mensagem}${r.campo ? ` (mostra em ${nome(r.campo)})` : ''}` })),
    ...(d.integracoes ?? []).map((/** @type {any} */ x, /** @type {number} */ i) => ({ rotulo: `Ligação ${i + 1}`, valor: ligacaoEmPalavras(x, nome, vivos) })),
    ...(d.grupos_acesso?.length ? [{ rotulo: 'Grupos de quem vê', valor: `${d.grupos_acesso.map((/** @type {any} */ g) => g.nome).join(', ')}; quem entra em cada um você escolhe no MAK Studio` }] : []),
    ...(Array.isArray(secoes) && secoes.length ? [{ rotulo: 'Partes do formulário', valor: partesDoFormulario(secoes, nome, vale) }] : []),
    ...listaEmPalavras(d.telas?.listagem, nome, d, vale),
    ...(d.titulo?.length ? [{ rotulo: 'Nome de cada lançamento', valor: d.titulo.map(nome).join(' · ') }] : []),
    { rotulo: 'Sem internet', valor: semInternetEmPalavras(d) },
  ];
};
/** @param {any} d @returns {Linha[]} */
export const resumirModulo = (d) => [
  { rotulo: 'Nome', valor: String(d.nome ?? '') },
  ...camposVivos(d).map((c) => ({ rotulo: String(c.rotulo ?? c.id), valor: campoEmPalavras(c, d.campos, d.grupos_acesso) })),
  ...partesDoModulo(d),
];
/** Partes que a comparação cita e o cartão já mostra em linha própria. @type {Readonly<Record<string, readonly string[]>>} */
const JA_NO_CARTAO = Object.freeze({
  nome: ['Nome'], descricao: ['Descrição'], titulo: ['Nome de cada lançamento'], regras: ['Regra'], integracoes: ['Ligação'], fluxo: ['Confirmação'], etapas: ['Etapas'], offline: ['Sem internet'], grupos_acesso: ['Grupos de quem vê'],
  telas: ['Partes do formulário', 'Colunas da lista', 'Ordem da lista', 'Filtros à mão', 'Totais no pé', 'Lista ', 'Quadro por', 'Calendário por'],
});

/** Campo por campo, pelo id: trocar o nome de um campo não parece tirar um e pôr outro. @param {any} antes @param {any} depois @returns {Linha[]} */
export const mudancasDosCampos = (antes, depois) => {
  const velhos = new Map(camposVivos(antes).map((c) => [c.id, c]));
  const novos = new Set(camposVivos(depois).map((c) => c.id));
  /** @type {Linha[]} */
  const campos = [];
  for (const c of camposVivos(depois)) {
    const a = velhos.get(c.id);
    const agora = campoEmPalavras(c, depois.campos, depois.grupos_acesso);
    if (!a) { campos.push({ rotulo: c.rotulo, valor: `campo novo: ${agora}` }); continue; }
    const era = campoEmPalavras(a, antes.campos, antes.grupos_acesso);
    if (a.rotulo !== c.rotulo) campos.push({ rotulo: a.rotulo, valor: `passa a se chamar ${c.rotulo}` });
    if (era !== agora) campos.push({ rotulo: c.rotulo, valor: `${era} → ${agora}` });
    // O que muda dentro dos itens é dito campo a campo: um obrigatório que nasce ali não é "aparência".
    const nosItens = c.tipo === 'subtabela' && a.tipo === 'subtabela' ? mudancasDosCampos(a, c) : [];
    campos.push(...nosItens.map((l) => ({ rotulo: `${c.rotulo}: ${l.rotulo}`, valor: l.valor })));
    if (!nosItens.length && era === agora && a.rotulo === c.rotulo && !iguais(a, c)) campos.push({ rotulo: c.rotulo, valor: 'muda só na aparência ou no preenchimento' });
  }
  for (const a of velhos.values()) if (!novos.has(a.id)) campos.push({ rotulo: a.rotulo, valor: 'sai do formulário; o que já foi lançado continua guardado' });
  return campos;
};
/** @param {any} antes @param {any} depois @returns {Linha[]} */
export const mudancasDoModulo = (antes, depois) => {
  const partes = mudancasDoResumo([{ rotulo: 'Nome', valor: String(antes.nome ?? '') }, ...partesDoModulo(antes)], [{ rotulo: 'Nome', valor: String(depois.nome ?? '') }, ...partesDoModulo(depois)]);
  const mostrou = (/** @type {string} */ codigo) => Object.hasOwn(JA_NO_CARTAO, codigo) && partes.some((l) => JA_NO_CARTAO[codigo].some((r) => l.rotulo.startsWith(r)));
  // O que não tem linha própria aparece pelo nome: nada muda sem a pessoa ver.
  const resto = compararVersoes(antes, depois).filter((m) => m.campo === null && !mostrou(m.codigo)).map((m) => ({ rotulo: 'Também', valor: m.mensagem }));
  return [...mudancasDosCampos(antes, depois), ...partes, ...resto];
};

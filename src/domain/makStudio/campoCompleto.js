/**
 * MAK Studio (D-PROD-782) — o campo completo montado pela tela: valor inicial, limites, unidade, opções com cor, quem vê e o que a
 * lista faz com ele. Aqui só se traduz a escolha da pessoa para as alterações da lista fechada e de volta; quem confere é o núcleo.
 */
import { paraTextoDeEdicao } from '@/lib/dinheiroDecimal';
import { t } from '@/lib/i18n';
import { lerNumero } from './lerNumero';
import { mudarLista, sentidosDaOrdem } from './lista';
import { CASAS_DA_CONTA, gruposHerdados } from './montagem';
import { LIMITES, iguais, novoIdDe, semAcento } from '../../../compartilhado/makStudio/constantes.js';
import { camposVivos } from '../../../compartilhado/makStudio/definicao.js';
import { ondeSeUsa } from '../../../compartilhado/makStudio/ondeSeUsa.js';
import { camposDaBusca } from '../../../compartilhado/makStudio/registro.js';
import { campoAutomatico, casasDoCampo, ehDocumento, grandezaDoCampo, lerValor, tipoDe, unidadeDoCampo, vazio } from '../../../compartilhado/makStudio/tipos.js';
import { GRANDEZAS, UNIDADES, unidadeEscrita } from '../../../compartilhado/plataforma/grandezas.js';

/** @typedef {Record<string, any>} Campo @typedef {Record<string, any>} Definicao */
/** @typedef {{ chave: string, id?: string, rotulo: string, cor?: string, inativa?: boolean }} OpcaoNaTela `chave`: o id da que já existe; a nova ainda não tem um */

const base = (/** @type {Campo} */ c) => String(tipoDe(c.tipo)?.base);
export const temOpcoes = (/** @type {Campo} */ c) => ['opcao', 'opcoes'].includes(base(c));
/** O número guardado, inteiro: arredondar aqui mudaria o que a pessoa não mexeu. @param {any} n */
const naEdicao = (n) => (vazio(n) ? '' : paraTextoDeEdicao(String(n), undefined, { casasMax: CASAS_DA_CONTA }));

/* ── A unidade ────────────────────────────────────────────────────────────────────────────────────────────── */

const semSinal = (/** @type {string} */ u) => u.replace('²', '2').replace('³', '3');
/** Dinheiro e percentual já dizem a sua; a conta sai na unidade dos campos que usa. */
const SEM_UNIDADE = ['monetario', 'percentual', 'formula', 'totalizador'];
const daGrandeza = (/** @type {string} */ g) => [GRANDEZAS[/** @type {keyof typeof GRANDEZAS} */ (g)], ...Object.keys(UNIDADES[g] ?? {})].map((u) => ({ value: `${g}:${u}`, label: unidadeEscrita(u) }));
/** "massa:t", ou vazio para o número puro. @param {Campo} c */
const unidadeNaTela = (c) => { const g = grandezaDoCampo(/** @type {any} */ (c)); return typeof g === 'string' ? `${g}:${semSinal(String(unidadeDoCampo(/** @type {any} */ (c))))}` : ''; };
/** As unidades que servem ao campo; nenhuma quando não há o que escolher. @param {Campo} c @returns {Array<{ value: string, label: string }>} */
export const unidadesDoCampo = (c) => {
  const g = grandezaDoCampo(/** @type {any} */ (c));
  if (base(c) !== 'numero' || SEM_UNIDADE.includes(c.tipo) || (g !== null && typeof g !== 'string')) return [];
  const doTipo = tipoDe(c.tipo)?.grandeza;
  const lista = doTipo ? daGrandeza(doTipo) : [{ value: '', label: t('studio.semUnidade', 'Sem unidade') }, ...Object.keys(GRANDEZAS).filter((x) => x !== 'dinheiro').flatMap(daGrandeza)];
  const atual = unidadeNaTela(c);
  // Saca, alqueire: veio da conversa ou de um modelo, e continua.
  return lista.some((o) => o.value === atual) ? lista : [...lista, { value: atual, label: String(unidadeDoCampo(/** @type {any} */ (c))) }];
};
/** @param {Campo} c @param {string} escolhida */
const guardarUnidade = (c, escolhida) => {
  const [grandeza, unidade] = escolhida.split(':');
  const doTipo = tipoDe(c.tipo)?.grandeza;
  const escrita = unidade ? unidadeEscrita(unidade) : null;
  if (!doTipo) return { grandeza: grandeza || null, unidade: escrita };
  return { unidade: unidade === semSinal(String(unidadeDoCampo({ tipo: c.tipo }))) ? null : escrita };
};

/* ── O que cada campo aceita ──────────────────────────────────────────────────────────────────────────────── */

/** Os valores iniciais que se resolvem na hora de lançar. */
const ESPECIAIS = ['hoje', 'agora', 'usuario_atual'];
/** Com que o campo pode começar, além de vazio. O valor de uma opção leva "op:" na frente, para nunca se confundir. */
const COMECA_COM = {
  texto: ['#fixo'], texto_longo: ['#fixo'], numero: ['#fixo'], data: ['hoje', '#fixo'], hora: ['agora', '#fixo'], data_hora: ['agora'], logico: ['sim', 'nao'],
};
const NOME_DO_COMECO = /** @type {Record<string, string>} */ ({
  get '#fixo'() { return t('studio.umValorFixo', 'Um valor fixo'); }, get hoje() { return t('studio.oDiaDeHoje', 'O dia de hoje'); }, get agora() { return t('studio.aHoraDeAgora', 'A hora de agora'); },
  get sim() { return t('common.sim', 'Sim'); }, get nao() { return t('common.nao', 'Não'); }, get usuario_atual() { return t('studio.quemEstaUsando', 'Quem está usando'); },
  get '#como'() { return t('studio.comoEsta', 'Como está hoje'); },
});
/** @param {Campo} c @param {ReadonlyArray<OpcaoNaTela>} opcoes @param {string} atual @returns {Array<{ value: string, label: string }>} vazia = o campo não tem valor inicial; as várias escolhas se marcam à parte */
export const comecosDoCampo = (c, opcoes, atual) => {
  if (campoAutomatico(/** @type {any} */ (c)) || c.copiado_de) return [];
  const ops = base(c) === 'opcao' ? opcoes.filter((o) => o.inativa !== true && o.rotulo.trim()).map((o) => ({ value: `op:${o.chave}`, label: o.rotulo.trim() }))
    : [...(COMECA_COM[/** @type {keyof typeof COMECA_COM} */ (base(c))] ?? []), ...(c.tipo === 'vinculo' && c.alvo === 'usuario' ? ['usuario_atual'] : []), ...(atual === '#como' ? ['#como'] : [])].map((value) => ({ value, label: NOME_DO_COMECO[value] }));
  return ops.length ? [{ value: '', label: t('studio.vazio', 'Vazio') }, ...ops] : [];
};
/** O que os ajustes mostram para este campo. @param {Campo} c */
export const oQueCabe = (c) => {
  const [b, sozinho] = [base(c), campoAutomatico(/** @type {any} */ (c))];
  return {
    varias: b === 'opcoes', limites: ['numero', 'data'].includes(b) && !sozinho, casas: b === 'numero' && (tipoDe(c.tipo)?.casas !== 0 || casasDoCampo(/** @type {any} */ (c)) !== 0),
    letras: b === 'texto' || b === 'texto_longo', fotos: c.tipo === 'foto' || ehDocumento(/** @type {any} */ (c)), leitura: !sozinho && !c.copiado_de && !['arquivos', 'gps', 'linhas'].includes(b), multiplo: c.tipo === 'vinculo',
    condicao: !sozinho && !c.copiado_de, filtro: Boolean(tipoDe(c.tipo)?.indice), ordem: Boolean(tipoDe(c.tipo)?.indice) && !['opcoes', 'logico'].includes(b), busca: ['texto', 'texto_longo', 'opcao', 'opcoes', 'vinculo', 'data', 'numero'].includes(b),
  };
};
/** Uma conta, uma cópia, uma regra ou outro módulo lê um valor só deste campo. @param {Definicao} def @param {string} id */
export const leUmValorSo = (def, id) => { const u = ondeSeUsa(def, id); return u.campos.length > 0 || u.regras.length > 0 || u.aprovacao || u.integracoes.length > 0; };

/* ── Ida e volta ──────────────────────────────────────────────────────────────────────────────────────────── */

/** @param {Campo} c @returns {{ inicial: string, valor: string, valores: string[] }} */
const comecoNaTela = (c) => {
  const p = c.padrao;
  const nada = { inicial: '', valor: '', valores: /** @type {string[]} */ ([]) };
  if (vazio(p)) return nada;
  if (ESPECIAIS.includes(p)) return { ...nada, inicial: p };
  if (typeof p === 'boolean') return { ...nada, inicial: p ? 'sim' : 'nao' };
  if (base(c) === 'opcoes') return { ...nada, valores: p };
  if (base(c) === 'opcao') return { ...nada, inicial: `op:${p}` };
  if (typeof p !== 'string' || base(c) === 'data_hora') return { ...nada, inicial: '#como' };
  return { ...nada, inicial: '#fixo', valor: base(c) === 'numero' ? naEdicao(p) : p };
};
/**
 * Os ajustes como a tela os mostra. `busca` nula: a pessoa não mexeu, e vale `entraNaBusca`. @param {Campo} c @param {Definicao|null} def
 */
export const ajustesNaTela = (c, def) => {
  const numero = base(c) === 'numero';
  const limite = (/** @type {any} */ v) => (numero ? naEdicao(v) : String(v ?? ''));
  const listagem = def?.telas?.listagem ?? {};
  return {
    ...comecoNaTela(c), minimo: limite(c.minimo), maximo: limite(c.maximo), casas: numero ? String(casasDoCampo(/** @type {any} */ (c), def?.campos)) : '', unidade: numero ? unidadeNaTela(c) : '',
    letras: c.max_caracteres ? String(c.max_caracteres) : '', fotos: c.limite ? String(c.limite) : '', leitura: c.somente_leitura === true, multiplo: c.multiplo === true, grupo: String(c.grupo_acesso ?? ''), nomeDoGrupo: '',
    filtro: (listagem.filtros_rapidos ?? []).includes(c.id), ordem: Boolean(c.id) && listagem.ordem?.campo === c.id, busca: /** @type {boolean|null} */ (null),
  };
};
/** @typedef {ReturnType<typeof ajustesNaTela>} Ajustes */
/** O grupo que ainda vai ser criado. */
export const GRUPO_NOVO = '#novo';

const inteiroDe = (/** @type {string} */ s) => (/^\d{1,5}$/.test(s.trim()) ? Number(s) : null);
/**
 * O que mudou nos ajustes, como o campo guarda; `null` tira a chave. Não trata o grupo nem a lista, que mexem em outros campos.
 * @param {Campo} c o campo antes, ou só o tipo do que nasce @param {Ajustes} a @param {ReadonlyArray<OpcaoNaTela & { id: string }>} opcoes já com o id de cada uma @param {{ def?: Definicao|null, emUso?: boolean }} [o] `emUso`: já foi publicado
 * @returns {{ dados: Record<string, any> }|{ problema: string }}
 */
export const dadosDosAjustes = (c, a, opcoes, { def = null, emUso = false } = {}) => {
  const antes = ajustesNaTela(c, def);
  const cabe = oQueCabe(c);
  const mudou = (/** @type {keyof Ajustes} */ k) => !iguais(a[k], antes[k]);
  /** @type {Record<string, any>} */ const d = {};
  if (cabe.casas && mudou('casas')) d.casas = Number(a.casas) === tipoDe(c.tipo)?.casas ? null : Number(a.casas);
  if (mudou('unidade') && unidadesDoCampo(c).length) Object.assign(d, guardarUnidade(c, a.unidade));
  const casas = casasDoCampo(/** @type {any} */ ({ ...c, casas: d.casas === undefined ? c.casas : d.casas ?? undefined }));
  const lido = (/** @type {string} */ texto) => (!texto.trim() ? null : base(c) === 'numero' ? lerNumero(texto, casas) ?? undefined : texto.trim());
  for (const k of /** @type {const} */ (['minimo', 'maximo'])) {
    if (!cabe.limites || !mudou(k)) continue;
    const v = lido(a[k]);
    if (v === undefined) return { problema: t('studio.escrevaOLimite', 'Escreva o limite em número.') };
    d[k] = v;
  }
  if (cabe.letras && mudou('letras')) {
    const maximo = base(c) === 'texto' ? LIMITES.textoCurto : LIMITES.textoLongo;
    const n = a.letras.trim() ? inteiroDe(a.letras) : 0;
    if (n === null || n > maximo) return { problema: t('studio.letrasDeAte', 'O máximo de letras vai de 1 a {{maximo}}.', { maximo }) };
    d.max_caracteres = n || null;
  }
  if (cabe.fotos && mudou('fotos')) d.limite = inteiroDe(a.fotos) || null;
  if (cabe.leitura && mudou('leitura')) d.somente_leitura = a.leitura || null;
  if (cabe.multiplo && mudou('multiplo')) d.multiplo = a.multiplo || null;

  const idDe = (/** @type {string} */ chave) => opcoes.find((o) => o.chave === chave && o.inativa !== true)?.id;
  if (temOpcoes(c)) {
    // A opção que saiu da lista não pode continuar sendo o valor inicial.
    const p = base(c) === 'opcoes' ? a.valores.flatMap((x) => idDe(x) ?? []) : idDe(a.inicial.slice(3)) ?? null;
    if (!iguais(vazio(p) ? null : p, c.padrao ?? null)) d.padrao = vazio(p) ? null : p;
  } else if (mudou('inicial') || mudou('valor')) {
    const p = a.inicial === '#fixo' ? lido(a.valor) : a.inicial === 'sim' ? true : a.inicial === 'nao' ? false : a.inicial || null;
    if (p === undefined || (a.inicial === '#fixo' && p === null)) return { problema: t('studio.escrevaOValorInicial', 'Escreva o valor inicial.') };
    // No texto, estas palavras escritas seriam lidas como o dia, a hora ou a pessoa, e o módulo não publicaria.
    if (a.inicial === '#fixo' && ESPECIAIS.includes(String(p))) return { problema: t('studio.inicialNaoServe', 'O valor inicial não serve para este campo. Confira os limites e o tamanho.') };
    if (a.inicial !== '#como') d.padrao = p;
  }

  const pronto = /** @type {any} */ (Object.fromEntries(Object.entries({ ...c, ...d, ...(temOpcoes(c) ? { opcoes } : {}) }).filter(([, v]) => v !== null)));
  if (['casas', 'minimo', 'maximo', 'padrao', 'max_caracteres'].some((k) => Object.hasOwn(d, k))) {
    const serve = (/** @type {any} */ campo, /** @type {any} */ v) => vazio(v) || lerValor(campo, v).ok;
    const solto = { tipo: c.tipo, casas: pronto.casas, minimo: base(c) === 'numero' ? '-99999999999999' : undefined };
    if (cabe.limites && !(serve(solto, pronto.minimo) && serve(solto, pronto.maximo))) return { problema: t('studio.limiteNaoServe', 'O mínimo ou o máximo não serve para este campo. Confira as casas decimais.') };
    if (cabe.limites && !vazio(pronto.minimo) && !lerValor({ ...solto, maximo: pronto.maximo }, pronto.minimo).ok) return { problema: t('studio.minimoAcimaDoMaximo', 'O mínimo é maior que o máximo.') };
    if (!ESPECIAIS.includes(pronto.padrao) && !serve(pronto, pronto.padrao)) return { problema: t('studio.inicialNaoServe', 'O valor inicial não serve para este campo. Confira os limites e o tamanho.') };
  }
  // Quem usa não o preenche: sem valor inicial, ficaria vazio para sempre. O que já está em uso pode ser só fechado.
  if (d.somente_leitura && vazio(pronto.padrao) && !emUso) return { problema: t('studio.leituraPedeInicial', 'Um campo só leitura precisa de um valor inicial. Sem ele, ficaria sempre vazio.') };
  return { dados: Object.fromEntries(Object.entries(d).filter(([k, v]) => !iguais(v, c[k] ?? null))) };
};

/* ── As opções da lista ───────────────────────────────────────────────────────────────────────────────────── */

/** @returns {Array<{ value: string, label: string }>} */
export const coresDaOpcao = () => [
  { value: '', label: t('studio.semCor', 'Sem cor') }, { value: 'verde', label: t('studio.verde', 'Verde') }, { value: 'amarelo', label: t('studio.amarelo', 'Amarelo') },
  { value: 'vermelho', label: t('studio.vermelho', 'Vermelho') }, { value: 'azul', label: t('studio.azul', 'Azul') }, { value: 'cinza', label: t('studio.cinza', 'Cinza') },
];
/** Uma por linha, sem repetir. @param {string} texto @returns {OpcaoNaTela[]} */
export const opcoesDoTexto = (texto) => [...new Set(texto.split('\n').map((x) => x.trim()).filter(Boolean))].map((rotulo) => ({ chave: rotulo, rotulo }));
/** @param {Campo|null} c @returns {OpcaoNaTela[]} */
export const opcoesNaTela = (c) => (c?.opcoes ?? []).map((/** @type {any} */ o) => ({ chave: o.id, id: o.id, rotulo: o.rotulo, ...(o.cor ? { cor: o.cor } : {}), ...(o.inativa === true ? { inativa: true } : {}) }));

/**
 * Confere as opções e dá um id às novas. A nova com o nome de uma retirada traz a retirada de volta: é a mesma coisa para quem já a usou.
 * @param {ReadonlyArray<OpcaoNaTela>} opcoes @param {boolean} nasce o campo ainda não existe: a retirada nem chega a nascer
 * @returns {{ opcoes: Array<OpcaoNaTela & { id: string }> }|{ problema: string }}
 */
export const arrumarOpcoes = (opcoes, nasce) => {
  let lista = opcoes.map((o) => ({ ...o, rotulo: o.rotulo.trim() })).filter((o) => o.id || (o.rotulo && !(nasce && o.inativa)));
  const igual = (/** @type {OpcaoNaTela} */ a, /** @type {OpcaoNaTela} */ b) => a !== b && semAcento(a.rotulo) === semAcento(b.rotulo);
  for (const nova of lista.filter((o) => !o.id && o.inativa !== true)) {
    const antiga = lista.find((o) => o.id && o.inativa && igual(o, nova));
    if (!antiga) continue;
    const { inativa: _, ...volta } = antiga;
    lista = lista.filter((o) => o !== antiga).map((o) => (o === nova ? { ...volta, ...nova, id: antiga.id } : o));
  }
  const vivas = lista.filter((o) => o.inativa !== true);
  if (!vivas.length) return { problema: t('studio.escrevaAsOpcoes', 'Escreva pelo menos uma opção.') };
  if (vivas.some((o) => !o.rotulo)) return { problema: t('studio.opcaoSemNome', 'Há uma opção sem nome.') };
  const repetida = vivas.find((o) => vivas.some((x) => igual(o, x)));
  if (repetida) return { problema: t('studio.opcaoRepetida', 'A opção "{{opcao}}" está repetida.', { opcao: repetida.rotulo }) };
  const ids = lista.flatMap((o) => o.id ?? []);
  return { opcoes: lista.map((o, i) => { const id = o.id ?? (nasce ? `o_${i + 1}` : novoIdDe(o.rotulo, ids, 'o')); if (!o.id) ids.push(id); return { ...o, id }; }) };
};
/** As opções arrumadas, como alterações do campo que já existe. @param {Campo} campo @param {ReadonlyArray<OpcaoNaTela & { id: string }>} opcoes */
export const alteracoesDasOpcoes = (campo, opcoes) => {
  const antes = /** @type {any[]} */ (campo.opcoes ?? []);
  const novas = opcoes.filter((o) => !antes.some((x) => x.id === o.id));
  const ordem = opcoes.map((o) => o.id);
  return [
    ...novas.map(({ id, rotulo, cor }) => ({ op: 'adicionar_opcao', campo: campo.id, opcao: { id, rotulo, ...(cor ? { cor } : {}) } })),
    ...antes.flatMap((o) => {
      const n = opcoes.find((x) => x.id === o.id);
      const dados = n && { ...(n.rotulo !== o.rotulo ? { rotulo: n.rotulo } : {}), ...((n.cor || null) !== (o.cor ?? null) ? { cor: n.cor || null } : {}), ...((n.inativa === true) !== (o.inativa === true) ? { inativa: n.inativa || null } : {}) };
      return dados && Object.keys(dados).length ? [{ op: 'alterar_opcao', campo: campo.id, opcao: o.id, dados }] : [];
    }),
    ...(iguais(ordem, [...antes, ...novas].map((o) => o.id)) ? [] : [{ op: 'ordenar_opcoes', campo: campo.id, ordem }]),
  ];
};

/* ── O que a lista faz com o campo ────────────────────────────────────────────────────────────────────────── */

/** A busca já alcança este campo? @param {Definicao} def @param {Campo} c */
export const entraNaBusca = (def, c) => { const id = c.id ?? ' novo'; return camposDaBusca({ ...def, campos: [...(def.campos ?? []).filter((/** @type {Campo} */ x) => x.id !== id), { ...c, id }] }).some((x) => x.id === id); };
/**
 * A busca procura nos campos marcados; sem nenhum marcado, em todos os de texto. Por isso marcar o primeiro marca junto os que já
 * entravam. Tirar o único marcado volta aos de sempre, sem ele: uma busca que não acha nada não serve. @param {Definicao} def @param {string} id @param {boolean} entra
 */
const mudarBusca = (def, id, entra) => {
  const vivos = camposVivos(def);
  const c = vivos.find((x) => x.id === id);
  const hoje = camposDaBusca(def);
  if (!c || hoje.includes(c) === entra) return [];
  const por = (/** @type {Campo} */ x, /** @type {boolean|null} */ pesquisa) => ({ op: 'alterar_campo', campo: x.id, dados: { pesquisa } });
  const marcados = vivos.filter((x) => x.pesquisa === true);
  if (!entra) return [por(c, marcados.some((x) => x !== c) ? null : false)];
  if (marcados.length) return [por(c, true)];
  return base(c) === 'numero' ? [...hoje, c].map((x) => por(x, true)) : [por(c, null)];
};
/**
 * Filtro rápido, ordem e busca, depois que o campo já está na definição. @param {Definicao} def @param {string} id @param {Ajustes} a
 * @returns {{ alteracoes: any[] }|{ problema: string }}
 */
export const alteracoesDaLista = (def, id, a) => {
  const listagem = def.telas?.listagem ?? {};
  const c = /** @type {Campo} */ (camposVivos(def).find((x) => x.id === id));
  const cabe = oQueCabe(c);
  const rapidos = /** @type {string[]} */ (listagem.filtros_rapidos ?? []);
  const ordena = a.ordem && cabe.ordem && c.multiplo !== true;
  /** @type {Record<string, any>} */ const dados = {};
  if (cabe.filtro && a.filtro !== rapidos.includes(id)) dados.filtros_rapidos = def.campos.map((/** @type {Campo} */ x) => String(x.id)).filter((/** @type {string} */ x) => (x === id ? a.filtro : rapidos.includes(x)));
  if (ordena !== (listagem.ordem?.campo === id)) dados.ordem = ordena ? { campo: id, direcao: sentidosDaOrdem(def, id)[0].value } : null;
  const r = Object.keys(dados).length ? mudarLista(def, dados) : { alteracoes: [] };
  return 'problema' in r ? r : { alteracoes: [...r.alteracoes, ...(cabe.busca && !c.grupo_acesso && a.busca !== null ? mudarBusca(def, id, a.busca) : [])] };
};

/* ── Quem vê ──────────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * O campo com o grupo pedido, e os que o usam junto: valor restrito não pode escapar por conta, condição ou nome do registro. Quem
 * tinha o grupo antigo por causa dele acompanha a troca; abrir o campo não abre os outros sozinho.
 * @param {Definicao} def @param {Campo} campo como vai ficar, sem o grupo @param {string} pedido vazio = todos @param {string} antes o grupo que tinha
 * @returns {{ grupo: string, outros: Record<string, string> }|{ problema: string }}
 */
export const quemVeDepois = (def, campo, pedido, antes) => {
  if (pedido && (def.titulo ?? []).includes(campo.id)) return { problema: t('studio.nomeNaoSeRestringe', '"{{campo}}" faz parte do nome do registro, que todos veem. Tire-o do nome, em Lista, antes de restringir.', { campo: campo.rotulo }) };
  const novo = { ...campo, grupo_acesso: pedido || undefined };
  const proprio = gruposHerdados(def, novo);
  if ('problema' in proprio) return proprio;
  const { [campo.id]: herdado, ...outros } = proprio.grupos;
  if (!pedido || pedido === antes) return { grupo: herdado ?? pedido, outros };

  const originais = [...(def.campos ?? []).filter((/** @type {Campo} */ x) => x.id !== campo.id), novo];
  /** @type {Set<string>} */ const usam = new Set();
  const seguir = (/** @type {string} */ id) => { for (const x of ondeSeUsa({ ...def, campos: originais }, id).campos) if (x.id !== campo.id && !usam.has(x.id)) { usam.add(x.id); seguir(x.id); } };
  seguir(campo.id);
  let campos = originais.map((x) => (usam.has(x.id) && antes && x.grupo_acesso === antes ? { ...x, grupo_acesso: undefined } : x));
  for (const id of usam) {
    const r = gruposHerdados({ ...def, campos }, /** @type {Campo} */ (campos.find((x) => x.id === id)));
    if ('problema' in r) return r;
    campos = campos.map((x) => (r.grupos[x.id] ? { ...x, grupo_acesso: r.grupos[x.id] } : x));
  }
  return { grupo: pedido, outros: Object.fromEntries(campos.flatMap((x) => (x.grupo_acesso && x.id !== campo.id && x.grupo_acesso !== originais.find((o) => o.id === x.id)?.grupo_acesso ? [[x.id, x.grupo_acesso]] : []))) };
};
/** Retirar o grupo abre os campos dele para todos. O já retirado do formulário continua fechado: quem o trouxer de volta decide. @param {Definicao} def @param {string} id */
export const retirarGrupo = (def, id) => [
  ...camposVivos(def).filter((c) => c.grupo_acesso === id).map((c) => ({ op: 'alterar_campo', campo: c.id, dados: { grupo_acesso: null } })), { op: 'remover_grupo', id },
];
/** Traz o campo de volta; se o grupo dele já não existe, o grupo volta junto, para o que estava guardado não se abrir a todos. @param {Definicao} def @param {Campo} c */
export const trazerDeVolta = (def, c) => [
  ...(c.grupo_acesso && !(def.grupos_acesso ?? []).some((/** @type {any} */ g) => g.id === c.grupo_acesso) ? [{ op: 'definir_grupo', item: { id: c.grupo_acesso, nome: t('studio.grupoDe', 'Acesso a {{campo}}', { campo: c.rotulo }).slice(0, LIMITES.nome) } }] : []),
  { op: 'reativar_campo', campo: c.id },
];
export const MAXIMO_DE_GRUPOS = 10;
/** O grupo novo, com o nome dado. @param {Definicao} def @param {string} nome @returns {{ item: { id: string, nome: string } }|{ problema: string }} */
export const grupoNovo = (def, nome) => {
  const grupos = /** @type {any[]} */ (def.grupos_acesso ?? []);
  if (!nome.trim()) return { problema: t('studio.digaONomeDoGrupo', 'Diga o nome do grupo.') };
  if (grupos.some((g) => semAcento(g.nome) === semAcento(nome))) return { problema: t('studio.jaExisteOGrupo', 'Já existe o grupo "{{grupo}}".', { grupo: nome.trim() }) };
  // O id leva um sorteio: com o de um grupo já retirado, quem o tinha em Permissões ganharia o novo sem ninguém dar.
  return { item: { id: novoIdDe(`${nome.trim().slice(0, 24)} ${Math.random().toString(36).slice(2, 7)}`, grupos.map((g) => g.id), 'g'), nome: nome.trim() } };
};

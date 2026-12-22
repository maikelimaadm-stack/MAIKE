import { t, textoEmPortugues } from "@/lib/i18n";
import { mostrarGravado } from "@/lib/i18n/gravados";
/**
 * Regras puras do Lote Operacional e agrupamento visual do rebanho (D-PROD-508).
 *
 * Sem React, sem rede: compartilhado entre VistaResumo, RenomearLoteForm,
 * ConfiguracoesGerais, PainelResumoRebanho e testes unitários/smoke.
 */

export const NOME_LOTE_MAX = 120;
export const SEM_LOTE_ROTULO = 'Sem lote';
export const SEM_IDENTIFICADOR_ROTULO = 'Sem identificador';
/** Os dois rótulos no idioma da tela (as constantes acima são o português deles). */
export const rotuloSemLote = () => t("livestock.semLote", "Sem lote");
export const rotuloSemIdentificador = () => t("livestock.semIdentificador", "Sem identificador");
const SEM_LOTE_RESERVADO = 'SEM LOTE';

export const VISUALIZACOES_REBANHO = Object.freeze(['por_lote', 'por_categoria', 'por_identificador']);
export const VISUALIZACAO_REBANHO_PADRAO = 'por_lote';

export const OPCOES_VISUALIZACAO_REBANHO = Object.freeze([
  {
    valor: 'por_lote',
    get rotulo() { return t("livestock.porLote2", "Por lote"); },
    get descricao() { return t("livestock.agrupaOsAnimaisPeloLoteOperacionalEx", "Agrupa os animais pelo lote operacional (ex.: LOTE 13, LOTE 14 e Sem lote), detalhando categoria e identificador."); },
  },
  {
    valor: 'por_categoria',
    get rotulo() { return t("livestock.porCategoria2", "Por categoria"); },
    get descricao() { return t("livestock.agrupaPelaCategoriaDosAnimaisExibindoO", "Agrupa pela categoria dos animais, exibindo o lote e o identificador de cada grupo."); },
  },
  {
    valor: 'por_identificador',
    get rotulo() { return t("livestock.porIdentificador", "Por identificador"); },
    get descricao() { return t("livestock.agrupaPeloIdentificadorOperacionalExEmEngorda", "Agrupa pelo identificador operacional (ex.: EM ENGORDA, QUARENTENA e Sem identificador), somando sem duplicação."); },
  },
]);

/** @param {string} texto */
const temCaractereInvalido = (texto) => {
  for (let i = 0; i < texto.length; i += 1) {
    const code = texto.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
    if (code >= 0xd800 && code <= 0xdbff) {
      const prox = i + 1 < texto.length ? texto.charCodeAt(i + 1) : 0;
      if (prox < 0xdc00 || prox > 0xdfff) return true;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
};

/** @param {unknown} v */
export const normalizarChaveTexto = (v) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();

/**
 * Espelho exato da validação do servidor (`loteOperacionalRegras.js`).
 * @param {unknown} bruto
 * @returns {{ ok: boolean, nome: string|null, nomeNormalizado: string|null, motivo: string|null, mensagem: string|null }}
 */
export const validarENormalizarNomeLote = (bruto) => {
  if (typeof bruto !== 'string') {
    return { ok: false, nome: null, nomeNormalizado: null, motivo: 'obrigatorio', mensagem: t("livestock.informeONomeDoLote", "Informe o nome do lote.") };
  }
  if (temCaractereInvalido(bruto)) {
    return { ok: false, nome: null, nomeNormalizado: null, motivo: 'caractere_invalido', mensagem: t("livestock.oNomeDoLoteContemCaracteresInvalidos", "O nome do lote contém caracteres inválidos.") };
  }
  const nome = bruto.replace(/\s+/g, ' ').trim();
  if (!nome) {
    return { ok: false, nome: null, nomeNormalizado: null, motivo: 'vazio', mensagem: t("livestock.oNomeDoLoteNaoPodeFicar", "O nome do lote não pode ficar vazio.") };
  }
  if (nome.length > NOME_LOTE_MAX) {
    return { ok: false, nome: null, nomeNormalizado: null, motivo: 'muito_longo', mensagem: t("livestock.oNomeDoLoteDeveTerNo", "O nome do lote deve ter no máximo {{NOME_LOTE_MAX}} caracteres.", { NOME_LOTE_MAX }) };
  }
  const nomeNormalizado = normalizarChaveTexto(nome);
  if (!nomeNormalizado) {
    return { ok: false, nome: null, nomeNormalizado: null, motivo: 'vazio', mensagem: t("livestock.oNomeDoLoteNaoPodeFicar", "O nome do lote não pode ficar vazio.") };
  }
  if (nomeNormalizado === SEM_LOTE_RESERVADO) {
    return { ok: false, nome: null, nomeNormalizado: null, motivo: 'nome_reservado', mensagem: t("livestock.semLoteEReservadoParaAnimaisSem", "\"Sem lote\" é reservado para animais sem lote operacional.") };
  }
  return { ok: true, nome, nomeNormalizado, motivo: null, mensagem: null };
};

/**
 * Normaliza a preferência visual da fazenda (fallback seguro para `'por_lote'`).
 * @param {unknown} valor
 * @returns {'por_lote' | 'por_categoria' | 'por_identificador'}
 */
export const normalizarVisualizacaoRebanho = (valor) => {
  const limpo = typeof valor === 'string' ? valor.trim().toLowerCase() : '';
  return VISUALIZACOES_REBANHO.includes(limpo)
    ? /** @type {'por_lote' | 'por_categoria' | 'por_identificador'} */ (limpo)
    : VISUALIZACAO_REBANHO_PADRAO;
};

/** Extrai o lote operacional de uma posição (crua ou `LoteVm`). @param {any} p */
export const loteDaPosicao = (p) => {
  const raw = p?.raw ?? p;
  const id = typeof raw?.lote_operacional_id === 'string' && raw.lote_operacional_id.trim()
    ? raw.lote_operacional_id.trim()
    : (typeof p?.loteOperacionalId === 'string' && p.loteOperacionalId.trim() ? p.loteOperacionalId.trim() : null);
  const nomeBruto = raw?.lote_operacional_nome ?? p?.loteOperacionalNome ?? null;
  const nome = id && typeof nomeBruto === 'string' && nomeBruto.trim() ? nomeBruto.trim() : rotuloSemLote();
  return { id, nome, semLote: !id };
};

/** Extrai o identificador operacional de uma posição (crua ou `LoteVm`). @param {any} p */
export const identificadorDaPosicao = (p) => {
  const raw = p?.raw ?? p;
  const siglaRaw = raw?.identificador_sigla ?? (p?.ident?.sigla && p.ident.sigla !== '—' ? p.ident.sigla : null);
  const nomeRaw = raw?.identificador_nome ?? (p?.ident?.identificador && p.ident.identificador !== '—' ? p.ident.identificador : null);
  const corRaw = raw?.identificador_cor ?? p?.ident?.identificadorCor ?? null;
  const sigla = typeof siglaRaw === 'string' && siglaRaw.trim() ? siglaRaw.trim().toUpperCase() : null;
  const nome = typeof nomeRaw === 'string' && nomeRaw.trim() ? nomeRaw.trim().toUpperCase() : null;
  const chave = sigla || nome || '';
  const rotulo = nome || sigla || rotuloSemIdentificador();
  return {
    chave: chave || '__sem_identificador__',
    rotulo,
    sigla,
    nome,
    cor: typeof corRaw === 'string' && corRaw.trim() ? corRaw.trim() : null,
    semIdentificador: !chave,
  };
};

/** Cabeças da posição (crua ou `LoteVm`). @param {any} p */
const cabecasDe = (p) => {
  const n = Number(p?.cab ?? p?.quantidade_cabecas ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** Peso médio (kg) da posição (crua ou `LoteVm`). @param {any} p */
const pesoDe = (p) => {
  const v = p?.peso ?? p?.peso_medio_kg ?? null;
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Categoria legível da posição (crua ou `LoteVm`). @param {any} p */
const categoriaDe = (p) => {
  const raw = p?.raw ?? p;
  const c = p?.categoria && p.categoria !== '—'
    ? String(p.categoria)
    : String(raw?.categoria_manejo_nome || raw?.categoria || t("common.semCategoria", "Sem categoria"));
  return c.trim() || t("common.semCategoria", "Sem categoria");
};

/**
 * Agrupa posições/grupos do pasto conforme a preferência visual (`por_lote` | `por_categoria` | `por_identificador`).
 * Garantia matemática: cada posição aparece em EXATAMENTE UM grupo; a soma de `cab` entre todos os grupos é
 * estritamente igual à soma de `cab` da lista de entrada (zero duplicação, zero perda).
 *
 * @template T
 * @param {T[]} posicoes
 * @param {'por_lote' | 'por_categoria' | 'por_identificador'} [modo]
 * @returns {Array<{
 *   chave: string,
 *   titulo: string,
 *   vazio?: boolean,
 *   cor?: string|null,
 *   loteId?: string|null,
 *   cab: number,
 *   pesoMedio: number|null,
 *   itens: T[],
 * }>}
 */
export const agruparPosicoesDoRebanho = (posicoes, modo = VISUALIZACAO_REBANHO_PADRAO) => {
  const modoNorm = normalizarVisualizacaoRebanho(modo);
  const lista = Array.isArray(posicoes) ? posicoes : [];
  /** @type {Map<string, { chave: string, titulo: string, vazio: boolean, cor: string|null, loteId: string|null, itens: T[] }>} */
  const mapa = new Map();

  for (const item of lista) {
    let chave;
    let titulo;
    let vazio = false;
    let cor = null;
    let loteId = null;

    if (modoNorm === 'por_lote') {
      const lote = loteDaPosicao(item);
      chave = lote.id ? `lote:${lote.id}` : 'lote:__sem_lote__';
      titulo = lote.nome;
      vazio = lote.semLote;
      loteId = lote.id;
    } else if (modoNorm === 'por_categoria') {
      const cat = categoriaDe(item);
      chave = `cat:${normalizarChaveTexto(cat) || '__sem_categoria__'}`;
      titulo = cat;
      vazio = !normalizarChaveTexto(cat) || normalizarChaveTexto(textoEmPortugues(cat)) === 'SEM CATEGORIA';
    } else {
      const ident = identificadorDaPosicao(item);
      chave = `ident:${ident.chave}`;
      titulo = ident.rotulo;
      vazio = ident.semIdentificador;
      cor = ident.cor;
    }

    let grupo = mapa.get(chave);
    if (!grupo) {
      grupo = { chave, titulo, vazio, cor, loteId, itens: [] };
      mapa.set(chave, grupo);
    } else if (!grupo.cor && cor) {
      grupo.cor = cor;
    }
    grupo.itens.push(item);
  }

  return [...mapa.values()]
    .sort((a, b) => {
      if (a.vazio !== b.vazio) return a.vazio ? 1 : -1;
      return a.titulo.localeCompare(b.titulo, 'pt-BR', { numeric: true, sensitivity: 'base' });
    })
    .map((g) => {
      let cab = 0;
      let somaPeso = 0;
      let cabComPeso = 0;
      for (const it of g.itens) {
        const c = cabecasDe(it);
        const p = pesoDe(it);
        cab += c;
        if (p !== null && c > 0) {
          somaPeso += p * c;
          cabComPeso += c;
        }
      }
      return {
        chave: g.chave,
        titulo: g.titulo,
        vazio: g.vazio,
        cor: g.cor,
        loteId: g.loteId,
        cab,
        pesoMedio: cabComPeso > 0 ? somaPeso / cabComPeso : null,
        itens: g.itens,
      };
    });
};

/**
 * Chave real de identidade da categoria de uma posição:
 * usa `cm:<categoria_manejo_id>` quando disponível (distinguindo duas categorias de manejo
 * que compartilham a mesma categoria oficial) e faz fallback para `cat:<OFICIAL>`.
 * @param {any} p
 */
export const chaveCategoriaDaPosicao = (p) => {
  const raw = p?.raw ?? p;
  const cmId = String(raw?.categoria_manejo_id ?? p?.categoria_manejo_id ?? '').trim();
  if (cmId) return `cm:${cmId}`;
  const catOficial = String(raw?.categoria || p?.categoria || '').trim();
  return catOficial ? `cat:${normalizarChaveTexto(catOficial)}` : '';
};

/**
 * Resume as categorias reais de um conjunto de posições do mesmo lote no escopo escolhido,
 * usando identidade real (`cm:<categoria_manejo_id>` ou `cat:<OFICIAL>`) para nunca misturar
 * duas categorias de manejo distintas com a mesma categoria oficial, agrupando subdivisões
 * de identificador/sexo sem apagá-las.
 *
 * @param {any[]} posicoes
 * @returns {Array<{ categoria: string, rotulo: string, categoriaManejoId: string|null, categoriaIdentidade: string, categoriaChave: string, cabecas: number, posicoesCount: number, subdivisoes: string[] }>}
 */
export const categoriasDoLoteNoEscopo = (posicoes) => {
  /** @type {Map<string, { categoria: string, rotulo: string, categoriaManejoId: string|null, categoriaIdentidade: string, categoriaChave: string, cabecas: number, posicoesCount: number, subdivisoes: Set<string> }>} */
  const mapa = new Map();
  for (const p of Array.isArray(posicoes) ? posicoes : []) {
    const raw = p?.raw ?? p;
    const catOficial = String(raw?.categoria || p?.categoria || '').trim();
    const cmId = String(raw?.categoria_manejo_id ?? p?.categoria_manejo_id ?? '').trim() || null;
    const cmNome = String(raw?.categoria_manejo_nome ?? p?.categoria_manejo_nome ?? '').trim() || null;
    const identidade = chaveCategoriaDaPosicao(p);
    if (!identidade) continue;
    const rotulo = cmNome || mostrarGravado(catOficial, 'categoria');
    const chaveOficial = normalizarChaveTexto(catOficial || rotulo);
    let item = mapa.get(identidade);
    if (!item) {
      item = {
        categoria: catOficial || rotulo,
        rotulo,
        categoriaManejoId: cmId,
        categoriaIdentidade: identidade,
        categoriaChave: chaveOficial,
        cabecas: 0,
        posicoesCount: 0,
        subdivisoes: new Set(),
      };
      mapa.set(identidade, item);
    }
    item.cabecas += cabecasDe(p);
    item.posicoesCount += 1;
    const ident = identificadorDaPosicao(p);
    const sexo = mostrarGravado(String(raw?.sexo ?? p?.sexo ?? '').trim()) || null;
    const rotuloSub = [sexo, ident.semIdentificador ? rotuloSemIdentificador() : ident.rotulo].filter(Boolean).join(' · ');
    if (rotuloSub) item.subdivisoes.add(rotuloSub);
  }
  return [...mapa.values()]
    .sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR', { numeric: true, sensitivity: 'base' }))
    .map((c) => ({
      categoria: c.categoria,
      rotulo: c.rotulo,
      categoriaManejoId: c.categoriaManejoId,
      categoriaIdentidade: c.categoriaIdentidade,
      categoriaChave: c.categoriaChave,
      cabecas: c.cabecas,
      posicoesCount: c.posicoesCount,
      subdivisoes: [...c.subdivisoes].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    }));
};

/**
 * Aplica nomes atualizados do catálogo `LoteOperacional` sobre posições em cache
 * (sincronização incremental entre aparelhos após renomeação integral, sem reconstruir o ledger).
 * @param {any[]} posicoes
 * @param {Array<{ id: string, nome: string }>} catalogoLotes
 */
export const aplicarNomesDeLotesOperacionais = (posicoes, catalogoLotes) => {
  if (!Array.isArray(posicoes)) return [];
  if (!Array.isArray(catalogoLotes) || !catalogoLotes.length) return posicoes;
  const mapa = new Map(catalogoLotes.filter((l) => l && l.id && l.nome).map((l) => [String(l.id), String(l.nome)]));
  if (!mapa.size) return posicoes;
  let mudou = false;
  const atualizadas = posicoes.map((p) => {
    const loteId = String(p?.lote_operacional_id ?? '').trim();
    if (!loteId || !mapa.has(loteId)) return p;
    const nomeNovo = mapa.get(loteId);
    if (p.lote_operacional_nome === nomeNovo) return p;
    mudou = true;
    return { ...p, lote_operacional_nome: nomeNovo };
  });
  return mudou ? atualizadas : posicoes;
};

/**
 * Mescla um lote incremental (`updated_after`) no catálogo local de lotes operacionais por `id`.
 * @param {Array<{ id: string, nome: string, updated_date?: string }>} atual
 * @param {Array<{ id: string, nome: string, updated_date?: string }>} delta
 */
export const mesclarCatalogoLotesOperacionais = (atual, delta) => {
  const mapa = new Map();
  for (const item of Array.isArray(atual) ? atual : []) {
    if (item?.id) mapa.set(String(item.id), item);
  }
  for (const item of Array.isArray(delta) ? delta : []) {
    if (item?.id) mapa.set(String(item.id), { ...(mapa.get(String(item.id)) || {}), ...item });
  }
  return [...mapa.values()].sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR', { numeric: true, sensitivity: 'base' }));
};

/**
 * Calcula a prévia objetiva da operação de lote antes do envio ao servidor.
 *
 * @param {{
 *   posicoesEscopo: any[],
 *   posicoesFazenda?: any[],
 *   loteOrigemId: string|null,
 *   loteOrigemNome?: string|null,
 *   modoCategorias: 'todas'|'selecionadas',
 *   categoriasSelecionadas?: string[],
 *   categoriasManejoSelecionadas?: string[],
 *   novoNome: string,
 *   lotesExistentes?: Array<{ id: string, nome: string, nome_normalizado?: string, cabecas_ativas?: number }>,
 *   escopo?: 'pasto'|'fazenda',
 * }} p
 */
export const calcularPreviaLoteOperacional = ({
  posicoesEscopo = [],
  posicoesFazenda = null,
  loteOrigemId = null,
  loteOrigemNome = null,
  modoCategorias = 'todas',
  categoriasSelecionadas = [],
  categoriasManejoSelecionadas = [],
  novoNome = '',
  lotesExistentes = [],
  escopo = 'pasto',
}) => {
  const validacao = validarENormalizarNomeLote(novoNome);
  const doEscopo = (Array.isArray(posicoesEscopo) ? posicoesEscopo : []).filter(
    (p) => cabecasDe(p) > 0 && (loteDaPosicao(p).id ?? null) === (loteOrigemId ?? null),
  );
  const daFazenda = Array.isArray(posicoesFazenda) && posicoesFazenda.length
    ? posicoesFazenda.filter((p) => cabecasDe(p) > 0 && (loteDaPosicao(p).id ?? null) === (loteOrigemId ?? null))
    : doEscopo;

  const catsSel = new Set((categoriasSelecionadas || []).map((c) => normalizarChaveTexto(c)));
  const catsManejoSel = new Set((categoriasManejoSelecionadas || []).map((c) => String(c).trim()).filter(Boolean));
  const alvos = modoCategorias === 'selecionadas'
    ? doEscopo.filter((p) => {
        if (catsManejoSel.size && catsManejoSel.has(chaveCategoriaDaPosicao(p))) return true;
        if (catsSel.size && catsSel.has(normalizarChaveTexto((p?.raw ?? p)?.categoria || p?.categoria))) return true;
        return false;
      })
    : doEscopo;

  const totalCabecas = alvos.reduce((s, p) => s + cabecasDe(p), 0);
  const totalCabecasOrigemFazenda = daFazenda.reduce((s, p) => s + cabecasDe(p), 0);
  const restantesNaOrigem = Math.max(0, totalCabecasOrigemFazenda - totalCabecas);
  const areasAfetadas = [...new Set(alvos.map((p) => String((p?.raw ?? p)?.area_atual_id ?? (p?.raw ?? p)?.area_id ?? '')).filter(Boolean))];
  const categoriasAfetadas = [...new Set(alvos.map((p) => String((p?.raw ?? p)?.categoria || p?.categoria || '')).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'pt-BR'));

  const existenteComMesmoNome = validacao.ok
    ? (Array.isArray(lotesExistentes) ? lotesExistentes : []).find(
        (l) => normalizarChaveTexto(l?.nome_normalizado || l?.nome) === validacao.nomeNormalizado,
      ) ?? null
    : null;

  const mesmoNome = Boolean(loteOrigemId && existenteComMesmoNome && existenteComMesmoNome.id === loteOrigemId)
    || Boolean(loteOrigemId && loteOrigemNome && validacao.ok && normalizarChaveTexto(loteOrigemNome) === validacao.nomeNormalizado);
  const conflitoLoteExistente = Boolean(existenteComMesmoNome && existenteComMesmoNome.id !== loteOrigemId);

  const cobreTodoLoteNaFazenda = Boolean(loteOrigemId)
    && daFazenda.length > 0
    && alvos.length === daFazenda.length
    && alvos.every((a) => daFazenda.some((f) => String(f.id) === String(a.id)));

  /** @type {'renomeacao_integral'|'reatribuicao'|'atribuicao'|'atribuicao_lote_existente'} */
  let modoExecucao = 'reatribuicao';
  if (!loteOrigemId) {
    modoExecucao = conflitoLoteExistente ? 'atribuicao_lote_existente' : 'atribuicao';
  } else if (conflitoLoteExistente) {
    modoExecucao = 'atribuicao_lote_existente';
  } else if (cobreTodoLoteNaFazenda) {
    modoExecucao = 'renomeacao_integral';
  }

  let motivoErro = null;
  if (!validacao.ok) motivoErro = validacao.mensagem;
  else if (mesmoNome) motivoErro = t("livestock.oNovoNomeEIgualAoNome", "O novo nome é igual ao nome atual deste lote.");
  else if (modoCategorias === 'selecionadas' && !catsSel.size && !catsManejoSel.size) motivoErro = t("livestock.selecioneAoMenosUmaCategoria", "Selecione ao menos uma categoria.");
  else if (!alvos.length) motivoErro = t("livestock.nenhumaPosicaoAtivaEncontradaParaASelecao", "Nenhuma posição ativa encontrada para a seleção atual.");

  const esperadoSaldos = alvos
    .map((p) => ({ id: String(p.id), quantidade_cabecas: cabecasDe(p) }))
    .sort((a, b) => a.id.localeCompare(b.id));

  return {
    valido: !motivoErro,
    motivoErro,
    nomeNormalizado: validacao.nome,
    modoExecucao,
    escopo,
    cobreTodoLoteNaFazenda,
    mesmoNome,
    conflitoLoteExistente,
    loteExistente: conflitoLoteExistente ? existenteComMesmoNome : null,
    alvos,
    posicaoIds: alvos.map((p) => String(p.id)).sort(),
    esperadoSaldos,
    totalCabecas,
    totalCabecasOrigemFazenda,
    restantesNaOrigem,
    areasAfetadas,
    categoriasAfetadas,
  };
};

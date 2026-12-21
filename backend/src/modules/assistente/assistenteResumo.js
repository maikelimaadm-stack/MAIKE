/**
 * D-PROD-622 — resumo da fazenda pronto (etapa 6 do plano do MAK IA).
 *
 * O "oi", o "resumo" e a pergunta simples respondiam em 2 ou 3 voltas porque a IA pedia rebanho, pastos, reposição e
 * avisos a cada vez. Aqui o servidor monta esse resumo de uma vez (as consultas em paralelo, pelas mesmas
 * ferramentas, com os direitos da pessoa) e manda junto com a pergunta; a IA responde numa volta só.
 *
 * Sem tabela nova: o resumo fica guardado na memória do servidor por poucos minutos, por pessoa e fazenda (os
 * direitos de cada pessoa mudam o que ela pode ver). Consulta lenta ou recusada fica fora; o resumo nunca atrasa
 * a resposta mais que PRAZO_RESUMO_MS.
 */

export const TTL_RESUMO_MS = 3 * 60 * 1000;
export const PRAZO_RESUMO_MS = 2500;
const MAX_GUARDADOS = 500;

/** @type {Map<string, { em: number, texto: string }>} */
const guardados = new Map();

/** Só para testes. */
export const limparResumosGuardados = () => guardados.clear();

/** Nome que vai no texto da IA: sem sinais de marcação e com tamanho limitado. @param {unknown} v @param {number} [max] */
const nome = (v, max = 60) => String(v ?? '').replace(/[<>{}\[\]`"\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

const numeroBr = (/** @type {unknown} */ v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) : nome(v, 20);
};

/** @param {any} r */
const linhaRebanho = (r) => {
  if (!r || typeof r.cabecas !== 'number') return null;
  const cats = Object.entries(r.por_categoria ?? {})
    .sort((a, b) => Number(b[1]) - Number(a[1]))
    .slice(0, 6)
    .map(([c, n]) => `${nome(c, 40)} ${numeroBr(n)}`);
  const peso = r.peso_medio_kg != null ? `, peso médio ${numeroBr(r.peso_medio_kg)} kg` : '';
  return `Rebanho: ${numeroBr(r.cabecas)} cabeças em ${numeroBr(r.grupos)} grupos${peso}${cats.length ? `. Por categoria: ${cats.join('; ')}` : ''}.`;
};

/** @param {any} r */
const linhaPastos = (r) => {
  const pastos = Array.isArray(r?.pastos) ? r.pastos : null;
  if (!pastos) return null;
  /** @type {Record<string, string[]>} */
  const por = {};
  for (const p of pastos) {
    const s = String(p?.forragem?.situacao ?? '').replace(/\s*\(estimado\)$/, '');
    if (!s) continue;
    (por[s] ??= []).push(nome(p.nome, 40));
  }
  const partes = ['Rapado', 'Pronto', 'Passou do ponto', 'Descanso', 'Em pastejo']
    .filter((s) => por[s]?.length)
    .map((s) => {
      const lista = por[s];
      const nomes = s === 'Rapado' || s === 'Pronto' || s === 'Passou do ponto' ? `: ${lista.slice(0, 5).join(', ')}${lista.length > 5 ? '…' : ''}` : '';
      return `${s} ${lista.length}${nomes}`;
    });
  return `Pastos: ${numeroBr(r.total ?? pastos.length)} ativos${partes.length ? ` (${partes.join('; ')})` : ''}.`;
};

/** @param {any} r */
const linhaReposicao = (r) => {
  const itens = Array.isArray(r?.items) ? r.items.filter((/** @type {any} */ i) => i?.pede_reposicao) : null;
  if (!itens) return null;
  if (!itens.length) return 'Reposição: nenhum produto pedindo.';
  const nomes = itens.slice(0, 5).map((/** @type {any} */ i) => `${nome(i.produto_nome)} em ${nome(i.local_nome, 40)} (saldo ${numeroBr(i.saldo)} ${nome(i.unidade, 10)}, ponto ${numeroBr(i.ponto_reposicao)})`);
  return `Reposição: ${itens.length} pedindo: ${nomes.join('; ')}${itens.length > 5 ? '…' : ''}.`;
};

/** @param {any} r */
const linhaAvisos = (r) => {
  const avisos = Array.isArray(r?.avisos) ? r.avisos : null;
  if (!avisos) return null;
  if (!avisos.length) return 'Avisos das automações: nenhum.';
  return `Avisos das automações (mais novos): ${avisos.slice(0, 3).map((/** @type {any} */ a) => nome(a.titulo, 80)).join('; ')}.`;
};

/** @template T @param {Promise<T>} p @param {number} ms @returns {Promise<T | null>} */
const comPrazo = (p, ms) => {
  /** @type {any} */ let t;
  return Promise.race([p.catch(() => null), new Promise((ok) => { t = setTimeout(() => ok(null), ms); })]).finally(() => clearTimeout(t));
};

/**
 * Monta o texto do resumo pelas ferramentas do executor (com os direitos da pessoa). Consulta recusada ou lenta fica fora.
 * @param {(nome: string, entrada: unknown) => Promise<any>} executar
 * @param {string} hoje AAAA-MM-DD no fuso da fazenda
 * @param {number} [prazoMs]
 */
export const montarResumoDaFazenda = async (executar, hoje, prazoMs = PRAZO_RESUMO_MS) => {
  const chamar = (/** @type {string} */ n, /** @type {unknown} */ e) => comPrazo(Promise.resolve().then(() => executar(n, e)), prazoMs);
  const [rebanho, pastos, reposicao, avisos] = await Promise.all([
    chamar('resumo_rebanho', {}),
    chamar('listar_pastos', {}),
    chamar('consultar_sistema', { operacao: 'estoque.reposicao.consultar', parametros: { so_pedindo: true } }),
    chamar('avisos_recentes', { limite: 3 }),
  ]);
  const linhas = [linhaRebanho(rebanho), linhaPastos(pastos), linhaReposicao(reposicao), linhaAvisos(avisos)].filter(Boolean);
  if (!linhas.length) return '';
  return `<resumo_da_fazenda data="${nome(hoje, 10)}">\n${linhas.join('\n')}\n</resumo_da_fazenda>\n`;
};

/**
 * O resumo guardado (até TTL_RESUMO_MS) ou um novo. Erro nunca derruba a pergunta: volta texto vazio.
 * `guardar = false` (testes com IA falsa) monta sempre de novo.
 * @param {{ chave: string, executar: (nome: string, entrada: unknown) => Promise<any>, hoje: string, agora?: number, prazoMs?: number, guardar?: boolean }} p
 */
export const resumoDaFazenda = async ({ chave, executar, hoje, agora = Date.now(), prazoMs = PRAZO_RESUMO_MS, guardar = true }) => {
  const k = `${chave}|${hoje}`;
  const guardado = guardar ? guardados.get(k) : undefined;
  if (guardado && agora - guardado.em < TTL_RESUMO_MS) return guardado.texto;
  const texto = await montarResumoDaFazenda(executar, hoje, prazoMs).catch(() => '');
  if (texto && guardar) {
    if (guardados.size >= MAX_GUARDADOS) guardados.delete(/** @type {string} */ (guardados.keys().next().value));
    guardados.set(k, { em: agora, texto });
  }
  return texto;
};

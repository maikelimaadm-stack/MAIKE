/**
 * Bloqueio de robôs de IA e de scrapers por `User-Agent`.
 *
 * Os nomes abaixo são identificadores técnicos publicados pelos próprios
 * operadores dos robôs (os mesmos que `public/robots.txt` nega). A API é de
 * uso interno do app: nenhum desses clientes tem motivo legítimo para chamá-la.
 *
 * ─── O que NÃO é bloqueado, de propósito ───────────────────────────────────
 *  - navegadores e as WebViews do app (Android/iOS): nenhum token abaixo
 *    aparece no UA deles;
 *  - `curl`, `wget`, `node`/`undici`, `okhttp`: usados por monitores, scripts
 *    do repositório e testes;
 *  - requisição sem `User-Agent`;
 *  - `GET /health` (monitoramento), tratado por quem chama `deveBloquearRobo`.
 *
 * `User-Agent` é falsificável: isto reduz coleta preguiçosa, não substitui
 * autenticação nem limite de taxa.
 */

/** Robôs de IA / treino / busca de IA (mesma lista do robots.txt). */
export const ROBOS_DE_IA = Object.freeze([
  'GPTBot', 'ChatGPT-User', 'OAI-SearchBot', 'ClaudeBot', 'Claude-Web', 'Claude-User', 'Claude-SearchBot',
  'anthropic-ai', 'CCBot', 'Google-Extended', 'Google-CloudVertexBot', 'PerplexityBot', 'Perplexity-User',
  'Bytespider', 'Amazonbot', 'Applebot-Extended', 'Meta-ExternalAgent', 'Meta-ExternalFetcher', 'FacebookBot',
  'Diffbot', 'ImagesiftBot', 'Omgilibot', 'Omgili', 'cohere-ai', 'cohere-training-data-crawler', 'YouBot',
  'AI2Bot', 'Ai2Bot-Dolma', 'DuckAssistBot', 'Timpibot', 'PetalBot', 'MistralAI-User', 'Kangaroo Bot',
  'Webzio-Extended', 'VelenPublicWebCrawler', 'iaskspider', 'ICC-Crawler', 'SemrushBot-OCOB',
  'Sidetrade indexer bot', 'PanguBot', 'TikTokSpider', 'Brightbot', 'img2dataset', 'Scrapy',
]);

/** Bibliotecas típicas de scraping em massa (não de navegador nem de app). */
export const FERRAMENTAS_DE_SCRAPING = Object.freeze([
  'python-requests', 'python-httpx', 'python-urllib', 'aiohttp', 'Go-http-client', 'libwww-perl', 'Scrapy',
]);

const TOKENS = [...new Set([...ROBOS_DE_IA, ...FERRAMENTAS_DE_SCRAPING])].map((t) => t.toLowerCase());

/**
 * @param {unknown} userAgent valor do header `User-Agent`
 * @returns {boolean}
 */
export const ehRoboBloqueado = (userAgent) => {
  if (typeof userAgent !== 'string' || userAgent === '') return false;
  const ua = userAgent.toLowerCase();
  return TOKENS.some((token) => ua.includes(token));
};

/** Caminhos que nunca passam pelo bloqueio (monitoramento). */
const CAMINHOS_ISENTOS = new Set(['/health']);

/**
 * @param {{ url?: string, headers?: Record<string, unknown> }} request
 * @returns {boolean}
 */
export const deveBloquearRobo = (request) => {
  const caminho = String(request.url ?? '').split('?')[0];
  if (CAMINHOS_ISENTOS.has(caminho)) return false;
  return ehRoboBloqueado(request.headers?.['user-agent']);
};

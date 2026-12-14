/* MAK Gestão — service worker mínimo (PWA / Microsoft Store).
 *
 * Só faz uma coisa: se a internet falhar ao ABRIR uma página, mostra /offline.html.
 * NÃO guarda o app, os scripts nem as respostas da API: o site se atualiza pela conferência
 * de versão própria (src/lib/app/versaoDoSite.js) e os dados sem internet ficam no armazenamento do app.
 * Trocar a versão abaixo só renova a página de aviso. */
const CACHE = 'mak-offline-v1';
const PAGINA_OFFLINE = '/offline.html';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll([PAGINA_OFFLINE, '/brand/mak-gestao-icon-192.png?v=2'])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n.startsWith('mak-offline-') && n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const pedido = event.request;
  if (pedido.mode === 'navigate') {
    event.respondWith(fetch(pedido).catch(() => caches.match(PAGINA_OFFLINE)));
    return;
  }
  // Só o ícone da página de aviso tem cópia guardada; o resto segue direto para a rede.
  if (new URL(pedido.url).pathname === '/brand/mak-gestao-icon-192.png') {
    event.respondWith(fetch(pedido).catch(() => caches.match(pedido, { ignoreSearch: true })));
  }
});

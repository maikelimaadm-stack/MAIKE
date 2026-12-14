# PWA para a Microsoft Store — relatório

Missão: deixar o site `www.makgestao.com` instalável como PWA e pronto para empacotar com o PWABuilder (Microsoft Store). Branch `feat/pwa-microsoft`.

## Antes
- `public/manifest.webmanifest` existia (nome, `start_url`, `display: standalone`, cores, ícones 192/512), mas o ícone `maskable` era o mesmo arquivo do ícone normal, sem margem de segurança.
- Não havia service worker nem página para quando a internet falha ao abrir.
- HTTPS ativo (Vercel, HSTS).

## O que mudou
- `public/manifest.webmanifest`: `id`, `scope`, `orientation`, `dir`, `categories`, `prefer_related_applications: false`, atalhos (Mapa Geral e Início) e ícones `any` e `maskable` separados.
- `public/brand/mak-gestao-icon-maskable-192.png` e `-512.png`: o ícone atual reduzido a 78% sobre fundo branco (zona segura do `maskable`).
- `public/sw.js`: service worker mínimo. Só mostra `/offline.html` quando a internet falha ao abrir uma página. Não guarda o app, os scripts nem a API, para não brigar com a conferência de versão do site (`src/lib/app/versaoDoSite.js`) nem com o armazenamento offline do app.
- `public/offline.html`: página "Sem internet" com botão "Tentar de novo".
- `src/main.jsx`: registra o service worker só no site (`!isAppNativo()`), só em produção.
- `vercel.json`: cabeçalhos de `/sw.js` (sem cache, `Service-Worker-Allowed: /`) e `/offline.html`.

## Verificação
- `npm run build` passa; `sw.js`, `offline.html` e os ícones saem em `dist/`.
- Chrome headless contra `vite preview`: service worker `activated`, `Page.getInstallabilityErrors` vazio, e com o servidor fora do ar a navegação mostra "Sem internet" (ícone incluso).
- Gates: `paridade-app-site`, `no-secrets`, `product-scope`, `sem-referencias-externas`, `governance-paths`, `import-integrity`, `types` e testes `vercelSpaRoutes` e `scope` passam.

## O que ainda falta (fora do código)
- Screenshots reais (desktop 1366x768 ou maior) para a ficha da loja e, se quiser, para o campo `screenshots` do manifesto.
- Imagem-fonte de 1024x1024 (hoje só há 512x512) para o PWABuilder gerar os blocos do Windows com mais nitidez; opcional: tile 300x300 da Store.
- Política de privacidade publicada (`/privacidade`) e URL de suporte.
- Conta de desenvolvedor da Microsoft e os valores `Identity Name`, `Publisher` e `Publisher display name` do Partner Center para o PWABuilder.
- Depois do merge e do deploy, rodar a análise do PWABuilder em `https://www.makgestao.com`.

## D-PROD-573 — ícone grande e capturas no manifesto
- `public/brand/mak-gestao-icon-1024.png` entra no manifesto (fonte nítida para os blocos do Windows).
- `screenshots` no manifesto: quatro telas do celular (Início, Mapa Geral, Lançamentos financeiros, Entrada de animais), dados de demonstração, em WebP 660 × 1434.
- Teste `tests/smoke/pwaLojaWindowsD573.test.js` confere campos, ícones, capturas e arquivos.
- Fica fora do código: reservar o nome e copiar `Package ID`, `Publisher ID` e `Publisher display name` no Partner Center; gerar o pacote no PWABuilder com `https://www.makgestao.com`; ficha da loja, classificação etária, preço e envio.

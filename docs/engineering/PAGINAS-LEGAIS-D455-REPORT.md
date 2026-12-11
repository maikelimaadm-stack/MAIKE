# Páginas legais públicas — relatório (D-PROD-455)

**Branch:** `feat/paginas-legais` · **Base:** `main` (b12eb92)

## O que foi feito

| Área | Arquivos |
|---|---|
| Constantes preenchíveis (único lugar) | `src/lib/legal/infoLegal.js` |
| Shell visual (sem login, sem Layout) | `src/pages/legais/PaginaLegal.jsx` |
| Textos | `src/pages/legais/Privacidade.jsx`, `Termos.jsx`, `Suporte.jsx` |
| Roteador público | `src/pages/legais/RotaLegal.jsx` (`paginaLegalDoPathname`) |
| Entrada do roteador | `src/App.jsx` (`EntradaDoRoteador`, antes do `AuthenticatedApp`) |
| Escopo (rotas manuais) | `config/mapa-manejo-scope.json` (`allowedManualRoutes`) |
| Rewrites Vercel | `scripts/vercel/nativeApiRewriteRules.mjs`, `vercel.json` (134 rewrites) |
| Links | `src/components/auth/NativeLoginForm.jsx` (rodapé), `src/Layout.jsx` (menu da conta) |
| Comentário | `src/pages.config.js` (sem registro das páginas legais) |
| Testes | `tests/smoke/paginasLegais.test.jsx`, `tests/smoke/loginLinksLegais.test.jsx`, `tests/smoke/vercelSpaRoutes.test.js` (bloco VERCEL-LEGAL; contagem 2 + 4×30 + 4×3) |

## Marcadores a preencher antes da publicação

- `PREENCHER_RESPONSAVEL` — controlador e foro (domicílio do responsável).
- `PREENCHER_CNPJ` — CNPJ do responsável.
- `PREENCHER_EMAIL_SUPORTE` — e-mail de suporte e de exercício dos direitos.

Para preencher, editar apenas `src/lib/legal/infoLegal.js`.

## Verificação

- `npm run gate:product-scope`, `gate:import-integrity`, `gate:no-secrets`, `gate:sem-referencias-externas`, `gate:paridade-app-site`, `gate:base44`, `gate:governance-paths`: passaram.
- `npx eslint` nos arquivos alterados: sem erros.
- `npx vite build`: passou (aviso de chunk grande, já existente).
- `npx vitest run --config vitest.config.js` (suíte smoke completa): 462 arquivos, 5349 testes, todos passaram.

## Pontos em aberto

1. **Preencher os três marcadores.** Enquanto estiverem vazios, as páginas mostram os marcadores na tela.
2. **Banco de dados não nomeado na política.** A política cita Vercel, Supabase Storage e Google Maps. O banco do backend (Prisma) não tem provedor identificado no código; quem preencher deve confirmar e incluí-lo como operador na seção 5.
3. **Exclusão de conta.** A função no menu do app não existe. O texto diz isso. Quando existir, a seção 8 da política e a página de suporte precisam ser ajustadas.
4. **Remontagem do Layout.** Abrir uma página legal pelo menu desmonta o Layout e o mapa; ao voltar, eles remontam (o splash não volta, porque o estado de boot fica no `App`). É o custo de a página legal ficar fora do Layout autenticado, como pedido.
5. **Sem teste de integração do roteador.** Os testes cobrem o roteamento (`paginaLegalDoPathname`), as páginas e os rewrites. O comportamento de `EntradaDoRoteador` dentro do `App` completo ficou sem teste automatizado; vale checar no navegador ou no app antes do envio.

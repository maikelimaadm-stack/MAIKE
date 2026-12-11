# Relatório de segurança — MAK Gestão (branch `feat/seguranca`)

Sem valores de segredos neste documento. Nada foi enviado (push/PR/merge) e nenhuma migration foi aplicada em produção.
Regra máxima respeitada: nenhuma rota de lançamento pecuário (animais, pesagens, movimentações, nascimentos, sanitário, tarefas) foi bloqueada ou limitada de forma que quebre o uso; tudo é gratuito.

## 1. O que foi implementado (por commit)

| Commit | Título | Conteúdo |
|---|---|---|
| `5ef97899c` | API: bloqueio de robôs de IA, cabeçalhos de segurança, limite de taxa e logs sem segredo | `backend/src/shared/http/bloqueioRobos.js` (bloqueio por User-Agent; não bloqueia navegador, WebView do app, curl/node/okhttp, requisição sem UA nem `/health`); `segurancaHttp.js` (cabeçalhos nosniff, X-Frame-Options, CSP `default-src 'none'`, HSTS, `Cache-Control: no-store`, X-Robots-Tag; limite de taxa); código `ROBOT_BLOCKED`/`RATE_LIMITED`; dependência `@fastify/rate-limit` |
| `594b0d0cd` | Web: cabeçalhos de segurança no vercel.json, robots.txt sem robôs de IA e testes | Cabeçalhos no INÍCIO do array `headers`; CSP em modo Report-Only (com `worker-src 'self' blob:` e `manifest-src 'self'`); X-Robots-Tag; `public/robots.txt`, `public/llms.txt`; `tests/smoke/segurancaWeb.test.js` |
| `88ee6c7fa` | Android e iOS: sem backup, sem tráfego sem criptografia e depuração de WebView desligada | `allowBackup=false`, `fullBackupContent=false`, `data_extraction_rules.xml`, `usesCleartextTraffic=false`; `webContentsDebuggingEnabled=false` (Android e iOS) no `capacitor.config.json` |

Limites de taxa (`segurancaHttp.js`): login e troca de senha inicial 10/min por IP+login e 30/min por IP; `/admin-maike/*` POST 20/min; `POST /assistente/*` 10/min por sessão (o assistente continua ligado); geral 600/min por sessão e 300/min por IP sem sessão (alto, para fazenda atrás de um IP e sincronização em lote). `OPTIONS` e `/health` nunca são limitados.

## 2. Revisão dos commits (esta sessão)

- **robots.txt**: no grupo `*` (e nos buscadores nomeados) `Allow: /$`, `/login`, `/privacidade`, `/termos`, `/suporte`, `/excluir-conta` são mais longos que `Disallow: /`. Google, Bing e os demais seguem a regra mais específica (RFC 9309), então as páginas públicas continuam indexáveis. Sem risco de desindexar landing/login. Ressalva: o padrão antigo (primeira regra que casa) também funciona porque os `Allow` vêm antes do `Disallow`. Nenhuma correção necessária.
- **vercel.json**: o `source` com lookahead negativo `/((?!(?:login|…)(?:/|$)|api/|assets/|…).+)` é o formato documentado pela Vercel (path-to-regexp com grupo regex). A raiz `/` não casa o `.+`, e é tratada por regra própria. Nenhuma correção necessária. Confirmar no deploy de preview com `curl -sI` (item em Pendências).
- **API por User-Agent**: `python-requests`, `Go-http-client` etc. entram no bloqueio. Risco aceito e documentado: integração de terceiros em Python/Go precisaria usar outro UA. Não afeta o app, navegadores, `/health`.
- **CORS**: a allowlist é exata e vem de `FRONTEND_ORIGINS` (vazia = nenhuma origem de navegador). O app Capacitor roda em `https://localhost` (Android) e `capacitor://localhost` (iOS) e chama a API por URL absoluta (`src/config/runtimeConfig.js:223`). **Em produção `FRONTEND_ORIGINS` precisa conter esses dois valores, além do domínio web.** Não consigo verificar a variável do ambiente real daqui; só documentado, sem mudança de código.
- **RLS/grants**: `gate:supabase-public-grants` PASSOU (REVOKE anon/authenticated + RLS sem FORCE nem política aberta). A migration P8 (`20261028240000_p8_supabase_public_revoke_rls`, 40/40 tabelas com RLS, 0 grants anon/authenticated) já está aplicada conforme `docs/engineering/P8-SUPABASE-PUBLIC-GRANTS-RLS-REPORT.md`. Residual conhecido: defaults do papel `supabase_admin` ainda concedem a `anon` em objetos futuros criados por ele. **Nenhuma migration nova foi criada** (sem lacuna real); portanto não há rollback de banco desta missão.
- ATS iOS: não há `NSAppTransportSecurity`/`NSAllowsArbitraryLoads` no `Info.plist` (padrão = HTTPS obrigatório). OK.

## 3. Achados por severidade

### Crítica
- **Dependência `maplibre-gl` com XSS** (`package.json`, `npm audit`). Risco: script injetado via conteúdo de mapa. Não corrigido (exige upgrade e teste visual do Mapa Geral). Ver recomendações.

### Alta
- **Dependências altas** (`prisma`, `zod` e outras): correção exige atualização de versão major; `npm audit fix --force` NÃO foi aplicado. O diff do `npm audit fix` foi guardado em `/workspace/seguranca-maike-logs/lockfile-audit-fix-nao-commitado.patch` (fora do repositório).
- **Rate limit só em memória** (`backend/src/shared/http/segurancaHttp.js:1`): em serverless cada instância tem seu contador; a força bruta de senha é freada, não eliminada.

### Média
- **CSP da web em Report-Only** (`vercel.json`): não bloqueia ainda; contém `'unsafe-inline'` em script/style por causa do build atual.
- **Android sem R8/minify** (`android/app/build.gradle:44`, `minifyEnabled false`): APK mais fácil de inspecionar.
- **Chave do Google Maps** no front (identificador público por natureza) sem restrição confirmada por referrer/bundle id.
- **Bucket público `instalador-apartacao`** (Supabase Storage, referência em docs/scripts): listagem/leitura públicas.
- **CORS depende de configuração externa** (`FRONTEND_ORIGINS`): erro de configuração derruba o app nativo ou, ao contrário, o abre demais.

### Baixa
- User-Agent é falsificável (bloqueio de robôs é só filtro de coleta preguiçosa).
- `ANTHROPIC_API_KEY` só é usada pelo assistente (`backend/src/modules/assistente/assistenteService.js:59`); se o assistente não for usado, remover a variável do ambiente reduz exposição e custo.
- `robots.txt` e `llms.txt` são pedidos de cortesia: não impedem robôs mal-comportados.

## 4. `npm audit` (apenas descrição; nada aplicado)

Na revisão anterior: 14 vulnerabilidades (1 crítica em `maplibre-gl` XSS; altas em `prisma`/`zod` que exigem major). Uma nova execução de `npm audit --json` nesta sessão retornou contagens maiores (27 no total: 4 críticas, 14 altas, 8 moderadas, 1 baixa), provavelmente por diferença de contagem de dependências transitivas/consulta ao registro em momentos distintos. Considere o número desta execução como o mais recente e reavalie antes de agir.

## 5. Testes

- `tests/smoke/segurancaWeb.test.js`: 8/8.
- `backend/tests/segurancaHttp.test.mjs`: 7/7 (robôs, cabeçalhos, limite estrito, assistente não desligado, preflight e `/health`).
- `npm run test:gates`: 1206/1206 (inclui `gate:supabase-public-grants`, R13 sem referências externas).
- Build Vite: OK.
- A suíte completa de backend NÃO foi rodada por esta sessão (rodada em paralelo pelo dono em banco local isolado).

## 6. Limitações

- Rate limit por instância serverless (sem Redis, por ser gratuito).
- User-Agent falsificável.
- CSP só reporta; sem endpoint de coleta de relatórios.
- Não foi possível validar cabeçalhos em deploy real (sem push).

## 7. Recomendações

1. Atualizar `maplibre-gl` (corrigir XSS) e testar o Mapa Geral; planejar upgrades major de `prisma`/`zod` em missões próprias (R7), sem `npm audit fix --force`.
2. Restringir a chave do Google Maps por referrer (web) e por bundle id / SHA-1 (Android/iOS) no console do Google.
3. Tornar privado o bucket `instalador-apartacao` (URLs assinadas) ou garantir que só contenha o instalador público.
4. Ligar R8 (`minifyEnabled true` + `shrinkResources`) em release, testando o app antes.
5. Remover `ANTHROPIC_API_KEY` do ambiente se o assistente não for usado; se for, manter o limite 10/min por sessão e monitorar custo.
6. Conferir `FRONTEND_ORIGINS` em produção: domínio web + `https://localhost` + `capacitor://localhost`.
7. Após observar relatórios, passar a CSP de Report-Only para enforcing e eliminar `'unsafe-inline'` (nonce/hash).
8. Rotacionar `AUTH_SECRET`/chaves se alguma vez foram expostas; se houver tráfego alto, avaliar limite compartilhado.
9. Revisar o default privilege do `supabase_admin` (residual da P8).

## 8. Pendências

- Verificar no preview da Vercel: `X-Robots-Tag` nas rotas autenticadas e nas públicas, CSP Report-Only, e que `/`, `/login` continuam indexáveis.
- Testar o app Capacitor (Android/iOS) em aparelho: login, lançamentos, pesagem, sincronização offline.
- Decidir upgrades de dependências (item 4).
- Rodar `npm run verify:all` completo antes do PR (feito em paralelo pelo dono).

## 9. Rollback

- Banco: nenhuma mudança, nada a reverter (rollback da P8 existente em `docs/engineering/P8-SUPABASE-PUBLIC-GRANTS-RLS-ROLLBACK.sql`, não relacionado a esta missão).
- Código: `git revert 88ee6c7fa 594b0d0cd 5ef97899c` (independentes entre si). Para desligar só o limite de taxa sem reverter: ajustar `RATE_LIMIT_SESSAO_POR_MINUTO` / `RATE_LIMIT_IP_POR_MINUTO` para valores altos.

# Variáveis de build das lojas (auditoria)

Escopo: Google Play (Android), Apple (iOS) e Microsoft. Os valores secretos não ficam neste arquivo.

## Decisão da v1

| Item | Decisão |
|---|---|
| Assistente (IA) | **Desligado** na v1 (sem `VITE_ASSISTENTE_LIGADO`) |
| Canal | **Oficial** (sem `VITE_CANAL_APP=teste`) |

## Variáveis `VITE_*` lidas pelo código (`src/`)

| Variável | Lida em | Definida em | Literal ou segredo | Vai à loja? |
|---|---|---|---|---|
| `VITE_MAIKE_API_URL` | `src/config/runtimeConfig.js` | `app-android.yml`, `app-ios-compila.yml`, `codemagic.yaml` (vars) | Literal (`https://www.makgestao.com`) | Sim |
| `VITE_GOOGLE_MAPS_API_KEY` | `runtimeConfig.js`, `src/lib/googleMaps.js` | `app-android.yml`, `app-teste.yml` (secret); `codemagic.yaml` (grupo `mak_build_env`); painel da Vercel | Segredo | Sim |
| `VITE_MAPTILER_KEY` | `runtimeConfig.js` | `app-android.yml`, `app-teste.yml` (secret); `codemagic.yaml` (grupo `mak_build_env`, opcional); painel da Vercel | Segredo | Sim |
| `VITE_GOOGLE_MAPS_IOS_KEY` | `runtimeConfig.js` | `codemagic.yaml` (grupo `mak_build_env`, opcional) | Segredo | Sim (iOS) |
| `VITE_MAP_SATELLITE_STYLE_URL` | `runtimeConfig.js`, `src/lib/maplibre/basemap.js` | Nenhum yaml rastreado; só painel da Vercel (não auditável) | — | Só se definida |
| `VITE_ASSISTENTE_LIGADO` | `runtimeConfig.js`, `src/components/assistente/assistenteLigado.js` | Nenhum yaml define. Zerada em `codemagic.yaml` e em `scripts/app/pacote-atualizacao.mjs` | Literal vazio na loja | **Não** (zerada) |
| `VITE_CANAL_APP` | `runtimeConfig.js`, `src/lib/app/canalDoApp.js` | `app-teste.yml` = `teste` (só APK de teste). Zerada em `codemagic.yaml` e, fora da publicação de teste, em `pacote-atualizacao.mjs` | Literal | **Não** |
| `VITE_CANAL_TESTE_URL` | `runtimeConfig.js` | `app-teste.yml` (URL da Release `app-teste`). Zerada em `codemagic.yaml` e, fora da publicação de teste, em `pacote-atualizacao.mjs` | Literal | **Não** |

Workflows sem `VITE_*`: `quality.yml` e `release-migrate.yml`.

Outras variáveis de build (não são `VITE_*`):

| Variável | Onde | Para quê | Tipo |
|---|---|---|---|
| `GOOGLE_MAPS_ANDROID_KEY` | `app-android.yml`, `app-teste.yml` | Manifest do Android (mapa nativo) | Segredo |
| `MAKGESTAO_KEYSTORE_BASE64`, `MAKGESTAO_KEYSTORE_PASSWORD` | `app-android.yml` | Assinatura do APK | Segredos |
| `PLAY_UPLOAD_*` (4 segredos) | Ver `docs/android-aab.md` | Envio do AAB à Play | Segredos |
| `APP_STORE_CONNECT_*`, `CERTIFICATE_PRIVATE_KEY` | `codemagic.yaml` (grupo `app_store_credentials`) | Envio ao TestFlight | Segredos |

## Por loja

| Loja | Build | Arquivo | IA na v1 | Canal | Observação |
|---|---|---|---|---|---|
| Google Play | AAB/APK | `.github/workflows/app-android.yml` | Desligada (variável não definida) | Oficial | Step "Frontend do app" não define `ASSISTENTE` nem `CANAL` |
| Apple (TestFlight) | IPA | `codemagic.yaml` (workflow `ios-testflight`) | Desligada, forçada no código (`assistenteLigado.js`: iOS sempre `false`) | Oficial (`export` vazio) | Build manual no Codemagic |
| Apple (compilação) | Compila iOS | `.github/workflows/app-ios-compila.yml` | Desligada (forçada no código) | Oficial | Só define `VITE_MAIKE_API_URL` |
| Microsoft | — | — | — | — | **Nenhum build Microsoft neste repositório.** A Microsoft Store usaria o site/PWA do makgestao.com (PWABuilder), cujo build é o da Vercel: a proteção do pacote OTA vale só para o pacote do app; o site segue o painel da Vercel |

## Pacote OTA (`/app-atualizacao`)

| Ponto | Situação |
|---|---|
| Quem monta | `vercel.json`: `buildCommand` roda `npm run build` e depois `npm run app:pacote` na Vercel |
| Variáveis | `VITE_*` vêm do painel da Vercel (não auditável pelo repo) |
| Proteção | `scripts/app/pacote-atualizacao.mjs` força `VITE_ASSISTENTE_LIGADO=''` sempre; zera `VITE_CANAL_APP` e `VITE_CANAL_TESTE_URL` fora da publicação de teste (`PACOTE_PUBLICACAO` definido) |
| Efeito | O app Android/iOS baixa esse pacote. O APK de uso (sideload) também recebe o pacote sem IA, mesmo que a Vercel tivesse a variável ligada. O site (web) não muda |

## Riscos não auditáveis pelo repo

| # | Onde | Risco | Como conferir |
|---|---|---|---|
| 1 | Painel da Vercel → Settings → Environment Variables | `VITE_ASSISTENTE_LIGADO=true` ou `VITE_CANAL_APP` (o pacote OTA já zera, mas o site web seguiria a variável) | Não pode existir `VITE_ASSISTENTE_LIGADO=true` nem `VITE_CANAL_APP` |
| 2 | Codemagic → grupo `mak_build_env` | Mesma variável no grupo (o `export` vazio do `codemagic.yaml` já sobrepõe) | Não pode existir `VITE_ASSISTENTE_LIGADO=true` nem `VITE_CANAL_APP` |
| 3 | GitHub → variáveis de repositório | Variável `VITE_*` de repositório, se existir | Conferir em Settings → Secrets and variables → Actions |

## Pendências

| # | Pendência | Motivo | Status |
|---|---|---|---|
| 1 | Em `.github/workflows/app-android.yml`, step "Frontend do app", acrescentar em `env`: `VITE_ASSISTENTE_LIGADO: ''`, `VITE_CANAL_APP: ''`, `VITE_CANAL_TESTE_URL: ''` | Defesa extra (hoje o workflow já não define as três) | **Pendente**: exige token com escopo `workflow`, que o agente não tem. Pelo mesmo motivo, o token também não conseguiu pôr `docs/android-aab/app-android-aab.yml` em `.github/workflows/`; o Maike precisa mover o arquivo (ou dar escopo `workflow` ao token) |
| 2 | Workflow novo do AAB (`feat/android-aab`) já deve nascer com as três variáveis vazias | Evitar regressão | **Feito nessa branch**: `docs/android-aab/app-android-aab.yml` zera `VITE_ASSISTENTE_LIGADO`, `VITE_CANAL_APP` e `VITE_CANAL_TESTE_URL` no passo "Frontend do app" e falha no passo "Variáveis de loja" se alguma vier definida |

## Testes

- `tests/smoke/variaveisDeLojaBuild.test.js` impede que os yamls de loja definam IA ligada ou canal de teste.

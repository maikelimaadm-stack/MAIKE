# AAB assinado para a Google Play

A Google Play só aceita **AAB** (Android App Bundle) para apps novos. O APK de uso (`app-android.yml`, publicado nas Releases do GitHub) continua como sempre; o AAB sai de um workflow à parte: `app-android-aab.yml`.

> **Passo 0 (uma vez): ativar o workflow.** O arquivo está em `docs/android-aab/app-android-aab.yml` porque o token que o agente usou não tem o escopo `workflow` e o GitHub não deixa empurrar nada para `.github/workflows/`. Mova-o para `.github/workflows/app-android-aab.yml` (no GitHub: abra o arquivo → ⋯ → *Rename file* e troque o caminho; ou `git mv`) e apague o aviso `>>> ATIVAR` do topo dele. A partir daí vale tudo abaixo. (Alternativa: dar o escopo `workflow` ao token do agente e ele mesmo move.)

- **Custo:** zero. Roda no GitHub Actions (repositório público) e não usa serviço pago.
- **Nada vai para a Play sozinho.** O AAB sai como **artefato** da execução (guardado por 14 dias). Você baixa e envia na Play Console.
- **Sem os segredos**, o workflow ainda compila o bundle, mas o arquivo sai como `MAK-Gestao-X.Y.Z-NAO-ASSINADO.aab` e **não serve** para a Play. Assim uma PR prova que o build funciona mesmo sem a chave.

## Como rodar

1. (depois do Passo 0) GitHub → **Actions** → **app-android-aab** → **Run workflow** (escolha a `main`).
2. Também roda sozinho quando `app-version.json` muda na `main` e numa PR que mexe em `android/**`.
3. Ao terminar, abra a execução → **Artifacts** → baixe `MAK-Gestao-X.Y.Z-play.aab`. O resumo da execução mostra o SHA-1/SHA-256 (públicos) do certificado de upload, para conferir com a Play Console.

## 1. Gerar a chave de upload (uma vez, no seu computador)

Precisa do Java (o `keytool` vem com ele). **Não use a chave do APK de uso (`makgestao-release.jks`) por engano**: crie uma nova. Guarde o arquivo e as senhas num cofre (gerenciador de senhas) e faça cópia de segurança. **Nunca** suba o `.jks` para o repositório (o `android/.gitignore` já bloqueia `*.jks` e `*.keystore`).

```bash
keytool -genkeypair -v \
  -keystore play-upload.jks \
  -storetype PKCS12 \
  -alias upload \
  -keyalg RSA -keysize 2048 -validity 10000
```

O `keytool` pergunta a senha (anote), o seu nome e a organização. Em PKCS12 a senha da chave é a mesma do arquivo.

Conferir:

```bash
keytool -list -v -keystore play-upload.jks -alias upload
```

Converter para base64 (para colar no segredo):

```bash
# Linux
base64 -w0 play-upload.jks > play-upload.jks.base64
# macOS
base64 -i play-upload.jks | tr -d '\n' > play-upload.jks.base64
```

## 2. Segredos do GitHub

Repositório → **Settings → Secrets and variables → Actions → New repository secret**:

| Segredo | Valor |
|---|---|
| `PLAY_UPLOAD_KEYSTORE_BASE64` | o conteúdo de `play-upload.jks.base64` |
| `PLAY_UPLOAD_KEYSTORE_PASSWORD` | a senha do arquivo `.jks` |
| `PLAY_UPLOAD_KEY_ALIAS` | `upload` (o alias que você usou no `keytool`) |
| `PLAY_UPLOAD_KEY_PASSWORD` | a senha da chave (a mesma do `.jks`, se você aceitou o padrão) |

Já existem e o AAB reutiliza: `VITE_GOOGLE_MAPS_API_KEY` (obrigatório para AAB assinado), `GOOGLE_MAPS_ANDROID_KEY` e `VITE_MAPTILER_KEY` (opcionais).

Depois de criar os segredos, apague `play-upload.jks.base64` do computador (o `.jks` original fica no cofre).

Como o segredo é tratado: o workflow decodifica o base64 para um arquivo temporário (`$RUNNER_TEMP/play-upload.jks`, permissão 600), usa no Gradle e apaga em seguida. As senhas vão só por variáveis de ambiente, sem `echo` e sem `set -x`; o GitHub mascara o valor dos segredos no log.

## 3. Play App Signing (assinatura de apps do Google)

A Play exige o **Play App Signing** para apps novos: o Google guarda a chave que assina o app para os usuários, e você assina o upload com a **chave de upload** do passo 1.

1. Play Console → crie o app (`com.makgestao.app`) → **Testes e lançamento → Configuração → Integridade do app → Assinatura de apps** → deixe o Google gerenciar a chave (padrão).
2. No primeiro envio do `.aab`, a Play registra o certificado de upload (o SHA-1 do resumo do workflow deve bater).
3. Perdeu a chave de upload? Dá para pedir a redefinição pela Play Console (suporte do Google) sem perder o app. É a vantagem de não usar a chave do APK como chave de upload.

### Atenção: o APK e a Play ficam com assinaturas diferentes

O APK de uso é assinado com a chave fixa `makgestao`; o app instalado pela Play é assinado pela chave do Google. O Android não atualiza um app por cima do outro quando a assinatura difere: quem instalou o APK por arquivo precisa desinstalar antes de instalar pela Play (e vice-versa). Se isso for um problema, a Play permite, **na criação do app**, enviar a chave existente como chave de assinatura (ferramenta PEPK da Play Console). Decida antes do primeiro envio: depois não dá para trocar.

## Versão (`versionCode` / `versionName`)

Os dois vêm de `app-version.json`, igual ao APK. **Não derivei o `versionCode` do número da execução** de propósito:

- o mesmo número é usado pela atualização automática do app (`nativoMinimo`, `scripts/app/versao-do-pacote.mjs`) e pelo build do iPhone, então um número saltando com a execução quebraria essa comparação;
- a Play recusa um `versionCode` já enviado: para cada envio novo, suba `versionCode` (sempre crescente) e `versionName` em `app-version.json`. Subir o `app-version.json` na `main` também dispara o APK e o AAB.

## Como o Gradle assina (`android/app/build.gradle`)

Variáveis de ambiente (nunca entram no repositório):

| Variável | Uso |
|---|---|
| `MAKGESTAO_KEYSTORE` | caminho do `.jks` |
| `MAKGESTAO_KEYSTORE_PASSWORD` | senha do `.jks` |
| `MAKGESTAO_KEY_ALIAS` | opcional, padrão `makgestao` |
| `MAKGESTAO_KEY_PASSWORD` | opcional, padrão a senha do `.jks` |

- O APK de uso passa só as duas primeiras (chave fixa, alias `makgestao`): **comportamento idêntico ao de antes**.
- O AAB passa as quatro, com a chave de upload.
- Sem chave, ou com o arquivo inexistente, o release sai **sem assinatura** (aviso no log) em vez de quebrar. `app-android.yml` continua recusando um APK sem a assinatura esperada.

## Conferir o AAB baixado

```bash
keytool -printcert -jarfile MAK-Gestao-X.Y.Z-play.aab   # mostra o SHA-1/SHA-256 do certificado de upload
jarsigner -verify MAK-Gestao-X.Y.Z-play.aab              # "jar verified."
```

## Variáveis de build de loja

O build de loja nunca liga a IA nem usa o canal de teste. A auditoria completa está em `docs/build-vars-lojas.md` (chega na PR `fix/build-vars-lojas`).

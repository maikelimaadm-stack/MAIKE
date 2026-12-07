# MAIKE — O "pular build" da Vercel não falha mais quando o último deploy não está no clone (D-PROD-457)

FATIA: MAIKE-VERCEL-IGNORE-SHA · BRANCH: `claude/vercel-ignore-sha-ausente` · PR: #551 · Data: 2026-12-07

## 1. O que aconteceu

O merge da PR #548 na `main` (commit `aa84908fb`) gerou um deploy do admin (projeto `admmakgestao`,
`dpl_BqhJas3Wc9DciL9hnNScjNGwKGcg`) que terminou com **falha**. O log da Vercel:

```
Running "[ "$VERCEL_GIT_COMMIT_REF" != "main" ] || { [ -n "$VERCEL_GIT_PREVIOUS_SHA" ] && git diff --quiet "$VERCEL_GIT_PREVIOUS_SHA" HEAD -- . ../../package.json ../../package-lock.json; }"
fatal: bad object bd9fc99b65d65e71260af38af1871d0af0bba2b7
```

- O `ignoreCommand` compara o commit novo com o do último deploy bom (`VERCEL_GIT_PREVIOUS_SHA`).
- Esse commit (`bd9fc99…`) não estava no clone raso da Vercel. O `git diff` saiu com **128**.
- A Vercel lê o `ignoreCommand` assim: **0 pula o build, 1 faz o build, qualquer outro código é falha**.
- Nos 11 commits anteriores da `main` o mesmo comando tinha pulado o build sem erro ("Canceled by Ignored Build Step").
- Efeito: o admin em produção ficou no último deploy bom. A PR #548 não mexia em `apps/admin`, então nada se perdeu; o defeito é só da checagem.

A D-PROD-275 já dizia "sem o SHA, ou se ele não estiver no clone, o build roda". O comando não cumpria a segunda parte. O do site (`vercel.json`) tinha o mesmo defeito; ainda não tinha disparado.

## 2. Mudança

Os dois `ignoreCommand` (site e admin) passam a ter o mesmo formato, que só sai com 0 ou 1:

```sh
[ "$VERCEL_GIT_COMMIT_REF" != main ]&&exit 0;S=$VERCEL_GIT_PREVIOUS_SHA;[ -n "$S" ]&&git cat-file -e "$S^{commit}" 2>/dev/null&&git diff --quiet "$S" HEAD -- <caminhos>&&exit 0;exit 1
```

- O comando é escrito compacto de propósito: a Vercel recusa `ignoreCommand` com mais de 256 caracteres (o deploy falha na validação do `vercel.json`). O site fica com 232 e o admin com 217.

| Situação | Antes | Agora |
|---|---|---|
| Fora da `main` | pula (0) | pula (0) |
| `main` sem SHA anterior | build (1) | build (1) |
| `main` com SHA fora do clone | **falha (128)** | **build (1)** |
| `main` sem mudança nos caminhos | pula (0) | pula (0) |
| `main` com mudança nos caminhos | build (1) | build (1) |

- Os caminhos de cada projeto não mudam: o site ignora `docs/`, `tests/`, `backend/tests/`, `.github/` e `*.md`; o admin olha `apps/admin`, `package.json` e `package-lock.json` da raiz.
- Custo: quando o SHA não está no clone, sai um build a mais (≈ US$ 0,02, D-PROD-275) em vez de um deploy com falha.
- Sem efeito em código, banco, rotas, rewrites, headers ou funções.

## 3. Testes

`tests/smoke/vercelIgnoreCommand.test.js` (VI0 a VI8) roda os dois comandos de verdade, com `sh`, num repositório git temporário:

- VI0, para cada projeto: o comando cabe em 256 caracteres.
- VI1 a VI4, para cada projeto: fora da `main` pula; sem SHA faz o build; **SHA fora do clone faz o build e não falha**; sem mudança pula.
- VI5 a VI8: só documentação, os dois pulam; código do site, só o site faz o build; código do admin, os dois fazem o build; dependências da raiz, os dois fazem o build.

Resultado:

- Com a mudança: **14/14 verdes**.
- Com os comandos antigos (conferência do defeito): **2 falhas**, exatamente os dois VI3 (site e admin), que saem com 128 em vez de 1.

## 4. O primeiro envio desta PR

O primeiro commit da PR (`483f84b9`) tinha o comando em forma longa, com 283 (site) e 268 (admin) caracteres. Os dois previews da Vercel falharam na validação: "`ignoreCommand` should NOT be longer than 256 characters". Nada chegou à produção. O comando foi reescrito em forma compacta, com o mesmo comportamento, e o teste VI0 passou a conferir o limite.

No segundo envio (`d2d36116`), a etapa estática do CI falhou no gate QP-G1 (`scripts/tests/gates/quality-profile.test.mjs`): o teste novo citava `docs/x.md` e `'docs'` como texto, e o gate os lê como documentos do repositório. O repositório temporário passou a usar `docs/nota.txt`, e o commit de teste ganhou outro nome; o gate voltou a 45/45 e o `test:gates` inteiro a 1191/1191.

## 5. Depois do merge

- O próximo merge na `main` que toque o admin (ou cujo SHA anterior falte no clone) faz o build normalmente.
- O deploy com falha de `aa84908fb` fica no histórico da Vercel; não precisa ser refeito, porque o admin não mudou nesse commit.

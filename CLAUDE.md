# CLAUDE.md — MAIKE

> **Claude Code: leia este arquivo primeiro.** Pre-flight obrigatório em [`README_AI.md`](./README_AI.md).

## Produto

Sistema nativo e escalável de **Pecuária — Mapa Geral + Manejo**.

Foi originalmente construído na plataforma Base44 como um ERP amplo. O escopo foi
redefinido: o produto agora é **exclusivamente** o Mapa Geral e o manejo iniciado
a partir dele. Ver [`docs/engineering/DECISIONS.md`](./docs/engineering/DECISIONS.md) (D-PROD-01).

**Superfície primária:** `src/pages/MapaGeral.jsx`. A raiz `/` redireciona para lá.

**Missão ativa:** ver [`docs/engineering/CURRENT-STATE.md`](./docs/engineering/CURRENT-STATE.md)

## Referência arquitetural

O repositório **PROJETOMG** é o molde de **disciplina e arquitetura**:
API → service → repository → Prisma, migrations versionadas, tenancy desde o
primeiro model, erros padronizados, gates obrigatórios, uma missão por PR.

**Não é fonte** para copiar Studio, MDP/MMM, marketplace, runtime universal,
low-code ou intelligence engines (D-PROD-03).

## Leitura obrigatória (ordem)

1. [`README_AI.md`](./README_AI.md) — pre-flight e estado atual
2. [`docs/constitution/00-CONSTITUICAO.md`](./docs/constitution/00-CONSTITUICAO.md)
3. [`docs/constitution/07-DO-NOT-DO.md`](./docs/constitution/07-DO-NOT-DO.md)
4. [`docs/constitution/08-REGRAS-DE-IA.md`](./docs/constitution/08-REGRAS-DE-IA.md)
5. [`docs/engineering/CURRENT-STATE.md`](./docs/engineering/CURRENT-STATE.md)
6. [`docs/engineering/DECISIONS.md`](./docs/engineering/DECISIONS.md)
7. [`docs/engineering/ROADMAP.md`](./docs/engineering/ROADMAP.md)
8. [`docs/engineering/GATE-REGISTRY.md`](./docs/engineering/GATE-REGISTRY.md)
9. [`AGENTS.md`](./AGENTS.md) — comandos

**Histórico de chat de sessões anteriores não é autoritativo.**

## Regras invioláveis

| # | Regra | Gate |
|---|---|---|
| R1 | Rotas, menu, schemas e functions vivem dentro de `config/mapa-manejo-scope.json` | `gate:product-scope` |
| R2 | `MapaGeral` é a superfície primária | `gate:product-scope` |
| R3 | Nenhum import em `src/` pode apontar para arquivo inexistente | `gate:import-integrity` |
| R4 | Nenhum segredo literal em `src/`; nenhum `.env` versionado | `gate:no-secrets` |
| R5 | Referências a Base44 só podem **diminuir** | `gate:base44` |
| R6 | Governança vive em `docs/`, sem SSOT duplicado na raiz | `gate:governance-paths` |
| R7 | 1 missão = 1 PR. Sem misturar missões | revisão humana |
| R8 | Toda missão termina com relatório em `docs/engineering/` | revisão humana |
| R13 | **Sem referências externas:** nenhum nome de outro aplicativo, sistema ou empresa de software em código, testes, scripts, documentos, nomes de arquivo, commits ou PRs. Para uma referência, escreva "app de referência", sem nome nem endereço. Fontes técnicas (ex.: pesquisa pública de pastagens) e as ferramentas usadas por dentro ficam fora (D-PROD-393) | `gate:sem-referencias-externas` |
| R14 | **Paridade app × site:** regra de negócio, tela, formulário, configuração e gesto valem igual no app, no site no computador e no site no celular. Só os arquivos de `config/paridade-app-site.json` perguntam se a tela roda no app, e só por coisa do aparelho (D-PROD-445) | `gate:paridade-app-site` |
| R15 | **Tudo vale no iOS e no Android:** toda mudança de tela, componente ou visual vale também no app do iPhone e no do Android, com o mesmo modelo visual da web; no iPhone com componentes do sistema quando já existem. Uma peça só do iPhone precisa desenhar igual no aparelho; se não der para garantir, vale a peça da web. Todo botão do topo do celular (`.mk-mhdr`) leva `data-topo-simbolo`, e só botões aparecem no topo do iPhone (D-PROD-521) | revisão humana + `gate:paridade-app-site` |
| R16 | **Padrão nativo do iPhone:** no iPhone, todo controle que tem um igual do sistema é o do sistema, pelas pontes de `src/lib/nativo/*` (topo, barra de baixo, menu suspenso, lista de escolha com pesquisa e símbolos, chave, data, diálogo, retorno tátil). Tela nova usa as pontes, nunca uma imitação da web. A web (computador, celular, Android) espelha o mesmo visual. O código nativo é Swift com UIKit (SwiftUI só em tela nova e fechada), com fonte, cor, símbolo, animação e vibração do sistema. Toda PR de tela diz na DECISIONS como cumpre a R16 e se precisa de build novo do iOS. Lista conferível na seção "Regra: padrão nativo do iPhone" de [`docs/engineering/APP-ANDROID-IOS.md`](./docs/engineering/APP-ANDROID-IOS.md) (D-PROD-564) | revisão humana + `gate:paridade-app-site` + `gate:sem-referencias-externas` |
| R17 | **Ícones de um lugar só:** módulo, ação padrão e status pegam o ícone de `src/lib/icones/iconesDoSistema.js` (Lucide na web/Android, SF Symbols no iPhone); telas e submenus vão só com texto; o ícone tem que condizer com o que é. Regras em [`docs/engineering/ICONES.md`](./docs/engineering/ICONES.md) (D-PROD-565) | `tests/smoke/iconesSistemaD565.test.js` + revisão humana |
| R18 | **Idioma e formato regional:** em arquivo que já usa `t()` de `src/lib/i18n`, todo texto novo entra por `t("dominio.chave", "texto em português")` com as traduções en-US e es-419 (os outros entram quando a tela for traduzida); número, moeda, data, fuso e unidade saem das camadas `src/lib/regional`, `src/lib/dinheiroDecimal.js` e `src/lib/diaCivil.js`, nunca de `"pt-BR"`, `R$` ou `America/...` escritos na tela. Idioma não muda moeda, valor nem dado gravado. Guia em [`docs/engineering/I18N.md`](./docs/engineering/I18N.md) (D-PROD-710) | `gate:i18n` + `gate:formatos-regionais` |

Desde a **P3** as regras de backend deixaram de ser futuras e têm gate próprio:

| # | Regra | Gate |
|---|---|---|
| R9 | Todo model tenant-scoped tem `cliente_id` obrigatório. Exceções fechadas: `Cliente` (raiz, D-PROD-22), exatamente os nove models do catálogo global listados em `tenancy.globalCatalogModels` (D-PROD-60) e exatamente os quatro models da identidade do proprietário em `tenancy.productAdminModels` (D-PROD-70), ambos em `config/modelobase1-pecuario.json`. Nenhuma outra | `gate:tenancy` |
| R10 | Índice e unique tenant-scoped começam por `cliente_id` | `gate:indices` |
| R11 | O tenant vem de `auth_context`, nunca de `body`, `query`, `params`, `headers` ou `cookie` | `gate:tenancy` |
| R12 | Zero Base44 no backend, em qualquer forma de carregamento | `gate:tenancy` |

Ver [`docs/engineering/GATE-REGISTRY.md`](./docs/engineering/GATE-REGISTRY.md).

## Antes de qualquer PR

```bash
npm run verify:all
```

## Como abrir PRs (pedido do proprietário, 11/12/2026)

Cada PR aberta e cada push geram build e consomem o limite da hospedagem. Por isso:

- Cada pedido do proprietário vira **uma PR só**, com tudo junto.
- Não abrir outra PR da mesma frente até a anterior entrar na `main`.
- Poucos pushes: juntar os commits e mandar de uma vez, nunca um push por commit.
- No máximo **2 PRs abertas por frente** de trabalho.
- Nunca misturar configuração (regra, dado, banco) e visual na mesma PR.
- Merge assim que a verificação passar e não houver conflito.

## Memória

Memória do projeto é o **repositório**, não o chat. Toda decisão vai para
[`docs/engineering/DECISIONS.md`](./docs/engineering/DECISIONS.md) com identificador próprio.

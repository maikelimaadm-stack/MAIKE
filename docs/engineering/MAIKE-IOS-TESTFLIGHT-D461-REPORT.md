# MAIKE-IOS-TESTFLIGHT — App do iPhone e iPad no TestFlight (D-PROD-461)

**Data:** 2026-12-08 · **Branch:** `feat/ios-testflight` · **Decisão:** [D-PROD-461](./DECISIONS.md)

## Objetivo

Levar o app (a mesma base do site e do Android, Capacitor) para o iPhone e o iPad, primeiro no TestFlight
(teste interno), sem custo: compilação no Codemagic, só no Mac mini M2 e só quando alguém inicia o build.

## O que entrou

### Compilação e envio (Codemagic)

- `codemagic.yaml`, workflow `ios-testflight`: Xcode 26.5, Node 22.12.0 para o Capacitor e o build do site com
  Node 20.19.0 (o `tailwind.config.js` quebra no Node 22), `npm ci --include=dev`, assinatura criada pela chave da
  App Store Connect (`fetch-signing-files --create`), envio ao TestFlight sem revisão beta (`submit_to_testflight: false`).
- Grupos de variáveis no Codemagic: `app_store_credentials` e `mak_build_env`. Nenhum valor no repositório.
- Build 12 (versão 1.0) gerado em 2026-12-07 a partir de `62775bb`, em menos de 5 minutos.

### Projeto iOS

- `Info.plist` (permissões em português, versão), `PrivacyInfo.xcprivacy`, ícone e telas de abertura, plugins por SPM
  (`ios/App/CapApp-SPM/Package.swift`), esquema `App` compartilhado.
- `SceneDelegate.swift`: gesto de voltar do sistema.

### Controles do sistema no iPhone (R14)

Escolha do proprietário: "Só controles do sistema". Cada arquivo que pergunta pela plataforma está em
`config/paridade-app-site.json` com o motivo:

| Arquivo | O que faz |
|---|---|
| `src/lib/nativo/areaSeguraIos.js` (ligado por `comportamentoNativoIos.js`) | `viewport-fit=cover` só no iOS: o topo não fica embaixo do relógio e do Wi-Fi |
| `src/lib/nativo/dataNativaIos.js` | seletor de data do sistema nos campos do `MgDatePicker` |
| `src/lib/nativo/escolhaNativaIos.js`, `useEscolhaNativaIos.js` | lista de opções do sistema nas escolhas curtas (`MgSelect`, `B1Select`, filtros rápidos de escolha única, "Ordenar") |
| `src/lib/nativo/dialogoNativo.js` | caixas de aviso do sistema com "MAK Gestão" no título (antes aparecia "localhost") |
| `src/lib/nativo/hapticaIos.js` | vibração leve ao salvar, excluir e marcar |
| `src/lib/mapaNativo/religarMapaIos.js` + `scripts/app/remendar-google-maps.mjs` | o mapa do Google não fica branco ao voltar ao Mapa Geral |
| `src/components/assistente/assistenteLigado.js` | IA desligada no app do iPhone (decisão do dono) |

### Igual em todo lugar

- Saíram o estilo próprio do iPhone (`src/styles/ios-nativo.css`, classe `plataforma-ios`) e a seção recolhível sem
  uso (`SecaoRecolhivel`). Botões, campos, chips, chaves, listas e folhas seguem o mesmo desenho em todo lugar; o
  visual novo vem do design system (PR #554), para todas as plataformas.
- Folhas (`MobileSheet` + `src/components/common/folhaDetentes.js`): a escolha do detente ao soltar o dedo e o
  teclado (campo focado abre a folha grande e o gesto não a arrasta) valem em toda tela de celular, pela largura.
- Mapa: quando o WebGL se perde com o mapa escondido, o mapa é recriado em qualquer aparelho
  (`contextoWebGLPerdido`, agora em `src/lib/maplibre/falhaWebGL.js`).
- `maikeConfirmar.js` não pergunta mais pela plataforma: sem host, chama `confirmarNativo`, que decide.

### Gate

- `gate:paridade-app-site` reconhece `ehIos()` e `ehAppNativo()` como pergunta pela plataforma
  (`scripts/tests/gates/paridade-app-site.test.mjs` cobre).

## Testes

- `tests/smoke/areaSeguraIos.test.js`: cover sem classe de plataforma; `index.html` sem `viewport-fit`.
- `tests/smoke/folhaDetentes.test.js`: detentes, celular pela largura, teclado, nenhuma pergunta pela plataforma.
- `tests/smoke/escolhaNativaIosSelects.test.jsx`: selects e `abrirEscolhaNativaIos` (iOS abre e aplica; cancelar não
  aplica; site e Android não abrem; acima do máximo não abre).
- `tests/smoke/religarMapaIos.test.js`, `nativoWrappers.test.js`, `notificacoesConfirmacoes.test.jsx`.
- `npm run verify:all`: ver a seção "Resultado" abaixo.

## Resultado

`npm run verify:all` (2026-12-08): todos os gates passam; `test:gates` 1194 aprovados, 0 falhas; `lint` 0 erros
(2 avisos antigos, fora desta missão); `test:smoke` 473 arquivos, 5482 testes aprovados; `build` e `build:admin` ok.
`test:backend` precisa de PostgreSQL real e roda na CI (esta missão não mexe no servidor).

## Riscos e o que conferir no TestFlight

- Gesto de voltar do iPhone: volta a página pelo histórico; com uma folha aberta volta a página em vez de fechá-la, e
  pode disputar com o arraste do mapa na borda esquerda.
- Nada foi testado num iPhone real ainda: área do relógio, lista de opções, seletor de data, vibração e o mapa ao
  voltar de um módulo precisam ser conferidos no aparelho.
- A partir de abril de 2027 a Apple exige o SDK do iOS 27 (Xcode 27) nos builds.

## Fora desta missão

- Páginas legais (privacidade e termos), exclusão de conta por anonimização, conta de demonstração, metadados,
  capturas de tela e questionário de privacidade da loja.
- Design system G3 (PR #554): ao entrar, fica uma solução só para a área do relógio (a do design system, com os tokens
  `--ds-*`), e `areaSeguraIos.js` sai se o `index.html` passar a ter `viewport-fit=cover` para todos.

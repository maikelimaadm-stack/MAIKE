# MAIKE G4 — correção da entrega parcial

Branch: `codex/maike-ds-g4-01-preview`. Base: `1ea005f2b87734ea4035a3a3de7869a55d5c7394`.
Laboratório da branch: https://maike-git-codex-maik-43c54a-httpsgithubcommaikelimaadm-stackmak.vercel.app/designlab (verificado após o deploy).
Prévia imutável verificada: https://maike-gcflsbteg-httpsgithubcommaikelimaadm-stackmak.vercel.app/designlab
Código publicado: `f02574c1ace380bbdaab8f655a7c187a71de7cab`; deploy `dpl_AzRrC5jAF2ZgSuS7sqHtuBMWBGb7`, READY, ambiente Preview.
Verificação publicada: login obrigatório, laboratório incluído no JS da prévia, API sem sessão = HTTP 401.
Sem PR, merge, alteração de produção ou migration. Esta é uma fatia de fundação e comparação verificável,
não uma declaração de migração de todos os componentes nem de certificação dos quatro sistemas operacionais.

## Entrega implementada

- Checkout completo: 4.100 arquivos rastreados na base, nenhum ausente. Backend, iOS, Android, admin e documentos presentes.
- Inventário reproduzível: 60 folhas CSS do aplicativo, 335 arquivos de componentes, 944 definições de 412 tokens,
  85 arquivos com referências de movimento e 16 arquivos de código nativo. Inclui estilos inline, keyframes,
  integrações Capacitor, ordem CSS e 26 grupos de regras exatamente repetidas. O inventário de apresentação
  é do aplicativo principal; o admin continua uma aplicação isolada, sem migração visual nesta missão.
- Catálogo central `contratos.js`: dono, API, acessibilidade e cobertura de 11 famílias, consumido pelo laboratório.
  Contrato de mutabilidade único para B1Switch/ChaveDoSistema.
- Adaptadores centrais de apresentação: web, iOS, Android e Windows. Sem quatro bibliotecas, condicionais de
  plataforma nas telas, mudança do host por user-agent ou dependência nova.
- Um dono por pressão: o motor legado deixa os controles aderidos ao controlador G4; a captura da âncora e a
  ação permanecem. Teclado, scroll, arrasto, cancelamento, readonly, disabled e busy são preservados.
- Política temporal comum em Dialog, Popover, DropdownMenu e Progress. Mesma geometria e identidade em repouso.
  As três definições de perfil duplicadas no CSS saem; valores por perfil ficam no adaptador.
- Props e refs reais nos wrappers Radix e tabela; quatro supressões que ficaram desnecessárias foram removidas.
  A catraca permanece intacta: 258 diagnósticos antes, 196 depois, sem alteração de baseline ou cobertura.
- `PoliticaMotionNativa`: UIKit consulta Reduce Motion a cada transição de barras, listas e menus. Mantém os
  renderers UIKit existentes; não cria uma sobreposição SwiftUI nem chama animação CSS de componente nativo.
- Encaminhamento explícito `/designlab` e `/designlab/` na hospedagem SPA, com prova que cruza o manifesto técnico e a configuração de deploy.
- Laboratório em `/designlab`, dentro do App e depois da autenticação normal. Só o build Preview da branch
  autorizada o habilita; produção permanece desabilitada. Sem usuário, senha, token ou bypass embutidos.
- A regra de build mantém os casos anteriores de main/documentação e libera somente esta branch técnica
  adicional; cabe no limite de 256 caracteres. Não libera outras branches.

## Comparação funcional

O G3 é o conjunto atual de componentes, com o movimento legado e sem o controlador G4. Não é um snapshot de uma
versão remota antiga. O G4 usa os mesmos componentes e contratos, com os adaptadores e o controlador central.
Os painéis têm documentos isolados; perfil, tema e tokens do laboratório não alteram o host do aplicativo.

Controles: quatro perfis, claro/escuro, normal/Reduce Motion, velocidade normal/câmera lenta G4, viewport amplo,
celular 390 px e tablet 768 px. G3 preserva os tempos originais; G4 exibe seus tempos solicitados. A preferência
de redução de movimento do sistema continua prevalecendo.

| Família | Componentes reais exercitados | Entrega |
|---|---|---|
| Botões | Button, PillBtn, IconBtn | Ação única, pressão, disabled e busy |
| Campos | Input, B1Field | Edição, rótulo, erro e campo desativado |
| Seletores | B1Select | Escolha, pesquisa/lista e fallback existentes |
| Chaves | B1Switch, ChaveDoSistema | Valor booleano, leitura e disabled |
| Checkboxes | Checkbox | Marcação e disabled, sem renderer duplicado |
| Menus | Popover e MenuList | Ação, fechamento, portal e foco |
| Janelas | Dialog | Título, descrição, campo, Escape e retorno de foco |
| Cabeçalhos | CadastroWorkspaceHeader | Título, voltar e toolbar |
| Navegação | ViewSwitch | Registro, tabela e cartões |
| Listas/filtros | Input e Table | Busca local, vazio e visualizações |
| Estados | Progress e controles reais | Carregamento local, erro e transição |

As amostras não chamam services de gravação. O login visual foi testado pelo backend real contra um banco local
descartável, com conta exclusiva de teste. Nenhuma conta ou base de produção foi usada nessa automação.

## O que é nativo e o que é simulado

- **Web no laboratório:** todos os painéis de comparação, inclusive os perfis iOS, Android e Windows. A seleção
  de perfil não injeta bridge nem transforma HTML em UIKit, Material ou WinUI. A tela informa isso explicitamente.
- **UIKit existente no app:** barras, listas e popover implementados em Swift; o botão de teste do Lab só chama
  o menu quando o bridge confirma a capacidade. No navegador ele fica desativado.
- **Novo nesta fatia nativa:** política UIKit de Reduce Motion; precisa de build novo. Não foi compilada com Xcode
  nem exercitada em aparelho nesta máquina Linux. UIView continua usando as animações do sistema; nenhuma
  implementação manual adicional em Core Animation ou SwiftUI foi necessária para essa política.
- **Switch WebKit:** o `input switch` existente não é um UISwitch UIKit; não é apresentado como tal.
- **Android:** referências técnicas de comportamento Material Design 3 nos adaptadores; sem novo renderer nativo
  nem validação em aparelho. A identidade do MAIKE e o host real continuam os existentes.
- **Windows:** referência de comportamento Fluent 2; fallback web, sem host WinUI implementado ou validado.
- **Validação em dispositivo nativo nesta entrega:** nenhuma. Não há certificação multiplataforma.

## Validação e evidências

- Matriz estática oficial: `npm run verify:all -- --pular=test:backend,test:smoke`, exit 0, incluindo gates, tipos, lint, build do aplicativo, build do admin e isolamento dos bundles. Backend e smoke foram executados separadamente, não omitidos da validação consolidada.
- Primeira execução monolítica: exit 1; 5992 smoke passaram, 15 falharam. Esse log permanece reprovado. As falhas de código/configuração foram corrigidas sem mudar os gates: ordem CSS, configuração central, seletores do Lab, regra de build e remendos da instalação. Um módulo foi alterado durante aquela execução; ela não é certificação de um commit imutável.
- Reteste das 13 suítes antes reprovadas: 267/268 passaram juntos; o único timeout foi no seletor com 1001 registros. O arquivo foi repetido isoladamente e seus 35 testes passaram, sem aumentar timeout. Resultado consolidado dessas suítes: 268 casos com observação de sucesso. Logs originais e retestes estão separados.
- Backend: todos os 225 arquivos foram exercitados nos quatro shards oficiais, com PostgreSQL 16.13 descartável por cluster. Shards 1, 3 e 4: exit 0. Shard 2 teve 14 casos reprovados por alias de host local e allowlist ausente; as três suítes afetadas foram repetidas com o alias local e `FRONTEND_ORIGINS` da CI: 41 testes, 41 pass, exit 0. Consolidado: 2669 casos aprovados e 6 TODO preexistentes; nenhum TODO é apresentado como teste aprovado.
- 38 testes direcionados de contratos/controlador/Lab passaram. Chromium: 19 verificações funcionais, inclusive login real no banco local, igualdade representativa de geometria em repouso, foco do modal, filtros, perfis e redução de movimento. A geometria espera o carregamento das fontes.
- Checagem da hospedagem depois da correção da rota: PASS; 52 testes (38 G4 e 14 da regra de build), URL respondendo e login real obrigatório na publicação.
- Build padrão sem laboratório: PASS, nenhum chunk/texto do Design Lab no bundle. O build de prévia habilita a rota apenas na branch autorizada.
- Tipos do frontend: 196 diagnósticos herdados, sem regressão; backend: zero. Baselines e cobertura não foram alterados.
- Não houve novo `verify:all` monolítico completo depois das correções. A evidência final é a matriz e os retestes acima; não é declarada certificação integral de release. Sem merge nem produção.

Saída da matriz estática, sem converter etapas separadas em PASS fictício:

```text
test:gates           PASS           0     478.1s  npm run test:gates
  governance-paths     PASS           0      689ms  npm run gate:governance-paths
  package-sync         PASS           0      537ms  npm run gate:package-sync
  product-scope        PASS           0       1.2s  npm run gate:product-scope
  api-boundary         PASS           0       7.7s  npm run gate:api-boundary
  native-api           PASS           0      702ms  npm run gate:native-api
  setor-native         PASS           0      928ms  npm run gate:setor-native
  marca-native         PASS           0      977ms  npm run gate:marca-native
  unidade-medida-native PASS           0      717ms  npm run gate:unidade-medida-native
  tarefa-cadastro-native PASS           0      685ms  npm run gate:tarefa-cadastro-native
  lote-native          PASS           0      693ms  npm run gate:lote-native
  lancamento-tarefa-native PASS           0      835ms  npm run gate:lancamento-tarefa-native
  p52-cadastros-estoque-native PASS           0      688ms  npm run gate:p52-cadastros-estoque-native
  p54-base44-exit      PASS           0      404ms  npm run gate:p54-base44-exit
  p55-base44-exit-final PASS           0      600ms  npm run gate:p55-base44-exit-final
  area-pastagem-native PASS           0      746ms  npm run gate:area-pastagem-native
  map-geography-native PASS           0      744ms  npm run gate:map-geography-native
  usuario-admin        PASS           0      656ms  npm run gate:usuario-admin
  source-closure       PASS           0      748ms  npm run gate:source-closure
  import-integrity     PASS           0      884ms  npm run gate:import-integrity
  admin-isolation      PASS           0      719ms  npm run gate:admin-isolation
  no-secrets           PASS           0       6.3s  npm run gate:no-secrets
  sem-referencias-externas PASS           0      17.4s  npm run gate:sem-referencias-externas
  paridade-app-site    PASS           0      839ms  npm run gate:paridade-app-site
  base44               PASS           0      438ms  npm run gate:base44
  modelobase1-pecuario PASS           0      324ms  npm run gate:modelobase1-pecuario
  motorbase1-independence PASS           0       2.2s  npm run gate:motorbase1-independence
  tenancy              PASS           0      703ms  npm run gate:tenancy
  rebanho-ssot         PASS           0      602ms  npm run gate:rebanho-ssot
  indices              PASS           0      406ms  npm run gate:indices
  deploy-migrations    PASS           0      696ms  npm run gate:deploy-migrations
  supabase-public-grants PASS           0      416ms  npm run gate:supabase-public-grants
  prisma:generate      PASS           0      10.5s  npm run prisma:generate
  types                PASS           0      50.7s  npm run gate:types
  typecheck:backend    PASS           0      45.0s  npm run typecheck:backend
  lint                 PASS           0      90.0s  npm run lint
  build                PASS           0      66.9s  npm run build
  build:admin          PASS           0       4.9s  npm run build:admin
  admin-isolation:bundles PASS           0      721ms  npm run gate:admin-isolation

  Total: 799.0s
  Puladas (rodam em outro job): test:backend, test:smoke

TODAS AS ETAPAS PASSARAM
```


Evidências em `/workspace/artifacts/maike-g4-real/`: `inventario-completo.json`, `g4-lab-browser.json`,
`g4-lab-desktop-claro.png`, `g4-lab-desktop-escuro.png`, `g4-lab-modal-real.png`,
`g4-lab-mobile-componentes.png` e `g4-lab-mobile-modal.png`. As capturas renderizam componentes reais.
A prova de geometria é representativa dos controles no laboratório; não certifica pixels de todas as telas.

## Arquivos alterados ou criados

- `config/mapa-manejo-scope.json`
- `docs/engineering/CURRENT-STATE.md`
- `docs/engineering/DECISIONS.md`
- `docs/engineering/DESIGN-SYSTEM.md`
- `docs/engineering/MAIKE-G4-CORRECAO-REPORT.md`
- `docs/engineering/MAIKE-G4-INVENTARIO.md`
- `ios/App/App/ListaNativa.swift`
- `ios/App/App/MenuNativo.swift`
- `ios/App/App/NavegacaoNativa.swift`
- `ios/App/App/TopoNativo.swift`
- `scripts/dev/inventario-design-system.mjs`
- `src/App.jsx`
- `src/components/cadastro/base1/B1Switch.jsx`
- `src/components/cadastro/base1/Base1Ui.jsx`
- `src/components/cadastro/base1/CadastroBase1Grade.jsx`
- `src/components/cadastro/base1/ConfiguracaoColunasLegacyDialog.jsx`
- `src/components/cadastro/base1/movimentoBase1.js`
- `src/components/common/ChaveDoSistema.jsx`
- `src/components/design-lab/DesignLab.jsx`
- `src/components/design-lab/design-lab.css`
- `src/components/ui/checkbox.jsx`
- `src/components/ui/dialog.jsx`
- `src/components/ui/dropdown-menu.jsx`
- `src/components/ui/popover.jsx`
- `src/components/ui/progress.jsx`
- `src/components/ui/table.jsx`
- `src/config/runtimeConfig.js`
- `src/index.css`
- `src/lib/designSystem/adaptadores.js`
- `src/lib/designSystem/contratos.js`
- `src/lib/designSystem/interacoesAdaptativas.js`
- `src/lib/designSystem/laboratorio.js`
- `src/styles/ds-motion.css`
- `src/styles/ds-tokens.css`
- `tests/smoke/designLabG4.test.jsx`
- `vercel.json`
- `vite.config.js`

## Limites e continuidade

A centralização de todo o legado dos 335 arquivos não terminou nesta fatia. O inventário é completo para a
apresentação do aplicativo, mas os 26 grupos de regras repetidas não foram apagados automaticamente: igualdade
textual não prova redundância entre temas, breakpoints e contextos de cascata. A migração deve continuar por
família, com provas de repouso e comportamento antes de remover cada override. Gestos complexos e morphs
legados ainda têm tempos próprios; esta entrega não afirma unificação integral deles.

Próximas validações: compilar iOS, testar UIKit/VoiceOver/Dynamic Type/Reduce Motion em aparelho; testar Android
em dispositivo; definir um host Windows antes de prometer controles WinUI. Fazer esses passos não autoriza merge
nem produção. MotorBase1 de negócio, APIs, autenticação, permissões, offline, mapas, ícones e dados não foram
migrados ou redesenhados. As únicas mudanças no movimento Base1 são de apresentação e propriedade da pressão.

## Fechamento das pendências

Tarefa B (visual por plataforma), sem mudar cores, ícones, posições nem regra de negócio. Tudo condicionado a
`html[data-ds-interacao-host="ios|android|windows|web"]`; provas em `tests/smoke/plataformasG4.test.jsx`.

**Feito**
- `src/styles/ds-plataformas.css` (importado em `index.css`): iOS — curva spring-like (token do adaptador) na entrada
  de folhas/janelas, opacidade no pressed, lista agrupada (raio do grupo e fio de 0,5px); Android — ripple por
  `::after` com `currentColor` e opacidade por token, raios M3 via `--ds-r-menu/-campo/-check`, tokens de área segura;
  Web/Windows — `:focus-visible` com anel de 2px em `--ds-acento-texto` (≥3:1 nos dois temas, testado) e `cursor`
  só sob `(hover: hover)`; alvos de 44px (iOS) e 48px (Android) por `::before` absoluto, sem mover o repouso;
  Reduce Motion zera transições e troca a curva por linear.
- `adaptadores.js`: `ligarVoltarAndroidDs` (só host android; reaproveita `botaoVoltar.js`/D-PROD-427: Esc na camada de
  cima → passo da tela → `history.back()` se o roteador tem histórico → minimiza só na raiz; `main.jsx` passou a
  chamá-lo, sem segundo ouvinte), `garantirThemeColor` (só cria a meta se faltar; nunca troca a cor) e
  `ligarAtalhosDoHost` ("/" foca a busca visível em web/windows; nunca em campo, com modificador, composição ou janela
  aberta sem busca própria).
- Swift: `PoliticaMotionNativa.transicionar` usa cross dissolve de 0,15s sob Reduce Motion em vez de cortar
  (`NavegacaoNativa.swift`, `TopoNativo.swift`). Não compilado aqui.
- Migração só com atributos: `input`/`textarea` (`data-ds-interaction="field"`), `select` (conteúdo), `sheet`,
  `alert-dialog` e `tooltip` (`data-ds-surface`); contratos `field-ui`, `select-ui`, `sheet`, `alert-dialog`, `tooltip`.

**Não migrado, e por quê**
- `switch`, `tabs`, `radio-group`, `toggle`, `accordion` em `components/ui`: os arquivos não existem (o interruptor é
  `B1Switch`/`ChaveDoSistema`, já cobertos).
- Gatilho do `select`: abre no pointerdown; a pressão G4 não agregaria nada e mudaria o toque.
- Raio da `.mk-sheet` e do menu no iOS: as regras G3 usam `!important` e ID-hack; não foram brigadas. Só os tokens do
  Android e o grupo da lista (com o mesmo ID-hack, escopo iOS) foram sobrescritos.
- Safe-area no Android: só tokens; as 54 ocorrências de `env(safe-area-inset-*)` já cobrem o layout (padding no `body`
  duplicaria).
- `.mk-sheet` não ganha fade sob Reduce Motion (não é `data-ds-surface`).
- Não validado em aparelho: iOS/Android reais, Swift compilado, ripple e áreas de toque sobrepostas entre botões
  vizinhos.

**Coordenação com `feat/ios-cara-nativa`:** bounce, zoom, seleção, links externos e haptics ficam lá. Aquela branch
deve usar `html[data-ds-interacao-host="ios"]` como escopo em vez de criar `html.plataforma-ios`.

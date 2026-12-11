# MAIKE — padrão nativo do iPhone: regra R16 e auditoria (D-PROD-564)

Fatia: regra R16 e auditoria do padrão nativo · branch `visual-conta-menu-d564` · PR da D-PROD-564 (a mesma da Conta,
do menu lateral e dos filtros do mapa).

Só documentos. Nenhum código, teste, script ou `DECISIONS.md` foi mexido nesta parte.

---

## Pedido do proprietário

"percorra toda a configuração geral do sistema e veja os modelos Swift + SwiftUI + UIKit se estão padrões, precisamos
colocar regras para sempre seguir esse padrão". Ele listou: a linguagem Swift, SwiftUI, UIKit, Core Animation, Core
Haptics, o vidro do sistema, a biblioteca de símbolos do sistema, as diretrizes de interface do iPhone e o Xcode.

## O que entrou

| Onde | O quê |
|---|---|
| `CLAUDE.md` (regras invioláveis) | Linha **R16 — Padrão nativo do iPhone** |
| `docs/engineering/APP-ANDROID-IOS.md` | Seção "Regra: padrão nativo do iPhone (R16, D-PROD-564)", com a lista conferível em 4 partes: controles do sistema no iPhone, a web espelhando, o código nativo e o que a PR declara |
| `docs/constitution/07-DO-NOT-DO.md` | Linha **D28** (o que não fazer e o que fazer) |
| `docs/constitution/08-REGRAS-DE-IA.md` | Linha **A17** (proibição do agente) |
| `AGENTS.md` (Armadilhas) | Lembrete da R16 e do build novo do iOS |

R16 era o próximo número livre (R1 a R15 usados; R16 não aparecia em nenhum documento). D28 e A17 levam a nota de que
foram pedidas pelo proprietário e valem com a aprovação dele no merge manual (`00-CONSTITUICAO.md` §4), como a D27 e a
A16. A R16 não tem gate próprio: vale por revisão humana, `gate:paridade-app-site` e `gate:sem-referencias-externas`.

## Como ler a auditoria

- **Segue**: cumpre a R16 hoje, com a prova (`arquivo:linha`).
- **Em mudança nesta PR**: outra parte da PR D-PROD-564 está corrigindo. Onde eu vi a mudança na árvore de trabalho,
  cito a linha; onde só o coordenador informou, está escrito "informado, não conferido".
- **Fora**: ainda fora do padrão depois desta PR. Vai para a lista de pendências.
- **Não conferido**: não deu para confirmar só lendo o código.

As linhas citadas são as da árvore de trabalho em 2026-12-11, com outras partes da PR ainda mexendo nos arquivos.

---

## 1. Código nativo (`ios/App/App/*.swift`)

| Item da R16 | Situação | Prova |
|---|---|---|
| Linguagem Swift com UIKit | Segue | Todos os 6 arquivos começam por `import UIKit` (`AppDelegate.swift:1`, `ListaNativa.swift:1`, `MenuNativo.swift:1`, `NavegacaoNativa.swift:1`, `SceneDelegate.swift:1`, `TopoNativo.swift:1`) |
| SwiftUI só em tela nova e fechada | Segue (não usado) | Nenhum `import SwiftUI` em `ios/App/App/` |
| Barra de cima do sistema | Segue | `TopoNativo.swift:82` (`TopoDoSistema`), menus com `UIMenu` em `TopoNativo.swift:238-260` |
| Voltar só com a seta, à esquerda | Em mudança nesta PR (visto) | `TopoNativo.swift:109` (`backButtonDisplayMode = .minimal`) e o botão `voltar` sempre à esquerda; `ListaNativa.swift:146` |
| Barra de baixo do sistema, com símbolos do sistema | Segue | `NavegacaoNativa.swift:138` (`UITabBarItem` com `UIImage(systemName:)`) |
| Lista de escolha do sistema com a pesquisa do sistema | Segue | `ListaNativa.swift:108` (`.insetGrouped`), `:116` (`UISearchController`) |
| Fundo cinza agrupado opaco nas listas e no menu | Em mudança nesta PR (visto) | `ListaNativa.swift:143-144`, `:552`; `MenuNativo.swift:43-44` (`.systemGroupedBackground`; antes `.clear`) |
| Chave do sistema nas listas | Em mudança nesta PR (visto) | `ListaNativa.swift:458` (`UISwitch()`), evento `listaChaveou`; ponte `listaComChaveDisponivel()` em `abasNativasIos.js` |
| Símbolo do sistema por linha da lista | Em mudança nesta PR (visto) | campo `simbolo` da opção e `UIImage(systemName:)` em `ListaNativa.swift` (célula da opção) |
| Fonte do sistema com o tamanho de texto do aparelho | Lista e menu: em mudança / segue. **Topo: fora** | `ListaNativa.swift:381-402` e `MenuNativo.swift:65` usam `preferredFont`. `TopoNativo.swift:181` e `:186` usam `systemFont(ofSize: 16)` e `(ofSize: 12)`: tamanho fixo, não segue o tamanho de texto do aparelho |
| Cores do sistema (tema escuro automático) | Segue | `.label`, `.secondaryLabel`, `.systemRed`, `.systemBackground` (`NavegacaoNativa.swift:91`), `.separator` |
| Cor de destaque vinda da página | Não conferido | `TopoNativo.swift:280-287` monta `UIColor(red:green:blue:)` fixo a partir do texto da página. Não confirmei se a página manda de novo a cor quando o tema troca |
| Animação pelo sistema, com "Reduzir movimento" | Segue | `NavegacaoNativa.swift:6-13` (`PoliticaMotionNativa`, `UIView.animate`), `present`/`dismiss` com `PoliticaMotionNativa.animar` |
| Vibração pelo sistema | Segue (só seleção) | `MenuNativo.swift:93`, `ListaNativa.swift:477`, `:506` (`UISelectionFeedbackGenerator`) |
| Menu suspenso preso ao botão | **Fora (parcial)** | `MenuNativo.swift:22` é uma tabela própria em pop-up (`UITableViewController`, largura fixa 250 e linha fixa 44 em `:28-29`), não o menu do sistema (`UIMenu`) que o topo já usa |

## 2. Pontes (`src/lib/nativo/*`)

| Ponte | Situação | Prova |
|---|---|---|
| `topoNativoIos.js`, `useTopoNativoIos.js` (topo) | Segue | Lê o cabeçalho da página e manda ao sistema (`topoNativoIos.js:1-10`) |
| Símbolos do topo | **Fora (parcial)** | `topoNativoIos.js:12-25`: só 12 ícones têm símbolo; o resto cai em `circle` (`:28`) |
| `abasNativasIos.js`, `useAbasNativasIos.js` (abas) | Segue | `SIMBOLO_DA_ABA` em `abasNativasIos.js:37-43`; aba sem símbolo cai em `circle` (`:63`) |
| `listaDoSistema.js` (lista) | Segue | Usada por `B1Select.jsx:6`, `MgSelect.jsx:7`, `ui/select.jsx:9`, `FiltrosRapidos`, `B1MultiSelecao`, `CampoEscolha`, `SeletorPaginadoGestao`, `MapaFiltroSelecao` |
| `menuDoSistema.js` (menu suspenso) | Segue | Usado por `MenuPresoAoCampo.jsx:6,45-48` e `B1Select.jsx:101` (lista curta) |
| `dataNativaIos.js` (data) | Segue no `MgDatePicker` | `dataNativaIos.js:1-12`. Campos `input type="date"` soltos: ver 5.4 |
| `dialogoNativo.js` (diálogo) | **Fora (parcial)** | Só é usado quando não há janela da página montada: `maikeConfirmar.js:28-38`. Com o `MaikeAvisosHost` montado (o normal), o iPhone mostra a janela da página, não a do sistema |
| `hapticaIos.js` (vibração) | Segue (parcial) | `hapticaIos.js:14-16` (leve, seleção, sucesso), ligado em `comportamentoNativoIos.js:9`. Não há vibração de erro nem de aviso; sucesso só em `maikeNotify.jsx:4` |
| `linksExternosIos.js`, `abrirPaginaPublica.js` | Segue | navegador interno do sistema (D-PROD-537) |
| `areaSeguraIos.js`, `comportamentoNativoIos.js` | Segue | só coisa do aparelho (R14) |

## 3. Configuração do design system (`src/styles/*.css`)

| Item | Situação | Prova |
|---|---|---|
| Fundo agrupado cinza | Segue | `ds-tokens.css:7` (`--ds-bg:#F2F2F7`, D-PROD-553) |
| Linha cinza suave da tabela | Segue na tabela padrão | `ds-tokens.css:15` (`--ds-linha:#E5E5EA`), usada em `ds-tabela-registro-d532.css:29,85`. Outras tabelas: em mudança nesta PR (informado, não conferido) |
| Caixa de marcar quadrada | Segue nas peças; **fora** no `input` comum | `ds-selecao.css:77-89` com `--ds-r-check:6px` (`ds-tokens.css:52`). O `input type="checkbox"` comum só ganha `accent-color` (`ds-selecao.css:132-134`): o desenho é o do navegador. Em mudança nesta PR (informado, não conferido) |
| Sem vidro em lista, menu e folha | **Fora hoje**, em mudança nesta PR (informado) | Vidro com branco fixo em `cadastro-b1-controls.css:7-23` (`rgba(255,255,255,0.72)` + desfoque) e `mk-unificado.css:150-158` (`.mk-sheet`, `.mk-select`, `.cmd-panel`, `.mk-map-filter-sheet`…). O branco fixo também não segue o tema escuro |
| Vidro só nas barras | Segue | `ds-vidro.css:1-11`; celular sem vidro nas barras (`ds-vidro.css:56-69`, D-PROD-498) |
| Cartão do mapa com branco fixo | **Fora** | `mk-unificado.css:241-245` (`rgba(255, 255, 255, .86)`), não segue o tema escuro |
| Botões em famílias | Segue | `ds-botoes-celular.css:1-10` (D-PROD-496 e D551) |
| Chave com o desenho do sistema | Segue | `ChaveDoSistema.jsx:5-12` (D-PROD-536); `ui/chave.jsx` nova nesta PR |
| Efeito só da web na chave | **Fora** | `mk-toggles.css:96-100`: brilho e desfoque na bolinha durante o toque, também no iPhone |
| Subida própria dos pop-ups | **Fora** (no iPhone) | `cadastro-b1-controls.css:22,34` (`b1-glass-rise`), sem exceção para o iPhone |
| Movimento com "Reduzir movimento" | Segue | `ds-motion.css:12-24` |
| Comportamento do aparelho no iPhone | Segue | `ios-nativo.css:1-30` (só `html.plataforma-ios`) |
| Fonte | **Fora (decisão)** | `ds-tokens.css:71` (`--ds-fonte: Inter, …, -apple-system`) e `index.html:15` carrega a fonte da web. No iPhone o texto da página não é a fonte do sistema nem segue o tamanho de texto do aparelho |
| Tema claro e escuro | Segue nos tokens | `ds-tema-escuro.css`, `ds-tokens.css:89` |

## 4. Peças (`src/components/ui/*`, `common/*`, `cadastro/base1/*`)

| Peça | Situação | Prova |
|---|---|---|
| `B1Select`, `MgSelect`, `ui/select` | Segue | pela lista do sistema (ver 2). `<select>` só aparece em comentário de `B1Select.jsx:36,41,54` |
| `MenuPresoAoCampo` | Segue | menu do sistema no iPhone (`MenuPresoAoCampo.jsx:11,45-67`) |
| `FolhaDeMenu`, `MenuDaTela` | **Fora (decisão)** | Folha da página também no iPhone (`FolhaDeMenu.jsx:1-3`, `MenuDaTela.jsx`, D-PROD-495/521). A linha com `suspenso` já abre o menu do sistema (D-PROD-564) |
| `ui/dropdown-menu` | Segue | só no computador: `SelecaoAreasMapa.jsx:564` e `LegacyRecordToolbar.jsx:214` abrem com `!celular`; `Layout.jsx` e `NavegacaoLateral.jsx` (menu lateral do computador) |
| `ui/checkbox` | Segue | classe `ds-check` (`checkbox.jsx:12`) |
| Caixas de marcar soltas | Em mudança nesta PR (informado) | `input type="checkbox"` em `MapaFiltroSelecao.jsx:158-160`, `LinhaImportacao.jsx:99`, `Base1Ui.jsx:237,309`, `B1MultiSelecao.jsx:88`, `ConfiguracaoColunasLegacyDialog.jsx:34`; desenho próprio em `lancamento-lote.css:1328-1330` (`.mk-mv__check`) |
| `ConfirmDialog`, `alert-dialog`, `MaikeAvisosHost` | **Fora (parcial)** | Janela da página no iPhone (ver `dialogoNativo.js` em 2) |
| `MgDatePicker`, `B1DatePicker` | Segue | seletor do sistema no iPhone (`dataNativaIos.js`) |
| `ChaveDoSistema`, `ToggleSwitch`, `B1Switch`, `ui/chave` | Segue | uma chave só (`ToggleSwitch.jsx:5-8`, `B1Switch.jsx:5-6`) |

## 5. Telas

### 5.1 Casca (`src/Layout.jsx`)

| Item | Situação | Prova |
|---|---|---|
| Voltar só com o ícone, à esquerda (celular) | Segue | `Layout.jsx:925-928` (`ChevronLeft`, `aria-label`, sem texto) |
| Salvar e Cancelar só no topo (celular) | Segue | `Layout.jsx:905-919` (✓ no topo, D-PROD-467) |
| Menu lateral e Minha conta | Em mudança nesta PR | commit `c254fcb` (`NavegacaoLateral.jsx`, `mk-menu-lateral.css`, `MinhaConta.jsx`, `mk-minha-conta.css`) |

### 5.2 Telas do motor Base1

Usam `CadastroBase1Screen` e as peças da seção 4, então herdam o que a seção 4 diz: Bebedouros, CadastroLotes,
CadastroSetores, Categorias, CategoriasManejo, Culturas, CurvasGanho, Empresa, Estacoes, Formulacoes, GruposAtividades,
LocaisEstoque, Marcas, ModelosProcesso, Parceiros, ProcessosArea, Produtos, TiposAtividade, TiposTarefa,
UnidadesMedida, Usuarios. Abastecimentos, BensPatrimoniais, Estoque e LancamentosFinanceiros abrem componentes que
também usam o motor (`AbastecimentosTela`, `EstoqueTela`, `LancamentosFinanceirosTela`). Filtros, condição do filtro,
"…", pesquisa e linhas da tabela: em mudança nesta PR (informado, não conferido).

### 5.3 Telas próprias

| Tela | Situação | Observação |
|---|---|---|
| `Inicio` | Não conferido a fundo | gráficos não têm igual no sistema |
| `MapaGeral`, `MapaCadastro` | Em mudança nesta PR | filtros como menu suspenso e chaves: `MapaFiltroSelecao.jsx`, `MapaFiltrosAvancados.jsx`, `MapaVisualizacao.jsx` (diff na árvore) |
| `MinhaConta` | Em mudança nesta PR | redesenho da Conta |
| `ConfiguracoesGerais`, `Permissoes` | Não conferido | |
| `LancarAtividade` | Não conferido | |
| `CentrosCusto`, `CentrosResultado`, `NaturezasFinanceiras` | Não conferido | abrem `gestao/*Tela` |
| `legais/` | Segue | página pública no navegador interno (D-PROD-537) |

### 5.4 Achados nas telas

- Campos de data soltos (`input type="date"`), fora do `MgDatePicker`: `DialogosLancamento.jsx:281,438`,
  `LotesDaConfirmacao.jsx:63`, `FormularioParceiro.jsx:274` (via `CampoTexto type="date"`), `FiltrosRapidos.jsx:634`.
  No iPhone abrem o seletor do sistema, mas na web o desenho é o do navegador, diferente do resto.
- Campos de hora soltos (`type="time"`): `FormularioTarefaMapa.jsx:547`, `FormularioLancamentoBebedouro.jsx:132`.
- Botão "Voltar" com texto dentro das janelas: `JanelaSaidaEstoque.jsx:155,165`, `JanelaAjusteEstoque.jsx:154,164`,
  `JanelaEntradaEstoque.jsx:166,176`, `FormularioLancamentoSuplementacao.jsx:916`. São "voltar um passo" na janela,
  não o voltar da tela; ficam para decisão.

---

## Pendências depois desta PR (por prioridade)

| # | Tela / peça | Problema | Correção | Build novo do iOS? |
|---|---|---|---|---|
| 1 | Confirmações e avisos (`maikeConfirmar.js:28-38`, `MaikeAvisosHost`) | No iPhone aparecem na janela da página, não na caixa do sistema | No iPhone, `confirmar()`/`avisar()` vão para `dialogoNativo.js`. A caixa da ponte atual não tem botão vermelho de excluir: decidir se aceita ou se pede peça nativa com o estilo destrutivo | Não (a ponte já existe); sim, se pedir o botão vermelho |
| 2 | Título do topo (`TopoNativo.swift:181,186`) | Tamanho fixo (16 e 12 pt), não segue o tamanho de texto do aparelho | `preferredFont(forTextStyle: .headline)` e `.caption1`, com `adjustsFontForContentSizeCategory` | Sim |
| 3 | Menu suspenso nativo (`MenuNativo.swift:22-29`) | Tabela própria em pop-up, largura e altura fixas | Trocar pelo menu do sistema (`UIButton.menu`/`UIMenu`) preso à âncora, como o topo já faz | Sim |
| 4 | Símbolos do topo (`topoNativoIos.js:12-28`) e das abas (`abasNativasIos.js:63`) | Ícone sem par cai em `circle` | Completar as tabelas com um símbolo para cada ícone que aparece no topo, nos menus e nas abas; teste que falhe se algum cair em `circle` | Não |
| 5 | Vidro e branco fixo nas superfícies (`mk-unificado.css:241-245`, e o que sobrar de `cadastro-b1-controls.css:7-23` e `mk-unificado.css:150-158`) | Branco transparente fixo, não segue o tema escuro | Superfície pelos tokens (`--ds-superficie`, `--ds-bg`), sem desfoque | Não |
| 6 | Efeitos só da web no iPhone (`mk-toggles.css:96-100`, `cadastro-b1-controls.css:22,34`) | Brilho e desfoque da chave e a subida própria dos pop-ups também no iPhone | Em `html.plataforma-ios`, tirar o brilho, o desfoque e a subida própria | Não |
| 7 | Vibração (`hapticaIos.js:14-16`, `maikeNotify.jsx:4`) | Sem vibração de erro e de aviso | `Haptics.notification` com erro e aviso nos avisos de erro do `maikeNotify` | Não |
| 8 | Datas e horas soltas (5.4) | Fora do `MgDatePicker`; desenho do navegador na web | Trocar por `MgDatePicker`/`B1DatePicker` e um campo de hora do sistema da página | Não |
| 9 | `FolhaDeMenu`/`MenuDaTela` no iPhone (⚡, "⋯", conta) | Folha da página onde o sistema tem menu (D-PROD-495/521 decidiram folha única) | Decisão do dono: manter a folha (R15) ou abrir o menu do sistema no iPhone, como a linha `suspenso` já faz | Não (o menu do sistema já existe) |
| 10 | Fonte da página no iPhone (`ds-tokens.css:71`, `index.html:15`) | Fonte da web e tamanho fixo; não segue o tamanho de texto do aparelho | Decisão do dono: fonte do sistema no iPhone (`-apple-system`) e o tamanho de texto do aparelho; conferir todas as telas | Não |
| 11 | Cor de destaque nativa (`TopoNativo.swift:280-287`) | Cor fixa montada do texto da página | Conferir que a página manda a cor de novo na troca de tema; senão, cor dinâmica claro/escuro | Talvez (não conferido) |
| 12 | "Voltar" com texto nas janelas de estoque e no passo da suplementação (5.4) | Fora do "voltar só com o ícone" | Decisão do dono: são voltar de passo dentro da janela, não o voltar da tela | Não |
| 13 | `Inicio`, `ConfiguracoesGerais`, `Permissoes`, `LancarAtividade`, telas de `gestao/` | Não conferidas a fundo | Passar a lista da R16 tela por tela | Não conferido |

## Validação

- Só documentos: `CLAUDE.md`, `AGENTS.md`, `docs/constitution/07-DO-NOT-DO.md`, `docs/constitution/08-REGRAS-DE-IA.md`,
  `docs/engineering/APP-ANDROID-IOS.md` e este relatório.
- `npm run gate:sem-referencias-externas` — PASSOU (nenhum nome de outro aplicativo).
- `npm run gate:governance-paths` — PASSOU (documentos, links e gates coerentes).
- `npm run gate:paridade-app-site` — ok (nada mudou em código).

# MAIKE — telas no padrão visual, todas as áreas (D-PROD-555)

Fatia: visual das telas · branch claude/vis-telas · PR única que junta as 7 PRs por área (Mapa, Manejo, Entradas, Estoque, Financeiro, Cadastros, Configurações).

Só arquivos de tela. Tokens, CSS global e peças base ficam com a PR de padrão do sistema (camada base).

---

## MAIKE — Mapa: telas no padrão visual (D-PROD-555)

**Decisão:** D-PROD-555 · **Data:** 2026-12-11 · **Branch:** `claude/vis-mapa` · **PR:** #645 · **Migration:** nenhuma · **Tipo:** só visual

## Problema

As telas do Mapa misturavam cores fixas de interface (quatro verdes, cinzas e azuis próprios, `bg-[#FAFCFE]`, `text-[10px]`),
botões com cor e altura próprias por cima da família do sistema, cartões e avisos brancos que não seguiam o tema escuro,
o menu "Editar ▾" do cadastro com borda, raio e sombra próprios e o pop-up do filtro com título cinza.

## Correção (só arquivos de tela: `src/pages/Mapa*.jsx` e `src/components/mapa/**`)

- **Botões** (`SelecaoAreasMapa`, `SelecaoDepositoMapa`, `TaskLocationPickerDialog`, `ImportarAreasDialog`, `MapaGeral`, `AcoesTarefa`, `ComentariosTarefa`): sem `bg-emerald-*`, `bg-amber-*`, `bg-red-*`, `text-white`, `h-7/8/9` e `text-xs` por cima do `<Button>`; a família do sistema decide (principal, secundário, perigo; pílula). Botões grandes da tarefa em pílula. Fechar da seleção de áreas redondo, na superfície do tema com a sombra dos redondos do mapa.
- **Cartões, avisos e chips**: superfície, linha, texto e sombra pelos tokens `--ds-*` (claro e escuro) em `ComentariosTarefa`, `MapaInsights` (cartão neutro; só o ícone leva o tom), `FormularioTarefaMapa` (etiqueta do responsável, miniaturas e botões de foto), `SituacaoDoCapim`, `ImportarAreasDialog`/`LinhaImportacao`/`SeletorImportacao` (avisos de erro/aviso/info, contadores, tabela), `CancelarTransferenciaDeposito`, `SelecaoDepositoMapa`, `TaskLocationPickerDialog`, `FormularioPonto`, `FormularioLinha`, `MapaLegenda`, `HistoricoTarefaPanel`, `TarefasMapaPanel`, `DetalhesLote`, `CochoNivel` e os painéis de erro/carregando do `MapaGeral` e da seleção de áreas.
- **Detalhes do lote/pasto** (`detalhes-lote/pecas.jsx`): a paleta `COR` de interface passa aos tokens, com o valor antigo de reserva; `blocos.jsx`: nota do KPI pelo token.
- **Menu "Editar ▾" do cadastro** (`TelaCadastroMapa`): raio de janela, sombra de pop-up, superfície do tema, linhas de 44 px e texto 15 px.
- **Ações em lote** (`SelecaoAreasMapa`): itens do menu e campos das janelas sem tamanho próprio (as peças base decidem); títulos das janelas sem `text-sm`.
- **Filtro do mapa** (`MapaFiltroSelecao`): o pop-up do computador sem o título cinza.
- **Seletores curtos sem pesquisa forçada**: `pesquisa="sempre"` sai de `FormularioArea` (7 campos) e de `AcoesEmLoteAreas` (Setor); a peça decide (pesquisa só acima de 8 opções).
- **Cores**: grade de cores das ações em lote e da linha em bolinha (pílula) com o anel de acento; cada cor da linha ganha nome (`aria-label`/`title`).
- **Textos de 9–11 px** das telas do mapa passam a 12 px (`text-xs`) no mínimo; opções de `SelectItem` sem `text-xs`.
- Lista de pastos do cocho/bebedouro (`FormularioPonto`) de 80 px para 192 px de altura.

**Não muda:** regras, gravação, nomes, rótulos, a barra de baixo, peças base, CSS global, tokens, `src/lib/maplibre/**`, `src/domain/mapa/**`. Cores de dado (cor do pasto, legendas, gráficos, marcadores) ficam como estão. O vidro das barras flutuantes do mapa no computador (D-PROD-498) fica.

## Testes

- ESLint sem erro nos arquivos mudados.
- `npx vitest run` dos 133 testes de `tests/smoke` que citam as telas mudadas: 132 arquivos verdes; o `botoesDoCelularD496` (lista "só diminui") foi ajustado porque os ✕ da foto (`AcoesTarefa`, `ComentariosTarefa`) e da etiqueta do responsável (`FormularioTarefaMapa`) saíram da lista de cor fixa. Depois, os 57 arquivos dos detalhes do lote: verdes (`detalhesLoteVisualGesto` ajustado para a cor do texto pelo token).
- Gates: `sem-referencias-externas`, `paridade-app-site`, `import-integrity`, `governance-paths`, `product-scope` passaram.

## Fica para depois (peça base / CSS global / outra thread)

- Pop-up preso ao campo (listas curtas): Situação, Prioridade, Prazo, Tipo de Cultura, Alertas e Tipo de Alerta (`MapaFiltrosAvancados`); Aproveitamento e Tipo de Uso (`SelecaoAreasMapa`); Cobertura, Tipo do bebedouro e Origem da água (`FormularioPonto`, `PainelPontosEmLote`); Tipo (`FormularioLinha`); Tipo de uso e Aproveitamento (`FormularioArea`, `ImportarAreasDialog`); Prioridade (`FormularioTarefaMapa`); Unidade (`FormularioTransferenciaDeposito`); filtro do histórico (`FiltroHistorico`, `AbaHistorico`, `DetalhesDepositoSuplementacao`, `DetalhesPontoSuplementacao`); multi-seleção dos filtros (`MapaFiltroSelecao`) e menu "Editar ▾" (`TelaCadastroMapa`).
- Interruptor novo: as chaves de camadas do painel Visualização (`MapaFiltrosAvancados`/`MapaVisualizacao`).
- CSS do mapa (`mapa-geral.css`, `mapa-controles-v13.css`, `mk-mapa-superficie.css`, `mk-dp-*.css`, `editor-no-mapa.css`) e `--ds-r-menu: 14px` nos tokens: fora do escopo desta PR.
- ✓ à esquerda e sem divisória nas listas (`FolhaDeMenu`, `mgs__op`, popover do filtro): peça base.
- Folha própria do editor no mapa (`EditorNoMapa`, componente `Folha`) e a cópia do filtro em `AbaHistorico`: troca de estrutura, não feita aqui.

---

## MAIKE-VISUAL-MANEJO — as telas do Manejo no padrão visual (D-PROD-555)

**Fatia:** visual do Manejo · **Branch:** `claude/vis-manejo` · **PR:** #644 · **Decisão:** D-PROD-555

## Objetivo

Deixar as telas da área Manejo no mesmo padrão visual do resto do sistema antes da publicação na loja: só as cores,
cantos e sombras dos tokens do design system (`--ds-*`), sem cinza, azulado, verde ou vermelho fixo por tela.
Só visual: nenhuma regra, cálculo, salvamento, nome de tela, rótulo ou menu mudou.

## O que mudou (tela → o quê)

| Tela / peça | Arquivo | Mudança |
|---|---|---|
| Histórico de movimentação | `src/components/lotes/HistoricoMovimentacoes.jsx` | selos por tipo, cabeçalho, avisos de cobertura e de envio, cartões e textos: `slate-*`, `amber-*`, `red-*` e o azulado `#FAFCFE` → `--ds-texto`, `--ds-texto-2`, `--ds-texto-3`, `--ds-linha`, `--ds-borda`, `--ds-superficie-suave`, `--ds-aviso-*`, `--ds-erro`; cartão com `--ds-r-card`, aviso com `--ds-r-campo`, selo em pílula (`--ds-r-pill`) |
| Cartão do histórico (cocho, depósito, tarefa) | `src/components/lotes/CartaoHistorico.jsx` | os quatro tons do selo (neutro, verde, vermelho, âmbar), o cartão (normal e cancelado), o rodapé, o botão Excluir e os estados carregando/erro/vazio nos tokens |
| Movimentações ainda neste aparelho | `src/components/lotes/MovimentacoesNoAparelho.jsx` | caixa âmbar e itens com `--ds-aviso-*`, `--ds-superficie`, `--ds-texto`; botão Excluir em `--ds-erro` |
| Excluir movimentação | `src/components/lotes/ExcluirMovimentacao.jsx` | a janela sai do `Dialog` de `ui/` (✕ com "Close" em inglês) para a janela padrão do sistema `B1Janela`, a mesma do Cancelar planejamento; avisos e textos nos tokens |
| Excluir lançamento do cocho | `src/components/suplementacao/CancelarLancamentoCocho.jsx` | idem: `B1Janela` e avisos nos tokens |
| Histórico de suplementação do lote | `src/components/suplementacao/HistoricoSuplementacaoLote.jsx` | gráficos (grade, linhas, barra, eixos e a dica) com as cores do sistema, relidas quando o tema muda (claro/escuro); caixas `#FAFCFE` → `--ds-superficie-suave`; cartões `--ds-r-card`; indicador de desvio em pílula |
| Histórico do cocho e do depósito | `HistoricoSuplementacaoPonto.jsx`, `HistoricoDepositoSuplementacao.jsx` | aviso âmbar e textos nos tokens |
| Farol e selo de consumo, métrica do evento, desvio | `FarolConsumo.jsx`, `CardMetricaEvento.jsx`, `DesvioConsumoTag.jsx` | os tons vermelho/verde/azul/neutro e os textos nos tokens; selo em pílula; quadros com `--ds-r-campo` |
| Lançamento de suplementação | `FormularioLancamentoSuplementacao.jsx` | barra de progresso do salvamento (`#40de63` e trilho `slate-200`) → `--ds-acento` e `--ds-superficie-2`; textos secundários nos tokens |
| Bebedouros | `BebedouroResumoCards.jsx`, `BebedouroStatusBadge.jsx`, `BebedouroTimeline.jsx` | cartões do resumo com `--ds-superficie`, `--ds-linha`, `--ds-r-card`, `--ds-s1`; ícones, selos e título nos tons do sistema |
| Identificador do grupo / Informação da posição | `IdentificadorGrupoForm.jsx`, `EditarInformacaoPosicaoForm.jsx` | texto de erro em `--ds-erro` |

Testes ajustados porque buscavam a classe antiga de propósito (a estrutura não mudou):
`tests/smoke/historicosMapaEstiloManejo.test.jsx`, `tests/smoke/cartaoHistoricoIgualManejo.test.jsx`,
`tests/smoke/exclusaoMovimentacao.test.jsx`, `tests/smoke/detalhesV12Bebedouro.test.jsx` (seletor do cartão `.rounded-lg` → `[class*='rounded-[var(--ds-r-card)]']`
e as classes de cor esperadas).

## Respeitado

- Peças base, CSS global e tokens intocados (`src/components/ui/**`, `B1Select`, `MgSelect`, `PainelSelecao`,
  `FolhaDeMenu`, `MobileSheet`, `ds-*.css`, `mk-*.css`).
- `FormularioLote.jsx` e a entrada de animais (`LinhasDaEntrada`, `ContasDaCompra`, `LegacyTabs`,
  `LegacyRecordToolbar`, `IconeLotePreview`, `FormularioNascimento`) ficaram para a área Entradas; `TabelaLotes`,
  `CadastroLotes` e `CategoriasManejo` para Cadastros.
- PR #634 (aberta): nenhuma linha dela foi tocada em `FormularioMovimentacaoLote.jsx`, `FormularioMudancaCategoria.jsx`,
  `FormularioLancamentoBebedouro.jsx`, `HistoricoDepositoSuplementacao.jsx`, `HistoricoSuplementacaoLote.jsx` e
  `suplementacaoResumoUtils.jsx` (mudanças a pelo menos 3 linhas dos trechos dela).
- R14/R15: as telas são as mesmas no site e nos apps; nada depende do aparelho.

## Onde trocar pelo pop-up novo preso ao campo (quando entrar na peça base)

Todas são `B1Select` curtas que hoje abrem a folha de baixo no celular; com o pop-up novo dentro do `B1Select`,
mudam sozinhas, sem mexer na tela:

- `src/components/bebedouros/FormularioLancamentoBebedouro.jsx:138` Status (3) e `:166` Qualidade da água (3)
- `src/components/suplementacao/FormularioLancamentoSuplementacao.jsx:987` Unidade (2 a 4) e `:937` Formulação (se até 8)
- `src/components/suplementacao/PassoEncontrouCocho.jsx:127` Motivo do descarte (4)
- `src/components/suplementacao/FormularioLeituraCocho.jsx:263` Motivo da leitura (4 a 5)
- `src/components/lotes/FormularioAbate.jsx:65` Destino (5)
- `src/components/lotes/FormularioMudancaCategoria.jsx:104` Para (se até 8)
- `src/components/lotes/FormularioMovimentacaoLote.jsx:252` Setor de saída (se até 8)
- `src/components/lotes/IdentificadorGrupoForm.jsx:102` Grupo (se até 8) e `:146` Cor (10)
- `src/components/lotes/EditarInformacaoPosicaoForm.jsx:88` Cor (10)

## Onde trocar pelo interruptor novo

- `src/components/lotes/FormularioPesagem.jsx:85` "Mesmo peso para todos?" (`ToggleSwitch`)
- `src/components/lotes/FormularioMovimentacaoLote.jsx:287` "Mover todos?" (`ToggleSwitch`)
- `src/components/lotes/ExcluirMovimentacao.jsx` confirmação "Entendo que a exclusão é definitiva" (`SimNao`)

Se o interruptor novo substituir `ToggleSwitch`/`SimNao` por dentro, as três mudam sozinhas.

## Fora desta PR e por quê

- **Pop-up curto, ✓ à esquerda e cabeçalho da folha** (itens 0 e 1 da auditoria): estão no `B1Select`/`MgSelect`/
  `FolhaDeMenu`/`MobileSheet`, peças base da outra missão.
- **Cor com bolinha** em `IdentificadorGrupoForm.jsx:146` e `EditarInformacaoPosicaoForm.jsx:88`: o `B1Select` não
  mostra ícone na opção; precisa da peça base.
- **Escolha do pasto** (`EscolhaPasto.jsx`): todo o desenho está em `mk-mv__*` (CSS global); alinhar as linhas à lista
  base é na peça/CSS.
- **Janela de exclusão**: os botões continuam os `Button` de `ui/` (contorno e perigo) dentro da `B1Janela`, e a
  janela padrão tem 680 px de largura (CSS da peça); uma variante estreita para confirmações é da peça base.
- **Menu "⋯" do registro** (`LegacyRecordToolbar.jsx`): é do `FormularioLote` (área Entradas).

## Bugs funcionais vistos (não corrigidos)

- `src/components/lotes/FormularioMovimentacaoLote.jsx:162` quantidade aceita cabeças fracionadas (`parseFloat`); a
  validação só confere > 0.
- `src/components/lotes/FormularioMudancaCategoria.jsx:54` linha marcada incompleta é descartada em silêncio se outra
  estiver completa; `parseInt` corta 2,5 para 2.
- `src/components/lotes/EscolhaPasto.jsx:47` a pesquisa só procura no setor marcado.
- `src/components/suplementacao/FormularioLancamentoSuplementacao.jsx:400` formulação com saldo zero no depósito some
  da lista; `:326` editando, a formulação gravada que saiu da lista aparece vazia mas salva a antiga.
- `src/components/suplementacao/PassoEncontrouCocho.jsx:137` "Devolver ao estoque" sem mostrar o depósito.
- `src/components/bebedouros/FormularioLancamentoBebedouro.jsx:147` "Produto utilizado" é texto livre, sem unidade nem
  depósito, e não baixa estoque.
- As datas em UTC do bebedouro e dos históricos de suplementação e o peso médio da movimentação já estão na PR #634.

## Saída dos comandos

```
npx eslint <arquivos mudados>        → sem saída (0 erros, 0 avisos)
npx vitest run <testes de tests/smoke que importam as telas mudadas>
  (121 arquivos)  Test Files 2 failed | 118 passed (120) · Tests 2 failed | 1583 passed (1585)
    - detalhesV12Bebedouro.test.jsx: esperava text-amber-800 / text-red-800 / text-red-700 do CartaoHistorico → ajustado
      para os tokens; depois: Tests 31 passed (31)
    - exclusaoMovimentacao.test.jsx > escala (100 movimentos): tempo da máquina (ver abaixo); sozinho: Tests 44 passed (44)
```

O teste de escala `exclusaoMovimentacao.test.jsx > Pré-validação — escala (100 movimentos)` depende do tempo da
máquina: falha só quando roda junto de muitos arquivos ao mesmo tempo e passa sozinho (44/44), igual na `main`.

---

## MAIKE-VISUAL-ENTRADAS — telas de entrada no padrão visual (D-PROD-555)

**Data:** 2026-12-11 · **Branch:** `claude/vis-entradas` · **PR:** #641 · **Decisão:** D-PROD-555

Só visual. Nenhuma regra, cálculo, salvamento, nome de tela, menu ou rótulo mudou. Peças base, CSS global,
`src/lib/**` e `src/components/estoque/TelaNovoMovimentoEstoque.jsx` não foram tocados. `src/pages/CadastroLotes.jsx`
não precisou de mudança (a PR #635 mexe nele).

## O que mudou (tela → o quê)

| Tela / arquivo | Correção |
|---|---|
| Entrada de animais — `src/components/lotes/FormularioLote.jsx` | Sexo, Tipo de entrada e Forma do preço: do campo com "Buscar…" e lupa (2 a 6 opções) para o seletor do sistema (`B1Select`), sem pesquisa até 8 opções e com a seta ⌄, igual ao Sexo das linhas da entrada |
| idem | Aviso da correção da entrada: verde/cinza/âmbar fixos do Tailwind e canto de 6px → tokens (`--ds-acento-anel`/`--ds-acento-texto`, `--ds-superficie-2`, `--ds-aviso-*`), raio `--ds-r-card` |
| idem | Campo "Motivo da correção": borda, fundo, erro e raio dos tokens (`--ds-borda`, `--ds-superficie`, `--ds-erro-*`, `--ds-r-campo`), altura `--ds-h-compacto` |
| idem | Aviso "Sem GTA": âmbar fixo → `--ds-aviso-texto` |
| idem | Botão "Quarentena na chegada": canto de 1,5px e cinza fixo → pílula (`--ds-r-pill`) com as cores do design system |
| idem | Fundo do formulário e da configuração de layout: `bg-white` → `--ds-superficie`; Rótulo e Nº da entrada sem o azul-claro fixo `#FAFCFE`; linhas da lista de Cor e Categoria com `--ds-texto`/`--ds-borda` |
| idem (caminho antigo sem barra própria) | Rodapé e moldura: `--ds-linha`, `--ds-superficie-2`, `--ds-r-card`, `--ds-s1`; Salvar no botão principal do sistema (sem verde próprio) |
| Linhas da entrada — `src/components/lotes/LinhasDaEntrada.jsx` | Células: 24px, canto de 1,5px e cinza-azulado fixo → altura `--ds-h-compacto` (40px no celular), raio `--ds-r-check`, cores `--ds-borda`/`--ds-superficie`/`--ds-texto`, erro `--ds-erro-*`, leitura `--ds-superficie-2` |
| idem | Título, cabeçalho das colunas e textos de apoio com `--ds-texto-2`/`--ds-texto-3` e os tamanhos do sistema; "+ Incluir categoria" em pílula; "−" redondo |
| Contas da compra — `src/components/lotes/ContasDaCompra.jsx` | Título, rótulo, valor e linha fina com os tokens (`--ds-texto-2`, `--ds-texto`, `--ds-linha`) |
| Lista de entradas — `src/components/lotes/TabelaLotes.jsx` | Linha de totais e fundo: `slate-200`/`bg-white` → `--ds-superficie-2`/`--ds-superficie` (a mesma cor que a tabela padrão da D-PROD-532 já aplica) |
| Entrada de estoque — `src/components/estoque/JanelaEntradaEstoque.jsx` | Cinza com reserva fria `var(--mg-text-2,#475569)` (variável inexistente) → `--ds-texto-2`; erro `red-800` → `--ds-erro` |

## Onde trocar quando as peças novas entrarem

- **Pop-up pequeno preso ao campo:** os três seletores novos do formulário (Sexo, Tipo de entrada, Forma do preço) e o Sexo de cada linha já são `B1Select`: passam a abrir o pop-up novo sozinhos quando a peça base mudar (no celular ainda abrem a folha de baixo da peça base). Sistema Produtivo (`B1MultiSelecao`, 4 opções) deve virar o pop-up múltiplo. Identificador (Cor, 9 opções) fica lista com pesquisa.
- **Filtro "Condição" da lista de entradas** (pílulas Categoria Manejo/Sexo): é o `FiltrosRapidos` (peça base); troca lá.
- **Interruptor novo:** nenhuma tela da área usa interruptor hoje (a chave "Ativo" saiu na Etapa 3C).

## O que ficou de fora e por quê

- Sistema Produtivo, Identificador (Cor), Categoria, Setor, Área, Fornecedor e a categoria das linhas: são `B1MultiSelecao`/`AutocompleteGenerico` (peças base); a lupa, o ✓ à direita e a folha no celular só mudam lá.
- Menu "Condição" do filtro da lista (título cinza, linha grossa, ✓ à direita): `FiltrosRapidos.jsx:460-461`, peça base.
- Entrada de produtos no estoque (formulário): fica em `TelaNovoMovimentoEstoque.jsx`, do agente de Estoque.
- Bugs funcionais vistos (não corrigidos): o anexo que falha depois de criar a entrada (PR #635 trata); "Misto" no Sexo da entrada sem par na Categoria de manejo (confirmar com o dono); lista de cores copiada em `FormularioLote.jsx` em vez de importar de `domain/areas/regrasCadastroArea.js`.

## Verificação

- `npx eslint` nos 5 arquivos mudados: sem erro.
- `npx vitest run` nos 28 testes de `tests/smoke` que importam as telas da área: 28 arquivos, todos passam. `entradaAnimaisEtapa2.test.jsx` foi ajustado para abrir Tipo de entrada e Forma do preço pelo seletor (antes pelo "Buscar…") e ganhou um teste da D-PROD-555.
- Gates: `sem-referencias-externas`, `paridade-app-site`, `import-integrity`, `lote-native`, `governance-paths` passaram.
- R14/R15: as mesmas telas no site (computador e celular) e no app do iPhone e do Android.

---

## MAIKE-VISUAL-ESTOQUE — telas do Estoque no padrão visual (D-PROD-555)

**Fatia:** visual da área Estoque · **Branch:** `claude/vis-estoque` · **PR:** #642 · **Decisão:** D-PROD-555

## Objetivo
Deixar as telas do Estoque e os cadastros de Produtos, Categorias de produto, Unidades, Marcas e Locais no mesmo
padrão visual do resto do sistema, só com cores, raios e superfícies do Design System, no claro e no escuro.

## O que mudou (tela → o quê)
- **Novo movimento (saída, transferência, ajuste)** — `TelaNovoMovimentoEstoque.jsx`, `CamposAjusteEstoque.jsx`:
  texto de ajuda em `--ds-texto-2` (era o cinza frio fixo `#475569`), linhas em `--ds-linha`, erros em `--ds-erro`,
  sobra/falta do ajuste em `--ds-acento-texto`/`--ds-erro`. Unidade (saída, transferência, ajuste) e Motivo (entrada
  e saída) deixam de abrir com "Pesquisar…" forçado: novo `CampoEscolhaCurta.jsx` usa o mesmo B1Field + B1Select,
  e a pesquisa só aparece acima de 8 opções.
- **Lotes do produto** — `CampoLotes.jsx`: sai a borda tracejada (única da área); cartão com raio do campo, borda e
  superfície do DS; a quantidade do lote usa o campo padrão (`mg-input`) no lugar do input cru; aviso de vencido em
  `--ds-aviso-*`; erro em `--ds-erro`.
- **Cartões dos produtos no celular** — `TabelaProdutosMovimento.jsx`: raio `--ds-r-card`, `--ds-superficie` no
  lugar do `bg-white` fixo, borda `--ds-borda-cartao`; total em `--ds-superficie-2`.
- **Saldo** — `TabelaSaldoEstoque.jsx`: quantidade em `--ds-acento-texto` (era `#1f8a47` fixo); rótulos dos grupos
  em `--ds-texto-3`.
- **Movimentos** — `TabelaMovimentosEstoque.jsx`: selo cinza (zinc fixo) em `--ds-superficie-3`/`--ds-borda`/`--ds-texto-forte`.
- **Janelas** — `JanelaLotesSaldo.jsx`, `JanelaSaidaEstoque.jsx`, `JanelaAjusteEstoque.jsx`, `JanelaMovimentoEstoque.jsx`,
  `JanelaExcluirTransferenciaGrupo.jsx`, `PreviaRecalculoExclusao.jsx`: variáveis inexistentes (`--mg-border`,
  `--mg-surface-2`) trocadas por `--ds-borda`/`--ds-linha`/`--ds-superficie-2`; raios 4/6 px → `--ds-r-campo`;
  recusas em `--ds-erro-fundo`/`--ds-erro-borda`/`--ds-erro`; avisos de lote em `--ds-aviso-texto`.
- **Motivos do estoque** — `CadastroMotivosEstoque.jsx`: linhas e texto secundário do DS.
- **Produtos** — `src/pages/Produtos.jsx`, janela de erros da importação: sai o laranja e o azul próprios; título e
  número da linha em `--ds-aviso-texto`, aviso em `--ds-info-*`, botões nas variantes do DS (o "Importar válidos"
  volta a ser o botão principal); progresso em `--ds-acento-texto`.
- Categorias de produto, Unidades, Marcas, Locais e a tela Estoque (`Estoque.jsx`, `AbasEstoque.jsx`, `EstoqueTela.jsx`)
  já estavam só com peças base e tokens: sem mudança.

## Não muda
Regras, cálculos, salvamento, nomes de telas e menus, rótulos, menu de baixo. Peças base e CSS global intocados.
R14/R15: mesma página no site e no app (iPhone e Android).

## Quando entrarem as peças novas (outra thread)
- **Pop-up pequeno preso ao campo:** `CampoEscolhaCurta.jsx` (Unidade: TelaNovoMovimentoEstoque.jsx saída e
  transferência, CamposAjusteEstoque.jsx; Motivo da entrada e da saída); Unidade da entrada
  (TelaNovoMovimentoEstoque.jsx, ainda `CampoSelect`); filtro Saldo (SaldoEstoque.jsx) e Tipo (MovimentosEstoque.jsx);
  ⚡ da linha (SaldoEstoque.jsx, MovimentosEstoque.jsx); Unidade do implemento (FormularioProduto.jsx) e Conta
  (UnidadesConversaoProduto.jsx).
- **Interruptor novo:** `SimNao` em CampoLotes.jsx (confirmar lote vencido) e em TelaNovoMovimentoEstoque.jsx
  ("Sem custo" da entrada).

## Fora desta PR
- Peça base (dono: thread visual iOS/Android): `CampoSelect` com `pesquisa="sempre"` (GestaoFormParts.jsx), folha
  no celular para lista curta e ✓ à direita (B1Select, MgSelect, AutocompleteGenerico, SeletorPaginadoGestao),
  ⚡ da linha (B1AcoesDaLinha), filtros curtos e "Condição" (FiltrosRapidos), `.mk-sel-op`.
- Fora dos arquivos desta área: `src/components/produtos/**` (FichaProduto com cores fixas, UnidadesConversaoProduto
  com `--mg-text`/`--mg-border` inexistentes e raio 10 px), `src/components/categorias-produto/**`,
  `src/styles/estoque-relatorio.css`. A Unidade da entrada e os textos das linhas de entrada ficaram de fora para não
  pisar nas mesmas linhas da PR #635.
- Bugs funcionais da auditoria (não corrigidos aqui): lista de depósitos da saída, transferência, ajuste e entrada
  com todos os depósitos; unidade "kg"/"L" fixa nos lotes e no custo da sobra; renomear local fora da lista visível;
  duplicidade de nome de produto e marca só nas linhas visíveis; ajuste enviado com saldo ainda não lido; mensagem
  "sem internet" para qualquer erro dos lotes.

## Verificação
- `npx eslint` nos arquivos mudados: 0 erros (1 aviso antigo em Produtos.jsx:120, linha não mexida).
- `npx vitest run` em 12 testes de tests/smoke que importam as telas: 12 arquivos, 237 testes passaram.
- `gate:import-integrity`, `gate:sem-referencias-externas`, `gate:paridade-app-site`, `gate:governance-paths`: passaram.

---

## MAIKE-VISUAL-FINANCEIRO — Financeiro, Patrimônio, Abastecimento e Gestão no padrão visual (D-PROD-555)

**Fatia:** visual Financeiro · **Branch:** `claude/vis-financeiro` · **PR:** #640 · **Decisão:** D-PROD-555

## Missão
Deixar as telas do Financeiro (lançamentos, consulta, diálogos, rateio, parcelas, perfil financeiro), do Patrimônio
(bens, tanques, medidor, depreciação), do Abastecimento e da Gestão (centros, naturezas, parceiros) no mesmo padrão
visual do resto do sistema. Só visual: regras, cálculos, salvamento, rótulos e menus não mudam.

## O que mudou (tela → o quê)
- **Todas as telas da área** (`src/components/financeiroGestao/*`, `patrimonio/*`, `gestao/*`): ~390 cores fixas
  trocadas por tokens do Design System:
  - avisos âmbar → `--ds-aviso-fundo/-borda/-texto`; erros vermelhos → `--ds-erro-fundo/-borda`, `--ds-erro`;
    informação azul/céu → `--ds-info-fundo/-borda`, `--ds-info`; sucesso verde → `--ds-acento-texto` com fundo e borda
    tirados do `--ds-acento` (`color-mix`), que acompanham o tema escuro;
  - `bg-white` → `--ds-superficie`; `slate/zinc` → `--ds-superficie-2/-3`, `--ds-borda`, `--ds-linha`, `--ds-texto-2/-3`;
  - reservas frias `var(--mg-text-1/-2/-3, #…)` e `var(--mg-divider, #…)` (cinza-azulado) → `--ds-texto`, `--ds-texto-2`,
    `--ds-texto-3`, `--ds-borda` (o mesmo cinza quente das outras telas).
- **Botões do lançamento e dos diálogos** (`DialogosLancamento.jsx`, `FormularioLancamento.jsx`): o principal sai do
  verde-esmeralda com letra branca para o verde do sistema com letra escura (`--ds-acento` / `--ds-acento-sobre`), como
  no celular; o de perigo sai do vermelho cheio para o vermelho claro do DS (fundo `--ds-erro-fundo`, letra e borda
  vermelhas). "Excluir lançamento" (`ConsultaLancamento.jsx`) com o mesmo desenho de perigo do "Cancelar".
- **Selos de situação** (`ConsultaLancamento.jsx`, `TabelaAbastecimentos.jsx`): mesmas cores semânticas; "Substituído"
  (violeta) passa ao neutro; "Excluído" no neutro mais forte.
- **Raios:** cartões, caixas e avisos da área com `--ds-r-card` (16px); campos soltos (`CTL` dos diálogos e da
  confirmação de lotes) com `--ds-r-campo` (14px); botões de apoio, chips de centros e selo da unidade do tanque
  em pílula; ícone do diálogo de sucesso redondo. As caixas `col-span-12` mantêm a classe `rounded-lg` (a regra da
  grade de 4 colunas, `lancamento-lote.css:1472`, depende dela) e recebem o raio do DS com `!`.
- **Lista curta sem pesquisa** (`GestaoFormParts.jsx`, `CampoSelect`): sai o `pesquisa="sempre"`; a pesquisa só aparece
  acima de 8 opções (regra do `B1Select`). Vale para Tipo de bem, Propriedade, Medidor, Tipo de natureza, Tipo de
  pessoa, Tipo do funcionário, Forma preferida, País/Moeda/Formato do perfil, Unidade do filtro de tanques, De qual
  local do abastecimento — e também para os campos do Estoque que usam a mesma peça (Unidade, Motivo). Troca a parte
  "Pesquisar… em toda lista" da D-PROD-172.
- **Natureza pai** (`SeletorPaiNatureza.jsx`): painel com superfície e raio do DS, ✓ à esquerda na opção marcada
  (recuo igual nas outras), botões em pílula, ✕ redondo.
- **AutocompleteGenerico** (`src/components/financeiro/`): ✕ de limpar com `--ds-texto-forte` no lugar do `#373733`.

## Onde trocar pelo pop-up novo (quando a peça base entrar)
Listas curtas (≤ 8) que hoje abrem a folha/painel do `B1Select`:
- `patrimonio/FormularioBem.jsx:359` Tipo de bem, `:438` Propriedade; `patrimonio/FormularioTipo.jsx:73` Tipo de bem;
  `patrimonio/MedidorBem.jsx:49` Medidor; `patrimonio/TanquesBem.jsx:286` filtro Unidade, `:269`;
  `patrimonio/FormularioAbastecimento.jsx:340` De qual local; `patrimonio/PatrimonioFormParts.jsx:18` FiltroOpcoes
  (`GerenciarTiposDialog.jsx:334`, pílula).
- `gestao/FormularioNatureza.jsx:83` Tipo (Receita/Despesa); `gestao/FormularioParceiro.jsx:192` Tipo do funcionário,
  `:268` Tipo de pessoa; `gestao/FormularioParceiro.jsx:165` Papéis (multi, `B1MultiSelecao`).
- `financeiroGestao/FormularioLancamento.jsx:472` Forma preferida; `financeiroGestao/PerfilFinanceiroPainel.jsx:65/72/79`
  País, Moeda, Formato; `financeiroGestao/SecoesLancamento.jsx:188` Unidade do item (`B1Select` direto).
- Seletores do servidor (`SeletorPaginadoGestao`, ✓ à direita e painel `mk-sel-pop`) ficam como lista longa com
  pesquisa; o ✓ à esquerda e o raio entram na peça base. `SeletorPaiNatureza` deve passar a `SeletorPaginadoGestao`
  quando o pop-up preso existir (hoje é painel dentro da grade).

## Onde trocar pelo interruptor novo
`SimNao` (caixa de marcar) em: `financeiroGestao/FormularioLancamento.jsx:498`, `financeiroGestao/DialogosLancamento.jsx:268`
(Baixa no ato), `:602`, `:652`; `patrimonio/DialogosAbastecimento.jsx:480`.

## Fora desta PR
- **Peça base** (missão "Visual mobile iOS/Android"): ✓ à direita e fundo verde da opção em `B1Select`/`MgSelect`/
  `SeletorPaginadoGestao`; folha sempre no celular para lista curta; raio 12 + vidro do `mk-sel-pop`; lupa do
  `AutocompleteGenerico` em lista curta; folha própria do ⚡ da linha (`B1AcoesDaLinha`); `SelectDoMotor` com
  `pesquisa="sempre"`; `.mk-sel-op` 12px e verde; CSS globais.
- **Bugs funcionais anotados (não corrigidos):** Local do item do lançamento lista todos os locais
  (`SecoesLancamento.jsx:150-160`; só os chips de saldo respeitam o produto); unidade do item só reconhece L e oferece
  KG para produto em UN/SC/LT (`lancamentoModelo.js:448-451`, `SecoesLancamento.jsx:73-74/188-195/768`); filtro de
  unidade dos tanques só L/KG/SACO (`TanquesBem.jsx:26-31`).

## Verificação
- `npx eslint` nos 32 arquivos mudados: sem erro.
- `npx vitest run` em 34 testes de tela da área (bens, patrimônio, abastecimento, gestão, lançamentos, retificação,
  seletores, padronização visual, botões do celular): 561/561. Mais 8 testes do Estoque que usam o `CampoSelect`:
  174/174. O teste "1.001 naturezas" ficou mais lento com o ✓ por linha e passou ao trocar o ícone das linhas não
  marcadas por um espaço vazio (7,9 s; antes 10,9 s).
- Gates: `import-integrity`, `sem-referencias-externas`, `paridade-app-site`, `governance-paths`, `no-secrets` — passaram.
- Igual no site (computador e celular) e nos apps (R14/R15): só classes de página, sem build novo.

---

## MAIKE-VISUAL-CADASTROS — telas de cadastro no padrão visual (D-PROD-555)

**Fatia:** MAIKE-VISUAL-CADASTROS · **Branch:** `claude/vis-cadastros` · **PR:** #639 · **Decisão:** D-PROD-555

## Escopo

Cadastros pecuários e gerais que não são de estoque nem de financeiro: Categorias de Manejo, Setores
(retiros), Estações, Culturas, Curvas de Ganho, Formulações, Grupos de Atividades, Tipos de Tarefa, o
formulário de Tipo de Atividade e o motor dinâmico de cadastro (`src/components/dynamic/**`).

Fora (outras missões): mapa, manejo, entrada de animais (`CadastroLotes.jsx`, `FormularioLote*`),
estoque, financeiro e patrimônio (os implementos ficam no cadastro do bem, área do financeiro), Empresa
(fazendas, área das configurações), permissões e usuários, peças base e CSS global, e os arquivos das PRs
abertas de Atividades (#580, #617, #627: `pages/TiposAtividade.jsx`, `modelos-processo/**`,
`processos-area/**`). Raças e responsáveis não têm tela de cadastro própria (são campos do lote, do mapa e
da tarefa).

## O que mudou (só visual)

| Tela | Antes | Depois |
|---|---|---|
| Curvas de Ganho, formulário | textos em `#3D3D3A`/`#73726C`; link "repetir →" em azul-petróleo fora da paleta | `--ds-texto` / `--ds-texto-2`; link na cor de acento do tema |
| Curvas de Ganho, gráfico | linha `#B9B8B3`, rótulos `#73726C`, barras `#D97757`/`#16a34a` | `--ds-borda-forte`, `--ds-texto-2`, `--ds-erro`, `--ds-acento-texto` (muda no escuro) |
| Formulações, formulário | 7 textos em hex fixo | `--ds-texto` / `--ds-texto-2` |
| Culturas, formulário | quadro dos números em `slate-500/600` | `--ds-texto-2` |
| Tipo de Atividade, formulário | dica em `var(--mg-text-2,#475569)` (legado) | `--ds-texto-2` |
| Categorias de Manejo (Sexo), Estações (Situação do capim), Culturas (Tipo), Tipos de Tarefa e Tipo de Atividade (Grupo) | "SELECIONE" aparecia como opção dentro da lista curta | "SELECIONE" é só o marcador do campo vazio, fora da lista (limpa pelo ✕), igual à Faixa de idade |
| Categorias de Manejo (Curva de ganho) | pesquisa forçada mesmo com 2 ou 3 curvas | pesquisa só acima de 8 opções, como as outras listas |
| Motor dinâmico, formulário (modo antigo) | rótulo `slate-500`, `*` `red-500`, moldura `rounded-md` `slate-300`/`red-50`, foco `emerald-500`, marca do campo customizado `emerald-500` | `--ds-texto-2`, `--ds-erro`, `--ds-borda`, `--ds-acento`, raio `--ds-r-campo` |
| Motor dinâmico, configurador de layout | botões quadrados colados (`rounded-none`, `slate-300`, `bg-white`, hover `#FAFCFE`), verde Tailwind, chips `rounded-sm` cinza, abas quadradas com `#FAFCFE` | botões de ícone redondos com folga, acento do tema no "Novo painel", chips e pesquisa arredondados, abas com o canto de cima arredondado, tudo em `--ds-*` (funciona no tema escuro) |
| Motor dinâmico, "Exibir se" | gatilhos `rounded-none bg-white` | raio `--ds-r-campo`, superfície do tema |

Regras, cálculos, salvamento, nomes de telas, menus e rótulos não mudaram. Igual no app e no site (R14)
e no iPhone e no Android (R15): são as mesmas telas da web, sem build novo.

## Testes ajustados de propósito

- `tests/smoke/curvasGanho.test.jsx`: a cor da barra agora está em `style` (variável do tema), não em `fill`.
- `tests/smoke/culturas.test.jsx`, `tests/smoke/estacoes.test.jsx`: a lista do Tipo e da Situação do capim não traz mais "SELECIONE".
- `tests/smoke/categoriaManejoCurvaGanho.test.jsx` (CMC-1): com 2 curvas a lista abre com a setinha, sem a lupa.
- `tests/smoke/botoesDoCelularD496.test.jsx`: o configurador de layout passa de 2 para 1 botão com cor fixa (sobra só a chave local, ver abaixo).

## Verificação

- `npx eslint` nos arquivos mudados: sem erro.
- `npx vitest run` nos 41 testes de `tests/smoke` que importam estas telas e nos 7 de guarda do Design System: todos passam (630 + 141 testes).
- `gate:sem-referencias-externas` e `gate:import-integrity`: passaram.

## Onde trocar quando entrarem as peças novas (missão "Visual mobile iOS/Android igual à web")

Pop-up pequeno preso ao campo (lista curta, ✓ à esquerda). Estes campos usam `B1Select` e passam sozinhos
quando a peça base mudar; nenhuma tela precisa de troca de código:

- `src/components/categorias-manejo/FormularioCategoriaManejo.jsx`: Espécie (3), Sexo (2), Faixa de idade (5), Curva de ganho (se até 8).
- `src/components/setores/FormularioSetor.jsx`: Tipo do setor (4). Estado (27) fica lista longa com pesquisa.
- `src/components/estacoes/FormularioEstacao.jsx`: Situação do capim (3).
- `src/components/culturas/FormularioCultura.jsx`: Tipo da cultura (4). Capim (20+) fica lista longa.
- `src/components/formulacoes/FormularioFormulacao.jsx`: Tipo (2), Base do consumo (2), Categoria da regra (se até 8). Produto fica com pesquisa (lista longa do estoque).
- `src/components/tipos-tarefa/FormularioTipoTarefa.jsx`: Grupo e Gera atividade (se até 8).
- `src/components/tipos-atividade/FormularioTipoAtividade.jsx`: Grupo (se até 8), Vale para (3), Medido em (4).

Estes precisam de troca de código quando o pop-up novo existir:

- `src/components/dynamic/DynamicFormRenderer.jsx:28-41`: todo campo `select` do motor vira `AutocompleteGenerico` (lupa e pesquisa mesmo com 2 opções). O `select` com até 8 opções deve usar o pop-up novo. Hoje o motor só é usado pela entrada de animais (Tipo de entrada, Forma do preço), que é de outra missão; por isso ficou como está.
- `src/components/dynamic/ConditionalVisibilityEditor.jsx:56` e `:71`, `src/components/dynamic/LayoutConfiguratorDialog.jsx:542`: `ui/select` (raio 6, ✓ à direita), listas curtas; trocar pelo pop-up novo.

Interruptor novo:

- `src/components/dynamic/LayoutConfiguratorDialog.jsx:45` (`GreenCheck`): chave própria do configurador (Oculto, Bloqueado, Obrigatório, Totalizar), em verde e cinza do Tailwind. Ficou como estava de propósito (é um interruptor, da outra missão); trocar pelo interruptor do sistema quando ele entrar.
- `src/components/dynamic/DynamicFormRenderer.jsx:48` (campo `checkbox` do motor) já usa `ToggleSwitch` e as chaves `B1ChaveRow` dos formulários (Ativo etc.) passam sozinhas.

## Ficou de fora

- Itens que dependem da peça base: folha no celular para lista curta, ✓ à direita e opção marcada com fundo em `B1Select`, `MgSelect`, `AutocompleteGenerico` e `B1MultiSelecao`; ✕ "Limpar" do `B1Select` com `#373733`; raio 14 do pop-up.
- Telas de Atividades nas PRs abertas (#617, #627): `FormularioModeloProcesso.jsx` (Vale para com 3 opções, Tipo da etapa com pesquisa forçada, `--mg-*` legado) e `pages/TiposAtividade.jsx`.
- Bugs funcionais da auditoria, não corrigidos aqui:
  - `src/components/tipos-atividade/FormularioTipoAtividade.jsx:154` e `src/components/tipos-tarefa/FormularioTipoTarefa.jsx:140`: grupo INATIVO continua escolhível num tipo novo.
  - `src/components/grupos-atividades/FormularioGrupoAtividade.jsx:49`, `src/components/tipos-tarefa/FormularioTipoTarefa.jsx:61`, `src/components/tipos-atividade/FormularioTipoAtividade.jsx:78`: nome salvo sem `trim()` (a busca de duplicado falha com espaço nas pontas).

---

## D-PROD-555 — Configurações: as telas no padrão visual

**Data:** 2026-12-11 · **Tipo:** só visual · **PR:** #643 · **Branch:** `claude/vis-config` · **Build novo do app:** não (só página) · **Banco/servidor:** não

## Pedido

O proprietário quer todo o sistema no mesmo padrão visual antes de publicar na loja de aplicativos. Esta PR cuida da área Configurações (auditoria `05-configuracoes-casca.md`): listas de ajustes em grupos, como no app de referência, e cores só dos tokens do tema.

## O que mudou

| Tela | Antes | Agora |
| --- | --- | --- |
| Configurações Gerais | `Card` com caixas âmbar e azul, texto de 10px; "Acesso restrito" em cartão âmbar | Lista em grupos (`mk-fm`): "Regras de Ícones Mistos" com as linhas "Como funciona" e "Exemplo de uso" (ícone de contorno, texto de apoio cinza) e a explicação embaixo do cartão; "Acesso restrito" numa linha com cadeado. Largura de leitura no computador (`max-w-2xl`) |
| Gerenciador de ícones | Cartão com cabeçalho `#FAFCFE`, bolinha verde fixa, cartões soltos em grade, "Novo Ícone" e "Salvar" `emerald` | Um grupo por tipo ("Área (n)", "Ponto (n)"…), cada ícone numa linha com linha fina; editar e remover em botões redondos; "Novo Ícone", "Salvar" e "Cancelar" em pílula com as cores do botão principal/secundário; amostras de cor redondas; prévias e textos nas cores do tema |
| Permissões → telas (`ConfiguracaoPermissoesTelas`) | Caixas `#FAFCFE` em grade, tudo em MAIÚSCULAS 11px, fundos `emerald/sky/slate` | Grupos: "Módulos Permitidos" e "Botões do menu mobile" em linhas com a caixa à direita; cada tela num cartão com "Visualizar" na primeira linha e as ações em pílulas; ações extras e permissões internas do Mapa Geral em blocos com a linha fina; texto em caixa normal (só o desenho: os rótulos guardados continuam os mesmos) |
| Permissões → usuário (`FormularioUsuario`) | Caixa `#FAFCFE`, selo violeta, aviso azul em MAIÚSCULAS | "Nível de acesso" em grupo com a linha do Administrador; aviso com `--ds-info-fundo`/`--ds-info-borda`, em caixa normal |
| Permissões (página) | "Como funciona" e erro em azul/âmbar do Tailwind | `--ds-info-*` e `--ds-aviso-*`, canto 16, texto do tema |
| Tabelas de usuários, contas e empresas | Selos com cores fixas; tabela antiga com `gray-200/300`, `bg-white` | Selos pelo `tom` do `Badge` (ponto + texto do DS); bordas, fundo e hover com `--ds-linha`, `--ds-superficie*`; "Perfil Base44"/"Admin Base44" viram "Perfil"/"Admin" (nome do provedor antigo na tela) |
| Empresa (formulário) | `#FAFCFE`, `slate-500/600` | `--ds-superficie-2`, `--ds-texto-2` |
| Início (painel) | Cartão com canto 16; tinta, trilho e "acima" em hex com par escuro à parte | Canto 24; essas três cores vêm de `--ds-texto`, `--ds-superficie-2` e `--ds-erro` (claro e escuro) |
| Assistente (casca) | Cores inline `#16A34A`, `#F1F5F9`, `#0F172A`, `#FEF2F2`, `#15803D`; painel `bg-white` | Tudo em `var(--ds-*)`: botão e balão do usuário no acento com o texto `--ds-acento-sobre`, resposta em `--ds-superficie-2`, erro em `--ds-erro-*`; painel `--ds-superficie` com canto 28 e a sombra da folha. No escuro o balão e o "Abrir de novo" ficam legíveis |

## Arquivos

- `src/pages/ConfiguracoesGerais.jsx`, `src/pages/Permissoes.jsx`
- `src/components/configuracoes/GerenciadorIcones.jsx`
- `src/components/usuarios/ConfiguracaoPermissoesTelas.jsx`, `FormularioUsuario.jsx`, `TabelaUsuarios.jsx`, `TabelaContasAcesso.jsx`
- `src/components/empresa/FormularioEmpresa.jsx`, `TabelaEmpresas.jsx`
- `src/components/assistente/AssistenteFlutuante.jsx`
- `src/styles/inicio-d504.css` (folha só da tela Início)
- Testes (seletor da estrutura nova, sem mudar o que verificam): `gerenciadorIconesCategoriaDigitada`, `gestaoMenuPermissoes`, `patrimonioMenuPermissoes`, `permissoesAntigasInertes`.

As peças base, o CSS global, `Layout.jsx`, a tabbar, Minha conta, as páginas legais, as telas de senha e o voltar não foram tocados. Em `Permissoes.jsx` e `ConfiguracoesGerais.jsx` as linhas da PR #637 ficaram de fora (teste de `git merge-tree` com a branch dela: só o marcador de `DECISIONS.md` conflita, como em toda PR).

## Verificação

- `npx eslint` nos 10 arquivos `.jsx` mudados: sem erro.
- `npx vitest run` nos 23 testes de `tests/smoke` que importam ou leem essas telas: 23 arquivos, 278 testes passaram.
- `gate:base44`, `gate:import-integrity`, `gate:sem-referencias-externas`, `gate:paridade-app-site`, `gate:css-repetido`, `gate:product-scope`, `gate:usuario-admin`, `gate:types`: passaram.

## Quando entrarem o pop-up preso e o interruptor novo

- Pop-up preso ao campo (≤ 8 opções, sem pesquisa): Gerenciador de ícones → "Tipo de Entidade" (5) e "Categoria" de Linha (6) e Área (8); Empresa → "Tipo" (Física/Jurídica). "Categoria" de Ponto (11), "Usuário" do `FormularioUsuario` e o seletor de empresa continuam lista com pesquisa.
- Interruptor novo: as linhas de "Módulos Permitidos", "Botões do menu mobile" e "Visualizar" de cada tela (`ConfiguracaoPermissoesTelas`) e a linha "Administrador" do `FormularioUsuario` (já passa pelo `SimNao`). As pílulas de ação (Novo, Salvar…) ficam caixas.

## Fica de fora

- **Peça base / CSS global (outra tarefa):** raio do cartão `mk-fm__grupo` 16 → ~24 e cabeçalho `mk-fm__titulo` em caixa normal (`ds-navegacao.css`); `--ds-r-menu` 14; fundo `#FAFCFE` de `ios-nativo.css`; cores fixas de `maike-notify.css`; `hover:bg-[#FAFCFE]` das variantes `outline`/`secondary` em `ui/button.jsx`; modo pop-up de `MgSelect`/`ui/select`.
- **Outras PRs:** Tema, Trocar empresa, menu do computador e seletor de empresa (`Layout.jsx`); Minha conta; páginas legais (#633); "perfil Base44" do texto da Permissões e o texto do "tipo Lote" das Configurações Gerais (#637).
- **Gerenciador de ícones em folha do celular** (hoje `Dialog` centrado): pede trocar a moldura do formulário; fica para a tarefa do pop-up/folha.
- **Bugs anotados (não corrigidos):** `GerenciadorIcones.jsx` grava o formulário de antes do envio da imagem (`setFormData({ ...formData })` depois do `await`, nas duas imagens); `DadosOffline.jsx` (`baixar` sem `catch`) e `FilaDeEnvio.jsx` (`executar` sem `catch`) não avisam falhas; os textos "o que ele vê e faz" (`ConfiguracaoPermissoesTelas`) e "Ele passou a ser administrador" (Minha conta) supõem o gênero.

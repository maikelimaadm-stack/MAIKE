# MAIKE — Mapa: telas no padrão visual (D-PROD-541)

**Decisão:** D-PROD-541 · **Data:** 2026-12-11 · **Branch:** `claude/vis-mapa` · **PR:** #645 · **Migration:** nenhuma · **Tipo:** só visual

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

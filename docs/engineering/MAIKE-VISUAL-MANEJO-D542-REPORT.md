# MAIKE-VISUAL-MANEJO — as telas do Manejo no padrão visual (D-PROD-542)

**Fatia:** visual do Manejo · **Branch:** `claude/vis-manejo` · **PR:** #644 · **Decisão:** D-PROD-542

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

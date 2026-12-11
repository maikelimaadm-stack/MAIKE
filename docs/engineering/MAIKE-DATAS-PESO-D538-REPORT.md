MAIKE-DATAS-PESO (D-PROD-538) · `claude/cfg-manejo-datas-peso` · PR (a abrir)

# Relatório — datas sem fuso e peso médio ponderado nos lançamentos de manejo

**Data:** 2026-12-11 · **Decisão:** D-PROD-538 · **Base:** `main` `825bfa4` · **Tipo:** configuração (lógica e dados; nada de visual)

## Pedido

Corrigir quatro erros de data e de peso nos lançamentos de manejo: a data padrão que abria com o dia seguinte à
noite, datas de suplementação lidas em UTC, o peso médio da categoria no Mover e a quantidade com casa decimal.

## O que mudou

| Arquivo | Antes | Agora |
|---|---|---|
| `src/components/bebedouros/FormularioLancamentoBebedouro.jsx:51` | `new Date().toISOString().split("T")[0]`: depois das 21h no Brasil abria com amanhã | `hojeNoFuso(null)` (`src/lib/diaCivil.js`), o dia do relógio do aparelho, como os outros lançamentos |
| `src/components/suplementacao/suplementacaoResumoUtils.jsx:72-125` | `new Date("AAAA-MM-DD")` (meia-noite UTC): o gráfico mostrava 30/11 para 01/12 e o dia 1 caía no mês anterior | `diaDoLancamento`, `rotuloDiaMes` e `rotuloMesAno` leem o dia pelos números do texto; a série diária ganha `dia` (AAAA-MM-DD) |
| `src/components/suplementacao/HistoricoSuplementacaoLote.jsx:57` | o consumo esperado do ponto vinha do primeiro registro com o mesmo "dd/mm" (de outro ano, ou de outro dia pelo fuso) | `juntarConsumoEsperado`: o registro do mesmo dia, com ano |
| `src/components/suplementacao/HistoricoDepositoSuplementacao.jsx:187` | data sem hora formatada por `new Date(...)`: mostrava o dia anterior; vazia virava "Invalid Date" | `formatDateBR` (`pecuariaUtils`), pelos números; vazia → "-" |
| `src/components/lotes/FormularioMovimentacaoLote.jsx:46-90, 111, 180, 334` | peso médio da categoria = peso do PRIMEIRO grupo; a quantidade aceitava 2,5 (`parseFloat`) | `pesoMedioPonderadoDaCategoria` (Σ peso × cabeças ÷ Σ cabeças, sem os grupos sem peso, duas casas) usado pelos dois agrupamentos; `quantidadeDeCabecasDigitada` só aceita inteiro de 0 ao máximo |
| `src/components/lotes/FormularioMudancaCategoria.jsx:38-60, 79` | linha marcada sem "Para" ou sem quantidade era descartada em silêncio; `parseInt` cortava 2,5 para 2 | `conferirLinhasDaMudanca`: linha incompleta, decimal, zero ou acima do total recusam com o aviso do formulário (`notifyWarning`) e nada é enviado |

Datas que são instantes para o servidor (`new Date().toISOString()` em `historico_data_evento`, `_offlineTimestamp`,
`created_at`, marcas de pendência) ficaram como estavam. A varredura de `toISOString().split/slice` em
`src/components` só achou o caso do bebedouro como "hoje".

## Testes

- `tests/smoke/datasPesoD538.test.jsx` (fuso do processo `America/Sao_Paulo`): R1 formulário do bebedouro às 22h30
  abre com 2026-12-11; R2 dias, série diária, série mensal, esperado pelo dia e histórico do depósito mostrando
  01/12/2026; R3 média ponderada e quantidade inteira; R4 recusas da mudança de categoria — 12/12. Os dois testes de
  tela falham no código antigo.
- Testes existentes que tocam esses arquivos (67 arquivos de `tests/smoke`): 864/864.
- `npx eslint` nos arquivos mudados: sem erro.

## Pontos em aberto

- O resumo "Mudando N cab" ainda soma com `parseInt` enquanto a pessoa digita; o envio já recusa o decimal.
- `filtrarHistoricoPorMeses` compara `new Date(data)` com o limite do período; a diferença é de horas no dia da borda
  e não muda o resultado prático. Ficou de fora.

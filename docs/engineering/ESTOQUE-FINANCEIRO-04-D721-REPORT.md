# Estoque × Financeiro — etapa 04 (D-PROD-721)

## O que muda para quem usa
- **Entrada do Estoque:** cada produto ganhou "Desconto e acréscimo" (recolhido), em valor ou percentual, com o líquido e o custo final. Um cartão "Totais" traz desconto e acréscimo gerais e o custo total da entrada.
- **Financeiro, compra com produtos:** o mesmo detalhe em cada item, o valor total do item aceita digitação, as despesas da compra (frete, seguro, imposto) entram no custo, e o desconto geral aceita percentual.
- **Consulta:** a entrada e o lançamento mostram desconto, acréscimo, líquido e despesas quando existem.

## Peças
| Peça | Onde |
| --- | --- |
| Ajuste digitado (texto ↔ corpo) | `src/lib/ajusteDigitado.js` |
| Campos, detalhe e resumo | `src/components/valores/` |
| Conta da entrada na tela | `previaDoFormulario` em `src/lib/estoqueEntradasRegras.js` |
| Conta do lançamento | `calcularResumo` em `src/components/financeiroGestao/lancamentoModelo.js` (usa `ratearCabecalho`) |

## Fora desta etapa
- Lote e validade na linha do Financeiro (o rascunho não guarda; vai com a migração da etapa 05).
- Moeda e formato da entrada do Estoque seguem em real (plano único).

## Conferência
- Testes novos das regras, da peça e das duas telas; o total da tela é conferido contra o servidor falso, que usa a mesma conta.
- Imagens de referência novas: `estoque-entrada` e `financeiro-compra`, nos cinco tamanhos e temas.

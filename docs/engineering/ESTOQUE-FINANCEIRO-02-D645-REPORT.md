# Estoque × Financeiro, etapa 02 — mesmo custo pelas duas portas (D-PROD-645)

**Missão:** MAIKE-ESTOQUE-FINANCEIRO-02, depois da auditoria MAIKE-ESTOQUE-FINANCEIRO-01 aprovada pelo proprietário.
**Migração:** nenhuma. **Visual:** nenhum novo (só textos).

## O que mudou

| Onde | O quê |
|---|---|
| `operacaoFinanceiraPlano.js` | Custo por unidade de estoque da compra com 8 casas (`CASAS_CUSTO_UNITARIO`), como a entrada manual. Resíduo arredondado a 8 casas. Textos sem "FIFO" e sem "4 casas". |
| `operacaoFinanceiraService.js` | Detalhe e prévia mostram o custo com 8 casas. |
| `estoqueFisicoMotor.js` | Só comentário e mensagem ("fatias de consumo"). O motor já gravava 8 casas na camada da compra. |
| `src/lib/rateioCabecalho.js` | A prévia da tela faz a mesma conta do servidor (escala de 12 casas, custo 8, resíduo 8 HALF_UP). |
| `src/lib/invalidarEstoque.js` | Aviso único de que o estoque mudou: Estoque, Produtos, seletores e saldos da Central, chaves antigas do Mapa, refresh do cache do Mapa e "atualizar-mapa". |
| Telas | Janelas do Estoque, Central de Lançamentos e Abastecimento chamam `invalidarEstoque(queryClient, empresa)`. Consulta do lançamento sem id interno nem "FIFO"; custo na unidade de estoque do cadastro. |

## Exemplos

| Compra | Antes (custo do lote) | Agora |
|---|---|---|
| 100 sacos de 30 kg × 80,00 | 2,6667/kg, resíduo −0,10 fora do custo | 2,66666667/kg, resíduo −0,00001 |
| 3.200 kg × 2,50 − 500,00 de desconto | 2,3438/kg, resíduo −0,16 | 2,34375/kg, sem resíduo |
| 20.387 kg × 0,049 + 1,04 | recusada (resíduo acima de 0,1%) | aceita, 0,04905087/kg |

## Mantido de propósito

- Custo médio e camadas reavaliadas com 4 casas (D-PROD-552): a reconciliação compara gravado e recalculado casa a casa, e mudar exigiria recalcular os movimentos antigos.
- Rateio das despesas da entrada em 0,0001 com maiores restos: a soma já fecha exata.

## Verificação

- `npm run test:smoke` (vitest) com os testes de lançamentos, rateio, itens em litros e invalidação do Estoque atualizados.
- `backend/tests/gestaoP3CustoLiquido.test.mjs` e os demais testes da Central e do estoque contra PostgreSQL real.

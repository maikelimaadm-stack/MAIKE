# Estoque × Financeiro — etapa 06 (D-PROD-673)

**Fatia:** integração começada por qualquer lado · **Branch:** `claude/estoque-financeiro-06-integracao`

## O que muda

| Lado | Antes | Agora |
|---|---|---|
| Central, compra | lote e validade só na confirmação | também na linha do rascunho; a confirmação usa o da linha |
| Central, confirmar | toda compra/venda com produto mexia no estoque (ou ligava a um documento já existente) | opção "só financeiro" (`efeito_estoque: NENHUM`) |
| Central, depois | — | `POST /operacoes-financeiras/:id/vincular-estoque` liga a entrada/saída registrada depois |
| Estoque, entrada/saída | só estoque | `financeiro: { documento }` gera a conta a pagar/receber já ligada, na mesma transação |

## Regras
- Só financeiro: sem permissão do Estoque, sem lotes, sem vínculo junto; cancelar não estorna; não se retifica.
- Ligar depois: só lançamento NENHUM com produto; mesmas conferências da confirmação ligada (fazenda, confirmado, sem outro vínculo, fornecedor, produtos); vira VINCULADO; estoque e títulos intactos.
- Gerar: exige a ação de confirmar da Central; qualquer recusa desfaz a entrada também.

## Migration
`20270106100000_financeiro_item_lote` (EXPAND): 2 colunas anuláveis em `OperacaoFinanceiraItem`. Sem DML.

## Fica para a etapa 07
Conferir quantidades/valores do lançamento ligado contra o documento do Estoque; editar com vínculo; lote em linha mantida pela retificação no lugar.

# Estoque × Financeiro — etapas 06 a 09 (D-PROD-673 a D-PROD-676)

**Fatia:** integração começada por qualquer lado, regras de editar com vínculo, consultas e fechamento · **Branch:** `claude/estoque-financeiro-06-integracao`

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

## Etapa 07 (D-PROD-674), no mesmo PR
- Retificar o ligado e o só financeiro: substituição só financeira (mesmo efeito; o ligado continua ligado, conferido de novo).
- Desligar: `POST /operacoes-financeiras/:id/desvincular-estoque` (vira só financeiro; títulos intactos).
- Quantidade diferente do documento do Estoque: grava e avisa.
- A entrada/saída ligada não perde, na edição, o fornecedor e os produtos do lançamento.

## Etapa 08 (D-PROD-675)
- Consulta por documento do Estoque: a compra/venda da Central vira um documento só (`tipo_documento: financeiro`).
- Venda confirmada: `resultado_venda` (receita, custo das mercadorias, resultado), só leitura.
- Detalhe da entrada/saída: `lancamento_financeiro` (número e situação, sem valores).
- Moeda e formato do Estoque: com a Internacionalização.

## Etapa 09 (D-PROD-676)
Regressão das suítes do Financeiro, do Estoque e do MAK IA; permissões em todas as ações com vínculo; concorrência no vínculo.

## Fica para depois
Lote informado numa linha mantida pela retificação NO_LUGAR de um lançamento GERA não muda a camada (o lote é do Estoque).

# Estoque × Financeiro — etapa 05 (D-PROD-671)

## O que muda
- **Efeito no estoque do lançamento** (`OperacaoFinanceira.efeito_estoque`): GERA (a confirmação movimenta o estoque), VINCULADO (a mercadoria já entrou/saiu por um documento do Estoque ligado), NENHUM (sem mercadoria). Gravado na confirmação; nulo nos documentos anteriores é lido como GERA com mercadoria (sem DML).
- **Vínculo persistente**: `POST /operacoes-financeiras/:id/confirmar` aceita `vinculo_estoque_id` (entrada manual na compra, saída manual na venda). A confirmação ligada não chama o motor (nenhum movimento, lote ou fatia), grava `operacao_financeira_id` no documento do Estoque e devolve `efeito_estoque` e `vinculo_estoque` no detalhe. A prévia aceita o mesmo campo e não simula estoque.
- **Cancelar/excluir o VINCULADO** só desfaz o financeiro e o vínculo. A entrada/saída ligada não se exclui enquanto o lançamento está confirmado. O VINCULADO não se retifica nesta etapa.
- **Saída com documento** (`documento_numero`): duplicidade exata recusada (outra saída ou venda que baixou o estoque); a venda com o número de uma saída manual é recusada sem vínculo (J11).
- **Direção (J10)**: a compra só conflita com entrada, a venda só com saída.
- **Chave normalizada + aviso**: `documento_chave` na entrada e na saída; `avisos: [{ codigo: 'documento_semelhante', semelhantes: [...] }]` quando há documento parecido (até 5). Nunca bloqueia.
- **Permissão (J16)**: confirmar, cancelar, excluir e retificar com mercadoria exigem `sup-estoque` → `entrada` (compra) ou `saida` (venda). 403 `ACAO_NAO_PERMITIDA` antes de qualquer escrita.
- **J21**: a tela "Novo movimento" guarda a `operation_id` no aparelho (`src/lib/operacaoPendenteEstoque.js`); recarregar e reenviar o mesmo conteúdo cai no replay.

## Recusas novas
| Código | HTTP | reason |
|---|---|---|
| `OPERACAO_VINCULO_ESTOQUE_INVALIDO` | 409 | `documento_inexistente`, `documento_nao_confirmado`, `saldo_de_implantacao`, `outro_parceiro`, `documento_ja_vinculado`, `produto_fora_do_documento`, `sem_mercadoria`, `lotes_com_vinculo` |
| `OPERACAO_DOCUMENTO_DUPLICADO` | 409 | `documento_de_saida_manual` (novo) |
| `OPERACAO_RETIFICACAO_BLOQUEADA` | 409 | motivo `vinculado_ao_estoque` |
| `SAIDA_ESTOQUE_DOCUMENTO_CONFLITANTE` | 409 | `documento_duplicado`, `documento_de_venda` |
| `ENTRADA_ESTOQUE_VINCULADA` / `SAIDA_ESTOQUE_VINCULADA` | 409 | `vinculada_a_lancamento` |
| `ACAO_NAO_PERMITIDA` | 403 | `tela: sup-estoque`, `acao: entrada|saida` |

## Migration
`20270105100000_estoque_financeiro_vinculos` — EXPAND: 6 colunas anuláveis sem DEFAULT em 3 tabelas antigas e 4 índices não únicos tenant-first. Sem tabela nova, UNIQUE, CHECK, FK ou DML. Não aplicada; aplicar com o GO do proprietário antes do merge.

Reversão do banco (não executada):
```sql
DROP INDEX IF EXISTS "EntradaEstoque_cliente_id_empresa_id_documento_chave_idx";
DROP INDEX IF EXISTS "EntradaEstoque_cliente_id_operacao_financeira_id_idx";
DROP INDEX IF EXISTS "SaidaEstoque_cliente_id_empresa_id_documento_chave_idx";
DROP INDEX IF EXISTS "SaidaEstoque_cliente_id_operacao_financeira_id_idx";
ALTER TABLE "OperacaoFinanceira" DROP COLUMN IF EXISTS "efeito_estoque";
ALTER TABLE "EntradaEstoque" DROP COLUMN IF EXISTS "documento_chave", DROP COLUMN IF EXISTS "operacao_financeira_id";
ALTER TABLE "SaidaEstoque" DROP COLUMN IF EXISTS "documento_chave", DROP COLUMN IF EXISTS "documento_numero", DROP COLUMN IF EXISTS "operacao_financeira_id";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20270105100000_estoque_financeiro_vinculos';
```

## Risco
Conta que hoje confirma compra/venda com produtos só com o Financeiro passa a receber 403. Conferir os perfis antes do merge.

## Pendente (etapas seguintes)
- Etapa 06: a escolha "Já entrou no estoque / Entrando agora / Só financeiro" na tela e "Gerar conta a pagar / Vincular" no Estoque.
- Etapa 07: editar/retificar com vínculo; conferir quantidades do lançamento ligado contra o documento.
- Visual: mostrar `avisos` e o vínculo nas telas.

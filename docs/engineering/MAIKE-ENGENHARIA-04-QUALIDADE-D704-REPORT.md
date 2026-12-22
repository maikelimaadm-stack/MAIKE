# Engenharia, PR 4 — qualidade e testes (D-PROD-704)

- **Tarefa:** programa de engenharia, PR 4 (qualidade e testes)
- **Branch:** `claude/engenharia-04-qualidade`
- **PR:** (a preencher)

Sem migração, sem mudança visual e sem regra de negócio nova.

## O que cada teste garante

| Arquivo | Garante |
|---|---|
| `backend/tests/cenariosDoDono.test.mjs` | **C1**, a compra completa num fluxo só: desconto por linha (percentual e valor), acréscimo por linha, desconto e acréscimo gerais, frete na nota, seguro fora dela, 3 parcelas, consumo de parte do estoque, baixa parcial, estorno, cancelamento recusado com estoque consumido, cancelamento, novo lançamento e retificação. A cada passo, parcelas = documento e estoque + o que saiu = documento + despesa de fora. **C4**, o rebanho: entradas, nascimento, transferência, pesagem, categoria, morte e abate, com o saldo de cada pasto e categoria em 10 datas; cancelar fora de ordem é recusado, e do último ao primeiro cada cancelamento devolve o saldo de antes. Diagnóstico de integridade sem achados em todos os passos. |
| `backend/tests/propriedadesEstoqueSequencia.test.mjs` | 10 sequências sorteadas de 15 passos pela API, produto comum e com lote, dois depósitos. O saldo (tela, lotes e movimentos) é o de uma conta feita à parte e nunca fica negativo; pedido recusado não muda nada; no fim o custo refeito do zero é o gravado; desfazer tudo zera. |
| `backend/tests/propriedadesCalculo.test.mjs` | As contas de dinheiro, estoque e rebanho, 1.000 sorteios cada, sem banco; na compra, servidor e tela dão o mesmo centavo. |
| `backend/tests/rotasVarredura.test.mjs` | Toda rota registrada exige sessão, e o id de outro cliente não mostra, não muda e não derruba nada. Rota nova já nasce conferida. |
| `backend/tests/codigosDeErroDeclarados.test.mjs` | Todo código de erro lançado está no catálogo; fora dele a recusa vira 500. |
| `backend/tests/schemaIgualAsMigrations.test.mjs` | O banco feito pelas migrations é o do `schema.prisma`. Hoje não há diferença. O Prisma não compara CHECK, gatilho, função, condição de índice parcial, RLS nem permissões. |
| `gate:ciclos` | Nenhum import em roda além dos 5 antigos. |
| `gate:backend-alcance` | Nenhum arquivo do backend sem uso: 445 arquivos, 15 de fora com o motivo em `config/backend-fora-do-servidor.json`. |
| `gate:tamanho-do-app` | O que o aparelho baixa cabe nos limites de `config/tamanho-do-app.json`. |

`npm run test:backend -- estoque gestaoP3` roda só os arquivos com esses trechos no nome.

## Como repetir uma falha sorteada

A mensagem começa com a semente e, nas sequências de estoque, lista os passos:

```bash
SEMENTE=20261240 CASOS=1 npm run test:backend -- propriedadesEstoqueSequencia   # só aquele caso
CASOS=50 npm run test:backend -- propriedadesEstoqueSequencia                   # procurar mais fundo
```

## Defeitos encontrados e corrigidos

1. **Cancelar uma transferência de produto com lote podia ser recusado sem motivo** (409 `ESTOQUE_EXCLUSAO_RECALCULO_INVIAVEL`, "o recálculo não reproduz os valores gravados"), e o diagnóstico acusava custo errado (EST-R-CUSTO, gravidade alta) num produto certo. Duas causas em `estoqueRecalculo/estoqueReplay.js`, as duas na 4ª casa: a camada do destino era refeita com o custo de 4 casas, e não com o inteiro (8 casas); e o custo médio depois do cancelamento saía por outra conta que não a do motor. O dado gravado estava certo: nada a corrigir em produção. Achado pelas sequências sorteadas (sementes 20261240 e 3043); dois testes fixos em `diagnosticoIntegridadeCenarios` reprovam sem a correção.
2. **Cinco códigos de erro fora do catálogo viravam 500** (sanidade e alerta de bebedouro, aplicação de medicamento, evento sanitário, manejo técnico). Um registro que não existe mais respondia "erro interno", e a fila do aparelho repetia para sempre. Agora 404.
3. **Teste que dependia do que rodou antes:** `estoqueP0ReconciliacaoR2` (RX1) reprova, também na `main`, num banco de teste com índices inchados por rodadas anteriores. O teste refaz os índices antes de medir; o limite não mudou.

Para provar que as sequências pegam erro, três defeitos foram plantados numa cópia do código, e os três reprovaram nos dois primeiros sorteios: destino da transferência sem refazer o médio (custo refeito ≠ gravado), camada do destino com 2 casas (lotes ≠ movimentos) e diferença do ajuste em número inteiro (falha no passo do ajuste). A cópia foi apagada.

## Tempos

Medidos numa máquina de 4 processadores dividida com outros trabalhos.

| Medida | Valor |
|---|---|
| `cenariosDoDono` | 15 s |
| `propriedadesEstoqueSequencia`, 10 sequências | 44 s |
| `schemaIgualAsMigrations` | 4 s |
| `rotasVarredura` | 45 s |
| Suíte do backend nesta branch | 303 arquivos, 3.437 testes, todos passam (o RX1 depois do ajuste do item 3) |
| Sequências sorteadas a mais, fora da CI | 210 com as duas correções, sem falha |

`backend-test-pesos.json` cobria 128 dos 303 arquivos; agora cobre todos. Os que faltavam foram medidos pelo tempo de processador, levado à escala antiga por 12 arquivos com peso conhecido (cinco, pelo relógio). Pela conta, os 4 grupos passam de 528/554/580/586 s para 562 s cada: o mais lento encurta uns 24 s. O tempo real da CI só se confirma na CI.

## O que ficou de fora

- **Venda de animais:** não existe como comando do rebanho (só morte e abate). É decisão de produto.
- **Retificar compra que já teve pagamento**, mesmo estornado, é recusado por regra: cancela e lança de novo. O C1 confere a recusa.
- **Ledger pecuário antigo** (`estoquePecuarioLedger`, 5 arquivos): segue no repositório, fora do servidor. Remover é decisão do proprietário.
- **Versões de Node e PostgreSQL** da CI iguais às da produção, testes visuais e a fila do aparelho contra o servidor real: outras frentes.
- **Índice inchado em produção:** com muita linha apagada em `AuditLog`, uma chamada da reconciliação do estoque pode ler mais linhas que o previsto; o limite de tempo continua valendo.

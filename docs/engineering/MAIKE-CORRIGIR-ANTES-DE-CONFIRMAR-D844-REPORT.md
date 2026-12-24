# Corrigir antes de confirmar, e o mês parado no cruzado: servidor (D-PROD-844)

**Data:** 2026-12-23 · **Tipo:** servidor, sem migração · **Decisão:** D-PROD-844 em `DECISIONS.md`

## O que muda

| Rota | Antes | Depois |
|---|---|---|
| `GET /plataforma/propostas` | O lançamento pronto só para ler | Cada um que espera diz o que se corrige nele, em `corrigir` |
| `POST /plataforma/propostas/:id/confirmar` | Só confirmava como estava | Aceita `corrigir: [{ id, valor }]` e `visto`, a versão que a pessoa leu |
| Relatório cruzado por data | Pulava o mês sem registro | Mostra a coluna vazia |

## Riscos olhados

- **Gravar duas vezes:** o recibo é o mesmo, e o pedido corrigido fica guardado antes de gravar. Quem retoma uma confirmação que ficou pelo meio repete o mesmo pedido, sem correção nova.
- **Mudar o que não devia:** só os campos da lista; fazenda, recibo, máquina, produto e depósito são recusados.
- **Campo que a pessoa não vê:** quem não preenche todos os campos do lançamento continua sem vê-lo.

## Erros que a revisão achou, corrigidos com teste

- Um ano digitado errado (0026) tirava do cruzado as colunas de verdade.
- A correção retomada depois de uma queda ficava sem trilha, e a recusa não voltava ao que a automação deixou.
- Obrigatório, casas e tamanho eram adivinhados pelo nome do campo, e a rota recusava sem dizer por quê.
- Dava para corrigir um valor que tem de fechar com parcelas, rateio ou lotes.
- Campo de módulo escondido por condição aceitava valor e não gravava.

## Conferido

Contra PostgreSQL: `plataformaAutomacoes`, `plataformaAutomacoesStudio`, `makStudioDestinos`; com dados escolhidos: `plataformaCorrigirPedido`, `plataformaRelatoriosCruzado`.

**Reversão:** reverter o commit.

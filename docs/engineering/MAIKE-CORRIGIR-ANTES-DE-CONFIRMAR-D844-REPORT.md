# Corrigir antes de confirmar, e o mês parado no cruzado: servidor (D-PROD-844)

**Data:** 2026-12-23 · **Tipo:** servidor, sem migração · **Decisão:** D-PROD-844 em `DECISIONS.md`

## O que muda

| Rota | Antes | Depois |
|---|---|---|
| `GET /plataforma/propostas` | O lançamento pronto só para ler | Cada um que espera diz o que se corrige nele, em `corrigir` |
| `POST /plataforma/propostas/:id/confirmar` | Só confirmava como estava | Aceita `corrigir: [{ id, valor }]` |
| Relatório cruzado por data | Pulava o mês sem registro | Mostra a coluna vazia |

## Riscos olhados

- **Gravar duas vezes:** o recibo é o mesmo, e o pedido corrigido fica guardado antes de gravar. Quem retoma uma confirmação que ficou pelo meio repete o mesmo pedido, sem correção nova.
- **Mudar o que não devia:** só os campos da lista; fazenda, recibo, máquina, produto e depósito são recusados.
- **Campo que a pessoa não vê:** quem não preenche todos os campos do lançamento continua sem vê-lo.

## Conferido

Contra PostgreSQL: `plataformaAutomacoes`, `plataformaAutomacoesStudio`, `makStudioDestinos`; com dados escolhidos: `plataformaRelatoriosCruzado`.

**Reversão:** reverter o commit.

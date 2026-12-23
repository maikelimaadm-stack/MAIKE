# Histórico dos lançamentos prontos e o arquivado que volta (D-PROD-843)

**Data:** 2026-12-23 · **Tipo:** servidor, sem migração · **Decisão:** D-PROD-843 em `DECISIONS.md`

## O que muda

| Rota | Antes | Depois |
|---|---|---|
| `GET /plataforma/propostas` | Até 50, sem dizer quem decidiu | Páginas, com o nome de quem decidiu e o registro que saiu; `NAO_LANCADA` junta o que terminou sem lançar |
| `GET /plataforma/automacoes/arquivadas` | Não havia | As automações arquivadas desta fazenda |
| `GET /plataforma/relatorios/arquivados` | Não havia | Os relatórios e painéis arquivados desta fazenda |
| `PUT /studio/definicoes/:id/situacao` | O arquivado sem versão não voltava | Volta em `rascunho` |

## Erros que a revisão achou, corrigidos com teste

- O atalho do abastecimento levava ao movimento do estoque, e a maioria dos lançamentos não tinha atalho.
- Lançado e depois desfeito aparecia como "a situação acabou".
- Campo retirado do módulo apagava o histórico dele.
- A lista vinha na ordem em que o lançamento nasceu, e não em que foi decidido.

## Permissão

A mesma de antes: histórico só de quem podia decidir, sem os campos do módulo que a pessoa não vê; arquivados só para quem monta, no cliente e na fazenda.

## Conferido

Contra PostgreSQL: `plataformaAutomacoes`, `plataformaRelatorios`; em memória: `makStudioServico`.

**Reversão:** reverter o commit.

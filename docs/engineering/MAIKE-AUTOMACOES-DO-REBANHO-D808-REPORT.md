# Rebanho e Financeiro começam uma automação (D-PROD-808)

**Data:** 2026-12-23 · **Tipo:** servidor, sem migração · **Decisão:** D-PROD-808 em `DECISIONS.md`

## O que muda para quem usa

| Onde | Antes | Depois |
|---|---|---|
| Quando começar uma automação | Estoque, abastecimento, atividade e manutenção | Também morte, abate, nascimento, pesagem, mudança de categoria e transferência de pasto; conta paga ou recebida, lançamento confirmado e cancelado |
| Listas para automação e relatório | Movimentos do rebanho, em cabeças com sinal | Mais "Acontecimentos do rebanho", com pasto, causa da morte, destino do abate e peso |
| Relatório ou automação já publicados com "entre" trocado | A conferência recusava | Abre e roda; só quem monta é avisado |

## Riscos olhados

- **Permissão:** os fatos do rebanho pedem ver o Mapa Geral ou os Lotes; os do Financeiro, os Lançamentos.
- **Repetição:** cada linha tem chave própria; um acontecimento em dois grupos avisa dos dois, uma vez cada.
- **Tamanho:** a lista tem o limite de registros das outras fontes e lê só o período ou os acontecimentos pedidos.

## Conferido

Contra PostgreSQL: `automacoesDoRebanho`, `centralEventos`, `catalogoSistemaGuardas`, `plataformaDados`, `plataformaAutomacoes`, `automacoes`, `assistenteCatalogo`, `assistenteAutomacoes`, `assistenteConstrutor`. Sem banco: motores de automação e relatório.

**Reversão:** reverter o commit.

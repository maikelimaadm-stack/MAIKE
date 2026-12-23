# Compra de animais e leitura de cocho: servidor (D-PROD-842)

**Data:** 2026-12-23 · **Tipo:** servidor, sem migração · **Decisão:** D-PROD-842 em `DECISIONS.md`

## O que muda para quem usa

| Onde | Antes | Depois |
|---|---|---|
| Automações | Compra de animais e leitura de cocho não começavam nada | As duas começam uma regra, com condição sobre o que foi lançado |
| Relatórios | Não havia lista de compras de animais, cochos ou bebedouros | Quatro listas novas, com custo por cabeça e por arroba |

Os nomes dos valores nos três idiomas entram junto, porque o arquivo e o aviso já os escrevem. As automações prontas vêm na PR da tela.

## Riscos olhados

- **Preço à vista de quem não devia:** os campos de dinheiro pedem a tela de entradas. Teste pela rota real com quem só tem o mapa.
- **Aviso repetido ao corrigir:** a correção grava outra ação na trilha, e não um acontecimento novo.
- **Saldo antigo virando compra:** a ativação do livro fica de fora do fato, e a lista diz o motivo de cada entrada.

## Conferido

Contra PostgreSQL e pelas rotas: `automacoesDoRebanho`, `plataformaDados`, `centralEventos`, `catalogoSistema*`.

**Reversão:** reverter o commit.

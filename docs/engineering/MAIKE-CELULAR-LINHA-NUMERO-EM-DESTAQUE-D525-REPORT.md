# MAIKE-CELULAR-LINHA-NUMERO-EM-DESTAQUE — a linha da lista do celular mais limpa (D-PROD-525)

**Data:** 2026-12-11 · **Decisão:** D-PROD-525 · **Build novo do app:** não precisa

## Pedido

O proprietário não gostou dos cartões da lista no celular e achou as linhas "muito poluídas de informações". Pediu modelos profissionais; de três versões mostradas (Essencial, Número em destaque e Compacta), escolheu a do número em destaque e pediu para implementar.

## O que mudou

| Onde | Antes (D-PROD-497) | Agora |
|---|---|---|
| Esquerda da linha | nada | ponto de 10px na cor do registro (a do selo da tela; sem ela, o verde do sistema) |
| Linha marcada | fundo verde claro e barra verde de 3px à esquerda | fundo verde claro e o ponto vira o círculo verde com o visto |
| Detalhe embaixo do nome | até duas linhas | uma linha, com reticências |
| Número à direita | 16px | 17px, em destaque; rótulo embaixo em cinza secundário |
| Respiro da linha | 10px em cima e embaixo | 12px |

Continuam iguais: os campos que entram no detalhe, a seleção (tocar marca, dois toques ou a setinha abrem, teclado), as ações da linha, os blocos por grupo, o corpo desenhado pela tela e os cartões do computador.

## Arquivos

- `src/components/cadastro/base1/Base1Cards.jsx` — a marca (`ds-linha__marca`, `ds-linha__ponto`, `ds-linha__visto`) no ramo do celular.
- `src/styles/ds-lista-celular.css` — a marca, sem a barra da linha marcada, detalhe numa linha, número em destaque.
- `tests/smoke/listaEmLinhasCelularD497.test.jsx` — a marca na linha e na seleção; a folha sem a barra e com o detalhe numa linha.

## Build

Só página (CSS e JSX): chega no app pela atualização automática, no iPhone e no Android. Sem build novo.

## Fica para depois

O cartão de totais no topo e o agrupamento por mês com "Ver mais" dos modelos mostrados ficam para outra tarefa.

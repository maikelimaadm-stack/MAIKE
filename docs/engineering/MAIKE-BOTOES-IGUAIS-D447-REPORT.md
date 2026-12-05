BOTÕES IGUAIS · branch claude/botoes-iguais-registro · D-PROD-447

# O mesmo jeito dos botões na tabela, nos cards e no registro (D-PROD-447)

## Pedido

O proprietário: "nos cards e tabela o botão fica de um jeito […] e na visualização de registro fica de outro jeito, tem que ajustar isso, tem que ficar a mesma formatação".

## O que foi conferido

Capturas da tela Naturezas Financeiras com o backend falso das capturas visuais, no computador (1440 px) e no celular (390 px), nas três visualizações.

| Tela | Tabela | Cards | Registro (antes) |
|---|---|---|---|
| Computador | Novo, Editar, Duplicar, Excluir com o nome | igual | igual |
| Celular | linha da busca + Registro/Tabela/Cards + ⚡; botão + flutuante | igual | **fileira de botões redondos em cima e a busca numa segunda linha** |

## O que foi feito

- No celular, o registro em leitura usa o mesmo modelo da tabela e dos cards: a linha da busca e o botão flutuante (+ abre Novo, Editar, Duplicar e Excluir).
- A navegação ≪ ‹ n/N › ≫ continua embaixo.
- A edição do registro continua com ✕ e ✓ no topo.

## O que NÃO foi feito, e por quê

- O computador não mudou: as três visualizações já tinham os mesmos botões.

## Testes

- `tests/smoke/botoesIguaisRegistroD447.test.jsx` (B1 a B3). O B1 do registro falha sem a mudança.
- Smoke inteiro.

## Para conferir

1. No celular (app ou site), abrir um cadastro em Cards e depois em Registro: a mesma linha em cima e o mesmo botão + embaixo.
2. No registro, tocar no +: aparecem Excluir, Duplicar, Editar e Novo.
3. Tocar em Editar: ✕ e ✓ no topo; salvar ou cancelar volta para o registro com a mesma barra.

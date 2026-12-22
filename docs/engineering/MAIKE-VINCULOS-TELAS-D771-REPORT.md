# Vínculos do que não pode ser excluído — telas (D-PROD-771)

**Tarefa:** Mostrar os vínculos do que não pode ser excluído · **Branch:** `claude/vinculos-telas` · **PR:** telas (2 de 2)

Com um registro marcado, a ação **Vínculos** abre a lista do que usa aquele registro. Quem não consegue excluir vê o motivo e chega ao registro com um toque. O servidor é o da D-PROD-770, já no ar.

## Como funciona

1. `abrirVinculos({ entidade, id })` (`src/lib/vinculos/vinculosBus.js`) pede a janela. Ela mora uma vez só no aplicativo (`JanelaVinculosHost`) e só é carregada quando alguém pede.
2. `textosDosVinculos.js` escreve a frase, o nome dos grupos, as quatro partes de cada linha e o destino do toque. Um teste compara os grupos com os do servidor: grupo novo sem nome reprova.
3. `CadastroBase1Screen` recebe `vinculos="Marca"` e cuida do botão, do menu do celular e de abrir o registro que a pessoa tocou.

## Onde está

| Lugar | Como aparece |
|---|---|
| Todos os cadastros Base1, financeiro e Cadastro do Mapa | botão na barra (computador); menu de ações e botão redondo (celular) |
| Estoque, aba Movimentos | na barra, no menu da linha e no detalhe da entrada, da saída e do ajuste |
| Bebedouros | na barra, com um marcado ou aberto |
| Editor do mapa | na folha do pasto ou ponto tocado |
| Tarefa, atividade, etapa do planejamento | ao lado de Excluir |
| Tipos de bem | ao lado de Excluir, em Gerenciar tipos |
| Movimentação do rebanho | na recusa da exclusão |
| Leitura de cocho | abre sozinha quando a exclusão é recusada por ciclo já fechado |

## O que não muda

Nenhuma regra de exclusão, nenhum dado gravado, nenhuma rota. Os botões, as tabelas e os menus são os que já existiam.

## Conferência

- `tests/smoke/vinculosD771.test.jsx`: textos, janela, "Mostrar mais", falta de acesso, outra fazenda, falha, botão, registro aberto e a lista de telas.
- Imagens de referência: `vinculos-acao` e `vinculos-janela`, nos cinco aparelhos e temas.
- O merge espera o ok de Maike nas fotos reais, no computador e no celular.

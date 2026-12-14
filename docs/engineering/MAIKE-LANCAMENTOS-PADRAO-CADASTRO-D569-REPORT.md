# Lançamentos no desenho dos cadastros — D-PROD-569

**Pedido (2026-12-12):** os campos dos lançamentos do Mapa Geral e do Manejo deveriam ser iguais aos dos cadastros.

## O que foi comparado

Todos os lançamentos que abrem no `LancLoteForm` (Pesagem, Morte, Nascimento, Saída, Mudança de categoria, Mover, Identificador, tarefa e transferência do mapa, bebedouro, leitura de cocho, suplementação, medição de forragem) contra o cadastro de Setor, em 390 px (celular) e 1280 px (computador).

## O que estava diferente

| Onde | Antes | Agora |
|---|---|---|
| Campos no celular | caixas com rótulo flutuante | linhas agrupadas da D-PROD-532 (nome em cima, valor embaixo, linha fina) |
| Causa da morte, Sexo e Categoria da mãe | botões verdes | campo de escolha (menu suspenso; no iPhone o do sistema) |
| "Mesmo peso para todos?" e "Mover todos?" no celular | texto pequeno e cinza; no Mover ao lado da data | linha própria como a chave do cadastro |
| Quantidade e Peso médio do nascimento no celular | lado a lado | um embaixo do outro |

No computador e no tablet os lançamentos já tinham o desenho do cadastro e não mudaram.

## Causa

Os seletores da D-PROD-532 começam em `.cadastro-b1`; o formulário dos lançamentos não estava nesse escopo. `LancLoteForm` agora tem a classe.

## Fora

Cores e botões do Mapa Geral (outra tarefa); Ponto e Linha do editor do mapa; "Como conta" do Lançar atividade.

## Build do app

Não precisa de build novo: só React e CSS.

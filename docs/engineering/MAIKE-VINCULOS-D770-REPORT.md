# Vínculos do que não pode ser excluído — servidor (D-PROD-770)

**Tarefa:** Mostrar os vínculos do que não pode ser excluído · **Branch:** `claude/vinculos-servidor` · **PR:** servidor (1 de 2)

Quem não consegue excluir um registro passa a poder ver o que o prende: os produtos da marca, as tarefas do tipo, a saída que consumiu a entrada. Esta PR é o servidor e as mensagens de recusa. Não tem tela nova, CSS nem migração. A ação Vínculos nas telas vem na PR 2.

## Como funciona

1. `vinculosTipos.js` diz, para cada cadastro, quais registros o prendem. É a única lista.
2. Quem exclui pergunta a essa lista dentro da própria transação, com o cadastro já travado. A janela lê a mesma lista.
3. Nos lançamentos (entrada, saída, ajuste, financeiro, atividade, compra de animais, movimentação, leitura de cocho) quem responde é o próprio comando de excluir, ensaiado numa transação que sempre se desfaz. Os registros citados na recusa viram os grupos da janela.
4. A fazenda usa o levantamento que já recusava a exclusão dela, que mudou só de arquivo (`empresaVinculos.js`).

## Rota nova

`GET /vinculos/:entidade/:id`

- `pode_excluir`, `so_inativa`, `total`, `total_que_prende`, `motivos` e `grupos`;
- cada grupo tem nome, total, se prende ou só usa, e os 5 primeiros registros;
- com `grupo` e `cursor`, a página seguinte daquele grupo, até o fim.

Vê quem vê a tela do registro. O grupo de um módulo que a pessoa não vê traz só a quantidade. Outra organização recebe "não encontrado". A consulta não grava nada.

## O que muda na exclusão

| Registro | Antes | Agora |
|---|---|---|
| Marca e categoria de produto usadas em produto | saíam, e o produto ficava com o nome solto | recusa, com o motivo |
| Unidade de medida em uso | só a tela segurava | o servidor também recusa |
| Produto em formulação, modelo ou documento sem movimento | erro sem explicação | recusa, com o motivo |
| Tipo de atividade em planejamento ou atividade | erro sem explicação | recusa, com o motivo |
| Cultura com medição de forragem | erro sem explicação | recusa, com o motivo |
| Parceiro que é operador, oficina ou fornecedor de despesa | erro sem explicação | recusa, com o motivo |
| Bem com diário, manutenção ou plano | erro sem explicação | recusa, com o motivo |

Nenhuma outra regra muda. O proprietário aprovou a trava da marca, da categoria e da unidade em 22/12.

## Decisões desta fatia

- **Só inativados:** parceiro, centro de custo, centro de resultado, natureza financeira e setor também respondem, para mostrar onde são usados.
- **Área e categoria de manejo:** parte do que prende é conferida só pela tela. A janela mostra tudo; o servidor continua recusando o que já recusava.
- **Marca:** vale dentro da própria fazenda. Categoria e unidade valem na organização inteira, como o cadastro delas.
- **Ponto do mapa:** não tem vínculos próprios. A tela abre os do cocho, do depósito ou do bebedouro ligado a ele.
- **Nome igual:** marca, categoria e unidade são guardadas no produto pelo nome, e a comparação não diferencia maiúsculas.

## Travas

- `vinculosRegra.test.mjs` compara a lista com as chaves do PostgreSQL. Tabela nova que aponte para um destes cadastros reprova até entrar na lista.
- `vinculos.test.mjs` chama a janela e a exclusão do mesmo registro e confere que as duas dizem a mesma coisa.

## O que falta

- **PR 2 (visual):** a ação Vínculos nas listas e nos registros, em site, iPhone e Android, com fotos antes do merge.

## Limites conhecidos

- Sem internet a janela não abre: a resposta é sempre a do servidor.
- O lançamento mostra o que a recusa cita. Quando há mais de um impedimento em sequência, o próximo aparece depois de resolver o primeiro.

## Conferência

2026-12-22, PostgreSQL 16 local, com a main de hoje junto:

- servidor: os 318 arquivos de teste; `rotasVarredura` passa a pedir os vínculos de um registro alheio de cada tabela, e nada vaza;
- telas: a suíte inteira;
- `gate:*`, tipos, lint, build e tamanho do app.

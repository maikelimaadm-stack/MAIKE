# Sétima revisão do Studio (D-PROD-861 e 862)

Fatia: MAK Studio, relatórios, painéis e importar · branch `claude/setima-revisao`

## Números (D-PROD-861)

- Produto, parceiro, depósito, pasto, centro de custo, tipo de atividade, operador e processo com o nome trocado viravam dois nos relatórios. Agora são um só, com o nome de hoje.
- O custo de máquina e de mão de obra das atividades podia diferir da tela em um centavo. Agora bate.
- `plataformaConfere.test.mjs` compara, contra PostgreSQL, as listas com as telas oficiais: financeiro (parcelado, rateado, desconto, juros, baixa parcial e estornada, corrigido, excluído e restaurado), estoque (frete, vários lotes, transferência, contagem), máquinas, atividades, rebanho, tarefas e a virada do dia e do mês em Cuiabá.

## Uso (D-PROD-862)

- **Painéis:** a lista que não carrega diz o motivo, e o painel da pessoa não some; indicador diz de quando é; número velho avisa que é o de antes; datas ao contrário não se guardam; "Carregar a versão atual" pergunta antes; a janela Incluir não diz que falta o que só não chegou; "Mostrar o gráfico" só aparece em relatório que tem gráfico; painel com indicador abre em aparelho antigo.
- **Papel:** imprimir espera as listas e os nomes; a parte que falhou sai dizendo que não veio.
- **Indicador só de uma máquina:** botão de tentar de novo quando a conta cai.
- **Desfazer planilha:** voltar no meio pergunta antes; a que parou no meio diz que falta e como terminar.

## Ficou como está

- Tarefa que venceu hoje mais cedo aparece atrasada na tela de Tarefas, e o indicador "Tarefas com prazo vencido" conta só as de dias anteriores, como a descrição dele diz.

## Conferência

- `makConfereTelas.test.jsx`: um teste para cada um dos treze.
- Suíte de tela inteira, testes de banco das fontes, automações, relatórios e importador, e todas as verificações.

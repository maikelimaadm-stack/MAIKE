# Sétima revisão do Studio (D-PROD-861 a 865)

Fatia: MAK Studio, as quatro abas · branch `claude/juntar-por-quem`

## Números (D-PROD-861)

- Produto, parceiro, depósito, pasto, centro de custo, tipo de atividade, operador e processo com o nome trocado viravam dois nos relatórios. Agora são um só, com o nome de hoje.
- O custo de máquina e de mão de obra das atividades podia diferir da tela em um centavo. Agora bate.
- `plataformaConfere.test.mjs` compara, contra PostgreSQL, as listas com as telas oficiais: financeiro (parcelado, rateado, desconto, juros, baixa parcial e estornada, corrigido, excluído e restaurado), estoque (frete, vários lotes, transferência, contagem), máquinas, atividades, rebanho, tarefas e a virada do dia e do mês em Cuiabá.

## Uso (D-PROD-862)

- **Painéis:** a lista que não carrega diz o motivo, e o painel da pessoa não some; indicador diz de quando é; número velho avisa que é o de antes; datas ao contrário não se guardam; "Carregar a versão atual" pergunta antes; a janela Incluir não diz que falta o que só não chegou; "Mostrar o gráfico" só aparece em relatório que tem gráfico; painel com indicador abre em aparelho antigo.
- **Papel:** imprimir espera as listas e os nomes; a parte que falhou sai dizendo que não veio.
- **Indicador só de uma máquina:** botão de tentar de novo quando a conta cai.
- **Desfazer planilha:** voltar no meio pergunta antes; a que parou no meio diz que falta e como terminar.

## Automações (D-PROD-863 e 864)

- Saldo que voltou e baixou de novo avisa outra vez; antes ficava calado.
- Corrigir ou cancelar um abastecimento conversa com a automação: há o acontecimento "Quando corrigirem um abastecimento", e o cancelado leva junto o aviso e o que ficou pronto.
- Lançamento com mais de vinte linhas deixa todas prontas; fechamento atrasado soma o mês certo; produto renomeado não avisa de novo; versão nova não deixa dois avisos abertos; dois servidores não se atropelam na troca de versão.
- Aviso só para quem perdeu a permissão segue para quem publicou e para os administradores.
- "Juntar e somar" começa pelo produto, parceiro, máquina ou pasto.

## Importar planilha (D-PROD-865)

- O cadastro que entra pela planilha fica igual ao da tela, inclusive nas maiúsculas.
- A mesma planilha de novo, com "mudar os que já existem", não grava o que já está igual.
- Desfazer e importar de novo a planilha corrigida funciona também para parceiros e setores.
- Linhas de total, rodapé e cabeçalho dobrado não viram cadastro. CEP sem o zero é completado.

## Ficou como está

- Tarefa que venceu hoje mais cedo aparece atrasada na tela de Tarefas, e o indicador "Tarefas com prazo vencido" conta só as de dias anteriores, como a descrição dele diz.

## Conferência

- `makConfereTelas.test.jsx`: um teste para cada um dos treze. `plataformaConfere`, `plataformaConfereAutomacoes` e `plataformaConfereImportador`: 46 testes contra PostgreSQL.
- Suíte de tela inteira, testes de banco das fontes, automações, relatórios e importador, e todas as verificações.

# MAK Studio completo: importar planilha, relatórios, painéis e automações (D-PROD-796 a 805)

**Data:** 2026-12-23 · Sem migração · Duas partes: primeiro o servidor, depois as telas.

## O que muda para quem usa

| Onde | Antes | Agora |
|---|---|---|
| Importar planilha | Só produtos, pessoas e máquinas, com os campos de fábrica | Também módulos criados, setores e depósitos, e os campos criados em cada cadastro |
| Relatórios | O campo criado num cadastro não aparecia | Aparece na lista dele e em toda lista que cita o cadastro; um módulo mostra as colunas do que ele aponta |
| Relatórios | Só tabela | Gráfico de colunas, barras, linha ou pizza, com os mesmos números da tabela |
| Painéis | Não existia | Cada módulo criado, e cada lista do sistema, tem um painel pronto, que a pessoa ajusta |
| Automações | Só fatos do sistema | Também quando um registro de um módulo criado nasce, muda, confirma, cancela, é recusado ou muda de etapa |
| Automações | Uma hora por dia, dias da semana, uma ação, um caso por registro | Até seis horas, dias do mês, até cinco ações, e juntar e somar |
| Automações | Só deixava pronta uma manutenção | Deixa pronto um registro em qualquer módulo criado, com os campos ligados sozinhos |
| Automações | Precisava olhar dados | Também só pelo horário: lembrete, ou o registro de toda segunda |
| Relatórios | Conta entre colunas só pela conversa | Também pela tela, com o motivo quando não serve; e só as primeiras linhas |
| Automações | Os avisos só apareciam no sino da conversa | Tela de avisos: abrir o registro, adiar, arquivar, e escolher o que avisa e em que horas |
| Dentro do módulo criado | Só a lista e as visões | O painel dele, com números e gráfico, e "Importar planilha" já com o módulo escolhido |
| Relatórios e automações | Não dava para copiar | Duplicar, no menu da lista |
| Importar planilha | Os erros só na tela | Baixa as linhas de fora, com o motivo, para corrigir e enviar de novo |
| Condições | Um campo com um valor | Também "entre", "começa com", um campo com outro e condições juntas |

## Conferido

- Contra PostgreSQL de verdade: os destinos novos do importador, as colunas ligadas com e sem permissão, os fatos dos módulos, e o que já existia nas quatro abas.
- Toda lista de dados do sistema passa por um teste que monta o painel, o gráfico, as condições e as contas dela pela tela, e confere com as regras do servidor.

## Achado e corrigido antes de entrar

Uma revisão à parte leu o diff inteiro. Corrigido, com teste: a planilha de quem vê um campo restrito abria para quem não vê; a data que falta virava a do dia da importação; lançamentos de dias diferentes contavam como repetidos; valor de campo escondido sumia sem aviso e dobrava na segunda importação; data com fuso perdia a hora; o gráfico mostrava zero onde a tabela não tem conta, e somava preço médio.

Outra revisão, só das telas, achou onze pontos: nove estão nesta PR (condição que se perdia ou ficava escondida, a pagar somado com a receber no painel, números parados depois de lançar, conta própria que sumia ao juntar), e dois, no servidor de importar e na condição "entre" invertida, vão na próxima.

## Limites que continuam

- Um passo de ligação entre módulos: a ligação da ligação não vira coluna.
- Automação não grava sozinha: avisa, ou deixa pronto para uma pessoa confirmar.

## Tamanho do app

O limite de `css_total` sobe de 166 para 168 KB: são 62 linhas de estilo do gráfico, do painel e dos avisos, que só carregam no MAK Studio. O que abre no início não muda (135 de 142 KB).

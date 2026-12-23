# MAK IA pergunta e lança nos módulos criados (D-PROD-781)

**Branch:** `claude/mak-ia-studio-3` · sem migração, sem chave mudada, sem chamada paga (a IA dos testes é simulada).

## O que dá para pedir

| A pessoa diz | O que acontece |
|---|---|
| "quantos m³ saíram este mês?" | a conta é feita na hora, sem guardar relatório |
| "o que foi lançado no controle de pragas esta semana?" | os lançamentos que servem, a quantidade e os totais |
| "lança 8,5 m³ de teca do Pasto da Sede" | cartão com os campos, as contas e o que já vem preenchido; grava no Confirmar |
| "confirma o de ontem", "cancela o 12, foi engano" | cartão do passo pedido, com o motivo quando o módulo exige |
| "cadastra o herbicida X, registro MAPA 123" | o cartão do produto já com os campos que a fazenda criou |
| "põe um campo aqui", "lança aqui" | vale para o que está aberto na tela |

## Peças

| Arquivo | O que faz |
|---|---|
| `construtor/registrosDoStudio.js` | as três ferramentas e o cartão feito da resposta do ensaio |
| `construtor/valorDito.js` | o que a pessoa disse virando valor do campo, e o valor escrito para ela |
| `construtor/camposDosCadastros.js` | os campos criados nos cinco cadastros, no cadastro novo e nas consultas |
| `catalogoSistema/modulos/studio.js` | uma operação por ação do registro |
| `plataforma/porta/executorDeOperacoes.js` | entrega a resposta do ensaio a quem monta o cartão |
| `src/domain/assistente/noStudio.js`, `src/hooks/useAbertoNoChat.js` | o endereço do que nasceu e o que está aberto |
| `compartilhado/makStudio/simulado/interprete.js` | a medida da conta trocada, dita pelo motor |

## Limites conhecidos

- Foto se põe na tela, abrindo o lançamento.
- Lançar pela conversa pede internet; sem ela, o lançamento é pela tela do módulo.
- Mudar um produto, máquina, parceiro, setor ou depósito que já existe ainda é pela tela; a conversa só cadastra.
- A resposta da IA de verdade não foi exercitada nos testes; o que se prova é o que o sistema entrega a ela e o que faz com o que ela manda.

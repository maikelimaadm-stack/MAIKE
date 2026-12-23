# MAK IA cria relatório, automação com condição e campos num cadastro (D-PROD-780)

**Branch:** `claude/mak-ia-studio-2` · sem migração, sem chave mudada, sem chamada paga (a IA dos testes é simulada).

## O que dá para pedir

| A pessoa diz | Vira | Onde termina |
|---|---|---|
| "quero um relatório de gastos por fornecedor no mês" | relatório em rascunho, com a prévia das primeiras linhas no cartão | MAK Studio, Relatórios: abrir, conferir e publicar |
| "me avise todo dia às 7 das contas que vencem em 3 dias" | automação em rascunho, com o que encontraria agora e quantas vezes teria avisado | MAK Studio, Automações: Publicar, que já pode ligar |
| "põe um campo de registro no ministério nos produtos" | campo novo em rascunho, na mesma definição do cadastro | MAK Studio, campos do cadastro: Publicar |

## Peças

| Arquivo | O que faz |
|---|---|
| `construtor/construtorPlataforma.js` | relatório e automação: o que a pessoa pode citar, o jeito de escrever da IA, o cartão e a simulação |
| `construtor/construtorStudio.js` | ganhou os campos de cadastro (`extensao`) e a situação real das ligações com outros módulos |
| `construtor/contaEmPalavras.js` | a conta escrita como se lê, para colunas e campos calculados |
| `construtor/assistenteConstrutor.js` | `dados` na consulta do vocabulário; proposta e id conferidos pelo tipo |

O vocabulário medido com o banco de teste: relatório 8,5 mil letras, automação 10 mil, campos 6,4 mil, módulo 8,2 mil (teto de 15 mil). O teste cobra o teto.

## Conferido

- Do pedido ao uso, pelas rotas da tela: o relatório publicado abre, a automação publicada liga, o produto devolve o campo.
- 3.500 pedidos com pedaços trocados por lixo, nos cinco tipos: nenhum derruba a conversa; todos voltam como problema ou viram cartão.

## Limites conhecidos

- O campo criado ainda não é preenchido pela conversa.
- Lançar num módulo criado, pela conversa, ainda não dá.
- A resposta da IA de verdade não foi exercitada nos testes; o que se prova é o que o sistema entrega a ela e o que faz com o que ela manda.

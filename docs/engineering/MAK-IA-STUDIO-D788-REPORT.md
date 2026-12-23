# A conversa monta tudo o que o MAK Studio aceita (D-PROD-788)

**Branch:** `claude/mak-ia-studio-4` · só servidor, sem migração, sem chave mudada, sem chamada paga (a IA dos testes é simulada).

## O que passou a dar para pedir

| A pessoa diz | O que a conversa monta |
|---|---|
| "mostra data, situação e total na lista, com a soma no pé" | colunas, ordem, filtros à mão, totais, agrupamento, tabela ou cartões |
| "separa em Carga e Fecho, com data e entrega lado a lado" | as partes do formulário |
| "se estiver entregue, cobra o total menos o desconto" | conta com "se… senão", dias entre datas, arredondar, menor, maior, vazio valendo zero |
| "não deixa gravar entregue sem data" | regra que recusa ou avisa, com várias condições e dia relativo a hoje |
| "acima de 10% de desconto, precisa de aprovação" | aprovação por condição, sempre ou nenhuma |
| "o preço só alguns veem" | grupo de quem vê, no módulo e nos campos dos cadastros |
| "puxa a placa do caminhão", "só os combustíveis dele" | dado copiado do cadastro e lista que depende de outro campo |
| "pedido em amarelo, entregue em verde" | cor da opção |

## Peças

| Arquivo | O que faz |
|---|---|
| `construtor/escritaDoStudio.js` | o que se ensina à IA e o que se acerta do que ela escreve |
| `construtor/studioEmPalavras.js` | o cartão: cada parte da definição em palavras |
| `construtor/contaEmPalavras.js` | a conta escrita como se lê |
| `construtor/construtorStudio.js` | junta as duas coisas ao catálogo do MAIKE (antes tinha tudo) |

## Erros achados e corrigidos

1. Mandar só os totais da lista apagava as colunas, a ordem e os filtros que já existiam.
2. A aprovação não saía: a mudança era recusada com "deve ser um objeto".
3. O texto fixo de uma ligação aparecia como `[object Object]`, e a condição dela e a ligação desligada não apareciam.
4. O arredondamento de uma conta e o filtro de uma soma não apareciam no cartão.
5. Uma conta dentro da outra saía sem parênteses, e não dava para saber o que o "se" alcançava.
6. "Sem aprovação" aparecia como "com aprovação" quando a definição trazia a aprovação vazia.
7. A conversa dizia que o campo criado num cadastro não é preenchido por ela; desde a D-PROD-781, é.
8. No aplicativo, o cartão não dizia que módulo um item com outro nome abria, nem o destino do atalho, nem a tela inicial.

## Limites conhecidos

- Quem entra em cada grupo é escolhido na tela, não na conversa.
- Desenhar no mapa, documento em campo, código de barras: o Studio ainda não tem; a conversa diz isso e oferece o que serve.
- A resposta da IA de verdade não foi exercitada nos testes.

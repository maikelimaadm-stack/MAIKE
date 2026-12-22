# MAK IA cria módulos do MAK Studio pela conversa (D-PROD-762)

**Branch:** `claude/mak-ia-studio` · sem migração, sem chave mudada, sem chamada paga (as duas IAs dos testes são simuladas).

## O que falhou em 22/12

| O que a IA tentou | O que o sistema respondeu | Causa |
|---|---|---|
| `GET /studio/definicoes?empresa_id=…` | 400, "requisição inválida" | a rota não aceitava parâmetro nenhum, e a conversa sempre manda a fazenda |
| `GET /studio/definicoes?limite=50` | 400, "requisição inválida" | parâmetro que não existe, sem dizer qual |
| `POST /studio/definicoes` sem tipo nem nome | 400, "envie o documento, ou o tipo e o nome" | o construtor do módulo não estava ligado; a IA escreveu o corpo à mão |

## O caminho agora

1. "Me crie um controle de…" leva à IA as duas ferramentas de criar e a instrução do Studio.
2. `vocabulario_construcao` (cerca de 8 mil letras): alterações aceitas, como escrever, um exemplo, tipos de campo, cadastros que a pessoa vê, o que já existe e o que não dá. Com `id`, também o módulo como está.
3. `propor_construcao`: acerta os deslizes de formato que não deixam dúvida (opção como texto, número no lugar de texto, dados fora da caixa), aplica, confere e monta o cartão com um campo por linha.
4. Confirmar grava o rascunho pela rota da tela. Ajuste antes disso troca o cartão; mudança depois mostra o antes e o depois.
5. "Libera para teste" é outro cartão. Para todos, só na tela.

## A mesma falha em outras consultas

A chave do Studio também abre relatórios, automações por regra e importador. As consultas deles que dependem da fazenda aceitam `empresa_id`. As de vocabulário, fontes, indicadores e preferências não aceitam parâmetro, mas a conversa não as usa. Se um dia usar, `consultar_sistema` já não manda a fazenda a quem não aceita.

## Limites conhecidos

- O módulo criado não aparece no Mapa Geral; a IA oferece a área ou pasto e a posição GPS.
- Efeito em estoque, financeiro e manutenção continua simulado, e o cartão diz isso.
- Módulo muito grande não cabe num cartão assinado (24 mil letras) e é recusado com o pedido de dividir: cria-se com parte dos campos e acrescenta-se o resto.
- A resposta da IA de verdade não foi exercitada nos testes; o que se prova é o que o sistema entrega a ela e o que faz com o que ela manda.

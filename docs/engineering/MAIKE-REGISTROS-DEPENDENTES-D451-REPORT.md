REGISTROS DEPENDENTES · branch claude/bold-hypatia-xvovry · D-PROD-451

# Os registros que dependem de outro no modelo dos lançamentos de lote (D-PROD-451)

## Pedido

O proprietário: "a gente resolveu o modelo e o estilo dos campos dos lançamentos dos lotes; vamos ter que fazer em tarefas etc. e nos outros também — todos os registros que dependerem de outro precisam organizar".

## O que foi conferido

Capturas a 390 px de cada registro aberto a partir de outro, ao lado da Pesagem (o modelo):

| Registro | Antes |
|---|---|
| Tarefa | campos soltos e caixas com título em maiúsculas |
| Abastecimento do cocho (2 passos) | campos soltos; o − e o + do contador viravam "−.." |
| Leitura do cocho | campos soltos |
| Transferência do depósito | campos soltos |
| Bebedouro | campos soltos |
| Medição de forragem | campos soltos, títulos de seção em letra miúda |
| Identificador | campos soltos |
| Editar informação do grupo | títulos em negrito soltos |

Os lançamentos de lote (Pesagem, Mover, Morte, Abate, Nascimento, Mudança de categoria) já estavam no modelo.

## O que foi feito

- Duas peças comuns em `LancLotePadrao`:
  - `Cartao`: o cartão branco com título cinza e ação opcional;
  - `Nota`: texto de apoio cinza ou alerta amarelo.
- Os oito registros agrupam os campos em cartões com título, como a Pesagem. A tarefa, por exemplo, ficou em Tarefa, Local, Responsáveis e prazo, e Fotos.
- Dentro do cartão, as escolhas de uma opção usam o título do cartão e o verde cheio.
- O contador de dias do cocho ganhou botões com largura própria.
- **Ajuste pedido na revisão:** o setor e o pasto da tarefa agora se escolhem como no "Entrando em" do Mover.
  - É um campo só, que abre a folha com a pesquisa, o setor em botões e os pastos do setor.
  - A peça (`EscolhaPasto`) passou a ser uma só para o Mover e a tarefa.
  - A tarefa aberta num pasto mostra o setor e o pasto com o cadeado.

## O que NÃO foi feito, e por quê

- Regras, campos, validações e o que é gravado não mudaram. É só o desenho.
- Os históricos (só leitura) ficaram como estão.
- As telas cheias fora do Mapa Geral (movimento de estoque, lançamento financeiro, abastecimento de bens) seguem o desenho de cadastro. Ficam para uma próxima etapa, se o proprietário quiser.

## Testes

- `tests/smoke/registrosDependentesD451.test.jsx` (R1 a R5).
- `tests/smoke/transferenciaDepositoEstiloManejo.test.jsx` (TM-4): o resumo continua logo depois da grade, agora dentro do cartão.
- Testes da tarefa, do cocho, do bebedouro, da forragem e do identificador rodados sem mudança.

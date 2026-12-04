# Pesagem no padrão visual do Mover (D-PROD-433)

## Pedido

O proprietário aprovou os modelos dos lançamentos de lote no padrão do Mover lotes (D-PROD-432) e pediu para começar pela Pesagem.

## O que mudou

- `src/components/lotes/FormularioPesagem.jsx` foi reescrito com as classes `mk-mv__*` do Mover:
  - card com a data e a chave "Mesmo peso para todos?";
  - card "Categorias", uma linha por categoria com cabeças, peso atual e a caixa do novo peso;
  - categoria com lotes de pesos diferentes abre uma linha por lote;
  - resumo "Ganho médio";
  - card de Observações.
- O envio continua nos três formatos que o servidor já aceita (`por_categoria`, `por_lote`, `todos`).
- Saíram o seletor de modo, o "+ adicionar", o "remover" e os subícones.

## Testes

- `tests/smoke/pesagemVisualD433.test.jsx`, casos PS1 a PS4.
- `tests/smoke/subiconeLote.test.jsx` perdeu o caso da Pesagem por lote, porque a Pesagem não tem mais subícone.

## Próximos

Morte, Abate, Nascimento e Mudança de categoria, cada um na sua PR.

## Ajuste de fidelidade (TESTE 82)

- Data na linha inteira e "Mesmo peso para todos?" embaixo, com a chave à direita.
- Texto "N cab · atual X kg" em cinza.
- Observações em campo de uma linha.
- Ganho médio com vírgula.

## Ajuste: uma linha por categoria

No app aparecia o nome do lote (que é o nome do pasto) e a categoria de novo quando os lotes de uma categoria tinham pesos diferentes. Agora a Pesagem tem sempre uma linha por categoria, com a média ponderada como "atual". O envio é sempre `por_categoria` (ou `todos`).

## Os outros lançamentos (D-PROD-434)

Morte, Abate, Nascimento e Mudança de categoria seguem o mesmo padrão, com as peças de `LancLotePadrao.jsx`. Os detalhes estão na D-PROD-434.

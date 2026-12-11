MAIKE-ENTRADA-TOTAL (D-PROD-551) · `claude/cfg-estoque-entrada-total` · PR (a abrir)

# Relatório — anexo que falha não duplica a entrada de animais; o total da entrada de estoque mostra o que é gravado

**Data:** 2026-12-11 · **Decisão:** D-PROD-551 · **Base:** `main` `825bfa4` · **Tipo:** configuração (lógica/dados), sem migration

## 1. Entrada de animais: anexo falhou depois de criar a entrada

**Bug confirmado.** `src/pages/CadastroLotes.jsx` (onSuccess do `createMutation`): o envio dos anexos pendentes
(`persistirAnexosPendentes`) rodava dentro do onSuccess; um erro ali cai no onError da mutação ("Não foi possível
salvar a entrada de animais"), o formulário seguia como NOVO e o próximo salvar criava outra entrada (cabeças em dobro).

**Correção:** a partir do onSuccess a entrada já existe no servidor. O envio do anexo e a releitura do rebanho ficam em
`try/catch`; os anexos pendentes saem; o formulário passa a mostrar a entrada criada (o fluxo de sucesso de sempre) e,
se o anexo falhou, o aviso é "Entrada salva, mas o anexo não foi enviado. Envie de novo pelo Anexos da entrada." Sem
`id` na resposta, nenhum anexo é enviado. Salvar de novo vai pela edição, nunca por outra criação.

**Outros cadastros:** o padrão (criar + anexar no onSuccess) só existe aqui — `ENTIDADES_COM_ANEXO` em
`src/services/anexoService.js` é só `Lote` e `persistirAnexosPendentes` só é chamado por `CadastroLotes.jsx`.

## 2. Estoque → Entrada: total digitado × total gravado

**Bug confirmado.** Ao digitar o total, `comValor` recalcula o unitário (total ÷ quantidade, 4 casas) e só o unitário
vai ao servidor (`montarCorpoEntrada`). O servidor (`backend/src/modules/estoqueEntradas/entradaEstoqueRegras.js`)
**não aceita valor total**: recebe `custo_unitario` com até 4 casas (`PADRAO_DECIMAL`) e grava
`valor_total = quantidade × custo_unitario` (`efeitoDoItem`). A coluna é `Decimal(14, 4)` (`EntradaEstoqueItem.custo_unitario`,
`custo_kg` e a camada do estoque). Com 4 casas não existe unitário que dê o total exato em centavos para toda quantidade
(25.000 kg: cada 0,0001 no unitário vale R$ 2,50; R$ 1.234,56 vira R$ 1.235,00).

**Parada:** gravar exatamente o total digitado exige mudar o banco (mais casas no custo unitário da entrada e da camada,
com migration) ou mudar o desenho do custo do estoque (aceitar um `valor_total` que não é quantidade × custo, o que
afeta a camada, o custo médio e o recálculo). Nenhum dos dois foi feito; fica para decisão do proprietário.

**O que foi feito sem mudar o banco** (`src/lib/estoqueEntradasRegras.js`, `src/components/estoque/TelaNovoMovimentoEstoque.jsx`):

- `totalGravadoDaLinha(linha)`: o total que o servidor grava (quantidade × unitário, 4 casas, a mesma conta dele).
- `avisoDoTotalDaLinha(linha)`: quando o digitado não bate nos centavos com o gravado, a linha diz
  "Será gravado R$ 1.235,00: o valor unitário é gravado com 4 casas." (mesmo texto de status da equivalência de unidade).
- O "Valor total da entrada" e o total do rodapé da tabela passam a somar o total **gravado** de cada linha.
- Validação: unitário que arredonda para 0,0000 com total digitado > 0 não diz mais "Valor zero só com Sem custo";
  diz "O total dá menos de R$ 0,0001 por unidade (o valor unitário é gravado com 4 casas): confira o total ou lance
  noutra unidade." Unitário zero sem total continua com a mensagem antiga.
- O unitário mandado segue o mais próximo de total ÷ quantidade em 4 casas (HALF_UP), o melhor possível nessa escala.

## Testes

- `tests/smoke/cadastroLotesAnexoD551.test.jsx` (novo, 3/3): anexo falha → aviso, formulário na entrada criada, 2º salvar
  sem 2ª criação; anexo ok → sucesso de sempre; criação recusada → erro e formulário novo. O 1º caso falha sem a correção.
- `tests/smoke/estoqueEntradaTotalD551.test.js` (novo, 6/6): 25.000 kg / R$ 1.234,56 → unitário 0,0494, gravado R$ 1.235,00
  e aviso; total que bate nos centavos sem aviso; "Sem custo"; unitário 0,0000 com total > 0; "Valor zero" mantido.
- Existentes que tocam esses arquivos: `estoqueNovoMovimento` 75/75, `estoqueControleLote`, `cadastroLotesEntrada`,
  `entradaAnimaisEtapa2`, `r1CorrecaoEntradaLote`, `lotesBase1Rollout`, `assistenteFiltroCadastroLotes`,
  `detalhesLoteSemPosicao`, `manejoServices`, `anexosDialog` e outros — 16 arquivos, 247/247.
- `npx eslint` nos 5 arquivos: sem erro. `npm run typecheck` (gate:types): passou. `gate:sem-referencias-externas`: passou.
- Backend não foi alterado.

## Pontos em aberto

- Gravar o total digitado exato: precisa de decisão (mais casas no custo, com migration, ou o total aceito no servidor).
- O aviso do total gravado não tem teste de tela próprio (a regra e o texto têm teste puro; a soma da tela é coberta pelo
  teste existente do total da entrada).

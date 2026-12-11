# MAIKE-ATIVIDADES-VISUAL — o lançamento de atividades no desenho aprovado (D-PROD-533)

**Data:** 2026-12-11 · **Decisão:** D-PROD-533 · **Base:** PR de configuração (D-PROD-531) · **Build novo do app:** não precisa

## Pedido

O proprietário aprovou o desenho do lançamento de atividades (versões v7 a v16 do protótipo) e pediu que o visual fosse feito com as peças e o jeito de gravar que o sistema já tem. O protótipo serve só para o fluxo e o comportamento. Cores, letras, cartões, botões, campos, fichas, folhas, rodapés e a gravação são as do sistema.

## O fluxo, parte por parte

| # | O que | Onde |
|---|---|---|
| 1 | Pílula "Atividades" nos Detalhes da Área, com o número das etapas pendentes (vermelho quando há atrasada) | `src/components/mapa/DetalhesArea.jsx`, `detalhes-lote/blocos.jsx` (selo da pílula), `detalhes-area/AtividadesDaArea.jsx` (`usePendentesDoPasto`), `src/pages/MapaGeral.jsx` (permissão) |
| 2 | Atividades do pasto: Do planejamento (frase vermelha se atrasada; Iniciar/Continuar), Nova atividade (tipos ativos em ordem alfabética, com a frase), Histórico › Lançadas | `src/components/lancar-atividade/AtividadesNoPasto.jsx`, sobre `AcoesDoLote` (opções novas `manterOrdem`, `fraseAlerta`, `testId`) |
| 3 | Lançadas: filtro Todas / Planejado / Sem planejamento, por mês com o total de ha; a linha abre Voltar / Excluir / Editar | `ListaDeLancadas.jsx`, `TelaDaLancada` em `AtividadesNoPasto.jsx` |
| 4 | Lançar atividade em tela cheia: cartão fixo do serviço, Data (calendário do sistema), Área (opcional) "de 🔒" com "Usar o que falta", "Terminou a etapa" (só planejada), Produtos, Máquinas, Mão de obra, Observações; sem resumo no rodapé | `TelaLancarAtividade.jsx`; `LancLoteDialogo` com a opção nova `telaCheia` (`src/components/lotes/LancamentoLoteUi.jsx`) |
| 5 | Itens em linhas curtas numeradas com "+ Adicionar …" tracejado; cada um abre a sua tela cheia; a escolha é um campo com lista e pesquisa; "Tirar do lançamento" dentro da tela | `TelaLancarAtividade.jsx` (linhas), `TelasDosItens.jsx` (telas), `CampoEscolha.jsx` (campo) |
| 6 | Produto: depósito só com registro do produto (travado sem produto; o único ou o de maior saldo já vem), unidade de estoque + conversões (travada sem conversão), dose × ha, "= X no estoque", barra do saldo | `TelaProduto` em `TelasDosItens.jsx`; regras em `regrasDaTela.js`; leitura do saldo em `useEstoqueDaAtividade.js` |
| 7 | Lote: automático pelo vencimento (caixa cinza, uma linha por lote, vencido com o nome em vermelho, sem aviso nem confirmação); escolher lote com "Usando X de Y" e a soma, que vai em `lotes` ao servidor | `LoteDoProduto` em `TelasDosItens.jsx` |
| 8 | "Adicionar e incluir outro …" (só ao adicionar) com a nota verde "X adicionado · N no lançamento" | `FimDoItem` e `AvisoAdicionado` em `TelasDosItens.jsx`; `gravarItem(true)` em `TelaLancarAtividade.jsx` |
| 9 | Máquina: campo de lista; Implemento com pesquisa ("Só a máquina" + implementos); horímetro inicial e final; uso em horas | `TelaMaquina` em `TelasDosItens.jsx` |
| Menu | Atividades: Lançadas de todos os pastos (mesmo filtro, pasto na linha) e "+ Nova" (pasto primeiro, depois os mesmos quadros) | `src/pages/LancarAtividade.jsx`; `pages.config.js`, `menuConfig.js`, `config/mapa-manejo-scope.json`, `vercel.json` |

## Celular e computador

- **iPhone:** a lista de cada campo (produto, depósito, unidade, máquina, implemento, pessoa) é a do sistema (`useListaDoSistema`, D-PROD-485), com pesquisa e o detalhe embaixo do nome. A Data abre o calendário do aparelho (`CardData`). O título e o ‹ das telas empilhadas vão para a barra do sistema pelo cabeçalho do `LancLoteDialogo`.
- **Android e site:** a mesma lista na folha da página (`MobileSheet`), com a pesquisa quando há mais de 7 opções.
- **Computador (a partir de 1024 px):** o lançamento abre na janela larga, sem o painel lateral (`telaCheia`).
- **Medidas e cores:** os tokens `--ds-*` e as classes do sistema (`mk-mv__*`, `mk-al__*`, `mk-dp-*`, `mk-ll__*`). O CSS novo (`src/styles/lancar-atividade.css`) só arruma essas peças.

## Gravação

A gravação é a mesma mutação da tela Atividades (`useLancarAtividadeDados.salvar` e `excluir`), pela porta do PR de configuração. Na unidade convertida, a linha de produto vai com `unidade_lancamento` + `quantidade_lancamento` + a conta em estoque, como nos outros lançamentos (D-PROD-531). Na edição, as listas só vão quando mudam (ou quando muda a data). Com "Escolher lote", a linha leva `lotes: [{ estoque_lote_nota_id, quantidade }]` na unidade de estoque; no automático, nada (o servidor tira pelo vencimento). A Área vazia vai `quantidade: null`.

## Diferenças do desenho

1. **Escolher lote: resolvido (rodada 2).** O servidor e a porta passaram a aceitar `lotes` (D-PROD-531) e `ESCOLHA_DE_LOTE` virou `true`. Ao editar um lançamento, a linha abre no automático (a tela não lê os lotes gravados).
2. **Área opcional: resolvido (rodada 2).** O servidor aceita `quantidade` nula (D-PROD-531). O campo diz "Opcional" (sem o *), com "de 🔒" e "Usar o que falta" como no desenho. Vazia vai `null`; digitada, tem de ser maior que zero. Sem a área, a dose × ha não faz a conta e a quantidade do produto é digitada.
3. **Implemento sem tipo:** a lista de implementos não traz o tipo, só o nome e o código de frota.
4. **Saldo e lotes:** vêm das consultas do Estoque (`/estoque/saldo` e `/estoque/lotes-disponiveis`), que exigem a permissão do Estoque. Sem ela, os depósitos aparecem (pela regra do registro) sem saldo, e o lote diz que sai pelo vencimento. O servidor confere ao gravar.

## Fica para depois (anotado)

- **Tela cheia nos lançamentos pecuários:** o desenho pede tela cheia para o lançamento; valeria para todos os lançamentos de lote. Não muda aqui.
- **Tela Planejamento:** o "Lançar etapa" da tela Planejamento (`ProcessosArea`, `DialogoLancarEtapa`) continua no formulário antigo. Trocar pelo `TelaLancarAtividade` é um passo pequeno.

## Testes

- `tests/smoke/lancarAtividadeVisualD533.test.jsx` (17):
  - fluxo pasto → pílula → quadros → lançar (sem planejamento e da etapa);
  - unidade convertida (`= 750 kg no estoque` e o envio);
  - depósito só com o produto;
  - lote automático com o vencido em vermelho e sem confirmação;
  - escolher lote com a soma (na tela do lote e no lançamento: os `lotes` vão ao servidor; a soma que não fecha não deixa adicionar);
  - Área opcional ("Opcional", sem *, vazia vai `null`, zero é marcado);
  - "Adicionar e incluir outro";
  - Lançadas com filtro, Excluir e Editar;
  - tela do menu com "+ Nova".
- `tests/smoke/lancarAtividadeRegrasD533.test.js` (19): as regras puras (frase da etapa, depósitos, saldo, unidade, lotes, lançadas por mês).
- `scope.test.jsx` e `vercelSpaRoutes.test.js` contam a página nova (35).

## Não muda

Servidor, schema, migrações e a porta (do PR de configuração); as telas dos lançamentos pecuários.

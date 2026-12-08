# MAIKE-COCHO-ESCOLHER-NO-MAPA — o cocho escolhe os pastos e o depósito no próprio mapa; o texto embaixo do nome do pasto sai das abas Pontos e Tarefas (D-PROD-469)

**Data:** 2026-12-08 · **Decisão:** [D-PROD-469](./DECISIONS.md) · **Migration:** nenhuma · **Servidor:** não muda

## Pedido

O proprietário, no cadastro de cocho pelo Mapa Geral (aba Pontos):

1. ao tocar em "Selecionar no mapa" (pastos do cocho e depósito), o formulário some e aparece outra tela, que mostrava
   "Mapa indisponível". O certo é ficar na mesma tela, com a janela aberta, e escolher no mapa. Para o depósito, o mapa
   deve mostrar só os depósitos;
2. nas abas Pontos e Tarefas, tirar a soma de UA que aparece embaixo do nome do pasto ("10,0 UA (1,08/ha)") e também o
   "Descanso 7d": isso deve aparecer só na aba Lotes, com o filtro.

## Causa

- O formulário do ponto (`FormularioPonto`) trocava o próprio conteúdo por uma tela cheia com outro mapa
  (`SelecaoAreasMapa` ou `SelecaoDepositoMapa`). Dentro do editor do Mapa Geral isso cobria o mapa em que a pessoa já
  estava, e o segundo mapa é outro carregamento, que pode falhar.
- A aba Pontos ligava a lotação e os dias de descanso no rótulo da área (`lotacaoNoRotulo`, D-PROD-218); e, com a cor
  "UA por Hectare" ou "Situação do Pasto", o texto aparecia em qualquer aba.

## Correção

**Escolher no próprio mapa**

- `FormularioPonto` ganha a prop `escolhaNoMapa`. Com ela, "Selecionar no mapa" pede a escolha a quem está por trás
  (o editor do mapa) em vez de abrir a tela de seleção, e o botão vira "Concluir escolha". O toque que vem do mapa:
  - num pasto: marca ou desmarca (o setor segue o primeiro pasto marcado);
  - num depósito: grava o depósito de origem e termina a escolha. Depósito fora da lista de ativos não entra.
- `EditorNoMapa` guarda a escolha, entrega o toque ao formulário (o toque não fica guardado) e avisa o Mapa Geral
  (`onEscolhaNoMapa`). A janela dos dados continua aberta, com uma faixa azul ("Toque nos pastos no mapa · N pastos
  marcados · Concluir" ou "Toque no depósito no mapa · Cancelar"). No celular (menos de 900px) a janela encolhe para
  essa faixa, embaixo, e o formulário continua montado. O voltar do aparelho só termina a escolha.
- No celular a janela dos dados põe um véu transparente por cima do mapa (`ds-mapa.css`, D-PROD-462). Durante a
  escolha o véu sai: `EditorNoMapa` liga a classe `ds-painel-escolhendo` no `<html>` (`usePainelDoMapa`) e a regra do
  véu passa a valer só sem ela. Sem isso o toque não chegava ao mapa no celular (visto na tela de ensaio).
- `MapaGeral`: escolhendo pastos, os já marcados ficam azuis, com "✓ Marcado" embaixo do nome; escolhendo depósito, o mapa mostra só os depósitos
  ativos da fazenda (sem lotes, tarefas, cochos e pontos de referência) e o toque neles vai para o editor. Ao
  terminar, o mapa volta ao que era.

**Texto embaixo do nome do pasto**

- `src/lib/mapaFoco.js`: `lotacaoNoRotulo` dá lugar a `textoNoRotulo`, ligado só na aba Lotes.
- `MapaGeral.getLabelExtraText`: o texto (soma de UA, dias de descanso ou de ocupação) só sai na aba Lotes, com a cor
  "UA por Hectare" ou "Situação do Pasto" escolhida no filtro. Em Pontos e em Tarefas o pasto mostra só o nome.
- A aba Pontos deixa de ler as movimentações (eram só para o "Descanso Nd"); a cor "Situação do Pasto" continua lendo.

## O que não muda

- O Cadastro do Mapa, o lote de pontos e o desenho antigo não têm o Mapa Geral atrás: continuam com a tela de seleção
  de sempre (sem a prop `escolhaNoMapa`).
- O que é gravado no cocho, no bebedouro e no depósito é o mesmo; nenhuma regra de salvar mudou.
- A cor dos pastos e os filtros do mapa voltam ao que eram quando a escolha termina.
- A cor dos pastos de cada filtro não muda em nenhuma aba; só o texto embaixo do nome.
- Igual no app e no site (R14): a diferença entre celular e computador é só de largura de tela.

## Limite da verificação

Conferido por testes automáticos e na tela de ensaio do repositório (`tests/e2e/harness`, cena `geral`: o Mapa Geral
de verdade com dados de mentira), em 1440×900 e em 390×844 com toque:

- pastos: a janela continua (no celular vira a faixa embaixo), o toque no pasto marca ("1 pasto marcado", pasto azul
  com "✓ Marcado") e Concluir volta ao formulário;
- depósito: o mapa mostra só o depósito, o toque nele grava ("Depósito … escolhido") e a escolha termina. Para este
  passo a lista de depósitos do formulário foi ligada à mesma lista do mapa só durante a conferência (a tela de ensaio
  não entrega essa lista ao formulário); a mudança não ficou no repositório.

Limites:

- com a fazenda de verdade (login e dados) não foi aberto nesta sessão: **falta a confirmação do proprietário na
  tela**, no computador e no celular;
- na tela de ensaio os pastos não têm setor, então a lista "Pastos do cocho" do formulário fica vazia depois de
  marcar (ela mostra os pastos do setor escolhido). Com setor, o teste EF-1 cobre a lista;
- no modo depósito o mapa não se move sozinho: se o depósito estiver fora da parte que aparece (ou atrás da janela,
  no computador), é preciso arrastar o mapa;
- o "Mapa indisponível" da tela de seleção antiga (que continua no Cadastro do Mapa) não foi investigado aqui.

## Verificação

- `tests/smoke/escolherNoMapaFormularioD469.test.jsx` (3 casos): o botão pede a escolha sem trocar de tela; o toque
  marca e desmarca pastos; o depósito grava e termina; sem o mapa atrás abre a tela de sempre.
- `tests/smoke/escolherNoMapaEditorD469.test.jsx` (4 casos): a janela continua aberta, o Mapa Geral é avisado, o toque
  certo vai para o formulário, o toque fora de hora continua sendo jogado fora e o véu do celular sai durante a
  escolha.
- `tests/smoke/mapaFocoBarraV12.test.jsx`: BARRA-3 e BARRA-4 refeitas (só o nome do pasto em Pontos e Tarefas) e BARRA-12 nova
  (só os depósitos no mapa; pastos marcados em azul com "✓ Marcado"; tudo volta ao terminar).
- `npm run verify:all`.

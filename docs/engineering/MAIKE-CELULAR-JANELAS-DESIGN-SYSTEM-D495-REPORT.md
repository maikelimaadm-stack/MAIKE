# MAIKE-CELULAR-JANELAS-DESIGN-SYSTEM — o que abre ao tocar segue um modelo só (D-PROD-495)

**Data:** 2026-12-09 · **Decisão:** [D-PROD-495](./DECISIONS.md) · **Migration:** nenhuma · **Servidor:** não muda ·
**Build novo do app:** não precisa (chega pela atualização automática em qualquer build a partir do 1.0 (16))

## Pedido

O proprietário, na padronização completa do celular:

- "as aberturas que abre de POPs […] quando eu clico no meu usuário, abre o POP de configuração, etc, ou quando eu
  clico em filtro, etc. Essas coisas tem que ser tudo padrão […] eu tenho um modelo visual aí que é do Design System,
  não sei porque ele não tá seguindo";
- "Eu não quero aquele modelinho claro […] meio que transparente que dá pra ver do outro lado".

É a entrega 2 do plano que ele aprovou. Ordem: 1) listas inteiras, "Novo" e chaves (D-PROD-494, publicada); 2) filtros
e janelas (esta); 3) botões; 4) tabela no modelo do iPhone; 5) cor cheia com os efeitos, na parte nativa. Os merges
são feitos um a um e o build do app sai uma vez só, no fim.

## O que foi encontrado

**Três desenhos para o mesmo menu:**

| O que se toca | No app do iPhone | No site e no Android |
|---|---|---|
| O usuário | menu do sistema: janela pequena, clara e translúcida, presa ao botão | menu da página, preso ao botão |
| O "⋯" da tela | menu do sistema | janela solta da página, com outro desenho |
| O nome da empresa | menu do sistema | folha a meia altura |
| O "…" do registro e "Ações em Lote" do mapa | a folhinha de ações do aparelho | menu preso ao botão |

O menu do sistema é desenhado pelo aparelho: não tem como seguir o Design System. Era o "POP" que o proprietário via
ao tocar no usuário.

**Filtros:**

- as folhas de filtro das listas abriam a meia altura, com o "Limpar este filtro" num botão no fim da folha;
- o ✕ de um filtro aberto pela faixa caía no menu "Filtros", e não de volta na lista;
- o filtro por campo e o filtro da coluna abriam a meia altura; o da coluna não tinha "Limpar";
- Filtro e Visualização do Mapa Geral, no celular, eram a gaveta lateral do computador, vinda do lado, com
  janelinhas presas aos campos.

**Outras janelas:** as ações da linha (⚡) abriam a meia altura, com linhas de outro desenho e letra de 12px; os
anexos, a meia altura.

## O que esta missão entrega

1. **Uma folha de menu só** (`src/components/common/FolhaDeMenu.jsx`), igual no app do iPhone, no Android e no site
   no celular:
   - folha de baixo de cor cheia: o fundo do app (`--ds-bg`), sem vidro e sem transparência;
   - as linhas em grupos (cartões `--ds-superficie`), com 52px de altura e letra de 16px;
   - à esquerda, o ícone; à direita, o ✓ no escolhido, o valor ou a setinha;
   - o título do grupo em cima, pequeno; a ação que apaga ou sai, em vermelho;
   - menu que cabe em meia folha abre a meia altura; o que não cabe abre inteiro.
2. **Quem usa a folha de menu:** a conta, o "⋯" da tela, o "…" do registro e as "Ações em Lote" do mapa. As ações da
   linha (⚡) entram no mesmo desenho pela folha de estilos.
3. **A conta** (tocar no usuário) abre a folha "Conta":
   - quem está na conta: a letra, o nome, o papel e a empresa;
   - "Trocar empresa" (com a atual à direita), "Configurações Gerais" (administrador) e "Sincronização" (com o que
     aguarda envio);
   - o tema: Sistema, Claro e Escuro, com ✓ no escolhido;
   - o "Sair", num grupo só dele, e a versão do app no rodapé;
   - no tablet e no computador, o menu de sempre.
4. **No app do iPhone a barra do sistema não desenha mais menu.** Ela mostra os botões (a conta e o "⋯") e o título
   que se toca; o toque volta para a página, que abre a mesma folha. O build instalado já sabe fazer isso (botão comum
   e título que se toca existem desde a D-PROD-482), então não precisa de build novo.
5. **Trocar empresa é uma lista de opções como as outras:** no app do iPhone, a lista do sistema; no resto dos
   celulares, a folha da página, inteira; ✓ na atual. Abre pelo título do cabeçalho e pela folha da conta.
6. **A folhinha de ações do aparelho sai do produto.** `src/lib/nativo/useEscolhaNativaIos.js` foi apagado e
   `escolhaNativaIos.js` fica só com `ehIos()`.
7. **Filtros das listas** (`FiltrosRapidos`):
   - toda folha de filtro abre inteira;
   - o "Limpar" fica no topo, à esquerda, e o ✓ à direita;
   - aberta pela faixa, fecha de volta na lista; aberta pelo menu "Filtros", volta a ele;
   - o "Limpar" do menu "Filtros" limpa todos.
8. **Regra do "Limpar":** no cabeçalho de uma folha ele só aparece quando há o que limpar; sem nada para limpar fica
   o ✕, como em toda folha. A folha ganhou o lugar para isso (`headerStart`, em `MobileSheet`).
9. **O filtro por campo e o filtro da coluna** abrem inteiros; o da coluna ganha o "Limpar".
10. **Filtro e Visualização do Mapa Geral no celular** viram a folha inteira no modelo do Design System:
    - grupos em cartões, linhas de 52px e letra de 16px;
    - a caixa de marcar à direita onde se marca vários; o ✓ na escolha única;
    - o "Limpar" no topo quando há filtro e o ✓ para concluir;
    - cada campo do filtro (Setor, Categoria…) abre a lista inteira: no app do iPhone, a lista do sistema (marca
      vários; "Todos" limpa); no resto dos celulares, a folha da página, com pesquisa quando passa de 8 opções.
11. **Os anexos** abrem inteiros.

## O que não muda

- O computador e o tablet: o menu preso ao botão, o painel lateral do mapa e as janelas presas aos campos.
- O que cada filtro filtra e o que cada ação faz.
- A consulta dos lançamentos sobre o mapa: continua a meia altura, de propósito (o mapa fica à vista atrás dela).
- O botão flutuante (D-PROD-464).
- O servidor e o banco.

## Regras do repositório

- **R14 (paridade):** a mesma folha e os mesmos filtros no app do iPhone, no Android e no site no celular. Nenhum
  arquivo novo pergunta pela plataforma; `config/paridade-app-site.json` diminui (sai o arquivo apagado).
- **Design System (D-PROD-462):** cores só por token; as regras novas moram em `ds-navegacao.css` e `ds-mapa.css`,
  com os cinco ids. Menus e folhas são sólidos: a regra já existia e agora vale também no app do iPhone.
- **R13:** sem nomes de outros aplicativos.

## Como foi conferido

- **Testes de tela:**
  - `tests/smoke/janelasDoCelularD495.test.jsx`, 29 casos: a folha de menu, o "⋯", o "Limpar" no lugar do ✕, os
    filtros das listas, o filtro da coluna, o filtro do Mapa Geral (celular, computador e a lista do sistema no
    iPhone), as ações da linha, o "…" do registro e as travas de código e de estilo;
  - `tests/smoke/contaDoCelularD495.test.jsx`, 5 casos, com a tela inteira montada: a folha "Conta", a troca de
    empresa pela conta e pelo título, o tema, e o computador com o menu de sempre;
  - travas que só deixam diminuir: nenhuma tela usa o menu do sistema nem a folhinha de ações; a meia altura só fica
    na consulta do mapa.
- **Na tela (navegador em largura de celular, 393×852, com a pilha local), no claro e no escuro:**
  - a conta: folha inteira, fundo da cor do app, sete linhas de 52px, sem desfoque; "Trocar empresa" abre a lista
    inteira; escolher "Escuro" troca o tema e fecha;
  - o "⋯" de uma lista: "Ver como" com ✓ e as ações embaixo;
  - filtros de uma lista: folha inteira; sem filtro, o ✕; com filtro, o "Limpar"; o ✓ aplica e volta para a lista;
  - Mapa Geral: Filtro (camadas com a caixa à direita, campo abrindo a lista inteira, "Limpar" aparecendo e limpando)
    e Visualização (✓ na escolha única);
  - "Ações em Lote" do mapa, "Mais opções" do cadastro no mapa, ações da linha (linhas de 16px), anexos e o "…" do
    registro.
- **Sem erro de página** em nenhuma das telas abertas.

**O que só o iPhone mostra** (o motor de página daqui não é o do aparelho): o toque no botão da barra do sistema
abrindo a folha da página, e a lista do sistema na troca de empresa e nos campos do filtro do mapa. O proprietário
confere no aparelho depois da atualização automática.

## Fica para depois

- O pacote da folhinha de ações continua instalado no projeto do app: sai junto com o build único do fim (entrega 5).
- A regra antiga de menu translúcido em `maike-mobile-shell.css` (até 767px) é revista na entrega 5, com a cor cheia.
- A biblioteca ainda sabe registrar menu para a barra do sistema (`useMenuDoTopo`), sem uso por nenhuma tela; sai
  com a parte nativa na entrega 5.

## Arquivos

- `src/components/common/FolhaDeMenu.jsx` (novo); `MobileSheet.jsx` (`headerStart`)
- `src/Layout.jsx`; `src/components/navigation/MenuDaTelaNoTopo.jsx`
- `src/components/cadastro/base1/FiltrosRapidos.jsx`, `FiltroPorCampo.jsx`, `CadastroColunaFiltro.jsx`,
  `B1AcoesDaLinha.jsx`
- `src/components/lotes/LegacyRecordToolbar.jsx`; `src/components/common/RegistroAnexosDialog.jsx`
- `src/components/mapa/MapaFiltrosPainel.jsx`, `MapaFiltrosAvancados.jsx`, `MapaFiltroSelecao.jsx`,
  `SelecaoAreasMapa.jsx`
- `src/lib/nativo/escolhaNativaIos.js`; `src/lib/nativo/useEscolhaNativaIos.js` (apagado);
  `config/paridade-app-site.json`
- `src/styles/ds-navegacao.css`, `ds-mapa.css`, `maike-mobile-shell.css`
- `tests/smoke/janelasDoCelularD495.test.jsx` e `contaDoCelularD495.test.jsx` (novos); `listaModeloIphoneD491`,
  `topoNativoIosD482`, `listasInteirasD494`, `listaDoSistemaD485`, `escolhaNativaIosSelects`, `nativoWrappers` e
  `fixtures/cabecalhoDoCelular.jsx` (ajustados)

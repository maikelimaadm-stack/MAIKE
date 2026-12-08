# MAIKE-CELULAR-MODELO-IPHONE-LISTA — a barra das listas no modelo do iPhone (D-PROD-491)

**Data:** 2026-12-08 · **Decisão:** [D-PROD-491](./DECISIONS.md) · **Migration:** nenhuma · **Servidor:** não muda ·
**Build novo do app:** não precisa (chega pela atualização automática em qualquer build a partir do 1.0 (15))

## Pedido

O proprietário, com o build 1.0 (17): "á vários botões ainda lista filtros etc que não estão no modelo do iphone […]
eu quero que você analise de ponta a ponta isso e organize tudo todo o meu sistema […] listagens etc etc cards etc tudo".

Depois do levantamento, ele escolheu **"Celular inteiro"**: as listas, os filtros, os cartões e os formulários com o
desenho do iPhone no app do iPhone, no Android e no site no celular; o computador continua como está; uma PR por vez,
merge só com a aprovação dele. Ordem: 1) a barra das listas (esta); 2) linhas no lugar dos cartões; 3) filtros com ✓;
4) formulários; 5) as seis telas fora do padrão e o filtro do Mapa Geral.

## O que foi encontrado

As 32 listas do motor Base1 usam a mesma barra (`CadastroListaChrome`). No celular, a linha de cima juntava:

- a busca curta, numa caixa branca com borda;
- "Registro / Tabela / Cards" (em inglês) e o ⚡ "Mais opções";
- em três telas, um botão próprio (Bebedouros: o atalho do mapa; Culturas: incluir a lista de referência; cadastro no
  mapa: "Editar ▾").

E os filtros vinham antes da busca. No iPhone, a busca é larga e fica logo abaixo do título, e as outras opções ficam
num "⋯" do topo.

## O que esta missão entrega

1. **A busca do iPhone** (`CadastroSearchPill`, prop `doSistema`): larga, sempre à vista, acima dos filtros; cápsula
   cinza translúcida sem borda (token `--ds-busca-fundo`, claro e escuro), lupa à esquerda, ⓧ para limpar à direita
   quando há texto, e a tecla "Buscar" no teclado (`enterKeyHint="search"`). O Enter, as sugestões e o Cancelar não
   mudam.
2. **Um "⋯" só, no cabeçalho**, com o menu da lista:
   - **Ver como:** Tabela, Cartões, Registro, com ✓ na forma atual (só aparece quando a tela tem mais de uma);
   - as ações próprias da tela;
   - as da lista: Limpar filtros, Exportar, Imprimir, Colunas (na tabela), Campos dos cartões (nos cartões) e Anexos
     por último.

   No iPhone o menu é o do sistema, pela barra do topo da D-PROD-482 (seções em linha, ✓ e os símbolos do aparelho).
   No site e no Android o mesmo menu abre na página (`MenuDaTelaNoTopo`), com o mesmo texto, a mesma ordem e o mesmo ✓.
   A lista publica o menu no `MobileShellProvider` (`usePublishMenuDaTela`); o `Layout` o põe no cabeçalho, ao lado da
   sincronização e da conta. A montagem é uma função pura: `src/components/cadastro/base1/menuDaListaCelular.js`.
3. **Os botões próprios das telas**, descritos como itens:
   - `extraToolbarNoMenu` → o "⋯": Bebedouros ("Cadastrar no mapa") e Culturas ("Incluir lista de referência");
   - `extraToolbarNoFlutuante` → o botão flutuante: cadastro no mapa ("Editar detalhes" e "Editar área/traçado", ao
     lado de Novo e Excluir).

   Tela que não descreve o botão continua com ele na linha da busca: nada some.
4. **"Cards" passa a "Cartões"** no que o usuário lê (o alternador do computador, "Layout dos cartões" e "Campos dos
   cartões").
5. **Cabeçalho do celular:** os botões da direita ficam lado a lado na mesma linha, quantos forem.

## O que não muda

- O computador e o tablet: a barra de sempre, com Registro / Tabela / Cartões e o ⚡.
- O botão flutuante (D-PROD-464 e D-PROD-447) e a edição do registro (Cancelar e Salvar no topo, D-PROD-467 e
  D-PROD-488).
- Os filtros, as linhas, os cartões e os formulários: próximas entregas.
- O servidor e o banco.

## Como chega ao iPhone

| O que | Como chega |
|---|---|
| A busca nova, o "⋯" e o menu do sistema | atualização automática (a barra do topo com menus do sistema está no app desde o build 1.0 (15)) |

## Conferido

| O que | Como | Resultado |
|---|---|---|
| A barra nova das listas | `tests/smoke/listaModeloIphoneD491.test.jsx` | 22 testes |
| Registro uma vez só e os testes de celular que abriam "Registro" e "Gerenciar tipos" | `botoesIguaisRegistroD447`, `gestaoLancamentosEditarExcluirDuplicar` (MOB-1), `financeiroRetificacaoLote` (RL-6), `bensGerenciarTipos` (celular), agora pelo "⋯" do cabeçalho (`tests/smoke/fixtures/cabecalhoDoCelular.jsx`) | passam |
| Telas no navegador, 393 × 852 | Bebedouros, Culturas, Lotes, Produtos e Parceiros, com a busca, o menu aberto e a busca com texto | sem erro no console |
| Verificação completa | `npm run verify:all` local | ver a PR |

## Limite

- Não há Mac, aparelho nem simulador no ambiente desta missão. O menu do sistema no iPhone quem confirma é o
  proprietário, no aparelho; o que o app lê do cabeçalho está coberto pelos testes (`lerTopo`).
- O item escolhido do "Ver como" na página usa o desenho dos itens escolhidos do Design System (fundo neutro e ✓ verde),
  o mesmo do seletor de tema.

## Próximas

Entrega 2: as linhas no lugar dos cartões no celular, uma PR, com a aprovação do proprietário.

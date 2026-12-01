# Relatório: pontos em lote com uma regra só (editor do Mapa Geral e Cadastro do Mapa) e o desenho de computador (D-PROD-405)

**Data:** 2026-12-01 · **Branch:** `claude/bold-hypatia-xvovry` · **Decisão:** [D-PROD-405](./DECISIONS.md)

## Pedido

O proprietário:

- "Os cadastros dos pontos não consigo fazer em lote igual estava a configuração. No mapa eu faço cadastro, porém no cadastro mesmo lá no menu tem bug, e não consigo cadastrar em lote nem no mapa nem no campo cadastro normal, precisa ajustar isso também."
- "Você tem que percorrer tudo, ver lógicas etc, corrigir bugs e manter padrão para ambos a lógica, entendeu? Analise. E outra: a minha tela para desktop está como se fosse para mobile."

**Numeração:** `node scripts/dev/proxima-decisao.mjs` indicou D-PROD-405 (o marcador da `main` é D-PROD-403, reservado pela PR #490). Por isso os nomes levam D405.

## Auditoria: bugs achados e corrigidos

As linhas são as do código antes desta mudança (`HEAD` da branch ao começar).

| # | Onde | O bug | Correção |
|---|---|---|---|
| 1 | `src/components/mapa/ModalCadastroLotePontos.jsx:560-561` | "Salvar todos (N)" gravava só os pontos com nome e tipo; os outros ficavam de fora **sem aviso** (o ponto marcado e não aberto no formulário sumia). | `conferirLote`: com um ponto incompleto nada é gravado e a lista diz o que falta em cada um ("2. Ponto 2: Preencha o nome e o tipo do ponto."). |
| 2 | `ModalCadastroLotePontos.jsx:566-637` | Numa falha no meio do lote, os pontos já gravados **continuavam na lista**; "Salvar todos" de novo gravava todos outra vez (em dobro). | `gravarPontosEmLote` devolve os gravados e eles saem da lista; cada ponto vai com o **id do aparelho** (repetir não duplica); o ponto desfeito volta com outro id (o servidor não recria um id excluído). |
| 3 | `ModalCadastroLotePontos.jsx:311-332` | Um terceiro caminho de mapa (o mapa do Google do site carregado pelo modal). Sem a chave do Google, ou onde o Google do site não carrega (o app), o modal ficava em **"Carregando mapa..." para sempre** (o erro só virava um aviso; `mapReady` nunca ficava verdadeiro). Captura: `antes-desktop-09-cadastro-em-lote.png`. | O modal saiu. O "Cadastrar em lote" abre o lote no editor do Mapa Geral, que usa o mapa do sistema (nativo no app, MapLibre ou Google no site). |
| 4 | `ModalCadastroLotePontos.jsx:156-160` × `FormularioPonto.jsx:165-172` | A mesma chave de cache (`["configuracao-icones", empresa]`) com duas leituras diferentes (o modal: só ativos de "Ponto"; o formulário: todos, filtrados depois). A primeira tela a abrir decidia a lista da outra. | Uma leitura só: `useTiposDePonto` (formulário e lote). |
| 5 | `ModalCadastroLotePontos.jsx:571` | O ícone era procurado pela categoria **antes** do id escolhido (o formulário faz o contrário): com duas configurações da mesma categoria, o ponto do lote ia com o ícone errado. | `montarGravacao`: o id escolhido primeiro, a categoria depois (a regra do formulário). |
| 6 | `FormularioPonto.jsx:284-288` | No lote, ao reabrir um bebedouro já confirmado, o tipo, a **capacidade de água**, a origem e as rotinas voltavam ao padrão (capacidade vazia). | O ponto do lote reabre com os dados dele. |
| 7 | `FormularioPonto.jsx:255-290` | No lote, a releitura dos pastos ou dos cochos (por exemplo, ao voltar à janela do navegador) preenchia o formulário de novo e **apagava o que a pessoa estava digitando**. | O ponto do lote só preenche quando o ponto muda. |
| 8 | `src/components/mapa/MapaDesenho.jsx:1418` × `src/styles/editor-no-mapa.css:9-17` | **O bug do cadastro do menu.** A raiz do desenho do Cadastro do Mapa ("+ Novo", "Editar no mapa") usava a classe `mk-editor-mapa`, que é a do editor do Mapa Geral (D-PROD-385). O CSS do editor (`pointer-events: none`) só carrega depois de abrir o editor uma vez; dali em diante o desenho do cadastro **não recebia clique nem toque** (o clique atravessava). Prova no navegador (Playwright): antes `pointer-events: none` e o clique no "Fechar editor" não chegava ao botão; depois `auto` e chega. | A raiz do desenho do cadastro passou a `mk-desenho-cadastro` (e o CSS dela em `mk-cadastro-mapa.css`). |
| 9 | `ModalCadastroLotePontos.jsx:177-187, 483, 537-539` | Efeito colateral dentro do `setPontos` (troca do ponto ativo dentro do atualizador) e um sinal global (`window.__markerClicked`). | Saíram com o modal. |

Conferido sem defeito: o contrato do servidor (`POST /pontos-referencia` aceita o id do aparelho, D-PROD-355: repetir devolve o mesmo ponto; o `DELETE` do desfazer apaga junto o bebedouro ligado; o depósito novo cria o local na mesma transação), a numeração (`numero_ponto` é do servidor), os corpos do bebedouro e do cocho/depósito (`payloadsPontoMapa`, os mesmos do formulário), a invalidação dos caches (a mesma lista do formulário de um ponto, que também relê a lista do Cadastro do Mapa) e a volta ao mapa (`atualizar-mapa`).

## Como ficou: um fluxo só

| Peça | O que faz |
|---|---|
| `src/domain/mapa/cadastroPontosEmLote.js` (puro) | `dadosDoPonto`, `conferirPonto`, `areaQueContem`, `depositoPerto`, `novoItemDoLote` (herda o tipo do anterior, como o lote sempre fez), `aplicarTipoATodos` + `proximoNumero` (um tipo para todos, nomes e siglas em sequência a partir do próximo número livre), `conferirLote`, `montarGravacao`, `mensagemDaFalha` |
| `src/services/pontosEmLoteService.js` | `gravarPontoNovo` (um ponto, com o desfazer) e `gravarPontosEmLote` (o lote, na ordem, para na primeira falha). O formulário de um ponto (ponto novo) também grava por aqui |
| `src/components/mapa/useLoteDePontos.js` | O estado do lote no editor: marcar, desfazer, tirar, alterar, aplicar a todos, conferir, gravar e invalidar |
| `src/components/mapa/PainelPontosEmLote.jsx` | A lista: "Para todos: tipo e nomes em sequência", cada ponto com o que falta, o formulário de sempre para cada um, Salvar |
| `src/components/mapa/EditorNoMapa.jsx` | "+" → Ponto → **Pontos em lote**. Computador: cada clique marca um ponto (com o ímã), a lista fica à esquerda. Celular: mira + Adicionar, a Lista abre por cima do mapa. `soLote`: aberto pelo Cadastro do Mapa, fecha ao salvar |
| `src/pages/MapaGeral.jsx` | `?editor=pontos-lote` abre o editor no lote (só com a permissão `novo` do Cadastro do Mapa; sem ela avisa e volta); ao fechar volta a `MapaCadastro?aba=pontos` |
| `src/pages/MapaCadastro.jsx` | "Cadastrar em lote" leva ao lote do Mapa Geral; `?aba=pontos` abre na aba Pontos |
| `MapaGoogleNativo.jsx`, `editorNoMapaLibre.jsx` | O desenho `tipo: "pontos"`: os pontos do lote soltos, sem a linha que os ligaria |

Ensaio real (backend Fastify + PostgreSQL local + Vite + Chromium, 1440 × 900): Cadastro do Mapa → Pontos → Mais opções → Cadastrar em lote → Mapa Geral no lote → 3 cliques → "Porteira" para todos com nome "porteira" e sigla "pt" → Salvar. O servidor recebeu 3 `POST /pontos-referencia → 201` e gravou PORTEIRA 1/PT1, PORTEIRA 2/PT2, PORTEIRA 3/PT3; a tela voltou ao Cadastro do Mapa, aba Pontos, com os 3 pontos.

## Computador × celular

No computador (mouse, tela de 900 px ou mais; o celular não mudou):

- o editor diz "Clique num pasto, ponto ou linha para editar" (antes "Toque…");
- o ✕ do cabeçalho vira a pílula "✕ Fechar editor" / "Descartar";
- "Adicionar ponto" e as ações de um pasto, ponto ou linha abrem num menu pequeno (linhas com ícone e nome) acima do "+", sem escurecer o mapa (antes: a folha de baixo do celular com blocos grandes e o mapa escuro);
- os botões da barra de baixo têm 36 px (antes 44 px, o tamanho de toque);
- a lista do lote é um painel à esquerda com o mapa à vista (no celular, a janela de tela inteira);
- o desenho do Cadastro do Mapa diz "Clique no mapa para marcar" e o aviso de localização negada diz "no navegador" (antes "nas configurações do celular").

O Mapa Geral e a tela Cadastro do Mapa já estavam no desenho de computador (barra de cima, menu, grade); conferido nas capturas.

## Testes

- `tests/smoke/pontosEmLoteD405.test.jsx` (18 casos): L1 regra pura; L2 gravação (todos com o id do aparelho; falha no meio desfaz, devolve os gravados e para; o ponto que nem foi criado não é desfeito; um ponto e o lote gravam igual); L3 editor no computador (clique marca, painel à esquerda, tipo e nomes para todos, pendências não gravam, Salvar grava todos; falha no meio tira os gravados da lista e a nova tentativa usa outro id; `soLote` fecha); L4 celular (mira + Adicionar, Lista por cima do mapa, ponto sem nome não grava; pontos soltos no desenho do site); L5 Cadastro do Mapa (Cadastrar em lote → `/mapageral?editor=pontos-lote`; `?aba=pontos`; o modal saiu; o formulário grava pelo serviço); L6 computador × celular (a classe do desenho do cadastro; "Clique"/"Toque"; menu no computador; aviso de localização).
- Ajustados de propósito: `googleMaps.test.js` (MAP15), `maplibreAreasUnificacao`, `maplibreSelecaoAreasMapa`, `maplibreSelecaoDepositoMapa`, `maplibreTaskLocationPicker` (conferiam que o modal ainda usava o Google; agora conferem que ele saiu e o carregador segue em `mapaGoogleWeb.js`); `cadastroMapaCelularD333`, `cadastroMapaFecharD340`, `g3CadastroInvalidaMapa`, `mapaCadastroNoDedoD361` (tiraram o `vi.mock` do modal); MC-07 de `mapaCadastroNoDedoD361` (a raiz do desenho passou a `mk-desenho-cadastro`).

## O que conferir no app e no site

- **Site, computador:** Mapa Geral → Pontos → "+" → Ponto → Pontos em lote; clicar vários pontos; tipo e nomes para todos; abrir cada ponto que pede dados (cocho, depósito, bebedouro); Salvar. E o mesmo pelo Cadastro do Mapa → Pontos → Mais opções → Cadastrar em lote (volta ao cadastro).
- **Site, celular e app:** a mira + Adicionar; a Lista; Salvar. No app, os pontos marcados aparecem pelo desenho do mapa nativo (`marcadoresDoDesenho`).
- **Cadastro do Mapa → + Novo / Editar no mapa** depois de ter aberto o editor do Mapa Geral: o clique e o toque voltam a funcionar.
- O "+ Novo" do Cadastro do Mapa (um ponto, uma área, uma linha) continua no desenho antigo de tela cheia (`MapaDesenho`); levá-lo também ao editor do Mapa Geral seria o próximo passo para um caminho só.

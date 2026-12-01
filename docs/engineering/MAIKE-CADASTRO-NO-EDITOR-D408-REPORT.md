# Relatório: o "+ Novo" e o "Editar no mapa" do Cadastro do Mapa no editor do Mapa Geral (D-PROD-408)

**Data:** 2026-12-01 · **Branch:** `claude/bold-hypatia-xvovry` · **Decisão:** [D-PROD-408](./DECISIONS.md)

## Pedido

O proprietário: "Pode passar o + Novo para o editor do mapa também."

**Numeração:** `node scripts/dev/proxima-decisao.mjs` indicou D-PROD-408 (a D-PROD-407 foi para a PR #496; o marcador da `main` passou a D-PROD-408). Por isso os nomes levam D408. O marcador passa a D-PROD-409.

## O que mudou

| Ação no Cadastro do Mapa | Antes | Agora |
|---|---|---|
| "+ Novo" (Áreas, Pontos, Linhas) | desenho antigo em tela cheia (`MapaDesenho`) | editor do Mapa Geral já desenhando o tipo: `MapaGeral?editor=novo&tipo=area\|linha\|ponto` |
| "Editar no mapa" (área), "Editar traçado no mapa" (linha) | `MapaDesenho` com o item | editor do Mapa Geral em "Editar forma" / "Editar traçado", com o desenho enquadrado: `?editor=editar&tipo=…&id=…` |
| "Editar posição no mapa" (ponto) | `MapaDesenho` com o ponto | editor do Mapa Geral em "Mover ponto", a mira em cima do ponto (zoom de perto); ao fixar, os dados dele |
| "Cadastrar em lote" (pontos) | editor do Mapa Geral (D-PROD-405) | igual, pelo mesmo módulo de pedidos |
| GPS, seleção no mapa, importação, ações em lote de áreas | desenho antigo / janelas próprias | **sem mudança** (ver abaixo) |

Ao salvar, descartar ou fechar, o editor fecha e o Mapa Geral volta ao Cadastro do Mapa, na aba de origem (`?aba=areas|pontos|linhas`), no lugar do endereço do pedido.

## Como ficou (um mecanismo só)

| Peça | O que faz |
|---|---|
| `src/domain/mapa/pedidoDoEditor.js` (novo, puro) | `enderecoDoPedido`, `lerPedido` (tipo/id desconhecidos = pedido inválido; valor de `editor=` desconhecido = sem pedido), `permissaoDoPedido` (`novo` ou `editar`), `voltaDoPedido` (a aba de origem), `ENDERECO_DO_LOTE_DE_PONTOS`, `ABA_DO_TIPO`. As constantes do lote saíram de `cadastroPontosEmLote.js` |
| `src/pages/MapaCadastro.jsx` | "+ Novo" e "Editar no mapa" navegam para o editor; o GPS abre o `MapaDesenho` (só ele); o pedido antigo `?novo=` segue para o editor |
| `src/pages/MapaGeral.jsx` | Atende o pedido uma vez (o pedido fica no endereço enquanto o editor está aberto); confere a permissão (`podeNoEditor`); na edição espera as listas do mapa e acha o item pelo id; inválido ou sem permissão: aviso e volta. `fecharEditor` devolve a volta; saindo do Mapa Geral com o editor aberto por um pedido (voltar do aparelho), o editor fecha |
| `src/components/mapa/EditorNoMapa.jsx` | `soLote` virou `pedido` (`lote`, `novo`, `editar`): o desenho inicial vem de `modoDoPedido`; a forma do pasto/linha e o ponto na mira começam uma vez, ao abrir; com um pedido, sair do desenho fecha o editor |
| `src/Layout.jsx` (`podeVerEstaTela`) | Quem tem a tela Cadastro do Mapa e a ação que o pedido exige abre o Mapa Geral só com esse pedido |

## Defeito achado e corrigido junto

O Mapa Geral tirava `?editor=pontos-lote` do endereço logo ao abrir o lote. Para quem só tem o Cadastro do Mapa (sem a tela Mapa Geral), o `Layout` deixava de ver o pedido no render seguinte e trocava o Mapa Geral pelo aviso "Você não tem permissão para visualizar esta tela" — o lote aberto pelo cadastro não ficava de pé para essa pessoa. O teste PERM-D405 usava uma página falsa que não mexe no endereço, por isso não pegava. Agora o pedido fica no endereço até o editor fechar.

## O que ficou no desenho antigo e por quê

- **"Nova área por GPS", "Novo ponto por GPS", "Nova linha por GPS"** (`MapaDesenho` com `usarGPS`): a captura andando com o GPS não existe no editor do Mapa Geral; reimplementar ficou fora desta missão.
- **"Selecionar no mapa"** (`SelecaoAreasMapa`), **"Importar áreas"** (`ImportarAreasDialog`), **"Definir setor" / "Definir cor" / "Reatribuir códigos"** (`AcoesEmLoteAreas`): o editor do Mapa Geral não tem seleção de várias áreas, importação nem ações em lote.
- O `MapaDesenho` **não foi podado**: o desenho à mão e a edição de um item nele deixaram de ser abertos pelo cadastro, mas o código é o mesmo componente da captura pelo GPS e segue coberto pelos testes dele (`cadastroMapaCelularD333`, `cadastroMapaFecharD340`, `mapaCadastroNoDedoD361`, `g3CadastroInvalidaMapa`). Podar exige separar o GPS do desenho, uma missão própria.

## Testes

- Novos: `tests/smoke/cadastroNoEditorD408.test.jsx` (N1 regra pura; N2 "+ Novo" de cada aba, "Editar no mapa" de cada tipo, GPS no desenho antigo, volta à aba; N3 o editor real com o pedido: tipo certo, forma enquadrada, ponto na mira, salvar/fechar fecham, desenho impossível avisa e fecha, sem permissão nada começa) e `tests/smoke/cadastroNoEditorMapaGeralD408.test.jsx` (G1 a G5 com o MapaGeral real: abre no tipo, edição acha o item, lote igual, inválido/sem permissão/id inexistente avisam e voltam, voltar do aparelho fecha o editor e não o reabre, a régua do próprio Mapa Geral não vai ao cadastro).
- Estendidos: `permissoesPontaAPonta.test.jsx` (PERM-D408: cada pedido com a sua ação, sem a tela do cadastro nada abre, valor desconhecido não é pedido, administrador abre tudo) e `menuAdministradorFazenda.test.js` (ADM-03 confere a regra nova do `podeVerEstaTela`).
- Ajustados de propósito (esperavam o `MapaDesenho`): `cadastroMapaMotor` ("Editar no mapa" confere o endereço do editor), `cadastroMapaCelularD333`, `cadastroMapaFecharD340` e `mapaCadastroNoDedoD361` MC-02/03 (o `?novo=` antigo confere que segue para o editor sem mostrar a lista), `pontosEmLoteD405` (`soLote` → `pedido`; endereço do lote vindo do módulo novo).

## O que conferir no app e no site

1. Cadastro do Mapa → cada aba → "+ Novo": abre o Mapa Geral já desenhando (pasto, linha ou ponto); no computador por clique, no celular pela mira. Salvar → volta ao cadastro na mesma aba, com o item novo na lista.
2. Abrir um registro → "Editar no mapa" / "Editar traçado no mapa": o desenho aparece enquadrado e editável; Salvar → volta à aba. "Editar posição no mapa" (ponto): a mira em cima do ponto; "Fixar ponto" abre os dados; salvar volta.
3. ✕ sem mudanças fecha e volta ao cadastro; com mudanças pede confirmação.
4. Botão voltar do Android / do navegador com o editor aberto: volta ao cadastro; abrir o Mapa Geral depois mostra o mapa normal, sem o editor.
5. Uma conta só com o Cadastro do Mapa (sem a tela Mapa Geral): "+ Novo" com `novo`, "Editar no mapa" com `editar`, e o "Cadastrar em lote" — todos abrem o editor e voltam; sem a ação, o botão/endereço é barrado.
6. "Nova área/ponto/linha por GPS" continuam no desenho antigo, como antes.

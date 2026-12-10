# MAIKE-IPHONE-SALVAR-VERDE-E-JANELAS — Salvar verde e janelas sem o cabeçalho antigo (D-PROD-488)

**Data:** 2026-12-08 · **Decisão:** [D-PROD-488](./DECISIONS.md) · **Migration:** nenhuma · **Servidor:** não muda ·
**Build novo do app:** sim, para a parte nativa (1.0 (17))

## Pedido

O proprietário, com o build 1.0 (16) no iPhone:

1. "O botão de salvar tem que ser verde, da cor que estava; você deixou azul."
2. "Quando eu clico em sincronização, lá no fundo fica mostrando meu modelo anterior."

## O que foi encontrado

1. **Salvar azul.** O botão cheio da barra do sistema usa a cor do próprio botão. A página mandava só "em destaque",
   sem cor, e o sistema o pintava de azul.
2. **Cabeçalho antigo no fundo.** A janela de sincronização é um diálogo com fundo escuro na tela toda. O controle do
   topo (D-PROD-482 e D-PROD-484) entendia o cabeçalho coberto como "não aparece": escondia a barra do sistema e
   devolvia o cabeçalho para a página. O cabeçalho da página voltava a aparecer, escurecido, atrás da janela. Valia
   para qualquer diálogo ou folha.

## O que esta missão entrega

| Arquivo | O que mudou |
|---|---|
| `src/lib/nativo/topoNativoIos.js` | `corDoToken()` e `coresDoSalvar()`; o Salvar leva `cor` e `corDoIcone` |
| `src/lib/nativo/abasNativasIos.js` | `estadoDaAncora()`, `pedidoDaBarra()`, `esmaecerDisponivel()`; `ancoraAparece()` passa a usar `estadoDaAncora()` |
| `src/lib/nativo/useTopoNativoIos.js` | com uma janela por cima, o cabeçalho continua invisível e o topo escurece (ou some, no app de antes) |
| `src/lib/nativo/useAbasNativasIos.js` | as abas escurecem junto (ou somem, no app de antes) |
| `src/lib/nativo/listaDoSistema.js` | o Concluir da lista que marca vários leva o verde e o ✓ escuro |
| `ios/App/App/TopoNativo.swift` | o Salvar cheio com a cor do pedido e o ✓ na cor de dentro; `esmaecer()` |
| `ios/App/App/NavegacaoNativa.swift` | `esmaecido` em `mostrarAbas`, `definirTopo` e `mostrarTopo`; o toque passa para a página com a barra esmaecida; `recursos()` diz `esmaecer: 1` |
| `ios/App/App/ListaNativa.swift` | o Concluir verde com o ✓ escuro |
| `config/paridade-app-site.json` | o motivo do arquivo já liberado cita as barras escurecidas |
| `tests/smoke/barrasDoSistemaD488.test.jsx` | 15 testes |
| `tests/smoke/topoNativoIosD482.test.jsx` | T7 atualizado: a janela esconde a barra sem trazer o cabeçalho antigo |

## Como chega ao iPhone

| O que | Como chega |
|---|---|
| O verde do Salvar | atualização automática (o build 1.0 (16) já lê a cor do botão) |
| O cabeçalho antigo que não volta atrás da janela | atualização automática; no build 1.0 (16) as barras somem enquanto a janela está aberta |
| O ✓ escuro dentro do verde, o Concluir verde e as barras escurecidas | build 1.0 (17) |

## Conferido

| O que | Como | Resultado |
|---|---|---|
| Salvar verde e janelas | `tests/smoke/barrasDoSistemaD488.test.jsx` | 15 testes |
| Barras, topo, editores, lista e chave sem regressão | testes das D-PROD-480, 482, 484, 485 e 486 | passam |
| Código nativo | CI "compila o app do iPhone (sem assinar)" | ver a PR |
| Verificação completa | `npm run verify:all` local | ver a PR |

## Limite

- Não há Mac, aparelho nem simulador no ambiente desta missão. O verde, o ✓ escuro e as barras escurecidas no
  aparelho quem confirma é o proprietário, no iPhone.
- Um aviso pequeno no topo (como "Salvo") cobre a barra da página: enquanto ele aparece, o topo do sistema some, como
  já era, mas o cabeçalho antigo não volta.

## Próximas

O levantamento das 32 telas (botões, listas, filtros, cartões) e a organização do conteúdo no modelo do aparelho, uma
entrega por vez, com a aprovação do proprietário.

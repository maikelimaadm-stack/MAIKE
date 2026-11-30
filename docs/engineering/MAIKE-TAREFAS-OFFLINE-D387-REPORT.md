# MAIKE — Tarefas sem internet: ponto, fotos, histórico e fila (D-PROD-387)

**Data:** 2026-11-30 · **Decisão:** [D-PROD-387](./DECISIONS.md) · **Branch:** `claude/bold-hypatia-xvovry` · **Migration:** nenhuma

## 1. Pedido

O proprietário, usando o app sem internet: a tarefa não muda de ponto, não salva com imagem e não mostra o histórico. Pediu a revisão de tudo, comparando com o jeito de trabalhar offline do app de referência (só a lógica).

## 2. Causas encontradas

| Sintoma | Causa |
|---|---|
| **Não salva nada sem internet** (achado no TESTE 39, reproduzido no navegador com a rede cortada) | O React Query pausava a gravação quando o celular avisava que perdeu a rede e só a soltava com a internet de volta: "Salvando…" para sempre, sem tocar na fila do aparelho. Agora as gravações rodam sem internet (`mutations.networkMode: 'always'`). Não é falta de SQLite: o IndexedDB guarda tudo no celular. |
| Não muda o ponto | No mapa do Google o toque não levava o lugar (a tarefa voltava com o ponto antigo; fora de pasto nada acontecia). No MapLibre, o toque em cima de um ícone era ignorado. |
| Não salva com imagem | "Marcar/Alterar ponto no mapa" perdia as fotos novas escolhidas antes. Com a sessão vencida, a foto dava erro e a tarefa inteira não salvava. |
| Não mostra histórico | Os eventos feitos sem internet só existiam dentro da gravação da tarefa na fila: não apareciam; e várias edições viravam uma só na fila (só o último evento chegava ao servidor). O histórico também não vinha na sincronização leve. |
| Outros | Na volta da marcação do ponto, o histórico dizia "Edição" e não ia a versão; edição de tarefa fora da cópia gravava um registro em branco; fotos ficavam presas depois de excluir a tarefa; foto sozinha não disparava o envio; falha ao registrar evento não avisava. |

## 3. O que mudou

| Onde | Mudança |
|---|---|
| `src/lib/query-client.js` | as gravações rodam sem internet (antes ficavam pausadas) |
| `MapaGoogleNativo.jsx`, `mapaGoogleWeb.js` | `onTocarMapa`: marcando o ponto, todo toque vai com o lugar (mapa, pasto, linha, marcador) |
| `MapaGeral.jsx` | marcação pelo lugar do toque em qualquer mapa; ícone tocado não abre detalhe; nunca o ponto antigo |
| `FormularioTarefaMapa.jsx`, `TarefasMapaPanel.jsx` | o rascunho leva as fotos novas e a tarefa original |
| `offlineEntityRuntime.js`, `lancamentoTarefaNativePort.js` | `campoDoEvento`: cada evento é um item da fila; sem registro em branco na cópia |
| `mapaCacheService.js`, `HistoricoTarefaPanel.jsx`, `DetalhesTarefaMapa.jsx` | eventos aguardando envio no histórico; histórico relido do servidor depois de gravar; avisos |
| `dadosOfflineService.js` | histórico na sincronização leve |
| `fotosDeTarefaAguardandoService.js`, `gatilhosDeSincronizacao.js` | foto guardada também na sessão vencida; fotos sozinhas disparam o envio; fotos saem com a tarefa excluída |

## 4. Testes

- `tarefasOfflineD387.test.js` (10 testes; TO-07: a gravação roda com o aparelho sem rede)
- Reproduzido no navegador (harness, rede cortada): antes, "Salvando…" para sempre; depois, "Tarefa salva no aparelho" na hora e o item na fila, `detalhesV12Tarefa`, `fotosEmPartesD357`.
- `test:smoke` inteiro, lint e gates.

## 5. Celular

Canal de teste (atualização sem APK novo).

## 6. Fica para depois

- Fotos presas atrás de uma edição recusada esperam a decisão na janela Sincronização.
- Histórico por tarefa no servidor (hoje os 500 eventos mais novos do cliente).

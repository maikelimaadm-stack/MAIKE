# Sem internet: conferência e dois ajustes — relatório

Decisão: **D-PROD-428**. Pedido do proprietário: conferir de novo tudo o que funciona sem internet antes de começar os
lotes sem internet.

**Sem migration. O servidor não muda.** Chega ao app pela atualização automática; não precisa de APK novo.

## Como foi conferido

| O quê | Como | Resultado |
|---|---|---|
| Envios feitos sem internet que falharam no servidor | consulta só de leitura em produção (`OperacaoIdempotente`, últimos 21 dias) | **nenhum**: todos gravados |
| Erros do servidor | registros da hospedagem | só um aviso de função antiga, sem erro |
| Tipos do motor × servidor | leitura do código dos dois lados | os 7 tipos batem |
| O app sem internet | o build servido no lugar do APK (aparelho Android simulado), conta do proprietário, **só leitura** (todo pedido que grava era barrado no teste); baixa dos dados, depois sem internet, tela por tela | mapa (~0,3 s), resumo do rebanho, detalhe do lote, entradas, categorias e bebedouros abrem; **9 telas não abriam** (achado 1) |
| Fila antiga | leitura do código e teste | **um item de uma parte retirada parava a fila inteira** (achado 2) |

## Achado 1 — telas que não abriam sem internet

A baixa dos dados guarda as listas com `limit=100`. No celular, as telas de cadastro e o Estoque pedem 200 por vez
(`CadastroListaChrome.jsx`). Sem internet, a leitura procurava a cópia com `limit=200`, não achava e a tela mostrava
"Serviço de dados indisponível". Telas afetadas: saldo do estoque, locais de estoque, produtos, setores, unidades,
marcas, parceiros, bens e abastecimentos — num celular que nunca as tinha aberto com internet.

**Correção:** sem a cópia exata, e só sem internet ou com a rede falhando, a leitura usa a **mesma lista** guardada
com outro tamanho de página (a maior, se houver várias).

| Regra | Por quê |
|---|---|
| Mesmo caminho e mesmos parâmetros; só o `limit` muda; a ordem dos parâmetros não importa | outra empresa ou outro filtro é outra lista |
| Só a primeira página (sem `cursor`, `offset`, `page`, `pagina`, `skip`) | as páginas seguintes dependem do tamanho |
| Só sem internet ou com a rede falhando | com internet a tela vai ao servidor e guarda a cópia exata, como antes |
| Só lê as chaves do mesmo caminho (faixa do IndexedDB) | não varre as outras respostas guardadas |

Arquivos: `src/lib/offline/respostasOffline.js` (`mesmaListaComOutroTamanho`, `lerRespostaDaMesmaLista`) e
`src/apis/_core/nativeHttpClient.js` (os dois pontos em que a cópia exata já era usada).

## Achado 2 — a fila antiga parava num item de uma parte retirada

A fila antiga (por cadastro) envia na ordem em que os registros entraram. Um item de uma entidade fora do catálogo
fazia a passada parar com `OFFLINE_ENTITY_UNSUPPORTED`, porque a porta do módulo podia só não ter carregado ainda. Com
a parte retirada do sistema (ex.: "tipo de atividade", D-PROD-383), ela nunca carrega: o item parava a fila para
sempre, e tudo o que entrou depois dele ficava no aparelho.

**Correção:** `carregarTodasAsPortas` avisa quando **todas** as portas carregaram sem erro
(`marcarTodasAsPortasCarregadas`). Daí em diante, uma entidade que continua fora do catálogo saiu do sistema: o item
fica de lado (`quarentena.saiu_do_sistema`), a janela "Sincronização" mostra "Esta parte do sistema foi retirada: este
registro não pode mais ser enviado. Pode excluir.", e o resto da fila segue. Se alguma porta falhou ao carregar, vale o
comportamento antigo (para e tenta de novo depois). Nada é apagado sozinho.

Arquivos: `src/lib/offline/offlineEntityRuntime.js` e `src/apis/offline/offlineApi.js`.

## Inventário

[`OFFLINE-INVENTARIO.md`](./OFFLINE-INVENTARIO.md) estava de 2026-11-25 (D-PROD-311). Foi reescrito com o estado de
hoje: onde fica cada coisa (SQLite etapa 1c), os 7 tipos do motor, a lista atual da fila antiga (sem tipo de atividade
e sem movimentação pecuária), o mapa e as tarefas sem internet, os manejos do lote que ainda precisam de internet e o
que está em aberto.

## Testes

| Arquivo | O que prova |
|---|---|
| `tests/smoke/listaGuardadaOutroTamanhoD428.test.js` | LG1 sem internet, pede 200 e recebe a guardada com 100, sem ir à rede · LG2 com a rede falhando, idem · LG3 outra empresa, outro filtro, outra página ou outro caminho não servem · LG4 entre várias, a maior; com internet vai ao servidor e guarda a exata · LG5 a regra |
| `tests/smoke/filaAntigaEntidadeQueSaiuD428.test.js` | FE1 portas ainda não carregadas: para no item e nada se perde · FE2 todas carregadas: o item fica de lado com o motivo e o registro de trás sobe · FE3 a segunda passada não reenvia o item de lado |

## O que ficou (fora desta PR)

- **Lotes sem internet** — próxima missão: os manejos do lote no motor (`rebanho.*`), depois `cocho.lancamento` na
  `versao: 2`, o fim da janela dos nomes antigos da entrada e subir `nativoMinimo`.
- **Itens antigos de antes da mudança do rebanho** que nunca subiram (tarefa com `lote_id`, trato com o grupo antigo):
  risco baixo (nenhum envio falho em produção nos últimos 21 dias); fica anotado no inventário.
- **Lista de campos aceitos do lote** ainda cita os campos de saldo antigos, e o adaptador da movimentação do mapa é um
  caminho sem uso: limpeza para outra missão.

## Resultado

`node scripts/gates/verify-all.mjs --pular=test:backend` local (o servidor não mudou; `test:backend` roda na CI):

| Parte | Resultado |
|---|---|
| gates, testes dos gates, lint, build, build do admin | **PASS** |
| `gate:types` | na 1ª rodada acusou `URLSearchParams.entries` (diagnóstico novo); trocado por `forEach`, **PASS** (302 diagnósticos, um a menos que a `main`) |
| `test:smoke` | **PASS**: 428 arquivos, 4.924 testes, 0 falha |

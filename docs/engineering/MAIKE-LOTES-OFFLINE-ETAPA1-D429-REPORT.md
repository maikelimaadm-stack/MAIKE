# Lotes sem internet, etapa 1: os manejos do rebanho no motor — relatório

Decisão: **D-PROD-429**. Pedido do proprietário: "quero começar agora com os lotes offline".

**Sem migration. O servidor não muda.** Chega ao app pela atualização automática; não precisa de APK novo.

## O que muda para quem usa

| Manejo | Antes, sem internet | Agora, sem internet |
|---|---|---|
| Mover | "Sem conexão… Nada foi gravado" | fica guardado no aparelho; o mapa já mostra o gado no destino; sobe sozinho |
| Saída (abate) e morte | idem | idem; as cabeças saem dos grupos da categoria do pasto |
| Nascimento | idem | idem; os bezerros entram no grupo do sexo |
| Pesar | idem | idem; o peso novo aparece (a projeção volta depois do envio) |
| Mudar categoria | idem | idem; as cabeças passam para o grupo da categoria nova |
| Identificador | idem | idem; as cabeças passam para o grupo com a marca nova |
| Editar informação | idem | **continua só com internet** |

Ao gravar sem internet aparece: "Transferência: sem internet, ficou guardado neste aparelho e sobe sozinho quando houver
conexão. O mapa já mostra o resultado." (com o nome do manejo). Os grupos tocados mostram **aguardando envio** no
detalhe do pasto e na lista. A janela "Sincronização" lista cada manejo pelo nome (ex.: "Transferência · 10 cab ·
Pasto A → Pasto B"), com "Tentar de novo" e "Excluir".

Com internet nada muda: o manejo vai ao servidor na hora, e uma recusa (ex.: cabeças insuficientes) aparece na tela,
como antes, sem ficar na fila.

## Como funciona

| Parte | Onde | O quê |
|---|---|---|
| Tipo no motor | `src/services/manejoRebanhoService.js` (`registrarEnvioDoRebanho`, `registrarComandoDoRebanho`, `executarComandoDoRebanho`) | `rebanho.comando`, `versao: 1`, `offline: true`. O item guarda `{comando, corpo, tela, fechamentos?}`; ao subir, vai só o `corpo` + `operation_id` (o código do item) |
| Ordem | `recursos` do tipo | cada pasto tocado (`rebanho:area:<id>`): no mesmo pasto, um de cada vez e na ordem; pastos diferentes não se esperam |
| O mapa com o efeito | `src/domain/rebanho/manejosNoAparelho.js` (puro) e `src/services/rebanhoAguardandoEnvioService.js` | aplicado na **leitura** da lista de grupos (`VISAO_DO_QUE_ESPERA_ENVIO.lotes` no `mapaCacheService`); a cópia do servidor nunca é escrita com o provisório |
| Grupo novo | idem | id provisório que aponta para o resultado do envio (`grupos.<chave>`); o manejo seguinte nele espera e sobe com o id real |
| Quem envia ao abrir | `gatilhosDeSincronizacao.js` (`carregarQuemEnvia`) | carrega `manejoRebanhoService` antes de cada passada, para o tipo estar registrado |
| Fechamento do consumo da origem (mover) | `executarComandoDoRebanho` | aplicado depois de o servidor confirmar a transferência, só se o período continua aberto (`aplicarFechamentoSeAindaAberto`) |

### As regras do servidor repetidas no aparelho

| Regra | Servidor | Aparelho |
|---|---|---|
| Destino da transferência | o mesmo grupo (categoria, sexo, categoria de manejo, identificador) no pasto de destino | idem; não existindo, nasce com id provisório |
| Saída (morte, abate) | grupos da categoria do pasto em ordem de id; só os marcados, quando há marcação | idem |
| Peso médio | ponderado pelas cabeças; um peso desconhecido deixa o resultado desconhecido | idem |
| Procedência (`origens[]`) | repartida pelas cabeças | idem (maior resto) |
| Bezerros | "Bezerro 0 a 12 meses" / "Bezerra 0 a 12 meses" | idem |
| Grupo com 0 cabeças | some da lista | idem |
| Chave do grupo | compara sem acento e sem caixa | idem; sem ponto (o caminho da referência usa ponto) |

## Casos de borda tratados

| Caso | O que acontece |
|---|---|
| Recusado ao subir mais tarde (ex.: outro celular já tirou as cabeças) | "precisa de atenção" com a mesma explicação da tela; sai da conta do mapa; a pessoa exclui ou tenta de novo |
| Rede caiu com a tela aberta (já tinha começado com internet) | o item fica guardado; o envio usa o mesmo código, então não grava duas vezes |
| Duplo toque | trava no formulário e o mesmo código por abertura do diálogo (transferência) |
| Fechamento do consumo sem internet | o cálculo lê o rebanho do período no servidor; sem internet o formulário explica e oferece seguir com "Não fechar" |
| Fechamento do consumo que falha depois da transferência gravada (também por rede) | o item fica confirmado e o resultado guarda o aviso; com a tela aberta a pessoa vê "Transferência registrada, mas o consumo de … NÃO foi fechado". O período continua aberto e o próximo trato do cocho o fecha. Não volta para a fila: senão o mapa contaria a transferência duas vezes enquanto ela esperasse |
| Sobras do cocho do destino | só com internet: o formulário não oferece sem internet; se a rede cair bem no envio com sobras escolhidas, o aviso diz que não foram registradas |
| Editar informação de um grupo que só existe no aparelho | aviso: fica para depois do envio |

## Testes

| Arquivo | O que prova |
|---|---|
| `tests/smoke/rebanhoSemInternetD429.test.js` | RA1 mover para grupo existente (peso, procedência, cópia intacta) · RA2 mover para pasto sem o grupo (id provisório, nome) · RA3 morte/abate em ordem de id e só os marcados · RA4 nascimento (peso desconhecido) · RA5 pesagem e mudança de categoria (mantém o identificador) · RA6 identificador · RA7 manejo seguinte no grupo que só existe no aparelho · RA8 chave sem ponto e resposta do servidor · RA9 sem manejo, a mesma lista · MB1 sem internet fica guardado e o mapa conta · MB2 sobe com o mesmo código e sem os campos da tela · MB3 o manejo no grupo novo espera e sobe com o id real · MB4 recusa com internet volta para a tela · MB5 recusa depois: "precisa de atenção" e sai da conta · MB6 fechamento do consumo só depois da confirmação · MB7 fechamento que falha por rede não devolve o item à fila |
| `movimentacaoFechamentoAposTransferencia` (tela real) | o caso "sem internet na confirmação" mudou: fica guardada no aparelho, nada vai ao servidor; ao voltar a internet, a transferência sobe com o código do item e o fechamento vem depois |
| `r2bManejoRebanho`, `r2dBaixasMultilotes`, `r2eLedgerRebanho`, `detalhesLoteSemPosicao` | ajustados: a pendência do `localStorage` saiu; ficam as mensagens e o caminho novo da tela |

## O que ficou (fora desta PR)

- **Etapa 2:** `cocho.lancamento` na `versao: 2`, fim da janela dos nomes antigos da entrada (`nomesDaEntrada.js`) e
  subir `nativoMinimo` (APK novo).
- O **histórico de movimentação** do lote não lista o que espera envio (a janela "Sincronização" lista).
- O **descanso dos pastos** só conta o manejo depois do envio.
- **Editar informação** continua só com internet.
- Logo depois do envio, os números podem piscar até a lista nova do servidor chegar (a atualização já é pedida na hora).

## Resultado

`node scripts/gates/verify-all.mjs --pular=test:backend` local (o servidor não mudou; `test:backend` roda na CI):

| Parte | Resultado |
|---|---|
| gates (39 etapas), testes dos gates, `gate:types`, lint, build, build do admin | **PASS** |
| `test:smoke` | na 1ª rodada, `movimentacaoFechamentoAposTransferencia` ainda esperava a recusa sem internet (contrato antigo) e mostrou que um fechamento que falhava por rede devolvia a transferência à fila; o teste passou ao contrato novo e o fechamento deixou de devolver o item (MB7). Na 2ª rodada **PASS**: 429 arquivos, 4.930 testes, 0 falha |


## Ajuste depois do teste no celular (2026-12-03)

As movimentações feitas no TESTE 69 não chegaram ao servidor (nenhuma transferência registrada depois dele) e não apareciam no histórico. O Histórico de Movimentação ganhou o bloco **"Ainda neste aparelho"** (`src/components/lotes/MovimentacoesNoAparelho.jsx`): lista os manejos do rebanho do pasto ou dos lotes em foco que ainda estão na fila, com a situação, o motivo quando há, **"Enviar agora"** e **"Excluir"** (confirmação; o mais recente sai primeiro). Testes em `tests/smoke/movimentacoesNoAparelhoD429.test.js`.

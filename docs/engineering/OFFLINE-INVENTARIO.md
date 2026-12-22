# Inventário: o que funciona sem internet (app)

Situação em **2026-12-03**, revisada na D-PROD-428 e atualizada na D-PROD-429 (manejos do rebanho): o código foi lido, os documentos conferidos e o app foi testado
sem internet (o build fazendo papel do APK, com a conta do proprietário, só leitura). Atualizada na D-PROD-691 (2026-12-21:
bebedouro, atividades, diário, manutenção e abastecimento), conferida por teste. Atualizar a cada manejo que
passar a funcionar sem internet.

> **Onde fica cada coisa (D-PROD-399, etapa 1c):** no APK novo, as filas de envio, as fotos e os áudios ficam no
> **SQLite** e em arquivos do app; as cópias do servidor (respostas guardadas e listas do mapa) ficam no **IndexedDB**.
> O site e o APK antigo usam só o IndexedDB. O site não baixa nada para usar sem internet: a baixa e a sincronização
> automática são só do app.

## Base (vale para tudo)

| O quê | Como | Decisão |
|---|---|---|
| Abrir o app e continuar conectado | sessão lembrada; até 30 dias desde a última resposta do servidor (voltar o relógio não estende); abre na hora com a sessão guardada e confirma por trás. Passou do prazo: pede internet, e a fila de envio continua guardada | D-PROD-294, D-PROD-401, **D-PROD-692** |
| Servidor de volta depois de uma falha | novas tentativas em 3, 8, 15 e 30 s; ao responder, sincroniza | D-PROD-426 |
| Baixa dos dados | na 1ª abertura (tela de preparo): mapa, cadastros e telas | D-PROD-294, D-PROD-301 |
| Sincronização automática | a leve (envia + só o que mudou) ao abrir, ao voltar ao app ou à internet e a cada 15 min; a completa a cada 12 h ou em "Sincronizar agora" | D-PROD-380 |
| Listas que baixam só o que mudou | lotes, cochos e depósitos, leituras de cocho, eventos de suplementação, pontos, linhas, tarefas, comentários e anexos | D-PROD-309, D-PROD-345, D-PROD-392 |
| Nada some, nada duplica | código único por envio; o registro é gravado no aparelho antes de sair; uma sincronização de cada vez | D-PROD-295, D-PROD-307, D-PROD-308 |
| Registro criado no aparelho com o id definitivo | lote (entrada), cocho, depósito, medição, tarefa, evento de suplementação, área, ponto, linha, setor | D-PROD-308, D-PROD-319, D-PROD-355 |
| Edição com a versão vista (não grava por cima de quem mudou) | lote, cocho, área, ponto, linha, tarefa | D-PROD-316, D-PROD-344, D-PROD-358 |
| Janela "Sincronização" | tudo o que espera envio (motor, fila antiga, fotos), com detalhes, "Tentar de novo" e "Excluir"; quando cada parte foi baixada | D-PROD-301, D-PROD-328 |
| Lista guardada com outro tamanho de página | sem internet, a tela aceita a mesma lista guardada com outro `limit` (a baixa guarda 100, o celular pede 200) | **D-PROD-428** |
| Item de uma parte que saiu do sistema | fica de lado com o motivo; não trava mais a fila antiga | **D-PROD-428** |

## Consultar sem internet

| O quê | Situação conferida em 2026-12-03 |
|---|---|
| Mapa Geral (pastos, lotes, cochos, depósitos, bebedouros, tarefas, linhas) | abre em ~0,3 s com o rebanho todo |
| Resumo do rebanho, pasto com os lotes, detalhe do lote (peso, projeção, origem) | abre |
| Entradas de animais, categorias de manejo, bebedouros | abre |
| Estoque (saldo), locais de estoque, produtos, setores, unidades, marcas, parceiros, bens, abastecimentos | abre desde a D-PROD-428 (antes: "Serviço de dados indisponível" num celular que não tinha aberto a tela com internet) |
| Detalhe do cocho e do depósito | abre (D-PROD-301, D-PROD-303) |
| Satélite | Google: o visto nas últimas 24 h; com a chave do outro provedor de imagens, até 30 dias (D-PROD-294) |

## Gravar sem internet e enviar depois

### Motor de sincronização (código único, ordem, "precisa de atenção")

| Tipo | O que é | Decisão |
|---|---|---|
| `cocho.leitura` | leitura de cocho | D-PROD-296 |
| `cocho.lancamento` | trato do cocho (baixa do depósito + lançamento + fechamento do período anterior); ainda `versao: 1` | D-PROD-296, D-PROD-412 |
| `cocho.cancelamento` | cancelar um trato já enviado | D-PROD-298 |
| `deposito.transferencia` | transferência entre depósitos pelo mapa | D-PROD-296 |
| `deposito.cancelamento-transferencia` | cancelar uma transferência já enviada | D-PROD-298 |
| `tarefa.acao` | iniciar, pausar, retomar, concluir, reabrir, cancelar | D-PROD-398 |
| `tarefa.comentario` | comentário com texto, foto ou áudio | D-PROD-398 |
| `rebanho.comando` | manejos do lote: mover, saída, morte, nascimento, pesar, mudar categoria, identificador (o fechamento do consumo da origem sobe junto, depois da confirmação) | **D-PROD-429** |
| `bebedouro.lancamento` | lançamento no bebedouro; os do mesmo bebedouro sobem na ordem | **D-PROD-691** |
| `atividade.lancamento` | atividade em um ou vários pastos, com ou sem planejamento, com produtos, máquinas e equipe | **D-PROD-691** |
| `maquina.diario` | registro do diário da máquina do serviço, incluindo a troca de implemento e o deslocamento | **D-PROD-691** |
| `maquina.manutencao` | manutenção nova do bem, com peças do estoque; a preventiva já conta no plano enquanto espera envio | **D-PROD-691**, **D-PROD-692** |
| `maquina.abastecimento` | abastecimento novo, do estoque ou de posto externo, sem a revisão do servidor | **D-PROD-691** |

Os cinco da D-PROD-691 aparecem na lista da própria tela com **Aguardando envio**. Enquanto esperam, dá para **excluir**
(sai da fila, nada vai ao servidor) e, no deslocamento aberto, informar a chegada; para mudar outro dado, exclui e lança
de novo. Produto e tanque de até 60 máquinas por fazenda, e as manutenções e os planos delas, descem na baixa completa.

Enquanto espera, o aparelho já mostra o efeito (o cocho com o trato, o saldo do depósito descontado, o histórico com
"aguardando envio", os grupos do rebanho com as cabeças movidas e o aviso "aguardando envio"). Um grupo que nasceu de
um manejo sem internet tem id provisório; o manejo seguinte nele espera o primeiro subir e sai com o id real. Só o **último** de cada sequência se edita ou exclui (D-PROD-311).

### Fila antiga, por cadastro (`offlineEntityRuntime`)

Criação, edição e exclusão gravadas no aparelho e enviadas depois. Os cadastros ligados a ela hoje: aplicação de
medicamento, área de pastagem, bebedouro, categoria, categoria de manejo (criação só com internet), evento
sanitário, fornecedor, grupo de atividade, lançamento, histórico e tipo de tarefa, leitura de cocho (só as de versões
antigas), local de estoque, lote de nota e movimentação de estoque (só edição), lote (entrada de animais; exclusão e
correção só com internet), manejo técnico do rebanho, geografia do mapa (ícone, ponto, linha), marca, medição de
forragem, movimentação do mapa, ponto de suplementação, produto, setor, evento e lote de suplementação,
unidade de medida.

Empresa e permissão continuam abrindo sem internet, mas só gravam com ela (D-PROD-691).

Saíram da lista: tipo de atividade (módulo removido, D-PROD-383) e movimentação pecuária (nunca gravou pela fila).

### Mapa: cadastro no próprio mapa (D-PROD-361 a D-PROD-367)

Criar pasto, ponto e linha (toque, mira ou andando com o GPS), mudar o desenho, mover pontos, editar dados, excluir
ponto e linha simples, régua e GPS. O que foi criado sem internet aparece no mapa na hora (D-PROD-343).

## Precisa de internet

| O quê | Por quê |
|---|---|
| **Editar informação** do grupo do rebanho | comando direto (os outros manejos do lote funcionam sem internet desde a D-PROD-429) |
| Sobras do cocho do destino ao mover | abrem um lançamento novo no cocho; sem internet o formulário não as oferece |
| Cancelar ou excluir uma movimentação do rebanho; corrigir ou excluir uma entrada de animais | só com confirmação do servidor |
| Entrada, saída e ajuste de estoque; transferência com vários produtos | gravação direta, sem fila |
| Excluir pasto ou ponto ligado a cocho, depósito ou bebedouro; importar KML/KMZ | o servidor confere as ligações |
| Editar o que já está no servidor em bebedouro, atividade, diário, manutenção e abastecimento; concluir manutenção ou serviço, escalar máquina, plano de preventiva, cancelar abastecimento | mudam algo que outra pessoa pode ter mudado; o servidor confere na hora |
| Fazendas e permissões (gravar) | configuração da conta: guardada, subiria dias depois por cima da mudança de outra pessoa (D-PROD-691) |
| Números calculados pelo servidor (saldo, fechamento do cocho por cabeças × dias, projeção de peso depois da pesagem, descanso dos pastos) | só atualizam com internet; sem internet o fechamento usa a conta simples, e a posição do rebanho depois de um manejo é a conta do aparelho (D-PROD-429) |
| Histórico de movimentação com o manejo que espera envio | o histórico mostra o que o servidor gravou; o que espera está na janela "Sincronização" |
| Comentários de tarefa nunca aberta com internet | a lista dela não foi baixada |
| Satélite de região nunca vista com internet | política do provedor de imagens |

## Em aberto (ver as decisões citadas)

- **Lotes sem internet, etapa 2:** `cocho.lancamento` na `versao: 2`, fim da janela dos nomes antigos da entrada e subir
  `nativoMinimo` (a etapa 1, os manejos no motor, é a D-PROD-429) — plano em
  [`REBANHO-PASTO-CATEGORIA-ORIGEM-PLANO.md`](./REBANHO-PASTO-CATEGORIA-ORIGEM-PLANO.md) §5.
- **Versão mínima de verdade:** hoje `nativoMinimo` só impede a atualização automática de chegar a um APK antigo; não
  bloqueia o app nem os envios dele, e o servidor não sabe a versão de quem envia (D-PROD-343, "O que ficou").
- **Itens antigos de antes da mudança do rebanho** que nunca subiram (tarefa com `lote_id`, trato com o grupo antigo)
  podem ser recusados ou gravados no grupo antigo.
- **Fila antiga sem código único** em parte dos cadastros (marca, produto, unidade, categoria, bebedouro, fornecedor):
  uma criação cuja resposta se perdeu pode repetir (D-PROD-307, D-PROD-319 etapa 5).
- Achados da D-PROD-311 ainda sem decisão (ordem das datas do cocho no servidor, saldo do aparelho em FIFO e o do
  servidor em FEFO, entre outros) e as etapas 2 e 3 do SQLite (D-PROD-399).

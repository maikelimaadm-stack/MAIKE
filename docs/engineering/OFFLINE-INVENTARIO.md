# Inventário: o que funciona sem internet (app)

Situação em 2026-11-25, depois da D-PROD-311 (só o último da sequência). Atualizar
a cada manejo ligado ao motor.

> **D-PROD-397 (2026-11-30):** no app (APK novo, com os plugins), tudo o que aparece abaixo como "IndexedDB" fica no
> **SQLite** (fila do motor, fila antiga, cópias das listas, respostas guardadas), e fotos e áudios ficam como arquivos
> na pasta do app. O site, os testes e o APK antigo seguem no IndexedDB. Ver `src/lib/armazenamento/`.

## Funciona sem internet

| O quê | Como | Decisão |
|---|---|---|
| Abrir o app e continuar conectado | sessão lembrada + último contexto confirmado | D-PROD-294 |
| Mapa: áreas, lotes, setores, cochos, depósitos, bebedouros | cache do mapa + fundo local | D-PROD-294 |
| Satélite das regiões vistas com internet nas últimas 24 h | cache HTTP do aparelho (Google `max-age`) | D-PROD-294 |
| Consultar listas, detalhes, cadastros, estoque, histórico, tarefas | leituras guardadas (IndexedDB) + baixa na 1ª abertura | D-PROD-294 |
| Ver o que está esperando envio e o que precisa de atenção | ícone no topo + janela "Sincronização" → Envio | D-PROD-295/300 |
| Saber quando cada parte foi baixada e sincronizar na hora | janela "Sincronização" → Dados no celular · Sincronizar agora | D-PROD-301 |
| Abrir detalhe do depósito (saldo, histórico, cochos) | consultas leem do celular (`networkMode: 'always'`) | D-PROD-301 |
| Cadastro que o servidor recusou de vez (fila antiga) | fica retido com o motivo em "precisa de atenção" (Tentar de novo · Descartar); não trava o resto | D-PROD-307 |
| Várias sincronizações juntas (automática, "Sincronizar agora", volta da internet) | uma de cada vez (`vezDaSincronia`); baixa pedida durante outra acompanha a mesma | D-PROD-307 |
| Criar cocho ou lote sem internet e já lançar nele | o registro nasce com o id definitivo do aparelho; a leitura/lançamento espera a criação subir e vai com o mesmo id | D-PROD-308 |
| Envio com internet que cai no meio (ou app fechado) | gravado no aparelho antes de sair; termina depois com o mesmo código, sem duplicar | D-PROD-308 |
| Duas abas abertas no navegador | uma sincroniza de cada vez (`navigator.locks`) | D-PROD-308 |
| Sincronizar lotes, cochos, leituras e lançamentos | só o que mudou desde a última vez (inclusive exclusões); com internet fraca, a tela abre com a cópia em até 6 s e a sincronização termina por trás | D-PROD-309 |

## Grava sem internet e envia depois

### Motor de sincronização (D-PROD-295/296): código único, ordem, "precisa de atenção"

| Tipo | Tela | O que faz no aparelho enquanto espera |
|---|---|---|
| `cocho.leitura` | `FormularioLeituraCocho` | aparece no cocho com "aguardando envio"; excluir tira só do aparelho |
| `cocho.lancamento` (baixa + lançamento + fechamento do período anterior) | `FormularioLancamentoSuplementacao` | aparece como último lançamento do cocho; o período anterior aparece fechado; o saldo do depósito desconta a baixa; a baixa aparece no histórico do depósito (D-PROD-301) |
| `deposito.transferencia` | `FormularioTransferenciaDeposito` | o saldo da origem desconta e o destino ganha o lote; aparece no histórico das duas pontas com "aguardando envio" (D-PROD-301) |

| `cocho.cancelamento` | `CancelarLancamentoCocho` (sem internet) | o lançamento some do cocho; o período que ele fechou reabre; o produto volta ao depósito |
| `deposito.cancelamento-transferencia` | `CancelarTransferenciaDeposito` (sem internet) | as duas pernas somem do histórico; o saldo volta |

Corrigir antes de subir (D-PROD-298): o lançamento do cocho e a transferência que esperam envio têm **Editar** e **Excluir** (no cocho, no depósito e na janela "Sincronização"); a leitura de cocho tem **Excluir**. Nada disso deixa rastro no banco. Desde a D-PROD-311, só o **último** de cada sequência (o mais recente do cocho, ou do mesmo estoque) se edita ou exclui; a tela diz qual excluir antes.

### Fila antiga por entidade (`offlineEntityRuntime`)

Grava no aparelho sem internet e, desde a D-PROD-295, **é enviada** (antes
guardava e nunca enviava). Sem código único no servidor: se a resposta de uma
criação se perder, ela pode repetir. Cada entidade sai daqui quando passar para
o motor.

Entidades com criação, edição ou exclusão pela fila: aplicação de medicamento,
área de pastagem (criar/editar), tipo de atividade, bebedouro (e alertas,
histórico, sanidade), categoria, empresa, evento sanitário, fornecedor, leitura
de cocho (só as gravadas por versão anterior do app), local de estoque, lote (exclusão só com internet), manejo técnico do
rebanho, geografia do mapa, marca, medição de forragem, movimentação do mapa,
movimentação pecuária, permissão, ponto de suplementação, produto, setor
(criar/editar), evento e lote de suplementação, grupo de atividade, histórico e
lançamento de tarefa, tipo de tarefa, unidade de medida. Categoria de manejo:
criação só com internet. Lote de nota e movimentação de estoque: só edição.

## Precisa de internet

| O quê | Por quê |
|---|---|
| Entrada, saída e ajuste de estoque; motivos | gravação direta, sem fila |
| Manejos de gado por comando (movimentação, junção, baixa, rebanho) | comandos com `operation_id`, gravação direta |
| Exclusão de lote, de categoria de manejo e o que exige elegibilidade | só com confirmação do servidor |
| Números calculados pelo servidor (saldo, posição do rebanho depois de um manejo) | só atualizam com internet |
| Satélite de região nunca vista com internet | política do Google |

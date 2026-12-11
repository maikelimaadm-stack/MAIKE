# SYNC-TIRA-APAGADOS — o aparelho tira o que não existe mais no servidor (D-PROD-557)

**Data:** 2026-12-11 · **Tipo:** configuração (sem mudança visual) · **Decisão:** D-PROD-557

## Pedido

O dono apagou pelo banco as atividades e os lançamentos de estoque da empresa dele, para começar do zero. No banco ficou tudo zerado, mas as tarefas continuaram aparecendo no aparelho: "pelo aparelho ele deveria pegar a sincronização também".

## Causa

A sincronização incremental (D-PROD-309/345) só sabe que um registro saiu quando há uma linha de exclusão no histórico (`AuditLog`, `acao = 'delete'`). Registro apagado direto no banco não deixa essa linha, então o `GET /…/mudancas?desde=` nunca o devolve em `excluidos`, e a cópia guardada no aparelho fica com ele para sempre (até sair da conta).

## O que mudou

- **Servidor:** cada recurso com sincronização incremental ganha `POST /…/mudancas/conferir` com `{ ids: [...] }` (até 2000 ids, cada um `[A-Za-z0-9_-]{1,64}`). A resposta é `{ ausentes: [...] }`: os ids que não existem mais **para o tenant de quem pediu** (de outro tenant também volta ausente; nada vaza). Recursos: lotes, pontos de suplementação, leituras de cocho, lançamentos de tarefa, comentários e anexos de tarefa, eventos de suplementação, pontos de referência e linhas geográficas (`conferirExistentes` em `backend/src/shared/sincronizacao/mudancasIncrementais.js`).
- **Aparelho (`src/lib/offline/sincronizacaoIncremental.js`):** depois de juntar as mudanças, confere os ids que **já vieram do servidor** antes (os da cópia guardada) e tira da lista os que voltaram em `ausentes`. Lançamento local que ainda não subiu nunca entra na conferência: ele mora na fila de pendências, não na cópia das respostas do servidor, então não tem como sumir.
- **Sem a rota, com erro ou sem rede:** a lista fica exatamente como estava (nada some por engano).
- **Custo:** lista de até 20000 itens confere a cada sincronização; maior que isso, no máximo a cada 6 horas (`conferido_em` guardado junto da cópia, `respostasOffline.js`).
- Igual no app (iPhone e Android) e no site (R14/R15): o mesmo cliente HTTP (`nativeHttpClient.js`) serve os dois.

## Testes

- `tests/smoke/sincronizacaoIncremental.test.js`: SI-12 (dois registros somem sem histórico e um novo entra: a lista fica só com o novo e o que continua; uma conferência só, com os ids guardados) e SI-13 (servidor sem a rota: nada some). SI-10 e SI-11 passam o `init` do pedido adiante.
- `backend/tests/sincronizacaoIncremental.test.mjs`: MU-10 (apagado direto no banco, id de outro tenant e id que nunca existiu voltam em `ausentes`; o que existe não) e MU-11 (id inválido, ids demais e corpo sem `ids` dão 400; sem login, 401).

## Fora desta PR

- Os dados da empresa do dono já foram apagados (com backup no schema `backup_2026_12_11`); depois do merge, a próxima sincronização do aparelho tira as tarefas que sobraram. Nada foi escrito no histórico para isso.

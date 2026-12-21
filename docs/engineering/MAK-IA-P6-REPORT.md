# MAK IA — P6: tarefas longas no servidor (D-PROD-629)

**Fase:** P6 do pacote MAK IA (06_Entregas). **Base:** `main @ ddc5b99`. **Migração:** `20270101100000_mak_tarefas` (EXPAND, tabela nova), **não aplicada em produção**. **Chamada paga:** nenhuma.

## O que existia

- Automações (D-PROD-591): regras que rodam pelo agendador (pg_cron a cada 5 min chama `/automacoes/rodar`), com `FOR UPDATE SKIP LOCKED` e aviso com chave única. Servem para alerta determinístico e continuam iguais.
- Não havia fila de trabalho pedido por uma pessoa (relatório longo, com retomada).

## O que entrou

| Peça | Como |
|---|---|
| Tabela | `TarefaAssistente`: dono, empresa, tipo, parâmetros, chave, cursor, resultado, tentativas, `lease_ate`, prazo; RLS como as outras; CHECK do estado |
| Pedido | `POST /assistente/tarefas`; repetido devolve a mesma tarefa (chave por pessoa, empresa, tipo e parâmetros) |
| Worker | mesma passada do agendador; pega com SKIP LOCKED; 5 páginas de 200 por tarefa; cursor salvo a cada página; reserva conferida em toda gravação |
| Cancelar | `POST /assistente/tarefas/:id/cancelar`; quem estava processando perde a reserva e não grava |
| Leitura | central de eventos com a permissão de agora do dono; dono inativo falha |
| Chave | `MAK_IA_JOBS_ENABLED=true` + tabela; sem isso, 503 e o agendador não faz nada |

## Evidência (local, PostgreSQL real, sem IA)

`backend/tests/assistenteTarefasP6.test.mjs` — 11/11:

1. Pedido: tipo, período (até 366 dias) e tipos de evento conferidos; chave estável.
2. Soma por página por tipo e módulo; evento depois do fim fica de fora.
3. Desligado: 503 e passada vazia.
4. Pedido repetido devolve a mesma tarefa; outra pessoa não vê nem cancela; resultado real pela central de eventos.
5. Worker cai na página 3: na passada seguinte retoma do cursor; cada evento contado uma vez; páginas 0 e 1 não são relidas.
6. Relatório maior que uma passada volta a pendente e termina na seguinte.
7. Dois agendadores ao mesmo tempo: a tarefa é pega uma vez só.
8. Reserva válida não é retomada; reserva vencida é.
9. Cancelada no meio da passada: estado cancelada, sem resultado; pedir de novo recomeça do zero.
10. Provedor de IA desligado: termina igual. Prazo vencido: expirada. Dono inativo: falhou.
11. `/automacoes/rodar` roda as tarefas na mesma passada.

Testes de ordem das migrations e do SQL Editor: 64/64 com a tabela nova.

## Não feito nesta fase

- O chat ainda não pede tarefa sozinho (sem ferramenta para a IA); o pedido é pela rota. Liga junto com a OpenAI no piloto.
- Exportação de arquivo: não há; o resultado fica na tarefa.

## Ordem de produção

1. GO do proprietário para aplicar a migração (só a tabela nova).
2. Merge (o código funciona sem a tabela).
3. Ligar `MAK_IA_JOBS_ENABLED=true` quando quiser usar.

## Reversão

Apagar `MAK_IA_JOBS_ENABLED`. Reverter o commit. Reversão da tabela escrita no arquivo da migração.

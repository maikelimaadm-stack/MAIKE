# App de campo de referência × MAIKE — Tarefas e Offline (FATIA 1, D-PROD-388)

**Data:** 2026-11-30 · **Decisão:** [D-PROD-388](./DECISIONS.md) · **Branch:** `claude/bold-hypatia-xvovry` (ramo de teste do proprietário) · **Código de produto:** nenhum

> **Como a referência foi usada.** Só o FUNCIONAMENTO (fluxos, estados, regras, o que sincroniza). Nada copiado: nem
> código, nem textos literais, nem ícones, cores ou layout. Nenhuma chave do APK foi usada. O APK e o que foi extraído
> dele ficaram fora do repositório. Base: o app de campo de referência, versão 2.0.8 (React Native/Expo SDK 55, expo-sqlite com Drizzle, Hermes);
> as strings foram lidas pela tabela de strings do Hermes; o banco local pelos `CREATE TABLE` e migrations.

## 1. Resumo

- **Tarefas:** a referência é simples e boa no campo (abas por estado, iniciar/pausar/finalizar, comentários e anexos com
  áudio, avisos, tarefa criada pela leitura de cocho). O MAIKE tem o local no mapa, fotos offline, histórico e versão
  conferida, mas falta: pausa, reabrir, cancelar com motivo, comentários, áudio, mais de um responsável, prazo com hora,
  tempo trabalhado, avisos e tarefa que nasce sozinha. E hoje **só o administrador grava tarefa no servidor**.
- **Offline:** o MAIKE já está ACIMA em envio seguro (operation_id, fila com "precisa de atenção", recusa por versão,
  ordem por dependência, envio sem duplicar). A referência está acima na **apresentação**: aviso do topo com a última
  sincronização, selo e filtro "não sincronizado" em toda lista, etapas nomeadas no primeiro acesso, aviso do que não
  aparece sem internet, versão obrigatória e anexo para ver sem internet.

## 2. Tarefas

| Ponto | Referência tem | MAIKE tem (hoje) | Falta no MAIKE | Fatia |
|---|---|---|---|---|
| Estados | Pendente · Em execução · Finalizado · Com impedimento (= pausada). Sem "cancelada" no app | Pendente · Em Andamento · Concluída · Cancelada (`lancamentoTarefaService.js:42`) | Pausada; vocabulário único "Em andamento" | 2 |
| Transições | Iniciar, Pausar, Retomar, Finalizar, Voltar para execução, Excluir | Só no app (`DetalhesTarefaMapa.jsx:271-280`); o servidor aceita qualquer status num PATCH | Regras no SERVIDOR; Pausar/Retomar; Reabrir com motivo; Cancelar com motivo | 2 |
| Lista | Abas por estado + "Todas"; busca; "Minhas tarefas"; selo ATRASADA; nº de anexos e comentários | `ResumoTarefasMapa`: Abertas/Concluídas, contadores, atrasada (só por dia), "aguardando envio" | Abas Pendentes/Em andamento/Concluídas; busca; Minhas/Todas; filtro por responsável e prazo; contadores de comentários e anexos | 3 |
| Campos | título, descrição, prazo com hora, 1 responsável, estado inicial, "notificar em" (horas/dias/semanas), local texto | título (só ele obrigatório), tipo, prioridade, setor, pasto/lote/cocho, ponto no mapa, prazo SÓ data, 1 responsável | Prazo com hora; mais de um responsável (melhor que a referência) | 2 |
| Anexos | foto (câmera/galeria) e ÁUDIO gravado com nome; limite por arquivo | fotos (câmera/galeria), reduzidas, guardadas offline, 3,5 MB por tarefa | Áudio com nome e duração; anexo em comentário | 2–3 |
| Comentários | tabela própria, tela própria, autor | nenhum ("Comentário" é só um evento não usado) | Tabela de comentários (texto, foto, áudio, autor) | 2–3 |
| Histórico | não tem (só avisos do servidor) | `HistoricoLancamentoTarefa` gravado na mesma transação; SEM autor | Autor do evento; eventos de prazo, responsável, comentário e anexo | 2 |
| Tempo trabalhado | não tem | não tem | Somar "Em andamento" descontando pausas, a partir dos eventos (melhor que a referência) | 2 |
| Atrasada | calculada no aparelho (prazo × agora) | calculada por DIA no aparelho | Regra única (servidor e app) com hora | 2–3 |
| Tarefa automática | leitura de cocho: "precisa limpar/manutenção" + responsável → o servidor cria a tarefa e a leitura guarda o id | nenhuma | Oferecer a tarefa já preenchida na leitura de cocho e no bebedouro, sem duplicar aberta | 4 |
| Avisos | atribuiu você, removeu você, moveu para…, prazo alterado, comentou, anexou, atrasada; tabela local de avisos | só toasts e o aviso Android de "esperando envio" (D-PROD-346) | Central de avisos (sininho) gerada pelos eventos | 4 |
| Permissões | ações por perfil; "sem permissão para ver tarefas/comentários" | escrita de tarefa = `porAcessoTotal` (`guardasRotas.js:248`): o peão NÃO grava | Permissão própria: o responsável age na sua tarefa; quem gerencia, em todas | 2 |
| Idempotência | upsert por id do servidor | id gerado no aparelho + versão (`versao_esperada`) | Ações novas com `operation_id` no motor | 2–3 |
| Offline das tarefas | SQLite com `is_synced`, ids temporários, exclusão lógica | fila antiga de cadastros + fotos guardadas (D-PROD-324/330/386) | Ações, comentários e áudio pelo motor | 3 |

## 3. Offline e sincronização

| Ponto | Referência tem | MAIKE tem (hoje) | Falta no MAIKE | Fatia |
|---|---|---|---|---|
| Registro local | id local, `remote_id`, `is_synced`, criado/atualizado/`deleted_at` (exclusão lógica) em toda tabela | cópias por lista no IndexedDB + fila de cadastros + motor com `operation_id` | Envelope único por registro → proposta SQLite | 6 |
| Envio seguro | upsert sem tela de recusa; sem contagem de pendentes | motor com `operation_id`, ordem por dependência, recuo 5 s→10 min, "precisa de atenção" com Tentar/Excluir, 409 de versão | — (o MAIKE está acima) | — |
| Primeiro acesso | etapas nomeadas (fazendas, usuários, áreas, culturas… tarefas…), "só no primeiro acesso, não feche o app" | `PreparoDoApp` com 3 etapas (Mapa, Cadastros, Telas) e %; "Tentar de novo" recomeça tudo | Etapa pelo nome do que está baixando; retomar de onde parou | 5 |
| Aviso do topo | banner com "Sincronizar agora" (envia e depois busca) e "Última sincronização: data às hora" | ícone com contador; a hora só dentro da janela "Sincronização" | Hora da última sincronização à vista; "Sincronizar agora" no aviso | 5 |
| Sincronização incompleta | "sincronização incompleta" pedindo para tocar de novo | "X de Y não vieram" por parte (Mapa/Cadastros/Telas) | Dizer QUAIS listas falharam e tentar só elas | 5 |
| Sem internet | aviso do que não aparece e que os lançamentos continuam salvos | só o ícone (sem aviso, de propósito) | Aviso curto e claro | 5 |
| Selo e filtro "não enviado" | em toda lista lançável; aba de filtro | selo em tarefas, cocho, depósito, fotos e no mapa; não nas listas de cadastro; nenhum filtro | Selo em todas as listas lançáveis + filtro "Só não enviados" | 5 |
| Sair / trocar de fazenda | sair: tenta enviar e avisa que perde; trocar: só o rascunho | sair: tenta 20 s e avisa (D-PROD-350); trocar de fazenda: nada | Aviso com a contagem e "Enviar agora" também ao trocar de fazenda | 5 |
| Anexos | guardados até subir; limite 5 MB por arquivo; "baixar" para ver sem internet | fotos guardadas até a resposta do servidor; limite por tarefa; sem baixar para ver offline | Baixar os anexos de uma tarefa; limite com aviso para áudio | 5 |
| Versão obrigatória | "há uma versão nova; atualize para continuar" | atualização OTA + `nativoMinimo` (só pula o pacote); aviso opcional | Bloqueio abaixo da versão mínima, com o botão de atualizar | 5 |
| Envio em segundo plano | não (só ao abrir, reconectar e tocar) | ao reconectar, voltar ao app, sair, a cada 60 s, 1,5 s depois de gravar; aviso Android com o app fechado | — (o MAIKE está acima) | — |
| Banco local | SQLite (expo-sqlite, WAL, 26 migrations) | IndexedDB; SQLite = "Etapa 2" da D-PROD-380 (antes da produção, ainda não autorizada) | Proposta (ADR), sem implementar | 6 |

## 4. O que muda no plano (achados do levantamento)

1. **Permissão (Fatia 2, novo e prioritário):** hoje só quem tem acesso total grava tarefa no servidor. Sem isso o peão
   não consegue iniciar nem concluir a tarefa dele. A Fatia 2 cria a regra: o responsável age nas suas tarefas; quem
   gerencia (permissão da tela de tarefas) age em todas; excluir de vez continua com quem tem permissão de excluir.
2. **Regras de estado no servidor (Fatia 2):** hoje qualquer PATCH muda qualquer status. As ações viram comandos
   próprios (iniciar, pausar, retomar, concluir, reabrir, cancelar) com a regra no servidor, `operation_id` e versão.
3. **Um só responsável na referência:** o pedido de "1 ou mais responsáveis" fica (é melhor que a referência).
4. **Pausa = impedimento na referência:** a pausa do MAIKE pede um motivo opcional ("por que parou").
5. **"Notificar em" da referência:** entra na Fatia 4 como aviso "vence em breve" (sem campo novo no formulário).
6. **Histórico sem autor:** a Fatia 2 grava quem fez cada evento.
7. **Ações das tarefas vão para o motor (Fatia 3):** hoje a tarefa usa a fila antiga de cadastros. As ações novas e os
   comentários usam o motor (`operation_id`, "precisa de atenção"); a criação e a edição seguem na fila atual nesta
   missão (já sem duplicar, pelo id do aparelho), para não abrir duas frentes de risco.

## 5. Fontes

- MAIKE: `backend/prisma/schema.prisma` (LancamentoTarefa `:1231-1286`, HistoricoLancamentoTarefa `:1291-1312`),
  `backend/src/modules/lancamentosTarefa/*`, `src/components/mapa/{TarefasMapaPanel,DetalhesTarefaMapa,FormularioTarefaMapa,HistoricoTarefaPanel}.jsx`,
  `src/components/tarefas/ResumoTarefasMapa.jsx`, `src/lib/offline/*`, `src/components/offline/*`, `OFFLINE-INVENTARIO.md`,
  D-PROD-295 a 386.
- Referência: APK do app de campo de referência (fora do repositório).

# Relatório — Tarefas no app: ações, comentários com áudio, lista e cadastro (D-PROD-396, FATIA 3 de 6)

**Data:** 2026-11-30 · **Decisão:** [D-PROD-396](./DECISIONS.md) · **Missão:** tarefas no padrão do app de campo
([levantamento](./REF-APP-CAMPO-TAREFAS-OFFLINE.md), D-PROD-391; [servidor](./MAIKE-TAREFAS-SERVIDOR-D392-REPORT.md),
D-PROD-392) · **Migration:** nenhuma · **APK:** precisa de APK novo (permissão do microfone)

## Pedido

O proprietário: "vamos iniciar então". É a parte 3 do plano: as telas do app usam o servidor da parte 2. O teste vai
pelo APK de teste dele.

## O que mudou

### Tela da tarefa
- **Botões de ação** (`AcoesTarefa.jsx`) por situação:
  - **Pendente:** Iniciar.
  - **Em andamento:** Concluir e Pausar.
  - **Pausada:** Retomar e Concluir.
  - **Concluída:** Reabrir.
  - Fora a Concluída, "Cancelar tarefa" fica discreto embaixo.
- **Quem vê os botões:** só quem pode agir na tarefa, ou seja, quem gerencia ou um dos responsáveis.
- **Texto que cada ação pede:**
  - Iniciar e Retomar: um toque, sem pedir nada.
  - Pausar: "Por que parou? (opcional)".
  - Concluir: "O que foi feito?" (obrigatório) e fotos.
  - Reabrir e Cancelar: o motivo (obrigatório).
- **Aviso depois do toque:** "Feito" com internet; "Salvo no aparelho, envia quando tiver internet" sem internet.
- **Botões antigos:** saíram o "Registrar evento" e o "Concluir" antigos, que mandavam o status no PATCH. O recado
  livre agora é comentário.
- **O que a tela mostra:** tempo trabalhado (anda a cada minuto quando em andamento), todos os responsáveis, prazo com
  hora e o selo ATRASADA.
- **Comentários** (`ComentariosTarefa.jsx`):
  - texto, foto (câmera ou galeria, reduzida como as outras) e **áudio gravado no microfone**: toca para começar, toca
    para parar, até 3 minutos e 2 MB;
  - até 3 anexos por comentário; o comentário ainda não enviado aparece com "Aguardando envio";
  - excluir anexo só para o autor ou quem gerencia, e só com internet.
- **Gravador** (`useGravadorDeAudio.js`): usa o formato de áudio que o aparelho aceita. As mensagens de erro são
  claras: "Libere o microfone nas configurações do celular" e "Este aparelho não grava áudio aqui. Atualize o app.".
- **Histórico:** mostra "Por: Fulano", os eventos novos e as ações ainda no aparelho, com "Aguardando envio".

### Lista e cadastro
- **Abas:** Pendentes · Andamento (com as pausadas, que levam o selo "Pausada") · Concluídas · Todas, com o número de
  tarefas em cada.
- **Filtros:** busca pelo título e pela descrição, e a chave "Minhas tarefas" / "Todas". A aba e o filtro ficam
  guardados no aparelho.
- **Selos:** ATRASADA, contando a hora do prazo; prazo com hora; ícones com o número de comentários e de anexos.
- **Cadastro:** hora do prazo (opcional) e **vários responsáveis** (até 10, com ✕ para tirar).
  - O primeiro responsável continua indo em `responsavel_id`, para o app antigo.
  - Ao editar uma tarefa antiga, a lista de responsáveis só vai se a pessoa mexer nela, para não apagar os outros.
- **Situação:** saiu a troca de situação do cadastro. A tarefa nasce Pendente e muda só pelos botões.

### Sem internet
- **Ações** (tipo `tarefa.acao` no motor):
  - com internet vão direto; sem internet ficam na fila do aparelho e saem depois, com o mesmo código, sem duplicar;
  - as ações da mesma tarefa saem na ordem em que foram feitas;
  - a lista, a tela e o mapa já mostram a situação nova (a tarefa concluída sai do mapa na hora);
  - a ação espera a criação e a edição da tarefa que ainda estão na fila antiga de cadastros (gancho `esperar` do
    motor), porque a edição leva a versão que a pessoa viu.
- **Comentários** (tipo `tarefa.comentario`, com o id gerado no aparelho):
  - são **independentes**: um comentário recusado (por exemplo, áudio grande demais) não trava os botões da tarefa;
  - a lista de comentários fica guardada no aparelho, para ver sem internet, nas tarefas abertas ao menos uma vez.
- **Conferência no aparelho:** a transição e o texto obrigatório são conferidos antes de entrar na fila, com as mesmas
  regras do servidor (o teste compara as duas tabelas).
- **Mapa:** a tarefa pausada continua no mapa, porque não terminou.

### Android
- `RECORD_AUDIO` e `MODIFY_AUDIO_SETTINGS` no manifesto. A ponte do app já pede a permissão do microfone quando a tela
  pede.
- **Precisa de APK novo:** só a atualização da parte web não traz a permissão.

## Testes
- Novos:
  - `tarefasRegrasD396` (7): regras iguais às do servidor;
  - `tarefasAcoesOfflineD396` (11): com e sem internet, ordem, recusa, criação e edição na fila antiga, comentário
    independente, sem aplicar duas vezes;
  - `telaTarefaD396` (34);
  - `listaTarefasD396` (14).
- Ajustados, porque o comportamento mudou de propósito: `detalhesV12Tarefa`, `tarefasMapaPadrao`, `versaoNaTarefaD358`,
  `tarefasResumoMapa`, `tarefaFormularioSimples`, `tarefaJanelaUnica`, `tarefaFotoOfflineCaminhoTodo`.
- Suíte smoke completa, lint e gates: ver o PR.

## Para funcionar no celular
1. O servidor da parte 2 (D-PROD-392, PR #478) precisa estar no ar, porque o APK de teste fala com o servidor de
   produção. O banco já foi atualizado em 2026-11-30.
2. Instalar o APK de teste novo, por causa do microfone.

## Limites conhecidos
- Comentários sem internet: só aparecem os das tarefas abertas ao menos uma vez com internet. Não há download prévio
  de todos.
- Com internet e uma edição ainda na fila antiga, a ação espera a próxima sincronização, em até cerca de 60 s.
- Editar e Excluir somem para quem não gerencia ou não pode excluir. Enquanto as permissões carregam, ficam escondidos
  por um instante.

## Próximo
Parte 4 (tarefas automáticas e avisos), parte 5 (melhorias no modo sem internet), parte 6 (proposta do banco no celular)
e a parte 2b (sai a coluna antiga do responsável, com o GO do proprietário).

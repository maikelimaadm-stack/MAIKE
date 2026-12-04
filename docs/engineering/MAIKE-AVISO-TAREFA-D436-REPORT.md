# Aviso de tarefa nova no celular — relatório (D-PROD-436)

**Data:** 2026-12-04 · **Missão:** notificação "igual de banco" quando a pessoa é incluída como responsável em uma tarefa, para teste no APK de teste, sem serviço externo.

## O que foi feito

| Parte | Arquivo | O quê |
|---|---|---|
| Servidor | `backend/src/modules/lancamentosTarefa/tarefaAvisosService.js` | `GET /lancamentos-tarefa/avisos?desde=`: inclusões como responsável na janela, tarefas abertas, máx. 20 |
| Servidor | `tarefaComentarioRepository.js` | `listarInclusoesComoResponsavel` (tenant e pessoa do `auth_context`) |
| Android | `AvisoDeTarefaWorker.java` | Confere a cada ~15 min (só com internet, mesmo com o app fechado) e mostra a notificação |
| Android | `AvisoDeEnvioPlugin.java` | `configurarAvisoDeTarefas` / `pararAvisoDeTarefas`; conferência imediata |
| App | `src/lib/app/avisoDeTarefas.js` | Passa a sessão "Manter conectado" ao Android; uma conferência por minuto com o app aberto; desliga sem sessão |
| App | `src/apis/_core/nativeHttpClient.js` | `credencialDoAvisoNativo()` — a única porta do Bearer |

## Como testar

1. Instalar o APK de teste desta versão e entrar com **"Manter conectado"** marcado. Permitir as notificações.
2. Abrir o app uma vez (a primeira conferência só marca o ponto de partida).
3. No site, lançar uma tarefa com você como responsável.
4. App aberto ou minimizado: aparece em até ~1 minuto. App fechado: em até ~15 minutos.

## Limites (fase de teste)

- Não é instantâneo; economia de bateria agressiva ou "Forçar parada" param até abrir o app.
- Quem lança para si mesmo também recebe (de propósito, para o teste).
- O toque abre o app, ainda não a tarefa.
- Só funciona depois do merge na `main` (o APK de teste fala com a API de produção).

## Verificação

- `backend/tests/avisoDeTarefaD436.test.mjs` — passou localmente (PostgreSQL real).
- `tests/smoke/avisoDeTarefaD436.test.js` — passou.
- `gate:native-api` — passou.

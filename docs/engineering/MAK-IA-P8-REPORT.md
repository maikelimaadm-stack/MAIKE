# MAK IA — P8: conversa ao vivo em piloto restrito (D-PROD-631)

**Fase:** P8 do pacote MAK IA (06_Entregas). **Base:** `main @ 71abc68`. **Migração:** nenhuma. **Chamada paga:** nenhuma (só fetch falso).

## O que entrou

| Peça | Como |
|---|---|
| Abrir | `POST /assistente/realtime/sessao` com a oferta SDP; o servidor negocia em `/v1/realtime/calls`; o app recebe só a resposta SDP e um id local |
| Quem | `MAK_IA_REALTIME_ENABLED=true` + OpenAI ligada + pessoa em `MAK_IA_REALTIME_PILOTO` |
| Efeitos | nenhum: sessão sem ferramentas, não lê nem grava dados |
| Corte | prazo por sessão; agendador encerra vencidas; bloqueio encerra todas; reconexão e troca de empresa encerram a anterior; limite por conta |
| Encerrar | `POST /assistente/realtime/sessao/:id/encerrar` (só a dona), com hangup remoto |
| Custo | prazo inteiro no teto de 30 dias na abertura; não conta como pergunta |

## Aceite

- Sem segredo no aparelho: a chave só no servidor; o id da chamada da OpenAI não vai ao app.
- Sem escrita pela sessão: sem ferramentas (teste confere `tools: []` e `tool_choice: none`).
- Corte validado: prazo e bloqueio encerram pelo agendador com hangup remoto (teste).
- Interromper a voz não mexe em cartão: a sessão ao vivo não cria cartão; os cartões seguem pelo chat (P5).

## Evidência (local, PostgreSQL real, OpenAI falsa)

`backend/tests/assistenteRealtimeP8.test.mjs` — 10/10. Testes do assistente e das automações: 206/206. `tsc` limpo, gates ok.

## Fica para depois

- Botão de conversa ao vivo no app (WebRTC no aparelho, barulho, fone e Bluetooth): só quando o piloto for ligado.
- Leitura de dados pela voz ao vivo: depois de medir sessão e custo no piloto.

## Para ligar (pede GO)

`MAK_IA_OPENAI_ENABLED=true` + `OPENAI_API_KEY` + `MAK_IA_REALTIME_ENABLED=true` + `MAK_IA_REALTIME_PILOTO=<login>`.

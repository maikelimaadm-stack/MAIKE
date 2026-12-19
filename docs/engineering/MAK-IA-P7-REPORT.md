# MAK IA — P7: áudio curto e voz do aparelho (D-PROD-630)

**Fase:** P7 do pacote MAK IA (06_Entregas). **Base:** `main @ d2bed45`. **Migração:** nenhuma. **Chamada paga:** nenhuma (só cliente falso).

## O que existia

- `/assistente/voz` (D-PROD-605/606): Google Chirp 3 HD, Gemini opcional; sem `GOOGLE_TTS_API_KEY` responde 503 e o cliente fala com a voz do aparelho.
- O microfone do app usa o reconhecimento do aparelho e manda texto.

## O que entrou

| Peça | Como |
|---|---|
| Provedor da voz | `MAK_IA_VOZ_PROVEDOR`: `google` (padrão), `openai`, `aparelho`; um por vez, nunca em paralelo |
| Voz OpenAI | `gpt-4o-mini-tts`, MP3 em base64, mesma rota e formato; não precisa de chave Google |
| Transcrição | `POST /assistente/transcrever`, áudio até 1 MB, devolve só o texto; `MAK_IA_TRANSCRICAO=openai` |
| Cota | limites do chat antes; custo estimado no teto de 30 dias depois; não conta como pergunta |
| Privacidade | áudio e texto fora do banco e do log |

## Aceite

- Microfone desligado ou transcrição desligada: 503 claro, o texto do chat segue igual (nenhuma rota do chat mudou).
- Cota: teto atingido recusa antes da chamada paga (teste).
- Sem áudio em log: só números no `AuditLog` (teste confere que o texto falado não vai ao banco).
- Sem `GOOGLE_TTS_API_KEY` com `openai` ou `aparelho`: funciona (teste).

## Evidência (local, PostgreSQL real, OpenAI falsa)

`backend/tests/assistenteVozP7.test.mjs` — 10/10. Testes do assistente: 261/261. `tsc` limpo.

## Para ligar (pede GO)

`MAK_IA_OPENAI_ENABLED=true` + `OPENAI_API_KEY` + `MAK_IA_VOZ_PROVEDOR=openai` (e, se quiser, `MAK_IA_TRANSCRICAO=openai`). O app ainda não chama a transcrição; isso fica para quando ela for ligada.

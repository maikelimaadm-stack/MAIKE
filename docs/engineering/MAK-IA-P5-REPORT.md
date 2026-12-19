# MAK IA — P5: prévia e confirmação (D-PROD-628)

**Fase:** P5 do pacote MAK IA (06_Entregas). **Base:** `main @ f79e769`. **Migração:** nenhuma. **Chamada paga:** nenhuma.

## O que o P5 pede

Ativar formato e prévia no caminho novo depois do P2 e do P3; corrigir token antigo, revisão, validade, conflito,
efeito secundário e recibo; manter o cartão. Aceite: um efeito por operação lógica, validação negativa do cartão
anterior, nenhum lançamento por comando do modelo sozinho.

## O que existia (inventário)

- Vale HMAC de 15 min com pessoa, tenant, empresa, operação, URL e corpo; `operation_id` novo por cartão.
- Confirmar relia o vale e a permissão e chamava a rota real; o `operation_id` tornava o segundo toque idempotente
  **na rota**. Não havia como revogar um vale antes de vencer: um cartão corrigido continuava confirmável em outra aba.
- Cancelar no app só mudava a tela.

## O que mudou

| Ponto | Antes | Agora |
|---|---|---|
| Cartão corrigido | o antigo seguia válido por 15 min | revogado no servidor quando a correção gera cartão novo da mesma operação |
| Cancelar | só na tela | `POST /assistente/lancamentos/cancelar`; vale para qualquer aba ou aparelho |
| "não confirma" | a IA respondia, o cartão seguia válido | o servidor revoga os pendentes da conversa |
| Conversa nova | apagava as falas; vale seguia válido | revoga os pendentes antes de apagar |
| Dois toques ao mesmo tempo | dependia da rota | reserva com trava no banco; o segundo vê "em andamento" ou recebe o já lançado |
| Timeout depois de gravar | sem registro | resultado incerto; repetir usa o mesmo `operation_id` |
| OpenAI | só leitura | prepara cartões atrás de `MAK_IA_WRITE_ENABLED` (desligada); sem ferramenta de confirmar |

O estado mora no `AuditLog` (entidade `AssistenteCartao`), com o índice `cliente_id, entidade, entidade_id` que já
existe. Nenhum leitor do `AuditLog` (eventos, sincronização, uso) lista essa entidade.

## Evidência (local, PostgreSQL real, provedores falsos)

`backend/tests/assistenteCartoesP5.test.mjs` — 11/11:

1. Livro puro: revogado vence pendente; lançado é final; reserva vence em 90 s e vira incerto.
2. Duas abas confirmando ao mesmo tempo: uma entrada no estoque; o terceiro toque devolve `ja_lancado` sem chamar a rota.
3. "lança 40 kg" → "não, 50 kg": o cartão de 40 é recusado (`ASSISTENTE_CARTAO_REVOGADO`), o de 50 grava; o vale antigo não volta na conversa.
4. Pedido novo sem correção (ureia e depois sal): os dois gravam.
5. Cancelar no cartão, "não confirma" e conversa nova: todos recusados no Confirmar; vale mexido ou já lançado não cancela.
6. Papel revogado entre preparar e confirmar: 403, nada gravado, livro limpo.
7. Rota grava e cai: estado incerto; repetir usa o mesmo `operation_id`; uma entrada só.
8. Chave: escrita só com leitura + `MAK_IA_WRITE_ENABLED`; nenhuma ferramenta de confirmar; chamada a `confirmar_lancamento` recusada.
9. Prévias rodam depois das leituras, uma de cada vez, na ordem pedida.
10. OpenAI prepara o cartão; o vale não aparece no que vai ao provedor; Confirmar grava uma vez.
11. Sem a chave, ou com "só consulta… não lança nada", as ferramentas de prévia não vão ao provedor.

Suíte do assistente, conhecimento e descoberta: 189/189. Typecheck do servidor sem erro; gate de tipos sem regressão; lint limpo.

## Não feito nesta fase

- Offline: o Confirmar já é só online (o app não põe na fila); não houve mudança.
- Ligar a escrita na OpenAI em produção: precisa da chave, do modelo e do preço na Vercel e do GO do proprietário.

## Reversão

Apagar `MAK_IA_WRITE_ENABLED`. Reverter o commit: o livro no `AuditLog` fica e não afeta nada.

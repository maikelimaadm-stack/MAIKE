# MAK IA — P9: cotações e canais (D-PROD-632)

**Fase:** P9 do pacote MAK IA (06_Entregas). **Base:** `main @ 360c0fe`. **Migração:** nenhuma. **Mensagem real:** nenhuma (só sandbox).

## O que entrou

| Peça | Como |
|---|---|
| Pedido | `POST /assistente/cotacoes`: itens, validade, canal, fornecedores; uma minuta por fornecedor, sem concorrentes |
| Aprovação | `POST /assistente/cotacoes/:id/aprovar` (só quem criou, `operation_id`); repetir não reenvia |
| Consentimento | `POST /assistente/cotacoes/consentimento` (aceito ou revogado, por fornecedor e canal) |
| Outbox | um envio por fornecedor; `enviando` antes de chamar; falha depois = `incerto` (revisão, sem reenvio) |
| Canais | `MAK_IA_CANAIS` arma; só `sandbox` entrega; WhatsApp e e-mail indisponíveis |
| Canal alternativo | pendente mostra canais com consentimento; `POST .../envios/:envio/canal` só para pendente |
| Resposta | `POST /assistente/cotacoes/respostas`: referência no texto ou na citada, fornecedor conferido, sem duplicar, campos extraídos, instrução ignorada |
| Compra | nunca automática |

## Evidência (local, PostgreSQL real, sem canal real)

`backend/tests/assistenteCotacoesP9.test.mjs` — 11/11 (recibos simulados, fornecedor duplicado, mensagem citada, destino revogado, canal alternativo, WhatsApp indisponível, incerto). Assistente e automações: 217/217. `tsc` limpo, gates ok.

## Fica para depois (pede integração e GO)

- Canais reais (WhatsApp Business, e-mail com domínio próprio), webhook com assinatura conferida no corpo original.
- Tela de cotação no app.

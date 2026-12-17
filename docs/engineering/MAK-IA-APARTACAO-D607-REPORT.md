# MAK IA — Cartões conferidos pela rota real, sequência numa resposta e rebanho pela regra do servidor (D-PROD-607)

**Data:** 2026-12-17 · **Base:** `main` em `34af2d3` · **Decisão:** D-PROD-607

## O que aconteceu

Na apartação de 16/12 (Fazenda Kaiman), o chat levou os animais ao curral e distribuiu parte deles, mas:

- todo cartão de "Mudança de categoria" falhou na confirmação com "saldo insuficiente na categoria nesta área" (no CURRAL e no KM - 11 B);
- os cartões de Pesagem falharam com "lotes_selecionados só é aceito em Mudança de Categoria";
- dividiu bezerros e garrotes por conta própria e não avisou que a transferência junta os animais ao grupo que já está no destino (KM - 08 A ficou com 106 bezerros a 302,6 kg; KM - 11 B com 170);
- quebrou a apartação em rodadas.

O usuário pediu que o chat entenda o sistema todo, não só o mapa.

## Causa

1. O chat mandava `categoria_atual` com o nome do cadastro (`BEZERRO 09 A 12 MESES`); o livro do rebanho guarda o grupo pela categoria oficial (`Bezerro 0 a 12 meses`). O validador achou zero animais.
2. O chat copiava `lotes_selecionados` para a Pesagem.
3. O ensaio do cartão rodava só autenticação, esquema e guarda, sem o handler. Por isso o cartão aparecia válido e falhava ao confirmar. Isso vale para qualquer módulo, não só rebanho.

## O que mudou

- **Ensaio desfeito:** antes de mostrar o cartão, o pedido roda na rota real dentro de uma transação que sempre é desfeita (`emEnsaioDesfeito`, porta do Prisma em `prismaClient.js`). Recusa volta ao chat com o motivo da rota; o cartão só aparece se passar.
- **Sequência numa resposta:** passos dependentes saem todos na mesma resposta, numerados; cada um é ensaiado com os anteriores aplicados. Confirmar fora de ordem é recusado com a mensagem de ordem.
- **Rebanho pela categoria:** `assistenteRebanho.js` traduz grupo por id ou por categoria (oficial ou cadastro), na transferência, mudança, pesagem, morte e abate; tira campos que a operação não aceita; confere saldo na data. Roda no ensaio e de novo na confirmação.
- **Junção no destino:** é regra do sistema e continua; o cartão ganha "No destino" e o chat avisa antes. Quantidades por categoria são decisão da pessoa.
- **Texto do chat:** conferência e ordem valem para todo lançamento; apartação ensinada em três etapas numa resposta só.

## Estado em produção (leitura de 17/12, só consulta)

Transferências da apartação (data 16/12): KM - 14 → CURRAL 170 bezerros; KM - 14 C → CURRAL 92 garrotes e 7 touros. Do CURRAL: KM - 14 74 bezerros e 4 touros; KM - 02 B 3 touros; KM - 01 29 garrotes; KM - 08 A 27 garrotes e 10 bezerros; KM - 11 B 86 bezerros.

| Pasto | Bezerro 0 a 12 | Garrote 13 a 24 | Touro + 36 |
|---|---|---|---|
| CURRAL | 0 | 36 (300 kg) | 0 |
| KM - 14 | 74 (280 kg) | 0 | 4 (450 kg) |
| KM - 14 C | 0 | 0 | 0 |
| KM - 01 | 0 | 29 (300 kg) | 0 |
| KM - 02 B | 0 | 0 | 9 (483,3 kg) |
| KM - 08 A | 106 (302,6 kg) | 27 (300 kg) | 0 |
| KM - 11 B | 170 (280 kg) | 0 | 0 |

Fora do esperado: 36 garrotes ficaram no CURRAL; nenhuma mudança de categoria nem pesagem foi lançada depois da apartação (pesos são os anteriores). Nenhum dado foi alterado; correção só com o sim do usuário.

## Testes

- `backend/tests/assistenteRebanhoConferencia.test.mjs` (puro)
- `backend/tests/assistenteEnsaioDesfeito.test.mjs` (banco real: ensaio desfeito, apartação de 4 passos, ordem, junção)

## Fronteira

`PROMPT_SISTEMA` também é tocado pela frente "conhecimento do produto"; aqui só conferência, ordem e regra do rebanho.

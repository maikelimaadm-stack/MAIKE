# MAK IA — plano que trava num pasto não segue pela metade (D-PROD-612)

**Branch:** `claude/mak-ia-plano-incompleto` · **Data:** 2026-12-17

## O que aconteceu
Na apartação da Kaiman (data 16/12), o chat lançou 5 movimentos: 36 garrotes do curral para o KM - 14 C, pesagem do KM - 14 C, 86 bezerros para o KM - 11 B, 29 bezerros para o KM - 01 e pesagem do KM - 01 como bezerro. O plano combinado era garrote em todos os destinos (96 bezerros virando garrote). O dono não conseguia excluir porque a regra da D-PROD-311 só deixa sair o lançamento mais recente de cada grupo.

## Correção dos dados (com o sim do dono)
Backup dos registros antes. Exclusão na ordem: pesagem KM - 01, transferência KM - 01, transferência KM - 11 B, pesagem KM - 14 C, transferência KM - 14 C, com as mesmas guardas do serviço (nada posterior, saldo nunca negativo, recibo da operação marcado `excluido`, auditoria `exclusao_definitiva`). O grupo criado só pelo chat (KM - 01 · Bezerro) saiu. Resultado: curral com 170 bezerros, 92 garrotes e 7 touros, como antes do chat.

## Correção do código
- `assistenteLancamentos.js`: cartão do rebanho recusado trava o pasto dele nesta resposta; outro cartão do rebanho no mesmo pasto é recusado até o recusado passar.
- `assistenteRebanho.js`: `pastosDoCorpo` (pasto do manejo e de destino).
- `assistenteService.js`: regra da apartação (categoria do plano, mudança antes da pesagem, todos os destinos, nunca trocar a categoria da pesagem).

## Testes
`assistenteEnsaioDesfeito`, `assistenteRebanhoConferencia`, `assistenteLancamentos`, `assistenteLancamentosModulos`: 26 passam localmente.

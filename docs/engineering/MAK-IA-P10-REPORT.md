# MAK IA — P10: primeiro conector, extrato bancário (D-PROD-633)

**Fase:** P10 do pacote MAK IA (06_Entregas, extensão opcional). **Base:** `main @ e1a73ff`. **Migração:** nenhuma. **Chamada externa:** nenhuma.

## Contrato do conector

| Item | Valor |
|---|---|
| Fonte | arquivo OFX ou CSV exportado pela pessoa |
| Escopo | leitura |
| Unidade | BRL; datas do extrato |
| Autorização | por empresa, até 90 dias, revogável |
| Efeitos | nenhum (não baixa título, não paga, não move dinheiro) |

## O que entrou

- `POST /assistente/conectores/extrato/autorizacao` e `POST /assistente/conectores/extrato/importar`.
- Importação idempotente (FITID ou hash), conta por apelido, lacunas na resposta.
- Conciliação sugerida: sugerido, revisar (parcelas iguais) ou sem par.

## Evidência (local, PostgreSQL real)

`backend/tests/conectorExtratoP10.test.mjs` — 7/7. Assistente e conector: 216/216. `tsc` limpo, gates ok.

## Fica para depois (um conector por vez)

- Banco por provedor autorizado (Open Finance): pede provedor, consentimento do banco e GO.
- Sensores (cocho, chuva, balança): só leitura; nenhum comando físico.

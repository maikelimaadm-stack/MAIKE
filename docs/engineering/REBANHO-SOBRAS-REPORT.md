# Rebanho — sobras das etapas 3C e 5 · branch claude/rebanho-sobras-3c-5 · PR (número no título)

Decisão: **D-PROD-416**. Base: as pendências de [`REBANHO-ETAPA3C-REPORT.md`](./REBANHO-ETAPA3C-REPORT.md) (D-PROD-413) e [`REBANHO-ETAPA5-REPORT.md`](./REBANHO-ETAPA5-REPORT.md) (D-PROD-412).

**Sem migration.** O `schema.prisma` não muda. Só sai código que não roda mais em produção (toda fazenda tem a ativação do ledger, modelo `pasto_categoria`; produção tem 1 fazenda).

## O que mudou

| Onde | O quê |
|---|---|
| `backend/src/modules/rebanhoLedger/rebanhoLedgerGuardaGenerica.js` | O POST genérico (`/movimentacoes-mapa`, `/movimentacoes-pecuaria`) recusa o fato material em **toda** fazenda: com a ativação, 409 `REBANHO_LEDGER_SOMENTE_POR_COMANDO` (igual a antes); sem a ativação, 409 `REBANHO_LEDGER_INATIVO` (erro que já existia; antes gravava). O caminho que gravava sem ledger saiu, e com ele a trava `FOR SHARE` da Empresa (ela só fechava a corrida "POST grava × ativação lê sem histórico"; agora nada é gravado nos dois casos). A renomeação informativa (whitelist fechada, D-PROD-107) passa como antes |
| `backend/src/modules/movimentacoesMapa/movimentacaoMapaService.js`, `movimentacaoMapaRepository.js` | Saem `comNomesDeAreaResolvidos`, `CAMPOS_DE_AREA` e `buscarNomesDeAreas`: resolviam o nome da área pelo id no documento do POST genérico. O único documento que passa agora (renomeação) não leva área; os comandos do rebanho já leem o nome no banco |
| `movimentacaoMapaService.js`, `backend/src/modules/movimentacoesPecuaria/movimentacaoPecuariaService.js` | Sai o `criarEmLote` dos dois services: sem rota HTTP (o `/bulk` dá 404) e sem chamador |
| `backend/src/modules/health/healthService.js` | Sai a lista `capacidades` do `/health` (só levava `rebanho-ledger-cutover-r6`). Quem lia era o script do cutover, que saiu na 3C. Conferido: o app (`src/`), os scripts, a CI e os testes de tela não leem `capacidades`; só o teste do backend conferia. `release` e `implantacao` ficam (usados para conferir a versão publicada) |

## Conferência da GARANTIA

- **Totais de cabeças idênticos:** nenhum comando do rebanho, posição, partida, peso ou leitura mudou. O que saiu só gravava documento genérico sem efeito no ledger, e só em fazenda sem a ativação, que não existe mais em produção.
- **Nada grava diferente em produção:** a fazenda de produção tem a ativação; o POST genérico já respondia 409 `REBANHO_LEDGER_SOMENTE_POR_COMANDO` para ela e continua igual.
- **Nada de dado alterado:** sem migration e sem script.

## Como o peão usa

- **Nada muda na tela.** O mapa e os manejos usam os comandos do rebanho, como antes.

## Sem internet

- **Nada muda.** A fila do aparelho não foi tocada. Um documento antigo da fila que seja fato material já era recusado (409) na fazenda de produção e continua.

## Testes

- **Ajustados (sem perder o que provam):**
  - `documentoJsonEmpresaContrato`: a fazenda nasce com a ativação (`criarEmpresaNoLedger`). Nas duas rotas do rebanho o POST agora dá 409 com nada gravado, e o documento vem do banco para provar o mesmo contrato da leitura (`empresa_id` da coluna, sem `cliente_id`). O teste de outro tenant grava o documento no banco e confere que o dono lê e o outro não.
  - `movimentacaoMapaNomesArea`: a fazenda nasce com a ativação. A transferência pelo POST genérico (nome vazio, nome velho, área de outra empresa, inexistente, de outro tenant) dá 409 e nada é gravado; o PATCH continua fechado (documento vindo do banco).
  - `r2eR2Fechamento` B1 e `r2eR3IntegridadeFatos` P3.1: o trecho do `criarEmLote` vira a prova de que ele saiu dos dois services. A contagem de "nada gravado" passa a contar também `MovimentacaoPecuaria`.
  - `foundation` BE-01: o `/health` não traz mais `capacidades`.
- **Novo:** `r2eR2Fechamento` **B2**: fazenda sem a ativação (só existe em teste) → todo tipo material no `/movimentacoes-mapa` e no `/movimentacoes-pecuaria` (com e sem `tipo`) dá 409 `REBANHO_LEDGER_INATIVO`, nada gravado; citar um lote de fazenda ativada continua dando `REBANHO_LEDGER_SOMENTE_POR_COMANDO`.
- **`npm run verify:all`** (local, PostgreSQL 16, banco de teste próprio, em partes): `--pular=test:backend,test:smoke` → "TODAS AS ETAPAS PASSARAM" (depois do merge da `main`); `test:smoke` 420 arquivos, 4.900 testes, 0 falha; `test:backend` em 4 shards: 1/4 597 pass + 1 todo, 2/4 533 pass, 3/4 697 pass + 5 todo, 4/4 656 pass; 0 falha. A primeira rodada do shard 3 foi encerrada por um sinal de fora (exit 143, sem falha antes) e passou inteira na segunda.

## O que ficou (e por quê)

- **Rota `POST /movimentacoes-pecuaria`:** fica e responde 409 com o motivo (todo documento dela é material). Tirar a rota muda o contrato HTTP e os testes de permissão; não é código morto, é a recusa.
- ~~**`createMovimentacao`/`criarMovimentacao` do app** (`src/apis/lotes/lotesApi.js`, `src/services/loteManejoService.js`): sem uso, mas são arquivos da missão paralela dos renomes da entrada.~~ Saiu no código morto do rebanho (D-PROD-420, [`REBANHO-CODIGO-MORTO-REPORT.md`](./REBANHO-CODIGO-MORTO-REPORT.md)).
- ~~**Comentário em `backend/src/modules/referencias/propagationRules.js`** que cita `CAMPOS_DE_AREA`: o arquivo é da missão do CONTRACT da tarefa (pendência da etapa 5); a regra dele (propagar o nome novo da área nos documentos antigos) continua valendo.~~ Corrigido no código morto do rebanho (D-PROD-420); a regra continua.
- **Pendências que não são código morto** (seguem nos relatórios de origem): renomes de coluna da entrada (outra PR), CONTRACT de `LancamentoTarefa.lote_id`/`lote_nome` (precisa de migration), documentos que citam grupos antigos (dado, não código), fila `cocho.lancamento` versão 2 (offline), 404/409 no DELETE da tarefa (tela, fora do rebanho).

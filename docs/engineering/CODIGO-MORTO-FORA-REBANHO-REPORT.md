# Código morto fora do rebanho — relatório

Decisão: **D-PROD-423**. Base: o "O que ficou" de [`REBANHO-CODIGO-MORTO-REPORT.md`](./REBANHO-CODIGO-MORTO-REPORT.md) (D-PROD-420), que deixou três itens sem chamador anotados para outra missão.

**Sem migration.** O `schema.prisma` não muda. Só sai código sem chamador. A busca foi feita no app, no servidor, nos scripts, nos gates, nos testes, no E2E e no `apps/admin`.

## O que saiu

| Onde | O quê | Por que é morto |
|---|---|---|
| `src/services/loteCadastroService.js` | `buscarLotePorId` | Ninguém chamava, nem o app nem os testes |
| `src/services/loteCadastroService.js` (irmãos no mesmo arquivo) | `listarIdsDeLotesComMovimentacao`, `validarExclusaoDeLote`, `excluirLote` | Só os testes chamavam. A tela usa `listarIdsDeLotesComRegistros`, `consultarExclusaoDeLotes` e `excluirLotes`, e quem decide a exclusão é o servidor |
| `src/services/loteCadastroService.js` (imports) | `deleteLote`, `listTodasMovimentacoes`, `ApiError`, `assertExclusaoPermitida`, `ehLoteDerivadoDeManejo`, `motivoDeHistoricoDoLote`, `mensagemDoMotivoExclusao` | Só as funções acima usavam, ou não eram usados. As funções continuam onde moram, com os outros chamadores |
| `src/domain/lotes/categoriaOficialDerivada.js` | `categoriaManejoParaMudanca` | A escolha automática antiga da Mudança de Categoria. A tela usa `categoriasManejoParaMudanca` desde a D-PROD-199. Só o teste chamava. O servidor nunca teve essa função |
| `backend/src/shared/http/nativeApiPathPrefix.js` | Arquivo inteiro | Ninguém importava. O servidor tira o prefixo `/api/native` com `reescreverUrlApiNativa`, direto de `config/nativeApiPath.js` |

Nenhum dos três itens pedidos tinha uso real; todos saíram. Em `categoriaOficialDerivada.js` os outros exports têm chamador (tela, ícones ou o teste de paridade com o servidor) e ficam.

## Testes

- `tests/smoke/manejoServices.test.js`: saem L6, L6b e L8 (testavam só `validarExclusaoDeLote` e `listarIdsDeLotesComMovimentacao`). Entra L11, que prova que as quatro funções não existem mais no service.
- `tests/smoke/loteDeleteOfflineBloqueado.test.js`: o teste "sem internet, falha fechada" fica só com `deleteLote` (o `excluirLote` era um invólucro dele). A exclusão da tela (`excluirLotes`, `consultarExclusaoDeLotes`) continua testada no mesmo arquivo.
- `tests/smoke/categoriaOficialDerivada.test.js`: sai o teste da escolha automática. Entra uma prova de que ela saiu e de que `categoriasManejoParaMudanca` continua.
- `tests/smoke/nativeApiPath.test.js`: entra uma prova de que o arquivo saiu e de que o servidor usa `reescreverUrlApiNativa`.
- Nenhum mock citava o que saiu.

## Conferência da GARANTIA

- **Nada muda para o usuário:** nenhuma tela usava o que saiu; nenhuma rota, resposta ou erro mudou.
- **Sem internet:** a fila do aparelho não foi tocada.
- **Nada de dado alterado:** sem migration e sem script.

## Resultado

`npm run verify:all` local em partes (PostgreSQL 16, banco de teste próprio):

| Parte | Resultado |
|---|---|
| todas as etapas menos `test:backend` e `test:smoke` (gates, testes dos gates, tipos, lint, build, build do admin) | **PASS** ("TODAS AS ETAPAS PASSARAM") |
| `test:smoke` | **PASS**: 423 arquivos, 4.905 testes, 0 falha |
| `test:backend` 1/4 | **PASS**: 677 pass + 6 todo, 0 falha (banco recriado) |
| `test:backend` 2/4 | **PASS**: 478 pass, 0 falha |
| `test:backend` 3/4 | **PASS**: 669 pass, 0 falha |
| `test:backend` 4/4 | **PASS**: 681 pass, 0 falha |

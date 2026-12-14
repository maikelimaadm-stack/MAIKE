# MAIKE — Lançamento com id seguro (D-PROD-528)

**Missão:** cada lançamento com um número seguro por organização, sem duplicar quando a internet falha, com rastreio. · **Decisão:** [D-PROD-528](./DECISIONS.md)

## O que mudou

| Parte | Arquivos | Efeito |
|---|---|---|
| ID Global | `backend/src/modules/idGlobal/*`, `backend/src/modules/auditoria/auditService.js`, `backend/prisma/schema.prisma`, migration `20261218100000_registro_global` | Número sequencial por organização, reservado na transação da gravação; repetir não gasta outro |
| Rastreio | `backend/src/shared/request/requestContext.js`, `backend/src/shared/http/corsPolicy.js`, rotas `/registros-globais/*` | Usuário, aparelho, pedido e data de cada número |
| Id do aparelho (servidor) | services e rotas de marcas, produtos, unidadesMedida, categorias, locaisEstoque, bebedouros, gruposAtividade, tiposTarefa, histórico de tarefa; `backend/src/shared/idempotency/idDoAparelho.js` | A criação repetida devolve o mesmo registro |
| Id do aparelho (app) | as 9 portas em `src/apis/*`, `src/lib/app/idDaInstalacao.js`, `src/apis/_core/nativeHttpClient.js` | O app cria o id definitivo e manda o id da instalação |

## Entidades

- **Com ID Global:** as de `backend/src/modules/idGlobal/entidadesLancamento.js` (23).
- **Id do aparelho agora:** Marca, Produto, UnidadeMedida, Categoria, LocalEstoque, Bebedouro, GrupoAtividade, TipoTarefa, HistoricoLancamentoTarefa.
- **Fora, com motivo:** ManejoTecnicoRebanho, EventoSanitario, AplicacaoMedicamento, Fornecedor e SuplementacaoLote (o app não cria por essa porta); BebedouroHistorico, BebedouroSanidade, BebedouroAlerta e MovimentacaoPecuaria (só com internet, fora da fila); MovimentacaoMapa e LeituraCocho (comandos com `operation_id`); MovimentacaoEstoque e EstoqueLoteNota (sem criação genérica); CategoriaManejo (só com internet); Permissao e Empresa (acesso e empresa).

## Testes novos

- `backend/tests/idGlobal.test.mjs` (9): 20 criações ao mesmo tempo recebem 1..20; duas organizações começam em 1; repetir não gasta número; transação desfeita não deixa linha; aparelho gravado; rotas sem vazar entre tenants; sob `comPapelNaoDono`.
- `backend/tests/idDoAparelhoCadastrosOffline.test.mjs` (5): mesmo UUID duas vezes, UUID de outro tenant (409), depois de excluir (409), id que não é UUID, criação simultânea sem alvo no P2002.
- `tests/smoke/idDoAparelhoLancamentos.test.js` e `tests/smoke/idDaInstalacao.test.js`.

## Riscos conhecidos

- O contador da organização fica travado até o fim de cada transação de lançamento: lançamentos da mesma organização terminam um de cada vez. Um conflito volta como 409 `CONCURRENCY_CONFLICT` e o app repete.
- Lançamentos antigos ganham número pelo script `scripts/ops/id-global-numerar-antigos.mjs`, a partir do AuditLog, em ordem de criação por organização (testes NA-01..04).
- O número ainda não aparece na tela (fase visual).

## Saídas

Ver a descrição da PR (`npm run verify:all` e `npm run test:backend`).

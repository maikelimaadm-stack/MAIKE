FATIA 1 — Dados: campos novos e gravação única · branch claude/cocho-fatia-1-dados · PR #530

# Cocho de suplementação, fatia 1 (D-PROD-437)

## O que foi feito

1. **Lançamento do cocho: campos novos, todos opcionais.** Os campos ficam no documento do lançamento (`SuplementacaoEvento.dados`), por isso não houve migration:
   - `sobra_medida_kg`;
   - `sobra_descartada_kg` com `sobra_motivo_descarte` (MOLHADO · EMPEDRADO · SUJO · MOFADO);
   - `sobra_devolvida_estoque_kg`;
   - `vazio_dias`;
   - `cocho_precisa` (NADA · LIMPAR · CONSERTAR);
   - `dias_ate_voltar`;
   - `quantidade_sugerida_kg`.

   `sobra_kg` continua sendo a sobra que **fica** no cocho. O servidor confere:
   - descartada + devolvida ≤ medida;
   - `sobra_kg` = medida − descartada − devolvida. Quando `sobra_kg` não vem, o servidor preenche;
   - o motivo é obrigatório quando há descarte;
   - `vazio_dias` só é aceito com sobra medida 0.

   Lançamento antigo, sem esses campos, continua válido.
2. **Leitura de cocho: cinco colunas novas anuláveis.** São `sobra_estimada_kg`, `sobra_esperada_kg`, `desvio_percentual`, `motivo_desvio` e `cocho_precisa`. Os motivos aceitos são MAIS_ANIMAIS · PASTO_FRACO · PERDA · AGUA_LONGE · PASTO_BOM · COCHO_RUIM · GADO_SAIU · OUTRO. A migration `20261206100000_leitura_cocho_sobra` só acrescenta colunas (EXPAND) e não altera nem apaga nada.
3. **Gravação única.** O comando "lançamento com lotes" grava, na mesma transação e com o mesmo `operation_id`:
   - o lançamento novo;
   - o fechamento do ciclo anterior;
   - os lotes do ciclo anterior.

   O app prepara o fechamento antes de qualquer gravação, inclusive antes da baixa do estoque, e manda tudo junto. Se qualquer parte der erro, nada fica gravado. O passo separado que fechava o ciclo depois do lançamento deixou de existir.
4. **Regras de data no servidor.**
   - Data no futuro é recusada.
   - Data anterior ao último abastecimento ativo do cocho é recusada com a mensagem "Já existe abastecimento em DD/MM/AAAA. Para corrigir, edite aquele lançamento."
   - Mesma data, ou data passada posterior ao último abastecimento (lançamento atrasado), é aceita.

## O que NÃO foi feito, e por quê

- **Escore, acesso e estrutura da leitura continuam obrigatórios no banco.** Torná-los opcionais é `DROP NOT NULL` numa tabela antiga. O deploy do projeto só aceita isso como mudança CONTRACT, que precisa de decisão e release próprias. Fica para a fatia 4, que é quando o formulário da leitura deixa de perguntar escore. Nesta fatia, a leitura ainda exige escore.
- **As contas não mudaram.** Fechamento por "dias de consumo", fator do cocho e sugestão de quantidade são a fatia 2. O fechamento ainda usa a sobra informada no formulário, como hoje.
- **O formulário não mudou.** Os campos novos só aparecem na tela na fatia 3. Conferi que o formulário atual **não grava nada antes do Salvar**: as opções da sobra só mudam o estado da tela.
- **Devolução e perda no estoque** são a fatia 5.
- **Nome dos arquivos citados no pedido.** Todos os nomes conferem com o repositório. O fechamento do ciclo é calculado em `calcularFechamentoDePeriodo` (`src/components/utils/consumoUtils.jsx`) e em `prepararFechamentoPeriodo` (`src/services/suplementacaoService.js`).

## Arquivos e funções mexidos (nomes reais)

**Servidor**
- `backend/src/modules/suplementacaoEventos/camposSobraLancamento.js` (novo): `normalizarSobraDoLancamento`, `MOTIVOS_DESCARTE`, `COCHO_PRECISA`, `CAMPOS_SOBRA_LANCAMENTO`.
- `backend/src/modules/suplementacaoEventos/suplementacaoEventoComandoService.js`: `comandoLancamentoComLotes`, mais as funções internas `diaInformadoDoLancamento`, `lerFechamentoAnterior` e `fecharPeriodoAnterior`.
- `backend/src/modules/suplementacaoEventos/suplementacaoEventoService.js`: `aplicarPatchDoEvento` (saiu do PATCH, que passou a usá-la); `criar` e `criarEmLote` passam pela regra da sobra.
- `backend/src/modules/suplementacaoLotes/suplementacaoLoteService.js`: `exigirCamposDoPatchDoLote` e `gravarPatchDoLote`.
- `backend/src/modules/suplementacaoEventos/suplementacaoEventoRoutes.js`: `fechamento_anterior` no schema do comando.
- `backend/src/modules/leiturasCocho/leituraCochoService.js` e `leituraCochoRoutes.js`: os cinco campos novos, `MOTIVOS_DESVIO` e `CAMPOS_NOVOS_LEITURA`.
- `backend/src/shared/errors/errorCodes.js`: `DATA_ANTERIOR_AO_ULTIMO_ABASTECIMENTO` (409).
- `backend/prisma/schema.prisma` e `backend/prisma/migrations/20261206100000_leitura_cocho_sobra/migration.sql`.
- Deploy: `scripts/deploy/premergeMigrateLib.mjs` (a migration entrou no manifesto aprovado) e `scripts/deploy/preflightSchemaLib.mjs` (as colunas exigidas).

**App**
- `src/services/suplementacaoService.js`:
  - `executarLancamentoDoCocho` passou a preparar o fechamento antes e mandá-lo junto;
  - a nova função interna `prepararFechamentoDoLancamento`;
  - o PATCH depois do comando saiu.
- `src/apis/suplementacao-eventos/suplementacaoEventoComandosApi.js`: documentação do corpo e da resposta.
- `src/apis/leituras-cocho/leituraCochoNativePort.js`: os campos novos da leitura em `CAMPOS_DA_LEITURA`, que serve à fila sem internet e ao envio.

## Testes

- **Servidor:** `backend/tests/cochoFatia1D437.test.mjs`, T1-01 a T1-26, **26/26 passaram**. Cobrem:
  - campos novos e recusas;
  - gravação única;
  - patch inválido sem nada gravado, e reenvio com a mesma chave aceito;
  - anterior já fechado e replay;
  - as regras de data;
  - isolamento por cliente;
  - leitura com os campos novos, idempotência e colunas no banco.
- **Testes antigos do servidor** que tocam suplementação, cancelamento, estoque, sincronização e leitura passaram. Dois foram ajustados:
  - `suplementacaoCancelamentoCocho`: lançava com data anterior pelo comando, o que agora é recusado. Ele monta o caso direto no banco;
  - `leituraCochoNativo`: a lista de campos públicos ganhou os cinco novos.
- **App (vitest):** 17 arquivos, **185/185 passaram**. Os testes novos são:
  - LCO-17: o fechamento vai dentro do comando e não há PATCH;
  - LCO-18: com o anterior já fechado, o comando vai sem fechamento;
  - LCO-19: sem rede, nada é gravado, nem a baixa;
  - LCO-20 e LCO-21: os campos novos chegam à fila e ao comando;
  - LO-06: os campos novos da leitura.
- **Deploy:** `premerge-migrate` 251/251 e `preflight-schema` 11/11.
- **`npm run verify:all` local** (`5573a4174`): todas as etapas estáticas (gates, tipos, lint) passaram, e o app passou com 438 arquivos e 4.994/4.994 testes. No servidor, 2.529 de 2.539 testes passaram e 4 falharam, em 2 arquivos que esta fatia não toca:
  - `transporteNativo` (CORS, 3 testes): a rodada local não tinha a variável `FRONTEND_ORIGINS` que o CI define. Com ela, 20/20 passaram;
  - `estoqueP0ReconciliacaoR2` RX1 (1 teste): o teste mede quantas linhas de AuditLog são lidas, e o banco local está cheio de dados de rodadas anteriores. No CI, com banco limpo, passou.
- **CI da PR #530** (`5573a4174`): **verde em todos os jobs**:
  - classify;
  - estatico;
  - smoke 1/2 e 2/2;
  - backend 1/4 a 4/4;
  - verify:all.

## Decisão

D-PROD-437 em `docs/engineering/DECISIONS.md`.

## Para o proprietário testar à mão

Ainda não há tela nova; a mudança aparece no comportamento:
1. Lance suplementação num cocho como hoje. O lançamento grava e o ciclo anterior aparece fechado logo em seguida, sem precisar esperar.
2. Desligue a internet, lance num cocho e religue a internet. O lançamento sobe e o ciclo anterior fecha junto.
3. Tente lançar num cocho com a data de um dia **antes** do último abastecimento. Deve aparecer "Já existe abastecimento em DD/MM/AAAA. Para corrigir, edite aquele lançamento."
4. Tente lançar com a data de amanhã. Deve ser recusado.

A migration da leitura de cocho **já foi aplicada no banco de produção** em 2026-12-04, antes do merge, porque a hospedagem não aplica migrations. Ela só acrescenta colunas. O registro está em [`MAIKE-COCHO-FATIA1-D437-RUNBOOK-RELEASE.md`](./MAIKE-COCHO-FATIA1-D437-RUNBOOK-RELEASE.md).

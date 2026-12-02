# ETAPA 3B-2 — CADANIMAIS e limpeza do banco · branch claude/rebanho-etapa3b2-cadanimais · PR #500

Decisão: **D-PROD-411**. Base: [`REBANHO-PASTO-CATEGORIA-ORIGEM-PLANO.md`](./REBANHO-PASTO-CATEGORIA-ORIGEM-PLANO.md) (D-PROD-389), [`REBANHO-ETAPA3A-DESENHO.md`](./REBANHO-ETAPA3A-DESENHO.md) (D-PROD-400), [`REBANHO-ETAPA3B1-REPORT.md`](./REBANHO-ETAPA3B1-REPORT.md) (D-PROD-410). Runbook: [`REBANHO-ETAPA3B2-RUNBOOK-RELEASE.md`](./REBANHO-ETAPA3B2-RUNBOOK-RELEASE.md).

**A migration NÃO foi aplicada em produção.** Ela é aplicada logo antes do merge, com o GO escrito do proprietário, pelo runbook.

## O que mudou

### Banco — migration CONTRACT `20261203100000_rebanho_cadanimais_contract`

Vigésima primeira entrada de `MIGRATIONS_CONTRACT_APROVADAS` (decisão `D-PROD-411`), formato de sempre, sem resto: a guarda pinada, os 3 `DROP TABLE` e as 37 instruções pinadas, nesta ordem.

| # | O quê |
|---|---|
| 1 | **Saem** as 3 tabelas do rastreio da migração da etapa 3A: `RebanhoMigracaoItem`, `RebanhoPosicaoMigrada`, `RebanhoMigracaoModelo` (a volta saiu do código na 3B-1) |
| 2 | **Backfill**: cada entrada com cabeças e sem linha ganha UMA linha em `CADANIMAISLINHA` (ordem 0, id `'linha_' || id`), com a categoria, o sexo e a categoria de manejo da entrada (ou as atuais, sem as da entrada), as cabeças da entrada, o peso de entrada (ou o médio; zero = desconhecido), a raça, a idade e o sistema. Entram a entrada excluída e a origem NASCIMENTO. A entrada com 0 cabeças continua sem linha |
| 3 | **Delete**: os pesos e as partidas (inativos, conferido pela guarda) das posições antigas, e as posições antigas (chave fora de `["pc",`), já vazias |
| 4 | **Drop** em `PosicaoRebanho`: a FK `PosicaoRebanho_cliente_id_lote_entrada_id_fkey`, o índice `PosicaoRebanho_cliente_id_lote_entrada_id_idx` e as colunas `lote_entrada_id`, `linhagem`, `numero_lote` |
| 5 | **Rename** `Lote` → `CADANIMAIS`, com `Lote_pkey` e as 4 FKs (`_cliente_id_`, `_setor_id_`, `_area_entrada_id_`, `_area_atual_id_`) e os 9 índices (`_cliente_id_id_key`, `_numero_lote_key`, `_empresa_id_idx`, `_setor_id_idx`, `_area_atual_id_idx`, `_status_idx`, `_nome_idx`, `_updatedAt_id_idx`, `_cliente_nascimento_evento_idx`) com o prefixo `CADANIMAIS_`. As FKs de fora (`CADANIMAISLINHA`, `LancamentoTarefa`) seguem pelo OID. RLS, política e grants seguem a tabela |
| 6 | **Drop** em `CADANIMAIS`: `quantidade_entrada`, `categoria_entrada`, `categoria_manejo_entrada_id`, `categoria_manejo_entrada_nome`, `peso_entrada_kg`, `idade_media_meses`, `raca_predominante` (o que entrou fica nas linhas) |
| 7 | **Constraint**: UNIQUE `CADANIMAIS_cliente_id_empresa_id_id_key`; `PartidaRebanho.origem_id` NOT NULL; FK `PartidaRebanho_cliente_id_empresa_id_origem_id_fkey` (`cliente_id, empresa_id, origem_id` → `CADANIMAIS`), RESTRICT |
| 8 | **Constraint**: `RebanhoLedgerAtivacao.modelo` DEFAULT `'pasto_categoria'`, NOT NULL e CHECK `RebanhoLedgerAtivacao_modelo_valido` (`modelo = 'pasto_categoria'`) |

Pinagem:

| Item | Valor |
|---|---|
| SHA-256 do arquivo (`MIGRATIONS_APROVADAS`) | `8d7b442ed35e8bcd8a66ed249aff0aa5079c8380c3492bb087495f0faecbd485` |
| SHA-256 da guarda (`guarda_sha256`) | `1621bedcbf25e429ceb03715cbb08362067f6f9a2d71533d0c2ca53f4f1272bc` |
| `drop` | `RebanhoMigracaoItem`, `RebanhoPosicaoMigrada`, `RebanhoMigracaoModelo` |
| `literais_guarda` | `Lote`, `CADANIMAISLINHA`, `PosicaoRebanho`, `PartidaRebanho`, `PesoRebanho`, `RebanhoLedgerAtivacao`, `LancamentoTarefa`, `Empresa`, `CADANIMAIS` |
| `alter_antigas` | 37 instruções (texto pinado) |
| RLS | nenhum bloco novo (nenhuma tabela nova) |

### Colunas que ficam, e por quê

| Coluna | Uso real hoje |
|---|---|
| `CADANIMAIS.quantidade_cabecas`, `categoria`, `categoria_manejo_id/nome`, `sexo`, `peso_medio_kg`, `area_atual_id/nome`, `status` | saldo do cadastro da fazenda SEM ledger (cadastro e PATCH de lote, ocupação do pasto em `areaPastagemRepository`, ativação de fazenda antiga em `ativarEmpresaNaTransacao`, cutover). Saem quando esse caminho sair |
| `CADANIMAIS.nome` | rótulo gravado; citado por documentos de outros módulos (`lote_nome`), pela propagação de nomes, pela busca e pelo índice |
| `CADANIMAIS.setor_id/nome` | propagação do nome do setor e o cadastro |
| `CADANIMAIS.sistema_produtivo` | lido pela leitura dos grupos (o sistema da origem com mais cabeças) |
| `CADANIMAIS.valor_por_cabeca` | entrada antiga gravada sem a forma do preço |
| `CADANIMAIS.origem` | separa entrada de lote gerado por manejo (`origemDerivadaDeManejo`) |
| `CADANIMAIS.motivo_ajuste`, `motivo_outros` | do cadastro |
| `PosicaoRebanho.nome` | nome do grupo ("Pasto · Categoria"), gravado na criação e lido por tarefas, saldos e auditoria |

Renames de coluna do plano (`numero_lote`→`numero_entrada`, `motivo_entrada`→`tipo`, `area_entrada_*`→`area_destino_*`): **ficam para depois**. Mudariam o contrato da API, o app, a fila do aparelho e os documentos guardados, sem ganho no banco.

### Código

| Onde | O quê |
|---|---|
| `backend/prisma/schema.prisma` | `Lote` → `EntradaAnimais` com `@@map("CADANIMAIS")`, sem as 7 colunas, com `@@unique([cliente_id, empresa_id, id])` e `partidas`; `PartidaRebanho.origem_id` obrigatório com a relação `origem`; `modelo` com DEFAULT; `PosicaoRebanho` sem as 3 colunas; saem os 3 models do rastreio. `prisma migrate diff` contra o banco migrado: vazio |
| `backend/src/modules/lotes/entradaDasLinhas.js` (novo) | `resumoDasLinhas` e `comEntradaDasLinhas`: os campos da entrada calculados das linhas (soma das cabeças; categoria e categoria de manejo da primeira linha; peso ponderado) |
| `loteRepository.js`, `loteService.js` | todo registro lido traz os campos da entrada calculados; a resposta da API mantém `quantidade_entrada`, `categoria_entrada`, `categoria_manejo_entrada_*`, `peso_entrada_kg`; corpo sem `linhas` (app antigo, fila) vira UMA linha gravada (`linhaDasColunas`); `linhasDaEntrada` sem a leitura das colunas antigas |
| `loteCorrecaoEntradaService.js` | grava a linha (cria se faltar) e só o saldo do cabeçalho |
| `rebanhoLedgerOrigemNascimento.js` | a origem NASCIMENTO nasce com a linha dela |
| `rebanhoLedgerPastoCategoria.js` | a ENTRADA lê só as linhas; a entrada da migração 3A é reconhecida pelo evento sem `dados.modelo` |
| `rebanhoLedgerNucleo.js`, `rebanhoLedgerOrigem.js`, `rebanhoLedgerExclusao.js`, `rebanhoLedgerGrupo.js`, `rebanhoLedgerService.js`, `lancamentoTarefaService.js`, `shared/lotes/loteVivo.js` | saem as leituras do rastreio, de `lote_entrada_id`, `linhagem` e `numero_lote` da posição e o desvio de `modelo` NULL (e o código `REBANHO_MODELO_ANTIGO`); as respostas mantêm `lote_entrada_id: null` e `linhagem: []` |
| `ledgerPecuarioRepositorioPg.js`, raw SQL (`"Lote"` → `"CADANIMAIS"`), `propagationRules.js` | a tabela nova; o snapshot do ledger pecuário vem das linhas |
| `scripts/deploy/premergeMigrateLib.mjs`, `preflightSchemaLib.mjs` | a entrada CONTRACT e o manifesto; as colunas exigidas em `CADANIMAIS`, sem o rastreio |
| `scripts/gates/gate-lote-native.mjs`, `gate-rebanho-ssot.mjs` | o model `EntradaAnimais` e o rename versionado; as regras de escrita valem para `entradaAnimais` e `"CADANIMAIS"` |
| `scripts/ops/*` (cutover, reset, seed, sql-editor 01–04), `scripts/dev/*` | a tabela nova, as linhas e o conjunto de 103 tabelas |

## Conferência da GARANTIA

- **Nada que vale muda de valor:** os grupos, as partidas, os pesos ativos, os eventos e o total de cabeças ficam iguais (prova CAD-07, que compara antes e depois; em produção, 4.329).
- **O que entrou não se perde:** antes de apagar as 7 colunas, cada entrada com cabeças ganha a linha com os mesmos valores; a guarda recusa se uma entrada que já tem linhas tem a soma diferente de `quantidade_entrada`.
- **Só sai o que está vazio:** a guarda recusa posição antiga com cabeças, partida ou peso ativos ou tarefa, e grupo com `lote_entrada_id`/`numero_lote`/`linhagem` preenchidos.
- **Falha fechada:** qualquer recusa da guarda desfaz tudo (provas CAD-02 a CAD-06: o banco fica idêntico e a migration volta a pender).
- **A API continua igual para o app:** os mesmos campos na entrada (calculados das linhas) e na posição (`lote_entrada_id` nulo, `linhagem` vazia).

## Como o peão usa

Nada muda na tela. A "Entrada de animais" mostra as mesmas entradas; cada entrada antiga passa a ter a linha dela gravada (a tela já mostrava essa linha, calculada). O mapa, os grupos e os manejos seguem iguais.

## Sem internet

Nada muda: os comandos do rebanho continuam só online (D-PROD-389). A fila antiga que ainda mande uma entrada no formato antigo (sem `linhas`) é aceita e vira uma linha.

## Testes novos e resultado do verify:all

- **Novo — `backend/tests/rebanhoCadanimaisContractMigration.test.mjs` (8):** banco próprio com as 88 migrations anteriores e um rebanho como o de produção (entradas sem linha — uma excluída, uma NASCIMENTO, uma com 0 cabeças —, uma entrada da etapa 2 com 2 linhas, a ativação, 3 posições antigas vazias com pesos inativos, 4 grupos com partidas com origem e o rastreio da 3A). RED: ativação fora do modelo, partida sem origem, origem de outra fazenda, posição antiga com peso ou partida ativa, soma das linhas diferente — a guarda recusa e nada muda. GREEN: backfill (ids, valores, a excluída, a NASCIMENTO, a de 0 cabeças sem linha), posições antigas e rastreio fora, retrato igual, nomes de índices e constraints, RLS, NOT NULL, FK (outra fazenda, RESTRICT), CHECK, DEFAULT e `migrate diff` vazio; a 2ª execução não muda nada.
- **Novos no premerge:** B54a (classificada sozinha: CONTRACT, descritor e pinagem), B54b (10 adulterações recusadas), B54c (ordem de produção, barreira, release isolada). **No runner:** B33-1 a B33-4.
- **Ajustados de propósito:** contagens de migrations (88 → 89), `NOMES.at(-n)`, as CONTRACT da B1 e da B8-0 (21 entradas), as listas de posteriores nos testes de migration antigos, o histórico simulado do runner, o preflight (colunas em `CADANIMAIS`), os SQL do editor (103 tabelas), e os testes que criavam entrada com `quantidade_entrada` ou liam `lote_entrada_id`/rastreio; `entradaAnimaisLinhas` EA-4 (o formato antigo agora grava a linha).
- **Resultados locais (PostgreSQL 16, cada arquivo sozinho):**
  - backend: os 207 arquivos de `backend/tests` — cerca de 2.490 testes; na primeira rodada 16 arquivos falharam (fixtures com `quantidade_entrada`, empresa falsa `emp-1`, partida sem origem, o nome físico da tabela, a sincronização do aparelho sem as linhas — este último um defeito real, corrigido em `loteService.mudancas`); corrigidos, os 16 passaram de novo, **0 falhas**;
  - `rebanhoCadanimaisContractMigration` — 8 testes, 0 falhas;
  - app: `tests/smoke` inteiro — **418 arquivos, 4.890 testes, 0 falhas**;
  - `test:gates` — **1.147 testes, 0 falhas** (premerge-migrate 245, runner 121 com o B33);
  - os 31 `gate:*` do `verify:all`, `typecheck:backend`, `lint` (0 erros; 2 avisos que já existiam) e `build` — todos passaram.
- **`verify:all`:** completo pelo CI da PR.

## Pendências

- Renames de coluna da entrada (`numero_entrada`, `tipo`, `area_destino_*`).
- Saída do caminho da fazenda sem ledger e, com ela, das colunas de saldo do cabeçalho (`quantidade_cabecas`, `area_atual_*`, `status`, `categoria`, `sexo`, `peso_medio_kg`) e de `nome`.
- Documentos de outros módulos que citam ids das posições antigas (JSON, sem FK): ficam como histórico; a leitura deles é da etapa 5.
- ~~Aplicar a migration em produção pelo runbook, com o GO escrito do proprietário, logo antes do merge.~~ Feito em 2026-12-01 (GO "GO 3B-2"); números de antes e depois no "Registro" do runbook: **4.329 = 4.329** cabeças.
- A variável de ambiente de ativação do modelo novo (já desligada e sem leitor no código desde a 3B-1) pode ser apagada no painel da hospedagem.

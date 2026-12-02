# ETAPA 3C — Sai a fazenda sem ledger e o saldo e o nome do cabeçalho da entrada · branch claude/rebanho-etapa3c-cabecalho · PR #__PR__

Decisão: **D-PROD-412**. Base: [`REBANHO-PASTO-CATEGORIA-ORIGEM-PLANO.md`](./REBANHO-PASTO-CATEGORIA-ORIGEM-PLANO.md) (D-PROD-389; seção 1.4, o rótulo automático), [`REBANHO-ETAPA3B2-REPORT.md`](./REBANHO-ETAPA3B2-REPORT.md) (D-PROD-411, "Colunas que ficam, e por quê" e "Pendências"). Runbook: [`REBANHO-ETAPA3C-RUNBOOK-RELEASE.md`](./REBANHO-ETAPA3C-RUNBOOK-RELEASE.md).

**A migration NÃO foi aplicada em produção.** Ela é aplicada logo antes do merge, com o GO escrito do proprietário, pelo runbook.

## O que mudou

### Regra

Toda fazenda está no ledger do rebanho (modelo pasto × categoria). Não existe mais fazenda "sem ledger" com o saldo guardado no cabeçalho da entrada de animais, nem ativação de fazenda antiga, nem cutover. O cabeçalho da entrada (`CADANIMAIS`) é só o cadastro: o que entrou está nas linhas (`CADANIMAISLINHA`) e o saldo está nos grupos (`PosicaoRebanho` e `PartidaRebanho`).

### Banco — migration CONTRACT `20261204100000_rebanho_cadanimais_cabecalho_contract`

Vigésima segunda entrada de `MIGRATIONS_CONTRACT_APROVADAS` (decisão `D-PROD-412`), formato de sempre, sem DROP TABLE e sem resto: a guarda pinada e as 15 instruções pinadas, nesta ordem.

| # | O quê |
|---|---|
| 1 | **Ativação das fazendas vazias**: toda fazenda que ainda não tem `RebanhoLedgerAtivacao` e não tem entrada nem grupo ganha a ativação (id `'ativacao_' || id`, modelo `pasto_categoria`, modo `entradas`, corte = hoje). Em produção, nenhuma (a FAZENDA KAIMAN I já está no ledger) |
| 2 | **Drop** da FK `CADANIMAIS_cliente_id_area_atual_id_fkey` |
| 3 | **Drop** dos índices `CADANIMAIS_cliente_id_area_atual_id_idx`, `CADANIMAIS_cliente_id_status_idx` e `CADANIMAIS_cliente_id_nome_idx` |
| 4 | **Drop** das 10 colunas de `CADANIMAIS`: `nome`, `quantidade_cabecas`, `categoria`, `categoria_manejo_id`, `categoria_manejo_nome`, `sexo`, `peso_medio_kg`, `area_atual_id`, `area_atual_nome`, `status` |

Guarda (falha fechada; qualquer recusa desfaz tudo): as tabelas, as 10 colunas, a FK e os 3 índices existem; nenhuma função cita `"CADANIMAIS"`; trava `Empresa` (SHARE) e `RebanhoLedgerAtivacao`, `CADANIMAIS`, `CADANIMAISLINHA` e `PosicaoRebanho` (ACCESS EXCLUSIVE); **recusa** se alguma fazenda COM entrada ou grupo não tem a ativação, se alguma ativação não é `pasto_categoria`, ou se alguma entrada tem cabeças no cabeçalho e nenhuma linha (o que entrou se perderia).

> **Diferença em relação ao pedido:** o pedido era abortar se existir qualquer fazenda sem a ativação. A guarda aborta para a fazenda **com** entrada ou grupo (a que teria o saldo no cabeçalho que sai) e **ativa** a fazenda vazia, que só existe em banco de teste (os ensaios das migrations antigas semeiam fazendas sem rebanho e aplicam todas as migrations posteriores). Em produção o efeito é o mesmo: a FAZENDA KAIMAN I já está ativada, o "Antes" do runbook confere 0 fazendas sem a ativação, e depois da migration toda fazenda está no ledger.

Pinagem:

| Item | Valor |
|---|---|
| SHA-256 do arquivo (`MIGRATIONS_APROVADAS`) | `08623606a023cafa3c190a792bbaaa8814e11994bdbf4266302ec06778f7a94f` |
| SHA-256 da guarda (`guarda_sha256`) | `e1aad64b7c41c7d0f6d396257f462bf9df02c8daeba810aafd5c943091961049` |
| `drop` | nenhum |
| `literais_guarda` | `CADANIMAIS`, `CADANIMAISLINHA`, `Empresa`, `RebanhoLedgerAtivacao`, `PosicaoRebanho` |
| `alter_antigas` | 15 instruções (texto pinado) |

### O que sai do banco (lista para o proprietário aprovar)

1. `CADANIMAIS.quantidade_cabecas` — as cabeças "atuais" da entrada (sem uso: as cabeças estão nos grupos).
2. `CADANIMAIS.categoria`, `categoria_manejo_id`, `categoria_manejo_nome`, `sexo`, `peso_medio_kg` — a classificação e o peso "atuais" (os de quem entrou ficam nas linhas; os de hoje, nos grupos).
3. `CADANIMAIS.area_atual_id`, `area_atual_nome` e a FK `CADANIMAIS_cliente_id_area_atual_id_fkey` — o pasto "atual" (o de entrada fica; o de hoje, nos grupos).
4. `CADANIMAIS.status` — a situação da entrada (excluída continua marcada em `excluido_em`).
5. `CADANIMAIS.nome` — o nome digitado (o nome na tela é o rótulo automático; os antigos ficam na auditoria e nos documentos que os copiaram).
6. Os índices `CADANIMAIS_cliente_id_area_atual_id_idx`, `CADANIMAIS_cliente_id_status_idx`, `CADANIMAIS_cliente_id_nome_idx`.

### Colunas que ficam, e por quê

| Coluna | Uso real hoje |
|---|---|
| `CADANIMAIS.numero_lote`, `motivo_entrada`, `area_entrada_id/nome` | o número, o tipo e o pasto da entrada (renomes do plano ficam para depois, ver abaixo) |
| `CADANIMAIS.setor_id/nome` | propagação do nome do setor e o cadastro |
| `CADANIMAIS.sistema_produtivo` | lido pela leitura dos grupos (o sistema da origem com mais cabeças) |
| `CADANIMAIS.valor_por_cabeca` | entrada antiga gravada sem a forma do preço |
| `CADANIMAIS.origem` | separa entrada de lote gerado por manejo (`origemDerivadaDeManejo`) |
| `CADANIMAIS.motivo_ajuste`, `motivo_outros` | do cadastro |
| `CADANIMAIS.identificador_*` | o identificador da chegada (vai para o grupo na entrada) |

### Código

| Onde | O quê |
|---|---|
| `backend/prisma/schema.prisma` | `EntradaAnimais` sem as 10 colunas, sem a relação `areaAtual` e sem os 3 índices; `AreaPastagem` sem `lotesAtual`. `prisma migrate diff` contra o banco migrado: vazio |
| `rebanhoLedgerService.js`, `rebanhoLedgerRoutes.js` | sai a ativação de fazenda antiga (`ativarLedger`, `ativarEmpresaNaTransacao`, saldo de abertura, reconstrução pelas entradas, linhagem legada) e a rota `POST /rebanho/ativacao`; entra `ativarEmpresaNova` (só a fazenda vazia, sem fato); `registrarEntradaSeAtivo` vira `registrarEntrada`, que recusa sem a ativação (409 `REBANHO_LEDGER_INATIVO`) |
| `empresaService.js` | a empresa nova nasce ativada (`ativarEmpresaNova`, na mesma transação) |
| `rebanhoLedgerManejos.js` | a guarda dos comandos do mapa recusa com `REBANHO_LEDGER_INATIVO` (sai `REBANHO_CUTOVER_PENDENTE`) |
| `loteService.js`, `loteRepository.js`, `loteRoutes.js`, `entradaDasLinhas.js` | a entrada não lê, não grava nem devolve o saldo do cabeçalho nem o nome; o registro lido traz o `rotulo` (e, só na leitura interna, o mesmo rótulo em `nome`, para a tarefa e a busca de vínculo legado); corpo antigo aceito (linha única, `area_atual_id` como área de entrada); PATCH com saldo → 409 `REBANHO_LEDGER_SALDO_SOMENTE_POR_EVENTO`; `nome` ignorado; `estado_esperado` aceito e ignorado; sai a recusa "várias categorias sem ledger" |
| `loteCorrecaoEntradaService.js` | grava só a linha, a data, o setor e a área da entrada; sem a ativação, a correção é bloqueada (`fazenda_sem_ledger`); `nome` ignorado |
| `loteExclusaoService.js` | o retrato sem saldo (entrada de hoje, auditoria nova) está "no estado da entrada"; a busca de vínculo legado por nome olha o rótulo e os nomes da auditoria |
| `rebanhoLedgerOrigemNascimento.js` | a origem NASCIMENTO nasce sem nome nem saldo no cabeçalho |
| `rebanhoLedgerPastoCategoria.js`, `rebanhoLedgerIdentificador.js` | o rótulo da origem é calculado (`rotuloDaOrigem`), não lido de `nome`; a entrada usa só `area_entrada_id` |
| `areaPastagemRepository.js` (`gadoPorArea`) | a ocupação do pasto vem só dos grupos |
| `ledgerPecuarioRepositorioPg.js` | o retrato da entrada sem a situação e a classificação atuais |
| `assistenteFerramentas.js`, `assistenteAcoes.js` | o rebanho do assistente vem só dos grupos; sai o filtro `status` da lista de entradas |
| `propagationRules.js`, `syncEntityReferencesService.js` | a entrada deixa de ser origem de propagação de nome (`ORIGENS.Lote`) e de área atual |
| `errorCodes.js` | saem `REBANHO_CUTOVER_PENDENTE`, `ENTRADA_VARIAS_CATEGORIAS_SEM_LEDGER`, `REBANHO_ATIVACAO_ENTRADAS_COM_HISTORICO`, `REBANHO_ATIVACAO_CORTE_ANTERIOR_AO_HISTORICO`, `REBANHO_ATIVACAO_LOTE_SEM_AREA`; entra `REBANHO_ATIVACAO_EMPRESA_NAO_VAZIA` |
| `scripts/ops` | saem `cutover-rebanho.mjs`, `cutoverRebanhoLib.mjs`, `reset-rebanho-empresa-teste.mjs` e `resetRebanhoEmpresaTesteLib.mjs`; os seeds (`seed-demo-tenant.mjs`, `seed-demo-lotes-mapa.mjs`) sem nome nem saldo |
| `scripts/dev/e2e-*` | as fazendas dos e2e nascem ativadas; a entrada sem nome nem saldo |
| `scripts/deploy/premergeMigrateLib.mjs` | a entrada CONTRACT D-PROD-412 e o manifesto |
| `scripts/gates/gate-rebanho-ssot.mjs` | regra nova `P412-SEM-FAZENDA-SEM-LEDGER` |
| App: `mapaCacheService.js` | o mapa lê só os grupos (sai a leitura das entradas `status = 'Ativo'`) |
| App: `DetalhesLote.jsx`, `manejoRebanhoService.js` | sai a mensagem "cutover pendente" e o formulário antigo de renomear lote (`RenomearLoteForm.jsx`, apagado) |
| App: `FormularioLote.jsx`, `TabelaLotes.jsx`, `CadastroLotes.jsx`, `campoEngine.js`, `correcaoEntrada.js`, `saldoLote.js`, `loteCadastroService.js` | sem a chave "Ativo" e sem a coluna "Status" na entrada; o sexo da entrada é o da primeira linha; o PATCH não leva situação nem nome; sem a sincronização do nome e sem o estado esperado do saldo; o "estado divergente" do cabeçalho saiu |
| App: `linhasDaEntrada.js`, `filtroTela.js`, `FormularioMovimentacaoLote.jsx` | saem a mensagem "várias categorias sem ledger", o filtro `status` do assistente e a leitura morta das entradas `Ativo` |

### Renames de coluna (não feitos nesta missão) — o impacto

| Rename do plano | API | App | Fila do aparelho (offline) | Documentos guardados |
|---|---|---|---|---|
| `numero_lote` → `numero_entrada` | o campo da resposta da entrada e das origens dos grupos (`numero_entrada` já existe nas origens) e o corpo da correção; a unique `[cliente_id, numero_lote]` | a coluna "Nº da entrada", a busca, o rótulo, o histórico | a entrada criada sem internet não leva o número (o servidor numera): sem impacto | `AuditLog` da entidade `Lote` e documentos de outros módulos que copiaram `numero_lote` (só leitura histórica) |
| `motivo_entrada` → `tipo` | corpo da criação, da edição e da correção; o filtro do assistente (`motivo`) | o formulário (lista de tipos), a coluna "Motivo", o rótulo | itens antigos na fila com `motivo_entrada`: o servidor teria de aceitar os dois nomes por uma janela | a auditoria e o evento ENTRADA (`dados`) guardam o nome antigo |
| `area_entrada_*` → `area_destino_*` | corpo da criação e da correção; a resposta; a propagação do nome da área (`DEPENDENTES_NOME_AREA`) | o formulário, a coluna "Área Entrada", o mapa (pasto da chegada) | itens antigos na fila com `area_entrada_id`: o mesmo cuidado acima | a auditoria guarda o nome antigo |

Mudariam o contrato da API, o app e a fila do aparelho sem ganho no banco; ficam para uma missão própria, com a janela de compatibilidade.

## Conferência da GARANTIA

- **Totais de cabeças idênticos:** o saldo vem das posições e das partidas, que a migration não toca (prova CAB-05: o retrato de entradas, linhas, grupos, partidas, pesos e eventos é idêntico antes e depois, 83 cabeças nos grupos; o cabeçalho dizia outro número, que era valor morto). Em produção, 99 grupos e **4.329** cabeças antes e depois (runbook §3 e §5).
- **O que entrou não se perde:** a guarda recusa entrada com cabeças no cabeçalho e sem linha (prova CAB-03).
- **Só sai o que é cadastro morto:** a guarda recusa fazenda com rebanho e sem a ativação (prova CAB-02) e função que cite a tabela (prova CAB-04).
- **Falha fechada:** qualquer recusa desfaz tudo (CAB-02 a CAB-04: o banco fica idêntico e a migration volta a pender).
- **Toda fazenda no ledger:** a empresa nova nasce ativada; a fazenda vazia sem a ativação é ativada pela migration (CAB-05); o servidor recusa a entrada e os manejos sem a ativação.

## Como o peão usa

Nada muda no mapa nem nos manejos. Na "Entrada de animais" some a chave "Ativo" do formulário e a coluna "Status" da lista (a entrada não tem situação; os animais estão nos grupos do mapa). O nome da entrada continua sendo o rótulo automático ("Compra · Faz. Boa Vista · 10/08/2026"). No mapa, o "Editar Informação" é sempre o do grupo (o formulário antigo de renomear lote saiu).

## Sem internet

Nada muda: os comandos do rebanho continuam só online (D-PROD-389). A fila antiga que ainda mande uma entrada no formato antigo (sem `linhas`, com `nome`, `status` e `area_atual_id`) é aceita: vira uma linha, o nome e a situação são ignorados e a área atual vale como área de entrada.

## Testes novos e resultado do verify:all

__RESULTADOS__

## Pendências

- Aplicar a migration em produção pelo runbook, com o GO escrito do proprietário, logo antes do merge.
- Renames de coluna da entrada (`numero_entrada`, `tipo`, `area_destino_*`), com a janela de compatibilidade da fila do aparelho (tabela acima).
- Etapa 5 (outra sessão): a suplementação (`suplementacaoService.js`, `listarLotesAtivosDaEmpresa`) e o bebedouro (`DetalhesBebedouro.jsx`) ainda leem a lista de entradas como "lote vivo" (`status === 'Ativo'`, `area_atual_id`); com esta etapa essas listas ficam vazias (as colunas saíram), como já era o certo no ledger — a leitura certa é a dos grupos.
- O POST genérico `/movimentacoes-mapa` e `/movimentacoes-pecuaria` ainda aceita o fato material numa fazenda sem a ativação (`rebanhoLedgerGuardaGenerica.js`). Depois desta migration nenhuma fazenda fica sem a ativação, então esse caminho não acontece mais em produção; tirá-lo do código muda os testes de outros módulos que usam o POST genérico e fica para a etapa 5.
- A capacidade `rebanho-ledger-cutover-r6` do `/health` continua (marca a versão do servidor; o script que a lia saiu).

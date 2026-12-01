# Rebanho por pasto × categoria — etapa 3A: desenho de implementação (D-PROD-400)

Plano geral: [`REBANHO-PASTO-CATEGORIA-ORIGEM-PLANO.md`](./REBANHO-PASTO-CATEGORIA-ORIGEM-PLANO.md).

## Escolhas do proprietário (2026-11-30, telas de escolha)

| Tema | Escolha |
|---|---|
| Divisão da etapa 3 | **Duas PRs.** A 3A traz o modelo novo, a simulação, a ativação por fazenda e a volta, **sem apagar nem renomear nada**. A 3B (rename `CADANIMAIS`, saída das colunas velhas, NOT NULL e FKs) vem depois da ativação conferida |
| Quem ativa | Eu rodo a simulação e mostro os totais por pasto, categoria, origem e dia. **Ativação só com o GO escrito** |
| Quando ativar a fazenda do proprietário | **Depois da etapa 4.** A 3A entra no ar com a ativação desligada (trava `REBANHO_MODELO_NOVO_ATIVACAO`) |
| Nascimento | Vira uma origem `NASCIMENTO` (linha em `Lote`) **escondida da lista "Entrada de animais"** |
| Retroativo que deixa uma origem negativa | **Recusar com aviso** (`REBANHO_SALDO_ORIGEM_NEGATIVO`); os rateios já feitos não mudam |
| `identificador_desde` | Coluna `DATE`; a trava de migrations (`classificarExpand`) passa a aceitar `DATE` anulável, com teste |

## 0. Limites que moldam o desenho

1. **EXPAND em tabela antiga** (`scripts/deploy/premergeMigrateLib.mjs`, `classificarExpand`): só `ADD COLUMN` anulável sem DEFAULT (VARCHAR/TEXT/INTEGER/BOOLEAN/TIMESTAMP(3)/DECIMAL, **e agora DATE**) e `CREATE INDEX` não único. Sem FK, UNIQUE, CHECK ou DEFAULT em tabela antiga. Portanto na 3A:
   - `PartidaRebanho.origem_id` sem FK (integridade pelo serviço e pela conferência); FK e UNIQUE composto em `Lote` vão para a 3B;
   - `RebanhoLedgerAtivacao.modelo` anulável, sem DEFAULT/CHECK: **NULL = `por_origem`**.
   - Tabela **nova** pode ter FK para tabela antiga.
2. **`gate-rebanho-ssot` (P107-LEDGER-SEM-LOTE)** proíbe o motor de escrever em `Lote`. Exceção explícita: só `rebanhoLedgerOrigemNascimento.js` chama `tx.lote.create`, só com `motivo_entrada='NASCIMENTO'` e `nascimento_evento_id`.
3. **Ids de posição dentro de JSON** (`EventoRebanho.dados.pesos_derivados`, `MovimentacaoMapa.dados.linhas[].maes_posicao_ids`): todo evento do modelo novo leva `dados.modelo='pasto_categoria'`. As conferências causais antigas (`verificarCausalidadeDePeso`, `violacoesDePrecondicao` em `rebanhoLedgerNucleo.js`) ganham `AND NOT (ev.dados ? 'modelo')` — neutro para empresa nunca migrada; as do modelo novo só olham eventos marcados e traduzem matrizes antigas por `RebanhoPosicaoMigrada`.
4. **Tempo:** transação interativa com `timeout: 50_000, maxWait: 5_000` (Vercel `maxDuration` 60). Leitura em poucas consultas, conta em memória, escrita em massa (`createMany`, `UPDATE … FROM unnest`).
5. **Testes:** `limparBanco` (`backend/tests/helpers.mjs`) apaga as tabelas novas antes de posição, partida e `Lote`.

## 1. Migration EXPAND `20261202100000_rebanho_modelo_pasto_categoria`

Colunas e índices em tabelas antigas (anuláveis, sem DEFAULT):

```sql
ALTER TABLE "PartidaRebanho" ADD COLUMN "origem_id" VARCHAR(64);
CREATE INDEX "PartidaRebanho_posicao_origem_dia_idx" ON "PartidaRebanho"("cliente_id","posicao_id","origem_id","data_operacional");
CREATE INDEX "PartidaRebanho_cliente_origem_idx" ON "PartidaRebanho"("cliente_id","origem_id");
ALTER TABLE "RebanhoLedgerAtivacao" ADD COLUMN "modelo" VARCHAR(24);
ALTER TABLE "RebanhoLedgerAtivacao" ADD COLUMN "modelo_ativado_em" TIMESTAMP(3);
ALTER TABLE "RebanhoLedgerAtivacao" ADD COLUMN "modelo_ativado_por_usuario_id" VARCHAR(64);
ALTER TABLE "PosicaoRebanho" ADD COLUMN "identificador_desde" DATE;
ALTER TABLE "Lote" ADD COLUMN "nascimento_evento_id" VARCHAR(64);
CREATE INDEX "Lote_cliente_nascimento_evento_idx" ON "Lote"("cliente_id","nascimento_evento_id");
```

Tabelas novas (todas com `cliente_id` primeiro, FK composta pelo tenant, Restrict, `UNIQUE (cliente_id, id)`, RLS no bloco DO padrão):

- **`RebanhoMigracaoModelo`** — cabeçalho de cada ativação: `id, cliente_id, empresa_id, operation_id VARCHAR(160), assinatura VARCHAR(64), ativada_em TIMESTAMP(3) NOT NULL, ativada_por_usuario_id, desfeita_em, desfeita_por_usuario_id, volta_operation_id, relatorio JSONB NOT NULL DEFAULT '{}', createdAt, updatedAt`. UNIQUE `(cliente_id, empresa_id, id)`; INDEX `(cliente_id, empresa_id, ativada_em)`; CHECK `(desfeita_em IS NULL) = (desfeita_por_usuario_id IS NULL)`.
- **`RebanhoPosicaoMigrada`** — uma linha por posição antiga: `id, cliente_id, empresa_id, migracao_id, posicao_antiga_id, posicao_nova_id, origem_antiga VARCHAR(512) NOT NULL` (marcador antigo: id da entrada, `nascimento`, `legado:<id>`, `nascimento-legado:<id>`), `origem_id VARCHAR(64)`, `migrado_em`. UNIQUE `(cliente_id, migracao_id, posicao_antiga_id)`; INDEX `(cliente_id, posicao_nova_id, origem_antiga)`, `(cliente_id, posicao_antiga_id)`. FKs para a migração, para as duas posições (`PosicaoRebanho(cliente_id, empresa_id, id)`) e `(cliente_id, origem_id)` → `Lote(cliente_id, id)`.
- **`RebanhoMigracaoItem`** — o que a volta desfaz: `id, cliente_id, empresa_id, migracao_id, tipo VARCHAR(32), registro_id VARCHAR(64) NOT NULL, registro_original_id, posicao_antiga_id, delta_original INTEGER, ativa_original BOOLEAN, origem_id VARCHAR(64), createdAt`. CHECK `tipo IN ('partida_reapontada','partida_dividida','peso_desativado','peso_criado','tarefa_reapontada','origem_nascimento_criada','partida_posterior_movida')`, `(tipo <> 'partida_dividida' OR registro_original_id IS NOT NULL)` e `(tipo <> 'partida_posterior_movida' OR registro_original_id, posicao_antiga_id e origem_id preenchidos)` — gravado pela VOLTA para cada partida do modelo novo (grupo de onde saiu, posição antiga, origem). UNIQUE `(cliente_id, migracao_id, tipo, registro_id)`; INDEX `(cliente_id, migracao_id, tipo)`. **Sem FK em `registro_id`.**

## 2. Motor do modelo `pasto_categoria`

- **Despacho na porta:** cada função de escrita existente ganha uma linha `if (ehPastoCategoria(ativacao)) return <funcao>PastoCategoria(...)`. O caminho `por_origem` não muda.
- **Ativação lida sob trava:** todo comando que despacha lê a ativação por `ativacaoTravadaDaEmpresa` (`rebanhoLedgerNucleo.js`): `Empresa FOR SHARE` antes de ler o modelo, na mesma transação, antes de área, posição ou lote (ordem Empresa → áreas → posições, a mesma da migração e da volta, que travam a Empresa `FOR UPDATE`). Um comando que chega durante a ativação ou a volta espera e roda inteiro no modelo de antes ou inteiro no de depois — nunca a implementação antiga sobre grupos migrados (nem a nova sobre posições devolvidas).
- **Identidade** (`rebanhoLedgerGrupo.js`, puro): `identificadorNormalizado = upper(trim(sigla)) || upper(trim(nome)) || null`; `chaveDoGrupo = JSON ['pc', categoria normalizada, sexo normalizado, categoria_manejo_id, identificador]` (prefixo `pc` evita colisão com as chaves antigas no mesmo UNIQUE); `nomeDoGrupo` = "Pasto · Categoria (· Identificador)"; `posicaoDoGrupo` grava `lote_entrada_id=null`, `linhagem=[]`, `identificador_desde` quando há identificador.
- **Primitivas por origem** (`rebanhoLedgerOrigem.js`): `saldosPorOrigemNaData`, `repartirSaida`, `inserirPartidasComOrigem`, `primeirosSaldosNegativosPorOrigem` (`PARTITION BY posicao_id, origem_id`), `validarEReprojetarPorOrigem` (409 `REBANHO_SALDO_ORIGEM_NEGATIVO`), `verificarDependenciasTemporaisModeloNovo`, `exigirPosicoesDoModelo` (409 `REBANHO_POSICAO_MIGRADA` com `posicao_nova_id`).
- **Proporcional** (`backend/src/modules/rebanhoLedger/proporcional.js`; a cópia idêntica no app e o teste de paridade entram na etapa 4, quando uma tela usa o rateio — sem arquivo morto no app): inteiros, maiores restos, desempate data de entrada mais antiga (nula por último) → `numero_entrada` (numérico quando só dígitos) → id; erro se Q > S ou Q ≤ 0.
- **Caminhos** (`rebanhoLedgerPastoCategoria.js`; todo evento com `dados.modelo` e `dados.origens`; ponte `lote_ids` = posições + origens tocadas):

| Caminho | Modelo novo |
|---|---|
| Entrada | uma posição de grupo por linha; partida `+q` com origem = a entrada; peso ponderado com o grupo (desconhecido contamina) |
| Transferência | proporcional na fonte; destino = mesmo grupo na área de destino, mesmas origens |
| Morte/abate | `distribuirBaixa` como hoje; dentro da posição, proporcional (origem escolhida = etapa 4) |
| Mudança de categoria | proporcional da fonte; destino = grupo novo com o mesmo identificador e as mesmas origens |
| Junção | grupo igual já é a mesma posição; entre identificadores diferentes vira movimento total por origem |
| Nascimento | `rebanhoLedgerOrigemNascimento.js` cria `Lote` `NASCIMENTO` (escondida da lista); filhotes no grupo com essa origem |
| Pesagem | por posição (o grupo) |
| Correção de entrada | só se todas as partidas da origem são do próprio ENTRADA e nada depois toca o grupo; senão `LOTE_CORRECAO_ENTRADA_BLOQUEADA` `origem_com_movimento`. **Limite:** entrada trazida pela migração (partida `partida_reapontada`/`partida_dividida` numa migração com `desfeita_em IS NULL`) não se corrige — `LOTE_CORRECAO_ENTRADA_BLOQUEADA` `entrada_migrada` —, porque a volta restaura `delta_original`/`posicao_antiga_id` e a conferência dela divergiria; só a entrada lançada depois da ativação se corrige (a volta a leva como partida posterior) |
| Exclusão de entrada | busca por `origem_id = lote.id` |
| Cancelamento | pelo `evento_id`; valida por origem |
| Exclusão definitiva | `posicaoSemUso` conta `RebanhoPosicaoMigrada` e `RebanhoMigracaoItem` |
| Editar informação | mudar o identificador normalizado → 409 `REBANHO_IDENTIFICADOR_POR_COMANDO` (comando do identificador = etapa 4) |

- **Trava:** a ativação só roda com `REBANHO_MODELO_NOVO_ATIVACAO=on` (desligada → 409 `REBANHO_MODELO_NOVO_DESLIGADO`). Simulação sempre liberada para admin; a volta nunca passa pela trava.
- **Lista de entradas:** `GET /lotes` esconde `motivo_entrada='NASCIMENTO'`.

## 3. Migração por empresa, conferência e volta

Arquivos: `rebanhoLedgerMigracaoCalculo.js` (puro), `rebanhoLedgerConferencia.js`, `rebanhoLedgerModeloNovo.js`, `rebanhoLedgerVolta.js`.

1. **Travas e leitura:** `Empresa FOR UPDATE` → áreas → posições (ordem de id). Exige ledger ativo e `modelo` NULL/`por_origem`. Instantâneo: posições, eventos (inclusive cancelados), partidas, pesos, `Lote` citadas, partes da ponte das mudanças de categoria, tarefas com `posicao_id`.
2. **`reconstruir` (puro):** marcador de cada posição pela `origemDaPosicao` atual; grupo = (área, `chaveDoGrupo`); uma origem `NASCIMENTO` por evento de nascimento (ativo ou cancelado); eventos em ordem (data, registrado_em, id) com adiamento dentro do dia (sem progresso → divergência `MIGRACAO_ORDEM_DO_DIA`); saídas repartidas pelo proporcional; destino herda as origens (transferência por `dados.itens`, mudança pela ponte, junção por `dados.principal/origens`; ambíguo → `MIGRACAO_PAREAMENTO`); **fato do modelo novo já desfeito por uma volta** (`dados.modelo`, ids de GRUPO no JSON): pareado pela origem de cada partida gravada em `partida_posterior_movida` — a saída tira exatamente aquela origem da posição antiga (origem NASCIMENTO de migração anterior → a chave `nasc:<evento>:…` da posição; o que faltar, proporcional com aviso `MIGRACAO_ORIGEM_POSTERIOR`) e a chegada recebe o que saiu da mesma origem; o JSON e o `EventoRebanho` não mudam; positivas sem fonte → origem do marcador ou do nascimento; cada partida → 1..n partes com Σ = delta. Pesos por grupo em **todo dia em que muda peso ou saldo** (`combinarPesos`), gravando só quando muda.
3. **Gravação:** `Lote` de nascimento, `RebanhoMigracaoModelo`, posições novas, `RebanhoPosicaoMigrada`, partidas reapontadas/divididas (com itens), pesos antigos desativados e novos criados (com itens), `LancamentoTarefa.posicao_id` reapontado (item), `reprojetar`, `modelo='pasto_categoria'`. **Nada em `EventoRebanho` nem em documentos JSON.**
4. **Conferência na mesma transação:** Σ cabeças no fim de cada dia por empresa, pasto, categoria e pasto × categoria; partida a partida (mesmo evento, data, ativa, Σ partes = delta); origem (nenhuma negativa, conservação, contra a `linhagem` nas junções, contra as cabeças da entrada); peso por grupo por dia (tolerância 0,0001); eventos por (tipo, situação, data); `Lote` antigas sem alteração. Qualquer diferença → 409 `REBANHO_MIGRACAO_DIVERGENTE` com relatório (até 200 diferenças).
5. **Relatório e assinatura:** totais antes/depois, contagens, `diferencas[]`, `avisos[]`; `assinatura` = sha256 do relatório canônico + `max(updatedAt)` e contagens.
6. **Simulação** = mesma rotina com `gravar`, terminando em exceção que força ROLLBACK. **Ativação** = idempotente (`operation_id`), confere a assinatura (`REBANHO_MODELO_NOVO_SIMULACAO_DESATUALIZADA`), grava só com zero diferenças.
7. **Volta:** partidas originais voltam (`posicao_antiga_id`, `delta_original`, `origem_id=NULL`), partes divididas apagadas; partidas posteriores à ativação vão para onde as cabeças da origem estão **de fato** — razão (grupo, origem) → {posição antiga: saldo} montada das partes da migração e andada em ordem causal (data → registrado_em → evento → partida, saídas que esperam as chegadas do mesmo dia): a saída tira da posição antiga de maior saldo da origem (empate: a mais antiga, depois o id) e, se não cabe, **se divide** (linha nova com o mesmo evento, data e situação); sem saldo → 409 `REBANHO_VOLTA_DIVERGENTE` (`saldo_da_origem_insuficiente`); a chegada de um movimento vai para a posição antiga que já tem a origem, senão por `RebanhoPosicaoMigrada(posicao_nova, marcador)` ou nova posição antiga (limite: identificador posto ou retirado no modelo novo volta ao da entrada); cada partida levada grava `partida_posterior_movida`. Pesos criados apagados, desativados reativados se o evento ainda está ativo, pesos do período novo movidos para as posições antigas com cabeças **daquele grupo** no dia; tarefas de volta; `reprojetar`; `modelo='por_origem'`; conferência por dia (inclui nenhum saldo negativo) → 409 `REBANHO_VOLTA_DIVERGENTE`; erro inesperado do banco dentro da volta também vira esse 409 (nunca 500).

## 4. Rotas (admin do tenant, schema estrito)

| Rota | Corpo | Resposta |
|---|---|---|
| `POST /rebanho/modelo-novo/simulacao` | `{empresa_id}` | 200 `{empresa_id, pode_ativar, assinatura, totais, resumo, diferencas[], avisos[]}` |
| `POST /rebanho/modelo-novo/ativacao` | `{operation_id, empresa_id, assinatura_simulacao}` | 201 `{empresa_id, modelo, migracao_id, resumo, conferencia, replay}` |
| `POST /rebanho/modelo-novo/volta` | `{operation_id, empresa_id, motivo}` | 200 `{…, replay}` |
| `GET /rebanho/modelo-novo/situacao?empresa_id` | | `{modelo, ativado_em, migracoes[]}` |

Códigos novos (409): `REBANHO_MODELO_NOVO_DESLIGADO`, `REBANHO_MODELO_NOVO_JA_ATIVO`, `REBANHO_MODELO_NOVO_INATIVO`, `REBANHO_MODELO_NOVO_SIMULACAO_DESATUALIZADA`, `REBANHO_MIGRACAO_DIVERGENTE`, `REBANHO_VOLTA_DIVERGENTE`, `REBANHO_SALDO_ORIGEM_NEGATIVO`, `REBANHO_ORIGEM_SEM_SALDO` (reservado, etapa 4), `REBANHO_POSICAO_MIGRADA`, `REBANHO_IDENTIFICADOR_POR_COMANDO`.

## 5. Leitura `GET /rebanho/posicoes` (modelo novo)

Só posições `["pc",…` com quantidade > 0; mesmo formato de hoje com `lote_entrada_id:null`, `origem:null`, `linhagem:[]`, `numero_lote:null`, mais **`origens[]`** `[{origem_id, cabecas, numero_entrada, tipo, data_entrada, rotulo}]`, **`data_entrada`** = início da ocupação contínua, `sistema_produtivo` da origem com mais cabeças, `modelo:'pasto_categoria'` no topo. A tela não muda. `verificarLedger` ganha partidas sem origem, negativos por origem e conservação.

## 6. Testes

- `backend/tests/rebanhoProporcional.test.mjs` (100/50/1 com 10 → 7/3/0; casos-limite; 1000 casos com semente fixa).
- `backend/tests/rebanhoMigracaoCalculo.test.mjs` (puro).
- `backend/tests/rebanhoModeloNovoMigracao.test.mjs` (banco): junção já feita + morte + transferência; nascimento; mudança de categoria; transferência ida e volta; cancelados; peso desconhecido e o exemplo 200/400; mesma sigla de entradas diferentes; simulação não grava; assinatura desatualizada; divergência forçada; idempotência; não admin; empresa não ativada intacta.
- `backend/tests/rebanhoModeloNovoComandos.test.mjs`, `backend/tests/rebanhoModeloNovoVolta.test.mjs`, `backend/tests/rebanhoModeloNovoLeitura.test.mjs`.

## 7. Pacotes de trabalho

- **WP-0 (primeiro, sequencial):** migration, schema, trava de migrations (DATE), manifesto/RLS, preflight, gate SSOT, `helpers.mjs`, códigos de erro, arquivos novos com contrato e stub, `proporcional.js` (+ cópia e testes), `rebanhoLedgerGrupo.js`, `rebanhoLedgerOrigem.js`, **todas** as edições em arquivos existentes (despachos, filtro `NOT (dados ? 'modelo')`, `posicaoSemUso`, lista de entradas sem NASCIMENTO). Todas as suítes atuais passando.
- **Paralelos depois:** WP-B motor (`rebanhoLedgerPastoCategoria.js`, `rebanhoLedgerOrigemNascimento.js`, testes de comandos); WP-C migração/simulação/ativação/rotas; WP-D leitura; WP-E volta.
- **Fim (líder):** integração completa, runbook de ativação, relatório, decisão, `verify:all`.

## 8. Riscos aceitos

- Peso desconhecido contamina o grupo (regra do `combinarPesos`).
- Cancelar fato anterior à ativação desativa só a observação migrada ancorada nele.
- O peso **projetado** pode mudar nos grupos migrados (a conferência garante o peso gravado; o relatório avisa).
- Grupo maior → mais bloqueios "nada depois" no cancelamento.
- Antes da etapa 5, documentos novos de outros módulos ficam com `lote_id=null` — por isso a ativação espera a etapa 4 (e o relatório da simulação avisa o que é da etapa 5).

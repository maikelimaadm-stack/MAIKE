FATIA 5b — CONTRACT da coluna acesso · branch claude/cocho-leitura-acesso-contract · PR #536

# Cocho de suplementação, fatia 5b: sai a coluna "acesso" da leitura de cocho (D-PROD-442)

> **Migration aplicada em produção em 2026-12-04 às 16:06:31 UTC**, com o GO do proprietário, pelo caminho B do [runbook](./MAIKE-LEITURA-COCHO-ACESSO-CONTRACT-RUNBOOK-RELEASE.md) (ensaio com ROLLBACK antes). `SCHEMA_APPLIED_PROD: SIM`, 95 migrations. A PR #536 foi mergeada logo depois (`1de655323`). O Registro do runbook tem o antes, o ensaio, a aplicação e o depois.

## O que foi feito

1. **Migration CONTRACT `20261209100000_leitura_cocho_acesso_contract`**, a 94ª pasta:
   - **guarda DO pinada**, como primeira instrução:
     - `lock_timeout` 5s e `statement_timeout` 300s, locais à transação;
     - `pg_advisory_xact_lock(72707369)`;
     - a tabela, a coluna `acesso` e o CHECK `LEITURACOCHO_acesso_check` existem;
     - nenhuma função ou procedure de schema não-sistema cita `"LEITURACOCHO"`;
     - `LOCK TABLE … IN ACCESS EXCLUSIVE MODE`;
   - **depois, 2 instruções pinadas**, sem `CASCADE` e sem `IF EXISTS`:

     ```sql
     ALTER TABLE "LEITURACOCHO" DROP CONSTRAINT "LEITURACOCHO_acesso_check";
     ALTER TABLE "LEITURACOCHO" DROP COLUMN "acesso";
     ```

   A guarda não depende de a tabela estar vazia. O número da decisão não está no arquivo.
2. **Entrada fechada** em `MIGRATIONS_CONTRACT_APROVADAS`, a vigésima quarta:
   - `decisao: 'D-PROD-442'`;
   - `guarda_sha256`;
   - `drop: []`;
   - `literais_guarda: ['LEITURACOCHO']`;
   - as 2 instruções em `alter_antigas`.

   O checksum do arquivo está em `MIGRATIONS_APROVADAS`. A barreira do runner (`exigirContractAutorizado`) lê essa lista, então o código dela não muda: ela passa a exigir `MIGRATION_CONTRACT_AUTORIZADO=D-PROD-442`.
3. **Prisma:** sai `acesso` do model `LeituraCocho`. O `migrate diff` contra o banco migrado é vazio.
4. **Servidor (`backend/src/modules/leiturasCocho/`):**
   - não grava nem devolve `acesso`;
   - o POST continua aceitando `acesso` (BOM, RUIM ou null; `ACESSOS_LEGADOS`) e o ignora;
   - valor fora disso continua 400;
   - o campo continua na impressão digital do `operation_id`, para o reenvio de uma leitura antiga casar com o recibo;
   - o assistente não cita mais o acesso.
5. **App:**
   - `leituraCocho.js` perde `ACESSOS`, `ROTULO_ACESSO` e o aviso "Acesso ruim";
   - o detalhe do cocho perde a célula "Acesso" e o acesso no texto e no selo da leitura;
   - a porta (`CAMPOS_DA_LEITURA`) não leva mais `acesso`;
   - a fila do aparelho sobe a leitura antiga com o `acesso` que foi guardado (`corpoDaLeituraDaFila`).
6. **Testes ajustados**, mantendo o que cada um conferia, e testes novos para a migration, o classificador, o runner e a compatibilidade.
7. **Documentos:** D-PROD-442 em `DECISIONS.md` (marcador em D-PROD-443), o runbook, este relatório e uma linha em `CURRENT-STATE.md`.

## SHA-256 pinados

| O quê | SHA-256 |
|---|---|
| Arquivo `migration.sql` (`MIGRATIONS_APROVADAS`, checksum de `_prisma_migrations`) | `1c07e99df30c30ff96526145db1fd43ec58f20704f130209accc8ac9a122d340` |
| Guarda (`guarda_sha256`: o corpo do DO sem comentários e com espaços colapsados) | `bd057cd4662224aa459be59167ecc240aa2be871c2dcba8ee947cfd06722043a` |

Classificação, sozinha como na release: `ok`, modo `CONTRACT`. O descritor:

- `colunas_removidas: ['LEITURACOCHO.acesso']`;
- `constraints_removidas: ['LEITURACOCHO.LEITURACOCHO_acesso_check']`;
- o resto vazio.

## O que é diferente do pedido, e por quê

1. **O CHECK sai à parte, antes do DROP COLUMN.** O pedido falava só do `DROP COLUMN "acesso"`. O `DROP COLUMN` levaria o CHECK junto, sem que ele estivesse no texto. Escrito, ele fica pinado e aparece no descritor (`constraints_removidas`). A guarda também confere que o CHECK existe com o nome pinado.
2. **São 93 migrations anteriores, não 94.** A pasta de migrations tem 93 migrations antes desta, mais o `migration_lock.toml`. Esta é a 94ª, e os testes contam 94 pastas.
3. **O `acesso` continua na impressão digital do código único** (`fingerprintDePayload`), mesmo sem ser gravado. Tirá-lo faria o reenvio de uma leitura que já chegou com `acesso` dar 409 `IDEMPOTENCY_CONFLICT`. Pelo mesmo motivo, a fila do aparelho reenvia o `acesso` que guardou (`corpoDaLeituraDaFila`).
4. **A rota continua validando `acesso`** contra BOM/RUIM (ou null). Assim o contrato da API não muda para o app antigo: valor inválido era e continua 400.
5. **Bancos de teste próprios:**
   - o teste novo da migration cria e apaga `maike_lca_teste`;
   - os testes de migration que já existiam usam os bancos deles (`maike_ren_teste`, `maike_eem_teste`, `maike_simplifica_teste` e outros), criados e apagados por eles mesmos;
   - todos são criados a partir de `maike_contract_acesso`, nunca do `maike_dev`.
6. **`node_modules` no worktree:** é uma cópia por hardlink do checkout principal, com `.prisma` e `@prisma/client` copiados de verdade, para gerar o cliente sem `acesso` sem mexer no do checkout principal. Não é versionada.

## O que NÃO foi feito, e por quê

- **Nada foi aplicado em produção** nem em banco remoto. A ordem e o GO estão no runbook.
- **Sem push e sem PR.** A PR é aberta depois da #534.
- **A leitura antiga no cache do aparelho** (com `acesso`) não é limpa. O app simplesmente não mostra mais o campo.

## Arquivos mexidos

- **Migration:** `backend/prisma/migrations/20261209100000_leitura_cocho_acesso_contract/migration.sql` (nova).
- **Prisma:** `backend/prisma/schema.prisma`.
- **Premerge:**
  - `scripts/deploy/premergeMigrateLib.mjs`: `MIGRATIONS_APROVADAS` e `MIGRATIONS_CONTRACT_APROVADAS`;
  - `scripts/dev/ensaio-categoria-manejo-cadcategoria.mjs` e `scripts/dev/ensaio-patrimonio-simplifica.mjs`: a pasta nova na lista das posteriores.
- **Servidor:**
  - `backend/src/modules/leiturasCocho/leituraCochoService.js`: `ACESSOS_LEGADOS`, `comoLeituraPublica`, `inserirLeitura` e a impressão digital;
  - `backend/src/modules/leiturasCocho/leituraCochoRoutes.js`;
  - `backend/src/modules/assistente/assistenteFerramentas.js`;
  - `backend/src/app.js` (comentário).
- **App:**
  - `src/domain/suplementacao/leituraCocho.js`;
  - `src/components/mapa/DetalhesPontoSuplementacao.jsx`;
  - `src/apis/leituras-cocho/leituraCochoNativePort.js` (`CAMPOS_DA_LEITURA` e `corpoDaLeituraDaFila`);
  - comentários em `src/services/leituraCochoService.js`, `src/services/mapaCacheService.js` e `src/lib/offline/sincronizacao/tiposDeEnvio.js`.
- **Testes:**
  - `scripts/tests/deploy/premerge-migrate.test.mjs`, `migrations.test.mjs` e `alvo-banco.test.mjs`;
  - `backend/tests/leituraCochoAcessoContractMigration.test.mjs` (novo);
  - `backend/tests/leituraCochoNativo.test.mjs`, `cochoFatia5D441.test.mjs`, `cochoFatia1D437.test.mjs`, `assistenteLeitura.test.mjs`, `g2PontosLigacoes.test.mjs` e `sincronizacaoIncremental.test.mjs`;
  - `backend/tests/categoriaManejoCadcategoriaMigration.test.mjs`, `estoqueEntradasMotivosMigration.test.mjs`, `patrimonioSimplificaMigration.test.mjs` e `rebanhoCadanimaisRenomesContractMigration.test.mjs`;
  - `tests/smoke/leituraCocho.test.jsx`, `leituraCochoOffline.test.js`, `detalhesV12Cocho.test.jsx`, `detalhesV12Deposito.test.jsx` e `fixtures/suplementacaoPasto.js`.
- **Documentos:** `docs/engineering/DECISIONS.md`, `CURRENT-STATE.md`, o runbook e este relatório.

## Testes

Todos rodaram localmente. O Postgres foi o local, no banco `maike_contract_acesso`, criado e apagado para esta missão.

- **Classificador** (`scripts/tests/deploy/premerge-migrate.test.mjs`):
  - **B59a:** a migration sozinha é CONTRACT; checksum, guarda e as 2 instruções pinados; é a última do manifesto;
  - **B59b:** recusa com CASCADE, IF EXISTS, outra coluna, ordem trocada, sem o DROP do CHECK, guarda alterada, instrução a mais, outro nome e byte a mais;
  - **B59c:** ordem de produção. Com 94 concluídas (a 94ª é `20261208100000_tipo_atividade_cadastro`, da PR #535, aplicada antes do merge dela), a única pendente é esta. A barreira exige a D-PROD-442 exata e a release isolada. Depois dela ficam 95, sem nada pendente;
  - B1, B8-0 (vinte e quatro entradas), B58a/B58c e as contagens 93 → 94 ajustados.
- **Barreira do runner** (`scripts/tests/deploy/migrations.test.mjs`): **B36-1 a B36-4**, com recusa sem a decisão exata, segue com `D-PROD-442`, recusa junto da D-PROD-415 e a linha aberta ou revertida continua pendente. Também **AB-05** (`alvo-banco.test.mjs`).
- **PostgreSQL real** (`backend/tests/leituraCochoAcessoContractMigration.test.mjs`):
  - **LCA-01:** a partida tem 93 e há leituras com acesso BOM e RUIM;
  - **RED, nada muda:**
    - **LCA-02:** função que cita a tabela;
    - **LCA-03:** CHECK com outro nome;
    - **LCA-04:** coluna ausente;
    - **LCA-05:** visão que usa a coluna. O DROP sem CASCADE falha e o CHECK volta;
  - **LCA-06 (GREEN):** a coluna e o CHECK saem, o resto de cada linha não muda (nem o `updatedAt`), os outros CHECKs valem, a leitura nova é gravada sem acesso, a RLS segue e o `migrate diff` é vazio;
  - **LCA-07:** a 2ª execução não muda nada.
- **Servidor:**
  - `leituraCochoNativo.test.mjs`, com o **LC-ID-06** novo: com `acesso` RUIM e o mesmo `operation_id` duas vezes, sai a mesma leitura, sem `acesso`. O mesmo código sem `acesso` dá 409;
  - `cochoFatia5D441.test.mjs`: T5-04, o app antigo manda RUIM e nada é gravado nem devolvido;
  - `cochoFatia1D437.test.mjs`.
- **App:**
  - `leituraCocho.test.jsx`, com `corpoDaLeituraDaFila`, os avisos sem "Acesso ruim" e o detalhe sem "Acesso";
  - `leituraCochoOffline.test.js`, com o **LO-07** novo: a leitura antiga na fila sobe com o `acesso` guardado;
  - `detalhesV12Cocho.test.jsx`.

Os comandos e os resultados reais estão no relatório final da sessão.

## Release

Pelo [runbook](./MAIKE-LEITURA-COCHO-ACESSO-CONTRACT-RUNBOOK-RELEASE.md):

1. GO;
2. backup;
3. o "antes" (94 concluídas e o número de leituras);
4. o ensaio com ROLLBACK;
5. a aplicação (caminho A com `--contract D-PROD-442` ou caminho B);
6. o merge logo depois;
7. o "depois".

**Janela de risco:** do passo 5 até o servidor novo no ar, o servidor antigo pede a coluna que saiu e a **leitura de cocho responde 500** por alguns minutos. O mapa abre, os lançamentos do cocho seguem e nada é gravado errado.

## Para o proprietário testar à mão

Depois da release:

1. Abrir um cocho no mapa: a última leitura aparece sem a linha "Acesso".
2. Registrar uma leitura nova. Ela aparece no detalhe e no farol.
3. Excluir a leitura de teste.

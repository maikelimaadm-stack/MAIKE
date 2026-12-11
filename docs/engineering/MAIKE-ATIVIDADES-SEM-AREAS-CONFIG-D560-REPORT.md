# MAIKE-ATIVIDADES-SEM-AREAS-CONFIG — relatório (D-PROD-560)

**Data:** 2026-12-11 · **Decisão:** D-PROD-560 · **Tipo:** banco (CONTRACT aditiva) e servidor · **Visual:** nenhum (PR visual irmã, D-PROD-558) · **Build novo do app:** não

## O pedido

1. Lançar uma atividade que não é de pasto: "Sem áreas", num centro de custo da fazenda (Sede, Oficina).
2. Lançar a mesma atividade em vários pastos de uma vez, repartida pelo tamanho de cada um.
3. Lançar a máquina sem as horas. Quando houver horas, poder digitar a leitura inicial.

## Migration `20261221100000_atividades_sem_areas`

- Tipo: CONTRACT aditiva, a vigésima sétima entrada de `MIGRATIONS_CONTRACT_APROVADAS` (decisão `D-PROD-560`). A allowlist EXPAND recusa trocar CHECK e tirar NOT NULL de tabela antiga.
- Guarda `DO $$` pinada:
  - `lock_timeout` 5s, `statement_timeout` 120s e trava consultiva;
  - confere que as 3 tabelas existem, que as 2 colunas e a FK novas ainda não existem, que os 2 CHECKs atuais existem e que as 3 leituras estão NOT NULL (senão aborta sem mudar nada);
  - `LOCK TABLE … IN ACCESS EXCLUSIVE MODE` nas 2 tabelas.
- As 10 instruções pinadas (`alter_antigas`):
  - `ApontamentoAtividade` ganha `centro_custo_id VARCHAR(64)` e `centro_custo_nome VARCHAR(255)`, anuláveis;
  - FK `(cliente_id, empresa_id, centro_custo_id)` para `CentroCusto`, `ON DELETE RESTRICT ON UPDATE CASCADE`;
  - o CHECK `ApontamentoAtividade_etapa_ou_avulso_check` sai e volta: com etapa, ou o avulso com tipo e (pasto sem centro de custo, ou centro de custo sem pasto);
  - `leitura_inicial`, `leitura_final` e `uso` de `ApontamentoAtividadeMaquina` sem NOT NULL;
  - o CHECK `ApontamentoAtividadeMaquina_leitura_check` sai e volta: as 3 vazias, ou as 3 preenchidas com inicial ≥ 0, final > inicial e uso = final − inicial.
- Depois, pela allowlist, o índice `ApontamentoAtividade_cliente_id_centro_custo_id_idx` em `(cliente_id, centro_custo_id)`.
- Nada é apagado, nenhum DML. Toda linha que já existe continua válida nos CHECKs novos.
- sha256 do arquivo: `07c88c1572ee3f20a470bc92963912126fced9b6224b4ecb7680e837129d7d1b`.
- sha256 da guarda: `ae6ad66ea10b2f0fcf41f36af989cf2b66f23d54f12b88ab3b8f03c752772320`.
- O runner (`deploy:migrate`) só aplica com `MIGRATION_CONTRACT_AUTORIZADO=D-PROD-560`, nunca junto de outra CONTRACT. **Aplicada em produção em 2026-12-11** (GO "Pode aplicar" do dono; caminho B, com ensaio em transação desfeita antes; depois: 108 concluídas, checksum `07c88c15…7d1b` com 1 passo, 2 colunas novas, FK e índice, 3 leituras anuláveis, RLS ligado, 0 linhas).

## Contrato da API

| Rota | O que muda |
|---|---|
| `POST /processos-area/avulsos` | `area_id` OU `centro_custo_id` (um dos dois; os dois ou nenhum: 422 `avulso_onde_invalido`). Centro de custo inexistente, de outra fazenda ou inativo: 422 `avulso_centro_custo_nao_encontrado` ou `avulso_centro_custo_inativo`. Sem área não há teto de ha. A resposta traz `centro_custo_id` e `centro_custo_nome` (com pasto, `null`). |
| `PATCH /processos-area/avulsos/:id` | Não troca o lugar (pasto ou centro de custo): `area_id` e `centro_custo_id` continuam fora do corpo (400). |
| `POST /processos-area/avulsos/lote` (nova) | Corpo: `empresa_id`, `area_ids` (2 a 20), `tipo_atividade_id`, `data`, `operation_id` (obrigatório), `quantidade`, `observacao`, `produtos`, `maquinas`, `mao_de_obra`. Resposta 201 `{ apontamentos: [...] }`, um por pasto, na ordem de `area_ids`. Mesma permissão do avulso simples. |
| `GET /processos-area/avulsos` | Novo filtro `onde=com_areas` ou `onde=sem_areas`. Sem o filtro, todos. |
| Máquina do lançamento (`maquinas[]`) | `leitura_final` opcional (sem ela, a máquina vai sem horas: as 3 leituras `null`, `sem_horas: true`, custo de hora 0, e a inicial é ignorada). `leitura_inicial` pode ser digitada mesmo com leitura anterior, mas não abaixo dela: 422 `leitura_inicial_menor_que_anterior`, com `details.leitura_anterior` e `details.data_anterior`. |
| `GET /processos-area/opcoes/maquinas` | Cada item traz `centro_custo_id` e `centro_custo_nome` do bem (ou `null`). |
| `GET /processos-area/opcoes/centros-custo?empresa_id=` (nova) | Centros de custo ativos da fazenda, `{ itens: [{ id, numero, nome }] }`, por nome, com `q`, `limit` e `cursor`. Basta estar logado, como as outras opções do Lançar. |

O lote (vários pastos) funciona assim:
- o total vem no corpo e é repartido pelo tamanho de cada pasto, em 4 casas, e o último pasto fica com o resto;
- a quantidade em ha não passa da soma dos pastos (422 `avulso_quantidade_passou_areas`);
- cada produto vai na unidade de estoque, com o lote pelo vencimento mais próximo. Lote escolhido à mão é recusado (422 `lote_manual_varios_pastos`);
- cada mão de obra é repartida pelas horas ou diárias;
- as horas de cada máquina vão em sequência: o 1º pasto vai da inicial até a inicial mais a parte dele, o 2º daí em diante, e o último termina na final. A máquina sem horas vai sem leitura em cada pasto;
- uma parte que dê zero não leva aquela linha;
- pasto sem tamanho (422 `avulso_area_sem_tamanho`) e pasto repetido (422 `avulso_areas_repetidas`) são recusados;
- se um pasto falha, nada é gravado. Repetir com o mesmo `operation_id` devolve o mesmo resultado; com outro corpo, 409.

O "Sem áreas":
- a saída de estoque, a máquina e a mão de obra vão com o nome do centro de custo;
- o custo por pasto não conta o lançamento sem área;
- excluir devolve o estoque, como no avulso com pasto.

Outras rotas que já listavam os centros de custo ativos:
- `GET /centros-custo?empresa_id=&ativo=true`, que pede a permissão de ver centros de custo;
- `/bens-patrimoniais-opcoes/centros-custo`;
- `/estoque/entradas/opcoes/centros-custo`;
- `/operacoes-financeiras-opcoes/centros-custo`.

## Banco antigo (servidor novo antes da migration)

`semAreasBanco.js` confere uma vez se as colunas novas existem. Sem elas, o lançamento com pasto segue igual. O "Sem áreas" é recusado com 422 `avulso_sem_areas_indisponivel` e a máquina sem horas com 422 `maquina_sem_horas_indisponivel`, sem erro 500. Isso foi conferido num banco de teste com a migration desfeita à mão.

## Arquivos

- Banco: `backend/prisma/migrations/20261221100000_atividades_sem_areas/migration.sql` e `backend/prisma/schema.prisma`.
- Servidor:
  - `processosArea/apontamentoAvulsoService.js` (lugar, lote e `repartir`);
  - `apontamentoRecursos.js` (regras da máquina, opções);
  - `processoAreaRoutes.js`, `processoAreaService.js` (`sem_horas`, custo 0) e `semAreasBanco.js`;
  - `patrimonio/abastecimentoMedidor.js` (a série do medidor ignora linha sem horas);
  - `shared/errors/AppError.js` e `errorCodes.js` (motivos novos).
- Barreira: `scripts/deploy/premergeMigrateLib.mjs` (as duas entradas).
- Testes: `backend/tests/atividadesSemAreas.test.mjs` (novo) e `atividadesMaquinaMaoDeObra.test.mjs`. `helpers.mjs` limpa os lançamentos antes dos centros de custo, por causa da FK nova.
- Testes das migrations seguintes e ensaios: os que contam as pastas ou as CONTRACTs passam a contar esta. São `scripts/tests/deploy/*`, os testes `*Migration.test.mjs` do backend e `scripts/dev/ensaio-*.mjs`.

## Testes

- `atividadesSemAreas.test.mjs`: 8/0. Cobre:
  - o "Sem áreas", com estoque, máquina e mão de obra, e as recusas;
  - o lote de 2 pastos (60/40 ha): as partes, as horas em sequência, a leitura seguinte e o replay;
  - 3 pastos iguais (3,3333 / 3,3333 / 3,3334);
  - as recusas do lote;
  - as opções.
- Atividades:
  - `atividadesAvulso` 18/0, `atividadesCusto` 5/0, `atividadesMaquinaMaoDeObra` 7/0;
  - `apontamentoAtividade` 16/0, `atividadesProdutoEstoque` 8/0, `bemPatrimonialExcluir` 3/0;
  - `modeloProcessoCadastro`, `processoAreaCadastro`, `tipoAtividadeCadastro` e `excluirConta`: todos passam.
- Deploy: `premerge-migrate` 299/0 (B73a a B73c novos), `migrations` 145/0 (B39 novo), `alvo-banco` 6/0.
- Migrations do backend: os 5 testes ajustados passam.
- `npm run test:gates` 1236/0. `typecheck:backend` e ESLint limpos.
- Gates: R13, tenancy, índices, deploy-migrations, grants, segredos e governança passam.

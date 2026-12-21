# Máquinas do serviço, diário e operador — servidor (D-PROD-608)

Fatia A · branch `claude/maquinas-do-servico-servidor` · só servidor (models, migração, repository, service, rotas, testes de backend). Nenhuma tela, nenhum CSS.

**Serviço** = a atividade em andamento num pasto, identificada pelo 1º lançamento dela: `servico_id` é o id do `ApontamentoAtividade` (de etapa ou avulso). A fazenda nunca vem do corpo, da query, de params, header ou cookie para decidir permissão: vem do `auth_context` (R11). Nas escritas, o servidor tira a fazenda do serviço; o `empresa_id` do corpo só é conferido contra ela.

Todo valor decimal entra e sai como texto com ponto (`"12.5"`). Erros no formato padrão (`code`, `message`, `details.reason`, `details.field`).

## Rotas

### 1. Máquinas do serviço

`GET /processos-area/maquinas-servico?empresa_id=…&servico_id=…&ativo=true` → `200`, lista:

```json
[{ "id": "…", "empresa_id": "…", "servico_id": "…", "area_id": "…", "area_nome": "Pasto 3", "tipo_atividade_id": "…",
   "tipo_atividade_nome": "Adubação", "bem_id": "…", "bem_nome": "Trator 1", "bem_codigo_frota": "T1",
   "implemento_bem_id": "…", "implemento_nome": "Distribuidor", "capacidade_tanque_l": "600.0000",
   "operador_id": "…", "operador_nome": "JOÃO", "ativo": true, "saiu_em": null, "criado_em": "2027-06-15T15:00:00.000Z" }]
```

`POST /processos-area/maquinas-servico`

```json
{ "empresa_id": "…", "servico_id": "…", "area_id": "…", "tipo_atividade_id": "…", "bem_id": "…",
  "implemento_bem_id": "…", "operador_id": "…" }
```

→ `201` com a máquina nova; se a mesma máquina já está ativa no serviço, `200` com a que existe ("entra na que existe").

`PATCH /processos-area/maquinas-servico/:id` com `{ "empresa_id": "…", "implemento_bem_id": "…" }`, `{ "operador_id": "…" }` ou `{ "ativo": false }` → `200` com a máquina. Reativar é pelo POST (`reativar_pelo_post`).

### 2. Diário da máquina

`GET /processos-area/diario-maquina?empresa_id=…&servico_id=…` (ou `maquina_servico_id`) → `200`, lista no formato do POST.

`POST /processos-area/diario-maquina`, tipos `dia`, `deslocamento`, `troca_implemento`, `parada`, `abastecimento`, `manutencao`, `insumos`. Exemplo de insumos:

```json
{ "empresa_id": "…", "maquina_servico_id": "…", "tipo": "insumos", "data": "2027-06-15", "operador_id": "…",
  "operation_id": "op-123", "volume_l": "400", "local_estoque_id": "…",
  "produtos": [{ "produto_id": "…", "quantidade": "30", "unidade": "KG" }] }
```

→ `201`:

```json
{ "id": "…", "tipo": "insumos", "data": "2027-06-15", "servico_id": "…", "volume_l": "400.0000",
  "horimetro_final": null, "area_feita": null, "operation_id": "op-123",
  "produtos": [{ "produto_nome": "Ureia", "unidade": "KG", "quantidade": "30.0000", "custo": "60.00" }] }
```

Abastecimento: `{ "tipo": "abastecimento", "litros": "80", "produto_id": "…", "local_estoque_id": "…", "leitura": "1520.5", … }` → produtos `[{ "unidade": "L", "quantidade": "80.0000", "custo": "480.00" }]`. O horímetro e a área vão no tipo `dia`; no tipo `insumos` respondem 422 `campo_do_dia_em_insumos` (D-PROD-610). O mesmo `operation_id` com o mesmo corpo devolve o mesmo registro; com outro corpo, `409 IDEMPOTENCY_CONFLICT`.

`PATCH /processos-area/diario-maquina/:id` com `{ "empresa_id": "…", "hora_fim": "14:00" }` fecha o deslocamento aberto → `200`, `"horas_deslocamento": "0.7500"`.

Regras: horímetro final ≥ inicial; área ≥ 0; hora `HH:MM` com fim depois do início; cada tipo só aceita os campos dele (`campo_fora_do_tipo`). A baixa de estoque é a de sempre (`prepararEstoque` → `aplicarSaidaDoProcesso`, origem `processo_area`, lote mais antigo); o custo fica na linha do diário com o `servico_id`, isto é, na atividade.

### 3. Serviço concluído

`GET /processos-area/servicos-concluidos?empresa_id=…&servico_id=…` → `200`, lista.

`POST /processos-area/servicos-concluidos`

```json
{ "empresa_id": "…", "servico_id": "…", "area_id": "…", "tipo_atividade_id": "…", "data": "2027-06-15", "observacao": "ok" }
```

→ `201` com `{ …, "data": "2027-06-15", "por_id": "…", "por_nome": "…", "maquinas_encerradas": 2 }`. As máquinas ativas saem (`ativo=false`) e o descanso do pasto conta desta data. Concluir de novo → `200` com a mesma conclusão e `maquinas_encerradas: 0`.

### 4. Operador no lançamento

`POST` de lançamento (etapa, avulso e lote) aceita, opcionais, `operador_id`/`operador_nome` no corpo e, em cada máquina, `operador_id`, `operador_nome`, `servico_tipo_id`, `servico_nome` e `area_feita`:

```json
{ "…": "…", "operador_id": "…",
  "maquinas": [{ "bem_id": "…", "leitura_inicial": "10", "leitura_final": "12", "operador_id": "…",
                 "servico_tipo_id": "…", "area_feita": "8.5" }] }
```

A resposta traz os mesmos campos, com o nome do cadastro. Os GETs de lançamento também.

### 5. Capacidade do tanque

`capacidade_tanque_l` aparece nas opções de máquinas e de implementos e nas máquinas do serviço.

## Tabelas e colunas

Migração `backend/prisma/migrations/20261229100000_maquinas_do_servico/migration.sql` (CONTRACT aditiva, entrada em `MIGRATIONS_CONTRACT_APROVADAS`, decisão D-PROD-608).

- `MaquinaServico`: `id`, `cliente_id`, `empresa_id`, `servico_id`, `area_id`, `area_nome`, `tipo_atividade_id`, `tipo_atividade_nome`, `bem_id`, `implemento_bem_id`, `operador_id`, `operador_nome`, `ativo`, `saiu_em`, usuário e datas. Único parcial `(cliente_id, servico_id, bem_id) WHERE ativo`.
- `DiarioMaquina`: `tipo`, `data`, `hora_inicio`, `hora_fim`, operador, implemento, `motivo_troca_implemento`, `horimetro_inicial`, `horimetro_final`, `horas_deslocamento`, `area_feita`, `parou`, `motivo_parada`, `observacao`, `volume_l`, `litros`, `destino_implemento_id`, `motivo`, `origem_servico_id`, `leitura`, `tipo_manutencao`, `descricao`, `horas_parada`, `custo`, `operation_id` (único por cliente), usuário. CHECK dos 7 tipos, da hora e dos valores.
- `DiarioMaquinaProduto`: `servico_id`, `ordem`, `produto_id`, `local_estoque_id`, `unidade`, `quantidade`, `fator`, `quantidade_estoque`, `movimentacao_estoque_id` (único).
- `ServicoConcluido`: único `(cliente_id, servico_id)`, `data`, `por_id`, `por_nome`, `observacao`.
- `ApontamentoAtividade`: + `operador_id`, `operador_nome`.
- `ApontamentoAtividadeMaquina`: + `operador_id`, `operador_nome`, `servico_tipo_id`, `servico_nome`, `area_feita` (CHECK ≥ 0).

Todas com `cliente_id` (R9), índices começando por `cliente_id` (R10), FKs compostas RESTRICT e RLS nas 4 novas. Testada só em PostgreSQL local; o `migrate diff` banco → schema sai vazio.

## O que ficou diferente do contrato, e por quê

1. **`capacidade_tanque_l` sem coluna nova no bem.** A leitura do bem traz todas as colunas; uma coluna nova quebraria essa leitura antes da migração. O valor sai da capacidade do implemento quando ela está em litros (D-PROD-297).
2. **Tipo `insumos` é só dos produtos** (decisão do dono, D-PROD-610): horas, horímetro, área e parada nele respondem 422 `campo_do_dia_em_insumos` e vão no registro do dia.
3. **Insumos de um registro saem de um depósito só** (`local_estoque_id`), lote automático (o mais antigo).
4. **O nome gravado do operador e de quem concluiu é o do cadastro** (operador) e o do usuário logado (conclusão); o nome do corpo não manda.
5. **Tipo inválido no diário responde 422** (`tipo_invalido`), como os outros erros de regra, não 400.
6. **Listas são arrays simples**, como as outras listas de atividades.
7. **Migração CONTRACT aditiva, não EXPAND:** a checagem de release só aceita, em tabela antiga, coluna com FK para tabela nova. Aqui há 3 FKs de tabela antiga para tabela antiga e um CHECK; a mudança continua só aditiva. Aplicar pede a decisão `--contract D-PROD-608`.
8. **Antes da migração** as rotas novas respondem 422 `maquinas_servico_indisponivel` e o operador no lançamento 422 `operador_indisponivel`.

## Testes

- `backend/tests/maquinasServico.test.mjs`, `diarioMaquina.test.mjs`, `atividadesOperador.test.mjs`: tenancy (outra fazenda não lê nem grava), idempotência, regras, baixa de estoque, conclusão.
- Antes da migração (banco sem ela): lançamento sem os campos novos segue igual; rotas novas 422.
- `scripts/tests/deploy/premerge-migrate.test.mjs` B81a a B81c: classificação CONTRACT, guarda e instruções pinadas.

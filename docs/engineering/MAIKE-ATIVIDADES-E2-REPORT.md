# MAIKE-ATIVIDADES-E2 — Máquina e mão de obra no lançamento

**FATIA E2 — Máquina e mão de obra no lançamento · `claude/atividades-e2-maquina-mao-de-obra` · PR #575**

O lançamento de uma etapa passa a gravar as máquinas (com o horímetro) e a mão de obra (o parceiro Funcionário, em
horas ou diárias). A pessoa digita **só a leitura final**: a inicial vem sozinha da série do medidor do bem. Decisão:
**D-PROD-481** (conferir de novo no merge, regra A5). Contrato: [`MAIKE-ATIVIDADES-E2-CONTRATO.md`](./MAIKE-ATIVIDADES-E2-CONTRATO.md).

## 1. O que foi feito

**Banco** (`backend/prisma/schema.prisma`, migration `20261215100000_atividades_maquina_mao_de_obra`, só EXPAND)

- `ApontamentoAtividadeMaquina`: a máquina do apontamento: `ordem`, o bem, o implemento (opcional), o tipo e a unidade
  do medidor, a leitura inicial, a final, o uso, o custo de uso do cadastro naquele dia e `excluido_em`.
  Apontamento, bem e implemento RESTRICT (o bem pela fazenda).
- `ApontamentoAtividadeMaoObra`: o parceiro, `unidade` (`HORA` ou `DIARIA`), a quantidade, o custo do cadastro naquele
  dia e `excluido_em`. Apontamento e parceiro RESTRICT.
- 4 CHECKs (`leitura_final > leitura_inicial`, `uso = final − inicial`, quantidade > 0 e unidade, custos ≥ 0),
  `cliente_id` em ambas, índices que começam por ele e RLS como nas tabelas novas. Nenhuma coluna em tabela antiga.
- As linhas nunca são apagadas: trocar ou excluir marca `excluido_em` (nada com custo é apagado).

**Servidor**

- Série do medidor (`abastecimentoMedidor.js`): a leitura final das máquinas em vigor entra na série do bem
  (origem `APONTAMENTO`), ao lado do cadastro e dos abastecimentos confirmados. Vale para a leitura atual do bem, para o
  piso do ajuste no cadastro e para os vizinhos da leitura de um abastecimento novo.
- Novo `apontamentoRecursos.js`: as conferências da máquina e da mão de obra, a leitura inicial automática, o teto da
  leitura posterior, o salto grande (`confirmar_salto`), o custo do dia, as listas da tela e a leitura para a tela.
  Ordem das travas igual à do abastecimento: processo → fazenda → bens (ids em ordem) → estoque.
- Apontamento (`apontamentoAtividadeService.js`):
  - **lançar:** `maquinas` (até 10) e `mao_de_obra` (até 20), cada uma só quando o tipo pede; `operation_id`
    obrigatório com qualquer lista;
  - **editar:** sem a chave, as linhas não mudam; mudar a data com máquina → `data_com_maquina`; trocar marca as antigas
    e grava as novas; leitura maior depois no mesmo bem → `APONTAMENTO_MAQUINA_LEITURA_POSTERIOR` (409);
  - **excluir:** lógico quando há qualquer linha (produto, máquina ou mão de obra); "só o último" para as máquinas.
- Rotas novas, só com login: `GET /processos-area/opcoes/maquinas`, `/opcoes/maquinas/:bemId/leitura`,
  `/opcoes/implementos` e `/opcoes/funcionarios`. As rotas exigem decimal em texto nas três listas.
- Cadastros: bem usado como máquina ou implemento não é excluído (`BEM_PATRIMONIAL_EM_USO`, vínculo `processos`);
  parceiro usado na mão de obra também não (`PARCEIRO_EM_USO`, vínculo `processos`).
- Erros (`AppError.js`, `errorCodes.js`): as recusas novas com frases claras e o código `APONTAMENTO_MAQUINA_LEITURA_POSTERIOR`.

**Tela** (motor Base1, componentes que já existiam)

- Novo `SecoesRecursos.jsx`: as seções "Máquinas" (máquina, implemento, "Horímetro inicial" só leitura, "Horímetro
  final", as horas ao lado; sem leitura anterior, o campo da inicial; o aviso de salto pede confirmação) e "Mão de obra"
  (funcionário, quantidade, horas ou diárias; diarista abre em diárias).
- Lançar/Editar (`DialogosEtapa.jsx`, `ProcessosArea.jsx`): as seções aparecem quando o tipo pede. Ao editar, as
  máquinas só vão no corpo se mudaram ou se a data mudou; a mão de obra só se mudou.
- Consulta (`EtapasDoProcesso.jsx`): as máquinas (com as horas) e as pessoas debaixo de cada apontamento.
- Porta e serviço: `processoAreaNativePort.js`, `tarefasApi.js`, `index.js` e `tarefaCadastroService.js`.

**Espelhos da migration:**

- `premergeMigrateLib.mjs`: sha256 pinado e o bloco DO do RLS das 2 tabelas;
- `preflightSchemaLib.mjs`: `ApontamentoAtividadeMaquina.leitura_final` e `ApontamentoAtividadeMaoObra.parceiro_id`;
- os testes de deploy (B1, as posições no manifesto e os novos B66a/b/c);
- os ensaios de `scripts/dev`;
- `scripts/ops/sql-editor` 01–04 (114 tabelas, 99 de tenant, as 2 novas antes do abastecimento e do bem que elas referenciam);
- os testes de backend que contam migrations e tabelas;
- `helpers.mjs`: as tabelas novas na ordem da limpeza.

## 2. O que NÃO foi feito, e por quê

- **Máquina e mão de obra no modelo de processo:** o proprietário escolheu "só no lançamento".
- **Custo na tela, custo por pasto e por processo, e carência:** fatia F. O custo do dia já fica guardado na linha.
- **Mapa Geral e lançar sem internet:** fatia G.

## 3. Testes da fatia

`backend/tests/atividadesMaquinaMaoDeObra.test.mjs` (5 testes, banco real):

| Pedido | Obtido |
|---|---|
| a inicial vem sozinha; a final entra na série do bem; o próximo lançamento parte dela | ok |
| recusas: tipo que não pede, repetida, outra fazenda, natureza, sem medidor, implemento, final ≤ inicial, salto | ok |
| sem leitura até a data, a inicial é digitada; a final não passa da leitura posterior | ok |
| mão de obra: funcionário da fazenda em horas ou diárias; recusas; custo do dia gravado | ok |
| editar sem a chave não muda; data com máquina recusa; trocar marca as antigas; só o último; excluir é lógico | ok |

Smoke: `tests/smoke/processosArea.test.jsx` (43, 5 novos da E2).

## 4. Resultado real dos testes e dos gates

Rodado em 2026-12-08, com PostgreSQL local (`maike_ci`).

| Conferência | Onde | Resultado |
|---|---|---|
| `atividadesMaquinaMaoDeObra` + suítes vizinhas (processos, abastecimento, patrimônio, parceiros) | local | **5/5** e **159/159** |
| Testes de migration (`sqlEditorBootstrap`, `leituraCochoAcessoContract`, `rebanhoCadanimaisRenomesContract`, `categoriaManejoCadcategoria`, `estoqueEntradasMotivos`, `patrimonioSimplifica`) | local | **25/25** e **39/39** |
| `node --test scripts/tests/deploy/premerge-migrate.test.mjs scripts/tests/deploy/preflight-schema.test.mjs` | local | **278/278** e **11/11** |
| Smoke `processosArea` | local | **43/43** |
| `npm run verify:all` | local | ver §4.1 |

### 4.1 verify:all

**Local** (banco Postgres local, commit `0b63b2db5`, antes do merge da `main`):

| Etapa | Resultado |
|---|---|
| gates e verificações estáticas | passou |
| testes de scripts | 1.203 de 1.203 |
| testes do backend | 2.657: 2.650 passaram, 1 falhou (RX1, abaixo), 6 marcados como pendentes (`todo`) |
| testes de tela (smoke) | 5.708 de 5.708 (495 arquivos) |
| saída | 1, só por causa do RX1 |

- **RX1** (`estoqueP0ReconciliacaoR2.test.mjs`): "chamada 4: 1361 linhas de AuditLog lidas (orçamento 250)". Falha igual rodando o arquivo sozinho **na `main` limpa**, sem esta fatia, no mesmo banco local; no CI passa. É do banco local (plano de consulta), não da E2.
- `patrimonioP1Seguranca.test.mjs` sozinho: 12 de 12.

**CI** (PR #575, commit `0b63b2db5`): `verify:all`, `verify:full` (estático, backend 1-4/4, smoke 1-2/2) — **tudo verde**.

Três ajustes que o CI pediu, já no branch:

1. **Tipos:** o JSDoc de `gravarMaquinas` e `gravarMaoDeObra` (`apontamentoRecursos.js`) passou a `Array<any>`; o `createMany` recusava `Record<string, any>`.
2. **`PARCEIRO_EM_USO`:** o detalhe agora traz `processos`; o teste combinado do Patrimônio passou a esperar `processos: 0`.
3. **S8 do Patrimônio** (catálogo das FKs para `BemPatrimonial`): a tabela nova `ApontamentoAtividadeMaquina` aponta para o bem; o teste a lista e a derruba antes das do Patrimônio.

Revisão automática da PR (dois apontamentos, os dois conferidos no código e corrigidos, só na tela):

1. **Listas com mais de 100:** máquinas, implementos e funcionários vinham só na primeira página (100) e a janela
   filtra só o que chegou. Agora a tela segue o cursor até o fim (até 20 páginas de 100). Teste:
   `tests/smoke/opcoesRecursosProcessoPaginacao.test.js`.
2. **Editar sem mexer nas máquinas:** a tela conferia de novo as máquinas gravadas mesmo quando elas não iam ao
   servidor; com outro lançamento do mesmo bem depois (leitura de hoje maior que a final gravada) ou com a inicial
   digitada, só mudar a observação travava. Agora máquinas e mão de obra só são conferidas quando vão ao servidor.
   Teste novo em `processosArea.test.jsx` (falha sem a correção).

Depois, a `main` (PR #574, D-PROD-480, sem migration) entrou no branch; conflito só em `DECISIONS.md` e `CURRENT-STATE.md`, com as duas missões mantidas.

## 5. Runbook da migration (EXPAND, antes do merge)

| Item | Valor |
|---|---|
| Migration | `20261215100000_atividades_maquina_mao_de_obra` |
| Natureza | **EXPAND puro**: 2 tabelas novas com CHECK, índices tenant-first e RLS. Nenhuma coluna em tabela antiga. Nenhum DROP, RENAME, ALTER COLUMN ou DML |
| SHA-256 pinado | `e2445c700f5d37d9f718d037df6e2ccefd6115555e3b7ea0d5de891747abec4e` |
| Antes (esperado em produção) | **100** concluídas, 0 abertas; a última é `20261214100000_atividades_produtos` (checksum `3d47e5b4…d77f`); 112 tabelas; as 2 tabelas novas ausentes |
| Aplicada | **sim, em 2026-12-08**, antes do merge, com o GO escrito do proprietário ("Pode aplicar"). Leituras antes conferidas (100 concluídas, 0 abertas, a anterior com o checksum certo, 112 tabelas, as 2 novas ausentes); guarda `DO $g$`, migration byte a byte e registro com o sha256 acima e 1 passo, num único `BEGIN … COMMIT` |
| Conferido depois | 101 concluídas, 0 abertas; 114 tabelas; nas 2 novas, RLS ligado sem FORCE, política `maike_backend_all` só para `maike_vercel`, nenhum privilégio para `anon`/`authenticated`; 4 CHECKs; 9 FKs, todas RESTRICT; 0 linhas |
| Depois (esperado) | **101** concluídas, 0 abertas; 114 tabelas; nas 2 novas, RLS ligado (sem FORCE) com a política `maike_backend_all` só para `maike_vercel`, nenhum privilégio para `anon`/`authenticated`; os 4 CHECKs; 0 linhas |

**Por que ANTES do merge:** o servidor novo lê as máquinas e a mão de obra em toda leitura de processo; sem a migration,
`/processos-area` responde 500. O servidor antigo não lê as tabelas novas: **não há janela**. A hospedagem não aplica
migrations (D-PROD-28).

**Passos:**

1. **Leituras antes:** as do quadro. Qualquer desvio → **`RELEASE_BLOCKED`**.
2. **Aplicar, só com o GO escrito do proprietário**, como nas fatias A–E1: um único `BEGIN … COMMIT` com
   1. a guarda `DO $g$` (banco certo; 100 concluídas e 0 abertas; a anterior com o checksum certo; a nova não registrada; as tabelas ausentes);
   2. o `migration.sql` byte a byte;
   3. o `INSERT` em `_prisma_migrations` com o sha256 acima.
3. **Leituras depois:** 101 concluídas, 0 abertas, a nova com o checksum; 114 tabelas; RLS e a política nas 2 tabelas;
   as FKs RESTRICT; 0 linhas.
4. **Merge** só depois disso, com o CI verde.

**Reversão (não executada):** `DROP TABLE` das 2 tabelas novas, com o servidor antigo no ar.

## 6. Passo a passo para o proprietário testar à mão

1. Cadastros → **Tipos de atividade**: confira que "Gradagem" (ou outro) tem "pede máquina" e "pede mão de obra".
2. **Patrimônio**: um trator com horímetro e leitura no cadastro (por exemplo 1.250 h) e um implemento (grade).
3. **Parceiros**: um parceiro com o papel Funcionário (um mensalista e um diarista).
4. **Processos** → **Lançar** a etapa: na seção "Máquinas", escolha o trator. Aparece "Horímetro inicial: 1.250,0 h".
   Digite o final 1.258 → aparecem 8 h. Escolha a grade como implemento.
5. Na "Mão de obra", escolha o mensalista (abre em horas, 8) e o diarista (abre em diárias, 1). Salve.
6. Lance outro dia depois: o horímetro inicial já vem 1.258,0 h.
7. Digite um final que passe muito do teto de salto do tipo do bem → aparece o aviso; confirme para salvar.
8. **Editar** o primeiro lançamento e trocar o final → recusa, porque já há leitura maior depois (só o último).
9. **Excluir** o último lançamento → some da etapa; o horímetro do trator volta para a leitura anterior.
10. Tente excluir o trator ou o funcionário no cadastro → recusa, porque foram usados num processo.
11. No celular, repita os passos 4 e 5.

## 7. Decisão

**D-PROD-481** em [`DECISIONS.md`](./DECISIONS.md) (conferir de novo no merge). Missão ativa em [`CURRENT-STATE.md`](./CURRENT-STATE.md).

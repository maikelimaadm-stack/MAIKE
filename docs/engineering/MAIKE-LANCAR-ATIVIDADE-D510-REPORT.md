# MAIKE-LANCAR-ATIVIDADE — Lançar atividade no Manejo (D-PROD-510)

**Data:** 2026-12-10 · **Branch:** `feat/lancar-atividade` (local, sem push, sem PR, sem merge) · **Base:** `origin/main` 0fa7069
**Decisão:** [`DECISIONS.md`](./DECISIONS.md) (D-PROD-510) · **Migration:** `20261217100000_atividades_avulsa` — **PENDENTE DO GO DO MAIKE, NÃO APLICADA**

## 1. Commits (locais)

| SHA | Commit |
|---|---|
| cf3d6fc | Migration aditiva e schema do lançamento avulso (PENDENTE DO GO) |
| ab75be5 | Serviço e rotas do backend do avulso (`/processos-area/avulsos`) |
| b7e0b5f | Lógica pura: Atrasadas/Hoje/Próximas, avisos de horímetro e de estoque, repetir último |
| a850f52 | Formulário: repetir último, prefill de insumo, avisos, modo avulso; custo por pasto com avulsos; API |
| 481f0af | Tela Lançar atividade (Do planejamento, Avulsa, Histórico), menu, escopo |

Os testes de permissão e a documentação entram em commit próprio logo após este relatório.

## 2. O que funciona

- **Do planejamento:** etapas PENDENTE/EM_ANDAMENTO de todos os planejamentos ABERTOS da fazenda, em Atrasadas, Hoje e Próximas. Tocar abre o formulário de lançar já existente (reutilizado).
- **Avulsa:** pasto + tipo e depois o mesmo formulário. **Depende da migration pendente**; sem ela a recusa é `avulso_indisponivel` (422), não 500.
- **Histórico:** lançamentos do planejamento e avulsos, filtros por pasto, período, tipo, funcionário e máquina. Tocar abre editar ou excluir. Exclusão lógica. R$ só com `ver_custo`.
- **Formulário:** repetir último lançamento; insumo previsto = dose/ha × base (ha, ou área trabalhada fora de hectare); aviso de horímetro (não trava); estoque insuficiente antes de gravar (trava).
- **Custo por pasto:** o avulso com custo entra no total do pasto, sem contar como processo.
- **Permissão (parte 4):** administrador da fazenda já tem a tela, no servidor (`adminReal`) e na interface (`permissaoEfetiva`). Nada foi escrito no banco. Se o dono não vê a tela, a conta dele não é administrador da fazenda; isso se corrige no cadastro de usuários.

## 3. Migration pendente do GO

Arquivo: `backend/prisma/migrations/20261217100000_atividades_avulsa/migration.sql`. Conteúdo, em resumo (o arquivo é a fonte; cabeçalho com aviso de GO):

```sql
ALTER TABLE "ApontamentoAtividade" ALTER COLUMN "processo_area_etapa_id" DROP NOT NULL;
ALTER TABLE "ApontamentoAtividade" ADD COLUMN "area_id" VARCHAR(64);
ALTER TABLE "ApontamentoAtividade" ADD COLUMN "area_nome" VARCHAR(255);
ALTER TABLE "ApontamentoAtividade" ADD COLUMN "tipo_atividade_id" VARCHAR(64);
ALTER TABLE "ApontamentoAtividade" ADD COLUMN "tipo_atividade_nome" VARCHAR(255);
CREATE INDEX "ApontamentoAtividade_cliente_id_area_id_idx" ON "ApontamentoAtividade"("cliente_id", "area_id");
CREATE INDEX "ApontamentoAtividade_cliente_id_tipo_atividade_id_idx" ON "ApontamentoAtividade"("cliente_id", "tipo_atividade_id");
ALTER TABLE "ApontamentoAtividade" ADD CONSTRAINT "ApontamentoAtividade_cliente_id_area_id_fkey" FOREIGN KEY ("cliente_id", "area_id") REFERENCES "AreaPastagem"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ApontamentoAtividade" ADD CONSTRAINT "ApontamentoAtividade_cliente_id_tipo_atividade_id_fkey" FOREIGN KEY ("cliente_id", "tipo_atividade_id") REFERENCES "TipoAtividade"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ApontamentoAtividade" ADD CONSTRAINT "ApontamentoAtividade_etapa_ou_avulso_check" CHECK (
  "processo_area_etapa_id" IS NOT NULL
  OR ("area_id" IS NOT NULL AND "area_nome" IS NOT NULL AND "tipo_atividade_id" IS NOT NULL AND "tipo_atividade_nome" IS NOT NULL)
);
```

Não foi aplicada em nenhum banco. `prisma validate` e `prisma generate` passaram.

**Bloqueio para o merge:** a barreira de deploy (`scripts/deploy/premergeMigrateLib.mjs`) só aplica migration pinada em `MIGRATIONS_APROVADAS`. Sem o pin, ela recusa. O pin não foi feito, porque pinar é aprovar a aplicação automática em produção. Com o GO: pinar com o checksum, rodar a barreira no pré-deploy e só então mergear.

## 4. Gates

| Gate | Resultado |
|---|---|
| gate:product-scope, import-integrity, source-closure, paridade-app-site | PASSOU |
| gate:tenancy, gate:indices, gate:modelobase1-pecuario, gate:supabase-public-grants, gate:native-api, gate:base44 | PASSOU |
| gate:types (ratchet) | PASSOU |
| typecheck:backend | PASSOU |
| gate:governance-paths, gate:sem-referencias-externas, gate:no-secrets, gate:package-sync | PASSOU |
| npm run lint | 0 erros (2 avisos já existentes em Produtos.jsx e outra tela) |
| npm run build | PASSOU |
| **test:gates** | **FALHA** em `premerge-migrate.test.mjs` (contagem de migrations 102 → 103 e pin ausente). Causa: a migration pendente do GO. |
| test:backend | **NÃO RODADO**: o runner aplica `deploy:migrate` no banco, o que aplicaria a migration nova. Sem banco descartável, pulado. |

## 5. Testes smoke novos

- `tests/smoke/lancarAtividadeLogica.test.js` (17): agrupamento, aviso de horímetro, aviso de estoque, prefill de insumo, repetir último.
- `tests/smoke/lancarAtividadeTelas.test.jsx` (10): pendentes, escolha da avulsa, histórico (R$ escondido sem permissão), formulário no modo avulso.
- `tests/smoke/lancarAtividadePagina.test.jsx` (4): página com serviços mockados.
- `tests/smoke/lancarAtividadePermissoes.test.js` (3): administrador vê a tela; comum começa sem ela; concessão explícita.
- Ajustes em testes existentes: `processosArea.test.jsx` (gravação agora espera a conferência de estoque; custo por pasto com o campo `avulsos`, mais 1 caso) e `scope.test.jsx` (34 páginas).

Smoke completo (`npm run test:smoke`): **513 arquivos e 5992 testes, todos passando** (segunda rodada, depois da correção de fronteira e do Vercel).

## 6. Limites e dúvidas

- O aviso de estoque confere só linhas na unidade de estoque do produto. Conversão de unidade fica para o servidor (que recusa do mesmo jeito).
- Sem permissão de ver estoque, a rota de saldo responde 403; o aviso não entra e o servidor confere ao gravar.
- A origem do movimento de estoque do avulso é `processo_area` (texto "Atividade avulsa"). Não criei origem nova para não mexer em enum.
- Identidade de commit: o ambiente não tinha `user.name`/`user.email`. Usei `Claude <noreply@anthropic.com>` só nos comandos de commit, sem gravar config.
- Não consegui verificar no banco por que o proprietário vê Planejamento bloqueado. Pelo código, administrador da fazenda não é bloqueado; a causa provável é a conta não estar como administrador da fazenda.
- Testes de backend com banco não foram rodados; as rotas novas do backend foram validadas só por tipos e import.

## 7. Reorganização em "Atividades" (pedido do dono)

- A tela `LancarAtividade` (mesma rota e id `pec-lancar-atividade`) vira a lista Base1 "Atividades": busca, filtro por coluna (data, pasto, tipo, origem, funcionários, máquinas; custo só com permissão) e "+ Nova".
- "+ Nova" pergunta "Do planejamento" ou "Sem planejamento" e abre o mesmo formulário (`DialogoLancarEtapa`, agora no `LancLoteDialogo`). Tocar numa linha abre Editar ou Excluir.
- O fluxo é reutilizável: `src/components/lancar-atividade/FluxoLancarAtividade.jsx` aceita `areaId`/`areaNome` (abre direto em Sem planejamento) e `edicao`.
- Nomes só de tela: "Sem planejamento", "Modelo de planejamento", menu "Atividades". Nada de rota, id, tabela ou API.
- Testes: `lancarAtividadePagina`, `lancarAtividadeTelas`, `lancarAtividadePermissoes`, `vercelSpaRoutes`, `processosArea`, `modelosProcesso`, `scope`, `suporteServices` (187 passam). ESLint limpo nos arquivos alterados.
- Não verificado no navegador (celular): só por testes de componente.

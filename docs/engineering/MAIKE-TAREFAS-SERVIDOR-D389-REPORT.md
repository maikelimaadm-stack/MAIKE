# FATIA 2 — Tarefas: modelo e servidor · branch `claude/bold-hypatia-xvovry` · PR #478

**Data:** 2026-11-30 · **Decisão:** [D-PROD-389](./DECISIONS.md) · **Migration:** `20261130200000_tarefas_padrao_campo` (EXPAND)

## O que mudou

| Onde | O quê |
|---|---|
| `schema.prisma` + migration | `hora_prevista`, `trabalhado_segundos`, `em_andamento_desde` na tarefa; `autor_id`/`autor_nome` no histórico; tabelas `TarefaResponsavel`, `ComentarioTarefa`, `AnexoTarefa` (RLS, FK por `cliente_id`, índices por `cliente_id`) |
| `lancamentosTarefa/tarefaRegras.js` | estados, transições, atrasada, hora válida (funções puras) |
| `lancamentosTarefa/tarefaAcoesService.js` | `POST /lancamentos-tarefa/:id/acoes` idempotente; o PATCH antigo com status vira ação |
| `lancamentosTarefa/tempoTrabalhadoTarefa.js` | tempo trabalhado a partir dos eventos |
| `lancamentosTarefa/tarefaResponsaveis.js` | responsáveis, compatibilidade com o app antigo, eventos |
| `lancamentosTarefa/tarefaComentariosService.js` | comentários, anexos (áudio), limites, `/mudancas` |
| `lancamentosTarefa/tarefaPermissoes.js` + `shared/auth` | quem gerencia × responsável; fim do "só acesso total grava" |
| `shared/errors` | 6 códigos novos |
| `scripts/ops/tarefas-responsaveis-dados.mjs` | copia os responsáveis de hoje para a tabela nova (simula por padrão) |
| `scripts/deploy/*`, testes de migration, `scripts/ops/sql-editor/*` | a migration nova pinada e as contagens de tabelas |

## Como o peão usa

Ainda nada na tela: esta fatia é o servidor. O app instalado continua funcionando (o servidor converte a mudança de
estado antiga). A tela nova (abas, Iniciar/Pausar/Concluir, comentários, áudio) é a fatia 3.

## Sem internet

As ações, comentários e anexos novos são idempotentes por `operation_id`: o aparelho pode reenviar sem duplicar.
O envio pelo motor do aparelho entra na fatia 3.

## Testes

- Novos: `tarefaAcoesD389` (19), `tarefaResponsaveisPrazoD389` (9), `tarefaComentariosAnexosD389` (9), `tarefaPermissoesD389` (8).
- Junto com os de tarefas, permissões e o SQL editor: 86/86 (um arquivo por vez, como o runner).
- Gates: tenancy, indices, deploy-migrations, types, import-integrity, source-closure; `test:gates` 1104/1104.
- `verify:all` roda na CI do PR.

## Pendências

- **Produção:** a migration precisa do GO do proprietário (`release-migrate`); antes dela está a CONTRACT da D-PROD-383.
- **Fatia 2b:** depois de rodar o script dos responsáveis, uma migration CONTRACT isolada tira `responsavel_id`/`responsavel`.
- Os códigos de erro novos entram no catálogo do app na fatia 3.

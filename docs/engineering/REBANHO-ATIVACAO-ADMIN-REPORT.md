# ETAPA 4.2 — Botão de ativação do modelo novo para o administrador · branch claude/rebanho-ativar-admin · PR #PR_NUM

Decisão: **D-PROD-406**. Base: [`REBANHO-ETAPA3A-RUNBOOK-RELEASE.md`](./REBANHO-ETAPA3A-RUNBOOK-RELEASE.md), parte 2, passo 4. Antes: [`REBANHO-SIMULACAO-ADMIN-REPORT.md`](./REBANHO-SIMULACAO-ADMIN-REPORT.md) (D-PROD-404).

## O que mudou

| Onde | O quê |
|---|---|
| `src/components/configuracoes/SimulacaoModeloNovo.jsx` | o bloco "Ativar modelo novo" no cartão da simulação: só com "Tudo confere", com a trava ligada e com o nome da fazenda digitado |
| `src/services/modeloNovoRebanhoService.js` | `ativarModeloNovo` (assinatura da simulação + `operation_id` novo) e `mensagemDaAtivacao` (recusas em português) |
| `src/apis/movimentacoes-mapa/*`, `src/apis/lotes/*` | `ativarModeloNovoRebanhoServidor` (só online) |

O servidor não muda: a rota e as conferências são as da 3A (D-PROD-400).

## Conferência da GARANTIA

A ativação continua sendo do servidor, que só grava se, ao mesmo tempo:
- a assinatura for a mesma da simulação conferida;
- os totais por empresa, pasto, categoria e pasto × categoria forem iguais **em todo dia**;
- nenhuma origem ficar negativa;
- a trava estiver ligada;
- o usuário for administrador.

Se uma dessas falhar, **nada é gravado** e a tela pede uma simulação nova.

A volta para o modelo antigo existe e está testada (D-PROD-400).

## Como o peão usa

O peão não vê nada. O proprietário:
1. abre Configurações Gerais;
2. aperta Simular;
3. confere;
4. digita o nome da fazenda;
5. aperta **Ativar modelo novo**.

Depois disso, o mapa mostra os grupos por pasto e categoria. Os comandos de manejo são os mesmos.

## Sem internet

A ativação é só online. Sem internet, aparece a mensagem e nada muda.

## Testes novos e resultado do verify:all

- **App:** `tests/smoke/simulacaoModeloNovoAdmin.test.jsx` passou de 10 para 14 testes. Os 4 novos cobrem:
  - trava desligada: sem botão;
  - com diferenças: sem botão;
  - o botão só libera com o nome da fazenda e manda a assinatura da simulação;
  - rebanho mudou: a mensagem pede para simular de novo e a tela limpa.
- **Travas rodadas localmente:** types, import-integrity, source-closure, api-boundary, product-scope, no-secrets, sem-referencias-externas, base44, eslint e typecheck do backend.
- **`verify:all`:** o CI da PR roda a verificação completa.

## Pendências

- **Ativação da FAZENDA KAIMAN I** (GO escrito dado em 2026-12-01):
  1. ligar a trava;
  2. o proprietário simula e ativa;
  3. conferir no banco e no mapa;
  4. desligar a trava.
- **Etapa 3B** depois da ativação conferida. Depois, a **etapa 5**.

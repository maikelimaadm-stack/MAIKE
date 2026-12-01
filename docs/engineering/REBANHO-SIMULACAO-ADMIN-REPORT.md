# ETAPA 4.1 — Botão de simulação do modelo novo para o administrador · branch claude/rebanho-simulacao-admin · PR #492

Decisão: **D-PROD-404**. Base: [`REBANHO-ETAPA3A-RUNBOOK-RELEASE.md`](./REBANHO-ETAPA3A-RUNBOOK-RELEASE.md) (parte 2, passo 1).

## O que mudou

| Onde | O quê |
|---|---|
| `src/components/configuracoes/SimulacaoModeloNovo.jsx` (novo), `src/pages/ConfiguracoesGerais.jsx` | cartão "Simulação do modelo novo do rebanho" em Configurações Gerais, só para o administrador |
| `src/services/modeloNovoRebanhoService.js` (novo) | pede a simulação e arruma o relatório: último dia, nomes dos pastos e categorias, origens, avisos por tipo em português |
| `src/apis/movimentacoes-mapa/*`, `src/apis/lotes/*` | `simularModeloNovoRebanhoServidor` e `situacaoModeloNovoRebanhoServidor` (só online) |
| `backend/src/modules/rebanhoLedger/rebanhoLedgerModeloNovo.js` | a simulação devolve também `por_origem[]` (cabeças por entrada), lido antes do ROLLBACK |

## Conferência da GARANTIA

- **Nada é gravado.** A simulação já desfazia tudo (teste "(h) simulação não grava nada", que continua passando). A conta por origem é só uma consulta dentro da mesma transação.
- **A soma por origem bate com o total da fazenda no último dia.** O teste confere isso, e também que toda cabeça tem origem.
- **O mapa, o editor e o manejo não mudam.** O cartão fica só em Configurações Gerais.
- **A ativação não tem botão.** Ela continua com GO escrito, pelo runbook.

## Como o peão usa

O peão não vê nada. Só o administrador (o proprietário) usa:
1. Abre **Configurações Gerais**, com a FAZENDA KAIMAN I selecionada.
2. Aperta **Simular modelo novo**.
3. Confere:
   - "Tudo confere" ou "Não pode ativar";
   - o total da fazenda;
   - as tabelas por pasto, por categoria e por origem;
   - os avisos.
4. Se estiver certo, dá o GO escrito no chat.

## Sem internet

A simulação é só online. Sem internet, aparece a mensagem de erro e nada muda.

## Testes novos e resultado do verify:all

- **App:** `tests/smoke/simulacaoModeloNovoAdmin.test.jsx`, 10 testes. Cobrem:
  - o resumo;
  - a tela com resultado certo, com diferenças e com erro;
  - a fazenda já no modelo novo;
  - a troca de fazenda: o resultado da anterior some, e a resposta que chega atrasada é descartada (achado da revisão);
  - o administrador vê o cartão; quem não é administrador não vê.
- **Backend:** `rebanhoModeloNovoMigracao` ganhou a conferência de `por_origem` (3 testes passam).
- **Travas rodadas localmente:** `gate:types`, `gate:import-integrity`, `gate:source-closure`, `gate:product-scope`, `gate:no-secrets`, `gate:base44`, `gate:sem-referencias-externas`, `gate:api-boundary` e eslint.
- **`verify:all`:** o CI da PR roda a verificação completa.

## Pendências

- **O proprietário simula a FAZENDA KAIMAN I e confere os números.** Depois vêm o GO escrito e a ativação (runbook 3A, parte 2).
- **Etapa 3B** depois da ativação conferida. Depois, a **etapa 5**.

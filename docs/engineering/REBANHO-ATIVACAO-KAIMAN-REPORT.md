# ETAPA 4.3 — Ativação da FAZENDA KAIMAN I e remoção do cartão · branch claude/rebanho-remove-cartao-ativacao · PR #PR_NUM

Decisão: **D-PROD-407**. Antes: D-PROD-404 (simulação), D-PROD-406 (botão de ativar). Runbook: [`REBANHO-ETAPA3A-RUNBOOK-RELEASE.md`](./REBANHO-ETAPA3A-RUNBOOK-RELEASE.md).

## O que mudou

| Onde | O quê |
|---|---|
| Produção (banco) | FAZENDA KAIMAN I ativada pelo proprietário no modelo pasto × categoria (migração `cmx4x9gfh00iyjx08j02aiiys`) |
| Produção (servidor) | trava `REBANHO_MODELO_NOVO_ATIVACAO` ligada só para a ativação e **desligada** (`off`) logo depois, com o servidor republicado |
| `src/components/configuracoes/SimulacaoModeloNovo.jsx`, `src/services/modeloNovoRebanhoService.js`, `tests/smoke/simulacaoModeloNovoAdmin.test.jsx` | removidos |
| `src/pages/ConfiguracoesGerais.jsx`, `src/apis/lotes/*`, `src/apis/movimentacoes-mapa/*` | sem o cartão e sem as funções de simular, ativar e situação |

## Conferência da GARANTIA

Conferência feita no banco, só leitura, depois da ativação:

| Item | Resultado |
|---|---|
| Modelo | `pasto_categoria` |
| Dias conferidos pelo servidor | 13, todos iguais (por empresa, pasto, categoria, pasto × categoria e peso) |
| Total antes e depois | 4.329 = 4.329 |
| Diferenças e avisos | 0 e 0 |
| Grupos com cabeças | 72 grupos em 64 pastos, nenhum repetido |
| Saldo negativo | 0 |
| Partida ativa sem origem | 0 |
| Origem negativa | 0 |
| Quantidade da tela diferente da soma | 0 |
| Rastreio da volta | 159 partidas reapontadas, 9 divididas, 111 pesos desativados, 94 criados; 112 posições antigas guardadas |
| Eventos e entradas | 120 eventos e 84 entradas intactos |

## Como o peão usa

O mapa mostra um grupo por pasto e categoria. O peão movimenta, pesa e dá baixa só com pasto, categoria e quantidade, sem escolher compra. A origem é rastreada sozinha, pelo proporcional.

## Sem internet

Fica para depois da etapa 5, como o proprietário decidiu.

## Testes novos e resultado do verify:all

- Os testes da tela removida saem junto com ela.
- Travas rodadas localmente: types, import-integrity, source-closure, api-boundary, product-scope, governance-paths e eslint.
- **`verify:all`:** o CI da PR roda a verificação completa.

## Pendências

- **Etapa 3B:**
  - rename `CADANIMAIS`;
  - saída das colunas velhas;
  - `origem_id` NOT NULL com FK;
  - `modelo` com DEFAULT e CHECK.
- **Etapa 5:** os outros módulos.
- **Offline.**

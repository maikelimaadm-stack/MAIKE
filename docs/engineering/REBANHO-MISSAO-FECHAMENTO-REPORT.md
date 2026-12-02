# Rebanho por pasto × categoria — fechamento da missão · branch claude/rebanho-fechamento-docs · PR (número no título)

Missão: **REBANHO POR PASTO × CATEGORIA, com a ORIGEM guardada por trás** (plano D-PROD-389, [`REBANHO-PASTO-CATEGORIA-ORIGEM-PLANO.md`](./REBANHO-PASTO-CATEGORIA-ORIGEM-PLANO.md)). A tabela etapa → PR → decisão → produção → relatório está no topo do plano, na seção "Situação (2026-12-02)".

**Só documentação.** Sem código, sem migration, sem banco, sem publicação. **Sem decisão nova:** este fechamento não decide nada; ele junta o que as decisões D-PROD-389 a D-PROD-416 já registraram (as PRs só de registro, #501, #504 e #509, também não tiveram decisão própria).

**A missão terminou, menos o modo sem internet**, que o proprietário adiou para depois da etapa 5 (plano, seção 5) e que vira a próxima missão do rebanho.

## O que mudou ao longo da missão

| Etapa | O que mudou |
|---|---|
| 1 — plano (D-PROD-389, #480) | Levantamento em 4 frentes e o plano: o rebanho passa a ser contado por pasto × categoria, e a origem (a entrada de animais) fica guardada em cada partida |
| 2 — entrada de animais (D-PROD-396, #486) | A entrada não tem mais nome de lote (rótulo automático), aceita várias categorias numa entrada só (tabela `CADANIMAISLINHA`) e guarda a compra completa (peso, preço numa forma só, frete, comissão, conta a pagar) |
| 3A — modelo novo (D-PROD-400, #488) | Modelo pasto × categoria com `origem_id` na partida; saídas repartidas entre as origens pelo proporcional; simulação, ativação e volta por fazenda; nada apagado |
| 4 — movimentações (D-PROD-403, #490) | Transferência, baixa, nascimento, pesagem e mudança de categoria no modelo novo; ninguém escolhe a compra (a origem é só rastreio); identificador como comando, com aviso depois de 30 dias; "De onde vieram"; sai a rota `manejo-lote` |
| Simulação e ativação (D-PROD-404, D-PROD-406, #492, #494, #495) | Botões só para o administrador: "Simular modelo novo" (nada gravado) e "Ativar modelo novo" (com trava, "Tudo confere" e o nome da fazenda digitado) |
| Ativação da FAZENDA KAIMAN I (D-PROD-407, #496) | Ativada pelo proprietário em 2026-12-01; a trava foi desligada de novo e o cartão de simulação e ativação saiu da tela |
| 3B-1 (D-PROD-410, #498) | Um modelo só no código: saem o modelo por origem, a volta e a Junção de lotes; fazenda nova já nasce no modelo pasto × categoria |
| 3B-2 (D-PROD-411, #500) | CONTRACT: `Lote` vira `CADANIMAIS` (model `EntradaAnimais`), cada entrada antiga ganha a sua linha, saem as posições antigas e o rastreio da migração; `origem_id` obrigatório com FK |
| 5 — outros módulos (D-PROD-412, #502) | Sanidade, manejo técnico e cocho gravam o grupo (`posicao_id`) e o retrato das origens (`origens[]`); tarefa só no grupo; fechamento do cocho pelas cabeças × dias do pasto; bebedouro pelos grupos do pasto; leitura nova `GET /rebanho/periodo` |
| 3C (D-PROD-413, #503) | CONTRACT: sai o caminho da fazenda sem ledger; saem do cabeçalho da entrada o saldo e o nome (10 colunas) e as 2 colunas de lote da tarefa |
| Sobras (D-PROD-416, #507) | Só código: o POST genérico não grava fato do rebanho em fazenda nenhuma; saem funções sem uso e a lista `capacidades` do `/health` |
| 3D (D-PROD-415, #506) | CONTRACT só de RENAME: `numero_entrada`, `tipo`, `area_destino_id/nome`; a API aceita e devolve também os nomes antigos durante a janela de compatibilidade |

## Conferência da GARANTIA

A regra da missão: nada muda nos números que já existem. Em cada etapa que mexeu no banco de produção, os números de antes e de depois estão no "Registro" do runbook:

| Etapa de banco | Data (UTC) | Antes → depois | Fonte |
|---|---|---|---|
| 2 — EXPAND (`CADANIMAISLINHA` + 8 colunas nulas) | 2026-11-30 | 84 lotes → 84 lotes; só tabela vazia e colunas nulas acrescentadas. O registro não somou as cabeças | [runbook da etapa 2](./REBANHO-ENTRADA-ANIMAIS-RUNBOOK-RELEASE.md), §6 |
| 3A — EXPAND (3 tabelas de rastreio + 6 colunas nulas) | 2026-12-01 | 149 partidas, 108 posições, 116 eventos e 84 lotes, iguais antes e depois. O registro não somou as cabeças | [runbook da 3A](./REBANHO-ETAPA3A-RUNBOOK-RELEASE.md), Registro |
| Ativação da FAZENDA KAIMAN I | 2026-12-01 | **4.329 = 4.329** cabeças; 13 dias conferidos, 0 diferenças | [runbook da 3A](./REBANHO-ETAPA3A-RUNBOOK-RELEASE.md), Registro; [relatório da ativação](./REBANHO-ATIVACAO-KAIMAN-REPORT.md) |
| 3B-2 — CONTRACT | 2026-12-01 | **4.329 → 4.329** cabeças (nas posições e nas partidas ativas); 170 partidas, 121 eventos, 84 entradas | [runbook da 3B-2](./REBANHO-ETAPA3B2-RUNBOOK-RELEASE.md), Registro |
| 3C — CONTRACT | 2026-12-02 | **4.329 → 4.329** cabeças em 99 grupos; 170 partidas, 121 eventos, 84 entradas e 84 linhas | [runbook da 3C](./REBANHO-ETAPA3C-RUNBOOK-RELEASE.md), Registro |
| 3D — CONTRACT (RENAME) | 2026-12-02 | **4.329 → 4.329** cabeças; 170 partidas; 84 entradas com 84 números | [runbook da 3D](./REBANHO-ETAPA3D-RUNBOOK-RELEASE.md), Registro |

As etapas sem banco (4, simulação, ativação pelo botão, 3B-1, 5 e sobras) não escrevem partida, posição nem peso fora dos comandos; os relatórios delas trazem a prova nos testes (por exemplo, E5-12 na etapa 5).

Observação: a primeira linha dos runbooks da 3B-2, 3C e 3D e os blocos dessas etapas em `CURRENT-STATE.md` ainda diziam "não aplicada em produção" (texto de antes da aplicação); nesta PR passam a dizer "aplicada em produção em <data> (ver Registro)", com a data do "Registro" de cada runbook (PRs #501, #504 e #509).

## Como o peão usa hoje

- **Mapa:** cada pasto mostra um grupo por categoria (e por identificador, quando há). Não existe mais "lote" com nome nem "Juntar Lotes": a mesma categoria no mesmo pasto já é um grupo só.
- **Entrada de animais:** Novo → tipo, pasto e data → uma linha por categoria (cabeças, peso) → na compra, fornecedor, notas e preço. Não digita nome; o rótulo sai sozinho ("Compra · Faz. Boa Vista · 10/08/2026").
- **Movimentar, pesar, dar baixa, nascimento, mudar categoria:** só pasto, categoria e quantidade. Ninguém escolhe de qual compra sai o animal; a origem é rastreada sozinha, pelo proporcional.
- **Marcar parte do grupo:** toca no grupo → **Identificador**. Depois de 30 dias aparece "Identificador há N dias".
- **"De onde vieram":** mostra, só para consulta, de quais entradas vieram as cabeças do grupo.
- **Sanidade, manejo técnico, cocho e tarefas:** lançados no grupo do pasto, como antes; cada registro guarda de quais entradas eram os animais naquele dia.
- **Sem internet:** os comandos do rebanho continuam só online (recusa `MANEJO_REBANHO_OFFLINE`), como antes da missão.

## Pendências

- **Modo sem internet do rebanho (próxima missão, nada começado):** tipos `rebanho.*` na fila única; fila `cocho.lancamento` na `versao: 2`; fim da janela de compatibilidade dos nomes da entrada (saem `backend/src/modules/lotes/nomesDaEntrada.js`, `src/domain/rebanho/nomesDaEntrada.js` e a regra `P415-NOMES-DA-ENTRADA` do `gate:rebanho-ssot`); subir `nativoMinimo` em `app-version.json` (hoje 5) acima da primeira versão do app que usa os nomes novos. Plano na seção 5 do plano da missão.
- **Decisão do proprietário em aberto — `origens[]` ao editar:** quando um registro antigo de sanidade, manejo técnico ou cocho é editado, o servidor refaz o retrato `origens[]` (o saldo por entrada do grupo na data do registro), com o rebanho como está no dia da edição (`backend/src/shared/lotes/loteVivo.js`). Pergunta ao proprietário: **congelar** o retrato da primeira gravação, ou **continuar recalculando** a cada edição. Até a resposta, fica como está (recalcula).
- **Variável de ambiente antiga `REBANHO_MODELO_NOVO_ATIVACAO`:** o código não a lê desde a 3B-1 (D-PROD-410). O proprietário pode apagá-la no painel da hospedagem do servidor. Nada quebra se ficar.
- **Documentos que citam grupos antigos** (posições que saíram na 3B-2): continuam no banco e nas listas, mas não aparecem no histórico dos grupos de hoje (pendência da etapa 5; é dado, não código).

## O que mudou nesta PR

| Onde | O quê |
|---|---|
| `docs/engineering/REBANHO-PASTO-CATEGORIA-ORIGEM-PLANO.md` | seção "Situação (2026-12-02)" no topo; o resto do plano não mudou |
| `docs/engineering/CURRENT-STATE.md` | bloco "Missão concluída" do rebanho no topo; os 12 blocos das etapas passam de "Missão ativa" a "Missão concluída" (conteúdo igual); próxima missão: modo sem internet do rebanho |
| `docs/engineering/ROADMAP.md` | registro da missão concluída e da próxima (modo sem internet do rebanho), sem autorizar nada |
| `docs/engineering/REBANHO-MISSAO-FECHAMENTO-REPORT.md` | este relatório |

## Testes e gates

Só documento; nenhum teste novo. Gates de documentação rodados na branch: ver o corpo da PR.

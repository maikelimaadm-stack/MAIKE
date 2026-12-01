# ETAPA 3A — Modelo pasto × categoria com a origem por trás · branch claude/rebanho-etapa3a-modelo-pasto-categoria · PR #488

Decisão: **D-PROD-400**. Desenho: [`REBANHO-ETAPA3A-DESENHO.md`](./REBANHO-ETAPA3A-DESENHO.md). Runbook: [`REBANHO-ETAPA3A-RUNBOOK-RELEASE.md`](./REBANHO-ETAPA3A-RUNBOOK-RELEASE.md).

## O que mudou

| Onde | O quê |
|---|---|
| `backend/prisma/migrations/20261202100000_rebanho_modelo_pasto_categoria` | EXPAND: origem na partida, modelo da ativação, `identificador_desde`, origem de nascimento no `Lote`, e as tabelas de rastreio da migração (`RebanhoMigracaoModelo`, `RebanhoPosicaoMigrada`, `RebanhoMigracaoItem`) |
| `scripts/deploy/premergeMigrateLib.mjs` | a trava de migrations aceita `DATE` anulável sem DEFAULT (escolha do proprietário), com teste |
| `backend/src/modules/rebanhoLedger/proporcional.js` | o proporcional (maiores restos, desempate pela entrada mais antiga); a cópia no app e o teste de paridade entram na etapa 4, quando uma tela usar o rateio (sem arquivo morto no app) |
| `rebanhoLedgerGrupo.js`, `rebanhoLedgerOrigem.js` | o grupo pasto × categoria (sigla do identificador) e as contas por origem |
| `rebanhoLedgerPastoCategoria.js`, `rebanhoLedgerOrigemNascimento.js` | todos os comandos no modelo novo (entrada, transferência, morte/abate, mudança de categoria, junção, nascimento, pesagem, cancelamento, exclusão e correção de entrada, editar informação) |
| `rebanhoLedgerMigracaoCalculo.js`, `rebanhoLedgerConferencia.js`, `rebanhoLedgerModeloNovo.js` | simulação e ativação por fazenda com conferência por dia |
| `rebanhoLedgerVolta.js` | volta para o modelo antigo com conferência por dia |
| `rebanhoLedgerLeituraModeloNovo.js` | `GET /rebanho/posicoes` do modelo novo com `origens[]` e a data de entrada do grupo; a tela não muda |
| `rebanhoLedgerRoutes.js` | `POST /rebanho/modelo-novo/simulacao`, `…/ativacao`, `…/volta`, `GET …/situacao` (admin) |
| Desvios nos comandos de hoje, `gate-rebanho-ssot`, `GET /lotes` e `/lotes/mudancas` | uma linha de desvio por comando; exceção só para a origem `NASCIMENTO`; o nascimento fica fora da lista de entradas e da sincronização |

## Conferência da GARANTIA

- **Fazenda não ativada:** roda o código de hoje. Os 46 arquivos de teste do rebanho, das entradas, dos manejos, das correções e das exclusões passaram juntos num banco só: 658 testes, 0 falhas. Um teste confere que a resposta de `/rebanho/posicoes` é idêntica à do código antigo.
- **Migração:** só grava se, em **todo dia** do histórico, os totais por empresa, pasto, categoria e pasto × categoria forem iguais. Também confere:
  - o peso de cada grupo;
  - os eventos ativos e cancelados;
  - as entradas;
  - que nenhuma origem fique negativa;
  - a origem das junções antigas, contra a `linhagem`.

  Nada em `EventoRebanho` nem nos documentos é reescrito.
- **Simulação:** a mesma rotina, desfeita no fim. O banco fica idêntico (há teste).
- **Volta:** traz de volta exatamente os mesmos registros e confere por dia. A reativação depois de uma volta dá zero diferenças (teste de ida e volta completo).
- **Ativação em produção:** a trava está desligada. A fazenda do proprietário só ativa depois da etapa 4, com GO escrito após ver a simulação.

## Como o peão usa

Nesta etapa nada muda na tela para ele. Depois da ativação, o mapa mostra um grupo por pasto × categoria (e identificador). Os comandos de hoje continuam iguais: as saídas tiram das origens pelo proporcional sozinhas, e quem escolhe a origem na saída é a etapa 4.

## Sem internet

Fica para depois da etapa 5, como o proprietário decidiu (D-PROD-389).

## Testes novos e resultado do verify:all

- **Backend:**
  - `rebanhoProporcional`;
  - `rebanhoMigracaoCalculo` (8);
  - `rebanhoModeloNovoComandos` (13);
  - `rebanhoModeloNovoMigracao` (3, com 14 cenários);
  - `rebanhoModeloNovoLeitura` (4);
  - `rebanhoModeloNovoVolta` (8);
  - `rebanhoModeloNovoIdaEVolta` (7): histórico real no modelo antigo → simulação → ativação → comandos no modelo novo → volta → reativação.
  - `rebanhoModeloNovoConcorrencia` (3): baixa que chega durante a ativação (e durante a volta) espera a trava da empresa e roda inteira no modelo de depois; entrada migrada bloqueada na correção (`entrada_migrada`), entrada nova corrigida e volta íntegra.
- **Achados da revisão, corrigidos:**
  - corrida entre a troca de modelo e os comandos: o comando lia a ativação antes da trava da empresa e podia seguir com a implementação antiga sobre grupos já migrados (partidas sem origem). Agora todo ponto de despacho lê a ativação sob `Empresa FOR SHARE` (`ativacaoTravadaDaEmpresa`);
  - correção de uma entrada migrada quebrava a volta (`REBANHO_VOLTA_DIVERGENTE`): agora é bloqueada com `entrada_migrada`.
- **App:** `mapaPosicoesModeloNovo` (5).
- **Trava de migrations:** B53a, B53b (DATE) e B53c; gate SSOT com 10 testes novos.
- **Bugs achados pelo teste de ida e volta, já corrigidos:**
  - a volta depois de uma junção antiga mandava a saída para a posição vazia (500);
  - depois de uma volta, a reativação não pareava a transferência feita no modelo novo.
- **`npm run verify:all`:** VERIFY_RESULTADO

## Pendências

- **GO do proprietário** para aplicar a migration em produção antes do merge (runbook, parte 1).
- **Etapa 4:** escolher a origem na saída (`REBANHO_ORIGEM_SEM_SALDO`), pesagem por grupo, identificador como comando com o aviso de 30 dias, fim do botão de junção e da rota `manejo-lote`.
- **Ativação da fazenda do proprietário** (runbook, parte 2), depois da etapa 4.
- **3B:** rename `CADANIMAIS`, saída das colunas velhas, `origem_id` NOT NULL com FK, `modelo` com DEFAULT e CHECK.
- **Limites aceitos:**
  - identificador posto no modelo novo volta ao da entrada depois de uma volta;
  - peso desconhecido contamina o grupo;
  - o peso **projetado** pode mudar nos grupos migrados (o gravado é conferido);
  - documentos novos de outros módulos ficam sem `lote_id` até a etapa 5.
  - a entrada trazida pela migração não se corrige no modelo novo enquanto a migração não for desfeita (`LOTE_CORRECAO_ENTRADA_BLOQUEADA` `entrada_migrada`): a volta restaura a partida como a migração a gravou. A entrada lançada depois da ativação se corrige normalmente.

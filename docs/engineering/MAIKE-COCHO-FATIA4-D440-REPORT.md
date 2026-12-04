FATIA 4 — Passagens do grupo no cocho · branch claude/cocho-fatia-4-passagens · PR #533

# Cocho de suplementação, fatia 4 (D-PROD-440)

## O que foi feito

1. **A movimentação de gado não pergunta mais nada sobre o cocho.**
   - Saíram a pergunta "Existe consumo em aberto… Deseja fechar o consumo antes de mover?", a tela da sobra e a pergunta "Aproveitar sobra no cocho de destino?".
   - Fica só um aviso que não bloqueia: "Cocho <nome> com ~<kg> kg (estimado)" ou "Pasto destino sem cocho". Sem dado do cocho, o aviso não aparece.
   - A transferência vai sem `fechamentos`. O comando antigo ainda na fila sobe só a transferência; o ciclo não fecha.
   - Depois de qualquer gravação no rebanho, o mapa relê também os dados do cocho.
2. **Cada grupo que passa pelo cocho vira uma passagem**, gravada pelo servidor na mesma transação da movimentação (transferência, baixa, morte, abate, nascimento, mudança de categoria, entrada, correção, cancelamento e exclusão).
   - Todo lançamento novo nasce com as passagens de abertura.
   - Quem sai fecha a passagem com consumo estimado, limitado ao saldo do cocho.
   - Quem entra começa com o saldo estimado, a menos que haja medição.
   - Troca entre pastos do mesmo cocho não estima: entra no rateio final.
3. **O saldo do cocho segue o ritmo de quem está no pasto.** Com o pasto vazio, o nível fica parado.
4. **O fechamento automático rateia o ciclo pelas passagens.** O servidor sobrescreve o rateio que o app mandou. Aprende quem ficou até o fechamento.
5. **Medição no pasto vazio reajusta quem saiu** (fora de 15% da base). O aprendizado segue o gado até o pasto de destino.
6. **Movimentação atrasada num ciclo fechado** refaz as passagens e o rateio daquele ciclo, sem mexer em estoque, quantidades ou fator.
7. **App antigo:** o PATCH que fechava o ciclo pela movimentação recebe 409 com "Atualize o app".
8. **Quem soma as linhas do lote não conta em dobro.** Cada passagem é uma linha, então uma saída parcial (120 → 70 + 50) poderia aparecer como 240 cabeças ou como dois lançamentos. O helper `linhasParaContar` junta as passagens do mesmo grupo no ciclo e tira as canceladas. Corrigidos:
   - histórico de suplementação do lote (1 lançamento, 120 cabeças);
   - histórico de movimentações (uma "Nutrição" por grupo e ciclo);
   - animal-dia no resumo (quem saiu no dia 3 não conta 12 dias);
   - peso médio do fechamento no app (as linhas do servidor, sem peso, ficam fora);
   - **no servidor, um defeito real:** cancelar o lançamento depois de uma saída parcial era recusado com `rateio_divergente`. Agora passa.

## Decisões sobre as ambiguidades

1. Saída parcial com várias passagens abertas da mesma posição: as cabeças saem de forma proporcional.
2. Teto (M4): saldo disponível = ponto medido (ou base) − consumos já fechados − estimado das outras passagens abertas.
3. **Reajuste por medição:** a diferença vai para quem saiu. **Mudou durante a fatia:** pelo contrato, aprenderia só a posição de origem, se ainda tivesse cabeças; mas quem sai inteiro deixa a origem vazia, e ninguém aprenderia, o que contraria o M2 ("o grupo aprende"). Ficou assim: numa transferência, aprende a posição de destino dos animais, na proporção das cabeças que chegaram; a origem também aprende, se ainda tiver cabeças. Venda, morte e abate não aprendem.
4. Várias passagens que saíram antes da mesma medição: a diferença é dividida pelo esperado × dias.
5. Troca dentro do mesmo cocho: fecha com `troca_no_cocho`, sem estimar, e entra no rateio final.
6. Cocho compartilhado: estima e ninguém aprende.
7. `vazio_dias` tira dias do ciclo; cada passagem conta os dias dela dentro do ciclo.
8. O esperado de cada passagem é o retrato da abertura.
9. Regra 7: refaz passagens, rateio e relação; não reaprende o fator; ciclo fechado antigo sem base fica `recalculo_indisponivel`.
10. "Começou com saldo estimado": toda entrada sem medição depois da última saída ou abastecimento.
11. Excluir a leitura que reajustou: desfaz com o ciclo aberto; com o ciclo fechado, 409 `LEITURA_COCHO_REAJUSTE_EM_CICLO_FECHADO`.
12. Pesagem no meio do ciclo não muda o esperado.
13. Custo do estimado: `custo_unitario_kg` do ciclo.
14. **Nomes:** venda e consumo interno são o Abate com destino; compra é a entrada de animais.
15. App antigo: `fechamentos` na fila são ignorados; PATCH `movimentacao_gado` dá 409.

Três regras a mais, decididas durante a fatia:
- **Todo lançamento novo já nasce carimbado** com as passagens de abertura, mesmo sem movimentação, para o fechamento sempre ratear pelas passagens. Só o ciclo antigo (sem carimbo e sem movimentação) fica como o app mandou.
- **Movimentação no dia do abastecimento** registrada antes do lançamento já está nas cabeças de abertura e não abre passagem de novo.
- **Leitores das linhas** contam cada grupo uma vez por ciclo (`linhasParaContar`); ciclo antigo continua igual.

## Exemplos do plano (esperado × obtido)

Conferidos com valor exato nas funções puras (`tests/smoke/passagensDoCocho.test.js`) e no servidor com o banco (`backend/tests/cochoFatia4D440.test.mjs`).

| Ex. | Esperado | Obtido | Passou |
|---|---|---|---|
| M1 consumo de A (sai no dia 3) | 118,8 estimado | 118,8, estimada, `fim:'saiu'` | sim |
| M1 saldo no dia 3 | 301,2 | 301,2 | sim |
| M1 dias 3–6 | ritmo 0, nível parado | trechos 39,6 / 0 / 30; nível parado em 301,2 | sim |
| M1 entrada de C no dia 6 | 301,2, começou com saldo estimado | 301,2, `comecou_saldo_estimado` | sim |
| M1 consumo de C (sobra 90 no dia 12) | 211,2 | 211,2 | sim |
| M1 relação | 330 ÷ 298,8 = 1,1044 | 1,104418 | sim |
| M1 dias de consumo | 9 | 9 | sim |
| M1 fator | só C aprende: 1,0348 | C 1,0348 gravado; A não aprende | sim |
| M2 leitura 280 | mantém (21,2 ≤ 63) | mantém | sim |
| M2 leitura 220 | A = 200 (+81,2); C entra com 220 | A 200 (+81,2); C com 220 medido | sim |
| M2 aprendizado (decisão 3 nova) | destino de A: 1 + 0,5 × (1,5 − 1) = 1,25 | 1,25 | sim |
| M3 saída de 50 de 120 | passagem dos 50 = 49,5; 70 seguem | 49,5; abertura com 70 | sim |
| M4 teto | fecha com 20 | 20, limitada pelo saldo | sim |

**Recusas e bordas:**
- quem saiu não aprende pelo fechamento;
- pasto vazio de 4 dias sem leitura na chegada → ninguém aprende; com leitura → aprende;
- troca no mesmo cocho não estima;
- o dia da movimentação conta no destino;
- linha antiga sem `passagem_de` é normalizada;
- PATCH de app antigo → 409;
- excluir a leitura com o ciclo fechado → 409, a leitura fica;
- replay do mesmo comando não duplica passagens;
- cancelar a transferência desfaz as passagens, a mistura de fator e o reajuste;
- isolamento por cliente.

## Arquivos e funções (nomes reais)

**Domínio puro, com espelho no servidor e paridade**
- `src/domain/suplementacao/passagensDoCocho.js`: `linhasParaContar`, `linhaDoServidor`, `diasDaPassagem`, `passagemDaLinha`, `esperadoPorCabecaDaLinha`, `esperadoDoGrupoKgDia`, `consumoEstimadoDaSaida`, `aplicarSaida`, `aplicarEntrada`, `reconstruirPassagens`, `camposDaPassagem`.
- `src/domain/suplementacao/saldoDoCocho.js`: `ritmoNoDia`, `trechosDeRitmo`, `saldoEstimadoNoDia`, `presencaNoCiclo`, `ratearCicloPelasPassagens`, `saldoDoNivel`.
- `src/domain/suplementacao/reajustePorMedicao.js`: `TOLERANCIA_REAJUSTE`, `medicaoNoPastoVazio`, `reajusteDaPassagem`, `dividirReajuste`, `relacaoDaPassagem`.

**Servidor**
- `backend/src/modules/suplementacaoEventos/passagensCocho.js` (novo): `travarCochosDasAreas`, `ciclosAbertosNasAreas`, `cicloQueContemODia`, `passagensDoCiclo`, `sincronizarPassagensDoCiclo`, `recalcularCicloFechado`, `sincronizarCochosDasAreas`, `misturarFatorNaTransferencia`, `desfazerPassagensDoMovimento`.
- `backend/src/modules/suplementacaoEventos/reajusteCocho.js` (novo): `reajustarSeMedicaoNoPastoVazio`, `reajustarNoAbastecimento`, `desfazerReajusteDaLeitura`, `desfazerReajusteDoAbastecimento`, `desfazerReajustePor`.
- `backend/src/modules/rebanhoLedger/rebanhoLedgerPassagens.js` (novo): leituras das partidas do rebanho e a anotação da mistura de fator.
- Ganchos nas movimentações: `rebanhoLedgerPastoCategoria.js`, `rebanhoLedgerIdentificador.js`, `rebanhoLedgerService.js`, `rebanhoLedgerExclusao.js`.
- `suplementacaoEventoComandoService.js` (`fecharPeriodoAnterior` pelas passagens), `fatorDoGrupoCocho.js`, `suplementacaoEventoCancelamentoService.js`, `suplementacaoEventoService.js` (409 do app antigo), `suplementacaoCocho.js` (campos reservados), `leituraCochoService.js` (reajuste pela leitura), `errorCodes.js`.

**App**
- `src/components/lotes/FormularioMovimentacaoLote.jsx`, `src/components/mapa/DetalhesLote.jsx`, `src/services/manejoRebanhoService.js`: saem as perguntas e os `fechamentos`.
- `src/components/mapa/invalidarCachesMapa.js`: os dados do cocho entram na releitura depois de gravar no rebanho.
- `src/components/suplementacao/HistoricoSuplementacaoLote.jsx`, `suplementacaoResumoUtils.jsx` (`animalDiasDaLinha`), `src/components/lotes/HistoricoMovimentacoes.jsx`: contam cada grupo uma vez.
- `config/mapa-manejo-scope.json`: `reajustePorMedicao.js` justificado em `orphanAllowlist` (referência da paridade; o app usa na fatia 5).
- `src/domain/suplementacao/nivelSuplementacao.js`, `fechamentoConsumo.js`, `src/components/utils/consumoUtils.jsx`, `src/components/suplementacao/timeWeightedAllocation.jsx`, `src/services/suplementacaoService.js`: nível e rateio pelas passagens.

## Testes

- **App (vitest):**
  - `passagensDoCocho.test.js` (novo): 15/15;
  - `passagensDoCochoParidade.test.js` (novo): 35/35, com `linhasParaContar` e `linhaDoServidor`;
  - `passagensLeitores.test.js` (novo, 7 casos) e o caso D-PROD-440 de `historicoMovimentacoes.test.jsx`: os 23 arquivos dos módulos tocados, 326/326;
  - movimentação (27 arquivos que tocam o formulário, o detalhe do lote e o serviço do rebanho): 300/300;
  - nível, fechamento e rateio (15 arquivos): 306/306.
- **Servidor** (cada frente num banco próprio, porque o banco local compartilhado tinha limpeza concorrente entre as frentes):
  - `cochoFatia4D440.test.mjs` (novo, T4-01 a T4-11): 11/11. O T4-11 (cancelar o lançamento depois de uma saída parcial) falhava antes da correção com `rateio_divergente`;
  - `cochoFatia1D437`: 26/26 (T1-09 passa a esperar 10 kg/dia, a regra nova; T1-13 espera o 409 do app antigo);
  - `cochoFatia2D438` 11/11; `cochoFatia3D439` 2/2; `suplementacaoCancelamentoCocho` 25/25; `suplementacaoCancelamentoCochoVinculos` 2/2; `leituraCochoNativo` 15/15;
  - rebanho: `rebanhoModeloNovoComandos` 12/12, `rebanhoModeloNovoIdentificador` 5/5, `r2eR5CancelamentoLedger` 8/8, `r1CorrecaoEntradaLote` 30/30, `rebanhoEtapa3b1ModeloUnico` 5/5, `exclusaoMovimentacaoLedger` 28/28, `entradaAnimaisLinhas` 9/9, `r2eR1ManejosLedger` 11/11, `r2eR5NascimentoMaternoLedger` 14/14, `motorEstornoCochoTransferencia` 13/13, `loteExclusaoCancelados` 19/19.
- **Gates:** `import-integrity`, `rebanho-ssot`, `tenancy`, `sem-referencias-externas`, `source-closure` e o typecheck do servidor passaram.
- **`npm run verify:all` local** (`aee6a1e63`):
  - todas as etapas estáticas passaram (gates, tipos, lint, build);
  - app: 444 arquivos, 5.158/5.158 testes;
  - servidor: 2.555 de 2.563 passaram, 6 estão marcados "a fazer" e 2 falharam, os dois em arquivos que esta fatia não toca:
    - `estoqueP0ReconciliacaoR2` RX: o mesmo das fatias 1 a 3. Ele mede as linhas de AuditLog lidas, e o banco local está cheio de rodadas anteriores;
    - `gestaoP3Rodada2` R7: é um teste de tempo (cancelar tem de custar menos que confirmar), e a máquina estava carregada. Rodado sozinho logo depois: 13/13, com cancelar 748 ms contra confirmar 4.656 ms.

    No CI, com banco limpo, os dois passam.
- **CI da PR #533** (`aee6a1e63`): **verde em todos os jobs**:
  - classify;
  - estatico;
  - smoke 1/2 e 2/2;
  - backend 1/4 a 4/4;
  - verify:all.

## Decisão

D-PROD-440 em `docs/engineering/DECISIONS.md`.

## Release

Sem migration e sem APK. O servidor e o app sobem juntos no merge. Um app antigo que tente fechar o ciclo pela movimentação recebe "Atualize o app"; a movimentação dele é gravada normalmente.

## Para o proprietário testar à mão

1. Num pasto com cocho aberto, mova o gado para outro pasto. **Não aparece nenhuma pergunta**; no máximo o aviso "Cocho … com ~X kg (estimado)" ou "Pasto destino sem cocho".
2. Abra o cocho do pasto que ficou vazio: o nível fica parado enquanto não há gado.
3. Leve outro grupo para esse pasto: o nível volta a descer no ritmo do grupo novo.
4. Faça o lançamento seguinte no cocho. No histórico, o ciclo anterior aparece dividido entre os grupos que passaram, pelo tempo de cada um.
5. Com o pasto vazio, lance uma leitura com sobra bem diferente da estimada: o consumo de quem saiu é corrigido. Exclua a leitura: volta ao estimado.

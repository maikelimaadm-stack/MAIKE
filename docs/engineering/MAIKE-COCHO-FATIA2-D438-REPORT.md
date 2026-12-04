FATIA 2 — Contas · branch claude/cocho-fatia-2-contas · PR #531

# Cocho de suplementação, fatia 2 (D-PROD-438)

## O que foi feito

1. **As contas do cocho numa só fonte.** O arquivo novo `src/domain/suplementacao/contasDoCocho.js` é domínio puro: sem tela, sem rede e sem relógio. Ele tem:
   - **Dias de consumo:** máx(1, dias do período − dias vazio − dias sem grupo).
   - **Fechamento do ciclo:**
     - consumo = base − sobra **medida**;
     - o descarte é perda e fica fora do consumo;
     - consumo/dia = consumo ÷ dias de consumo;
     - rel = consumo ÷ Σ(esperado/dia do grupo × dias presente).
   - **Fator do grupo:**
     - a rel é limitada a 0,50–1,50;
     - α = 0,5 × presente ÷ consumo;
     - fator novo = fator + α × (rel − fator);
     - não aprendem: o grupo que saiu antes; e todos os grupos quando não há esperado, quando o cocho é compartilhado sem rel, ou quando o pasto ficou vazio mais de 3 dias sem leitura na chegada.
   - **Transferência:** média dos dois fatores, ponderada pelas cabeças.
   - **Ritmo e sugestão:**
     - ritmo = Σ(esperado × fator);
     - +10% quando a sobra medida é 0;
     - sacos inteiros, ou kg inteiros sem saco;
     - capacidade do cocho, com "o cocho não comporta N dias: volte em X dias";
     - sem sugestão no lançamento atrasado ou sem esperado, com o motivo;
     - "dá para N dias" e a data da volta;
     - a origem: "pelo histórico dos grupos" ou "esperado da formulação".
2. **O servidor usa as mesmas contas.** `backend/src/modules/suplementacaoEventos/contasDoCocho.js` é cópia exata da parte que o servidor usa. Um teste confere que as duas versões dão o mesmo resultado.
3. **O fechamento que já existia passou a usar os dias de consumo.** Isso vale para consumo/dia, g/cab/dia, %PV, custo/cab/dia e farol.
   - A soma das linhas continua igual ao consumo do período.
   - `dias_periodo` continua o calendário, e o lançamento fechado ganha `dias_consumo`.
   - A rel continua uma conta só, agora gravada com 6 casas: com 4 casas o exemplo E2 dava 1,0834.
4. **O fator de cada grupo fica guardado no grupo** (posição do rebanho, coluna nova `fator_consumo`; vazio = 1,00).
   - **Quando aprende:** no fechamento feito pelo lançamento seguinte, na mesma transação.
   - **Quando volta atrás:** ao cancelar o lançamento que fechou ou ao reabrir o período, mas só se ninguém aprendeu depois.
   - **Quem grava:** só o servidor; o app não grava o fator.
   - O grupo público traz o fator, e a linha do lançamento manda o fator do grupo.

## O que NÃO foi feito, e por quê

- **Dias sem grupo, pasto vazio, presença por grupo, fator na transferência e reajuste do grupo que saiu:** as contas existem e têm teste, mas só passam a valer com as passagens da movimentação, na fatia 4. Até lá cada grupo conta o ciclo inteiro e o pasto vazio conta 0.
- **Sugestão na tela e sobra medida no fechamento:** ficam para a fatia 3, que troca o formulário para 2 passos. O fechamento ainda usa a sobra que fica. Como o formulário ainda não pergunta "acabou há quantos dias", o `vazio_dias` vale 0 até lá.
- **Visual:** nada mudou na tela.

## Arquivos e funções mexidos (nomes reais)

**App**
- `src/domain/suplementacao/contasDoCocho.js` (novo): `diasDeConsumo`, `limitarRelacao`, `fechamentoDoCiclo`, `baseDoCiclo`, `alfaDoGrupo`, `aprenderFator`, `podeAprender`, `aprenderFatoresDoFechamento`, `fatorNaTransferencia`, `ritmoDoCocho`, `origemDaSugestao`, `margemDaSugestao`, `sugestaoDeQuantidade`, `daPara`, `volteAte`.
- `src/components/utils/consumoUtils.jsx`: `calcularFechamentoDePeriodo` (com `vazioDias` e `diasSemGrupo`) e `PATCH_REABERTURA_EVENTO` (limpa `dias_consumo`).
- `src/domain/suplementacao/fechamentoConsumo.js`: `calcularFechamentoConsumo` grava a rel com 6 casas.
- `src/services/suplementacaoService.js`: `prepararFechamentoPeriodo` e `prepararFechamentoDoLancamento` (passam o `vazio_dias` do lançamento novo).
- `src/domain/suplementacao/nivelSuplementacao.js`: `baseDoCicloDoEvento` usa `dias_consumo` quando há.
- `FormularioLancamentoSuplementacao.jsx` e `DetalhesLote.jsx`: a linha manda `fator_consumo` do grupo. No formulário, `mediaRecente7Dias` usa `dias_consumo` quando há.

**Servidor**
- `backend/src/modules/suplementacaoEventos/contasDoCocho.js` (novo): o espelho.
- `backend/src/modules/suplementacaoEventos/fatorDoGrupoCocho.js` (novo): `aprenderFatoresNoFechamento`, `desfazerFatoresAprendidos`, `fatoresAprendidosDoEvento`.
- `backend/src/modules/rebanhoLedger/rebanhoLedgerFatorConsumo.js` (novo): `gravarFatorConsumo`. É a única escrita do fator fora do motor do rebanho, e por isso o gate `rebanho-ssot` continua passando.
- `suplementacaoEventoComandoService.js`: `fecharPeriodoAnterior` aprende, e a resposta ganha `fatores_aprendidos`.
- `suplementacaoEventoService.js`: `aplicarPatchDoEvento` desfaz na reabertura.
- `suplementacaoEventoCancelamentoService.js`: o cancelamento desfaz.
- `camposFechamentoEvento.js`: `dias_consumo`.
- `suplementacaoCocho.js`: `fatores_aprendidos` é reservado ao servidor.
- `rebanhoLedgerNucleo.js` e `rebanhoLedgerGrupo.js`: o grupo público traz `fator_consumo` e `fator_consumo_aprendido`.
- `backend/prisma/schema.prisma` e a migration `20261207100000_posicao_rebanho_fator_consumo`.
- Deploy: `premergeMigrateLib.mjs` (manifesto) e `preflightSchemaLib.mjs` (coluna exigida). Os ensaios e testes de migrations antigas passaram a conhecer a nova migration.

## Exemplos do plano (esperado × obtido)

| Ex. | Esperado | Obtido | Passou |
|---|---|---|---|
| E1 | ritmo 62,8 → necessário 439,6 → a colocar 429,6 → 18 sacos = 450 kg | ritmo 62,8; 439,6; 429,6; 18 sacos = 450 kg | sim |
| E2 | 5 dias de consumo → 70/dia → rel 1,1667 → α 0,5 → fator 1,0833 → ritmo 65,0 → +10% → 500,5 → 21 sacos = 525 kg | 5; 70; 1,1667 (1,166667 gravada); 0,5; 1,0833; 65,0; 0,1; 500,5; 21 sacos = 525 kg | sim |
| E3 | ritmo 42 → 294 → 282 → 12 sacos = 300 kg | 42; 294; 282; 12 sacos = 300 kg | sim |
| E4 | consumo 260, perda 30, fica 10; colocou 275 → base nova 285 | 260; 30; 10; 285 | sim |
| E5 | 470 > 380 → 15 sacos = 375 kg, "volte em 5 dias" | 470; 380; 15 sacos = 375 kg; "o cocho não comporta 7 dias: volte em 5 dias" | sim |
| E6 | dá para 3 dias | 3 | sim |
| E7 | 2,40 → 1,50; 0,10 → 0,50 | 1,5; 0,5 | sim |
| E8 | ritmo 30,0 (não 18,0) → 210 → 9 sacos = 225 kg | 30,0; 210; 9 sacos = 225 kg | sim |
| E9 | 0,80 | 0,8 | sim |
| E10 | 0,80 → 0,70 → 0,65 | 0,8; 0,7; 0,65 | sim |
| E11 | α 0,125 → 0,95 | 0,125; 0,95 | sim |

O teste `tests/smoke/contasDoCocho.test.js` confere cada número com valor exato. No servidor, o T2-01 refaz o E2 de ponta a ponta: o fator vai de vazio para 1,0833 no comando.

**Recusas (R1–R6):**
- sem esperado: não aprende e não sugere (`sem_esperado`);
- lançamento atrasado: sem sugestão (`lancamento_atrasado`);
- sem saco: kg inteiros para cima (429,6 → 430);
- grupo que saiu não aprende (`saiu_antes`);
- pasto vazio mais de 3 dias não aprende (`pasto_vazio`), mas aprende se houve leitura na chegada;
- compartilhado sem rel não aprende (`compartilhado_sem_relacao`).

**Decisões de leitura do plano:**
- A margem de +10% entra só com sobra medida igual a 0 (sobra não informada não é 0).
- No E8, o cocho tinha uma sobra medida diferente de 0, por isso sem margem.

## Testes

- **App (vitest):**
  - `contasDoCocho.test.js`: 18/18;
  - `contasDoCochoParidade.test.js`: 41/41;
  - `fechamentoConsumo.test.jsx` (dias de consumo);
  - `suplementacaoServices.test.js` (SP2 e SP3 com `dias_consumo`);
  - `fechamentoRefinamentos.test.jsx` (FR-4: todo campo do fechamento está na lista do servidor);
  - 55 arquivos de suplementação: todos passaram.
- **Servidor:**
  - `cochoFatia2D438.test.mjs`: T2-01 a T2-11, 11/11;
  - também passaram `cochoFatia1D437` (26/26), `suplementacaoCancelamentoCocho` (25/25), os testes do rebanho modelo novo e os testes de migrations antigas;
  - deploy: `premerge-migrate` 254/254 e `preflight-schema` 11/11.
- **`npm run verify:all` local** (`457d4b44b`):
  - todas as etapas estáticas passaram (gates, tipos, lint, build);
  - app: 440 arquivos, 5.054/5.054 testes;
  - servidor: 2.543 de 2.550 testes passaram, 6 estão marcados como "a fazer" e 1 falhou, num arquivo que esta fatia não toca. É o mesmo da fatia 1: `estoqueP0ReconciliacaoR2` RX1 ("1361 linhas de AuditLog lidas, orçamento 250"). O teste mede quantas linhas de AuditLog são lidas, e o banco local está cheio de rodadas anteriores. No CI, com banco limpo, passou;
  - desta vez o `transporteNativo` passou, porque a rodada já tinha `FRONTEND_ORIGINS`.
- **CI da PR #531** (`457d4b44b`): **verde em todos os jobs**:
  - classify;
  - estatico;
  - smoke 1/2 e 2/2;
  - backend 1/4 a 4/4;
  - verify:all.

## Decisão

D-PROD-438 em `docs/engineering/DECISIONS.md`.

## Release

A migration **já foi aplicada no banco de produção** em 2026-12-04 às 09:47:56 UTC, antes do merge e com o GO do proprietário. São 93 migrations, a coluna é anulável e as 99 posições estão com o fator vazio. O passo a passo está em [`MAIKE-COCHO-FATIA2-D438-RUNBOOK-RELEASE.md`](./MAIKE-COCHO-FATIA2-D438-RUNBOOK-RELEASE.md).

## Para o proprietário testar à mão

Ainda não há tela nova. Para ver a mudança no comportamento:
1. Lance suplementação num cocho que já tem um lançamento aberto. O ciclo anterior fecha como hoje.
2. Abra o histórico do cocho: o farol e o consumo/dia do ciclo fechado aparecem como antes. Enquanto ninguém informa dias de cocho vazio (fatia 3), os números são os mesmos de hoje.
3. Depois de alguns fechamentos, o grupo do pasto passa a ter um fator próprio, que não aparece na tela. A sugestão que usa esse fator entra na tela na fatia 3.
4. Cancele o último lançamento do cocho: o ciclo anterior reabre e o fator do grupo volta ao de antes.

FATIA 6 — Estoque: devolução e perda · branch claude/cocho-fatia-6-estoque · PR #538

# Cocho de suplementação, fatia 6 (D-PROD-443)

## O que foi feito

1. **A sobra devolvida volta ao depósito.** O lançamento que tira sobra do cocho e a devolve faz, na MESMA transação do comando do lançamento, uma Entrada `devolucao_suplementacao`:
   - entra no local e no produto da baixa do lançamento anterior (Saída `suplementacao` ativa do cocho, provada pelo servidor);
   - com a mesma operation_id (`lancamento_origem_id`), na data do abastecimento;
   - com o custo do ciclo anterior.

   Sem essa baixa, ou com unidade fora de KG/L, só registra (`devolucao_situacao = 'sem_deposito'`).
2. **O descarte vira perda no lançamento.** Não movimenta depósito, porque o produto já saiu na baixa anterior. O lançamento guarda:
   - `perda_descarte_kg`;
   - `perda_custo_kg` e `perda_valor` (custo do ciclo anterior; null sem custo);
   - `perda_ciclo_evento_id`.

   A perda fica fora do consumo e do custo por cabeça: o ciclo que fecha usa a sobra medida.
3. **A sobra herdada.** As camadas de custo encolhem pelo descartado e pelo devolvido. O ciclo novo herda só o que FICA, com o custo que já tinha. `camadasDaSobraHerdada` já fazia isso; agora há um teste do E4.
4. **O cancelamento desfaz tudo junto.**
   - Estorna a devolução (Saída `estorno_devolucao_suplementacao`, camada intocada), depois a baixa, e reabre o anterior.
   - Se a devolução já foi usada no depósito, o cancelamento é recusado: 409 `devolucao_consumida`, e nada muda.
5. **Relatório de perdas:** `perdasDoPeriodo` (domínio puro, app e servidor, com paridade) soma a perda por cocho e por motivo no período. No app, a função é `perdasDoCochoNoPeriodo`.
6. **Sem internet:**
   - o lançamento guardado no aparelho prevê a devolução (`devolucao_previa`, só visão), e o saldo do depósito já mostra a entrada;
   - o cancelamento guardado tira essa entrada do saldo.

## O que NÃO foi feito, e por quê

- **Sem tela de relatório de perdas.** A spec pede os dados "prontos para relatório" e "sem mudança visual". A função existe e está testada; a tela entra quando o relatório for pedido.
- **Previsão sem internet é aproximada em três casos.** O servidor decide de verdade, e o saldo se acerta quando o lançamento sobe.
  - **A baixa do anterior não está na cópia do aparelho:** o local e o produto são um palpite (o produto do anterior e o depósito do cocho).
  - **A unidade de estoque não é conferida:** o aparelho não confere KG/L.
  - **A devolução não está na cópia ao cancelar:** o saldo só se acerta quando o cancelamento sobe.
- **O histórico do depósito sem internet** não mostra a devolução prevista; só o saldo mostra.
- **A ordem da fila** não ganhou o local da devolução como recurso, para não mudar a ordem nem os bloqueios do envio.

## Arquivos e funções mexidos (nomes reais)

**Servidor**
- `backend/src/modules/suplementacaoEventos/sobraNoEstoqueCocho.js` (novo):
  - `registrarSobraNoEstoque` (perda e devolução, antes de gravar o lançamento);
  - `numerarEAuditarDevolucao`;
  - `custoDoCicloAnterior`;
  - `CAMPOS_DA_SOBRA_NO_ESTOQUE`.
- `backend/src/modules/estoqueFisico/estoqueFisicoMotor.js`:
  - `aplicarDevolucaoSuplementacao` e `estornarDevolucaoSuplementacao` (novos);
  - `estornarEntrada` aceita rótulo, motivo e `fatiaNoEstorno` de outra origem (aditivo; sem eles, o estorno da compra de sempre);
  - `estornarSaidaSuplementacao` aceita `ignorarIds`.
- `backend/src/modules/suplementacaoEventos/suplementacaoEventoComandoService.js`: chama `registrarSobraNoEstoque` e `numerarEAuditarDevolucao`; a resposta ganha `devolucao`.
- `backend/src/modules/suplementacaoEventos/suplementacaoEventoCancelamentoService.js`:
  - estorna a devolução antes da baixa;
  - trava os locais e os produtos dos dois;
  - a resposta ganha `estorno_devolucao`, e o cancelamento guarda `devolucao_estorno_id`.
- `backend/src/modules/suplementacaoEventos/suplementacaoCocho.js`: os 8 campos novos em `CAMPOS_RESERVADOS_SUPLEMENTACAO`.
- `backend/src/modules/suplementacaoEventos/perdasDoCocho.js` (novo, espelho).

**App**
- `src/domain/suplementacao/perdasDoCocho.js` (novo): `perdasDoPeriodo`.
- `src/services/suplementacaoService.js`: `devolucaoPreviaDoLancamento`, `perdasDoCochoNoPeriodo`, e o payload guardado com `devolucao_previa`.
- `src/services/lancamentoCochoAguardandoService.js`: `_baixaAguardando`.
- `src/services/suplementacaoCancelamentoService.js`: `estorno_devolucao` no cancelamento guardado.
- `src/services/estoqueAguardandoEnvioService.js`: um registro da fila pode dar mais de um movimento.
- `src/components/suplementacao/FormularioLancamentoSuplementacao.jsx`: passa o local do depósito do cocho; nada visual.

## Exemplos do plano (esperado × obtido)

E4: base 300 (o anterior colocou 300 a R$ 2/kg); sobra medida 40; tirou 30; fica 10; colocou 275. Depósito com 1.000 kg a R$ 2.

| Caso | Esperado | Obtido | Passou |
|---|---|---|---|
| E4 consumo | consumo do ciclo que fecha = 300 − 40 = 260 | 260 (devolução e descarte) | sim |
| E4 perda (MOLHADO) | perda 30 kg × R$ 2 = R$ 60, do ciclo anterior; nenhum movimento | 30; 2; 60; `perda_ciclo_evento_id` = anterior; 0 movimentos | sim |
| E4 herança | o ciclo novo herda 10; base nova 10 + 275 = 285 | `sobra_kg` 10; 285 | sim |
| E4 camadas | [{40 kg, R$ 2}] com 10 ficando → [{10, 2}] | [{10, 2}]; [{20, 1}, {20, 3}] → [{5, 1}, {5, 3}] | sim |
| E4 devolução | Entrada de 30 kg a R$ 2 no galpão, mesma chave, data do abastecimento | `devolucao_suplementacao` 30 × 2 = 60, 2027-06-08, mesma chave, numerada e auditada | sim |
| Estoque com devolução | 1.000 − 300 − 275 + 30 = 455 | 455 (saldo e camadas) | sim |
| Estoque com descarte | 1.000 − 300 − 275 = 425 | 425 | sim |
| Reenvio | não devolve de novo | resposta gravada; 1 devolução; 455 | sim |
| Cancelar com devolução | devolução e baixa estornadas; estoque 700; anterior reaberto | 700; estorno com pai e filho; anterior aberto | sim |
| Devolução já usada | cancelamento recusado, nada muda | 409 `devolucao_consumida`; movimentos iguais | sim |
| Sem depósito | só registra; perda sem custo | `sem_deposito`; custo e valor null; estoque 1.000 | sim |
| Campos do servidor no corpo | recusado, nada gravado | 400 `CAMPO_RESERVADO_CANCELAMENTO`; 0 lançamentos | sim |

**Reconciliação do estoque:** limpa depois da devolução, do descarte e do cancelamento.

## Testes

- **Servidor** (banco próprio): `cochoFatia6D443` 6/6. Também passaram os vizinhos:
  - `cochoFatia1D437`, `cochoFatia3D439`, `cochoFatia4D440` e `cochoFatia5D441`;
  - `motorEstornoCochoTransferencia`;
  - `suplementacaoCancelamentoCocho` e `suplementacaoCancelamentoCochoVinculos`;
  - `suplementacaoLancamentoCodigoOperacao`;
  - `estoqueP1M5EstornoInvariantes`, `estoqueP1M6Replay`, `estoqueRecalculoReplay` e `estoqueP0Reconciliacao`.
  - **Um erro achado e corrigido:** sem a fatia no estorno da devolução, a reconciliação lia a Saída do cocho como legada.
- **App (vitest):**
  - `perdasDoCocho` 8/8;
  - `perdasDoCochoParidade` 2/2;
  - `sobraNoEstoqueOffline` 5/5;
  - `fechamentoRefinamentos` 19/19;
  - os 32 arquivos que importam os serviços mexidos: 367/367.
- **Erros achados pelo CI e corrigidos:**
  - dois erros de tipo do servidor: `ignorarIds` sem declaração e o tipo dos locais travados no cancelamento;
  - o teste G1-08 conferia o texto antigo do documento do lançamento.
- **`npm run verify:all` local** (uma rodada, no fim, depois de juntar a `main` com as Atividades fatia A): 39 de 40 etapas passaram; saída 1.
  - **App:** 450 arquivos, 5.240/5.240.
  - **Gates e scripts:** 1.181/1.181.
  - **Tipos, lint, build e os demais gates:** passaram.
  - **Servidor:** 2.588 de 2.595 passaram, 6 marcados "a fazer" e 1 falhou. É o mesmo das fatias 1 a 5: `estoqueP0ReconciliacaoR2` RX, que mede as linhas de AuditLog lidas, e o banco local está cheio de rodadas anteriores. No CI, com banco limpo, passa.
- **CI da PR #538** (`ed2e9aaa8`): verde em todos os jobs:
  - classify;
  - estatico;
  - smoke 1/2 e 2/2;
  - backend 1/4 a 4/4;
  - verify:all.

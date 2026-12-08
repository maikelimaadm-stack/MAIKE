# MAIKE-CAPACIDADE-ESTIMADA — sem medição, a capacidade estimada pelo capim; e o aviso de medir na próxima entrada do gado (D-PROD-475)

**Data:** 2026-12-08 · **Decisão:** D-PROD-475 · **Branch:** `claude/bold-hypatia-xvovry`

## O que o proprietário perguntou

- Depois da D-PROD-470 no ar: "atualizou porém não vejo nada de diferente".
- "Mas e se eu já colocar uma medição não deveria aparecer a capacidade de UA?"
- "Ele fica pedindo para eu medir daqui x dias apenas e tal, qual o correto?"
- Depois da explicação: "pode fazer as duas mudanças" (a estimada e o aviso novo).

## O que havia no banco (consulta só de leitura, 2026-12-08)

- 107 pastos ativos com capim, todos de Marandu ("BRACHIARIA BRIZANTHA CV. MARANDU"), somando 3.157,9 ha. As outras 10 culturas de pastagem não têm pasto.
- Medições: 2, as duas pela régua, no mesmo pasto (57,18 ha, Marandu): 35 cm em 07/12 (entrada do gado) e 20 cm em 08/12 (saída), com 1 dia entre elas.
- Nenhum par válido (14 a 60 dias). Pela D-PROD-465 e pela D-PROD-470, sem par e sem capacidade digitada o pasto ficava "—", então a capacidade por época não aparecia em lugar nenhum.

## Por que uma medição não basta

- Uma medição diz **quanto capim tem hoje** (35 cm de Marandu ≈ 5.000 kg MS/ha), não **quanto ele cresce**. A capacidade (UA/ha) vem do crescimento: crescimento × 50% de aproveitamento ÷ 10 kg MS por UA por dia.
- O capim cresce cerca de 50 kg MS/ha por dia nas águas, uns 3 mm por dia. A régua erra 2 a 3 cm por leitura. Com menos de 14 dias entre as medições, o erro pesa mais que o crescimento. Por isso o par fica de 14 a 60 dias.

## A mudança 1 — a capacidade estimada

Sem par do pasto e sem capacidade digitada, vale a **estimada pela curva do capim** com rendimento 1 (D-PROD-470: o que a Embrapa espera do capim no Brasil Central sem adubo de manutenção):

```
capacidade do mês (UA/ha) = curva do capim no mês (kg MS/ha/dia) × 50% ÷ 10
capacidade do mês (UA)    = UA/ha × hectares
```

- **Ordem:** medida no pasto > digitada no cadastro do pasto > estimada pelo capim. O primeiro par válido troca a estimada pela medida.
- **Só com capim de pastejo:** cultura de pastagem (sem tipo conta como pastagem). Sem capim, com lavoura, silagem ou capineira, ou sem hectares: continua sem capacidade, e a tela pede o capim.
- **Não herda o medido de outro pasto:** a estimada é a curva do capim, igual para todo pasto do mesmo capim (o erro que a D-PROD-465 tirou não volta).
- **De onde vem a curva:** a lista da Embrapa ("estimativa da Embrapa para Marandu (braquiarão)"), o grupo da espécie fora da lista ("estimativa pela espécie: Brachiaria (…)") ou os meses digitados em "Ajustar números" ("estimativa pelo crescimento do cadastro de …").

### O pasto medido, em dezembro (Marandu, 57,18 ha)

| Época | Meses | UA/ha | UA no pasto |
|---|---|---|---|
| Águas | nov a abr | 2,45 a 2,70 | 140,1 a 154,4 |
| Transição | mai, out | 1,60 a 1,90 | 91,5 a 108,6 |
| Seca | jun a set | 0,15 a 0,70 | 8,6 a 40,0 |

Dezembro: 49 kg MS/ha/dia × 50% ÷ 10 = 2,45 UA/ha × 57,18 ha = 140,1 UA. Com 100 UA dentro, 71% ocupada.

## A mudança 2 — o aviso de medir

A rotina do pastejo rotacionado já fecha o par: mede na entrada, mede na saída e, depois do descanso (uns 28 dias no Marandu), mede na próxima entrada. O par **saída → próxima entrada** mostra o que o capim cresceu no descanso, sem gado comendo, que é a medida mais limpa.

| Situação | Texto |
|---|---|
| Com medição | Meça na próxima entrada do gado (de 22/12/2026 a 06/02/2027): aí o app sabe quanto o capim cresceu no descanso. |
| Sem medição | Sem medição: meça na saída do gado e de novo na próxima entrada (de 14 a 60 dias depois), ou digite a capacidade no cadastro do pasto. |
| Última com mais de 60 dias | A última medição (DD/MM/AAAA) passou de 60 dias: meça na próxima saída ou entrada do gado e de novo de 14 a 60 dias depois, para o app saber quanto o capim cresce. |
| Sem capim | Sem capim no cadastro do pasto: escolha o capim para ver a estimativa da Embrapa, ou digite a capacidade. |

Com a estimada, o aviso aparece junto, como o que falta para ajustar ao pasto. Com a medida ou a digitada, não aparece.

## Onde aparece

- **Painel do pasto (Forragem):** "Capacidade estimada · 2,45 UA/ha", com "estimativa da Embrapa para Marandu (braquiarão), ainda sem medição deste pasto · neste mês: 49,0 kg MS/ha/dia × 50% de aproveitamento ÷ 10 kg por UA · 140,1 UA no pasto · 71% ocupada"; a linha **"Ajustar ao seu pasto"** com o aviso; e as linhas das 3 épocas.
- **Detalhes do pasto:** a célula "Capacidade (UA/ha)" com "estimada", a dica com a conta e o aviso, a nota embaixo ("Estimativa da Embrapa para Marandu (braquiarão). Meça na próxima entrada do gado…"), a % da capacidade e o alerta "Lotação de X UA/ha acima da capacidade estimada do pasto (Y UA/ha)". Sem capim, a célula diz "sem capim".
- **Mapa:** as cores de ocupação (Médio, Alto, Sobrepastoreado) e os Insights usam a estimada.

## Arquivos

- `src/domain/pastagem/capacidadeDoPasto.js`: a origem `ESTIMADA`; `capimDePastejo`, `estimativaDoCapim`, `textoDaEstimativa`; `TEXTO_SEM_CAPIM`; os textos novos de `faltaParaCapacidade` (com `semCapim`).
- `src/domain/pastagem/planejamentoPastejo.js`: o que medir também com a estimada; pede o capim quando falta.
- `src/components/pastagem/PlanoPastejoLinhas.jsx`: "Capacidade estimada", a frase de onde vem e a linha "Ajustar ao seu pasto".
- `src/components/mapa/detalhes-lote/catalogo.js`: "estimada" e "sem capim" na célula, a dica, a nota e o alerta.
- Comentários: `DetalhesLote.jsx`, `MapaInsights.jsx`, `mapaGeralDerivados.js`.

## Testes

- `tests/smoke/capacidadeEstimadaD475.test.jsx` (8 casos):
  - EST-1: o Marandu em 57,18 ha, os 12 meses e as 3 épocas;
  - EST-2: de onde vem a curva;
  - EST-3: a ordem e quem fica sem capacidade;
  - AVISO-1 e AVISO-2: os textos e o plano;
  - TELA-1 a TELA-3: o painel, os Detalhes e as cores do mapa.
- `tests/smoke/crescimentoCapacidadeD458.test.jsx`: CAP-2, CAP-3 e PLANO-4 ajustados à regra nova (a estimada no lugar do "sem as duas, nenhuma"; os textos novos; o pasto sem capim).

## Limites

- A curva é a do Brasil Central sem adubo. Pasto adubado (rende mais) ou fraco (rende menos) só aparece com as medições dele.
- Na seca a estimada é baixa: conta só o que o capim cresce. O capim guardado no pasto (diferimento) entra pelos dias de pastejo, não pela capacidade. Por isso gado na seca tende a aparecer acima da capacidade estimada.
- Não foi aberto com a fazenda de verdade nesta sessão: falta o proprietário conferir na tela depois da atualização automática.

## Produção

- Sem migration, sem servidor e sem build novo do app: chega pela atualização automática (o app do iPhone na compilação 12 recebe, pois `nativoMinimo` é 5).
- Nenhum dado muda no banco. Os 107 pastos de Marandu passam a mostrar a estimada.

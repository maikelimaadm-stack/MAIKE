# MAIKE-CAPACIDADE-EPOCA — o pasto por época (águas, transição, seca) e o cadastro do capim simples (D-PROD-470)

**Data:** 2026-12-08 · **Decisão:** D-PROD-470 · **Branch:** `claude/bold-hypatia-xvovry`

## O que o proprietário pediu

- Saber **quantos bois (UA) pode colocar** em cada pasto e **quantos dias de pastejo** vai dar, com a seca e as águas na conta, como a Embrapa faz.
- **Nada complexo no lançamento:** as contas ficam por trás, "igual cochos".
- **Simplicidade em tudo**, inclusive no cadastro: escolher o capim e pronto, com os números que a Embrapa já estudou.

## O que estava errado (D-PROD-465)

1. **Uma capacidade só para o ano.** Era o crescimento medido nos últimos 60 dias. Medido nas águas, o pasto mostrava a capacidade das águas também na seca.
2. **Dias de pastejo sem a seca.** A conta usava o crescimento do mês de hoje para sempre. Em abril dava "300+ dias", mesmo com a seca chegando em junho.
3. **A mesma régua na seca e nas águas.** Na seca, a mesma altura tem menos folha e mais capim morto.
4. **Cadastro difícil.** A cultura pedia a densidade (kg MS/ha por cm) e 12 números de crescimento, que ninguém sabe de cabeça.

## As contas novas (por trás)

### A curva do ano

É a curva da Embrapa Cerrados para o Brasil Central, sem adubo de manutenção (capítulo "Planejamento alimentar em pastagem", Tabelas 4 e 5). Cada mês é uma fração do melhor mês (março):

| jan | fev | mar | abr | mai | jun | jul | ago | set | out | nov | dez |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 0,93 | 0,95 | 1 | 0,91 | 0,70 | 0,17 | 0,09 | 0,06 | 0,26 | 0,60 | 0,95 | 0,91 |

- As águas dão 83% do crescimento do ano; a Embrapa publica de 75% a mais de 90%.
- Outubro é a média de setembro e novembro (a fonte não traz outubro).
- A fazenda está em MT, no Brasil Central. Curvas de outras regiões ficam para depois.

### As épocas

Saem da curva e valem para todo capim, porque a seca é do clima:

- **Águas:** nov a abr (a partir de 75% do melhor mês).
- **Transição:** mai e out.
- **Seca:** jun a set (abaixo de 30%).

Ninguém escolhe a época: a data da medição decide.

### Rendimento do pasto

```
rendimento = (o que o pasto cresceu nas medições + 15 dias × pico)
           ÷ (o que a curva do capim esperava nos mesmos dias + 15 dias × pico)
```

- Usa os pares de medições do pasto do último ano (365 dias), com o que o gado comeu entre as duas.
- Começa em 100%: os 15 dias no pico seguram o número quando há poucas medições. Uma medição na seca, que cresce pouco, mexe pouco no rendimento, porque a curva também esperava pouco.
- Fica entre 0 e 300%.

Exemplo do teste: em janeiro o pasto cresceu 60 kg/ha/dia por 30 dias, e a curva esperava 74. Rendimento = (30 × 60 + 15 × 80) ÷ (30 × 74 + 15 × 80) = 3.000 ÷ 3.420 = **88%**.

### Capacidade de cada mês e de cada época

```
capacidade do mês (UA/ha) = esperado do capim no mês × rendimento × 50% de aproveitamento ÷ 10 kg MS por UA
capacidade do mês (UA)    = UA/ha × hectares
```

A tela mostra o mês de hoje e uma linha por época, com o menor e o maior mês dela. Exemplo (10 ha, rendimento 88%):

- Capacidade nas águas: nov a abr · 3,21 a 3,52 UA/ha · 32,1 a 35,2 UA
- Capacidade na transição: mai, out · 2,11 a 2,47 UA/ha · 21,1 a 24,7 UA
- Capacidade na seca: jun a set · 0,22 a 0,93 UA/ha · 2,2 a 9,3 UA

Na seca a capacidade é baixa porque é o que o capim **cresce**. O estoque que sobrou das águas entra nos dias de pastejo.

### Dias de pastejo

A conta anda **dia a dia**: soma o crescimento do mês daquele dia e tira o que o gado come, até a massa ficar abaixo da sobra (altura de saída × densidade). A linha diz a época da saída.

Exemplo do teste: 40 UA em 10 ha, 3.000 kg MS/ha em 01/04, sobra 1.800:

| Mês | Cresce | Come | Massa no fim |
|---|---|---|---|
| abril (29 dias) | 64,2 | 40 | 3.701,8 |
| maio | 49,3 | 40 | 3.990,1 |
| junho | 12,3 | 40 | 3.159,1 |
| julho | 6,2 | 40 | 2.111,3 |
| agosto | 4,4 | 40 | abaixo de 1.800 no dia 9 |

Resultado: **129 dias, saída prevista 08/08/2027 (seca)**. A conta antiga dava "300+ dias", porque em abril o capim cresce mais do que o gado come.

### A régua por época

A densidade da régua (kg MS/ha por cm) se ajusta **separada** nas águas (out a mai) e na seca (jun a set), com as amostras de corte de cada uma. Sem amostra da seca, a seca usa as das águas e a tela pede "corte 1 amostra na seca".

### O par de medições e a medição sozinha

- O par vale de **14 a 60 dias** (era de 7 a 60). Com menos de 14 dias, o erro da régua pesa mais que o crescimento.
- Com uma medição só, a tela diz o que falta: "Falta a 2ª medição: meça de novo entre DD/MM/AAAA e DD/MM/AAAA (14 a 60 dias depois da de DD/MM/AAAA) para saber quanto o capim cresce."

### O que não muda

- 1 UA = 450 kg de peso vivo.
- 10 kg MS por UA por dia (2,2% do peso), o número da Embrapa.
- 50% de aproveitamento.
- Sem medição, vale a capacidade digitada no cadastro do pasto; sem as duas, nenhuma.

## O cadastro simples

### A lista de capins

`src/domain/pastagem/catalogoCapins.js` traz os capins com os números da Embrapa:

| Capim | Entrada/saída (cm) | Descanso (dias) | Densidade (kg MS/ha por cm) | Melhor mês (kg MS/ha/dia) | Piso na seca |
|---|---|---|---|---|---|
| Marandu | 35/20 | 28 | 145 | 54 | — |
| Xaraés | 40/20 | 28 | 150 | 76 | — |
| BRS Piatã | 40/20 | 28 | 120 | 58 | — |
| BRS Paiaguás | 35/20 | 28 | 110 | 60 | 28% |
| BRS Ipyporã | 35/20 | 28 | 125 | 50 | 22% |
| BRS Carinás | 30/15 | 28 | 130 | 56 | — |
| Decumbens Basilisk | 30/15 | 28 | 130 | 50 | — |
| BRS Tupi | 20/10 | 28 | 150 | 56 | 29% |
| Humidícola | 20/10 | 28 | 150 | 40 | 55% |
| Mombaça | 85/45 | 25 | 60 | 60 | — |
| BRS Zuri | 80/40 | 25 | 60 | 62 | — |
| Tanzânia | 70/35 | 25 | 60 | 50 | — |
| BRS Quênia | 65/35 | 25 | 55 | 61 | — |
| Massai | 55/30 | 21 | 80 | 50 | — |
| BRS Tamani | 50/25 | 21 | 80 | 43 | — |
| Tifton 85 | 25/10 | 28 | 150 | 70 | — |
| Jiggs | 25/10 | 28 | 112 | 70 | — |
| Coastcross | — | 24 | 150 | 70 | — |
| Andropógon | 55/25 | — | 60 | 35 | 25% |

De onde vêm os números:

- **Alturas:** a Régua de manejo de pastagens da Embrapa (CT 135, 2017), a Circular Técnica 113 (Panicum) e a Circular Técnica 46 (andropógon).
- **Densidade:** braquiárias, cerca de 30 cm nos ensaios da Embrapa. Panicum de touceira alta: massa antes do pastejo ÷ altura (Quênia, Zuri e Tanzânia, 54 a 65). Tifton 85 e Jiggs: densidade do dossel publicada. Massai e Andropógon não têm número publicado: Massai usa o do Tamani e Andropógon o dos Panicum de touceira alta.
- **Melhor mês:** a lotação que a Embrapa mediu nas águas com adubação leve (cerca de 50 kg N/ha/ano) × 20, que é 50% de aproveitamento ÷ 10 kg por UA. Assim, sem medição, a capacidade nas águas fica igual à medida pela Embrapa (Marandu 2,7 UA/ha). Ensaios com mais adubo entram × 0,8 (90 a 100 kg N) ou × 0,6 (150 kg N). Cynodon, sem lotação publicada, usa a taxa de crescimento sem N (70).
- **Piso na seca:** a razão entre o crescimento da seca e o das águas nos ensaios da Embrapa (Paiaguás 17,2 ÷ 61,6; Tupi 7,0 ÷ 23,8; Humidícola 8,2 ÷ 15,0). O do Andropógon (aguenta até 9 meses de seca) é estimado.
- O campo vazio na tabela (—) quer dizer que a Embrapa não traz o número; o cadastro deixa o campo vazio.

### A tela do cadastro da Cultura

- O primeiro campo é **Capim** (só para pastagem e capineira). Escolher o capim preenche nome, espécie, cultivar, alturas e dias de descanso.
  - Só troca o campo vazio ou que ainda tem o valor do capim anterior. O que a pessoa digitou fica.
  - Marca o tipo PASTAGEM quando vazio.
  - "Não está na lista": a pessoa digita como antes, e vale o grupo da espécie.
- A densidade e os 12 meses de crescimento ficam fechados em **"Ajustar números (opcional)"**. A linha embaixo diz o que vale: "Números da Embrapa para Mombaça: 60 kg MS/ha por cm de régua e até 60 kg MS/ha por dia nas águas. As medições do pasto ajustam sozinhas."
- Cultura gravada com número digitado abre com os números à mostra.
- Culturas que já existem acham o capim pelo nome, espécie ou cultivar, sem acento: "PANICUM CV. MOMBAÇA" → Mombaça; "DECUMBENS BASILISK" → Basilisk.

### O lançamento de medição

Não muda: data, régua e, se quiser, a amostra de corte. A época e as contas ficam por trás.

## Em produção

- As 11 culturas de pastagem da fazenda (Marandu, Xaraés, Piatã, Paiaguás, Decumbens Basilisk, Humidícola, Mombaça, Tanzânia, Zuri, Massai e Tifton 85) não têm densidade nem crescimento digitados. Passam a usar os números da lista. As alturas e o descanso gravados não mudam.
- Nenhum dado muda no banco. Sem migration, sem servidor, sem APK: chega pela atualização automática.
- Hoje há 2 medições de Marandu e nenhuma amostra de corte. Os pastos continuam sem capacidade medida até ter um par de 14 a 60 dias; a tela diz o que falta.

## Fora desta decisão

- A lista de referência do servidor (`LISTA_REFERENCIA` em `backend/src/modules/culturas/culturaService.js`) continua com as alturas dela. Juntar as duas é outra missão.
- Curvas de outras regiões (Sul, Sudeste, Norte), adubação e diferimento (vedação) ficam para depois.

## Paridade (R14)

As contas e o cadastro são os mesmos no app, no site no computador e no site no celular. Nada pergunta a plataforma. `config/paridade-app-site.json` não muda.

## Testes

- **Novo:** `tests/smoke/capacidadePorEpocaD470.test.jsx`, 15 casos, com as contas conferidas à mão:
  - EPOCA-1 e 2: curva, épocas e os meses em texto curto;
  - CALIB-1 a 3: régua por época, o aviso de fora da época e o crescimento entre medições de épocas diferentes;
  - CAPEP-1 e 2: capacidade dos 12 meses e de cada época, na conta e no painel;
  - DIAS-1 a 3: dias de pastejo dia a dia, teto, saída na seca (129 dias com 40 UA, 80 dias com 60 UA, limitado com 20 UA);
  - CAPIM-1 a 5: a lista de capins, os números da Embrapa, o preenchimento pelo capim e o cadastro com Mombaça.
- **Ajustados** à curva nova, ao par de 14 dias e ao cadastro novo: `crescimentoCapacidadeD458`, `uaForragem`, `culturas`, `detalhesLoteV12Catalogo` e a fixture `pastoV12`.
- Suíte inteira: 485 arquivos, 5.642 testes, todos passando.

## Arquivos

- `src/domain/pastagem/catalogoCapins.js` (novo): a lista de capins.
- `src/domain/pastagem/massaDeForragem.js`: curva do ano, épocas, sugestão pelo capim, régua por época.
- `src/domain/pastagem/capacidadeDoPasto.js`: rendimento, capacidade de cada mês e de cada época, o que falta com uma medição.
- `src/domain/pastagem/crescimentoDaFazenda.js`: par de 14 a 60 dias, régua da época de cada medição.
- `src/domain/pastagem/planejamentoPastejo.js`: dias de pastejo dia a dia.
- `src/components/pastagem/PlanoPastejoLinhas.jsx`: as linhas de cada época e os textos novos.
- `src/components/mapa/detalhes-lote/catalogo.js` e `src/components/mapa/DetalhesLote.jsx`: o texto de quem tem uma medição só.
- `src/hooks/useForragemDaFazenda.js`: passa as culturas para a capacidade.
- `src/components/culturas/FormularioCultura.jsx`: campo Capim e "Ajustar números (opcional)".

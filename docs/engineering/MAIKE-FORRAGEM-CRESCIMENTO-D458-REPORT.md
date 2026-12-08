# MAIKE — quanto o capim cresce com o gado dentro, e a capacidade calculada (D-PROD-458)

**Data:** 2026-12-07 · **Decisão:** [D-PROD-458](./DECISIONS.md) · **Migration:** nenhuma · **APK:** não precisa

> **D-PROD-462:** a capacidade deixou de ser o crescimento da cultura × ha ÷ 10. Agora é o crescimento medido no próprio pasto × 50% ÷ 10 kg por UA; sem ele, a digitada; sem as duas, nenhuma. O par de medições passou a ser de 7 a 60 dias. Ver [`MAIKE-CAPACIDADE-PASTO-D462-REPORT.md`](./MAIKE-CAPACIDADE-PASTO-D462-REPORT.md).

## Pedido

O proprietário perguntou: "como vou saber quanto o capim cresce mesmo com o gado estando lá?". Ele também pediu para
revisar as informações de capacidade e UA nos detalhes do pasto.

## O que foi conferido antes

| Ponto | Como estava (D-PROD-454) | Problema |
|---|---|---|
| Crescimento do capim | O número do mês da cultura (digitado ou a sugestão pela espécie) | Nunca aprendia com a fazenda. Com o gado dentro, uma medição só não separa o que cresceu do que foi comido |
| Massa de hoje | A última medição, mais o crescimento, menos o gado de HOJE desde a data de entrada do lote | Gado que entrou depois, saiu ou mudou de peso no meio ficava errado |
| Capacidade (UA/ha), % da capacidade, aviso, cores de "Ocupação", Insights | A capacidade DIGITADA no cadastro do pasto (`capacidade_maxima`, UA total) | Sem ligação com o capim; brigava com os dias de pastejo |
| "Dias de pastejo" | No cartão da área, os dias desde a entrada; na seção Pastejo, os dias que restam | O mesmo nome para duas coisas |

## O que mudou

### 1. O gado de cada pasto, dia a dia

- **Rota nova (só leitura):** `GET /medicoes-forragem/ocupacao?empresa_id=&desde=`.
  - Lê o registro do rebanho, só partidas e pesos ativos.
  - Por grupo do pasto, devolve:
    - as cabeças no início da janela;
    - as mudanças por dia;
    - o peso no início;
    - as pesagens por dia.
  - Sem `desde`, devolve 730 dias.
  - Tenant do auth_context; a fazenda é conferida nele.
- **Onde fica a consulta:** no módulo do ledger, `ocupacaoDiariaDosPastos`. É o único lugar que lê as tabelas do rebanho (`gate:rebanho-ssot`).
- **Na tela:** a chave `ocupacaoPastos` do cache do mapa. Ela é relida depois de cada escrita no rebanho e funciona sem internet, pela cópia do aparelho.
- **A regra do dia (a mesma do cocho):** quem entra no dia d come ali no dia d; quem sai no dia d já não come ali.

### 2. O crescimento aprendido entre duas medições

```
crescimento = (massa da 2ª medição − massa da 1ª + o que o gado comeu entre as duas) ÷ dias
o que o gado comeu (kg MS/ha) = Σ UA de cada dia × 10 kg MS ÷ ha
```

Exemplo conferido à mão (teste CRESC-1):

- 30 UA em 5 ha, de 01/11 a 11/11 (10 dias).
- A régua deu 2.000 kg MS/ha no dia 01/11 e 1.900 no dia 11/11.
- O gado comeu 30 × 10 × 10 ÷ 5 = 600 kg MS/ha.
- Crescimento = (1.900 − 2.000 + 600) ÷ 10 = **50 kg MS/ha/dia**.

Quando o par vale:

- de 3 a 60 dias entre as medições;
- as duas da mesma cultura;
- dentro de 1 ano;
- todo o gado do período com UA conhecida.

Valores fora do normal:

- crescimento negativo (seca, pisoteio, erro) vale 0;
- acima de 500 kg/ha/dia, o par não vale.

O crescimento do mês da cultura mistura o de partida com o medido, pelos dias de medições:

```
(Σ dias medidos × medido + 15 × partida) ÷ (Σ dias medidos + 15)
```

- Com 10 dias medidos a 50 e partida 60: (500 + 900) ÷ 25 = **56**.
- O medido num pasto vale para todos os pastos da mesma cultura.

### 3. A massa de hoje com o gado de cada dia

- A projeção desde a última medição usa o gado de cada dia (teste PLANO-1). Exemplo:
  - 3.000 medidos em 01/01;
  - +20 kg por dia, durante 10 dias;
  - o gado, que come 50 por dia, ficou só 6 dias.
  - Massa de hoje = **2.900**. Pela conta antiga dava 2.700.
- Se a leitura não bate com as cabeças de hoje (cópia velha), vale a conta antiga. Vale também quando não há leitura (sem rede e sem cópia). Nesses casos o crescimento não é aprendido.

### 4. A capacidade calculada vale em tudo (escolha do proprietário)

```
capacidade do mês (UA) = crescimento do mês (kg MS/ha/dia) × ha ÷ 10 kg MS por UA por dia
```

É a lotação em que o gado come o que o capim cresce.

| Onde | Antes | Agora |
|---|---|---|
| Detalhes do pasto: "Capacidade (UA/ha)" | digitada ÷ ha | calculada; a dica diz o crescimento e a cadastrada |
| Detalhes do pasto: "% da capacidade" e aviso | pela digitada; "acima da capacidade cadastrada" | pela calculada; "acima da capacidade do capim" |
| Mapa, modo "Ocupação" | UA ÷ digitada | UA ÷ calculada (até 70% Médio, até 110% Alto, acima Sobrepastoreado) |
| Insights: Capacidade Total e Lotação | soma das digitadas | soma das calculadas |
| Plano de pastejo (Forragem e Detalhes) | — | linha nova "Capacidade em <mês>": UA/ha, UA no pasto, % ocupada e a cadastrada |

- Área de infraestrutura não tem capacidade.
- O modo "UA/ha" do mapa continua com as faixas fixas: é a lotação absoluta, não a capacidade.

### 5. Os nomes

- **"Dias no pasto"**: há quantos dias o gado está lá (média por cabeça). Aparece no cartão da área e na coluna do lote.
- **"Dias de pastejo (restam)"**: quantos dias o pasto ainda aguenta. Aparece no plano e na seção Pastejo.

### Achado no caminho

O painel de Forragem e o Detalhes do pasto liam as mesmas chaves do cache do Mapa Geral com outra função de leitura. O
React Query guarda uma função só por chave, e a do painel podia tomar o lugar da do mapa. Com isso, a leitura forçada
depois de um cadastro (uma área nova, por exemplo) se perdia. O teste G3-INT-1 pegou isso. Agora as duas telas usam a
mesma função, `lerChaveDoMapa`.

## Arquivos

- Servidor:
  - `backend/src/modules/rebanhoLedger/rebanhoLedgerOcupacaoPasto.js`
  - `backend/src/modules/medicoesForragem/medicaoForragemService.js`
  - `backend/src/modules/medicoesForragem/medicaoForragemRoutes.js`
- Contas (módulos puros):
  - `src/domain/pastagem/gadoNoPasto.js`
  - `src/domain/pastagem/crescimentoDaFazenda.js`
  - `src/domain/pastagem/capacidadeDoPasto.js`
  - `src/domain/pastagem/planejamentoPastejo.js`
- Leitura:
  - `src/apis/medicoes-forragem/*`
  - `src/services/mapaCacheService.js`
  - `src/hooks/useForragemDaFazenda.js`
  - `src/hooks/usePlanoDoPasto.js`
  - `src/components/mapa/lerChaveDoMapa.js`
  - `src/components/mapa/invalidarCachesMapa.js`
  - `src/services/manejoRebanhoService.js`
- Telas:
  - `src/components/pastagem/PlanoPastejoLinhas.jsx`
  - `src/components/mapa/detalhes-lote/catalogo.js`
  - `src/components/mapa/detalhes-lote/AbaDetalhes.jsx`
  - `src/components/mapa/DetalhesLote.jsx`
  - `src/domain/mapa/mapaGeralDerivados.js`
  - `src/pages/MapaGeral.jsx`
  - `src/components/mapa/MapaInsights.jsx`
- Permissões: [`MAIKE-PERMISSOES-R2-COBERTURA-ENDPOINTS.md`](./MAIKE-PERMISSOES-R2-COBERTURA-ENDPOINTS.md), com a rota nova, classe (d).

## Testes

- `tests/smoke/crescimentoCapacidadeD458.test.jsx`: 18 casos.
  - GADO: cabeças, peso e UA por dia; consumo num período.
  - CRESC: o par com gado e vazio; gado que entra e sai no meio; o que não vale; a seca; a mistura do mês.
  - CAP: a conta; a da fazenda; as faixas.
  - PLANO: a massa com o gado de cada dia; a volta à conta antiga; a capacidade na tela.
  - TELAS: o Detalhes do pasto, as cores de Ocupação e os Insights.
- `backend/tests/medicaoForragemNativo.test.mjs`, MF-13: a rota nova, rodada num PostgreSQL 16 local com as migrations aplicadas. Os 14 casos do arquivo passaram.
- Ajustados aos nomes e à capacidade novos:
  - `detalhesLoteV12Catalogo`, `detalhesLoteV12Lotes` e a fixture `pastoV12` (a capacidade calculada de 22 kg MS/ha/dia mantém os números do v12);
  - `mapaCache` (a chave nova);
  - `mapaGeral` (a leitura em `lerChaveDoMapa`).

## O que não muda

- O banco: não há migration.
- A capacidade digitada no cadastro: continua no cadastro e aparece como referência.
- O modo "UA/ha" do mapa.
- A regra de UA da fazenda.
- A densidade da régua.
- A sobra alvo.

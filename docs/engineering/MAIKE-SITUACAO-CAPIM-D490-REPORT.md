# MAIKE-SITUACAO-CAPIM — a situação do capim marcada pela fazenda, no lugar do calendário (D-PROD-490)

**Data:** 2026-12-08 · **Decisão:** D-PROD-490 · **Runbook:** [`MAIKE-SITUACAO-CAPIM-RUNBOOK-RELEASE.md`](./MAIKE-SITUACAO-CAPIM-RUNBOOK-RELEASE.md)

## O que o proprietário pediu

- Como controlar a estimativa e "como ficaria essa conta" com o menu Estações.
- "Não seria melhor uma opção de verde ou seco ou mais ou menos."
- "Essa tabela da Embrapa não dá certo, porque tem regiões que são chuvosas o ano diferente."
- "Incluir uma lista pré-cadastrada no sistema de cada situação lá no cadastro de cultura e não buscar da fonte da Embrapa… se o usuário quiser calibrar é só ele editar."

## O que havia em produção (consulta só de leitura, 2026-12-08)

| Item | Valor |
|---|---|
| `_prisma_migrations` | 101 concluídas, 0 abertas; a última é `20261215100000_atividades_maquina_mao_de_obra` |
| Colunas novas no `CADCULTURAS` | 0 de 3 |
| Culturas | 17, nenhuma com densidade ou crescimento digitado |
| Estações | 1: "TESTE", `AGUAS`, 04/11 a 13/11/2026 |

## O que mudou

### Banco e servidor (EXPAND)

- Migration `20261216100000_cultura_situacao`: `crescimento_aguas`, `crescimento_transicao` e `crescimento_seca` no `CADCULTURAS`, `DECIMAL(6,1)`, anuláveis, sem DEFAULT. Nenhuma coluna antiga muda e nenhum dado é migrado.
- `backend/src/modules/culturas/culturaService.js`:
  - lê, valida (0 a 500) e grava os 3 números;
  - a lista de referência traz os 3 números e a densidade de cada capim;
  - o "Incluir lista de referência" completa as culturas que já existem pelo nome, só nos números vazios, e devolve `completadas`.
- `culturaRepository`, `culturaRoutes`, `areaPastagemRepository` e `areaPastagemService`: os 3 números saem com a cultura (no cadastro e no mapa).
- `scripts/deploy/premergeMigrateLib.mjs` (SHA pinado) e `preflightSchemaLib.mjs` (as 3 colunas exigidas).

### Contas (domínio puro)

- `src/domain/pastagem/situacaoDoCapim.js` (novo):
  - as marcações vêm das estações ativas com tipo e data de início, e cada uma vale até a próxima começar;
  - a situação de cada dia e o crescimento do capim nela;
  - o resumo para o botão (situação, desde quando, até quando confirmada, dias sem confirmar, lembrete de 30 dias);
  - os passos de marcar e de confirmar (que estação criar ou mudar).
- `capacidadeDoPasto.js`:
  - a estimada usa o número da situação de hoje;
  - a medida usa o rendimento pelo esperado de cada dia;
  - a capacidade de cada situação;
  - os avisos "sem situação" e "sem número".
- `crescimentoDaFazenda.js`: o crescimento que vale em cada situação, mesclando o cadastro com o medido nos dias daquela situação.
- `planejamentoPastejo.js`: os dias de pastejo dia a dia com o crescimento de cada dia.
- `massaDeForragem.js`: a régua calibrada pela situação do dia de cada amostra.
- `catalogoCapins.js`: os 3 números de cada capim.

### Telas

- **Mapa:** `src/components/mapa/SituacaoDoCapim.jsx` (novo), na legenda dos modos Ocupação e Forragem. O serviço `situacaoCapimService.js` (novo) grava pelas estações.
- **Culturas:** `FormularioCultura.jsx` com "Capim verde", "Capim mais ou menos", "Capim seco" e "Densidade (kg MS/ha por cm)" à vista. Saem os 12 meses e o "Ajustar números". `Culturas.jsx` mostra quantas culturas foram completadas.
- **Estações:**
  - "Situação do capim" com VERDE, MAIS OU MENOS e SECO;
  - o nome sugerido "VERDE 08/12/2026";
  - a coluna "Agora" com "ATUAL" na que vale hoje.
- **Pasto e Detalhes:**
  - `PlanoPastejoLinhas.jsx` com uma linha por situação;
  - o catálogo dos Detalhes com "medida: o capim cresce …" e "sem situação do capim".
- **Cache:** `mapaCacheService.js` carrega as estações para o mapa, e `invalidarCachesMapa.js` as atualiza depois de marcar.

## O que o proprietário vê

1. **Depois do release:** em Culturas, tocar em "Incluir lista de referência" preenche os números das 15 culturas da lista (BRS Integra e Estilosantes ficam vazias). Sem isso, a estimada diz que falta o crescimento no cadastro.
2. **No mapa:** o botão "Capim verde" (a estação "TESTE" já conta como verde desde 04/11). Para começar do zero, dá para apagar a "TESTE" em Estações e marcar de novo no mapa.
3. **PASTO 16** (Marandu, 1 medição): 2,55 UA/ha estimada com o capim verde. Nas linhas do pasto aparecem também o mais ou menos (1,75) e o seco (0,40).
4. **A cada 30 dias** o botão pede para confirmar ("Capim verde · confirme").
5. **Sem internet** não marca: o app avisa para conectar.

## Testes

- Novo: `tests/smoke/situacaoDoCapimD490.test.jsx` (27 casos).
- Removido: `tests/smoke/capacidadePorEpocaD470.test.jsx`.
- Ajustados:
  - `capacidadeEstimadaD475`, `capacidadeSoComMedicaoD487`, `crescimentoCapacidadeD458` e `uaForragem`;
  - `culturas`, `estacoes` e `mapaCache`;
  - `detalhesLoteV12Catalogo` e `fixtures/pastoV12`.
- Servidor:
  - `culturaNativo` e `areaCulturaNativa`;
  - os testes de migration que listam as migrations aprovadas;
  - `premerge-migrate` e `preflight-schema`.

## Limites

- A situação é uma só para a fazenda inteira. Pastos em regiões diferentes da mesma fazenda ficam para quando houver pedido.
- Marcar precisa de internet: a marcação é uma estação gravada no servidor.
- Os números de partida são do Brasil Central com adubação leve. O pasto real aparece com as medições (o rendimento), e a fazenda pode editar os números da cultura.

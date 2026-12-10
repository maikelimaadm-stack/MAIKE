UA E FORRAGEM · branch claude/bold-hypatia-xvovry · D-PROD-454

# UA pela regra da fazenda, régua em kg MS/ha calibrada, crescimento por mês e dias de pastejo (D-PROD-454)

> **D-PROD-465:** a UA voltou a ter uma regra só (1 UA = 450 kg de peso vivo). A escolha da regra da fazenda, a UA por cabeça da categoria e a rota `PUT /empresas/:id/unidade-animal` saíram; as colunas ficaram no banco sem uso. Ver [`MAIKE-CAPACIDADE-PASTO-D465-REPORT.md`](./MAIKE-CAPACIDADE-PASTO-D465-REPORT.md).

## Pedido

O proprietário pediu para analisar como o app de referência calcula a UA, mede a pastagem e calibra essas contas. Depois pediu para trazer tudo para o MAIKE: "ajustar tudo isso igual eles fazem".

Foram quatro etapas:

1. UA por categoria, com o jeito de calcular escolhido pela fazenda.
2. A régua em kg de matéria seca por hectare, calibrada por cultura.
3. O crescimento por mês e a sobra alvo.
4. Os dias de pastejo e a saída prevista.

## O que foi conferido no app de referência (só leitura)

- **UA:** são três jeitos, escolhidos por fazenda.
  - Por peso: 1 UA = 450 kg.
  - Por categoria: cada categoria tem a sua UA por cabeça.
  - Por % do peso vivo: o consumo em MS por dia ÷ 10 kg.
- **Medição:** a régua dá a altura média. A altura vira massa por uma tabela fixa, de clima temperado. Também dá para medir a massa direto, pelo corte.
- **Planejamento:** usa crescimento por mês e sobra alvo. Dias = (massa − sobra) ÷ (consumo − crescimento).

## O que foi feito

### 1. UA pela regra da fazenda

- **Conta da UA:**
  - `src/domain/pastagem/unidadeAnimal.js` faz a conta da UA, com os três modelos e as sugestões por classe da categoria.
  - O servidor tem uma cópia igual em `backend/src/shared/pecuaria/unidadeAnimal.js`. O teste UAF-00 confere que as duas são iguais.
- **Onde a fazenda escolhe:** tela Categorias de Manejo, no cartão "Cálculo da UA" (`RegraUaFazenda.jsx`).
  - A escolha é gravada por `PUT /empresas/:id/unidade-animal`. A rota exige a tela com "editar" e é auditada.
  - Gravar a mesma escolha de novo não grava nem audita.
- **Categorias:**
  - O formulário ganhou "UA por cabeça".
  - A tabela ganhou a coluna "UA/cab". Ela mostra o valor digitado ou a sugestão, com "(sugestão)".
- **Onde a regra vale:**
  - no mapa: cores, ocupação e filtros;
  - nos insights;
  - no resumo do rebanho;
  - no detalhe do lote;
  - na ocupação das áreas calculada no servidor.

  O hook `useRegraUa` lê a regra da empresa e entrega a mesma conta a todos.

### 2. A régua em kg MS/ha

- `src/domain/pastagem/massaDeForragem.js` traz:
  - a densidade sugerida por grupo da espécie;
  - a calibração pelas amostras de corte da fazenda;
  - a conta altura → kg MS/ha.
- **Cadastro de Culturas:**
  - campo "Densidade (kg MS/ha por cm)", com a sugestão no lugar do texto vazio;
  - coluna opcional na tabela.
- **Painel Forragem do pasto:** cada medição pela régua sem amostra mostra "≈ X kg MS/ha".
- **Formulário de medição:** mostra a massa pela régua junto da altura média.

### 3. Crescimento por mês e sobra alvo

- **Crescimento:** o cadastro de Culturas tem os 12 meses, com a sugestão em cada campo. A sugestão é o pico da espécie nas águas × o fator do mês, para o Brasil Central.
- **Sobra alvo:** altura de saída × densidade.

### 4. Dias de pastejo e saída prevista

- `src/domain/pastagem/planejamentoPastejo.js` faz quatro contas:
  - projeta a massa de hoje a partir da última medição pela régua de até 60 dias;
  - calcula a lotação em UA/ha;
  - calcula os dias de pastejo, no máximo 300, ou "300+" quando o pasto cresce mais do que o gado come;
  - calcula a saída prevista.
- O hook `usePlanoDoPasto` junta a área, a cultura, os lotes do pasto, as categorias e as medições. É o mesmo nos dois lugares em que o plano aparece:
  - **Painel Forragem do pasto** (`PlanoPastejoLinhas.jsx`): massa hoje, densidade e de onde veio, sobra alvo, crescimento do mês, lotação, dias e saída prevista. Com o pasto vazio, mostra a forragem disponível. Quando falta um dado, diz qual.
  - **Detalhes do Lote, aba Detalhes:** a seção nova "Pastejo", com massa hoje, dias de pastejo e saída prevista.

### Banco e API

- **Migration EXPAND `20261210100000_ua_forragem`**, a 96ª. Traz 16 colunas anuláveis, sem DEFAULT:

  | Tabela | Colunas |
  |---|---|
  | `Empresa` | `ua_modelo`, `ua_percentual_pv` |
  | `CADCATEGORIA` | `ua_cabeca` |
  | `CADCULTURAS` | `kg_ms_por_cm`, `crescimento_jan` … `crescimento_dez` |

  As faixas válidas são conferidas na API.
- Pinada em `MIGRATIONS_APROVADAS`, com as colunas exigidas pelo preflight. Os testes do caminho de migrations foram ajustados para 96.
- Roteiro: [`MAIKE-UA-FORRAGEM-RUNBOOK-RELEASE.md`](./MAIKE-UA-FORRAGEM-RUNBOOK-RELEASE.md). **Aplicada em produção em 2026-12-07 às 18:42 UTC**, com o GO do proprietário, antes do merge. Produção passou de 95 para 96 migrations.

### Correções achadas no caminho

- **Detecção de espécie:** o texto "Bovinos" contém "ovin". A regra que tirava a sugestão de ovinos também a tirava de bovinos. Agora ela compara a palavra inteira, e há teste para isso.
- **Resumo do rebanho:** a aba Pastos usava a regra da UA sem recebê-la, o que daria erro ao abrir. Agora a regra vem por parâmetro.

## O que NÃO foi feito, e por quê

- **A tabela fixa de clima temperado do app de referência.** Aqui a altura vira massa pela densidade da cultura, ajustada pelas amostras de corte da fazenda. Assim a conta serve para pasto tropical.
- **Projeção de ganho de peso dentro da UA.** A UA usa o peso médio gravado no lote.
- **Planejamento de rodízio entre vários pastos.** O plano é por pasto, com o gado que está nele. Juntar vários pastos é outra missão.

## Paridade (R14)

As contas, as telas e o formulário são os mesmos no app, no site no computador e no site no celular. Nada pergunta pela plataforma, e `config/paridade-app-site.json` não muda.

## Testes

- `tests/smoke/uaForragem.test.jsx`: 21 testes.
  - **UA-1..5:** os três modelos, as sugestões por classe e a palavra "Bovinos".
  - **FOR-1..4:** a densidade, a calibração e o crescimento.
  - **PLAN-1..5:** a projeção, os dias, a saída prevista, o "300+" e o modelo por categoria.
  - **TELA-1..7:** o cartão da regra, a coluna "UA/cab", o cadastro de Culturas, o painel do pasto e o Detalhes do Lote.
- `backend/tests/uaForragem.test.mjs`: 8 testes.
  - **UAF-00:** as duas cópias são iguais.
  - **UAF-01..03:** a rota da regra, com auditoria, as respostas 400, a permissão e o isolamento entre clientes.
  - **UAF-10:** a UA por cabeça da categoria.
  - **UAF-20/21:** a densidade e o crescimento da cultura.
  - **UAF-30:** a ocupação das áreas pelos três modelos.
- Testes ajustados porque ganharam campos ou colunas:
  - smoke: categorias, curva de ganho, culturas, fronteira da empresa e histórico de áreas do lote;
  - backend: área com cultura, categorias e culturas;
  - as contas das migrations, para 96: `test:gates` foi de 1185 para 1188, com os novos B61a, B61b e B61c, e os testes de migration do servidor também foram ajustados. Há dois ajustes além da contagem:
    - o teste da D-PROD-195 roda num banco parado numa migration antiga, mas lê as categorias com o Prisma do schema de hoje, que já tem `ua_cabeca`. Agora a consulta pede só as colunas que o teste confere, e nenhuma conferência saiu;
    - o ensaio da simplificação do Patrimônio deixa de comparar as 3 colunas novas em tabelas que já existiam (`Empresa` e `CADCATEGORIA`), como já fazia com as da Atividades-A.

# ETAPA 2 — Entrada de animais · branch claude/rebanho-etapa2-entrada-animais · PR #PR_NUMERO

Decisão: **D-PROD-396**. Plano: [`REBANHO-PASTO-CATEGORIA-ORIGEM-PLANO.md`](./REBANHO-PASTO-CATEGORIA-ORIGEM-PLANO.md). Runbook da migration: [`REBANHO-ENTRADA-ANIMAIS-RUNBOOK-RELEASE.md`](./REBANHO-ENTRADA-ANIMAIS-RUNBOOK-RELEASE.md).

## O que mudou

| Onde | O quê |
|---|---|
| `backend/prisma/migrations/20261201100000_entrada_animais_linhas` | EXPAND: tabela `CADANIMAISLINHA` (uma linha por categoria; `cliente_id` obrigatório, índices começando por `cliente_id`, RLS) e 8 colunas anuláveis no `Lote` (pesos na origem e na chegada, forma e valor do preço, comissão, outras despesas, divisor da @, conta a pagar) |
| `backend/src/modules/lotes/compraDaEntrada.js` + `src/domain/rebanho/compraDaEntrada.js` | contas da compra (quebra, arrobas, preço, despesas, custos por cab/@/kg sem e com despesas) e rótulo automático; o mesmo código no servidor e no app, conferido por teste de paridade |
| `backend/src/modules/lotes/loteService.js`, `loteRoutes.js`, `loteRepository.js` | POST com `linhas` (1 a 30), sem `nome` (vira o rótulo), compra conferida e calculada; PATCH recalcula a compra; trava da conta a pagar |
| `backend/src/modules/rebanhoLedger/rebanhoLedgerService.js` | uma entrada com várias linhas = um evento ENTRADA e uma posição por linha, todas com a origem = a entrada |
| `backend/src/modules/lotes/contaAPagarDaEntrada.js`, `financeiro/operacaoFinanceiraService.js` | pagamento opcional → conta a pagar criada e confirmada pelos serviços da Central, na mesma transação |
| `backend/src/modules/lotes/loteCorrecaoEntradaService.js`, `loteExclusaoService.js` | a correção leva a compra junto; entrada com várias categorias não passa pela correção; entrada com conta a pagar não é excluída |
| `src/components/lotes/FormularioLote.jsx`, `LinhasDaEntrada.jsx`, `ContasDaCompra.jsx` | tela: linhas por categoria, compra na ordem do pedido, contas ao vivo, aviso de GTA vazio, atalho QUARENTENA, rótulo só de leitura |
| `src/pages/CadastroLotes.jsx`, `TabelaLotes.jsx`, `campoEngine.js`, `menuConfig.js`, `Layout.jsx` | "Entrada de animais" no menu e na tela, coluna "Entrada" com o rótulo (rota igual) |
| `src/components/mapa/detalhes-lote/VistaResumo.jsx`, `src/domain/rebanho/somaPorCategoria.js` | posições do mesmo grupo vindas de entradas diferentes aparecem somadas na lista do pasto (o mapa e o editor não mudaram) |

## Conferência da GARANTIA

- **Nenhuma entrada existente é reescrita.** A migration só cria tabela e colunas anuláveis; não há backfill nesta etapa.
- **Entrada antiga sem linhas** é lida como uma linha feita das próprias colunas (`linhasDaEntrada`). Cabeças, pesos, datas, histórico e cancelados ficam como estão.
- **O formato antigo da criação** (uma categoria, sem `linhas`) continua igual (teste EA-4).
- **Várias categorias só com o ledger ativo.** Sem ele, 409, para não criar um saldo que o motor antigo não sabe somar.
- O rename para `CADANIMAIS`, a saída do `nome` e a conferência por pasto, categoria, origem, empresa e dia são da etapa 3 (migração por empresa, simulada antes).

## Como o peão usa

1. Abre **Entrada de animais** → **Novo**.
2. Escolhe o tipo (Compra, Saldo inicial, Transferência, Ajuste, Inventário, Outros), o pasto e a data.
3. Preenche uma linha por categoria (categoria de manejo, cabeças, peso). Usa **+ Incluir categoria** para mais.
4. Na compra, preenche o fornecedor, as notas e o preço numa forma só; as contas aparecem na hora.
5. Se quiser, marca **Quarentena na chegada**.
6. Salva. Não digita nome de lote: o rótulo sai sozinho.

## Sem internet

Fica para depois da etapa 5, como o proprietário decidiu. Nesta etapa a entrada é online, como já era.

## Testes novos e resultado do verify:all

- **Backend:**
  - `entradaAnimaisLinhas.test.mjs`: 8 testes (EA-1 a EA-7);
  - `entradaAnimaisCompraFinanceiro.test.mjs`: 11 testes (CF-1 a CF-7).
  - Suítes relacionadas sem falha: correção de entrada, lote nativo, exclusão, integridade, Central de Lançamentos.
- **App:**
  - `compraDaEntradaParidade.test.js`: 14 testes;
  - `entradaAnimaisEtapa2.test.jsx`: 13 testes;
  - 8 testes de tela já existentes foram adaptados ao contrato novo, sem nenhum apagado.
- **`npm run verify:all`:** rodado uma vez.
  - 35 de 37 etapas passaram, inclusive o smoke (394 arquivos, 4536 testes), o build, os gates e o typecheck.
  - **`test:gates` e `test:backend` falharam** só nos testes que fixam a contagem e a posição das migrations e das tabelas (premerge-migrate, SQL Editor e ensaios de migration). A migration nova mudou essas contas.
  - Depois de atualizar as expectativas, sem afrouxar nenhuma conferência:
    - `test:gates` inteiro passou de novo: 1108 testes, 0 falhas;
    - os 15 arquivos do backend que tocam as migrations passaram, entre eles os 5 que falharam.
  - O `verify:all` inteiro não foi rodado de novo; o CI da PR roda tudo.

## Pendências

- **GO do proprietário** para aplicar a migration em produção antes do merge (runbook).
- **Etapa 3:**
  - motor pasto × categoria;
  - origem na partida;
  - migração por empresa com conferência por dia;
  - CONTRACT do rename `CADANIMAIS`, da saída do `nome` e das linhas das entradas antigas.
- **Moedas sem centavos (PYG, JPY):** a Central recusa custo com centavos; a entrada não arredonda por conta própria.
- **Tabela da aba Lotes (`VistaLista`):** continua uma linha por posição até a etapa 3 juntar as posições no banco.

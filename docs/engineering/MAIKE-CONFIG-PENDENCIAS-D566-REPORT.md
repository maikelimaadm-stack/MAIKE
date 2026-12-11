# MAIKE-CONFIG-PENDENCIAS — relatório (D-PROD-566)

**Missão:** configurações pendentes · **Branch:** `claude/config-proximas` · **Data:** 2026-12-11 · **Migration:** nenhuma · **Build novo do app:** não

## 1. O que entrou

| Frente | O que muda |
|---|---|
| Depósito do produto | Ajuste de estoque, filtro Depósito dos Movimentos, Lançar etapa do Planejamento e lançamento do cocho listam só os depósitos com registro do produto (mesmo saldo zero). Unidade em lista no Lançar etapa e nos produtos previstos. |
| Financeiro (UE-2) | Produto em qualquer unidade de estoque do cadastro (UN, SC, LT…) e nas conversões com uso de compra ou venda. KG, SACO e L iguais. |
| Bugs | Campo Lote: aviso pelo tipo de erro e "Tentar de novo". Empresa guardada que sumiu da lista do servidor. Situação do capim só com permissão de Estações. |
| Sincronização PR2 | Quarentena respeitada; passadas pedidas por fora entram na vez; trava entre abas não perde a passada; recibo da leitura de cocho excluída marcado como excluído; dia civil nos alertas e no histórico. |
| Sincronização PR3 | PATCH de SuplementacaoLote, Fornecedor, AplicacaoMedicamento, EventoSanitario e ManejoTecnicoRebanho com `versao_esperada` (409 `REGISTRO_VERSAO_CONFLITO`). |

## 2. Arquivos principais

- Servidor: `backend/src/modules/financeiro/operacaoFinanceiraPlano.js`, `operacaoFinanceiraService.js`, módulos de processo de área (previstos), opções do estoque, `leiturasCocho/leituraCochoService.js`, `shared/jsonDocument/versaoDoDocumento.js` e os 5 serviços de documento JSON.
- Cliente: `src/lib/depositosDoProduto.js`, `CamposAjusteEstoque.jsx`, `MovimentosEstoque.jsx`, `processos-area/DialogosEtapa.jsx`, `ProdutosPrevistos.jsx`, `unidadesDoProcesso.js`, `FormularioLancamentoSuplementacao.jsx`, `financeiroGestao/lancamentoModelo.js`, `SecoesLancamento.jsx`, `CampoLotes.jsx`, `Layout.jsx`, `SituacaoDoCapim.jsx`, `MapaGeral.jsx`, `offline/offlineEntityRuntime.js`, `offline/sincronizacao/vezDaSincronia.js`.

## 3. Testes

| O quê | Resultado |
|---|---|
| Novos: `financeiroUnidadeCadastroUE2` (backend 13, smoke 8), `depositosDoProdutoOutrasTelas` (15), `produtoPrevistoUnidade` (6), `filaRetidaVezEDiaCivil` (8), `versaoDocumentoJsonPuro` (13), `estacaoGravacaoPermissaoPuro` (2) | passam |
| vitest dos arquivos ligados (estoque, processos, lançar atividade, cocho, Layout, mapa, financeiro) | passam; 3 testes de escala estouram o tempo só com a suíte cheia e passam sozinhos |
| `npm run test:gates`, `typecheck:backend`, `typecheck`, eslint nos arquivos mudados | passam |
| Testes de backend com Postgres | rodam no CI (sem `DATABASE_URL` local) |

## 4. Fica para depois

- O app mandar `versao_esperada` nos PATCHes dos documentos JSON (o fechamento do lote precisa da versão nova depois do passo 1) e o id do aparelho nessas 5 entidades.
- SuplementacaoEvento, BebedouroAlerta, BebedouroHistorico e BebedouroSanidade ainda sem conferência de versão.
- A tela Estações mostra criar, editar e excluir para todos (o servidor recusa).
- O texto "SACO/ha" do previsto legado em `EtapasDoProcesso.jsx`.
- O plano do SQLite em 10 PRs (fora desta missão).

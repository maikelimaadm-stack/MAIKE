# FATIA PLANEJAMENTO-PRODUTOS · branch `claude/atividades-planejamento-produtos` · PR #584

**Decisão:** D-PROD-489 (corrige a D-PROD-472 neste ponto) · **Data:** 2026-12-08

## O que o proprietário decidiu

"Produtos previstos seria lá em planejamento. Modelo de processo seria apenas a atividade."

- **Modelo de processo** = cadastro. Só as atividades em ordem (etapas) e os dias entre elas.
- **Planejamento** = o modelo aplicado num pasto, com data. Aqui entram os produtos previstos de cada etapa, o lançamento, o custo e a carência.

## O que mudou no Modelo de processo

O modelo guarda e devolve só nome, vale para, descrição, ativo e as etapas (tipo de atividade · dias depois da anterior · observação).

- **`backend/src/modules/modelosProcesso/modeloProcessoRepository.js`**
  - Saiu `produtos` de `SELECAO_ETAPA`.
  - Saíram `buscarProdutosDasEtapas` e `semProdutos`.
  - `substituirEtapas` grava só as etapas.
- **`backend/src/modules/modelosProcesso/modeloProcessoService.js`**
  - Saíram `PRODUTOS_POR_ETAPA_MAX`, `PADRAO_DOSE` e `produtosDaEtapa`.
  - `comoModeloProcessoPublico` não devolve `produtos`; `pede_produto` continua em cada etapa.
  - `etapasParaGravar` não monta produtos.
- **`backend/src/modules/modelosProcesso/modeloProcessoRoutes.js`**
  - A etapa ainda aceita `produtos` (lista de até 50 itens), mas o servidor **ignora** e não grava nada.
  - Escolhi ignorar em vez de recusar porque o app instalado com versão antiga manda `produtos: []`; recusar quebraria o salvamento do modelo.
  - Objeto ou mais de 50 itens dá 400.
- **`backend/src/shared/errors/AppError.js` e `errorCodes.js`**: saíram as recusas de produto do modelo (`produto_nao_pedido`, `produtos_demais`, `produto_inexistente`, `produto_inativo`, `produto_repetido`, `dose_invalida`).
- **`backend/src/modules/produtos/produtoService.js`**
  - A exclusão de produto não olha mais o modelo.
  - Continua bloqueada para o produto previsto num planejamento. A frase passou a ser "produto previsto em planejamento".
- **Tela**
  - `src/components/modelos-processo/FormularioModeloProcesso.jsx`: saiu a seção "Produtos previstos" e a validação de dose.
  - `src/pages/ModelosProcesso.jsx`: não busca mais os produtos da fazenda.
  - `src/apis/tarefas/modeloProcessoNativePort.js`: `etapaDeEnvio` não manda mais `produtos`.
- **`ModeloProcessoEtapaProduto`**
  - Não foi apagada e não tem migration. Fica parada: nenhuma leitura e nenhuma escrita.
  - Ao regravar as etapas de um modelo, linhas antigas saem junto pela chave da etapa (cascade), como já era.
  - **Em produção: 0 linhas** (consulta de 2026-12-08: `ModeloProcessoEtapaProduto` 0; `ProcessoAreaEtapaProduto` 0; `ProcessoArea` 0). Apagar a tabela é outra PR, só com o GO do proprietário.

## O que mudou no Planejamento

- **`backend/src/modules/processosArea/processoAreaService.js`**
  - `criar` não copia nada do modelo. Saíram `produtosDaCopia` e o aviso `produto_nao_copiado`.
  - Grava os produtos que vêm no corpo: uma cópia por área, na mesma transação. Se uma área falhar, nenhuma é criada.
  - Novas: `conferirProdutosPrevistos` (as regras), `produtosPrevistosDoCorpo` e `trocarProdutosPrevistos`.
- **`backend/src/modules/processosArea/processoAreaRepository.js`**
  - Saiu `buscarProdutosPorNome`.
  - `buscarModeloParaAplicar` não lê produto do modelo; lê `tipoAtividade.pede_produto`.
  - Nova: `trocarProdutosPrevistosDaEtapa`.
- **`backend/src/modules/processosArea/processoAreaRoutes.js`**
  - `CRIAR_SCHEMA` aceita `produtos: [{ etapa, produto_id, dose_por_ha }]`. `etapa` é a ordem no modelo e `dose_por_ha` é texto decimal.
  - **Rota nova:** `PUT /processos-area/:id/etapas/:etapaId/produtos` com `{ produtos: [{ produto_id, dose_por_ha }] }`.
    - Troca a lista inteira da etapa; lista vazia tira todos.
    - Usa a mesma guarda de editar (`guarda.editar`).
    - Trava o planejamento e grava auditoria.
    - Devolve o planejamento atualizado.
    - Os lançamentos feitos não mudam.
- **Regras (no criar e na troca)**, recusadas com a frase "etapa N: …":
  - o tipo da etapa pede produto;
  - o produto é deste cliente, da fazenda das áreas e ativo;
  - não pode repetir produto na etapa;
  - a dose é maior que zero, com até 4 casas;
  - até 20 produtos por etapa.
- **Quando pode trocar:** só com o planejamento ABERTO e a etapa nem FEITA nem PULADA. Nos outros casos, 422.
- **Planejamento antigo:** continua com os produtos que tem, sem recálculo. Na troca, um produto que já estava previsto e hoje está inativo é aceito.
- **Tela**
  - `src/components/processos-area/ProdutosPrevistos.jsx` (novo): `EditorProdutosPrevistos` e `DialogoProdutosPrevistos`.
  - `FormularioProcessoArea.jsx`: no "Novo planejamento", cada etapa que pede produto ganha "Produtos previstos" e "Adicionar produto". Começa vazio, e trocar o modelo limpa a lista.
  - `EtapasDoProcesso.jsx`: mostra os previstos de cada etapa (ex.: "UREIA 2 KG/ha · total 120 KG") e o botão "Produtos previstos", que só aparece quando pode trocar.
  - `src/pages/ProcessosArea.jsx`: liga a janela à rota nova.
  - Cliente da API: `processoAreaNativePort.js` (`corpoDeCriacao` com `produtos` e `trocarProdutosPrevistos`), `tarefasApi.js`, `index.js` e `tarefaCadastroService.js` (`trocarProdutosPrevistos`).
- **Total previsto (só leitura)**
  - uma área: dose × área trabalhada;
  - várias áreas no "Novo": dose × soma dos ha das áreas, com o aviso de que os produtos valem para cada área;
  - no planejamento salvo: dose × área trabalhada dele.
- **Lançamento (E1):** não mudou. Sugere `produtos_previstos` da etapa do planejamento e dá baixa pelo gasto real.

## Textos trocados (antes → depois)

| Onde | Antes | Depois |
|---|---|---|
| Menu Manejo (`src/lib/menuConfig.js`) | Processos | **Planejamento** |
| Título da tela | Processos | Planejamento |
| Busca | Buscar processos… | Buscar planejamentos… |
| Formulário | Novo Processo / Editar Processo / Processo | Novo Planejamento / Editar Planejamento / Planejamento |
| Título da aba | Novo processo | Novo planejamento |
| Avisos | Processo criado / N processos criados / Processo atualizado / Processo cancelado / Processo excluído | Planejamento criado / N planejamentos criados / Planejamento atualizado / Planejamento cancelado / Planejamento excluído |
| Erros da tela | Não foi possível salvar / cancelar / carregar o processo(s) | … o planejamento / os planejamentos |
| Editar | Só o processo aberto pode ser editado. | Só o planejamento aberto pode ser editado. |
| Menu "Mais" e janela | Cancelar processo; "O processo cancelado não volta…; a área fica livre para outro processo" | Cancelar planejamento; "O planejamento cancelado não volta…; a área fica livre para outro planejamento" |
| Excluir | Deseja realmente excluir este processo? / N processos selecionados; N processos têm lançamento… | … este planejamento? / N planejamentos selecionados; N planejamentos têm lançamento… |
| Lista vazia | Nenhum processo encontrado | Nenhum planejamento encontrado |
| Sem fazenda | …para ver e criar processos. | …para ver e criar planejamentos. |
| Formulário (áreas) | …sem processo aberto. | …sem planejamento aberto. |
| Etapas | Etapas do processo; Este processo não tem etapas. | Etapas do planejamento; Este planejamento não tem etapas. |
| Custo por pasto | coluna "Processos"; "Soma de todos os processos…"; "Nenhum processo com custo." | "Planejamentos"; "Soma de todos os planejamentos…"; "Nenhum planejamento com custo." |
| Exportação | processos.csv | planejamentos.csv |
| Erros do servidor (`AppError.js`) | processo não encontrado; processo cancelado…; processo concluído…; início do processo; já tem processo aberto; esta área tem processo…; este processo já tem apontamento…; etapa não encontrada neste processo | os mesmos com "planejamento" |
| Erros na tela (`src/apis/_core/ApiError.js`) | Este processo não foi encontrado; O processo foi recusado; já tem processo aberto; Esta área tem processo; Este processo tem lançamento | os mesmos com "planejamento" |
| Estoque (origem da saída) | Processo; Estorno do processo (apontamento); "Processo: modelo · atividade · área"; "Edição/Exclusão do apontamento do processo" | Planejamento; Estorno do planejamento (apontamento); "Planejamento: …"; "… do planejamento" |
| Cadastro de produto | produto previsto em processo | produto previsto em planejamento |

**Não mudou:** "Modelos de Processo" e as frases do modelo de processo. Nenhuma tabela, coluna, rota, id de menu (`pec-processos`), id de permissão, arquivo ou função mudou de nome. Rota nova: uma (`PUT …/etapas/:etapaId/produtos`). **Sem migration.**

Textos do estoque já gravados em movimentos antigos ("Processo: …") ficam como estão. Só os novos saem com "Planejamento".

## Testes

- **Novos**
  - `backend/tests/modeloSemProdutos.test.mjs`, 3/3:
    - o modelo salvo com `produtos` dá 2xx e não grava nada;
    - um modelo antigo com produto abre e salva normal, sem mostrar o produto;
    - isolamento por cliente.
  - `backend/tests/planejamentoProdutos.test.mjs`, 9/9:
    - 3 áreas com 2 produtos ficam com 2 em cada; se uma área falha, nada é criado;
    - recusas: etapa que não pede produto, produto repetido, dose zero, produto de outra fazenda;
    - troca: permitida com a etapa pendente ou em andamento; recusada com a etapa FEITA ou PULADA e com o planejamento CONCLUÍDO ou CANCELADO;
    - planejamento antigo mantém os produtos, e nada é copiado do modelo;
    - o lançamento usa o previsto;
    - isolamento por cliente.
  - `tests/smoke/planejamentoProdutos.test.jsx`, 5/5.
- **Alterados**
  - `atividadesProdutoEstoque.test.mjs` (7/7): o produto vem do criar, não do modelo.
  - `permissoesR2Rotas.test.mjs` (11/11): a rota nova está na lista de 403.
  - `tests/smoke/modelosProcesso.test.jsx`: sem produtos.
  - `tests/smoke/processosArea.test.jsx`: textos novos.
  - `tests/smoke/scope.test.jsx`: o menu Manejo mostra "Planejamento" e o de cadastros continua com "Modelos de Processo".
  - `processoAreaCadastro.test.mjs` (13/13) e `apontamentoAtividade.test.mjs` (15/15): frases novas.
- **Também passaram:** `atividadesCusto` 5/5, `atividadesMaquinaMaoDeObra` 5/5, `modeloProcessoCadastro` 14/14.
- **Smoke inteiro:** 500 arquivos, 5776 testes, todos passando.

## verify:all e CI

`npm run verify:all` local, com o backend ligado ao Postgres local, no commit 45cf9fe (2026-12-08): **41 etapas, 40 PASS e 1 FAIL**.

| Etapa | Resultado |
|---|---|
| test:gates (1.203 testes) e os 30 gates (product-scope, import-integrity, no-secrets, sem-referencias-externas, paridade-app-site, base44, tenancy, indices, deploy-migrations e os demais) | PASS |
| prisma:generate, types, typecheck:backend, lint (0 erros, 10 avisos antigos) | PASS |
| test:smoke (500 arquivos, 5.776 testes) | PASS |
| build, build:admin, admin-isolation:bundles | PASS |
| test:backend (225 arquivos, 2.673 testes) | **FAIL: 2.666 passam, 1 falha, 6 todo** |

A única falha é `RX1` em `backend/tests/estoqueP0ReconciliacaoR2.test.mjs:230` ("chamada 4: 1361 linhas de AuditLog lidas (orçamento 250)"). É um teste da reconciliação de estoque, que esta PR não toca, e ele falha do mesmo jeito na `main` neste ambiente local. No CI ele passa (PRs #577 e anteriores, com os 4 lotes do backend verdes). Todos os testes desta PR passam: `modeloSemProdutos` 3/3, `planejamentoProdutos` 9/9, `processoAreaCadastro` 13/13, `apontamentoAtividade` 15/15, `atividadesProdutoEstoque` 7/7, `atividadesCusto` 5/5, `atividadesMaquinaMaoDeObra` 5/5, `modeloProcessoCadastro` 14/14, `permissoesR2Rotas` 11/11.

CI da PR #584 no commit f5a703d (já com a `main` depois da F1, #577, e da D-PROD-487, #582): **verde**. `verify:all` success; `verify:full` estatico, smoke 1/2 e 2/2, backend 1/4 a 4/4 todos success (no CI, o `RX1` passa); `classify` e prévia success; `verify:docs-fast` skipped. Sem conflito com a `main`.

## Para o proprietário testar à mão

1. **Cadastros → Modelos de Processo:** abrir um modelo. Só aparecem as etapas (atividade, dias, observação), sem produto nem dose. Salvar.
2. **Manejo:** o menu mostra **Planejamento**. Abrir: o título é "Planejamento" e o botão é "Novo planejamento".
3. **Novo planejamento:** escolher o modelo e duas áreas. Na etapa que pede produto (ex.: adubação), clicar em "Adicionar produto", escolher o produto e digitar a dose por ha. Conferir o total previsto. Salvar: as duas áreas ficam com o produto.
4. Abrir um dos planejamentos. Na etapa, clicar em "Produtos previstos", trocar a dose ou remover e salvar.
5. Lançar essa etapa: o produto previsto vem sugerido. Depois de lançada e marcada como feita, o botão "Produtos previstos" some e a lista fica só para leitura.

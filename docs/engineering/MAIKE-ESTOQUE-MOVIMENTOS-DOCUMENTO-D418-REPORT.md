# MAIKE-ESTOQUE-MOVIMENTOS — lista por documento com a linha que abre os produtos (D-PROD-418)

**Data:** 2026-12-02 · **Decisão:** D-PROD-418 · **Migration:** nenhuma

## Pedido

O proprietário quer os movimentos como no sistema de referência de estoque: um documento com vários produtos, não uma linha por produto, editando o documento inteiro. Escolheu a linha que expande.

## O que mudou

- **Servidor** (`estoqueConsultaService.js`, `estoqueConsultaRoutes.js`): `GET /estoque/documentos`. A chave do documento é o id da entrada, da saída ou do ajuste (`lancamento_origem_id`), a perna de saída na transferência, ou o próprio movimento nos demais.
- **Grade Base1** (`Base1Grid.jsx`, `CadastroBase1Grade.jsx`): opt-in `renderDetalheDaLinha`.
- **Tela** (`TabelaDocumentosEstoque.jsx`, `MovimentosEstoque.jsx`, `estoque-documentos.css`): a lista por documento (padrão), a seta, a subtabela e o filtro "Ver".
- **API e service**: `listDocumentosEstoque` e `listarDocumentosEstoque`.

## Limites

- Os cartões (celular) mostram o documento sem a subtabela; os produtos aparecem ao abrir o documento.
- Com a lista por documento, a grade não virtualiza (as páginas são de até 100 documentos).

## Testes

- Backend: `estoqueConsulta.test.mjs`, 28/28, com três testes novos.
- Telas: smoke de Estoque e da grade Base1, 13 arquivos, 206/206, com três testes novos; os testes antigos de Movimentos ficam fixos na visão por produto.
- Conferência visual no computador e no celular com servidor falso.

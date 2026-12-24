# Desfazer uma planilha importada (D-PROD-859)

Fatia: MAK Studio, importar planilha · branch `claude/desfazer-importacao`

## Para quem usa

Na importação concluída, ou cancelada no meio, há o botão **Desfazer**. Ele diz quantos registros saem e o que acontece com eles, e só começa depois do sim. No fim, a tela conta quantos saíram e lista os que ficaram, com o motivo de cada um.

| Cadastro | O que acontece |
| --- | --- |
| Produtos, depósitos, máquinas | Saem e ficam 30 dias na Lixeira |
| Estoque inicial | A entrada é excluída e a quantidade sai do estoque |
| Módulo criado no Studio | O registro é excluído no módulo |
| Parceiros, setores | Ficam inativos, porque a tela deles não exclui |

Fica no cadastro o que já foi usado em outro lugar e o que alguém mudou depois. Quem já existia e a planilha só mudou não é tocado.

## Por dentro

- `backend/src/plataforma/importador/desfazer.js`: anda pelas linhas gravadas que a planilha criou, em pedaços, com as mesmas regras de tempo e de cota da gravação.
- `backend/src/plataforma/porta/destinos/desfazer.js`: como cada cadastro desfaz, pela rota da própria tela e com a sessão de quem pediu.
- Cada linha guarda `DESFEITA` ou `FICOU` nos avisos. Nenhuma migração.
- `src/components/makImportador/LinhasDaImportacao.jsx`: a lista de linhas, agora também no resultado.

## Conferência

- Contra PostgreSQL real: `plataformaImportadorDesfazer.test.mjs` (produtos, estoque, depósitos, máquinas, parceiros, setores, pedaços, permissão) e um caso de módulo criado em `plataformaImportadorStudio.test.mjs`.
- Na tela: quatro casos em `makImportadorTelaD739.test.jsx` (parte que fica, queda no meio, cancelada, sem permissão).
- Fotos: `mak-importar-desfazer` e `mak-importar-desfeita`.

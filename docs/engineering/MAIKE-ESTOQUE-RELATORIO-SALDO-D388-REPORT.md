# MAIKE — Estoque: relatório impresso pelo Saldo, com categoria principal e subcategoria (D-PROD-388)

**Data:** 2026-11-30 · **Decisão:** [D-PROD-388](./DECISIONS.md) · **Branch:** `claude/estoque-relatorio-saldo` · **Migration:** nenhuma

## 1. Pedido

Depois de escolher o modelo "Relatório C" nas prévias, o proprietário pediu:

- incluir esse relatório no sistema;
- não ter aba de relatório: imprimir pelo "Imprimir" de Mais opções do Saldo, de acordo com os filtros da tabela;
- confirmar as impressões;
- o cartão do Saldo com as informações do "Cartão 3".

## 2. O que mudou

| Onde | Mudança |
|---|---|
| `estoqueConsultaService.js` / `estoqueConsultaRoutes.js` | o relatório aceita os filtros do Saldo (`local_estoque_id`, `q`, `somente_com_saldo`), agrupa pela categoria principal (o pai do cadastro de Categorias) e devolve a subcategoria e os filtros usados |
| `ImpressaoEstoqueAtual.jsx`, `estoque-relatorio.css` | a folha aprovada (seções por categoria principal, Subcategoria na frente do produto, "Resumo por categoria", total), montada no `body` só durante a impressão; no papel só ela aparece |
| `SaldoEstoque.jsx` | o "Imprimir" busca o relatório com os filtros da tabela e abre a impressão |
| `TabelaSaldoEstoque.jsx` | cartão com quantidade (em verde), custo médio, valor e depósito |
| `AbasEstoque.jsx`, `EstoqueTela.jsx`, `RelatorioEstoque.jsx` | sai a aba Relatório (o componente foi removido) |

## 3. Testes

- **Backend** (PostgreSQL local), `estoqueRelatorioAtual.test.mjs`, 5/5: categoria principal e subcategoria, os três filtros, produto sem saldo sem custo médio, isolamento e permissão.
- **Tela**, `estoqueRelatorio.test.jsx`, 7/7: o Imprimir busca, monta a folha e abre a impressão; a folha; os filtros na consulta e no cabeçalho; erro; vazio; os campos do cartão; as regras.
- **Impressão conferida de verdade:** a tela foi aberta no Vite com servidor falso; o "Imprimir" chamou a impressão uma vez, a folha não aparece na tela, e o PDF em A4 sai só com a folha.

## 4. Limites

- O cartão continua um por produto em cada depósito (a lista do Saldo é assim); ele não junta os depósitos num cartão só, como no desenho do "Cartão 3".
- A posição é a do momento da impressão.

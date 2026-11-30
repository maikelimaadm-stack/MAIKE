# MAIKE — Estoque: relatório "Estoque atual" por categoria (D-PROD-386)

**Data:** 2026-11-30 · **Decisão:** [D-PROD-386](./DECISIONS.md) · **Branch:** `claude/estoque-relatorio-atual` · **Migration:** nenhuma

## 1. Pedido

O proprietário pediu um relatório de estoque, "apenas de estoque atual". Pediu também que o cabeçalho seguisse o do
repositório MAKGESTÃO, com o nome da empresa, o logo e a organização, e que o modelo se inspirasse nos relatórios do
app de referência.

O modelo foi fechado em três rodadas de prévia. Depois da última, ele respondeu "perfeito [...] pode construir no
sistema".

## 2. O que foi analisado

| Fonte | O que entrou |
|---|---|
| MAIKE: `FichaProduto.jsx` e o visual Base1 | o cabeçalho impresso (logo, nome, endereço), a fonte e os tokens de cor |
| MAKGESTÃO: `RelatorioBase.jsx`, `RelatoriosEstoque.jsx` | o logo à esquerda com o nome e o local, o título com o resumo e o rodapé "Impresso em"; colunas de saldo com custo médio e valor |
| Dois apps de gestão rural (páginas públicas) | o relatório de saldos com PDF e Excel e o agrupamento por categoria com subtotal e custo médio; os outros (mínimo, contagem cega, lotes) ficaram como modelos para depois |

## 3. O que mudou

| Onde | Mudança |
|---|---|
| `estoqueConsultaService.js` / `estoqueConsultaRoutes.js` | `GET /estoque/relatorio/estoque-atual`: produtos com saldo (somando os depósitos) por categoria, com subtotal, total e o cabeçalho da empresa; guarda `sup-estoque` visualizar; querystring fechada; teto de 5.000 produtos |
| `apis/estoque-consulta`, `services/estoqueConsultaService.js` | `getRelatorioEstoqueAtual` e `obterRelatorioEstoqueAtual` |
| `AbasEstoque.jsx`, `EstoqueTela.jsx` | a aba **Relatório** |
| `RelatorioEstoque.jsx`, `styles/estoque-relatorio.css` | a folha aprovada e os botões Imprimir, Salvar PDF e Excel; impressão em A4 só com a folha |
| `lib/estoqueRelatorioRegras.js` | números no padrão brasileiro, o cabeçalho da empresa e as linhas da planilha |

## 4. Testes

- **Backend.** `estoqueRelatorioAtual.test.mjs`, 4/4, em PostgreSQL local. Cobre:
  - o agrupamento e a ordem;
  - a soma dos depósitos;
  - o estornado e o saldo zero, que ficam fora;
  - o SACO como KG e o LT mantido;
  - os subtotais, o total e o cabeçalho;
  - a fazenda vazia;
  - o isolamento: 404, 400, 401 e 403.
- **Tela.** `estoqueRelatorio.test.jsx`, 9/9, e `estoqueTela.test.jsx`, que agora espera as três abas. Cobre:
  - a chamada;
  - a folha;
  - o desenho aprovado, sem filtros, números do topo, gráfico ou situação;
  - Imprimir e PDF;
  - a planilha;
  - vazio e erro;
  - a largura de 390 px.
- **Visual.** A tela foi aberta no Vite com o servidor falso, em 1280 e 390 px, e o PDF de impressão foi gerado em A4.
  Saiu só a folha, sem rolagem lateral. No celular, os títulos das colunas de valor quebram em duas linhas.

## 5. Limites

- A posição é a do momento da emissão. Não há relatório "em uma data passada".
- O "Salvar PDF" usa a impressão do navegador. No app instalado, depende de o aparelho oferecer a impressão.
- O Excel sai em CSV com ponto e vírgula, e não em `.xlsx`, para não trazer biblioteca nova.

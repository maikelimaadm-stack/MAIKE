# MAIKE-VISUAL-ESTOQUE — telas do Estoque no padrão visual (D-PROD-544)

**Fatia:** visual da área Estoque · **Branch:** `claude/vis-estoque` · **PR:** #642 · **Decisão:** D-PROD-544

## Objetivo
Deixar as telas do Estoque e os cadastros de Produtos, Categorias de produto, Unidades, Marcas e Locais no mesmo
padrão visual do resto do sistema, só com cores, raios e superfícies do Design System, no claro e no escuro.

## O que mudou (tela → o quê)
- **Novo movimento (saída, transferência, ajuste)** — `TelaNovoMovimentoEstoque.jsx`, `CamposAjusteEstoque.jsx`:
  texto de ajuda em `--ds-texto-2` (era o cinza frio fixo `#475569`), linhas em `--ds-linha`, erros em `--ds-erro`,
  sobra/falta do ajuste em `--ds-acento-texto`/`--ds-erro`. Unidade (saída, transferência, ajuste) e Motivo (entrada
  e saída) deixam de abrir com "Pesquisar…" forçado: novo `CampoEscolhaCurta.jsx` usa o mesmo B1Field + B1Select,
  e a pesquisa só aparece acima de 8 opções.
- **Lotes do produto** — `CampoLotes.jsx`: sai a borda tracejada (única da área); cartão com raio do campo, borda e
  superfície do DS; a quantidade do lote usa o campo padrão (`mg-input`) no lugar do input cru; aviso de vencido em
  `--ds-aviso-*`; erro em `--ds-erro`.
- **Cartões dos produtos no celular** — `TabelaProdutosMovimento.jsx`: raio `--ds-r-card`, `--ds-superficie` no
  lugar do `bg-white` fixo, borda `--ds-borda-cartao`; total em `--ds-superficie-2`.
- **Saldo** — `TabelaSaldoEstoque.jsx`: quantidade em `--ds-acento-texto` (era `#1f8a47` fixo); rótulos dos grupos
  em `--ds-texto-3`.
- **Movimentos** — `TabelaMovimentosEstoque.jsx`: selo cinza (zinc fixo) em `--ds-superficie-3`/`--ds-borda`/`--ds-texto-forte`.
- **Janelas** — `JanelaLotesSaldo.jsx`, `JanelaSaidaEstoque.jsx`, `JanelaAjusteEstoque.jsx`, `JanelaMovimentoEstoque.jsx`,
  `JanelaExcluirTransferenciaGrupo.jsx`, `PreviaRecalculoExclusao.jsx`: variáveis inexistentes (`--mg-border`,
  `--mg-surface-2`) trocadas por `--ds-borda`/`--ds-linha`/`--ds-superficie-2`; raios 4/6 px → `--ds-r-campo`;
  recusas em `--ds-erro-fundo`/`--ds-erro-borda`/`--ds-erro`; avisos de lote em `--ds-aviso-texto`.
- **Motivos do estoque** — `CadastroMotivosEstoque.jsx`: linhas e texto secundário do DS.
- **Produtos** — `src/pages/Produtos.jsx`, janela de erros da importação: sai o laranja e o azul próprios; título e
  número da linha em `--ds-aviso-texto`, aviso em `--ds-info-*`, botões nas variantes do DS (o "Importar válidos"
  volta a ser o botão principal); progresso em `--ds-acento-texto`.
- Categorias de produto, Unidades, Marcas, Locais e a tela Estoque (`Estoque.jsx`, `AbasEstoque.jsx`, `EstoqueTela.jsx`)
  já estavam só com peças base e tokens: sem mudança.

## Não muda
Regras, cálculos, salvamento, nomes de telas e menus, rótulos, menu de baixo. Peças base e CSS global intocados.
R14/R15: mesma página no site e no app (iPhone e Android).

## Quando entrarem as peças novas (outra thread)
- **Pop-up pequeno preso ao campo:** `CampoEscolhaCurta.jsx` (Unidade: TelaNovoMovimentoEstoque.jsx saída e
  transferência, CamposAjusteEstoque.jsx; Motivo da entrada e da saída); Unidade da entrada
  (TelaNovoMovimentoEstoque.jsx, ainda `CampoSelect`); filtro Saldo (SaldoEstoque.jsx) e Tipo (MovimentosEstoque.jsx);
  ⚡ da linha (SaldoEstoque.jsx, MovimentosEstoque.jsx); Unidade do implemento (FormularioProduto.jsx) e Conta
  (UnidadesConversaoProduto.jsx).
- **Interruptor novo:** `SimNao` em CampoLotes.jsx (confirmar lote vencido) e em TelaNovoMovimentoEstoque.jsx
  ("Sem custo" da entrada).

## Fora desta PR
- Peça base (dono: thread visual iOS/Android): `CampoSelect` com `pesquisa="sempre"` (GestaoFormParts.jsx), folha
  no celular para lista curta e ✓ à direita (B1Select, MgSelect, AutocompleteGenerico, SeletorPaginadoGestao),
  ⚡ da linha (B1AcoesDaLinha), filtros curtos e "Condição" (FiltrosRapidos), `.mk-sel-op`.
- Fora dos arquivos desta área: `src/components/produtos/**` (FichaProduto com cores fixas, UnidadesConversaoProduto
  com `--mg-text`/`--mg-border` inexistentes e raio 10 px), `src/components/categorias-produto/**`,
  `src/styles/estoque-relatorio.css`. A Unidade da entrada e os textos das linhas de entrada ficaram de fora para não
  pisar nas mesmas linhas da PR #635.
- Bugs funcionais da auditoria (não corrigidos aqui): lista de depósitos da saída, transferência, ajuste e entrada
  com todos os depósitos; unidade "kg"/"L" fixa nos lotes e no custo da sobra; renomear local fora da lista visível;
  duplicidade de nome de produto e marca só nas linhas visíveis; ajuste enviado com saldo ainda não lido; mensagem
  "sem internet" para qualquer erro dos lotes.

## Verificação
- `npx eslint` nos arquivos mudados: 0 erros (1 aviso antigo em Produtos.jsx:120, linha não mexida).
- `npx vitest run` em 12 testes de tests/smoke que importam as telas: 12 arquivos, 237 testes passaram.
- `gate:import-integrity`, `gate:sem-referencias-externas`, `gate:paridade-app-site`, `gate:governance-paths`: passaram.

# MAIKE-VISUAL-FINANCEIRO — Financeiro, Patrimônio, Abastecimento e Gestão no padrão visual (D-PROD-545)

**Fatia:** visual Financeiro · **Branch:** `claude/vis-financeiro` · **PR:** #640 · **Decisão:** D-PROD-545

## Missão
Deixar as telas do Financeiro (lançamentos, consulta, diálogos, rateio, parcelas, perfil financeiro), do Patrimônio
(bens, tanques, medidor, depreciação), do Abastecimento e da Gestão (centros, naturezas, parceiros) no mesmo padrão
visual do resto do sistema. Só visual: regras, cálculos, salvamento, rótulos e menus não mudam.

## O que mudou (tela → o quê)
- **Todas as telas da área** (`src/components/financeiroGestao/*`, `patrimonio/*`, `gestao/*`): ~390 cores fixas
  trocadas por tokens do Design System:
  - avisos âmbar → `--ds-aviso-fundo/-borda/-texto`; erros vermelhos → `--ds-erro-fundo/-borda`, `--ds-erro`;
    informação azul/céu → `--ds-info-fundo/-borda`, `--ds-info`; sucesso verde → `--ds-acento-texto` com fundo e borda
    tirados do `--ds-acento` (`color-mix`), que acompanham o tema escuro;
  - `bg-white` → `--ds-superficie`; `slate/zinc` → `--ds-superficie-2/-3`, `--ds-borda`, `--ds-linha`, `--ds-texto-2/-3`;
  - reservas frias `var(--mg-text-1/-2/-3, #…)` e `var(--mg-divider, #…)` (cinza-azulado) → `--ds-texto`, `--ds-texto-2`,
    `--ds-texto-3`, `--ds-borda` (o mesmo cinza quente das outras telas).
- **Botões do lançamento e dos diálogos** (`DialogosLancamento.jsx`, `FormularioLancamento.jsx`): o principal sai do
  verde-esmeralda com letra branca para o verde do sistema com letra escura (`--ds-acento` / `--ds-acento-sobre`), como
  no celular; o de perigo sai do vermelho cheio para o vermelho claro do DS (fundo `--ds-erro-fundo`, letra e borda
  vermelhas). "Excluir lançamento" (`ConsultaLancamento.jsx`) com o mesmo desenho de perigo do "Cancelar".
- **Selos de situação** (`ConsultaLancamento.jsx`, `TabelaAbastecimentos.jsx`): mesmas cores semânticas; "Substituído"
  (violeta) passa ao neutro; "Excluído" no neutro mais forte.
- **Raios:** cartões, caixas e avisos da área com `--ds-r-card` (16px); campos soltos (`CTL` dos diálogos e da
  confirmação de lotes) com `--ds-r-campo` (14px); botões de apoio, chips de centros e selo da unidade do tanque
  em pílula; ícone do diálogo de sucesso redondo. As caixas `col-span-12` mantêm a classe `rounded-lg` (a regra da
  grade de 4 colunas, `lancamento-lote.css:1472`, depende dela) e recebem o raio do DS com `!`.
- **Lista curta sem pesquisa** (`GestaoFormParts.jsx`, `CampoSelect`): sai o `pesquisa="sempre"`; a pesquisa só aparece
  acima de 8 opções (regra do `B1Select`). Vale para Tipo de bem, Propriedade, Medidor, Tipo de natureza, Tipo de
  pessoa, Tipo do funcionário, Forma preferida, País/Moeda/Formato do perfil, Unidade do filtro de tanques, De qual
  local do abastecimento — e também para os campos do Estoque que usam a mesma peça (Unidade, Motivo). Troca a parte
  "Pesquisar… em toda lista" da D-PROD-172.
- **Natureza pai** (`SeletorPaiNatureza.jsx`): painel com superfície e raio do DS, ✓ à esquerda na opção marcada
  (recuo igual nas outras), botões em pílula, ✕ redondo.
- **AutocompleteGenerico** (`src/components/financeiro/`): ✕ de limpar com `--ds-texto-forte` no lugar do `#373733`.

## Onde trocar pelo pop-up novo (quando a peça base entrar)
Listas curtas (≤ 8) que hoje abrem a folha/painel do `B1Select`:
- `patrimonio/FormularioBem.jsx:359` Tipo de bem, `:438` Propriedade; `patrimonio/FormularioTipo.jsx:73` Tipo de bem;
  `patrimonio/MedidorBem.jsx:49` Medidor; `patrimonio/TanquesBem.jsx:286` filtro Unidade, `:269`;
  `patrimonio/FormularioAbastecimento.jsx:340` De qual local; `patrimonio/PatrimonioFormParts.jsx:18` FiltroOpcoes
  (`GerenciarTiposDialog.jsx:334`, pílula).
- `gestao/FormularioNatureza.jsx:83` Tipo (Receita/Despesa); `gestao/FormularioParceiro.jsx:192` Tipo do funcionário,
  `:268` Tipo de pessoa; `gestao/FormularioParceiro.jsx:165` Papéis (multi, `B1MultiSelecao`).
- `financeiroGestao/FormularioLancamento.jsx:472` Forma preferida; `financeiroGestao/PerfilFinanceiroPainel.jsx:65/72/79`
  País, Moeda, Formato; `financeiroGestao/SecoesLancamento.jsx:188` Unidade do item (`B1Select` direto).
- Seletores do servidor (`SeletorPaginadoGestao`, ✓ à direita e painel `mk-sel-pop`) ficam como lista longa com
  pesquisa; o ✓ à esquerda e o raio entram na peça base. `SeletorPaiNatureza` deve passar a `SeletorPaginadoGestao`
  quando o pop-up preso existir (hoje é painel dentro da grade).

## Onde trocar pelo interruptor novo
`SimNao` (caixa de marcar) em: `financeiroGestao/FormularioLancamento.jsx:498`, `financeiroGestao/DialogosLancamento.jsx:268`
(Baixa no ato), `:602`, `:652`; `patrimonio/DialogosAbastecimento.jsx:480`.

## Fora desta PR
- **Peça base** (missão "Visual mobile iOS/Android"): ✓ à direita e fundo verde da opção em `B1Select`/`MgSelect`/
  `SeletorPaginadoGestao`; folha sempre no celular para lista curta; raio 12 + vidro do `mk-sel-pop`; lupa do
  `AutocompleteGenerico` em lista curta; folha própria do ⚡ da linha (`B1AcoesDaLinha`); `SelectDoMotor` com
  `pesquisa="sempre"`; `.mk-sel-op` 12px e verde; CSS globais.
- **Bugs funcionais anotados (não corrigidos):** Local do item do lançamento lista todos os locais
  (`SecoesLancamento.jsx:150-160`; só os chips de saldo respeitam o produto); unidade do item só reconhece L e oferece
  KG para produto em UN/SC/LT (`lancamentoModelo.js:448-451`, `SecoesLancamento.jsx:73-74/188-195/768`); filtro de
  unidade dos tanques só L/KG/SACO (`TanquesBem.jsx:26-31`).

## Verificação
- `npx eslint` nos 32 arquivos mudados: sem erro.
- `npx vitest run` em 34 testes de tela da área (bens, patrimônio, abastecimento, gestão, lançamentos, retificação,
  seletores, padronização visual, botões do celular): 561/561. Mais 8 testes do Estoque que usam o `CampoSelect`:
  174/174. O teste "1.001 naturezas" ficou mais lento com o ✓ por linha e passou ao trocar o ícone das linhas não
  marcadas por um espaço vazio (7,9 s; antes 10,9 s).
- Gates: `import-integrity`, `sem-referencias-externas`, `paridade-app-site`, `governance-paths`, `no-secrets` — passaram.
- Igual no site (computador e celular) e nos apps (R14/R15): só classes de página, sem build novo.

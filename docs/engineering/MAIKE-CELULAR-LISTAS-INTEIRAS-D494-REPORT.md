# MAIKE-CELULAR-LISTAS-INTEIRAS — lista de opções inteira, "Novo" em tela inteira e a chave do aparelho (D-PROD-494)

**Data:** 2026-12-09 · **Decisão:** [D-PROD-494](./DECISIONS.md) · **Migration:** nenhuma · **Servidor:** não muda ·
**Build novo do app:** não precisa (chega pela atualização automática em qualquer build a partir do 1.0 (16))

## Pedido

O proprietário, com o build 1.0 (18), pediu a padronização completa do celular. Desta entrega:

- "tem listagem que abre no meio da tela […] você clica, abre […] as opções na tela. Eu quero todas as listagens de
  opções […] abrindo daquele modelo inteiro";
- "toda listagem que tiver opção de cadastro, ele tem que abrir de maneira correta […] tem alguns que ele abre, mas
  […] a nova abertura de cadastro abre tipo mais curto";
- "os toggles também tem que ser padrão […] mas em alguns lugares, tipo lá, é tipo de atividade mesmo, pra mim não tá
  aparecendo nesse modelo".

Depois ele pediu que tudo seja feito até o fim sem esperar por ele: os merges um a um e **um único build** do app
quando todas as entregas estiverem prontas.

Ordem combinada: 1) listas inteiras, "Novo" e chaves (esta); 2) filtros e janelas (conta, empresa, filtros, ações,
anexos); 3) botões; 4) tabela no modelo do iPhone; 5) cor cheia com os efeitos, na parte nativa.

## O que foi encontrado

**Três jeitos de abrir uma lista de opções no celular:**

| Onde | Como abria |
|---|---|
| Campo com poucas opções, no app do iPhone | a folhinha de ações do aparelho, no meio da tela |
| Campo com mais opções, no app do iPhone | a lista do sistema, **pela metade** quando a lista não tinha pesquisa |
| Qualquer campo, no site e no Android | a folha da página a meia altura |
| Marcar vários (Sistema Produtivo, Papéis…) | uma janelinha presa ao campo |
| `Select` avulso (7 telas) | um cartão a meia altura, sem título e sem ✕ |

O app instalado escolhe a altura da lista do sistema pela pesquisa: lista curta sem pesquisa abre pela metade
(`ios/App/App/ListaNativa.swift`). Por isso dá para corrigir pela página, sem build.

**O "Novo" aberto por uma lista** (Setor, Raça, Categoria…) era uma folha mais curta que a tela, diferente de um
registro novo.

**A chave do iPhone dentro do formulário.** As medidas de campo de digitar do cadastro
(`.cadastro-b1 .mg-field__control input`: altura cheia, recuo de 10px e o recuo do rótulo flutuante, todas com
`!important`) alcançavam a chave do sistema da D-PROD-486, e o aparelho a desenhava espremida. Era o caso de Tipo de
Atividade e de todo formulário Base1 com chave.

**Caixinha de marcar fazendo o papel de chave.** Em dez formulários o sim/não ("Sem custo", "Terminou a etapa?",
"Baixar no ato", "Estou ciente…", "Administrador"…) era uma caixinha de marcar, e não a chave do aparelho.

**A caixa de marcar** tinha perdido o ✓ em todas as telas: na troca das cores pelo Design System a cor do ✓, dentro
da imagem, virou `var(--ds-superficie)`, e uma imagem não lê as variáveis da página. E, dentro de uma folha, a caixa
marcada ficava branca enquanto tinha o foco.

## O que esta missão entrega

1. **Toda lista de opções abre inteira no celular.**
   - App do iPhone: a lista do sistema, sempre na altura inteira. O pedido leva a pesquisa sempre ligada
     (`descreverLista`, em `src/lib/nativo/listaDoSistema.js`); nenhum seletor escolhe isso.
   - Site e Android: a folha da página já abre na altura grande (`initialLarge`).
   - Vale para `B1Select`, `MgSelect`, `AutocompleteGenerico`, `SeletorPaginadoGestao`, `B1MultiSelecao` e o filtro
     "Mostrar" do histórico (`FiltroHistorico` e `AbaHistorico`).
2. **A folhinha de ações sai dos campos de escolha.** Fica só em três menus (`FiltrosRapidos`,
   `LegacyRecordToolbar`, `SelecaoAreasMapa`), que são da próxima entrega.
3. **O `Select` avulso** (`src/components/ui/select.jsx`), sem mexer nas 7 telas que o usam:
   - app do iPhone: a lista do sistema, com o nome do campo no título (lido do rótulo do campo);
   - resto dos celulares: a folha dele sobe inteira, com ✕, o nome do campo e as mesmas linhas das outras listas;
   - computador e tablet: o `Select` de sempre.
4. **Marcar vários** na folha inteira, com as mesmas linhas da janela do computador: o texto e a caixa de marcar à
   direita (D-PROD-168). Cada toque marca; o ✓ verde de cima conclui.
5. **O "Novo" aberto por uma lista é uma tela inteira no celular** (`CadastroRapidoSheet`):
   - o cabeçalho de um registro em edição: ✕ Cancelar, o título e o ✓ Salvar verde; no iPhone vira a barra do sistema;
   - as listas dos campos dela abrem por cima; Esc e o voltar do Android fecham primeiro o que está por cima;
   - tablet: a folha grande; computador: o diálogo. Nada muda neles.
6. **A chave do sistema não recebe medida de campo de digitar**, em tela nenhuma (`src/styles/mk-toggles.css`).
7. **No celular, o sim/não de formulário é a chave** (`src/components/common/SimNao.jsx`):
   - a caixinha de marcar que liga e desliga uma coisa vira a chave: a do aparelho no app do iPhone, a da página no
     Android e no site;
   - o texto fica à esquerda e a chave à direita, na altura de toque (44px);
   - no computador e no tablet continua a caixinha de sempre;
   - dez formulários passam por ele: lançamento e baixa do financeiro, abastecimento, exclusão de movimentação,
     etapa e máquinas do processo de área, lotes e movimento do estoque, usuário;
   - caixa de marcar fica só onde se marca vários ou se seleciona linha (lista fechada no teste, só diminui).
8. **A caixa de marcar volta a mostrar o ✓** e mantém o verde com o foco (`mk-unificado.css` e `mk-superficie.css`).
9. **Uma lupa só** na pesquisa da lista do campo de escolha (havia duas: a do Design System e uma no código).

## O que não muda

- O computador e o tablet.
- O que cada lista grava, a ordem das opções, a pesquisa, o "Novo" e o "Limpar".
- O botão flutuante (D-PROD-464).
- O servidor e o banco.

## Regras do repositório

- **R14 (paridade):** a mesma regra no app do iPhone, no Android e no site no celular. Nenhum arquivo novo pergunta
  pela plataforma; `config/paridade-app-site.json` não muda.
- **Design System (D-PROD-462):** cores só por token; o cabeçalho da tela do "Novo" usa a regra do cabeçalho do
  celular (`ds-vidro.css`); a tela é cor cheia, sem vidro.
- **R13:** sem nomes de outros aplicativos.

## Como foi conferido

- **Testes de tela:** `tests/smoke/listasInteirasD494.test.jsx`, 30 casos, com três travas que só deixam diminuir:
  quem ainda usa a folhinha de ações, quais folhas ainda abrem a meia altura e quais arquivos ainda têm caixa de
  marcar. As travas foram testadas com o erro de propósito (uma folha sem `initialLarge` e o `var(...)` de volta na
  imagem do ✓) e falharam como devem.
- **Na tela (navegador em largura de celular, 393×852, com a pilha local):**
  - Setor (lista com pesquisa e "Novo"): folha inteira, uma lupa só;
  - "Novo setor": tela inteira, com ✕, título e ✓; a lista de dentro abre por cima; Esc fecha só a lista; ✕ fecha a tela;
  - Sistema Produtivo: folha inteira, caixa à direita com o ✓, valor "Cria, Engorda", o ✓ de cima conclui;
  - Sexo (lista curta): folha inteira;
  - `Select` avulso (Permissões e o diálogo de ícones): folha inteira com título, a escolhida em cinza com ✓; por
    cima do diálogo; a 1366px, o painel de sempre.
- **A chave:** medida na folha de estilos final, dentro e fora de um campo do cadastro: iguais.
- **O sim/não:** conferido com a folha de estilos final em três rótulos reais (um curto e dois de várias linhas): a
  393px, o texto à esquerda e a chave à direita, no meio da linha, com 44px de altura mínima; a 1366px, a caixinha à
  esquerda, como antes.

**O que só o iPhone mostra** (o motor de página daqui não é o do aparelho): a altura da lista do sistema com a
pesquisa ligada, o desenho da chave e a barra do sistema na tela do "Novo". O proprietário confere no aparelho depois
da atualização automática.

## Arquivos

- `src/lib/nativo/listaDoSistema.js`
- `src/components/cadastro/base1/B1Select.jsx`, `MgSelect.jsx`, `B1MultiSelecao.jsx`
- `src/components/financeiro/AutocompleteGenerico.jsx`, `src/components/financeiroGestao/SeletorPaginadoGestao.jsx`
- `src/components/mapa/detalhes-lote/FiltroHistorico.jsx`, `AbaHistorico.jsx`
- `src/components/ui/select.jsx`
- `src/components/common/CadastroRapidoSheet.jsx`
- `src/components/common/SimNao.jsx` (novo); `ChaveDoSistema.jsx` e `src/components/cadastro/base1/B1Switch.jsx`
  (identificador de teste)
- Quem passou a usar o `SimNao`: `src/components/financeiroGestao/FormularioLancamento.jsx` e
  `DialogosLancamento.jsx`; `src/components/patrimonio/DialogosAbastecimento.jsx`;
  `src/components/lotes/ExcluirMovimentacao.jsx`; `src/components/processos-area/SecoesRecursos.jsx` e
  `DialogosEtapa.jsx`; `src/components/estoque/CampoLotes.jsx` e `TelaNovoMovimentoEstoque.jsx`;
  `src/components/usuarios/FormularioUsuario.jsx`
- `src/styles/maike-mobile-shell.css`, `mk-toggles.css`, `mk-unificado.css`, `mk-superficie.css`, `ds-vidro.css`
- `tests/smoke/listasInteirasD494.test.jsx` (novo); `escolhaNativaIosSelects`, `listaDoSistemaD485` e
  `designSystemVidroD462` (ajustados)

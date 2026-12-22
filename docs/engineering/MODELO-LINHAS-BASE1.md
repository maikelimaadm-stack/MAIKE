# Modelo Base1 do celular — um modelo só

> Pedido do proprietário (15–16/12/2026): **todas as telas do celular saem de um modelo só**, para não precisar
> ajustar tela por tela. A tela de referência é "Adicionar máquina" (Atividades) e o cadastro rápido "Novo setor".
> **Decisão a registrar na `DECISIONS.md` na PR de visual** (próximo D-PROD livre).

## A regra

1. No celular existe **uma peça de linha** (`B1Linha`) e **um cartão** (`.b1l-grupo`). Cadastro, lançamento, manejo,
   atividade, máquina, tarefa e financeiro desenham por elas.
2. **Não existe ajuste por tela.** O arquivo de estilo do modelo não tem regra para a linha ou o cartão de uma tela
   específica. Se uma tela sair diferente, o conserto é na peça ou no bloco "3. O MODELO" do estilo, e vale para todas.
3. O teste `tests/smoke/modeloMobileBase1.test.js` recusa regra de linha escrita por tela e confere que as medidas do
   estilo e da configuração são as mesmas.
4. "Celular" é tela de até **767 px** — a mesma largura na peça (`useCelular`), na configuração e no estilo.
   Tablet e computador continuam com o desenho deles.

## Onde mora

| O quê | Arquivo |
|---|---|
| A linha (e o valor de escolha, a linha de ação, o botão de apoio) | `src/components/cadastro/base1/B1Linha.jsx` |
| Tela, cartão, linha de leitura, de digitar, aviso, apoio | `src/components/cadastro/base1/B1Linhas.jsx` |
| Linha de escolha (abre o menu e a lista) | `src/components/cadastro/base1/B1LinhaEscolha.jsx` |
| Menu e lista com pesquisa | `B1MenuDeEscolha.jsx`, `B1Escolha.jsx` |
| Medidas, cores, largura do celular | `src/lib/base1/modeloMobile.js` |
| O lugar da linha (cartão, bordas) | `src/lib/base1/lugarDaLinha.js` |
| Estilo | `src/styles/base1-modelo-linhas.css` (bloco "3. O MODELO") |

## A tela

1. **Topo**: ✕ ou ‹ redondo à esquerda, título e subtítulo no meio, **✓ verde à direita** (o salvar). Sem botão de
   salvar embaixo.
2. **Corpo**: o título da seção em cima do cartão; cartão branco de canto grande a **8 px** das bordas da tela.
3. **Linha**: nome à esquerda (no máximo 52% da linha), valor à direita (no máximo 60%). O valor quebra em até
   2 linhas e depois termina em "…". O nome nunca é cortado.
4. **Escolha**: tocar na linha abre o **menu** colado nela (✓ na escolhida, "Pesquisar" em cima); "Pesquisar" abre a
   **lista** em folha. Marcar várias: caixa quadrada à direita, verde quando marcada. Poucas opções também são linha
   de escolha, nunca botões lado a lado.
5. **Erro**: nome em vermelho e o símbolo de atenção na linha (nunca só pela cor). A mensagem só aparece embaixo
   quando explica algo além de "obrigatório".
6. **Nota**: 13 px, cinza, embaixo da linha. **Aviso**: a mesma nota com o símbolo (laranja; vermelho no erro).
7. Campo só de leitura: valor em cinza; vazio mostra "—". Senha nunca aparece escrita.

## Medidas (as mesmas em `modeloMobile.js` e no `:root` do estilo)

| Propriedade | Valor |
|---|---|
| Do cartão até a borda da tela | 8 px |
| Dentro do cartão (texto e divisória) | 16 px |
| Canto do cartão, do menu e da folha | 26 px |
| Altura mínima da linha | 52 px |
| Letra do nome e do valor | 17 px, altura 22 px, espaçamento −0,43 px, sem negrito |
| Título da seção | 15 px, seminegrito, cinza |
| Nota, detalhe, mensagem | 13 px, cinza |
| Título → cartão | 8 px · cartão → o que vem depois: 10 px · antes do título: 14 px |
| Nome: largura máxima | 52% da linha |
| Valor: largura máxima | 60% da linha, até 2 linhas |

Cores por papel (claro, escuro e "aumentar contraste") ficam no `:root` do estilo; o verde de texto de ação é
`--b1l-acento-texto` (contraste de leitura).

## As peças e quando usar

| Peça | Para quê |
|---|---|
| `B1LinhasTela` | A tela: o fundo e as margens. O salvar da janela (o ✓ do topo) entra pronto em `salvar`, vindo de quem é dono da janela — o motor não importa tela do sistema (`gate:motorbase1-independence`). |
| `B1LinhasGrupo` | Um cartão, com o título em cima, a nota embaixo e, se precisar, uma ação à direita do título (ex.: "Tirar"). |
| `B1Linha` | A linha. Só leitura (`valor`), botão (`aoTocar`) ou com um controle dentro (caixa de digitar, data, chave, texto longo). |
| `B1LinhaEscolha` | Linha que abre o menu e a lista. |
| `B1LinhaTexto` | Linha com caixa de digitar (texto ou número). |
| `B1LinhaValor` | Linha só de leitura. |
| `B1LinhaAcao` | Linha de ação: acrescentar, incluir outro, tirar (texto verde; vermelho no `tom="erro"`). |
| `B1ValorEscolha` | O "valor + setinhas" (ou ✕ de limpar) de um seletor dentro da linha. |
| `B1LinhaAviso`, `B1Apoio` | Aviso com símbolo; texto de apoio. |
| `B1BotaoDeApoio`, `B1TextoDeApoio` | Em formulário que também roda no computador: no celular viram a linha de ação (`tom="erro"` para tirar/apagar) e a nota (`alerta` para a vermelha). |
| `B1TituloInterno` | Título de um subgrupo dentro do cartão ("Produto 1", "Parcela 2/3", "Linha 1"), com a ação de texto à direita ("Tirar"). No computador desenha o que vier em `noComputador`. |
| `B1Conteudo` | Bloco que não é campo dentro do cartão (miniaturas de fotos, uma prévia): só leva o recuo do cartão. |
| `B1MultiSelecao` | Campo de marcar vários. `maximo`: no limite, as opções fora da escolha ficam desligadas. |

Tela nova: use estas peças. Não desenhe cartão, linha, lista ou menu próprios.

### O toque

A linha inteira responde ao toque: no nome, no meio ou no valor, abre o mesmo controle, **uma vez só**.

- Tocar no nome: se o nome aponta para o controle (`for`), quem leva é o próprio nome; se não aponta para nada da
  linha (campo de escolha sem `id`), a linha leva.
- Controle que abre folha ou menu **só abre** no toque do celular (nunca "abre e fecha"): quem fecha é a folha ou o menu.
- Campo de escolha travado e vazio mostra "—", sem setinhas.

### A escolha (menu e lista)

Quem abre o menu e a lista é sempre `B1Escolha`:

- App do iPhone: o menu e a lista do sistema (R16).
- App do iPhone que ainda não traz o menu do sistema, mas traz a lista do sistema: abre direto a lista do sistema.
- Resto (site no celular, Android): o menu da página, na hora, colado no campo; "Pesquisar" troca o menu pela lista.

## Como as telas que já existiam caem no modelo

As peças de campo que as telas já usavam passaram a desenhar, **no celular**, com a linha única. Nenhuma tela foi
ajustada à mão:

| Peça que a tela usa | No celular |
|---|---|
| `B1Field`, `B1CampoChave`, `B1ChaveRow` (cadastros) | `B1Linha` |
| `LancField` (lançamentos) | `B1Linha` |
| `B1Select`, `MgSelect`, `AutocompleteGenerico`, `B1MultiSelecao`, `SeletorPaginadoGestao` | `B1ValorEscolha` |
| `CampoEscolha`, `CampoNumero`, `CampoTexto`, `EscolhaPasto`, `LancLoteSegmento` | `B1LinhaEscolha` / `B1LinhaTexto` / `B1Linha` |
| `Cartao`, `CartaoSimples`, `CardData`, `CardObservacoes`, `CartaoForm`, seções do `Base1PanelTabs` | título `.b1l-secao` + cartão `.b1l-grupo` |
| `LinhaCategoria`, `LinhaItem`, `LinhaChave`, `Resumo`, `Nota`, `Dado`, `ChaveDoLancamento` | `B1Linha` / nota do modelo |
| `LancLoteAdicionar`, `BotaoDeTexto`, botões de acrescentar/tirar/gerenciar dos formulários | `B1LinhaAcao` |
| Parágrafos de apoio e de erro dos formulários (`<p className="col-span-12 text-[12px] …">`) | `B1TextoDeApoio` |
| Cabeçalhos de subgrupo ("Produto 1", "Despesa 1", "Linha 1", "Parcela 1/3") | `B1TituloInterno` |
| `TabelaProdutosMovimento` (estoque), `IndicadorDiferenca` e a confirmação do lançamento (financeiro) | título interno + linhas + linha de valor + nota + linha de ação |
| `LancLoteAviso` | aviso do modelo |

## O lugar da linha

Para o cartão e as bordas serem iguais em qualquer tela, a linha marca onde está (`lugarDaLinha.js`), e o estilo
desenha pelas marcas, sem saber de que tela é:

| Marca | O que é | O que o estilo faz |
|---|---|---|
| `data-b1-trilho` | o que fica entre a linha e o cartão | não desenha nada, só empilha as linhas |
| `data-b1-cartao` | o cartão (a grade de campos do motor; `.b1l-grupo` já é o cartão) | cartão branco, canto 26 |
| `data-b1-fora` | o que fica entre o cartão e a tela | sem caixa e sem recuo |
| `data-b1-tela` | o que rola | fundo do modelo e a borda de 8 px |
| `data-b1-acima` | o que fica por fora da tela, até a janela | sem recuo dos lados |

São atributos (o React não mexe neles), com contagem: a marca sai quando a última linha sai. Duas colunas de linhas
no mesmo cartão: `data-b1-colunas="2"` no bloco dos campos (ex.: os 12 meses da curva de ganho).

## Conferência (16/12/2026, celular 390×844, com os campos PREENCHIDOS)

Roteiro automático: abre a tela, preenche as escolhas e as caixas de digitar com texto comprido e confere, linha a
linha: dentro de cartão; cartão a 8 px das duas bordas e canto 26; altura ≥ 52; nome e valor em 17 px sem negrito;
nome ≤ 52% e valor ≤ 60%; valor dentro da linha e fora do nome; valor em até 2 linhas; nada de linha antiga na tela;
a tela não rola para o lado.

- **24 cadastros** (novo): sem achado.
- **Lançamentos**: máquina (lançar o dia, deslocamento, trocar implemento, abastecimento, manutenção, insumos),
  lote (mover, pesar, morte, mudar categoria, nascimento, saída, atribuir lote, identificador), tarefa, atividade
  (nova, iniciar), cocho (lançar, leitura), cadastro rápido de setor: sem achado.
- Também conferido: erro ao salvar vazio, registro gravado (só leitura), tema escuro, menu e lista de escolha,
  tablet e computador (continuam com o desenho deles).

**Não conferido:** app do iPhone (menu e lista do sistema, R16), formulários do editor do mapa (pasto, ponto, linha),
lançamento de bebedouro, medição de forragem, movimentos do Estoque, baixas do Financeiro.

## Ao enviar para o repositório

- PR **de visual** (nada de regra, dado ou banco junto).
- Reescrever os testes que procuravam o desenho antigo no celular (classes `mg-field`, `mk-mv__campo`, botão verde
  embaixo, lista no lugar do menu).
- Registrar a decisão na `DECISIONS.md` e dizer como cumpre a R16 (no iPhone, menu e lista são os do sistema; a
  linha é da página) e se precisa de build novo do iOS.
- Limpar o que ficou sem uso no desenho do celular: as regras `mk-mv__*`, `mk-entrada__*` e `mk-atp__*` das folhas
  antigas que só valiam no celular.


## O padrão de hoje (D-PROD-593)

Vale o que está em `src/lib/base1/modeloMobile.js` (medidas, cores, textos e a lista `REGRAS_DO_MODELO`). Resumo:

- Tela a 16 px, cartão de canto 25, 35 px entre cartões, linha de 52 (14 + 22 + 14), letra do aparelho 17/22.
- Setinha › de 7 × 12 na margem da linha, 12 px depois do valor. Botões redondos do topo a 16 px da borda.
- Vazio: "Digitar", "Selecionar" (escolha, data, hora), "0,00" (decimal), "Adicionar" (foto).
- Limpar é por dentro do menu e da lista ("Limpar seleção"), só no campo opcional com valor. Não existe ✕ na linha.
- Número decimal: a unidade fica ao lado do valor ("0,00 kg"); a linha tira a unidade do fim do nome sozinha.
- Observações: texto longo com "Recolher" / "Expandir"; é o último campo do cartão.
- Foto: `B1LinhaFoto` ("Fotos" + "Adicionar": câmera ou galeria).

Peças novas: `B1LinhaFoto`, `B1CaixaDeObservacao`, `B1OpcaoDeLimpar`, `ContextoDaLinha`, `unidadeDoNome`.

### Conferência

- `npx vitest run tests/smoke/modeloMobileBase1.test.js tests/smoke/b1LinhaModeloUnico.test.jsx`.
- Na tela (390 × 844, no motor do computador e no do iPhone): cartão a 16 px, canto 25, vãos de 35 / 6 / 8, linha pela
  altura do texto (52, 72, 94, 116), nome sem quebra no meio da palavra, valor sem corte, setinha 7 × 12, e o toque no
  nome, no meio e no valor de toda linha de escolha tem que abrir.

## Atividades, folhas do mapa e cores gerais (D-PROD-594)

- **Atividades no modelo:** `CampoEscolha` (→ `B1LinhaEscolha` / `B1LinhaValor`), `CampoNumero` e `TotalTravado`
  (→ `B1LinhaTexto` / `B1LinhaValor`), telas de produto, máquina e pessoa, "Onde foi feita", nova atividade, lista
  das lançadas (um cartão por mês) e o detalhe da lançada. No computador continua o desenho de antes.
- **Folhas do mapa no modelo:** filtros (`MapaFiltrosAvancados`, `MapaFiltroSelecao` com `B1MultiSelecao`),
  Visualização, Situação do capim, ações em lote nas áreas e os campos que faltavam no editor (cor da linha,
  parâmetros do pasto, "Salvar e adicionar outro"). Mapa, botões flutuantes e painéis de detalhe ficam como estão.
- **Cores gerais:** `src/styles/ds-tokens.css` usa os papéis de cor do modelo (tabela em `CORES_DO_MODELO`); o verde
  do sistema é `#34C759`. Folha com `.b1l-tela` leva o fundo do modelo no topo e no corpo.

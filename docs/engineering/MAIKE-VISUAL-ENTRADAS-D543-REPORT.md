# MAIKE-VISUAL-ENTRADAS — telas de entrada no padrão visual (D-PROD-543)

**Data:** 2026-12-11 · **Branch:** `claude/vis-entradas` · **PR:** #641 · **Decisão:** D-PROD-543

Só visual. Nenhuma regra, cálculo, salvamento, nome de tela, menu ou rótulo mudou. Peças base, CSS global,
`src/lib/**` e `src/components/estoque/TelaNovoMovimentoEstoque.jsx` não foram tocados. `src/pages/CadastroLotes.jsx`
não precisou de mudança (a PR #635 mexe nele).

## O que mudou (tela → o quê)

| Tela / arquivo | Correção |
|---|---|
| Entrada de animais — `src/components/lotes/FormularioLote.jsx` | Sexo, Tipo de entrada e Forma do preço: do campo com "Buscar…" e lupa (2 a 6 opções) para o seletor do sistema (`B1Select`), sem pesquisa até 8 opções e com a seta ⌄, igual ao Sexo das linhas da entrada |
| idem | Aviso da correção da entrada: verde/cinza/âmbar fixos do Tailwind e canto de 6px → tokens (`--ds-acento-anel`/`--ds-acento-texto`, `--ds-superficie-2`, `--ds-aviso-*`), raio `--ds-r-card` |
| idem | Campo "Motivo da correção": borda, fundo, erro e raio dos tokens (`--ds-borda`, `--ds-superficie`, `--ds-erro-*`, `--ds-r-campo`), altura `--ds-h-compacto` |
| idem | Aviso "Sem GTA": âmbar fixo → `--ds-aviso-texto` |
| idem | Botão "Quarentena na chegada": canto de 1,5px e cinza fixo → pílula (`--ds-r-pill`) com as cores do design system |
| idem | Fundo do formulário e da configuração de layout: `bg-white` → `--ds-superficie`; Rótulo e Nº da entrada sem o azul-claro fixo `#FAFCFE`; linhas da lista de Cor e Categoria com `--ds-texto`/`--ds-borda` |
| idem (caminho antigo sem barra própria) | Rodapé e moldura: `--ds-linha`, `--ds-superficie-2`, `--ds-r-card`, `--ds-s1`; Salvar no botão principal do sistema (sem verde próprio) |
| Linhas da entrada — `src/components/lotes/LinhasDaEntrada.jsx` | Células: 24px, canto de 1,5px e cinza-azulado fixo → altura `--ds-h-compacto` (40px no celular), raio `--ds-r-check`, cores `--ds-borda`/`--ds-superficie`/`--ds-texto`, erro `--ds-erro-*`, leitura `--ds-superficie-2` |
| idem | Título, cabeçalho das colunas e textos de apoio com `--ds-texto-2`/`--ds-texto-3` e os tamanhos do sistema; "+ Incluir categoria" em pílula; "−" redondo |
| Contas da compra — `src/components/lotes/ContasDaCompra.jsx` | Título, rótulo, valor e linha fina com os tokens (`--ds-texto-2`, `--ds-texto`, `--ds-linha`) |
| Lista de entradas — `src/components/lotes/TabelaLotes.jsx` | Linha de totais e fundo: `slate-200`/`bg-white` → `--ds-superficie-2`/`--ds-superficie` (a mesma cor que a tabela padrão da D-PROD-532 já aplica) |
| Entrada de estoque — `src/components/estoque/JanelaEntradaEstoque.jsx` | Cinza com reserva fria `var(--mg-text-2,#475569)` (variável inexistente) → `--ds-texto-2`; erro `red-800` → `--ds-erro` |

## Onde trocar quando as peças novas entrarem

- **Pop-up pequeno preso ao campo:** os três seletores novos do formulário (Sexo, Tipo de entrada, Forma do preço) e o Sexo de cada linha já são `B1Select`: passam a abrir o pop-up novo sozinhos quando a peça base mudar (no celular ainda abrem a folha de baixo da peça base). Sistema Produtivo (`B1MultiSelecao`, 4 opções) deve virar o pop-up múltiplo. Identificador (Cor, 9 opções) fica lista com pesquisa.
- **Filtro "Condição" da lista de entradas** (pílulas Categoria Manejo/Sexo): é o `FiltrosRapidos` (peça base); troca lá.
- **Interruptor novo:** nenhuma tela da área usa interruptor hoje (a chave "Ativo" saiu na Etapa 3C).

## O que ficou de fora e por quê

- Sistema Produtivo, Identificador (Cor), Categoria, Setor, Área, Fornecedor e a categoria das linhas: são `B1MultiSelecao`/`AutocompleteGenerico` (peças base); a lupa, o ✓ à direita e a folha no celular só mudam lá.
- Menu "Condição" do filtro da lista (título cinza, linha grossa, ✓ à direita): `FiltrosRapidos.jsx:460-461`, peça base.
- Entrada de produtos no estoque (formulário): fica em `TelaNovoMovimentoEstoque.jsx`, do agente de Estoque.
- Bugs funcionais vistos (não corrigidos): o anexo que falha depois de criar a entrada (PR #635 trata); "Misto" no Sexo da entrada sem par na Categoria de manejo (confirmar com o dono); lista de cores copiada em `FormularioLote.jsx` em vez de importar de `domain/areas/regrasCadastroArea.js`.

## Verificação

- `npx eslint` nos 5 arquivos mudados: sem erro.
- `npx vitest run` nos 28 testes de `tests/smoke` que importam as telas da área: 28 arquivos, todos passam. `entradaAnimaisEtapa2.test.jsx` foi ajustado para abrir Tipo de entrada e Forma do preço pelo seletor (antes pelo "Buscar…") e ganhou um teste da D-PROD-543.
- Gates: `sem-referencias-externas`, `paridade-app-site`, `import-integrity`, `lote-native`, `governance-paths` passaram.
- R14/R15: as mesmas telas no site (computador e celular) e no app do iPhone e do Android.

# Mapa Geral — visual da aba Atividades (C3, D-PROD-646) — visual na D-PROD-648

**Fatia:** visual da aba Atividades do Mapa Geral · **Branch:** `wip-vis-mapa` · **Tipo:** só visual (nenhuma regra de filtro, dado, migração ou backend mudou).

## O que entrou

1. **Painel de filtros:** o grupo "Filtros de atividades" (antes "Filtros de Atividades") no mesmo desenho dos outros grupos, na ordem de quem procura no campo: Situação, Última atividade, Período, Grupo de atividade, Tipo de atividade, Operador, Máquina (`MapaFiltrosAvancados.jsx`). Computador e celular (modelo Base1) usam a mesma lista.
2. **Resumo de baixo:** o cartão da aba é o cartão de resumo das outras abas — "em andamento · feitas · sem atividade" — com o nome "Resumo das atividades" e o toque que abre "Atividades da fazenda" (`AtividadesNoMapa.jsx`).
3. **Nomes da seção H:** "Lista de atividades" → "Atividades da fazenda" (cartão, título da janela e da tela da lista); legenda "Até 30 dias · 31 a 90 dias · Mais de 90 dias ou sem registro".
4. **O "+" da aba:** no celular, na aba Atividades, o "+" é só "Lançar atividade" (como já era no computador); a régua vira ferramenta geral na pilha da direita, abaixo do olho, com o símbolo do sistema (`MapaControlesMobile.jsx`, `MapaGeral.jsx`). O "+" some com a folha de Filtro ou Visualização aberta (`mapa-controles-v13.css`).
5. O seletor de cor das outras abas já não aparecia na aba Atividades (D-PROD-642); ficou coberto por teste.

## R16 / iPhone

Sem peça nova: o painel usa as linhas do modelo Base1 e o menu suspenso de sempre; a régua da pilha leva `data-topo-simbolo` (SF Symbol da biblioteca única). Precisa de build novo do iOS para chegar ao app do iPhone; web e Android sem build.

## Fora

- Régua fora do "+" nas outras abas, barra de 5 abas e demais nomes da seção H (fica para a V1 de todas as abas).
- Aba Atividades offline: como antes.

## Testes

`mapaFocoBarraV12.test.jsx` (BARRA-13/14 com os nomes novos), `mapaAtividadesFiltrosC3.test.jsx` (ATV-11: título, ordem e desenho do grupo, sem seletor de cor), `mapaAjustesCelularD602.test.jsx` (régua na pilha, "+" da aba Atividades). Suíte smoke inteira, eslint e gates de tipos, referências externas, paridade, imports e fechamento.

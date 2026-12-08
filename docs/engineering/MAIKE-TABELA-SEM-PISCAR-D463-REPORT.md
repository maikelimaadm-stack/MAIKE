# MAIKE — A tabela não pisca ao rolar (D-PROD-463)

FATIA: MAIKE-TABELA-SEM-PISCAR · BRANCH: `claude/epic-shannon-ekq78p` · Data: 2026-12-08

## 1. O que o proprietário viu

As listas com muitas linhas (Produtos, Movimentos, Parceiros, Lançamentos…) piscavam ao rolar. Apareciam faixas
em branco no meio da tabela e a barra de rolagem pulava. O defeito aparecia no site no computador, no site no
celular e no app, porque a grade é a mesma nos três.

## 2. Causa

Com 80 linhas ou mais, a grade Base1 (`Base1Grid.jsx`) só desenha as linhas que estão na tela e mais 16 de cada
lado. No lugar das outras ela põe uma linha vazia acima e outra abaixo, com a altura das linhas que não estão
desenhadas (`tr.mg-grid-virt-spacer`, altura no `style` da célula).

A regra das células da tabela em `src/styles/base1-design-ajustes.css`:

```css
:is(.cadastro-b1, body.b1-tela) .mg-grid tbody td:not(#mk-padrao):not(#mk-b) {
  height: 35px !important;
  …
}
```

também valia para a célula dessas linhas vazias. Uma regra com `!important` ganha do `style` sem `!important`.
Por isso a linha vazia que devia ter 2.310px ficava com 35px:

| Medida (101 produtos, computador) | Esperado | Na `main` |
|---|---|---|
| altura da linha vazia de baixo, no topo da lista | 2.310px | 35px |
| altura da área de rolagem | 3.538px | 1.333px, mudando a cada passo até 1.928px |

Com a área de rolagem mais curta do que a lista e mudando de tamanho a cada passo, a barra pulava. As linhas
desenhadas também saíam da posição em que a grade esperava, e sobravam faixas sem linha.

Havia ainda duas diferenças pequenas na conta:
- a estimativa de altura da linha era 32px no computador e 41px no celular e no tablet, mas a linha tem 35px em
  qualquer largura;
- as linhas não eram medidas.

## 3. Mudança

- **`src/styles/base1-design-ajustes.css`:** uma regra só para a célula da linha vazia, com um `:not(#…)` a mais
  que a regra de 35px para ganhar dela. A regra usa a altura da variável `--mg-virt-altura` e tira fundo, borda,
  espaço interno e sombra.
- **`src/components/cadastro/base1/Base1Grid.jsx`:**
  - a célula da linha vazia leva a altura também na variável `--mg-virt-altura`;
  - a estimativa da linha é uma só, `ROW_ESTIMATE_PX = 35`, sem pergunta pela largura da tela;
  - cada linha desenhada é medida (`measureElement`, com `data-index`), então uma linha com outra altura entra
    na conta com a altura de verdade.

Não muda: o visual da tabela (35px por linha, as mesmas cores e bordas), as tabelas com menos de 80 linhas, a grade
com linha de detalhe aberta (que não virtualiza), banco, servidor e rotas.

## 4. Como foi medido

Pilha local: PostgreSQL 16, o servidor na porta 3333 e o site servido duas vezes, esta branch (5173) e a `main`
`34dc5a8` (5174). Os mesmos dados de teste, empresa SEDE, tela Produtos com 101 produtos, vista Tabela.

1. **Gravação dos quadros** (navegador sem tela, gravação da tela quadro a quadro enquanto a roda do mouse desce
   e sobe 40 vezes). Cada quadro é procurado por faixas horizontais sem nenhum texto dentro da área da tabela:

   | | Quadros com faixa vazia > 80px | Maior faixa |
   |---|---|---|
   | `main` | 15 de 130 | 168px |
   | primeira tentativa (só medir as linhas) | 20 de 119 | 168px |
   | **esta branch** | **0 de 102** | — |

2. **Cobertura das linhas** (30 passos de 157px descendo e subindo; em cada passo, o maior vão sem linha desenhada
   dentro da área visível):

   | Perfil | `main`: altura da área de rolagem | Esta branch: altura | Esta branch: maior vão |
   |---|---|---|---|
   | computador 1440×900 | de 1.333 a 1.928px, muda a cada passo | 3.538px fixa | 0px |
   | tablet 900×1000, toque | de 1.298 a 1.928px | 3.538px fixa | 0px |
   | iPhone 14 | de 878 a 1.508px | 5.393px fixa | 0px |

   O iPhone carrega mais linhas na mesma tela, por isso a altura é outra.

3. **Saltos:** ao pular para o fim, a última linha encosta embaixo da área (folga 0px); ao voltar ao topo, a
   primeira linha aparece em cima. Vale no computador e no iPhone.

A primeira tentativa foi só medir as linhas, sem mexer no CSS, e não resolveu (20 de 119). A medição da célula
vazia (altura no `style` 2.310px e altura calculada 35px) levou à regra de 35px.

## 5. Achado (não mexido)

`src/styles/maike-mobile-shell.css` tem "Tabela no toque: linhas e cabeçalho de 40px" (até 1023px). Essa regra
nunca vale: a de 35px com `!important` ganha dela, e a linha tem 35px também no celular e no tablet (medido).
Mudar a altura da linha no toque é decisão de visual; fica para o proprietário.

## 6. Paridade (R14)

A mesma grade, a mesma regra e a mesma conta no app, no site no computador e no site no celular. Nada pergunta
pela plataforma, e `config/paridade-app-site.json` não muda.

## 7. Testes

`tests/smoke/gradeVirtualSemBuracoD463.test.jsx`:
- a regra das linhas vazias existe uma vez só, nos dois seletores, e cada um tem mais `:not(#…)` que qualquer
  seletor de célula com `height: 35px !important`;
- a linha vazia não tem fundo, borda nem espaço interno;
- a estimativa é uma só (35px), sem o 41 do toque, e cada linha é medida;
- a grade com 200 linhas desenha só uma parte; a primeira linha tem `data-index="0"`; a linha vazia de baixo leva
  em `--mg-virt-altura` a mesma altura do `style`, igual a (200 − linhas desenhadas) × 35px;
- a grade com 20 linhas não virtualiza: nem linha vazia nem `data-index`.

Rodado contra o código da `main` `34dc5a8`, 4 dos 5 falham (a regra, a variável, a estimativa única e a medição não
existem); só o de 20 linhas passa, como deve.

## 8. Fora desta fatia

- A altura da linha no toque (seção 5).
- O resto da lista de defeitos do proprietário, uma PR por vez.

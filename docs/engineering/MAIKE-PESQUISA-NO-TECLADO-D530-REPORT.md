# D-PROD-530 — Pesquisa em cima do teclado e botões fixos

**Data:** 2026-12-11 · **Pedido:** "consegue deixar ela em cima do teclado igual do iphone", "a pesquisa ela pode ficar em cima do botão de tipo de visualização" e "eles tão andando pela tela toda".

## O que mudou (só no celular, até 767 px; site, app do iPhone e do Android)

| Antes | Agora |
|---|---|
| A lupa na linha das ferramentas, ao lado do filtro | A lupa no alto da pilha flutuante: lupa, visualização, ⚡ e + |
| A pilha sumia e descia ao rolar a lista | A pilha fica fixa no lugar |
| A lupa abria a folha "Pesquisar" (no iPhone, a folha do sistema) | A barra de pesquisa abre em cima do teclado, com o ⓧ e o "Cancelar" |
| A pesquisa só valia ao tocar no ✓ | A lista filtra enquanto se digita (200 ms depois da tecla); o Enter aplica e fecha |
| ✕ descartava | "Cancelar" volta ao que estava aplicado quando a barra abriu |
| Folga de 180 px embaixo da tabela | 226 px, a altura da pilha com a lupa |

## Arquivos
- `src/components/cadastro/base1/BarraDePesquisaNoTeclado.jsx` (novo)
- `src/components/cadastro/base1/CadastroListaChrome.jsx`, `src/components/cadastro/base1/CadastroMobileDial.jsx`
- `src/components/cadastro/base1/FolhaDePesquisa.jsx` (removido)
- `src/styles/ds-celular-d521.css`, `src/styles/base1-design-ajustes.css`
- `tests/smoke/pesquisaNoTecladoD529.test.jsx` (novo) e os testes das decisões D-PROD-447, 464, 491, 507, 522 e 524, que passam a descrever a pilha e a barra

## Para conferir no aparelho
1. Rolar a lista: a pilha não se mexe.
2. Tocar na lupa: o teclado abre e a barra fica logo acima dele; digitar filtra a lista.
3. Enter: o teclado sai, a pesquisa fica e a lupa fica marcada. "Cancelar": volta ao que estava.

Não precisa de build novo do app.

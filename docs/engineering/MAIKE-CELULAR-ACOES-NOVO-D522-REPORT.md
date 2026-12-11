# MAIKE-CELULAR-ACOES-NOVO — a troca de visualização e o ⚡ junto do Novo (D-PROD-522)

**Data:** 2026-12-11 · **Decisão:** D-PROD-522 · **Build novo do app:** não precisa

## Pedido

Depois da D-PROD-521, o proprietário pediu:

- na pesquisa, em vez de aparecer só o campo com o teclado, aparecia o menu junto e a tela parecia ser empurrada;
- a troca de tipo de visualização e o ⚡ deviam sair do lado do filtro e ficar junto do botão de Novo.

## O que mudou

| Onde | Antes | Agora |
|---|---|---|
| Linha do filtro (lista) | filtro, lupa, troca lista ↔ cartões, ⚡ | filtro e lupa |
| Embaixo à direita | botão de Novo (+) | cápsula com a troca e o ⚡, ao lado do + |
| Pesquisa aberta | barra de baixo e + à vista, pesquisa acima deles | barra de baixo e + saem; pesquisa no pé da tela, acima do teclado |
| Teclado abrindo | a página subia | a página volta para onde estava |

- No registro (sem troca de visualização) a cápsula tem só o ⚡.
- A cápsula some junto com o + ao abrir o leque e ao rolar a lista para baixo. No modo de seleção o + sai e a cápsula fica, acima da barra de seleção.
- No iPhone a barra do sistema some durante a pesquisa porque a âncora dela some (mesmo mecanismo da D-PROD-480).

## Arquivos

- `src/components/cadastro/base1/CadastroListaChrome.jsx`: a linha do filtro só com a lupa; troca e ⚡ passam para o dial; classe `mk-busca-aberta` no body com a pesquisa à vista.
- `src/components/cadastro/base1/CadastroMobileDial.jsx`: prop `extras` com a cápsula ao lado do +.
- `src/hooks/useAlturaDoTeclado.js`: devolve a rolagem da página quando o teclado abre.
- `src/styles/ds-celular-d521.css`: cápsula, pesquisa no pé da tela e regras de esconder.
- Testes: `tests/smoke/acoesJuntoDoNovoD522.test.jsx` (novo), `listaModeloIphoneD491` e `botoesIguaisRegistroD447` atualizados.

## A conferir no aparelho

- O teclado do iPhone cobre a página (o app não tem o plugin de teclado): conferir que a pesquisa fica acima dele e que a lista não sobe.

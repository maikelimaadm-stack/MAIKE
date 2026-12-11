# D-PROD-549 — Celular: os botões das listas somem ao rolar para baixo

**Branch:** `fix/botoes-somem-ao-rolar-549` · **Data:** 2026-12-11

## O que mudou

- `src/components/cadastro/base1/CadastroMobileDial.jsx`: volta a ouvir a rolagem (em captura, passiva). Rolou mais de 6px para baixo: a pilha ganha `is-recolhido`; rolou mais de 6px para cima ou chegou ao topo: sai. Com o leque aberto, a classe não entra.
- `src/styles/ds-celular-d521.css`: `.mk-dial.is-recolhido .mk-dial__base` desce 120px e some, sem toque; com `prefers-reduced-motion`, só some.

## Testes

- Novo `tests/smoke/botoesSomemAoRolarD549.test.jsx` (R1 a R4).
- `acoesJuntoDoNovoD522` e `pesquisaNoTecladoD530` (T2) passam a esperar o recolher.

## Paridade (R14)

Site no celular, app do iPhone e do Android: o mesmo componente. No computador não há pilha flutuante.

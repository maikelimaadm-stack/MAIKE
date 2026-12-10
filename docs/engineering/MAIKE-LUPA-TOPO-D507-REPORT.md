# MAIKE-LUPA-TOPO — a busca da lista vira a lupa do topo (D-PROD-507)

**Data:** 2026-12-10

## O que mudou
- `src/lib/mobileShellContext.jsx`: `usePublishBuscaDaTela` — a lista publica a lupa (aberta, ativa, toque).
- `src/Layout.jsx`: a lupa no cabeçalho do celular, antes do ⚡ (`magnifyingglass` na barra do iPhone).
- `src/components/cadastro/base1/CadastroListaChrome.jsx`: no celular o campo só aparece depois do toque ou com uma busca aplicada; "Cancelar" limpa e fecha.
- `src/styles/base1-design-ajustes.css`: o "Cancelar" em texto, à direita do campo.
- Testes: novo `lupaNoTopoD507` (P1–P5); L1 (D-491) e B1 (D-447) passam a abrir o campo pela lupa.

## Como chega ao iPhone
Pela atualização automática: a barra do sistema já mostra os botões do topo. Não precisa de build.

## Paridade (R14)
Igual no app do iPhone, no Android e no site no celular. Computador e tablet sem mudança.

## Limite
No iPhone, o toque vindo da barra do sistema põe o foco no campo, mas o teclado pode só subir quando o campo for tocado (regra do navegador do aparelho).

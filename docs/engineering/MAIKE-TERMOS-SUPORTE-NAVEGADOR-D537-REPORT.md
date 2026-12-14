# D-PROD-537 — Termos, Privacidade e Suporte abrem como página web

**Data:** 2026-12-11

## Pedido

Os itens Termos, Privacidade e Suporte abriam "tudo meio junto" dentro do app. O proprietário quer profissional: cada um numa linha de lista agrupada (ícone de contorno, título, › no fim) e, ao tocar, a página pública abre como página web, no navegador interno do sistema, e fechar volta ao menu.

## O que mudou

| Onde | Antes | Depois |
|---|---|---|
| Folha da conta (celular, grupo "Ajuda") | navegava para a rota dentro do app e fechava a folha | abre a página pública no navegador interno do sistema (site: aba nova); a folha fica aberta e fechar o navegador volta a ela |
| Menu da conta (computador, grupo "Ajuda") | navegava para a rota dentro do app | abre a página numa aba nova; › no fim das três linhas |
| Rodapé da tela de entrada | link comum, carregava a página dentro do app | abre a página pública do mesmo jeito (também "Excluir conta") |
| Endereço no app | — | `SITE_OFICIAL` (`https://www.makgestao.com`) + caminho, porque a origem do app é a do pacote |

## Arquivos

- `src/lib/nativo/abrirPaginaPublica.js` (novo): `abrirPaginaPublica` e `enderecoDaPaginaPublica`
- `src/Layout.jsx` (folha da conta e menu do computador)
- `src/components/common/FolhaDeMenu.jsx` (linha com `ficaAberta`)
- `src/components/auth/NativeLoginForm.jsx` (rodapé)
- `tests/smoke/paginaPublicaNavegadorD537.test.jsx` (novo) e `tests/smoke/contaDoCelularD495.test.jsx` (C1b)
- `config/paridade-app-site.json` (a função nova pergunta pela plataforma, com o motivo do aparelho)
- `docs/engineering/DECISIONS.md`, `docs/engineering/CURRENT-STATE.md`

## Build do app

iOS: não precisa (o navegador interno já está no pacote, D-PROD-461). Android: o plugin do navegador interno entra no próximo build (o `cap sync` do CI o registra); até lá, a página abre no navegador do aparelho.

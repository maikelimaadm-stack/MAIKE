# MAIKE-MENU-CONDICAO — pop-up do sistema na condição do filtro (D-PROD-505)

**Data:** 2026-12-10

## O que mudou
- `ios/App/App/MenuNativo.swift` (novo): pop-up do sistema preso a um retângulo da página, com marca e grupos.
- `ios/App/App/NavegacaoNativa.swift`: método `abrirMenu`; `recursos` responde `menu: 1`.
- `ios/App/App.xcodeproj/project.pbxproj`: o arquivo novo entra no projeto.
- `src/lib/nativo/abasNativasIos.js`: lê `menu` e expõe `abrirMenuNativo`.
- `src/lib/nativo/menuDoSistema.js` (novo): descreve as opções e o botão; `null` quando o sistema não abre.
- `src/components/cadastro/base1/FiltrosRapidos.jsx`: o botão de condição usa o pop-up do sistema; sem ele, a lista da página.
- `tests/smoke/menuDoSistemaD505.test.js` (novo): M1–M4.

## Como chega ao iPhone
A página chega pela atualização automática e continua com a lista dela até o build novo (Codemagic, M2) ser instalado.

## Paridade (R14)
Mesmas opções, ordem e ação em todos os lugares; só o desenho do pop-up é do aparelho.

## Limite
O pop-up não foi aberto num iPhone aqui: o teste no aparelho fica para o build.

# Ícones do MAIKE (D-PROD-565)

Regra do proprietário: **"o ícone tem que condizer com o que realmente é"**.

## Um lugar só

Todo ícone do sistema vem de [`src/lib/icones/iconesDoSistema.js`](../../src/lib/icones/iconesDoSistema.js). Ele liga cada
conceito ao desenho da web/Android (Lucide, o do shadcn) e ao símbolo do iPhone (SF Symbols). Tela nova não importa
ícone do `lucide-react` para módulo, ação ou status: usa o mapa central. Conceito novo entra no mapa primeiro.

## Onde vai ícone

| Lugar | Ícone? | Mapa |
| --- | --- | --- |
| Módulos do menu principal | Sim, um por módulo, sem repetir | `ICONE_DO_MODULO` |
| Ações padrão (novo, salvar, editar, excluir, filtrar, voltar…) | Sim, sempre o mesmo em todo o sistema | `ICONE_DA_ACAO` |
| Status (sincronizado, erro, vencido, pendente…) | Sim; a cor vem do tom, não do ícone | `ICONE_DO_STATUS` |
| Abas da barra de baixo do celular | Sim (padrão Apple de barra de abas) | `ICONE_DA_ABA` |
| Peças dos controles (seta da lista, ✓ da escolha, anterior/seguinte, alça de arrastar) | Sim, o desenho do próprio controle | `ICONE_DO_CONTROLE` (D-PROD-570) |
| Telas e submenus | **Não. Só texto** | — |

## Os módulos

| Módulo | Web/Android | iPhone | Por quê |
| --- | --- | --- | --- |
| Mapa | `Map` (mapa dobrado) | `map` | é o mapa da fazenda |
| Manejo | `IconeGado` (o boi do mapa) | — | são os animais; o iPhone não tem símbolo de gado |
| Suporte do Mapa | `Boxes` | `shippingbox` | estoque e cadastros de apoio |
| Gestão Rural | `Banknote` | `banknote` | é o financeiro |
| Patrimônio e Frota | `Truck` | `truck.box` | máquinas e veículos |
| Módulos criados | `Blocks` | `puzzlepiece.extension` | peças que a pessoa montou no MAK Studio |
| Administração | `Settings` | `gearshape` | configurações |

`sf: null` quer dizer que o iPhone não tem um símbolo que condiz. Nesse caso o app usa o desenho da página e nunca um
símbolo "parecido".

## Como usar

- Web: `ICONE_DA_ACAO.salvar.web`, `iconeDaAcao("excluir")`, `iconeDoStatus("vencido")`, `iconeWebDoModulo(id)`.
- iPhone (pontes de `src/lib/nativo/*`, `data-topo-simbolo`, menus): `sfDaAcao("filtrar")`, `sfDaAba(id)`.
- Menu (`src/lib/menuConfig.js`): o `icon` do módulo é o nome do componente do mapa (`nomeDoIcone`). Os testes
  conferem que os dois batem.

## Fora desta regra

Os desenhos do próprio mapa (camadas, marcadores, ícones de lote por categoria) seguem o catálogo do mapa
(`src/assets/icones/`), que tem regra própria.

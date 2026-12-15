# Relatório: modo 3D do Mapa Geral (D-PROD-584)

**Data:** 2026-12-15 · **Branch:** `claude/mapa-3d` · **Decisão:** [D-PROD-584](./DECISIONS.md)

## Pedido

"PRECISO IMPLEMENTAR A VISUALIZAÇÃO 3D DO MEU MAPA NO MEU SISTEMA" e depois "VAMOS FAZER PARA AS 3 PLATAFORMA OK". O 3D é só para ver; editar e mover lote ficam no mapa de hoje.

## O que mudou

| Onde | Mudança |
|---|---|
| `src/lib/mapa3d/cenaDo3D.js` | A cena do 3D (pastos, linhas, nomes com cabeças, câmera) e o pasto do toque. Dado puro, igual nos três. |
| `src/lib/mapa3d/mapa3d.js` | Onde o 3D roda (plugin `Mapa3D` no app, navegador no site), se há internet, abrir e fechar o 3D nativo. |
| `src/lib/mapa3d/mapa3dWeb.js` | O mapa 3D do site com a biblioteca `maps3d` da Maps JavaScript API. |
| `src/components/mapa/Mapa3D.jsx` | A tela 3D (tela cheia, voltar à esquerda, Esc fecha); fecha sozinha se a internet cai. |
| `src/pages/MapaGeral.jsx` · `src/styles/mapa-geral.css` | Botão "Ver em 3D" na coluna de botões; toque no pasto abre o detalhe de sempre. |
| `src/lib/icones/iconesDoSistema.js` | `ICONE_DA_ACAO.ver3d` (Lucide `Rotate3d`, SF Symbol `view.3d`). |
| `android/…/Mapa3DPlugin.java` · `Mapa3DTela.java` · `res/layout/mapa_3d.xml` | O 3D nativo do Android (Maps 3D SDK) por cima da página, com o voltar do sistema. |
| `android/app/build.gradle` · `AndroidManifest.xml` · `MainActivity.java` | Dependência `play-services-maps3d`, a chave do 3D (a mesma do mapa) e o registro do plugin. |
| `ios/App/App/Mapa3D.swift` · `NavegacaoNativa.swift` · `project.pbxproj` | O 3D nativo do iPhone (pacote `GoogleMaps3D`, tela SwiftUI), o registro do plugin e o mínimo iOS 16. |
| `config/paridade-app-site.json` | `mapa3d.js` entra na lista do que pergunta pela plataforma (R14). |

## Internet

O 3D precisa de internet nos três. Sem sinal o botão avisa e não abre; se a internet cai com o 3D aberto, ele fecha e o mapa de sempre volta. Não há cache do 3D para usar sem internet: os SDKs não oferecem e as regras do Google não permitem guardar o 3D.

## O que o proprietário precisa fazer

- No Google Cloud, ligar "Maps 3D SDK for iOS" na chave do iPhone e "Maps 3D SDK for Android" na chave do Android. O site já usa a Maps JavaScript API.
- Gerar build novo do iPhone (Codemagic) e do Android.

## Verificação

- `tests/smoke/mapa3dD584.test.js` (M1–M7) e `tests/smoke/nativoIosPadraoD564.test.js` (agora iOS 16).
- `npm run verify:all`.
- CI: compilação do iPhone (`app-ios-compila.yml`) e do Android (`app-android.yml`) conferem o código nativo e os pacotes do 3D.

## O que ficou de fora

Pontos de referência no 3D e qualquer edição no 3D.

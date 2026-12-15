# Relatório — tirar o modo 3D do Mapa Geral (D-PROD-585)

**Branch:** `claude/tirar-3d` · **Desfaz:** PR 682 (D-PROD-584)

## O que foi pedido
Voltar o sistema a como era antes do 3D, nas três plataformas ("desconsidre as alterações e volte a sem ser esse 3d ok").

## O que mudou
- `git revert -m 1` do merge da PR 682 (016d1b7); nada entrou na `main` depois dela, então o revert é limpo.
- Site: sai o botão "Ver em 3D" do Mapa Geral, `Mapa3D.jsx`, `src/lib/mapa3d/*` e o ícone `ver3d`.
- Android: saem `Mapa3DPlugin.java`, `Mapa3DTela.java`, `layout/mapa_3d.xml`, os desenhos do 3D, a dependência `play-services-maps3d`, a chave do 3D e o `tools:overrideLibrary` do AndroidManifest; o registro do plugin sai do `MainActivity`.
- iPhone: saem `Mapa3D.swift`, o pacote `GoogleMaps3D` e o registro em `NavegacaoNativa.swift`; o mínimo volta ao iOS 15.
- `config/paridade-app-site.json`, `docs/ios-cara-nativa.md` e os testes voltam ao que eram.
- `DECISIONS.md`: a D-PROD-584 fica como histórico e a D-PROD-585 registra a retirada.

## Consumo do Google
O 3D só carregava quando alguém tocava no botão. O mapa de todo dia é o do Google (cobrado por abertura); a Map Tiles API só entra como reserva do satélite no site quando o mapa do Google falha.

## Depois do merge
- Build novo do iPhone e do Android para o app instalado perder o 3D.
- No Google Cloud, "Maps 3D SDK for iOS" e "Maps 3D SDK for Android" podem ser desligados.

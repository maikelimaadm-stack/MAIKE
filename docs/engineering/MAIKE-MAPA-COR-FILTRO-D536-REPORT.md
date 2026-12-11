# MAIKE — Cor em lote, códigos em ordem natural, filtro por responsável e ruas/satélite lembrado (D-PROD-536)

**Decisão:** D-PROD-536 · **Data:** 2026-12-11 · **Branch:** `claude/cfg-mapa-cor-responsavel-satelite` · **Migration:** nenhuma · **Tipo:** configuração (lógica/dados), sem mudança visual

## Problema

1. "Definir cor" em lote no Cadastro de Áreas gravava `coordenadas: { coords: a.coordenadas.coords || [] }`. Registro sem coords carregadas gravava geometria vazia (o servidor grava `coordenadas` inteiro: apagava o desenho do pasto), e sem a versão vista.
2. "Reatribuir códigos" no Cadastro ordenava por nome sem ordem natural ("PASTO 10" antes de "PASTO 2") e não conferia colisão com área fora da seleção antes de mandar.
3. O filtro "Responsável" do Mapa Geral olhava só `responsavel` (o nome do primeiro); a tarefa tem até 10 responsáveis.
4. Ao carregar as preferências, o Mapa Geral forçava satélite e ignorava o `mapType` salvo: ruas/satélite nunca era lembrado.

## Correção

- `src/lib/maplibre/selecaoAreasMapa.js` — `buildColorBatchPayload`: só a cor quando a área não tem o desenho gravado inteiro (sem coords, vazio ou algum vértice ilegível). Com o desenho inteiro, ele volta exato (cópia do JSON gravado, mesmo formato de vértice, demais chaves preservadas), só com `coordenadas.cor` nova e com `versao_esperada` (`versaoVista`). `planRenumeracao` passa a ordenar em ordem natural (`numeric`). A seleção no mapa (`SelecaoAreasMapa`) usa os mesmos dois e ganha o mesmo.
- `src/components/mapa/cadastro/AcoesEmLoteAreas.jsx` — cor usa `buildColorBatchPayload`; códigos usam `planRenumeracao` com a lista inteira (`todasAreas`, nova prop) e param antes de gravar se colidirem.
- `src/pages/MapaCadastro.jsx` — passa a lista inteira da tela (cache `["areas", empresa, "cadastro"]`) para "Reatribuir códigos".
- `src/domain/mapa/mapaGeralDerivados.js` — filtro e opções por id do usuário: `responsaveis` (servidor), `responsaveis_ids` (cópia sem internet) ou `responsavel_id`; tarefa sem id fica com o nome, como antes. A tarefa entra se qualquer responsável dela estiver no filtro. A preferência salva pelo nome continua valendo. Uma opção por usuário (homônimos separados), nome como rótulo. `MapaFiltrosAvancados.jsx` já usa `valor`/`rotulo`: não mudou.
- `src/lib/mapaGeralFiltrosStorage.js` — `tipoDeMapaSalvo` (salvo válido, ou satélite).
- `src/pages/MapaGeral.jsx` — ao carregar a preferência, `setMapType(tipoDeMapaSalvo(salvo))`: estado e mapa base.

## Testes

- Novo: `tests/smoke/mapaCorFiltroD536.test.jsx` (9 casos: COR-01/02, REN-01/02, RESP-01/02, TIPO-01).
- Rodados: o novo + `maplibreSelecaoAreasMapa`, `g1AreasCadastroCorrecoes`, `mapaFiltrosPorAba`, `g3MapaGeralDerivados` (69 testes, verdes); e 102 arquivos de mapa/cadastro (1061 testes; 1 teste do bebedouro passou do tempo sob carga e passou sozinho). ESLint limpo nos arquivos mudados.

## Fora

- Área sem desenho carregado cuja geometria no servidor tem `coordenadas.cor`: só `cor` é gravada e o mapa continua pintando pela `coordenadas.cor` antiga. Gravar só a cor dentro de `coordenadas` exigiria o servidor mesclar o campo (mudança de backend).

# MAIKE-INICIO — tela Início com gráficos e 5 abas (D-PROD-504)

**Data:** 2026-12-09 · **Decisão:** D-PROD-504

## Pedido

O proprietário pediu 5 menus, o primeiro uma tela inicial "onde mostra tudo", com gráficos de categorias e de estoque
e sem ícones genéricos. Aprovou o desenho com gráficos e pediu para começar.

## O que mudou

- `src/pages/Inicio.jsx` (nova) e `src/domain/inicio/resumoInicio.js` (as contas, sem rede): seis cartões — Rebanho
  (total, variação do mês, linha dos 30 dias), Rebanho por categoria, Ocupação dos pastos, Estoque, Peso projetado e
  Hoje. Um bloco com leitura 403 some.
- `src/apis/movimentacoes-mapa` e `src/apis/lotes`: `consultarSaldosRebanhoServidor` para `GET /rebanho/saldos`
  (rota que já existia, sem uso na tela até agora).
- `src/Layout.jsx`: Início primeiro na barra de baixo, na barra lateral do tablet e no menu do computador; sempre
  liberada; título "Início" no cabeçalho. `src/lib/nativo/abasNativasIos.js`: símbolo `house` no iPhone.
- `src/styles/inicio-d504.css` (novo) e `.mk-tabbar` com 5 colunas.
- Abertura: `openingPage: "Inicio"` em `src/pages.config.js` e `config/mapa-manejo-scope.json`; `src/App.jsx` manda a
  raiz para ela; `gate:product-scope` confere. `mainPage`/`primarySurface` continuam `MapaGeral`.

## Conferido

- Local (393×852, 900×1100 e 1440×900, claro e escuro): a tela abre em `/inicio`; as abas trocam entre Início e Mapa;
  com dados de exemplo os gráficos ficam como no desenho aprovado; com os dados locais (sem rebanho) cada cartão diz
  que não há dado.
- `npm run verify:all` (o `test:backend` local falha só por falta de banco, como sempre).

## Limite

- A linha dos 30 dias lê 7 datas (uma a cada 5 dias), não os 30 dias.
- A fazenda sem o rebanho novo mostra 0 cabeças.

## Próximas

Janelas no modelo do iPhone; formulário em cartões; gestos e puxar para atualizar; avisos e abas; tema escuro.

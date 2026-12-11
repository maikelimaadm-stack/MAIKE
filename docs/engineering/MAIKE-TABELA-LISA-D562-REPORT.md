# MAIKE — Tabela lisa no celular (D-PROD-562)

**Data:** 2026-12-11 · **Tipo:** visual (sem configuração, sem migration)

## Pedido

"Minha tabela tá bugada ela não desce lisinha" — depois da D-PROD-559.

## Causa

A trava de sentido (`src/lib/nativo/rolagemNumSentido.js`) ouvia a rolagem da grade e, a cada evento, voltava o outro eixo para a posição do começo do toque. Isso acontecia também ao descer (voltava o `scrollLeft`) e durante o embalo depois que o dedo saía da tela. No iPhone e no Android, escrever a posição pelo código durante a rolagem freia o embalo, e a descida ficava aos trancos.

## Correção

- A trava só age num arrasto para o lado, e só enquanto o dedo está na tela: segura o `scrollTop` para a grade não subir nem descer.
- Descer, subir e o embalo ficam 100% nativos: o código não escreve nenhuma posição.
- O timer de 300 ms que soltava a trava saiu (também resolve o caso de um timer antigo soltar a trava de um toque novo).

## Topo da Minha conta

Pedido: "como clico no meu botão usuário ele fica lá em cima como mapa geral". A Minha conta não está no menu; o título do topo caía no padrão "Mapa Geral" (celular, tablet e barra nativa do iPhone, que copia o topo da página). Agora `TELAS_FORA_DO_MENU` dá o nome certo ("Minha conta"). Só o nome muda: as permissões continuam olhando apenas para as telas do menu (`currentMenuPage`).

## Plataformas

App iPhone, app Android e site no celular usam o mesmo arquivo. Chega pela web; não precisa de build novo do app.

## Testes

`tests/smoke/telaParadaNoTecladoD559.test.jsx`, bloco T7: arrasto para o lado segura a grade; descendo, nada é corrigido; depois que o dedo sai, nada é corrigido; o arquivo não usa timer nem escreve `scrollLeft`. Bloco T8: o topo da Minha conta.

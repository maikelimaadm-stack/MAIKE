SPEED DIAL DO MAPA · branch claude/speed-dial-mapa · D-PROD-449

# O "+" do Mapa Geral com o mesmo botão flutuante dos cadastros (D-PROD-449)

## Pedido

O proprietário, depois da D-PROD-448: "os botões de + etc., efeitos do speed dial etc. não estão iguais".

## O que foi conferido

Capturas a 390 px de dois botões lado a lado, aberto e fechado:
- o "+" do editor do mapa;
- o botão flutuante dos cadastros (`.mk-dial`, D-PROD-446).

| | Cadastros | Mapa (antes) |
|---|---|---|
| Botão | verde `#3fd95f`, sombra verde, encolhe ao toque | verde `#3fbf5f`, sombra cinza |
| Aberto | preto, o + gira até virar ✕ | ✕ trocado de repente, botão verde |
| Opções | etiqueta branca arredondada, botão branco de 44 px | etiqueta preta quadrada, botão de 52 px |
| Entrada | uma a uma, com mola | de uma vez |
| Fundo | véu leve com desfoque | preto a 80 % |

## O que foi feito

- O "+" do editor do mapa (Área, Ponto, Linha) passa a ter o desenho e os efeitos do botão flutuante dos cadastros:
  - mesmas etiquetas e botões redondos;
  - a subida uma a uma;
  - o véu com desfoque;
  - o + girando até virar ✕, com o botão preto.
- O "+" do Mapa Geral e a pílula "Nova tarefa" ficam com o mesmo verde e a mesma sombra.
- Depois da mudança, a captura do mapa ficou igual à dos cadastros: mesmas etiquetas, véu, ✕ preto e a subida em sequência.

## O que NÃO foi feito, e por quê

- O botão continua na coluna da direita do mapa, acima de Atualizar, Localizar e Mover, e com o tamanho único dos botões do mapa. O canto da tela, onde fica o botão dos cadastros, já é dessa coluna no mapa.
- No computador, as opções abrem sem escurecer o mapa, como antes (D-PROD-405).

## Testes

- `tests/smoke/speedDialMapaD449.test.jsx` (S1 a S3).
- Os testes do editor (D-PROD-385, 402, 405 e 408) continuam passando.
- Smoke inteiro.

## Para conferir

1. No celular (app ou site), Mapa Geral, aba Pastos: tocar no "+" e depois no "+" do editor.
2. As opções Área, Ponto e Linha sobem uma a uma, com etiqueta branca; o fundo escurece de leve; o + gira e vira um ✕ preto.
3. Comparar com o + de um cadastro (ex.: Naturezas Financeiras no celular): o mesmo jeito.

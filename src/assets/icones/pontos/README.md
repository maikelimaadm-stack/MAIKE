# Moldura independente dos pontos

`redondo.js` compõe cocho e depósito sobre um círculo branco com contorno
`#94a3b8` e ponteira preenchida, padronizada com a dos lotes. Não há sombra. A espessura equivale a 5% do diâmetro externo.
O `viewBox`, o tamanho natural e `ENCAIXE_FIGURA` anteriores são preservados:
o desenho do recipiente, o preenchimento e os indicadores não mudam de lugar.

- `COR_BORDA_REDONDO` controla contorno e ponteira.
- `REDONDO_ORIGINAL_SVG` guarda a moldura utilizada na montagem.
- `montarPontoRedondo` insere a figura, preservando suas proporções.
- `../cocho-descoberto.js` e `../deposito-sal.js` conservam os desenhos internos.

Os subícones dos detalhes continuam sem moldura. Não altera o cálculo do nível,
o tamanho externo, a posição do mapa, o selo ou o farol. Imagens completas
personalizadas no cadastro continuam sendo respeitadas.

`../molduraMapa.js` é a fonte única da cor e da ponteira (SVG e reserva do canvas).
A reserva sem figura também tem interior branco: a cor do cadastro não preenche
mais o fundo de azul/verde quando a imagem está ausente ou falha.

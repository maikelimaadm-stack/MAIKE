# Testes visuais: imagens de referência das telas (D-PROD-690)

Toda PR que mexe em tela, componente ou CSS compara as telas com as imagens de `tests/visual/referencias`. Mudou um botão sem querer, o check `visual / telas` fica vermelho e mostra antes, depois e a diferença.

## O que é comparado

- **Telas** (`tests/visual/telas.spec.mjs`): uma de cada tipo: entrada, Início, Mapa, lista (produtos), formulário (lançamento), compra com produtos nas duas portas (entrada do Estoque e Financeiro) e configurações. São poucas de propósito: quem protege as peças são os componentes.
- **Componentes** (`tests/visual/componentes.spec.mjs`): cada quadro do Design Lab, mais o campo com erro, a janela, o menu e o menu da conta abertos.
- **O botão do MAK IA** (`tests/visual/botaoMakIa.spec.mjs`): na lista do celular e no mapa ele não cobre nem fica atrás de outro botão; cada um é tocado de verdade. Nas outras telas ele fica escondido (`comMakIa`, em `telaDeTeste.mjs`).
- **Tamanhos e temas** (`playwright.config.mjs`): celular 390×844 e computador 1366×768, no claro e no escuro; tablet 820×1180 no claro, só telas.
- As telas também não podem ter rolagem lateral nem erro de JavaScript.
- **Larguras** (`tests/visual/larguras.spec.mjs`, sem imagem): as telas em 17 tamanhos, dos dois lados de cada corte do sistema e com o celular deitado. Nenhum controle pode ficar fora do alcance, e girar o aparelho no meio de um lançamento não pode perder o digitado nem esconder o Salvar.

Os dados são de uma fazenda inventada (`tests/visual/servidorSintetico.mjs`), a hora é parada e nada sai para a internet.

## Ficou vermelho. E agora?

1. No check, abra a execução e baixe o artefato `visual-relatorio`. O `index.html` mostra antes, depois e diferença.
2. **Não era para mudar:** corrija o código.
3. **Era para mudar:** traga as imagens novas, **olhe cada uma**, e mande na mesma PR. Elas ficam no artefato `visual-imagens-novas` e também numa branch avulsa, que só tem as imagens:

   ```bash
   git fetch origin visual/imagens-<número da PR>
   git checkout FETCH_HEAD -- tests/visual/referencias
   ```

   A pasta `diferencas` da mesma branch traz a imagem que saiu e a diferença marcada: comece por ela quando a tela não devia ter mudado.

   Depois do merge, apague a branch avulsa. Ela nunca é mergeada.

   Diga na PR quais telas mudaram e por quê. Imagem nova sem explicação é o mesmo que não ter teste.

## Regras

- **As imagens nascem na CI, nunca no computador de alguém.** Letra e suavização mudam de uma máquina para outra. O contêiner é fixo e tem a mesma versão do pacote `@playwright/test` (conferido por `tests/smoke/testesVisuaisD690.test.js`).
- Trocar a versão do Playwright troca o navegador: é uma PR só disso, com as imagens geradas de novo.
- Componente novo do design system ganha um quadro no Design Lab e a linha dele em `componentes.spec.mjs`.
- Tela só entra na lista `TELAS` se for de um tipo que ainda não está lá, com o texto que prova que os dados chegaram.
- **Troca de visual planejada:** o vermelho é esperado. Termine a mudança, traga as imagens uma vez só e revise tudo junto; não precisa aprovar a cada ajuste.
- Imagem de algo que abre (menu, janela) espera o movimento acabar (`esperarMovimento`).
- Tela comprida abre alta o bastante para não rolar, e a foto sai do começo (`telaAlta`, `voltarAoComeco`).
- A folga é de 20 pixels por imagem (1% no mapa). Não aumente para calar um teste que falha às vezes: descubra o que está se mexendo.
- Continua valendo a R15 e a R16: esta prova é do navegador. O iPhone e o Android de verdade são conferidos no aparelho.

## `!important`

`gate:css-importante` conta as declarações com `!important` em `src/`. O número só desce (`config/css-importante.json`). Quando descer, baixe o limite na mesma PR.

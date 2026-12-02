# Tela presa no lugar (D-PROD-422)

**Data:** 2026-12-02 · **Decisão:** [D-PROD-422](./DECISIONS.md)

## Relato

No APK de teste, o proprietário viu telas "para cima", em posições diferentes, que às vezes voltavam ao normal, e mapas sumindo.

## Diagnóstico

- **Parte nativa do APK:** igual à do APK de teste anterior (mesmos componentes desde a D-PROD-399).
- **Telas entre os testes 62 e 63:** nenhuma mudança de estilo nem de layout geral.
- **Causa encontrada:** a raiz da página (`html`, `body`, `#root`) tem `overflow: hidden`, mas pode ser rolada por código. O teclado levando um campo para a vista, ou um `scrollIntoView` de formulário, desloca a raiz, e ela não volta. A tela inteira sobe. No app, o mapa nativo do Google fica atrás da página, preso onde foi criado: com a página deslocada, o buraco transparente sai de cima dele e o mapa "some".
- **Reprodução no navegador:** `scrollIntoView` num campo abaixo deixou `#root.scrollTop = 900`, com o mapa a −900 px.

## Correção

`src/lib/app/telaPresa.js`, ligado em `src/main.jsx`:

- a raiz volta ao zero no quadro seguinte a qualquer rolagem dela;
- com um campo de texto em uso, espera o campo perder o foco ou o teclado fechar, para o teclado ainda poder mostrar o campo;
- confere de novo ao voltar para o app;
- os painéis internos rolam como antes.

**Conferido no navegador:** sem campo em uso, a raiz fica em 0. Com o campo em uso, fica deslocada (900). Quando o campo é solto, volta a 0.

## Testes

`tests/smoke/telaPresaD422.test.js`: TP1 (regra) e TP2 (guarda, painel interno livre).

## Entrega

Só frontend. Chega ao APK de teste já instalado pela atualização automática; não precisa de APK novo.

# Telas no lugar no celular (D-PROD-422)

**Data:** 2026-12-02 · **Decisão:** [D-PROD-422](./DECISIONS.md)

## Relato

No APK de teste e no Chrome do mesmo celular, algumas telas ficavam "para cima", fora do lugar, e às vezes voltavam ao normal. O mapa sumia. Alguns módulos apareciam certos, outros não.

A foto do Mapa Geral mostrava:

- só a barra Lotes · Pontos · Tarefas;
- o botão Mover encostado nela (o lugar dele é embaixo, à direita);
- os outros botões sumidos e o resto da tela vazio.

## Diagnóstico

1. **Parte nativa do APK:** igual à do teste anterior. A diferença entre os testes 62 e 63 não mexe em layout.
2. **Primeira hipótese, a raiz rolada:** o teclado ou um `scrollIntoView` podem rolar `html`, `body` e `#root`, mesmo com `overflow: hidden` (reproduzido no Chromium). A correção foi para o TESTE 65, mas o proprietário viu o mesmo defeito. Ela fica como proteção.
3. **O telefone:** o defeito também aparece no Chrome do celular, e o WebGL do aparelho funciona (teste do cubo).
4. **Com a conta do proprietário** (autorizada por ele), num navegador com tamanho de celular, o mapa abre certo, com e sem o mapa do Google, inclusive indo a outra tela e voltando.
5. **A foto reproduzida:** forçando a altura da casca do app (`h-[100dvh]`) para um valor pequeno, a tela fica igual à foto. A unidade `dvh` do navegador vinha errada de vez em quando naquele celular. As telas que usam `dvh` quebravam, e as outras não. Isso bate com "alguns módulos certos, outros não".

## Correção

- `src/lib/app/alturaDaTela.js`: mede a altura da página e grava `--mk-dvh` (1% dela, em px). A medida é refeita ao mudar de tamanho, ao girar o aparelho, ao voltar para o app e ao abrir.
- Todos os `Ndvh` do `src/` (casca, folhas, detalhes do pasto, cadastro, login) viraram `calc(N * var(--mk-dvh, 1dvh))`.
- `src/lib/app/telaPresa.js`: a raiz da página volta ao zero quando é rolada por código.

**Conferido:** com a casca quebrada e a medida nova, a casca volta a 658 de 658 px, e o botão de baixo volta para baixo (y = 468, igual à tela sadia).

## Testes

- `tests/smoke/alturaDaTelaD422.test.js`: AT1, AT2 e AT3 (nenhum `dvh` solto).
- `tests/smoke/telaPresaD422.test.js`: TP1 e TP2.

## Entrega

Só frontend. Chega ao APK de teste instalado pela atualização automática e ao site no deploy. Falta a confirmação no celular do proprietário.

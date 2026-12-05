SEM ZOOM NO CAMPO · branch claude/bold-hypatia-xvovry · D-PROD-450

# Sem zoom ao digitar no celular (D-PROD-450)

## Pedido

O proprietário: "no mobile, textos etc., quando vou digitar, ele fica dando zoom no campo, e não pode".

## Causa

O celular aumenta a tela sozinho quando a letra do campo tocado é menor que 16 px. Os campos do sistema usam letra de 13 a 15 px, seguindo o desenho Base1. A etiqueta `viewport` do `index.html` permitia zoom, e por isso a tela aproximava a cada campo tocado.

## O que foi feito

- `index.html`: a etiqueta `viewport` passa a `width=device-width, initial-scale=1.0, maximum-scale=1, user-scalable=no`.
- `apps/admin/index.html`: a mesma regra no painel do proprietário.

O app abre o mesmo `index.html`, então a correção vale igual para o app e para o site no celular. Ela chega ao app oficial pela atualização automática, sem APK novo.

## O que NÃO foi feito, e por quê

- A letra dos campos não foi aumentada para 16 px. Isso mudaria o desenho de todos os formulários, que acabaram de ser padronizados (D-PROD-447 e D-PROD-448).
- O ajuste nativo de zoom do Android não foi mexido. Ele precisaria de APK novo, e a etiqueta `viewport` já resolve.

## O que continua igual

- O mapa aproxima e afasta com dois dedos, porque usa o próprio gesto.
- No computador, o zoom do navegador (Ctrl +) funciona.
- O ajuste de tamanho de fonte do próprio celular continua valendo (D-PROD-175).

## Testes

- `tests/smoke/semZoomNoCampoD450.test.js`: Z1 confere o sistema e Z2 o painel do proprietário.
- A conferência final é no celular de verdade: o simulador do navegador não reproduz esse zoom.

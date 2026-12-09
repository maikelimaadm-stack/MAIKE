# MAIKE-LOJA-IPHONE — pronto para a loja do iPhone (D-PROD-500)

**Data:** 2026-12-09 · **Decisão:** D-PROD-500

## Missão

Deixar o MAK Gestão pronto para a loja do iPhone, a pedido do proprietário: tudo o que depende do código no repositório, e
o resto num guia passo a passo.

## O que mudou

| Item | Arquivo |
|---|---|
| Política de privacidade pública | `public/privacidade.html` |
| Página de suporte pública | `public/suporte.html` |
| Links para as duas na tela de entrada | `src/components/auth/NativeLoginForm.jsx` |
| Só iPhone | `ios/App/App.xcodeproj/project.pbxproj`, `ios/App/App/Info.plist` |
| Guia da publicação | `docs/engineering/LOJA-IPHONE-GUIA.md` |
| Teste | `tests/smoke/lojaIphoneD500.test.js` |

## Conferido

- As duas páginas abertas no navegador do celular, claras e escuras; a tela de entrada com os dois links.
- Levantamento: o app não tem cadastro aberto (conta só pelo administrador); nenhum pacote de anúncio, medição ou
  rastreamento; o assistente de inteligência artificial fica desligado no iPhone (D-PROD-461).

## Como chega ao iPhone

As páginas e os links chegam pela atualização automática. "Só iPhone" é nativo: entra no próximo build do Codemagic.

## Limite

A conta de demonstração do revisor e as fotos da tela dependem de dados de demonstração em produção, que só entram com
a autorização do proprietário.

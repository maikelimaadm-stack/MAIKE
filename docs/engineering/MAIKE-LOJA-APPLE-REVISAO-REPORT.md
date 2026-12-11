# Loja da Apple: conferência para o envio à revisão (2026-12-11)

Pedido do proprietário: publicar o app do iPhone na App Store hoje. Esta missão confere o que a Apple exige e corrige o
que faltava na configuração. O visual não muda.

## Conferido e OK

| Item | Situação |
|---|---|
| Exclusão de conta no app (5.1.1(v)) | Conta > Minha conta > Excluir minha conta (D-PROD-512). Migrations `20261217100000_excluir_conta` e `20261217200000_dono_organizacao` aplicadas em produção |
| Privacidade, termos e suporte | Na tela de entrada e, depois de entrar, no grupo Ajuda da folha da conta |
| Entrar com a Apple | Não se aplica: só usuário e senha, sem login de terceiros e sem cadastro público |
| Compras no app (3.1.1) | Nenhuma compra, plano ou assinatura no app |
| Textos de permissão | Localização em uso, câmera, fotos e microfone no `Info.plist`, todos usados |
| Manifesto de privacidade | `PrivacyInfo.xcprivacy` no pacote, sem rastreamento |
| 4.2 (não é só um site) | Telas no pacote, barra e topo do sistema, mapa nativo, banco local offline, sensores |
| Ícone e abertura | Ícone 1024x1024 sem transparência; tela de abertura válida |
| Depuração | Desligada no Release; sem exceção de ATS |
| Codemagic | Envia o build ao App Store Connect; não envia para revisão (o envio é do proprietário) |
| Conta demo | Organização "Fazenda Demonstração" existe em produção |

## Corrigido

- `src/pages/legais/ExcluirConta.jsx`: a página pública dizia que a exclusão "está sendo incluída no aplicativo" e
  dava um caminho que não existe. Agora traz o caminho real e o caso do dono da organização.
- `docs/app-review-notes-ios.md`: notas ao revisor com o caminho da exclusão de conta, o caso da conta demo (dono da
  organização), onde ficam privacidade, termos e suporte, e a lista do que conferir antes de enviar.

## Fica com o proprietário (App Store Connect)

Versão 1.0, capturas de iPhone e iPad, credenciais da conta demo, rótulo de privacidade, URL de privacidade e de
suporte, notas ao revisor, escolha do build e o envio para revisão.

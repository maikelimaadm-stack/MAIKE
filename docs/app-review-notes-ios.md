# App Review Notes: MAK Gestão (iOS)

Texto para colar no campo Notas do App Store Connect (em inglês).

---

MAK Gestão is a farm and livestock management app for ranch businesses in Brazil (B2B). It covers a map of pastures and areas, herd records, inventory, equipment and asset records, and financial entries. The interface is in Brazilian Portuguese.

Login is required. Accounts belong to farm organizations, and there is no public sign-up, so there is no content to view without an account. We do not offer third-party or social login, so Sign in with Apple is not applicable.

Demo account: the reviewer credentials are entered in the "Sign-in required" fields of this submission. The demo organization is fictional ("Fazenda Demonstração") and contains sample herd, inventory and financial data.

Native iOS features used:
1. System tab bar and navigation bar, with system buttons and menus.
2. System pop-up menus (UIMenu) and an option list sheet with search.
3. System date picker.
4. System alert, confirm and prompt dialogs.
5. Haptic feedback on save, delete, switches and success messages.
6. Native Google Maps SDK map of the farm.
7. Local on-device database (SQLite). Records can be created offline and are synchronized when the connection returns.
8. Device location (while in use) to show the user on the map and mark points and areas; camera and photo library to attach photos to records; microphone to record audio comments on tasks. Each has a purpose string and is requested only when that feature is used.
9. External links open in the in-app system browser.
10. Safe-area handling, edge-swipe back gesture, and text selection, zoom and link-preview behaviors disabled where they would make the app feel like a web page.

App content: the full interface is bundled in the app; screens are not loaded from a website. Business data comes from the company's own API over HTTPS.

Guideline 4.2, why this is not just a website: the app relies on native iOS system navigation (tab bar, navigation bar, menus, pickers and dialogs), a native map SDK, an on-device database that works offline, and device sensors and media (location, camera, microphone). Farm staff can record data in the field without a connection, and those records sync later.

The AI assistant feature is turned off in the iOS app.

Account deletion (guideline 5.1.1(v)): tap the account button (your name/initial) at the top of the screen > "Minha conta" > "Excluir conta", then confirm by typing EXCLUIR. Any signed-in user who is not the organization owner can delete their own account, with no special permission; the account's personal data is erased or anonymized immediately. The owner of an organization cannot delete only their own account: the "Excluir conta" screen explains why and offers "Excluir organização" (or "Transferir propriedade" to another user first). The demo user is the owner of the demo organization, so for this account the flow goes through "Excluir organização" (type the organization name to confirm). Deleting the organization makes it inactive immediately and nobody can sign in to it anymore; the owner can ask support to permanently erase the organization's data, which is done within 30 days. Completing it ends the demo account access, so please let us know if you need it restored. Public page: https://www.makgestao.com/excluir-conta.

Privacy, terms and support inside the app: on the sign-in screen (links at the bottom) and, after sign-in, in the account sheet under "Ajuda" (Política de Privacidade, Termos de Uso, Suporte).

Privacy: the app includes PrivacyInfo.xcprivacy. Privacy Policy: https://www.makgestao.com/privacidade. Support page: https://www.makgestao.com/suporte. Terms: https://www.makgestao.com/termos. Support contact: maike.lima.adm@gmail.com.

Seller: Maike Lima (individual developer account).

---

## Antes de enviar

1. Preencha as credenciais do revisor no campo próprio do App Store Connect, nunca neste arquivo (ver `docs/conta-demo-revisor.md`). A conta demo já existe em produção.
2. A exclusão de conta já está no app (D-PROD-512) e o caminho está nas notas acima.
3. Confira que cada item da lista de recursos nativos existe no build enviado.
4. A IA continua desligada no iOS.
5. O app é de iPhone e iPad (D-PROD-461): a ficha precisa de capturas de tela do iPhone 6,9" e do iPad 13".
6. A versão criada no App Store Connect é a do `MARKETING_VERSION` do projeto, hoje **1.0.1** (a 1.0 foi aprovada em 12/12/2026 e a Apple não aceita build novo nela; D-PROD-572). Cada envio novo à loja sobe essa versão. O número do build é escolhido pelo Codemagic.
7. Rótulo de privacidade: declarar os mesmos tipos do `ios/App/App/PrivacyInfo.xcprivacy`, todos ligados à pessoa, sem rastreamento, só para o funcionamento do app. A Política de Privacidade diz o mesmo: o mapa do app pode enviar ao fornecedor do mapa dados técnicos de falhas, de desempenho e um identificador técnico do aparelho (D-PROD-567).

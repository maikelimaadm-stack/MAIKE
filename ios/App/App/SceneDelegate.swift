import UIKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        // D-PROD-480: a página (Capacitor) por baixo e a barra de abas do sistema por cima.
        window?.rootViewController = CasaViewController()
        window?.makeKeyAndVisible()

        // D-PROD-524: o gesto de voltar da borda esquerda é o da página (registro → lista; tela → módulos). O do
        // WKWebView (voltar no histórico) disputava o mesmo arrasto e voltava duas vezes ou para o lugar errado.
        desligarVoltarDoHistorico()
        NotificationCenter.default.addObserver(forName: .capacitorViewDidAppear, object: nil, queue: .main) { [weak self] _ in
            self?.desligarVoltarDoHistorico()
        }

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    private func desligarVoltarDoHistorico() {
        let webView = (window?.rootViewController as? CasaViewController)?.ponte.bridge?.webView
        webView?.allowsBackForwardNavigationGestures = false
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}

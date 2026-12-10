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

        // Gesto de voltar da borda esquerda: navega no histórico do SPA (BrowserRouter).
        ativarGestoDeVoltar()
        NotificationCenter.default.addObserver(forName: .capacitorViewDidAppear, object: nil, queue: .main) { [weak self] _ in
            self?.ativarGestoDeVoltar()
        }

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    private func ativarGestoDeVoltar() {
        let webView = (window?.rootViewController as? CasaViewController)?.ponte.bridge?.webView
        webView?.allowsBackForwardNavigationGestures = true
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}

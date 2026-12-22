import UIKit
import Capacitor

/// Política única das transições UIKit. A preferência é consultada a cada apresentação, não congelada no boot.
/// Não cria animações web nem altera a ação ou a geometria dos controles.
enum PoliticaMotionNativa {
    static var animar: Bool { !UIAccessibility.isReduceMotionEnabled }
    static var duracao: TimeInterval { animar ? 0.2 : 0 }

    /// Troca de estado visual: movimento normal, ou, com Reduce Motion, um fade curto (cross dissolve) em vez de cortar.
    static func transicionar(_ vista: UIView, _ mudanca: @escaping () -> Void) {
        if animar {
            UIView.animate(withDuration: duracao, delay: 0, options: [.beginFromCurrentState, .allowUserInteraction], animations: mudanca)
        } else {
            UIView.transition(with: vista, duration: 0.15, options: [.transitionCrossDissolve, .beginFromCurrentState, .allowUserInteraction], animations: mudanca)
        }
    }
}


// D-PROD-480 — no iPhone, a barra de baixo é a do sistema.
//
// A página manda a lista de abas (as mesmas do site e do Android), qual está ativa e se a barra aparece.
// O sistema desenha a barra. Um toque numa aba volta para a página como o evento "abaTocada": quem navega
// continua sendo a página. Sem a página pedir, a barra não aparece.
//
// D-PROD-482 — o topo também é o do sistema (TopoNativo.swift), no mesmo plugin.
// D-PROD-485 — a lista de opções também (ListaNativa.swift), no mesmo plugin.
// D-PROD-488 — com uma janela da página por cima, as barras escurecem com o fundo dela em vez de sumir.

/// A página do app (Capacitor) com o plugin da barra ligado.
final class PonteViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(NavegacaoNativaPlugin())
    }
}

/// A vista raiz: o toque na barra vai para a barra; todo o resto vai para a página.
final class VistaDaCasa: UIView {
    weak var pagina: UIView?
    weak var abas: UITabBarController?
    weak var topo: UINavigationBar?
    var barraAtiva = false

    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        // A barra de cima: o toque dentro dela é dela (botões, título e menus).
        if let topo = topo, !topo.isHidden, topo.alpha > 0.01, topo.isUserInteractionEnabled {
            let p = convert(point, to: topo)
            if topo.bounds.contains(p), let alvo = topo.hitTest(p, with: event) { return alvo }
        }
        if barraAtiva, let abas = abas, !abas.view.isHidden {
            let barra = abas.tabBar
            if !barra.isHidden, barra.alpha > 0.01, barra.isUserInteractionEnabled {
                let p = convert(point, to: barra)
                if barra.bounds.contains(p), let alvo = barra.hitTest(p, with: event) {
                    if alvo !== barra { return alvo }
                    // Barra antiga (ocupa a largura toda): o toque no vão entre as abas fica na barra.
                    // Barra flutuante (iOS 26 em diante): fora da cápsula o toque é da página.
                    if #unavailable(iOS 26.0) { return alvo }
                }
            }
        }
        guard let pagina = pagina else { return super.hitTest(point, with: event) }
        return pagina.hitTest(convert(point, to: pagina), with: event)
    }
}

/// Uma aba da barra, como a página a descreve.
struct AbaDaBarra: Equatable {
    let id: String
    let titulo: String
    let simbolo: String
    let travada: Bool
}

/// A janela do app: a página por baixo e a barra de abas do sistema por cima.
final class CasaViewController: UIViewController, UITabBarControllerDelegate {
    let ponte = PonteViewController()
    private let abas = UITabBarController()
    private var itens: [AbaDaBarra] = []
    private var visivel = false
    /// O tema que a página pediu: vale também para as folhas do sistema (D-PROD-485).
    private(set) var estilo: UIUserInterfaceStyle = .unspecified
    /// A barra de cima do sistema (D-PROD-482).
    private(set) lazy var topo = TopoDoSistema()
    /// Chamado quando a pessoa toca numa aba.
    var aoTocar: ((String) -> Void)?

    override func loadView() {
        let raiz = VistaDaCasa()
        raiz.backgroundColor = .systemBackground
        view = raiz
    }

    override func viewDidLoad() {
        super.viewDidLoad()

        addChild(ponte)
        ponte.view.frame = view.bounds
        ponte.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(ponte.view)
        ponte.didMove(toParent: self)

        addChild(abas)
        abas.view.frame = view.bounds
        abas.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        abas.view.backgroundColor = .clear
        abas.view.isHidden = true
        abas.delegate = self
        view.addSubview(abas.view)
        abas.didMove(toParent: self)

        topo.instalar(em: view)

        if let raiz = view as? VistaDaCasa {
            raiz.pagina = ponte.view
            raiz.abas = abas
            raiz.topo = topo.barra
        }
    }

    override var childForStatusBarStyle: UIViewController? { ponte }
    override var childForStatusBarHidden: UIViewController? { ponte }
    override var childForHomeIndicatorAutoHidden: UIViewController? { ponte }
    override var childForScreenEdgesDeferringSystemGestures: UIViewController? { ponte }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { ponte.supportedInterfaceOrientations }

    /// Troca a lista de abas (só refaz a barra quando a lista muda) e marca a ativa.
    func definir(itens novos: [AbaDaBarra], ativa: String?, cor: UIColor?) {
        if novos != itens {
            itens = novos
            let telas: [UIViewController] = novos.enumerated().map { indice, aba in
                let vazia = UIViewController()
                vazia.view.backgroundColor = .clear
                vazia.view.isUserInteractionEnabled = false
                // D-PROD-559: ícones menores na barra de baixo, como no desenho aprovado (o nome fica embaixo).
                let simboloMenor = UIImage.SymbolConfiguration(pointSize: 17, weight: .medium)
                vazia.tabBarItem = UITabBarItem(title: aba.titulo, image: UIImage(systemName: aba.simbolo, withConfiguration: simboloMenor), tag: indice)
                return vazia
            }
            abas.setViewControllers(telas, animated: false)
        }
        if let cor = cor { abas.tabBar.tintColor = cor }
        marcar(ativa)
    }

    /// Marca a aba ativa, sem avisar a página.
    func marcar(_ id: String?) {
        guard let id = id, let indice = itens.firstIndex(where: { $0.id == id }) else { return }
        guard indice < (abas.viewControllers?.count ?? 0) else { return }
        if abas.selectedIndex != indice { abas.selectedIndex = indice }
    }

    /// Mostra ou esconde a barra.
    func mostrar(_ novo: Bool) {
        let pode = novo && !itens.isEmpty
        guard pode != visivel else { return }
        visivel = pode
        (view as? VistaDaCasa)?.barraAtiva = pode
        abas.view.isHidden = !pode
    }

    /// D-PROD-488 — uma janela da página está por cima da barra: ela escurece junto com o fundo da janela (`quanto`,
    /// de 0 a 1) e o toque vai para a página.
    func esmaecer(_ quanto: CGFloat) {
        let barra = abas.tabBar
        let ligada = quanto > 0.01
        barra.isUserInteractionEnabled = !ligada
        barra.tintAdjustmentMode = ligada ? .dimmed : .automatic
        let alvo: CGFloat = ligada ? max(0.15, 1 - min(quanto, 1)) : 1
        guard abs(barra.alpha - alvo) > 0.01 else { return }
        PoliticaMotionNativa.transicionar(barra) { barra.alpha = alvo }
    }

    /// O tema das barras: claro, escuro ou o do aparelho.
    func tema(_ estilo: UIUserInterfaceStyle) {
        self.estilo = estilo
        abas.overrideUserInterfaceStyle = estilo
        topo.tema(estilo)
    }

    /// Quanto a barra ocupa, medido de baixo da tela até o topo dela.
    var alturaDaBarra: CGFloat {
        guard visivel else { return 0 }
        view.layoutIfNeeded()
        let barra = abas.tabBar
        let topo = barra.convert(barra.bounds, to: view).minY
        return max(0, view.bounds.height - topo)
    }

    func tabBarController(_ tabBarController: UITabBarController, shouldSelect viewController: UIViewController) -> Bool {
        guard let indice = tabBarController.viewControllers?.firstIndex(of: viewController), indice < itens.count else {
            return false
        }
        let aba = itens[indice]
        aoTocar?(aba.id)
        return !aba.travada
    }
}

/// O que a página chama: `NavegacaoNativa` no JavaScript.
@objc(NavegacaoNativaPlugin)
public class NavegacaoNativaPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NavegacaoNativaPlugin"
    public let jsName = "NavegacaoNativa"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "definirAbas", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "marcarAba", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "mostrarAbas", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "definirTema", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "definirTopo", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "mostrarTopo", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "recursos", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "abrirLista", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "atualizarLista", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "fecharLista", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "abrirMenu", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "fecharMenu", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "confirmar", returnType: CAPPluginReturnPromise)
    ]

    /// D-PROD-485 — a lista aberta agora (uma por vez).
    private weak var lista: ListaDeOpcoes?
    /// D-PROD-571 — a sessão da lista aberta agora. Cada abertura da página tem a sua; comando de outra é ignorado.
    private var sessaoDaLista: String?
    /// D-PROD-571 — a sessão da lista que espera a anterior acabar de fechar. Trocada (nova abertura) ou apagada
    /// (a página fechou), a espera desiste e não abre nada.
    private var sessaoEsperando: String?
    /// D-PROD-571 — o pop-up aberto agora e a sessão dele.
    private weak var menu: MenuDoBotao?
    private var sessaoDoMenu: String?
    /// D-PROD-571 — a página fechou o pop-up antes dele abrir: essa abertura não acontece.
    private var menuFechadoAntes: String?

    private var casa: CasaViewController? {
        return bridge?.viewController?.parent as? CasaViewController
    }

    /// `{ itens: [{ id, titulo, simbolo, travada }], ativa, cor, visivel }` → `{ altura }`
    @objc func definirAbas(_ call: CAPPluginCall) {
        let brutos = call.getArray("itens") ?? []
        var itens: [AbaDaBarra] = []
        for bruto in brutos {
            guard let objeto = bruto as? JSObject,
                  let id = objeto["id"] as? String,
                  let titulo = objeto["titulo"] as? String else { continue }
            let simbolo = (objeto["simbolo"] as? String) ?? "circle"
            let travada = (objeto["travada"] as? Bool) ?? false
            itens.append(AbaDaBarra(id: id, titulo: titulo, simbolo: simbolo, travada: travada))
        }
        let ativa = call.getString("ativa")
        let cor = NavegacaoNativaPlugin.cor(call.getString("cor"))
        let visivel = call.getBool("visivel") ?? true

        DispatchQueue.main.async { [weak self] in
            guard let self = self, let casa = self.casa else {
                call.reject("A barra do sistema não está disponível.")
                return
            }
            guard UIDevice.current.userInterfaceIdiom == .phone else {
                call.reject("A barra do sistema só vale no iPhone.")
                return
            }
            guard !itens.isEmpty else {
                call.reject("Sem abas.")
                return
            }
            casa.aoTocar = { [weak self] id in
                self?.notifyListeners("abaTocada", data: ["id": id])
            }
            casa.definir(itens: itens, ativa: ativa, cor: cor)
            casa.mostrar(visivel)
            call.resolve(["altura": Double(casa.alturaDaBarra)])
        }
    }

    /// `{ id }`
    @objc func marcarAba(_ call: CAPPluginCall) {
        let id = call.getString("id")
        DispatchQueue.main.async { [weak self] in
            self?.casa?.marcar(id)
            call.resolve()
        }
    }

    /// `{ visivel, esmaecido }` → `{ altura }`
    @objc func mostrarAbas(_ call: CAPPluginCall) {
        let visivel = call.getBool("visivel") ?? true
        let esmaecido = call.getDouble("esmaecido") ?? 0
        DispatchQueue.main.async { [weak self] in
            guard let casa = self?.casa else {
                call.reject("A barra do sistema não está disponível.")
                return
            }
            casa.esmaecer(CGFloat(esmaecido))
            casa.mostrar(visivel)
            call.resolve(["altura": Double(casa.alturaDaBarra)])
        }
    }

    /// `{ tema: "claro" | "escuro" | "sistema" }`
    @objc func definirTema(_ call: CAPPluginCall) {
        let nome = call.getString("tema") ?? "sistema"
        DispatchQueue.main.async { [weak self] in
            let estilo: UIUserInterfaceStyle = nome == "escuro" ? .dark : (nome == "claro" ? .light : .unspecified)
            self?.casa?.tema(estilo)
            call.resolve()
        }
    }

    /// D-PROD-482 — o que a barra de cima mostra agora.
    /// `{ titulo, subtitulo, tituloTocavel, tituloDoMenu, menuDoTitulo, esquerda, direita, cor, centroY, visivel,
    ///    esmaecido }`
    @objc func definirTopo(_ call: CAPPluginCall) {
        var descricao = DescricaoDoTopo()
        descricao.titulo = call.getString("titulo") ?? ""
        descricao.subtitulo = call.getString("subtitulo") ?? ""
        descricao.tituloTocavel = call.getBool("tituloTocavel") ?? false
        descricao.tituloDoMenu = call.getString("tituloDoMenu") ?? ""
        descricao.menuDoTitulo = (call.getArray("menuDoTitulo") ?? []).compactMap { ItemDoMenuDoTopo($0) }
        descricao.esquerda = (call.getArray("esquerda") ?? []).compactMap { BotaoDoTopo($0) }
        descricao.direita = (call.getArray("direita") ?? []).compactMap { BotaoDoTopo($0) }
        descricao.cor = call.getString("cor")
        let centroY = call.getDouble("centroY")
        let visivel = call.getBool("visivel")
        let esmaecido = call.getDouble("esmaecido") ?? 0

        DispatchQueue.main.async { [weak self] in
            guard let self = self, let casa = self.casa else {
                call.reject("A barra do sistema não está disponível.")
                return
            }
            guard UIDevice.current.userInterfaceIdiom == .phone else {
                call.reject("A barra do sistema só vale no iPhone.")
                return
            }
            casa.topo.aoTocar = { [weak self] id in
                self?.notifyListeners("topoTocado", data: ["id": id])
            }
            casa.topo.aoEscolher = { [weak self] botao, item in
                self?.notifyListeners("topoMenuEscolhido", data: ["botao": botao, "item": item])
            }
            casa.topo.definir(descricao, centroY: centroY.map { CGFloat($0) })
            casa.topo.esmaecer(CGFloat(esmaecido))
            if let visivel = visivel { casa.topo.mostrar(visivel) }
            call.resolve()
        }
    }

    /// `{ visivel, esmaecido }`
    @objc func mostrarTopo(_ call: CAPPluginCall) {
        let visivel = call.getBool("visivel") ?? true
        let esmaecido = call.getDouble("esmaecido") ?? 0
        DispatchQueue.main.async { [weak self] in
            guard let casa = self?.casa else {
                call.reject("A barra do sistema não está disponível.")
                return
            }
            casa.topo.esmaecer(CGFloat(esmaecido))
            casa.topo.mostrar(visivel)
            call.resolve()
        }
    }

    /// D-PROD-485 — o que este build do app sabe fazer além das barras. A página pergunta uma vez, ao abrir.
    /// D-PROD-488 — `esmaecer`: as barras escurecem com o fundo de uma janela da página.
    /// D-PROD-564 — `chave`: a lista desenha linhas com a chave liga/desliga do sistema (evento "listaChaveou").
    /// D-PROD-568 — `dialogo`: a caixa de confirmação e de aviso do sistema, com o botão vermelho ao excluir.
    @objc func recursos(_ call: CAPPluginCall) {
        call.resolve(["lista": 1, "esmaecer": 1, "menu": 1, "chave": 1, "dialogo": 1])
    }

    /// D-PROD-485 — abre a lista de opções do sistema e devolve a escolha.
    /// `{ titulo, opcoes: [{ id, rotulo, detalhe, desativada, grupo, busca, tipo, ligado, simbolo }], marcados, multipla,
    ///    pesquisa, remota, carregando, temMais, dica, vazio, limpar, acao, rodape, maiusculas, cor, termo, focar }`
    /// → `{ ids }` | `{ limpou }` | `{ acao, termo }` | `{ cancelou }` | `{ fechou }` (lista só de chaves)
    /// D-PROD-564: com a folha aberta, cada troca de chave avisa a página: "listaChaveou" `{ id, ligado }`.
    /// D-PROD-571: `sessao` (a página manda uma por abertura) volta em todo aviso e vale em `atualizarLista` e
    /// `fecharLista`. Página antiga, sem sessão: cada abertura ganha uma aqui e tudo funciona como antes.
    @objc func abrirLista(_ call: CAPPluginCall) {
        let sessao = call.getString("sessao") ?? UUID().uuidString
        var pedido = PedidoDeLista()
        pedido.titulo = call.getString("titulo") ?? ""
        pedido.opcoes = (call.getArray("opcoes") ?? []).compactMap { OpcaoDaLista($0) }
        pedido.marcados = (call.getArray("marcados") ?? []).compactMap { $0 as? String }
        pedido.multipla = call.getBool("multipla") ?? false
        pedido.pesquisa = call.getBool("pesquisa") ?? false
        pedido.remota = call.getBool("remota") ?? false
        pedido.carregando = call.getBool("carregando") ?? false
        pedido.temMais = call.getBool("temMais") ?? false
        if let dica = call.getString("dica"), !dica.isEmpty { pedido.dica = dica }
        if let vazio = call.getString("vazio"), !vazio.isEmpty { pedido.vazio = vazio }
        pedido.limpar = call.getString("limpar")
        pedido.acao = call.getString("acao")
        pedido.rodape = call.getString("rodape")
        pedido.maiusculas = call.getBool("maiusculas") ?? false
        pedido.termo = call.getString("termo") ?? ""
        pedido.focar = call.getBool("focar") ?? false
        pedido.cor = call.getString("cor")
        pedido.corDoConcluir = call.getString("corDoConcluir")
        pedido.corDoIconeDoConcluir = call.getString("corDoIconeDoConcluir")

        DispatchQueue.main.async { [weak self] in
            guard let self = self else {
                call.reject("A lista do sistema não está disponível.")
                return
            }
            // A abertura mais nova manda: uma que ainda esperava desiste na próxima tentativa.
            self.sessaoEsperando = sessao
            self.apresentarLista(pedido, sessao: sessao, call: call, tentativa: 0)
        }
    }

    @MainActor
    private func apresentarLista(_ pedido: PedidoDeLista, sessao: String, call: CAPPluginCall, tentativa: Int) {
        // D-PROD-571: a página fechou esta lista (ou pediu outra) enquanto ela esperava: não abre.
        guard sessaoEsperando == sessao else {
            call.resolve(["cancelou": true, "sessao": sessao])
            return
        }
        guard let dono = bridge?.viewController else {
            sessaoEsperando = nil
            call.reject("A lista do sistema não está disponível.")
            return
        }
        if let aberta = dono.presentedViewController {
            // A folha anterior ainda está fechando: espera um instante. Outra janela aberta: a página abre a dela.
            if aberta.isBeingDismissed, tentativa < 4 {
                Task { @MainActor [weak self] in
                    try? await Task.sleep(nanoseconds: 150_000_000)
                    guard let self = self else {
                        call.resolve(["cancelou": true, "sessao": sessao])
                        return
                    }
                    self.apresentarLista(pedido, sessao: sessao, call: call, tentativa: tentativa + 1)
                }
                return
            }
            sessaoEsperando = nil
            call.reject("Já há uma janela do sistema aberta.")
            return
        }
        sessaoEsperando = nil
        let lista = ListaDeOpcoes(pedido)
        lista.aoTerminar = { [weak self, weak lista] resultado in
            if let self = self, self.lista === lista {
                self.lista = nil
                self.sessaoDaLista = nil
            }
            var resposta = resultado
            resposta["sessao"] = sessao
            call.resolve(resposta)
        }
        lista.aoAvisar = { [weak self] nome, dados in
            var aviso = dados
            aviso["sessao"] = sessao
            self?.notifyListeners(nome, data: aviso)
        }
        self.lista = lista
        self.sessaoDaLista = sessao
        FolhaDaLista.abrir(lista, pedido: pedido, de: dono, estilo: casa?.estilo ?? .unspecified)
    }

    /// D-PROD-571 — o comando vale para a lista aberta? Sem sessão (página antiga) vale para a que estiver aberta.
    private func ehDaListaAberta(_ sessao: String?) -> Bool {
        guard let sessao = sessao else { return true }
        return sessao == sessaoDaLista
    }

    /// `{ opcoes, marcados, carregando, temMais, rodape, vazio, sessao }` — só o que veio é trocado. D-PROD-571: com
    /// `sessao` de outra abertura, nada muda.
    @objc func atualizarLista(_ call: CAPPluginCall) {
        let sessao = call.getString("sessao")
        let opcoes = call.getArray("opcoes").map { $0.compactMap { OpcaoDaLista($0) } }
        let marcados = call.getArray("marcados").map { $0.compactMap { $0 as? String } }
        let carregando = call.getBool("carregando")
        let temMais = call.getBool("temMais")
        let rodape = call.getString("rodape")
        let vazio = call.getString("vazio")
        DispatchQueue.main.async { [weak self] in
            guard let self = self, self.ehDaListaAberta(sessao) else {
                call.resolve()
                return
            }
            self.lista?.atualizar(
                opcoes: opcoes, marcados: marcados, carregando: carregando, temMais: temMais, rodape: rodape, vazio: vazio
            )
            call.resolve()
        }
    }

    /// Fecha a lista aberta, sem escolha (a página saiu da tela).
    /// D-PROD-571: `{ sessao }` fecha só a lista dessa abertura (aberta ou ainda esperando a anterior fechar); a de
    /// outra abertura fica. Sem sessão (página antiga): fecha a que estiver aberta e desiste da que espera.
    @objc func fecharLista(_ call: CAPPluginCall) {
        let sessao = call.getString("sessao")
        DispatchQueue.main.async { [weak self] in
            guard let self = self else {
                call.resolve()
                return
            }
            if sessao == nil || self.sessaoEsperando == sessao { self.sessaoEsperando = nil }
            if self.ehDaListaAberta(sessao) { self.lista?.fecharPelaPagina() }
            call.resolve()
        }
    }

    /// D-PROD-505 — o pop-up do sistema preso a um botão da página.
    /// `{ titulo, opcoes: [{ id, titulo, simbolo, marcado, destrutivo, grupo }], x, y, largura, altura }`
    /// (o retângulo do botão, em pontos da página) → `{ id }` | `{ cancelou }`
    /// D-PROD-571: `sessao` (uma por abertura) volta na resposta; `fecharMenu({ sessao })` fecha esse pop-up.
    @objc func abrirMenu(_ call: CAPPluginCall) {
        let sessao = call.getString("sessao") ?? UUID().uuidString
        let opcoes: [OpcaoDoMenu] = (call.getArray("opcoes") ?? []).compactMap { bruto in
            guard let o = bruto as? JSObject, let id = o["id"] as? String, let titulo = o["titulo"] as? String else { return nil }
            return OpcaoDoMenu(
                id: id,
                titulo: titulo,
                simbolo: o["simbolo"] as? String,
                marcado: (o["marcado"] as? Bool) ?? false,
                destrutivo: (o["destrutivo"] as? Bool) ?? false,
                grupo: (o["grupo"] as? Bool) ?? false
            )
        }
        let titulo = call.getString("titulo") ?? ""
        let alvo = CGRect(
            x: call.getDouble("x") ?? 0,
            y: call.getDouble("y") ?? 0,
            width: max(call.getDouble("largura") ?? 1, 1),
            height: max(call.getDouble("altura") ?? 1, 1)
        )
        guard !opcoes.isEmpty else {
            call.reject("Sem opções.")
            return
        }
        DispatchQueue.main.async { [weak self] in
            guard let self = self else {
                call.reject("O pop-up do sistema não está disponível.")
                return
            }
            self.apresentarMenu(opcoes, titulo: titulo, alvo: alvo, sessao: sessao, call: call, tentativa: 0)
        }
    }

    @MainActor
    private func apresentarMenu(_ opcoes: [OpcaoDoMenu], titulo: String, alvo: CGRect, sessao: String, call: CAPPluginCall, tentativa: Int) {
        guard let dono = bridge?.viewController, let web = bridge?.webView else {
            call.reject("O pop-up do sistema não está disponível.")
            return
        }
        // D-PROD-571: a página já desistiu deste pop-up (saiu da tela antes dele abrir).
        if menuFechadoAntes == sessao {
            menuFechadoAntes = nil
            call.resolve(["cancelou": true, "sessao": sessao])
            return
        }
        if let aberta = dono.presentedViewController {
            // D-PROD-723: um menu que abre outro (Tema, Trocar empresa) pede o segundo com o primeiro ainda fechando:
            // espera um instante, como a lista. Outra janela aberta: a página abre o dela.
            if aberta.isBeingDismissed, tentativa < 4 {
                Task { @MainActor [weak self] in
                    try? await Task.sleep(nanoseconds: 150_000_000)
                    guard let self = self else {
                        call.resolve(["cancelou": true, "sessao": sessao])
                        return
                    }
                    self.apresentarMenu(opcoes, titulo: titulo, alvo: alvo, sessao: sessao, call: call, tentativa: tentativa + 1)
                }
                return
            }
            call.reject("Já há uma janela do sistema aberta.")
            return
        }
        let menu = MenuDoBotao(opcoes: opcoes, titulo: titulo)
        menu.aoTerminar = { [weak self, weak menu] id in
            if let self = self, self.menu === menu {
                self.menu = nil
                self.sessaoDoMenu = nil
            }
            if let id = id {
                call.resolve(["id": id, "sessao": sessao])
            } else {
                call.resolve(["cancelou": true, "sessao": sessao])
            }
        }
        self.menu = menu
        self.sessaoDoMenu = sessao
        MenuDoBotao.abrir(menu, de: dono, em: web, alvo: alvo, estilo: casa?.estilo ?? .unspecified)
    }

    /// D-PROD-571 — fecha o pop-up desta abertura sem escolha (a página saiu da tela). `{ sessao }`; o pop-up de
    /// outra abertura fica. Pedido antes do pop-up abrir: a abertura não acontece.
    @objc func fecharMenu(_ call: CAPPluginCall) {
        let sessao = call.getString("sessao")
        DispatchQueue.main.async { [weak self] in
            guard let self = self else {
                call.resolve()
                return
            }
            if let menu = self.menu, sessao == nil || sessao == self.sessaoDoMenu {
                menu.fecharPelaPagina()
            } else if let sessao = sessao {
                self.menuFechadoAntes = sessao
            }
            call.resolve()
        }
    }

    /// D-PROD-568 — a caixa de confirmação (ou de aviso) do sistema. O botão de confirmar fica vermelho quando a ação
    /// exclui (`destrutivo`); no aviso (`soInformar`) há um botão só.
    /// `{ titulo, mensagem, textoConfirmar, textoCancelar, destrutivo, soInformar }` → `{ confirmou }`
    @objc func confirmar(_ call: CAPPluginCall) {
        let titulo = call.getString("titulo") ?? ""
        let mensagem = call.getString("mensagem") ?? ""
        let textoConfirmar = call.getString("textoConfirmar") ?? "OK"
        let textoCancelar = call.getString("textoCancelar") ?? "Cancelar"
        let destrutivo = call.getBool("destrutivo") ?? false
        let soInformar = call.getBool("soInformar") ?? false
        DispatchQueue.main.async { [weak self] in
            guard let self = self, let dono = self.bridge?.viewController else {
                call.reject("A caixa do sistema não está disponível.")
                return
            }
            // Abre por cima do que estiver aberto (uma folha da página, por exemplo).
            var topo: UIViewController = dono
            while let aberta = topo.presentedViewController, !aberta.isBeingDismissed { topo = aberta }
            let caixa = UIAlertController(
                title: titulo.isEmpty ? nil : titulo,
                message: mensagem.isEmpty ? nil : mensagem,
                preferredStyle: .alert
            )
            if !soInformar {
                caixa.addAction(UIAlertAction(title: textoCancelar, style: .cancel) { _ in
                    call.resolve(["confirmou": false])
                })
            }
            let sim = UIAlertAction(title: textoConfirmar, style: destrutivo ? .destructive : .default) { _ in
                call.resolve(["confirmou": true])
            }
            caixa.addAction(sim)
            // O sistema destaca a ação principal; a que exclui fica só vermelha, sem destaque.
            if !destrutivo && !soInformar { caixa.preferredAction = sim }
            caixa.overrideUserInterfaceStyle = self.casa?.estilo ?? .unspecified
            topo.present(caixa, animated: PoliticaMotionNativa.animar)
        }
    }

    /// "#rrggbb" → cor. Qualquer outra coisa: sem cor (fica a do sistema).
    private static func cor(_ texto: String?) -> UIColor? {
        return TopoDoSistema.cor(texto)
    }
}

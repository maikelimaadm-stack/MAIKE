import UIKit
import Capacitor

// D-PROD-485 — no iPhone, a lista de opções é a do sistema.
//
// A página manda o título, as opções, o que está marcado e se a lista tem pesquisa ou marca vários.
// O sistema desenha a folha, a pesquisa e a marca. A escolha volta para a página: quem grava é a página.

/// Uma opção da lista, como a página a descreve.
struct OpcaoDaLista: Equatable {
    let id: String
    let rotulo: String
    let detalhe: String?
    let desativada: Bool
    /// Opções seguidas com o mesmo grupo ficam juntas, com o nome do grupo em cima.
    let grupo: String?
    /// O texto da pesquisa, sem acento e sem diferença de caixa.
    let chave: String

    init?(_ bruto: JSValue) {
        guard let objeto = bruto as? JSObject, let id = objeto["id"] as? String else { return nil }
        let rotulo = (objeto["rotulo"] as? String) ?? ""
        let detalhe = objeto["detalhe"] as? String
        self.id = id
        self.rotulo = rotulo
        self.detalhe = (detalhe ?? "").isEmpty ? nil : detalhe
        self.desativada = (objeto["desativada"] as? Bool) ?? false
        let grupo = objeto["grupo"] as? String
        self.grupo = (grupo ?? "").isEmpty ? nil : grupo
        let busca = (objeto["busca"] as? String) ?? ""
        self.chave = OpcaoDaLista.semAcento("\(rotulo) \(detalhe ?? "") \(busca)")
    }

    static func semAcento(_ texto: String) -> String {
        return texto.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil)
    }
}

/// O que a página pede ao abrir a lista.
struct PedidoDeLista {
    var titulo = ""
    var opcoes: [OpcaoDaLista] = []
    var marcados: [String] = []
    /// Marca vários: cada toque avisa a página; a folha só fecha no OK.
    var multipla = false
    var pesquisa = false
    /// A pesquisa é da página (lista que vem do servidor aos poucos).
    var remota = false
    var carregando = false
    var temMais = false
    var dica = "Pesquisar"
    var vazio = "Nenhuma opção"
    /// Com texto, aparece a linha de limpar a escolha.
    var limpar: String?
    /// Com texto, aparece o botão da ação extra (ex.: "Novo").
    var acao: String?
    var rodape: String?
    var maiusculas = false
    /// D-PROD-524: o texto que já vem na pesquisa (a pesquisa aplicada na lista) e se ela abre já com o teclado.
    var termo = ""
    var focar = false
    var cor: String?
    /// D-PROD-488 — o OK da escolha de vários é o mesmo verde do Salvar, com o ✓ escuro.
    var corDoConcluir: String?
    var corDoIconeDoConcluir: String?
}

/// A folha do sistema com a lista. Tudo aqui roda na linha principal, como toda tela do sistema.
@MainActor
final class ListaDeOpcoes: UIViewController, UITableViewDataSource, UITableViewDelegate, UISearchResultsUpdating,
    UISearchControllerDelegate, UIAdaptivePresentationControllerDelegate {
    private enum Linha {
        case limpar(String)
        case opcao(OpcaoDaLista)
        case aviso(String)
    }

    private var pedido: PedidoDeLista
    private var marcados: Set<String>
    private struct Secao {
        let titulo: String?
        var linhas: [Linha]
    }

    private let tableView = UITableView(frame: .zero, style: .insetGrouped)
    private var secoes: [Secao] = []
    private var texto = ""
    private var focou = false
    private var terminou = false
    /// Já pediu a página seguinte e a página ainda não respondeu.
    private var pediuMais = false
    private var rolou = false
    private let pesquisaDoSistema = UISearchController(searchResultsController: nil)

    /// O fim da lista, uma vez só: `["ids": [...]]`, `["limpou": true]`, `["acao": true, "termo": ...]` ou `["cancelou": true]`.
    var aoTerminar: (([String: Any]) -> Void)?
    /// O que acontece com a folha aberta: "listaMarcou", "listaPesquisou", "listaPediuMais".
    var aoAvisar: ((String, [String: Any]) -> Void)?

    init(_ pedido: PedidoDeLista) {
        self.pedido = pedido
        self.marcados = Set(pedido.marcados)
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) não é usado")
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        title = pedido.titulo
        tableView.frame = view.bounds
        tableView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        tableView.dataSource = self
        tableView.delegate = self
        tableView.register(UITableViewCell.self, forCellReuseIdentifier: "linha")
        tableView.keyboardDismissMode = .onDrag
        view.addSubview(tableView)
        if let cor = TopoDoSistema.cor(pedido.cor) {
            view.tintColor = cor
            navigationController?.view.tintColor = cor
        }

        if pedido.multipla {
            let pronto = UIAction { [weak self] _ in self?.fechar(["ids": self?.emOrdem() ?? [], "fechou": true]) }
            let concluir: UIBarButtonItem
            if #available(iOS 26.0, *), let verde = TopoDoSistema.cor(pedido.corDoConcluir) {
                // O mesmo botão do Salvar da barra de cima: cheio, verde, com o ✓ escuro.
                let marca = UIImage(systemName: "checkmark")
                let imagem = TopoDoSistema.cor(pedido.corDoIconeDoConcluir)
                    .flatMap { marca?.withTintColor($0, renderingMode: .alwaysOriginal) } ?? marca
                concluir = UIBarButtonItem(title: nil, image: imagem, primaryAction: pronto, menu: nil)
                concluir.style = .prominent
                concluir.tintColor = verde
                concluir.accessibilityLabel = "Concluir"
            } else {
                concluir = UIBarButtonItem(systemItem: .done, primaryAction: pronto)
            }
            navigationItem.rightBarButtonItem = concluir
        } else {
            navigationItem.leftBarButtonItem = UIBarButtonItem(
                systemItem: .cancel,
                primaryAction: UIAction { [weak self] _ in self?.fechar(["cancelou": true]) }
            )
            if let acao = pedido.acao, !acao.isEmpty {
                navigationItem.rightBarButtonItem = UIBarButtonItem(
                    title: acao,
                    image: nil,
                    primaryAction: UIAction { [weak self] _ in self?.fechar(["acao": true, "termo": self?.texto ?? ""]) },
                    menu: nil
                )
            }
        }

        if pedido.pesquisa {
            pesquisaDoSistema.searchResultsUpdater = self
            pesquisaDoSistema.delegate = self
            pesquisaDoSistema.obscuresBackgroundDuringPresentation = false
            pesquisaDoSistema.hidesNavigationBarDuringPresentation = false
            pesquisaDoSistema.searchBar.placeholder = pedido.dica
            pesquisaDoSistema.searchBar.autocapitalizationType = .none
            pesquisaDoSistema.searchBar.autocorrectionType = .no
            navigationItem.searchController = pesquisaDoSistema
            navigationItem.hidesSearchBarWhenScrolling = false
            if #available(iOS 16.0, *) {
                navigationItem.preferredSearchBarPlacement = .stacked
            }
            definesPresentationContext = true
            if !pedido.termo.isEmpty {
                pesquisaDoSistema.searchBar.text = pedido.termo
                texto = pedido.termo
            }
        }
        refazer()
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        // D-PROD-524: a pesquisa da lista abre já com o cursor na barra de pesquisa da Apple.
        guard pedido.pesquisa, pedido.focar, !focou else { return }
        focou = true
        pesquisaDoSistema.isActive = true
        DispatchQueue.main.async { [weak self] in self?.pesquisaDoSistema.searchBar.becomeFirstResponder() }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        // Abre já na opção marcada, antes de a folha aparecer.
        guard !rolou, tableView.bounds.height > 0 else { return }
        rolou = true
        tableView.layoutIfNeeded()
        rolarAteAMarcada()
    }

    // MARK: o que a página troca com a folha aberta

    /// A página mandou mais opções (lista do servidor) ou trocou o que está marcado.
    func atualizar(
        opcoes: [OpcaoDaLista]?, marcados novos: [String]?, carregando: Bool?, temMais: Bool?, rodape: String?, vazio: String?
    ) {
        if let opcoes = opcoes { pedido.opcoes = opcoes }
        if let novos = novos { marcados = Set(novos) }
        if let carregando = carregando { pedido.carregando = carregando }
        if let temMais = temMais { pedido.temMais = temMais }
        if let rodape = rodape { pedido.rodape = rodape }
        if let vazio = vazio, !vazio.isEmpty { pedido.vazio = vazio }
        pediuMais = false
        refazer()
    }

    /// Fecha sem escolha (a página saiu da tela, por exemplo).
    func fecharPelaPagina() {
        fechar(["cancelou": true])
    }

    // MARK: montar

    private func emOrdem() -> [String] {
        return pedido.opcoes.filter { marcados.contains($0.id) }.map { $0.id }
    }

    private func vistas() -> [OpcaoDaLista] {
        if pedido.remota { return pedido.opcoes }
        let termo = OpcaoDaLista.semAcento(texto.trimmingCharacters(in: .whitespacesAndNewlines))
        if termo.isEmpty { return pedido.opcoes }
        return pedido.opcoes.filter { $0.chave.contains(termo) }
    }

    private func refazer() {
        var novas: [Secao] = []
        let pesquisando = !texto.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        if let limpar = pedido.limpar, !limpar.isEmpty, !pesquisando, !marcados.isEmpty {
            novas.append(Secao(titulo: nil, linhas: [.limpar(limpar)]))
        }
        let opcoes = vistas()
        var corpo: [Secao] = []
        for opcao in opcoes {
            if let ultima = corpo.indices.last, corpo[ultima].titulo == opcao.grupo {
                corpo[ultima].linhas.append(.opcao(opcao))
            } else {
                corpo.append(Secao(titulo: opcao.grupo, linhas: [.opcao(opcao)]))
            }
        }
        if pedido.carregando {
            corpo.append(Secao(titulo: nil, linhas: [.aviso("Carregando…")]))
        } else if opcoes.isEmpty {
            corpo.append(Secao(titulo: nil, linhas: [.aviso(pedido.vazio)]))
        }
        novas.append(contentsOf: corpo)
        secoes = novas
        tableView.reloadData()
    }

    private func rolarAteAMarcada() {
        guard !marcados.isEmpty else { return }
        var antes = 0
        for (secao, grupo) in secoes.enumerated() {
            for (linha, item) in grupo.linhas.enumerated() {
                if case let .opcao(opcao) = item, marcados.contains(opcao.id) {
                    // Perto do começo já aparece: só rola quando a marcada está longe.
                    if antes > 6 {
                        tableView.scrollToRow(at: IndexPath(row: linha, section: secao), at: .middle, animated: false)
                    }
                    return
                }
                antes += 1
            }
        }
    }

    // MARK: pesquisa

    /// D-PROD-501: a folha abre pela metade; tocar na pesquisa sobe o teclado e leva a folha para a altura inteira.
    func willPresentSearchController(_ searchController: UISearchController) {
        guard let folha = navigationController?.sheetPresentationController else { return }
        folha.animateChanges { folha.selectedDetentIdentifier = .large }
    }

    func updateSearchResults(for searchController: UISearchController) {
        let novo = searchController.searchBar.text ?? ""
        guard novo != texto else { return }
        texto = novo
        if pedido.remota {
            // A página pesquisa no servidor e manda a lista nova: espera a pessoa parar de digitar.
            NSObject.cancelPreviousPerformRequests(withTarget: self, selector: #selector(avisarPesquisa), object: nil)
            perform(#selector(avisarPesquisa), with: nil, afterDelay: 0.2)
        }
        refazer()
    }

    @objc private func avisarPesquisa() {
        guard !terminou else { return }
        aoAvisar?("listaPesquisou", ["texto": texto])
    }

    // MARK: tabela

    func numberOfSections(in tableView: UITableView) -> Int {
        return secoes.count
    }

    func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int {
        return secoes[section].linhas.count
    }

    func tableView(_ tableView: UITableView, titleForHeaderInSection section: Int) -> String? {
        return secoes[section].titulo
    }

    func tableView(_ tableView: UITableView, titleForFooterInSection section: Int) -> String? {
        guard section == secoes.count - 1, let rodape = pedido.rodape, !rodape.isEmpty else { return nil }
        return rodape
    }

    func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let celula = tableView.dequeueReusableCell(withIdentifier: "linha", for: indexPath)
        celula.accessoryType = .none
        celula.accessibilityTraits = .button
        switch secoes[indexPath.section].linhas[indexPath.row] {
        case let .limpar(rotulo):
            var conteudo = UIListContentConfiguration.cell()
            conteudo.text = rotulo
            conteudo.textProperties.color = .systemRed
            celula.contentConfiguration = conteudo
            celula.selectionStyle = .default
        case let .aviso(mensagem):
            var conteudo = UIListContentConfiguration.cell()
            conteudo.text = mensagem
            conteudo.textProperties.color = .secondaryLabel
            conteudo.textProperties.alignment = .center
            celula.contentConfiguration = conteudo
            celula.selectionStyle = .none
            celula.accessibilityTraits = .staticText
        case let .opcao(opcao):
            var conteudo = opcao.detalhe == nil ? UIListContentConfiguration.cell() : UIListContentConfiguration.subtitleCell()
            conteudo.text = pedido.maiusculas ? opcao.rotulo.uppercased() : opcao.rotulo
            conteudo.secondaryText = opcao.detalhe
            conteudo.textProperties.color = opcao.desativada ? .tertiaryLabel : .label
            conteudo.secondaryTextProperties.color = .secondaryLabel
            celula.contentConfiguration = conteudo
            celula.selectionStyle = opcao.desativada ? .none : .default
            let marcada = marcados.contains(opcao.id)
            celula.accessoryType = marcada ? .checkmark : .none
            var tracos: UIAccessibilityTraits = .button
            if marcada { tracos.insert(.selected) }
            if opcao.desativada { tracos.insert(.notEnabled) }
            celula.accessibilityTraits = tracos
        }
        return celula
    }

    func tableView(_ tableView: UITableView, willDisplay cell: UITableViewCell, forRowAt indexPath: IndexPath) {
        // Lista do servidor: perto do fim, a página busca a página seguinte.
        guard pedido.remota, pedido.temMais, !pedido.carregando, !pediuMais, !terminou else { return }
        guard indexPath.section == secoes.count - 1, indexPath.row >= secoes[indexPath.section].linhas.count - 3 else { return }
        pediuMais = true
        aoAvisar?("listaPediuMais", [:])
    }

    func tableView(_ tableView: UITableView, shouldHighlightRowAt indexPath: IndexPath) -> Bool {
        switch secoes[indexPath.section].linhas[indexPath.row] {
        case .limpar: return true
        case .aviso: return false
        case let .opcao(opcao): return !opcao.desativada
        }
    }

    func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        tableView.deselectRow(at: indexPath, animated: PoliticaMotionNativa.animar)
        switch secoes[indexPath.section].linhas[indexPath.row] {
        case .aviso:
            return
        case .limpar:
            if pedido.multipla {
                marcados.removeAll()
                aoAvisar?("listaMarcou", ["ids": [String]()])
                refazer()
            } else {
                fechar(["limpou": true])
            }
        case let .opcao(opcao):
            guard !opcao.desativada else { return }
            if pedido.multipla {
                if marcados.contains(opcao.id) { marcados.remove(opcao.id) } else { marcados.insert(opcao.id) }
                aoAvisar?("listaMarcou", ["ids": emOrdem()])
                refazer()
            } else {
                fechar(["ids": [opcao.id]])
            }
        }
    }

    // MARK: fim

    private func terminar(_ resultado: [String: Any]) {
        guard !terminou else { return }
        terminou = true
        NSObject.cancelPreviousPerformRequests(withTarget: self)
        aoTerminar?(resultado)
    }

    private func fechar(_ resultado: [String: Any]) {
        guard !terminou else { return }
        terminar(resultado)
        let folha: UIViewController = navigationController ?? self
        // Quem apresentou fecha a folha e o que estiver por cima dela (a pesquisa ativa).
        if let dono = folha.presentingViewController {
            dono.dismiss(animated: PoliticaMotionNativa.animar)
        } else {
            folha.dismiss(animated: PoliticaMotionNativa.animar)
        }
    }

    /// A pessoa puxou a folha para baixo.
    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        terminar(pedido.multipla ? ["ids": emOrdem(), "fechou": true] : ["cancelou": true])
    }
}

/// Abre a lista como folha do sistema, por cima da página.
@MainActor
enum FolhaDaLista {
    static func abrir(_ lista: ListaDeOpcoes, pedido: PedidoDeLista, de dono: UIViewController, estilo: UIUserInterfaceStyle) {
        let navegacao = UINavigationController(rootViewController: lista)
        navegacao.modalPresentationStyle = .pageSheet
        navegacao.overrideUserInterfaceStyle = estilo
        if let cor = TopoDoSistema.cor(pedido.cor) { navegacao.view.tintColor = cor }
        if let folha = navegacao.sheetPresentationController {
            // D-PROD-501: toda lista abre pela metade; puxar para cima (ou tocar na pesquisa) leva à altura inteira.
            folha.detents = [.medium(), .large()]
            folha.selectedDetentIdentifier = .medium
            folha.prefersGrabberVisible = true
            folha.prefersScrollingExpandsWhenScrolledToEdge = true
        }
        navegacao.presentationController?.delegate = lista
        dono.present(navegacao, animated: PoliticaMotionNativa.animar)
    }
}

import UIKit

// D-PROD-505 — no iPhone, o pop-up de escolha preso a um botão da página é o do sistema.
//
// A página manda as opções e onde está o botão (na tela). O sistema abre um pop-up preso a esse botão, com a marca
// na opção escolhida, e devolve a escolha. Quem age continua sendo a página.
//
// D-PROD-564 — fundo cinza opaco do sistema (grupos e células), nunca transparente nem de vidro.

/// Uma opção do pop-up, como a página a descreve.
struct OpcaoDoMenu {
    let id: String
    let titulo: String
    let simbolo: String?
    let marcado: Bool
    let destrutivo: Bool
    /// Começa um grupo novo (um espaço antes dela).
    let grupo: Bool
}

/// A lista que aparece dentro do pop-up.
final class MenuDoBotao: UITableViewController, UIPopoverPresentationControllerDelegate {
    private let opcoes: [OpcaoDoMenu]
    private let titulo: String
    private var respondeu = false
    var aoTerminar: ((String?) -> Void)?

    private let alturaDaLinha: CGFloat = 44
    private let largura: CGFloat = 250

    init(opcoes: [OpcaoDoMenu], titulo: String) {
        self.opcoes = opcoes
        self.titulo = titulo
        super.init(style: .plain)
    }

    required init?(coder: NSCoder) { fatalError("não usado") }

    override func viewDidLoad() {
        super.viewDidLoad()
        tableView.register(UITableViewCell.self, forCellReuseIdentifier: "op")
        tableView.rowHeight = alturaDaLinha
        view.backgroundColor = .systemGroupedBackground
        tableView.backgroundColor = .systemGroupedBackground
        tableView.separatorInset = UIEdgeInsets(top: 0, left: 16, bottom: 0, right: 0)
        tableView.isScrollEnabled = false
        let linhas = CGFloat(opcoes.count) * alturaDaLinha
        let cabeca: CGFloat = titulo.isEmpty ? 0 : 34
        let alturaMaxima = UIScreen.main.bounds.height * 0.6
        if linhas + cabeca > alturaMaxima { tableView.isScrollEnabled = true }
        preferredContentSize = CGSize(width: largura, height: min(linhas + cabeca, alturaMaxima))
    }

    override func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int { opcoes.count }

    override func tableView(_ tableView: UITableView, titleForHeaderInSection section: Int) -> String? {
        titulo.isEmpty ? nil : titulo
    }

    override func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let celula = tableView.dequeueReusableCell(withIdentifier: "op", for: indexPath)
        let opcao = opcoes[indexPath.row]
        var conteudo = celula.defaultContentConfiguration()
        conteudo.text = opcao.titulo
        conteudo.textProperties.font = .preferredFont(forTextStyle: .body)
        conteudo.textProperties.color = opcao.destrutivo ? .systemRed : .label
        if let nome = opcao.simbolo, let imagem = UIImage(systemName: nome) {
            conteudo.image = imagem
            conteudo.imageProperties.tintColor = opcao.destrutivo ? .systemRed : .label
        }
        celula.contentConfiguration = conteudo
        celula.backgroundColor = .secondarySystemGroupedBackground
        celula.accessoryType = opcao.marcado ? .checkmark : .none
        celula.tintColor = .label
        return celula
    }

    override func tableView(_ tableView: UITableView, willDisplay cell: UITableViewCell, forRowAt indexPath: IndexPath) {
        // O grupo novo ganha a linha grossa do sistema, como nos menus.
        if indexPath.row > 0, opcoes[indexPath.row].grupo {
            let faixa = UIView(frame: CGRect(x: 0, y: 0, width: largura, height: 6))
            faixa.backgroundColor = UIColor.separator.withAlphaComponent(0.25)
            faixa.tag = 77
            cell.viewWithTag(77)?.removeFromSuperview()
            cell.addSubview(faixa)
        } else {
            cell.viewWithTag(77)?.removeFromSuperview()
        }
    }

    override func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        let id = opcoes[indexPath.row].id
        UISelectionFeedbackGenerator().selectionChanged()
        responder(id)
        dismiss(animated: PoliticaMotionNativa.animar)
    }

    // Pop-up de verdade também no iPhone (sem virar folha).
    func adaptivePresentationStyle(for controller: UIPresentationController, traitCollection: UITraitCollection) -> UIModalPresentationStyle {
        .none
    }

    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        responder(nil)
    }

    private func responder(_ id: String?) {
        guard !respondeu else { return }
        respondeu = true
        aoTerminar?(id)
    }

    /// Abre o pop-up preso ao retângulo `alvo` (coordenadas da vista `em`).
    static func abrir(_ menu: MenuDoBotao, de dono: UIViewController, em vista: UIView, alvo: CGRect, estilo: UIUserInterfaceStyle) {
        menu.modalPresentationStyle = .popover
        menu.overrideUserInterfaceStyle = estilo
        if let pop = menu.popoverPresentationController {
            pop.delegate = menu
            pop.sourceView = vista
            pop.sourceRect = alvo
            pop.permittedArrowDirections = [.up, .down]
            // D-PROD-564: o pop-up também é opaco (no iOS 26 ele seria de vidro, transparente).
            pop.backgroundColor = .secondarySystemGroupedBackground
        }
        dono.present(menu, animated: PoliticaMotionNativa.animar)
    }
}

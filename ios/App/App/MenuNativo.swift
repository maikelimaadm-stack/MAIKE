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
///
/// D-PROD-568 — letra do sistema com o tamanho de texto do aparelho: a linha cresce com a letra (altura automática),
/// a largura acompanha a letra e o pop-up mede o que a tabela pede. O ✓ fica à esquerda, na coluna do menu do sistema.
final class MenuDoBotao: UITableViewController, UIPopoverPresentationControllerDelegate {
    private let opcoes: [OpcaoDoMenu]
    private let titulo: String
    private var respondeu = false
    var aoTerminar: ((String?) -> Void)?

    /// A largura no tamanho de texto padrão; cresce com a letra do aparelho.
    private let larguraBase: CGFloat = 250
    /// Menu de escolha (alguma opção marcada): o ✓ ganha a coluna da esquerda, e o símbolo vai para a direita.
    private let temMarca: Bool

    init(opcoes: [OpcaoDoMenu], titulo: String) {
        self.opcoes = opcoes
        self.titulo = titulo
        self.temMarca = opcoes.contains { $0.marcado }
        super.init(style: .plain)
    }

    required init?(coder: NSCoder) { fatalError("não usado") }

    override func viewDidLoad() {
        super.viewDidLoad()
        tableView.register(UITableViewCell.self, forCellReuseIdentifier: "op")
        tableView.rowHeight = UITableView.automaticDimension
        tableView.estimatedRowHeight = 44
        view.backgroundColor = .systemGroupedBackground
        tableView.backgroundColor = .systemGroupedBackground
        tableView.separatorInset = UIEdgeInsets(top: 0, left: 16, bottom: 0, right: 0)
        tableView.isScrollEnabled = false
        // Primeira medida (antes da tabela se desenhar); `ajustarTamanho` acerta com o que a tabela pede.
        let linha = UIFontMetrics(forTextStyle: .body).scaledValue(for: 44)
        let cabeca: CGFloat = titulo.isEmpty ? 0 : UIFontMetrics(forTextStyle: .footnote).scaledValue(for: 34)
        preferredContentSize = CGSize(width: larguraDoMenu(), height: CGFloat(opcoes.count) * linha + cabeca)
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        ajustarTamanho()
    }

    override func traitCollectionDidChange(_ anterior: UITraitCollection?) {
        super.traitCollectionDidChange(anterior)
        if anterior?.preferredContentSizeCategory != traitCollection.preferredContentSizeCategory {
            tableView.reloadData()
            ajustarTamanho()
        }
    }

    /// A tela onde o pop-up abre (pela cena da janela; a tela principal global é obsoleta no iOS 16).
    private var areaDaTela: CGRect {
        presentingViewController?.view.bounds ?? view.window?.windowScene?.screen.bounds ?? view.bounds
    }

    private func larguraDoMenu() -> CGFloat {
        let crescida = UIFontMetrics(forTextStyle: .body).scaledValue(for: larguraBase, compatibleWith: traitCollection)
        let limite = areaDaTela.width - 32
        return limite > larguraBase ? min(crescida, limite) : crescida
    }

    /// O pop-up do tamanho que a tabela pede, até 60% da altura da tela (dali em diante, rola).
    private func ajustarTamanho() {
        let alturaMaxima = areaDaTela.height * 0.6
        let pedida = tableView.contentSize.height
        guard pedida > 0 else { return }
        tableView.isScrollEnabled = pedida > alturaMaxima
        let novo = CGSize(width: larguraDoMenu(), height: min(pedida, alturaMaxima))
        if abs(novo.width - preferredContentSize.width) > 0.5 || abs(novo.height - preferredContentSize.height) > 0.5 {
            preferredContentSize = novo
        }
    }

    override func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int { opcoes.count }

    override func tableView(_ tableView: UITableView, titleForHeaderInSection section: Int) -> String? {
        titulo.isEmpty ? nil : titulo
    }

    override func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let celula = tableView.dequeueReusableCell(withIdentifier: "op", for: indexPath)
        let opcao = opcoes[indexPath.row]
        let cor: UIColor = opcao.destrutivo ? .systemRed : .label
        var conteudo = celula.defaultContentConfiguration()
        conteudo.text = opcao.titulo
        conteudo.textProperties.font = .preferredFont(forTextStyle: .body)
        conteudo.textProperties.adjustsFontForContentSizeCategory = true
        conteudo.textProperties.color = cor
        let formaDoSimbolo = UIImage.SymbolConfiguration(textStyle: .body)
        let simbolo = opcao.simbolo.flatMap { UIImage(systemName: $0, withConfiguration: formaDoSimbolo) }
        celula.accessoryType = .none
        celula.accessoryView = nil
        if temMarca {
            // Como no menu do sistema: o ✓ na coluna da esquerda (as opções sem marca guardam o mesmo espaço) e o
            // símbolo da opção à direita.
            conteudo.image = UIImage(systemName: "checkmark", withConfiguration: UIImage.SymbolConfiguration(textStyle: .body, scale: .small))
            conteudo.imageProperties.tintColor = opcao.marcado ? cor : .clear
            if let simbolo = simbolo {
                let icone = UIImageView(image: simbolo)
                icone.tintColor = cor
                icone.adjustsImageSizeForAccessibilityContentSizeCategory = true
                celula.accessoryView = icone
            }
        } else if let simbolo = simbolo {
            conteudo.image = simbolo
            conteudo.imageProperties.tintColor = cor
        }
        celula.contentConfiguration = conteudo
        celula.backgroundColor = .secondarySystemGroupedBackground
        celula.tintColor = .label
        celula.accessibilityLabel = opcao.titulo
        celula.accessibilityTraits = opcao.marcado ? [.button, .selected] : [.button]
        return celula
    }

    override func tableView(_ tableView: UITableView, willDisplay cell: UITableViewCell, forRowAt indexPath: IndexPath) {
        // O grupo novo ganha a linha grossa do sistema, como nos menus.
        if indexPath.row > 0, opcoes[indexPath.row].grupo {
            let faixa = UIView(frame: CGRect(x: 0, y: 0, width: cell.bounds.width, height: 6))
            faixa.autoresizingMask = [.flexibleWidth]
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

    /// D-PROD-571 — fecha sem escolha (a página saiu da tela).
    func fecharPelaPagina() {
        responder(nil)
        dismiss(animated: PoliticaMotionNativa.animar)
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

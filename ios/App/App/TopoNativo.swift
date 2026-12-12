import UIKit
import Capacitor

// D-PROD-482 — no iPhone, o topo é o do sistema.
//
// A página manda o que o cabeçalho dela mostra agora: título, subtítulo, os botões de cada lado e os menus.
// O sistema desenha a barra, os botões e os menus. Um toque volta para a página como "topoTocado" ou
// "topoMenuEscolhido": quem age continua sendo a página. Sem a página pedir, a barra não aparece.
//
// D-PROD-488 — o Salvar é verde, com o ✓ escuro (a cor do botão da página). Com uma janela da página por cima, a
// barra escurece junto com o fundo da janela e o toque nela vai para a página (fecha a janela), como no sistema.
//
// D-PROD-564 — o voltar é só a seta do sistema ("chevron.left"), sem texto, sempre à esquerda.

/// Um item de menu, como a página o descreve. Com `filhos`, é um grupo (submenu ou seção em linha).
struct ItemDoMenuDoTopo: Equatable {
    let id: String
    let titulo: String
    let subtitulo: String?
    let simbolo: String?
    let marcado: Bool
    let destrutivo: Bool
    let desativado: Bool
    let emLinha: Bool
    let filhos: [ItemDoMenuDoTopo]

    init?(_ bruto: JSValue) {
        guard let objeto = bruto as? JSObject, let titulo = objeto["titulo"] as? String else { return nil }
        self.id = (objeto["id"] as? String) ?? ""
        self.titulo = titulo
        self.subtitulo = objeto["subtitulo"] as? String
        self.simbolo = objeto["simbolo"] as? String
        self.marcado = (objeto["marcado"] as? Bool) ?? false
        self.destrutivo = (objeto["destrutivo"] as? Bool) ?? false
        self.desativado = (objeto["desativado"] as? Bool) ?? false
        self.emLinha = (objeto["emLinha"] as? Bool) ?? false
        self.filhos = ((objeto["filhos"] as? JSArray) ?? []).compactMap { ItemDoMenuDoTopo($0) }
    }
}

/// Um botão da barra de cima, como a página o descreve.
struct BotaoDoTopo: Equatable {
    let id: String
    let simbolo: String
    let rotulo: String
    let desativado: Bool
    let destaque: Bool
    let girando: Bool
    let selo: String?
    let cor: String?
    /// D-PROD-488 — a cor do símbolo dentro do botão de destaque (o ✓ escuro sobre o verde).
    let corDoIcone: String?
    let menu: [ItemDoMenuDoTopo]
    /// D-PROD-564 — o botão de voltar da página: só a seta, à esquerda.
    let voltar: Bool

    init?(_ bruto: JSValue) {
        guard let objeto = bruto as? JSObject, let id = objeto["id"] as? String else { return nil }
        self.id = id
        let simbolo = (objeto["simbolo"] as? String) ?? "circle"
        self.simbolo = simbolo
        self.voltar = (objeto["voltar"] as? Bool) ?? false
        self.rotulo = (objeto["rotulo"] as? String) ?? ""
        self.desativado = (objeto["desativado"] as? Bool) ?? false
        self.destaque = (objeto["destaque"] as? Bool) ?? false
        self.girando = (objeto["girando"] as? Bool) ?? false
        self.selo = objeto["selo"] as? String
        self.cor = objeto["cor"] as? String
        self.corDoIcone = objeto["corDoIcone"] as? String
        self.menu = ((objeto["menu"] as? JSArray) ?? []).compactMap { ItemDoMenuDoTopo($0) }
    }
}

/// O que a barra de cima mostra.
struct DescricaoDoTopo: Equatable {
    var titulo = ""
    var subtitulo = ""
    var tituloTocavel = false
    var tituloDoMenu = ""
    var menuDoTitulo: [ItemDoMenuDoTopo] = []
    var esquerda: [BotaoDoTopo] = []
    var direita: [BotaoDoTopo] = []
    var cor: String?
}

/// A barra de cima do sistema, por cima da página. Tudo aqui roda na linha principal, como toda tela do sistema.
@MainActor
final class TopoDoSistema {
    let barra = UINavigationBar()
    private let item = UINavigationItem()
    private let botaoDoTitulo = UIButton(type: .system)
    private var atual: DescricaoDoTopo?
    private var centro: NSLayoutConstraint?
    /// Toque num botão sem menu (ou no título sem menu): o id que a página deu.
    var aoTocar: ((String) -> Void)?
    /// Escolha num menu: o id do botão (ou "titulo") e o id do item.
    var aoEscolher: ((String, String) -> Void)?

    func instalar(em vista: UIView) {
        barra.translatesAutoresizingMaskIntoConstraints = false
        barra.isHidden = true
        // Sem fundo: quem dá o fundo é a página, por baixo. Os botões são os do sistema.
        let aparencia = UINavigationBarAppearance()
        aparencia.configureWithTransparentBackground()
        barra.standardAppearance = aparencia
        barra.scrollEdgeAppearance = aparencia
        barra.compactAppearance = aparencia
        // D-PROD-564: tela empurrada a partir desta barra mostra o voltar só com a seta.
        item.backButtonDisplayMode = .minimal
        barra.setItems([item], animated: false)

        botaoDoTitulo.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        botaoDoTitulo.addAction(UIAction { [weak self] _ in self?.aoTocar?("titulo") }, for: .touchUpInside)
        // D-PROD-568: com letra grande, o toque longo no título mostra o visor de conteúdo grande do sistema.
        botaoDoTitulo.addInteraction(UILargeContentViewerInteraction())

        vista.addSubview(barra)
        let meio = barra.centerYAnchor.constraint(equalTo: vista.topAnchor, constant: 80)
        centro = meio
        NSLayoutConstraint.activate([
            barra.leadingAnchor.constraint(equalTo: vista.leadingAnchor),
            barra.trailingAnchor.constraint(equalTo: vista.trailingAnchor),
            meio
        ])
    }

    /// Troca o que a barra mostra. Só refaz a parte que mudou (um menu aberto não fecha à toa).
    func definir(_ nova: DescricaoDoTopo, centroY: CGFloat?) {
        if let y = centroY, let meio = centro, abs(meio.constant - y) > 0.5 { meio.constant = y }
        if let cor = TopoDoSistema.cor(nova.cor) { barra.tintColor = cor }

        let antes = atual
        if antes == nil || antes?.titulo != nova.titulo || antes?.subtitulo != nova.subtitulo
            || antes?.tituloTocavel != nova.tituloTocavel || antes?.tituloDoMenu != nova.tituloDoMenu
            || antes?.menuDoTitulo != nova.menuDoTitulo {
            montarTitulo(nova)
        }
        // D-PROD-564: o voltar vai sempre para a esquerda, antes dos outros.
        let lados = TopoDoSistema.lados(nova)
        let ladosAntes = antes.map { TopoDoSistema.lados($0) }
        if ladosAntes == nil || ladosAntes?.esquerda != lados.esquerda {
            item.leftBarButtonItems = lados.esquerda.map { criar($0) }
        }
        if ladosAntes == nil || ladosAntes?.direita != lados.direita {
            // A lista do sistema começa pela borda direita; a da página, pela esquerda.
            item.rightBarButtonItems = lados.direita.reversed().map { criar($0) }
        }
        atual = nova
    }

    func mostrar(_ visivel: Bool) {
        barra.isHidden = !visivel
    }

    /// Os botões de cada lado, com o voltar sempre primeiro à esquerda (D-PROD-564).
    private static func lados(_ descricao: DescricaoDoTopo) -> (esquerda: [BotaoDoTopo], direita: [BotaoDoTopo]) {
        let voltar = (descricao.esquerda + descricao.direita).filter { $0.voltar }
        let esquerda = voltar + descricao.esquerda.filter { !$0.voltar }
        let direita = descricao.direita.filter { !$0.voltar }
        return (esquerda, direita)
    }

    /// D-PROD-488 — uma janela da página está por cima: a barra escurece junto com o fundo dela (`quanto` é o
    /// escuro do fundo, de 0 a 1) e não recebe toque; o toque vai para a página, que fecha a janela.
    func esmaecer(_ quanto: CGFloat) {
        let ligada = quanto > 0.01
        barra.isUserInteractionEnabled = !ligada
        barra.tintAdjustmentMode = ligada ? .dimmed : .automatic
        let alvo: CGFloat = ligada ? max(0.15, 1 - min(quanto, 1)) : 1
        guard abs(barra.alpha - alvo) > 0.01 else { return }
        PoliticaMotionNativa.transicionar(barra) { self.barra.alpha = alvo }
    }

    func tema(_ estilo: UIUserInterfaceStyle) {
        barra.overrideUserInterfaceStyle = estilo
    }

    private func montarTitulo(_ descricao: DescricaoDoTopo) {
        let temMenu = !descricao.menuDoTitulo.isEmpty
        let tocavel = descricao.tituloTocavel || temMenu

        var forma = UIButton.Configuration.plain()
        forma.title = descricao.titulo
        forma.subtitle = descricao.subtitulo.isEmpty ? nil : descricao.subtitulo
        forma.titleAlignment = .center
        forma.titleLineBreakMode = .byTruncatingTail
        forma.subtitleLineBreakMode = .byTruncatingTail
        forma.baseForegroundColor = .label
        forma.contentInsets = NSDirectionalEdgeInsets(top: 2, leading: 6, bottom: 2, trailing: 6)
        // D-PROD-568: letra do sistema com o tamanho de texto do aparelho (título e subtítulo), com teto para caber na
        // barra; a letra inteira aparece no toque longo (visor de conteúdo grande do sistema).
        forma.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { entrada in
            var saida = entrada
            saida.font = TopoDoSistema.letra(.headline, teto: 20)
            return saida
        }
        forma.subtitleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { entrada in
            var saida = entrada
            saida.font = TopoDoSistema.letra(.caption1, teto: 14)
            saida.foregroundColor = UIColor.secondaryLabel
            return saida
        }
        if tocavel {
            let traco = UIImage.SymbolConfiguration(textStyle: .caption2).applying(UIImage.SymbolConfiguration(weight: .semibold))
            forma.image = UIImage(systemName: "chevron.down", withConfiguration: traco)
            forma.imagePlacement = .trailing
            forma.imagePadding = 4
        }
        botaoDoTitulo.configuration = forma
        botaoDoTitulo.menu = temMenu
            ? UIMenu(title: descricao.tituloDoMenu, children: descricao.menuDoTitulo.map { elemento($0, botao: "titulo") })
            : nil
        botaoDoTitulo.showsMenuAsPrimaryAction = temMenu
        botaoDoTitulo.isUserInteractionEnabled = tocavel
        botaoDoTitulo.accessibilityLabel = descricao.subtitulo.isEmpty
            ? descricao.titulo
            : "\(descricao.titulo), \(descricao.subtitulo)"
        botaoDoTitulo.showsLargeContentViewer = true
        botaoDoTitulo.largeContentTitle = botaoDoTitulo.accessibilityLabel
        botaoDoTitulo.sizeToFit()
        item.titleView = botaoDoTitulo
    }

    /// A letra do sistema no estilo pedido, no tamanho de texto do aparelho, até `teto` pontos.
    nonisolated static func letra(_ estilo: UIFont.TextStyle, teto: CGFloat) -> UIFont {
        let padrao = UIFont.preferredFont(forTextStyle: estilo, compatibleWith: UITraitCollection(preferredContentSizeCategory: .large))
        return UIFontMetrics(forTextStyle: estilo).scaledFont(for: padrao, maximumPointSize: teto)
    }

    private func criar(_ botao: BotaoDoTopo) -> UIBarButtonItem {
        let pronto: UIBarButtonItem
        if botao.voltar && !botao.girando && botao.menu.isEmpty {
            // D-PROD-564: o voltar do sistema — só a seta, sem texto.
            let id = botao.id
            let seta = UIImage(systemName: "chevron.left", withConfiguration: UIImage.SymbolConfiguration(weight: .semibold))
            let toque = UIAction { [weak self] _ in self?.aoTocar?(id) }
            let volta = UIBarButtonItem(title: nil, image: seta, primaryAction: toque, menu: nil)
            volta.isEnabled = !botao.desativado
            volta.accessibilityLabel = botao.rotulo.isEmpty ? "Voltar" : botao.rotulo
            return volta
        }
        let imagem = UIImage(systemName: botao.simbolo) ?? UIImage(systemName: "circle")
        if botao.girando {
            let giro = UIActivityIndicatorView(style: .medium)
            giro.startAnimating()
            pronto = UIBarButtonItem(customView: giro)
        } else {
            if botao.menu.isEmpty {
                let id = botao.id
                let toque = UIAction { [weak self] _ in self?.aoTocar?(id) }
                pronto = UIBarButtonItem(title: nil, image: imagem, primaryAction: toque, menu: nil)
            } else {
                let menu = UIMenu(title: "", children: botao.menu.map { elemento($0, botao: botao.id) })
                pronto = UIBarButtonItem(title: nil, image: imagem, primaryAction: nil, menu: menu)
            }
        }
        pronto.isEnabled = !botao.desativado
        pronto.accessibilityLabel = botao.rotulo
        if !botao.destaque, let cor = TopoDoSistema.cor(botao.cor) { pronto.tintColor = cor }
        if botao.destaque {
            if #available(iOS 26.0, *) {
                // O botão cheio, na cor que a página mandou (o verde do Salvar), com o símbolo na cor de dentro.
                pronto.style = .prominent
                if let cor = TopoDoSistema.cor(botao.cor) { pronto.tintColor = cor }
                if !botao.girando, let corDentro = TopoDoSistema.cor(botao.corDoIcone), let base = imagem {
                    pronto.image = base.withTintColor(corDentro, renderingMode: .alwaysOriginal)
                }
            } else {
                // Sem o botão cheio, o ✓ fica no verde de texto da barra (o verde claro some no fundo claro).
                pronto.style = .done
            }
        }
        if #available(iOS 26.0, *), let selo = botao.selo, !selo.isEmpty {
            pronto.badge = .string(selo)
        }
        return pronto
    }

    private func elemento(_ item: ItemDoMenuDoTopo, botao: String) -> UIMenuElement {
        let imagem = item.simbolo.flatMap { UIImage(systemName: $0) }
        if !item.filhos.isEmpty {
            return UIMenu(
                title: item.titulo,
                image: imagem,
                options: item.emLinha ? .displayInline : [],
                children: item.filhos.map { elemento($0, botao: botao) }
            )
        }
        var atributos: UIMenuElement.Attributes = []
        if item.destrutivo { atributos.insert(.destructive) }
        if item.desativado { atributos.insert(.disabled) }
        let id = item.id
        let acao = UIAction(title: item.titulo, image: imagem, attributes: atributos, state: item.marcado ? .on : .off) { [weak self] _ in
            self?.aoEscolher?(botao, id)
        }
        if let subtitulo = item.subtitulo, !subtitulo.isEmpty { acao.subtitle = subtitulo }
        return acao
    }

    /// "#rrggbb" → cor. Qualquer outra coisa: sem cor (fica a do sistema).
    nonisolated static func cor(_ texto: String?) -> UIColor? {
        guard var hex = texto?.trimmingCharacters(in: .whitespacesAndNewlines), hex.hasPrefix("#") else { return nil }
        hex.removeFirst()
        guard hex.count == 6, let numero = UInt32(hex, radix: 16) else { return nil }
        let vermelho = CGFloat((numero >> 16) & 0xFF) / 255
        let verde = CGFloat((numero >> 8) & 0xFF) / 255
        let azul = CGFloat(numero & 0xFF) / 255
        return UIColor(red: vermelho, green: verde, blue: azul, alpha: 1)
    }
}

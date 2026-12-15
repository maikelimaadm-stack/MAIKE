import UIKit
import SwiftUI
import Capacitor
import GoogleMaps3D

/// D-PROD-584 — o modo 3D do Mapa Geral (só para ver), com o mapa 3D do Google (Maps 3D SDK for iOS).
///
/// A página monta a cena (pastos, linhas, nomes e a câmera: src/lib/mapa3d/cenaDo3D.js) e chama `abrir`. A tela abre em
/// tela cheia por cima do app; a página continua viva e recebe os eventos:
///  - "toque" {areaId}: tocou num pasto ou no nome dele; a página fecha o 3D e abre o detalhe do pasto;
///  - "fechado": o voltar da tela.
/// A chave vem da página (a mesma do mapa de hoje, VITE_GOOGLE_MAPS_IOS_KEY); nela tem que estar ligado o
/// "Maps 3D SDK for iOS" no Google Cloud.
///
/// R16: a tela é nova e fechada (só o mapa 3D e o voltar), por isso em SwiftUI, a forma que o Maps 3D SDK oferece,
/// numa UIHostingController apresentada pela ponte (UIKit). O voltar é só o ícone (chevron.left), no alto à esquerda.
/// O Maps 3D SDK pede iOS 16: o app passou a ir do iOS 16 em diante.
@objc(Mapa3DPlugin)
public class Mapa3DPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "Mapa3DPlugin"
    public let jsName = "Mapa3D"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "abrir", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "fechar", returnType: CAPPluginReturnPromise)
    ]

    private weak var tela: UIViewController?
    private static var chaveDefinida = false

    /// `{ cena, chave }`
    @objc func abrir(_ call: CAPPluginCall) {
        guard let bruta = call.getObject("cena") else {
            call.reject("sem-cena")
            return
        }
        let chave = call.getString("chave") ?? ""
        DispatchQueue.main.async { [weak self] in
            guard let self = self, let dono = self.bridge?.viewController else {
                call.reject("falha")
                return
            }
            guard let cena = CenaDo3D(bruta) else {
                call.reject("sem-cena")
                return
            }
            if !Mapa3DPlugin.chaveDefinida {
                guard !chave.isEmpty else {
                    call.reject("sem-chave")
                    return
                }
                GoogleMaps3D.Map.apiKey = chave
                Mapa3DPlugin.chaveDefinida = true
            }
            self.fecharTela(animado: false)
            let vista = TelaDoMapa3D(
                cena: cena,
                aoTocar: { [weak self] id in
                    self?.notifyListeners("toque", data: ["areaId": id])
                },
                aoVoltar: { [weak self] in
                    self?.fecharTela(animado: true)
                    self?.notifyListeners("fechado", data: [:])
                }
            )
            let hospedeira = UIHostingController(rootView: vista)
            hospedeira.modalPresentationStyle = .fullScreen
            var topo: UIViewController = dono
            while let acima = topo.presentedViewController, !acima.isBeingDismissed { topo = acima }
            self.tela = hospedeira
            topo.present(hospedeira, animated: true)
            call.resolve()
        }
    }

    @objc func fechar(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            self?.fecharTela(animado: true)
            call.resolve()
        }
    }

    private func fecharTela(animado: Bool) {
        guard let aberta = tela else { return }
        tela = nil
        aberta.dismiss(animated: animado)
    }
}

/// Um pedaço da cena com id (o ForEach do mapa pede `Identifiable`). A forma é criada uma vez só.
struct ItemDoMapa3D<Forma: MapContent>: Identifiable {
    let id: String
    let forma: Forma
}

/// A cena que a página mandou, já nas formas do Maps 3D SDK.
struct CenaDo3D {
    let camera: Camera
    let pastos: [ItemDoMapa3D<GoogleMaps3D.Polygon>]
    let contornos: [ItemDoMapa3D<GoogleMaps3D.Polyline>]
    let linhas: [ItemDoMapa3D<GoogleMaps3D.Polyline>]
    let nomes: [ItemDoMapa3D<Marker3D>]

    @MainActor
    init?(_ bruta: JSObject) {
        guard let c = bruta["camera"] as? JSObject,
              let lat = numero(c["lat"]), let lng = numero(c["lng"]) else { return nil }
        camera = Camera(
            center: LatLngAltitude(latitude: lat, longitude: lng, altitude: numero(c["altitude"]) ?? 0),
            heading: numero(c["rumo"]) ?? 0,
            tilt: numero(c["inclinacao"]) ?? 60,
            roll: 0,
            range: numero(c["distancia"]) ?? 2000
        )
        var pastos: [ItemDoMapa3D<GoogleMaps3D.Polygon>] = []
        var contornos: [ItemDoMapa3D<GoogleMaps3D.Polyline>] = []
        for (i, item) in ((bruta["pastos"] as? JSArray) ?? []).enumerated() {
            guard let p = item as? JSObject, let id = p["id"] as? String else { continue }
            let caminho = pontos(p["pontos"])
            guard caminho.count >= 3 else { continue }
            let preenchimento = cor(p["cor"] as? String, opacidade: numero(p["opacidade"]) ?? 0.5)
            let forma = GoogleMaps3D.Polygon(path: caminho, altitudeMode: .clampToGround)
                .style(GoogleMaps3D.Polygon.StyleOptions(fillColor: preenchimento, extruded: false))
            pastos.append(ItemDoMapa3D(id: id, forma: forma))
            // o contorno do pasto: a mesma volta, fechada, na cor da divisa
            let volta = caminho + [caminho[0]]
            let divisa = GoogleMaps3D.Polyline(path: volta, altitudeMode: .clampToGround)
                .stroke(GoogleMaps3D.Polyline.StrokeStyle(
                    strokeColor: cor(p["corDoContorno"] as? String, opacidade: 1),
                    strokeWidth: 2,
                    outerColor: .clear,
                    outerWidth: 0
                ))
            contornos.append(ItemDoMapa3D(id: "\(id)-\(i)", forma: divisa))
        }
        var linhas: [ItemDoMapa3D<GoogleMaps3D.Polyline>] = []
        for (i, item) in ((bruta["linhas"] as? JSArray) ?? []).enumerated() {
            guard let l = item as? JSObject else { continue }
            let caminho = pontos(l["pontos"])
            guard caminho.count >= 2 else { continue }
            let forma = GoogleMaps3D.Polyline(path: caminho, altitudeMode: .clampToGround)
                .stroke(GoogleMaps3D.Polyline.StrokeStyle(
                    strokeColor: cor(l["cor"] as? String, opacidade: 1),
                    strokeWidth: 3,
                    outerColor: .clear,
                    outerWidth: 0
                ))
            linhas.append(ItemDoMapa3D(id: "\((l["id"] as? String) ?? "")-\(i)", forma: forma))
        }
        var nomes: [ItemDoMapa3D<Marker3D>] = []
        for item in (bruta["nomes"] as? JSArray) ?? [] {
            guard let n = item as? JSObject, let id = n["id"] as? String, let texto = n["texto"] as? String,
                  let nLat = numero(n["lat"]), let nLng = numero(n["lng"]) else { continue }
            let marcador = Marker3D(
                position: LatLngAltitude(latitude: nLat, longitude: nLng, altitude: 0),
                altitudeMode: .clampToGround,
                collisionBehavior: .optionalAndHidesLowerPriority,
                extruded: false,
                label: texto
            )
            nomes.append(ItemDoMapa3D(id: id, forma: marcador))
        }
        self.pastos = pastos
        self.contornos = contornos
        self.linhas = linhas
        self.nomes = nomes
    }
}

/// A tela: o mapa 3D em tela cheia (satélite com relevo) e o voltar redondo no alto à esquerda.
struct TelaDoMapa3D: View {
    let cena: CenaDo3D
    let aoTocar: (String) -> Void
    let aoVoltar: () -> Void

    var body: some View {
        ZStack(alignment: .topLeading) {
            GoogleMaps3D.Map(initialCamera: cena.camera, mode: .satellite) {
                ForEach(cena.pastos) { pasto in
                    pasto.forma.onTap { aoTocar(pasto.id) }
                }
                ForEach(cena.contornos) { contorno in
                    contorno.forma
                }
                ForEach(cena.linhas) { linha in
                    linha.forma
                }
                ForEach(cena.nomes) { nome in
                    nome.forma.onTap { aoTocar(nome.id) }
                }
            }
            .ignoresSafeArea()

            Button(action: aoVoltar) {
                Image(systemName: "chevron.left")
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundColor(Color(uiColor: .label))
                    .frame(width: 44, height: 44)
                    .background(Circle().fill(Color(uiColor: .systemBackground)))
                    .shadow(color: Color.black.opacity(0.18), radius: 6, x: 0, y: 2)
            }
            .accessibilityLabel("Voltar ao mapa")
            .padding(.leading, 12)
            .padding(.top, 12)
        }
    }
}

/// Número da página (o JSON chega como Double, Int ou NSNumber).
private func numero(_ valor: JSValue?) -> Double? {
    if let d = valor as? Double { return d }
    if let i = valor as? Int { return Double(i) }
    if let n = valor as? NSNumber { return n.doubleValue }
    return nil
}

/// `[{ lat, lng }]` → pontos no chão.
private func pontos(_ valor: JSValue?) -> [LatLngAltitude] {
    guard let lista = valor as? JSArray else { return [] }
    return lista.compactMap { item in
        guard let p = item as? JSObject, let lat = numero(p["lat"]), let lng = numero(p["lng"]) else { return nil }
        return LatLngAltitude(latitude: lat, longitude: lng, altitude: 0)
    }
}

/// "#rrggbb" + opacidade → UIColor; cor inválida vira o cinza do pasto sem cor.
private func cor(_ hex: String?, opacidade: Double) -> UIColor {
    var texto = (hex ?? "").trimmingCharacters(in: .whitespaces)
    if texto.hasPrefix("#") { texto.removeFirst() }
    let valor = texto.count == 6 ? UInt32(texto, radix: 16) : nil
    let rgb = valor ?? 0x94A3B8
    return UIColor(
        red: CGFloat((rgb >> 16) & 0xFF) / 255,
        green: CGFloat((rgb >> 8) & 0xFF) / 255,
        blue: CGFloat(rgb & 0xFF) / 255,
        alpha: CGFloat(max(0, min(1, opacidade)))
    )
}

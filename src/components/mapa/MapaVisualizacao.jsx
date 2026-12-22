import React from "react";
import {
  AlertTriangle, ClipboardList, LocateFixed, MapPin, Package, PawPrint, Route, Ruler, Square, Type, Warehouse,
} from "lucide-react";
import { ESTILOS_PASTO } from "@/lib/maplibre/mapaGeralRender";
import { MODOS_COLORACAO } from "./MapaFiltrosAvancados";
import Chave from "@/components/ui/chave";
import { useCelular } from "@/components/common/MobileSheet";
import { B1LinhaEscolha, B1LinhasGrupo } from "@/components/cadastro/base1/B1Linhas";
import B1ChaveRow from "@/components/cadastro/base1/B1ChaveRow";
import { t } from "@/lib/i18n";

const TIPOS_MAPA = [
  { id: "roadmap", get label() { return t("common.mapa", "Mapa"); } },
  { id: "satellite", get label() { return t("maps.satelite", "Satélite"); } },
];

/** Nome curto e ícone de cada camada (ids de `camadasDoMapa`). */
const CAMADA_UI = {
  areas: { get label() { return t("maps.areas", "Áreas"); }, Icone: Square },
  nomes: { get label() { return t("maps.nomesDasAreas", "Nomes das áreas"); }, Icone: Type },
  hectares: { get label() { return t("maps.hectares", "Hectares"); }, Icone: Ruler },
  lotes: { get label() { return t("maps.lotes", "Lotes"); }, Icone: PawPrint },
  pontos: { get label() { return t("maps.pontosDeReferencia", "Pontos de referência"); }, Icone: MapPin },
  linhas: { get label() { return t("maps.linhasCercasRios", "Linhas (cercas, rios)"); }, Icone: Route },
  tarefas: { get label() { return t("maps.tarefas", "Tarefas"); }, Icone: ClipboardList },
  cochos: { get label() { return t("maps.cochos", "Cochos"); }, Icone: Package },
  depositos: { get label() { return t("maps.depositos", "Depósitos"); }, Icone: Warehouse },
  alertas: { get label() { return t("maps.alertas", "Alertas"); }, Icone: AlertTriangle },
  localizacao: { get label() { return t("maps.minhaLocalizacao", "Minha localização"); }, Icone: LocateFixed },
};

const ROTULO_MODO = {
  get padrao() { return t("maps.corDaArea", "Cor da área"); },
  get tipo_cultura() { return t("maps.cultura", "Cultura"); },
  get aproveitamento() { return t("maps.aproveitamento", "Aproveitamento"); },
  get ocupacao() { return t("maps.ocupacao", "Ocupação"); },
  get categoria_gado() { return t("common.categoria", "Categoria"); },
  get tipo_pastagem() { return t("maps.pastagem", "Pastagem"); },
  ua_ha: "UA/ha",
  get situacao_pasto() { return t("common.situacao", "Situação"); },
};

/** Mini desenho de dois pastos no estilo escolhido (traço neutro). */
function MiniEstilo({ estilo }) {
  return (
    <svg viewBox="0 0 20 14" className={`mk-vis__ico mk-vis__ico--${estilo}`} aria-hidden>
      <path d="M1.5 3 L10 1.5 L10.8 8 L2.5 11 Z" />
      <path d="M10 1.5 L18.5 3.2 L17.4 12.5 L10.8 8 Z" />
    </svg>
  );
}

/**
 * Painel "Visualização" do Mapa Geral (D-PROD-132): como o mapa é desenhado,
 * em controles discretos — tipo de mapa e estilo dos pastos em escolhas
 * segmentadas e "colorir pastos por" em fichas pequenas. O "mostrar ou não"
 * (camadas) fica no botão Filtros; `camadas` aqui é opcional.
 *
 * @param {{
 *   mapType: string, setMapType: (t: string) => void,
 *   estiloPasto: string, setEstiloPasto: (e: string) => void,
 *   modoColoracao: string, setModoColoracao: (m: string) => void,
 *   podeColorir?: boolean,
 *   camadas?: Array<{ id: string, label: string, checked: boolean, onChange: () => void }>,
 *   modosColoracao?: readonly string[] | null,
 * }} props
 */
export default function MapaVisualizacao({ mapType, setMapType, estiloPasto, setEstiloPasto, modoColoracao, setModoColoracao, podeColorir = true, camadas = [], modosColoracao = null }) {
  const celular = useCelular();
  // D-PROD-642: cada aba do mapa tem as suas cores (`mapaFoco.js`); aba sem cor de área (Pontos, Tarefas,
  // Atividades) não mostra o "Colorir pastos por".
  const modos = Array.isArray(modosColoracao) ? MODOS_COLORACAO.filter((m) => modosColoracao.includes(m.id)) : MODOS_COLORACAO;
  const mostraCores = modos.length > 1;
  // MODELO BASE1 DO CELULAR (D-PROD-593): cada escolha é a linha de escolha do modelo (nunca botões lado a lado) e
  // cada camada, a linha com a chave; os grupos são cartões. Computador e tablet: o desenho de sempre, abaixo.
  if (celular) {
    return (
      <div className="mk-vis-b1" data-testid="mapa-visualizacao-modelo">
        <B1LinhasGrupo titulo={t("common.mapa", "Mapa")}>
          <B1LinhaEscolha rotulo={t("maps.tipoDeMapa", "Tipo de mapa")} valor={mapType} opcoes={TIPOS_MAPA.map((t) => ({ id: t.id, rotulo: t.label }))} onEscolher={setMapType} obrigatorio semPesquisa testId="mapa-vis-tipo" />
          {podeColorir ? (
            <>
              <B1LinhaEscolha rotulo={t("maps.estiloDosPastos", "Estilo dos pastos")} valor={estiloPasto} opcoes={ESTILOS_PASTO.map((e) => ({ id: e.id, rotulo: e.label }))} onEscolher={setEstiloPasto} obrigatorio semPesquisa testId="mapa-vis-estilo" />
              {mostraCores ? <B1LinhaEscolha rotulo={t("maps.colorirPastosPor", "Colorir pastos por")} valor={modoColoracao} opcoes={modos.map((m) => ({ id: m.id, rotulo: m.label }))} onEscolher={setModoColoracao} obrigatorio semPesquisa testId="mapa-vis-cores" /> : null}
            </>
          ) : null}
        </B1LinhasGrupo>
        {camadas.length ? (
          <B1LinhasGrupo titulo={t("maps.mostrarNoMapa", "Mostrar no mapa")}>
            {camadas.map((c) => (
              <B1ChaveRow key={c.id} label={(CAMADA_UI[c.id] || { label: c.label }).label} checked={Boolean(c.checked)} onChange={() => c.onChange()} controlId={`mapa-vis-camada-${c.id}`} />
            ))}
          </B1LinhasGrupo>
        ) : null}
      </div>
    );
  }
  return (
    <div className="mk-vis">
      <section className="mk-vis__secao" aria-label={t("maps.tipoDeMapa", "Tipo de mapa")}>
        <h3 className="mk-vis__titulo">{t("maps.tipoDeMapa", "Tipo de mapa")}</h3>
        <div className="mk-vis__seg" role="group">
          {TIPOS_MAPA.map((t) => (
            <button key={t.id} type="button" aria-pressed={mapType === t.id} className="mk-vis__seg-op" onClick={() => setMapType(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
      </section>

      {podeColorir ? (
        <>
          <section className="mk-vis__secao" aria-label={t("maps.estiloDosPastos", "Estilo dos pastos")}>
            <h3 className="mk-vis__titulo">{t("maps.estiloDosPastos", "Estilo dos pastos")}</h3>
            <div className="mk-vis__seg" role="group">
              {ESTILOS_PASTO.map((e) => (
                <button key={e.id} type="button" aria-pressed={estiloPasto === e.id} className="mk-vis__seg-op" onClick={() => setEstiloPasto(e.id)}>
                  <MiniEstilo estilo={e.id} />
                  {e.label}
                </button>
              ))}
            </div>
          </section>

          {mostraCores ? (
          <section className="mk-vis__secao" aria-label={t("maps.colorirPastosPor", "Colorir pastos por")}>
            <h3 className="mk-vis__titulo">{t("maps.colorirPastosPor", "Colorir pastos por")}</h3>
            <div className="mk-vis__chips" role="group">
              {modos.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={modoColoracao === m.id}
                  title={m.label}
                  className="mk-vis__chip"
                  onClick={() => setModoColoracao(m.id)}>
                  {ROTULO_MODO[m.id] || m.label}
                </button>
              ))}
            </div>
          </section>
          ) : null}
        </>
      ) : null}

      {camadas.length ? (
        <section className="mk-vis__secao" aria-label={t("maps.mostrarNoMapa", "Mostrar no mapa")}>
          <h3 className="mk-vis__titulo">{t("maps.mostrarNoMapa", "Mostrar no mapa")}</h3>
          <ul className="mk-vis__lista">
            {camadas.map((c) => {
              const ui = CAMADA_UI[c.id] || { label: c.label, Icone: Square };
              const Icone = ui.Icone;
              return (
                <li key={c.id}>
                  {/* D-PROD-564: "nome · chave", o interruptor único do sistema. */}
                  <Chave
                    className="mk-vis__linha"
                    checked={Boolean(c.checked)}
                    onCheckedChange={() => c.onChange()}
                    aria-label={ui.label}
                    icone={<Icone size={14} aria-hidden className="mk-vis__linha-ic" />}
                    label={<span className="mk-vis__linha-txt">{ui.label}</span>} />
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

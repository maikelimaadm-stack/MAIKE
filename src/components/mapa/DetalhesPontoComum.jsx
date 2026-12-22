import React from "react";
import { MapPin } from "lucide-react";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { Cartao, Celula, Grade, Linha } from "@/components/mapa/detalhes-lote/blocos";
import { textoOuVazio } from "@/components/bebedouros/cartoesDoBebedouro";
import { rotuloDoTipoDePonto, tipoDoPontoNoFiltro } from "@/domain/mapa/mapaGeralDerivados";
import { parseVertex } from "@/lib/geografia";
import { t } from "@/lib/i18n";

/**
 * D-PROD-726 — o detalhe do ponto comum (porteira, curral, casa…) no toque do mapa, no mesmo desenho do bebedouro e só
 * de leitura. O cadastro do ponto não guarda área nem setor: `area` é a que contém o ponto no mapa. Editar continua
 * no editor do mapa.
 *
 * @param {{ ponto: any, area?: any, setorNome?: string, imagem?: string | null }} props
 */
export default function DetalhesPontoComum({ ponto, area = null, setorNome = "", imagem = null }) {
  const tipo = rotuloDoTipoDePonto(tipoDoPontoNoFiltro(ponto, "referencia"));
  const nome = String(ponto?.nome ?? "").trim();
  const lugar = parseVertex(ponto?.coordenadas);
  return (
    <CascaDetalhe titulo={nome || tipo} sub={nome ? tipo : ""} className="mk-dp-ponto-comum">
      <Cartao icone={imagem ? undefined : MapPin} imagem={imagem || undefined} titulo={nome || tipo} sub={nome ? tipo : undefined}>
        <Grade>
          <Celula rotulo={t("livestock.numero", "Número")} valor={textoOuVazio(ponto?.numero_ponto)} />
          <Celula rotulo={t("maps.sigla", "Sigla")} valor={textoOuVazio(ponto?.sigla)} />
          <Celula rotulo={t("maps.area", "Área")} valor={textoOuVazio(area?.nome)} />
          <Celula rotulo={t("maps.setor", "Setor")} valor={textoOuVazio(setorNome)} />
        </Grade>
        <Linha rotulo={t("maps.coordenadas", "Coordenadas")} valor={textoOuVazio(lugar ? `${lugar.lat.toFixed(6)}, ${lugar.lng.toFixed(6)}` : "")} />
        <Linha rotulo={t("common.observacoes", "Observações")} valor={textoOuVazio(ponto?.observacoes)} quebra />
      </Cartao>
    </CascaDetalhe>
  );
}

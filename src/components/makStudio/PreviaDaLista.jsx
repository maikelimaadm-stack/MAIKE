import React, { useMemo } from "react";
import Base1Grid from "@/components/cadastro/base1/Base1Grid";
import { PortalComprasSkinContext } from "@/components/cadastro/base1/portalComprasSkinContext";
import { compararTexto } from "@/components/cadastro/base1/compararTextoBase1";
import { useCelular } from "@/components/common/MobileSheet";
import SeloDoRegistro from "./SeloDoRegistro";
import SelosDaOpcao from "./SelosDaOpcao";
import { Cartao, Linha, Linhas, Nota } from "./PecasDoStudio";
import { SITUACAO, chaveDaOrdem, colunasDaTabela, nomeDoGrupo, textoDaCelula, valorDaCelula } from "./TabelaDoModulo";
import { listaDeExemplo } from "@/domain/makStudio/listaDeExemplo";
import { linhaDoCelular, semAUnidade, valorNoRegistro } from "@/domain/makStudio/usoNaTela";
import { t } from "@/lib/i18n";
import { campoDe } from "../../../compartilhado/makStudio/definicao.js";
import { listaDoModulo } from "../../../compartilhado/makStudio/tela.js";

const NADA_MARCADO = /** @type {Set<string>} */ (new Set());
const nada = () => {};

/** Como a lista fica, com três registros inventados. @param {{ definicao: Record<string, any>, hoje: string, usuario: { id: string, rotulo: string } }} props */
export default function PreviaDaLista({ definicao, hoje, usuario }) {
  const celular = useCelular();
  const lista = useMemo(() => listaDoModulo(definicao, null), [definicao]);
  const { registros, totais } = useMemo(() => listaDeExemplo(definicao, { hoje, usuario }), [definicao, hoje, usuario]);
  const colunas = colunasDaTabela(lista).filter((c) => c.default !== false);
  const grupoDe = (/** @type {any} */ r) => (lista.agrupar ? nomeDoGrupo(definicao, r, lista.agrupar) : "");
  const grupos = [...new Set(registros.map(grupoDe))].sort(compararTexto);
  const nomes = (/** @type {string[]} */ ids) => ids.map((id) => campoDe(definicao, id)?.rotulo).filter(Boolean).join(", ");
  const rapidos = nomes(lista.filtros.filter((/** @type {any} */ f) => f.rapido).map((/** @type {any} */ f) => f.id));
  const somas = Object.entries(totais).map(([id, v]) => `${semAUnidade(campoDe(definicao, id)?.rotulo)} ${valorNoRegistro(campoDe(definicao, id), v, { comUnidade: true })}`).join(" · ");
  return (
    <Cartao titulo={t("studio.comoALista", "Como a lista fica")} testId="studio-previa-lista">
      {rapidos ? <Nota>{t("studio.previaDosFiltros", "Filtros rápidos: {{campos}}", { campos: rapidos })}</Nota> : null}
      {celular || lista.modo === "cartoes" ? (
        grupos.map((g) => (
          <React.Fragment key={g}>
            {g ? <Nota>{g}</Nota> : null}
            <Linhas>
              {registros.filter((r) => grupoDe(r) === g).map((r) => { const { titulo, detalhe, selos = [] } = linhaDoCelular(definicao, lista.colunas, r); return <Linha key={r.id} testId="studio-previa-linha" nome={titulo} detalhe={selos.length ? <>{selos.map((id) => <React.Fragment key={id}><SelosDaOpcao campo={campoDe(definicao, id) ?? {}} valor={r.valores[id]} /> </React.Fragment>)}{detalhe}</> : detalhe} lado={<SeloDoRegistro registro={r} />} />; })}
            </Linhas>
          </React.Fragment>
        ))
      ) : (
        <PortalComprasSkinContext.Provider value>
          <Base1Grid
            columns={colunas.map((c) => ({ key: c.id, label: c.label, sortable: false, align: c.align, width: c.width, text: (/** @type {any} */ r) => textoDaCelula(definicao, r, c.id), ...(c.id === SITUACAO ? { render: (/** @type {any} */ r) => <SeloDoRegistro registro={r} /> } : campoDe(definicao, c.id)?.opcoes ? { render: (/** @type {any} */ r) => valorDaCelula(campoDe(definicao, c.id), r.valores[c.id]) } : {}) }))}
            rows={registros} referenceHeaders colunaSelecao={false} selecaoSticky={false} emptyText=""
            sort={{ key: chaveDaOrdem(definicao, lista), dir: lista.ordem.direcao }}
            selected={NADA_MARCADO} onSelectClick={nada} onToggle={nada} onToggleAll={nada}
          />
        </PortalComprasSkinContext.Provider>
      )}
      {somas ? <Nota>{t("studio.previaDaSoma", "Soma: {{valores}}", { valores: somas })}</Nota> : null}
      <Nota>{t("studio.previaInventada", "São três registros inventados, só para mostrar. Nada disso é gravado.")}</Nota>
    </Cartao>
  );
}

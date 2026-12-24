import React, { useState } from "react";
import JanelaDoCampo from "./JanelaDoCampo";
import { partesDoFormulario } from "./AbaCampos";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { descricaoDoTipo } from "@/domain/makStudio/textosDoStudio";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { camposVivos } from "../../../compartilhado/makStudio/definicao.js";

const [Novo, Editar, Abrir] = [ICONE_DA_ACAO.novo.web, ICONE_DA_ACAO.editar.web, ICONE_DA_ACAO.seguinte.web];

/** Como a pessoa preenche o campo: "Escolher em Máquinas", "Data"… @param {any} c @param {any} modulos */
const comoPreenche = (c, modulos) => {
  if (c.formula || c.total) return t("studio.contaSozinho", "Calcula sozinho");
  if (c.tipo === "numero_automatico") return t("studio.preencheSozinho", "Preenche sozinho");
  if (Array.isArray(c.campos)) return camposVivos(c).map((/** @type {any} */ f) => f.rotulo).join(", ");
  return descricaoDoTipo(c, modulos);
};

/**
 * O formulário como vai ficar, e cada campo é o botão que o muda: a prévia e os campos numa tela só.
 * @param {{ mesa: import("./useMesaDoStudio").MesaDoStudio, irPara: (aba: string) => void }} props
 */
export default function MontarOModulo({ mesa, irPara }) {
  const def = /** @type {Record<string, any>} */ (mesa.modulo);
  const [janela, setJanela] = useState(/** @type {null|{ campo: any, secao: string|null }} */ (null));
  const partes = partesDoFormulario(def);
  const secoes = partes.filter((p) => p.id !== null).map((p) => ({ id: String(p.id), rotulo: p.rotulo }));
  const publicados = mesa.conjunto?.pecas.find((p) => p.chave !== "aplicativo")?.publicados ?? [];
  const ajustes = [
    { id: "lista", nome: t("studio.ajusteLista", "O que aparece na lista"), nota: t("studio.ajusteListaNota", "Colunas, filtros, somas, quadro e calendário") },
    { id: "regras", nome: t("studio.ajusteRegras", "Avisos e aprovação"), nota: t("studio.ajusteRegrasNota", "Avisar, impedir, pedir aprovação e lançar em outro módulo") },
    { id: "aplicativo", nome: t("studio.ajusteAplicativo", "No celular"), nota: t("studio.ajusteAplicativoNota", "Uso sem internet, tela de início e atalhos") },
    { id: "versoes", nome: t("studio.ajusteVersoes", "Voltar ao que era antes"), nota: t("studio.ajusteVersoesNota", "Cada mudança que entrou em uso fica guardada") },
  ];
  return (
    <div data-testid="studio-montar">
      {partes.map((parte) => (
        <section key={parte.id ?? "outros"} className="mk-montar__parte">
          <h3>{parte.rotulo}</h3>
          <div className="mk-montar__campos">
            {parte.campos.map((c) => (
              <button key={c.id} type="button" className={cn("mk-montar__campo", Array.isArray(c.campos) && "is-largo")} onClick={() => (Array.isArray(c.campos) ? irPara("campos") : setJanela({ campo: c, secao: parte.id }))} aria-label={t("studio.mudarCampo", "Mudar {{campo}}", { campo: c.rotulo })} data-testid={`studio-campo-${c.id}`}>
                <span className="mk-montar__nome">{c.rotulo}{c.obrigatorio === true ? <em> *</em> : null}</span>
                <span className="mk-montar__tipo">{comoPreenche(c, mesa.modulos)}</span>
                <Editar aria-hidden />
              </button>
            ))}
            <button type="button" className="mk-montar__campo is-novo" onClick={() => setJanela({ campo: null, secao: parte.id })} disabled={mesa.guardando}><Novo aria-hidden /> {t("studio.novoCampo", "Novo campo")}</button>
          </div>
        </section>
      ))}
      <section className="mk-montar__parte">
        <h3>{t("studio.maisAjustes", "Mais ajustes")}</h3>
        <p className="mk-studio__nota">{t("studio.jaVemPronto", "Já vem tudo arrumado. Mexa só se precisar.")}</p>
        <ul className="mk-studio__linhas">
          {ajustes.map((a) => <li key={a.id}><button type="button" className="mk-studio__linha mk-montar__ajuste" onClick={() => irPara(a.id)}><span className="mk-studio__texto"><b>{a.nome}</b><span>{a.nota}</span></span><Abrir aria-hidden /></button></li>)}
        </ul>
      </section>
      {janela ? <JanelaDoCampo campo={janela.campo} definicao={def} emUso={Boolean(janela.campo) && publicados.includes(janela.campo.id)} secao={janela.secao} secoes={secoes} modulos={mesa.modulos} salvar={(a) => mesa.mudar("modulo", a)} aoFechar={() => setJanela(null)} /> : null}
    </div>
  );
}

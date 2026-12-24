import React from "react";
import Base1PanelTabs from "@/components/cadastro/base1/Base1PanelTabs";
import { B1TituloGrupo, DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import { useCelular } from "@/components/common/MobileSheet";
import CampoDoModulo from "./CampoDoModulo";
import { MenuDaLinha } from "./PecasDoStudio";
import { novoIdDoAparelho } from "@/lib/offline/idDoAparelho";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";
import { LIMITES } from "../../../compartilhado/makStudio/constantes.js";
import { escolherCadastro } from "../../../compartilhado/makStudio/tela.js";

const Mais = ICONE_DA_ACAO.novo.web;

/** O nome da seção, com o número dela. @param {any[]} secoes @param {number} i */
const nomeDaSecao = (secoes, i) => `${i + 1}. ${secoes[i].rotulo ?? (secoes.length === 1 ? t("studio.dados", "Dados") : t("studio.outrosDados", "Outros dados"))}`;

/**
 * O formulário de um módulo criado: as seções viram guias no computador e grupos no celular. Serve à prévia e ao uso.
 * @param {{ tela: any, secao: string, aoMudarSecao: (id: string) => void, por: (campo: any, valor: any) => void, novos?: string[],
 *   emUso?: Parameters<typeof CampoDoModulo>[0]["emUso"], depoisDaSecao?: (secao: any) => React.ReactNode, formId?: string, aoEnviar?: () => void, testId: string }} props
 *   `tela`: o que `formularioDoRegistro` descreve; `depoisDaSecao`: um aviso no pé da seção
 */
export default function FormularioDoModulo({ tela, secao, aoMudarSecao, por, novos = [], emUso = undefined, depoisDaSecao = undefined, formId = undefined, aoEnviar = undefined, testId }) {
  const celular = useCelular();
  const secoes = /** @type {any[]} */ (tela.secoes);
  const abas = secoes.map((s, i) => ({ id: s.id, label: nomeDaSecao(secoes, i) }));
  /** Os itens como estão na tela, com o que ainda está errado. @param {any} campo @returns {any[]} */
  const linhasDe = (campo) => campo.itens.map((/** @type {any} */ l) => ({ linha_id: l.linha_id, valores: l.valores }));
  // O cadastro escolhido no item leva junto o que, no mesmo item, depende dele, também o que uma condição escondeu.
  const porNaLinha = (/** @type {any} */ campo, /** @type {any} */ item, /** @type {any} */ f, /** @type {any} */ valor) => {
    const muda = f.controle === "cadastro" && !f.multiplo ? escolherCadastro({ campos: campo.colunas }, f.id, valor, item.valores).entrada : { [f.id]: valor };
    por(campo, linhasDe(campo).map((l) => (l.linha_id === item.linha_id ? { ...l, valores: { ...l.valores, ...muda } } : l)));
  };
  const cabeMais = (/** @type {any} */ campo) => campo.itens.length < LIMITES.linhas;
  const itens = (/** @type {any} */ campo) => (
    <React.Fragment key={campo.id}>
      <B1TituloGrupo titulo={campo.rotulo}>
        {campo.editavel ? (
          <button type="button" className="tb-btn tb-btn-gray" disabled={!cabeMais(campo)} onClick={() => por(campo, [...linhasDe(campo), { linha_id: novoIdDoAparelho(), valores: {} }])}>
            <Mais className="h-4 w-4" aria-hidden /> {t("studio.item", "Item")}
          </button>
        ) : null}
      </B1TituloGrupo>
      {campo.erro ? <p className="col-span-12 mg-b1-field-msg" role="alert">{campo.erro}</p> : campo.ajuda ? <p className="col-span-12 mk-studio__nota">{campo.ajuda}</p> : null}
      {campo.itens.map((/** @type {any} */ l, /** @type {number} */ n) => {
        const campos = l.campos.map((/** @type {any} */ f) => (
          <CampoDoModulo key={`${l.linha_id}.${f.id}`} campo={{ ...f, id: `${l.linha_id}.${f.id}`, origem: `${campo.id}.${f.id}`, valores_do_item: l.valores }} emUso={emUso} onChange={(v) => porNaLinha(campo, l, f, v)} />
        ));
        if (!campo.editavel) return campos;
        // No celular os três pontos ficam na linha do número do item; no computador, ao lado dos campos.
        const menu = (
          <div key={`${l.linha_id}.acoes`} className={celular ? "col-span-12 mk-studio__item-cab" : undefined}>
            {celular ? <span>{t("studio.itemNumero", "Item {{numero}}", { numero: n + 1 })}</span> : null}
            <MenuDaLinha
              rotulo={t("studio.opcoesDoItem", "Opções do item {{numero}}", { numero: n + 1 })}
              itens={[
                { id: "duplicar", titulo: t("common.duplicar", "Duplicar"), simbolo: "doc.on.doc", desativado: !cabeMais(campo), fazer: () => por(campo, linhasDe(campo).flatMap((x, i) => (i === n ? [x, { linha_id: novoIdDoAparelho(), valores: { ...x.valores } }] : [x]))) },
                { id: "tirar", titulo: t("studio.tirar", "Tirar"), simbolo: "trash", destrutivo: true, fazer: () => por(campo, linhasDe(campo).filter((x) => x.linha_id !== l.linha_id)) },
              ]}
            />
          </div>
        );
        return celular ? [menu, ...campos] : <div key={l.linha_id} className="mk-studio__item"><div className="mg-b1-form-grid">{campos}</div>{menu}</div>;
      })}
    </React.Fragment>
  );
  // Todos os campos podem estar ocultos ou restritos para esta pessoa.
  if (!abas.length) return <p className="mk-studio__nota" role="status" data-testid={testId}>{t("studio.semCampoParaVoce", "Nenhum campo deste módulo está liberado para você.")}</p>;
  return (
    <form id={formId} className="b1 w-full min-h-0" noValidate onSubmit={(e) => { e.preventDefault(); aoEnviar?.(); }} data-testid={testId} data-densidade={DENSIDADE_BASE1}>
      <Base1PanelTabs
        tabs={abas}
        value={abas.some((a) => a.id === secao) ? secao : abas[0].id}
        onChange={aoMudarSecao}
        renderPanel={(id) => {
          const s = secoes.find((x) => x.id === id);
          return (
            <>
              <div className="mg-b1-form-grid w-full min-h-0">
                {s?.grupos.flat().map((/** @type {any} */ c) => (c.itens ? itens(c) : <CampoDoModulo key={c.id} campo={c} novo={novos.includes(c.id)} emUso={emUso} onChange={(v) => por(c, v)} />))}
              </div>
              {s && depoisDaSecao ? depoisDaSecao(s) : null}
            </>
          );
        }}
      />
    </form>
  );
}

import React from "react";
import Base1PanelTabs from "@/components/cadastro/base1/Base1PanelTabs";
import { B1TituloGrupo, DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import CampoDoModulo from "./CampoDoModulo";
import { novoIdDoAparelho } from "@/lib/offline/idDoAparelho";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";

const Mais = ICONE_DA_ACAO.novo.web;
const Tirar = ICONE_DA_ACAO.excluir.web;

/** O nome da seção, com o número dela. @param {any[]} secoes @param {number} i */
const nomeDaSecao = (secoes, i) => `${i + 1}. ${secoes[i].rotulo ?? (secoes.length === 1 ? t("studio.dados", "Dados") : t("studio.outrosDados", "Outros dados"))}`;

/**
 * O formulário de um módulo criado: as seções viram guias no computador e grupos no celular. Serve à prévia e ao uso.
 * @param {{ tela: any, secao: string, aoMudarSecao: (id: string) => void, por: (campo: any, valor: any) => void, novos?: string[],
 *   emUso?: Parameters<typeof CampoDoModulo>[0]["emUso"], depoisDaSecao?: (secao: any) => React.ReactNode, formId?: string, aoEnviar?: () => void, testId: string }} props
 *   `tela`: o que `formularioDoRegistro` descreve; `depoisDaSecao`: um aviso no pé da seção
 */
export default function FormularioDoModulo({ tela, secao, aoMudarSecao, por, novos = [], emUso = undefined, depoisDaSecao = undefined, formId = undefined, aoEnviar = undefined, testId }) {
  const secoes = /** @type {any[]} */ (tela.secoes);
  const abas = secoes.map((s, i) => ({ id: s.id, label: nomeDaSecao(secoes, i) }));
  const linhasDe = (/** @type {string} */ id) => /** @type {any[]} */ (tela.valores[id] ?? []);
  const porNaLinha = (/** @type {any} */ campo, /** @type {string} */ linha, /** @type {string} */ item, /** @type {any} */ valor) =>
    por(campo, linhasDe(campo.id).map((l) => (l.linha_id === linha ? { ...l, valores: { ...l.valores, [item]: valor } } : l)));
  const itens = (/** @type {any} */ campo) => (
    <React.Fragment key={campo.id}>
      <B1TituloGrupo titulo={campo.rotulo}>
        {campo.editavel ? (
          <button type="button" className="tb-btn tb-btn-gray" onClick={() => por(campo, [...linhasDe(campo.id), { linha_id: novoIdDoAparelho(), valores: {} }])}>
            <Mais className="h-4 w-4" aria-hidden /> {t("studio.item", "Item")}
          </button>
        ) : null}
      </B1TituloGrupo>
      {campo.itens.map((/** @type {any} */ l, /** @type {number} */ n) => [...l.campos.map((/** @type {any} */ f) => (
        <CampoDoModulo key={`${l.linha_id}.${f.id}`} campo={{ ...f, id: `${l.linha_id}.${f.id}`, origem: `${campo.id}.${f.id}`, valores_do_item: linhasDe(campo.id).find((x) => x.linha_id === l.linha_id)?.valores ?? {} }} emUso={emUso} onChange={(v) => porNaLinha(campo, l.linha_id, f.id, v)} />
      )), campo.editavel ? (
        <button key={`${l.linha_id}.tirar`} type="button" className="tb-btn tb-btn-gray mk-studio__tirar-item" aria-label={t("studio.tirarItem", "Tirar o item {{numero}}", { numero: n + 1 })} onClick={() => por(campo, linhasDe(campo.id).filter((x) => x.linha_id !== l.linha_id))}>
          <Tirar className="h-4 w-4" aria-hidden /> {t("studio.tirar", "Tirar")}
        </button>
      ) : null])}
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

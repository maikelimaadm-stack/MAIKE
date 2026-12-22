import React, { useMemo, useState } from "react";
import Base1PanelTabs from "@/components/cadastro/base1/Base1PanelTabs";
import { B1TituloGrupo, DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import CampoDaPrevia from "./CampoDaPrevia";
import { novoIdDoAparelho } from "@/lib/offline/idDoAparelho";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";
import { ACOES_DO_MODULO } from "../../../compartilhado/makStudio/constantes.js";
import { entradaInicial, escolherCadastro, formularioDoRegistro } from "../../../compartilhado/makStudio/tela.js";

const Mais = ICONE_DA_ACAO.novo.web;

/**
 * O formulário como vai ficar, com as contas, as condições e as recusas de verdade. Nada do que se digita aqui é gravado.
 * @param {{ definicao: Record<string, any>, novos: string[], hoje: string, usuario: { id: string, rotulo: string }, secao: string, aoMudarSecao: (id: string) => void }} props
 */
export default function PreviaDoFormulario({ definicao, novos, hoje, usuario, secao, aoMudarSecao }) {
  const contexto = useMemo(() => ({ hoje, agora: new Date().toISOString(), usuario, grupos: null }), [hoje, usuario]);
  const [digitado, setDigitado] = useState(/** @type {Record<string, any>} */ ({}));
  const tela = useMemo(() => {
    const existem = new Set((definicao.campos ?? []).map((/** @type {any} */ c) => c.id));
    const entrada = Object.fromEntries(Object.entries({ ...entradaInicial(definicao, contexto), ...digitado }).filter(([id]) => existem.has(id)));
    return formularioDoRegistro(definicao, { entrada, contexto, acoes: ACOES_DO_MODULO });
  }, [definicao, digitado, contexto]);

  const por = (/** @type {any} */ campo, /** @type {any} */ valor) => setDigitado((d) => ({ ...d, ...(campo.controle === "cadastro" && !campo.multiplo ? escolherCadastro(definicao, campo.id, valor, tela.valores).entrada : { [campo.id]: valor }) }));
  const linhasDe = (/** @type {string} */ id) => /** @type {any[]} */ (tela.valores[id] ?? []);
  const porNaLinha = (/** @type {string} */ id, /** @type {string} */ linha, /** @type {string} */ item, /** @type {any} */ valor) =>
    setDigitado((d) => ({ ...d, [id]: linhasDe(id).map((l) => (l.linha_id === linha ? { ...l, valores: { ...l.valores, [item]: valor } } : l)) }));

  const secoes = tela.secoes;
  if (!secoes.length) return <div className="mk-studio__cartao"><p className="mk-studio__nota">{t("studio.semCampos", "Ainda não há campos. Inclua o primeiro em Campos, ou peça na conversa.")}</p></div>;

  const abas = secoes.map((/** @type {any} */ s, /** @type {number} */ i) => ({ id: s.id, label: `${i + 1}. ${s.rotulo ?? (secoes.length === 1 ? t("studio.dados", "Dados") : t("studio.outrosDados", "Outros dados"))}` }));
  const itens = (/** @type {any} */ campo) => (
    <React.Fragment key={campo.id}>
      <B1TituloGrupo titulo={campo.rotulo}>
        {campo.editavel ? (
          <button type="button" className="tb-btn tb-btn-gray" onClick={() => por(campo, [...linhasDe(campo.id), { linha_id: novoIdDoAparelho(), valores: {} }])}>
            <Mais className="h-4 w-4" aria-hidden /> {t("studio.item", "Item")}
          </button>
        ) : null}
      </B1TituloGrupo>
      {campo.itens.map((/** @type {any} */ l) => l.campos.map((/** @type {any} */ f) => (
        <CampoDaPrevia key={`${l.linha_id}.${f.id}`} campo={{ ...f, id: `${l.linha_id}.${f.id}` }} onChange={(v) => porNaLinha(campo.id, l.linha_id, f.id, v)} />
      )))}
    </React.Fragment>
  );
  return (
    <div className="mg-form-scroll mk-studio__previa">
      <div className="mg-b1-record-form">
        <form className="b1 w-full min-h-0" noValidate onSubmit={(e) => e.preventDefault()} data-testid="studio-previa" data-densidade={DENSIDADE_BASE1}>
          <Base1PanelTabs
            tabs={abas}
            value={abas.some((/** @type {any} */ a) => a.id === secao) ? secao : abas[0].id}
            onChange={aoMudarSecao}
            renderPanel={(id) => (
              <div className="mg-b1-form-grid w-full min-h-0">
                {secoes.find((/** @type {any} */ s) => s.id === id)?.grupos.flat().map((/** @type {any} */ c) => (c.itens ? itens(c) : <CampoDaPrevia key={c.id} campo={c} novo={novos.includes(c.id)} onChange={(v) => por(c, v)} />))}
              </div>
            )}
          />
        </form>
      </div>
    </div>
  );
}

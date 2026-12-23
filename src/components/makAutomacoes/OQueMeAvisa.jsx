import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { B1Switch } from "@/components/cadastro/base1/Base1Ui";
import { Botao, Nota } from "@/components/makStudio/PecasDoStudio";
import { Campos, Escolha } from "./PecasDaAutomacao";
import { CHAVE_DAS_AUTOMACOES } from "./useMesaDaAutomacao";
import { HORAS_DO_DIA } from "@/domain/makAutomacoes/palavras";
import { nomeDaCategoria } from "@/domain/makAutomacoes/avisos";
import { fraseDaRecusa, guardarPreferenciasDeAviso, preferenciasDeAviso } from "@/services/makAutomacoesService";
import { notifySuccess } from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";

const PADRAO = Object.freeze({ de: 21, ate: 6 });
const semNet = () => t("automation.confiraAInternet", "Confira a internet e tente de novo.");

/** O que a pessoa quer que avise e em que horas não. Vale para ela em todas as fazendas. @param {{ aoGuardar: () => void, aoFechar: () => void }} props */
export default function OQueMeAvisa({ aoGuardar, aoFechar }) {
  const cliente = useQueryClient();
  const chave = [CHAVE_DAS_AUTOMACOES, "preferencias-de-aviso"];
  const guardadas = useQuery({ queryKey: chave, queryFn: preferenciasDeAviso, staleTime: 0, refetchOnWindowFocus: false });
  const [mudou, setMudou] = useState(/** @type {any} */ (null));
  const [ocupada, setOcupada] = useState(false);
  const [recusa, setRecusa] = useState("");
  const p = mudou ?? guardadas.data ?? null;
  const mudar = (/** @type {any} */ o) => { setRecusa(""); setMudou({ ...p, ...o }); };
  const silencio = p && p.silencio_de !== null;
  const iguais = Boolean(silencio && p.silencio_de === p.silencio_ate);
  const salvar = async () => {
    setOcupada(true);
    try {
      await guardarPreferenciasDeAviso({ desligadas: p.desligadas, silencio_de: p.silencio_de, silencio_ate: p.silencio_ate });
      cliente.setQueryData(chave, p);
      notifySuccess(t("automation.preferenciasSalvas", "Preferências salvas"));
      aoGuardar();
    } catch (e) { setRecusa(fraseDaRecusa(e, semNet())); setOcupada(false); }
  };
  const chaveDe = (/** @type {string} */ rotulo, /** @type {boolean} */ ligada, /** @type {(v: boolean) => void} */ aoMudar, nota = "") => (
    <label key={rotulo} className="mk-aut__chave"><span>{rotulo}{nota ? <small>{nota}</small> : null}</span><B1Switch checked={ligada} onChange={aoMudar} disabled={ocupada} ariaLabel={rotulo} /></label>
  );
  return (
    <B1Janela
      aberto onFechar={aoFechar} podeFechar={!ocupada} titulo={t("automation.oQueMeAvisa", "O que me avisa")} testId="automacao-janela-preferencias"
      rodape={(
        <>
          <button type="button" className="tb-btn tb-btn-gray" onClick={aoFechar} disabled={ocupada}>{t("common.cancelar", "Cancelar")}</button>
          <button type="button" className="tb-btn tb-btn-green" onClick={() => void salvar()} disabled={ocupada || !mudou || iguais}>{ocupada ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")}</button>
        </>
      )}
    >
      {guardadas.isPending ? <Nota>{t("common.carregando", "Carregando…")}</Nota> : null}
      {guardadas.error && !p ? <><Nota>{fraseDaRecusa(guardadas.error, semNet())}</Nota><Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => void guardadas.refetch()} /></> : null}
      {p ? (
        <>
          <div className="mk-aut__chaves">
            {chaveDe(t("automation.horarioDeSilencio", "Horário de silêncio"), silencio, (v) => mudar({ silencio_de: v ? PADRAO.de : null, silencio_ate: v ? PADRAO.ate : null }), t("automation.silencioNota", "Nessas horas nenhum aviso é enviado por mensagem. Aqui eles continuam aparecendo."))}
          </div>
          {silencio ? (
            <Campos>
              <Escolha label={t("automation.silencioDas", "Das")} value={String(p.silencio_de)} options={HORAS_DO_DIA} onChange={(v) => mudar({ silencio_de: Number(v) })} />
              <Escolha label={t("automation.silencioAte", "Até as")} value={String(p.silencio_ate)} options={HORAS_DO_DIA} onChange={(v) => mudar({ silencio_ate: Number(v) })} />
            </Campos>
          ) : null}
          {iguais ? <p role="alert" className="mg-b1-field-msg">{t("automation.horasDiferentes", "Escolha duas horas diferentes.")}</p> : null}
          <Nota>{t("automation.criticoSempre", "O aviso crítico aparece sempre, mesmo com o assunto desligado.")}</Nota>
          <div className="mk-aut__chaves">
            {p.categorias.map((/** @type {string} */ c) => chaveDe(nomeDaCategoria(c), !p.desligadas.includes(c), (v) => mudar({ desligadas: v ? p.desligadas.filter((/** @type {string} */ x) => x !== c) : [...p.desligadas, c] })))}
          </div>
        </>
      ) : null}
      {recusa ? <p role="alert" className="mg-b1-field-msg">{recusa}</p> : null}
    </B1Janela>
  );
}
